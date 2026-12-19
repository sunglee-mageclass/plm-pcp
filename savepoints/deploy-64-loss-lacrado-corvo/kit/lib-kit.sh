#!/usr/bin/env bash
# DEPLOY 64 (64º) — LOSS geral + LACRADO (Fechar/Fechado + trava da grade) + CORVO + Explosão com conferência — funções comuns do kit. 12 migrations na ida + a 450000 (que LIGA a Explosão) como etapa SEPARADA depois do site.
# NÃO roda sozinho: os outros scripts fazem `. "$(dirname "$0")/lib-kit.sh"`.
# bash 3.2 do macOS: sem declare -A, sem mapfile, sem ${x,,}. Tudo com umask 077 (o que o kit grava só você lê).
# ORIGEM: este kit nasceu do kit do Deploy A2 (63º; savepoints/deploy-a2-loss-foto/kit, tag `deploy-a2-kit`, que NÃO foi alterado e funcionou). Mudou: a base de código é o 63º (BASE63); a ida tem 12 migrations (CHAVES_IDA) e a 450000 (CHAVES_LIGA)
#   vem DEPOIS do site (liga.sh); o Passo 0 conhece os objetos novos (colunas, gatilhos, CHECK, ACL), as funções que ficam depois do _down (FICA), as travas de segurança do Lacrado e do Loss geral; o volta.sh tem ordem fixa
#   (450000_down -> site -> o resto LIFO) e confere a baixa de aviamento antes do 440000_down.
# REGRA: nenhum md5 de função/arquivo fica escrito à mão nos scripts. Tudo vem de pins.txt (gerado por ./repin.sh a partir do TEXTO das migrations — as 18 da base + as 12 da ida + a 450000 — e dos arquivos pinados; deriva-pins.pl).
# REGRA DA URL: a URL do banco de PRODUÇÃO é lida SÓ de $HOME/.sistrama/producao-db-url (fora do projeto; NUNCA /tmp/dburl.txt, NUNCA o .env). Arquivo ausente = PARE.
umask 077

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
MIG="$ROOT/supabase/migrations"
ROLL="$ROOT/supabase/rollback"
PINS_TXT="$KIT/pins.txt"
PASSO0_SQL="$KIT/passo0.sql"
DERIVA_PL="$KIT/deriva-pins.pl"

BRANCH_ESPERADA="deploy-64/integra"   # a branch do DEPLOY 64: o controlador a CRIA na junção das frentes e roda ./repin.sh nela. Worktree: .claude/worktrees/deploy-64
BASE63="23ccc3e1"   # commit do CÓDIGO do 63º (Deploy A2, = SITE_REF do pins.txt do kit do Deploy A2, tag deploy-a2-kit), que JÁ está em produção (Version ID abaixo). É a "produção hoje" do Deploy 64:
                    # o HEAD só pode acrescentar a ele as migrations/inversos/consulta listadas em arqs_sql e os arquivos do site da lista EXPECT.
# Version ID do 63º no ar = a VOLTA do site (informado pelo coordenador do projeto). O portão (passo 7/7) LÊ o ID ativo no Cloudflare e PARA se não for este.
VERSAO_63="c7cb8e28-4eba-4d8a-bb4d-df5d7193ccd3"
# Endereço do site no ar (o portão --no-ar baixa a página inicial dele e confere os arquivos servidos com os da cópia do portão). Vem do CLAUDE.md do projeto (domínio sistrama.sung-lee.workers.dev); o wrangler.jsonc não tem rota própria.
SITE_URL="https://sistrama.sung-lee.workers.dev"
# Onde o portão grava o ID lido (uma linha) para o volta.sh imprimir o comando de volta; se o arquivo faltar, o volta.sh usa VERSAO_63.
VERSAO_ANTES_ARQ_NOME="versao-site-antes.txt"
# Onde o portão grava, DEPOIS de publicar e conferir, "o site novo está no ar" (liga.sh exige; o volta.sh também usa para saber de que lado do site está).
SITE_NO_AR_ARQ_NOME="site-no-ar-conferido.txt"
CONSULTA_LOSSG="supabase/consultas/lossg_passo0.sql"   # a consulta do Loss geral (só leitura), rodada pelo Passo 0; pinada por md5 como os SQL
CONSULTAS_AUX="supabase/consultas/lossg_passo0_linhas.sql supabase/consultas/lossg_conferidos_antes_da_volta.sql supabase/consultas/lossg_manter_estoque.sql"   # as irmãs do Loss geral (a volta guarda a lista dos CONFERIDOS antes de desligar a chave; o Passo 0 lista as linhas da 440000)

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

# As 18 migrations da BASE = Deploy A (62º: as 16) + Deploy A2 (63º: 370000 e 375000): JÁ estão em produção (esta ida NÃO as aplica). O Passo 0 exige TODAS em DEPOIS e deriva os pinos delas do TEXTO dos cabeçalhos.
CHAVES_BASE="130000 140000 150000 160000 170000 175000 176000 180000 250000 260000 300000 310000 320000 330000 340000 350000 370000 375000"
# O que ESTA ida aplica, NA ORDEM (chave = o timestamp sem o prefixo 20261231; a LIFO da volta é a ordem inversa). A 450000 NÃO está aqui: ela entra DEPOIS do site (CHAVES_LIGA).
# 469000 (a delegação da chave do Lacrado) entra ANTES da 470000 (que cria fechar_lacrado/reabrir_lacrado e RECUSA sem ela).
CHAVES_IDA="380000 400000 410000 420000 430000 440000 460000 469000 470000 480000 500000 510000 520000"
# A 450000 (_explosao_semente_vazia() passa a ligar: "a separar/a enviar" nasce VAZIO e vazio BLOQUEIA o envio): etapa SEPARADA, só com o site novo no ar e o banco inteiro conferido (liga.sh).
CHAVES_LIGA="450000"
# A ORDEM DO DEPLOY (base, ida, liga): é por ela que o Passo 0 monta a cadeia ANTES -> DEPOIS e a regra do prefixo (a 450000 fica NO MEIO numericamente e é a ÚLTIMA aqui).
ORDEM_DEPLOY="$CHAVES_BASE $CHAVES_IDA $CHAVES_LIGA"
CHAVES_TODAS="$ORDEM_DEPLOY"
# Contagens DERIVADAS das listas acima (nada de números escritos à mão nos scripts): acrescentar uma migration = a lista certa (na posição certa) + nome_mig + desc_mig/trava_mig (ida.sh) + descricao_down (volta.sh).
N_MIGS=$(set -- $CHAVES_IDA; echo $#)        # as que a ida aplica (hoje 12)
N_BASE=$(set -- $CHAVES_BASE; echo $#)       # as do Deploy A + A2, já em produção (18)
N_LIGA=$(set -- $CHAVES_LIGA; echo $#)       # as que ligam depois do site (1)
N_TODAS=$((N_BASE + N_MIGS + N_LIGA))        # as que o Passo 0 lê (31)
chaves_lifo() { local k out=""; for k in $CHAVES_IDA; do out="$k $out"; done; printf '%s' "${out% }"; }   # a ordem da VOLTA da ida (inversa da ida); a 450000_down vem ANTES de todas (e do site): ver volta.sh
nome_mig() {
  case "$1" in
    130000) echo "20261231130000_e1_grade_regra" ;;
    140000) echo "20261231140000_e1_gravar_grade" ;;
    150000) echo "20261231150000_e1_derivar_plano" ;;
    160000) echo "20261231160000_e1_salvar_unico" ;;
    170000) echo "20261231170000_e1_correcao" ;;
    175000) echo "20261231175000_e1_sobra_regra" ;;
    176000) echo "20261231176000_e1_sobra_gravar" ;;
    180000) echo "20261231180000_e1_trava" ;;
    250000) echo "20261231250000_oc_tecido_entrada" ;;
    260000) echo "20261231260000_exportar_tecido_entrada" ;;
    300000) echo "20261231300000_integracao_pai_cor_schema" ;;
    310000) echo "20261231310000_integracao_pai_cor_retrato" ;;
    320000) echo "20261231320000_integracao_pai_cor_ler" ;;
    330000) echo "20261231330000_e1_replicar_vaga_com_dados" ;;
    340000) echo "20261231340000_e1_proporcao_marca" ;;
    350000) echo "20261231350000_e1_plano_deriva_todos" ;;
    370000) echo "20261231370000_loss_tecido_compra" ;;
    375000) echo "20261231375000_loss_plano_no_cad" ;;
    380000) echo "20261231380000_corvo_quem_pode" ;;
    400000) echo "20261231400000_loss_padrao_config" ;;
    410000) echo "20261231410000_loss_padrao_insumos" ;;
    420000) echo "20261231420000_explosao_conferencia" ;;
    430000) echo "20261231430000_explosao_gravadores" ;;
    440000) echo "20261231440000_loss_estoque_aviamento" ;;
    450000) echo "20261231450000_explosao_semente_vazia_liga" ;;
    460000) echo "20261231460000_corvo_transicoes" ;;
    469000) echo "20261231469000_lacrado_permissao" ;;
    470000) echo "20261231470000_lacrado_colunas_rpcs" ;;
    480000) echo "20261231480000_lacrado_trava_grade" ;;
    500000) echo "20261231500000_lacrado_status_exportar_relatorio" ;;
    510000) echo "20261231510000_lacrado_trava_pedido_oc" ;;
    520000) echo "20261231520000_lacrado_trava_programada" ;;
    *) die "chave de migration desconhecida: $1" ;;
  esac
}
# As chaves que TÊM _down_drop (o inverso que DESTRÓI dado/coluna/gatilho; fica de fora da volta normal e o kit NUNCA o roda — só pinado por md5 para provar que ninguém o trocou).
CHAVES_COM_DROP="400000 420000 460000 470000 480000 510000"
# Os arquivos SQL que o pins.txt fixa por md5 (FILE) = SÓ os deste deploy: as migrations da ida e da liga, os _down delas, os 6 _down_drop e a consulta do Loss geral. (As da base já foram aplicadas e pinadas nos kits anteriores.)
arqs_sql() {
  local k n
  for k in $CHAVES_IDA $CHAVES_LIGA; do n="$(nome_mig "$k")"; printf '%s\n' "supabase/migrations/$n.sql"; done
  for k in $CHAVES_IDA $CHAVES_LIGA; do n="$(nome_mig "$k")"; printf '%s\n' "supabase/rollback/${n}_down.sql"; done
  for k in $CHAVES_COM_DROP; do n="$(nome_mig "$k")"; printf '%s\n' "supabase/rollback/${n}_down_drop.sql"; done
  printf '%s\n' "$CONSULTA_LOSSG"
  # as consultas IRMÃS do Loss geral (só leitura; as migrations 440000/450000 as citam nos cabeçalhos): entram no pino SE já estiverem neste checkout (o controlador as junta com a frente do Loss);
  # presentes e não pinadas = pins desatualizados (PARE); ausentes = o kit funciona sem elas (a volta usa a lista dos conferidos só se existir).
  local a
  for a in $CONSULTAS_AUX; do [ ! -f "$ROOT/$a" ] || printf '%s\n' "$a"; done
}
N_FILES=$(arqs_sql | wc -l | tr -d ' ')   # a ida + a liga + o _down de cada uma + os _down_drop + a consulta do Loss geral (33 com a 450000) + as irmãs dela que estiverem neste checkout (até 36)
N_INVERSOS=$((N_MIGS + N_LIGA))
LOSSG_SQL="$ROOT/$CONSULTA_LOSSG"

