#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º). Molde: kit do Deploy do Mural (68º, `savepoints/deploy-mural/kit/`), que veio do Deploy D / C / B.
# Funções comuns do kit. NÃO roda sozinho: os outros scripts fazem `. "$(dirname "$0")/lib-kit.sh"`.
# bash 3.2 do macOS: sem declare -A, sem mapfile, sem ${x,,}, sem echo|grep sob pipefail. Tudo com umask 077.
# ORDEM ÚNICA (1 migration, banco ANTES do site): 992000 → SITE.
# VOLTA (LIFO): SITE (volta para o 68º, abaixo) → 992000_down. A 992000 NÃO apaga nem muda dado nenhum e não tem `_down_drop`: a volta devolve os 14 wrappers ao texto do 68º e as 6 policies de leitura ao `USING (tenant_id = get_user_tenant_id())`.
# ⚠️ O par "site velho + banco novo" TEM efeito visível (diferente do 68º): com o banco novo, quem não administra a loja vê o Mural vazio e recebe "sem permissão" ao mexer, até o site novo entrar (ou o banco voltar).
umask 077

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
MIG="$ROOT/supabase/migrations"
ROLL="$ROOT/supabase/rollback"
PINS_TXT="$KIT/pins.txt"
PASSO0_SQL="$KIT/passo0.sql"

BRANCH_ESPERADA="mural/integra"

# ── O DEPLOY QUE ESTÁ NO AR (pré-requisito da permissão própria do Mural) ──────────────────────────────────────────
# Lido do handoff.md (23/dez/2026 16h53 local: "MURAL NO AR (68º deploy) — 23/dez 16h40 local, Version ID
# 928026a4-e63a-4204-b942-90d0337caee0") e de docs/regras/deploys-e-volta.md ("NO AR desde 23/dez/2026, 68º, Version ID 928026a4;
# volta = 67º 4364e4c4"); o UUID inteiro também está no marcador que o portão do 68º gravou (`site-no-ar-conferido.txt`:
# versao_no_ar 928026a4-e63a-4204-b942-90d0337caee0, head d7a84e9b). BASE68 = 37f42155 = o `SITE_REF` do `pins.txt` do 68º (o commit que o
# portão do 68º montou e publicou). Conferido em 23/dez: `git diff 37f42155 7619d737` fora de savepoints/docs/.superpowers é VAZIO (7619d737 =
# o commit do handoff que marcou o 68º "NO AR"), e `git diff --name-status 37f42155 HEAD -- supabase` traz só a 992000 e o `_down` dela.
# ⚠️ ANTES DE RODAR DE VERDADE: reler o handoff.md. Se NÃO for mais o 68º que está no ar (outro deploy entrou antes deste), trocar SÓ estas
# 2 linhas (e os md5 da parte "deploy anterior" do passo0.sql), rodar ./repin.sh e reensaiar.
BASE68="37f42155"                                       # commit do site publicado no 68º Deploy (SITE_REF do kit do 68º)
VERSAO_68="928026a4-e63a-4204-b942-90d0337caee0"        # Version ID do 68º no Cloudflare = a VOLTA do site
SITE_URL="https://sistrama.sung-lee.workers.dev"
VERSAO_ANTES_ARQ_NOME="versao-site-antes.txt"
SITE_NO_AR_ARQ_NOME="site-no-ar-conferido.txt"

SITE_EXCLUI=( ':(exclude)savepoints' ':(exclude)docs' ':(exclude).superpowers' )
SITE_PATHSPEC=( . "${SITE_EXCLUI[@]}" )
SITE_PATHSPEC_LOCAL=( "${SITE_PATHSPEC[@]}" ':(exclude)src/routeTree.gen.ts' )
SITE_PATHSPEC_TXT="a árvore inteira, menos savepoints/, docs/ e .superpowers/"

PROD_REF="ruinwcuabilumcspeyjk"
PROD_URL="https://${PROD_REF}.supabase.co"

# ── TLS COM A PRODUÇÃO (2ª decisão do coordenador, revisão de segurança da Task 19) ───────────────────────────────
# Fora do ensaio o kit só conecta com `verify-full` (criptografa E confere o certificado e o nome do servidor) contra o
# certificado da Supabase FIXADO em $HOME/.sistrama/supabase-ca.crt (o dono baixa no painel; o kit nunca baixa nada).
# `require` só criptografa e NÃO confere quem está do outro lado: recusado. Se o host do pooler não casar com o certificado,
# o dono roda com KIT_SSL=verify-ca (continua conferindo o MESMO certificado). A URL do banco NUNCA rebaixa o modo.
# No ensaio (cópia local, 127.0.0.1:54422) nada disto vale.
# PGREQUIREAUTH=scram-sha-256 NÃO é usado: só o libpq 16+ entende e o psql do host é o 15.18 (o do container é o 17.6): o
# host ignoraria a variável e passaria a falsa impressão de proteção.
KIT_CA_ARQ="$HOME/.sistrama/supabase-ca.crt"
KIT_SSL_EFETIVO=""
kit_ssl_efetivo() {
  case "${KIT_SSL:-}" in
    ""|verify-full) KIT_SSL_EFETIVO="verify-full" ;;
    verify-ca)      KIT_SSL_EFETIVO="verify-ca" ;;
    *) die "KIT_SSL='${KIT_SSL}' não vale: o padrão é verify-full e a ÚNICA alternativa aceita é KIT_SSL=verify-ca (mesmo certificado fixado). require, prefer, allow e disable são recusados. NADA foi feito." ;;
  esac
}
kit_confere_ca() {
  local perm g o
  if [ ! -f "$KIT_CA_ARQ" ] || [ ! -r "$KIT_CA_ARQ" ] || [ ! -s "$KIT_CA_ARQ" ]; then
    die "falta o certificado da Supabase (arquivo ausente, ilegível ou vazio): $KIT_CA_ARQ
     O dono baixa no painel da Supabase → Database → SSL Configuration → \"Download certificate\" e salva exatamente nesse caminho (permissão 600).
     O kit não baixa nada sozinho. NADA foi feito: nenhuma conexão com o banco foi aberta."
  fi
  LC_ALL=C grep -aq 'BEGIN CERTIFICATE' "$KIT_CA_ARQ" || die "$KIT_CA_ARQ não parece um certificado (falta 'BEGIN CERTIFICATE'): baixe de novo no painel da Supabase → Database → SSL Configuration → \"Download certificate\". NADA foi feito."
  perm=$(stat -f '%Lp' "$KIT_CA_ARQ" 2>/dev/null || stat -c '%a' "$KIT_CA_ARQ" 2>/dev/null || echo "?")
  case "$perm" in
    ???) g="${perm:1:1}"; o="${perm:2:1}"; case "$g$o" in *[2367]*) die "$KIT_CA_ARQ está gravável por outras contas (permissão $perm): rode chmod 600 '$KIT_CA_ARQ'. NADA foi feito." ;; esac ;;
    ??|?) ;;
    *) ;;
  esac
  # Dono e pasta (M5 da revisão): quem puder gravar na pasta ~/.sistrama (ou for dono do certificado) troca o certificado e o
  # verify-full passaria contra um servidor falso. Segue links (-L): vale o dono/permissão do que está de fato no disco.
  local dir meu uid_arq uid_dir perm_dir
  dir="$(dirname "$KIT_CA_ARQ")"; meu="$(id -u)"
  uid_arq=$(stat -L -f '%u' "$KIT_CA_ARQ" 2>/dev/null || stat -L -c '%u' "$KIT_CA_ARQ" 2>/dev/null || echo "?")
  uid_dir=$(stat -L -f '%u' "$dir" 2>/dev/null || stat -L -c '%u' "$dir" 2>/dev/null || echo "?")
  perm_dir=$(stat -L -f '%Lp' "$dir" 2>/dev/null || stat -L -c '%a' "$dir" 2>/dev/null || echo "?")
  [ "$uid_arq" = "$meu" ] || die "o certificado $KIT_CA_ARQ não é da sua conta (dono uid $uid_arq; a sua é $meu): baixe de novo no painel da Supabase e salve com a sua conta. NADA foi feito."
  [ "$uid_dir" = "$meu" ] || die "a pasta $dir não é da sua conta (dono uid $uid_dir; a sua é $meu): outra conta poderia trocar o certificado. Crie a pasta com a sua conta. NADA foi feito."
  case "$perm_dir" in
    *00) ;;
    *) die "a pasta $dir está com permissão $perm_dir (grupo/outros não podem ter nenhuma): rode  chmod 700 '$dir'  e rode de novo. NADA foi feito." ;;
  esac
}

