#!/usr/bin/env bash
# DEPLOY 64 (Loss geral + Lacrado + Corvo) — PORTÃO DO SITE (roda DEPOIS da ida do banco, ANTES do wrangler deploy). Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTE deploy). NÃO publica.
# O BUILD NÃO É FEITO NESTA WORKTREE: a prévia 5190 fica no ar o tempo todo (vigia src/ e o src/routeTree.gen.ts, que o build regera). O portão faz uma CÓPIA LIMPA do código no SITE_REF pinado
# (git worktree add --detach, pasta fixa fora do repositório: ~/deploy-build/deploy-64), roda `npm ci` NA CÓPIA, copia para lá o .env do projeto principal (chmod 600) e builda/mede/simula o deploy DE LÁ.
# `npm ci` é OBRIGATÓRIO (não há clone do node_modules desta worktree) e PRECISA DE REDE (o xlsx vem de cdn.sheetjs.com): se o CDN não responder, o portão PARA com "tente de novo mais tarde".
# 1) banco E git conferidos (Passo 0 inteiro): as 12 migrations da ida DEPOIS e a 450000 ainda ANTES (situação POS-IDA; a 450000 SÓ roda depois do site) e a base do 63º inteira DEPOIS; branch / ÁRVORE INTEIRA limpa
#    (menos savepoints/, docs/, .superpowers/) / código = o revisado (pins.txt: SITE_REF + lista EXPECT) / o 63º ($BASE63) contido / md5 dos $N_FILES SQL = pins.txt / NADA em supabase/ além do deste deploy (supabase/ vs o 63º);
# 2) ambiente: o .env do projeto principal tem como valor EFETIVO (última atribuição) de VITE_SUPABASE_URL EXATAMENTE a URL de produção; sem VITE_SUPABASE_*/SUPABASE_URL/CLOUDFLARE_ENV no terminal;
# 3) cópia limpa no SITE_REF + `npm ci` na cópia + só DEPOIS o .env (os scripts de instalação das dependências rodam sem o .env de produção por perto);
# 4) build limpo NA CÓPIA (a árvore da cópia continua idêntica ao commit revisado depois do build; dist/server/wrangler.json é o Worker de produção "sistrama"; o bundle do cliente leva o host
#    de produção — PROVA: `grep -rl ruinwcuabilumcspeyjk dist/client/assets/*.js` — e NENHUM outro https://<ref>.supabase.co, cliente e servidor, nem banco local); o .dev.vars que o build grava
#    (cópia do .env, com segredos) é APAGADO de dist/ e nenhum arquivo de dist/ pode conter o valor de uma variável secreta do .env (só os NOMES são mostrados);
# 5) mede o Worker (limite do plano Free = 3072 KiB gzip; margem: para em $LIMITE_WORKER_KIB; o Deploy A mediu ~2420 KiB);
# 6) wrangler deploy --dry-run NA CÓPIA (NÃO publica);
# 7) Version ID ATIVO no Cloudflare TEM de ser o do 63º (VERSAO_63: a VOLTA do site); outro = PARE. Só publique se tudo passar.
# Uso: ./portao-site.sh                 (antes de publicar)
#      ./portao-site.sh --no-ar --versao <Version ID novo>   (DEPOIS de publicar: confere que o site NOVO está no ar — 1 versão a 100%, IGUAL ao ID que você informou (o que o wrangler imprimiu no deploy) e DIFERENTE da do 63º — e que os
#                                       arquivos que o site no ar entrega (/assets/*.js, *.css da página inicial) são TODOS da cópia do portão (dist/client/assets: o que foi buildado e publicado daqui); e GRAVA o marcador site-no-ar-conferido.txt
#                                       que o ./liga.sh exige; NÃO builda nem publica nada. --versao é OBRIGATÓRIO. NÃO apague a cópia de build antes do ./liga.sh (ela é a prova dos arquivos).)
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
NO_AR=0; VERSAO_INFORMADA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-ar) NO_AR=1; shift ;;
    --versao) [ $# -ge 2 ] || die "uso: ./portao-site.sh --no-ar --versao <Version ID novo>"; VERSAO_INFORMADA="$2"; shift 2 ;;
    *) die "uso: ./portao-site.sh [--no-ar --versao <Version ID novo>]   (sem argumentos: o npm ci é sempre feito na cópia)" ;;
  esac
