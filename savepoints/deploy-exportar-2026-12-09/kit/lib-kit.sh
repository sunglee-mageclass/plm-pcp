#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — funções comuns do kit. NÃO roda sozinho: os outros scripts fazem `. "$(dirname "$0")/lib-kit.sh"`.
# bash 3.2 do macOS: sem declare -A, sem mapfile, sem ${x,,}. Tudo com umask 077 (o que o kit grava só você lê).
umask 077

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
MIG="$ROOT/supabase/migrations"
ROLL="$ROOT/supabase/rollback"
PINS_TXT="$KIT/pins.txt"

BRANCH_ESPERADA="exportar/ajustes-0912"
BASE55="30995b51"   # último commit do kit do 55º: o que está em produção (o Passo 0 do 55º provou). Tudo no HEAD além disto = as 2 migrations desta ida.
# Caminhos que entram no build do site (e que o portão, o repin e o preflight conferem contra o SITE_REF do pins.txt): public/ sobe como asset,
# tsconfig.json resolve caminhos, bun.lock/bunfig.toml mexem nas dependências. Sem espaços nos nomes (usado sem aspas, de propósito).
SITE_PATHS="src supabase wrangler.jsonc vite.config.ts package.json package-lock.json public tsconfig.json bun.lock bunfig.toml"
# Só para o `git status` (árvore suja): src/routeTree.gen.ts é GERADO pelo build/vite a partir de src/routes; uma regeração local dele não muda o que sobe
# (o build o refaz) e pararia o deploy à toa. O `git diff` contra o SITE_REF continua com SITE_PATHS inteiro e cobre a versão commitada.
SITE_PATHS_LOCAL="$SITE_PATHS :(exclude)src/routeTree.gen.ts"
M1="20261226100000_exportar_lancamento"
M2="20261226110000_export_tecido_colunas"
# Version ID do 55º no ar (rollback do site = voltar a este no painel Cloudflare)
VERSAO_55="a5061286-8bfd-4b1c-ae78-24d305e929dd"
BKP_RAIZ="${BKP_RAIZ:-$HOME/backup-exportar-0912}"   # BKP_RAIZ só é trocado para testar o kit sem poluir a pasta de verdade

die() { echo "PARE: $*" >&2; exit 1; }

md5f() { if command -v md5 >/dev/null 2>&1; then md5 -q "$1"; else md5sum "$1" | cut -d' ' -f1; fi; }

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
       echo "!!!!!!!! Rode agora (não bloqueia este deploy):  chmod 600 $DBURL_FILE   e, no fim do deploy:  rm -f $DBURL_FILE" ;;
  esac
  export PGCONNECT_TIMEOUT=15   # sem rede o psql não pendura
}

# ---------------------------------------------------------------------------------------------------------------------
# md5 de função (ANTES/DEPOIS) = LIDO DA MIGRATION no momento da execução (cabeçalho + guarda + pós-condição têm de concordar entre si).
# Nada de md5 de função fixo neste kit: se a migration do tecido for regerada, o kit segue valendo depois do ./repin.sh.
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

# imprime "<antes> <depois>" a partir do INVERSO (guarda 'v NOT IN (depois, antes)' e pós-condição '<> antes'); exige concordar com os da ida ($2 = antes, $3 = depois)
confere_inverso() {
  local f="$1" up_a="$2" up_d="$3" g x y pa
  g="$(grep -m1 -E "v NOT IN \('[0-9a-f]{32}', '[0-9a-f]{32}'\)" "$f")" || die "$f: não achei a guarda md5 do inverso"
  x="$(printf '%s\n' "$g" | sed -E "s/.*NOT IN \('([0-9a-f]{32})', '([0-9a-f]{32})'\).*/\1/")"
  y="$(printf '%s\n' "$g" | sed -E "s/.*NOT IN \('([0-9a-f]{32})', '([0-9a-f]{32})'\).*/\2/")"
  pa="$(grep -m1 -E "<> '[0-9a-f]{32}' THEN" "$f" | sed -E "s/.*<> '([0-9a-f]{32})' THEN.*/\1/" || true)"   # vazio = o `die` abaixo explica (sem `|| true` o set -e saía mudo)
  [ "$x" = "$up_d" ] && [ "$y" = "$up_a" ] && [ "$pa" = "$up_a" ] \
    || die "$f: md5 do inverso ($x / $y / pós $pa) não fecha com o da ida (antes $up_a, depois $up_d) — ida e inverso fora de par"
}

