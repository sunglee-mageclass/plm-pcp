#!/usr/bin/env bash
# DEPLOY F (71º) — BACKUP ANTES DA IDA (só leitura; molde do kit do 70º).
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

# O Deploy F redefine 9 funções e cria uma tabela, funções e gatilhos: o backup guarda o texto de TODAS as funções de public, o retrato do catálogo
# (o mesmo do ensaio: retrato.sql), as regras de public/realtime/storage, a LISTA das funções que o anon executa (a segurança pós-ida prova que ela não mudou) e as contagens.
echo ">>> 1/4 texto de todas as funções de public -> $OUT/funcoes-antes.sql"
psql -X -At -v ON_ERROR_STOP=1 -c "SELECT pg_get_functiondef(p.oid) || ';' FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') ORDER BY p.oid::regprocedure::text" > "$OUT/funcoes-antes.sql" || falhou "falhou a leitura das funções"
grep -q 'FUNCTION public.salvar_config_loja' "$OUT/funcoes-antes.sql" || falhou "salvar_config_loja não foi salva (banco errado?)"
echo "OK $(grep -c 'CREATE OR REPLACE FUNCTION\|CREATE OR REPLACE PROCEDURE' "$OUT/funcoes-antes.sql" | tr -d ' ') funções salvas."

echo ">>> 2/4 retrato do catálogo, regras, funções do anon e contagens -> $OUT/retrato-antes.tsv, policies-antes.txt, anon-exec-antes.txt, tabelas-antes.txt"
psql -X -q -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 -f "$KIT/retrato.sql" > "$OUT/retrato-antes.tsv" || falhou "falhou o retrato do catálogo"
psql -X -At -F '|' -v ON_ERROR_STOP=1 -c "SELECT schemaname, tablename, policyname, cmd, permissive, roles::text, coalesce(qual, ''), coalesce(with_check, '') FROM pg_policies WHERE schemaname IN ('public','realtime','storage') ORDER BY 1,2,3" > "$OUT/policies-antes.txt" || falhou "falhou a leitura das regras"
anon_exec_lista > "$OUT/anon-exec-antes.txt" || falhou "falhou a leitura das funções que o anon executa"
[ -s "$OUT/anon-exec-antes.txt" ] || echo "AVISO: nenhuma função de public executável por anon (lista vazia); a segurança pós-ida compara com uma lista vazia."
psql -X -At -F '|' -v ON_ERROR_STOP=1 -c "SELECT 'modelos', count(*) FROM public.modelos UNION ALL SELECT 'controle_qualidade', count(*) FROM public.controle_qualidade UNION ALL SELECT 'producao_terceirizados', count(*) FROM public.producao_terceirizados UNION ALL SELECT 'modelo_etiquetas', count(*) FROM public.modelo_etiquetas UNION ALL SELECT 'tenant_config', count(*) FROM public.tenant_config UNION ALL SELECT 'audit_log', count(*) FROM public.audit_log" > "$OUT/tabelas-antes.txt" || falhou "falhou a leitura das contagens"
echo "OK retrato $(wc -l < "$OUT/retrato-antes.tsv" | tr -d ' ') objetos, $(wc -l < "$OUT/policies-antes.txt" | tr -d ' ') regras, contagens: $(tr '\n' ' ' < "$OUT/tabelas-antes.txt")"

echo ">>> 3/4 estado atual (posição na cadeia) -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "falhou passo0 --volta"
{
  printf 'situacao %s\nposicao %s\ndirecao %s\nbase70_falhas %s\ngravado %s\n' "$(resultado "$EST_OUT" situacao)" "$(resultado "$EST_OUT" posicao)" "$(resultado "$EST_OUT" direcao)" "$(resultado "$EST_OUT" base70_falhas)" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf 'cnt_frente_cq_pcp %s\ncnt_exp_trava %s\n' "$(awk -F "$(printf '\t')" '$1=="cnt frente_cq_pcp" {print $2}' "$OUT/retrato-antes.tsv")" "$(awk -F "$(printf '\t')" '$1=="cnt exp_trava" {print $2}' "$OUT/retrato-antes.tsv")"
} > "$OUT/estado.txt"
echo "OK estado: $(resultado "$EST_OUT" situacao) (posição $(resultado "$EST_OUT" posicao))."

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
  grep -q -E 'TABLE DATA public produtos_acabados ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.produtos_acabados"
  grep -q -E 'TABLE DATA public tenant_config ' "$OUT/prod-public-auth.sumario.txt" || falhou "dump sem public.tenant_config"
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