# GANCHOS DE ENSAIO (só para testar o kit contra uma cópia/clone; NUNCA em produção): todos com o prefixo único KIT_ENSAIO_ e SÓ valem com KIT_ENSAIO=1 explícito. Com algum gancho definido sem
# KIT_ENSAIO=1 o script PARA (nada é trocado em silêncio). Com KIT_ENSAIO=1 aparece o aviso grande "MODO ENSAIO — não é produção". Os nomes antigos (DBURL_FILE, BKP_RAIZ, BUILD_DIR, ENV_ORIGEM, DB_DOCKER)
# NÃO valem mais para nada: uma variável genérica de outra ferramenta nunca muda o alvo deste kit.
# KIT_ENSAIO_PULA_DRYRUN: o portão para ANTES do "wrangler deploy --dry-run" (passo 6/7): no ensaio o binário de deploy do Cloudflare nem é chamado.
# KIT_ENSAIO_SEM_ESPERA: no ensaio, as esperas entre tentativas de 55P03/40P01 viram 0 s.
# KIT_ENSAIO_VERSAO_ATIVA_ARQ: arquivo com a saída SIMULADA de `wrangler deployments status --json` (o ensaio NUNCA consulta o Cloudflare de verdade; o portão em ensaio exige este gancho).
# KIT_ENSAIO_SITE_HTML_ARQ: arquivo com o HTML SIMULADO da página inicial do site no ar (o ensaio NUNCA baixa o site de verdade; o portão --no-ar em ensaio exige este gancho).
KIT_ENSAIO_GANCHOS="KIT_ENSAIO_BUILD_DIR KIT_ENSAIO_DB_DOCKER KIT_ENSAIO_DBURL_FILE KIT_ENSAIO_BKP_RAIZ KIT_ENSAIO_ENV_ORIGEM KIT_ENSAIO_PULA_DRYRUN KIT_ENSAIO_SEM_ESPERA KIT_ENSAIO_VERSAO_ATIVA_ARQ KIT_ENSAIO_SITE_HTML_ARQ"

BKP_RAIZ="${KIT_ENSAIO_BKP_RAIZ:-$HOME/backup-deploy-64}"
# O BUILD NÃO É FEITO NA WORKTREE (a prévia 5190 fica no ar o tempo todo, vigiando src/ e o src/routeTree.gen.ts, que o build regera): o portão faz uma CÓPIA LIMPA do código no SITE_REF
# pinado (git worktree --detach), numa pasta FIXA fora do repositório (BUILD_DIR_FIXO), e builda/deploya DE LÁ. Fora do modo ensaio o portão SÓ mexe nesta pasta.
BUILD_DIR_FIXO="$HOME/deploy-build/deploy-64"
BUILD_DIR="${KIT_ENSAIO_BUILD_DIR:-$BUILD_DIR_FIXO}"
MARCA_BUILD="kit-deploy-64-marca"   # arquivo que o portão grava no git-dir da cópia de build (autoriza a remoção numa próxima rodada)
LIMITE_WORKER_KIB=2900             # o portão PARA acima disto (limite do plano Free = 3072 KiB gzip). O Deploy A mediu ~2420 KiB; o portão mede o valor real.
TENTATIVAS_TRAVA=3                 # 55P03/40P01 = nada mudou: o kit repete o MESMO arquivo até este número de tentativas (espera ESPERA_TRAVA_S entre elas)
ESPERA_TRAVA_S=6

die() { echo "PARE: $*" >&2; exit 1; }

# N4: a ORDEM DO DEPLOY é explícita (ORDEM_DEPLOY): o passo0.sql a usa no lugar do ORDER BY de texto, porque a 450000 fica no MEIO numericamente e é a ÚLTIMA no deploy. Cada lista tem de ter chaves de 6 dígitos, em ordem
# CRESCENTE dentro dela, e nenhuma chave pode repetir (em duas listas ou na mesma) — senão o kit PARA (senão a ordem quebraria em silêncio).
for _lista in "$CHAVES_BASE" "$CHAVES_IDA" "$CHAVES_LIGA"; do
  _ant=0
  for _k in $_lista; do
    case "$_k" in [0-9][0-9][0-9][0-9][0-9][0-9]) ;; *) die "lib-kit.sh: a chave '$_k' não tem 6 dígitos (o passo0.sql usa as chaves como texto)" ;; esac
    [ "$_k" -gt "$_ant" ] || die "lib-kit.sh: a lista de chaves fora de ordem crescente ($_k depois de $_ant): ponha a chave na posição certa"
    _ant="$_k"
  done
done
[ "$(printf '%s\n' $ORDEM_DEPLOY | LC_ALL=C sort | uniq -d | wc -l | tr -d ' ')" = "0" ] || die "lib-kit.sh: há chave repetida em ORDEM_DEPLOY (base + ida + liga): $ORDEM_DEPLOY"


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
# No ENSAIO três ganchos são OBRIGATÓRIOS (sem eles o padrão cairia na produção: ~/.sistrama/producao-db-url, ~/backup-deploy-64, ~/deploy-build/deploy-64). Chamado por db_init (todo script de banco) e por prepara_copia_de_build.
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


