#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — PORTÃO DO SITE (molde do kit do 71º; build em cópia limpa ~/deploy-build/deploy-posf; NÃO publica).
# Ordem do 1º modo: Passo 0 inteiro (POS-IDA + segurança pós-ida) → PROVA DO NOTIFY pgrst: `rpc/exportar_sla_etapas` existe no cache da API (anon: HTTP 401/403 com código 42501 =
# no cache e sem permissão, o ESPERADO; PGRST202 = a API não recarregou = PARE; 200 = anon executou = falha de SEGURANÇA = PARE) → ambiente → cópia limpa → build → varredura de
# segredo no dist (lista NEGRA do .env + lista BRANCA: só a URL pública e a chave anon) → tamanho do Worker → dry-run → versão ativa = 71º.
# Confere também as 6 fontes do Mural (continua valendo: o 71º já as serve).
# Uso: ./portao-site.sh
#      ./portao-site.sh --no-ar --versao <Version ID novo> [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

NO_AR=0; VERSAO_INFORMADA=""; AUTO_SIM=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-ar) NO_AR=1; shift ;;
    --versao) [ $# -ge 2 ] || die "uso: ./portao-site.sh --no-ar --versao <Version ID novo>"; VERSAO_INFORMADA="$2"; shift 2 ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./portao-site.sh [--no-ar --versao <Version ID novo>]" ;;
  esac
done
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só em modo ensaio"
[ -z "$VERSAO_INFORMADA" ] || [ "$NO_AR" = "1" ] || die "--versao só vale com --no-ar"
[ "$NO_AR" = "0" ] || [ -n "$VERSAO_INFORMADA" ] || die "--no-ar exige --versao <Version ID novo>"

trap 'kit_limpa_segredo_tmp; kit_limpa_pgpass' EXIT
db_init
# O alvo do marcador é fixado AGORA, com a conexão ainda aberta: depois de kit_esquece_conexao o $DB some e um $(alvo_para_marca) dentro de $( ) devolve VAZIO
# (o die de uma substituição não aborta o script) — o marcador sairia sem "alvo" e o --no-ar nunca o aceitaria.
ALVO_MARCA="$(alvo_para_marca)"; [ -n "$ALVO_MARCA" ] || die "não consegui identificar o alvo do banco para os marcadores."
cd "$ROOT"

if [ "$NO_AR" = "1" ]; then
  echo "== PORTÃO --no-ar: o SITE NOVO do pós-F está no ar? =="
  SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo"; }
  SIT="$(resultado "$SAIDA" situacao)"
  [ "$SIT" = "POS-IDA" ] || die "banco em '$SIT' (esperado POS-IDA)."
  EM="$BKP_RAIZ/$EMBED_PROVADO_ARQ_NOME"
  [ -f "$EM" ] && marcador_confere "$EM" "$(modo_atual)" "$ALVO_MARCA" || die "não há prova do NOTIFY pgrst (rpc/exportar_sla_etapas no cache da API) deste banco ($EM): rode o portão do site (1º modo) ANTES de publicar; sem ela o Exportar > SLA por etapa pode dar 'Could not find the function' (PGRST202)."
  le_versao_ativa "$(dir_wrangler)"
  confere_site_novo_no_ar
  LC_ALL=C grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' <<<"$VERSAO_INFORMADA" || die "Version ID inválido: '$VERSAO_INFORMADA'"
  [ "$VERSAO_INFORMADA" != "$VERSAO_71" ] || die "Version ID informado é o do 71º ($VERSAO_71), não o do pós-F."
  [ "$VERSAO_INFORMADA" = "$VERSAO_ATIVA" ] || die "Version ID ativo no Cloudflare ($VERSAO_ATIVA) ≠ informado ($VERSAO_INFORMADA)."
  echo "Versão ATIVA (100%): $VERSAO_ATIVA (71º era $VERSAO_71)."

  echo; echo "== arquivos do site no ar x cópia do portão ($SITE_URL) =="
  ASSETS_DIR="$BUILD_DIR/dist/client/assets"
  [ -d "$ASSETS_DIR" ] || die "não achei $ASSETS_DIR (não apague a cópia de build antes do --no-ar)."
  HTML_TMP="$(mktemp "${TMPDIR:-/tmp}/kite-site.XXXXXX")"
  if [ "$MODO_ENSAIO" = "1" ]; then
    [ -n "${KIT_ENSAIO_SITE_HTML_ARQ:-}" ] && [ -f "$KIT_ENSAIO_SITE_HTML_ARQ" ] || { rm -f "$HTML_TMP"; die "MODO ENSAIO sem KIT_ENSAIO_SITE_HTML_ARQ"; }
    cp "$KIT_ENSAIO_SITE_HTML_ARQ" "$HTML_TMP"
  else
    curl -fsSL --max-time 25 -H 'Cache-Control: no-cache' -o "$HTML_TMP" "$SITE_URL/" || { rm -f "$HTML_TMP"; die "falhou download de $SITE_URL"; }
  fi
  # grep -aEo: trata a resposta como texto (correção 54c73cb8 do 64º)
  SERVIDOS="$(LC_ALL=C grep -aEo '/assets/[A-Za-z0-9._~-]+\.(js|mjs|css)' "$HTML_TMP" | LC_ALL=C sort -u || true)"
  rm -f "$HTML_TMP"
  N_SERV="$(printf '%s\n' "$SERVIDOS" | grep -c . || true)"
  [ "$N_SERV" -ge 1 ] || die "página inicial de $SITE_URL sem arquivos /assets/*.js|css"
  FALTAM=""
  while IFS= read -r a; do
    [ -n "$a" ] || continue
    [ -f "$ASSETS_DIR/${a#/assets/}" ] || FALTAM="$FALTAM
   $a"
  done <<<"$SERVIDOS"
  [ -z "$FALTAM" ] || die "o site no ar entrega arquivo(s) ausentes em $ASSETS_DIR:$FALTAM"
  echo "OK: todos os $N_SERV arquivo(s) /assets/ servidos existem em $ASSETS_DIR."

  if [ "$AUTO_SIM" = "0" ]; then
    ok=""; read -r -p "Site NOVO do pós-F conferido (Cmd+Shift+R)? Digite SITE-NO-AR para gravar o marcador: " ok || ok=""
    [ "$ok" = "SITE-NO-AR" ] || { echo "parado por você."; exit 1; }
  fi
  mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
  M="$BKP_RAIZ/$SITE_NO_AR_ARQ_NOME"
  {
    printf 'data %s\n' "$(date '+%Y-%m-%d %H:%M:%S')"
    printf 'versao_no_ar %s\n' "$VERSAO_ATIVA"
    printf 'versao_71 %s\n' "$VERSAO_71"
    printf 'pins_txt_sha256 %s\n' "$(pins_arquivo_sha256)"
    printf 'assets_conferidos %s\n' "$N_SERV"
    printf 'head %s\n' "$(git -C "$ROOT" rev-parse --short=8 HEAD)"
    printf 'modo %s\n' "$(modo_atual)"
    printf 'alvo %s\n' "$ALVO_MARCA"
  } > "$M"; chmod 600 "$M"
  echo "GRAVADO em $M. Site novo no ar. Agora: conferências do README (Para o dono) e RECARREGAR TODAS as abas abertas (Cmd+Shift+R): quem ficou com a tela antiga aberta precisa recarregar."
  exit 0
fi

echo "== 1/8 banco e git conferidos (Passo 0 inteiro, com a segurança pós-ida) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo"; }
SIT="$(resultado "$SAIDA" situacao)"
[ "$SIT" = "POS-IDA" ] || die "banco em '$SIT' (o site novo só com o banco em POS-IDA: rode ./ida.sh ANTES do site)."
kit_esquece_conexao
REF="$(site_ref)"
echo "OK git/banco: SITE_REF=$REF | situação POS-IDA (posição $POS_BANCO); segurança pós-ida conferida pelo Passo 0."

