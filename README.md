# BHARTI Python Flask Backend

Backend is Python Flask (not Node.js). It works with the existing static BHARTI website and the repository `umesh-kumar-meghwal/bharti`.

## Architecture
- Existing website remains on GitHub Pages: `https://bharti.webshakti.net.in`.
- Flask API/admin can be deployed as a separate Render Web Service.
- GitHub `data/*.json` files remain the source of truth; no external database is required.
- Admin changes commit JSON files through GitHub Contents API.
- GitHub Actions rebuilds changed detail pages and `sitemap.xml`.
- The existing static HTML remains as a fallback and SEO snapshot.

## Deploy Flask backend on Render
1. Extract this ZIP and push its contents to a **new private GitHub repository** (do not overwrite your existing BHARTI website repository).
2. Render → New → Web Service → connect this new backend repository. Runtime: Python. Build command: `pip install -r requirements.txt`. Start command: `gunicorn app:app --workers 2 --bind 0.0.0.0:$PORT --timeout 60`.
3. Add environment variables:

| Key | Value |
|---|---|
| `GITHUB_OWNER` | `umesh-kumar-meghwal` |
| `GITHUB_REPO` | `bharti` |
| `GITHUB_BRANCH` | `main` |
| `GITHUB_TOKEN` | Fine-grained GitHub PAT with Contents Read and Write on only `bharti` repo |
| `ADMIN_PASSWORD` | A strong, unique admin password |
| `SESSION_SECRET` | Random secret, at least 32 characters |
| `FRONTEND_ORIGIN` | `https://bharti.webshakti.net.in` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `None` |

4. Deploy. Test `https://YOUR-SERVICE.onrender.com/api/health`.
5. Admin panel: `https://YOUR-SERVICE.onrender.com/admin`.

You can also use the included `render.yaml` Blueprint, then enter the three secret values in Render. Do not expose `GITHUB_TOKEN`, `ADMIN_PASSWORD` or `SESSION_SECRET` in frontend files.

## Connect the existing BHARTI frontend
Copy these files from this ZIP into your **existing website repository**:

- `github-workflow/.github/workflows/rebuild-site.yml` → `.github/workflows/rebuild-site.yml`
- `frontend-integration/enable-incremental-build.js` → `scripts/enable-incremental-build.js`
- `frontend-integration/live-api.js` → `assets/js/live-api.js`

In `scripts/templates.js`, find the existing script tags in `layout()`:

```html
<script src="/assets/js/render.js" defer></script>
<script src="/assets/js/app.js" defer></script>
```

Insert between them (replace the hostname with your Render service URL):

```html
<script>window.BHARTI_API_BASE = 'https://YOUR-SERVICE.onrender.com';</script>
<script src="/assets/js/live-api.js" defer></script>
```

Commit and push to `main`. The workflow will apply the safe incremental builder patch, build pages, generate the sitemap, and preserve the pre-existing detail HTML files. The frontend API bridge refreshes listing cards; static HTML remains visible if the API is unavailable.

## Admin panel styling (Tailwind CSS)
The admin UI (`templates/admin.html`) uses Tailwind CSS v4. The compiled stylesheet is committed at `static/admin.css`, so Render needs **no Node build step**.

Only when you change classes/styles in `templates/admin.html` or `assets/admin.src.css`:

```bash
npm install          # first time only
npm run build:css    # regenerates static/admin.css
```

Local run (http, no HTTPS):

```bash
pip install -r requirements.txt
COOKIE_SECURE=false SESSION_SECRET=any-long-random-string ADMIN_PASSWORD=test GITHUB_TOKEN=... python app.py
# open http://localhost:5000/admin
```

## Supported public API
- `GET /api/health`
- `GET /api/public/jobs`
- `GET /api/public/results`
- `GET /api/public/admit-cards`
- `GET /api/public/answer-keys`
- `GET /api/public/admissions`
- `GET /api/public/scholarships`
- `GET /api/public/syllabus`
- `GET /api/public/categories`

## Admin API
- `POST /api/auth/login` JSON `{ "password": "..." }`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/admin/items?type=jobs`
- `POST /api/admin/items?type=jobs` JSON `{ "item": { "title": "...", "slug": "..." } }`
- `PUT /api/admin/items?type=jobs` JSON `{ "oldSlug": "old-slug", "item": { ... } }`
- `DELETE /api/admin/items?type=jobs&id=slug` archives the record as Closed; it does not remove the old URL.
- `DELETE /api/admin/items?type=jobs&id=slug&mode=permanent` removes the record from `data/jobs.json` for good (an already generated HTML page in the website repo must be removed separately).

Editable types: `jobs`, `results`, `admit-cards`, `answer-keys`, `admissions`, `scholarships`, `syllabus`.

## Important
- Saving means GitHub accepted the JSON commit. Wait for the GitHub Actions run and GitHub Pages deployment before expecting the generated page and sitemap update to be public.
- This Flask backend does not run on GitHub Pages; GitHub Pages is static hosting. Deploy the Flask service separately (Render or another Python WSGI host).
- Keep vacancy dates, numbers and official links verified from the relevant official notification.
