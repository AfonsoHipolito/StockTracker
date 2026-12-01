#!/usr/bin/env bash
# Instala a StockTracker num Raspberry Pi (Raspberry Pi OS / Debian) como serviço.
#
# Uso:
#   sudo bash instalar-pi.sh                      # instala com base de dados nova (dados de demonstração)
#   sudo bash instalar-pi.sh /tmp/stocktracker.db # instala e importa a tua base de dados
#
# Pode correr-se outra vez sem problema: atualiza o que já existe.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/AfonsoHipolito/StockTracker.git}"
BRANCH="${BRANCH:-alpha-version}"
BASE=/srv/apps/stocktracker
APP_USER=stocktracker
DB="$BASE/data/stocktracker.db"
IMPORT_DB="${1:-}"

if [ "$(id -u)" -ne 0 ]; then
    echo "Corre com sudo: sudo bash $0 ${IMPORT_DB}"
    exit 1
fi
if [ -n "$IMPORT_DB" ] && [ ! -f "$IMPORT_DB" ]; then
    echo "Ficheiro não encontrado: $IMPORT_DB"
    exit 1
fi

echo "==> 1/6 Pacotes do sistema"
apt-get update -qq
# pandas, numpy, lxml e protobuf vêm do Debian: compilá-los no Pi 2 demoraria horas.
apt-get install -y -qq git curl sqlite3 python3-venv python3-pip \
    python3-pandas python3-numpy python3-lxml python3-protobuf python3-openpyxl

echo "==> 2/6 Utilizador e pastas"
id "$APP_USER" &>/dev/null || useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$BASE/data"
chown "$APP_USER:$APP_USER" "$BASE/data"
chmod 750 "$BASE/data"

echo "==> 3/6 Código ($BRANCH)"
if [ -d "$BASE/app/.git" ]; then
    git -C "$BASE/app" fetch -q origin "$BRANCH"
    git -C "$BASE/app" reset -q --hard "origin/$BRANCH"
else
    git clone -q -b "$BRANCH" "$REPO_URL" "$BASE/app"
fi

echo "==> 4/6 Ambiente Python (no Pi 2 pode demorar uns minutos)"
[ -x "$BASE/venv/bin/python" ] || python3 -m venv --system-site-packages "$BASE/venv"
"$BASE/venv/bin/pip" install -q --prefer-binary -r "$BASE/app/webapp/requirements.txt"
"$BASE/venv/bin/python" -c "import yfinance, openpyxl; print('    yfinance', yfinance.__version__)"

echo "==> 5/6 Base de dados"
if [ -n "$IMPORT_DB" ]; then
    systemctl stop stocktracker 2>/dev/null || true
    if [ "$(sqlite3 "$IMPORT_DB" 'PRAGMA integrity_check;')" != "ok" ]; then
        echo "A base de dados $IMPORT_DB está danificada. Nada foi alterado."
        exit 1
    fi
    if [ -f "$DB" ]; then
        keep="$BASE/data/antes-da-importacao-$(date +%Y%m%d-%H%M%S).db"
        sqlite3 "$DB" ".backup '$keep'"
        echo "    A base de dados que já existia ficou guardada em $keep"
    fi
    sqlite3 "$IMPORT_DB" ".backup '$DB'"
    rm -f "$DB-wal" "$DB-shm"
    chown "$APP_USER:$APP_USER" "$BASE/data"/*.db
    chmod 640 "$BASE/data"/*.db
    echo "    Importada: $IMPORT_DB"
elif [ -f "$DB" ]; then
    echo "    Mantém-se a base de dados existente"
else
    echo "    Sem base de dados: a app cria uma nova com dados de demonstração"
fi

echo "==> 6/6 Serviço"
install -m 644 "$BASE/app/deploy/stocktracker.service" /etc/systemd/system/stocktracker.service
install -m 755 "$BASE/app/deploy/atualizar.sh" "$BASE/atualizar.sh"
systemctl daemon-reload
systemctl enable -q stocktracker
systemctl restart stocktracker

echo -n "    A arrancar (no Pi 2 demora 20 a 60 segundos)"
for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null http://127.0.0.1:8080/api/cache-status; then
        echo
        echo "Pronto. A StockTracker está a correr em http://127.0.0.1:8080 (só dentro do Pi)."
        echo "Estado:   sudo systemctl status stocktracker"
        echo "Registos: journalctl -u stocktracker -n 50"
        echo "Atualizar mais tarde: sudo $BASE/atualizar.sh"
        exit 0
    fi
    echo -n "."
    sleep 2
done
echo
echo "A app não respondeu em 2 minutos. Últimos registos:"
journalctl -u stocktracker -n 30 --no-pager
exit 1