# Ordem única do Deploy da permissão do Mural (1 migration; sem chave pós-site, sem backfill e sem `_down_drop`). O ESTADO dela (ANTES | DEPOIS | INESPERADO)
# vem do passo0.sql pelo md5 dos 14 wrappers `mural_*` e pelo `qual` das 6 policies de leitura (misto = INESPERADO).
CHAVES_IDA="992000"
CHAVES_LIFO="992000"
CHAVES_COM_DROP=""   # a 992000 não tem `_down_drop` (nenhum dado novo; o `_down` dela não apaga nada)
ORDEM_DEPLOY="$CHAVES_IDA"

N_MIGS=$(set -- $CHAVES_IDA; echo $#)
N_TODAS="$N_MIGS"

die() { echo "PARE: $*" >&2; exit 1; }

nome_mig() {
  case "$1" in
    992000) echo "20261231992000_mural_permissao_propria" ;;
    *) die "chave de migration desconhecida: $1" ;;
  esac
}

arqs_sql() {
  local k n
  for k in $CHAVES_IDA; do n="$(nome_mig "$k")"; printf '%s\n' "supabase/migrations/$n.sql"; done
  for k in $CHAVES_IDA; do n="$(nome_mig "$k")"; printf '%s\n' "supabase/rollback/${n}_down.sql"; done
  for k in $CHAVES_COM_DROP; do n="$(nome_mig "$k")"; printf '%s\n' "supabase/rollback/${n}_down_drop.sql"; done
}
arqs_pinados() {
  arqs_sql
  printf '%s\n' "savepoints/deploy-mural-perm/kit/passo0.sql"
}
N_FILES=$(arqs_pinados | wc -l | tr -d ' ')

# Validação estrutural das listas de chaves (6 dígitos, sem repetição)
for _k in $ORDEM_DEPLOY; do
  case "$_k" in [0-9][0-9][0-9][0-9][0-9][0-9]) ;; *) die "lib-kit.sh: chave inválida '$_k'" ;; esac
done
[ "$(printf '%s\n' $ORDEM_DEPLOY | LC_ALL=C sort | uniq -d | wc -l | tr -d ' ')" = "0" ] || die "lib-kit.sh: chave repetida em ORDEM_DEPLOY"

KIT_ENSAIO_GANCHOS="KIT_ENSAIO_BUILD_DIR KIT_ENSAIO_DB_DOCKER KIT_ENSAIO_DBURL_FILE KIT_ENSAIO_BKP_RAIZ KIT_ENSAIO_ENV_ORIGEM KIT_ENSAIO_PULA_DRYRUN KIT_ENSAIO_SEM_ESPERA KIT_ENSAIO_VERSAO_ATIVA_ARQ KIT_ENSAIO_SITE_HTML_ARQ"

BKP_RAIZ="${KIT_ENSAIO_BKP_RAIZ:-$HOME/backup-deploy-mural-perm}"
BUILD_DIR_FIXO="$HOME/deploy-build/deploy-mural-perm"
BUILD_DIR="${KIT_ENSAIO_BUILD_DIR:-$BUILD_DIR_FIXO}"
MARCA_BUILD="kit-deploy-mural-perm-marca"
LIMITE_WORKER_KIB=2950
TENTATIVAS_TRAVA=3
ESPERA_TRAVA_S=6

MODO_ENSAIO=0
LOCAL_COPIA_DB=""

checa_modo_ensaio() {
  local g setados=""
  for g in $KIT_ENSAIO_GANCHOS; do [ -z "${!g:-}" ] || setados="$setados $g"; done
  if [ "${KIT_ENSAIO:-}" = "1" ]; then
    MODO_ENSAIO=1
    if [ -z "${KIT_ENSAIO_AVISO_FEITO:-}" ]; then
      echo "################################################################################################"
      echo "##  MODO ENSAIO — NÃO É PRODUÇÃO.  (KIT_ENSAIO=1; ganchos:${setados:- nenhum})"
      echo "##  Se você é o DONO fazendo o deploy de verdade: PARE, abra um terminal NOVO e rode sem KIT_ENSAIO."
      echo "################################################################################################"
      export KIT_ENSAIO_AVISO_FEITO=1
    fi
  else
    [ -z "$setados" ] || die "gancho(s) de ENSAIO definido(s) sem KIT_ENSAIO=1 ($setados): abra um terminal novo e refaça."
    local antigos="" a env_nomes
    env_nomes="$(compgen -e)"
    for a in DBURL_FILE BUILD_DIR DB_DOCKER BKP_RAIZ ENV_ORIGEM; do
      if LC_ALL=C grep -qx "$a" <<<"$env_nomes"; then antigos="$antigos $a"; fi
    done
    [ -z "$antigos" ] || die "variável(is) antiga(s) no ambiente ($antigos): use KIT_ENSAIO=1 + KIT_ENSAIO_* ou dê unset."
  fi
}
checa_modo_ensaio

# Atalho `--local-copia <nome_do_banco>`: configura ensaio contra 127.0.0.1:54422/<db> sem tocar em produção.
ativa_local_copia() {
  local db="$1" f
  [ -n "$db" ] || die "--local-copia exige o nome do banco local (ex.: --local-copia ensaiomuralperm)"
  # Só banco DESCARTÁVEL de ensaio: o nome tem de começar por "ensaio". Nunca `postgres` (a prévia 5190 e os testes
  # dos outros agentes moram nele), nem template0/template1/_supabase.
  LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$db" || die "--local-copia: o banco de ensaio tem de se chamar ensaio<algo> (recebi '$db'); NUNCA o banco da prévia (postgres)."
  LOCAL_COPIA_DB="$db"
  MODO_ENSAIO=1
  export KIT_ENSAIO=1
  f="$(umask 077; mktemp "${TMPDIR:-/tmp}/kitm-local-url.XXXXXX")"
  chmod 600 "$f"
  printf 'postgresql://postgres:postgres@127.0.0.1:54422/%s\n' "$db" > "$f"
  KIT_TEMPS="${KIT_TEMPS:-}
$f"
  export KIT_ENSAIO_DBURL_FILE="$f"
  export KIT_ENSAIO_DB_DOCKER="postgresql://postgres:postgres@127.0.0.1:5432/$db"
  [ -n "${KIT_ENSAIO_BKP_RAIZ:-}" ] || export KIT_ENSAIO_BKP_RAIZ="${TMPDIR:-/tmp}/backup-deploy-mural-perm-local-$db"
  [ -n "${KIT_ENSAIO_BUILD_DIR:-}" ] || export KIT_ENSAIO_BUILD_DIR="${TMPDIR:-/tmp}/build-deploy-mural-perm-local-$db"
  BKP_RAIZ="$KIT_ENSAIO_BKP_RAIZ"
  BUILD_DIR="$KIT_ENSAIO_BUILD_DIR"
  export KIT_ENSAIO_SEM_ESPERA=1
}

exige_ensaio_ganchos() {
  local g faltam=""
  [ "$MODO_ENSAIO" = "1" ] || return 0
  for g in KIT_ENSAIO_DBURL_FILE KIT_ENSAIO_BKP_RAIZ KIT_ENSAIO_BUILD_DIR; do
    [ -n "${!g:-}" ] || faltam="$faltam $g"
  done
  [ -z "$faltam" ] || die "MODO ENSAIO sem gancho(s) obrigatório(s):$faltam."
}