# ---------------------------------------------------------------------------------------------------------------------
# CONEXÃO SEM SENHA NO ARGV (revisão de segurança, 17/dez): a URL de produção tem a SENHA; "psql <URL>" a deixaria na linha de comando, visível em `ps` para qualquer usuário da máquina.
# O kit separa a URL em host/porta/usuário/banco (+ sslmode) e passa a SENHA por um PGPASSFILE temporário (mktemp, chmod 600, só esse arquivo, apagado no EXIT/INT/TERM). Todo `psql` do kit é chamado
# SEM string de conexão (lê PGHOST/PGPORT/PGUSER/PGDATABASE/PGPASSFILE do ambiente do processo). A URL/senha nunca é impressa (db_alvo_seguro mostra só host:porta/banco).
# ---------------------------------------------------------------------------------------------------------------------
KIT_PGPASS_ARQ=""
# Temporários do kit (o SQL do autor/da correção — esta leva as linhas aprovadas — e do desfazer): registrados aqui e apagados na MESMA limpeza do PGPASSFILE (todo trap de saída já a chama), mesmo se a rodada morrer no meio.
KIT_TEMPS=""
# kit_temp_novo <prefixo>: cria o temporário (umask 077) e devolve o caminho em KIT_TEMP_NOVO (variável GLOBAL: $(...) rodaria numa subshell e perderia o registro).
kit_temp_novo() { KIT_TEMP_NOVO="$(mktemp "${TMPDIR:-/tmp}/$1.XXXXXX")" || return 1; KIT_TEMPS="$KIT_TEMPS
$KIT_TEMP_NOVO"; }
kit_limpa_temps() { local f; while IFS= read -r f; do [ -z "$f" ] || rm -f "$f"; done <<<"$KIT_TEMPS"; KIT_TEMPS=""; }
# TRAVA DE ESCRITA (M8): só UMA execução que ALTERA o banco por vez (ida, liga, volta, manter-estoque --aplica). Duas ao mesmo tempo (dois terminais, ou a ida de uma pessoa e a volta de outra) se pisariam: cada uma lê o
# "estado" no começo e age em cima dele. A trava é uma PASTA ($BKP_RAIZ/trava-escrita-kit.lock; `mkdir` é atômico), tomada logo DEPOIS do db_init e solta em QUALQUER saída (é solta dentro de kit_limpa_pgpass, que todo trap de
# saída chama). Se o computador cair / o terminal for morto à força, ela SOBRA: o kit então recusa e diz o comando exato para soltá-la (depois de você conferir que nenhum script do kit está rodando).
# KIT_TRAVA NÃO é exportada: um script filho (o passo0.sh que a ida chama) nunca solta a trava do pai.
KIT_TRAVA=""
kit_trava_solta() {
  if [ -n "${KIT_TRAVA:-}" ]; then rm -f "$KIT_TRAVA/dono" 2>/dev/null || true; rmdir "$KIT_TRAVA" 2>/dev/null || true; fi
  KIT_TRAVA=""
}
kit_limpa_pgpass() { if [ -n "${KIT_PGPASS_ARQ:-}" ]; then rm -f "$KIT_PGPASS_ARQ"; fi; KIT_PGPASS_ARQ=""; kit_limpa_temps; kit_trava_solta; }
# $1 = nome do script (para a mensagem). Chamar logo depois do db_init, ANTES de ler o estado do banco e de aplicar qualquer coisa.
kit_trava_escrita() {
  local nome="$1" t="$BKP_RAIZ/trava-escrita-kit.lock" pid quem desde
  mkdir -p "$BKP_RAIZ" 2>/dev/null && chmod 700 "$BKP_RAIZ" 2>/dev/null || die "não consegui criar a pasta $BKP_RAIZ (permissão?). NADA foi feito."
  if mkdir "$t" 2>/dev/null; then
    printf 'pid %s\nscript %s\ndesde %s\n' "$$" "$nome" "$(date '+%Y-%m-%d %H:%M:%S')" > "$t/dono"
    KIT_TRAVA="$t"
    return 0
  fi
  pid="$(sed -n 's/^pid //p' "$t/dono" 2>/dev/null | head -1)"; quem="$(sed -n 's/^script //p' "$t/dono" 2>/dev/null | head -1)"; desde="$(sed -n 's/^desde //p' "$t/dono" 2>/dev/null | head -1)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    die "OUTRA execução do kit que ALTERA o banco está em andamento (${quem:-?}, pid $pid, desde ${desde:-?}). Espere ela terminar (duas ao mesmo tempo se pisam). NADA foi feito por este script. (Se tem CERTEZA de que ela não existe mais, solte a trava com:  rm -r '$t'  e rode de novo.)"
  fi
  die "sobrou a TRAVA de uma execução anterior que caiu no meio (${quem:-?}, pid ${pid:-?}, desde ${desde:-?}; esse processo não existe mais). NADA foi feito por este script. Confira que NENHUM script do kit está rodando (ps aux | grep -E 'ida|liga|volta|manter-estoque') e solte a trava com:  rm -r '$t'  — depois rode o MESMO script de novo (ele lê o estado real do banco e continua de onde parou)."
}
# Esquece a conexão com o banco (PG*, PGPASSFILE e a senha): usado ANTES de rodar código de terceiros (npm ci / build no portão), que não precisa — e não deve herdar — nada do banco (M7).
kit_esquece_conexao() {
  kit_limpa_pgpass
  unset PGHOST PGPORT PGUSER PGDATABASE PGPASSFILE PGPASSWORD PGSSLMODE PGCONNECT_TIMEOUT PGOPTIONS PGHOSTADDR PGSERVICE KPG_PASS
  DB=""
}
# separa a URL em KPG_HOST/KPG_PORT/KPG_USER/KPG_PASS/KPG_DB/KPG_SSL (libpq: o userinfo vai até o ÚLTIMO "@"; %xx é decodificado). $1 = URL. 1 = formato inesperado.
kit_pg_de_url() {
  local u="$1" rest query="" userinfo hostpath hostport db="" user pass="" host port
  case "$u" in postgres://*|postgresql://*) ;; *) return 1 ;; esac
  case "$u" in *$'\n'*|*$'\r'*) return 1 ;; esac
  case "$u" in *%0[AaDd]*) return 1 ;; esac   # quebra de linha CODIFICADA (%0A/%0D) na senha/usuário: o .pgpass é 1 linha por entrada — recusa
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
  case "&$query&" in *"&sslmode="*) KPG_SSL="${query#*sslmode=}"; KPG_SSL="${KPG_SSL%%&*}" ;; esac
  case "$KPG_SSL" in ""|disable|allow|prefer|require|verify-ca|verify-full) ;; *) return 1 ;; esac
  return 0
}
kit_esc_pgpass() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/:/\\:/g'; }
kit_cria_pgpass() {
  local f
  kit_limpa_pgpass
  f="$(umask 077; mktemp "${TMPDIR:-/tmp}/kit64-pgpass.XXXXXX")" || return 1
  chmod 600 "$f"
  # (a senha entra no arquivo por pipe/redirecionamento de builtin: nunca no argv de um programa externo)
  printf '%s:%s:%s:%s:%s\n' "$(kit_esc_pgpass "$KPG_HOST")" "$(kit_esc_pgpass "$KPG_PORT")" "$(kit_esc_pgpass "$KPG_DB")" "$(kit_esc_pgpass "$KPG_USER")" "$(kit_esc_pgpass "$KPG_PASS")" > "$f"
  KIT_PGPASS_ARQ="$f"; export PGPASSFILE="$f"
}
# Roda um comando DENTRO do container com a conexão por variáveis PG* (nem o `docker` no host nem o pg_dump/psql no container levam a URL/senha no argv: só os NOMES das variáveis). $1 = URL como o CONTAINER a enxerga.
docker_com_pg() {
  local url="$1"; shift
  (
    kit_pg_de_url "$url" || { echo "PARE: não consegui separar a URL do banco para o container (formato inesperado; a senha não é mostrada)" >&2; exit 1; }
    export PGHOST="$KPG_HOST" PGPORT="$KPG_PORT" PGUSER="$KPG_USER" PGPASSWORD="$KPG_PASS" PGDATABASE="$KPG_DB"
    if [ -n "$KPG_SSL" ]; then export PGSSLMODE="$KPG_SSL"; exec docker exec -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE supabase_db_banco-local "$@"
    else exec docker exec -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE supabase_db_banco-local "$@"; fi
  )
}

# URL do banco de PRODUÇÃO: SÓ de $HOME/.sistrama/producao-db-url (decisão do dono, 16/dez; os kits até o 61º liam /tmp/dburl.txt, que aponta para produção e já causou 2 incidentes de teste).
# Arquivo AUSENTE = PARE (nada foi feito). NUNCA /tmp/dburl.txt, NUNCA o .env. Fora do modo ensaio o alvo TEM de ser o banco de produção (ref no usuário ou no host); KIT_ENSAIO_DBURL_FILE só no modo ensaio.
db_init() {
  exige_ensaio_ganchos
  if [ "$MODO_ENSAIO" = "1" ]; then DBURL_FILE="$KIT_ENSAIO_DBURL_FILE"; else DBURL_FILE="$HOME/.sistrama/producao-db-url"; fi
  case "$DBURL_FILE" in */dburl.txt|/tmp/dburl*) die "o kit NUNCA lê /tmp/dburl.txt (aponta para produção e já causou incidente de teste): use $HOME/.sistrama/producao-db-url" ;; esac
  [ -e "$DBURL_FILE" ] || die "não existe $DBURL_FILE (a URL do banco de PRODUÇÃO fica nesse arquivo, FORA do projeto, só você lê; nunca no .env). NADA foi feito. Crie o arquivo (uma linha, a URL do banco; chmod 600) e rode de novo — não cole a senha em lugar nenhum."
  [ -r "$DBURL_FILE" ] || die "não consigo ler $DBURL_FILE (permissão?). NADA foi feito."
  # PERMISSÃO = PARADA DURA (não só aviso): a URL tem a SENHA do banco e, com permissão aberta, outros usuários desta máquina a leem. A conferência roda no 1º script que lê o arquivo, ANTES de ler a URL
  # e de qualquer gravação/aplicação (db_init é a 1ª coisa de todo script de banco). As chamadas ANINHADAS (o passo0.sh que a ida.sh/volta.sh/backup.sh chamam várias vezes) herdam
  # KIT_PERM_CONFERIDA e NÃO reconferem: uma ida NUNCA para no meio por causa disto. O arquivo NÃO é apagado nem se manda apagá-lo: só se corrige a permissão.
  local perm
  if [ "${KIT_PERM_CONFERIDA:-}" != "$DBURL_FILE" ]; then   # (o valor é o CAMINHO conferido: variável de outro arquivo/sessão não dispensa a conferência)
    perm=$(stat -f '%Lp' "$DBURL_FILE" 2>/dev/null || stat -c '%a' "$DBURL_FILE" 2>/dev/null || echo "?")
    case "$perm" in
      600|400) ;;
      *) die "$DBURL_FILE está com permissão $perm (a URL tem a SENHA do banco e outros usuários desta máquina podem lê-la). NADA foi feito. Rode:  chmod 600 $DBURL_FILE   e rode este script de novo." ;;
    esac
    export KIT_PERM_CONFERIDA="$DBURL_FILE"
  fi
  DB="$(cat "$DBURL_FILE")"
  [ -n "$DB" ] || die "$DBURL_FILE está vazio"
  export PGCONNECT_TIMEOUT=15   # sem rede o psql não pendura
  if [ "$MODO_ENSAIO" = "1" ]; then
    if url_menciona_producao "$DB"; then
      die "MODO ENSAIO, mas a URL em $DBURL_FILE cita o ref de PRODUÇÃO ($PROD_REF): o ensaio NUNCA toca em produção. Aponte KIT_ENSAIO_DBURL_FILE para a cópia local/clone descartável."
    fi
  elif ! alvo_e_producao "$DB"; then
    die "o alvo ($(db_alvo_seguro "$DB")) NÃO é reconhecido como o banco de PRODUÇÃO (precisa ser o host db.$PROD_REF.supabase.co, ou *.pooler.supabase.com com o usuário postgres.$PROD_REF, sem host=/hostaddr=/port=/service= na query): não faço nada. Confira o conteúdo de $DBURL_FILE (sem colar a senha em lugar nenhum). Se a SENHA tem @, : ou /, ela precisa estar CODIFICADA na URL (@ = %40, : = %3A, / = %2F)."
  fi
  # Conexão por VARIÁVEIS + PGPASSFILE (a senha NÃO vai no argv do psql). Variáveis de ambiente do libpq que poderiam mudar o alvo/segurança são LIMPAS antes.
  kit_pg_de_url "$DB" || die "não consegui separar a URL do banco em host/porta/usuário/banco (formato inesperado; a senha não é mostrada). Senha com @, : ou / tem de estar codificada na URL (%40, %3A, %2F); quebra de linha na URL não vale."
  # I3: o pooler em MODO TRANSAÇÃO (porta 6543) não serve a este kit: o pg_dump e os ajustes de sessão (PGOPTIONS: só leitura, apply de GUC de confirmação) não funcionam por ele. Só vale o Session pooler (5432) ou a conexão direta.
  case "$KPG_HOST:$KPG_PORT" in
    *.pooler.supabase.com:6543) die "a URL em $DBURL_FILE usa o pooler em MODO TRANSAÇÃO (porta 6543): o backup (pg_dump) e as travas de sessão do kit NÃO funcionam por ele. Troque no arquivo por uma destas formas (sem colar a URL em lugar nenhum): a do Session pooler (mesmo host *.pooler.supabase.com, porta 5432, usuário postgres.$PROD_REF) ou a conexão direta (host db.$PROD_REF.supabase.co, porta 5432). Nada foi feito." ;;
  esac
  if [ "$MODO_ENSAIO" != "1" ]; then
    case "$KPG_HOST" in "db.${PROD_REF}.supabase.co"|*.pooler.supabase.com) ;; *) die "o host extraído da URL ($KPG_HOST) não é o de produção: não faço nada" ;; esac
    case "$KPG_USER" in postgres|"postgres.${PROD_REF}") ;; *) die "o usuário extraído da URL não é o esperado para a produção: não faço nada" ;; esac
  fi
  unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSWORD PGOPTIONS PGTARGETSESSIONATTRS PGSSLCERT PGSSLKEY PGSSLROOTCERT PGSSLCRL PGSYSCONFDIR PGREQUIREAUTH PGCHANNELBINDING PGKRBSRVNAME PGGSSLIB
  export PGHOST="$KPG_HOST" PGPORT="$KPG_PORT" PGUSER="$KPG_USER" PGDATABASE="$KPG_DB"
  if [ -n "$KPG_SSL" ]; then export PGSSLMODE="$KPG_SSL"; else unset PGSSLMODE; fi
  kit_cria_pgpass || die "não consegui criar o arquivo temporário de senha (PGPASSFILE)"
  KPG_PASS=""   # a senha só fica no PGPASSFILE (chmod 600, apagado ao sair)
  # o PGPASSFILE some em QUALQUER saída (inclusive Ctrl+C/kill); script com trap de EXIT próprio chama kit_limpa_pgpass nele
  trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 131' QUIT   # (QUIT = Ctrl+\ : sem este trap o PGPASSFILE sobrava)
  [ -n "$(trap -p EXIT)" ] || trap 'kit_limpa_pgpass' EXIT
  # Só o destino (host:porta/banco), SEM usuário nem senha: para você conferir ONDE o script vai agir.
  echo "banco alvo: $(db_alvo_seguro "$DB")$( [ "$MODO_ENSAIO" = "1" ] && echo '   [ENSAIO — não é produção]')"
}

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

