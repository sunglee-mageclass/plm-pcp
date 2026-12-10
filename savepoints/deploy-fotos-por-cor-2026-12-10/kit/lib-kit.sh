#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR (10/dez) — funções comuns do kit. NÃO roda sozinho: os outros scripts fazem `. "$(dirname "$0")/lib-kit.sh"`.
# bash 3.2 do macOS: sem declare -A, sem mapfile, sem ${x,,}. Tudo com umask 077 (o que o kit grava só você lê).
umask 077

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
MIG="$ROOT/supabase/migrations"
ROLL="$ROOT/supabase/rollback"
PINS_TXT="$KIT/pins.txt"

BRANCH_ESPERADA="importar/fotos-por-cor"
BASE56="01286db5"   # commit do código do 56º (Exportar), que JÁ está em produção. Tudo no site (src/, supabase/, configs de build…) que o HEAD tem além disto = a feature "Fotos por cor" (lista EXPECT do pins.txt).
# Version ID do 56º no ar (rollback do site = voltar a este no painel Cloudflare; e é o que TEM de estar ATIVO antes de publicar este site)
VERSAO_56="b54b1962-3121-4a9e-a8dd-039c98b7f1a8"
# Caminhos que entram no build do site (e que o portão, o repin e o preflight conferem contra o SITE_REF do pins.txt): public/ sobe como asset,
# tsconfig.json resolve caminhos, bun.lock/bunfig.toml mexem nas dependências. Sem espaços nos nomes (usado sem aspas, de propósito).
SITE_PATHS="src supabase wrangler.jsonc vite.config.ts package.json package-lock.json public tsconfig.json bun.lock bunfig.toml"
# Só para o `git status` (árvore suja): src/routeTree.gen.ts é GERADO pelo build/vite a partir de src/routes; uma regeração local dele não muda o que sobe
# (o build o refaz) e pararia o deploy à toa. O `git diff` contra o SITE_REF continua com SITE_PATHS inteiro e cobre a versão commitada.
SITE_PATHS_LOCAL="$SITE_PATHS :(exclude)src/routeTree.gen.ts"

M="20261227100000_modelo_variante_foto_preencher"   # a ÚNICA migration desta entrega (+ o inverso ${M}_down em supabase/rollback)
# As 2 migrations do 56º (Exportar): o Passo 0 exige que as 2 funções delas já estejam DEPOIS em produção (o md5 DEPOIS é lido DELAS, como no kit do 56º).
M1="20261226100000_exportar_lancamento"
M2="20261226110000_export_tecido_colunas"

# md5 do prosrc das 3 funções que JÁ existem e que esta entrega NÃO toca (vêm da CÓPIA LOCAL: produção nunca foi lida; se diferir, o Passo 0 PARA e mostra o md5 real)
MD5_SALVAR_CORE="92ac7a0c7e6ae496c54b5d061a05c65f"   # public._modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)  (a guarda da migration confere este)
MD5_SALVAR="f53aceefa90d832571b64131c9d2d5a6"        # public.modelo_variante_foto_salvar(uuid,uuid,uuid,uuid,uuid,text)
MD5_LISTAR="b8653db2b9d364e2d3508494c92e5e2e"        # public.modelo_variante_fotos_listar(uuid)

BKP_RAIZ="${BKP_RAIZ:-$HOME/backup-fotos-por-cor-1012}"   # BKP_RAIZ só é trocado para testar o kit sem poluir a pasta de verdade

die() { echo "PARE: $*" >&2; exit 1; }

md5f() { if command -v md5 >/dev/null 2>&1; then md5 -q "$1"; else md5sum "$1" | cut -d' ' -f1; fi; }
md5stdin() { if command -v md5 >/dev/null 2>&1; then md5 -q; else md5sum | cut -d' ' -f1; fi; }

