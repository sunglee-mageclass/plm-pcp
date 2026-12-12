#!/usr/bin/env bash
# DEPLOY 60º (11/dez) — LANÇAMENTO CONFIGURÁVEL (Cadastro › Atributos) + STATUS "Aprovado" / LACRADO / MODELISTA / MOLDE (banco + site) — funções comuns do kit.
# NÃO roda sozinho: os outros scripts fazem `. "$(dirname "$0")/lib-kit.sh"`.
# bash 3.2 do macOS: sem declare -A, sem mapfile, sem ${x,,}. Tudo com umask 077 (o que o kit grava só você lê).
# Molde: savepoints/deploy-ncm-cq-2026-12-11/kit (o kit do 59º: Passo 0/ida/volta/backup com banco, portão do site com cópia limpa, pino da ÁRVORE INTEIRA, .env efetivo, ganchos de ensaio).
# REGRA: nenhum md5 de função/arquivo fica escrito à mão nos scripts. Tudo vem de pins.txt (gerado por ./repin.sh a partir do TEXTO das migrations e dos inversos).
umask 077

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
MIG="$ROOT/supabase/migrations"
ROLL="$ROOT/supabase/rollback"
PINS_TXT="$KIT/pins.txt"
PASSO0_SQL="$KIT/passo0.sql"

BRANCH_ESPERADA="feat/lancamentos-atributo"
BASE59="40262103"   # commit do CÓDIGO do 59º (NCM só com 8 números + Expedição), que JÁ está em produção (Version ID abaixo). Tudo na árvore que o HEAD tem além disto = esta entrega (lista EXPECT do pins.txt).
                    # (babb040b = o commit do kit do 59º; difere de 40262103 só em savepoints/ — conferido: nenhum arquivo fora de savepoints/docs/.superpowers.)
# Version ID do 59º no ar (rollback do site = voltar a este; e é o que TEM de estar ATIVO antes de publicar este site)
VERSAO_59="3a50673e-a923-4a70-bde4-ecd6345269d3"
KIB_59_NO_AR=2540   # tamanho do Worker (gzip, medido pelo wrangler: 2539,71 KiB) do 59º no ar; limite do plano Free = 3072

# O PINO DO CÓDIGO É A ÁRVORE INTEIRA (não uma lista de caminhos, que esquece arquivo que afeta o build: .npmrc, patches/, scripts/, index.html, *.config.*...),
# MENOS o que comprovadamente NÃO vai para o site: savepoints/ (os kits de deploy), docs/ e .superpowers/ (documentos/planos locais). Só estas 3 exclusões.
# Arrays (e não string) para o pathspec ':(exclude)...' não sofrer word-splitting. Todos os `git diff/status/log` do kit usam estes arrays.
SITE_EXCLUI=( ':(exclude)savepoints' ':(exclude)docs' ':(exclude).superpowers' )
SITE_PATHSPEC=( . "${SITE_EXCLUI[@]}" )
# Só para o `git status` ANTES do build (árvore suja): src/routeTree.gen.ts é GERADO pelo build/vite; uma regeração local dele não muda o que sobe.
SITE_PATHSPEC_LOCAL=( "${SITE_PATHSPEC[@]}" ':(exclude)src/routeTree.gen.ts' )
SITE_PATHSPEC_TXT="a árvore inteira, menos savepoints/, docs/ e .superpowers/"

# Banco/host de PRODUÇÃO (ref do Supabase): o único que pode estar no .env e no bundle do site.
PROD_REF="ruinwcuabilumcspeyjk"
PROD_URL="https://${PROD_REF}.supabase.co"

# As 2 migrations desta entrega, NA ORDEM DA IDA (a SLM exige a tabela da Lançamento), e os inversos (LIFO = ordem inversa).
M_LANC="20261230100000_lancamento_opcoes"
M_SLM="20261230110000_status_lacrado_molde"
MIGS_IDA="$M_LANC $M_SLM"
# Todos os arquivos SQL desta entrega que o pins.txt fixa por md5 (FILE): as 2 idas, os 2 inversos neutros (_down) e os 2 _down_drop (SEPARADOS e opcionais).
ARQS_SQL="supabase/migrations/$M_LANC.sql supabase/migrations/$M_SLM.sql supabase/rollback/${M_LANC}_down.sql supabase/rollback/${M_LANC}_down_drop.sql supabase/rollback/${M_SLM}_down.sql supabase/rollback/${M_SLM}_down_drop.sql"

# Funções que ESTA entrega toca (assinaturas completas, como o pg_get_functiondef as enxerga)
FN_SEED="public._seed_tenant_defaults(uuid)"
FN_CATALOGO="public._relatorio_catalogo()"
FN_L_SALVAR="public.lancamento_opcao_salvar(uuid,text)"
FN_L_EXCLUIR="public.lancamento_opcao_excluir(uuid)"
FN_L_USO="public.lancamento_opcoes_uso()"
FN_S_CARD="public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)"
FN_S_DCOL="public._dashboard_colecao_core(date,date,text,uuid,uuid)"
FN_S_DPRO="public._dashboard_producao_core(date,date,text,uuid)"
FN_S_EXPO="public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)"
FN_S_REL="public._relatorio_dim_sql(text)"

# GANCHOS DE ENSAIO (só para testar o kit contra uma cópia/clone; NUNCA em produção): todos com o prefixo único KIT_ENSAIO_ e SÓ valem com KIT_ENSAIO=1 explícito. Com algum gancho definido sem
# KIT_ENSAIO=1 o script PARA (nada é trocado em silêncio). Com KIT_ENSAIO=1 aparece o aviso grande "MODO ENSAIO — não é produção". Os nomes antigos (DBURL_FILE, BKP_RAIZ, BUILD_DIR, ENV_ORIGEM, DB_DOCKER)
# NÃO valem mais para nada: uma variável genérica de outra ferramenta nunca muda o alvo deste kit.
# KIT_ENSAIO_PULA_DRYRUN (novo no 60º): o portão para ANTES do "wrangler deploy --dry-run" (passo 6/6): no ensaio o binário de deploy do Cloudflare nem é chamado.
KIT_ENSAIO_GANCHOS="KIT_ENSAIO_BUILD_DIR KIT_ENSAIO_DB_DOCKER KIT_ENSAIO_DBURL_FILE KIT_ENSAIO_BKP_RAIZ KIT_ENSAIO_ENV_ORIGEM KIT_ENSAIO_PULA_DRYRUN"

BKP_RAIZ="${KIT_ENSAIO_BKP_RAIZ:-$HOME/backup-lancamento-1112}"
# O BUILD NÃO É FEITO NA WORKTREE (a prévia 5190 fica no ar o tempo todo, vigiando src/ e o src/routeTree.gen.ts, que o build regera): o portão faz uma CÓPIA LIMPA do código no SITE_REF
# pinado (git worktree --detach), numa pasta FIXA fora do repositório (BUILD_DIR_FIXO), e builda/deploya DE LÁ. Fora do modo ensaio o portão SÓ mexe nesta pasta.
BUILD_DIR_FIXO="$HOME/deploy-build/lancamento-60"
BUILD_DIR="${KIT_ENSAIO_BUILD_DIR:-$BUILD_DIR_FIXO}"
MARCA_BUILD="kit-lancamento-60-marca"   # arquivo que o portão grava no git-dir da cópia de build (autoriza a remoção numa próxima rodada)

die() { echo "PARE: $*" >&2; exit 1; }


