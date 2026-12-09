#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — PORTÃO DO SITE (roda DEPOIS da ida do banco, ANTES do wrangler deploy). Quem roda: o DONO. NÃO publica.
# 1) banco conferido: o Passo 0 tem de dizer DEPOIS para as 2 funções (site novo + banco antigo QUEBRA a tela de Exportar);
# 2) confere branch / árvore limpa / código = o revisado (pins.txt) / base do 55º contida / .env do Supabase de PRODUÇÃO neste worktree (incidente do 46º);
# 3) build limpo (recusa CLOUDFLARE_ENV no shell; confere que dist/server/wrangler.json é o Worker de produção "sistrama") + o bundle do cliente leva o host do Supabase; 4) mede o Worker (limite do plano Free = 3072 KiB gzip; margem: para em 2900);
# 5) wrangler deploy --dry-run (não publica). Só publique se tudo passar.
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"
db_init
cd "$ROOT"

echo "== 1/5 banco conferido antes (Passo 0) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { printf '%s\n' "$SAIDA" | tail -n 40; die "o Passo 0 não está limpo: não publique o site"; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA" || true
[ "$(resultado "$SAIDA" produto_core)" = "DEPOIS" ] || die "o banco ainda NÃO tem a coluna Lançamento (produto_core = $(resultado "$SAIDA" produto_core)): rode ./ida-exportar.sh ANTES do site"
[ "$(resultado "$SAIDA" tecido_core)" = "DEPOIS" ] || die "o banco ainda NÃO tem as colunas do tecido (tecido_core = $(resultado "$SAIDA" tecido_core)): rode ./ida-exportar.sh ANTES do site"

echo; echo "== 2/5 código e ambiente =="
[ "$(git rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "branch errada (esperava $BRANCH_ESPERADA)"
[ -z "$(git status --porcelain -- $SITE_PATHS_LOCAL)" ] || die "alteração local em arquivo do site/banco ($SITE_PATHS; src/routeTree.gen.ts é gerado e não conta)"
REF="$(site_ref)"; [ -n "$REF" ] || die "pins.txt sem SITE_REF"
git diff --quiet "$REF" HEAD -- $SITE_PATHS \
  || die "o código do site mudou depois do commit revisado ($REF): o controlador precisa rodar ./repin.sh após a revisão"
git merge-base --is-ancestor "$BASE55" HEAD || die "a base do 55º ($BASE55) não está neste HEAD: este site perderia o que está no ar"
if [ ! -f .env ]; then
  PRINCIPAL="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git rev-parse --git-common-dir)")"
  die ".env ausente neste worktree: copie do principal ANTES do build (incidente do 46º): cp \"$PRINCIPAL/.env\" \"$ROOT/.env\""
fi
grep -q "ruinwcuabilumcspeyjk" .env || die ".env não aponta para o Supabase de produção (ruinwcuabilumcspeyjk)"
echo "HEAD: $(git rev-parse --short HEAD) (código revisado: $REF) | .env com o host de produção | base do 55º contida"

echo; echo "== 3/5 build limpo =="
# CLOUDFLARE_ENV exportada no shell faria o build gerar a config do staging (sistrama-staging) e o wrangler deploy publicaria no lugar errado (package.json: deploy:staging).
[ -z "${CLOUDFLARE_ENV:-}" ] || die "CLOUDFLARE_ENV=$CLOUDFLARE_ENV está exportada neste shell: o build iria para outro ambiente — abra um terminal novo (ou rode 'unset CLOUDFLARE_ENV') e refaça"
rm -rf dist
# src/routeTree.gen.ts é GERADO pelo build a partir de src/routes e a checagem de "árvore suja" acima o ignora de propósito. Para o que sobe ser EXATAMENTE
# o revisado, volta esse arquivo à versão commitada antes do build e confere, depois do build, que NADA do site mudou (SITE_PATHS inteiro, sem exceção).
git checkout -- src/routeTree.gen.ts
npm run build
sujos_pos="$(git status --porcelain -- $SITE_PATHS)"
[ -z "$sujos_pos" ] || { printf 'Arquivos do site alterados pelo build ou por fora dele:\n%s\n' "$sujos_pos" >&2; die "o build deixou o site diferente do commit revisado ($REF) — NÃO publique; cole a lista acima para o controlador"; }
echo "site idêntico ao commit revisado depois do build (SITE_PATHS limpo)."
# o build gravou dist/server/.dev.vars com uma cópia do .env (segredos): só você lê
if [ -f dist/server/.dev.vars ]; then chmod 600 dist/server/.dev.vars; fi
WNAME="$(node -p "require('./dist/server/wrangler.json').name" 2>/dev/null || true)"
[ "$WNAME" = "sistrama" ] || die "o build não aponta para o Worker de produção (sistrama): dist/server/wrangler.json diz name='${WNAME:-?}'"
echo "build aponta para o Worker de produção (sistrama)."
grep -rqs "ruinwcuabilumcspeyjk" dist/client || die "o bundle do cliente NÃO leva o host do Supabase de produção (incidente do 46º): confira o .env e refaça o build"
echo "bundle do cliente leva o host do Supabase de produção."

echo; echo "== 4/5 tamanho do Worker =="
KIB=$(( $(cd dist/server && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c) / 1024 ))
echo "Worker (gzip, estimativa pelo script): ${KIB} KiB   [limite 3072; no ar (55º) = 2506 KiB]"
[ "$KIB" -lt 2900 ] || die "Worker acima de 2900 KiB — algo entrou no bundle do servidor"
if [ -n "$(find dist/server -iname '*pdf.worker*' 2>/dev/null)" ]; then die "pdf.worker apareceu no bundle do SERVIDOR (o 55º tirou de lá)"; fi

echo; echo "== 5/5 wrangler deploy --dry-run (não publica) =="
DRY="$(npx wrangler deploy --dry-run 2>&1)" || { printf '%s\n' "$DRY"; die "wrangler deploy --dry-run falhou"; }
printf '%s\n' "$DRY"
if grep -q '\.dev\.vars' <<<"$DRY"; then echo "AVISO: o dry-run cita .dev.vars (segredos de desenvolvimento local): confira a saída acima antes de publicar."; fi
GZ="$(sed -n -E 's/.*gzip: ([0-9]+)(\.[0-9]+)? KiB.*/\1/p' <<<"$DRY" | head -1)"
if [ -n "$GZ" ]; then
  echo "wrangler diz: gzip ${GZ} KiB (limite 3072)"
  [ "$GZ" -lt 3072 ] || die "o wrangler mede ${GZ} KiB gzip: acima do limite de 3072 KiB do plano Free"
else
  echo "AVISO: não achei a linha 'gzip:' na saída do wrangler: confira você mesmo (tem de ser < 3072 KiB; no 55º foram 2506)."
fi
echo
echo "Portão OK. ANTES de publicar: no painel Cloudflare (Workers > sistrama > Deployments) a versão ATIVA tem de ser a do 55º: $VERSAO_55."
echo "  Se for OUTRA, PARE e avise: houve deploy depois do 55º e este site o desfaria (o portão não consegue ver isso daqui)."
echo "Para publicar (só o dono):  cd \"$ROOT\" && npx wrangler deploy"
echo "Anote o Version ID NOVO e o de volta (55º): $VERSAO_55. Depois: Cmd+Shift+R e conferir na tela (roteiro no painel)."
