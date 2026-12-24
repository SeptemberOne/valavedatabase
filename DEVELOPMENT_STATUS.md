# Valve Database — Development Status & Handover

> **Assessment Date:** 2026-12-24  
> **Repository:** `SeptemberOne/valavedatabase` (`https://github.com/SeptemberOne/valavedatabase.git`)  
> **Local Path:** `C:\ValveDatabase`  
> **Production Domain:** `https://valvedatabase.uk` (Cloudflare Worker `septemberone`)  
> **Branch:** `main` (tracks `origin/main`)  
> **HEAD Commit:** `6b34a2d` — *feat: add custom archive badge colours* (2026-12-22)

---

## 1. Architecture Overview

Valve Database is a self-contained vanilla HTML/CSS/JS web application served by a **Cloudflare Worker** with **Workers Static Assets** (`ASSETS` binding, `run_worker_first = true`) and a **Cloudflare KV** namespace (`NEWS_KV`).

There is **no build step**, **no bundler**, and **no `package.json`**.

| Component | File(s) | Purpose |
| --- | --- | --- |
| Public Website | `index.html` (9,038 lines, ~424 KB) | Single-file bilingual (HU/EN) frontend: Archive directory (table & cards views), Timeline (`/timeline`), News feed, Dossier modal, Mini-game, GabeN Sanctum, Winter snowfall, Background audio |
| Admin Login | `admin-login.html` (256 lines) | Password-protected login form served at `/admin` when unauthenticated |
| Admin Dashboard | `admin-dashboard.html` (2,280 lines) | Statistics, Category Manager, Archive Content Manager (CRUD, drag-and-drop reorder, custom badge colours), Winter Effects controls |
| Worker / API | `worker.js` (1,692 lines) | Request routing, security gating, KV persistence, session auth, static asset serving, `/ads.txt` override |
| Archive Seed | `archive-seed.js` (751 lines) | Initial 61 archive entries; one-time fallback migration into `NEWS_KV` (`archive_items`) |
| Static Assets | `images/timeline/` (9 files), `audio/bgm.mp3` (~16.6 MB) | Timeline imagery and background music |
| Cloudflare Config | `wrangler.toml`, `.assetsignore`, `.gitignore` | Worker config, KV binding, excluded assets |

---

## 2. Git History Snapshot

Only `main` exists (no feature branches):

1. `6b34a2d` (2026-12-22) — `feat: add custom archive badge colours` (`admin-dashboard.html`, `index.html`, `worker.js`)
2. `ac52798` (2026-12-11) — `feat: upgrade admin dashboard and refine winter snowfall` (26 files: admin dashboard, Worker APIs, archive seed, assets, timeline images, BGM)
3. `b8d0375` (2026-03-08) — `Fresh upload of website` (`index.html`, `cloudflare 1.png`, `cloudflare 2.png`)

---

## 3. Implemented Functionality

### Public Website (`index.html`)
- **Archive Directory:** Loads dynamically from `GET /api/archive` with category filters, table/card views, custom HEX badge colours, dossier modal, and download counters (`GET/POST /api/downloads`).
- **Interactive Timeline:** Accessible via `/` and `/timeline`, using local imagery in `images/timeline/`.
- **News Feed:** Reads from `GET /api/news`; includes an inline **Add News** modal (`POST/DELETE /api/news`) authenticated by legacy `ADMIN_PIN`.
- **Community & Interactive Features:** Visitor counter (`/api/visitors`), mini-game global high score (`/api/highscore`), GabeN Sanctum click counter (`/api/gaben`), BGM audio player (`audio/bgm.mp3`), and Hungarian/English language switching.
- **Winter Effects:** Global snowfall, snow accumulation, and optional public visitor toggle driven by `GET /api/winter-settings`.
- **Monetisation:** Google AdSense script and hardcoded `/ads.txt` route in `worker.js`.

### Admin Dashboard (`/admin`, `admin-dashboard.html`)
- **Session Auth:** `POST /api/admin/login` verifies `env.ADMIN_PASSWORD` via constant-time SHA-256 comparison, sets an `HttpOnly`, `SameSite=Lax` cookie (`valve_admin_session`, `Secure` on HTTPS, 24h TTL stored in `NEWS_KV`), with IP rate limiting (5 attempts / 15 min). `POST /api/admin/logout` clears the session.
- **Archive Statistics (`GET /api/admin/stats`):** Total downloads, total entries, category distribution bars, and 5 most recently added entries.
- **Category Management (`/api/admin/categories`):** Create, edit (including identifier migration across items), and delete categories (with move-or-delete handling for non-empty categories). System category `all` (`Összes`) is protected.
- **Archive Content Manager (`/api/admin/archive`, `/api/admin/archive/reorder`):** Create, edit, delete entries, duplicate-submission guard (10s window), drag-and-drop and touch reordering plus up/down buttons, custom HEX badge colour picker with presets and live preview.
- **Winter Effects Management (`/api/admin/settings`):** Toggle global snowfall, snow accumulation, and public visitor snowfall toggle.

