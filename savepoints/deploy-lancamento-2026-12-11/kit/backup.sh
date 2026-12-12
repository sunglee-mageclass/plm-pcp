#!/usr/bin/env bash
# DEPLOY 60º (Lançamento configurável + Status/Lacrado/Molde) — BACKUP ANTES DA IDA (só leitura em produção). Quem roda: o DONO.
# Esta ida NÃO muda nenhum dado que já existe (cria 1 tabela nova com a lista 1 a 5 por loja, 2 colunas novas em modelos e troca o texto de 7 funções), mas a ida pega trava em tabelas
# importantes e a volta NÃO devolve tudo sozinha: por isso a ida EXIGE um backup conferido de menos de 6 horas (o mesmo critério dos outros deploys).
# Gera uma pasta NOVA (nunca sobrescreve) em ~/backup-lancamento-1112/AAAAMMDD-HHMMSS/ com:
#  1) funcoes-antes.sql — o texto EXATO (pg_get_functiondef) das 6 ou 7 funções que a ida troca (seed de lojas, rótulo do Relatório, salvar do card, 2 dashboards, exportar, relatório),
#     com o md5 no cabeçalho de cada uma (conferido contra o pins.txt: tem de ser o ANTES — ou o DEPOIS, se este backup for rerodado depois da ida). É a volta MANUAL das funções;
#  2) prod-public-auth.dump — pg_dump dos schemas public + auth (custom format), pelo pg_dump do container Docker (17), porque o pg_dump do Mac é 15 e recusa servidor 17.
#     CONFERIDO: o sumário (pg_restore -l) tem de listar os DADOS de public.modelos e de auth.users.
#  3) estado.txt — o estado das 2 migrations no momento do backup (ANTES/DEPOIS/NEUTRA; tabela lancamento_opcoes existe?): é a PROVA de que o backup foi feito antes ou depois da ida, usada pelo ./volta-drop.sh.
# Só depois de tudo conferido a pasta ganha o marcador OK-COMPLETO (é ele que a ida procura). Com --sem-dump (escolha sua, explícita) pula o item 2 e o marcador vira OK-SEM-DUMP.
# Rerodar NÃO apaga o anterior: o 1º backup (antes de qualquer ida) é o ANTES verdadeiro — não o apague até o deploy estar conferido E você não precisar mais da volta.
# A pasta tem DADO DE PRODUÇÃO (inclui a tabela de usuários): só você lê (chmod 700/600).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init
SEM_DUMP=0
case "${1:-}" in "") ;; --sem-dump) SEM_DUMP=1 ;; *) die "uso: ./backup.sh [--sem-dump]" ;; esac

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
OUT="$BKP_RAIZ/$(date +%Y%m%d-%H%M%S)"
[ ! -e "$OUT" ] || die "$OUT já existe (rode de novo em 1 segundo)"
mkdir "$OUT" && chmod 700 "$OUT"
falhou() { rm -f "$OUT"/* 2>/dev/null || true; rmdir "$OUT" 2>/dev/null || true; die "$1 (nada foi aplicado em produção; apaguei os arquivos parciais e a pasta)"; }

echo ">>> 1/2 texto das funções que a ida troca (só SELECT) -> $OUT/funcoes-antes.sql"
TEM_CAT="$(psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "SELECT to_regprocedure('public._relatorio_catalogo()') IS NOT NULL")" || falhou "falhou o passo 1 (conexão?)"
LISTA_SIGS="'$FN_SEED','$FN_S_CARD','$FN_S_DCOL','$FN_S_DPRO','$FN_S_EXPO','$FN_S_REL'"
N_ESPERADO=6
if [ "$TEM_CAT" = "t" ]; then LISTA_SIGS="$LISTA_SIGS,'$FN_CATALOGO'"; N_ESPERADO=7; fi
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest(ARRAY[$LISTA_SIGS]) AS s)
ORDER BY p.proname" > "$OUT/funcoes-antes.sql" || falhou "falhou o passo 1"
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq "$N_ESPERADO" ] || { mv "$OUT/funcoes-antes.sql" "$OUT/INCOMPLETO-funcoes-antes.sql"; die "BACKUP INCOMPLETO: achei $N de $N_ESPERADO funções (renomeei para $OUT/INCOMPLETO-funcoes-antes.sql). Nada foi aplicado."; }
if [ -f "$PINS_TXT" ]; then
  for sig in "$FN_SEED" "$FN_S_CARD" "$FN_S_DCOL" "$FN_S_DPRO" "$FN_S_EXPO" "$FN_S_REL" "$FN_CATALOGO"; do
    nome="$(nome_da_funcao "$sig")"
    [ "$sig" != "$FN_CATALOGO" ] || [ "$TEM_CAT" = "t" ] || continue
    ma="$(fn_do_pin antes "$sig")"; md="$(fn_do_pin depois "$sig")"
    if grep -q -E "^-- .*${nome}\(.*\) md5=${ma} " "$OUT/funcoes-antes.sql"; then
      echo "OK $nome: md5 = ANTES esperado (${ma:0:8}…)"
    elif grep -q -E "^-- .*${nome}\(.*\) md5=${md} " "$OUT/funcoes-antes.sql"; then
      echo "AVISO: $nome já está no DEPOIS (md5 ${md:0:8}…): a ida já foi aplicada? Este arquivo NÃO é o ANTES verdadeiro — o ANTES é o do 1º backup."
    else
      echo "AVISO: o md5 de $nome no backup NÃO é o ANTES esperado (${ma:0:8}…): o Passo 0 vai PARAR por isso (produção divergiu da cópia)."
    fi
  done
fi
echo "OK $N funções, $(wc -l < "$OUT/funcoes-antes.sql" | tr -d ' ') linhas."

# PROVA de em que momento este backup foi feito: o estado das 2 migrations NESTE instante (só leitura: o mesmo Passo 0 do modo --volta, que não confere o git). O ./volta-drop.sh só aceita apagar dado
# (colunas lacrado/molde, tabela lancamento_opcoes) com um backup cujo estado.txt PROVE que essas colunas/tabela já existiam (backup feito DEPOIS da ida); um backup de antes da ida diz ANTES/ANTES.
echo ">>> estado das 2 migrations agora (só leitura) -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "não consegui ler o estado das 2 migrations (Passo 0 em modo --volta: conexão?)"
E_LANC="$(resultado "$EST_OUT" m100000)"; E_SLM="$(resultado "$EST_OUT" m110000)"; E_TAB="$(resultado "$EST_OUT" tabela_lancamento)"
{ [ -n "$E_LANC" ] && [ -n "$E_SLM" ] && [ -n "$E_TAB" ]; } || falhou "o Passo 0 não trouxe o estado das 2 migrations"
printf 'm100000 %s\nm110000 %s\ntabela_lancamento %s\ngravado %s\n' "$E_LANC" "$E_SLM" "$E_TAB" "$(date '+%Y-%m-%d %H:%M:%S')" > "$OUT/estado.txt"
echo "OK estado das 2 migrations gravado: Lançamento = $E_LANC | Status/Lacrado/Molde = $E_SLM | tabela lancamento_opcoes existe = $E_TAB"

if [ "$SEM_DUMP" -eq 1 ]; then
  echo ">>> 2/2 --sem-dump: SEM pg_dump (escolha explícita). Só o texto das funções fica guardado: a volta de DADO (status 'aprovado', lacrados, moldes, opções de Lançamento) não tem de onde vir."
  MARCA="OK-SEM-DUMP"
else
  echo ">>> 2/2 pg_dump dos schemas public + auth (container Docker) -> $OUT/prod-public-auth.dump"
  DB_DOCKER="${KIT_ENSAIO_DB_DOCKER:-$DB}"   # KIT_ENSAIO_DB_DOCKER só vale no modo ensaio (KIT_ENSAIO=1): de dentro do container o banco de ensaio tem outro endereço
  if [ "$DB_DOCKER" != "$DB" ]; then
    # (só no ensaio) o endereço do container difere: o texto das funções (psql do Mac, $DB) e o dump (container, $DB_DOCKER) TÊM de sair do MESMO banco: mesmo nome de banco e mesmo system_identifier
    ID_HOST="$(psql "$DB" -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()" 2>/dev/null || true)"
    ID_DOCKER="$(DBURL="$DB_DOCKER" docker exec -e DBURL supabase_db_banco-local sh -c 'psql "$DBURL" -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()"' 2>/dev/null || true)"
    mesmo_banco "$ID_HOST" "$ID_DOCKER" || falhou "KIT_ENSAIO_DB_DOCKER aponta para OUTRO banco que o do psql (ou não consegui conferir): o texto das funções e o dump têm de sair do mesmo banco"
  fi
  docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^supabase_db_banco-local$' \
    || falhou "o container supabase_db_banco-local não está rodando (o pg_dump do Mac é 15 e recusa o servidor 17). Suba o Docker, ou rode ./backup.sh --sem-dump se você decidir seguir sem o dump completo"
  if DBURL="$DB_DOCKER" docker exec -e DBURL supabase_db_banco-local sh -c 'pg_dump "$DBURL" --schema=public --schema=auth --no-owner -Fc' > "$OUT/prod-public-auth.dump"; then
    [ -s "$OUT/prod-public-auth.dump" ] || falhou "o pg_dump saiu vazio"
  else
    falhou "o pg_dump falhou (rede/versão/permissão). Rode de novo, ou ./backup.sh --sem-dump se você decidir seguir sem o dump completo"
  fi
  # CONFERE: o sumário do dump lista os DADOS das tabelas (não só o esquema)
  docker exec -i supabase_db_banco-local pg_restore -l < "$OUT/prod-public-auth.dump" > "$OUT/prod-public-auth.sumario.txt" 2>/dev/null \
    || falhou "o pg_restore -l não conseguiu ler o dump (arquivo corrompido?)"
  grep -q -E 'TABLE DATA public modelos ' "$OUT/prod-public-auth.sumario.txt" || falhou "o dump NÃO lista os dados de public.modelos (sumário em $OUT/prod-public-auth.sumario.txt)"
  grep -q -E 'TABLE DATA auth users ' "$OUT/prod-public-auth.sumario.txt" || falhou "o dump NÃO lista os dados de auth.users (sumário em $OUT/prod-public-auth.sumario.txt)"
  NTOC="$(grep -c 'TABLE DATA' "$OUT/prod-public-auth.sumario.txt" || true)"
  echo "OK $(du -h "$OUT/prod-public-auth.dump" | cut -f1) -> $OUT/prod-public-auth.dump ($NTOC tabelas com dados no sumário, inclusive public.modelos e auth.users)"
  MARCA="OK-COMPLETO"
fi
printf 'backup conferido em %s\nmodo %s\nalvo %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$(modo_atual)" "$(alvo_para_marca)" > "$OUT/$MARCA"   # a ida só aceita marcador do MESMO modo e do MESMO alvo
chmod 600 "$OUT"/* 2>/dev/null || true
ls -la "$OUT"
echo "Marcador $MARCA gravado: a ida aceita esta pasta por 6 horas."
echo "ATENÇÃO: a pasta $OUT tem DADO DE PRODUÇÃO (só você lê). NÃO apague $BKP_RAIZ agora: ela É a volta manual. Ainda há outros deploys na fila que usam a mesma URL e os outros ~/backup-*."
