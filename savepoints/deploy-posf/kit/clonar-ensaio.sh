#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — CLONA a cópia local num banco DESCARTÁVEL de ENSAIO e o leva ao 71º (SÓ ENSAIO; NUNCA produção; nunca escreve no banco `postgres`).
# Receita do kit do 71º (pg_dump da base `postgres` — só LEITURA — → CREATE DATABASE ensaio<algo> → pg_restore), com UMA diferença deliberada:
#   o `999940_down` é FREIO (deixa os 4 gatilhos de public.modelo_prova_comentarios no lugar) e a produção (71º) só tem `trg_colab_bump` nessa tabela. Para o clone
#   nascer no 71º de verdade SEM rodar nenhum `_down_drop` (o kit nunca roda esse arquivo), o pg_restore ignora (-L) as 4 entradas TRIGGER dessa tabela
#   (trg_kanban_fila_ins/_upd/_del e audit_modelo_prova_comentarios) — filtradas pela TABELA, porque os mesmos nomes `trg_kanban_fila_*` existem em outras tabelas.
#   Depois roda os 2 `_down` (999950_down → 999940_down; ./gerar-estados.sh --preparar), e a ida do ensaio cria os 4 gatilhos DO ZERO, como na produção.
# `CREATE DATABASE … TEMPLATE postgres` NÃO serve: a prévia do dono está conectada na `postgres` e o Postgres recusa copiar uma base com sessões abertas
# (e este kit nunca derruba a conexão de ninguém).
# Uso: ./clonar-ensaio.sh <ensaio…> [--dump <arquivo>]    (--dump reaproveita um dump já tirado; sem ele tira um novo, em $TMPDIR, só leitura)
#      ./clonar-ensaio.sh <ensaio…> --apagar               (DROP DATABASE só dele; recusa qualquer nome que não seja ensaio<algo>)
set -euo pipefail
umask 077
KIT="$(cd "$(dirname "$0")" && pwd)"
DB="${1:-}"; shift || true
DUMP=""; APAGAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dump) [ $# -ge 2 ] || { echo "--dump exige <arquivo>" >&2; exit 2; }; DUMP="$2"; shift 2 ;;
    --apagar) APAGAR=1; shift ;;
    *) echo "uso: ./clonar-ensaio.sh <ensaio…> [--dump <arquivo>|--apagar]" >&2; exit 2 ;;
  esac
done
die() { echo "PARE: $*" >&2; exit 1; }
[ -n "$DB" ] || die "uso: ./clonar-ensaio.sh <ensaio…> [--dump <arquivo>|--apagar]"
LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$DB" || die "o banco de ensaio tem de se chamar ensaio<algo> (recebi '$DB'); NUNCA o banco da prévia (postgres)."
[ "$DB" != "ensaiodeploye" ] || die "ensaiodeploye é o banco de ensaio do 70º: não use."
[ "$DB" != "ensaiokit71" ] || die "ensaiokit71 é o nome do ensaio do 71º: use outro."
export PGPASSWORD=postgres PGGSSENCMODE=disable
P="127.0.0.1"; PORT=54422
adm() { psql -X -q -At -v ON_ERROR_STOP=1 -h "$P" -p "$PORT" -U postgres -d postgres "$@"; }
CT=supabase_db_banco-local
docker ps --format '{{.Names}}' | grep -qx "$CT" || die "container $CT não está rodando."

existe() { [ "$(adm -c "SELECT count(*) FROM pg_database WHERE datname = '$DB'")" = "1" ]; }
if [ "$APAGAR" = "1" ]; then
  existe || { echo "o banco $DB não existe: nada a apagar."; exit 0; }
  adm -c "DROP DATABASE $DB WITH (FORCE)" && echo "OK: banco de ensaio $DB apagado (só ele)."
  exit 0
fi
existe && die "o banco $DB já existe: escolha outro nome (ou ./clonar-ensaio.sh $DB --apagar, só se ele for SEU)."

if [ -z "$DUMP" ]; then
  DUMP="${TMPDIR:-/tmp}/posf-clone-$(date +%Y%m%d-%H%M%S).dump"
  echo ">>> 1/5 pg_dump (SÓ LEITURA) da base postgres -> $DUMP"
  docker exec -i "$CT" pg_dump -U postgres -Fc -d postgres > "$DUMP" || { rm -f "$DUMP"; die "pg_dump falhou"; }
  [ -s "$DUMP" ] || die "pg_dump vazio"
else
  [ -s "$DUMP" ] || die "dump $DUMP não existe ou está vazio"
  echo ">>> 1/5 reaproveitando o dump $DUMP"
fi

