#!/usr/bin/env bash
# DEPLOY A — PORTÃO DO SITE (roda DEPOIS da ida do banco, ANTES do wrangler deploy). Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTE deploy). NÃO publica.
# O BUILD NÃO É FEITO NESTA WORKTREE: a prévia 5190 fica no ar o tempo todo (vigia src/ e o src/routeTree.gen.ts, que o build regera). O portão faz uma CÓPIA LIMPA do código no SITE_REF pinado
# (git worktree add --detach, pasta fixa fora do repositório: ~/deploy-build/deploy-a), roda `npm ci` NA CÓPIA, copia para lá o .env do projeto principal (chmod 600) e builda/mede/simula o deploy DE LÁ.
# `npm ci` é OBRIGATÓRIO (não há clone do node_modules desta worktree) e PRECISA DE REDE (o xlsx vem de cdn.sheetjs.com): se o CDN não responder, o portão PARA com "tente de novo mais tarde".
# 1) banco E git conferidos (Passo 0 inteiro): as 16 migrations DEPOIS (situação POS-IDA); branch / ÁRVORE INTEIRA limpa (menos savepoints/, docs/, .superpowers/) / código = o revisado
#    (pins.txt: SITE_REF + lista EXPECT) / o 61º ($BASE61) contido / md5 dos 38 SQL = pins.txt / NADA em supabase/ além das 16 migrations, 21 inversos e a consulta da correção;
# 2) ambiente: o .env do projeto principal tem como valor EFETIVO (última atribuição) de VITE_SUPABASE_URL EXATAMENTE a URL de produção; sem VITE_SUPABASE_*/SUPABASE_URL/CLOUDFLARE_ENV no terminal;
# 3) cópia limpa no SITE_REF + `npm ci` na cópia + só DEPOIS o .env (os scripts de instalação das dependências rodam sem o .env de produção por perto);
# 4) build limpo NA CÓPIA (a árvore da cópia continua idêntica ao commit revisado depois do build; dist/server/wrangler.json é o Worker de produção "sistrama"; o bundle do cliente leva o host
#    de produção — PROVA: `grep -rl ruinwcuabilumcspeyjk dist/client/assets/*.js` — e NENHUM outro https://<ref>.supabase.co, cliente e servidor, nem banco local); o .dev.vars que o build grava
#    (cópia do .env, com segredos) é APAGADO de dist/ e nenhum arquivo de dist/ pode conter o valor de uma variável secreta do .env (só os NOMES são mostrados);
# 5) mede o Worker (limite do plano Free = 3072 KiB gzip; margem: para em $LIMITE_WORKER_KIB; o pai-cor mediu ~2393 KiB na T8a);
# 6) wrangler deploy --dry-run NA CÓPIA (NÃO publica). Só publique se tudo passar, e SÓ depois de ANOTAR o Version ID ATIVO no Cloudflare (é a VOLTA do site; mensagem final).
# Uso: ./portao-site.sh
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
case "${1:-}" in "") ;; *) die "uso: ./portao-site.sh   (sem argumentos: o npm ci é sempre feito na cópia)" ;; esac
trap 'kit_limpa_segredo_tmp; kit_limpa_pgpass' EXIT   # apaga o arquivo temporário da conferência de segredos ao sair (por qualquer caminho)
db_init
cd "$ROOT"

echo "== 1/7 banco e git conferidos (Passo 0 inteiro) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 não está limpo: não publique o site"; }
grep -E '^(OK git|     md5|     migrations|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" || true
[ "$(resultado "$SAIDA" situacao)" = "POS-IDA" ] || die "o banco ainda NÃO está com as $N_MIGS migrations aplicadas (situação '$(resultado "$SAIDA" situacao)'): rode ./ida.sh ANTES do site (banco antes do site)"
REF="$(site_ref)"; NEXP="$(grep -c '^EXPECT ' "$PINS_TXT")"
echo "HEAD: $(git rev-parse --short HEAD) (código revisado: $REF) | o 61º ($BASE61) contido | lista EXPECT = diff ($NEXP arquivos; ${SITE_PATHSPEC_TXT}) | supabase/ = só as $N_MIGS migrations + $N_INVERSOS inversos + a consulta | md5 dos $N_FILES SQL = pins.txt | banco: $N_MIGS/$N_MIGS DEPOIS"