done
[ -z "$VERSAO_INFORMADA" ] || [ "$NO_AR" = "1" ] || die "--versao só vale com --no-ar"
[ "$NO_AR" = "0" ] || [ -n "$VERSAO_INFORMADA" ] || die "--no-ar exige --versao <Version ID novo>: o ID que o 'npx wrangler deploy' imprimiu (linha 'Deployed ... Current Version ID: ...'). Sem ele o portão não sabe QUAL versão você publicou e a 450000 poderia ligar com o site errado. Nada foi gravado."
trap 'kit_limpa_segredo_tmp; kit_limpa_pgpass' EXIT   # apaga o arquivo temporário da conferência de segredos ao sair (por qualquer caminho)
db_init
cd "$ROOT"

if [ "$NO_AR" = "1" ]; then
  echo "== PORTÃO --no-ar: o SITE NOVO está no ar? (só leitura; não builda, não publica) =="
  SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 não está limpo: não grave o marcador do site no ar"; }
  grep -E '^(OK git|     md5|     migrations|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" || true
  SIT="$(resultado "$SAIDA" situacao)"
  case "$SIT" in
    POS-IDA|LIGADA) ;;
    *) die "o banco está em '$SIT': para conferir o site no ar a ida tem de estar toda aplicada (POS-IDA; ou LIGADA se a 450000 já rodou). Nada foi gravado." ;;
  esac
  le_versao_ativa "$(dir_wrangler)"
  confere_site_novo_no_ar
  printf '%s' "$VERSAO_INFORMADA" | LC_ALL=C grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' || die "o Version ID informado não tem o formato de UUID: '$VERSAO_INFORMADA'"
  [ "$VERSAO_INFORMADA" != "$VERSAO_63" ] || die "o Version ID informado ($VERSAO_INFORMADA) é o do 63º (a VOLTA do site), não o do site novo: use o ID que o wrangler imprimiu no deploy do 64º. Nada foi gravado."
  [ "$VERSAO_INFORMADA" = "$VERSAO_ATIVA" ] || die "o Version ID ATIVO no Cloudflare ($VERSAO_ATIVA) NÃO é o que você informou ($VERSAO_INFORMADA): o site que está no ar não é o deste deploy (ou o deploy ainda está propagando: espere ~1 min e rode de novo). Nada foi gravado."
  echo "Versão ATIVA agora (única, 100%): $VERSAO_ATIVA = a que você informou   (o 63º, a volta do site, era $VERSAO_63)."

  # I3 — os ARQUIVOS que o site no ar entrega têm de ser os da cópia do portão. O ID da versão prova QUAL versão está ativa, mas não que ELA é o build que este portão fez: baixa a página inicial do site, tira os /assets/*.js|css
  # que ela cita (nomes com hash do conteúdo) e exige que TODOS existam em $BUILD_DIR/dist/client/assets (o que foi buildado e publicado daqui). Versão velha (o 63º) ou outro build citam arquivos que a cópia NÃO tem.
  echo; echo "== arquivos do site no ar x cópia do portão ($SITE_URL) =="
  ASSETS_DIR="$BUILD_DIR/dist/client/assets"
  [ -d "$ASSETS_DIR" ] || die "não achei $ASSETS_DIR (a cópia de build do portão, com o dist/ que foi publicado). Sem ela não há como provar que o site no ar é este build. NÃO apague a cópia antes do ./liga.sh. Nada foi gravado. Se ela já foi apagada, avise o controlador."
  HTML_TMP="$(mktemp "${TMPDIR:-/tmp}/kit64-site.XXXXXX")"
  if [ "$MODO_ENSAIO" = "1" ]; then
    [ -n "${KIT_ENSAIO_SITE_HTML_ARQ:-}" ] || { rm -f "$HTML_TMP"; die "MODO ENSAIO sem KIT_ENSAIO_SITE_HTML_ARQ: o ensaio não baixa o site de verdade; aponte o gancho para um arquivo com o HTML SIMULADO da página inicial."; }
    [ -f "$KIT_ENSAIO_SITE_HTML_ARQ" ] || { rm -f "$HTML_TMP"; die "KIT_ENSAIO_SITE_HTML_ARQ não existe: $KIT_ENSAIO_SITE_HTML_ARQ"; }
    cp "$KIT_ENSAIO_SITE_HTML_ARQ" "$HTML_TMP"
  else
    curl -fsSL --max-time 25 -H 'Cache-Control: no-cache' -o "$HTML_TMP" "$SITE_URL/" \
      || { rm -f "$HTML_TMP"; die "não consegui baixar a página inicial de $SITE_URL (rede? o endereço do site mudou? SITE_URL no lib-kit.sh): sem ela não confiro os arquivos do site no ar. Nada foi gravado. Tente de novo em instantes; se persistir, avise o controlador."; }
  fi
  SERVIDOS="$(LC_ALL=C grep -aEo '/assets/[A-Za-z0-9._~-]+\.(js|mjs|css)' "$HTML_TMP" | LC_ALL=C sort -u || true)"
  rm -f "$HTML_TMP"
  N_SERV="$(printf '%s\n' "$SERVIDOS" | grep -c . || true)"
  [ "$N_SERV" -ge 1 ] || die "a página inicial de $SITE_URL não cita nenhum arquivo /assets/*.js|css (página de erro, de manutenção ou do Cloudflare?): não consigo conferir o site no ar. Nada foi gravado."
  FALTAM=""
  while IFS= read -r a; do
    [ -n "$a" ] || continue
    [ -f "$ASSETS_DIR/${a#/assets/}" ] || FALTAM="$FALTAM
   $a"
  done <<<"$SERVIDOS"
  [ -z "$FALTAM" ] || die "o site no ar entrega arquivo(s) que a cópia do portão NÃO tem (então o que está no ar NÃO é o build deste portão — versão antiga em cache, outro build ou outro deploy):$FALTAM
