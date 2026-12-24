# Handoff — Silai Saathi (`Employee-Management`)

Last updated: 2026-12-24

## 1. Project overview

**Silai Saathi** is an employee and production management app for a small
cloth-manufacturing factory. Petticoat and RMG managers record daily stitching
work; the factory admin manages managers, employees, operations, production
lots, work entries, and reports.

| Layer | Technology |
| --- | --- |
| Mobile app (`mobile/`) | Expo SDK 57, React Native 0.86, React Navigation 7, TypeScript |
| Web admin (`web-admin/`) | React 19 + Vite + React Router, served as a static SPA |
| API (`backend/`) | Node.js 20, Express 5, TypeScript |
| Database | PostgreSQL 16 on the AWS instance (database `silai_saathi`) |
| Auth | bcrypt hashes + JWT bearer tokens; roles: `admin`, `manager` |
| Main-admin access | Extra password (`ADMIN_MASTER_PASSWORD`) required for Manage Lots / Manage Admins; remembered like the admin session, cleared on logout or "Lock" |
| Device/browser session | AsyncStorage (mobile), `localStorage` (web, shared across tabs) |
| Production domains | `https://api.vcotstitchindustries.com`, `https://admin.vcotstitchindustries.com` |

All reads/writes go through the Express API. Preview (demo) mode in the mobile
app is local-only and is not production auth.

Repository: `https://github.com/Bradpitt-developer/vcot.git`, branch `main`.
Local checkout: `F:\Employee-Management`.
Current deployed commit: `f984166` (`Remove Area from Manage Lots displays`; earlier deploys: `1b358fe` removed the Area input from Add work production workflow and made meter, width, panel and quantity compulsory, `467db9f` allowed duplicate bale numbers within a sheet, `dcc2de1` redesigned the transport PDF, split downloads and added sheet ID lookup, `6d8b408` added bale inputs to entry forms, `e87ad22` used 6-digit numeric bale numbers, `cfe7fda` moved the transport report PDF to admin reports and added the Manage options tab, `e50669e` fixed the `/manager/transport` mount, `7217c1b` added transport sheets, manager assignments and activity history).

Key entry points:

- `mobile/src/screens/auth/AdminLoginScreen.tsx` — "Sign in as admin".
- `mobile/src/screens/admin/AdminStaffScreen.tsx` — People; "Assign tasks & rename" saves name + operations via `PATCH /admin/employees/:id`.
- `mobile/src/screens/admin/AdminManageLotsScreen.tsx`, `AdminManageAdminsScreen.tsx` — dedicated full-screen password-gated pages.
- `mobile/src/services/mainAdmin.ts` — remembers main-admin access in AsyncStorage; cleared by `AuthContext.signOut`.
- `mobile/app.config.ts` — `expo-splash-screen` plugin with the custom `SS` icon.
- `mobile/src/services/live.ts` — HTTP client; surfaces real server errors.
- `web-admin/src/api.ts`, `src/App.tsx`, `src/pages/*` — browser admin console (Dashboard, People, Work entries, Reports, Manage Lots, Manage Admins).
- `backend/src/app.ts` — CORS (allows `https://admin.vcotstitchindustries.com`, includes `x-admin-manage-password`), rate limits, error handler.
- `backend/src/routes/admin.ts` — all admin endpoints with pagination (`limit`/`offset`/`hasMore`), lot-number validation, and work-entry sync on lot edits.

## 2. Servers

### 2.1 Primary server — AWS EC2 `silai-saathi-production` (migrated 2026-12-24)

| Item | Value |
| --- | --- |
| Instance | `i-03911e116cefb02c` (`silai-saathi-production`), `ap-south-1` Mumbai |
| Elastic IP | `16.4.179.210` |
| Free tier / cost | `t3.micro` + 30 GB gp3 + 750 hrs public IPv4 (12 months free from account creation); ~$14/month after free tier, offset by $100 credits (183 days remaining at migration) |
| OS / size | Ubuntu 24.04 LTS, 2 vCPU / 1 GB RAM + **2 GB swap**, 30 GB gp3 |
| Web server | Nginx 1.24 + Let's Encrypt HTTPS via `certbot` (auto-renew) |
| Node.js / npm | v20.20.2 / 10.8.2 (NodeSource) |
| Process manager | systemd `silai-saathi-api` on port 4000 |
| SQL | PostgreSQL 16 on `127.0.0.1:5432`, database `silai_saathi`, role `silai_app` |
| SSH (from this Windows machine) | key `C:\Users\CHAND\.ssh\pango-server.pem`, user `ubuntu` (passwordless `sudo`) |