echo; echo "== 2/8 ambiente (.env do projeto principal) =="
ENV_ORIG="$(env_origem)"
[ -f "$ENV_ORIG" ] || die ".env ausente em $ENV_ORIG"
confere_env_url_exata "$ENV_ORIG"
avisa_perm_segredo "$ENV_ORIG"
confere_env_do_shell
[ -z "${CLOUDFLARE_ENV:-}" ] || die "CLOUDFLARE_ENV exportada no shell: dê unset."
echo ".env conferido: VITE_SUPABASE_URL = produção."

echo; echo "== 3/8 PROVA DO NOTIFY pgrst: rpc/exportar_sla_etapas existe no cache da API? — ANTES de montar o site =="
# O nível "SLA por etapa" do Exportar chama  POST /rest/v1/rpc/exportar_sla_etapas. Sem a recarga do cache do PostgREST (NOTIFY pgrst, 'reload schema' no fim da 999950) a chamada dá
# 404 PGRST202 mesmo com a função criada. A prova usa a chave anon PÚBLICA do .env (a mesma que vai no bundle), que passa por arquivo de configuração do curl e NUNCA é impressa.
# O anon NÃO executa a função (de propósito): função no cache => 401/403 com código 42501 (ESPERADO). O HTTP 200 de um usuário que exporta só se prova no ENSAIO (JWT local contra o
# PostgREST do clone) e pelo dono no site novo: o kit não tem login de usuário real. Em ensaio o alvo é o REST do clone (KIT_ENSAIO_RPC_URL / KIT_ENSAIO_RPC_CHAVE).
if [ "$MODO_ENSAIO" = "1" ]; then
  RPC_BASE="${KIT_ENSAIO_RPC_URL:-}"; RPC_CHAVE="${KIT_ENSAIO_RPC_CHAVE:-}"
  [ -n "$RPC_BASE" ] && [ -n "$RPC_CHAVE" ] || die "MODO ENSAIO sem KIT_ENSAIO_RPC_URL / KIT_ENSAIO_RPC_CHAVE (REST do clone para provar a RPC)."
  case "$RPC_BASE" in http://127.0.0.1:*|http://localhost:*) ;; *) die "em ensaio a prova da RPC só pode apontar para o REST local (recebi '$RPC_BASE')." ;; esac