# Carrega M1_ANTES/M1_DEPOIS/M2_ANTES/M2_DEPOIS das migrations (e confere os inversos)
carrega_md5s() {
  local r
  r="$(md5s_da_migration "$MIG/$M1.sql")" || exit 1; M1_ANTES="${r% *}"; M1_DEPOIS="${r#* }"
  r="$(md5s_da_migration "$MIG/$M2.sql")" || exit 1; M2_ANTES="${r% *}"; M2_DEPOIS="${r#* }"
  confere_inverso "$ROLL/${M1}_down.sql" "$M1_ANTES" "$M1_DEPOIS"
  confere_inverso "$ROLL/${M2}_down.sql" "$M2_ANTES" "$M2_DEPOIS"
}

# pins.txt = a versão APROVADA dos 4 arquivos + o HEAD do código revisado (gerado por ./repin.sh depois da revisão final)
pins_ok() {
  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh depois da revisão final das migrations)"
  local f pin
  while read -r tag f pin; do
    [ "$tag" = "FILE" ] || continue
    [ -f "$ROOT/$f" ] || die "arquivo ausente: $f"
    [ "$(md5f "$ROOT/$f")" = "$pin" ] || die "$f difere da versão aprovada em pins.txt (md5 esperado $pin) — a migration foi regerada depois da aprovação: o controlador roda ./repin.sh após a revisão"
  done < "$PINS_TXT"
  [ "$(grep -c '^FILE ' "$PINS_TXT")" = "4" ] || die "pins.txt deve ter 4 linhas FILE"
}

site_ref() { awk '$1=="SITE_REF"{print $2; exit}' "$PINS_TXT"; }