### Worker API Endpoints (`worker.js`)
- **Public:** `GET /api/archive`, `GET /api/winter-settings`, `GET/POST /api/downloads`, `GET/POST /api/visitors`, `GET/POST /api/highscore`, `GET/POST /api/gaben`, `GET /ads.txt`
- **Legacy PIN Auth:** `GET/POST/DELETE /api/news` (`x-admin-pin` or `body.pin`)
- **Session Auth (`/api/admin/*`):** `login`, `logout`, `settings`, `stats`, `archive`, `archive/reorder`, `categories`
- **Static & Protected Paths:** Blocks `/.`, `/worker.js`, `/wrangler.toml`, `/archive-seed.js`, and `*.backup` with `404`; redirects `/admin-login.html` and `/admin-dashboard.html` to `/admin`.

---

## 4. Known Limitations & Technical Debt

1. **Legacy PIN Auth on `/api/news`:** News management still lives in `index.html` using a PIN header and a hardcoded fallback string in `worker.js` when `env.ADMIN_PIN` is unset. It is not integrated into `admin-dashboard.html`'s session auth.
2. **Unrestricted Public `POST` Endpoints:** `/api/highscore`, `/api/visitors`, `/api/gaben`, and `/api/downloads` use `access-control-allow-origin: *` with no rate limiting or CSRF protection.
3. **One-Time Archive Seeding:** `archive-seed.js` is only loaded into `NEWS_KV` when `archive_items` is absent. Changes to `archive-seed.js` will not affect already-populated KV namespaces.
4. **Monolithic Frontend:** `index.html` is 9,038 lines (~424 KB) containing HTML, CSS, and JS in one file.
5. **Non-Runtime Files Not in `.assetsignore`:** `Snow Demo.html`, `cloudflare 1.png`, and `cloudflare 2.png` are not listed in `.assetsignore` and will be bundled into static assets on deploy.
6. **Large Audio Asset:** `audio/bgm.mp3` is ~16.6 MB (under Cloudflare Workers Static Assets' 25 MiB per-file limit, but worth watching for bandwidth/load time).
7. **Missing Tooling / Docs:** No `package.json`, no automated tests, no CI/CD workflow (`.github/workflows/`), and no `README.md`.
8. **Legacy Utility Files:** `build_site.js` is a no-op status logger; `extract.js` and `items*.json` / `recovered_articles.json` are legacy extraction artifacts.
9. **Local `.dev.vars` Not Present:** `POST /api/admin/login` returns `503` locally until `ADMIN_PASSWORD` is configured in `.dev.vars`.
10. **GitHub Repo Naming:** Repository is spelled `SeptemberOne/valavedatabase`.

---

## 5. Local Development Environment

Verified on 2026-12-24:

| Tool | Version / Status |
| --- | --- |
| Git | `2.56.1` (`gh auth setup-git` configured) |
| GitHub CLI (`gh`) | `2.108.0` (authenticated as `SeptemberOne`) |
| Node.js / npm | `v26.15.1` / `11.21.3` |
| Cloudflare Wrangler | `4.177.0` (global install with `esbuild` & `workerd`) |
| VC++ Redistributable (x64) | `14.52.37029.0` |
| Local Dev Server | Running at `http://127.0.0.1:8787` (`GET /api/archive` -> `200 OK`) |
| `.dev.vars` | Not created yet (required only for local `/admin` login) |
| Git Author (`user.name`/`email`) | Not set globally yet (set before first commit) |

### Starting Locally
```powershell
cd C:\ValveDatabase
wrangler.cmd dev --local --port 8787
```

### Optional Local Admin Secrets (`.dev.vars`)
Create `C:\ValveDatabase\.dev.vars` (git-ignored and asset-ignored) and restart Wrangler:
```ini
ADMIN_PASSWORD=your_local_dev_password
ADMIN_PIN=your_local_news_pin
```

---

## 6. Deployment Files & Workflow

### Required for Production Deployment
- `wrangler.toml` (Worker `septemberone`, `NEWS_KV` binding ID `2323d09c58d24a288af36bea9400dbf4`)
- `worker.js`
- `archive-seed.js` (imported by `worker.js`)
- `index.html`, `admin-login.html`, `admin-dashboard.html`
- `ads.txt`
- `images/timeline/*` (9 files)
- `audio/bgm.mp3`
- `.assetsignore` (controls what is excluded from uploaded static assets)

### Production Secrets (Cloudflare Dashboard / Wrangler)
- `ADMIN_PASSWORD` (required for `/admin` login)
- `ADMIN_PIN` (optional; overrides fallback for `/api/news`)

### Ignored / Non-Deployment Files
- `.gitignore`: `.dev.vars`, `.env`, `.env.*`, `.wrangler/`, `node_modules/`, `*.backup`
- `.assetsignore`: `.dev.vars`, `.wrangler`, `.git`, `.gitignore`, `.assetsignore`, `worker.js`, `wrangler.toml`, `archive-seed.js`, `index.html.backup`, `build_site.js`, `extract.js`, `items.json`, `items_enriched.json`, `recovered_articles.json`, `_Wrangler code to update site via powershell.txt`

### Deployment Command (Reference Only — Run Only When Explicitly Requested)
Documented in `_Wrangler code to update site via powershell.txt`:
```powershell
npx wrangler deploy --assets=.
```

### Git Workflow
1. Pull first: `git pull --ff-only origin main`
2. Develop & test locally with `wrangler.cmd dev --local --port 8787`
3. Review: `git status` and `git diff`
4. Commit: `git add <files>` && `git commit -m "feat: ..."`
5. Push only when approved: `git push origin main`
