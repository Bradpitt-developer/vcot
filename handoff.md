# Handoff — Silai Saathi (`Employee-Management`)

Last updated: 2026-12-09

## 1. Project overview

**Silai Saathi** is an employee and production management app for a small
cloth-manufacturing factory. Petticoat and RMG managers record daily stitching
work; the factory admin manages managers, employees, operations, production
lots, and reports.

| Web admin | `https://admin.vcotstitchindustries.com` — React/Vite SPA in `web-admin/`, served as static files from `/home/vcotstitchindust/public_html/admin` on `server.systaio.com` |

| Layer | Technology |
| --- | --- |
| Mobile app (`mobile/`) | Expo SDK 57, React Native 0.86, React Navigation 7, TypeScript |
| API (`backend/`) | Node.js 20, Express 5, TypeScript |
| Database | Supabase/PostgreSQL (API connects as table owner; RLS enabled with no public policies) |
| Auth | bcrypt hashes + JWT bearer tokens; roles: `admin`, `manager` |
| Device session | Expo AsyncStorage |
| Production API URL | `https://api.vcotstitchindustries.com` |

The mobile app never connects to Supabase directly — all reads/writes go through
the Express API. Preview (demo) mode is local-only and is not production auth.

Repository: `https://github.com/Bradpitt-developer/vcot.git`, branch `main`.
Local checkout: `F:\Employee-Management`.
Current deployed commit: `679feaf` (`Add web admin dashboard with full admin controls`).

Key entry points:

- `mobile/src/screens/auth/AdminLoginScreen.tsx` — "Sign in as admin" screen.
- `mobile/src/screens/admin/AdminStaffScreen.tsx` — People → Employees. The
  task/operation button opens "Assign tasks & rename", which saves both the
  employee name and their operations with one `PATCH /admin/employees/:id`.
- `web-admin/` — browser admin console (Dashboard, People, Work entries, Reports, Manage Lots, Manage Admins) using the same API.
- `mobile/app.config.ts` — splash screen uses the `expo-splash-screen` plugin
  with the app's `SS` icon on white; fixes the default Expo splash in APKs.
- `mobile/src/context/AuthContext.tsx` — session handling.
- `mobile/src/services/live.ts` — HTTP client; shows server errors in the UI.
- `backend/src/routes/auth.ts` — `/auth/admin/login`, `/auth/manager/login`, `/auth/me`.
- `backend/src/app.ts` — middleware, CORS, rate limits, error handler.
- `backend/deploy/` — Nginx and cPanel/Apache reverse-proxy examples.

## 2. Servers

### 2.1 Primary server — AWS EC2 `silai-saathi-production` (migrated 2026-12-24)

| Item | Value |
| --- | --- |
| Instance | `i-03911e116cefb02c` (`silai-saathi-production`), `ap-south-1` Mumbai |
| Elastic IP | `16.4.179.210` |
| OS | Ubuntu 24.04 LTS, `t3.micro` (2 vCPU / 1 GB RAM + 2 GB swap), 30 GB gp3 |
| Web server | Nginx 1.24 + Let's Encrypt HTTPS (`certbot`, auto-renew) |
| Node.js / npm | v20.20.2 / 10.8.2 |
| Process manager | systemd `silai-saathi-api` on port 4000 |
| SQL | PostgreSQL 16 on `127.0.0.1:5432`, database `silai_saathi` |
| SSH (from this Windows machine) | key `C:\Users\CHAND\.ssh\pango-server.pem`, user `ubuntu` (passwordless `sudo`) |

This host serves both `api.vcotstitchindustries.com` (reverse proxy to
`127.0.0.1:4000`) and `admin.vcotstitchindustries.com` (static React SPA in
`/var/www/admin`). The API code is cloned from GitHub at
`/home/ubuntu/silai-saathi`; the production `.env` is
`/home/ubuntu/silai-saathi/backend/.env` (mode 600).

**Legacy host:** `server.systaio.com` (`66.116.242.64`, key `pango-deploy`,
also the owner-designated AI-model server) previously ran this app. Its Apache
vhosts for `api.` and `admin.` now proxy to `https://16.4.179.210/` so any
client with a cached DNS record still reaches AWS with no split data. It can be
decommissioned after DNS caches expire (up to 4 hours).

Paths on this server:

| Path | Purpose |
| --- | --- |
| `/home/vcotstitchindust/silai-saathi` | Git checkout of this repo (`main`) |
| `/home/vcotstitchindust/silai-saathi/backend` | API source and build (`npm run build` → `dist/`) |
| `/home/vcotstitchindust/silai-saathi/backend/.env` | Production secrets (mode 600, never committed) |
| `/etc/systemd/system/silai-saathi-api.service` | systemd unit; runs `node dist/server.js` as `vcotstitchindust`, port 4000 |
| `/root/deploy-silai-saathi.sh` | Pull + build + restart + health-check script |
| `/home/vcotstitchindust/public_html/public_api/.htaccess` | cPanel document root for the API domain (legacy rewrite rule) |
| `/etc/apache2/conf.d/userdata/{std,ssl}/2_4/vcotstitchindust/api.vcotstitchindustries.com/proxy.conf` | Apache reverse proxy to `127.0.0.1:4000` (added 2026-12-09) |

Services observed on this server (2026-12-09):