# Modo ensaio: vale SÓ com KIT_ENSAIO=1. Gancho definido sem isso = PARE. Imprime o aviso grande uma vez por execução (as chamadas aninhadas herdam KIT_ENSAIO_AVISO_FEITO).
MODO_ENSAIO=0
checa_modo_ensaio() {
  local g setados=""
  for g in $KIT_ENSAIO_GANCHOS; do
    [ -z "${!g:-}" ] || setados="$setados $g"
  done
  if [ "${KIT_ENSAIO:-}" = "1" ]; then
    MODO_ENSAIO=1
    if [ -z "${KIT_ENSAIO_AVISO_FEITO:-}" ]; then
      echo "################################################################################################"
      echo "##  MODO ENSAIO — NÃO É PRODUÇÃO.  (KIT_ENSAIO=1; ganchos definidos:${setados:- nenhum})"
      echo "##  O alvo (banco, pasta de build, backup, .env) pode estar trocado para testar o kit. Se você é o DONO"
      echo "##  fazendo o deploy de verdade: PARE, abra um terminal NOVO e rode sem KIT_ENSAIO."
      echo "################################################################################################"
      export KIT_ENSAIO_AVISO_FEITO=1
    fi
  else
    [ -z "$setados" ] || die "gancho(s) de ENSAIO definido(s) sem KIT_ENSAIO=1 (nomes:$setados): eles só valem no modo ensaio explícito e trocariam o alvo do kit em silêncio. Abra um terminal novo (ou rode 'unset' neles) e refaça."
    # NOMES ANTIGOS de gancho (receita dos kits irmãos): não valem mais e seriam ignorados em silêncio, deixando o script falar com a PRODUÇÃO. Só o AMBIENTE conta (compgen -e), não as variáveis internas deste lib.
    local antigos="" a
    for a in DBURL_FILE BUILD_DIR DB_DOCKER BKP_RAIZ ENV_ORIGEM; do
      if compgen -e | LC_ALL=C grep -qx "$a"; then antigos="$antigos $a"; fi
    done
    [ -z "$antigos" ] || die "nome(s) ANTIGO(s) de gancho definido(s) no ambiente (nomes:$antigos): este kit NÃO os usa mais e eles seriam ignorados — o script falaria com o banco de PRODUÇÃO. Para ensaio use KIT_ENSAIO=1 com KIT_ENSAIO_DBURL_FILE / KIT_ENSAIO_BKP_RAIZ / KIT_ENSAIO_BUILD_DIR; senão rode 'unset$antigos' (ou abra um terminal novo) e refaça."
  fi
}
checa_modo_ensaio
# No ENSAIO três ganchos são OBRIGATÓRIOS (sem eles o padrão cairia na produção: /tmp/dburl.txt, ~/backup-lancamento-1112, ~/deploy-build/lancamento-60). Chamado por db_init (todo script de banco) e por prepara_copia_de_build.
exige_ensaio_ganchos() {
  local g faltam=""
  [ "$MODO_ENSAIO" = "1" ] || return 0
  for g in KIT_ENSAIO_DBURL_FILE KIT_ENSAIO_BKP_RAIZ KIT_ENSAIO_BUILD_DIR; do
    [ -n "${!g:-}" ] || faltam="$faltam $g"
  done
  [ -z "$faltam" ] || die "MODO ENSAIO sem o(s) gancho(s) obrigatório(s):$faltam. Sem eles o script usaria os caminhos/banco de PRODUÇÃO (rótulo de ensaio falso). Defina os 3 (KIT_ENSAIO_DBURL_FILE, KIT_ENSAIO_BKP_RAIZ, KIT_ENSAIO_BUILD_DIR) ou rode sem KIT_ENSAIO."
}

md5f() { if command -v md5 >/dev/null 2>&1; then md5 -q "$1"; else md5sum "$1" | cut -d' ' -f1; fi; }
md5stdin() { if command -v md5 >/dev/null 2>&1; then md5 -q; else md5sum | cut -d' ' -f1; fi; }

# ---------------------------------------------------------------------------------------------------------------------
# Banco
# ---------------------------------------------------------------------------------------------------------------------
# O alvo é o banco de PRODUÇÃO? Análise ESTRITA da URL, sem mostrar nada dela, no mesmo caminho que o libpq lê (credenciais até o 1º "@" antes de qualquer "/"). Só vale:
#   (a) host db.<ref>.supabase.co (conexão direta), qualquer usuário; ou
#   (b) host *.pooler.supabase.com E usuário postgres.<ref> (pooler).
# O resto depois do "@" tem de ser host[:porta][/banco][?query] com caracteres simples; a query NÃO pode trazer host=, hostaddr=, port= nem service= (o libpq as obedece e trocariam o destino)
# nem "%" (chave codificada: %68ost=). Qualquer outra coisa (inclusive ref só na senha, no banco ou na query, ou host local) = NÃO (falha fechada). $1 = URL. Retorna 0/1; não imprime nada.
alvo_e_producao() {
  local u="$1" rest userinfo hostpart user host query=""
  case "$u" in postgres://*|postgresql://*) ;; *) return 1 ;; esac
  case "$u" in *$'\n'*|*$'\r'*) return 1 ;; esac
  rest="${u#*://}"
  case "$rest" in *@*) ;; *) return 1 ;; esac
  userinfo="${rest%%@*}"; hostpart="${rest#*@}"
  case "$userinfo" in */*) return 1 ;; esac
  user="${userinfo%%:*}"
  printf '%s' "$hostpart" | LC_ALL=C grep -Eq '^[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._-]*)?(\?[A-Za-z0-9._=&-]*)?$' || return 1
  host="${hostpart%%[:/?]*}"
  case "$hostpart" in *\?*) query="${hostpart#*\?}" ;; esac
  case "&$query" in *"&host="*|*"&hostaddr="*|*"&port="*|*"&service="*) return 1 ;; esac
  [ "$host" = "db.${PROD_REF}.supabase.co" ] && return 0
  if [ "$user" = "postgres.${PROD_REF}" ] && printf '%s' "$host" | LC_ALL=C grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.pooler\.supabase\.com$'; then return 0; fi
  return 1
}
# A URL cita o ref de produção em QUALQUER lugar (usuário, senha, host, banco, query)? Usada no ENSAIO, que não pode tocar em produção. $1 = URL. 0 = cita.
url_menciona_producao() { case "$1" in *"$PROD_REF"*) return 0 ;; esac; return 1; }

# URL do banco: arquivo da convenção do projeto (/tmp/dburl.txt). Fora do modo ensaio o alvo TEM de ser o banco de produção (ref no usuário ou no host); KIT_ENSAIO_DBURL_FILE só no modo ensaio.
db_init() {
  exige_ensaio_ganchos
  if [ "$MODO_ENSAIO" = "1" ]; then DBURL_FILE="$KIT_ENSAIO_DBURL_FILE"; else DBURL_FILE="/tmp/dburl.txt"; fi
  [ -r "$DBURL_FILE" ] || die "não consegui ler $DBURL_FILE (a URL do banco, convenção do projeto). Se o arquivo sumiu (o macOS pode limpar arquivo parado em /tmp), PARE e avise: nada foi feito, e a senha não deve ser colada em lugar nenhum."
  # PERMISSÃO = PARADA DURA (não só aviso): a URL tem a SENHA do banco e, com permissão aberta, outros usuários desta máquina a leem. A conferência roda no 1º script que lê o arquivo, ANTES de ler a URL
  # e de qualquer gravação/aplicação (db_init é a 1ª coisa de todo script de banco). As chamadas ANINHADAS (o passo0.sh que a ida.sh/volta.sh/volta-drop.sh/backup.sh chamam várias vezes) herdam
  # KIT_PERM_CONFERIDA e NÃO reconferem: uma ida NUNCA para no meio por causa disto. O arquivo NÃO é apagado nem se manda apagá-lo (há deploys na fila que o usam): só se corrige a permissão.
  local perm
  if [ "${KIT_PERM_CONFERIDA:-}" != "$DBURL_FILE" ]; then   # (o valor é o CAMINHO conferido: variável de outro arquivo/sessão não dispensa a conferência)
    perm=$(stat -f '%Lp' "$DBURL_FILE" 2>/dev/null || stat -c '%a' "$DBURL_FILE" 2>/dev/null || echo "?")
    case "$perm" in
      600|400) ;;
      *) die "$DBURL_FILE está com permissão $perm (a URL tem a SENHA do banco e outros usuários desta máquina podem lê-la). NADA foi feito. Rode:  chmod 600 $DBURL_FILE   e rode este script de novo. (NÃO apague o arquivo: ainda há deploys na fila que o usam.)" ;;
    esac
    export KIT_PERM_CONFERIDA="$DBURL_FILE"
  fi
  DB="$(cat "$DBURL_FILE")"
  [ -n "$DB" ] || die "$DBURL_FILE está vazio"
  export PGCONNECT_TIMEOUT=15   # sem rede o psql não pendura
  if [ "$MODO_ENSAIO" = "1" ]; then
    if url_menciona_producao "$DB"; then
      die "MODO ENSAIO, mas a URL em $DBURL_FILE cita o ref de PRODUÇÃO ($PROD_REF): o ensaio NUNCA toca em produção. Aponte KIT_ENSAIO_DBURL_FILE para o clone descartável."
    fi
  elif ! alvo_e_producao "$DB"; then
    die "o alvo ($(db_alvo_seguro "$DB")) NÃO é reconhecido como o banco de PRODUÇÃO (precisa ser o host db.$PROD_REF.supabase.co, ou *.pooler.supabase.com com o usuário postgres.$PROD_REF, sem host=/hostaddr=/port=/service= na query): não faço nada. Confira o conteúdo de $DBURL_FILE (sem colar a senha em lugar nenhum)."
  fi
  # Só o destino (host:porta/banco), SEM usuário nem senha: para você conferir ONDE o script vai agir.
  echo "banco alvo: $(db_alvo_seguro "$DB")$( [ "$MODO_ENSAIO" = "1" ] && echo '   [ENSAIO — não é produção]')"
}

# Destino de uma URL de banco sem credenciais. Só para URI postgres:// ou postgresql:// de UMA linha. Tira o esquema, a query ("?...") e tudo até o ÚLTIMO "@"
# (a senha pode ter "@", ":" ou "/"). Faz a limpeza nas 2 ordens (query antes do "@" e "@" antes da query): se não derem o MESMO resultado há "@" depois de um "?"
# (ambíguo: pode ser parte da senha) e nada é mostrado. O resultado só é impresso se for host[:porta][/banco] com caracteres simples; qualquer outra coisa
# = "formato não-URI; não mostro". Assim nunca vaza parte da senha.
db_alvo_seguro() {
  local nao="formato não-URI; não mostro" a b
  case "$1" in
    postgres://*|postgresql://*) ;;
    *) printf '%s' "$nao"; return 0 ;;
  esac
  case "$1" in *$'\n'*|*$'\r'*) printf '%s' "$nao"; return 0 ;; esac
  a="$(printf '%s' "$1" | sed -E 's#^[^:]+://##; s#[?].*$##; s#^.*@##')"
  b="$(printf '%s' "$1" | sed -E 's#^[^:]+://##; s#^.*@##; s#[?].*$##')"
  if [ "$a" = "$b" ] && printf '%s' "$a" | LC_ALL=C grep -Eq '^[A-Za-z0-9._-]+(:[0-9]+)?(/[A-Za-z0-9._-]*)?$'; then
    printf '%s' "$a"
  else
    printf '%s' "$nao"
  fi
}

# Lê o valor de uma linha "RESULTADO <chave> <valor>" da saída do Passo 0 (em $1 = saída inteira, $2 = chave)
resultado() { awk -v k="$2" '$1=="RESULTADO" && $2==k {print $3; exit}' <<<"$1"; }

# Confere, DEPOIS da ida, as listas de Lançamento por loja (só números do Passo 0, não toca no banco). Chamada pela ida.sh no fim. Argumentos:
#   $1 = estado da Lançamento ANTES da ida (ANTES/NEUTRA/DEPOIS)   $2 = a tabela lancamento_opcoes JÁ existia antes da ida? (t/f)
#   $3 = lojas sem a lista 1 a 5 ANTES de aplicar    $4 = total de opções ANTES de aplicar          (lidos do Passo 0 logo antes de aplicar)
#   $5 = lojas sem a lista 1 a 5 DEPOIS              $6 = lojas sem NENHUMA opção DEPOIS            $7 = total de opções DEPOIS     $8 = número de lojas
# SEMPRE: nenhuma loja pode ficar sem opção. 1ª ida de verdade (ANTES e a tabela NÃO existia): TODA loja nasce com a lista 1 a 5 (>= 5 x lojas). Ida refeita (a tabela já existia: volta + ida de novo,
# ou ida rodada de novo): a loja pode ter removido, ANTES, uma opção que não usava, então a contagem de lojas sem a lista 1 a 5 só pode FICAR IGUAL ou DIMINUIR (igual = só AVISO; AUMENTAR = erro:
# a ida não pode tirar a lista de ninguém) e o total de opções não pode DIMINUIR. Falta de número (leitura falhou) = erro (falha fechada).
confere_listas_lancamento() {
  local e1="$1" tab0="$2" sem0="${3:-}" opc0="${4:-}" sem1="${5:-}" semopc1="${6:-}" opc1="${7:-}" lojas1="${8:-}"
  [ "$semopc1" = "0" ] || die "${semopc1:-?} loja(s) ficaram SEM nenhuma opção de Lançamento (bloco P; o esperado é 0). NÃO publique o site; avise."
  local v
  for v in "$sem1" "$opc1" "$lojas1"; do
    case "$v" in ""|*[!0-9]*) die "não consegui ler os números das listas de Lançamento depois da ida (lojas sem a lista 1 a 5 = '$sem1', opções = '$opc1', lojas = '$lojas1'). NÃO publique o site; avise." ;; esac
  done
  if [ "$e1" = "ANTES" ] && [ "$tab0" = "f" ]; then
    [ "$sem1" = "0" ] || die "$sem1 loja(s) ficaram SEM a lista de Lançamento 1 a 5 (bloco P). NÃO publique o site; avise."
    [ "$opc1" -ge "$((lojas1 * 5))" ] || die "a tabela lancamento_opcoes tem $opc1 opção(ões) para $lojas1 loja(s): esperado pelo menos $((lojas1 * 5)) (1 a 5 por loja). NÃO publique o site; avise."
  else
    for v in "$sem0" "$opc0"; do
      case "$v" in ""|*[!0-9]*) die "não consegui ler as listas de Lançamento de ANTES da ida (lojas sem a lista 1 a 5 = '$sem0', opções = '$opc0'): sem esse número não dá para conferir a ida refeita. NÃO publique o site; avise." ;; esac
    done
    [ "$sem1" -le "$sem0" ] || die "a ida deixou MAIS lojas sem a lista de Lançamento 1 a 5 do que havia antes ($sem0 -> $sem1): a ida não pode tirar opção de ninguém. NÃO publique o site; avise."
    [ "$opc1" -ge "$opc0" ] || die "o total de opções de Lançamento DIMINUIU durante a ida ($opc0 -> $opc1): a ida não apaga opção. NÃO publique o site; avise."
    [ "$sem1" = "0" ] || echo "AVISO: $sem1 loja(s) não têm a lista 1 a 5 completa (já era assim antes da ida: removeram opções que não usavam). É normal numa ida refeita: cada loja segue com pelo menos 1 opção."
  fi
}

# ---------------------------------------------------------------------------------------------------------------------
# Leitura de md5 DO TEXTO das migrations e dos inversos (nada fixo neste kit). Só o repin.sh e o pins_ok usam: o resto do kit lê o pins.txt.
# ---------------------------------------------------------------------------------------------------------------------
# md5 de uma constante "<nome> constant text := '<md5>'" (as guardas das migrations do 59º). $1 = arquivo, $2 = nome (c_antes/c_depois)
const_do_arquivo() { sed -n -E "s/^[[:space:]]*$2[[:space:]]+constant text := '([0-9a-f]{32})';.*/\1/p" "$1" | head -1; }
# prosrc md5 de uma função LIDO DO TEXTO da migration (sem banco). prosrc = o texto entre `AS $function$` e `$function$;`, começando pela quebra de linha logo depois
# do `$function$` de abertura (igual ao que o Postgres guarda; provado contra o banco de teste). $1 = arquivo, $2 = nome da função (sem schema).
corpo_funcao() {
  awk -v nome="$2" '
    $0 ~ ("^CREATE OR REPLACE FUNCTION public\\." nome "\\(") { achou = 1; next }
    achou == 1 && $0 == "AS $function$" { dentro = 1; printf "\n"; next }
    dentro == 1 && $0 == "$function$;" { exit }
    dentro == 1 { print }
  ' "$1"
}
md5_prosrc_da_migration() {
  local f="$1" nome="$2" n
  n="$(corpo_funcao "$f" "$nome" | wc -l | tr -d ' ')"
  [ "$n" -gt 5 ] || die "$f: não achei o corpo da função $nome (formato da migration mudou?)"
  corpo_funcao "$f" "$nome" | md5stdin
}

