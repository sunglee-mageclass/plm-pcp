#!/usr/bin/env bash
# DEPLOY DA FICHA TÉCNICA DA PEÇA COMPRADA (11/dez) — PORTÃO DO SITE (SÓ SITE: o banco NÃO muda). Quem roda: o DONO. NÃO publica.
# 1) confere branch / ÁRVORE INTEIRA limpa (menos savepoints/, docs/, .superpowers/) / código = o revisado (pins.txt) / o 57º (Fotos por cor) contido / lista EXPECT = diff
#    / NADA em supabase/ (banco não muda) / .env do Supabase de PRODUÇÃO neste worktree (incidente do 46º): o valor EFETIVO de VITE_SUPABASE_URL (última atribuição)
#    tem de ser EXATAMENTE a URL de produção / sem .env.local, .env.production, VITE_SUPABASE_* ou CLOUDFLARE_ENV no terminal;
# 2) build limpo (a árvore inteira continua limpa depois do build; dist/server/wrangler.json é o Worker de produção "sistrama"; o bundle do cliente leva o host de
#    produção e NENHUM outro host https://<ref>.supabase.co, nem banco local);
# 3) mede o Worker (limite do plano Free = 3072 KiB gzip; margem: para em 2900; o 57º no ar mediu 2532);
# 4) wrangler deploy --dry-run (NÃO publica). Só publique se tudo passar, e SÓ depois de conferir qual versão está ATIVA no Cloudflare (mensagem final).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
cd "$ROOT"

echo "== 1/4 código e ambiente =="
confere_git
REF="$(site_ref)"; NEXP="$(grep -c '^EXPECT ' "$PINS_TXT")"
if [ ! -f .env ]; then
  PRINCIPAL="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git rev-parse --git-common-dir)")"
  die ".env ausente neste worktree: copie do principal ANTES do build (incidente do 46º): cp \"$PRINCIPAL/.env\" \"$ROOT/.env\""
fi
# O valor EFETIVO de VITE_SUPABASE_URL (a ÚLTIMA atribuição do arquivo, como o vite/dotenv lê) tem de ser EXATAMENTE a URL de produção; o host em comentário,
# em outra variável ou antes de uma 2ª atribuição NÃO vale.
confere_env_url_exata .env
# O .env tem a chave de serviço do Supabase e a URL do banco com a SENHA: avisa (sem bloquear) se a permissão não é 600/400. Vale também para o .env do checkout principal.
avisa_perm_segredo "$ROOT/.env"
PRINCIPAL_ENV="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git rev-parse --git-common-dir)")/.env"
[ "$PRINCIPAL_ENV" = "$ROOT/.env" ] || avisa_perm_segredo "$PRINCIPAL_ENV"
# Outros arquivos .env* que o vite carregaria por cima do .env no build de produção, e variáveis do shell que vencem o .env, poderiam apontar o bundle para outro banco.
confere_env_extras "$ROOT"
confere_env_do_shell
echo "HEAD: $(git rev-parse --short HEAD) (código revisado: $REF) | .env: VITE_SUPABASE_URL = produção (exata) | o 57º ($BASE57) contido | lista EXPECT = diff ($NEXP arquivos; ${SITE_PATHSPEC_TXT}) | nada em supabase/ (o banco não muda)"
# A prévia 5190 (vite dev) e o build mexem no mesmo src/routeTree.gen.ts: feche a prévia antes (este script NÃO a derruba).
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:5190 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "AVISO: há algo ouvindo na porta 5190 (a prévia). O build abaixo regera src/routeTree.gen.ts, que a prévia também observa: se você não precisa mais dela, feche-a antes (este script não a derruba): \"/Users/sunglee/PLM + Criação/banco-local/app-teste/descer-previa-5190.sh\""
fi