What was set up on AWS:

- Installed Node 20, PostgreSQL 16, Nginx, Certbot, and a 2 GB swap file.
- Restored a final `pg_dump` from the old server with `pg_restore` — exact row
  counts verified: 5 staff users, 65 employees, 17 operations, 484 lots,
  1,161 work entries.
- Cloned `Bradpitt-developer/vcot.git` to `/home/ubuntu/silai-saathi`; copied
  production `.env` to `/home/ubuntu/silai-saathi/backend/.env` (mode 600).
- Built the backend (`npm ci && npm run build`) and started the systemd service.
- Built `web-admin` and deployed `dist/` to `/var/www/admin` (SPA fallback in `.htaccess`/Nginx `try_files`).
- Nginx server blocks in `/etc/nginx/sites-available/silai-saathi`:
  - `api.vcotstitchindustries.com` → `proxy_pass http://127.0.0.1:4000`
  - `admin.vcotstitchindustries.com` → root `/var/www/admin`
- Certbot issued a single certificate for both domains; HTTP redirects to HTTPS.
- Security group allows SSH from the owner's IP, HTTP 80 and HTTPS 443 from anywhere.
- Automated EBS snapshots disabled (free tier / cost control).

Useful AWS commands:

```bash
ssh -i ~/.ssh/pango-server.pem ubuntu@16.4.179.210
cd /home/ubuntu/silai-saathi && git pull --ff-only origin main
cd backend && npm ci && npm run build && sudo systemctl restart silai-saathi-api
cd ../web-admin && npm ci && npm run build && sudo cp -r dist/. /var/www/admin/
curl https://api.vcotstitchindustries.com/health
sudo certbot renew --dry-run
```

### 2.2 Legacy host — `server.systaio.com` (old app server; designated AI-model server)

| Item | Value |
| --- | --- |
| IP / OS | `66.116.242.64`, AlmaLinux 9.9, cPanel / EasyApache, Apache 2.4, 2 vCPU / 3.6 GiB RAM |
| SSH (from this Windows machine) | key `C:\Users\CHAND\.ssh\pango-deploy`, user `root` |
| Current role | Transitional proxy only; other apps (pango, land-app) still run here |

BigRock A records for `api.` and `admin.` now point to `16.4.179.210`. Because
the previous DNS TTL was 4 hours, the old Apache vhosts for both domains were
changed to proxy to `https://16.4.179.210/`, so clients with cached DNS still
reach AWS with no split writes. Once caches expire and the AWS setup is stable
24–48 hours, the old deployment can be decommissioned (leave the other apps and
SSH access intact).

### 2.3 Secondary / pango server — `129.121.186.158`

| Item | Value |
| --- | --- |
| Hostname | `hal-server-887417` (`129.121.186.158`) |
| OS | Ubuntu, nginx + PM2 + PostgreSQL 18 |
| SSH | key `C:\Users\CHAND\.ssh\pagal-deploy`, user `root` |
| Apps present | `/var/www/Meet-App`, `/var/www/Land-App` — **not** part of this project |

## 3. How the AI agent accesses the servers, and what is actually running

