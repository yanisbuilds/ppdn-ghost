# Changelog

All notable changes to this theme are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Comments proxy: optional `PREFIX` Worker variable sets the start of every Matrix room alias. It defaults to `yw-`, so existing rooms keep working.
- README: setup for several Ghost sites on one homeserver, each with its own Worker, `PREFIX`, `GHOST_SECRET` and `SPACE_ID`.

### Changed

- Comments proxy: the room alias prefix is no longer hardcoded.

## [1.0.0] - 2026-12-11

Initial release.

### Added

- Ghost 5+ theme built from the PPDN logo (Aegean + Ink): one dark scheme, no build step.
- Templates for the home page, posts, pages, tags, authors, errors and private sites.
- Home page that starts at the posts, with the animated mark faded in the background.
- Featured row on the home page: scrolls sideways with chevron buttons, holds up to 12 posts.
- Badges and outlines for featured (gold) and members-only (teal lock, dashed) posts.
- Sign in and Subscribe buttons when memberships are enabled; Ghost's native comments when turned on.
- Theme settings for background color, copyright text and copyright URL.
- Code highlighting with highlight.js 11.12.0 (common languages build) for blocks with a language set.
- Self-hosted Unbounded and Space Grotesk fonts (latin and latin-ext); no third-party requests from the theme.
- Matrix comments: each published post gets its own Matrix room whose messages show under the post, with text, images, videos, polls and emoji reactions.
- Cloudflare Worker comments proxy (`comments-proxy/worker.js`) that creates rooms from Ghost webhooks and reads them with a bot account, so no token reaches the browser.
- Theme settings for the comments proxy address and the Element instance URL and label.
- GitHub release workflow: on a version tag, sets `package.json` to that version, checks the theme with gscan and attaches `ppdn.zip` to the release.

[Unreleased]: https://github.com/yanisbuilds/ppdn-ghost/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/yanisbuilds/ppdn-ghost/releases/tag/v1.0.0