sha256f() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  else sha256sum "$1" | cut -d' ' -f1; fi
}
decodifica_percent() { printf '%s' "$1" | perl -pe 's/%([0-9A-Fa-f]{2})/chr(hex($1))/ge'; }

alvo_e_producao() {
  local u="$1" rest userinfo hostpart user host query=""
  case "$u" in postgres://*|postgresql://*) ;; *) return 1 ;; esac
  case "$u" in *$'\n'*|*$'\r'*) return 1 ;; esac
  rest="${u#*://}"
  case "$rest" in *@*) ;; *) return 1 ;; esac
  userinfo="${rest%%@*}"; hostpart="${rest#*@}"
  case "$userinfo" in */*) return 1 ;; esac
  user="${userinfo%%:*}"
  LC_ALL=C grep -Eq '^[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._-]*)?(\?[A-Za-z0-9._=&-]*)?$' <<<"$hostpart" || return 1
  host="${hostpart%%[:/?]*}"
  case "$hostpart" in *\?*) query="${hostpart#*\?}" ;; esac
  case "&$query" in *"&host="*|*"&hostaddr="*|*"&port="*|*"&service="*) return 1 ;; esac
  [ "$host" = "db.${PROD_REF}.supabase.co" ] && return 0
  if [ "$user" = "postgres.${PROD_REF}" ] && LC_ALL=C grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.pooler\.supabase\.com$' <<<"$host"; then return 0; fi
  return 1
}
url_menciona_producao() { case "$1" in *"$PROD_REF"*) return 0 ;; esac; return 1; }

KIT_PGPASS_ARQ=""
KIT_TEMPS="${KIT_TEMPS:-}"
KIT_TRAVA=""
kit_temp_novo() { KIT_TEMP_NOVO="$(mktemp "${TMPDIR:-/tmp}/$1.XXXXXX")" || return 1; KIT_TEMPS="$KIT_TEMPS
$KIT_TEMP_NOVO"; }
kit_limpa_temps() { local f; while IFS= read -r f; do [ -z "$f" ] || rm -f "$f"; done <<<"$KIT_TEMPS"; KIT_TEMPS=""; }
kit_trava_solta() {
  if [ -n "${KIT_TRAVA:-}" ]; then rm -f "$KIT_TRAVA/dono" 2>/dev/null || true; rmdir "$KIT_TRAVA" 2>/dev/null || true; fi
  KIT_TRAVA=""
}
kit_limpa_pgpass() { if [ -n "${KIT_PGPASS_ARQ:-}" ]; then rm -f "$KIT_PGPASS_ARQ"; fi; KIT_PGPASS_ARQ=""; kit_limpa_temps; kit_trava_solta; }

kit_trava_escrita() {
  local nome="$1" t="$BKP_RAIZ/trava-escrita-kit.lock" pid quem desde
  mkdir -p "$BKP_RAIZ" 2>/dev/null && chmod 700 "$BKP_RAIZ" 2>/dev/null || die "não consegui criar $BKP_RAIZ."
  if mkdir "$t" 2>/dev/null; then
    printf 'pid %s\nscript %s\ndesde %s\n' "$$" "$nome" "$(date '+%Y-%m-%d %H:%M:%S')" > "$t/dono"
    KIT_TRAVA="$t"
    return 0
  fi
  pid="$(sed -n 's/^pid //p' "$t/dono" 2>/dev/null | head -1)"; quem="$(sed -n 's/^script //p' "$t/dono" 2>/dev/null | head -1)"; desde="$(sed -n 's/^desde //p' "$t/dono" 2>/dev/null | head -1)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    die "OUTRA execução do kit em andamento (${quem:-?}, pid $pid, desde ${desde:-?}). Espere terminar."
  fi
  die "sobrou a TRAVA de execução anterior (${quem:-?}, pid ${pid:-?}, desde ${desde:-?}). Confirme que não há nada rodando e remova com: rm -r '$t'"
}

kit_esquece_conexao() {
  kit_limpa_pgpass
  unset PGHOST PGPORT PGUSER PGDATABASE PGPASSFILE PGPASSWORD PGSSLMODE PGSSLROOTCERT PGGSSENCMODE PGCONNECT_TIMEOUT PGOPTIONS PGHOSTADDR PGSERVICE KPG_PASS
  DB=""
}

kit_pg_de_url() {
  local u="$1" rest query="" userinfo hostpath hostport db="" user pass="" host port
  case "$u" in postgres://*|postgresql://*) ;; *) return 1 ;; esac
  case "$u" in *$'\n'*|*$'\r'*) return 1 ;; esac
  case "$u" in *%0[AaDd]*) return 1 ;; esac
  rest="${u#*://}"
  case "$rest" in *\?*) query="${rest#*\?}"; rest="${rest%%\?*}" ;; esac
  case "$rest" in *@*) ;; *) return 1 ;; esac
  userinfo="${rest%@*}"; hostpath="${rest##*@}"
  hostport="${hostpath%%/*}"
  case "$hostpath" in */*) db="${hostpath#*/}" ;; esac
  user="${userinfo%%:*}"
  case "$userinfo" in *:*) pass="${userinfo#*:}" ;; esac
  host="${hostport%%:*}"; port=5432
  case "$hostport" in *:*) port="${hostport##*:}" ;; esac
  [ -n "$host" ] && [ -n "$user" ] || return 1
  case "$port" in ""|*[!0-9]*) return 1 ;; esac
  KPG_HOST="$host"; KPG_PORT="$port"
  KPG_USER="$(decodifica_percent "$user")"; KPG_PASS="$(decodifica_percent "$pass")"; KPG_DB="$(decodifica_percent "${db:-postgres}")"
  KPG_SSL=""
  local q_pad="&$query&"
  case "$q_pad" in *"&sslmode="*) KPG_SSL="${q_pad#*&sslmode=}"; KPG_SSL="${KPG_SSL%%&*}" ;; esac
  case "$KPG_SSL" in ""|disable|allow|prefer|require|verify-ca|verify-full) ;; *) return 1 ;; esac
  # TLS fora do ensaio: o modo é do KIT (verify-full, ou verify-ca por KIT_SSL=verify-ca), nunca da URL. URL sem sslmode vale
  # (o kit impõe o dele); URL com `sslmode=` presente e VAZIO, ou que peça require/prefer/allow/disable (ou verify-ca sem
  # KIT_SSL=verify-ca), é RECUSADA.
  if [ "$MODO_ENSAIO" != "1" ]; then
    kit_ssl_efetivo
    case "$q_pad" in *"&sslmode=&"*) echo "PARE: a URL do banco traz 'sslmode=' VAZIO (presente e sem valor): tire o parâmetro ou ponha sslmode=verify-full. Fora do ensaio o kit não aceita que a URL deixe o modo em branco." >&2; return 1 ;; esac
    case "$KPG_SSL" in
      ""|verify-full) ;;
      verify-ca) [ "$KIT_SSL_EFETIVO" = "verify-ca" ] || { echo "PARE: a URL do banco pede sslmode=verify-ca; o kit usa verify-full (só rebaixa com KIT_SSL=verify-ca, decisão sua)." >&2; return 1; } ;;
      *) echo "PARE: a URL do banco pede sslmode=$KPG_SSL: fora do ensaio o kit usa verify-full com o certificado fixado e NÃO aceita que a URL rebaixe (require/prefer/allow/disable)." >&2; return 1 ;;
    esac
    KPG_SSL="$KIT_SSL_EFETIVO"
  fi
  return 0
}
kit_esc_pgpass() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/:/\\:/g'; }
kit_cria_pgpass() {
  local f
  if [ -n "${KIT_PGPASS_ARQ:-}" ]; then rm -f "$KIT_PGPASS_ARQ"; fi
  f="$(umask 077; mktemp "${TMPDIR:-/tmp}/kitm-pgpass.XXXXXX")" || return 1
  chmod 600 "$f"
  printf '%s:%s:%s:%s:%s\n' "$(kit_esc_pgpass "$KPG_HOST")" "$(kit_esc_pgpass "$KPG_PORT")" "$(kit_esc_pgpass "$KPG_DB")" "$(kit_esc_pgpass "$KPG_USER")" "$(kit_esc_pgpass "$KPG_PASS")" > "$f"
  KIT_PGPASS_ARQ="$f"; export PGPASSFILE="$f"
}

