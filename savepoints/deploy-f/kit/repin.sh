#!/usr/bin/env bash
# DEPLOY F (71º) — REPIN (gera pins.txt com sha256 a partir do checkout revisado; NÃO toca no banco nem na rede).
# O pins.txt só vale para as 4 migrations, os `_down`/`_down_drop`, a 999500 (única `M`, versão SELADA), a consulta informativa da trava e o passo0.sql/retrato.sql FINAIS
# (repin = a conferência cruzada de md5 + os sha256 + o SITE_REF + os EXPECT). Qualquer commit novo no site, em migration, rollback ou passo0.sql deixa o pins.txt velho: rode de novo.
# Uso: ./repin.sh            (recalcula e GRAVA o pins.txt)
#      ./repin.sh --check    (recalcula e COMPARA com o pins.txt; NÃO grava nada; sai com 0 se está atualizado e com 1 se está velho)
# ⚠️ Rode SÓ deste kit (savepoints/deploy-f/kit): o repin do kit do 70º, que está nesta worktree, só serve ao 70º e mexeria nos pins dele.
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
git -C "$ROOT" merge-base --is-ancestor "$BASE70" HEAD || die "o 70º ($BASE70) não é ancestral deste HEAD"

FALTAM="$(while IFS= read -r f; do [ -f "$ROOT/$f" ] || printf '  %s\n' "$f"; done < <(arqs_pinados))"
[ -z "$FALTAM" ] || { printf 'Arquivos ausentes:\n%s\n' "$FALTAM" >&2; die "faltam arquivos do Deploy F"; }
confere_supabase_so_esta_frente
# a 999500 é a única `M`: só vale a versão SELADA (constante deste kit)
[ "$(sha256f "$ROOT/$M999500_REL")" = "$M999500_SHA256_SELADO" ] || die "a 999500 não é a versão selada"

# O passo0.sql é MONTADO (passo0-modelo.sql + retrato.sql + estados.tsv + base70 do kit do 70º); os estados saíram do ensaio rodando os SQL do kit. Quatro conferências:
#  (a) o passo0.sql é exatamente a montagem atual (./monta-passo0.sh --check);
#  (b) o estados.tsv saiu destes MESMOS arquivos (estados-fontes.txt = sha256 de cada SQL + retrato.sql + estados.tsv do 70º na hora do --gerar): migration editada depois = regerar;
#  (c) o estados.tsv e o passo0.sql do kit do 70º que servem de base70 são os pinados no estados-fontes.txt (o kit do 70º não foi mexido);
#  (d) cada md5 de 32 hex do passo0-modelo.sql existe num texto de origem (migrations/rollbacks do F e do 70º, docs/regras, kit do 70º): pega md5 digitado errado.
"$KIT/monta-passo0.sh" --check || die "passo0.sql não é a montagem atual"
[ -s "$KIT/estados-fontes.txt" ] || die "falta estados-fontes.txt (rode ./gerar-estados.sh --gerar no banco de ensaio)"
FONTES_AGORA="$( { arqs_sql | while IFS= read -r f; do printf 'FONTE %s %s\n' "$f" "$(sha256f "$ROOT/$f")"; done
                   printf 'FONTE %s %s\n' "$KIT_REL/retrato.sql" "$(sha256f "$KIT/retrato.sql")"
                   printf 'FONTE %s %s\n' "$KIT70_REL/estados.tsv" "$(sha256f "$ROOT/$KIT70_REL/estados.tsv")"; } )"
if [ "$FONTES_AGORA" != "$(grep '^FONTE ' "$KIT/estados-fontes.txt")" ]; then
  diff <(grep '^FONTE ' "$KIT/estados-fontes.txt") <(printf '%s\n' "$FONTES_AGORA") | head -10 >&2 || true
  die "o estados.tsv saiu de arquivos DIFERENTES dos de agora (migration/_down/retrato/estados.tsv do 70º editados depois): regere (./gerar-estados.sh --gerar), ./monta-passo0.sh e repin"
fi
echo "OK estados: o estados.tsv saiu destes mesmos $(grep -c '^FONTE ' "$KIT/estados-fontes.txt") arquivos (sha256)."

hex32() { LC_ALL=C grep -aEo '(^|[^0-9a-fA-F])[0-9a-f]{32}([^0-9a-fA-F]|$)' | LC_ALL=C grep -aEo '[0-9a-f]{32}' | LC_ALL=C sort -u; }
HX="$(mktemp "${TMPDIR:-/tmp}/hexf.XXXXXX")"; trap 'rm -f "$HX" "${NOVO:-}"' EXIT
{ cat "$ROOT"/supabase/migrations/*.sql "$ROOT"/supabase/rollback/*.sql "$ROOT/docs/regras/deploys-e-volta.md" "$ROOT/$KIT70_REL/passo0.sql" "$ROOT/$KIT70_REL/README.md" 2>/dev/null; } | hex32 > "$HX"
# só as linhas do passo0-modelo.sql com md5 de FUNÇÃO (as seções 3, 4 e 6: tudo que não é o retrato/estados), sem os comentários de cabeçalho
NO_MODELO="$(grep -vE '^--' "$KIT/passo0-modelo.sql" | hex32)"
SOBRA="$(printf '%s\n' "$NO_MODELO" | LC_ALL=C comm -23 - "$HX")"
[ -z "$SOBRA" ] || { printf '  md5 sem texto de origem: %s\n' $SOBRA >&2; die "passo0-modelo.sql confere md5 que não aparece em nenhuma migration/rollback/doc/kit do 70º (digitado errado, ou valor que só existe na cabeça): regra do kit = nunca aceitar md5 sem origem"; }
echo "OK md5: $(printf '%s\n' "$NO_MODELO" | grep -c .) md5 de função do passo0-modelo.sql, todos com texto de origem no repositório."

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "sem commit na árvore do site"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE70" "$FULL" || die "SITE_REF ($REF) não contém o 70º ($BASE70)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE70}^{commit}")" ] || die "nenhum commit depois do 70º"

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins-f.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Deploy F (71º): SITE_REF + sha256 dos $N_FILES arquivos SQL/passo0 + EXPECT além do 70º ($BASE70)."
  echo "SITE_REF $REF"
  while IFS= read -r f; do
    echo "FILE $f $(sha256f "$ROOT/$f")"
  done < <(arqs_pinados)
  diff_site_da_base | while IFS= read -r f; do echo "EXPECT $f"; done
} > "$NOVO"

echo "SITE_REF = $REF  ($(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") ($N_FILES esperados)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos além do 70º"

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
