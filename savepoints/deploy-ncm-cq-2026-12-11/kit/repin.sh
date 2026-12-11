#!/usr/bin/env bash
# DEPLOY 59º (NCM só com 8 números + Expedição) — REPIN (só o CONTROLADOR roda, DEPOIS de qualquer mudança de código/SQL revisada; NÃO toca no banco nem na rede).
# O que este script fixa em pins.txt é "esta é a versão revisada e aprovada":
#   SITE_REF = o ÚLTIMO commit que tocou a ÁRVORE INTEIRA fora de savepoints/, docs/ e .superpowers/ (src, tests, supabase, package*.json, .npmrc, patches/, scripts/, index.html, *.config.*...).
#              NÃO é o HEAD do kit: o commit do kit (só savepoints/) não mexe nessa árvore, então o SITE_REF segue valendo depois de commitar o kit;
#   FILE     = md5 das 4 migrations e dos 5 inversos (o _down_drop da 100000 incluído);
#   EXPECT   = a lista exata dos arquivos dessa árvore que o HEAD tem além do 58º (BASE58) — inclui os supabase/ desta frente;
#   FN       = md5 das 3 funções que a entrega toca, LIDO DO TEXTO das migrations (prosrc da função do gatilho; pg_get_functiondef ANTES/DEPOIS de _integracao_exemplo e
#              _replicar_cards_plan_tecido_core), conferindo a ida contra o inverso;
#   NOAR     = md5 das funções que as migrations já NO AR (54º..57º) deixam e o Passo 0 prova em produção, lido do cabeçalho/texto delas.
# NENHUM md5 está escrito à mão em outro lugar do kit: se uma migration for regerada depois da revisão, rode ./repin.sh (o portão/ida/Passo 0 PARAM de propósito até lá).
# Se o revisor pedir ajuste: o controlador faz o ajuste, commita, roda ./repin.sh, commita o pins.txt (só ele, por caminho) e só então o dono roda o Passo 0.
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
git -C "$ROOT" merge-base --is-ancestor "$BASE58" HEAD || die "o código do 58º ($BASE58) não é ancestral deste HEAD"
confere_supabase_so_esta_frente   # supabase/ = EXATAMENTE as 4 migrations + 5 inversos (qualquer outra migration = PARE)
confere_noar_nao_redefinido       # nenhuma migration posterior redefine as funções cujo md5 o Passo 0 prova

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "não achei commit que tenha tocado a árvore (fora de savepoints/docs/.superpowers)"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE58" "$FULL" || die "o último commit do site ($REF) não contém o 58º ($BASE58)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE58}^{commit}")" ] || die "nenhum commit do site depois do 58º: não há nada a publicar"

DERIVADO="$(deriva_fn_noar)" || exit 1
NOVO="$(mktemp "${TMPDIR:-/tmp}/pins.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Versão APROVADA: commit do código revisado + md5 dos 9 SQL (4 migrations, 5 inversos) + lista EXPECT (arquivos da ÁRVORE fora de savepoints/docs/.superpowers além do 58º) + md5 das funções (FN = as 3 que a entrega toca; NOAR = as que já estão no ar e o Passo 0 prova), tudo lido do TEXTO das migrations."
  echo "SITE_REF $REF"
  for f in $ARQS_SQL; do
    echo "FILE $f $(md5f "$ROOT/$f")"
  done
  diff_site_do_58 | while IFS= read -r f; do echo "EXPECT $f"; done
  printf '%s\n' "$DERIVADO"
} > "$NOVO"

echo "SITE_REF = $REF  (último commit que tocou a árvore fora de savepoints/docs/.superpowers: $(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)  (o commit do kit, só savepoints/, pode estar à frente do SITE_REF: a árvore não muda)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") (4 migrations + 5 inversos)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos da árvore além do 58º   FN = $(grep -c '^FN ' "$NOVO")   NOAR = $(grep -c '^NOAR ' "$NOVO")"
printf '%s\n' "$DERIVADO" | grep '^FN ' | sed 's/^/  /'
echo
if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado (nada a gravar)."; rm -f "$NOVO"
else
  [ -f "$PINS_TXT" ] && { echo "pins.txt ANTES:"; sed 's/^/  - /' "$PINS_TXT" | cut -c1-200; echo; }
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt NOVO:"; sed 's/^/  + /' "$PINS_TXT" | cut -c1-200
  echo
  echo "Agora commite SÓ este arquivo (por caminho):  git add -- savepoints/deploy-ncm-cq-2026-12-11/kit/pins.txt && git commit --only -m \"chore(deploy): repin do kit do NCM so 8 numeros + Expedicao\" -- savepoints/deploy-ncm-cq-2026-12-11/kit/pins.txt"
fi
# sanidade: o pins.txt gravado fecha com o texto atual das migrations e com a lista do Passo 0
pins_ok
confere_lista_do_passo0
echo "Conferido: pins.txt = texto atual das migrations (md5 dos 9 SQL e FN/NOAR); a lista do Passo 0 cobre as $LISTA_N migrations de $MIG_LISTA_DESDE em diante."
echo "Lembrete: este kit tem BANCO: o Passo 0 (passo0.sh) é o que pina, em produção, o md5 de ANTES de _integracao_exemplo e _replicar_cards_plan_tecido_core (se diferir, a guarda da ida RECUSA e nada muda)."
