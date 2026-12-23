#!/usr/bin/env bash
# DEPLOY DO MURAL — REPIN (gera pins.txt com sha256 a partir do checkout revisado; NÃO toca no banco nem na rede).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no -- "${SITE_PATHSPEC_LOCAL[@]}")" ] \
  || die "há alteração local não commitada em ${SITE_PATHSPEC_TXT}: commite antes do repin"
git -C "$ROOT" merge-base --is-ancestor "$BASE67" HEAD || die "o 67º ($BASE67) não é ancestral deste HEAD"

FALTAM="$(while IFS= read -r f; do [ -f "$ROOT/$f" ] || printf '  %s\n' "$f"; done < <(arqs_pinados))"
[ -z "$FALTAM" ] || { printf 'Arquivos ausentes:\n%s\n' "$FALTAM" >&2; die "faltam arquivos do Deploy do Mural"; }
confere_supabase_so_esta_frente

# Conferência cruzada dos md5 (32 hex) do passo0.sql — pega "editei uma migration e esqueci de regerar o passo0.sql":
#  (a) todo md5 do passo0.sql existe nos 21 SQL do Mural OU no passo0.sql do Deploy D (o "deploy anterior");
#  (b) todo md5 que aparece nos 21 SQL do Mural existe no passo0.sql.
D_PASSO0="savepoints/deploy-d/kit/passo0.sql"
[ -f "$ROOT/$D_PASSO0" ] || die "falta $D_PASSO0 (md5 do 67º que o Passo 0 do Mural confere)"
H18="$(mktemp "${TMPDIR:-/tmp}/hex18-m.XXXXXX")"; HP0="$(mktemp "${TMPDIR:-/tmp}/hexp0-m.XXXXXX")"; HDD="$(mktemp "${TMPDIR:-/tmp}/hexd-m.XXXXXX")"
trap 'rm -f "$H18" "$HP0" "$HDD" "${NOVO:-}"' EXIT
hex32() { LC_ALL=C grep -aEo '(^|[^0-9a-fA-F])[0-9a-f]{32}([^0-9a-fA-F]|$)' | LC_ALL=C grep -aEo '[0-9a-f]{32}' | LC_ALL=C sort -u; }
arqs_sql | while IFS= read -r f; do cat "$ROOT/$f"; done | hex32 > "$H18"
hex32 < "$ROOT/savepoints/deploy-mural/kit/passo0.sql" > "$HP0"
hex32 < "$ROOT/$D_PASSO0" > "$HDD"
[ -s "$H18" ] && [ -s "$HP0" ] || die "não achei md5 nos arquivos (conferência cruzada quebrada)"
SOBRA_P0="$(LC_ALL=C comm -23 "$HP0" <(LC_ALL=C sort -u "$H18" "$HDD"))"
[ -z "$SOBRA_P0" ] || { printf '%s\n' "$SOBRA_P0" | sed 's/^/  md5 só no passo0.sql: /' >&2; die "passo0.sql tem md5 que não está em nenhuma migration do Mural nem no passo0 do Deploy D (migration editada? passo0.sql velho?)"; }
FALTA_P0="$(LC_ALL=C comm -13 "$HP0" "$H18")"
[ -z "$FALTA_P0" ] || { printf '%s\n' "$FALTA_P0" | sed 's/^/  md5 só nas migrations: /' >&2; die "uma migration/_down do Mural tem md5 que o passo0.sql não conhece (migration editada depois de gerar o passo0.sql: regere os md5)"; }
echo "OK md5 cruzados: $(wc -l < "$HP0" | tr -d ' ') no passo0.sql ↔ $(wc -l < "$H18" | tr -d ' ') nas migrations (+ Deploy D)."

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "sem commit na árvore do site"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE67" "$FULL" || die "SITE_REF ($REF) não contém o 67º ($BASE67)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE67}^{commit}")" ] || die "nenhum commit depois do 67º"

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins-m.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Deploy do Mural: SITE_REF + sha256 dos $N_FILES arquivos SQL/passo0 + EXPECT além do 67º ($BASE67)."
  echo "SITE_REF $REF"
  while IFS= read -r f; do
    echo "FILE $f $(sha256f "$ROOT/$f")"
  done < <(arqs_pinados)
  diff_site_da_base | while IFS= read -r f; do echo "EXPECT $f"; done
} > "$NOVO"

echo "SITE_REF = $REF  ($(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") ($N_FILES esperados)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos além do 67º"

if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado."; rm -f "$NOVO"
else
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt GRAVADO ($(wc -l < "$PINS_TXT" | tr -d ' ') linhas)."
fi
pins_ok
echo "Conferido: pins.txt íntegro."