**The "AI model" here is the deployment/AI agent working on this project. It
connects by SSH with key pairs stored on the Windows workstation
(`C:\Users\CHAND\.ssh\`). No credentials are hardcoded in the repo, and
`*.pem` / `.env` are gitignored.**

| Server | SSH command from Windows | User | What the agent does there |
| --- | --- | --- | --- |
| AWS `silai-saathi-production` (`16.4.179.210`) | `ssh -i "$env:USERPROFILE\.ssh\pango-server.pem" ubuntu@16.4.179.210` | `ubuntu` (passwordless `sudo`; root SSH disabled) | **Primary production host**: pulls code from GitHub, builds backend + web admin, restarts `silai-saathi-api`, reloads Nginx, renews HTTPS, restores/inspects PostgreSQL. Key was copied from `F:\Employee-Management\pango-server.pem` into `.ssh` with restricted ACLs. |
| `server.systaio.com` (`66.116.242.64`) | `ssh -i "$env:USERPROFILE\.ssh\pango-deploy" root@server.systaio.com` | `root` | **Legacy host / owner-designated AI-model server**: still hosts unrelated pango/land apps; its Apache vhosts for `api.` and `admin.` now proxy to `https://16.4.179.210/` during DNS cache expiry. Agent takes final DB dumps and can be used later to deploy an AI model. |
| `129.121.186.158` (`hal-server-887417`) | `ssh -i "$env:USERPROFILE\.ssh\pagal-deploy" root@129.121.186.158` | `root` | Not used for this project (Meet-App / Land-App only). |

### Granting or revoking the agent's SSH access on `server.systaio.com`

The `pango-deploy` public key is authorized in `/root/.ssh/authorized_keys`:

```bash
# check
grep pango-deploy /root/.ssh/authorized_keys

# revoke only the agent's key
sed -i '/pango-deploy/d' /root/.ssh/authorized_keys
systemctl restart sshd
```

On AWS, access is controlled by the EC2 key pair `pango-server` and the
security group (SSH allowed only from the owner's IP).

### What is actually going on right now

1. **Live production is AWS.** `api.vcotstitchindustries.com` and
   `admin.vcotstitchindustries.com` both resolve to Elastic IP `16.4.179.210`.
   Nginx terminates HTTPS (Certbot) and serves the API (port 4000) and the
   static web admin (`/var/www/admin`). PostgreSQL 16 holds the full restored
   dataset.
2. **Old server is a transparent bridge, not primary.** Until the 4-hour DNS
   cache expires globally, any phone/browser still hitting `66.116.242.64` is
   proxied by Apache to AWS, so all reads/writes land on the AWS database.
3. **No AI/LLM inference service is running on either server.** The
   `server.systaio.com` designation is a placeholder for a future AI model;
   to deploy one, decide the runtime (Ollama / llama.cpp / Python), model,
   port, GPU needs, and exposure (prefer `127.0.0.1` behind Apache/HTTPS), then
   record its systemd unit, working directory, port, model cache path and
   health-check URL here. The Windows workstation only has local experimental
   Ollama usage (`qwen2.5vl:7b`, `nomic-embed-text`), not deployed anywhere.
4. **Other access:** GitHub pushes use the `Bradpitt-developer` push URL; EAS
   builds run via authenticated `eas-cli` (free monthly quota exhausted until
   2027-01-01). BigRock DNS is managed manually by the owner.

## 4. DNS and credentials

- DNS managed at **BigRock** (`dns1–4.bigrock.in`):
  - `api.vcotstitchindustries.com` A → `16.4.179.210`
  - `admin.vcotstitchindustries.com` A → `16.4.179.210`
- Android APK has `EXPO_PUBLIC_API_URL=https://api.vcotstitchindustries.com`
  baked in; no APK rebuild was needed for the AWS migration itself.
- Admin login (app + website): `admin` / `Admin@123`.
- Main admin password (Manage Lots / Manage Admins): `ADMIN_MASTER_PASSWORD`
  in `/home/ubuntu/silai-saathi/backend/.env`.
- These credentials were shared in chat during setup — rotate them in `.env`
  and restart the API when convenient.

## 5. Deployment runbook

Push from Windows (push URL uses the `Bradpitt-developer` GitHub account;
`.env` and `*.pem` are gitignored):

```powershell
cd F:\Employee-Management
npm run check
git add <files>
git commit -m "..."
git push origin main
```

Deploy to AWS:

```bash
ssh -i ~/.ssh/pango-server.pem ubuntu@16.4.179.210
cd /home/ubuntu/silai-saathi && git pull --ff-only origin main
cd backend && npm ci && npm run build && sudo systemctl restart silai-saathi-api
cd ../web-admin && npm ci && npm run build && sudo cp -r dist/. /var/www/admin/
```

Health checks:

```bash
curl https://api.vcotstitchindustries.com/health
curl -I https://admin.vcotstitchindustries.com/
systemctl status silai-saathi-api --no-pager
journalctl -u silai-saathi-api -n 80 --no-pager
```

Local build checks:

```powershell
npm run check
npm --prefix web-admin run build
```

APK builds:

```powershell
cd F:\Employee-Management\mobile
$env:EAS_SKIP_AUTO_FINGERPRINT='1'
eas build --platform android --profile preview --non-interactive
```

## 6. Incident history

### 2026-12-09 — admin login "Request failed. Please try again."
Apache on `server.systaio.com` rejected `.htaccess` `[P]` proxy rules with
HTTP 403, so the app got HTML instead of JSON. Fixed with cPanel userdata
`ProxyPass` includes (`backend/deploy/cpanel-apache-proxy.conf.example`) and
clearer mobile error handling.

### 2026-12-24 — AWS migration (zero data loss)
Full `pg_dump` from the old PostgreSQL database, restored on AWS with
`pg_restore`, exact row counts verified. DNS switched in BigRock, HTTPS issued
for both domains, old vhosts temporarily proxy to AWS during DNS cache expiry.

## 7. Open items / cautions

- **EAS free-plan build quota** was exhausted on 2026-12-24 and resets
  **2027-01-01**. The APK at commit `1c32bda` (https://expo.dev/artifacts/eas/_MXR7DHo4HCseF0NmjPYozXIdMtyX08gPV5AgAA2zHo.apk)
  already remembers main-admin access; mobile commit `8cffa86` (preserves saved
  bale numbers while editing a sheet) and the server deploy `dcc2de1` add the
  no-flash loading state, Transport sheets/report, assignment-gated manager
  access and updated on-screen text, so a new APK is needed after quota resets.
- **New tables on AWS** (`transport_names`, `transport_sheets`, `transport_entries`,
  `manager_assignments`, `activity_log`) were applied via `psql -f supabase/schema.sql`
  after a `pg_dump` backup in `/home/ubuntu/backups/`. Managers are locked down
  until an admin assigns `(work step, optional lot no.)` pairs on the website;
  add Transport Names and assignments before rolling out the new APK.
- **Transport Report** lives only in the admin website's Reports → *Transport Report*
  sub-tab, with two downloads: *Download Claimed PDF* and *Download Unclaimed PDF*
  (`GET /admin/transport/report/pdf?date=YYYY-MM-DD&section=claimed|unclaimed`,
  generated with `pdfkit`, multi-page with repeated headers). Columns in order:
  SL No., auto sheet start Date, Transport name, LR No., blank Starting date,
  NAG, blank Ending date, vertical bordered Bale No. cells, and Bales completed
  (`filled / NAG`). Mobile has a `Manage` bottom tab showing the `Transport` card
  directly (only when assigned), with sheets plus "Open saved sheet by ID"
  (`GET /manager/transport/sheets/by-serial/:serialId`, owner-only) to edit any
  saved sheet on a later day. The `transport_sheet_serial_seq` was reset to 1 on
  2026-12-24 after removing the two test sheets (#6, #7); the next sheet created is `Sheet #1`.
- **Admin credentials check:** an API login smoke test with `ADMIN_USERNAME` /
  `ADMIN_PASSWORD` from `backend/.env` returned 401 while the deployed database
  has a different admin password hash; verify/rotate `.env` before relying on
  automated admin login checks.
- After 24–48 hours of stable AWS operation, deactivate the old app deployment
  on `server.systaio.com` (stop `silai-saathi-api`, keep other apps).
- Set a CloudWatch **Billing Alarm at $1** and enable invoice emails in AWS.
- `npm ci` reports a few dependency advisories; review `npm audit` periodically.
- Production `.env` holds `DATABASE_URL`, `JWT_SECRET`, and admin passwords.
  Never commit it, ship it in a mobile build, or paste it in chat.
