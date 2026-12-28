#!/usr/bin/env bash
# md5-cq-pcp.sh - md5 (pg_get_functiondef) das funcoes do CQ do PCP, DEPOIS da ida e NEUTRO depois do _down.
#
# Uso:  .superpowers/sdd/2026-12-28-deploy-f/mig/md5-cq-pcp.sh
# Saida (stdout), uma linha por funcao, na ordem do cabecalho ACCEPTED-MD5 da migration:
#       assinatura<TAB>DEPOIS<TAB>NEUTRO
#
# O QUE FAZ: monta UM arquivo SQL temporario (BEGIN; ida; [ida 999920]; le DEPOIS; [_down 999920]; _down 999900; le NEUTRO; ROLLBACK;)
#   e roda no banco com ON_ERROR_STOP. NADA e gravado: o fim e sempre ROLLBACK.
#   As migrations tem BEGIN;/COMMIT; proprios: o script tira os dois pela MESMA regra do `semTransacao` de tests/integration/mig-txn.ts
#   (exatamente 1 de cada, em linha propria; recusa outro controle de transacao e meta-comando psql fora de corpo de funcao).
#   Sem isso o COMMIT do arquivo gravaria no banco a copia com as conferencias de md5 desligadas.
#   As conferencias de md5 (guarda e pos-condicao) viram RAISE WARNING na COPIA temporaria, para o arquivo com md5 velho
#   poder ser medido; o numero de linhas trocadas e conferido (999900: 4 na ida e 4 no _down). Os avisos que DISPARAREM vao para stderr
#   e significam "o md5 gravado no arquivo nao e o do texto vivo".
#   As outras pos-condicoes (ACL, DEFINER, RLS, gatilhos, policy) continuam EXCECAO de verdade.
# SO na copia local: recusa se DATABASE_URL nao for postgresql://postgres:postgres@127.0.0.1:54422/<base> (sem query string).
#   Nunca le ~/.sistrama nem /tmp/dburl.txt.
# Opcional: CQ_PCP_DUMP=<arquivo> grava ai o pg_get_functiondef das funcoes no estado DEPOIS (para diff-validar).
# Se existir supabase/migrations/20261231999920_*.sql (+ rollback ..._down.sql), entra na mesma rodada (LIFO: 999920 sobre a 999900).
set -euo pipefail

URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54422/postgres}"
if ! [[ "$URL" =~ ^postgres(ql)?://postgres:postgres@127\.0\.0\.1:54422/[A-Za-z0-9_]+$ ]]; then
  echo "md5-cq-pcp: recusado - so a copia local (postgresql://postgres:postgres@127.0.0.1:54422/<base>, sem query string)." >&2
  exit 2
fi

AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../../../.." && pwd)"
cd "$RAIZ"
[ -d supabase/migrations ] && [ -d supabase/rollback ] || { echo "md5-cq-pcp: nao achei supabase/ em $RAIZ" >&2; exit 2; }

IDA900="supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql"
DOWN900="supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down.sql"
[ -f "$IDA900" ] && [ -f "$DOWN900" ] || { echo "md5-cq-pcp: faltam a ida ou o _down da 999900" >&2; exit 2; }

IDA920=""; DOWN920=""
for f in supabase/migrations/20261231999920_*.sql; do [ -f "$f" ] && IDA920="$f"; done
for f in supabase/rollback/20261231999920_*_down.sql; do [ -f "$f" ] && DOWN920="$f"; done
if { [ -n "$IDA920" ] && [ -z "$DOWN920" ]; } || { [ -z "$IDA920" ] && [ -n "$DOWN920" ]; }; then
  echo "md5-cq-pcp: a 999920 precisa da ida E do _down (achei ida='$IDA920' down='$DOWN920')" >&2
  exit 2
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/md5-cq-pcp.XXXXXX")"
limpa() { rm -f "$TMP"/*.sql "$TMP"/*.err "$TMP"/*.out 2>/dev/null || true; rmdir "$TMP" 2>/dev/null || true; }
trap limpa EXIT

# prepara <arquivo> <saida> <esperado: numero exato de conferencias de md5 trocadas por aviso, ou "qualquer" (999920: ainda sem numero fixado)>
prepara() {
  perl -0777 -e '
    use strict; use warnings;
    my ($arq, $out, $exp) = @ARGV;
    open my $fh, "<:raw", $arq or die "$arq: nao abre\n"; my $sql = <$fh>; close $fh;
    my $nb = () = $sql =~ /^[ \t]*BEGIN[ \t]*;[ \t]*$/gim;
    my $nc = () = $sql =~ /^[ \t]*COMMIT[ \t]*;[ \t]*$/gim;
    die "$arq: esperado 1 BEGIN; e 1 COMMIT; em linha propria (achei $nb/$nc)\n" unless $nb == 1 && $nc == 1;
    $sql =~ s/^[ \t]*BEGIN[ \t]*;[ \t]*$/-- [md5-cq-pcp] BEGIN removido/gim;
    $sql =~ s/^[ \t]*COMMIT[ \t]*;[ \t]*$/-- [md5-cq-pcp] COMMIT removido/gim;
    my $fora = $sql;
    $fora =~ s/\$([A-Za-z_]*)\$.*?\$\1\$//gs;
    $fora =~ s{/\*.*?\*/}{}gs;
    $fora =~ s/--[^\n]*//g;
    die "$arq: controle de transacao fora de corpo de funcao - recusado\n"
      if $fora =~ /(^|;)[ \t]*(BEGIN|COMMIT|ROLLBACK|ABORT|START[ \t]+TRANSACTION|SAVEPOINT|RELEASE|END(?!\s*(IF|LOOP|CASE|WHILE)\b))\b[^\n]*;/im;
    die "$arq: meta-comando psql - recusado\n" if $fora =~ /^[ \t]*\\/m;
    my $n = 0;
    my @linhas = split /^/m, $sql;
    for my $l (@linhas) {
      if ($l =~ /RAISE EXCEPTION \x27cqpcp/
          && $l =~ /(texto inesperado|nao ficou no DEPOIS esperado|salvar_config_loja nao ficou no texto esperado|salvar_config_loja nao voltou ao texto|nao ficou no texto neutro esperado)/) {
        $l =~ s/RAISE EXCEPTION/RAISE WARNING/; $n++;
      }
    }
    if ($exp =~ /^\d+$/) { die "$arq: troquei $n conferencias de md5, esperava $exp - o arquivo mudou; revise o script\n" unless $n == $exp; }
    elsif ($exp ne "qualquer") { die "$arq: valor esperado invalido: $exp\n"; }
    open my $o, ">:raw", $out or die "$out: nao grava\n"; print $o @linhas; close $o;
    print STDERR "[md5-cq-pcp] $arq: $n conferencias de md5 trocadas por aviso\n";
  ' "$1" "$2" "$3"
}

# assinaturas = as funcoes do cabecalho ACCEPTED-MD5 que tem linha NEUTRO (a salvar_config_loja so tem ANTES/DEPOIS: fica de fora)
sigs_de() {
  awk '
    /^--/ {
      if ($0 ~ /^--[ \t]+public\.[A-Za-z0-9_]+\(.*\)[ \t]*$/) { s = $0; sub(/^--[ \t]+/, "", s); sub(/[ \t]+$/, "", s); cur = s }
      else if ($0 ~ /NEUTRO/ && cur != "") { print cur; cur = "" }
      next
    }
    { exit }
  ' "$1"
}

SIGS=()
while IFS= read -r s; do [ -n "$s" ] && SIGS+=("$s"); done < <(sigs_de "$IDA900")
[ "${#SIGS[@]}" -eq 5 ] || { echo "md5-cq-pcp: esperava 5 assinaturas no cabecalho da 999900, achei ${#SIGS[@]}" >&2; exit 2; }
if [ -n "$IDA920" ]; then
  while IFS= read -r s; do [ -n "$s" ] && SIGS+=("$s"); done < <(sigs_de "$IDA920")
fi

prepara "$IDA900"  "$TMP/ida900.sql"  4
prepara "$DOWN900" "$TMP/down900.sql" 4
if [ -n "$IDA920" ]; then
  prepara "$IDA920"  "$TMP/ida920.sql"  qualquer
  prepara "$DOWN920" "$TMP/down920.sql" qualquer
fi

LISTA=""
for s in "${SIGS[@]}"; do
  [[ "$s" =~ ^public\.[A-Za-z0-9_]+\([A-Za-z0-9_,\ ]*\)$ ]] || { echo "md5-cq-pcp: assinatura estranha: $s" >&2; exit 2; }
  LISTA="${LISTA:+$LISTA, }'$s'"
done

{
  echo "\\set ON_ERROR_STOP on"
  echo "BEGIN;"
  echo "SET LOCAL client_min_messages = warning;"
  cat "$TMP/ida900.sql"
  [ -n "$IDA920" ] && cat "$TMP/ida920.sql"
  echo
  echo "CREATE TEMP TABLE _md5cq (ord int, sig text, depois text, neutro text);"
  echo "INSERT INTO _md5cq SELECT u.ord, u.sig, coalesce(md5(pg_get_functiondef(to_regprocedure(u.sig))), 'ausente'), NULL"
  echo "  FROM unnest(ARRAY[$LISTA]) WITH ORDINALITY AS u(sig, ord);"
  if [ -n "${CQ_PCP_DUMP:-}" ]; then
    echo "\\o $CQ_PCP_DUMP"
    echo "\\pset tuples_only on"
    echo "SELECT string_agg(pg_get_functiondef(to_regprocedure(sig)), E'\\n-- ----\\n' ORDER BY ord) FROM _md5cq;"
    echo "\\o"
  fi
  [ -n "$IDA920" ] && cat "$TMP/down920.sql"
  echo
  cat "$TMP/down900.sql"
  echo
  echo "UPDATE _md5cq SET neutro = coalesce(md5(pg_get_functiondef(to_regprocedure(sig))), 'ausente');"
  echo "SELECT sig || E'\\t' || depois || E'\\t' || neutro FROM _md5cq ORDER BY ord;"
  echo "ROLLBACK;"
} > "$TMP/tudo.sql"

# garantia final: o arquivo montado tem UM BEGIN e UM ROLLBACK e nenhum COMMIT em linha propria
[ "$(grep -ciE '^[[:space:]]*COMMIT[[:space:]]*;' "$TMP/tudo.sql")" -eq 0 ] || { echo "md5-cq-pcp: sobrou COMMIT no arquivo montado - abortado" >&2; exit 3; }
[ "$(grep -ciE '^[[:space:]]*BEGIN[[:space:]]*;' "$TMP/tudo.sql")" -eq 1 ] || { echo "md5-cq-pcp: BEGIN a mais no arquivo montado - abortado" >&2; exit 3; }

psql "$URL" -X -q -At -v ON_ERROR_STOP=1 -f "$TMP/tudo.sql" 2> "$TMP/psql.err" > "$TMP/psql.out" || {
  echo "md5-cq-pcp: psql falhou:" >&2; cat "$TMP/psql.err" >&2; exit 4;
}
grep -E 'WARNING' "$TMP/psql.err" | sed 's/^/[md5-cq-pcp] aviso (md5 gravado no arquivo != texto vivo): /' >&2 || true
cat "$TMP/psql.out"
