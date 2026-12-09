#!/usr/bin/env bash
# DEPLOY DO LOTE — BACKUP ANTES DA IDA (só leitura em produção). Gera 2 arquivos em ~/backup-lote-0912/:
#  1) funcoes-antes.sql  — o texto EXATO (pg_get_functiondef) das 4 funções que a ida troca; é a prova do "ANTES" e serve de volta manual.
#  2) prod-public.dump   — pg_dump do schema public (custom format). Usa o pg_dump do container Docker (17), porque o
#     pg_dump do Mac é 15 e recusa servidor 17. Se o container/rede falhar, o passo 1 já basta para este lote (só funções mudam).
set -uo pipefail
DB="$(cat /tmp/dburl.txt)"
OUT="$HOME/backup-lote-0912"; mkdir -p "$OUT"
echo ">>> 1/2 texto das funções (psql, só SELECT)"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (
  to_regprocedure('public._estoque_tecido_core(uuid)'),
  to_regprocedure('public.estoque_tecido()'),
  to_regprocedure('public._direcionamento_plano_modelo_core(uuid,uuid)'),
  to_regprocedure('public.direcionamento_plano_modelo(uuid)'))" > "$OUT/funcoes-antes.sql" \
  && echo "OK $(wc -l < "$OUT/funcoes-antes.sql") linhas -> $OUT/funcoes-antes.sql" || { echo "FALHOU o passo 1 (PARE)"; exit 1; }
echo ">>> 2/2 pg_dump schema public (container Docker)"
if docker ps --format '{{.Names}}' | grep -q '^supabase_db_banco-local$'; then
  docker exec supabase_db_banco-local pg_dump "$DB" --schema=public --no-owner -Fc > "$OUT/prod-public.dump" \
    && echo "OK $(du -h "$OUT/prod-public.dump" | cut -f1) -> $OUT/prod-public.dump" \
    || { echo "AVISO: pg_dump falhou (rede/versao). O passo 1 ja cobre este lote; siga ou pare, voce decide."; rm -f "$OUT/prod-public.dump"; }
else
  echo "AVISO: container supabase_db_banco-local nao esta rodando; pulando o dump completo (o passo 1 ja cobre este lote)."
fi
ls -la "$OUT"
