# Hosting the Scenario Lab demo

Use a clean checkout with Node.js 22.15 or newer. The build generates the film club from the public Lantern Cinema starter and checks four updates against a temporary in-memory SQLite database. It takes no input plan, credentials, private reports or screenshots.

```sh
npm run build:site
```

Open `dist/index.html` directly. For an HTTP preview with Python 3, run the following command and open [the local site](http://127.0.0.1:8090/).

```sh
python3 -m http.server 8090 --bind 127.0.0.1 --directory dist
```

Serve only the contents of `dist/`. All assets and navigation are relative. The same files work at `/scenario-lab/` and at the root of `scenariolab.tantawowa.com`. No rewrites, server API, analytics or hosting tokens are needed. Keep the editor on loopback with `npm start`. Never serve the checkout, the editor, or a local reports directory.

## Verify

Run `npm test`. With Microsoft Edge and Playwright installed as described in the built guide, use the following command to check both mount points, links, keyboard interaction and phone layout.

```sh
PLAYWRIGHT_ROOT=.local/browser node test/site-edge.mjs
```

Inspect Jo’s day-four handoff, the SQLite receipts, the full replay and the sample report. Check that the public output contains only the fictional example, site assets and guide. The build stops if it finds unexpected files in the output directory.

## Publish separately

A maintainer sets the Pages source to GitHub Actions and restricts the `github-pages` environment to `main`. When publication is authorized, choose **Actions → Publish Scenario Lab → Run workflow** on `main`. The [manual workflow](../.github/workflows/pages.yml) builds a fresh copy and publishes only `dist/`. Pushing or merging code never triggers publication.

Configure any custom domain and HTTPS separately in Pages and DNS. Verify the published home, guide, report, evidence and replay over HTTPS. To roll back, revert the site change through review and publish the corrected `main` explicitly.
