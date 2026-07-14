#!/usr/bin/env bash
# Deploy OSINT FastAPI backend to Ubuntu/Debian VPS (systemd + nginx + Let's Encrypt).
#
# Usage (from repo root on the VPS, with sudo):
#   sudo bash scripts/deploy-backend.sh
#
# Optional env overrides:
#   DEPLOY_DIR=/opt/osint-backend
#   DOMAIN=ossint.sigtrackapp.com
#   APP_PORT=8000
#   SERVICE_USER=osint
#   SKIP_CERTBOT=1          # skip Let's Encrypt (HTTP only)
#   CERTBOT_EMAIL=you@example.com

set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/osint-backend}"
DOMAIN="${DOMAIN:-ossint.sigtrackapp.com}"
APP_PORT="${APP_PORT:-8000}"
SERVICE_USER="${SERVICE_USER:-osint}"
SERVICE_NAME="osint-backend"
NGINX_SITE="${DOMAIN}.conf"
SKIP_CERTBOT="${SKIP_CERTBOT:-0}"
CERTBOT_EMAIL="${CERTBOT_EMAIL:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKEND_SRC="${REPO_ROOT}/backend"
DEPLOY_BACKEND="${DEPLOY_DIR}/backend"

log()  { echo "[deploy] $*"; }
die()  { echo "[deploy] ERROR: $*" >&2; exit 1; }

require_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "Run as root (sudo bash scripts/deploy-backend.sh)"
  fi
}

detect_os() {
  if [[ -f /etc/os-release ]]; then
    # shellcheck source=/dev/null
    . /etc/os-release
    case "${ID:-}" in
      ubuntu|debian) ;;
      *) log "Warning: untested OS (${ID:-unknown}); continuing for Debian-like systems" ;;
    esac
  fi
}

install_prereqs() {
  log "Installing prerequisites..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq \
    python3 \
    python3-venv \
    python3-pip \
    nginx \
    certbot \
    python3-certbot-nginx \
    rsync \
    curl
}

ensure_service_user() {
  if ! id -u "${SERVICE_USER}" &>/dev/null; then
    log "Creating user ${SERVICE_USER}..."
    useradd --system --home-dir "${DEPLOY_DIR}" --shell /usr/sbin/nologin "${SERVICE_USER}"
  fi
}

sync_backend() {
  log "Syncing backend to ${DEPLOY_BACKEND}..."
  mkdir -p "${DEPLOY_BACKEND}"

  # Preserve production secrets and SQLite DB across syncs
  local tmp_env="" tmp_db=""
  if [[ -f "${DEPLOY_BACKEND}/.env" ]]; then
    tmp_env="$(mktemp)"
    cp -a "${DEPLOY_BACKEND}/.env" "${tmp_env}"
  fi
  if [[ -f "${DEPLOY_BACKEND}/investigations.db" ]]; then
    tmp_db="$(mktemp)"
    cp -a "${DEPLOY_BACKEND}/investigations.db" "${tmp_db}"
  fi

  rsync -a --delete \
    --exclude '.venv/' \
    --exclude '.env' \
    --exclude 'investigations.db' \
    --exclude '__pycache__/' \
    --exclude '*.pyc' \
    --exclude '.pytest_cache/' \
    "${BACKEND_SRC}/" "${DEPLOY_BACKEND}/"

  if [[ -n "${tmp_env}" && -f "${tmp_env}" ]]; then
    mv "${tmp_env}" "${DEPLOY_BACKEND}/.env"
  elif [[ ! -f "${DEPLOY_BACKEND}/.env" ]]; then
    log "No .env found — seeding from deploy/env.production.example"
    cp "${REPO_ROOT}/deploy/env.production.example" "${DEPLOY_BACKEND}/.env"
    log "Edit ${DEPLOY_BACKEND}/.env with API keys and CORS origins, then re-run if needed."
  fi

  if [[ -n "${tmp_db}" && -f "${tmp_db}" ]]; then
    mv "${tmp_db}" "${DEPLOY_BACKEND}/investigations.db"
  fi

  chown -R "${SERVICE_USER}:${SERVICE_USER}" "${DEPLOY_DIR}"
}

setup_venv() {
  log "Setting up Python venv and dependencies..."
  if [[ ! -d "${DEPLOY_BACKEND}/.venv" ]]; then
    sudo -u "${SERVICE_USER}" python3 -m venv "${DEPLOY_BACKEND}/.venv"
  fi
  sudo -u "${SERVICE_USER}" "${DEPLOY_BACKEND}/.venv/bin/pip" install --upgrade pip -q
  sudo -u "${SERVICE_USER}" "${DEPLOY_BACKEND}/.venv/bin/pip" install -r "${DEPLOY_BACKEND}/requirements.txt" -q
}

