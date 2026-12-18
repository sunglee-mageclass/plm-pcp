#!/usr/bin/env bash
# DEPLOY A2 (63º: LOSS do tecido) — BACKUP ANTES DA IDA (só leitura em produção). Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTE deploy).
# A ida do Deploy A2 NÃO muda dado (a 370000 e a 375000 só trocam o texto de 3 funções; a 370000 cria 1 helper), mas o pg_dump é a rede de segurança do deploy. A ida EXIGE um backup conferido de menos de 6 horas, do MESMO modo e do MESMO alvo.
# Gera uma pasta NOVA (nunca sobrescreve) em ~/backup-deploy-a2/AAAAMMDD-HHMMSS/ com:
#  1) funcoes-antes.sql — o texto EXATO (pg_get_functiondef) das funções que a 370000 e a 375000 trocam e que JÁ existem (a necessidade, a prévia e a gravação do card pelo plano; o helper é novo), com o md5 no cabeçalho de cada uma (conferido contra o pins.txt:
#     antes da ida o md5 tem de ser o ANTES da cadeia). É a volta MANUAL das funções (a volta do kit são os _down);
#  2) prod-public-auth.dump — pg_dump dos schemas public + auth (custom format), pelo pg_dump do CONTAINER Docker (17), porque o pg_dump do Mac é 15 e recusa servidor 17.
#     CONFERIDO: o sumário (pg_restore -l) tem de listar os DADOS de public.modelos, public.modelo_grades e auth.users;
#  3) estado.txt — o estado da migration da ida (ANTES/DEPOIS) no momento do backup: é a PROVA de que o backup foi feito antes ou depois da ida.
# Só depois de tudo conferido a pasta ganha o marcador OK-COMPLETO (é ele que a ida procura). Com --sem-dump (escolha sua, explícita) pula o item 2 e o marcador vira OK-SEM-DUMP — que a ida NÃO aceita sozinha: a ida EXIGE OK-COMPLETO; seguir sem dump é DECISÃO DO DONO (./ida.sh --aceito-sem-dump + digitar SEM-DUMP).
# Rerodar NÃO apaga o anterior: o 1º backup (antes de qualquer ida) é o ANTES verdadeiro — não o apague até o deploy estar conferido E você não precisar mais da volta.
# A pasta tem DADO DE PRODUÇÃO (inclui a tabela de usuários): só você lê (chmod 700/600).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init
SEM_DUMP=0
case "${1:-}" in "") ;; --sem-dump) SEM_DUMP=1 ;; *) die "uso: ./backup.sh [--sem-dump]" ;; esac
[ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
OUT="$BKP_RAIZ/$(date +%Y%m%d-%H%M%S)"
[ ! -e "$OUT" ] || die "$OUT já existe (rode de novo em 1 segundo)"
mkdir "$OUT" && chmod 700 "$OUT"
falhou() { rm -f "$OUT"/* 2>/dev/null || true; rmdir "$OUT" 2>/dev/null || true; die "$1 (nada foi aplicado em produção; apaguei os arquivos parciais e a pasta)"; }

echo ">>> 1/3 texto das funções que a ida troca (só SELECT) -> $OUT/funcoes-antes.sql"
# as funções desta ida = as assinaturas distintas das linhas FN do pins.txt DAS MIGRATIONS DA IDA (CHAVES_IDA; as do Deploy A já estão em produção); as NOVAS (ANTES = "-") só entram se já existirem (num backup refeito DEPOIS da ida).
SIGS="$(pins_blob_ida | awk -F'|' '$1=="FN"{print $3}' | LC_ALL=C sort -u)"
[ -n "$SIGS" ] || falhou "o pins.txt não trouxe nenhuma função (rode ./repin.sh)"
LISTA_SIGS="$(printf '%s\n' "$SIGS" | sed "s/'/''/g; s/^/'/; s/\$/'/" | paste -sd, -)"
N_ESPERADO="$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM unnest(ARRAY[$LISTA_SIGS]) AS s WHERE to_regprocedure(s) IS NOT NULL")" || falhou "falhou o passo 1 (conexão?)"
# as que JÁ existem hoje (ANTES = md5, não "-"): todas têm de estar lá (2 no Deploy A2: a necessidade e a prévia); as novas só existem se a ida já passou
N_MIN="$(pins_blob_ida | awk -F'|' '$1=="FN" && !($3 in vistas) { vistas[$3]=1; if ($4 != "-") n++ } END { print n+0 }')"
[ "$N_ESPERADO" -ge "$N_MIN" ] || falhou "só $N_ESPERADO das funções da entrega existem no banco alvo (esperado ao menos $N_MIN, as que já existem hoje): este NÃO é o banco esperado"
psql -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest(ARRAY[$LISTA_SIGS]) AS s)
ORDER BY p.proname, p.oid::regprocedure::text" > "$OUT/funcoes-antes.sql" || falhou "falhou o passo 1"
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq "$N_ESPERADO" ] || { mv "$OUT/funcoes-antes.sql" "$OUT/INCOMPLETO-funcoes-antes.sql"; die "BACKUP INCOMPLETO: achei $N de $N_ESPERADO funções (renomeei para $OUT/INCOMPLETO-funcoes-antes.sql). Nada foi aplicado."; }
# o md5 de cada função existente tem de ser o ANTES da cadeia (a 1ª migration que a redefine); função nova já existente (backup depois da ida) só avisa
N_ANTES=0; N_OUTRO=0
while IFS= read -r sig; do
  sig_sem_schema="${sig#public.}"   # o regprocedure::text do banco omite "public." (está no search_path)
  atual="$(sed -n "s#^-- $(printf '%s' "$sig_sem_schema" | sed 's/[][\.*^$/]/\\&/g') md5=\([0-9a-f]\{32\}\) .*#\1#p" "$OUT/funcoes-antes.sql" | head -1)"
  [ -n "$atual" ] || continue
  primeira_antes="$(pins_blob_ida | awk -F'|' -v s="$sig" '$1=="FN" && $3==s && !achou {print $4; achou=1}')"
  if [ "$atual" = "$primeira_antes" ]; then N_ANTES=$((N_ANTES + 1)); else N_OUTRO=$((N_OUTRO + 1)); fi
done <<<"$SIGS"
echo "OK $N funções, $(wc -l < "$OUT/funcoes-antes.sql" | tr -d ' ') linhas. md5 = ANTES da cadeia: $N_ANTES; outro (já aplicada, parcial ou diferente): $N_OUTRO."
if [ "$N_OUTRO" -gt 0 ]; then
  echo "AVISO: $N_OUTRO função(ões) NÃO está(ão) no ANTES: ou a ida já foi (total ou parcialmente) aplicada — então este arquivo NÃO é o ANTES verdadeiro (o ANTES é o do 1º backup) —, ou produção divergiu da cópia (o Passo 0 PARA por isso)."
fi

# PROVA de em que momento este backup foi feito: o estado da migration da ida NESTE instante (só leitura: o mesmo Passo 0 do modo --volta, que não confere o git).
echo ">>> 2/3 estado da(s) $N_MIGS migration(ões) da ida agora (só leitura) -> $OUT/estado.txt"
EST_OUT="$("$KIT/passo0.sh" --volta 2>&1)" || falhou "não consegui ler o estado das migrations (Passo 0 em modo --volta: conexão?)"
{ for k in $CHAVES_IDA; do e="$(resultado "$EST_OUT" "m$k")"; [ -n "$e" ] || falhou "o Passo 0 não trouxe o estado da migration $k"; printf 'm%s %s\n' "$k" "$e"; done
  printf 'situacao %s\ngravado %s\n' "$(resultado "$EST_OUT" situacao)" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf 'modelos %s\nvagas_plan_tecido %s\nmateriais_plan_tecido %s\naudit_log %s\nocs_tecido %s\nkanban_hist %s\n' "$(resultado "$EST_OUT" modelos)" "$(resultado "$EST_OUT" vagas_plan_tecido)" "$(resultado "$EST_OUT" materiais_plan_tecido)" "$(resultado "$EST_OUT" audit_log)" "$(resultado "$EST_OUT" ocs_tecido)" "$(resultado "$EST_OUT" kanban_hist)"
} > "$OUT/estado.txt"
echo "OK estado gravado: situação $(resultado "$EST_OUT" situacao) ($(for k in $CHAVES_IDA; do printf '%s ' "$(resultado "$EST_OUT" "m$k" | cut -c1-3)"; done))"

if [ "$SEM_DUMP" -eq 1 ]; then
  echo ">>> 3/3 --sem-dump: SEM pg_dump (escolha explícita). Só o texto das funções fica guardado (as migrations não mudam dado, mas o dump é a rede de segurança do deploy). A IDA NÃO ACEITA este backup sem decisão do dono."
  MARCA="OK-SEM-DUMP"
else
  echo ">>> 3/3 pg_dump dos schemas public + auth (container Docker) -> $OUT/prod-public-auth.dump"
  DB_DOCKER="${KIT_ENSAIO_DB_DOCKER:-$DB}"   # KIT_ENSAIO_DB_DOCKER só vale no modo ensaio (KIT_ENSAIO=1): de dentro do container o banco de ensaio tem outro endereço
  if [ "$DB_DOCKER" != "$DB" ]; then
    # (só no ensaio) o endereço do container difere: o texto das funções (psql do Mac, $DB) e o dump (container, $DB_DOCKER) TÊM de sair do MESMO banco: mesmo nome de banco e mesmo system_identifier
    ID_HOST="$(psql -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()" 2>/dev/null || true)"
    ID_DOCKER="$(docker_com_pg "$DB_DOCKER" psql -X -Atc "select current_database()||chr(47)||system_identifier from pg_control_system()" 2>/dev/null || true)"
    mesmo_banco "$ID_HOST" "$ID_DOCKER" || falhou "KIT_ENSAIO_DB_DOCKER aponta para OUTRO banco que o do psql (ou não consegui conferir): o texto das funções e o dump têm de sair do mesmo banco"
  fi
  docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^supabase_db_banco-local$' \
    || falhou "o container supabase_db_banco-local não está rodando (o pg_dump do Mac é 15 e recusa o servidor 17). Suba o Docker, ou rode ./backup.sh --sem-dump SÓ se o DONO decidir seguir sem o dump (a ida não o aceita sozinha)"
  if docker_com_pg "$DB_DOCKER" pg_dump --schema=public --schema=auth --no-owner -Fc > "$OUT/prod-public-auth.dump"; then
    [ -s "$OUT/prod-public-auth.dump" ] || falhou "o pg_dump saiu vazio"
  else
    falhou "o pg_dump falhou (rede/versão/permissão). Rode de novo, ou ./backup.sh --sem-dump SÓ se o DONO decidir seguir sem o dump (a ida não o aceita sozinha)"
  fi
  # CONFERE: o sumário do dump lista os DADOS das tabelas (não só o esquema)
  docker exec -i supabase_db_banco-local pg_restore -l < "$OUT/prod-public-auth.dump" > "$OUT/prod-public-auth.sumario.txt" 2>/dev/null \
    || falhou "o pg_restore -l não conseguiu ler o dump (arquivo corrompido?)"
  grep -q -E 'TABLE DATA public modelos ' "$OUT/prod-public-auth.sumario.txt" || falhou "o dump NÃO lista os dados de public.modelos (sumário em $OUT/prod-public-auth.sumario.txt)"
  grep -q -E 'TABLE DATA public modelo_grades ' "$OUT/prod-public-auth.sumario.txt" || falhou "o dump NÃO lista os dados de public.modelo_grades (sumário em $OUT/prod-public-auth.sumario.txt)"
  grep -q -E 'TABLE DATA auth users ' "$OUT/prod-public-auth.sumario.txt" || falhou "o dump NÃO lista os dados de auth.users (sumário em $OUT/prod-public-auth.sumario.txt)"
  NTOC="$(grep -c 'TABLE DATA' "$OUT/prod-public-auth.sumario.txt" || true)"
  echo "OK $(du -h "$OUT/prod-public-auth.dump" | cut -f1) -> $OUT/prod-public-auth.dump ($NTOC tabelas com dados no sumário, inclusive public.modelos, public.modelo_grades e auth.users)"
  MARCA="OK-COMPLETO"
fi
printf 'backup conferido em %s\nmodo %s\nalvo %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$(modo_atual)" "$(alvo_para_marca)" > "$OUT/$MARCA"   # a ida só aceita marcador do MESMO modo e do MESMO alvo
chmod 600 "$OUT"/* 2>/dev/null || true
ls -la "$OUT"
if [ "$MARCA" = "OK-COMPLETO" ]; then echo "Marcador $MARCA gravado: a ida aceita esta pasta por 6 horas."; else echo "Marcador $MARCA gravado: a ida NÃO o aceita sozinha (exige o OK-COMPLETO, com o pg_dump). Só por decisão do DONO: ./ida.sh --aceito-sem-dump (e digitar SEM-DUMP). O normal é subir o Docker e rodar ./backup.sh sem --sem-dump."; fi
echo "ATENÇÃO: a pasta $OUT tem DADO DE PRODUÇÃO (só você lê). NÃO apague $BKP_RAIZ agora: ela É a volta manual."