# URL do banco: arquivo da convenção do projeto (/tmp/dburl.txt). DBURL_FILE só existe para testar o kit contra a cópia local.
db_init() {
  DBURL_FILE="${DBURL_FILE:-/tmp/dburl.txt}"
  [ -r "$DBURL_FILE" ] || die "não consegui ler $DBURL_FILE (a URL do banco, convenção do projeto)"
  DB="$(cat "$DBURL_FILE")"
  [ -n "$DB" ] || die "$DBURL_FILE está vazio"
  local perm
  perm=$(stat -f '%Lp' "$DBURL_FILE" 2>/dev/null || stat -c '%a' "$DBURL_FILE" 2>/dev/null || echo "?")
  case "$perm" in
    600|400) ;;
    *) echo "!!!!!!!! AVISO: $DBURL_FILE está com permissão $perm — a URL tem a SENHA do banco e outros usuários desta máquina podem lê-la."
       echo "!!!!!!!! Rode agora (não bloqueia este deploy):  chmod 600 $DBURL_FILE" ;;
  esac
  export PGCONNECT_TIMEOUT=15   # sem rede o psql não pendura
  # Só o destino (host:porta/banco), SEM usuário nem senha: para você conferir ONDE o script vai agir.
  echo "banco alvo: $(db_alvo_seguro "$DB")"
}

# Destino de uma URL de banco sem credenciais. Só para URI postgres:// ou postgresql:// de UMA linha. Tira o esquema, a query ("?...") e tudo até o ÚLTIMO "@"
# (a senha pode ter "@", ":" ou "/"). Faz a limpeza nas 2 ordens (query antes do "@" e "@" antes da query): se não derem o MESMO resultado há "@" depois de um "?"
# (ambíguo: pode ser parte da senha) e nada é mostrado. O resultado só é impresso se for host[:porta][/banco] com caracteres simples; qualquer outra coisa
# (ex.: "host=h password=X", valor de 2 linhas, host IPv6) = "formato não-URI; não mostro". Assim nunca vaza parte da senha.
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

# ---------------------------------------------------------------------------------------------------------------------
# md5 das 2 funções do EXPORTAR (56º) = md5 do pg_get_functiondef DEPOIS, LIDO das próprias migrations do Exportar (cabeçalho + guarda +
# pós-condição têm de concordar entre si). Nada de md5 do Exportar fixo neste kit.
# ---------------------------------------------------------------------------------------------------------------------
# imprime "<antes> <depois>" da migration (arquivo em $1)
md5s_da_migration() {
  local f="$1" g a d ha hd pd
  [ -f "$f" ] || die "$f ausente (este checkout não tem a migration)"
  g="$(grep -m1 -E "v NOT IN \('[0-9a-f]{32}', '[0-9a-f]{32}'\)" "$f")" || die "$f: não achei a guarda md5 (v NOT IN ('antes', 'depois')) — formato inesperado"
  a="$(printf '%s\n' "$g" | sed -E "s/.*NOT IN \('([0-9a-f]{32})', '([0-9a-f]{32})'\).*/\1/")"
  d="$(printf '%s\n' "$g" | sed -E "s/.*NOT IN \('([0-9a-f]{32})', '([0-9a-f]{32})'\).*/\2/")"
  # `|| true`: sob set -e/pipefail um grep sem achado derrubaria o script SEM mensagem; vazio cai no `die` logo abaixo, que explica.
  ha="$(sed -n -E 's/^--[[:space:]]+ANTES[[:space:]]+([0-9a-f]{32}).*/\1/p' "$f" | head -1 || true)"
  hd="$(sed -n -E 's/^--[[:space:]]+DEPOIS[[:space:]]+([0-9a-f]{32}).*/\1/p' "$f" | head -1 || true)"
  pd="$(grep -m1 -E "<> '[0-9a-f]{32}' THEN" "$f" | sed -E "s/.*<> '([0-9a-f]{32})' THEN.*/\1/" || true)"
  [ -n "$a" ] && [ -n "$d" ] && [ "$a" != "$d" ] || die "$f: md5 da guarda ilegível"
  [ "$a" = "$ha" ] && [ "$d" = "$hd" ] && [ "$d" = "$pd" ] \
    || die "$f: o md5 ANTES/DEPOIS da guarda ($a / $d) não bate com o cabeçalho ($ha / $hd) e a pós-condição ($pd) — migration inconsistente"
  echo "$a $d"
}