install_systemd() {
  log "Installing systemd unit..."
  local unit_src="${REPO_ROOT}/deploy/systemd/${SERVICE_NAME}.service"
  local unit_dst="/etc/systemd/system/${SERVICE_NAME}.service"

  sed \
    -e "s|User=osint|User=${SERVICE_USER}|g" \
    -e "s|Group=osint|Group=${SERVICE_USER}|g" \
    -e "s|/opt/osint-backend|${DEPLOY_DIR}|g" \
    -e "s|--port 8000|--port ${APP_PORT}|g" \
    -e "s|127.0.0.1:8000|127.0.0.1:${APP_PORT}|g" \
    "${unit_src}" > "${unit_dst}"

  # Ensure WorkingDirectory / ExecStart / EnvironmentFile / ReadWritePaths match DEPLOY_DIR
  # (sed above already rewrites /opt/osint-backend)

  systemctl daemon-reload
  systemctl enable "${SERVICE_NAME}"
  systemctl restart "${SERVICE_NAME}"
  sleep 2
  systemctl --no-pager --full status "${SERVICE_NAME}" || true
}

install_nginx() {
  log "Installing nginx site for ${DOMAIN}..."
  local conf_src="${REPO_ROOT}/deploy/nginx/${NGINX_SITE}"
  local conf_available="/etc/nginx/sites-available/${NGINX_SITE}"
  local conf_enabled="/etc/nginx/sites-enabled/${NGINX_SITE}"

  [[ -f "${conf_src}" ]] || die "Missing nginx config: ${conf_src}"

  if [[ -d "/etc/letsencrypt/live/${DOMAIN}" ]] && [[ -f "${conf_available}" || -f "${conf_enabled}" ]]; then
    log "TLS cert already exists for ${DOMAIN}; preserving nginx SSL config (updating upstream port only)."
    local target="${conf_enabled}"
    [[ -f "${conf_available}" ]] && target="${conf_available}"
    sed -i "s|127.0.0.1:[0-9]\\+|127.0.0.1:${APP_PORT}|g" "${target}" || true
  else
    sed -e "s|127.0.0.1:8000|127.0.0.1:${APP_PORT}|g" \
        -e "s|server_name ossint.sigtrackapp.com|server_name ${DOMAIN}|g" \
        "${conf_src}" > "${conf_available}"
    ln -sfn "${conf_available}" "${conf_enabled}"
  fi

  if [[ -L /etc/nginx/sites-enabled/default ]]; then
    log "Note: default nginx site is still enabled; ensure it does not conflict with ${DOMAIN}."
  fi

  nginx -t
  systemctl reload nginx
}

setup_tls() {
  if [[ "${SKIP_CERTBOT}" == "1" ]]; then
    log "SKIP_CERTBOT=1 — skipping Let's Encrypt"
    return 0
  fi

  if [[ -d "/etc/letsencrypt/live/${DOMAIN}" ]]; then
    log "Certificate already present for ${DOMAIN}"
    return 0
  fi

  log "Requesting Let's Encrypt certificate for ${DOMAIN}..."
  local email_args=(--register-unsafely-without-email)
  if [[ -n "${CERTBOT_EMAIL}" ]]; then
    email_args=(-m "${CERTBOT_EMAIL}" --no-eff-email)
  fi

  certbot --nginx \
    -d "${DOMAIN}" \
    --non-interactive \
    --agree-tos \
    "${email_args[@]}" \
    --redirect

  nginx -t
  systemctl reload nginx
}

health_check() {
  log "Waiting for local health check..."
  local ok=0
  for _ in $(seq 1 15); do
    if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 1
  done
  if [[ "${ok}" -ne 1 ]]; then
    die "Local health check failed on 127.0.0.1:${APP_PORT}/api/health — check: journalctl -u ${SERVICE_NAME} -n 50"
  fi
  log "Local health OK"

  if [[ -d "/etc/letsencrypt/live/${DOMAIN}" ]]; then
    if curl -fsS "https://${DOMAIN}/api/health" >/dev/null 2>&1; then
      log "Public health OK: https://${DOMAIN}/api/health"
    else
      log "Warning: https://${DOMAIN}/api/health failed — check DNS and firewall (80/443)."
    fi
  else
    if curl -fsS "http://${DOMAIN}/api/health" >/dev/null 2>&1; then
      log "Public health OK (HTTP): http://${DOMAIN}/api/health"
    else
      log "Warning: http://${DOMAIN}/api/health failed — check DNS (A/AAAA) and firewall port 80."
    fi
  fi
}

main() {
  require_root
  detect_os

  [[ -d "${BACKEND_SRC}" ]] || die "Backend not found at ${BACKEND_SRC} (run from a full clone of the repo)"
  [[ -f "${REPO_ROOT}/deploy/systemd/${SERVICE_NAME}.service" ]] || die "Missing systemd unit template"

  install_prereqs
  ensure_service_user
  sync_backend
  setup_venv
  install_systemd
  install_nginx
  setup_tls
  health_check

  log "Done."
  log "  Service:  systemctl status ${SERVICE_NAME}"
  log "  Logs:     journalctl -u ${SERVICE_NAME} -f"
  log "  Env file: ${DEPLOY_BACKEND}/.env"
  log "  Frontend: set VITE_API_URL=https://${DOMAIN}"
}

main "$@"