# Confere, DEPOIS da ida, que a ida NÃO apagou linha de TABELA QUE ELA NÃO TOCA (as migrations do 64º só trocam texto de função e criam coluna/gatilho/CHECK: nenhuma linha some): nenhuma contagem pode DIMINUIR.
#   $1 = nome da tabela (só para a mensagem)   $2 = contagem de ANTES da ida   $3 = contagem de DEPOIS da ida.
# DIMINUIU = PARE (algo foi apagado: pode ser alguém excluindo registro durante a janela, mas é você quem tem de confirmar; falha fechada). AUMENTOU = só AVISO: alguém usou o sistema durante a janela
# (audit_log cresce a cada edição de qualquer pessoa); as migrations não apagam nessas tabelas. Falta de número (leitura falhou) = PARE.
confere_contagem() {
  local nome="$1" a="$2" d="$3" v
  for v in "$a" "$d"; do
    case "$v" in ""|*[!0-9]*) die "não consegui ler a contagem de $nome (antes='$a', depois='$d'): sem ela não dá para provar que a ida não apagou dado. NÃO publique o site; avise." ;; esac
  done
  [ "$d" -ge "$a" ] || die "a contagem de $nome DIMINUIU durante a ida ($a -> $d): as migrations do Deploy 64 não apagam linha destas tabelas. O banco JÁ está com a migration aplicada (a ida terminou): NÃO publique o site ainda e avise. Confira pela Auditoria se alguém excluiu registro durante a janela; se foi só isso (e o dono confirma), siga para ./portao-site.sh sem demora — site velho + banco novo não deve se prolongar."
  if [ "$d" != "$a" ]; then
    echo "AVISO: $nome passou de $a para $d registro(s) durante a ida: é a atividade normal de quem estava usando o sistema (as migrations não escrevem aí); só confirme que o horário era mesmo calmo."
  fi
}

# ---------------------------------------------------------------------------------------------------------------------
# pins.txt = a versão APROVADA (gerada por ./repin.sh depois da revisão final): SITE_REF, FILE (as migrations da ida e da liga, os _down, os 6 _down_drop e a consulta do Loss geral), EXPECT (lista exata dos
# arquivos da árvore em relação ao 63º) e as linhas derivadas do TEXTO das 31 migrations — as 18 da base (já em produção) + as 12 da ida + a 450000 (FN/NEU/FICA/DEP/EXI/TRG/IDX/CHK/COL/XTRG/XCOL/XCHK/ACL/NOAR, ver deriva-pins.pl).
# PINO VELHO = PARE: se uma migration (ou a lista de chaves) mudou depois do repin, o pins_ok acusa ("pins desatualizados: rode ./repin.sh"). As migrations 410000, 430000, 440000, 450000 e 480000 ainda recebem ajustes:
# o controlador roda ./repin.sh SÓ no fim, com todas as frentes juntas e revisadas.
# ---------------------------------------------------------------------------------------------------------------------
# Linhas derivadas CANÔNICAS deste checkout (o repin as grava; o pins_ok confere que o pins.txt ainda é igual a isto: ninguém editou o pins.txt à mão nem regerou uma migration depois do repin).
# Os pares chave:arquivo vão NA ORDEM DO DEPLOY (a cadeia ANTES -> DEPOIS fecha entre elas; a 450000 por último); --novas = as migrations do 64º (ida + liga), que ganham a derivação completa (objetos, FICA, ACL, EXI...).
deriva_pins() {
  local k args=() novas=""
  [ -f "$DERIVA_PL" ] || die "deriva-pins.pl ausente em $KIT"
  for k in $CHAVES_IDA $CHAVES_LIGA; do novas="${novas:+$novas,}$k"; done
  for k in $ORDEM_DEPLOY; do args+=( "$k:$(nome_mig "$k").sql" ); done
  perl "$DERIVA_PL" "$ROOT" "--novas=$novas" "${args[@]}"
}
site_ref() { awk '$1=="SITE_REF"{print $2; exit}' "$PINS_TXT"; }
expect_dos_pins() { awk '$1=="EXPECT"{print $2}' "$PINS_TXT" | LC_ALL=C sort; }
pins_derivados() { grep -E '^(FN|ALT|NEU|FICA|DEP|EXI|TRG|IDX|CHK|COL|XTRG|XCOL|XCHK|ACL|NOAR)\|' "$PINS_TXT"; }
# md5 de um FILE do pins.txt por caminho relativo (vazio se não houver)
pin_do_file() { awk -v f="$1" '$1=="FILE" && $2==f {print $3; exit}' "$PINS_TXT"; }

pins_ok() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final, com todas as migrations já no lugar — inclusive a 450000)"
  [ -n "$(site_ref)" ] || die "pins.txt sem SITE_REF (rode ./repin.sh)"
  local rel pin nfile=0 want got
  while IFS= read -r rel; do
    pin="$(pin_do_file "$rel")"
    [ -n "$pin" ] || die "pins.txt não tem linha FILE para $rel — pins desatualizados (rode ./repin.sh)"
    [ -f "$ROOT/$rel" ] || die "arquivo ausente: $rel (a migration/inverso/consulta ainda não está neste checkout: o controlador a junta e roda ./repin.sh)"
    [ "$(md5f "$ROOT/$rel")" = "$pin" ] || die "$rel difere da versão aprovada em pins.txt (md5 esperado $pin) — o SQL foi mudado depois da aprovação (pins desatualizados): o controlador roda ./repin.sh após a revisão"
    nfile=$((nfile + 1))
  done < <(arqs_sql)
  [ "$nfile" = "$N_FILES" ] || die "o kit espera $N_FILES arquivos SQL pinados; arqs_sql tem $nfile"
  [ "$(grep -c '^FILE ' "$PINS_TXT")" = "$nfile" ] || die "pins.txt deve ter exatamente $nfile linhas FILE (pins desatualizados); rode ./repin.sh"
  [ "$(grep -c '^EXPECT ' "$PINS_TXT")" -ge 1 ] || die "pins.txt sem linhas EXPECT (rode ./repin.sh)"
  # md5 das funções/objetos = lidos do TEXTO das migrations: o pins.txt tem de ser IGUAL ao que o texto de agora dá
  want="$(deriva_pins)" || exit 1
  got="$(pins_derivados || true)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre as linhas derivadas do texto das migrations de hoje (<) e as do pins.txt (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "as linhas derivadas do pins.txt não batem com o texto das migrations (pins desatualizados): rode ./repin.sh (o controlador)"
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