echo; echo "== 2/7 ambiente (.env do projeto principal) =="
ENV_ORIG="$(env_origem)"
if [ ! -f "$ENV_ORIG" ]; then
  die ".env ausente em $ENV_ORIG (o do projeto principal, com o Supabase de PRODUÇÃO): sem ele o build não leva a URL do banco (incidente do 46º). Nada foi construído."
fi
# O valor EFETIVO de VITE_SUPABASE_URL (a ÚLTIMA atribuição do arquivo, como o vite/dotenv lê) tem de ser EXATAMENTE a URL de produção; o host em comentário,
# em outra variável ou antes de uma 2ª atribuição NÃO vale.
confere_env_url_exata "$ENV_ORIG"
# O .env tem a chave de serviço do Supabase e a URL do banco com a SENHA: avisa (sem bloquear) se a permissão não é 600/400.
avisa_perm_segredo "$ENV_ORIG"
# Variáveis exportadas no shell vencem o .env no build do vite e poderiam apontar o bundle para outro banco; CLOUDFLARE_ENV exportada faria o build gerar a config do staging.
confere_env_do_shell
[ -z "${CLOUDFLARE_ENV:-}" ] || die "CLOUDFLARE_ENV=$CLOUDFLARE_ENV está exportada neste shell: o build iria para outro ambiente — abra um terminal novo (ou rode 'unset CLOUDFLARE_ENV') e refaça"
echo ".env de origem: VITE_SUPABASE_URL = produção (exata). Nenhuma VITE_SUPABASE_*/SUPABASE_URL/CLOUDFLARE_ENV no terminal."
echo; echo "== 3/7 cópia limpa do código no SITE_REF ($REF), em $BUILD_DIR =="
prepara_copia_de_build
B="$BUILD_DIR_REAL"
echo "cópia criada: $B (HEAD destacado em $(git -C "$B" rev-parse --short=8 HEAD), árvore limpa)."
echo "npm ci na cópia (instala exatamente o package-lock.json; PRECISA DE REDE: o xlsx é baixado de cdn.sheetjs.com)..."
NPMLOG="$(mktemp "${TMPDIR:-/tmp}/kitA-npmci.XXXXXX")"
if ! ( cd "$B" && npm ci --no-audit --no-fund ) > "$NPMLOG" 2>&1; then
  tail -n 25 "$NPMLOG" | cut -c1-220
  if grep -q -i -E 'sheetjs|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|network|fetch failed' "$NPMLOG"; then
    rm -f "$NPMLOG"
    die "o CDN da SheetJS não respondeu (ou a rede caiu) durante o npm ci: tente de novo mais tarde. Nada foi publicado e o banco não mudou por causa disto."
  fi
  rm -f "$NPMLOG"
  die "o npm ci falhou na cópia de build (saída acima): NÃO publique; cole a saída para o controlador"
fi
tail -n 3 "$NPMLOG" | cut -c1-200
rm -f "$NPMLOG"
( cd "$B" && avisa_node_modules )
# O .env de produção só entra na cópia DEPOIS do npm ci: os scripts de instalação das dependências (preinstall/postinstall de terceiros) rodam sem ele por perto.
cp "$ENV_ORIG" "$B/.env" && chmod 600 "$B/.env"
confere_env_url_exata "$B/.env"
confere_env_extras "$B"
echo ".env copiado para a cópia (chmod 600); VITE_SUPABASE_URL efetiva = produção; sem .env.local/.env.production na cópia."

