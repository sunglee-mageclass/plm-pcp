#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — REPIN (gera pins.txt com sha256 a partir do checkout revisado; NÃO toca no banco nem na rede).
# O pins.txt só vale para a migration 992000 e o `_down` FINAIS (repin = esta conferência cruzada de md5 + os 3 sha256 + o SITE_REF + os EXPECT). Qualquer commit novo no site, em migration, rollback ou passo0.sql deixa o pins.txt velho: rode de novo.
# Uso: ./repin.sh            (recalcula e GRAVA o pins.txt)
#      ./repin.sh --check    (recalcula e COMPARA com o pins.txt; NÃO grava nada; sai com 0 se está atualizado e com 1 se está velho)
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

CHECK=0
case "${1:-}" in
  "") ;;
  --check) CHECK=1 ;;
  *) die "uso: ./repin.sh [--check]" ;;
esac

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no -- "${SITE_PATHSPEC_LOCAL[@]}")" ] \
  || die "há alteração local não commitada em ${SITE_PATHSPEC_TXT}: commite antes do repin"
git -C "$ROOT" merge-base --is-ancestor "$BASE68" HEAD || die "o 68º ($BASE68) não é ancestral deste HEAD"

FALTAM="$(while IFS= read -r f; do [ -f "$ROOT/$f" ] || printf '  %s\n' "$f"; done < <(arqs_pinados))"
[ -z "$FALTAM" ] || { printf 'Arquivos ausentes:\n%s\n' "$FALTAM" >&2; die "faltam arquivos do Deploy da permissão própria do Mural"; }
confere_supabase_so_esta_frente

# Conferência cruzada dos md5 (32 hex) do passo0.sql — pega "editei uma migration e esqueci de regerar o passo0.sql":
#  (a) todo md5 do passo0.sql existe nos 2 SQL da 992000 (migration + `_down`) OU no passo0.sql do kit do 68º (o "deploy anterior": md5 das 22 funções que a 992000 não troca,
#      690000, `_auditoria_area` e `_auditoria_numjson_ok`);
#  (b) todo md5 que aparece nos 2 SQL da 992000 existe no passo0.sql (os 14 ANTES + os 14 DEPOIS + `mural_vagas_plano`).
D_PASSO0="savepoints/deploy-mural/kit/passo0.sql"
[ -f "$ROOT/$D_PASSO0" ] || die "falta $D_PASSO0 (md5 do 68º que o Passo 0 da permissão própria confere)"
H18="$(mktemp "${TMPDIR:-/tmp}/hex18-m.XXXXXX")"; HP0="$(mktemp "${TMPDIR:-/tmp}/hexp0-m.XXXXXX")"; HDD="$(mktemp "${TMPDIR:-/tmp}/hexd-m.XXXXXX")"
trap 'rm -f "$H18" "$HP0" "$HDD" "${NOVO:-}"' EXIT
hex32() { LC_ALL=C grep -aEo '(^|[^0-9a-fA-F])[0-9a-f]{32}([^0-9a-fA-F]|$)' | LC_ALL=C grep -aEo '[0-9a-f]{32}' | LC_ALL=C sort -u; }
arqs_sql | while IFS= read -r f; do cat "$ROOT/$f"; done | hex32 > "$H18"
hex32 < "$ROOT/savepoints/deploy-mural-perm/kit/passo0.sql" > "$HP0"
hex32 < "$ROOT/$D_PASSO0" > "$HDD"
[ -s "$H18" ] && [ -s "$HP0" ] || die "não achei md5 nos arquivos (conferência cruzada quebrada)"
SOBRA_P0="$(LC_ALL=C comm -23 "$HP0" <(LC_ALL=C sort -u "$H18" "$HDD"))"
[ -z "$SOBRA_P0" ] || { printf '%s\n' "$SOBRA_P0" | sed 's/^/  md5 só no passo0.sql: /' >&2; die "passo0.sql tem md5 que não está nos SQL da 992000 nem no passo0.sql do kit do 68º (migration editada? passo0.sql velho?)"; }
FALTA_P0="$(LC_ALL=C comm -13 "$HP0" "$H18")"
[ -z "$FALTA_P0" ] || { printf '%s\n' "$FALTA_P0" | sed 's/^/  md5 só nas migrations: /' >&2; die "a migration/_down da 992000 tem md5 que o passo0.sql não conhece (migration editada depois de gerar o passo0.sql: regere os md5)"; }
echo "OK md5 cruzados: $(wc -l < "$HP0" | tr -d ' ') no passo0.sql ↔ $(wc -l < "$H18" | tr -d ' ') nos SQL da 992000 (+ passo0.sql do 68º)."

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "sem commit na árvore do site"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE68" "$FULL" || die "SITE_REF ($REF) não contém o 68º ($BASE68)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE68}^{commit}")" ] || die "nenhum commit depois do 68º"

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins-m.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Deploy da permissão própria do Mural (69º): SITE_REF + sha256 dos $N_FILES arquivos SQL/passo0 + EXPECT além do 68º ($BASE68)."
  echo "SITE_REF $REF"
  while IFS= read -r f; do
    echo "FILE $f $(sha256f "$ROOT/$f")"
  done < <(arqs_pinados)
  diff_site_da_base | while IFS= read -r f; do echo "EXPECT $f"; done
} > "$NOVO"

echo "SITE_REF = $REF  ($(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") ($N_FILES esperados)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos além do 68º"

if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado."; rm -f "$NOVO"
else
  if [ "$CHECK" = "1" ]; then
    [ ! -f "$PINS_TXT" ] || { echo "--- diferença (< pins.txt gravado, > o que o repin gravaria) ---"; diff "$PINS_TXT" "$NOVO" | head -20 || true; }
    die "pins.txt está DESATUALIZADO (ou ausente): rode ./repin.sh (sem --check), commite só o pins.txt e refaça o ensaio. Nada foi gravado agora."
  fi
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt GRAVADO ($(wc -l < "$PINS_TXT" | tr -d ' ') linhas)."
fi
pins_ok
echo "Conferido: pins.txt íntegro."
