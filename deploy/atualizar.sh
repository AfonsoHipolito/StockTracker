#!/usr/bin/env bash
# Atualiza a StockTracker no Pi para a versão mais recente do GitHub.
# Faz uma cópia da base de dados antes e volta à versão anterior se a app não arrancar.
#
# Uso: sudo /srv/apps/stocktracker/atualizar.sh
set -euo pipefail

BASE=/srv/apps/stocktracker
BRANCH="${BRANCH:-alpha-version}"
DB="$BASE/data/stocktracker.db"
COPIAS="$BASE/data/antes-de-atualizar"

if [ "$(id -u)" -ne 0 ]; then
    echo "Corre com sudo: sudo $0"
    exit 1
fi

wait_ready() {
    for _ in $(seq 1 60); do
        curl -fsS -o /dev/null http://127.0.0.1:8080/api/cache-status && return 0
        sleep 2
    done
    return 1
}

echo "==> Cópia da base de dados"
mkdir -p "$COPIAS"
if [ -f "$DB" ]; then
    sqlite3 "$DB" ".backup '$COPIAS/stocktracker-$(date +%Y%m%d-%H%M%S).db'"
    # Guarda só as 5 cópias mais recentes
    ls -1t "$COPIAS"/stocktracker-*.db 2>/dev/null | tail -n +6 | xargs -r rm -f
fi

echo "==> Código novo ($BRANCH)"
ANTES=$(git -C "$BASE/app" rev-parse HEAD)
git -C "$BASE/app" fetch -q origin "$BRANCH"
git -C "$BASE/app" reset -q --hard "origin/$BRANCH"
DEPOIS=$(git -C "$BASE/app" rev-parse HEAD)
if [ "$ANTES" = "$DEPOIS" ]; then
    echo "    Já estava na versão mais recente ($(git -C "$BASE/app" log -1 --format='%h %s'))."
    exit 0
fi
git -C "$BASE/app" log --oneline "$ANTES..$DEPOIS" | sed 's/^/    /'

echo "==> Bibliotecas"
"$BASE/venv/bin/pip" install -q --prefer-binary -r "$BASE/app/webapp/requirements.txt"
install -m 644 "$BASE/app/deploy/stocktracker.service" /etc/systemd/system/stocktracker.service
systemctl daemon-reload

echo "==> A reiniciar"
systemctl restart stocktracker
if wait_ready; then
    echo "Atualizado e a funcionar."
    exit 0
fi

echo "A versão nova não arrancou. A voltar à anterior ($ANTES)..."
git -C "$BASE/app" reset -q --hard "$ANTES"
systemctl restart stocktracker
if wait_ready; then
    echo "Versão anterior reposta e a funcionar. Registos da falha: journalctl -u stocktracker -n 50"
else
    echo "Atenção: nem a versão anterior arrancou. Vê: journalctl -u stocktracker -n 50"
fi
exit 1