docker_com_pg() {
  local url="$1"; shift
  (
    kit_pg_de_url "$url" || { echo "PARE: URL inválida para container (ou sslmode que rebaixa o TLS)" >&2; exit 1; }
    export PGHOST="$KPG_HOST" PGPORT="$KPG_PORT" PGUSER="$KPG_USER" PGPASSWORD="$KPG_PASS" PGDATABASE="$KPG_DB"
    export PGGSSENCMODE=disable   # M3: criptografia GSS (Kerberos) nunca substitui o TLS verificado
    if [ "$MODO_ENSAIO" = "1" ]; then
      if [ -n "$KPG_SSL" ]; then export PGSSLMODE="$KPG_SSL"; exec docker exec -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGGSSENCMODE -e PGSSLMODE supabase_db_banco-local "$@"
      else exec docker exec -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGGSSENCMODE supabase_db_banco-local "$@"; fi
    fi
    # Produção: o container também confere o certificado fixado (cópia temporária em /tmp do container, apagada ao terminar).
    case "$KPG_SSL" in verify-full|verify-ca) ;; *) echo "PARE: container sem verify-full/verify-ca com a produção (sslmode='$KPG_SSL')" >&2; exit 1 ;; esac
    kit_confere_ca
    local cpath rc
    cpath="/tmp/kit-supabase-ca-$$-$RANDOM.crt"
    docker cp "$KIT_CA_ARQ" "supabase_db_banco-local:$cpath" >/dev/null || { echo "PARE: não consegui copiar o certificado para o container" >&2; exit 1; }
    docker exec -u root supabase_db_banco-local chmod 644 "$cpath" >/dev/null 2>&1 || true
    export PGSSLMODE="$KPG_SSL"
    rc=0
    docker exec -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGGSSENCMODE -e PGSSLMODE -e "PGSSLROOTCERT=$cpath" supabase_db_banco-local "$@" || rc=$?
    docker exec supabase_db_banco-local rm -f "$cpath" >/dev/null 2>&1 || true
    exit "$rc"
  )
}

db_alvo_seguro() {
  local nao="formato não-URI; não mostro" a
  case "$1" in postgres://*|postgresql://*) ;; *) printf '%s' "$nao"; return 0 ;; esac
  case "$1" in *$'\n'*|*$'\r'*) printf '%s' "$nao"; return 0 ;; esac
  a="$(printf '%s' "$1" | sed -E 's#^[^:]+://##; s#[?].*$##; s#^.*@##')"
  if LC_ALL=C grep -Eq '^[A-Za-z0-9._-]+(:[0-9]+)?(/[A-Za-z0-9._-]*)?$' <<<"$a"; then printf '%s' "$a"; else printf '%s' "$nao"; fi
}

db_init() {
  exige_ensaio_ganchos
  if [ "$MODO_ENSAIO" = "1" ]; then DBURL_FILE="$KIT_ENSAIO_DBURL_FILE"; else DBURL_FILE="$HOME/.sistrama/producao-db-url"; fi
  case "$DBURL_FILE" in */dburl.txt|/tmp/dburl*) die "o kit NUNCA lê /tmp/dburl.txt: use $HOME/.sistrama/producao-db-url" ;; esac
  [ -e "$DBURL_FILE" ] || die "não existe $DBURL_FILE (permissão 600, fora do projeto). NADA foi feito."
  [ -r "$DBURL_FILE" ] || die "não consigo ler $DBURL_FILE."
  local perm
  perm=$(stat -f '%Lp' "$DBURL_FILE" 2>/dev/null || stat -c '%a' "$DBURL_FILE" 2>/dev/null || echo "?")
  case "$perm" in 600|400) ;; *) die "$DBURL_FILE está com permissão $perm: rode chmod 600 $DBURL_FILE." ;; esac
  DB="$(tr -d '\r\n' < "$DBURL_FILE")"
  [ -n "$DB" ] || die "$DBURL_FILE está vazio"
  export PGCONNECT_TIMEOUT=15
  if [ "$MODO_ENSAIO" = "1" ]; then
    url_menciona_producao "$DB" && die "MODO ENSAIO, mas URL cita produção ($PROD_REF)."
  elif ! alvo_e_producao "$DB"; then
    die "alvo ($(db_alvo_seguro "$DB")) NÃO é o banco de produção esperado ($PROD_REF)."
  fi
  if [ "$MODO_ENSAIO" != "1" ]; then kit_ssl_efetivo; kit_confere_ca; fi   # ANTES de qualquer conexão
  kit_pg_de_url "$DB" || die "URL do banco em formato inesperado ou com sslmode que rebaixa o TLS (senha não mostrada)."
  # M4: o ensaio (por --local-copia OU montado à mão com KIT_ENSAIO_DBURL_FILE) só aceita banco DESCARTÁVEL: nome ensaio<algo>.
  # Nunca `postgres` na 54422: é a prévia 5190 e os testes dos outros agentes.
  if [ "$MODO_ENSAIO" = "1" ]; then
    LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$KPG_DB" || die "MODO ENSAIO só aceita banco de ensaio com nome ensaio<algo>; a URL aponta para '$KPG_DB'. NUNCA o banco da prévia (postgres). NADA foi feito."
  fi
  case "$KPG_HOST:$KPG_PORT" in
    *.pooler.supabase.com:6543) die "pooler em porta 6543 (transaction mode) não serve: use Session pooler (5432) ou conexão direta (5432)." ;;
  esac
  if [ "$MODO_ENSAIO" != "1" ]; then
    case "$KPG_HOST" in "db.${PROD_REF}.supabase.co"|*.pooler.supabase.com) ;; *) die "host fora da produção: $KPG_HOST" ;; esac
    case "$KPG_USER" in postgres|"postgres.${PROD_REF}") ;; *) die "usuário fora da produção" ;; esac
  fi
  unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSWORD PGOPTIONS PGTARGETSESSIONATTRS PGSSLCERT PGSSLKEY PGSSLROOTCERT PGSSLCRL PGSYSCONFDIR PGREQUIREAUTH PGCHANNELBINDING PGKRBSRVNAME PGGSSLIB PGGSSENCMODE
  export PGHOST="$KPG_HOST" PGPORT="$KPG_PORT" PGUSER="$KPG_USER" PGDATABASE="$KPG_DB"
  if [ "$MODO_ENSAIO" = "1" ]; then
    if [ -n "$KPG_SSL" ]; then export PGSSLMODE="$KPG_SSL"; else unset PGSSLMODE; fi
  else
    export PGSSLMODE="$KIT_SSL_EFETIVO" PGSSLROOTCERT="$KIT_CA_ARQ"
    case "$PGSSLMODE" in verify-full|verify-ca) ;; *) die "PGSSLMODE='$PGSSLMODE' não é verify-full/verify-ca: conexão com a produção SEM conferir o certificado. NADA foi feito." ;; esac
    [ "$PGSSLROOTCERT" = "$KIT_CA_ARQ" ] || die "PGSSLROOTCERT não é o certificado fixado. NADA foi feito."
  fi
  # M3: com o padrão `prefer`, a criptografia GSS (Kerberos) poderia ser negociada NO LUGAR do TLS e o verify-full não valeria.
  export PGGSSENCMODE=disable
  kit_cria_pgpass || die "não consegui criar PGPASSFILE"
  KPG_PASS=""
  trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 131' QUIT
  [ -n "$(trap -p EXIT)" ] || trap 'kit_limpa_pgpass' EXIT
  echo "banco alvo: $(db_alvo_seguro "$DB")$( [ "$MODO_ENSAIO" = "1" ] && echo '   [ENSAIO — não é produção]')"
}

