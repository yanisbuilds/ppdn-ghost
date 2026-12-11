// Read-only comments from the post's Matrix room, fetched through the comments proxy
(() => {
    const section = document.querySelector("[data-matrix-comments]");
    if (!section) return;

    const { slug } = section.dataset;
    // Addresses typed without https:// still work
    const address = (value = "") => value.trim() && (/^https?:\/\//i.test(value.trim()) ? "" : "https://") + value.trim().replace(/\/+$/, "");
    const proxy = address(section.dataset.proxy);
    const client = address(section.dataset.element);

    // With no label, PPDN's own Element shows as PPDN-Steki with its logo.
    // Any label typed in the settings shows as plain text
    const label = section.dataset.label?.trim();
    const isPPDN = client === "https://steki.ppdn.eu" && !label;
    const clientName = !client ? "Matrix"
        : isPPDN ? "PPDN-Steki"
        : label || new URL(client).hostname;
    const brand = (node) => {
        node.classList.toggle("matrix-brand", isPPDN);
        const logo = isPPDN ? [section.querySelector("[data-mark]").content.firstElementChild.cloneNode(true)] : [];
        node.replaceChildren(...logo, clientName);
    };
    brand(section.querySelector("[data-brand]"));
    const status = section.querySelector("[data-status]");
    const list = section.querySelector("ol");
    const join = section.querySelector("[data-reply]");
    const enc = encodeURIComponent;
    const ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>';

    // Comment text only ever goes in through textContent, never as HTML
    const element = (tag, className, content = "") => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = content;
        return node;
    };

    const link = (className, href) => {
        const node = element("a", className);
        node.href = href;
        node.target = "_blank";
        node.rel = "noopener noreferrer";
        return node;
    };

    // The picture, or the first letter of the name when there is none
    const picture = ({ name, avatar }) => {
        const initial = element("span", "matrix-avatar", [...name.replace(/^@/, "")][0]?.toUpperCase() || "?");
        initial.setAttribute("aria-hidden", "true");
        if (!avatar) return initial;
        const image = element("img", "matrix-avatar");
        image.src = `${proxy}/${avatar}`;
        image.alt = "";
        image.loading = "lazy";
        image.addEventListener("error", () => image.replaceWith(initial));
        return image;
    };

    // The avatar opens the profile, and shows who it is on hover or keyboard focus
    const member = (comment) => {
        const { user, name, role } = comment;
        const node = link("matrix-user", client ? `${client}/#/user/${enc(user)}` : `https://matrix.to/#/${enc(user)}`);
        node.setAttribute("aria-label", `Profile of ${name}`);
        const card = element("span", "matrix-profile");
        const text = element("span", "");
        text.append(element("strong", "", name), element("span", "", user), element("span", "", role || ""));
        card.append(picture(comment), text);
        node.append(picture(comment), card);
        return node;
    };

    // Results only. Voting happens in a Matrix client
    const results = ({ question, answers, voters, ended }) => {
        const node = element("span", "matrix-poll");
        node.append(element("strong", "", question));
        for (const { text, votes } of answers) {
            const row = element("span", "matrix-answer");
            row.append(element("span", "", text));
            if (votes !== null) {
                row.append(element("span", "", String(votes)));
                row.style.setProperty("--share", voters ? votes / voters : 0);
            }
            node.append(row);
        }
        const total = voters === null ? "Results show when the poll ends" : `${voters} ${voters === 1 ? "voter" : "voters"}`;
        node.append(element("small", "", ended ? `Poll ended · ${total}` : `Poll · ${total}`));
        return node;
    };

    // Asks where to open. One dialog is shared by every link that asks
    let dialog;
    const ask = (own, other) => {
        if (!dialog) {
            dialog = element("dialog", "matrix-dialog");
            const title = element("h3", "", "Open with");
            title.id = "matrix-dialog-title";
            dialog.setAttribute("aria-labelledby", title.id);
            const cancel = element("button", "button button-ghost", "Cancel");
            cancel.type = "button";
            const box = element("div", "");
            box.append(title, link("button", ""), link("button button-ghost", ""), cancel);
            dialog.append(box);
            // Any choice, Cancel or a click outside the box closes it
            dialog.addEventListener("click", (event) => {
                if (event.target === dialog || event.target.closest("a, button")) dialog.close();
            });
            section.append(dialog);
        }
        const [first, second] = dialog.querySelectorAll("a");
        first.href = own;
        brand(first);
        second.href = other;
        second.textContent = "Another Matrix client";
        dialog.showModal();
    };

    // Without your own Element there is nothing to choose between, so the link just opens
    const choose = (node, own, other) => {
        if (!client) return node;
        node.addEventListener("click", (event) => {
            event.preventDefault();
            ask(own, other);
        });
        return node;
    };


    // Formatted text is rebuilt from an inert copy, keeping only these tags and safe links.
    // Anything else keeps its text and loses its tag; these are dropped with what is inside them
    const SAFE = new Set(["B", "STRONG", "I", "EM", "U", "S", "DEL", "STRIKE", "CODE", "PRE", "BLOCKQUOTE", "P", "BR", "UL", "OL", "LI", "A", "SUP", "SUB", "HR", "SPAN", "H1", "H2", "H3", "H4", "H5", "H6"]);
    const DROP = new Set(["MX-REPLY", "SCRIPT", "STYLE", "TEMPLATE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "IMG", "VIDEO", "AUDIO", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "NOSCRIPT"]);
    const clean = (html) => {
        const source = new DOMParser().parseFromString(html, "text/html").body;
        const copy = (from, to, depth) => {
            for (const node of from.childNodes) {
                if (node.nodeType === Node.TEXT_NODE) {
                    to.append(node.data);
                    continue;
                }
                if (node.nodeType !== Node.ELEMENT_NODE || DROP.has(node.tagName)) continue;
                if (!SAFE.has(node.tagName) || depth > 24) {
                    depth > 24 ? to.append(node.textContent) : copy(node, to, depth);
                    continue;
                }
                const heading = /^H[1-6]$/.test(node.tagName);
                const href = node.tagName === "A" ? node.getAttribute("href") || "" : "";
                const safeLink = /^(https?:|mailto:)/i.test(href);
                // A link to anything else keeps only its text
                const tag = heading ? "strong" : node.tagName === "A" && !safeLink ? "span" : node.tagName.toLowerCase();
                const out = document.createElement(tag);
                if (safeLink) {
                    out.href = href;
                    out.target = "_blank";
                    out.rel = "noopener noreferrer nofollow ugc";
                }
                if (node.tagName === "SPAN" && node.hasAttribute("data-mx-spoiler")) {
                    out.className = "matrix-spoiler";
                    out.tabIndex = 0;
                    out.title = "Spoiler";
                }
                if (node.tagName === "OL" && /^\d{1,6}$/.test(node.getAttribute("start") || "")) out.start = Number(node.getAttribute("start"));
                copy(node, out, depth + 1);
                to.append(out);
                if (heading) to.append(document.createElement("br"));
            }
        };
        const result = document.createDocumentFragment();
        copy(source, result, 0);
        return result;
    };

    const fileSize = (bytes) => !bytes ? ""
        : bytes < 1024 ? `${bytes} B`
        : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB`
        : `${(bytes / 1048576).toFixed(1)} MB`;

    const FILE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6v18h12V7zM14 3v4h4"/></svg>';
    const AUDIO_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
    const LOCK_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
    const REPLY_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/></svg>';

    // What a message is about in one line, for quotes
    const summary = ({ body, poll, video, image, file }) => body
        || (poll ? poll.question : file ? file.name : video ? "Video" : image ? "Image" : "");

    // Scrolls to a message and flashes it
    const goTo = (id) => {
        const target = [...list.querySelectorAll(".matrix-message")].find((item) => item.dataset.id === id);
        if (!target) return;
        target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        target.classList.remove("is-flashed");
        void target.offsetWidth;
        target.classList.add("is-flashed");
    };

    // A reply quotes the message it answers, like Element does, instead of nesting under it
    const quote = (parent) => {
        const node = element("button", "matrix-quote");
        node.type = "button";
        const who = element("span", "matrix-quote-who");
        const avatar = picture(parent);
        avatar.classList.add("matrix-avatar-small");
        who.append(avatar, element("strong", "", parent.name), element("span", "", parent.user));
        const said = summary(parent);
        node.append(who, element("span", "matrix-quote-text", said));
        node.setAttribute("aria-label", `In reply to ${parent.name}: ${said}. Go to that message`);
        node.addEventListener("click", () => goTo(parent.id));
        return node;
    };

    // A small count on the message that was answered; each click goes to the next reply
    const answers = (replies, context) => {
        const node = element("button", "matrix-replies");
        node.type = "button";
        node.innerHTML = REPLY_ICON;
        node.append(String(replies.length));
        const label = replies.length === 1 ? "1 reply" : `${replies.length} replies`;
        node.title = `${label}: ${replies.map((reply) => context.byId.get(reply).name).join(", ")}`;
        node.setAttribute("aria-label", `${label}. Go to ${replies.length === 1 ? "it" : "the next one"}`);
        let next = 0;
        node.addEventListener("click", () => {
            goTo(replies[next]);
            next = (next + 1) % replies.length;
        });
        return node;
    };

    const message = (comment, context) => {
        const { id, name, time, body, html, emote, image, video, poster, file, edited, poll, reactions, replyTo } = comment;
        const node = element("div", "matrix-message");
        node.dataset.id = id;
        const parent = replyTo && context.byId.get(replyTo);
        if (parent) node.append(quote(parent));
        const line = element("div", "matrix-line");
        const words = element("div", "matrix-text");
        if (html) {
            words.classList.add("is-formatted");
            words.append(clean(html));
        } else {
            words.textContent = body;
        }
        // Names are hidden on screen, so keep them for screen readers. An emote shows it, as in Matrix
        words.prepend(emote ? element("span", "matrix-emote", `* ${name} `) : element("span", "visually-hidden", `${name}: `));
        if (poll) words.append(results(poll));
        const target = `${enc(context.roomId)}/${enc(id)}?via=${enc(context.server)}`;
        const anywhere = `https://matrix.to/#/${target}`;
        const permalink = client ? `${client}/#/room/${target}` : anywhere;
        const media = (className) => choose(link(className, permalink), permalink, anywhere);
        // A video is only a still picture here, and plays in the Matrix client
        if (video) {
            const clip = media("matrix-clip");
            clip.setAttribute("aria-label", `Watch the video from ${name}`);
            if (poster) {
                const still = element("img", "");
                still.src = `${proxy}/${poster}`;
                still.alt = "";
                still.loading = "lazy";
                still.addEventListener("error", () => still.remove());
                clip.append(still);
            }
            clip.append(element("span", "", "▶"));
            words.append(clip);
        }
        if (image) {
            const full = media("matrix-image");
            const photo = element("img", "");
            photo.src = `${proxy}/${image}`;
            photo.alt = body || `Image from ${name}`;
            photo.loading = "lazy";
            photo.addEventListener("error", () => full.replaceWith("Image could not be loaded."));
            full.append(photo);
            words.append(full);
        }
        // Only the name shows here. Downloading needs a Matrix login, so it opens in the client
        if (file) {
            const chip = media("matrix-file");
            const size = fileSize(file.size);
            chip.innerHTML = file.audio ? AUDIO_ICON : FILE_ICON;
            const text = element("span", "matrix-file-text");
            text.append(element("span", "matrix-file-name", file.name));
            if (size) text.append(element("small", "", size));
            chip.append(text);
            chip.insertAdjacentHTML("beforeend", LOCK_ICON);
            chip.title = "Sign in to Matrix to download";
            chip.setAttribute("aria-label", `${file.name}${size ? `, ${size}` : ""}. Opens in Matrix, where you sign in to download it`);
            words.append(chip);
        }

        const date = new Date(time);
        const when = element("time", "", date
            .toLocaleDateString(document.documentElement.lang || undefined, { day: "numeric", month: "short" }));
        when.dateTime = date.toISOString();
        when.title = date.toLocaleString(document.documentElement.lang || undefined);

        const jump = media("matrix-open");
        jump.setAttribute("aria-label", "Open this message in Matrix");
        jump.title = "Open in Matrix";
        jump.innerHTML = ICON;

        line.append(words);
        if (edited) line.append(element("span", "matrix-edited", "edited"));
        const replies = context.replies.get(id);
        if (replies) line.append(answers(replies, context));
        line.append(when, jump);
        node.append(line);
        if (reactions?.length) {
            const chips = element("div", "matrix-reactions");
            for (const { key, names } of reactions) {
                const chip = element("span", "", `${key} ${names.length}`);
                chip.title = names.join(", ");
                chips.append(chip);
            }
            node.append(chips);
        }
        return node;
    };

    // One card for each run of messages from the same person on the same day
    const cards = (comments, context) => {
        const result = [];
        let previous;
        let messages;
        for (const comment of comments) {
            const run = `${comment.user} ${new Date(comment.time).toDateString()}`;
            if (run !== previous) {
                previous = run;
                const card = element("li", "matrix-comment");
                messages = element("div", "matrix-messages");
                card.append(member(comment), messages);
                result.push(card);
            }
            messages.append(message(comment, context));
        }
        return result;
    };

    const load = async () => {
        try {
            const response = await fetch(`${proxy}/comments/${enc(slug)}`);
            if (!response.ok) throw new Error(`Comments ${response.status}`);
            const { open: ready, room, roomId, comments, more } = await response.json();
            if (!ready) {
                status.textContent = "Comments for this post are not open yet.";
                return;
            }
            const server = room.slice(room.indexOf(":") + 1);
            const everywhere = `https://matrix.to/#/${enc(room)}?via=${enc(server)}`;
            const own = client ? `${client}/#/room/${enc(room)}?via=${enc(server)}` : everywhere;
            join.href = own;
            join.hidden = false;
            join.onclick = client ? (event) => {
                event.preventDefault();
                ask(own, everywhere);
            } : null;

            // Every message in the order it was sent; a reply quotes its parent when that is shown
            const byId = new Map(comments.map((comment) => [comment.id, comment]));
            // And the message answered links to its replies
            const replies = new Map();
            for (const comment of comments) {
                if (!byId.has(comment.replyTo)) continue;
                if (!replies.has(comment.replyTo)) replies.set(comment.replyTo, []);
                replies.get(comment.replyTo).push(comment.id);
            }
            list.append(...cards(comments, { roomId: roomId || room, server, byId, replies }));
            status.textContent = more ? "Only the newest comments are shown. The rest are on Matrix."
                : comments.length ? "" : "No comments yet.";
        } catch (error) {
            console.error(error);
            status.textContent = "Comments could not be loaded.";
        }
    };

    // The header row gets a background only while it is stuck under the site header
    const head = section.querySelector(".matrix-head");
    if (head) {
        let frame;
        const check = () => {
            const top = parseFloat(getComputedStyle(head).top) || 0;
            const box = head.getBoundingClientRect();
            const end = section.getBoundingClientRect().bottom;
            head.classList.toggle("is-stuck", box.top <= top + 1 && end > box.bottom + 8 && section.getBoundingClientRect().top < top);
        };
        addEventListener("scroll", () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(check); }, { passive: true });
        check();
    }

    // Only contact the proxy once the reader gets near the comments
    if ("IntersectionObserver" in window) {
        const near = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            near.disconnect();
            load();
        }, { rootMargin: "400px" });
        near.observe(section);
    } else {
        load();
    }
})();