Nada foi gravado. Espere ~1 min (propagação) e rode de novo; se persistir, NÃO ligue a 450000 e avise o controlador."
  echo "OK: os $N_SERV arquivo(s) /assets/ que a página inicial cita existem TODOS em $ASSETS_DIR (o site no ar É o build do portão)."
  ok=""; read -r -p "O site NOVO está no ar e você recarregou (Cmd+Shift+R) e a tela abriu normal? Digite SITE-NO-AR para gravar o marcador (qualquer outra coisa PARA): " ok || ok=""
  [ "$ok" = "SITE-NO-AR" ] || { echo "parado por você. Nada foi gravado."; exit 1; }
  mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
  M="$BKP_RAIZ/$SITE_NO_AR_ARQ_NOME"
  { printf 'data %s\n' "$(date '+%Y-%m-%d %H:%M:%S')"; printf 'versao_no_ar %s\n' "$VERSAO_ATIVA"; printf 'versao_63 %s\n' "$VERSAO_63"; printf 'pins_txt_md5 %s\n' "$(pins_arquivo_md5)"; printf 'assets_conferidos %s\n' "$N_SERV"; printf 'head %s\n' "$(git -C "$ROOT" rev-parse --short=8 HEAD)"; printf 'modo %s\n' "$(modo_atual)"; printf 'alvo %s\n' "$(alvo_para_marca)"; } > "$M"; chmod 600 "$M"
  echo "GRAVADO em $M. Agora, SÓ AGORA, a 450000:  ./liga.sh"
  exit 0
fi

echo "== 1/7 banco e git conferidos (Passo 0 inteiro) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 não está limpo: não publique o site"; }
grep -E '^(OK git|     md5|     migrations|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" || true
case "$(resultado "$SAIDA" situacao)" in
  POS-IDA) ;;
  LIGADA) die "a 450000 JÁ foi aplicada (situação LIGADA) e o site novo ainda não foi publicado por este portão: a 450000 só roda DEPOIS do site. Desfaça-a primeiro (./volta.sh: a 450000_down vem antes de tudo) ou, se o site novo JÁ está no ar, use ./portao-site.sh --no-ar." ;;
  *) die "o banco ainda NÃO está com as migrations da ida aplicadas (situação '$(resultado "$SAIDA" situacao)'): rode ./ida.sh ANTES do site (banco antes do site)" ;;