resultado() { awk -v k="$2" '$1=="RESULTADO" && $2==k {print $3; exit}' <<<"$1"; }

confere_contagem() {
  local nome="$1" a="$2" d="$3" v
  for v in "$a" "$d"; do case "$v" in ""|*[!0-9]*) die "não consegui ler a contagem de $nome (antes='$a', depois='$d')." ;; esac; done
  [ "$d" -ge "$a" ] || die "contagem de $nome DIMINUIU durante a ida ($a -> $d). NÃO publique o site ainda e avise."
  [ "$d" = "$a" ] || echo "AVISO: $nome passou de $a para $d registro(s) durante a ida (atividade concorrente)."
}
# Contagem que NUNCA para a ida (sai sempre com 0, mesmo sob `set -e`): serve para o que as pessoas apagam e criam no uso normal — as linhas das 6 tabelas
# do Mural (adesivo, vaga, foto de referência, aparência, pedido de troca). Diminuir ali NÃO é sinal de dano: a migration só troca texto de função e de
# regra de leitura e não apaga nada. (`confere_contagem`, acima, continua valendo para o que NÃO pode diminuir: modelos, coleções, subcoleções, audit_log.)
avisa_contagem() {
  local nome="$1" a="$2" d="$3" v legivel=1
  for v in "$a" "$d"; do
    case "$v" in ""|*[!0-9]*) legivel=0 ;; esac
  done
  if [ "$legivel" = "0" ]; then
    echo "AVISO: não consegui ler a contagem de $nome (antes='$a', depois='$d'). Isto não impede nada: a ida já está gravada e conferida. Se quiser ver os números, rode ./passo0.sh."
  elif [ "$d" -lt "$a" ]; then
    echo "AVISO: $nome passou de $a para $d durante a ida. É a atividade normal das pessoas (alguém apagou um adesivo, uma vaga ou algo parecido na mesma hora); a ida NÃO apaga nada e isto NÃO é erro. Pode seguir para ./portao-site.sh."
  elif [ "$d" -gt "$a" ]; then
    echo "AVISO: $nome passou de $a para $d durante a ida (alguém criou algo na mesma hora; é a atividade normal das pessoas)."
  fi
  return 0
}

# ── pins.txt (sha256) ─────────────────────────────────────────────────────────────────────────────────────────
site_ref() { awk '$1=="SITE_REF"{print $2; exit}' "$PINS_TXT"; }
expect_dos_pins() { awk '$1=="EXPECT"{print $2}' "$PINS_TXT" | LC_ALL=C sort; }
pin_do_file() { awk -v f="$1" '$1=="FILE" && $2==f {print $3; exit}' "$PINS_TXT"; }
pins_arquivo_sha256() { sha256f "$PINS_TXT"; }

pins_ok() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"
  [ -n "$(site_ref)" ] || die "pins.txt sem SITE_REF (rode ./repin.sh)"
  local rel pin nfile=0
  while IFS= read -r rel; do
    pin="$(pin_do_file "$rel")"
    [ -n "$pin" ] || die "pins.txt não tem FILE para $rel (rode ./repin.sh)"
    [ -f "$ROOT/$rel" ] || die "arquivo ausente: $rel"
    [ "$(sha256f "$ROOT/$rel")" = "$pin" ] || die "$rel difere do pins.txt (esperado $pin) — rode ./repin.sh após revisão"
    nfile=$((nfile + 1))
  done < <(arqs_pinados)
  [ "$nfile" = "$N_FILES" ] || die "esperados $N_FILES arquivos pinados; arqs_pinados tem $nfile"
  [ "$(grep -c '^FILE ' "$PINS_TXT")" = "$nfile" ] || die "pins.txt deve ter exatamente $nfile linhas FILE (rode ./repin.sh)"
  [ "$(grep -c '^EXPECT ' "$PINS_TXT")" -ge 1 ] || die "pins.txt sem linhas EXPECT (rode ./repin.sh)"
}

confere_file_pin() {
  local rel="$1" pin
  [ -f "$PINS_TXT" ] || die "pins.txt ausente"
  pin="$(pin_do_file "$rel")"
  [ -n "$pin" ] || die "pins.txt sem FILE para $rel"
  [ -f "$ROOT/$rel" ] || die "arquivo ausente: $rel"
  [ "$(sha256f "$ROOT/$rel")" = "$pin" ] || die "$rel difere da versão aprovada em pins.txt — NÃO aplico SQL não revisado"
}

# ── git ───────────────────────────────────────────────────────────────────────────────────────────────────────
diff_site_da_base() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE68" HEAD -- "${SITE_PATHSPEC[@]}" | LC_ALL=C sort; }
confere_expect() {
  local want got
  want="$(expect_dos_pins)"; got="$(diff_site_da_base)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre EXPECT do pins.txt (<) e o HEAD além do 68º (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") | head -40 >&2 || true
    die "arquivos do site mudaram desde o repin: rode ./repin.sh após revisão"
  fi
}
migrations_alem_da_base() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE68" HEAD -- supabase/migrations | sed 's#.*/##; s#\.sql$##' | LC_ALL=C sort; }
log_migrations_alem_da_base() { git -c core.quotepath=off -C "$ROOT" log --reverse --date=short --format='%h %ad %s' "$BASE68..HEAD" -- supabase/migrations | cut -c1-150; }
confere_supabase_so_esta_frente() {
  local got want rel lista esperada k
  got="$(git -c core.quotepath=off -C "$ROOT" diff --name-status "$BASE68" HEAD -- supabase | LC_ALL=C sort)"
  want="$({
    while IFS= read -r rel; do printf 'A\t%s\n' "$rel"; done < <(arqs_sql)
  } | LC_ALL=C sort)"
  if [ "$got" != "$want" ]; then
    echo "Diferença em supabase/ contra o 68º ($BASE68): esperado (<) x achado (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "supabase/ do HEAD difere do 68º além da migration e do rollback da permissão própria do Mural — não aplique no escuro"
  fi
  lista="$(migrations_alem_da_base | tr '\n' ' ' | sed 's/ $//')"
  esperada="$(for k in $CHAVES_IDA; do nome_mig "$k"; done | LC_ALL=C sort | tr '\n' ' ' | sed 's/ $//')"
  [ "$lista" = "$esperada" ] || die "migrations da permissão própria do Mural além do 68º são ($lista), esperado ($esperada)"
}

