#!/usr/bin/env bash
# DEPLOY C — BACKUP ANTES DA IDA (só leitura; molde endurecido do Deploy B / 64º).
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

# Todas as 17 funções existentes tocadas pelas migrations 800000..850000 (+ overload 8 args se já aplicado)
SIGS=(
  "public.set_empresa_categorias(jsonb,uuid[])"
  "public._sku_config_normaliza(jsonb)"
  "public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)"
  "public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb,jsonb)"
  "public._sku_fornecedor_modelo(uuid)"
  "public._skus_calc_ref_tipo(uuid,text,text)"
  "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)"
  "public._exportar_armario_core(uuid,uuid)"
  "public._integracao_retrato_core(uuid,text[],jsonb)"
  "public.fn_cores_apelido_tonalidade()"
  "public._exportar_tecidos_core(uuid,text,text[],text[],integer)"
  "public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer)"
  "public._relatorio_catalogo()"
  "public._relatorio_dim_sql(text)"
  "public._relatorio_executar_core(uuid,jsonb)"
  "public._relatorio_opcoes_core(uuid)"
  "public.lancar_modelo(uuid,date,boolean)"
  "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)"
  "public._avaliar_condicoes_kanban_core(uuid,uuid[])"
  "public._corvo_mapa_permissao()"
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
TABELAS="empresas cores_apelido modelos tenant_config modelo_skus audit_log"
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
  printf 'situacao %s\nbase65 %s\ngravado %s\n' "$(resultado "$EST_OUT" situacao)" "$(resultado "$EST_OUT" base65)" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf 'modelos %s\nempresas %s\ncores_apelido %s\naudit_log %s\n' "$(resultado "$EST_OUT" modelos)" "$(resultado "$EST_OUT" empresas)" "$(resultado "$EST_OUT" cores_apelido)" "$(resultado "$EST_OUT" audit_log)"
} > "$OUT/estado.txt"
echo "OK estado: $(resultado "$EST_OUT" situacao) (65º=$(resultado "$EST_OUT" base65))."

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
  grep -q -E 'TABLE DATA public empresas ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.empresas"
  grep -q -E 'TABLE DATA public cores_apelido ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.cores_apelido"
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
