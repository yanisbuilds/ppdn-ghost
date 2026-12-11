// Cloudflare Worker for Matrix comments, one room per post.
//
//   GET  /comments/<slug>          the comments for a post (public)
//   GET  /avatar/<server>/<id>     a commenter's picture (signed links only)
//   GET  /image/<server>/<id>      a picture posted as a comment (signed links only)
//   POST /publish/<GHOST_SECRET>   Ghost webhook: creates the post's room
//
// Variables: HOMESERVER   https://matrix.example.org
//            SERVER_NAME  example.org
//            BOT          @bot:example.org
//            MODERATOR    @you:example.org
//            SPACE_ID     !abc (the space new rooms are added to)
//            PREFIX       optional, start of every room alias, default "yw-".
//                         Use a different one for each site that shares a homeserver.
// Secrets:   TOKEN        access token of the bot
//            GHOST_SECRET long random string, part of the webhook address and signs avatar links

// Room aliases are PREFIX + slug, so two sites with the same slug need different prefixes
const prefix = (env) => env.PREFIX || "yw-";
const SLUG = /^[a-z0-9_-]{1,200}$/;

const reply = (body, status = 200, cache = false) => new Response(JSON.stringify(body), {
    status,
    headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": cache ? "public, max-age=60" : "no-store",
    },
});

const alias = (env, slug) => `#${prefix(env)}${slug}:${env.SERVER_NAME}`;
const enc = encodeURIComponent;