confere_git() {
  [ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "branch errada (esperava $BRANCH_ESPERADA)"
  local sujos; sujos="$(git -C "$ROOT" status --porcelain -- "${SITE_PATHSPEC_LOCAL[@]}")"
  [ -z "$sujos" ] || { printf 'Arquivos alterados/novos neste checkout:\n%s\n' "$sujos" >&2; die "worktree suja fora de savepoints/docs/.superpowers"; }
  git -C "$ROOT" merge-base --is-ancestor "$BASE68" HEAD || die "o código do 68º ($BASE68) não é ancestral deste HEAD"
  pins_ok
  local ref; ref="$(site_ref)"
  git -C "$ROOT" rev-parse --verify -q "${ref}^{commit}" >/dev/null || die "SITE_REF $ref inexistente"
  git -C "$ROOT" merge-base --is-ancestor "$ref" HEAD || die "SITE_REF $ref não é ancestral do HEAD"
  git -C "$ROOT" diff --quiet "$ref" HEAD -- "${SITE_PATHSPEC[@]}" || die "código do site mudou depois do SITE_REF ($ref): rode ./repin.sh"
  confere_expect
  confere_supabase_so_esta_frente
}

preflight_git() {
  confere_git
  local ref; ref="$(site_ref)"
  echo "OK git: 68º ($BASE68) contido; HEAD acrescenta $N_MIGS migration da ida (+ rollback) e $(grep -c '^EXPECT ' "$PINS_TXT") arquivos EXPECT; sha256 dos $N_FILES arquivos conferem; SITE_REF=$ref."
  echo "     migrations entre o 68º ($BASE68) e o HEAD:"
  log_migrations_alem_da_base | sed 's/^/       /'
}

# ── SQL & timing ──────────────────────────────────────────────────────────────────────────────────────────────
agora_s() { perl -MTime::HiRes=time -e 'printf "%.3f\n", time' 2>/dev/null || date +%s; }
dur_s() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.2f", b - a }'; }

aplica_sql() {
  local arq="$1" nome="$2" log="$3" tmp rc t0 t1 tent=1 espera="$ESPERA_TRAVA_S"
  if [ "$MODO_ENSAIO" = "1" ] && [ "${KIT_ENSAIO_SEM_ESPERA:-}" = "1" ]; then espera=0; fi
  while :; do
    echo; echo ">>> aplicando $nome (tentativa $tent de $TENTATIVAS_TRAVA)"
    tmp="$(mktemp "${TMPDIR:-/tmp}/kitm-aplica.XXXXXX")"
    t0="$(agora_s)"
    set +e
    psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "SET idle_in_transaction_session_timeout = '15s'" -f "$arq" 2>&1 | tee "$tmp" | { grep -v -E '(already exists|does not exist), skipping|^LOCATION:' || true; }
    rc="${PIPESTATUS[0]}"
    set -e
    t1="$(agora_s)"; DURACAO_ULTIMA="$(dur_s "$t0" "$t1")"
    cat "$tmp" >> "$log"
    if [ "$rc" -eq 0 ]; then
      echo "DURACAO $nome ${DURACAO_ULTIMA}s (tentativa $tent)" >> "$log"
      echo "<<< $nome OK (levou ${DURACAO_ULTIMA} s; tentativa $tent)"
      LOG_ULTIMO="$tmp"
      return 0
    fi
    if grep -q -E '55P03|40P01' "$tmp"; then
      rm -f "$tmp"
      if [ "$tent" -lt "$TENTATIVAS_TRAVA" ]; then
        echo "55P03/40P01 = NADA mudou nesta tentativa (trava/deadlock): repetindo em ${espera} s ($((tent + 1))/$TENTATIVAS_TRAVA)." >&2
        tent=$((tent + 1)); sleep "$espera"; continue
      fi
      die "55P03/40P01 nas $TENTATIVAS_TRAVA tentativas em $nome = NADA mudou. Tente em horário mais calmo. Log: $log"
    fi
    if grep -q -E 'server closed the connection unexpectedly|terminating connection|idle-in-transaction|25P03|could not receive data from server|SSL SYSCALL|connection to (the )?server .*was lost|no connection to the server' "$tmp"; then
      rm -f "$tmp"
      die "A CONEXÃO COM O BANCO CAIU NO MEIO de $nome: rode $(basename "$0") DE NOVO (ele lê o estado real e continua de onde parou; não rode SQL à mão). Log: $log"
    fi
    if grep -q -E 'could not connect to server|could not translate host name|timeout expired|Connection refused' "$tmp"; then
      rm -f "$tmp"
      die "não consegui conectar ao banco para $nome: NADA mudou. Log: $log"
    fi
    rm -f "$tmp"
    die "erro fora de 55P03/40P01 em $nome = PARE e avise. Log: $log"
  done
}

mostra_falha_passo0() {
  printf '%s\n' "$1" | tail -n 40
  if grep -q -E 'INESPERADO|PARE' <<<"$1"; then
    echo; echo "--- linhas fora do esperado ---"
    grep -E 'INESPERADO|PARE' <<<"$1" | cut -c1-260 | head -30 || true
  fi
}

# ── Backup & marcadores ───────────────────────────────────────────────────────────────────────────────────────
modo_atual() { if [ "$MODO_ENSAIO" = "1" ]; then printf 'ensaio'; else printf 'producao'; fi; }
alvo_para_marca() {
  local a; a="$(db_alvo_seguro "$DB")"
  case "$a" in formato*) die "não consigo identificar o alvo do banco" ;; esac
  printf '%s' "$a"
}
marcador_confere() {
  local m a
  m="$(sed -n 's/^modo //p' "$1" 2>/dev/null | head -1)"; a="$(sed -n 's/^alvo //p' "$1" 2>/dev/null | head -1)"
  [ -n "$m" ] && [ -n "$a" ] && [ "$m" = "$2" ] && [ "$a" = "$3" ]
}
mesmo_banco() { [ -n "$1" ] && [ -n "$2" ] && [ "$1" = "$2" ]; }
tem_backup_sem_dump() { local f modo alvo; [ -d "$BKP_RAIZ" ] || return 1; modo="$(modo_atual)"; alvo="$(alvo_para_marca)"
  while IFS= read -r f; do marcador_confere "$f" "$modo" "$alvo" && return 0; done < <(find "$BKP_RAIZ" -name 'OK-SEM-DUMP' -mmin -360 2>/dev/null); return 1; }

