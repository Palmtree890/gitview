# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

GitView is a single-page GitHub browser/downloader meant to work on networks that block `github.com`. It talks to `api.github.com` and GitHub's content subdomains (`raw.githubusercontent.com`, `codeload.github.com`, avatars), never to `github.com` itself. The only exception is release asset links (`browser_download_url`), because the API's asset-download redirect target doesn't send CORS headers.

Two ways it's delivered:
- **Hosted:** GitHub Pages serves the root `index.html` at `gitview.palmtree.technology` (see `CNAME`). That version loads libraries from cdnjs, web fonts from Google, and the umami analytics script.
- **Data URI:** a self-contained copy built from `index.html`, published in `README.md` and `dist/`.

## Hard constraints

- **The app must stay one file.** All HTML, CSS and JS live in `index.html`. Don't split it into modules or add a bundler/framework. External libraries may only come from `cdnjs.cloudflare.com` (as `<script src>` or `<link rel="stylesheet">`), because the build only knows how to inline those.
- Anything that must not go into the data URI (analytics, web fonts) goes between `<!-- build:strip -->` and `<!-- /build:strip -->`. Keep umami on the hosted site and out of the data URI.
- Don't use icon fonts. Icons are inline SVG paths in `ICON_PATHS`, rendered by `icon(name)`. Static markup uses `<span data-icon="name">`, which is replaced at startup.
- `index.html` uses CRLF line endings. Keep them.
- **Never edit `dist/` or the README block between `<!-- DATAURI:START -->` / `<!-- DATAURI:END -->` by hand.** They are generated.

## Commands

```sh
node scripts/build.mjs            # build dist/gitview.html, dist/gitview.datauri.txt, update README data URI (Node 18+, no deps, needs network for cdnjs)
python3 -m http.server 5000       # serve the hosted version locally at http://localhost:5000
```

There is no package.json, linter or test suite. Verify changes in a browser, against both the hosted `index.html` and the built data URI. Some browser features are unavailable on a `data:` origin, such as `localStorage` and IndexedDB.

`.github/workflows/build-datauri.yml` runs the build on pushes to `main` that touch `index.html`, the build script or the workflow. It commits `README.md` and `dist/` back with `[skip ci]`.

## Architecture of `index.html`

Everything is plain global functions and `let` state in one `<script>` at the end of the body. There is no framework. Key pieces:

- **API access:** `gh(path)` wraps `fetch` against `api.github.com`. It turns 404s and rate-limit responses into readable errors. File contents come from each item's `download_url` (raw host). Whole-repo ZIPs use `codeload` via `zipUrl()`. Folder ZIPs are built in the browser with JSZip by recursively walking the contents API (`collectFilesIntoZip`).
- **Navigation state:**
  - `activeRepoPath` (`owner/repo`) and `currentRef` hold the repo being viewed. `currentRef` is `{name, type: 'branch'|'tag'|'unknown'}`, where `unknown` comes from pasted links until the branch/tag lists resolve it.
  - `pathStack` holds the current folder.
  - `contentsUrl(path)`, `rawUrl(path)` and `refPath()` build URLs from this state.
- **Stale responses:** `repoOpenToken` increments whenever a repo is opened or closed. Async loaders capture it and drop their results if it has changed.
- **Views:** a search screen (user or repo-search mode, with repo cards from `repoCard()`) and a repo viewer with **Code** and **Releases** tabs (`switchTab`). Releases load lazily on first open.
- **Entry points:**
  - `performSearch` handles plain searches.
  - `parseRepoInput` recognizes pasted `github.com/...` links (repo, tree, blob, releases) and `owner/repo` input, then calls `openRepoTree(owner, repo, defaultBranch, target)`.
  - `openRepoPath(path)` opens a file or folder by repo path. Pasted links and relative README links use it.

### Security rule

API data and repo content are untrusted. Pass any API value through `esc()` before it goes into `innerHTML`. Render Markdown only through `renderMarkdown(el, md, baseDir)`, which runs `marked` → `DOMPurify.sanitize` and rewrites relative images and links. Pass `baseDir = null` for content not tied to a repo path, such as release notes. Attach event handlers with properties or listeners, never inline `onclick="..."` strings built from data.

## Build script (`scripts/build.mjs`)

1. Removes the strip blocks.
2. Fetches and inlines every cdnjs script and stylesheet, escaping `</script`, `<!--` and `</style`. It uses an async replacer so `$` in library code isn't treated as a replacement pattern.
3. Fails if any external `<script src>` or `<link href>` remains.
4. Base64-encodes the result into a `data:text/html` URI.
