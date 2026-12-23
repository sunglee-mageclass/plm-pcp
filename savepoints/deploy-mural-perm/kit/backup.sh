#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — BACKUP ANTES DA IDA (só leitura; molde do kit do Mural, 68º).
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

# Funções que a ida redefine ou depende: os 14 wrappers do Mural (a ida os redefine) e TODAS as funções do Mural que já existirem (lista dinâmica: 'mural' no nome),
# mais os 3 auxiliares de permissão que os wrappers novos chamam (user_can_view, _seg_exige_pagina, _exige_modulos) e _perm_efetiva (que decide quem passa).
LISTA_SIGS="$(psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT string_agg(quote_literal(p.oid::regprocedure::text), ',' ORDER BY p.oid::regprocedure::text)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND (p.proname LIKE '%mural%' OR p.proname IN ('user_can_view','_seg_exige_pagina','_exige_modulos','_perm_efetiva','_auditoria_area','_auditoria_numjson_ok'))" )" || falhou "falhou a lista de funções"
[ -n "$LISTA_SIGS" ] || falhou "nenhuma função encontrada: banco inesperado"

echo ">>> 1/4 funções e ACLs de ANTES -> $OUT/funcoes-antes.sql e funcoes-acl-antes.txt"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest(ARRAY[$LISTA_SIGS]) AS s)
ORDER BY p.proname, p.oid::regprocedure::text" > "$OUT/funcoes-antes.sql" || falhou "falhou leitura das funções"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT s || '|' || coalesce((SELECT coalesce(p.proacl::text, '(padrao)') FROM pg_proc p WHERE p.oid = to_regprocedure(s)), '(ausente)')
FROM unnest(ARRAY[$LISTA_SIGS]) AS s ORDER BY 1" > "$OUT/funcoes-acl-antes.txt" || falhou "falhou leitura de ACLs"
grep -q 'FUNCTION public.mural_decidir_troca' "$OUT/funcoes-antes.sql" || falhou "mural_decidir_troca não foi salva (o Mural do 68º não está neste banco?)"
grep -q 'FUNCTION public.user_can_view' "$OUT/funcoes-antes.sql" || falhou "user_can_view não foi salva"
echo "OK $(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true) funções salvas."

echo ">>> 2/4 contagens e md5 das tabelas críticas + as 6 policies de leitura do Mural + quem tinha a chave antiga -> $OUT/tabelas-antes.txt, policies-mural-antes.txt, quem-tinha-aprovar-troca.txt"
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
# As 6 policies de leitura do Mural, de ANTES (a ida troca o `qual` delas): a volta tem de devolver EXATAMENTE isto.
psql -X -At -F '|' -v ON_ERROR_STOP=1 -c "
SELECT 'policy|' || tablename || '|' || policyname || '|' || cmd || '|' || permissive || '|' || roles::text || '|' || coalesce(qual,'') || '|' || coalesce(with_check,'')
FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'mural\_%' ORDER BY tablename, policyname" > "$OUT/policies-mural-antes.txt" || falhou "falhou leitura das policies do Mural"
[ "$(grep -c '^policy|' "$OUT/policies-mural-antes.txt" || true)" = "6" ] || falhou "esperava 6 policies de leitura do Mural; achei $(grep -c '^policy|' "$OUT/policies-mural-antes.txt" || true)"
echo "OK 6 policies do Mural salvas."
# Quem tem hoje a chave ANTIGA de aprovar troca (id, nome, de onde vem). A ida não mexe em linha nenhuma, mas o 1º Salvar de permissões do SITE NOVO apaga a linha antiga da pessoa:
# esta lista é como o dono sabe, depois de uma volta, quem precisa de "Aprovar troca de lançamento" marcado de novo. (Só nomes e ids; sem e-mail.)
psql -X -At -F '|' -v ON_ERROR_STOP=1 -c "
SELECT 'pessoa|' || u.id || '|' || coalesce(u.nome, '?') || '|linha_direta|' || up.pode_ver || '|' || up.pode_editar
  FROM public.user_permissions up JOIN public.users u ON u.id = up.user_id
 WHERE up.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (up.pode_ver OR up.pode_editar)
UNION ALL
SELECT 'papel|' || pp.papel_id || '|' || coalesce(pa.nome, '?') || '|linha_do_papel|' || pp.pode_ver || '|' || pp.pode_editar
  FROM public.papel_permissoes pp LEFT JOIN public.papeis pa ON pa.id = pp.papel_id
 WHERE pp.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (pp.pode_ver OR pp.pode_editar)
ORDER BY 1" > "$OUT/quem-tinha-aprovar-troca.txt" || falhou "falhou leitura de quem tem a chave antiga de aprovar troca"
echo "OK chave antiga de aprovar troca: $(wc -l < "$OUT/quem-tinha-aprovar-troca.txt" | tr -d ' ') linha(s) salvas (pessoas e papéis)."

echo ">>> 3/4 estado atual das migrations -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "falhou passo0 --volta"
{
  for k in $ORDEM_DEPLOY; do printf 'm%s %s\n' "$k" "$(resultado "$EST_OUT" "m$k")"; done
  printf 'situacao %s\nbase68 %s\ngravado %s\n' "$(resultado "$EST_OUT" situacao)" "$(resultado "$EST_OUT" base68)" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf 'modelos %s\ncolecoes %s\nsubcolecoes %s\naudit_log %s\nmural_linhas %s\n' "$(resultado "$EST_OUT" modelos)" "$(resultado "$EST_OUT" colecoes)" "$(resultado "$EST_OUT" subcolecoes)" "$(resultado "$EST_OUT" audit_log)" "$(resultado "$EST_OUT" mural_linhas)"
} > "$OUT/estado.txt"
echo "OK estado: $(resultado "$EST_OUT" situacao) (68º=$(resultado "$EST_OUT" base68))."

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
