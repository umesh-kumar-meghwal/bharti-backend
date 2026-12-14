# BHARTI Vercel Backend + Admin Panel

This backend is designed for the uploaded BHARTI website repository `umesh-kumar-meghwal/bharti`.

## Architecture

- **Frontend:** existing GitHub Pages static site (`https://bharti.webshakti.net.in`).
- **Data source:** existing JSON files in the GitHub repo (`data/jobs.json`, `data/results.json`, etc.). GitHub remains the source of truth; no separate database subscription is required.
- **Backend:** Vercel serverless API. Public API reads JSON from GitHub. Admin API writes JSON back to GitHub using a private GitHub token.
- **Publishing:** a GitHub Actions workflow runs the site's existing builder in incremental mode, generates/updates static HTML detail pages and `sitemap.xml`, then commits generated files. Existing listing pages are preserved and their cards are refreshed through the public API bridge. This preserves crawlable SEO pages on GitHub Pages.
- **Admin:** `https://YOUR-VERCEL-PROJECT.vercel.app/admin`.

The static site is intentionally kept as a fallback. `frontend-integration/live-api.js` refreshes listing cards from the public API in the browser; the GitHub Actions build creates actual HTML detail pages and XML sitemap entries for search engines.

## 1. Deploy backend to Vercel

1. Extract this ZIP to a folder, for example `bharti-backend`.
2. Push this folder to a **new private GitHub repository** or import it into Vercel as its own project. Do not replace the existing `bharti` website repository with this backend.
3. In Vercel, create a project from the backend repository. Framework preset: **Other**. Root Directory: `./`.
4. Add these Environment Variables in Vercel (Production and Preview as appropriate):

| Variable | Value |
|---|---|
| `GITHUB_OWNER` | `umesh-kumar-meghwal` |
| `GITHUB_REPO` | `bharti` |
| `GITHUB_BRANCH` | `main` |
| `GITHUB_TOKEN` | Fine-grained GitHub PAT with **Contents: Read and write** for only the `bharti` repository |
| `ADMIN_PASSWORD` | A long, unique admin password (do not reuse your GitHub password) |
| `SESSION_SECRET` | A random secret of at least 32 characters |
| `SITE_ORIGIN` | `https://bharti.webshakti.net.in` |
| `FRONTEND_ORIGIN` | `https://bharti.webshakti.net.in` |

5. Redeploy after adding environment variables.
6. Test `https://YOUR-VERCEL-PROJECT.vercel.app/api/health`.
7. Open `https://YOUR-VERCEL-PROJECT.vercel.app/admin` and log in with `ADMIN_PASSWORD`.

Generate a random `SESSION_SECRET` locally with Node:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**Security:** Never put `GITHUB_TOKEN`, `ADMIN_PASSWORD`, or `SESSION_SECRET` in frontend HTML/JavaScript or commit them to GitHub. Use a fine-grained PAT restricted to this one repository. Rotate it if it is ever exposed.

## 2. Add automatic rebuild workflow to the existing website repository

**Important compatibility fix:** your uploaded ZIP has only 6 job records in `data/jobs.json`, but many more existing HTML pages in `jobs/`. The existing full builder deletes detail pages and regenerates them from JSON. To avoid deleting those existing pages, this package uses an incremental build patch: it creates/updates pages represented in JSON and preserves every older HTML page and existing listing page.

Copy these files from this ZIP into the existing website repository at the matching paths:

- `github-workflow/.github/workflows/rebuild-site.yml` → `.github/workflows/rebuild-site.yml`
- `frontend-integration/enable-incremental-build.js` → `scripts/enable-incremental-build.js`
- `frontend-integration/live-api.js` → `assets/js/live-api.js`

Commit and push it. The workflow uses the existing website scripts (after applying the safe incremental patch):

```bash
npm ci
npm run build:css
BHARTI_INCREMENTAL=1 node scripts/build.js
node scripts/generate-sitemap.js
node scripts/verify.js
```

The workflow runs after data JSON changes on `main`, incrementally generates/updates detail pages from the JSON data, preserves existing pages, and updates `sitemap.xml`. It only commits generated files if there are changes. Check the **Actions** tab in GitHub for the run status.

## 3. Enable browser listing refresh from API

The workflow copy list above includes `frontend-integration/live-api.js` → `assets/js/live-api.js`. In `scripts/templates.js`, find the existing script includes near the bottom of `layout()`:

```html
<script src="/assets/js/render.js" defer></script>
<script src="/assets/js/app.js" defer></script>
```

Add the API base configuration and bridge after `render.js` and before `app.js`:

```html
<script>window.BHARTI_API_BASE = 'https://YOUR-VERCEL-PROJECT.vercel.app';</script>
<script src="/assets/js/live-api.js" defer></script>
```

Replace `YOUR-VERCEL-PROJECT` with your real Vercel deployment hostname. Do not include `/api` at the end. Then commit and push. If the API is unavailable, the existing static HTML remains visible.

## 4. API routes

Public read-only endpoints:

- `GET /api/health`
- `GET /api/public/jobs`
- `GET /api/public/results`
- `GET /api/public/admit-cards`
- `GET /api/public/answer-keys`
- `GET /api/public/admissions`
- `GET /api/public/scholarships`
- `GET /api/public/syllabus`
- `GET /api/public/categories`

Admin endpoints (session cookie required):

- `POST /api/auth/login` with `{ "password": "..." }`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/admin/items?type=jobs`
- `POST /api/admin/items?type=jobs` with `{ "item": { ... } }` to create
- `PUT /api/admin/items?type=jobs` with `{ "item": { ... } }` to update an existing slug
- `DELETE /api/admin/items?type=jobs&id=existing-slug` (soft-archives the record by setting status to Closed; it does not erase the URL)

Supported editable types: `jobs`, `results`, `admit-cards`, `answer-keys`, `admissions`, `scholarships`, `syllabus`.

## 5. Important publishing behavior

- Admin save commits the matching `data/*.json` file to the `main` branch. Archive marks a record Closed so its URL is preserved.
- GitHub Actions then regenerates HTML pages and `sitemap.xml` automatically.
- A successful API save means the data was committed; it does **not** mean the public website has finished deploying. Wait for the GitHub Actions run and Pages deployment to complete.
- Existing `scripts/generate-sitemap.js` includes all indexable HTML files and currently adds `<lastmod>` dates. This is valid; `<lastmod>` is optional in the sitemap protocol.
- Keep all real vacancy facts and official URLs verified from the department's notification. Demo/example records should never be published as real vacancies.

## 6. Troubleshooting

- `401 Admin login required`: log in again; sessions expire after 8 hours.
- `GitHub read/save failed`: check PAT access, owner/repo/branch variables, and repository permissions.
- API `500` environment variables incomplete: set all required variables and redeploy.
- Admin save succeeded but site is unchanged: check GitHub Actions for a failed build/verification step. Fix the workflow/build error before retrying.
- Browser listings stay on static data: verify the `BHARTI_API_BASE` hostname and browser Network tab; confirm `FRONTEND_ORIGIN` matches the exact site origin.
"# bharti-backend" 
