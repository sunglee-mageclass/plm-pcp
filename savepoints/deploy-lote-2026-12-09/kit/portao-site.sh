#!/usr/bin/env bash
# DEPLOY DO LOTE 09/dez — PORTÃO DO SITE (roda DEPOIS da ida do banco, ANTES do wrangler deploy). Quem roda: o DONO.
# 1) confere branch/.env/HEAD; 2) build limpo; 3) mede o tamanho do Worker (limite do plano Free = 3072 KiB gzip; último deploy = 2499 KiB);
# 4) wrangler deploy --dry-run (nao publica). Só publique se tudo passar.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
cd "$ROOT"
[ "$(git rev-parse --abbrev-ref HEAD)" = "lote/direcionamento-pdf-cq-2026-12-09" ] || { echo "PARE: branch errada"; exit 1; }
[ -z "$(git status --porcelain -- src supabase wrangler.jsonc vite.config.ts package.json)" ] || { echo "PARE: alteração local em arquivo do site"; exit 1; }
[ -f .env ] || { echo "PARE: .env ausente neste worktree (copie do principal ANTES do build — incidente do 46º)"; exit 1; }
grep -q "ruinwcuabilumcspeyjk" .env || { echo "PARE: .env nao aponta para o Supabase de producao"; exit 1; }
echo "HEAD: $(git rev-parse --short HEAD)"
rm -rf dist
npm run build
KIB=$(( $(cd dist/server && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c) / 1024 ))
echo "Worker (gzip): ${KIB} KiB   [limite 3072; último deploy 2499; esperado ~2505]"
[ "$KIB" -lt 2900 ] || { echo "PARE: Worker acima de 2900 KiB — algo entrou no bundle do servidor"; exit 1; }
ls dist/server/assets | grep -qi "pdf.worker" && { echo "PARE: pdf.worker apareceu no bundle do SERVIDOR"; exit 1; } || true
echo "== dry-run (nao publica) =="
npx wrangler deploy --dry-run
echo "Portao OK. Para publicar (so o dono): npx wrangler deploy"
