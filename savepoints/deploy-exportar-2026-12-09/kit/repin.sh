#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS — REPIN (só o CONTROLADOR roda, DEPOIS da revisão final das migrations; NÃO toca no banco).
# Quando usar: a migration 20261226110000 (tecido) pode ser regerada (ex.: 09/dez, regra do rolo derivado cancelado pelo "Cancelar rolo"). O kit NÃO fixa o md5 DEPOIS da função:
# ele é lido da própria migration (cabeçalho + guarda + pós-condição + inverso têm de concordar). O que este script fixa em pins.txt é só
# "esta é a versão revisada e aprovada" (md5 dos 4 arquivos SQL + o commit do código do site). Sem repin, a ida/o portão PARAM de propósito.
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
[ -z "$(git -C "$ROOT" status --porcelain -- $SITE_PATHS_LOCAL)" ] \
  || die "há alteração local em arquivo do site/banco ($SITE_PATHS): commite (ou desfaça) antes do repin — o pin tem de apontar para um commit"
git -C "$ROOT" merge-base --is-ancestor "$BASE55" HEAD || die "a base do 55º ($BASE55) não é ancestral deste HEAD"

carrega_md5s   # exige cabeçalho = guarda = pós-condição em cada migration, e o inverso fechando com a ida
echo "md5 das funções lidos das migrations (consistentes):"
printf '  produto (_exportar_produtos_core): ANTES %s  DEPOIS %s\n' "$M1_ANTES" "$M1_DEPOIS"
printf '  tecido  (_exportar_tecidos_core) : ANTES %s  DEPOIS %s\n' "$M2_ANTES" "$M2_DEPOIS"
echo
echo "Decisões de regra no cabeçalho da migration do tecido (CONFIRA com o texto do painel-roteiro.json: R1–R4 que o dono confirma):"
grep -E '^--[[:space:]]+R[0-9]+ ' "$MIG/$M2.sql" | cut -c1-230 || echo "  (nenhuma linha R<n> no cabeçalho)"
echo

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Versão APROVADA dos 4 SQL + commit do código do site revisado."
  echo "SITE_REF $(git -C "$ROOT" rev-parse --short HEAD)"
  for f in "supabase/migrations/$M1.sql" "supabase/migrations/$M2.sql" "supabase/rollback/${M1}_down.sql" "supabase/rollback/${M2}_down.sql"; do
    echo "FILE $f $(md5f "$ROOT/$f")"
  done
} > "$NOVO"
if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado (nada a gravar)."; rm -f "$NOVO"
else
  [ -f "$PINS_TXT" ] && { echo "pins.txt ANTES:"; sed 's/^/  - /' "$PINS_TXT"; echo; }
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt NOVO:"; sed 's/^/  + /' "$PINS_TXT"
  echo
  echo "Agora commite SÓ este arquivo (por caminho):  git add savepoints/deploy-exportar-2026-12-09/kit/pins.txt && git commit"
fi
echo "Lembrete: o md5 DEPOIS acima é o da cópia LOCAL. Ressincronize a cópia local com produção antes de regerar (lição do 50º/54º): se o ANTES de produção for outro, o Passo 0 PARA."
