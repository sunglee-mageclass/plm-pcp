#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR — REPIN (só o CONTROLADOR roda, DEPOIS de qualquer mudança de código/texto/migration revisada; NÃO toca no banco).
# O que este script fixa em pins.txt é "esta é a versão revisada e aprovada":
#   SITE_REF = o ÚLTIMO commit que tocou SITE_PATHS (src, supabase, configs de build...). NÃO é o HEAD do kit: o commit do kit só mexe em savepoints/,
#              então o SITE_REF segue valendo depois de commitar o kit;
#   FILE     = md5 da migration e do inverso;
#   EXPECT   = a lista exata dos arquivos do SITE (SITE_PATHS: src/, supabase/, package*.json, configs de build, public/...) que o HEAD tem além do 56º (BASE56);
#   FN       = md5 do prosrc das 2 funções novas, lido do TEXTO da migration (igual ao que o Postgres guarda: provado contra o banco de teste).
# Sem repin, o Passo 0, a ida e o portão PARAM de propósito (o dono pode pedir ajuste de texto antes do deploy: o controlador faz, roda ./repin.sh e avisa).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
[ -z "$(git -C "$ROOT" status --porcelain -- $SITE_PATHS_LOCAL)" ] \
  || die "há alteração local em arquivo do site/banco ($SITE_PATHS): commite (ou desfaça) antes do repin — o pin tem de apontar para um commit"
git -C "$ROOT" merge-base --is-ancestor "$BASE56" HEAD || die "o código do 56º ($BASE56) não é ancestral deste HEAD"
confere_migrations_do_diff   # o lote tem de ser EXATAMENTE a migration + o inverso (qualquer outra migration = PARE)

FULL="$(git -C "$ROOT" log -1 --format=%H -- $SITE_PATHS)"
[ -n "$FULL" ] || die "não achei commit que tenha tocado os caminhos do site"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"

CORE="$(md5_prosrc_da_migration "$MIG/$M.sql" _modelo_variante_foto_preencher_core)" || exit 1
WRAP="$(md5_prosrc_da_migration "$MIG/$M.sql" modelo_variante_foto_preencher)" || exit 1

NOVO="$(mktemp "${TMPDIR:-/tmp}/pins.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Versão APROVADA: commit do código do site revisado + md5 dos 2 SQL + lista EXPECT (arquivos do site além do 56º) + md5 do prosrc das 2 funções novas."
  echo "SITE_REF $REF"
  for f in "supabase/migrations/$M.sql" "supabase/rollback/${M}_down.sql"; do
    echo "FILE $f $(md5f "$ROOT/$f")"
  done
  diff_site_do_56 | while IFS= read -r f; do echo "EXPECT $f"; done
  echo "FN public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text) $CORE"
  echo "FN public.modelo_variante_foto_preencher(uuid,uuid,uuid,text) $WRAP"
} > "$NOVO"

echo "SITE_REF = $REF  (último commit que tocou os caminhos do site: $(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)  (o commit do kit pode estar à frente do SITE_REF: só savepoints/ muda)"
echo "EXPECT   = $(grep -c '^EXPECT ' "$NOVO") arquivos do site além do 56º"
echo "FN       = core $CORE | wrapper $WRAP  (md5 do prosrc)"
echo
if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado (nada a gravar)."; rm -f "$NOVO"
else
  [ -f "$PINS_TXT" ] && { echo "pins.txt ANTES:"; sed 's/^/  - /' "$PINS_TXT"; echo; }
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt NOVO:"; sed 's/^/  + /' "$PINS_TXT"
  echo
  echo "Agora commite SÓ este arquivo (por caminho):  git add -- savepoints/deploy-fotos-por-cor-2026-12-10/kit/pins.txt && git commit --only -m \"chore(deploy): repin do kit das fotos por cor\" -- savepoints/deploy-fotos-por-cor-2026-12-10/kit/pins.txt"
fi
echo "Lembrete: o md5 das funções novas acima é o do TEXTO da migration (igual ao da cópia local: provado). Os md5 das 3 funções antigas (lib-kit.sh) vêm da cópia LOCAL: produção nunca foi lida — se diferirem, o Passo 0 PARA e mostra o real."
