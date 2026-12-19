#!/usr/bin/env bash
# DEPLOY 64 — REPIN (só o CONTROLADOR roda, DEPOIS de qualquer mudança de código/SQL revisada; NÃO toca no banco nem na rede).
# ATENÇÃO: roda SÓ na branch do 64º ($BRANCH_ESPERADA, que o controlador cria na junção das frentes a partir do 63º) e SÓ com TODAS as frentes já juntas: a 450000 (+ o _down dela) e as 6 _down_drop têm de estar no checkout.
# ⚠️ As migrations 410000, 430000, 440000, 450000 e 480000 ainda recebem ajustes: o repin só vale no FIM, com tudo junto e revisado. Mudou qualquer SQL depois: rode ./repin.sh de novo (o Passo 0/ida/portão PARAM de propósito até lá: "pins desatualizados").
# O que este script fixa em pins.txt é "esta é a versão revisada e aprovada":
#   SITE_REF = o ÚLTIMO commit que tocou a ÁRVORE INTEIRA fora de savepoints/, docs/ e .superpowers/ (src, tests, supabase, package*.json, .npmrc, patches/, scripts/, index.html, *.config.*, CLAUDE.md...).
#              NÃO é o HEAD do kit: o commit do kit (só savepoints/) não mexe nessa árvore, então o SITE_REF segue valendo depois de commitar o kit;
#   FILE     = md5 dos $N_FILES SQL (as 12 migrations da ida + a 450000, os _down delas, os 6 _down_drop, a consulta do Loss geral e as irmãs dela que estiverem no checkout);
#   EXPECT   = a lista exata dos arquivos dessa árvore que o HEAD tem além do 63º (BASE63);
#   FN|ALT|NEU|FICA|DEP|EXI|TRG|IDX|CHK|COL|XTRG|XCOL|XCHK|ACL|NOAR = os pinos de FUNÇÃO/OBJETO LIDOS DO TEXTO dos cabeçalhos ACCEPTED-MD5 das 31 migrations (as 18 da base + as 12 da ida + a 450000; deriva-pins.pl; PARA se a cadeia
#              ANTES/DEPOIS de uma função não fecha entre as migrations ou se um md5 DEPOIS não aparece na guarda da própria migration).
# NENHUM md5 está escrito à mão em outro lugar do kit: se uma migration for regerada depois da revisão, rode ./repin.sh.
# Se o revisor pedir ajuste: o controlador faz o ajuste, commita (fora de savepoints/ se mexer no site), roda ./repin.sh, commita o pins.txt (só ele, por caminho) e só então o dono roda o Passo 0.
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
git -C "$ROOT" merge-base --is-ancestor "$BASE63" HEAD || die "o código do 63º ($BASE63) não é ancestral deste HEAD (esta branch tem de nascer do 63º; veja o README)"
# todo arquivo SQL do deploy tem de existir ANTES de pinar (a 450000 mora na worktree da frente do Loss até o controlador juntá-la): ausente = PARE com a lista
FALTAM="$(while IFS= read -r f; do [ -f "$ROOT/$f" ] || printf '  %s\n' "$f"; done < <(arqs_sql))"
[ -z "$FALTAM" ] || { printf 'Arquivos do deploy que NÃO estão neste checkout:\n%s\n' "$FALTAM" >&2; die "junte as frentes (a 450000 e o _down dela, os _down_drop...) ANTES do repin: sem eles não há o que pinar"; }
confere_supabase_so_esta_frente   # supabase/ = EXATAMENTE as migrations do 64º, os inversos, os _down_drop e a consulta do Loss geral (qualquer outra migration = PARE)

FULL="$(git -C "$ROOT" log -1 --format=%H -- "${SITE_PATHSPEC[@]}")"
[ -n "$FULL" ] || die "não achei commit que tenha tocado a árvore (fora de savepoints/docs/.superpowers)"
REF="$(git -C "$ROOT" rev-parse --short=8 "$FULL")"
git -C "$ROOT" merge-base --is-ancestor "$BASE63" "$FULL" || die "o último commit do site ($REF) não contém o 63º ($BASE63)"
[ "$FULL" != "$(git -C "$ROOT" rev-parse "${BASE63}^{commit}")" ] || die "nenhum commit do site depois do 63º: não há nada a publicar"