# Linhas "<assinatura> <antes> <depois>" do bloco ACCEPTED-MD5 do cabeçalho de uma migration:
#   --   public.nome(args)   (comentário opcional)
#   --     ANTES  <md5> ...
#   --     DEPOIS <md5> ...
# $1 = arquivo.
cabecalho_accepted() {
  awk '
    /^-- =+ ACCEPTED-MD5/ { on = 1; next }
    on && /^-- =+$/ { on = 0 }
    on && /^--[[:space:]]+public\./ { s = $0; sub(/^--[[:space:]]+/, "", s); sub(/\).*$/, ")", s); sig = s; next }
    on && /^--[[:space:]]+ANTES[[:space:]]/ { a = $3; next }
    on && /^--[[:space:]]+DEPOIS[[:space:]]/ { printf "%s %s %s\n", sig, a, $3 }
  ' "$1"
}
# Linhas "<assinatura> <md5> [<md5>]" dos tuplos ('public.nome(args)', 'md5'[, 'md5']) das guardas (VALUES) de um arquivo SQL. $1 = arquivo.
tuplos_sig_md5() {
  sed -n -E "s/^[[:space:]]*\('(public\.[^']+)', '([0-9a-f]{32})'(, '([0-9a-f]{32})')?\).*/\1 \2 \4/p" "$1" | sed -E 's/ +$//'
}
# Linhas "<assinatura> <md5> <md5>" das guardas "v := md5(pg_get_functiondef(to_regprocedure('<sig>')));  IF ... NOT IN ('<a>', '<b>') THEN" de um arquivo SQL
# (a guarda da Lançamento para o seed e para o catálogo do Relatório). $1 = arquivo.
guarda_not_in() {
  sed -n -E \
    -e "s/.*to_regprocedure\('(public\.[^']+)'\)\)\);.*/SIG \1/p" \
    -e "s/.*NOT IN \('([0-9a-f]{32})', '([0-9a-f]{32})'\) THEN.*/IN \1 \2/p" "$1" |
  awk '$1 == "SIG" { sig = $2; next } $1 == "IN" && sig != "" { printf "%s %s %s\n", sig, $2, $3; sig = "" }'
}
# compara dois blocos de linhas; PARA com mensagem clara se diferirem. $1 = descrição, $2 e $3 = os blocos.
confere_igual() { [ "$2" = "$3" ] || { echo "Diferença em: $1" >&2; diff <(printf '%s\n' "$2") <(printf '%s\n' "$3") >&2 || true; die "$1: os md5 não batem entre os arquivos (ida × inverso fora de par)"; }; }

