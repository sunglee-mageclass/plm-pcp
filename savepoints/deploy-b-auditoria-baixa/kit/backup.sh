#!/usr/bin/env bash
# DEPLOY B — BACKUP ANTES DA IDA (só leitura; molde do 64º).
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

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
OUT="$BKP_RAIZ/$(date +%Y%m%d-%H%M%S)"
[ ! -e "$OUT" ] || die "$OUT já existe (rode em 1 segundo)"
mkdir "$OUT" && chmod 700 "$OUT"
falhou() { rm -f "$OUT"/* 2>/dev/null || true; rmdir "$OUT" 2>/dev/null || true; die "$1 (nada aplicado; pasta parcial removida)"; }

SIGS=(
  "public.fn_integracao_perm_user()"
  "public.fn_integracao_perm_papel()"
  "public.fn_audit()"
  "public._audit_evento_secao(uuid,uuid,text,text,jsonb)"
  "public.historico_modelo(uuid)"
  "public.aprovar_servico_mo(uuid,uuid,boolean,text)"
  "public._salvar_etiquetas_modelo_core(uuid,jsonb)"
  "public.set_user_permissions(uuid,uuid,jsonb)"
  "public.salvar_papel(uuid,uuid,text,text,jsonb)"
  "public.excluir_papel(uuid,uuid)"
  "public.otb_salvar_colecao(jsonb)"
  "public.reprocessar_faltas_corte(uuid)"
  "public.integracao_gerar_json_confirmar(uuid,jsonb)"
  "public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)"
  "public.excluir_loja(uuid)"
  "public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)"
  "public._armario_salvar_core(uuid,uuid,uuid,text,integer,text,jsonb)"
  "public._armario_duplicar_core(uuid,text)"
  "public.set_artigo_categorias(uuid,jsonb)"
  "public.set_empresa_categorias(jsonb,uuid[])"
  "public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)"
  "public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)"
  "public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)"
  "public.reset_loja(uuid)"
  "public.regerar_skus_loja_aplicar(uuid,jsonb)"
  "public.salvar_mix_padrao(uuid,text,jsonb,integer)"
  "public.salvar_colecao_pv(uuid,jsonb,jsonb)"
  "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)"
  "public.baixar_estoque_tecido_corte(uuid,integer)"
  "public.salvar_explosao_metragem(uuid,jsonb,integer)"
  "public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)"
  "public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)"
)
LISTA_SIGS="$(printf "'%s'," "${SIGS[@]}")"
LISTA_SIGS="${LISTA_SIGS%,}"

echo ">>> 1/4 funções e ACLs de ANTES -> $OUT/funcoes-antes.sql e funcoes-acl-antes.txt"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest(ARRAY[$LISTA_SIGS]) AS s)
ORDER BY p.proname, p.oid::regprocedure::text" > "$OUT/funcoes-antes.sql" || falhou "falhou leitura das funções"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT s || '|' || coalesce((SELECT coalesce(p.proacl::text, '(padrao)') FROM pg_proc p WHERE p.oid = to_regprocedure(s)), '(ausente)')
FROM unnest(ARRAY[$LISTA_SIGS]) AS s ORDER BY 1" > "$OUT/funcoes-acl-antes.txt" || falhou "falhou leitura de ACLs"
echo "OK $(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true) funções salvas."

echo ">>> 2/4 contagens e md5 das tabelas críticas -> $OUT/tabelas-antes.txt"
TABELAS="audit_log user_permissions papel_permissoes papeis cad cad_tecido_variantes cad_aviamentos cad_etiquetas estoque_tecido_baixas modelos"
: > "$OUT/tabelas-antes.txt"
for t in $TABELAS; do
  r="$(psql -X -At -F '|' -v ON_ERROR_STOP=1 -c "SELECT count(*), coalesce(md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))), 'vazia') FROM public.$t x")" || falhou "falhou leitura de $t"
  printf '%s|%s\n' "$t" "$r" >> "$OUT/tabelas-antes.txt"
done
echo "OK $(wc -l < "$OUT/tabelas-antes.txt" | tr -d ' ') tabelas conferidas."

echo ">>> 3/4 estado atual das migrations -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "falhou passo0 --volta"
{
  for k in $ORDEM_DEPLOY; do printf 'm%s %s\n' "$k" "$(resultado "$EST_OUT" "m$k")"; done
  printf 'situacao %s\nbase64 %s\ngravado %s\n' "$(resultado "$EST_OUT" situacao)" "$(resultado "$EST_OUT" base64)" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf 'audit_log %s\nmodelos %s\ncad_enviados %s\n' "$(resultado "$EST_OUT" audit_log)" "$(resultado "$EST_OUT" modelos)" "$(resultado "$EST_OUT" cad_enviados)"
} > "$OUT/estado.txt"
echo "OK estado: $(resultado "$EST_OUT" situacao) (64º=$(resultado "$EST_OUT" base64))."

if [ "$SEM_DUMP" -eq 1 ]; then
  echo ">>> 4/4 --sem-dump: SEM pg_dump (a ida NÃO aceita sem --aceito-sem-dump + SEM-DUMP)."
  MARCA="OK-SEM-DUMP"; DUMP_ARQ="nenhum"; DUMP_BYTES=""; DUMP_MD5=""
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
  grep -q -E 'TABLE DATA public audit_log ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.audit_log"
  grep -q -E 'TABLE DATA public modelos ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.modelos"
  grep -q -E 'TABLE DATA auth users ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem auth.users"
  docker exec -i supabase_db_banco-local pg_restore -f /dev/null < "$OUT/prod-public-auth.dump" 2> "$OUT/leitura.err" || falhou "leitura inteira do dump falhou"
  rm -f "$OUT/leitura.err"
  DUMP_ARQ="prod-public-auth.dump"; DUMP_BYTES="$(wc -c < "$OUT/$DUMP_ARQ" | tr -d ' ')"; DUMP_MD5="$(md5f "$OUT/$DUMP_ARQ")"
  echo "OK $(du -h "$OUT/$DUMP_ARQ" | cut -f1) conferido (sumário + leitura inteira + md5)."
  MARCA="OK-COMPLETO"
fi

printf 'backup conferido em %s\nmodo %s\nalvo %s\ndump_arquivo %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$(modo_atual)" "$(alvo_para_marca)" "$DUMP_ARQ" > "$OUT/$MARCA"
[ "$MARCA" = "OK-COMPLETO" ] && printf 'dump_bytes %s\ndump_md5 %s\n' "$DUMP_BYTES" "$DUMP_MD5" >> "$OUT/$MARCA"
confere_dump_do_backup "$OUT" || { rm -f "$OUT/$MARCA"; falhou "dump não bate com o marcador"; }
chmod 600 "$OUT"/* 2>/dev/null || true
echo "Marcador $MARCA gravado em $OUT (válido por 6 h)."