else
  RPC_BASE="$PROD_URL"; RPC_CHAVE="$(valor_do_env "$ENV_ORIG" VITE_SUPABASE_PUBLISHABLE_KEY)"
  [ -n "$RPC_CHAVE" ] || die "o .env não tem VITE_SUPABASE_PUBLISHABLE_KEY: sem a chave anon pública não há como provar a RPC."
fi
prova_rpc_http "$RPC_BASE" "$RPC_CHAVE" || die "a prova da RPC falhou (NÃO publique o site): se for PGRST202, rode  NOTIFY pgrst, 'reload schema'  no banco (decisão do coordenador) e repita este portão."
unset RPC_CHAVE
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
printf 'rpc provada em %s\nmodo %s\nalvo %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$(modo_atual)" "$ALVO_MARCA" > "$BKP_RAIZ/$EMBED_PROVADO_ARQ_NOME"; chmod 600 "$BKP_RAIZ/$EMBED_PROVADO_ARQ_NOME"
echo "OK: rpc/exportar_sla_etapas está no cache da API (anon recusado por permissão, como deve)."

echo; echo "== 4/8 cópia limpa no SITE_REF ($REF) em $BUILD_DIR =="
prepara_copia_de_build
B="$BUILD_DIR_REAL"
NPMLOG="$(mktemp "${TMPDIR:-/tmp}/kite-npmci.XXXXXX")"
if ! ( cd "$B" && npm ci --no-audit --no-fund ) > "$NPMLOG" 2>&1; then
  tail -n 25 "$NPMLOG" | cut -c1-220; rm -f "$NPMLOG"
  die "npm ci falhou na cópia de build"
