#!/usr/bin/env bash
# DEPLOY DO LOTE — BACKUP ANTES DA IDA (só leitura em produção). Gera 2 arquivos em ~/backup-lote-0912/:
#  1) funcoes-antes.sql  — o texto EXATO (pg_get_functiondef) das 4 funções que a ida troca; é a prova do "ANTES" e serve de volta manual.
#  2) prod-public.dump   — pg_dump do schema public (custom format). Usa o pg_dump do container Docker (17), porque o
#     pg_dump do Mac é 15 e recusa servidor 17. Se o container/rede falhar, o passo 1 já basta para este lote (só funções mudam).
set -uo pipefail
umask 077   # backup so legivel por voce
DB="$(cat /tmp/dburl.txt)"
OUT="$HOME/backup-lote-0912"; mkdir -p "$OUT" && chmod 700 "$OUT"
echo ">>> 1/2 texto das funções (psql, só SELECT)"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (
  'public._estoque_tecido_core(uuid)'::regprocedure,
  'public.estoque_tecido()'::regprocedure,
  'public._direcionamento_plano_modelo_core(uuid,uuid)'::regprocedure,
  'public.direcionamento_plano_modelo(uuid)'::regprocedure)" > "$OUT/funcoes-antes.sql" \
  || { echo "FALHOU o passo 1 (PARE)"; exit 1; }
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq 4 ] || { echo "BACKUP INCOMPLETO: achei $N de 4 funcoes (PARE)"; exit 1; }
echo "OK 4 funcoes, $(wc -l < "$OUT/funcoes-antes.sql") linhas -> $OUT/funcoes-antes.sql"
echo ">>> 2/2 pg_dump schema public (container Docker)"
if docker ps --format '{{.Names}}' | grep -q '^supabase_db_banco-local$'; then
  DBURL="$DB" docker exec -e DBURL supabase_db_banco-local sh -c 'pg_dump "$DBURL" --schema=public --no-owner -Fc' > "$OUT/prod-public.dump" \
    && echo "OK $(du -h "$OUT/prod-public.dump" | cut -f1) -> $OUT/prod-public.dump" \
    || { echo "AVISO: pg_dump falhou (rede/versao). O passo 1 ja cobre este lote; siga ou pare, voce decide."; rm -f "$OUT/prod-public.dump"; }
else
  echo "AVISO: container supabase_db_banco-local nao esta rodando; pulando o dump completo (o passo 1 ja cobre este lote)."
fi
chmod 600 "$OUT"/* 2>/dev/null
ls -la "$OUT"
echo "Apague esses arquivos depois que o deploy estiver conferido (tem dado de producao)."