# Imprime as linhas FN/NOAR CANÔNICAS deste checkout, derivadas do TEXTO das migrations e dos inversos (e confere ida × inverso × _down_drop). O repin as grava; o pins_ok confere que
# o pins.txt ainda é igual a isto (ninguém editou o pins.txt à mão nem regerou uma migration depois do repin).
#   FN antes|depois|neutro <assinatura> <md5>     — as funções que esta entrega troca/cria (antes = produção hoje; depois = o que a ida deixa; neutro = o que o _down deixa nas RPCs novas)
#   NOAR prosrc|def <assinatura> <md5> <migration> — o que o 59º (já no ar) deixou e o Passo 0 prova em produção ("a base é mesmo o 59º")
deriva_pins() {
  local ml="$MIG/$M_LANC.sql" ms="$MIG/$M_SLM.sql" dl="$ROLL/${M_LANC}_down.sql" dld="$ROLL/${M_LANC}_down_drop.sql" ds="$ROLL/${M_SLM}_down.sql" dsd="$ROLL/${M_SLM}_down_drop.sql"
  local f sig a d n h g r t
  for f in "$ml" "$ms" "$dl" "$dld" "$ds" "$dsd"; do [ -f "$f" ] || die "arquivo ausente: ${f#$ROOT/}"; done

  # ---- Lançamento: seed + catálogo do Relatório (cabeçalho da ida = guarda da ida = guarda do inverso)
  h="$(cabecalho_accepted "$ml")"
  [ "$(printf '%s\n' "$h" | grep -c '^public\.')" = "2" ] || die "$M_LANC: o bloco ACCEPTED-MD5 do cabeçalho deveria ter 2 funções (seed e catálogo do Relatório); achei: $(printf '%s' "$h" | grep -c '^public\.')"
  confere_igual "$M_LANC (cabeçalho × guarda da ida)" "$h" "$(guarda_not_in "$ml")"
  confere_igual "$M_LANC (cabeçalho × guarda do _down)" "$h" "$(guarda_not_in "$dl")"
  while read -r sig a d; do
    case "$sig" in "$FN_SEED"|"$FN_CATALOGO") ;; *) die "$M_LANC: função inesperada no cabeçalho ACCEPTED-MD5: $sig" ;; esac
  done <<<"$h"
  # ---- Lançamento: as 3 RPCs novas (depois + neutro, do _down; o _down_drop tem de repetir o neutro)
  r="$(tuplos_sig_md5 "$dl")"
  [ "$(printf '%s\n' "$r" | grep -c '^public\.')" = "3" ] || die "$M_LANC: o _down deveria ter 3 tuplos (as 3 RPCs: sig, depois, neutro)"
  t="$(tuplos_sig_md5 "$dld")"
  [ "$(printf '%s\n' "$t" | grep -c '^public\.')" = "3" ] || die "$M_LANC: o _down_drop deveria ter 3 tuplos (as 3 RPCs: sig, neutro)"
  confere_igual "$M_LANC (neutro do _down × _down_drop)" "$(printf '%s\n' "$r" | awk '{print $1, $3}')" "$(printf '%s\n' "$t" | awk '{print $1, $2}')"
  # ---- Status/Lacrado/Molde: as 5 funções (cabeçalho = guarda da ida = guarda do _down; o _down_drop repete o antes)
  g="$(cabecalho_accepted "$ms")"
  [ "$(printf '%s\n' "$g" | grep -c '^public\.')" = "5" ] || die "$M_SLM: o bloco ACCEPTED-MD5 do cabeçalho deveria ter 5 funções; achei: $(printf '%s\n' "$g" | grep -c '^public\.')"
  confere_igual "$M_SLM (cabeçalho × guarda da ida)" "$g" "$(tuplos_sig_md5 "$ms")"
  confere_igual "$M_SLM (cabeçalho × guarda do _down)" "$g" "$(tuplos_sig_md5 "$ds")"
  confere_igual "$M_SLM (antes do cabeçalho × _down_drop)" "$(printf '%s\n' "$g" | awk '{print $1, $2}')" "$(tuplos_sig_md5 "$dsd")"
  while read -r sig a d; do
    case "$sig" in "$FN_S_CARD"|"$FN_S_DCOL"|"$FN_S_DPRO"|"$FN_S_EXPO"|"$FN_S_REL") ;; *) die "$M_SLM: função inesperada no cabeçalho ACCEPTED-MD5: $sig" ;; esac
  done <<<"$g"

  while read -r sig a d; do echo "FN antes $sig $a"; echo "FN depois $sig $d"; done <<<"$h"
  while read -r sig a d; do echo "FN depois $sig $a"; echo "FN neutro $sig $d"; done <<<"$r"
  while read -r sig a d; do echo "FN antes $sig $a"; echo "FN depois $sig $d"; done <<<"$g"

  # ---- NOAR: o que o 59º (NCM só 8 números; já em produção) deixa — prova de que a base é o 59º
  local m59a="20261229100000_ncm_oito_digitos" m59c="20261229120000_ncm_exemplo_api" m59d="20261229130000_ncm_replicar_so_valido" x
  for x in "$MIG/$m59a.sql" "$MIG/$m59c.sql" "$MIG/$m59d.sql"; do [ -f "$x" ] || die "migration do 59º ausente neste checkout: ${x#$ROOT/}"; done
  n="$(md5_prosrc_da_migration "$MIG/$m59a.sql" fn_ncm_oito_digitos)" || exit 1
  echo "NOAR prosrc public.fn_ncm_oito_digitos() $n $m59a"
  a="$(const_do_arquivo "$MIG/$m59c.sql" c_depois)"; [ -n "$a" ] || die "$m59c: não achei c_depois (md5) na migration"
  echo "NOAR def public._integracao_exemplo(text[],integer) $a $m59c"
  a="$(const_do_arquivo "$MIG/$m59d.sql" c_depois)"; [ -n "$a" ] || die "$m59d: não achei c_depois (md5) na migration"
  echo "NOAR def public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer) $a $m59d"
}

# ---------------------------------------------------------------------------------------------------------------------
# pins.txt = a versão APROVADA (gerada por ./repin.sh depois da revisão final): SITE_REF, FILE (6: 2 idas + 2 _down + 2 _down_drop), EXPECT (lista exata dos arquivos da
# árvore em relação ao 59º), FN (md5 das funções que a entrega toca) e NOAR (md5 do que o 59º deixou no ar e o Passo 0 prova).
# ---------------------------------------------------------------------------------------------------------------------
site_ref() { awk '$1=="SITE_REF"{print $2; exit}' "$PINS_TXT"; }
expect_dos_pins() { awk '$1=="EXPECT"{print $2}' "$PINS_TXT" | LC_ALL=C sort; }
pins_fn_noar() { grep -E '^(FN|NOAR) ' "$PINS_TXT"; }

# md5 de um FILE do pins.txt por caminho relativo (vazio se não houver)
pin_do_file() { awk -v f="$1" '$1=="FILE" && $2==f {print $3; exit}' "$PINS_TXT"; }

pins_ok() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final)"
  [ -n "$(site_ref)" ] || die "pins.txt sem SITE_REF (rode ./repin.sh)"
  local rel pin nfile=0
  for rel in $ARQS_SQL; do
    pin="$(pin_do_file "$rel")"
    [ -n "$pin" ] || die "pins.txt não tem linha FILE para $rel (rode ./repin.sh)"
    [ -f "$ROOT/$rel" ] || die "arquivo ausente: $rel"
    [ "$(md5f "$ROOT/$rel")" = "$pin" ] || die "$rel difere da versão aprovada em pins.txt (md5 esperado $pin) — o SQL foi mudado depois da aprovação: o controlador roda ./repin.sh após a revisão"
    nfile=$((nfile + 1))
  done
  [ "$(grep -c '^FILE ' "$PINS_TXT")" = "$nfile" ] || die "pins.txt deve ter exatamente $nfile linhas FILE (as 2 migrations, os 2 _down e os 2 _down_drop); rode ./repin.sh"
  [ "$(grep -c '^EXPECT ' "$PINS_TXT")" -ge 1 ] || die "pins.txt sem linhas EXPECT (rode ./repin.sh)"
  # FN/NOAR = md5 lidos do TEXTO das migrations: o pins.txt tem de ser IGUAL ao que o texto de agora dá (ninguém editou o pins.txt à mão)
  local want got
  want="$(deriva_pins)" || exit 1
  got="$(pins_fn_noar || true)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre as linhas FN/NOAR do pins.txt (>) e o que o texto das migrations dá hoje (<):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "as linhas FN/NOAR do pins.txt não batem com o texto das migrations: rode ./repin.sh (o controlador)"
  fi
}

# Um arquivo versionado tem de ter o md5 que o pins.txt guarda (FILE <caminho relativo> <md5>). Usado no SQL que o script está prestes a APLICAR
# (a ida/volta conferem de novo logo antes do psql, depois da espera do SIM; a volta não passa pelo preflight do git).
confere_file_pin() {
  local rel="$1" pin
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final)"
  pin="$(pin_do_file "$rel")"
  [ -n "$pin" ] || die "pins.txt não tem linha FILE para $rel"
  [ -f "$ROOT/$rel" ] || die "arquivo ausente: $rel"
  [ "$(md5f "$ROOT/$rel")" = "$pin" ] || die "$rel difere da versão aprovada em pins.txt (md5 esperado $pin) — NÃO aplico SQL que ninguém revisou"
}