echo; echo "== 2/4 build limpo =="
avisa_node_modules
# CLOUDFLARE_ENV exportada no shell faria o build gerar a config do staging (sistrama-staging) e o wrangler deploy publicaria no lugar errado (package.json: deploy:staging).
[ -z "${CLOUDFLARE_ENV:-}" ] || die "CLOUDFLARE_ENV=$CLOUDFLARE_ENV está exportada neste shell: o build iria para outro ambiente — abra um terminal novo (ou rode 'unset CLOUDFLARE_ENV') e refaça"
rm -rf dist
# src/routeTree.gen.ts é GERADO pelo build a partir de src/routes e a checagem de "árvore suja" acima o ignora de propósito. Para o que sobe ser EXATAMENTE
# o revisado, volta esse arquivo à versão commitada antes do build e confere, depois do build, que NADA da árvore mudou (a árvore inteira, sem exceção
# além de savepoints/, docs/ e .superpowers/).
git checkout -- src/routeTree.gen.ts
npm run build
sujos_pos="$(git status --porcelain -- "${SITE_PATHSPEC[@]}")"
[ -z "$sujos_pos" ] || { printf 'Arquivos alterados/novos pelo build ou por fora dele:\n%s\n' "$sujos_pos" >&2; die "o build deixou a árvore diferente do commit revisado ($REF) — NÃO publique; cole a lista acima para o controlador"; }
echo "árvore idêntica ao commit revisado depois do build (${SITE_PATHSPEC_TXT}: nada novo nem alterado)."
# o build gravou dist/server/.dev.vars com uma cópia do .env (segredos): só você lê
if [ -f dist/server/.dev.vars ]; then chmod 600 dist/server/.dev.vars; fi
WNAME="$(node -p "require('./dist/server/wrangler.json').name" 2>/dev/null || true)"
[ "$WNAME" = "sistrama" ] || die "o build não aponta para o Worker de produção (sistrama): dist/server/wrangler.json diz name='${WNAME:-?}'"
echo "build aponta para o Worker de produção (sistrama)."
grep -rqs "$PROD_REF" dist/client || die "o bundle do cliente NÃO leva o host do Supabase de produção (incidente do 46º): confira o .env e refaça o build"
echo "bundle do cliente leva o host do Supabase de produção."
# ...e NENHUM outro host https://<20 letras/números>.supabase.co (outro projeto Supabase) no cliente nem no JS do servidor.
confere_dist_so_producao dist/client
confere_dist_so_producao dist/server
echo "bundle (cliente e servidor) não cita nenhum outro host Supabase além do de produção."
confere_dist_sem_local dist/client
echo "bundle do cliente não cita o banco local (127.0.0.1 / localhost:54xxx)."

echo; echo "== 3/4 tamanho do Worker =="
KIB=$(( $(cd dist/server && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c) / 1024 ))
echo "Worker (gzip, estimativa pelo script): ${KIB} KiB   [limite 3072; para em 2900; o 57º no ar mediu ${KIB_57_NO_AR} KiB pelo wrangler]"
[ "$KIB" -lt 2900 ] || die "Worker acima de 2900 KiB — algo entrou no bundle do servidor"
if [ -n "$(find dist/server -iname '*pdf.worker*' 2>/dev/null)" ]; then die "pdf.worker apareceu no bundle do SERVIDOR (o 55º tirou de lá)"; fi

echo; echo "== 4/4 wrangler deploy --dry-run (não publica) =="
DRY="$(npx wrangler deploy --dry-run 2>&1)" || { printf '%s\n' "$DRY"; die "wrangler deploy --dry-run falhou"; }
printf '%s\n' "$DRY"
if grep -q '\.dev\.vars' <<<"$DRY"; then echo "AVISO: o dry-run cita .dev.vars (segredos de desenvolvimento local): confira a saída acima antes de publicar."; fi
GZ="$(sed -n -E 's/.*gzip: ([0-9]+)(\.[0-9]+)? KiB.*/\1/p' <<<"$DRY" | head -1)"
if [ -n "$GZ" ]; then
  echo "wrangler diz: gzip ${GZ} KiB (limite 3072; o 57º no ar: ${KIB_57_NO_AR})"
  [ "$GZ" -lt 3072 ] || die "o wrangler mede ${GZ} KiB gzip: acima do limite de 3072 KiB do plano Free"
else
  echo "AVISO: não achei a linha 'gzip:' na saída do wrangler: confira você mesmo (tem de ser < 3072 KiB; o 57º ficou em ${KIB_57_NO_AR})."
fi
echo
echo "Portão OK. NADA foi publicado. O banco NÃO muda nesta entrega (sem migration, sem ida de banco)."
echo "ANTES de publicar, confira no Cloudflare qual versão está ATIVA (o portão não consegue ver isso daqui):"
echo "    cd \"$ROOT\" && npx wrangler deployments status --name sistrama"
echo "  Tem de mostrar a linha:  (100%) $VERSAO_57   (o 57º, Fotos por cor)."
echo "  Se mostrar OUTRA versão, ou mais de uma, PARE e avise: houve deploy depois do 57º e este site o desfaria."
echo "Só então publique (só o dono):  cd \"$ROOT\" && npx wrangler deploy"
echo "Anote o Version ID NOVO e o de volta (57º): $VERSAO_57."
echo "Volta (só o site; nada de banco): painel Cloudflare (Workers > sistrama > Deployments) ou  npx wrangler rollback $VERSAO_57 --name sistrama"
echo "Depois: Cmd+Shift+R e conferir a TPSM0059 em produção (roteiro no painel)."
