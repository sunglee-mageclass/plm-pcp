#!/usr/bin/env bash
# DEPLOY DO LOTE 09/dez — VOLTA (LIFO). 1º o SITE (rollback pelo Version ID anterior no painel Cloudflare), depois o banco.
# Desfaz SÓ as 2 migrations NOVAS deste lote: plano do comprado e CQ do tecido (ambas só CREATE OR REPLACE / DROP+CREATE de função;
# nenhum dado muda, os down devolvem o texto de antes com guarda md5).
# A dist_pa_pi NÃO é desfeita por padrão: o site do 54º (que já está no ar) LÊ a coluna `distribuicao`; desfazê-la quebra PA/PI.
# Só use --com-dist-pa-pi se for junto com o rollback do site para ANTES do 54º.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
ROLL="$ROOT/supabase/rollback"
DB="$(cat /tmp/dburl.txt)"
perm=$(stat -f '%Lp' /tmp/dburl.txt 2>/dev/null || stat -c '%a' /tmp/dburl.txt 2>/dev/null || echo "?")
case "$perm" in 600|400) ;; *) echo "AVISO: /tmp/dburl.txt com permissao $perm (ideal 600)";; esac
echo "ATENCAO: o SITE deve ter voltado ANTES (Version ID anterior no painel Cloudflare). O site novo lê as 3 colunas de CQ e o plano do comprado."
[ "${1:-}" = "--com-dist-pa-pi" ] && echo "!!! --com-dist-pa-pi: vai desfazer TAMBEM a coluna distribuicao; o site do 54o (se estiver no ar) PASSA A QUEBRAR Produto Acabado/Importado."
read -r -p "Site ja voltado? Digite SIM para desfazer o banco: " ok
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }
for m in 20261225100000_direcionamento_plano_comprado 20261224200000_cq_tecido_estoque_buckets; do
  echo ">>> desfazendo $m"
  psql "$DB" -X -v ON_ERROR_STOP=1 -f "$ROLL/${m}_down.sql"
done
if [ "${1:-}" = "--com-dist-pa-pi" ]; then
  echo ">>> desfazendo 20261223100000_dist_pa_pi (quebra o site do 54o se ele estiver no ar!)"
  psql "$DB" -X -v ON_ERROR_STOP=1 -f "$ROLL/20261223100000_dist_pa_pi_down.sql"
fi
echo "== estado depois da volta (esperado: CQ e comprado 'ANTES') =="
psql "$DB" -X -q -f "$KIT/passo0-lote.sql" | grep -E "estado_|ANTES|DEPOIS|INESPERADO" || true