# Conferência pelo GIT (o banco não tem tabela de controle): o HEAD só tem a mais que a base do 55º as 2 migrations (+ 2 inversos) desta ida,
# e toda migration do HEAD de 20261215 em diante consta da lista do Passo 0 (bloco E).
preflight_git() {
  [ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || die "checkout fora da branch $BRANCH_ESPERADA"
  [ -z "$(git -C "$ROOT" status --porcelain -- supabase/migrations supabase/rollback)" ] || die "supabase/migrations ou supabase/rollback com alteração local"
  git -C "$ROOT" merge-base --is-ancestor "$BASE55" HEAD || die "a base do 55º ($BASE55) não é ancestral deste HEAD: este checkout não contém o que está no ar"
  pins_ok
  # O código do site tem de ser o revisado (SITE_REF do pins.txt): conferir AQUI, antes de tocar no banco. Sem isto a ida aplicaria o banco e só o
  # portão do site (Passo 4) pararia, deixando o dono no meio do deploy. (O --volta não chama o preflight_git: segue tolerante.)
  local ref; ref="$(site_ref)"; [ -n "$ref" ] || die "pins.txt sem SITE_REF"
  git -C "$ROOT" rev-parse --verify -q "${ref}^{commit}" >/dev/null || die "o SITE_REF $ref do pins.txt não existe neste checkout — nada foi aplicado"
  git -C "$ROOT" diff --quiet "$ref" HEAD -- $SITE_PATHS \
    || die "o código do site mudou depois do commit revisado ($ref): o controlador roda ./repin.sh após a revisão — nada foi aplicado"
  local sujos; sujos="$(git -C "$ROOT" status --porcelain -- $SITE_PATHS_LOCAL)"
  [ -z "$sujos" ] || { printf 'Arquivos alterados/novos neste checkout:\n%s\n' "$sujos" >&2; die "alteração local em arquivo do site/banco (lista acima) — o portão do site pararia depois da ida; nada foi aplicado. NÃO commite: cole a lista para o controlador."; }
  carrega_md5s
  local got want
  got="$(git -C "$ROOT" diff --name-status "$BASE55" HEAD -- supabase/migrations | sort)"
  want="$(printf 'A\tsupabase/migrations/%s.sql\nA\tsupabase/migrations/%s.sql\n' "$M1" "$M2" | sort)"
  if [ "$got" != "$want" ]; then
    echo "Migrations do HEAD que NÃO estavam na base do 55º ($BASE55):" >&2
    echo "$got" >&2
    die "diferente das 2 esperadas ($M1, $M2) — há migration a mais (ou a menos): não aplique no escuro"
  fi
  got="$(git -C "$ROOT" diff --name-status "$BASE55" HEAD -- supabase/rollback | sort)"
  want="$(printf 'A\tsupabase/rollback/%s_down.sql\nA\tsupabase/rollback/%s_down.sql\n' "$M1" "$M2" | sort)"
  [ "$got" = "$want" ] || die "supabase/rollback do HEAD difere da base do 55º em algo além dos 2 inversos desta ida"
  # cada migration do HEAD de 20261215 em diante tem de ter a SUA linha na lista mig(migration, grupo, prova) do bloco E (e não só aparecer numa sonda ou num
  # comentário), e a lista não pode ter linha a mais (migration que não existe no HEAD).
  local n nmig=0 nlista
  for n in $(git -C "$ROOT" ls-files supabase/migrations | sed 's#.*/##; s#\.sql$##' | awk -F_ '$1>="20261215"'); do
    grep -qE "\('$n', '(NO_AR|PENDENTE|ARQUIVADA)'" "$KIT/passo0-exportar.sql" || die "a migration $n está no HEAD mas não tem linha na lista mig() do Passo 0 (kit desatualizado)"
    nmig=$((nmig + 1))
  done
  nlista="$(grep -cE "^[[:space:]]*\('[0-9]{14}_[A-Za-z0-9_]+', '(NO_AR|PENDENTE|ARQUIVADA)'" "$KIT/passo0-exportar.sql" || true)"
  [ "$nlista" = "$nmig" ] || die "a lista mig() do Passo 0 tem $nlista migrations e o HEAD tem $nmig (de 20261215 em diante): kit desatualizado"
  echo "OK git: base do 55º ($BASE55) contida; o HEAD só acrescenta as 2 migrations desta ida (+ 2 inversos); md5 dos 4 arquivos conferem com pins.txt; código do site = o revisado ($ref); ida e inversos fecham entre si; a lista do Passo 0 cobre toda migration de 20261215 em diante ($nmig linhas)."
  printf '     md5 das funções (lidos das migrations): produto %.8s… -> %.8s… | tecido %.8s… -> %.8s…\n' "$M1_ANTES" "$M1_DEPOIS" "$M2_ANTES" "$M2_DEPOIS"
}

# Roda o Passo 0 (SQL só leitura) passando os md5 lidos das migrations. Saída inteira em stdout; erro de conexão/SQL = exit != 0.
roda_passo0() {
  psql "$DB" -X -q -v ON_ERROR_STOP=1 \
    -v "m1_antes=$M1_ANTES" -v "m1_depois=$M1_DEPOIS" -v "m2_antes=$M2_ANTES" -v "m2_depois=$M2_DEPOIS" \
    -f "$KIT/passo0-exportar.sql"
}

# Lê o valor de uma linha "RESULTADO <chave> <valor>" da saída do Passo 0 (em $1 = saída inteira, $2 = chave)
resultado() { awk -v k="$2" '$1=="RESULTADO" && $2==k {print $3; exit}' <<<"$1"; }

# Aplica um arquivo SQL (migration/inverso) com ON_ERROR_STOP; guarda o log; explica 55P03/40P01.
aplica_sql() {
  local arq="$1" nome="$2" log="$3"
  echo; echo ">>> aplicando $nome"
  if psql "$DB" -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$arq" 2>&1 | tee -a "$log"; then
    echo "<<< $nome OK"
  else
    if grep -q -E '55P03|40P01' "$log"; then
      echo "55P03/40P01 = NADA mudou nesta migration (trava de tempo/deadlock): rode o script de novo — o que já passou o script pula." >&2
    else
      echo "Erro fora de 55P03/40P01 = PARE e avise (não tente de novo no escuro). Log: $log" >&2
    fi
    exit 1
  fi
}

# Backup do texto das funções MAIS RECENTE (por mtime, não por nome) com menos de 6h; imprime o caminho (vazio se não houver)
backup_recente() {
  local f best=""
  [ -d "$BKP_RAIZ" ] || return 0
  while IFS= read -r f; do
    if [ -z "$best" ] || [ "$f" -nt "$best" ]; then best="$f"; fi
  done < <(find "$BKP_RAIZ" -name funcoes-antes.sql -mmin -360 2>/dev/null)
  [ -z "$best" ] || echo "$best"
}

# Confere o backup ($1): 2 funções e, para cada função AINDA PENDENTE (estado ANTES), o cabeçalho "md5=" é EXATAMENTE o md5 ANTES esperado
# ($2 = estado do produto, $3 = estado do tecido; M1_ANTES/M2_ANTES já carregados). Função já DEPOIS não exige ANTES no backup (o ANTES verdadeiro é o 1º backup + o inverso).
valida_backup() {
  local bk="$1" ep="$2" et="$3"
  [ "$(grep -c '^CREATE OR REPLACE FUNCTION' "$bk" || true)" -eq 2 ] || { echo "backup $bk incompleto (esperava 2 funções)" >&2; return 1; }
  if [ "$ep" = "ANTES" ]; then
    grep -q -E "^-- (public\.)?_exportar_produtos_core\(.*\) md5=${M1_ANTES} em " "$bk" || { echo "backup $bk: o md5 de _exportar_produtos_core NÃO é o ANTES esperado ($M1_ANTES)" >&2; return 1; }
  fi
  if [ "$et" = "ANTES" ]; then
    grep -q -E "^-- (public\.)?_exportar_tecidos_core\(.*\) md5=${M2_ANTES} em " "$bk" || { echo "backup $bk: o md5 de _exportar_tecidos_core NÃO é o ANTES esperado ($M2_ANTES)" >&2; return 1; }
  fi
  return 0
}
