# Conflict OSINT Framework

Full‑stack OSINT investigation platform with a FastAPI backend and a Vite + React (TypeScript) frontend. Designed for case-based investigations, quick username scanning, phone intelligence, and visualization.

## Architecture

- **Backend**: FastAPI (`backend/`) serving the REST API on port `5000` by default
- **Frontend**: Vite + React (`frontend/`) running on port `5173` by default and calling the backend API

## Prerequisites

- **Python**: 3.10–3.14
- **Node.js**: 18+ recommended (npm included)

## Run Locally (Recommended)

### 1) Backend (FastAPI)

From the repository root:

```bash
cd backend
python -m venv .venv
.\.venv\Scripts\activate
python -m pip install -r requirements.txt
python app.py
```

Backend defaults:

- API base: `http://localhost:5000`
- Health check: `GET http://localhost:5000/api/health`

### 2) Frontend (Vite + React)

Open a new terminal from the repository root:

```bash
cd frontend
npm install
npm run dev
```

Frontend defaults:

- App: `http://localhost:5173`

## Environment Variables

### Backend (`backend/.env`)

The backend loads environment variables from `backend/.env`.

Common variables:

- `ALLOWED_ORIGINS` (optional): Comma-separated list of allowed CORS origins  
  Default includes `http://localhost:5173` and `http://localhost:3000`
- `HOST` (optional): Host to bind (default `0.0.0.0`)
- `PORT` (optional): Port to bind (default `5000`)

Optional API keys (feature-dependent):

- `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_SITE_URL`, `OPENROUTER_APP_NAME`
- `INTELLIGENCEX_API_KEY`
- `HIBP_API_KEY`
- `SHODAN_API_KEY`
- `GOOGLE_API_KEY`

### Frontend (`frontend/.env`)

The frontend can be pointed at a specific backend URL using:

- `VITE_API_URL` (optional): e.g. `http://localhost:5000` or `http://localhost:5000/api`

If not set, the frontend uses `http://<current-host>:5000` during local development.

## Useful Commands

**Backend**

```bash
cd backend
python app.py
```

**Frontend**

```bash
cd frontend
npm run dev
npm run build
npm run preview
npm run typecheck
```

## Deploy Backend to VPS (systemd + nginx + Let’s Encrypt)

Production API URL: **`https://ossint.sigtrackapp.com`**

The app listens on **`127.0.0.1:8000`** only. nginx terminates TLS and reverse-proxies to uvicorn, so port **5000** on the VPS can stay in use by other services.

### 1) DNS

Create an **A** (and optional **AAAA**) record for `ossint.sigtrackapp.com` pointing at your VPS. Wait for propagation before requesting certificates.

### 2) First-time deploy on the server

On an Ubuntu/Debian VPS with sudo:

```bash
# Clone or copy this repository onto the VPS, then:
cd /path/to/conflict-osint-framework

# Optional: pre-create production env before first run
sudo mkdir -p /opt/osint-backend/backend
sudo cp deploy/env.production.example /opt/osint-backend/backend/.env
sudo nano /opt/osint-backend/backend/.env   # API keys + ALLOWED_ORIGINS

sudo bash scripts/deploy-backend.sh
```

Optional overrides:

```bash
sudo DEPLOY_DIR=/opt/osint-backend \
     DOMAIN=ossint.sigtrackapp.com \
     APP_PORT=8000 \
     SERVICE_USER=osint \
     CERTBOT_EMAIL=you@example.com \
     bash scripts/deploy-backend.sh
```

Use `SKIP_CERTBOT=1` if you only want HTTP (e.g. testing before DNS is ready).

The script installs packages, syncs `backend/` to `/opt/osint-backend`, creates a venv, installs the systemd unit and nginx site, obtains a Let’s Encrypt cert (when DNS is ready), and checks `/api/health`.

Redeploy after code changes by re-running the same script; it preserves `/opt/osint-backend/backend/.env` and `investigations.db`.

### 3) Frontend

Point the frontend at the public API:

```bash
# frontend/.env (or Vercel environment variable)
VITE_API_URL=https://ossint.sigtrackapp.com
```

Ensure that frontend origin is listed in backend `ALLOWED_ORIGINS`, then restart.

**Important:** `git pull` does **not** update `/opt/osint-backend/backend/.env` (that file is preserved on purpose). After adding new frontend origins, edit the live env on the VPS:

```bash
sudo nano /opt/osint-backend/backend/.env
```

Set (one line, no spaces needed, no trailing slashes, no `/login` path):

```bash
ALLOWED_ORIGINS=https://soko-osinit.vercel.app,https://prod-sigtrackweb.sigtrackapp.com,https://staging-sigtrackweb.sigtrackapp.com,https://conflict-osint-framework.vercel.app,http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000
```

Then:

```bash
sudo systemctl restart osint-backend
# Confirm origins loaded:
sudo journalctl -u osint-backend -n 30 --no-pager | grep CORS
```

Quick CORS preflight check from your laptop:

```bash
curl -i -X OPTIONS "https://ossint.sigtrackapp.com/api/health" \
  -H "Origin: https://soko-osinit.vercel.app" \
  -H "Access-Control-Request-Method: GET"
```

You should see `access-control-allow-origin: https://soko-osinit.vercel.app`.

### 4) Useful commands

```bash
sudo systemctl status osint-backend
sudo journalctl -u osint-backend -f
curl -fsS https://ossint.sigtrackapp.com/api/health
```

Deploy assets live under:

- [`deploy/nginx/ossint.sigtrackapp.com.conf`](deploy/nginx/ossint.sigtrackapp.com.conf)
- [`deploy/systemd/osint-backend.service`](deploy/systemd/osint-backend.service)
- [`deploy/env.production.example`](deploy/env.production.example)
- [`scripts/deploy-backend.sh`](scripts/deploy-backend.sh)

## Troubleshooting

- **CORS errors**: Add your frontend origin to `ALLOWED_ORIGINS` in `backend/.env`, then restart the backend.
- **Frontend can’t reach the API**: Set `VITE_API_URL=http://localhost:5000` in `frontend/.env` and restart `npm run dev`.
- **Port already in use**: Change `PORT` (backend) or use `vite --port <port>` (frontend). Local default remains `5000`; production VPS uses `8000` behind nginx.
- **VPS health check fails**: `sudo journalctl -u osint-backend -n 50` and confirm DNS / firewall allow ports 80 and 443.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).

## Third‑Party Licenses

This project depends on third‑party open-source packages from the Python and Node.js ecosystems. Those dependencies are distributed under their own licenses. Refer to upstream projects and package metadata for license terms.

## Legal & Ethical Use

This software is intended for lawful OSINT workflows. You are responsible for complying with applicable laws, platform terms of service, and privacy requirements when collecting or analyzing data.
Point DNS ossint.sigtrackapp.com → server IP
Clone the repo, fill /opt/osint-backend/backend/.env (or let the script seed from the example)
Run: sudo bash scripts/deploy-backend.sh
Set frontend VITE_API_URL=https://ossint.sigtrackapp.com
App binds 8000 locally only, so whatever is on port 5000 is left alone.