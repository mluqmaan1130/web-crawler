# Web Crawler — Static Site Audit

A Puppeteer-based crawler that audits a static website. It walks the site starting from a URL, validates every internal link, captures console and navigation errors, checks that language variants exist, and writes a report. It runs on demand through the **Run Static Site Audit** GitHub Actions job, which stores the report as a build artifact.

## What it does

- Loads the given site URL and recursively discovers internal links (same hostname).
- Records every discovered link together with the page it was found on.
- Validates each unique link with an HTTP request (concurrency limited to 50).
- Treats `200` as OK and special-cases LinkedIn (`200`, `999`, `429`).
- Captures browser console errors and page navigation failures.
- Ensures English pages have matching language variants (currently `ar`).
- Writes results to `site_audit_report.txt` and exits non-zero when errors are found.

## Report contents

1. **Links with Errors** — non-200 responses or failed fetches.
2. **Console and Navigation Errors** — browser-level errors captured during the crawl.
3. **All Extracted Links** — every link discovered, with its source page (reference only).

## Run via GitHub Actions

1. Go to **Actions → Run Static Site Audit**.
2. Click **Run workflow** and provide the `site_url` input.
3. Download the `web-site-audit-results-<timestamp>` artifact to get `site_audit_report.txt`.

## Run locally

```bash
npm install
node web-crawler.js https://example.com
```

## Requirements

- Node.js 20 or newer.
- Chrome/Chromium. Puppeteer downloads a compatible browser automatically; set the `CHROME_PATH` environment variable to use an existing browser instead.

## Configuration

Site-specific behaviour lives in [`web-crawler.js`](web-crawler.js):

- `ignoreErrorLinks` — explicit links to suppress from the error list.
- `ignoreErrorSubstrings` — substrings whose links are skipped during validation.
- `languages` — language variants that must exist for each English page.
- `limit` — concurrent link validations (default `50`).

## Project structure

```
web-crawler/
├── .github/workflows/run_web_crawler.yml
├── package.json
└── web-crawler.js
```