# Carrega M1_DEPOIS/M2_DEPOIS (md5 do pg_get_functiondef das 2 funções do Exportar já no ar no 56º)
carrega_md5_exportar() {
  local r
  r="$(md5s_da_migration "$MIG/$M1.sql")" || exit 1; M1_DEPOIS="${r#* }"
  r="$(md5s_da_migration "$MIG/$M2.sql")" || exit 1; M2_DEPOIS="${r#* }"
}

# Modo --volta: tenta ler; se as migrations do Exportar não estiverem aqui ou estiverem ilegíveis, deixa vazio (o Passo 0 mostra NA e a volta segue)
carrega_md5_exportar_leniente() {
  local r
  M1_DEPOIS=""; M2_DEPOIS=""
  if r="$(md5s_da_migration "$MIG/$M1.sql" 2>/dev/null)"; then M1_DEPOIS="${r#* }"; fi
  if r="$(md5s_da_migration "$MIG/$M2.sql" 2>/dev/null)"; then M2_DEPOIS="${r#* }"; fi
  return 0
}

# ---------------------------------------------------------------------------------------------------------------------
# md5 do prosrc das 2 funções NOVAS = LIDO DO TEXTO da migration (sem banco). prosrc = o texto entre `AS $function$` e `$function$;`, começando
# pela quebra de linha logo depois do `$function$` de abertura. $1 = arquivo, $2 = nome da função (sem schema). Falha (vazio) se não achar.
# ---------------------------------------------------------------------------------------------------------------------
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

# pins.txt = a versão APROVADA (gerada por ./repin.sh depois da revisão final): SITE_REF, FILE (2), EXPECT (lista exata dos arquivos do site em relação ao
# 56º) e FN (2). A conferência abaixo roda sem banco.
site_ref() { awk '$1=="SITE_REF"{print $2; exit}' "$PINS_TXT"; }
# FN_CORE/FN_WRAP = md5 do prosrc das 2 funções novas, como o pins.txt os guarda (sem conferir git nem arquivos: o modo --volta usa só isto)
carrega_fn_dos_pins() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final)"
  FN_CORE="$(awk '$1=="FN" && $2 ~ /_modelo_variante_foto_preencher_core\(/ {print $3; exit}' "$PINS_TXT")"
  FN_WRAP="$(awk '$1=="FN" && $2 ~ /\.modelo_variante_foto_preencher\(/ {print $3; exit}' "$PINS_TXT")"
  [ -n "$FN_CORE" ] && [ -n "$FN_WRAP" ] || die "pins.txt: linhas FN ilegíveis"
}
pins_ok() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final)"
  local tag f pin got
  while read -r tag f pin; do
    [ "$tag" = "FILE" ] || continue
    [ -f "$ROOT/$f" ] || die "arquivo ausente: $f"
    [ "$(md5f "$ROOT/$f")" = "$pin" ] || die "$f difere da versão aprovada em pins.txt (md5 esperado $pin) — a migration foi mudada depois da aprovação: o controlador roda ./repin.sh após a revisão"
  done < "$PINS_TXT"
  [ "$(grep -c '^FILE ' "$PINS_TXT")" = "2" ] || die "pins.txt deve ter 2 linhas FILE (a migration e o inverso)"
  [ "$(grep -c '^EXPECT ' "$PINS_TXT")" -ge 1 ] || die "pins.txt sem linhas EXPECT"
  [ "$(grep -c '^FN ' "$PINS_TXT")" = "2" ] || die "pins.txt deve ter 2 linhas FN (as 2 funções novas)"
  # FN = md5 do prosrc, lido do texto da migration: tem de coincidir com o que o pins.txt guarda (senão o Passo 0 compararia o banco com um md5 velho)
  carrega_fn_dos_pins
  got="$(md5_prosrc_da_migration "$MIG/$M.sql" _modelo_variante_foto_preencher_core)" || exit 1
  [ "$got" = "$FN_CORE" ] || die "o corpo de _modelo_variante_foto_preencher_core na migration (md5 $got) não bate com o FN do pins.txt ($FN_CORE): rode ./repin.sh"
  got="$(md5_prosrc_da_migration "$MIG/$M.sql" modelo_variante_foto_preencher)" || exit 1
  [ "$got" = "$FN_WRAP" ] || die "o corpo de modelo_variante_foto_preencher na migration (md5 $got) não bate com o FN do pins.txt ($FN_WRAP): rode ./repin.sh"
}