# Blob que o Passo 0 recebe em `-v pins=...`: uma linha por pino "<TAG>|<tipo>|<assinatura>|<md5>|<migration>". Sem md5 escrito à mão em lugar nenhum.
pins_blob() {
  awk '$1=="FN"   {printf "FN|%s|%s|%s|\n", $2, $3, $4}
       $1=="NOAR" {printf "NOAR|%s|%s|%s|%s\n", $2, $3, $4, $5}' "$PINS_TXT"
}

# md5 de um FN do pins.txt (tipo + assinatura)
fn_do_pin() { awk -v k="$1" -v s="$2" '$1=="FN" && $2==k && $3==s {print $4; exit}' "$PINS_TXT"; }

# Nome da função (sem schema nem argumentos) de uma assinatura "public.nome(args)"
nome_da_funcao() { local s="${1#public.}"; printf '%s' "${s%%(*}"; }

# ---------------------------------------------------------------------------------------------------------------------
# git
# ---------------------------------------------------------------------------------------------------------------------
# Lista (ordenada) dos arquivos da ÁRVORE (tudo, menos savepoints/, docs/ e .superpowers/ = SITE_PATHSPEC) que o HEAD tem de diferente do 59º.
diff_site_do_59() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE59" HEAD -- "${SITE_PATHSPEC[@]}" | LC_ALL=C sort; }
confere_expect() {
  local want got
  want="$(expect_dos_pins)"; got="$(diff_site_do_59)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre a lista EXPECT do pins.txt (<) e o que o HEAD tem além do 59º (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "a lista de arquivos do site mudou desde a revisão (ou o HEAD não é o revisado): o controlador roda ./repin.sh após a revisão — nada foi aplicado nem publicado"
  fi
}
# Lista (uma por linha, sem .sql) as migrations que o HEAD tem além do 59º (LIÇÃO DO INCIDENTE DO 54º: o Passo 0 PROVA que não há outra migration pendente).
migrations_alem_do_59() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE59" HEAD -- supabase/migrations | sed 's#.*/##; s#\.sql$##' | LC_ALL=C sort; }
# O que o HEAD tem de DIFERENTE do 59º em supabase/ (migrations, inversos, consultas, config...) é EXATAMENTE as 2 migrations + os 4 inversos desta entrega (todos
# "A" = adicionados). Qualquer outra migration (nova OU alterada) = PARE: não se aplica banco no escuro.
confere_supabase_so_esta_frente() {
  local got want rel
  got="$(git -c core.quotepath=off -C "$ROOT" diff --name-status "$BASE59" HEAD -- supabase | LC_ALL=C sort)"
  want="$(for rel in $ARQS_SQL; do printf 'A\t%s\n' "$rel"; done | LC_ALL=C sort)"
  if [ "$got" != "$want" ]; then
    echo "Diferença em supabase/ contra o 59º ($BASE59): esperado (<) x achado (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "supabase/ do HEAD difere do 59º em algo além das 2 migrations e dos 4 inversos desta entrega: há migration a mais (ou a menos) — não aplique no escuro"
  fi
  local lista esperada
  lista="$(migrations_alem_do_59 | tr '\n' ' ' | sed 's/ $//')"; esperada="$(printf '%s\n' $MIGS_IDA | LC_ALL=C sort | tr '\n' ' ' | sed 's/ $//')"
  [ "$lista" = "$esperada" ] || die "as migrations do HEAD além do 59º são ($lista), esperado ($esperada): não aplique no escuro"
}

# Conferência pelo GIT (o banco não tem tabela de controle). Roda ANTES de tocar no banco (Passo 0/ida) e no portão do site.
confere_git() {
  [ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "branch errada (esperava $BRANCH_ESPERADA)"
  local sujos; sujos="$(git -C "$ROOT" status --porcelain -- "${SITE_PATHSPEC_LOCAL[@]}")"
  [ -z "$sujos" ] || { printf 'Arquivos alterados/novos (não versionados = "??") neste checkout:\n%s\n' "$sujos" >&2; die "a worktree tem arquivo alterado ou não versionado fora de savepoints/docs/.superpowers (lista acima; src/routeTree.gen.ts é gerado e não conta). Arquivo \"??\" que não é do projeto: MOVA para fora da worktree (mv <arquivo> ~/) e refaça. Arquivo versionado alterado: NÃO commite, cole a lista para o controlador"; }
  git -C "$ROOT" merge-base --is-ancestor "$BASE59" HEAD || die "o código do 59º ($BASE59, NCM + Expedição) não é ancestral deste HEAD: este checkout não contém o que está no ar — publicar este site o DESFARIA"
  pins_ok
  local ref; ref="$(site_ref)"
  git -C "$ROOT" rev-parse --verify -q "${ref}^{commit}" >/dev/null || die "o SITE_REF $ref do pins.txt não existe neste checkout — nada foi aplicado nem publicado"
  git -C "$ROOT" merge-base --is-ancestor "$ref" HEAD || die "o SITE_REF $ref não é ancestral (nem igual) ao HEAD — nada foi aplicado nem publicado"
  git -C "$ROOT" diff --quiet "$ref" HEAD -- "${SITE_PATHSPEC[@]}" \
    || die "o código do site mudou depois do commit revisado ($ref): o controlador roda ./repin.sh após a revisão — nada foi aplicado nem publicado"
  confere_expect
  confere_supabase_so_esta_frente
}

# Preflight do Passo 0 / ida / portão: git + mensagem de OK com os números.
preflight_git() {
  confere_git
  local ref; ref="$(site_ref)"
  echo "OK git: o código do 59º ($BASE59) está contido; o HEAD só acrescenta as 2 migrations desta entrega (+ 4 inversos) e os $(grep -c '^EXPECT ' "$PINS_TXT") arquivos da lista EXPECT; md5 dos 6 SQL conferem com pins.txt; código = o revisado ($ref)."
  echo "     migrations entre o 59º ($BASE59) e o código revisado ($ref): $(migrations_alem_do_59 | tr '\n' ' ' | sed 's/ $//') — exatamente estas 2; nenhuma outra pendente (nem alterada) em supabase/."
  printf '     md5 das funções (lidos do TEXTO das migrations, via pins.txt): seed %.8s… -> %.8s… | salvar_card %.8s… -> %.8s… | exportar %.8s… -> %.8s…\n' \
    "$(fn_do_pin antes "$FN_SEED")" "$(fn_do_pin depois "$FN_SEED")" "$(fn_do_pin antes "$FN_S_CARD")" "$(fn_do_pin depois "$FN_S_CARD")" \
    "$(fn_do_pin antes "$FN_S_EXPO")" "$(fn_do_pin depois "$FN_S_EXPO")"
}

# Roda o Passo 0 (SQL só leitura) passando os md5 do pins.txt. Saída inteira em stdout; erro de conexão/SQL = exit != 0.
roda_passo0() {
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -v "pins=$(pins_blob)" -f "$PASSO0_SQL"
}

# ---------------------------------------------------------------------------------------------------------------------
# Aplicação de SQL e relatórios
# ---------------------------------------------------------------------------------------------------------------------
# Relógio com fração de segundo (perl vem com o macOS) e diferença em segundos.
agora_s() { perl -MTime::HiRes=time -e 'printf "%.3f\n", time' 2>/dev/null || date +%s; }
dur_s() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.2f", b - a }'; }

# Aplica um arquivo SQL (migration/inverso) com ON_ERROR_STOP (fora de transação: cada migration tem BEGIN/COMMIT próprio); guarda o log; mostra os NOTICE; MEDE o tempo
# (DURACAO_ULTIMA, em segundos; também vai para o log); explica 55P03/40P01.
aplica_sql() {
  local arq="$1" nome="$2" log="$3" tmp rc t0 t1
  echo; echo ">>> aplicando $nome"
  tmp="$(mktemp "${TMPDIR:-/tmp}/lanc-aplica.XXXXXX")"
  t0="$(agora_s)"
  set +e
  # (a tela esconde os avisos de rotina "já existe / não existe, skipping" e as linhas LOCATION; o LOG ($tmp, depois $log) guarda tudo)
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$arq" 2>&1 | tee "$tmp" | { grep -v -E '(already exists|does not exist), skipping|^LOCATION:' || true; }
  rc="${PIPESTATUS[0]}"
  set -e
  t1="$(agora_s)"; DURACAO_ULTIMA="$(dur_s "$t0" "$t1")"
  cat "$tmp" >> "$log"
  if [ "$rc" -eq 0 ]; then
    echo "DURACAO $nome ${DURACAO_ULTIMA}s" >> "$log"
    echo "<<< $nome OK (levou ${DURACAO_ULTIMA} s)"
    LOG_ULTIMO="$tmp"
  else
    if grep -q -E '55P03|40P01' "$tmp"; then
      echo "55P03/40P01 = NADA mudou nesta migration (trava de tempo/deadlock): rode o script de novo — o que já passou o script pula. (horário calmo)" >&2
    else
      echo "Erro fora de 55P03/40P01 = PARE e avise (não tente de novo no escuro). Log: $log" >&2
    fi
    rm -f "$tmp"
    exit 1
  fi
}

# Igual ao aplica_sql, mas com a CONFIRMAÇÃO de apagar dado dos _down_drop: copia o arquivo (JÁ conferido contra o pins.txt pelo chamador) para um temporário com a linha
# `SET LOCAL <guc> = 'sim';` logo depois do `BEGIN;` (é o que o cabeçalho de cada _down_drop manda; vale também atrás do pooler, onde PGOPTIONS pode não passar).
# $1 = arquivo, $2 = nome, $3 = log, $4 = nome da GUC (ex.: app.confirmo_apagar_lacrado_molde).
aplica_sql_com_guc() {
  local arq="$1" nome="$2" log="$3" guc="$4" tmp2 n
  tmp2="$(mktemp "${TMPDIR:-/tmp}/lanc-guc.XXXXXX")"
  awk -v g="$guc" '{ print } !feito && $0 == "BEGIN;" { print "SET LOCAL " g " = \047sim\047;"; feito = 1 }' "$arq" > "$tmp2"
  n="$(grep -c "^SET LOCAL $guc = 'sim';$" "$tmp2" || true)"
  [ "$n" = "1" ] || { rm -f "$tmp2"; die "não consegui inserir a confirmação ($guc) no SQL (o arquivo não tem a linha BEGIN; esperada)"; }
  aplica_sql "$tmp2" "$nome (com a confirmação $guc)" "$log"
  rm -f "$tmp2"
}


# Só o TEXTO dos NOTICE de um log do psql (VERBOSITY=verbose: "psql:<arquivo>:<linha>: NOTICE:  00000: <mensagem>"), filtrando pelas mensagens que começam com os prefixos dados
# (regex ERE; ex.: "lancamento_opcoes"). $1 = arquivo de log, $2 = regex do prefixo.
notices_de() {
  { grep -E 'NOTICE:' "$1" || true; } | sed -E 's/.*NOTICE:[[:space:]]+[0-9A-Z]+:[[:space:]]*//' | { grep -E "^($2)" || true; }
}

# Mostra a saída do Passo 0 quando ele falha: as últimas 40 linhas E as linhas que explicam o motivo (INESPERADO / achado), que a cauda pode cortar.
mostra_falha_passo0() {
  printf '%s\n' "$1" | tail -n 40
  if grep -q -E 'INESPERADO|achado' <<<"$1"; then
    echo
    echo "--- linhas fora do esperado (INESPERADO / achado) ---"
    grep -E 'INESPERADO|achado' <<<"$1" | cut -c1-260 | head -30 || true
  fi
}

# Modo e alvo desta execução, como o backup.sh os grava no marcador: modo = ensaio|producao; alvo = host:porta/banco SEM usuário nem senha (db_alvo_seguro). URL de formato estranho = PARE.
modo_atual() { if [ "$MODO_ENSAIO" = "1" ]; then printf 'ensaio'; else printf 'producao'; fi; }
alvo_para_marca() {
  local a; a="$(db_alvo_seguro "$DB")"
  case "$a" in formato*) die "não consigo identificar o alvo do banco (formato não-URI): sem alvo não há como casar backup e ida" ;; esac
  printf '%s' "$a"
}
# O marcador $1 (OK-COMPLETO/OK-SEM-DUMP) tem as linhas "modo <modo>" e "alvo <alvo>" IGUAIS a $2 e $3? 0 = sim (marcador antigo/sem as linhas = não).
marcador_confere() {
  local m a
  m="$(sed -n 's/^modo //p' "$1" 2>/dev/null | head -1)"; a="$(sed -n 's/^alvo //p' "$1" 2>/dev/null | head -1)"
  [ -n "$m" ] && [ -n "$a" ] && [ "$m" = "$2" ] && [ "$a" = "$3" ]
}
# O banco lido pelo psql e o banco do pg_dump (container) são o MESMO? $1 e $2 = "banco/system_identifier" de cada lado; vazio ou diferente = não.
mesmo_banco() { [ -n "$1" ] && [ -n "$2" ] && [ "$1" = "$2" ]; }
# Backup MAIS RECENTE (por mtime) com menos de 6h, com marcador de conferência OK-* E com o MESMO modo e o MESMO alvo desta execução (backup de outro banco/modo não vale); imprime a pasta (vazio se não houver)
backup_recente() {
  local f best="" modo alvo ignorados=0
  [ -d "$BKP_RAIZ" ] || return 0
  modo="$(modo_atual)"; alvo="$(alvo_para_marca)"
  while IFS= read -r f; do
    if ! marcador_confere "$f" "$modo" "$alvo"; then ignorados=$((ignorados + 1)); continue; fi
    if [ -z "$best" ] || [ "$f" -nt "$best" ]; then best="$f"; fi
  done < <(find "$BKP_RAIZ" \( -name 'OK-COMPLETO' -o -name 'OK-SEM-DUMP' \) -mmin -360 2>/dev/null)
  [ "$ignorados" -eq 0 ] || echo "AVISO: ignorei $ignorados marcador(es) de backup que NÃO são deste modo ($modo) e deste alvo ($alvo)." >&2
  [ -z "$best" ] || dirname "$best"
}

