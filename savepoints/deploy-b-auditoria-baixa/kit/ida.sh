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
  [[ -n "$DB_LOCAL" ]] || { echo "Uso: ./ida.sh --local-copia <nome_do_banco>"; exit 1; }
fi

# 1. Verifica pins.txt antes de qualquer coisa
[[ -f "$PINS_FILE" ]] || { echo "PARE: pins.txt ausente em $PINS_FILE"; exit 1; }
while IFS='|' read -r hash_esp rel; do
  [[ -z "$hash_esp" || "$hash_esp" == \#* ]] && continue
  arq="$ROOT_DIR/$rel"
  [[ -f "$arq" ]] || { echo "PARE: arquivo ausente: $rel"; exit 1; }
  hash_real="$(md5 -q "$arq")"
  [[ "$hash_real" == "$hash_esp" ]] || { echo "PARE: pin desatualizado em $rel (esperado $hash_esp, atual $hash_real)"; exit 1; }
done < "$PINS_FILE"
echo "OK: todos os pins conferem."

# 2. Resolve URL do banco (nunca /tmp/dburl.txt)
if [[ "$MODO" == "local" ]]; then
  DB_URL="postgresql://postgres:postgres@127.0.0.1:54422/${DB_LOCAL}"
  ALVO="127.0.0.1:54422/${DB_LOCAL} (COPIA LOCAL)"
else
  URL_FILE="$HOME/.sistrama/producao-db-url"
  [[ -f "$URL_FILE" ]] || { echo "PARE: arquivo $URL_FILE ausente."; exit 1; }
  PERM="$(stat -f '%Lp' "$URL_FILE")"
  [[ "$PERM" == "600" ]] || { echo "PARE: $URL_FILE precisa ter permissao 600 (atual: $PERM)."; exit 1; }
  DB_URL="$(tr -d '\r\n' < "$URL_FILE")"
  [[ -n "$DB_URL" ]] || { echo "PARE: $URL_FILE vazio."; exit 1; }
  ALVO="$(printf '%s' "$DB_URL" | sed -E 's#^[a-z]+://[^@]+@##; s#\?.*$##')"
fi
echo "BANCO ALVO: $ALVO"

# 3. Passo 0 (somente leitura)
echo "=== Rodando Passo 0 (somente leitura) ==="
PGOPTIONS='-c default_transaction_read_only=on' psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$KIT_DIR/passo0.sql"

if [[ "${2:-}" == "--so-passo0" || "${1:-}" == "--so-passo0" ]]; then
  echo "Modo --so-passo0 concluido."
  exit 0
fi

# 4. Ordem unica validada (650000 ANTES de 630000/640000; 690000 fica para ./liga690.sh apos o site)
MIGS=(
  "supabase/migrations/20261231600000_auditoria_permissao_guarda.sql"
  "supabase/migrations/20261231610000_auditoria_base.sql"
  "supabase/migrations/20261231620000_auditoria_gravadores.sql"
  "supabase/migrations/20261231650000_auditoria_leitura.sql"
  "supabase/migrations/20261231630000_auditoria_gatilhos.sql"
  "supabase/migrations/20261231640000_auditoria_acoes.sql"
  "supabase/migrations/20261231660000_auditoria_indices.sql"
  "supabase/migrations/20261231670000_auditoria_passado.sql"
  "supabase/migrations/20261231680000_admin_trocar_acesso.sql"
  "supabase/migrations/20261231700000_explosao_baixa_ao_salvar.sql"
)

for rel in "${MIGS[@]}"; do
  echo ""
  echo ">>> Proximo passo: $rel"
  read -r -p "Digite SIM para aplicar este passo (ou Enter para parar): " resp
  [[ "$resp" == "SIM" ]] || { echo "Interrompido pelo operador antes de $rel."; exit 1; }
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT_DIR/$rel"
  echo "OK: aplicado $rel"
done

echo ""
echo "=== IDA DO BANCO CONCLUIDA (10/10 passos pre-site) ==="
echo "Proximos passos:"
echo "  1) Rodar o passado em lotes ate faltam = 0:"
echo "     SELECT public._audit_passado_rodar(2000);"
echo "  2) Publicar o site novo (wrangler deploy a partir de copia limpa) e conferir no navegador."
echo "  3) So depois de conferir o site no ar, rodar ./liga690.sh"
