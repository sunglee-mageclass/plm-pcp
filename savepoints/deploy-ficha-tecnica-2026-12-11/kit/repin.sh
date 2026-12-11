#!/usr/bin/env bash
# DEPLOY DA FICHA TÉCNICA DA PEÇA COMPRADA — REPIN (só o CONTROLADOR roda, DEPOIS de qualquer mudança de código revisada; NÃO toca em banco nem na rede).
# O que este script fixa em pins.txt é "esta é a versão revisada e aprovada":
#   SITE_REF = o ÚLTIMO commit que tocou a ÁRVORE INTEIRA fora de savepoints/, docs/ e .superpowers/ (SITE_PATHSPEC no lib-kit.sh: src, tests, supabase,
#              package*.json, .npmrc, patches/, scripts/, index.html, *.config.*...). NÃO é o HEAD do kit: o commit do kit (só savepoints/) não mexe nessa
#              árvore, então o SITE_REF segue valendo depois de commitar o kit;
#   EXPECT   = a lista exata dos arquivos dessa árvore que o HEAD tem além do 57º (BASE57).
# Esta entrega NÃO tem banco: não há migration, FILE nem FN no pins.txt, e o repin PARA se supabase/ diferir do 57º.
# Sem repin, o portão PARA de propósito. Se o revisor pedir ajuste no código do site: o controlador faz o ajuste, commita, roda ./repin.sh,
# commita o pins.txt (só ele, por caminho) e só então o dono roda o ./portao-site.sh.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
# Só arquivo VERSIONADO modificado barra o repin (o pin aponta para um commit); arquivo "??" não versionado não muda o pin, mas o PORTÃO vai parar por ele
# (a árvore tem de estar limpa): avisa aqui para o controlador mover o arquivo para fora da worktree antes de o dono rodar o portão.
[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no -- "${SITE_PATHSPEC_LOCAL[@]}")" ] \
  || die "há alteração local em arquivo versionado (${SITE_PATHSPEC_TXT}): commite (ou desfaça) antes do repin — o pin tem de apontar para um commit"
SOLTOS="$(git -C "$ROOT" status --porcelain --untracked-files=all -- "${SITE_PATHSPEC_LOCAL[@]}" | grep '^??' || true)"
[ -z "$SOLTOS" ] || { echo "AVISO: arquivos NÃO versionados na worktree (o portão PARA por eles; mova-os para fora da worktree antes de o dono rodar o portão):"; printf '%s\n' "$SOLTOS" | sed 's/^/  /'; echo; }
git -C "$ROOT" merge-base --is-ancestor "$BASE57" HEAD || die "o código do 57º ($BASE57) não é ancestral deste HEAD"
confere_sem_banco   # esta entrega tem de ser SÓ SITE (qualquer mudança em supabase/ = PARE)

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "não achei commit que tenha tocado a árvore (fora de savepoints/docs/.superpowers)"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE57" "$FULL" || die "o último commit do site ($REF) não contém o 57º ($BASE57)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE57}^{commit}")" ] || die "nenhum commit do site depois do 57º: não há nada a publicar"

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Versão APROVADA: commit do código do site revisado + lista EXPECT (arquivos da ÁRVORE fora de savepoints/docs/.superpowers além do 57º). SÓ SITE: sem FILE/FN (não há migration nem função de banco)."
  echo "SITE_REF $REF"
  diff_site_do_57 | while IFS= read -r f; do echo "EXPECT $f"; done
} > "$NOVO"

echo "SITE_REF = $REF  (último commit que tocou a árvore fora de savepoints/docs/.superpowers: $(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)  (o commit do kit, só savepoints/, pode estar à frente do SITE_REF: a árvore não muda)"
echo "EXPECT   = $(grep -c '^EXPECT ' "$NOVO") arquivos da árvore além do 57º"
echo
if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado (nada a gravar)."; rm -f "$NOVO"
else
  [ -f "$PINS_TXT" ] && { echo "pins.txt ANTES:"; sed 's/^/  - /' "$PINS_TXT"; echo; }
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt NOVO:"; sed 's/^/  + /' "$PINS_TXT"
  echo
  echo "Agora commite SÓ este arquivo (por caminho):  git add -- savepoints/deploy-ficha-tecnica-2026-12-11/kit/pins.txt && git commit --only -m \"chore(deploy): repin do kit da Ficha Tecnica comprada\" -- savepoints/deploy-ficha-tecnica-2026-12-11/kit/pins.txt"
fi
echo "Lembrete: este kit é SÓ SITE (banco não muda): não há md5 de função nem migration para conferir."
