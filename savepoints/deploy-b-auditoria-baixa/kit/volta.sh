#!/usr/bin/env bash
set -euo pipefail

KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$KIT_DIR/../../.." && pwd)"
PINS_FILE="$KIT_DIR/pins.txt"

MODO="producao"
DB_LOCAL=""
if [[ "${1:-}" == "--local-copia" ]]; then
  MODO="local"
  DB_LOCAL="${2:-}"
  [[ -n "$DB_LOCAL" ]] || { echo "Uso: ./volta.sh --local-copia <nome_do_banco>"; exit 1; }
fi

[[ -f "$PINS_FILE" ]] || { echo "PARE: pins.txt ausente."; exit 1; }
while IFS='|' read -r hash_esp rel; do
  [[ -z "$hash_esp" || "$hash_esp" == \#* ]] && continue
  arq="$ROOT_DIR/$rel"
  [[ -f "$arq" ]] || { echo "PARE: arquivo ausente: $rel"; exit 1; }
  hash_real="$(md5 -q "$arq")"
  [[ "$hash_real" == "$hash_esp" ]] || { echo "PARE: pin desatualizado em $rel"; exit 1; }
done < "$PINS_FILE"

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
echo "VOLTA LIFO do Deploy B (600000 permanece ativa por D2; nenhum _down_drop sera executado)."
read -r -p "Digite VOLTA para iniciar: " resp
[[ "$resp" == "VOLTA" ]] || { echo "Cancelado."; exit 1; }

echo "1) Desligando 690000 (_audit_exige_ator)..."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT_DIR/supabase/rollback/20261231690000_auditoria_exige_ator_down.sql"

if [[ "$MODO" == "producao" ]]; then
  echo ""
  echo "2) AGORA volte o site no Cloudflare para o Version ID do 64o Deploy antes de continuar."
  read -r -p "Digite SITE-VOLTOU apos confirmar o site do 64o no ar: " sresp
  [[ "$sresp" == "SITE-VOLTOU" ]] || { echo "Parado no passo do site (690000 ja desligada)."; exit 1; }
fi

DOWNS=(
  "supabase/rollback/20261231700000_explosao_baixa_ao_salvar_down.sql"
  "supabase/rollback/20261231680000_admin_trocar_acesso_down.sql"
  "supabase/rollback/20261231670000_auditoria_passado_down.sql"
  "supabase/rollback/20261231660000_auditoria_indices_down.sql"
  "supabase/rollback/20261231640000_auditoria_acoes_down.sql"
  "supabase/rollback/20261231630000_auditoria_gatilhos_down.sql"
  "supabase/rollback/20261231650000_auditoria_leitura_down.sql"
  "supabase/rollback/20261231620000_auditoria_gravadores_down.sql"
  "supabase/rollback/20261231610000_auditoria_base_down.sql"
)

for rel in "${DOWNS[@]}"; do
  echo ">>> Aplicando $rel"
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT_DIR/$rel"
done

echo ""
echo "=== VOLTA DO DEPLOY B CONCLUIDA ==="
echo "Nota: 600000 permanece ativa (D2) e os arquivos *_down_drop.sql nao foram executados."
