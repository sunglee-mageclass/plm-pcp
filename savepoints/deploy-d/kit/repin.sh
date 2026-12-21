#!/usr/bin/env bash
# DEPLOY D — REPIN (gera pins.txt com sha256 a partir do checkout revisado; NÃO toca no banco nem na rede).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no -- "${SITE_PATHSPEC_LOCAL[@]}")" ] \
  || die "há alteração local não commitada em ${SITE_PATHSPEC_TXT}: commite antes do repin"
git -C "$ROOT" merge-base --is-ancestor "$BASE66" HEAD || die "o 66º ($BASE66) não é ancestral deste HEAD"

FALTAM="$(while IFS= read -r f; do [ -f "$ROOT/$f" ] || printf '  %s\n' "$f"; done < <(arqs_pinados))"
[ -z "$FALTAM" ] || { printf 'Arquivos ausentes:\n%s\n' "$FALTAM" >&2; die "faltam arquivos do Deploy D"; }
confere_supabase_so_esta_frente

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "sem commit na árvore do site"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE66" "$FULL" || die "SITE_REF ($REF) não contém o 66º ($BASE66)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE66}^{commit}")" ] || die "nenhum commit depois do 66º"

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins-d.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Deploy D: SITE_REF + sha256 dos $N_FILES arquivos SQL/passo0 + EXPECT além do 66º ($BASE66)."
  echo "SITE_REF $REF"
  while IFS= read -r f; do
    echo "FILE $f $(sha256f "$ROOT/$f")"
  done < <(arqs_pinados)
  diff_site_da_base | while IFS= read -r f; do echo "EXPECT $f"; done
} > "$NOVO"

echo "SITE_REF = $REF  ($(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") ($N_FILES esperados)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos além do 66º"

if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado."; rm -f "$NOVO"
else
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt GRAVADO ($(wc -l < "$PINS_TXT" | tr -d ' ') linhas)."
fi
pins_ok
echo "Conferido: pins.txt íntegro."
