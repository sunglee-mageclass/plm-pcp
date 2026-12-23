#!/usr/bin/env bash
# DEPLOY DO MURAL — BACKUP ANTES DA IDA (só leitura; molde endurecido do Deploy D / Deploy C / Deploy B).
# Uso: ./backup.sh [--sem-dump] [--local-copia <nome_do_banco>]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

SEM_DUMP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --sem-dump) SEM_DUMP=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    *) die "uso: ./backup.sh [--sem-dump] [--local-copia <nome_do_banco>]" ;;
  esac
done

db_init
[ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"
# M2: o backup só LÊ. Todas as consultas psql abaixo herdam esta opção (o servidor recusa qualquer escrita nestas sessões). O pg_dump
# roda dentro do container (docker_com_pg não repassa PGOPTIONS) e é só leitura por natureza; o passo0.sh põe a opção dele.
export PGOPTIONS='-c default_transaction_read_only=on'

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
OUT="$BKP_RAIZ/$(date +%Y%m%d-%H%M%S)"
[ ! -e "$OUT" ] || die "$OUT já existe (rode em 1 segundo)"
mkdir "$OUT" && chmod 700 "$OUT"
falhou() { rm -f "$OUT"/* 2>/dev/null || true; rmdir "$OUT" 2>/dev/null || true; die "$1 (nada aplicado; pasta parcial removida)"; }

# Funções que a ida redefine ou cria: _auditoria_area (EXISTENTE, redefinida pela 950000), _auditoria_numjson_ok (EXISTENTE, redefinida pela
# 991000), _plan_tecido_criar_card_core (dependência que a ida só confere) e TODAS as funções do Mural que já existirem (lista dinâmica: 'mural' no nome; vazia se o Mural ainda não entrou).
LISTA_SIGS="$(psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT string_agg(quote_literal(p.oid::regprocedure::text), ',' ORDER BY p.oid::regprocedure::text)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND (p.proname LIKE '%mural%' OR p.proname IN ('_auditoria_area','_auditoria_numjson_ok','_plan_tecido_criar_card_core'))" )" || falhou "falhou a lista de funções"
[ -n "$LISTA_SIGS" ] || falhou "nenhuma função encontrada (nem _auditoria_area): banco inesperado"

echo ">>> 1/4 funções e ACLs de ANTES -> $OUT/funcoes-antes.sql e funcoes-acl-antes.txt"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest(ARRAY[$LISTA_SIGS]) AS s)
ORDER BY p.proname, p.oid::regprocedure::text" > "$OUT/funcoes-antes.sql" || falhou "falhou leitura das funções"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT s || '|' || coalesce((SELECT coalesce(p.proacl::text, '(padrao)') FROM pg_proc p WHERE p.oid = to_regprocedure(s)), '(ausente)')
FROM unnest(ARRAY[$LISTA_SIGS]) AS s ORDER BY 1" > "$OUT/funcoes-acl-antes.txt" || falhou "falhou leitura de ACLs"
grep -q '_auditoria_area' "$OUT/funcoes-antes.sql" || falhou "_auditoria_area não foi salva"
grep -q '_auditoria_numjson_ok' "$OUT/funcoes-antes.sql" || falhou "_auditoria_numjson_ok não foi salva"
echo "OK $(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true) funções salvas."

echo ">>> 2/4 contagens e md5 das tabelas críticas + policies do storage -> $OUT/tabelas-antes.txt, storage-antes.txt"
TABELAS="modelos colecoes colecao_subcolecoes tenant_config audit_log"
MURAL_T="$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT string_agg(relname, ' ' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'mural\_%'")" || falhou "falhou a lista de tabelas do Mural"
# O nome de cada tabela entra no SQL SÓ por format('%I') (e %L), dentro do próprio servidor (\gexec): nada de montar SQL no shell com
# um relname lido do banco. Mesmo formato de antes: <tabela>|<linhas>|<md5>. Tabela fixa ausente = o SELECT falha = o backup PARA.
psql -X -At -F '|' -v ON_ERROR_STOP=1 -v "fixas=$TABELAS" > "$OUT/tabelas-antes.txt" <<'SQL' || falhou "falhou leitura das tabelas críticas/do Mural"
SELECT format('SELECT %L, count(*), coalesce(md5(string_agg(md5(x::text), %L ORDER BY md5(x::text))), %L) FROM public.%I x', t, '', 'vazia', t)
FROM (
  SELECT u.t::text AS t, 0 AS grupo, lpad(u.ord::text, 6, '0') AS ordem
  FROM unnest(string_to_array(:'fixas', ' ')) WITH ORDINALITY AS u(t, ord)
  UNION ALL
  SELECT c.relname::text, 1, c.relname::text
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'mural\_%'
) s
ORDER BY grupo, ordem
\gexec
SQL
[ "$(wc -l < "$OUT/tabelas-antes.txt" | tr -d ' ')" -ge 5 ] || falhou "tabelas-antes.txt saiu com menos de 5 linhas"
echo "OK $(wc -l < "$OUT/tabelas-antes.txt" | tr -d ' ') tabelas conferidas (Mural já existente: ${MURAL_T:-nenhuma})."
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT 'policy|' || policyname || '|' || cmd || '|' || permissive || '|' || coalesce(qual,'') || '|' || coalesce(with_check,'')
FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY policyname" > "$OUT/storage-antes.txt" || falhou "falhou leitura das policies do storage"
psql -X -At -F '|' -v ON_ERROR_STOP=1 -c "
SELECT 'bucket|' || id || '|public=' || public || '|mime=' || coalesce(allowed_mime_types::text,'NULO') || '|tamanho_max=' || coalesce(file_size_limit::text,'NENHUM') FROM storage.buckets ORDER BY id" >> "$OUT/storage-antes.txt" || falhou "falhou leitura dos buckets"
grep -q '^bucket|modelos|' "$OUT/storage-antes.txt" || falhou "bucket 'modelos' não encontrado no storage"
echo "OK storage: $(grep -c '^policy|' "$OUT/storage-antes.txt" || true) policies em storage.objects; bucket modelos presente."

echo ">>> 3/4 estado atual das migrations -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "falhou passo0 --volta"
{
  for k in $ORDEM_DEPLOY; do printf 'm%s %s\n' "$k" "$(resultado "$EST_OUT" "m$k")"; done
  printf 'situacao %s\nbase67 %s\ngravado %s\n' "$(resultado "$EST_OUT" situacao)" "$(resultado "$EST_OUT" base67)" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf 'modelos %s\ncolecoes %s\nsubcolecoes %s\naudit_log %s\nstorage %s\n' "$(resultado "$EST_OUT" modelos)" "$(resultado "$EST_OUT" colecoes)" "$(resultado "$EST_OUT" subcolecoes)" "$(resultado "$EST_OUT" audit_log)" "$(resultado "$EST_OUT" storage)"
} > "$OUT/estado.txt"
echo "OK estado: $(resultado "$EST_OUT" situacao) (67º=$(resultado "$EST_OUT" base67))."

if [ "$SEM_DUMP" -eq 1 ]; then
  echo ">>> 4/4 --sem-dump: SEM pg_dump (a ida NÃO aceita sem --aceito-sem-dump + SEM-DUMP)."
  MARCA="OK-SEM-DUMP"; DUMP_ARQ="nenhum"; DUMP_BYTES=""; DUMP_SHA256=""
else
  echo ">>> 4/4 pg_dump dos schemas public + auth (container PG 17) -> $OUT/prod-public-auth.dump"
  DB_DOCKER="${KIT_ENSAIO_DB_DOCKER:-$DB}"
  if [ "$MODO_ENSAIO" = "1" ] && url_menciona_producao "$DB_DOCKER"; then
    falhou "MODO ENSAIO, mas DB_DOCKER cita produção ($PROD_REF)"
  fi
  CONTAINERS="$(docker ps --format '{{.Names}}' 2>/dev/null || true)"
  grep -qx 'supabase_db_banco-local' <<<"$CONTAINERS" \
    || falhou "container supabase_db_banco-local não está rodando (necessário para pg_dump 17)"
  if [ "$DB_DOCKER" != "$DB" ]; then
    ID_HOST="$(psql -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()" 2>/dev/null || true)"
    ID_DOCKER="$(docker_com_pg "$DB_DOCKER" psql -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()" 2>/dev/null || true)"
    mesmo_banco "$ID_HOST" "$ID_DOCKER" || falhou "KIT_ENSAIO_DB_DOCKER aponta para outro banco ($ID_HOST vs $ID_DOCKER)"
  fi
  docker_com_pg "$DB_DOCKER" pg_dump --schema=public --schema=auth --no-owner -Fc > "$OUT/prod-public-auth.dump" || falhou "pg_dump falhou"
  [ -s "$OUT/prod-public-auth.dump" ] || falhou "pg_dump vazio"
  docker exec -i supabase_db_banco-local pg_restore -l < "$OUT/prod-public-auth.dump" > "$OUT/prod-public-auth.sumario.txt" 2>/dev/null || falhou "pg_restore -l falhou"
  grep -q -E 'TABLE DATA public modelos ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.modelos"
  grep -q -E 'TABLE DATA public colecoes ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.colecoes"
  grep -q -E 'TABLE DATA public colecao_subcolecoes ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.colecao_subcolecoes"
  grep -q -E 'TABLE DATA public audit_log ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.audit_log"
  grep -q -E 'TABLE DATA auth users ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem auth.users"
  docker exec -i supabase_db_banco-local pg_restore -f /dev/null < "$OUT/prod-public-auth.dump" 2> "$OUT/leitura.err" || falhou "leitura inteira do dump falhou"
  rm -f "$OUT/leitura.err"
  DUMP_ARQ="prod-public-auth.dump"; DUMP_BYTES="$(wc -c < "$OUT/$DUMP_ARQ" | tr -d ' ')"; DUMP_SHA256="$(sha256f "$OUT/$DUMP_ARQ")"
  echo "OK $(du -h "$OUT/$DUMP_ARQ" | cut -f1) conferido (sumário + leitura inteira + sha256)."
  MARCA="OK-COMPLETO"
fi

printf 'backup conferido em %s\nmodo %s\nalvo %s\ndump_arquivo %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$(modo_atual)" "$(alvo_para_marca)" "$DUMP_ARQ" > "$OUT/$MARCA"
[ "$MARCA" = "OK-COMPLETO" ] && printf 'dump_bytes %s\ndump_sha256 %s\n' "$DUMP_BYTES" "$DUMP_SHA256" >> "$OUT/$MARCA"
confere_dump_do_backup "$OUT" || { rm -f "$OUT/$MARCA"; falhou "dump não bate com o marcador"; }
chmod 600 "$OUT"/* 2>/dev/null || true
echo "Marcador $MARCA gravado em $OUT (válido por 6 h)."