esac
# M7: daqui em diante só roda código de TERCEIROS (npm ci/build): ele não precisa — e não deve herdar — nada do banco (PG*, PGPASSFILE). O Passo 0 acima já leu o que tinha de ler.
kit_esquece_conexao
REF="$(site_ref)"; NEXP="$(grep -c '^EXPECT ' "$PINS_TXT")"
echo "HEAD: $(git rev-parse --short HEAD) (código revisado: $REF) | o 63º ($BASE63) contido | lista EXPECT = diff ($NEXP arquivos; ${SITE_PATHSPEC_TXT}) | supabase/ = só $N_MIGS migrations da ida + $N_LIGA da liga + os inversos + a consulta | md5 dos $N_FILES SQL = pins.txt | banco: base do 63º $(resultado "$SAIDA" base_depois)/$(resultado "$SAIDA" base_total) + ida $N_MIGS/$N_MIGS DEPOIS (a 450000 ANTES, de propósito)"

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
NPMLOG="$(mktemp "${TMPDIR:-/tmp}/kit64-npmci.XXXXXX")"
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
echo "Worker (gzip, estimativa pelo script): ${KIB} KiB   [limite do plano Free 3072; o portão PARA em ${LIMITE_WORKER_KIB}; o Deploy A mediu ~2420]"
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

# 7/7: a VOLTA do site = o Version ID do 63º (VERSAO_63, informado pelo coordenador). O portão LÊ o ID ATIVO (só leitura), PARA se não houver exatamente 1 versão a 100% e PARA se o ativo NÃO for o VERSAO_63
# (alguém publicou outra coisa depois do Deploy A2, ou o 64º já foi publicado). Grava o ID em $BKP_RAIZ/versao-site-antes.txt (o volta.sh confere com VERSAO_63).
echo; echo "== 7/7 Version ID ATIVO no Cloudflare (a VOLTA do site; só leitura) =="
le_versao_ativa "$B"
confere_versao_63
VAI="$BKP_RAIZ/$VERSAO_ANTES_ARQ_NOME"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
echo "Versão ATIVA agora (única, 100%): $VERSAO_ATIVA = o 63º (VERSAO_63 do kit)."
printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$VERSAO_ATIVA" >> "$BKP_RAIZ/versao-site-leituras.log"
printf '%s\n' "$VERSAO_ATIVA" > "$VAI"; chmod 600 "$VAI"
echo "GRAVADO em $VAI (o volta.sh confere com o VERSAO_63 e imprime o comando de volta pronto)."
echo
echo "Portão OK$( [ "$DRY_PULADO" = 1 ] && echo " (ensaio: dry-run PULADO)"). NADA foi publicado. O banco está com a ida do 64º (POS-IDA) sobre o 63º; a 450000 AINDA NÃO (ela vem depois do site)."
echo "O Version ID do 63º (a VOLTA do site) é $VERSAO_63 (anotado em $VAI)."
echo "Só então publique (só o dono, ou o Claude com a liberação dele; PUBLIQUE LOGO: o banco novo está esperando o site):"
echo "    ( cd \"$B\" && npx wrangler deploy )      <- com os parênteses: seu terminal NÃO fica dentro da cópia, que é apagada no fim"
echo "  (o deploy publica o dist/ que o portão acabou de gerar NESTA pasta; não rode outro build entre o portão e o deploy; se rodar, refaça o portão.)"
echo "Anote também o Version ID NOVO e o tamanho do Worker (KiB)."
echo "DEPOIS do deploy: recarregue (Cmd+Shift+R), confira a tela e rode   ./portao-site.sh --no-ar --versao <Version ID novo>   (grava o marcador do site no ar). SÓ ENTÃO ./liga.sh (a 450000)."
echo "Volta (a ORDEM é fixa; o ./volta.sh a conduz e se recusa a pular passo):  450000_down (se a 450000 rodou) -> SITE velho -> as outras _down."
echo "    SITE:   painel Cloudflare (Workers > sistrama > Deployments)   ou   cd \"$ROOT\" && npx wrangler rollback $VERSAO_63 --name sistrama"
echo "    BANCO:  cd \"$KIT\" && ./volta.sh        (conduz a volta inteira, sem pausa; pede o que precisa)"
echo "Depois: Cmd+Shift+R e conferir na tela (roteiro no painel). NÃO apague a cópia de build antes do ./portao-site.sh --no-ar e do ./liga.sh (ela é a prova de que o site no ar é este build). Só quando tudo estiver conferido, LIMPE a cópia (tem o .env e o dist):"
echo "    cd \"$ROOT\" && git worktree remove --force \"$B\""