fi
tail -n 3 "$NPMLOG" | cut -c1-200; rm -f "$NPMLOG"
cp "$ENV_ORIG" "$B/.env" && chmod 600 "$B/.env"
confere_env_url_exata "$B/.env"
confere_env_extras "$B"

echo; echo "== 5/8 build limpo na cópia + varredura de segredo no dist =="
[ ! -e "$B/dist" ] || die "dist/ já existe na cópia recém-criada"
( cd "$B" && npm run build )
sujos_pos="$(git -C "$B" status --porcelain -- "${SITE_PATHSPEC[@]}")"
[ -z "$sujos_pos" ] || die "build alterou arquivos versionados na cópia: $sujos_pos"
find "$B/dist" -name '.dev.vars' -print -delete | sed 's/^/apagado: /'
WNAME="$(node -e 'console.log(require(process.argv[1]).name || "")' "$B/dist/server/wrangler.json" 2>/dev/null || true)"
[ "$WNAME" = "sistrama" ] || die "Worker name='${WNAME:-?}' ≠ sistrama"
PROVA_PROD="$(grep -l "$PROD_REF" "$B"/dist/client/assets/*.js 2>/dev/null || true)"
[ -n "$PROVA_PROD" ] || die "bundle do cliente não leva $PROD_REF"
confere_dist_so_producao "$B/dist/client"
confere_dist_so_producao "$B/dist/server"
confere_dist_sem_local "$B/dist/client"
confere_dist_sem_segredos "$B/.env" "$B/dist"
confere_dist_so_publico "$B/.env" "$B/dist"
confere_fontes_mural "$B/dist" "$B/public/fonts/mural"

echo; echo "== 6/8 tamanho do Worker =="
KIB=$(( $(cd "$B/dist/server" && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c) / 1024 ))
echo "Worker (gzip estimado): ${KIB} KiB [limite $LIMITE_WORKER_KIB / 3072]"
[ "$KIB" -lt "$LIMITE_WORKER_KIB" ] || die "Worker acima de $LIMITE_WORKER_KIB KiB"
[ -z "$(find "$B/dist/server" -iname '*pdf.worker*' 2>/dev/null)" ] || die "pdf.worker vazou no bundle do servidor"

if [ "$MODO_ENSAIO" = "1" ] && [ -n "${KIT_ENSAIO_PULA_DRYRUN:-}" ]; then
  echo; echo "== 7/8 wrangler deploy --dry-run: PULADO (KIT_ENSAIO_PULA_DRYRUN) =="
else
  echo; echo "== 7/8 wrangler deploy --dry-run =="
  DRY="$(cd "$B" && npx wrangler deploy --dry-run 2>&1)" || { printf '%s\n' "$DRY"; die "wrangler deploy --dry-run falhou"; }
  printf '%s\n' "$DRY" | { grep -v '^[│├┌└]' || true; }
  if grep -q '\.dev\.vars' <<<"$DRY"; then die "dry-run citou .dev.vars"; fi
  GZ="$(sed -n -E 's/.*gzip: ([0-9]+)(\.[0-9]+)? KiB.*/\1/p' <<<"$DRY" | head -1)"
  [ -z "$GZ" ] || [ "$GZ" -lt 3072 ] || die "wrangler gzip ${GZ} KiB >= 3072"
fi

echo; echo "== 8/8 Version ID ATIVO no Cloudflare (tem de ser o 71º: $VERSAO_71) =="
le_versao_ativa "$B"
confere_versao_71
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
printf '%s\n' "$VERSAO_ATIVA" > "$BKP_RAIZ/$VERSAO_ANTES_ARQ_NOME"; chmod 600 "$BKP_RAIZ/$VERSAO_ANTES_ARQ_NOME"
echo "PORTÃO OK! Versão ativa = 71º ($VERSAO_ATIVA). Cópia pronta em: $B"
echo "Para publicar (com liberação do dono):  ( cd \"$B\" && npx wrangler deploy )"
echo "Depois de publicar e conferir:          ./portao-site.sh --no-ar --versao <Version ID novo>"
