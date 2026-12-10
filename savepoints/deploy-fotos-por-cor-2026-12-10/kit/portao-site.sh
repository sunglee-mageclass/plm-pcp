#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR (10/dez) — PORTÃO DO SITE (roda DEPOIS da ida do banco, ANTES do wrangler deploy). Quem roda: o DONO. NÃO publica.
# 1) banco conferido: o Passo 0 tem de dizer DEPOIS para as 2 funções novas (site novo + banco antigo = toda foto falha em "Falha ao gravar a foto.");
# 2) confere branch / árvore limpa / código = o revisado (pins.txt) / o 56º (Exportar) contido / lista EXPECT = diff / .env do Supabase de PRODUÇÃO neste worktree (incidente do 46º);
# 3) build limpo (recusa CLOUDFLARE_ENV no shell; confere que dist/server/wrangler.json é o Worker de produção "sistrama") + o bundle do cliente leva o host do Supabase;
# 4) mede o Worker (limite do plano Free = 3072 KiB gzip; margem: para em 2900; o 56º mediu ~2510);
# 5) wrangler deploy --dry-run (NÃO publica). Só publique se tudo passar.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init
cd "$ROOT"

echo "== 1/5 banco conferido antes (Passo 0) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 não está limpo: não publique o site"; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA" || true
[ "$(resultado "$SAIDA" funcoes_novas)" = "DEPOIS" ] || die "o banco ainda NÃO tem as 2 funções novas (funcoes_novas = $(resultado "$SAIDA" funcoes_novas)): rode ./ida-fotos.sh ANTES do site"
[ "$(resultado "$SAIDA" acl_novas)" = "OK" ] || die "a ACL das 2 funções novas não está OK: não publique o site"

echo; echo "== 2/5 código e ambiente =="
[ "$(git rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "branch errada (esperava $BRANCH_ESPERADA)"
[ -z "$(git status --porcelain -- $SITE_PATHS_LOCAL)" ] || die "alteração local em arquivo do site/banco ($SITE_PATHS; src/routeTree.gen.ts é gerado e não conta)"
REF="$(site_ref)"; [ -n "$REF" ] || die "pins.txt sem SITE_REF"
git diff --quiet "$REF" HEAD -- $SITE_PATHS \
  || die "o código do site mudou depois do commit revisado ($REF): o controlador precisa rodar ./repin.sh após a revisão"
git merge-base --is-ancestor "$BASE56" HEAD || die "o código do 56º ($BASE56) não está neste HEAD: este site perderia o Exportar que está no ar"
confere_expect
confere_migrations_do_diff
if [ ! -f .env ]; then
  PRINCIPAL="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git rev-parse --git-common-dir)")"
  die ".env ausente neste worktree: copie do principal ANTES do build (incidente do 46º): cp \"$PRINCIPAL/.env\" \"$ROOT/.env\""
fi
grep -q "ruinwcuabilumcspeyjk" .env || die ".env não aponta para o Supabase de produção (ruinwcuabilumcspeyjk)"
# O .env tem a chave de serviço do Supabase e a URL do banco com a SENHA: avisa (sem bloquear) se a permissão não é 600/400. Vale também para o .env do checkout principal.
avisa_perm_segredo "$ROOT/.env"
PRINCIPAL_ENV="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git rev-parse --git-common-dir)")/.env"
[ "$PRINCIPAL_ENV" = "$ROOT/.env" ] || avisa_perm_segredo "$PRINCIPAL_ENV"
# Outros arquivos .env* que o vite carregaria por cima do .env no build de produção, e variáveis do shell que vencem o .env, poderiam apontar o bundle para outro banco.
confere_env_extras "$ROOT"
confere_env_do_shell
echo "HEAD: $(git rev-parse --short HEAD) (código revisado: $REF) | .env com o host de produção | o 56º ($BASE56) contido | lista EXPECT = diff (arquivos do site) | só a migration desta entrega"
# A prévia 5190 (vite dev) e o build mexem no mesmo src/routeTree.gen.ts: feche a prévia antes (este script NÃO a derruba).
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:5190 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "AVISO: há algo ouvindo na porta 5190 (a prévia). O build abaixo regera src/routeTree.gen.ts, que a prévia também observa: se você não precisa mais dela, feche-a antes (este script não a derruba)."
fi

echo; echo "== 3/5 build limpo =="
avisa_node_modules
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
confere_dist_sem_local dist/client
echo "bundle do cliente não cita o banco local (127.0.0.1 / localhost:54xxx)."

echo; echo "== 4/5 tamanho do Worker =="
KIB=$(( $(cd dist/server && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c) / 1024 ))
echo "Worker (gzip, estimativa pelo script): ${KIB} KiB   [limite 3072; para em 2900; o 56º mediu ~2510 KiB]"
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
  echo "AVISO: não achei a linha 'gzip:' na saída do wrangler: confira você mesmo (tem de ser < 3072 KiB; o 56º ficou em ~2510)."
fi
echo
echo "Portão OK. ANTES de publicar: no painel Cloudflare (Workers > sistrama > Deployments) a versão ATIVA tem de ser a do 56º (Exportar): $VERSAO_56."
echo "  Se for OUTRA, PARE e avise: houve deploy depois do 56º e este site o desfaria (o portão não consegue ver isso daqui)."
echo "Para publicar (só o dono):  cd \"$ROOT\" && npx wrangler deploy"
echo "Anote o Version ID NOVO e o de volta (56º): $VERSAO_56. Depois: Cmd+Shift+R e conferir na tela (roteiro no painel)."
