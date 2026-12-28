#!/usr/bin/env bash
# DEPLOY E (70º) — REPIN (gera pins.txt com sha256 a partir do checkout revisado; NÃO toca no banco nem na rede).
# O pins.txt só vale para as 34 migrations, os `_down`/`_down_drop`, as 2 consultas de Passo 0 e o passo0.sql/retrato.sql FINAIS (repin = esta conferência cruzada de md5 + os 3 sha256 + o SITE_REF + os EXPECT). Qualquer commit novo no site, em migration, rollback ou passo0.sql deixa o pins.txt velho: rode de novo.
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
git -C "$ROOT" merge-base --is-ancestor "$BASE69" HEAD || die "o 69º ($BASE69) não é ancestral deste HEAD"

FALTAM="$(while IFS= read -r f; do [ -f "$ROOT/$f" ] || printf '  %s\n' "$f"; done < <(arqs_pinados))"
[ -z "$FALTAM" ] || { printf 'Arquivos ausentes:\n%s\n' "$FALTAM" >&2; die "faltam arquivos do Deploy E"; }
confere_supabase_so_esta_frente

# O passo0.sql é MONTADO (passo0-modelo.sql + retrato.sql + estados.tsv); os estados saíram do ensaio rodando os SQL do kit. Três conferências:
#  (a) o passo0.sql é exatamente a montagem atual (./monta-passo0.sh --check);
#  (b) o estados.tsv saiu destes MESMOS arquivos (estados-fontes.txt = sha256 de cada SQL + retrato.sql na hora do --gerar): migration editada depois = regerar;
#  (c) os 17 md5 do 69º no passo0-modelo.sql existem no passo0.sql do kit do 69º, no do 68º ou na 992000 (pega md5 do 69º digitado errado).
"$KIT/monta-passo0.sh" --check || die "passo0.sql não é a montagem atual"
[ -s "$KIT/estados-fontes.txt" ] || die "falta estados-fontes.txt (rode ./gerar-estados.sh --gerar no banco de ensaio)"
FONTES_AGORA="$( { arqs_sql | while IFS= read -r f; do printf 'FONTE %s %s\n' "$f" "$(sha256f "$ROOT/$f")"; done; printf 'FONTE %s %s\n' "$KIT_REL/retrato.sql" "$(sha256f "$KIT/retrato.sql")"; } )"
if [ "$FONTES_AGORA" != "$(grep '^FONTE ' "$KIT/estados-fontes.txt")" ]; then
  diff <(grep '^FONTE ' "$KIT/estados-fontes.txt") <(printf '%s\n' "$FONTES_AGORA") | head -10 >&2 || true
  die "o estados.tsv saiu de arquivos DIFERENTES dos de agora (migration/_down/retrato editados depois): regere (./gerar-estados.sh --gerar), ./monta-passo0.sh e repin"
fi
echo "OK estados: o estados.tsv saiu destes mesmos $(grep -c '^FONTE ' "$KIT/estados-fontes.txt") arquivos (sha256)."
hex32() { LC_ALL=C grep -aEo '(^|[^0-9a-fA-F])[0-9a-f]{32}([^0-9a-fA-F]|$)' | LC_ALL=C grep -aEo '[0-9a-f]{32}' | LC_ALL=C sort -u; }
H69="$(mktemp "${TMPDIR:-/tmp}/hex69.XXXXXX")"; trap 'rm -f "$H69" "${NOVO:-}"' EXIT
for f in savepoints/deploy-mural-perm/kit/passo0.sql savepoints/deploy-mural/kit/passo0.sql supabase/migrations/20261231992000_mural_permissao_propria.sql; do
  [ -f "$ROOT/$f" ] || die "falta $f (md5 do 69º)"; cat "$ROOT/$f"; done | hex32 > "$H69"
SOBRA="$(sed -n '/^-- (1) 69/,/^-- (2)/p' "$KIT/passo0-modelo.sql" | hex32 | LC_ALL=C comm -23 - "$H69")"
[ -z "$SOBRA" ] || { printf '  md5 do 69º desconhecido: %s\n' $SOBRA >&2; die "passo0-modelo.sql confere md5 do 69º que não está nos kits do 68º/69º nem na 992000"; }
echo "OK md5 do 69º: $(sed -n '/^-- (1) 69/,/^-- (2)/p' "$KIT/passo0-modelo.sql" | hex32 | wc -l | tr -d ' ') conferidos contra os kits do 68º/69º."

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "sem commit na árvore do site"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE69" "$FULL" || die "SITE_REF ($REF) não contém o 69º ($BASE69)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE69}^{commit}")" ] || die "nenhum commit depois do 69º"

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins-m.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Deploy E (70º): SITE_REF + sha256 dos $N_FILES arquivos SQL/passo0 + EXPECT além do 69º ($BASE69)."
  echo "SITE_REF $REF"
  while IFS= read -r f; do
    echo "FILE $f $(sha256f "$ROOT/$f")"
  done < <(arqs_pinados)
  diff_site_da_base | while IFS= read -r f; do echo "EXPECT $f"; done
} > "$NOVO"

echo "SITE_REF = $REF  ($(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") ($N_FILES esperados)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos além do 69º"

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
