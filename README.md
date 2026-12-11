# PPDN Ghost theme

A theme for Ghost 5+ built from the PPDN logo (Aegean + Ink). One dark scheme. There is no build step.

## Install

```powershell
New-Item -ItemType Directory -Force dist; tar.exe -a -cf dist/ppdn.zip assets partials *.hbs package.json README.md
```

In Ghost Admin: Settings > Design & branding > Change theme > Upload theme.

## Releases

Push a version tag and GitHub builds the theme for you:

```powershell
git tag v2.1.0; git push origin v2.1.0
```

The [release workflow](.github/workflows/release.yml) sets `package.json` to that version and checks the theme with gscan, Ghost's own theme checker. It then attaches `ppdn.zip` to the release, creating the release if you have not already. Upload that `ppdn.zip` to Ghost. Do not upload GitHub's "Source code (zip)": Ghost names a theme after its zip file, so that one would install as a new theme instead of replacing "ppdn".

## Settings that go with it

- Accent color: set it to `#1E5AA8`. Links and buttons use a lightened version of it.
- Background color (theme setting): `#0f2d54` by default. Keep it dark, since the text is pale.
- Copyright text (theme setting): replaces the whole footer line, so include the © sign if you want it.
- Copyright URL (theme setting): turns that line into a link. The footer logo always links to ppdn.eu.
- Publication icon: upload `assets/images/icon-512.png`.
- Publication logo: leave empty to use the built-in mark and wordmark.
- Home page: starts straight at the posts, with the animated mark faded in the background.
- Private site: Ghost's "make this site private" option shows `private.hbs`.

## Featured and members-only posts

- Feature a post: gold badge and outline, and a place in the Featured row on the home page. The row scrolls sideways, with chevron buttons, and holds up to 12.
- Post lists show 9 posts per page.
- Limit a post to members or paid members: teal lock badge and dashed outline.
- Sign in and Subscribe buttons show when memberships are enabled.
- Comments appear under posts once commenting is turned on in Ghost Admin.

## Code highlighting

Code blocks with a language set are coloured on posts and pages. In the Ghost editor, type three backticks and the language, such as ```` ```bash ````, then press Enter. Blocks without a language stay plain.

It uses [highlight.js](https://highlightjs.org) 11.12.0 (BSD-3-Clause), common languages build, saved as `assets/js/highlight.min.js`. That build does not include Dockerfile, PowerShell or nginx.

## Matrix comments

Each published post gets its own Matrix room, and the messages in it show under the post. On members-only posts they show only to readers who can open the post, though the room itself stays public on Matrix. Readers reply from their own Matrix client. A Cloudflare Worker ([comments-proxy/worker.js](comments-proxy/worker.js)) creates the rooms and reads them with a bot account, so no token reaches the browser. It also works with Matrix Authentication Service.

On Matrix:

1. Create a bot account that is not an admin and is used for nothing else: `mas-cli manage register-user`.
2. Issue it a token: `mas-cli manage issue-compatibility-token <username>`. Do not add the admin privileges flag.
3. Invite the bot to your space, accept as the bot, and make it a moderator there so it can add rooms.

In Cloudflare, create a Worker with the code from `worker.js` and give it:

| Name | Value |
|---|---|
| `HOMESERVER` | `https://matrix.example.org` |
| `SERVER_NAME` | `example.org` |
| `BOT` | `@bot:example.org` |
| `MODERATOR` | `@you:example.org`, invited to every new room |
| `SPACE_ID` | the space's ID, starting with `!` |
| `PREFIX` (optional) | start of every room alias. Default `yw-`. See below. |
| `TOKEN` (secret) | the bot's token |
| `GHOST_SECRET` (secret) | a long random string of letters and digits |

In Ghost Admin:

- Under Settings > Integrations, add a custom integration with two webhooks, **Post published** and **Published post updated**, both pointing to `https://<worker>/publish/<GHOST_SECRET>`.
- Set the theme's post settings below.

| Theme setting | Default | Meaning |
|---|---|---|
| Matrix comments proxy | empty | Your Worker's address. Matrix comments stay off until you set it. |
| Matrix element url | `https://steki.ppdn.eu` | Your Element instance. Links ask whether to open there or in another client. Clear it to skip the question. |
| Matrix element label | empty | The name shown for that instance, as plain text. |

With the default address and no label, it shows as PPDN-Steki with the PPDN logo. With another address and no label, it shows the host name. On your own site, run your own Worker and change the Element address to match.

Publishing a post creates `#<PREFIX><slug>:example.org`, `#yw-<slug>:example.org` unless you set `PREFIX`. For a post that is already published, save any edit to create its room. Changing a post's slug starts a new room. Delete a message on Matrix to remove it from the site.

Several Ghost sites on one homeserver: give each site its own Worker with its own `PREFIX`, `GHOST_SECRET` and `SPACE_ID`, and point that site's webhooks and theme setting at its own Worker. Sites that share a Worker, or a prefix, share rooms for any slug they have in common, such as Ghost's default `coming-soon` post, and show each other's comments. Publishing only creates a room: editing a post later does not rename it or change its topic.

Comments are plain text, images, videos (a still that opens in Matrix), polls (results only) and emoji reactions. The newest 500 or so room events are read, votes, reactions and edits included.

## Third-party requests

The theme loads nothing from other hosts, apart from your comments proxy if Matrix comments are set up. Ghost itself may load its search and member scripts from a CDN, depending on your configuration.

## Fonts

Unbounded and Space Grotesk, both under the SIL Open Font License 1.1, latin and latin-ext subsets. Greek text falls back to the system font.