| Service | Managed by | Port | Notes |
| --- | --- | --- | --- |
| `silai-saathi-api` | systemd | 4000 | This project's API; `active` |
| pango backend / frontends | PM2 | 4100 / 3100 / 3101 | Unrelated apps owned by `pangoapparels` |
| land-app | PM2 | 3000 | Unrelated app |
| Apache | systemd | 80/443 | Reverse proxy for the API domain |
| PostgreSQL | systemd | 5432 | Local database server |

### 2.2 Secondary / pango server — `129.121.186.158`

| Item | Value |
| --- | --- |
| Hostname | `hal-server-887417` (`129.121.186.158`) |
| OS | Ubuntu, nginx + PM2 + PostgreSQL 18 |
| SSH (from this Windows machine) | key `C:\Users\CHAND\.ssh\pagal-deploy`, user `root` |
| Apps present | `/var/www/Meet-App`, `/var/www/Land-App` (separate GitHub repos) |
| Silai Saathi checkout | **None** |

This server is **not part of the Silai Saathi deployment**. It was checked on
2026-12-09 and the owner confirmed it should be skipped.

## 3. AI-model server notes (`server.systaio.com`)

- Designated host: `server.systaio.com` (`66.116.242.64`), the legacy host
  (section 2.1). SSH as root with the `pango-deploy` key.
- At the time of this handoff **no AI/LLM model service was running or
  configured on this host** — no Ollama/llama.cpp/Python inference service was
  found in running services, listening ports, or PM2. It is a general-purpose
  cPanel VPS (AlmaLinux 9.9, Node 20, PostgreSQL, Apache, ~50% RAM used).
- The local Windows machine has only experimental Ollama usage
  (`qwen2.5vl:7b`, `nomic-embed-text`) and a Groq API test; none of that is
  deployed to the server.
- To put an AI model on this server, the owner still needs to decide: model
  runtime (Ollama / llama.cpp / Python), model name, port, whether it needs
  GPU, and whether it is exposed publicly or only on `127.0.0.1`. Keep it
  behind Apache/HTTPS and do not expose raw model ports to the internet.
- When an AI service is added, record here: systemd unit name, working
  directory, port, model cache path, and health-check URL.

## 4. Deployment runbook

### From Windows (push)

The cached GitHub account `SystAIO` has **no write access** to
`Bradpitt-developer/vcot`. The repository is configured with a push URL that
uses the `Bradpitt-developer` account, so a normal `git push origin main` works.
Never commit `.env` files or tokens.

```powershell
cd F:\Employee-Management
npm run check
git add <files>
git commit -m "..."
git push origin main
```

### On `server.systaio.com` (deploy)

```bash
ssh -i ~/.ssh/pango-deploy root@server.systaio.com 'bash /root/deploy-silai-saathi.sh'
```

The script pulls `main` as `vcotstitchindust`, runs `npm ci --include=dev`,
`npm run build`, restarts `silai-saathi-api`, and waits for `/health`.

Manual equivalent:

```bash
cd /home/vcotstitchindust/silai-saathi
git pull --ff-only origin main
cd backend && npm ci --include=dev && npm run build
systemctl restart silai-saathi-api
curl http://127.0.0.1:4000/health
```

Useful checks:

```bash
systemctl status silai-saathi-api --no-pager
journalctl -u silai-saathi-api -n 80 --no-pager
curl https://api.vcotstitchindustries.com/health
```

Apache proxy config changes require:

```bash
/usr/local/cpanel/scripts/rebuildhttpdconf
apachectl -t
/usr/local/cpanel/scripts/restartsrv_httpd
```

## 5. Incident fixed on 2026-12-09

**Symptom:** admin sign-in showed "Request failed. Please try again."

**Cause:** every request to `api.vcotstitchindustries.com` returned an Apache
HTML `403 Forbidden`. cPanel/EasyApache no longer permits the `[P]` proxy flag
in `.htaccess`:

```
mod_rewrite: proxy [P] flag is not permitted in per-directory context ... Returning 403
```

The app received HTML instead of JSON and hid the real error behind a generic
message. The Node API itself was healthy on `127.0.0.1:4000`.

**Fix:**

1. Added cPanel userdata includes for both HTTP and HTTPS vhosts with
   `ProxyPass` / `ProxyPassReverse` to `http://127.0.0.1:4000`, excluding
   `/.well-known/acme-challenge/`. Template committed at
   `backend/deploy/cpanel-apache-proxy.conf.example`.
2. Rebuilt Apache config and restarted httpd.
3. Improved `mobile/src/services/live.ts` so non-JSON/empty server responses
   produce a real error message instead of the generic one.
4. Pushed commit `43e00af`, pulled and rebuilt on `server.systaio.com`.

**Verified:** `/health` → `200 {"status":"ok","database":"connected"}`;
`POST /auth/admin/login` → `200` with token and admin user;
`PATCH /admin/employees/:id` with `{ name, operationIds }` → `200` with the
updated employee, so the new rename field works against production.

## 6. Open items / cautions

- The improved mobile error text is in source only — an EAS/APK rebuild is
  needed for installed apps to show it. Sign-in works without a rebuild.
- `npm ci` during deployment reported 8 dependency advisories (6 moderate,
  2 high); review with `npm audit` before the next release.
- Keep cPanel userdata proxy include files in place; a cPanel vhost rebuild
  preserves them. Do not re-add `RewriteRule ... [P]` to `.htaccess`.
- Production `.env` holds `DATABASE_URL`, `JWT_SECRET`, and admin settings.
  Never copy it into the repo, a mobile build, or this document.
