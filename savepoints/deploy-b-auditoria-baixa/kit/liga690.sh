#!/usr/bin/env bash
set -euo pipefail

KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$KIT_DIR/../../.." && pwd)"
PINS_FILE="$KIT_DIR/pins.txt"
REL="supabase/migrations/20261231690000_auditoria_exige_ator.sql"

MODO="producao"
DB_LOCAL=""
if [[ "${1:-}" == "--local-copia" ]]; then
  MODO="local"
  DB_LOCAL="${2:-}"
  [[ -n "$DB_LOCAL" ]] || { echo "Uso: ./liga690.sh --local-copia <nome_do_banco>"; exit 1; }
fi

[[ -f "$PINS_FILE" ]] || { echo "PARE: pins.txt ausente."; exit 1; }
HASH_ESP="$(awk -F'|' -v r="$REL" '$2==r {print $1}' "$PINS_FILE")"
HASH_REAL="$(md5 -q "$ROOT_DIR/$REL")"
[[ -n "$HASH_ESP" && "$HASH_ESP" == "$HASH_REAL" ]] || { echo "PARE: pin da 690000 nao confere."; exit 1; }

if [[ "$MODO" == "local" ]]; then
  DB_URL="postgresql://postgres:postgres@127.0.0.1:54422/${DB_LOCAL}"
  ALVO="127.0.0.1:54422/${DB_LOCAL} (COPIA LOCAL)"
else
  URL_FILE="$HOME/.sistrama/producao-db-url"
  [[ -f "$URL_FILE" ]] || { echo "PARE: arquivo $URL_FILE ausente."; exit 1; }
  PERM="$(stat -f '%Lp' "$URL_FILE")"
  [[ "$PERM" == "600" ]] || { echo "PARE: $URL_FILE precisa ter permissao 600 (atual: $PERM)."; exit 1; }
  DB_URL="$(tr -d '\r\n' < "$URL_FILE")"
  ALVO="$(printf '%s' "$DB_URL" | sed -E 's#^[a-z]+://[^@]+@##; s#\?.*$##')"
fi

echo "BANCO ALVO: $ALVO"
echo "ATENCAO: so rode este passo DEPOIS de o site novo do Deploy B estar no ar e conferido!"
read -r -p "Digite SIM-690 para ligar _audit_exige_ator(): " resp
[[ "$resp" == "SIM-690" ]] || { echo "Cancelado."; exit 1; }

psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT_DIR/$REL"
echo "OK: 690000 ligada (_audit_exige_ator() = true)."
