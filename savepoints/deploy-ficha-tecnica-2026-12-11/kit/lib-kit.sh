#!/usr/bin/env bash
# DEPLOY DA FICHA TÉCNICA DA PEÇA COMPRADA (11/dez) — SÓ SITE (o banco NÃO muda nesta entrega). Funções comuns do kit.
# NÃO roda sozinho: os outros scripts fazem `. "$(dirname "$0")/lib-kit.sh"`.
# bash 3.2 do macOS: sem declare -A, sem mapfile, sem ${x,,}. Tudo com umask 077 (o que o kit grava só você lê).
# Este kit NÃO tem banco: nada de psql, URL de banco, Passo 0, ida, volta ou backup. Molde: savepoints/deploy-fotos-por-cor-2026-12-10/kit.
umask 077

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
PINS_TXT="$KIT/pins.txt"

BRANCH_ESPERADA="fix/ficha-tecnica-igual-servicos"
BASE57="4a975aa6"   # commit do código do 57º (Fotos por cor), que JÁ está em produção. Tudo no site (src/, supabase/, configs de build…) que o HEAD tem além disto = esta correção (lista EXPECT do pins.txt).
# Version ID do 57º no ar (rollback do site = voltar a este; e é o que TEM de estar ATIVO antes de publicar este site)
VERSAO_57="3e31425a-85c7-4b1c-aec3-f037d5950b3f"
KIB_57_NO_AR=2532   # tamanho do Worker (gzip, medido pelo wrangler) do 57º no ar; limite do plano Free = 3072
# O PINO DO CÓDIGO É A ÁRVORE INTEIRA (não uma lista de caminhos, que esquece arquivo que afeta o build: .npmrc, patches/, scripts/, index.html, *.config.*...),
# MENOS o que comprovadamente NÃO vai para o site: savepoints/ (os kits de deploy), docs/ e .superpowers/ (documentos/planos locais). Só estas 3 exclusões.
# Arrays (e não string) para o pathspec ':(exclude)...' não sofrer word-splitting. Todos os `git diff/status/log` do kit usam estes arrays.
SITE_EXCLUI=( ':(exclude)savepoints' ':(exclude)docs' ':(exclude).superpowers' )
SITE_PATHSPEC=( . "${SITE_EXCLUI[@]}" )
# Só para o `git status` ANTES do build (árvore suja): src/routeTree.gen.ts é GERADO pelo build/vite a partir de src/routes; uma regeração local dele não muda
# o que sobe (o build o refaz) e pararia o deploy à toa. O `git diff` contra o SITE_REF continua com a árvore inteira e cobre a versão commitada;
# DEPOIS do build a árvore inteira é conferida SEM esta exceção (SITE_PATHSPEC).
SITE_PATHSPEC_LOCAL=( "${SITE_PATHSPEC[@]}" ':(exclude)src/routeTree.gen.ts' )
SITE_PATHSPEC_TXT="a árvore inteira, menos savepoints/, docs/ e .superpowers/"

# Banco/host de PRODUÇÃO (ref do Supabase): o único que pode estar no .env e no bundle do site.
PROD_REF="ruinwcuabilumcspeyjk"
PROD_URL="https://${PROD_REF}.supabase.co"

die() { echo "PARE: $*" >&2; exit 1; }

# pins.txt = a versão APROVADA (gerada por ./repin.sh depois da revisão final): SITE_REF e EXPECT (lista exata dos arquivos do site em relação
# ao 57º). SEM linhas FILE/FN: esta entrega não tem migration nem função de banco.
site_ref() { awk '$1=="SITE_REF"{print $2; exit}' "$PINS_TXT"; }
pins_ok() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final)"
  [ -n "$(site_ref)" ] || die "pins.txt sem SITE_REF (rode ./repin.sh)"
  [ "$(grep -c '^EXPECT ' "$PINS_TXT")" -ge 1 ] || die "pins.txt sem linhas EXPECT (rode ./repin.sh)"
  if grep -Eq '^(FILE|FN) ' "$PINS_TXT"; then
    die "pins.txt tem linha FILE/FN (de migration/função): esta entrega é SÓ SITE e não tem banco — esse pins.txt não é o desta entrega (rode ./repin.sh)"
  fi
}

