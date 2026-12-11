#!/usr/bin/env bash
# DEPLOY 59º (NCM só com 8 números + Expedição) — BACKUP ANTES DA IDA (só leitura em produção). Quem roda: o DONO.
# Esta ida MUDA DADO (a limpeza grava o NCM sem ponto em ~24 registros) e cria gatilhos: por isso a ida EXIGE um backup conferido de menos de 6 horas.
# Gera uma pasta NOVA (nunca sobrescreve) em ~/backup-ncm-cq-1112/AAAAMMDD-HHMMSS/ com:
#  1) ncm-modelos.csv, ncm-artigos.csv, ncm-aviamentos.csv — (id, tenant_id, ncm) de TODA linha com NCM, lidos numa transação READ ONLY. A limpeza só mexe nesta coluna: este é o
#     "antes" exato para uma volta manual de dado (a ida também guarda o antes/depois no banco: public._bkp_ncm_digitos);
#  2) funcoes-antes.sql — o texto EXATO (pg_get_functiondef) das 2 funções que a ida troca (_integracao_exemplo e _replicar_cards_plan_tecido_core), com o md5 no cabeçalho
#     (conferido contra o pins.txt: tem de ser o ANTES — ou o DEPOIS, se este backup for rerodado depois da ida);
#  3) prod-public-auth.dump — pg_dump dos schemas public + auth (custom format), pelo pg_dump do container Docker (17), porque o pg_dump do Mac é 15 e recusa servidor 17.
#     CONFERIDO: o sumário (pg_restore -l) tem de listar os DADOS de public.modelos e de auth.users.
# Só depois de tudo conferido a pasta ganha o marcador OK-COMPLETO (é ele que a ida procura). Com --sem-dump (escolha sua, explícita) pula o item 3 e o marcador vira OK-SEM-DUMP.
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

echo ">>> 1/3 NCM de modelos, artigos e aviamentos (psql, transação READ ONLY) -> $OUT/ncm-*.csv"
for t in modelos artigos aviamentos; do
  psql "$DB" -X -q -v ON_ERROR_STOP=1 \
    -c "BEGIN TRANSACTION READ ONLY" \
    -c "COPY (SELECT id, tenant_id, ncm FROM public.$t WHERE ncm IS NOT NULL ORDER BY id) TO STDOUT WITH (FORMAT csv, HEADER true)" \
    -c "ROLLBACK" > "$OUT/ncm-$t.csv" || falhou "falhou o passo 1 ($t: tabela ausente? conexão?)"
  LINHAS="$(csv_registros "$OUT/ncm-$t.csv")" || falhou "não consegui contar os registros do CSV de $t"
  NTAB="$(psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.$t WHERE ncm IS NOT NULL")" || falhou "falhou a contagem de $t"
  # DIVERGÊNCIA = FATAL: o backup não bate com a tabela (alguém gravou NCM entre as duas leituras?). Nenhum marcador de backup conferido é gravado (a ida o exige).
  [ "$LINHAS" = "$NTAB" ] || falhou "o CSV de $t tem $LINHAS registro(s) e a tabela tem $NTAB: backup NÃO conferido (alguém gravou NCM neste instante? rode de novo) — nenhum marcador OK-* foi gravado"
  echo "OK $t: $NTAB registro(s) com NCM salvos (CSV = tabela)."
done

echo ">>> 2/3 texto das 2 funções que a ida troca (só SELECT) -> $OUT/funcoes-antes.sql"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (
  to_regprocedure('public._integracao_exemplo(text[],integer)'),
  to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)'))
ORDER BY p.proname" > "$OUT/funcoes-antes.sql" || falhou "falhou o passo 2"
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq 2 ] || { mv "$OUT/funcoes-antes.sql" "$OUT/INCOMPLETO-funcoes-antes.sql"; die "BACKUP INCOMPLETO: achei $N de 2 funções (renomeei para $OUT/INCOMPLETO-funcoes-antes.sql). Nada foi aplicado."; }
if [ -f "$PINS_TXT" ]; then
  for par in "_integracao_exemplo:$FN_EXEMPLO" "_replicar_cards_plan_tecido_core:$FN_REPLICAR"; do
    nome="${par%%:*}"; sig="${par#*:}"
    ma="$(fn_do_pin def_antes "$sig")"; md="$(fn_do_pin def_depois "$sig")"
    if grep -q -E "^-- (public\.)?${nome}\(.*\) md5=${ma} " "$OUT/funcoes-antes.sql"; then
      echo "OK $nome: md5 = ANTES esperado (${ma:0:8}…)"
    elif grep -q -E "^-- (public\.)?${nome}\(.*\) md5=${md} " "$OUT/funcoes-antes.sql"; then
      echo "AVISO: $nome já está no DEPOIS (md5 ${md:0:8}…): a ida já foi aplicada? Este arquivo NÃO é o ANTES verdadeiro — o ANTES é o do 1º backup."
    else
      echo "AVISO: o md5 de $nome no backup NÃO é o ANTES esperado (${ma:0:8}…): o Passo 0 vai PARAR por isso (produção divergiu da cópia)."
    fi
  done
fi
echo "OK 2 funções, $(wc -l < "$OUT/funcoes-antes.sql" | tr -d ' ') linhas."

if [ "$SEM_DUMP" -eq 1 ]; then
  echo ">>> 3/3 --sem-dump: SEM pg_dump (escolha explícita). Os CSV + o texto das funções + a tabela public._bkp_ncm_digitos (criada pela ida) cobrem a volta de dado."
  MARCA="OK-SEM-DUMP"
else
  echo ">>> 3/3 pg_dump dos schemas public + auth (container Docker) -> $OUT/prod-public-auth.dump"
  DB_DOCKER="${KIT_ENSAIO_DB_DOCKER:-$DB}"   # KIT_ENSAIO_DB_DOCKER só vale no modo ensaio (KIT_ENSAIO=1): de dentro do container o banco de ensaio tem outro endereço
  if [ "$DB_DOCKER" != "$DB" ]; then
    # (só no ensaio) o endereço do container difere: CSV/funções (psql do Mac, $DB) e dump (container, $DB_DOCKER) TÊM de sair do MESMO banco: mesmo nome de banco e mesmo system_identifier
    ID_HOST="$(psql "$DB" -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()" 2>/dev/null || true)"
    ID_DOCKER="$(DBURL="$DB_DOCKER" docker exec -e DBURL supabase_db_banco-local sh -c 'psql "$DBURL" -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()"' 2>/dev/null || true)"
    mesmo_banco "$ID_HOST" "$ID_DOCKER" || falhou "KIT_ENSAIO_DB_DOCKER aponta para OUTRO banco que o do psql (ou não consegui conferir): CSV e dump têm de sair do mesmo banco"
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
echo "ATENÇÃO: a pasta $OUT tem DADO DE PRODUÇÃO (só você lê). NÃO apague $BKP_RAIZ agora: ela É a volta manual de dado. Ainda há outros deploys na fila que usam a mesma URL e os outros ~/backup-*."
