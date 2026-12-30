#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — MONTA o passo0.sql = passo0-modelo.sql + o miolo do retrato.sql (@@RETRATO-INICIO..@@RETRATO-FIM) + as linhas do estados.tsv
# + o "71º inteiro" (base71) = (as linhas do estados.tsv do kit do 70º na posição 33 + as do kit do 71º na posição 4), menos as chaves que o pós-F também trata.
# Não toca no banco nem na rede. Determinístico: o repin.sh roda com --check para garantir que o passo0.sql pinado é exatamente esta montagem.
# Uso: ./monta-passo0.sh            (grava o passo0.sql)
#      ./monta-passo0.sh --check    (só compara; sai 1 se o passo0.sql não for a montagem atual)
set -euo pipefail
umask 077
K="$(cd "$(dirname "$0")" && pwd)"
K70="$K/../../deploy-e/kit"          # o kit do 70º que está DENTRO desta worktree (só leitura)
K71="$K/../../deploy-f/kit"          # o kit do 71º (idem)
POS70=33                             # POS-CHAVE do 70º: o 70º inteiro no banco (posições 0..66 no estados.tsv dele)
POS71=4                              # posição do 71º inteiro no estados.tsv do F (0..8: 0 = 70º, 4 = as 4 migrations aplicadas)
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
for f in passo0-modelo.sql retrato.sql estados.tsv; do [ -s "$K/$f" ] || { echo "PARE: falta $K/$f" >&2; exit 1; }; done
[ -s "$K70/estados.tsv" ] || { echo "PARE: falta $K70/estados.tsv (o kit do 70º)" >&2; exit 1; }
[ -s "$K71/estados.tsv" ] || { echo "PARE: falta $K71/estados.tsv (o kit do 71º)" >&2; exit 1; }
head -1 "$K70/estados.tsv" | grep -q 'posições 0\.\.66' || { echo "PARE: o estados.tsv do 70º não tem o cabeçalho esperado (posições 0..66)" >&2; exit 1; }
head -1 "$K71/estados.tsv" | grep -q 'posições 0\.\.8' || { echo "PARE: o estados.tsv do 71º não tem o cabeçalho esperado (posições 0..8)" >&2; exit 1; }
T="$(mktemp "${TMPDIR:-/tmp}/kitposf-monta.XXXXXX")"; trap 'rm -f "$T" "$T.r" "$T.e" "$T.b" "$T.k" "$T.k71"' EXIT
awk '/@@RETRATO-FIM/{p=0} p{print} /@@RETRATO-INICIO/{p=1}' "$K/retrato.sql" > "$T.r"
[ -s "$T.r" ] || { echo "PARE: miolo do retrato.sql vazio (marcadores?)" >&2; exit 1; }
awk -F '\t' 'BEGIN{n=0} /^#/ {next} NF==4 { gsub(/\x27/, "\x27\x27", $1); gsub(/\x27/, "\x27\x27", $4); l[++n]=sprintf("  (\x27%s\x27, %d, %d, \x27%s\x27)", $1, $2, $3, $4) }
  NF!=4 && !/^#/ { print "linha ruim no estados.tsv: " NR > "/dev/stderr"; exit 2 }
  END { if (n==0) exit 3; for (i=1;i<=n;i++) print l[i] (i<n ? "," : "") }' "$K/estados.tsv" > "$T.e"