confere_dump_do_backup() {
  local pasta="$1" m arq tam sh t
  if [ -f "$pasta/OK-COMPLETO" ]; then m="$pasta/OK-COMPLETO"; elif [ -f "$pasta/OK-SEM-DUMP" ]; then m="$pasta/OK-SEM-DUMP"; else echo "sem marcador em $pasta" >&2; return 1; fi
  arq="$(sed -n 's/^dump_arquivo //p' "$m" 2>/dev/null | head -1)"; tam="$(sed -n 's/^dump_bytes //p' "$m" 2>/dev/null | head -1)"; sh="$(sed -n 's/^dump_sha256 //p' "$m" 2>/dev/null | head -1)"
  if [ "$m" = "$pasta/OK-SEM-DUMP" ]; then [ "$arq" = "nenhum" ] && return 0; echo "OK-SEM-DUMP inválido" >&2; return 1; fi
  [ -n "$arq" ] && [ -n "$tam" ] && [ -n "$sh" ] || { echo "marcador incompleto em $pasta" >&2; return 1; }
  case "$arq" in */*|.*|"") echo "nome de dump inválido ($arq)" >&2; return 1 ;; esac
  [ -f "$pasta/$arq" ] || { echo "dump $pasta/$arq ausente" >&2; return 1; }
  t="$(wc -c < "$pasta/$arq" | tr -d ' ')"
  [ "$t" = "$tam" ] || { echo "tamanho do dump difere ($t != $tam)" >&2; return 1; }
  [ "$(sha256f "$pasta/$arq")" = "$sh" ] || { echo "sha256 do dump difere do marcador" >&2; return 1; }
  return 0
}

backup_recente() {
  local f best="" modo alvo
  [ -d "$BKP_RAIZ" ] || return 0
  modo="$(modo_atual)"; alvo="$(alvo_para_marca)"
  while IFS= read -r f; do
    marcador_confere "$f" "$modo" "$alvo" || continue
    if [ -z "$best" ] || [ "$f" -nt "$best" ]; then best="$f"; fi
  done < <(if [ "${BACKUP_ACEITA_SEM_DUMP:-0}" = "1" ]; then find "$BKP_RAIZ" \( -name 'OK-COMPLETO' -o -name 'OK-SEM-DUMP' \) -mmin -360 2>/dev/null; else find "$BKP_RAIZ" -name 'OK-COMPLETO' -mmin -360 2>/dev/null; fi)
  [ -z "$best" ] || dirname "$best"
}
marcador_do_backup() { if [ -f "$1/OK-COMPLETO" ]; then printf '%s' "$1/OK-COMPLETO"; elif [ -f "$1/OK-SEM-DUMP" ]; then printf '%s' "$1/OK-SEM-DUMP"; fi; }
backup_da_pasta_confere_alvo() { local m; m="$(marcador_do_backup "$1")"; [ -n "$m" ] && marcador_confere "$m" "$(modo_atual)" "$(alvo_para_marca)"; }

garante_registro_do_backup() {
  local usado="$BKP_RAIZ/backup-usado-na-ida.txt" pasta="" bk
  if [ -s "$usado" ]; then
    pasta="$(sed -n 's/^pasta //p' "$usado" | head -1)"
    if [ -n "$pasta" ] && [ -d "$pasta" ] && confere_dump_do_backup "$pasta" >/dev/null 2>&1; then
      backup_da_pasta_confere_alvo "$pasta" || die "backup registrado ($pasta) não é deste banco/modo."
      echo "Registro do backup da ida: OK ($pasta)."
      return 0
    fi
  fi
  bk="$(backup_recente)"
  [ -n "$bk" ] || die "sem backup CONFERIDO < 6 h para refazer o registro. Rode ./backup.sh e ./ida.sh."
  confere_dump_do_backup "$bk" || die "backup $bk não confere com o marcador."
  printf 'pasta %s\nsituacao_na_ida POS-IDA (REFEITO)\nmodo %s\nalvo %s\ngravado em %s\n' "$bk" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$usado"
  echo "Registro REFEITO com $bk."
}

# ── Build limpo & Cloudflare ──────────────────────────────────────────────────────────────────────────────────
principal_dir() { dirname "$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git -C "$ROOT" rev-parse --git-common-dir)"; }
env_origem() { printf '%s' "${KIT_ENSAIO_ENV_ORIGEM:-$(principal_dir)/.env}"; }

confere_build_dir_removivel() {
  local real="$1" raiz principal fixo gd
  raiz="$(cd "$ROOT" && pwd -P)"; principal="$(cd "$(principal_dir)" && pwd -P)"
  if [ "$MODO_ENSAIO" != "1" ]; then
    mkdir -p "$(dirname "$BUILD_DIR_FIXO")"
    fixo="$(cd "$(dirname "$BUILD_DIR_FIXO")" && pwd -P)/$(basename "$BUILD_DIR_FIXO")"
    [ "$real" = "$fixo" ] || die "recuso remover $real: fora do ensaio só mexo em $fixo"
  fi
  [ "$real" != "$raiz" ] && [ "$real" != "$principal" ] || die "recuso remover $real"
  case "$raiz/" in "$real"/*) die "recuso remover $real: contém esta worktree" ;; esac
  case "$principal/" in "$real"/*) die "recuso remover $real: contém o checkout principal" ;; esac
  local wt_list; wt_list="$(git -C "$ROOT" worktree list --porcelain)"
  grep -qxF "worktree $real" <<<"$wt_list" || die "recuso remover $real: não é worktree deste repo"
  git -C "$real" symbolic-ref -q HEAD >/dev/null 2>&1 && die "recuso remover $real: está num ramo"
  gd="$(git -C "$real" rev-parse --absolute-git-dir 2>/dev/null)" || die "sem git-dir em $real"
  [ -f "$gd/$MARCA_BUILD" ] || die "recuso remover $real: sem marca $MARCA_BUILD"
}

prepara_copia_de_build() {
  local full parent real
  exige_ensaio_ganchos
  full="$(git -C "$ROOT" rev-parse "$(site_ref)^{commit}")"
  parent="$(dirname "$BUILD_DIR")"
  mkdir -p "$parent" && chmod 700 "$parent" 2>/dev/null || true
  real="$(cd "$parent" && pwd -P)/$(basename "$BUILD_DIR")"
  if [ "$MODO_ENSAIO" != "1" ]; then
    [ "$real" = "$(cd "$(dirname "$BUILD_DIR_FIXO")" && pwd -P)/$(basename "$BUILD_DIR_FIXO")" ] || die "pasta de build fora de $BUILD_DIR_FIXO"
  fi
  local wt_list; wt_list="$(git -C "$ROOT" worktree list --porcelain)"
  if grep -qxF "worktree $real" <<<"$wt_list"; then
    confere_build_dir_removivel "$real"
    git -C "$ROOT" worktree remove --force "$real" || die "não consegui remover $real"
  elif [ -e "$real" ]; then
    die "$real existe e não é worktree deste repo: mova/apague você mesmo"
  fi
  git -C "$ROOT" worktree prune
  git -C "$ROOT" worktree add --detach "$real" "$full" || die "git worktree add falhou"
  printf 'cópia de build do Deploy da permissão própria do Mural criada em %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$(git -C "$real" rev-parse --absolute-git-dir)/$MARCA_BUILD"
  BUILD_DIR_REAL="$real"
}

avisa_perm_segredo() {
  local f="$1" perm; [ -f "$f" ] || return 0
  perm=$(stat -f '%Lp' "$f" 2>/dev/null || stat -c '%a' "$f" 2>/dev/null || echo "?")
  case "$perm" in 600|400) ;; *) echo "AVISO: $f está com permissão $perm (recomendado chmod 600)." ;; esac
}
confere_env_extras() {
  local d="$1" f
  for f in .env.local .env.production .env.production.local; do
    [ ! -e "$d/$f" ] || die "existe $d/$f: remova antes do portão."
  done
}
confere_env_do_shell() {
  local nomes
  nomes="$(compgen -e | LC_ALL=C grep -E '^(VITE_SUPABASE_[A-Za-z0-9_]*|SUPABASE_URL)$' | LC_ALL=C sort | tr '\n' ' ' || true)"
  [ -z "$nomes" ] || die "variável(is) no shell vencem o .env: ${nomes% }"
}
confere_dist_sem_local() {
  if grep -rEqs '(127\.0\.0\.1|localhost|\[::1\]|host\.docker\.internal):54[0-9]{3}' "$1"; then
    die "o bundle do cliente cita banco local (127.0.0.1/localhost:54xxx) — NÃO publique"
  fi
}
valor_do_env() {
  local linha v
  linha="$(grep -E "^[[:space:]]*(export[[:space:]]+)?$2[[:space:]]*=" "$1" | tail -1 | tr -d '\r' || true)"
  [ -n "$linha" ] || return 0
  v="${linha#*=}"; v="$(printf '%s' "$v" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  case "$v" in \"*) v="${v#\"}"; v="${v%%\"*}" ;; \'*) v="${v#\'}"; v="${v%%\'*}" ;; *) v="$(printf '%s' "$v" | sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//')" ;; esac
  printf '%s' "$v"
}
confere_env_url_exata() {
  local v; v="$(valor_do_env "$1" VITE_SUPABASE_URL)"
  [ "$v" = "$PROD_URL" ] || die "VITE_SUPABASE_URL efetiva do .env difere de $PROD_URL"
}
confere_dist_so_producao() {
  local outros
  outros="$(grep -rEoh --include='*.js' --include='*.mjs' --include='*.html' --include='*.json' --include='*.css' 'https://[a-z0-9]{20}\.supabase\.co' "$1" 2>/dev/null | LC_ALL=C sort -u | grep -vxF "$PROD_URL" || true)"
  [ -z "$outros" ] || die "bundle cita outro host Supabase ($outros) — NÃO publique"
}
nomes_secretos_do_env() {
  local n v vitevals="" nome eh_vite linha
  for n in $(grep -oE '^[[:space:]]*(export[[:space:]]+)?VITE_[A-Za-z0-9_]*[[:space:]]*=' "$1" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/[[:space:]]*=$//' | LC_ALL=C sort -u); do
    vitevals="$vitevals
$(valor_do_env "$1" "$n")"
  done
  for nome in $(grep -oE '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=' "$1" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/[[:space:]]*=$//' | LC_ALL=C sort -u); do
    case "$nome" in VITE_*) continue ;; esac
    v="$(valor_do_env "$1" "$nome")"; [ -n "$v" ] || continue
    eh_vite=0; while IFS= read -r linha; do [ "$linha" = "$v" ] && { eh_vite=1; break; }; done <<<"$vitevals"
    [ "$eh_vite" -eq 0 ] || continue
    if LC_ALL=C grep -Eq '(SERVICE_ROLE|SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE|POSTGRES|DATABASE|DBURL|DB_URL|API_KEY)' <<<"$nome" \
       || LC_ALL=C grep -Eq '^(postgres(ql)?://|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)' <<<"$v"; then
      printf '%s\n' "$nome"
    fi
  done
}
variantes_do_segredo() {
  local v="$1" derivadas="" dec rest userinfo pw mid
  [ -n "$v" ] || return 0
  dec="$(decodifica_percent "$v")"; [ "$dec" = "$v" ] || derivadas="$derivadas
$dec"
  case "$v" in postgres://*|postgresql://*) rest="${v#*://}"; case "$rest" in *@*) userinfo="${rest%@*}"; case "$userinfo" in *:*) pw="${userinfo#*:}"; derivadas="$derivadas
$pw
$(decodifica_percent "$pw")
${userinfo##*:}
$(decodifica_percent "${userinfo##*:}")" ;; esac ;; esac ;; esac
  if LC_ALL=C grep -Eq '^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$' <<<"$v"; then mid="${v#*.}"; mid="${mid%%.*}"; derivadas="$derivadas
$mid"; fi
  { printf '%s\n' "$v"; printf '%s\n' "$v" | sed 's#/#\\/#g'; printf '%s\n' "$derivadas"; } | while IFS= read -r x; do
    [ -n "$x" ] || continue
    if [ "$x" = "$v" ]; then printf '%s\n' "$x"; continue; fi
    [ "${#x}" -ge 12 ] || continue
    printf '%s\n' "$x"; printf '%s\n' "$x" | sed 's#/#\\/#g'
  done | awk '!visto[$0]++'
}
kit_limpa_segredo_tmp() { [ -z "${KIT_SEGREDO_TMP:-}" ] || rm -f "$KIT_SEGREDO_TMP"; }
confere_dist_sem_segredos() {
  local env="$1" dist="$2" n v achou="" curtos="" n_ok=0 total=0 testadas
  KIT_SEGREDO_TMP="$(umask 077; mktemp "${TMPDIR:-/tmp}/kitm-segredo.XXXXXX")" || die "erro mktemp segredo"
  chmod 600 "$KIT_SEGREDO_TMP"
  [ -z "$(find "$dist" -name '.dev.vars' 2>/dev/null)" ] || { kit_limpa_segredo_tmp; die "sobrou .dev.vars em $dist"; }
  for n in $(nomes_secretos_do_env "$env"); do
    n_ok=$((n_ok + 1)); v="$(valor_do_env "$env" "$n")"
    if [ "${#v}" -lt 8 ]; then curtos="$curtos $n"; continue; fi
    variantes_do_segredo "$v" > "$KIT_SEGREDO_TMP"
    testadas="$(grep -c '' "$KIT_SEGREDO_TMP" || true)"; total=$((total + testadas))
    if grep -rqF -f "$KIT_SEGREDO_TMP" "$dist" 2>/dev/null; then achou="$achou $n"; fi
    : > "$KIT_SEGREDO_TMP"
  done
  kit_limpa_segredo_tmp
  [ -z "$achou" ] || die "segredo(s) vazaram em dist/ ($achou) — NÃO publique"
  [ -z "$curtos" ] || die "segredo(s) curtos demais (< 8 chars: $curtos) — confira à mão"
  echo "dist/ limpo: sem .dev.vars e sem vazamento das $n_ok variável(is) secreta(s) ($total variantes testadas)."
}

le_versao_ativa() {
  local json lista nativ id pct
  if [ "$MODO_ENSAIO" = "1" ]; then
    [ -n "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ] && [ -f "$KIT_ENSAIO_VERSAO_ATIVA_ARQ" ] || die "MODO ENSAIO sem KIT_ENSAIO_VERSAO_ATIVA_ARQ"
    json="$(cat "$KIT_ENSAIO_VERSAO_ATIVA_ARQ")"
  else
    json="$(cd "$1" && npx wrangler deployments status --name sistrama --json 2>/dev/null)" \
      || die "falhou 'npx wrangler deployments status --name sistrama --json' (faça npx wrangler login)."
  fi
  lista="$(printf '%s' "$json" | perl -MJSON::PP -e 'local $/; my $t = <STDIN>; $t =~ s/^[^{]*//; my $j = eval { decode_json($t) }; exit 3 unless $j && ref($j->{versions}) eq "ARRAY"; for my $v (@{$j->{versions}}) { print(($v->{version_id} // ""), " ", ($v->{percentage} // ""), "\n") }')" \
    || die "resposta inesperada de wrangler deployments status"
  nativ=0; VERSAO_ATIVA=""
  while read -r id pct; do
    [ -n "$id" ] || continue
    if awk -v p="$pct" 'BEGIN { exit !(p + 0 > 0) }'; then
      nativ=$((nativ + 1)); VERSAO_ATIVA="$id"
      awk -v p="$pct" 'BEGIN { exit !(p + 0 == 100) }' || die "versão ativa $id está em ${pct}% (gradual): PARE."
    fi
  done <<<"$lista"
  [ "$nativ" = "1" ] || die "há $nativ versões ativas no Cloudflare (esperado 1 a 100%)."
  LC_ALL=C grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' <<<"$VERSAO_ATIVA" || die "Version ID inválido: $VERSAO_ATIVA"
}
confere_versao_68() {
  [ "$VERSAO_ATIVA" = "$VERSAO_68" ] || die "versão ATIVA ($VERSAO_ATIVA) NÃO é o 68º ($VERSAO_68). NADA foi publicado."
}
confere_site_novo_no_ar() {
  [ "$VERSAO_ATIVA" != "$VERSAO_68" ] || die "versão ATIVA ainda é a do 68º ($VERSAO_68): o site NOVO da permissão própria do Mural não está no ar."
}
dir_wrangler() { if [ -x "$BUILD_DIR/node_modules/.bin/wrangler" ]; then printf '%s' "$BUILD_DIR"; else printf '%s' "$ROOT"; fi; }

# ── Fontes da aparência do Mural (Task 12C, D36): 6 arquivos .woff2 servidos pelo próprio site ────────────────────
# $1 = dist/ da cópia de build; $2 = public/fonts/mural da MESMA cópia (opcional: se vazio só conta).
# Tem de haver EXATAMENTE 6 .woff2 em dist/client/fonts/mural (iguais, byte a byte, aos de public/fonts/mural) e NENHUM
# .woff2 em dist/server (fonte dentro do Worker estoura o limite de 3 MiB e não serve para nada ali).
confere_fontes_mural() {
  local dist="$1" pub="${2:-}" cli n f srv
  cli="$dist/client/fonts/mural"
  [ -d "$cli" ] || die "$cli ausente: as 6 fontes da aparência do Mural não entraram no build"
  n="$(find "$cli" -maxdepth 1 -type f -name '*.woff2' | wc -l | tr -d ' ')"
  [ "$n" = "6" ] || die "$cli tem $n arquivo(s) .woff2 (esperado exatamente 6)"
  if [ -n "$pub" ]; then
    [ -d "$pub" ] || die "$pub ausente: o código não tem as fontes do Mural"
    for f in "$cli"/*.woff2; do
      [ -f "$pub/$(basename "$f")" ] || die "a fonte $(basename "$f") do dist não existe em public/fonts/mural"
      cmp -s "$f" "$pub/$(basename "$f")" || die "a fonte $(basename "$f") do dist difere da de public/fonts/mural"
    done
  fi
  srv="$(find "$dist/server" -iname '*.woff2' 2>/dev/null | head -3 | tr '\n' ' ')"
  [ -z "$srv" ] || die "dist/server contém .woff2 ($srv): fonte dentro do Worker NÃO pode ir"
  echo "fontes do Mural: 6 .woff2 em dist/client/fonts/mural$( [ -n "$pub" ] && echo ' (iguais às de public/fonts/mural)' ), nenhuma em dist/server."
}