# Blob que o Passo 0 recebe em `-v pins=...`: as linhas derivadas, como estão no pins.txt. Sem md5 escrito à mão em lugar nenhum. O md5 do blob vai junto (-v pins_md5=...) e o passo0.sql confere que o texto chegou inteiro.
pins_blob() { pins_derivados; }
pins_blob_md5() { printf '%s' "$(pins_blob)" | md5stdin; }
# Só as linhas FN das migrations que ESTA ida aplica (CHAVES_IDA): o backup guarda o texto ANTES só destas funções (as da base já estão em produção e têm o backup dos deploys anteriores).
pins_blob_ida() {
  local k
  for k in $CHAVES_IDA; do pins_derivados | awk -F'|' -v k="$k" '$1=="FN" && $2==k'; done
}
# Só as linhas FN da liga (450000): o backup guarda o texto ANTES dela também.
pins_blob_liga() {
  local k
  for k in $CHAVES_LIGA; do pins_derivados | awk -F'|' -v k="$k" '$1=="FN" && $2==k'; done
}
# As assinaturas (sem duplicata) das funções que a ida/liga trocam ou criam, e as 2 de ACL (a 420000 fecha o EXECUTE de authenticated nas 2 antigas): o backup grava texto e ACL de cada uma.
pins_assinaturas_ida() { { pins_blob_ida; pins_blob_liga; } | awk -F'|' '{print $3}' | LC_ALL=C sort -u; }
pins_assinaturas_acl() { pins_derivados | awk -F'|' '$1=="ACL"{print $3}' | LC_ALL=C sort -u; }

# ---------------------------------------------------------------------------------------------------------------------
# git
# ---------------------------------------------------------------------------------------------------------------------
# Lista (ordenada) dos arquivos da ÁRVORE (tudo, menos savepoints/, docs/ e .superpowers/ = SITE_PATHSPEC) que o HEAD tem de diferente do 63º.
diff_site_da_base() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE63" HEAD -- "${SITE_PATHSPEC[@]}" | LC_ALL=C sort; }
confere_expect() {
  local want got
  want="$(expect_dos_pins)"; got="$(diff_site_da_base)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre a lista EXPECT do pins.txt (<) e o que o HEAD tem além do 63º (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "a lista de arquivos do site mudou desde a revisão (ou o HEAD não é o revisado): o controlador roda ./repin.sh após a revisão — nada foi aplicado nem publicado"
  fi
}
# Lista (uma por linha, sem .sql) as migrations que o HEAD tem além do 63º (LIÇÃO DO INCIDENTE DO 54º: o Passo 0 PROVA que não há outra migration pendente — nem alterada): TODA migration do repo que NÃO está em produção. Só podem sobrar as da ida e da liga.
migrations_alem_da_base() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE63" HEAD -- supabase/migrations | sed 's#.*/##; s#\.sql$##' | LC_ALL=C sort; }
# O `git log` das migrations entre "produção hoje" (o 63º) e o HEAD, para o dono VER (data, commit, assunto). A prova é o conjunto acima, não esta lista.
log_migrations_alem_da_base() { git -c core.quotepath=off -C "$ROOT" log --reverse --date=short --format='%h %ad %s' "$BASE63..HEAD" -- supabase/migrations | cut -c1-150; }
# O que o HEAD tem de DIFERENTE do 63º em supabase/ (migrations, inversos, _down_drop, consulta, config...) é EXATAMENTE a lista de arqs_sql (todos "A" = adicionados).
# Qualquer outra migration (nova OU alterada) = PARE: não se aplica banco no escuro.
confere_supabase_so_esta_frente() {
  local got want rel lista esperada k
  got="$(git -c core.quotepath=off -C "$ROOT" diff --name-status "$BASE63" HEAD -- supabase | LC_ALL=C sort)"
  want="$(while IFS= read -r rel; do printf 'A\t%s\n' "$rel"; done < <(arqs_sql) | LC_ALL=C sort)"
  if [ "$got" != "$want" ]; then
    echo "Diferença em supabase/ contra o 63º ($BASE63): esperado (<) x achado (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "supabase/ do HEAD difere do 63º em algo além das $N_MIGS migration(ões) da ida, da liga ($N_LIGA), dos inversos, dos _down_drop e da consulta do Loss geral: há migration a mais (ou a menos, ou alterada) — não aplique no escuro"
  fi
  lista="$(migrations_alem_da_base | tr '\n' ' ' | sed 's/ $//')"
  esperada="$(for k in $CHAVES_IDA $CHAVES_LIGA; do nome_mig "$k"; done | LC_ALL=C sort | tr '\n' ' ' | sed 's/ $//')"
  [ "$lista" = "$esperada" ] || die "as migrations do HEAD além do 63º são ($lista), esperado ($esperada): não aplique no escuro"
}