# ---------------------------------------------------------------------------------------------------------------------
# Cópia limpa para o build (a prévia 5190 não pode ser perturbada)
# ---------------------------------------------------------------------------------------------------------------------
# Pasta do checkout PRINCIPAL do projeto (o que tem o .env de produção): o pai do git-common-dir.
principal_dir() { dirname "$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || git -C "$ROOT" rev-parse --git-common-dir)"; }
# .env de origem (o do projeto principal) — KIT_ENSAIO_ENV_ORIGEM só no modo ensaio.
env_origem() { printf '%s' "${KIT_ENSAIO_ENV_ORIGEM:-$(principal_dir)/.env}"; }

# ANTES de `git worktree remove --force` numa pasta: só vale para a cópia de build DESTE kit. $1 = caminho real. PARA se: (a) fora do modo ensaio não for EXATAMENTE a pasta fixa do kit; (b) for esta
# worktree, o checkout principal ou uma pasta que CONTÉM uma delas; (c) não for uma worktree registrada deste repositório; (d) tiver um ramo (a cópia do kit é sempre HEAD destacado); (e) não tiver a
# marca que o próprio portão gravou ao criá-la (no git-dir da worktree, fora da árvore). Qualquer outra worktree conhecida (lancamentos-atributo, as outras do projeto...) cai em (d)/(e) e NUNCA é removida.
confere_build_dir_removivel() {
  local real="$1" raiz principal fixo gd
  raiz="$(cd "$ROOT" && pwd -P)"; principal="$(cd "$(principal_dir)" && pwd -P)"
  if [ "$MODO_ENSAIO" != "1" ]; then
    mkdir -p "$(dirname "$BUILD_DIR_FIXO")"
    fixo="$(cd "$(dirname "$BUILD_DIR_FIXO")" && pwd -P)/$(basename "$BUILD_DIR_FIXO")"
    [ "$real" = "$fixo" ] || die "recuso remover $real: fora do modo ensaio o portão só mexe em $fixo"
  fi
  [ "$real" != "$raiz" ] && [ "$real" != "$principal" ] || die "recuso remover $real: é esta worktree ou o checkout principal do projeto"
  case "$raiz/" in "$real"/*) die "recuso remover $real: ele CONTÉM esta worktree ($raiz)" ;; esac
  case "$principal/" in "$real"/*) die "recuso remover $real: ele CONTÉM o checkout principal ($principal)" ;; esac
  git -C "$ROOT" worktree list --porcelain | grep -qxF "worktree $real" || die "recuso remover $real: não é uma worktree registrada deste repositório"
  if git -C "$real" symbolic-ref -q HEAD >/dev/null 2>&1; then
    die "recuso remover $real: a worktree está num RAMO (a cópia de build do kit é sempre HEAD destacado) — é uma worktree de trabalho de alguém"
  fi
  gd="$(git -C "$real" rev-parse --absolute-git-dir 2>/dev/null)" || die "recuso remover $real: não consegui ler o git-dir dela"
  [ -f "$gd/$MARCA_BUILD" ] || die "recuso remover $real: ela não tem a marca do kit ($MARCA_BUILD): não foi o portão que a criou"
}

# Cria (ou recria) a cópia limpa do código no SITE_REF em $BUILD_DIR: `git worktree add --detach`. Se a pasta já é a cópia do kit de uma rodada anterior, é removida com
# `git worktree remove --force` (tem dist/, node_modules e .env soltos) DEPOIS de confere_build_dir_removivel; pasta que EXISTE e NÃO é worktree deste repositório = PARE (não apago o que não conheço).
prepara_copia_de_build() {
  local full parent real
  exige_ensaio_ganchos   # no ensaio KIT_ENSAIO_BUILD_DIR é obrigatório (senão recriaria a cópia REAL ~/deploy-build/lancamento-60)
  full="$(git -C "$ROOT" rev-parse "$(site_ref)^{commit}")"
  parent="$(dirname "$BUILD_DIR")"
  mkdir -p "$parent" && chmod 700 "$parent" 2>/dev/null || true
  real="$(cd "$parent" && pwd -P)/$(basename "$BUILD_DIR")"
  if [ "$MODO_ENSAIO" != "1" ]; then
    # fora do ensaio a pasta é SEMPRE a fixa (confere_build_dir_removivel repete a checagem antes de remover)
    [ "$real" = "$(cd "$(dirname "$BUILD_DIR_FIXO")" && pwd -P)/$(basename "$BUILD_DIR_FIXO")" ] || die "a pasta de build ($real) não é a pasta fixa do kit ($BUILD_DIR_FIXO)"
  fi
  if git -C "$ROOT" worktree list --porcelain | grep -qxF "worktree $real"; then
    confere_build_dir_removivel "$real"
    echo "A cópia de build $real já existe de uma rodada anterior: removendo (git worktree remove --force) e recriando."
    git -C "$ROOT" worktree remove --force "$real" || die "não consegui remover a worktree $real (git worktree remove --force)"
  elif [ -e "$real" ]; then
    die "$real existe e NÃO é uma worktree deste repositório: mova ou apague você mesmo (não apago pasta que não conheço) e refaça o portão"
  fi
  git -C "$ROOT" worktree prune
  if ! WT_ERRO="$(git -C "$ROOT" worktree add --detach "$real" "$full" 2>&1)"; then
    printf '%s\n' "$WT_ERRO" >&2
    die "git worktree add --detach $real $full falhou (saída acima)"
  fi
  # marca do kit no git-dir da worktree (fora da árvore: não suja o git status); é ela que autoriza a remoção numa próxima rodada
  printf 'cópia de build do kit do 60o (portao-site.sh) criada em %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$(git -C "$real" rev-parse --absolute-git-dir)/$MARCA_BUILD"
  BUILD_DIR_REAL="$real"
  [ "$(git -C "$real" rev-parse HEAD)" = "$full" ] || die "a cópia de build não está no SITE_REF $full"
  [ -z "$(git -C "$real" status --porcelain)" ] || die "a cópia de build recém-criada não está limpa (?)"
}

# ---------------------------------------------------------------------------------------------------------------------
# Conferências do ambiente do portão do site (molde do kit da Ficha Técnica)
# ---------------------------------------------------------------------------------------------------------------------
# Avisa (sem bloquear) se um arquivo com segredo (.env, URL do banco) está com permissão diferente de 600/400. $1 = caminho.
avisa_perm_segredo() {
  local f="$1" perm
  [ -f "$f" ] || return 0
  perm=$(stat -f '%Lp' "$f" 2>/dev/null || stat -c '%a' "$f" 2>/dev/null || echo "?")
  case "$perm" in
    600|400) ;;
    *) echo "!!!!!!!! AVISO: $f está com permissão $perm — tem a chave de serviço do Supabase e a URL do banco com a SENHA; outros usuários desta máquina podem lê-lo."
       echo "!!!!!!!! Rode agora (não bloqueia o portão):  chmod 600 \"$f\"" ;;
  esac
  return 0
}

# Arquivos .env que o vite carregaria POR CIMA do .env no build de produção (e poderiam trocar o host do Supabase) = PARE. $1 = pasta do projeto.
confere_env_extras() {
  local d="$1" f
  for f in .env.local .env.production .env.production.local; do
    [ ! -e "$d/$f" ] || die "existe $d/$f: o vite o carrega no build de produção e pode trocar o host do Supabase do bundle. Mova ou apague esse arquivo (ele é local, não vai para o git) e refaça o portão."
  done
}
# Variáveis exportadas no shell vencem o .env no build do vite (o vite copia toda VITE_* do ambiente, até vazia): qualquer VITE_SUPABASE_* (ou SUPABASE_URL)
# exportada pode apontar o bundle para outro banco = PARE. Testa "exportada" (mesmo vazia), não "não vazia". Só os NOMES são listados, nunca os valores.
confere_env_do_shell() {
  local nomes
  nomes="$(compgen -e | LC_ALL=C grep -E '^(VITE_SUPABASE_[A-Za-z0-9_]*|SUPABASE_URL)$' | LC_ALL=C sort | tr '\n' ' ' || true)"
  [ -z "$nomes" ] || die "exportada(s) neste shell (mesmo vazia): ${nomes% }. Elas vencem o .env no build e podem apontar o bundle para outro banco — abra um terminal novo (ou rode 'unset' nelas) e refaça"
}
# Rede de segurança depois do build: o bundle do cliente não pode citar o banco/serviço LOCAL (127.0.0.1 / localhost:54xxx). $1 = pasta dist/client.
confere_dist_sem_local() {
  # Só HOST:PORTA do banco/API local (porta 54xxx). Citar "127.0.0.1"/"localhost" sozinho é legítimo (o app tem listas de host de desenvolvimento) e não conta.
  if grep -rEqs '(127\.0\.0\.1|localhost|\[::1\]|host\.docker\.internal):54[0-9]{3}' "$1"; then
    echo "Ocorrências (arquivo:trecho):" >&2
    grep -rEos '.{0,40}(127\.0\.0\.1|localhost|\[::1\]|host\.docker\.internal):54[0-9]{3}.{0,40}' "$1" 2>/dev/null | head -5 | cut -c1-200 >&2 || true
    die "o bundle do cliente cita 127.0.0.1:54xxx / localhost:54xxx (banco local): o build pegou uma configuração de desenvolvimento — NÃO publique; confira o .env e as variáveis do shell e refaça"
  fi
}

# Valor EFETIVO de uma variável do .env (como o vite/dotenv a lê): a ÚLTIMA atribuição `NOME=valor` (aceita `export NOME=` e espaços em volta do `=`),
# sem espaços das pontas e CR; valor entre aspas = o que está dentro das aspas; sem aspas = até um ` #comentário`. Imprime vazio se não houver atribuição.
# $1 = arquivo, $2 = nome. (Nunca imprima o valor de uma variável SECRETA: esta é usada só para VITE_SUPABASE_URL, que é pública.)
valor_do_env() {
  local linha v
  linha="$(grep -E "^[[:space:]]*(export[[:space:]]+)?$2[[:space:]]*=" "$1" | tail -1 | tr -d '\r' || true)"
  [ -n "$linha" ] || return 0
  v="${linha#*=}"
  v="$(printf '%s' "$v" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  case "$v" in
    \"*) v="${v#\"}"; v="${v%%\"*}" ;;
    \'*) v="${v#\'}"; v="${v%%\'*}" ;;
    *)   v="$(printf '%s' "$v" | sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//')" ;;
  esac
  printf '%s' "$v"
}
# O .env tem de ter, como valor EFETIVO (última atribuição) de VITE_SUPABASE_URL, EXATAMENTE a URL de produção — não basta o host aparecer em qualquer
# lugar do arquivo (num comentário, em outra variável, ou antes de uma 2ª atribuição que vence). $1 = arquivo .env.
confere_env_url_exata() {
  local v
  v="$(valor_do_env "$1" VITE_SUPABASE_URL)"
  [ -n "$v" ] || die "o .env não define VITE_SUPABASE_URL (o bundle do site precisa dela): esperado exatamente $PROD_URL"
  if [ "$v" != "$PROD_URL" ]; then
    # só mostra o valor se for uma URL simples (nunca despeja linha estranha); é uma URL pública, não um segredo
    if printf '%s' "$v" | LC_ALL=C grep -Eq '^https?://[A-Za-z0-9.:-]{1,80}/?$'; then
      die "VITE_SUPABASE_URL efetiva do .env ('$v') NÃO é a de produção: esperado exatamente $PROD_URL (vale a ÚLTIMA atribuição do arquivo; sem barra no fim, sem aspas diferentes)"
    fi
    die "VITE_SUPABASE_URL efetiva do .env tem formato inesperado (valor não mostrado): esperado exatamente $PROD_URL (vale a ÚLTIMA atribuição do arquivo)"
  fi
}
# O bundle (arquivos de $1) tem de falar SÓ com o banco de produção: PARE se aparecer QUALQUER outro host https://<20 letras/números>.supabase.co
# (ref de outro projeto Supabase). $1 = pasta (dist/client; o portão também confere o JS do servidor).
confere_dist_so_producao() {
  local outros
  outros="$(grep -rEoh --include='*.js' --include='*.mjs' --include='*.html' --include='*.json' --include='*.css' 'https://[a-z0-9]{20}\.supabase\.co' "$1" 2>/dev/null | LC_ALL=C sort -u | grep -vxF "$PROD_URL" || true)"
  if [ -n "$outros" ]; then
    echo "Hosts Supabase que NÃO são o de produção, encontrados em $1:" >&2; printf '  %s\n' $outros >&2
    die "o bundle cita outro banco/projeto Supabase além do de produção ($PROD_URL): o build pegou uma configuração errada — NÃO publique; confira o .env e as variáveis do shell e refaça"
  fi
}

# NOMES (só os nomes, nunca os valores) das variáveis SECRETAS do .env: não começam com VITE_ (VITE_* é público por definição: vai no bundle), o valor NÃO é igual ao de nenhuma VITE_*
# e (a) o nome parece segredo (chave de serviço, senha, token, banco...) OU (b) o valor tem cara de segredo mesmo com outro nome: URL postgres(ql):// ou JWT (eyJ...). $1 = .env
nomes_secretos_do_env() {
  local n v vitevals="" nome eh_vite linha
  for n in $(grep -oE '^[[:space:]]*(export[[:space:]]+)?VITE_[A-Za-z0-9_]*[[:space:]]*=' "$1" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/[[:space:]]*=$//' | LC_ALL=C sort -u); do
    vitevals="$vitevals
$(valor_do_env "$1" "$n")"
  done
  for nome in $(grep -oE '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=' "$1" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/[[:space:]]*=$//' | LC_ALL=C sort -u); do
    case "$nome" in VITE_*) continue ;; esac
    v="$(valor_do_env "$1" "$nome")"
    [ -n "$v" ] || continue
    # (comparação 100% em bash: o VALOR do segredo NÃO vai para a linha de comando de nenhum programa externo, que ficaria visível no `ps`)
    eh_vite=0
    while IFS= read -r linha; do
      if [ "$linha" = "$v" ]; then eh_vite=1; break; fi
    done <<<"$vitevals"
    [ "$eh_vite" -eq 0 ] || continue
    if printf '%s' "$nome" | LC_ALL=C grep -Eq '(SERVICE_ROLE|SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE|POSTGRES|DATABASE|DBURL|DB_URL|API_KEY)' \
       || printf '%s' "$v" | LC_ALL=C grep -Eq '^(postgres(ql)?://|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)'; then
      printf '%s\n' "$nome"
    fi
  done
}
# percent-decode ("%40" -> "@")
decodifica_percent() { printf '%s' "$1" | perl -pe 's/%([0-9A-Fa-f]{2})/chr(hex($1))/ge'; }
# Variantes sob as quais um segredo pode aparecer num bundle (uma por linha). O VALOR CRU (não vazio) entra SEMPRE, de qualquer tamanho (piso de 12 NÃO vale para ele: segredo curto não pode
# ficar sem busca). O piso de 12 caracteres vale só para as variantes DERIVADAS (para não dar falso positivo): o valor percent-decodificado; só a SENHA de uma URL postgres(ql):// (o miolo entre o
# 1º ':' do usuário e o ÚLTIMO '@', e o trecho depois do ÚLTIMO ':' antes do '@'; e elas decodificadas); o PAYLOAD (segmento do meio) de um JWT (valor que começa com eyJ e tem 2 pontos);
# e cada derivada (e o cru) com '/' escapado como '\/' (JSON). $1 = valor.
variantes_do_segredo() {
  local v="$1" derivadas="" dec rest userinfo pw mid
  [ -n "$v" ] || return 0
  dec="$(decodifica_percent "$v")"; [ "$dec" = "$v" ] || derivadas="$derivadas
$dec"
  case "$v" in
    postgres://*|postgresql://*)
      rest="${v#*://}"
      case "$rest" in *@*)
        userinfo="${rest%@*}"
        # senha = tudo depois do 1º ':' do usuário (pode conter ':'); e também só o trecho depois do ÚLTIMO ':' antes do '@'
        case "$userinfo" in *:*) pw="${userinfo#*:}"; derivadas="$derivadas
$pw
$(decodifica_percent "$pw")
${userinfo##*:}
$(decodifica_percent "${userinfo##*:}")" ;; esac ;;
      esac ;;
  esac
  if printf '%s' "$v" | LC_ALL=C grep -Eq '^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$'; then
    mid="${v#*.}"; mid="${mid%%.*}"; derivadas="$derivadas
$mid"
  fi
  {
    printf '%s\n' "$v"   # CRU: sempre
    printf '%s\n' "$v" | sed 's#/#\\/#g'   # CRU com '/' escapado (só se for diferente do cru e tiver 12+)
    printf '%s\n' "$derivadas"
  } | while IFS= read -r x; do
      [ -n "$x" ] || continue
      if [ "$x" = "$v" ]; then printf '%s\n' "$x"; continue; fi   # o cru, de qualquer tamanho
      [ "${#x}" -ge 12 ] || continue                                  # derivadas: piso de 12
      printf '%s\n' "$x"
      printf '%s\n' "$x" | sed 's#/#\\/#g'
    done | awk '!visto[$0]++'
}
# Nenhum arquivo de dist/ ($2) pode conter o valor de uma variável secreta do .env ($1) NEM nenhuma das suas variantes (percent-decodificada, só a senha da URL do banco, payload de JWT,
# '/' escapado como '\/'): chave de serviço, URL do banco com senha... A busca é recursiva SEM excluir nada (os .map entram). Só os NOMES são mostrados. Também PARA se sobrar algum .dev.vars em dist/.
# FALHA FECHADA: (1) segredo com valor cru < 8 caracteres = PARE ("confira à mão": não se tenta adivinhar); (2) o portão conta as variantes testadas por nome e PARA se algum nome secreto ficou com 0.
kit_limpa_segredo_tmp() { [ -z "${KIT_SEGREDO_TMP:-}" ] || rm -f "$KIT_SEGREDO_TMP"; }
confere_dist_sem_segredos() {
  local env="$1" dist="$2" n v x achou="" curtos="" zerados="" n_ok=0 total=0 testadas
  # O VALOR do segredo NUNCA vai para a linha de comando do grep (ficaria visível no `ps`): as variantes vão para um arquivo temporário (umask 077, chmod 600) lido por `grep -f`, apagado
  # ao sair (o script chama `trap kit_limpa_segredo_tmp EXIT` no início) e a cada volta do laço. A variável é GLOBAL de propósito (o trap roda depois de a função sair).
  KIT_SEGREDO_TMP="$(umask 077; mktemp "${TMPDIR:-/tmp}/kit-segredo.XXXXXX")" || die "não consegui criar o arquivo temporário da conferência de segredos"
  chmod 600 "$KIT_SEGREDO_TMP"
  [ -z "$(find "$dist" -name '.dev.vars' 2>/dev/null)" ] || { kit_limpa_segredo_tmp; die "sobrou um .dev.vars dentro de $dist (cópia do .env, com segredos): NÃO publique"; }
  for n in $(nomes_secretos_do_env "$env"); do
    n_ok=$((n_ok + 1))
    v="$(valor_do_env "$env" "$n")"
    if [ "${#v}" -lt 8 ]; then curtos="$curtos $n"; continue; fi
    variantes_do_segredo "$v" > "$KIT_SEGREDO_TMP"
    testadas="$(grep -c '' "$KIT_SEGREDO_TMP" || true)"
    total=$((total + testadas))
    if [ "$testadas" -le 0 ]; then zerados="$zerados $n"; continue; fi
    if grep -rqF -f "$KIT_SEGREDO_TMP" "$dist" 2>/dev/null; then achou="$achou $n"; fi
    : > "$KIT_SEGREDO_TMP"
  done
  kit_limpa_segredo_tmp
  [ -z "$achou" ] || die "o valor (ou uma variante: decodificado, só a senha da URL do banco, payload de JWT, '/' escapado) de variável(is) secreta(s) do .env aparece dentro de dist/ (nomes:$achou; valores nunca são mostrados): NÃO publique; avise o controlador"
  [ -z "$curtos" ] || die "segredo curto demais para conferir com segurança (menos de 8 caracteres; nomes:$curtos): confira à mão que ele não está em dist/ — o portão não adivinha; NÃO publique até conferir"
  [ -z "$zerados" ] || die "nenhuma variante foi testada para a(s) variável(is) secreta(s) (nomes:$zerados): a conferência não rodou de verdade — NÃO publique; avise o controlador"
  echo "dist/ sem nenhum .dev.vars e sem o valor (nem as variantes decodificada, senha da URL, payload de JWT, '/' escapado; .map incluídos) das $n_ok variável(is) secreta(s) do .env ($total variantes testadas; só nomes são mostrados)."
}

# Compara (só avisa) o que está instalado em node_modules com o package-lock.json. Se node_modules for um LINK para outro worktree, avisa também.
# Conta pacotes do lock que faltam ou têm outra versão no node_modules/.package-lock.json (ignora os opcionais/específicos de plataforma).
avisa_node_modules() {
  local r
  if [ -L node_modules ]; then
    echo "AVISO: node_modules é um LINK para $(readlink node_modules): se esse outro worktree for limpo/reinstalado, o build pode quebrar ou usar outras dependências."
  fi
  r="$(node -e '
    const fs = require("fs");
    try {
      const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8")).packages || {};
      const inst = JSON.parse(fs.readFileSync("node_modules/.package-lock.json", "utf8")).packages || {};
      let falta = 0, dif = 0;
      for (const [k, v] of Object.entries(lock)) {
        if (k === "" || v.optional || v.os || v.cpu || v.link) continue;
        const h = inst[k];
        if (!h) falta++; else if (h.version !== v.version) dif++;
      }
      console.log(falta + " " + dif);
    } catch (e) { console.log("ERRO"); }
  ' 2>/dev/null || echo "ERRO")"
  case "$r" in
    "0 0") echo "node_modules confere com o package-lock.json (versões iguais)." ;;
    ERRO) echo "AVISO: não consegui comparar node_modules/.package-lock.json com package-lock.json (arquivo ausente/ilegível)." ;;
    *) echo "AVISO: node_modules difere do package-lock.json (pacotes ausentes / com outra versão: ${r% *} / ${r#* }): o build pode usar dependências diferentes das revisadas." ;;
  esac
  return 0
}