# Lista (ordenada) dos arquivos do SITE (src, supabase, configs de build, package*.json, public/... = SITE_PATHS) que o HEAD tem de diferente do 56º.
# Cobre mais que src/ e supabase/: mudança de dependência/config de build sem o PARE da revisão não passa. Sem aspas de caminho (core.quotepath=off).
diff_site_do_56() { git -c core.quotepath=off -C "$ROOT" diff --name-only "$BASE56" HEAD -- $SITE_PATHS | LC_ALL=C sort; }
expect_dos_pins() { awk '$1=="EXPECT"{print $2}' "$PINS_TXT" | LC_ALL=C sort; }
confere_expect() {
  local want got
  want="$(expect_dos_pins)"; got="$(diff_site_do_56)"
  if [ "$want" != "$got" ]; then
    echo "Diferença entre a lista EXPECT do pins.txt (<) e o que o HEAD tem além do 56º (>):" >&2
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") >&2 || true
    die "a lista de arquivos do site mudou desde a revisão (ou o HEAD não é o revisado): o controlador roda ./repin.sh após a revisão — nada foi aplicado"
  fi
}
# O diff de supabase/migrations e supabase/rollback contra o 56º é EXATAMENTE a migration e o inverso desta entrega (nenhuma migration a mais no lote)
confere_migrations_do_diff() {
  local got want
  got="$(git -c core.quotepath=off -C "$ROOT" diff --name-status "$BASE56" HEAD -- supabase/migrations | LC_ALL=C sort)"
  want="$(printf 'A\tsupabase/migrations/%s.sql\n' "$M")"
  if [ "$got" != "$want" ]; then
    echo "Migrations do HEAD que NÃO estavam no 56º ($BASE56):" >&2; echo "$got" >&2
    die "diferente da única esperada ($M): há migration a mais (ou a menos) neste lote — não aplique no escuro"
  fi
  got="$(git -c core.quotepath=off -C "$ROOT" diff --name-status "$BASE56" HEAD -- supabase/rollback | LC_ALL=C sort)"
  want="$(printf 'A\tsupabase/rollback/%s_down.sql\n' "$M")"
  if [ "$got" != "$want" ]; then
    echo "Inversos do HEAD que NÃO estavam no 56º ($BASE56):" >&2; echo "$got" >&2
    die "supabase/rollback do HEAD difere do 56º em algo além do inverso desta entrega (${M}_down)"
  fi
}