// Calls the homeserver as the bot
const matrix = async (env, method, path, body) => {
    const response = await fetch(`${env.HOMESERVER}/_matrix/client/v3/${path}`, {
        method,
        headers: { Authorization: `Bearer ${env.TOKEN}`, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
    });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
};

const must = async (...args) => {
    const result = await matrix(...args);
    if (!result.ok) throw new Error(`${args[1]} ${args[2]}: ${result.status} ${result.data.error || ""}`);
    return result.data;
};

// The thumbnail asked of the homeserver for each kind of link
const SIZES = {
    avatar: "width=96&height=96&method=crop",
    image: "width=800&height=600&method=scale&animated=true",
};

// Only avatars, images and video stills shown in comments get a valid signature, so this cannot fetch other media
const sign = async (env, value) => {
    const bytes = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", bytes.encode(env.GHOST_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, bytes.encode(value));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

const mediaLink = async (env, kind, mxc) => {
    const [, server, id] = /^mxc:\/\/([\w.:-]+)\/([\w-]+)$/.exec(mxc) || [];
    return id && env.GHOST_SECRET ? `${kind}/${enc(server)}/${id}?s=${await sign(env, `${kind}:${server}/${id}`)}` : null;
};

const thumbnail = async (env, kind, server, id, signature) => {
    if (!env.GHOST_SECRET || signature !== await sign(env, `${kind}:${server}/${id}`)) return reply({}, 404);
    const media = await fetch(`${env.HOMESERVER}/_matrix/client/v1/media/thumbnail/${enc(server)}/${enc(id)}?${SIZES[kind]}`, {
        headers: { Authorization: `Bearer ${env.TOKEN}` },
    });
    const type = media.headers.get("Content-Type") || "";
    if (!media.ok || !/^image\/(png|jpeg|gif|webp)/.test(type)) return reply({}, 404);
    return new Response(media.body, {
        headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400" },
    });
};

// The post's room, but only if the bot created it and it is still public and unencrypted.
// This stops the Worker from exposing any other room the bot happens to be in.
const findRoom = async (env, slug) => {
    const found = await matrix(env, "GET", `directory/room/${enc(alias(env, slug))}`);
    if (found.status === 404) return { exists: false };
    if (!found.ok) throw new Error(`directory: ${found.status}`);
    const id = found.data.room_id;
    const state = await matrix(env, "GET", `rooms/${enc(id)}/state`);
    if (state.status === 403) return { exists: true };
    if (!state.ok) throw new Error(`state: ${state.status}`);
    const get = (type) => state.data.find((event) => event.type === type && event.state_key === "");
    const usable = get("m.room.create")?.sender === env.BOT
        && get("m.room.join_rules")?.content.join_rule === "public"
        && !get("m.room.encryption");
    return usable ? { exists: true, id, state: state.data } : { exists: true };
};

// Element still sends the unstable names
const POLL = {
    start: ["m.poll.start", "org.matrix.msc3381.poll.start"],
    response: ["m.poll.response", "org.matrix.msc3381.poll.response"],
    end: ["m.poll.end", "org.matrix.msc3381.poll.end"],
};

const textOf = (part) => part?.["org.matrix.msc1767.text"] || part?.["m.text"]?.[0]?.body || part?.body || "";

// Counts each person's latest vote, cast before the poll ended
const tally = ({ id, user, poll }, votes, ends, levelOf, redactLevel) => {
    // Only the poll's author or a moderator can end it
    const endTimes = ends
        .filter((end) => end.poll === id && (end.user === user || levelOf(end.user) >= redactLevel))
        .map((end) => end.time);
    const closed = Math.min(...endTimes);
    const answers = poll.answers.map((answer) => ({ id: answer.id || answer["m.id"], text: textOf(answer) }));
    const known = new Set(answers.map((answer) => answer.id));
    const latest = new Map();
    for (const vote of votes) {
        if (vote.poll !== id || vote.time > closed) continue;
        if (!latest.has(vote.user) || latest.get(vote.user).time < vote.time) latest.set(vote.user, vote);
    }
    const counts = new Map();
    let voters = 0;
    for (const { chosen } of latest.values()) {
        const picks = [...new Set(Array.isArray(chosen) ? chosen : [])]
            .filter((pick) => known.has(pick))
            .slice(0, poll.max_selections || 1);
        if (picks.length) voters++;
        for (const pick of picks) counts.set(pick, (counts.get(pick) || 0) + 1);
    }
    const ended = endTimes.length > 0;
    // An "undisclosed" poll keeps its results to itself until it ends
    const hidden = !ended && String(poll.kind).endsWith("undisclosed");
    return {
        question: textOf(poll.question),
        ended,
        voters: hidden ? null : voters,
        answers: answers.map((answer) => ({ text: answer.text, votes: hidden ? null : counts.get(answer.id) || 0 })),
    };
};

const comments = async (env, slug) => {
    const room = await findRoom(env, slug);
    if (!room.id) return reply({ open: false }, 200, true);

    const members = new Map(room.state
        .filter((event) => event.type === "m.room.member")
        .map((event) => [event.state_key, event.content]));
    const levels = room.state.find((event) => event.type === "m.room.power_levels")?.content || {};
    const levelOf = (user) => levels.users?.[user] ?? levels.users_default ?? 0;
    const filter = enc(JSON.stringify({ types: ["m.room.message", "m.reaction", ...Object.values(POLL).flat()] }));
    const edits = new Map();
    const pollEdits = new Map();
    const votes = [];
    // Message ID, then emoji, then who sent it
    const reactions = new Map();
    const ends = [];
    const found = [];
    let from = "";
    // Newest first, so the first edit seen for a message is the latest one.
    // A poll's votes are newer than the poll, so they are always read before it.
    for (let page = 0; page < 5; page++) {
        const data = await must(env, "GET", `rooms/${enc(room.id)}/messages?dir=b&limit=100&filter=${filter}${from}`);
        for (const event of data.chunk) {
            const { content, sender } = event;
            const relation = content["m.relates_to"];
            if (event.type === "m.reaction") {
                // Removed reactions have empty content. Custom image emoji are left out
                const { event_id: target, key } = relation || {};
                if (!target || typeof key !== "string" || key.startsWith("mxc:") || key.length > 32 || sender === env.BOT) continue;
                if (!reactions.has(target)) reactions.set(target, new Map());
                const byKey = reactions.get(target);
                if (!byKey.has(key)) byKey.set(key, new Set());
                byKey.get(key).add(members.get(sender)?.displayname || sender);
            } else if (POLL.response.includes(event.type)) {
                const chosen = content["org.matrix.msc3381.poll.response"]?.answers || content["m.selections"];
                votes.push({ poll: relation?.event_id, user: sender, time: event.origin_server_ts, chosen });
            } else if (POLL.end.includes(event.type)) {
                ends.push({ poll: relation?.event_id, user: sender, time: event.origin_server_ts });
            } else if (POLL.start.includes(event.type)) {
                if (relation?.rel_type === "m.replace") {
                    const key = `${relation.event_id} ${sender}`;
                    if (!pollEdits.has(key)) pollEdits.set(key, content["m.new_content"]);
                    continue;
                }
                const edit = pollEdits.get(`${event.event_id} ${sender}`);
                const poll = (edit || content)["org.matrix.msc3381.poll.start"] || (edit || content)["m.poll"];
                // Deleted polls have empty content
                if (sender === env.BOT || !poll?.answers) continue;
                found.push({
                    id: event.event_id,
                    replyTo: relation?.is_falling_back ? relation.event_id : relation?.["m.in_reply_to"]?.event_id,
                    user: sender,
                    name: members.get(sender)?.displayname || sender,
                    time: event.origin_server_ts,
                    body: "",
                    edited: Boolean(edit),
                    poll,
                });
            } else if (relation?.rel_type === "m.replace") {
                const key = `${relation.event_id} ${sender}`;
                if (!edits.has(key)) edits.set(key, content["m.new_content"]);
            } else if (sender !== env.BOT && content.body && ["m.text", "m.emote", "m.notice", "m.image", "m.video", "m.file", "m.audio"].includes(content.msgtype)) {
                // Deleted messages have empty content, so they never get here
                const latest = edits.get(`${event.event_id} ${sender}`)?.body ? edits.get(`${event.event_id} ${sender}`) : content;
                let body = latest.body;
                // Formatted text goes out as it was written; the theme keeps only safe tags when it shows it
                let html = latest.format === "org.matrix.custom.html" && typeof latest.formatted_body === "string"
                    ? latest.formatted_body.replace(/^<mx-reply>[\s\S]*?<\/mx-reply>/, "").slice(0, 20000) : undefined;
                let image;
                let clip;
                let poster;
                let file;
                if (content.msgtype === "m.file" || content.msgtype === "m.audio") {
                    // Only the name and size: the file itself stays behind a Matrix login
                    const name = content.filename || content.body;
                    file = { name: String(name).slice(0, 200), size: Number(content.info?.size) || null, audio: content.msgtype === "m.audio" };
                    if (!content.filename || content.filename === content.body) {
                        body = "";
                        html = undefined;
                    }
                } else if (content.msgtype === "m.video") {
                    clip = true;
                    poster = await mediaLink(env, "image", content.info?.thumbnail_url || "");
                    if (!content.filename || content.filename === content.body) body = "";
                } else if (content.msgtype === "m.image") {
                    image = await mediaLink(env, "image", content.url || "");
                    if (!image) continue;
                    // The body of an image is its file name, unless the sender wrote a caption
                    if (!content.filename || content.filename === content.body) body = "";
                }
                if (clip || image) html = body ? html : undefined;
                // Drop the quoted copy that some clients put at the top of a reply
                if (relation?.["m.in_reply_to"]) body = body.replace(/^(> .*\n)+\n/, "");
                // In threads, a "falling back" reply target was not chosen by the writer, so use the thread's first message
                const replyTo = relation?.is_falling_back ? relation.event_id : relation?.["m.in_reply_to"]?.event_id;
                const name = members.get(sender)?.displayname || sender;
                const edited = edits.has(`${event.event_id} ${sender}`);
                found.push({ id: event.event_id, replyTo, user: sender, name, time: event.origin_server_ts, body, html, emote: content.msgtype === "m.emote", image, video: clip, poster, file, edited });
            }
        }
        from = data.end ? `&from=${enc(data.end)}` : "";
        if (!from) break;
    }
    const avatars = new Map();
    for (const comment of found) {
        if (!avatars.has(comment.user)) {
            avatars.set(comment.user, await mediaLink(env, "avatar", members.get(comment.user)?.avatar_url || ""));
        }
        comment.avatar = avatars.get(comment.user);
    }
    for (const comment of found) {
        if (comment.poll) comment.poll = tally(comment, votes, ends, levelOf, levels.redact ?? 50);
        comment.reactions = [...(reactions.get(comment.id) || [])].map(([key, names]) => ({ key, names: [...names] }));
        const level = levelOf(comment.user);
        comment.role = level >= 100 ? "Admin" : level >= 50 ? "Moderator" : "Member";
    }
    return reply({ open: true, room: alias(env, slug), roomId: room.id,comments: found.reverse(), more: Boolean(from) }, 200, true);
};

const publish = async (env, post) => {
    const { slug, title, url } = post;
    const room = await findRoom(env, slug);
    let id = room.id;
    if (room.exists && !id) return reply({ error: `${alias(env, slug)} is taken by a room the bot cannot use` }, 409);

    if (!room.exists) {
        id = (await must(env, "POST", "createRoom", {
            room_alias_name: `${prefix(env)}${slug}`,
            name: title,
            topic: url,
            preset: "public_chat",
            invite: [env.MODERATOR],
            power_level_content_override: { users: { [env.MODERATOR]: 100 } },
            initial_state: [
                { type: "m.room.history_visibility", state_key: "", content: { history_visibility: "shared" } },
                { type: "m.room.guest_access", state_key: "", content: { guest_access: "forbidden" } },
                { type: "m.space.parent", state_key: env.SPACE_ID, content: { via: [env.SERVER_NAME], canonical: true } },
            ],
        })).room_id;
        await must(env, "PUT", `rooms/${enc(id)}/send/m.room.message/first`, {
            msgtype: "m.text",
            body: `Comments for "${title}": ${url}`,
        });
    }
    // Repeated on every call, so republishing repairs a room that missed the space
    await must(env, "PUT", `rooms/${enc(env.SPACE_ID)}/state/m.space.child/${enc(id)}`, { via: [env.SERVER_NAME] });
    return reply({ room: alias(env, slug), created: !room.exists });
};

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const [, action, value, extra] = url.pathname.split("/");
        try {
            if (request.method === "GET" && action === "comments" && extra === undefined && SLUG.test(value)) {
                return await comments(env, value);
            }
            if (request.method === "GET" && Object.hasOwn(SIZES, action) && /^[\w-]+$/.test(extra || "")) {
                return await thumbnail(env, action, decodeURIComponent(value), extra, url.searchParams.get("s"));
            }
            if (request.method === "POST" && action === "publish" && env.GHOST_SECRET && value === env.GHOST_SECRET) {
                const post = (await request.json().catch(() => null))?.post?.current;
                if (!post || !SLUG.test(post.slug) || !post.title || !post.url) return reply({ error: "not a post" }, 400);
                // Drafts get no room. Members-only posts do: the theme hides their comments from visitors, though the room is public
                if (post.status !== "published") return reply({ skipped: true });
                const work = publish(env, post);
                // Finish even if Ghost stops waiting for the answer
                ctx.waitUntil(work.catch(() => {}));
                return await work;
            }
            return reply({}, 404);
        } catch (error) {
            // Details go to the Worker's logs, not to the caller
            console.error(error.message);
            return reply({}, 502);
        }
    },
};