# Conferência pelo GIT (o banco não tem tabela de controle). Roda ANTES de tocar no banco (Passo 0/ida) e no portão do site.
confere_git() {
  [ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "branch errada (esperava $BRANCH_ESPERADA)"
  local sujos; sujos="$(git -C "$ROOT" status --porcelain -- "${SITE_PATHSPEC_LOCAL[@]}")"
  [ -z "$sujos" ] || { printf 'Arquivos alterados/novos (não versionados = "??") neste checkout:\n%s\n' "$sujos" >&2; die "a worktree tem arquivo alterado ou não versionado fora de savepoints/docs/.superpowers (lista acima; src/routeTree.gen.ts é gerado e não conta). Arquivo \"??\" que não é do projeto: MOVA para fora da worktree (mv <arquivo> ~/) e refaça. Arquivo versionado alterado: NÃO commite, cole a lista para o controlador"; }
  git -C "$ROOT" merge-base --is-ancestor "$BASE63" HEAD || die "o código do 63º ($BASE63, Deploy A2) não é ancestral deste HEAD: este checkout não contém o que está no ar — publicar este site o DESFARIA (esta branch tem de nascer do 63º; veja o README)"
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
  echo "OK git: o código do 63º ($BASE63) está contido; o HEAD só acrescenta $N_MIGS migration(ões) da ida + $N_LIGA da liga (+ os inversos, os _down_drop e a consulta do Loss geral) e os $(grep -c '^EXPECT ' "$PINS_TXT") arquivos da lista EXPECT; md5 dos $N_FILES SQL conferem com pins.txt; código = o revisado ($ref)."
  echo "     migrations entre o 63º ($BASE63) e o HEAD (git log):"
  log_migrations_alem_da_base | sed 's/^/       /'
  echo "     = exatamente as $((N_MIGS + N_LIGA)) deste deploy ($(migrations_alem_da_base | wc -l | tr -d ' ')); nenhuma outra pendente (nem alterada) em supabase/. Pinos derivados do TEXTO das migrations: $(pins_derivados | wc -l | tr -d ' ') linhas (FN/NEU/FICA/DEP/EXI/TRG/IDX/CHK/COL/XTRG/XCOL/XCHK/ACL/NOAR)."
}

# A consulta do Loss geral (supabase/consultas/lossg_passo0.sql: 1 SELECT, só leitura), rodada à parte numa transação READ ONLY; devolve UMA linha "a|b|c|d|e|f|g|h" (as 8 colunas, na ordem do arquivo):
#   nulos_aviamento | nulos_insumo | nulos_em_cad_cortado | baixa_mudaria | baixa_antiga | baixa_nova | zero_com_planejada_nao_cortado | lojas_com_requisito_separar_enviar
# $1 = "estrito" (padrão): confere o md5 do arquivo contra o pins.txt e PARA se faltar/divergir | "solto" (modo volta, emergência): sem pino; se não conseguir rodar, devolve zeros e AVISA no stderr.
roda_lossg() {
  local modo="${1:-estrito}" out
  if [ "$modo" = "estrito" ]; then
    confere_file_pin "$CONSULTA_LOSSG"
  elif [ ! -f "$LOSSG_SQL" ]; then
    echo "AVISO (modo volta): $CONSULTA_LOSSG não existe neste checkout: a consulta do Loss geral NÃO foi rodada (os números dela saem 0 e NÃO valem)." >&2
    printf '0|0|0|0|0|0|0|0\n'; return 0
  fi
  out="$( { echo 'BEGIN TRANSACTION READ ONLY;'; cat "$LOSSG_SQL"; echo; echo ';'; echo 'ROLLBACK;'; } | psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -f - 2>&1 )" || {
    if [ "$modo" = "estrito" ]; then printf '%s\n' "$out" | tail -5 >&2; die "a consulta do Loss geral ($CONSULTA_LOSSG) falhou: sem ela não há como provar que a 440000 não mexe no estoque. NADA foi aplicado."; fi
    echo "AVISO (modo volta): a consulta do Loss geral falhou (os números dela saem 0 e NÃO valem)." >&2; printf '0|0|0|0|0|0|0|0\n'; return 0; }
  out="$(printf '%s\n' "$out" | grep -E '^[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+(\.[0-9]+)?\|[0-9]+(\.[0-9]+)?\|[0-9]+\|[0-9]+$' | head -1 || true)"
  if [ -z "$out" ]; then
    [ "$modo" != "estrito" ] || die "a consulta do Loss geral não devolveu as 8 colunas esperadas (formato inesperado). NADA foi aplicado."
    echo "AVISO (modo volta): a consulta do Loss geral não devolveu o formato esperado (os números dela saem 0 e NÃO valem)." >&2; printf '0|0|0|0|0|0|0|0\n'; return 0
  fi
  printf '%s\n' "$out"
}

# Roda o Passo 0 (SQL só leitura) passando os pinos do pins.txt e o resultado da consulta do Loss geral. Saída inteira em stdout; erro de conexão/SQL = exit != 0.
# $1 = "estrito" (padrão) | "solto" (modo volta).
roda_passo0() {
  local modo="${1:-estrito}" lg a b c d e f g h
  lg="$(roda_lossg "$modo")" || return 1
  IFS='|' read -r a b c d e f g h <<<"$lg"
  # nmig = TODAS as migrations que o blob traz (a base + a ida + a liga); ordem = a ORDEM DO DEPLOY; ida_keys/liga_keys = as que a ida aplica e a que liga depois do site (o resto da base tem de estar em DEPOIS).
  psql -X -q -v ON_ERROR_STOP=1 -v "pins=$(pins_blob)" -v "pins_md5=$(pins_blob_md5)" -v "nmig=$N_TODAS" -v "ordem=$ORDEM_DEPLOY" -v "ida_keys=$CHAVES_IDA" -v "liga_keys=$CHAVES_LIGA" \
       -v "lg_nulos_aviamento=$a" -v "lg_nulos_insumo=$b" -v "lg_nulos_em_cad_cortado=$c" -v "lg_baixa_mudaria=$d" -v "lg_baixa_antiga=$e" -v "lg_baixa_nova=$f" \
       -v "lg_zero_com_planejada_nao_cortado=$g" -v "lg_lojas_com_requisito_separar_enviar=$h" -f "$PASSO0_SQL"
}

# ---------------------------------------------------------------------------------------------------------------------
# Aplicação de SQL e relatórios
# ---------------------------------------------------------------------------------------------------------------------
# Relógio com fração de segundo (perl vem com o macOS) e diferença em segundos.
agora_s() { perl -MTime::HiRes=time -e 'printf "%.3f\n", time' 2>/dev/null || date +%s; }
dur_s() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.2f", b - a }'; }

# Aplica um arquivo SQL (migration/inverso/script) com ON_ERROR_STOP (fora de transação: cada migration tem BEGIN/COMMIT próprio); guarda o log; mostra os NOTICE; MEDE o tempo
# (DURACAO_ULTIMA, em segundos, da tentativa que passou; também vai para o log). 55P03/40P01 (trava de tempo/deadlock) = NADA mudou naquele arquivo: repete o MESMO arquivo até
# TENTATIVAS_TRAVA vezes, com ESPERA_TRAVA_S s entre elas (cada tentativa é uma transação nova; a anterior foi desfeita inteira). Qualquer outro erro = PARE e avise (não repete no escuro).
aplica_sql() {
  local arq="$1" nome="$2" log="$3" tmp rc t0 t1 tent=1 espera="$ESPERA_TRAVA_S" msg_die=""
  if [ "$MODO_ENSAIO" = "1" ] && [ "${KIT_ENSAIO_SEM_ESPERA:-}" = "1" ]; then espera=0; fi
  while :; do
    echo; echo ">>> aplicando $nome (tentativa $tent de $TENTATIVAS_TRAVA)"
    tmp="$(mktemp "${TMPDIR:-/tmp}/kit64-aplica.XXXXXX")"
    t0="$(agora_s)"
    set +e
    # (a tela esconde os avisos de rotina "já existe / não existe, skipping" e as linhas LOCATION; o LOG ($tmp, depois $log) guarda tudo)
    # APLICA_GUC (só o volta.sh define): NOME da GUC de CONFIRMAÇÃO da volta (app.confirmo_baixa_voltar_450000/440000). Entra como `-c "SET <guc> = 'sim'"` ANTES do `-f` no MESMO psql (sessão): é o
    # modo que os cabeçalhos dos _down prescrevem; não depende de o pooler repassar opções de startup (PGOPTIONS). O `SET LOCAL` antes do BEGIN do arquivo não valeria. Vale SÓ para este psql.
    # I1 — TRANSAÇÃO PRESA: `idle_in_transaction_session_timeout = 15s` na sessão de TODA aplicação que ALTERA o banco (ida, liga, volta, manter-estoque). Se a conexão ficar parada DENTRO de um BEGIN (terminal travado, rede
    # caída, o cliente morto sem o servidor perceber), o servidor derruba a sessão em 15 s e DESFAZ a transação — em vez de segurar as travas de tabela (ShareRowExclusive/AccessExclusive em modelos, tenant_config...) por minutos
    # e deixar o app parado. Seguro para os passos legítimos: o `psql -f` manda o statement seguinte logo que termina o anterior (o tempo "parado dentro da txn" medido nos 14 passos é de décimos de segundo; um statement LONGO
    # conta como ATIVO, não como parado) — mas NÃO ponha `\! sleep`, `\prompt` nem `\watch` dentro de BEGIN...COMMIT num arquivo aplicado por aqui. Tem de vir ANTES do SET da confirmação e do -f (cada -c é executado na ordem dada).
    if [ -n "${APLICA_GUC:-}" ]; then
      case "$APLICA_GUC" in app.confirmo_baixa_voltar_450000|app.confirmo_baixa_voltar_440000) ;; *) die "APLICA_GUC inesperada ($APLICA_GUC): não aplico." ;; esac
      psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "SET idle_in_transaction_session_timeout = '15s'" -c "SET $APLICA_GUC = 'sim'" -f "$arq" 2>&1 | tee "$tmp" | { grep -v -E '(already exists|does not exist), skipping|^LOCATION:' || true; }
    else
      psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "SET idle_in_transaction_session_timeout = '15s'" -f "$arq" 2>&1 | tee "$tmp" | { grep -v -E '(already exists|does not exist), skipping|^LOCATION:' || true; }
    fi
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
        echo "55P03/40P01 = NADA mudou nesta tentativa (trava de tempo/deadlock): repito o MESMO arquivo em ${espera} s (tentativa $((tent + 1)) de $TENTATIVAS_TRAVA)." >&2
        tent=$((tent + 1)); sleep "$espera"; continue
      fi
      die "55P03/40P01 nas $TENTATIVAS_TRAVA tentativas em $nome = NADA mudou (a txn foi desfeita). Tente de novo em horário mais calmo: rode o script outra vez (ele pula o que já passou). Log: $log"
    fi
    # M6 — CONEXÃO PERDIDA NO MEIO (o servidor derrubou a sessão, p.ex. o limite de 15 s parado dentro da transação; ou a rede caiu; ou o servidor reiniciou): o passo é TUDO-OU-NADA, mas o kit NÃO sabe se o COMMIT chegou a valer
    # (a queda pode ter vindo antes ou depois dele). Não é "erro do SQL": a resposta certa é rodar o MESMO script de novo — ele lê o estado REAL do banco (Passo 0) e continua de onde parou; nunca a volta, nunca o arquivo à mão.
    if grep -q -E 'server closed the connection unexpectedly|terminating connection|idle-in-transaction|25P03|could not receive data from server|SSL SYSCALL|SSL connection has been closed unexpectedly|connection to (the )?server (on socket |at )?.*was lost|no connection to the server' "$tmp"; then
      echo >&2; echo "============================================================" >&2
      echo "A CONEXÃO COM O BANCO CAIU NO MEIO de $nome." >&2
      echo "   O que isso quer dizer: este passo é TUDO-OU-NADA (uma transação só), mas o kit NÃO sabe se ele chegou a valer: pode ter concluído ou não." >&2
      # o texto depende de QUEM está rodando: dentro da volta "não rode a volta" não faz sentido (é a própria volta); o manter-estoque relê o banco sozinho, logo em seguida
      local quem; quem="$(basename "$0")"
      case "$quem" in
        volta.sh)
          echo "   O que fazer: NÃO rode o arquivo SQL à mão e NÃO pule nenhum passo. Rode ./volta.sh DE NOVO: ele lê o estado REAL do banco, confere o que já voltou e só faz o que falta (o que já voltou, ele pula)." >&2
          msg_die="conexão perdida no meio de $nome (pode ter concluído ou não): rode ./volta.sh de novo — ele lê o estado real e continua do passo que falta. Não rode o SQL à mão." ;;
        manter-estoque.sh)
          echo "   O que fazer: NÃO rode o arquivo SQL à mão. O próprio manter-estoque.sh vai RELER o banco agora e dizer, logo abaixo, se o UPDATE valeu (gravou / não gravou / não fecha)." >&2
          msg_die="conexão perdida no meio de $nome (pode ter concluído ou não): o script relê o banco e diz o que houve; não rode o SQL à mão." ;;
        *)
          echo "   O que fazer: NÃO rode a volta e NÃO rode o arquivo SQL à mão. Rode o MESMO script de novo ($quem): ele lê o estado REAL do banco e só faz o que falta (o que já passou, ele pula)." >&2
          msg_die="conexão perdida no meio de $nome (pode ter concluído ou não): rode $quem de novo — ele lê o estado real. Não rode a volta nem o SQL à mão." ;;
      esac
      echo "   Se cair de novo, pare e avise (rede, ou algo derrubando a sessão). Log: $log" >&2
      echo "============================================================" >&2
      rm -f "$tmp"
      die "$msg_die"
    fi
    # não CONECTOU (antes de qualquer SQL): nada mudou
    if grep -q -E 'could not connect to server|could not translate host name|timeout expired|Connection refused|connection to server at .* failed|connection to server on socket .* failed' "$tmp"; then
      rm -f "$tmp"
      die "não consegui conectar ao banco para aplicar $nome (rede? URL? banco fora do ar?): NADA mudou. Confira a conexão e rode $(basename "$0") de novo. Log: $log"
    fi
    GUARDA_VOLTA=0
    if grep -q -E 'lossg(450|440)_down:' "$tmp"; then
      GUARDA_VOLTA=1
      # a GUARDA da volta (P0001, nada mudou NESTE arquivo): explica em português claro, nunca confirma sozinha
      echo >&2; echo "============================================================" >&2
      echo "A VOLTA PAROU DE PROPÓSITO em $nome (a guarda do banco; a transação deste passo foi DESFEITA: este arquivo não mudou nada)." >&2
      { grep -E 'lossg(450|440)_down:' "$tmp" | sed -E 's/^.*(lossg(450|440)_down:)/   banco: \1/' | head -3 | cut -c1-600; } >&2 || true
      if grep -q -E 'fariam a 440000_down PARAR|PARAR e a baixa|baixa de estoque mudar|app.confirmo_baixa_voltar' "$tmp"; then
        echo "   O que isso quer dizer: voltar este passo mudaria SOZINHA a baixa de estoque de linhas de aviamento de CAD já cortado (a baixa voltaria a ser a PLANEJADA)." >&2
        echo "   Duas saídas: (a) aceitar: rode ./volta.sh de novo e digite as confirmações ACEITO-BAIXA-… (o kit só então liga a confirmação de sessão, só para este passo); (b) corrigir os dados com o dono ANTES e rodar ./volta.sh de novo." >&2
        echo "   ANTES de aceitar: guarde a lista INTEIRA dos itens CONFERIDOS (supabase/consultas/lossg_conferidos_antes_da_volta.sql, só leitura): o ./volta.sh a salva na pasta da volta quando o arquivo está no checkout." >&2
      else
        echo "   O que isso quer dizer: o banco achou algo fora do esperado (outra frente mexeu por cima, ou a ordem da volta não é a do deploy). NÃO force: avise." >&2
      fi
      echo "   Passos que já tinham sido feitos ANTES deste continuam feitos; ./volta.sh retoma de onde parou. Log: $log" >&2
      echo "============================================================" >&2
    fi
    rm -f "$tmp"
    [ "$GUARDA_VOLTA" = "1" ] && die "a guarda da volta parou $nome (explicação acima); nada deste passo mudou. Log: $log"
    die "erro fora de 55P03/40P01 em $nome = PARE e avise (não tente de novo no escuro). Log: $log"
  done
}

