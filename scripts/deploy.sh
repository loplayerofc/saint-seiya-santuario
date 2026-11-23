#!/usr/bin/env bash
# ============================================================================
# Deploy do Saint Seiya Santuário em um servidor próprio (VPS/Droplet/etc).
#
# O que ele faz, na ordem:
#   1. baixa as atualizações do git (fast-forward, sem merge surpresa);
#   2. instala as dependências do backend (só quando o package.json mudou);
#   3. reinicia o processo do jogo (systemd ou pm2);
#   4. confirma a nova versão publicada em /api/version.
#
# Depois do restart, quem estiver jogando recebe o aviso "Servidor atualizado"
# e a página recarrega sozinha (js/versionSync.js) — o progresso é salvo antes
# e o jogador volta autenticado na mesma instância.
#
# Uso:
#   bash scripts/deploy.sh                    # branch main, serviço saint-seiya
#   BRANCH=main SERVICE=saint-seiya bash scripts/deploy.sh
#   APP_DIR=/var/www/saint-seiya bash scripts/deploy.sh
#   SKIP_GIT=1 bash scripts/deploy.sh         # só reinicia (arquivos já copiados)
#   SKIP_RESTART=1 bash scripts/deploy.sh     # só atualiza arquivos
# ============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BRANCH="${BRANCH:-main}"
SERVICE="${SERVICE:-saint-seiya}"
PORT="${PORT:-8080}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${PORT}/api/version}"
SKIP_GIT="${SKIP_GIT:-0}"
SKIP_RESTART="${SKIP_RESTART:-0}"
SKIP_INSTALL="${SKIP_INSTALL:-0}"

log() { printf '\033[1;33m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

cd "$APP_DIR"
[ -d .git ] || die "$APP_DIR não parece ser um repositório git (use APP_DIR=...)."

# ---------- 1. Código novo ----------
if [ "$SKIP_GIT" = "1" ]; then
  log "SKIP_GIT=1: usando os arquivos já presentes em $APP_DIR"
else
  log "Baixando atualizações de origin/$BRANCH"
  git fetch --prune origin "$BRANCH"
  CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
  if [ "$CURRENT_BRANCH" != "$BRANCH" ]; then
    log "Trocando de $CURRENT_BRANCH para $BRANCH"
    git checkout "$BRANCH"
  fi
  # --ff-only evita merge/commit automático no servidor.
  git pull --ff-only origin "$BRANCH"
  log "Versão no servidor: $(git rev-parse --short HEAD) — $(git log -1 --pretty=%s)"
fi

# ---------- 2. Dependências ----------
if [ "$SKIP_INSTALL" != "1" ] && [ -f backend/package.json ]; then
  if command -v npm >/dev/null 2>&1; then
    log "Instalando dependências do backend"
    (cd backend && npm install --omit=dev --no-audit --no-fund)
  else
    log "npm não encontrado — pulando dependências"
  fi
fi

# ---------- 3. Restart ----------
restart_service() {
  if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE}\.service"; then
    log "Reiniciando via systemd ($SERVICE.service)"
    if [ "$(id -u)" = "0" ]; then
      systemctl restart "$SERVICE"
    else
      sudo systemctl restart "$SERVICE"
    fi
    return 0
  fi
  if command -v pm2 >/dev/null 2>&1 && pm2 describe "$SERVICE" >/dev/null 2>&1; then
    log "Reiniciando via pm2 ($SERVICE)"
    pm2 restart "$SERVICE" --update-env
    return 0
  fi
  return 1
}

if [ "$SKIP_RESTART" = "1" ]; then
  log "SKIP_RESTART=1: nenhum processo reiniciado"
else
  if ! restart_service; then
    die "Não achei o serviço '$SERVICE' (systemd) nem no pm2.
  Crie o serviço com config/saint-seiya.service ou defina SERVICE=nome_do_processo_pm2.
  Alternativa manual: mate o node e suba de novo -> node backend/server.js"
  fi
  sleep 2
fi

# ---------- 4. Conferência ----------
if command -v curl >/dev/null 2>&1; then
  log "Conferindo $HEALTH_URL"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if OUT="$(curl -fsS --max-time 4 "$HEALTH_URL" 2>/dev/null)"; then
      printf '    servidor no ar: %s\n' "$OUT"
      log "Deploy concluído. Jogadores conectados recebem a atualização automaticamente."
      exit 0
    fi
    sleep 1
  done
  die "O serviço foi reiniciado, mas $HEALTH_URL não respondeu. Veja: journalctl -u $SERVICE -n 50 --no-pager"
fi

log "Deploy concluído (curl ausente, conferência pulada)."