echo; echo "== 4/7 build limpo (NA CÓPIA; a worktree e a prévia 5190 não são tocadas) =="
[ ! -e "$B/dist" ] || die "dist/ já existe numa cópia de build recém-criada (?): não era para existir; NÃO publique, avise"
( cd "$B" && npm run build )
sujos_pos="$(git -C "$B" status --porcelain -- "${SITE_PATHSPEC[@]}")"
[ -z "$sujos_pos" ] || { printf 'Arquivos alterados/novos pelo build na cópia:\n%s\n' "$sujos_pos" >&2; die "o build deixou a cópia diferente do commit revisado ($REF) — NÃO publique; cole a lista acima para o controlador"; }
echo "árvore da cópia idêntica ao commit revisado depois do build (${SITE_PATHSPEC_TXT}: nada novo nem alterado)."
# o build gravou dist/server/.dev.vars com uma CÓPIA do .env (chave de serviço, URL do banco com senha...): o deploy NÃO precisa dele. APAGA todo .dev.vars de dist/ ANTES do dry-run e do deploy.
find "$B/dist" -name '.dev.vars' -print -delete | sed 's/^/apagado (cópia do .env, com segredos): /'
WNAME="$(node -p "require('$B/dist/server/wrangler.json').name" 2>/dev/null || true)"
[ "$WNAME" = "sistrama" ] || die "o build não aponta para o Worker de produção (sistrama): dist/server/wrangler.json diz name='${WNAME:-?}'"
echo "build aponta para o Worker de produção (sistrama)."
PROVA_PROD="$(grep -l "$PROD_REF" "$B"/dist/client/assets/*.js 2>/dev/null || true)"
[ -n "$PROVA_PROD" ] || die "o bundle do cliente NÃO leva o host do Supabase de produção (incidente do 46º): 'grep -rl $PROD_REF dist/client/assets/*.js' deu vazio — confira o .env e refaça o build"
echo "bundle do cliente leva o host do Supabase de produção (grep -rl $PROD_REF dist/client/assets/*.js: $(printf '%s\n' "$PROVA_PROD" | grep -c .) arquivo(s), ex.: $(printf '%s\n' "$PROVA_PROD" | head -1 | sed 's#.*/##'))."
# ...e NENHUM outro host https://<20 letras/números>.supabase.co (outro projeto Supabase) no cliente nem no JS do servidor.
confere_dist_so_producao "$B/dist/client"
confere_dist_so_producao "$B/dist/server"
echo "bundle (cliente e servidor) não cita nenhum outro host Supabase além do de produção."
confere_dist_sem_local "$B/dist/client"
echo "bundle do cliente não cita o banco local (127.0.0.1 / localhost:54xxx)."
# nenhum arquivo de dist/ pode conter a chave de serviço nem a URL do banco com senha (confere o VALOR de cada variável secreta do .env; só os NOMES são mostrados)
confere_dist_sem_segredos "$B/.env" "$B/dist"

echo; echo "== 5/7 tamanho do Worker =="
KIB=$(( $(cd "$B/dist/server" && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c) / 1024 ))
echo "Worker (gzip, estimativa pelo script): ${KIB} KiB   [limite do plano Free 3072; o portão PARA em ${LIMITE_WORKER_KIB}; o pai-cor mediu ~2393 na T8a]"
[ "$KIB" -lt "$LIMITE_WORKER_KIB" ] || die "Worker acima de ${LIMITE_WORKER_KIB} KiB — algo entrou no bundle do servidor"
if [ -n "$(find "$B/dist/server" -iname '*pdf.worker*' 2>/dev/null)" ]; then die "pdf.worker apareceu no bundle do SERVIDOR (o 55º tirou de lá)"; fi

DRY_PULADO=0
if [ "$MODO_ENSAIO" = "1" ] && [ -n "${KIT_ENSAIO_PULA_DRYRUN:-}" ]; then
  DRY_PULADO=1
  echo; echo "== 6/7 wrangler deploy --dry-run: PULADO (ENSAIO com KIT_ENSAIO_PULA_DRYRUN: o binário de deploy do Cloudflare NÃO foi chamado; este passo NÃO foi exercitado) =="
  echo "Tamanho do Worker pela estimativa do script: ${KIB} KiB."
else
  echo; echo "== 6/7 wrangler deploy --dry-run (NA CÓPIA; não publica) =="
  DRY="$(cd "$B" && npx wrangler deploy --dry-run 2>&1)" || { printf '%s\n' "$DRY"; die "wrangler deploy --dry-run falhou"; }
  # a tabela de módulos (centenas de linhas) fica de fora da tela; o que importa (Total Upload / gzip / bindings) fica
  printf '%s\n' "$DRY" | { grep -v '^[│├┌└]' || true; }
  if grep -q '\.dev\.vars' <<<"$DRY"; then die "o dry-run cita .dev.vars (cópia do .env, com segredos): o portão apagou o arquivo de dist/ e ele voltou ou o wrangler o procurou — NÃO publique; cole a saída acima para o controlador"; fi
  [ -z "$(find "$B/dist" -name '.dev.vars' 2>/dev/null)" ] || die "o dry-run recriou um .dev.vars em dist/: NÃO publique"
  GZ="$(sed -n -E 's/.*gzip: ([0-9]+)(\.[0-9]+)? KiB.*/\1/p' <<<"$DRY" | head -1)"
  if [ -n "$GZ" ]; then
    echo "wrangler diz: gzip ${GZ} KiB (limite 3072)"
    [ "$GZ" -lt 3072 ] || die "o wrangler mede ${GZ} KiB gzip: acima do limite de 3072 KiB do plano Free"
  else
    echo "AVISO: não achei a linha 'gzip:' na saída do wrangler: confira você mesmo (tem de ser < 3072 KiB)."
  fi