DERIVADO="$(deriva_pins)" || exit 1
NOVO="$(mktemp "${TMPDIR:-/tmp}/pins.XXXXXX")"
{
  echo "# pins.txt — gerado por ./repin.sh (não editar à mão). Versão APROVADA do Deploy 64: commit do código revisado (SITE_REF) + md5 dos $N_FILES SQL ($N_MIGS migrations da ida + $N_LIGA da liga, os _down, os _down_drop, as consultas) + lista EXPECT (arquivos da ÁRVORE fora de savepoints/docs/.superpowers além do 63º) + pinos de função/objeto (FN antes->depois por migration, NEU, FICA, DEP, EXI, TRG, IDX, CHK, COL, XTRG, XCOL, XCHK, ACL, NOAR), tudo lido do TEXTO das migrations."
  echo "SITE_REF $REF"
  while IFS= read -r f; do
    echo "FILE $f $(md5f "$ROOT/$f")"
  done < <(arqs_sql)
  diff_site_da_base | while IFS= read -r f; do echo "EXPECT $f"; done
  printf '%s\n' "$DERIVADO"
} > "$NOVO"

echo "SITE_REF = $REF  (último commit que tocou a árvore fora de savepoints/docs/.superpowers: $(git -C "$ROOT" log -1 --format='%h %s' "$FULL" | cut -c1-110))"
echo "HEAD     = $(git -C "$ROOT" rev-parse --short=8 HEAD)  (o commit do kit, só savepoints/, pode estar à frente do SITE_REF: a árvore não muda)"
echo "FILE     = $(grep -c '^FILE ' "$NOVO") ($N_FILES esperados)   EXPECT = $(grep -c '^EXPECT ' "$NOVO") arquivos da árvore além do 63º"
echo "derivados= FN $(grep -c '^FN|' "$NOVO") · ALT $(grep -c '^ALT|' "$NOVO") · NEU $(grep -c '^NEU|' "$NOVO") · DEP $(grep -c '^DEP|' "$NOVO") · TRG $(grep -c '^TRG|' "$NOVO") · IDX $(grep -c '^IDX|' "$NOVO") · CHK $(grep -c '^CHK|' "$NOVO") · COL $(grep -c '^COL|' "$NOVO") · FICA $(grep -c '^FICA|' "$NOVO") · EXI $(grep -c '^EXI|' "$NOVO") · XTRG $(grep -c '^XTRG|' "$NOVO") · XCOL $(grep -c '^XCOL|' "$NOVO") · XCHK $(grep -c '^XCHK|' "$NOVO") · ACL $(grep -c '^ACL|' "$NOVO") · NOAR $(grep -c '^NOAR|' "$NOVO")"
echo
if [ -f "$PINS_TXT" ] && cmp -s "$NOVO" "$PINS_TXT"; then
  echo "pins.txt já está atualizado (nada a gravar)."; rm -f "$NOVO"
else
  if [ -f "$PINS_TXT" ]; then
    echo "pins.txt MUDOU (diff, só as linhas que diferem):"
    diff <(cut -c1-200 "$PINS_TXT") <(cut -c1-200 "$NOVO") | head -60 || true
    echo
  fi
  mv "$NOVO" "$PINS_TXT"
  echo "pins.txt GRAVADO ($(wc -l < "$PINS_TXT" | tr -d ' ') linhas)."
  echo
  echo "Agora commite SÓ este arquivo (por caminho):  git add -- savepoints/deploy-64-loss-lacrado-corvo/kit/pins.txt && git commit --only -m \"chore(deploy-64): repin do kit\" -- savepoints/deploy-64-loss-lacrado-corvo/kit/pins.txt"
fi
# sanidade: o pins.txt gravado fecha com o texto atual das migrations e dos inversos
pins_ok
echo "Conferido: pins.txt = texto atual das migrations e dos inversos (md5 dos $N_FILES SQL e os pinos derivados); supabase/ = só as $N_MIGS migrations da ida + a 450000 (+ $N_INVERSOS inversos, os _down_drop e as consultas)."
echo "Lembrete: o Passo 0 (passo0.sh) é o que prova, em produção, o md5 de ANTES de todas as funções que as migrations trocam (se diferir, a guarda da ida RECUSA e nada muda)."