# Lista (ordenada) dos arquivos da ÁRVORE (tudo, menos savepoints/, docs/ e .superpowers/ = SITE_PATHSPEC) que o HEAD tem de diferente do 57º.
# Cobre tudo que pode afetar o build (src, supabase, .npmrc, patches/, scripts/, index.html, *.config.*, package*.json, public/...): mudança sem o PARE da
# revisão não passa. Sem aspas de caminho (core.quotepath=off).
diff_site_do_57() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE57" HEAD -- "${SITE_PATHSPEC[@]}" | LC_ALL=C sort; }
expect_dos_pins() { awk '$1=="EXPECT"{print $2}' "$PINS_TXT" | LC_ALL=C sort; }
confere_expect() {
  local want got
  want="$(expect_dos_pins)"; got="$(diff_site_do_57)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre a lista EXPECT do pins.txt (<) e o que o HEAD tem além do 57º (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "a lista de arquivos do site mudou desde a revisão (ou o HEAD não é o revisado): o controlador roda ./repin.sh após a revisão — nada foi publicado"
  fi
}

# Esta entrega NÃO tem banco: NADA em supabase/ (migration, inverso, config, consultas) pode diferir do 57º. Se diferir, o site novo
# poderia depender de banco que não foi aplicado (site novo + banco velho) — este kit não tem ida de banco, então PARA.
confere_sem_banco() {
  local got
  got="$(git -c core.quotepath=off -C "$ROOT" diff --name-status "$BASE57" HEAD -- supabase | LC_ALL=C sort)"
  if [ -n "$got" ]; then
    echo "Arquivos de supabase/ que o HEAD tem de diferente do 57º ($BASE57):" >&2; echo "$got" >&2
    die "esta entrega é SÓ SITE e não tem banco: qualquer mudança em supabase/ (migration, inverso...) exige um kit com ida de banco — nada foi publicado; avise o controlador"
  fi
}

# Conferência pelo GIT (roda ANTES do build). Serve ao portão; o repin usa só uma parte dela (não existe ainda o pins.txt novo).
confere_git() {
  [ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "branch errada (esperava $BRANCH_ESPERADA)"
  local sujos; sujos="$(git -C "$ROOT" status --porcelain -- "${SITE_PATHSPEC_LOCAL[@]}")"
  [ -z "$sujos" ] || { printf 'Arquivos alterados/novos (não versionados = "??") neste checkout:\n%s\n' "$sujos" >&2; die "a worktree tem arquivo alterado ou não versionado fora de savepoints/docs/.superpowers (lista acima; src/routeTree.gen.ts é gerado e não conta). Arquivo \"??\" que não é do projeto (ex.: diag-ficha-TPSM0059.sql): MOVA para fora da worktree (mv <arquivo> ~/) e refaça. Arquivo versionado alterado: NÃO commite, cole a lista para o controlador"; }
  git -C "$ROOT" merge-base --is-ancestor "$BASE57" HEAD || die "o código do 57º ($BASE57) não é ancestral deste HEAD: este checkout não contém as Fotos por cor que estão no ar — publicar este site as DESFARIA"
  pins_ok
  local ref; ref="$(site_ref)"
  git -C "$ROOT" rev-parse --verify -q "${ref}^{commit}" >/dev/null || die "o SITE_REF $ref do pins.txt não existe neste checkout — nada foi publicado"
  git -C "$ROOT" merge-base --is-ancestor "$ref" HEAD || die "o SITE_REF $ref não é ancestral (nem igual) ao HEAD — nada foi publicado"
  git -C "$ROOT" diff --quiet "$ref" HEAD -- "${SITE_PATHSPEC[@]}" \
    || die "o código do site mudou depois do commit revisado ($ref): o controlador roda ./repin.sh após a revisão — nada foi publicado"
  confere_expect
  confere_sem_banco
}

# Avisa (sem bloquear) se um arquivo com segredo (.env) está com permissão diferente de 600/400. $1 = caminho.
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