echo ">>> 2/5 lista de restauração SEM as 4 entradas TRIGGER de modelo_prova_comentarios (filtradas pela TABELA)"
LISTA="${TMPDIR:-/tmp}/posf-clone-$$.list"; trap 'rm -f "$LISTA"' EXIT
docker exec -i "$CT" pg_restore -l < "$DUMP" > "$LISTA.todos" || die "pg_restore -l falhou"
# formato: "NNN; oid oid TRIGGER <schema> <tabela> <nome> <dono>"
N_TRG="$(awk '$4=="TRIGGER" && $5=="public" && $6=="modelo_prova_comentarios" && ($7=="trg_kanban_fila_ins" || $7=="trg_kanban_fila_upd" || $7=="trg_kanban_fila_del" || $7=="audit_modelo_prova_comentarios")' "$LISTA.todos" | wc -l | tr -d ' ')"
awk '!($4=="TRIGGER" && $5=="public" && $6=="modelo_prova_comentarios" && ($7=="trg_kanban_fila_ins" || $7=="trg_kanban_fila_upd" || $7=="trg_kanban_fila_del" || $7=="audit_modelo_prova_comentarios"))' "$LISTA.todos" > "$LISTA"
rm -f "$LISTA.todos"
TOTAL_LINHAS="$(grep -vc '^;' "$LISTA" | tr -d ' ')"
echo "   entradas TRIGGER removidas da lista: $N_TRG (a cópia local tem os 4 da 999940 aplicada; 0 = a cópia já está no 71º) | entradas mantidas: $TOTAL_LINHAS"
case "$N_TRG" in 0|4) ;; *) die "esperava 0 ou 4 gatilhos da 999940 no dump (achei $N_TRG): a cópia local está num estado que não conheço." ;; esac
# os outros gatilhos desta tabela (os que NÃO são da frente) têm de continuar na lista
awk '$4=="TRIGGER" && $5=="public" && $6=="modelo_prova_comentarios" {print "   gatilho que FICA em modelo_prova_comentarios: " $7}' "$LISTA"

echo ">>> 3/5 CREATE DATABASE $DB (vazio; só este banco é criado)"
adm -c "CREATE DATABASE $DB"
echo ">>> 4/5 pg_restore dentro do container (PG 17) com a lista filtrada"
docker cp "$DUMP" "$CT:/tmp/$DB.dump" >/dev/null; docker cp "$LISTA" "$CT:/tmp/$DB.list" >/dev/null
ERR="${TMPDIR:-/tmp}/posf-clone-$$.err"
docker exec "$CT" pg_restore -U postgres --no-owner -d "$DB" -L "/tmp/$DB.list" "/tmp/$DB.dump" > /dev/null 2> "$ERR" || true
docker exec "$CT" rm -f "/tmp/$DB.dump" "/tmp/$DB.list" > /dev/null 2>&1 || true
# Erros ESPERADOS (nenhum deles toca objeto do kit): (a) infraestrutura do Supabase que o papel `postgres` do clone não pode recriar (parâmetro log_min_messages, vault.secrets,
# GRANT/ALTER DEFAULT PRIVILEGES em schemas internos, função realtime.list_changes, pg_reload_conf, pg_stat_statements_reset); (b) as 6 FKs de dados órfãos da cópia local
# (cad_tecido_variantes, modelo_tecido_variantes, ocs_etiqueta_itens: o kit do 71º tinha os mesmos). Qualquer OUTRO erro = PARE.
ERR_LOG="${TMPDIR:-/tmp}/posf-clone-$DB.err"; cp "$ERR" "$ERR_LOG"
NERR="$(grep -c '^pg_restore: error' "$ERR" || true)"
INESP="$(grep '^pg_restore: error' "$ERR" | grep -v -E 'permission denied to set parameter|permission denied for table secrets|permission denied for function pg_|function realtime\.list_changes|grant options cannot be granted back to your own grantor|permission denied to change default privileges|violates foreign key constraint "(cad_tecido_variantes|modelo_tecido_variantes|ocs_etiqueta_itens)_' || true)"
NFK="$(grep -c 'violates foreign key constraint' "$ERR" || true)"
echo "   pg_restore: $NERR erro(s) no total, todos ESPERADOS = $((NERR - $(printf '%s' "$INESP" | grep -c . || true))) (FKs de dados órfãos: $NFK; o resto é infraestrutura interna do Supabase); log em $ERR_LOG"
rm -f "$ERR"
[ -z "$INESP" ] || { printf '%s\n' "$INESP" | cut -c1-240 | head -10; die "erro INESPERADO no pg_restore (acima): olhe o clone $DB antes de usar."; }
[ "$NFK" -le 6 ] || die "mais de 6 erros de FK no restore ($NFK): a cópia local tem dado órfão novo; olhe antes de seguir."

echo ">>> 5/5 conferindo o clone"
one() { psql -X -q -At -v ON_ERROR_STOP=1 -h "$P" -p "$PORT" -U postgres -d "$DB" -c "$1"; }
echo "   gatilhos de modelo_prova_comentarios no clone: $(one "SELECT coalesce(string_agg(tgname, ' ' ORDER BY tgname), '(nenhum)') FROM pg_trigger WHERE tgrelid = 'public.modelo_prova_comentarios'::regclass AND NOT tgisinternal")"
echo "   modelos no clone: $(one "SELECT count(*) FROM public.modelos") | funções de public: $(one "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace")"
echo ">>> levando o clone ao 71º: os 2 _down em LIFO (999950_down → 999940_down)"
"$KIT/gerar-estados.sh" --local-copia "$DB" --preparar
echo "OK: clone $DB pronto no 71º (PRE-IDA). Apague-o ao fim com  ./clonar-ensaio.sh $DB --apagar  (e o dump: $DUMP)."