# Só o TEXTO dos NOTICE de um log do psql (VERBOSITY=verbose: "psql:<arquivo>:<linha>: NOTICE:  00000: <mensagem>"), filtrando pelas mensagens que começam com os prefixos dados
# (regex ERE; ex.: "eobr|tecmes"). $1 = arquivo de log, $2 = regex do prefixo.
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
# Há backup recente SEM dump (OK-SEM-DUMP, < 6h) deste modo/alvo? 0 = sim (só para explicar por que a ida recusou: ela EXIGE o OK-COMPLETO).
tem_backup_sem_dump() { local f modo alvo; [ -d "$BKP_RAIZ" ] || return 1; modo="$(modo_atual)"; alvo="$(alvo_para_marca)"
  while IFS= read -r f; do marcador_confere "$f" "$modo" "$alvo" && return 0; done < <(find "$BKP_RAIZ" -name 'OK-SEM-DUMP' -mmin -360 2>/dev/null); return 1; }
# I2 — o DUMP do backup é o que o marcador diz que é? $1 = pasta do backup. O backup.sh lê o dump INTEIRO (pg_restore -f /dev/null: pega arquivo cortado, que o sumário `pg_restore -l` não pega) e grava no marcador
# `dump_arquivo` + `dump_bytes` + `dump_md5`; a ida, a liga e a volta chamam esta função, que confere EXISTÊNCIA + TAMANHO + MD5 do arquivo contra o marcador (pega disco cheio, arquivo cortado/trocado/apagado depois).
# 0 = confere (ou o marcador é OK-SEM-DUMP, "dump nenhum": a escolha explícita do dono); 1 = NÃO confere (o motivo vai para o stderr; quem chama decide se PARA ou se pede confirmação).
confere_dump_do_backup() {
  local pasta="$1" m arq tam md t
  if [ -f "$pasta/OK-COMPLETO" ]; then m="$pasta/OK-COMPLETO"; elif [ -f "$pasta/OK-SEM-DUMP" ]; then m="$pasta/OK-SEM-DUMP"; else echo "a pasta $pasta não tem marcador de backup (OK-COMPLETO/OK-SEM-DUMP)" >&2; return 1; fi
  arq="$(sed -n 's/^dump_arquivo //p' "$m" 2>/dev/null | head -1)"; tam="$(sed -n 's/^dump_bytes //p' "$m" 2>/dev/null | head -1)"; md="$(sed -n 's/^dump_md5 //p' "$m" 2>/dev/null | head -1)"
  if [ "$m" = "$pasta/OK-SEM-DUMP" ]; then
    [ "$arq" = "nenhum" ] && return 0
    echo "o marcador OK-SEM-DUMP de $pasta não declara 'dump_arquivo nenhum' (backup feito por uma versão antiga do backup.sh): refaça o backup" >&2; return 1
  fi
  if [ -z "$arq" ] || [ -z "$tam" ] || [ -z "$md" ]; then echo "o marcador de $pasta não traz o tamanho e o md5 do dump (backup feito por uma versão antiga do backup.sh): refaça ./backup.sh" >&2; return 1; fi
  case "$arq" in */*|.*|"") echo "o marcador de $pasta aponta para um nome de dump inesperado ($arq)" >&2; return 1 ;; esac
  [ -f "$pasta/$arq" ] || { echo "o dump $pasta/$arq NÃO existe mais (foi apagado ou movido)" >&2; return 1; }
  t="$(wc -c < "$pasta/$arq" | tr -d ' ')"
  [ "$t" = "$tam" ] || { echo "o dump $pasta/$arq tem $t bytes e o marcador diz $tam (arquivo cortado ou trocado)" >&2; return 1; }
  [ "$(md5f "$pasta/$arq")" = "$md" ] || { echo "o md5 do dump $pasta/$arq NÃO bate com o do marcador (arquivo alterado ou corrompido depois do backup)" >&2; return 1; }
  return 0
}
# O md5 do pins.txt INTEIRO (todas as linhas: derivadas, FILE, EXPECT, SITE_REF): o marcador "site no ar" grava este valor e a liga só segue se o pins.txt de agora é BYTE A BYTE o mesmo da hora do portão (o repin muda o arquivo).
pins_arquivo_md5() { md5f "$PINS_TXT"; }
# Backup MAIS RECENTE (por mtime) com menos de 6h, com marcador de conferência OK-* E com o MESMO modo e o MESMO alvo desta execução (backup de outro banco/modo não vale); imprime a pasta (vazio se não houver)
backup_recente() {
  local f best="" modo alvo ignorados=0
  [ -d "$BKP_RAIZ" ] || return 0
  modo="$(modo_atual)"; alvo="$(alvo_para_marca)"
  while IFS= read -r f; do
    if ! marcador_confere "$f" "$modo" "$alvo"; then ignorados=$((ignorados + 1)); continue; fi
    if [ -z "$best" ] || [ "$f" -nt "$best" ]; then best="$f"; fi
  done < <(if [ "${BACKUP_ACEITA_SEM_DUMP:-0}" = "1" ]; then find "$BKP_RAIZ" \( -name 'OK-COMPLETO' -o -name 'OK-SEM-DUMP' \) -mmin -360 2>/dev/null; else find "$BKP_RAIZ" -name 'OK-COMPLETO' -mmin -360 2>/dev/null; fi)
  [ "$ignorados" -eq 0 ] || echo "AVISO: ignorei $ignorados marcador(es) de backup que NÃO são deste modo ($modo) e deste alvo ($alvo)." >&2
  [ -z "$best" ] || dirname "$best"
}

# O registro do backup da ida (backup-usado-na-ida.txt) é EXIGIDO pela liga (e conferido pela volta). Se a ida JÁ está feita (POS-IDA) e o registro sumiu, a pasta foi apagada ou o dump deixou de conferir, a ida.sh chama esta
# função (a ida não aplica nada nessa situação): ela REFAZ o registro com o backup CONFERIDO mais recente (< 6 h, mesmo modo e alvo) e o marca como REFEITO depois da ida (o kit não sabe se o dump é de antes ou de depois dela) — é a rede de segurança para a 450000, NÃO a volta ao 63º
# (a volta ao 63º é sempre o ./volta.sh; o dump de ANTES da ida, se ainda existir na pasta, continua sendo o backup de dados de antes). Sem backup recente: PARA e manda rodar ./backup.sh e ./ida.sh.
#
# O backup registrado também tem de ser DESTE banco e DESTE modo (o marcador da pasta diz "modo" e "alvo"): registro que já existe e é de OUTRO alvo = PARE com mensagem clara (não se "refaz" por cima sem o controlador saber).
# O marcador (OK-COMPLETO, ou OK-SEM-DUMP) da pasta de backup $1: imprime o caminho (vazio se a pasta não tem nenhum).
marcador_do_backup() { if [ -f "$1/OK-COMPLETO" ]; then printf '%s' "$1/OK-COMPLETO"; elif [ -f "$1/OK-SEM-DUMP" ]; then printf '%s' "$1/OK-SEM-DUMP"; fi; }
# 0 = o backup da pasta $1 foi feito para ESTE modo e ESTE alvo (marcador_confere no marcador da pasta); 1 = de outro banco/modo, ou o marcador não diz (backup.sh antigo).
backup_da_pasta_confere_alvo() { local m; m="$(marcador_do_backup "$1")"; [ -n "$m" ] && marcador_confere "$m" "$(modo_atual)" "$(alvo_para_marca)"; }
# "modo X, alvo Y" do marcador da pasta $1 (para as mensagens; alvo = host:porta/banco, sem usuário nem senha).
backup_da_pasta_diz() {
  local m mo al; m="$(marcador_do_backup "$1")"
  if [ -z "$m" ]; then printf 'a pasta não tem marcador'; return 0; fi
  mo="$(sed -n 's/^modo //p' "$m" 2>/dev/null | head -1)"; al="$(sed -n 's/^alvo //p' "$m" 2>/dev/null | head -1)"
  printf 'marcador diz modo %s, alvo %s' "${mo:-(não diz)}" "${al:-(não diz)}"
}
# Texto único do PARE/AVISO de "backup registrado é de outro banco/modo" ($1 = pasta).
msg_backup_outro_alvo() { printf 'o backup registrado para a ida (%s) NÃO é deste banco/modo: este é modo %s, alvo %s, e o %s' "$1" "$(modo_atual)" "$(alvo_para_marca)" "$(backup_da_pasta_diz "$1")"; }

garante_registro_do_backup() {
  local usado="$BKP_RAIZ/backup-usado-na-ida.txt" pasta="" bk
  if [ -s "$usado" ]; then
    pasta="$(sed -n 's/^pasta //p' "$usado" | head -1)"
    if [ -n "$pasta" ] && [ -d "$pasta" ] && confere_dump_do_backup "$pasta" >/dev/null 2>&1; then
      backup_da_pasta_confere_alvo "$pasta" || die "$(msg_backup_outro_alvo "$pasta"). Registro: $usado. Nada foi alterado. PARE e avise o controlador (ele decide; se o registro é de uma ida ANTIGA em outro banco, a saída é MOVER o arquivo $usado para outro lugar — não apagar — e rodar ./ida.sh de novo, que refaz o registro com um backup DESTE banco, se houver um de menos de 6 h)."
      echo "Registro do backup da ida: OK ($pasta; dump confere com o marcador; mesmo modo e alvo). Nada a refazer."
      return 0
    fi
  fi
  echo
  echo "AVISO: o registro do backup que a ida usou ($usado) NÃO está utilizável (${pasta:+registrado: $pasta; }sumiu, a pasta não existe mais ou o dump deixou de conferir com o marcador). A liga e a volta precisam dele."
  bk="$(backup_recente)"
  [ -n "$bk" ] || die "não há backup CONFERIDO de menos de 6 h (mesmo modo $(modo_atual) e alvo $(alvo_para_marca)) para refazer o registro. Rode ./backup.sh e depois ./ida.sh de novo (com a ida já feita ela só confere o banco e refaz este registro). Nada foi alterado no banco."
  confere_dump_do_backup "$bk" || die "o backup mais recente ($bk) não confere com o marcador (motivo acima): rode ./backup.sh de novo e depois ./ida.sh. Nada foi alterado no banco."
  printf 'pasta %s\nsituacao_na_ida %s\nmodo %s\nalvo %s\ngravado em %s\n' "$bk" "POS-IDA (registro REFEITO depois da ida: o kit nao sabe se este backup e de antes ou de depois dela)" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$usado"
  echo "Registro REFEITO com o backup $bk (dump conferido, < 6 h). ATENÇÃO: o kit não sabe se este dump é de antes ou de depois da ida: ele serve de rede de segurança para a 450000 (./liga.sh), NÃO conte com ele como o estado de antes da ida (a volta ao 63º é o ./volta.sh)."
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
# marca que o próprio portão gravou ao criá-la (no git-dir da worktree, fora da árvore). Qualquer outra worktree conhecida (as do projeto: lancamentos-atributo, exportar-vermelho-tecido...) cai em (d)/(e) e NUNCA é removida.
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
  exige_ensaio_ganchos   # no ensaio KIT_ENSAIO_BUILD_DIR é obrigatório (senão recriaria a cópia REAL ~/deploy-build/deploy-64)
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
  printf 'cópia de build do kit do Deploy 64 (portao-site.sh) criada em %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$(git -C "$real" rev-parse --absolute-git-dir)/$MARCA_BUILD"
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



# ---------------------------------------------------------------------------------------------------------------------
# Version ID ATIVO do Worker no Cloudflare. SÓ LEITURA. Define VERSAO_ATIVA ou PARA. Antes do site novo = a VOLTA do site (o do 63º: VERSAO_63).
# $1 = pasta de onde rodar o wrangler (a cópia de build). Tem de haver EXATAMENTE 1 versão com tráfego, a 100% (deploy gradual / 2 versões = PARE: houve publicação depois do 63º).
# No ENSAIO lê o arquivo KIT_ENSAIO_VERSAO_ATIVA_ARQ (saída simulada de `wrangler deployments status --json`); nunca consulta o Cloudflare.
# ---------------------------------------------------------------------------------------------------------------------
le_versao_ativa() {
  local json lista nativ id pct
  if [ "$MODO_ENSAIO" = "1" ]; then
    [ -n "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ] || die "MODO ENSAIO sem KIT_ENSAIO_VERSAO_ATIVA_ARQ: o ensaio não consulta o Cloudflare de verdade; aponte o gancho para um arquivo com a saída SIMULADA de 'wrangler deployments status --json'."
    [ -f "$KIT_ENSAIO_VERSAO_ATIVA_ARQ" ] || die "KIT_ENSAIO_VERSAO_ATIVA_ARQ não existe: $KIT_ENSAIO_VERSAO_ATIVA_ARQ"
    json="$(cat "$KIT_ENSAIO_VERSAO_ATIVA_ARQ")"
  else
    json="$(cd "$1" && npx wrangler deployments status --name sistrama --json 2>/dev/null)" \
      || die "não consegui ler a versão ATIVA do Worker no Cloudflare ('npx wrangler deployments status --name sistrama --json' falhou: sem login? sem rede?). Faça 'npx wrangler login' (a mesma conta do deploy) e rode o portão de novo. Sem ler o Version ID ativo o portão não prova que o 63º está no ar e a volta do site fica sem prova — NADA foi publicado."
  fi
  lista="$(printf '%s' "$json" | perl -MJSON::PP -e 'local $/; my $t = <STDIN>; $t =~ s/^[^{]*//; my $j = eval { decode_json($t) }; exit 3 unless $j && ref($j->{versions}) eq "ARRAY"; for my $v (@{$j->{versions}}) { print(($v->{version_id} // ""), " ", ($v->{percentage} // ""), "\n") }')" \
    || die "a resposta do 'wrangler deployments status --json' não tem o formato esperado (lista 'versions'): não sei qual versão está ativa. Veja no painel Cloudflare (Workers > sistrama > Deployments) e avise. NADA foi publicado."
  nativ=0; VERSAO_ATIVA=""
  while read -r id pct; do
    [ -n "$id" ] || continue
    case "$pct" in ""|*[!0-9.]*) die "percentual de tráfego inesperado ('$pct') na resposta do wrangler. NADA foi publicado." ;; esac
    if awk -v p="$pct" 'BEGIN { exit !(p + 0 > 0) }'; then
      nativ=$((nativ + 1)); VERSAO_ATIVA="$id"
      awk -v p="$pct" 'BEGIN { exit !(p + 0 == 100) }' || die "a versão ativa $id está com ${pct}% do tráfego (deploy GRADUAL): não é uma versão única a 100%. Houve publicação depois do 63º ou um rollout em andamento: PARE e avise. NADA foi publicado."
    fi
  done <<<"$lista"
  [ "$nativ" = "1" ] || die "há $nativ versões recebendo tráfego no Cloudflare (esperado EXATAMENTE 1, a 100%): houve publicação/rollout inesperado e este site poderia desfazê-lo. PARE e avise. NADA foi publicado."
  printf '%s' "$VERSAO_ATIVA" | LC_ALL=C grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' || die "o Version ID lido do Cloudflare não tem o formato de UUID: não vou gravá-lo. NADA foi publicado."
}

# ANTES de publicar: o ID lido por le_versao_ativa TEM de ser o do 63º (VERSAO_63): é a volta do site e prova que nada foi publicado entre o Deploy A2 e este. Outro ID = PARE (alguém publicou outra coisa; se o próprio 64º já
# foi publicado, o portão não precisa rodar de novo: use ./portao-site.sh --no-ar para só conferir). Só o controlador troca VERSAO_63 no lib-kit.sh (depois de conferir no painel o que está no ar).
confere_versao_63() {
  [ "$VERSAO_ATIVA" = "$VERSAO_63" ] || die "a versão ATIVA no Cloudflare ($VERSAO_ATIVA) NÃO é o 63º ($VERSAO_63): ou alguém publicou outra coisa depois do Deploy A2, ou o Deploy 64 JÁ foi publicado (então este portão não precisa rodar de novo; ./portao-site.sh --no-ar confere). NADA foi publicado. Confira no painel (Workers > sistrama > Deployments) e avise o controlador — a volta do site é o 63º, e só ele troca VERSAO_63 no lib-kit.sh."
}

# Pasta de onde rodar o `npx wrangler` SÓ-LEITURA (volta, liga, portão --no-ar): a cópia de build, se ainda existir com o wrangler instalado; senão esta worktree. (No ensaio o le_versao_ativa lê o arquivo simulado e ignora a pasta.)
dir_wrangler() { if [ -x "$BUILD_DIR/node_modules/.bin/wrangler" ]; then printf '%s' "$BUILD_DIR"; else printf '%s' "$ROOT"; fi; }

# Depois da PUBLICAÇÃO: o Version ID ativo (lido por le_versao_ativa) tem de ser OUTRO que o do 63º. Igual ao 63º = o site novo NÃO está no ar (a 450000 NÃO pode rodar); outro ID = o novo (o dono anota o ID que o wrangler imprimiu no deploy).
confere_site_novo_no_ar() {
  [ "$VERSAO_ATIVA" != "$VERSAO_63" ] || die "a versão ATIVA ($VERSAO_ATIVA) ainda é a do 63º: o site NOVO não está no ar. A 450000 só roda DEPOIS do site novo. Publique o site (roteiro do portão) e rode isto de novo."
}

# Roda uma consulta SÓ DE LEITURA do repositório (supabase/consultas/*.sql, pinada por md5) numa transação READ ONLY e grava o resultado em CSV. $1 = caminho relativo, $2 = arquivo de saída.
roda_consulta_ro() {
  confere_file_pin "$1"
  { echo 'BEGIN TRANSACTION READ ONLY;'; cat "$ROOT/$1"; echo; echo ';'; echo 'ROLLBACK;'; } | psql -X -q --csv -v ON_ERROR_STOP=1 -f - > "$2"
}