MAXPOS="$(awk -F '\t' '/^#/ {next} NF==4 && $3+0>m {m=$3+0} END{print m+0}' "$K/estados.tsv")"
[ "$MAXPOS" -gt 0 ] || { echo "PARE: estados.tsv sem posições" >&2; exit 1; }
# posições que são ALIAS de outra (retrato idêntico; o gerar-estados.sh prova e grava `# ALIAS <pos> <de>`): saem das posições possíveis do Passo 0
ALIAS="$(awk '/^# ALIAS / {printf "%s%s", (n++ ? "," : ""), $3} END{if (!n) printf "-1"}' "$K/estados.tsv")"
case "$ALIAS" in -1|[0-9]|[0-9],[0-9]*) ;; *) echo "PARE: linha '# ALIAS' do estados.tsv com formato inesperado ($ALIAS)" >&2; exit 1 ;; esac
# chaves do pós-F (estados.tsv) -> fora do base71
awk -F '\t' '/^#/ {next} NF==4 {print $1}' "$K/estados.tsv" | LC_ALL=C sort -u > "$T.k"
# chaves que o 71º (F) mexe -> fora da parte do 70º; e a parte do 71º entra pela posição 4 do estados.tsv do F
awk -F '\t' '/^#/ {next} NF==4 {print $1}' "$K71/estados.tsv" | LC_ALL=C sort -u > "$T.k71"
{
  awk -F '\t' -v P="$POS71" -v KF="$T.k" 'BEGIN { while ((getline x < KF) > 0) f[x] = 1 }
    /^#/ {next}
    NF==4 && $2+0 <= P && $3+0 >= P && !($1 in f) { k=$1; v=$4; gsub(/\x27/, "\x27\x27", k); gsub(/\x27/, "\x27\x27", v); print sprintf("  (\x27%s\x27, \x27%s\x27)", k, v) }
    NF!=4 && !/^#/ { print "linha ruim no estados.tsv do 71º: " NR > "/dev/stderr"; exit 2 }' "$K71/estados.tsv"
  awk -F '\t' -v P="$POS70" -v KF="$T.k" -v K71="$T.k71" 'BEGIN { while ((getline x < KF) > 0) f[x] = 1; while ((getline y < K71) > 0) g[y] = 1 }
    /^#/ {next}
    NF==4 && $2+0 <= P && $3+0 >= P && !($1 in f) && !($1 in g) { k=$1; v=$4; gsub(/\x27/, "\x27\x27", k); gsub(/\x27/, "\x27\x27", v); print sprintf("  (\x27%s\x27, \x27%s\x27)", k, v) }
    NF!=4 && !/^#/ { print "linha ruim no estados.tsv do 70º: " NR > "/dev/stderr"; exit 2 }' "$K70/estados.tsv"
} | LC_ALL=C sort > "$T.b.raw"
[ -s "$T.b.raw" ] || { echo "PARE: base71 vazia" >&2; exit 3; }
trap 'rm -f "$T" "$T.r" "$T.e" "$T.b" "$T.b.raw" "$T.k" "$T.k71"' EXIT
n=$(grep -c '' "$T.b.raw"); i=0
while IFS= read -r l; do i=$((i + 1)); if [ "$i" -lt "$n" ]; then printf '%s,\n' "$l"; else printf '%s\n' "$l"; fi; done < "$T.b.raw" > "$T.b"
awk -v R="$T.r" -v E="$T.e" -v B="$T.b" -v M="$MAXPOS" -v A="$ALIAS" '
  /^--@@RETRATO@@$/ { while ((getline l < R) > 0) print l; next }
  /^--@@ESTADOS@@$/ { while ((getline l < E) > 0) print l; next }
  /^--@@BASE71@@$/ { while ((getline l < B) > 0) print l; next }
  { gsub(/--@@MAXPOS@@/, M); gsub(/--@@ALIAS@@/, A); print }' "$K/passo0-modelo.sql" > "$T"
grep -q '@@' "$T" && { grep -n '@@' "$T" | grep -v 'RETRATO-INICIO\|RETRATO-FIM\|monta-passo0' | head -3 >&2 || true; }
if [ "$CHECK" = "1" ]; then
  cmp -s "$T" "$K/passo0.sql" || { echo "PARE: passo0.sql NÃO é a montagem atual de passo0-modelo.sql + retrato.sql + estados.tsv + base71 (do 70º e do 71º): rode ./monta-passo0.sh e ./repin.sh" >&2; exit 1; }
  echo "OK: passo0.sql = montagem atual ($(grep -c '' "$T.e") objetos×faixas do pós-F; posições 0..$MAXPOS (alias: $ALIAS); $(grep -c '' "$T.b") objetos do 71º inteiro)."
else
  cp "$T" "$K/passo0.sql"; chmod 644 "$K/passo0.sql"
  echo "passo0.sql MONTADO ($(grep -c '' "$T.e") linhas de estado do pós-F; posições 0..$MAXPOS (alias: $ALIAS); $(grep -c '' "$T.b") objetos do 71º inteiro)."
fi
