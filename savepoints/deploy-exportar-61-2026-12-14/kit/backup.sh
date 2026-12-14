#!/usr/bin/env bash
# DEPLOY 61º (Exportar: obrigatórios em vermelho + tecido por mês/pedido; Histórico "quem moveu") — BACKUP ANTES DA IDA (só leitura em produção). Quem roda: o DONO.
# Esta ida NÃO muda nenhum dado (cria 2 funções e troca o texto de 2: só catálogo, sem trava de tabela), mas a volta manual das funções precisa do texto exato de antes e o pg_dump é a rede de segurança do
# deploy inteiro: por isso a ida EXIGE um backup conferido de menos de 6 horas (o mesmo critério dos outros deploys).
# Gera uma pasta NOVA (nunca sobrescreve) em ~/backup-exportar-61-1412/AAAAMMDD-HHMMSS/ com:
#  1) funcoes-antes.sql — o texto EXATO (pg_get_functiondef) das funções que a ida troca e que JÁ existem: o core do tecido (_exportar_tecidos_core) e historico_modelo (2 funções); as 2 funções novas
#     dos obrigatórios (exportar_obrigatorios e o _core dela) só entram se já existirem (num backup refeito DEPOIS da ida), com o md5 no cabeçalho de cada uma (conferido contra o pins.txt: o do core tem de
#     ser a9b86fc2 e o do histórico 0962a09b = o ANTES). É a volta MANUAL das funções;
#  2) prod-public-auth.dump — pg_dump dos schemas public + auth (custom format), pelo pg_dump do container Docker (17), porque o pg_dump do Mac é 15 e recusa servidor 17.
#     CONFERIDO: o sumário (pg_restore -l) tem de listar os DADOS de public.modelos e de auth.users;
#  3) estado.txt — o estado das 5 migrations no momento do backup (ANTES/DEPOIS + nível do core do tecido): é a PROVA de que o backup foi feito antes ou depois da ida.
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
# o core do tecido e historico_modelo existem em produção HOJE; as 2 funções dos obrigatórios são NOVAS (ausentes no ANTES): entram só se já existirem. Conta o que existe (não afirma N fixo).
LISTA_SIGS="'$FN_TEC_CORE','$FN_HIST','$FN_OBR_CORE','$FN_OBR_WRAP'"
N_ESPERADO="$(psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM unnest(ARRAY[$LISTA_SIGS]) AS s WHERE to_regprocedure(s) IS NOT NULL")" || falhou "falhou o passo 1 (conexão?)"
[ "$N_ESPERADO" -ge 2 ] || falhou "o core do tecido e/ou historico_modelo não existem no banco alvo (achei $N_ESPERADO das 4 funções do lote): este NÃO é o banco esperado"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest(ARRAY[$LISTA_SIGS]) AS s)
ORDER BY p.proname" > "$OUT/funcoes-antes.sql" || falhou "falhou o passo 1"
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq "$N_ESPERADO" ] || { mv "$OUT/funcoes-antes.sql" "$OUT/INCOMPLETO-funcoes-antes.sql"; die "BACKUP INCOMPLETO: achei $N de $N_ESPERADO funções (renomeei para $OUT/INCOMPLETO-funcoes-antes.sql). Nada foi aplicado."; }
if [ -f "$PINS_TXT" ]; then
  for sig in "$FN_TEC_CORE" "$FN_HIST" "$FN_OBR_CORE" "$FN_OBR_WRAP"; do
    nome="$(nome_da_funcao "$sig")"
    if ! grep -q -E "^-- .*${nome}\(.*\) md5=" "$OUT/funcoes-antes.sql"; then
      case "$sig" in
        "$FN_OBR_CORE"|"$FN_OBR_WRAP") echo "OK $nome: ausente (função NOVA do lote: o esperado ANTES da ida)" ;;
        *) echo "AVISO: $nome NÃO existe no banco alvo (em produção ela existe hoje): este não parece o banco esperado — o Passo 0 vai PARAR por isso." ;;
      esac
      continue
    fi
    ok_kind=""
    for kind in antes apos110000 apos111000 depois; do
      m="$(fn_do_pin "$kind" "$sig")"
      [ -n "$m" ] || continue
      if grep -q -E "^-- .*${nome}\(.*\) md5=${m} " "$OUT/funcoes-antes.sql"; then ok_kind="$kind ${m:0:8}"; break; fi
    done
    case "$ok_kind" in
      "antes "*)      echo "OK $nome: md5 = ANTES esperado (${ok_kind#* }…)" ;;
      "")             echo "AVISO: o md5 de $nome no backup NÃO é nenhum dos esperados do pins.txt: o Passo 0 vai PARAR por isso (produção divergiu da cópia)." ;;
      *)              echo "AVISO: $nome está no estado '${ok_kind%% *}' (md5 ${ok_kind#* }…), não no ANTES: a ida já foi (total ou parcialmente) aplicada? Este arquivo NÃO é o ANTES verdadeiro — o ANTES é o do 1º backup." ;;
    esac
  done
fi
echo "OK $N funções, $(wc -l < "$OUT/funcoes-antes.sql" | tr -d ' ') linhas."

# PROVA de em que momento este backup foi feito: o estado das 5 migrations NESTE instante (só leitura: o mesmo Passo 0 do modo --volta, que não confere o git). Um backup de antes da ida diz ANTES nas 5;
# um feito depois diz DEPOIS (e o nível do core do tecido): é o que distingue "o ANTES verdadeiro" de um backup refeito depois.
echo ">>> estado das 5 migrations agora (só leitura) -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "não consegui ler o estado das 5 migrations (Passo 0 em modo --volta: conexão?)"
E_1="$(resultado "$EST_OUT" m100000)"; E_2="$(resultado "$EST_OUT" m110000)"; E_3="$(resultado "$EST_OUT" m111000)"; E_4="$(resultado "$EST_OUT" m112000)"; E_5="$(resultado "$EST_OUT" m120000)"; E_N="$(resultado "$EST_OUT" tec_nivel)"
{ [ -n "$E_1" ] && [ -n "$E_2" ] && [ -n "$E_3" ] && [ -n "$E_4" ] && [ -n "$E_5" ] && [ -n "$E_N" ]; } || falhou "o Passo 0 não trouxe o estado das 5 migrations"
printf 'm100000 %s\nm110000 %s\nm111000 %s\nm112000 %s\nm120000 %s\ntec_nivel %s\ngravado %s\n' "$E_1" "$E_2" "$E_3" "$E_4" "$E_5" "$E_N" "$(date '+%Y-%m-%d %H:%M:%S')" > "$OUT/estado.txt"
echo "OK estado das 5 migrations gravado: obrigatórios = $E_1 | tecido por mês = $E_2 | por pedido = $E_3 | ajustes = $E_4 | histórico = $E_5 | core do tecido no nível $E_N de 3"

if [ "$SEM_DUMP" -eq 1 ]; then
  echo ">>> 2/2 --sem-dump: SEM pg_dump (escolha explícita). Só o texto das funções fica guardado: a volta de DADO não tem de onde vir (esta ida não muda nenhum dado, mas o dump é a rede de segurança do deploy)."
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