fi

# 7/7 (I5 da revisão): a VOLTA do site = o Version ID ATIVO AGORA no Cloudflare (o do 61º). O portão LÊ (só leitura), PARA se não houver exatamente 1 versão a 100% e GRAVA em
# $BKP_RAIZ/versao-site-antes.txt (o volta.sh lê dali). Nunca sobrescreve um Version ID já anotado que seja DIFERENTE do ativo (2ª rodada do portão depois de publicado = o ativo já é o Deploy A).
echo; echo "== 7/7 Version ID ATIVO no Cloudflare (a VOLTA do site; só leitura) =="
le_versao_ativa "$B"
VAI="$BKP_RAIZ/$VERSAO_ANTES_ARQ_NOME"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
echo "Versão ATIVA agora (única, 100%): $VERSAO_ATIVA"
printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$VERSAO_ATIVA" >> "$BKP_RAIZ/versao-site-leituras.log"
if [ -s "$VAI" ]; then
  ANT="$(head -1 "$VAI" | tr -d '[:space:]')"
  if [ "$ANT" = "$VERSAO_ATIVA" ]; then
    echo "OK: já estava anotado em $VAI (o mesmo Version ID)."
  else
    echo "⚠️ ATENÇÃO: $VAI JÁ tem OUTRO Version ID ($ANT) e a versão ativa agora é $VERSAO_ATIVA. NÃO sobrescrevi."
    echo "   Se o site do Deploy A JÁ foi publicado (esta é uma 2ª rodada do portão), o arquivo está certo: $ANT é o 61º. Se o arquivo é de um ensaio/dia antigo, ele está ERRADO — confira ANTES de publicar:"
    echo "   o Version ID do 61º é o que está ativo ANTES de publicar o Deploy A. (As leituras ficam em $BKP_RAIZ/versao-site-leituras.log.)"
  fi
else
  printf '%s\n' "$VERSAO_ATIVA" > "$VAI"; chmod 600 "$VAI"
  echo "GRAVADO em $VAI (o volta.sh lê dali e imprime o comando de volta pronto). Confira com o painel Cloudflare (Workers > sistrama > Deployments) se quiser: tem de ser a versão ATUAL do 61º."
fi
echo
echo "Portão OK$( [ "$DRY_PULADO" = 1 ] && echo " (ensaio: dry-run PULADO)"). NADA foi publicado. O banco está com as $N_MIGS migrations (POS-IDA)."
echo "O Version ID do 61º (a VOLTA do site) está em $VAI: $(head -1 "$VAI" | tr -d '[:space:]')."
echo "Só então publique (só o dono, ou o Claude com a liberação dele; PUBLIQUE LOGO: o banco novo está esperando o site):"
echo "    ( cd \"$B\" && npx wrangler deploy )      <- com os parênteses: seu terminal NÃO fica dentro da cópia, que é apagada no fim"
echo "  (o deploy publica o dist/ que o portão acabou de gerar NESTA pasta; não rode outro build entre o portão e o deploy; se rodar, refaça o portão.)"
echo "Anote também o Version ID NOVO e o tamanho do Worker (KiB)."
echo "Volta (site primeiro; depois o banco, se precisar). Comandos com caminho ABSOLUTO que existem DEPOIS de apagar a cópia de build:"
echo "    SITE:   painel Cloudflare (Workers > sistrama > Deployments)   ou   cd \"$ROOT\" && npx wrangler rollback <Version ID do 61º anotado> --name sistrama"
echo "    BANCO:  cd \"$KIT\" && ./volta.sh        (pede SIM; só depois do site voltado: site NOVO + banco desfeito = RPC/coluna inexistente)"
echo "Depois: Cmd+Shift+R e conferir na tela (roteiro no painel). Quando tudo estiver conferido, LIMPE a cópia de build (tem o .env e o dist):"
echo "    cd \"$ROOT\" && git worktree remove --force \"$B\""