# Conferência pelo GIT (o banco não tem tabela de controle). Roda ANTES de tocar no banco.
preflight_git() {
  [ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
  [ -z "$(git -C "$ROOT" status --porcelain -- supabase/migrations supabase/rollback)" ] || die "supabase/migrations ou supabase/rollback com alteração local"
  git -C "$ROOT" merge-base --is-ancestor "$BASE56" HEAD || die "o código do 56º ($BASE56) não é ancestral deste HEAD: este checkout não contém o Exportar que está no ar — publicar este site o DESFARIA"
  pins_ok
  # O código do site tem de ser o revisado (SITE_REF do pins.txt): conferir AQUI, antes de tocar no banco.
  local ref; ref="$(site_ref)"; [ -n "$ref" ] || die "pins.txt sem SITE_REF"
  git -C "$ROOT" rev-parse --verify -q "${ref}^{commit}" >/dev/null || die "o SITE_REF $ref do pins.txt não existe neste checkout — nada foi aplicado"
  git -C "$ROOT" merge-base --is-ancestor "$ref" HEAD || die "o SITE_REF $ref não é ancestral (nem igual) ao HEAD — nada foi aplicado"
  git -C "$ROOT" diff --quiet "$ref" HEAD -- $SITE_PATHS \
    || die "o código do site mudou depois do commit revisado ($ref): o controlador roda ./repin.sh após a revisão — nada foi aplicado"
  local sujos; sujos="$(git -C "$ROOT" status --porcelain -- $SITE_PATHS_LOCAL)"
  [ -z "$sujos" ] || { printf 'Arquivos alterados/novos neste checkout:\n%s\n' "$sujos" >&2; die "alteração local em arquivo do site/banco (lista acima) — o portão do site pararia depois da ida; nada foi aplicado. NÃO commite: cole a lista para o controlador."; }
  confere_expect
  confere_migrations_do_diff
  carrega_md5_exportar
  echo "OK git: o código do 56º ($BASE56) está contido; o HEAD só acrescenta a migration desta entrega (+ o inverso) e os $(grep -c '^EXPECT ' "$PINS_TXT") arquivos do site (src/, supabase/, configs de build…) da lista EXPECT; md5 dos 2 SQL e das 2 funções conferem com pins.txt; código do site = o revisado ($ref)."
  printf '     md5 do prosrc das 2 funções novas (lido da migration): core %.8s… | wrapper %.8s…\n' "$FN_CORE" "$FN_WRAP"
}

# Roda o Passo 0 (SQL só leitura). Saída inteira em stdout; erro de conexão/SQL = exit != 0.
# $M1_DEPOIS/$M2_DEPOIS vazios (modo --volta sem as migrations do Exportar) = o Passo 0 mostra NA nessas 2 linhas.
roda_passo0() {
  psql "$DB" -X -q -v ON_ERROR_STOP=1 \
    -v "fn_core_md5=$FN_CORE" -v "fn_wrap_md5=$FN_WRAP" \
    -v "md5_salvar_core=$MD5_SALVAR_CORE" -v "md5_salvar=$MD5_SALVAR" -v "md5_listar=$MD5_LISTAR" \
    -v "m1_depois=${M1_DEPOIS:-}" -v "m2_depois=${M2_DEPOIS:-}" \
    -f "$KIT/passo0-fotos.sql"
}

# Aplica um arquivo SQL (migration/inverso) com ON_ERROR_STOP; guarda o log; explica 55P03/40P01.
aplica_sql() {
  local arq="$1" nome="$2" log="$3"
  echo; echo ">>> aplicando $nome"
  if psql "$DB" -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$arq" 2>&1 | tee -a "$log"; then
    echo "<<< $nome OK"
  else
    if grep -q -E '55P03|40P01' "$log"; then
      echo "55P03/40P01 = NADA mudou (trava de tempo/deadlock): rode o script de novo — o que já passou o script pula." >&2
    else
      echo "Erro fora de 55P03/40P01 = PARE e avise (não tente de novo no escuro). Log: $log" >&2
    fi
    exit 1
  fi
}

# ---------------------------------------------------------------------------------------------------------------------
# Conferências extras (revisão da rodada 1)
# ---------------------------------------------------------------------------------------------------------------------
# Um arquivo versionado tem de ter o md5 que o pins.txt guarda (FILE <caminho relativo> <md5>). Usado no SQL que o script está prestes a APLICAR
# (a ida confere de novo logo antes do psql, depois da espera do SIM; a volta confere o _down, que o --volta não passa pelo preflight do git).
confere_file_pin() {
  local rel="$1" pin
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final)"
  pin="$(awk -v f="$rel" '$1=="FILE" && $2==f {print $3; exit}' "$PINS_TXT")"
  [ -n "$pin" ] || die "pins.txt não tem linha FILE para $rel"
  [ -f "$ROOT/$rel" ] || die "arquivo ausente: $rel"
  [ "$(md5f "$ROOT/$rel")" = "$pin" ] || die "$rel difere da versão aprovada em pins.txt (md5 esperado $pin) — NÃO aplico SQL que ninguém revisou"
}

# Mostra a saída do Passo 0 quando ele falha: as últimas 40 linhas E as linhas que explicam o motivo (INESPERADO / achado), que a cauda pode cortar.
mostra_falha_passo0() {
  printf '%s\n' "$1" | tail -n 40
  if grep -q -E 'INESPERADO|achado' <<<"$1"; then
    echo
    echo "--- linhas fora do esperado (INESPERADO / achado) ---"
    # '|| true': com muitas linhas o head fecha o cano antes da hora (SIGPIPE) e, com pipefail + set -e, o script pararia ANTES do die imprimir o PARE.
    grep -E 'INESPERADO|achado' <<<"$1" | cut -c1-240 | head -20 || true
  fi
}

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

# Compara (só avisa) o que está instalado em node_modules com o package-lock.json: este worktree usa um node_modules emprestado (link para outro worktree).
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
