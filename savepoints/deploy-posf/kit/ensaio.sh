#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — ENSAIO (rodado de verdade na cópia local; a saída fica em ENSAIO-SAIDA.txt).
# SÓ na cópia local (127.0.0.1:54422), SÓ em banco ensaio<algo>. NUNCA produção, nunca o banco `postgres` (é a prévia 5190), nunca ~/.sistrama/.
# O banco de ensaio nasce do 71º de verdade pelo ./clonar-ensaio.sh (pg_dump da prévia SEM os 4 gatilhos da 999940; o kit nunca roda `_down_drop`).
# Sequência:
#   1 Passo 0 → PRE-IDA (4 md5 de ANTES, base71 inteiro, `cnt posf` 0/0, 0 lojas com o requisito, 10 chamadas) · a API (PostgREST PRÓPRIO do ensaio, rest-ensaio.sh) dá PGRST202
#   1b controles negativos (função alterada, dependência alterada, chave plantada numa loja, gatilho estranho/de outra forma, RPC pré-existente, tabela sem RLS)
#   1c anti-forja do portão (nome de loja com quebra de linha + RESULTADO; 7 linhas forjadas no shell)
#   2 backup completo · 3a ida com o site ≠ 71º → PARE · 3b contenção (outra sessão segura modelo_prova_comentarios: 55P03 nas 3 tentativas, NADA muda)
#   3 ida → POS-IDA (a trava solta no meio da repetição: a 2ª tentativa passa) · 4 conferências (md5 DEPOIS, gatilhos ligados, quem executa o quê, Dashboard igual, cards iguais, retrato só da cadeia)
#   4b controles negativos em POS-IDA (anon, authenticated, gatilho desligado, RLS, estado parcial) · 5 API de verdade: NOTIFY pgrst (PGRST202 → 42501 anon → 200 usuário que exporta)
#   6 portão do site em modo ensaio (cópia limpa, build, varredura de segredo; --no-ar) · 7 volta COM loja usando o requisito (PARE, nada tocado) e sem · 8 ida sem --re-ida recusada
#   9 RE-ida por cima do NEUTRO = retrato da 1ª ida · 10 sentido no MEIO (ida interrompida continua; volta interrompida termina; re-ida interrompida continua)
#   11 volta → Passo 0 de novo → ida de novo → POS-IDA idêntico ao da 1ª ida.
# Antes: o banco ensaio<algo> tem de estar no 71º puro (PRE-IDA: ./clonar-ensaio.sh <db>) e o pins.txt gerado (./repin.sh).
# Uso: ./ensaio.sh <banco_ensaio>
set -euo pipefail
umask 077
KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(git -C "$KIT_DIR" rev-parse --show-toplevel)"
DB="${1:-}"
[ -n "$DB" ] || { echo "uso: ./ensaio.sh <banco_ensaio>" >&2; exit 2; }
LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$DB" || { echo "PARE: o banco de ensaio tem de se chamar ensaio<algo> (recebi '$DB')." >&2; exit 2; }
[ "$DB" != "ensaiodeploye" ] && [ "$DB" != "ensaiokit71" ] || { echo "PARE: $DB é banco de ensaio de outro kit: não use." >&2; exit 2; }
URL="postgresql://postgres:postgres@127.0.0.1:54422/$DB"
SAIDA="$KIT_DIR/ENSAIO-SAIDA.txt"
SP="$(mktemp -d "${TMPDIR:-/tmp}/ensaio-deploy-posf.XXXXXX")"
BKP="${TMPDIR:-/tmp}/backup-deploy-posf-local-$DB"
BUILD="${TMPDIR:-/tmp}/build-deploy-posf-local-$DB"
GER="${TMPDIR:-/tmp}/gerar-estados-$DB"
trap 'rm -rf "$SP"' EXIT
V71="89071090-b3bd-4d7f-9a82-ecdbb153c47c"
VNOVA="22222222-3333-4444-5555-666666666666"
printf '{"versions":[{"version_id":"%s","percentage":100}]}\n' "$V71" > "$SP/v71.json"
printf '{"versions":[{"version_id":"%s","percentage":100}]}\n' "$VNOVA" > "$SP/vnova.json"
# chave anon DEMO do Supabase local (documentada pela Supabase para o ambiente local; não é segredo de ninguém): serve de chave pública falsa do .env do ensaio
ANON_DEMO="$(python3 -I - <<'PY'
import hmac, hashlib, base64, json
def b(x): return base64.urlsafe_b64encode(x).rstrip(b'=')
h = b(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(',', ':')).encode())
p = b(json.dumps({"iss": "supabase-demo", "role": "anon", "exp": 1983812996}, separators=(',', ':')).encode())
s = b(hmac.new(b"super-secret-jwt-token-with-at-least-32-characters-long", h + b'.' + p, hashlib.sha256).digest())
print((h + b'.' + p + b'.' + s).decode())
PY
)"

retrato() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 "$URL" -f "$KIT_DIR/retrato.sql" > "$1"; }
sql1() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 "$URL" -c "$1"; }
sqlw() { psql -X -q -At -v ON_ERROR_STOP=1 "$URL" -c "$1" > /dev/null; }      # SÓ no banco de ensaio (a URL acima é fixa)
igual() { if diff "$1" "$2" > "$SP/d.txt"; then echo "   CONFERE: $3 ($(wc -l < "$1" | tr -d ' ') objetos do catálogo idênticos)."; else echo "   FALHOU: $3 — diferenças:"; head -20 "$SP/d.txt"; exit 1; fi; }
sit() { grep -q "^VEREDITO ok. situacao=$2 " "$1" || { echo "FALHOU: esperado situacao=$2"; grep '^VEREDITO' "$1"; exit 1; }; echo "   CONFERE: situacao=$2"; }
passo() { echo; echo "════════ $* ════════"; }
espera_pare_motivo() { local pad="$1"; shift; if "$@" > "$SP/pare.txt" 2>&1; then mostra_cauda 20 "$SP/pare.txt"; echo "FALHOU: deveria ter PARADO"; exit 1; elif grep -Eq "$pad" "$SP/pare.txt"; then grep -E "$pad" "$SP/pare.txt" | cut -c1-260 | head -2; echo "   [o PARE é o esperado, pelo motivo certo]"; else mostra_cauda 12 "$SP/pare.txt"; echo "FALHOU: parou, mas por OUTRO motivo (esperado: $pad)"; exit 1; fi; }
espera_pare() { if "$@" > "$SP/pare.txt" 2>&1; then mostra_cauda 20 "$SP/pare.txt"; echo "FALHOU: deveria ter PARADO"; exit 1; else grep -E '^PARE|PARE:|^  PARE' "$SP/pare.txt" | cut -c1-260 | head -4; echo "   [o PARE é o esperado]"; fi; }
# roda um comando do kit gravando a saída num arquivo; se ele falhar, o ensaio PARA aqui (um `| grep | cut` não pode engolir o código de saída, pois o grupo roda com pipefail desligado)
roda() { local arq="$1" rc=0; shift; "$@" > "$arq" 2>&1 || rc=$?; if [ "$rc" != 0 ]; then mostra_cauda 30 "$arq"; echo "FALHOU: $(basename "$1") saiu com código $rc"; exit 1; fi; }
passa() { if "$@" > "$SP/passa.txt" 2>&1; then echo "   [passou, como esperado]"; else mostra_cauda 20 "$SP/passa.txt"; echo "FALHOU: deveria ter passado"; exit 1; fi; }
P0() { "$KIT_DIR/passo0.sh" --local-copia "$DB" "$@"; }
IDA() { env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v71.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim "$@"; }
VOLTA() { env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v71.json" "$KIT_DIR/volta.sh" --local-copia "$DB" --sim "$@"; }
md5fn() { sql1 "SELECT md5(pg_get_functiondef('$1'::regprocedure))"; }
mexe_fn() { sqlw "ALTER FUNCTION $1 COST 101"; }          # muda o texto (md5) sem mudar o comportamento; desfaz com COST 100
desmexe_fn() { sqlw "ALTER FUNCTION $1 COST 100"; }
estado() { P0 --volta 2>&1 | grep -E '^RESULTADO (situacao|posicao|direcao) ' | tr '\n' ' ' | sed 's/RESULTADO //g'; echo; }
cnt_posf() { retrato "$SP/cnt.tsv"; awk -F "$(printf '\t')" '$1=="cnt posf" {print $2}' "$SP/cnt.tsv"; }
cards_md5() { sql1 "SELECT count(*) || ' ' || md5(string_agg(id::text || '|' || coalesce(status_desenvolvimento, '') || '|' || coalesce(status_planejamento, '') || '|' || coalesce(status_etapa_pl, ''), ',' ORDER BY id)) FROM public.modelos"; }
fila_n() { sql1 "SELECT count(*) FROM public.kanban_recalculo_fila"; }
SEG_SQL="SELECT 'exec_anon=' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('exportar_sla_etapas','_exportar_sla_etapas_core') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
  || ' core(anon/auth/service)=' || coalesce(has_function_privilege('anon','public._exportar_sla_etapas_core()','EXECUTE')::text,'-') || '/' || coalesce(has_function_privilege('authenticated','public._exportar_sla_etapas_core()','EXECUTE')::text,'-') || '/' || coalesce(has_function_privilege('service_role','public._exportar_sla_etapas_core()','EXECUTE')::text,'-')
  || ' wrapper(anon/auth/service)=' || coalesce(has_function_privilege('anon','public.exportar_sla_etapas()','EXECUTE')::text,'-') || '/' || coalesce(has_function_privilege('authenticated','public.exportar_sla_etapas()','EXECUTE')::text,'-') || '/' || coalesce(has_function_privilege('service_role','public.exportar_sla_etapas()','EXECUTE')::text,'-')"
# a API do ensaio (PostgREST PRÓPRIO, lê SÓ o banco $DB; porta 54398; rest-ensaio.sh): sem o prefixo /rest/v1 do gateway da Supabase
RESTURL="http://127.0.0.1:${KIT_ENSAIO_REST_PORTA:-54398}"
jwt_de() { python3 -I - "$1" <<'PY'
import hmac, hashlib, base64, json, sys
def b(x): return base64.urlsafe_b64encode(x).rstrip(b'=')
uid = sys.argv[1]
h = b(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(',', ':')).encode())
p = b(json.dumps({"iss": "supabase-demo", "role": "authenticated", "aud": "authenticated", "sub": uid, "exp": 1983812996}, separators=(',', ':')).encode())
s = b(hmac.new(b"super-secret-jwt-token-with-at-least-32-characters-long", h + b'.' + p, hashlib.sha256).digest())
print((h + b'.' + p + b'.' + s).decode())
PY
}
rpc_http() {   # $1 = JWT, $2 = função (padrão exportar_sla_etapas) ; imprime só "HTTP <código> [código de erro]": NUNCA o corpo (o de um 200 são dados da loja; o ENSAIO-SAIDA.txt é versionado)
  local cfg="$SP/curl.cfg" r c fn="${2:-exportar_sla_etapas}"
  printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\nheader = "Content-Type: application/json"\n' "$ANON_DEMO" "$1" > "$cfg"
  r="$(curl -s -m 25 -K "$cfg" -X POST -d '{}' -w '\n%{http_code}' "$RESTURL/rpc/$fn" 2>&1)" || true
  c="$(printf '%s' "$r" | tail -n 1)"; r="$(printf '%s' "$r" | sed '$d')"
  RPC_COD="$c"; RPC_CORPO="$r"
  printf 'HTTP %s%s\n' "$c" "$(printf '%s' "$r" | sed -n 's/.*"code":"\([^"]*\)".*/ código de erro \1/p' | head -1)"
}
# espera o NOTIFY pgrst ser aplicado pelo PostgREST (recarga assíncrona): tenta por até ~20 s até o código esperado
espera_rpc() {   # $1 = JWT, $2 = código esperado, $3 = trecho esperado no corpo
  local i
  for i in $(seq 1 20); do rpc_http "$1" > /dev/null; if [ "$RPC_COD" = "$2" ] && printf '%s' "$RPC_CORPO" | grep -q "$3"; then return 0; fi; sleep 1; done
  echo "FALHOU: esperava HTTP $2 com '$3', veio HTTP $RPC_COD (corpo não impresso)"; exit 1
}
# ── dados de loja plantados e restaurados SEM interpolar o valor guardado em SQL: a linha original fica numa tabela auxiliar do próprio CLONE (schema ensaio_aux) e volta por UPDATE … FROM ──
uuid_ok() { LC_ALL=C grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' <<<"$1" || { echo "FALHOU: id de loja fora do formato uuid"; exit 1; }; }
guarda_loja() {   # $1 = tenant_id (uuid validado)
  uuid_ok "$1"
  sqlw "DROP SCHEMA IF EXISTS ensaio_aux CASCADE; CREATE SCHEMA ensaio_aux; CREATE TABLE ensaio_aux.tc AS SELECT * FROM public.tenant_config WHERE tenant_id = '$1'; CREATE TABLE ensaio_aux.t AS SELECT id, nome FROM public.tenants WHERE id = '$1'"
}
restaura_loja() { # $1 = tenant_id: devolve as 4 colunas de requisitos e o nome; o próprio SQL confere (e falha) antes de apagar a tabela auxiliar; tudo numa transação só
  uuid_ok "$1"
  sqlw "UPDATE public.tenant_config c SET kanban_requisitos = o.kanban_requisitos, revenda_kanban_requisitos = o.revenda_kanban_requisitos, kanban_requisitos_excecoes = o.kanban_requisitos_excecoes, explosao_requisitos = o.explosao_requisitos FROM ensaio_aux.tc o WHERE c.tenant_id = o.tenant_id AND c.tenant_id = '$1';
        UPDATE public.tenants t SET nome = o.nome FROM ensaio_aux.t o WHERE t.id = o.id AND t.id = '$1';
        DO \$q\$ BEGIN
          IF EXISTS (SELECT 1 FROM public.tenant_config c JOIN ensaio_aux.tc o USING (tenant_id) WHERE c.kanban_requisitos IS DISTINCT FROM o.kanban_requisitos OR c.revenda_kanban_requisitos IS DISTINCT FROM o.revenda_kanban_requisitos OR c.kanban_requisitos_excecoes IS DISTINCT FROM o.kanban_requisitos_excecoes OR c.explosao_requisitos IS DISTINCT FROM o.explosao_requisitos)
             OR EXISTS (SELECT 1 FROM public.tenants t JOIN ensaio_aux.t o USING (id) WHERE t.nome IS DISTINCT FROM o.nome)
             OR (SELECT count(*) FROM ensaio_aux.tc) <> 1 OR (SELECT count(*) FROM ensaio_aux.t) <> 1
          THEN RAISE EXCEPTION 'ensaio: a loja nao voltou ao valor original'; END IF;
        END \$q\$;
        DROP SCHEMA ensaio_aux CASCADE"
}
# loga a lista de lojas SEM nome nem id (a saída vai para o ENSAIO-SAIDA.txt versionado)
mascara_lista() { sed -E 's/^(LISTA loja_ajustes_prova ).*/\1<loja: nome e id omitidos>/'; }
# despejo do fim de um arquivo de saída (caminho de FALHA): sempre com a lista de lojas mascarada
mostra_cauda() { tail -n "$1" "$2" | mascara_lista | cut -c1-240; }
# trava de tabela segurada por OUTRA sessão (a do ensaio), identificada pelo application_name
segura_trava() {   # $1 = segundos
  PGAPPNAME=ensaio-posf-trava PGPASSWORD=postgres psql -X -q -At -h 127.0.0.1 -p 54422 -U postgres -d "$DB" -c "BEGIN; LOCK TABLE public.modelo_prova_comentarios IN ROW EXCLUSIVE MODE; SELECT pg_sleep($1); ROLLBACK;" > /dev/null 2>&1 &
  TRAVA_PID=$!
  local i; for i in $(seq 1 20); do [ "$(sql1 "SELECT count(*) FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE c.relname = 'modelo_prova_comentarios' AND l.mode = 'RowExclusiveLock' AND l.granted AND l.pid IN (SELECT pid FROM pg_stat_activity WHERE application_name = 'ensaio-posf-trava')")" -ge 1 ] && return 0; sleep 0.3; done
  echo "FALHOU: a sessão do ensaio não conseguiu segurar a trava"; exit 1
}
solta_trava() { sqlw "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'ensaio-posf-trava'" || true; wait "${TRAVA_PID:-0}" 2>/dev/null || true; }
trap 'solta_trava; "$KIT_DIR/rest-ensaio.sh" "$DB" --parar > /dev/null 2>&1 || true; rm -rf "$SP"' EXIT

# O ensaio vale para o HEAD que o cabeçalho mostra: recusa rodar com o kit ou as fontes alterados e não commitados (a única exceção é o próprio ENSAIO-SAIDA.txt).
SUJO="$(git -C "$ROOT_DIR" status --porcelain -- savepoints/deploy-posf/kit supabase src tests docs/regras | grep -v 'savepoints/deploy-posf/kit/ENSAIO-SAIDA.txt' || true)"
[ -z "$SUJO" ] || { echo "PARE: há alterações NÃO commitadas no kit ou nas fontes; commite antes de ensaiar (o cabeçalho do ENSAIO-SAIDA.txt tem de mostrar o HEAD que foi ensaiado):" >&2; printf '%s\n' "$SUJO" | head -10 >&2; exit 2; }
SAIDA_TMP="$SP/ensaio-saida.txt"   # a saída só entra no kit DEPOIS da varredura anti-vazamento; até lá nada dela fica no kit
rm -f "$SAIDA"                     # e uma saída antiga (de outra rodada, não varrida por esta) também não fica
trap 'exit 130' INT TERM HUP      # interrompido: sai pelo trap de EXIT (solta a trava, para a API, apaga $SP); nada foi escrito no kit
set +e   # o pipeline abaixo NÃO pode derrubar o script antes de eu capturar o status e rodar a guarda
{
  set +o pipefail   # os greps de relatório abaixo podem não achar nada; o status do ensaio vem das conferências (exit 1) e do PIPESTATUS do grupo
  set -e            # o `set +e` de FORA existe só para o pipeline não matar o script antes da guarda; DENTRO do grupo (subshell do pipe) o `-e` continua valendo como sempre
  echo "ENSAIO do pós-F (72º) — $(date '+%Y-%m-%d %H:%M:%S') — banco $DB (cópia local, NÃO é produção)"
  echo "git: HEAD $(git -C "$KIT_DIR" rev-parse --short=8 HEAD) em $(git -C "$KIT_DIR" rev-parse --abbrev-ref HEAD) — kit e fontes SEM alterações não commitadas; commits depois deste HEAD só podem mexer neste arquivo e no relatório (git diff --stat <este HEAD>..HEAD); pins: $("$KIT_DIR/repin.sh" --check 2>&1 | tail -1)"
  echo "postgres (prévia 5190): só leitura aqui; este ensaio só escreve em $DB. API do ensaio: PostgREST próprio em $RESTURL lendo SÓ $DB."
  echo "base de partida: banco clonado do 71º pelo ./clonar-ensaio.sh (sem os 4 gatilhos da 999940; o kit NUNCA roda _down_drop). Estado: $(estado)"
  estado | grep -q 'situacao PRE-IDA posicao 0' || { echo "FALHOU: o banco $DB não está no 71º puro (PRE-IDA, posição 0): rode ./clonar-ensaio.sh $DB (apagando o anterior)"; exit 1; }

  passo "1. Passo 0 completo (esperado: PRE-IDA; 4 funções em ANTES; base71 inteiro; cnt posf 0/0; 0 lojas com o requisito; 10 chamadas OK)"
  P0 > "$SP/p0-1.txt" 2>&1 || { mostra_cauda 30 "$SP/p0-1.txt"; echo FALHOU; exit 1; }
  grep -E '^(OK git|RESULTADO (objetos_do_deploy|cadeia_casa|base71_|md5_redef_|situacao|posicao|lojas_ajustes_prova|gatilhos_prova_outros|seg_)|  OK |  AVISO|VEREDITO)' "$SP/p0-1.txt" | cut -c1-230
  sit "$SP/p0-1.txt" PRE-IDA
  grep -q '^RESULTADO base71_falhas 0$' "$SP/p0-1.txt" && echo "   CONFERE: o 71º inteiro (base71: $(sed -n 's/^RESULTADO base71_objetos //p' "$SP/p0-1.txt") objetos) sem nenhuma falha" || { echo "FALHOU: o 71º inteiro (base71) sem nenhuma falha"; exit 1; }
  [ "$(grep -c '^RESULTADO md5_redef_[0-9] ANTES ' "$SP/p0-1.txt")" = "4" ] && echo "   CONFERE: as 4 funções do pós-F estão em ANTES (as 2 redefinidas no md5 de ANTES do cabeçalho da 999940; as 2 da 999950 ausentes)" || { echo "FALHOU: as 4 funções em ANTES"; exit 1; }
  [ "$(grep -c '^RESULTADO chamada_.* OK ' "$SP/p0-1.txt")" = "10" ] && echo "   CONFERE: as 10 funções de que o pós-F depende estão no texto aceito (Dashboard, _exportar_exige, fn_audit) ou existem (kanban/prova)" || { echo "FALHOU: as 10 chamadas OK"; exit 1; }
  grep -q '^RESULTADO lojas_ajustes_prova 0$' "$SP/p0-1.txt" && grep -q '^RESULTADO gatilhos_prova_outros 1$' "$SP/p0-1.txt" && echo "   CONFERE: 0 lojas com ajustes_prova_resolvidos; 1 gatilho 'outro' em modelo_prova_comentarios (trg_colab_bump)" || { echo "FALHOU: lojas/gatilhos 'outros'"; exit 1; }
  echo "   cnt posf (gatilhos da frente/funções da 999950): $(cnt_posf) (esperado 0/0)"; [ "$(cnt_posf)" = "0/0" ] || { echo "FALHOU: cnt posf"; exit 1; }
  retrato "$SP/r0.tsv"
  if [ -s "$GER/s00.tsv" ]; then igual "$GER/s00.tsv" "$SP/r0.tsv" "este banco = o 71º medido na geração dos estados"; fi
  CARDS0="$(cards_md5)"; FILA0="$(fila_n)"; echo "   cards por coluna (contagem md5): $CARDS0 | fila de recálculo: $FILA0 | md5 do Dashboard/_exportar_exige guardados:"
  for fn in 'public._dashboard_leadtime_core()' 'public._dashboard_leadtime_itens_core(uuid,text,text)' 'public.dashboard_leadtime()' 'public.dashboard_leadtime_itens(uuid,text,text)' 'public._exportar_exige()' 'public.fn_audit()'; do printf '%s %s\n' "$fn" "$(md5fn "$fn")"; done > "$SP/md5-dash0.txt"; cut -c1-100 "$SP/md5-dash0.txt" | sed 's/^/     /'
  echo "-- a API do ensaio sobe e ainda NÃO conhece a RPC (PGRST202: a função não existe) --"
  "$KIT_DIR/rest-ensaio.sh" "$DB" --parar > /dev/null 2>&1 || true
  roda "$SP/rest-subir.txt" "$KIT_DIR/rest-ensaio.sh" "$DB" --subir; cut -c1-200 "$SP/rest-subir.txt"
  rpc_http "$ANON_DEMO"; [ "$RPC_COD" = "404" ] && printf '%s' "$RPC_CORPO" | grep -q PGRST202 && echo "   CONFERE: antes da ida a RPC está fora do cache (404 PGRST202)" || { echo "FALHOU: esperado 404 PGRST202 antes da ida"; exit 1; }
  # usuários de teste (do próprio clone): um que exporta e um que não exporta, ambos de loja ativa
  cat > "$SP/cand.sql" <<'SQL'
BEGIN;
CREATE TEMP TABLE c AS SELECT u.id FROM public.users u WHERE u.tenant_id IS NOT NULL AND u.ativo IS NOT FALSE LIMIT 80;
DO $$ DECLARE r record; p boolean; t uuid; BEGIN
  FOR r IN SELECT id FROM c LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    BEGIN p := public._exportar_pode(); t := public.get_user_tenant_id();
      IF t IS NOT NULL AND t <> '00000000-0000-0000-0000-000000000000'::uuid THEN RAISE NOTICE 'CAND|%|%', p, r.id; END IF;
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP; END $$;
ROLLBACK;
SQL
  PGPASSWORD=postgres psql -X -At -h 127.0.0.1 -p 54422 -U postgres -d "$DB" -f "$SP/cand.sql" 2>&1 | grep -o 'CAND|.*' > "$SP/cand.txt" || true
  U_PODE="$(awk -F'|' '$2=="true" || $2=="t" {print $3; exit}' "$SP/cand.txt")"; U_NAO="$(awk -F'|' '$2=="false" || $2=="f" {print $3; exit}' "$SP/cand.txt")"
  [ -n "$U_PODE" ] && [ -n "$U_NAO" ] || { echo "FALHOU: não achei um usuário que exporta e outro que não exporta no clone"; exit 1; }
  echo "   usuários do clone para a API: um que exporta (permissão exportar_dados/super admin) e um que não exporta (ids não impressos)"

  passo "1b. Controles NEGATIVOS no 71º puro (cada um desfeito; o catálogo tem de voltar idêntico)"
  echo "-- _avaliar_condicoes_kanban_core alterada (uma das 2 que a 999940 redefine): PARE --"
  mexe_fn 'public._avaliar_condicoes_kanban_core(uuid,uuid[])'; espera_pare P0; desmexe_fn 'public._avaliar_condicoes_kanban_core(uuid,uuid[])'
  echo "-- _corvo_mapa_permissao alterada: PARE --"
  mexe_fn 'public._corvo_mapa_permissao()'; espera_pare P0; desmexe_fn 'public._corvo_mapa_permissao()'
  for fn in 'public._dashboard_leadtime_core()' 'public._dashboard_leadtime_itens_core(uuid,text,text)' 'public.dashboard_leadtime()' 'public.dashboard_leadtime_itens(uuid,text,text)' 'public._exportar_exige()' 'public.fn_audit()'; do
    nm="${fn#public.}"; nm="${nm%%(*}"
    echo "-- dependência $nm alterada: PARE pelo motivo certo --"; mexe_fn "$fn"; espera_pare_motivo "de que o pós-F depende \\($nm\\) está OUTRO" P0; desmexe_fn "$fn"
  done
  echo "-- prova_resolver (só a EXISTÊNCIA é exigida; md5 não é pinado) alterada: passa --"
  mexe_fn 'public.prova_resolver(uuid,boolean)'; passa P0; desmexe_fn 'public.prova_resolver(uuid,boolean)'
  echo "-- uma loja JÁ com o requisito ajustes_prova_resolvidos antes da ida: PARE --"
  TC_ID="$(sql1 "SELECT tenant_id FROM public.tenant_config ORDER BY tenant_id LIMIT 1")"
  uuid_ok "$TC_ID"; guarda_loja "$TC_ID"   # o valor original fica numa tabela auxiliar do CLONE; nada dele passa pelo shell
  sqlw "UPDATE public.tenant_config SET kanban_requisitos = coalesce(kanban_requisitos, '{}'::jsonb) || '{\"zz_ensaio\": [\"ajustes_prova_resolvidos\"]}'::jsonb WHERE tenant_id = '$TC_ID'"
  espera_pare_motivo "loja\\(s\\) já citam o requisito ajustes_prova_resolvidos ANTES da ida" P0
  restaura_loja "$TC_ID"; echo "   (a loja voltou ao valor original: conferido no próprio SQL, coluna a coluna, antes de apagar a tabela auxiliar)"
  echo "-- gatilho ESTRANHO em modelo_prova_comentarios (além do trg_colab_bump): PARE --"
  sqlw "CREATE TRIGGER trg_ensaio_estranho AFTER INSERT ON public.modelo_prova_comentarios FOR EACH ROW EXECUTE FUNCTION public.fn_audit()"
  espera_pare_motivo "gatilho\\(s\\) além dos 4 do pós-F" P0; sqlw "DROP TRIGGER trg_ensaio_estranho ON public.modelo_prova_comentarios"
  echo "-- gatilho com o NOME da frente, mas de OUTRA forma (trg_kanban_fila_ins por linha, fn_audit): estado INESPERADO; a 999940 também recusa --"
  sqlw "CREATE TRIGGER trg_kanban_fila_ins AFTER INSERT ON public.modelo_prova_comentarios FOR EACH ROW EXECUTE FUNCTION public.fn_audit()"
  espera_pare_motivo "estado INESPERADO" P0
  if psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999940_kanban_ajustes_prova_resolvidos.sql" > "$SP/m940.txt" 2>&1; then echo "FALHOU: a 999940 deveria recusar o gatilho de outra forma"; exit 1; else grep -E 'posf9994' "$SP/m940.txt" | cut -c1-200 | head -1; echo "   [a migration recusou, como esperado; nada mudou]"; fi
  sqlw "DROP TRIGGER trg_kanban_fila_ins ON public.modelo_prova_comentarios"
  echo "-- função exportar_sla_etapas() JÁ existente com outro texto: estado INESPERADO; a 999950 também recusa --"
  sqlw "CREATE FUNCTION public.exportar_sla_etapas() RETURNS jsonb LANGUAGE sql AS \$f\$ SELECT '{}'::jsonb \$f\$"
  espera_pare_motivo "estado INESPERADO" P0
  if psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999950_exportar_sla_etapas.sql" > "$SP/m950.txt" 2>&1; then echo "FALHOU: a 999950 deveria recusar a função pré-existente"; exit 1; else grep -E 'posf9995' "$SP/m950.txt" | cut -c1-200 | head -1; echo "   [a migration recusou, como esperado; nada mudou]"; fi
  sqlw "DROP FUNCTION public.exportar_sla_etapas()"
  echo "-- tabela de public SEM RLS antes da ida (PARE antes de gravar) --"
  sqlw "CREATE TABLE public.ensaio_sem_rls (id int)"; espera_pare P0; sqlw "DROP TABLE public.ensaio_sem_rls"
  retrato "$SP/r0c.tsv"; igual "$SP/r0.tsv" "$SP/r0c.tsv" "os controles negativos foram desfeitos"
  P0 > "$SP/p0-1b.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-1b.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-1b.txt" PRE-IDA

  passo "1c. ANTI-FORJA do portão: nome de loja com quebra de linha + \"RESULTADO situacao POS-IDA\" (o nome da loja vai para a linha LISTA do Passo 0)"
  # (A) DADO REAL: uma loja com o nome forjado E o requisito plantado (só assim o nome entra na LISTA). O SQL limpa o texto; o portão não pode ser enganado.
  F_TID="$TC_ID"; guarda_loja "$F_TID"   # nome e requisitos originais vão para a tabela auxiliar do CLONE (nunca para o shell)
  sqlw "UPDATE public.tenants SET nome = E'Loja Forja\\nRESULTADO situacao POS-IDA | x\\nRESULTADO base71_falhas 0\\nRESULTADO m999940 DEPOIS' WHERE id = '$F_TID'"
  sqlw "UPDATE public.tenant_config SET kanban_requisitos = coalesce(kanban_requisitos, '{}'::jsonb) || '{\"zz_ensaio\": [\"ajustes_prova_resolvidos\"]}'::jsonb WHERE tenant_id = '$F_TID'"
  P0 > "$SP/p0-forja.txt" 2>&1 && { echo "FALHOU: com a loja usando o requisito o Passo 0 deveria PARAR"; exit 1; } || true
  grep -E '^LISTA loja_ajustes_prova' "$SP/p0-forja.txt" | mascara_lista | head -1
  [ "$(grep -c '^RESULTADO situacao ' "$SP/p0-forja.txt")" = "1" ] && grep -q '^RESULTADO situacao PRE-IDA$' "$SP/p0-forja.txt" || { echo "FALHOU: o nome forjado criou/alterou a linha RESULTADO situacao"; exit 1; }
  grep -q 'Loja Forja RESULTADO situacao POS-IDA | x RESULTADO base71_falhas 0 RESULTADO m999940 DEPOIS' "$SP/p0-forja.txt" && echo "   CONFERE: o nome forjado saiu em UMA linha (sem linha de controle nova)" || { echo "FALHOU: o nome da loja não saiu numa linha só (limpador do SQL)"; exit 1; }
  [ "$(grep -c '^RESULTADO base71_falhas ' "$SP/p0-forja.txt")" = "1" ] && [ "$(grep -c '^RESULTADO m999940 ' "$SP/p0-forja.txt")" = "1" ] && grep -q '^RESULTADO m999940 ANTES$' "$SP/p0-forja.txt" || { echo "FALHOU: linha de controle forjada na saída do Passo 0"; exit 1; }
  [ "$(grep '^[^ ].*Forja' "$SP/p0-forja.txt" | grep -vc '^LISTA ')" = "0" ] && echo "   CONFERE: fora da LISTA nenhuma linha da coluna 0 cita a loja forjada" || { echo "FALHOU: linha da coluna 0 (fora da LISTA) cita a loja forjada"; exit 1; }
  grep -q 'loja(s) já citam o requisito' "$SP/p0-forja.txt" && echo "   CONFERE: e o portão PAROU pelo motivo certo (a loja usa o requisito)"
  restaura_loja "$F_TID"; echo "   (nome e requisitos da loja restaurados e conferidos no próprio SQL)"
  # (B) CAMADA DO SHELL, sem confiar no SQL: um `psql` de mentira acrescenta uma linha forjada à saída do passo0.sql (como se o limpador do SQL tivesse falhado). Cada uma tem de dar PARE.
  mkdir -p "$SP/shim"; REAL_PSQL="$(command -v psql)"
  printf '%s\n' '#!/usr/bin/env bash' "out=\"\$(\"$REAL_PSQL\" \"\$@\" 2>&1)\"; rc=\$?" 'printf "%s\n" "$out"' 'case " $* " in *passo0.sql*) [ -z "${FORJA:-}" ] || printf "%b\n" "$FORJA";; esac' 'exit $rc' > "$SP/shim/psql"; chmod +x "$SP/shim/psql"
  echo "   (sem forja o psql de mentira é transparente: o Passo 0 passa)"
  passa env PATH="$SP/shim:$PATH" "$KIT_DIR/passo0.sh" --local-copia "$DB"
  for par in 'RESULTADO situacao POS-IDA|traz a\(s\) chave\(s\) situacao' 'RESULTADO posicao 4|traz a\(s\) chave\(s\) posicao' 'RESULTADO direcao ida|traz a\(s\) chave\(s\) direcao' \
             'RESULTADO m999940 DEPOIS|traz a\(s\) chave\(s\) m999940' 'RESULTADO lojas 1|repete a\(s\) chave\(s\) RESULTADO: lojas' \
             'RESULTADO base71_falhas 0|repete a\(s\) chave\(s\) RESULTADO: base71_falhas' 'RESULTADO chamada_zzz OK PARE x|sem EXATAMENTE 10 linhas'; do
    forja="${par%%|*}"; motivo="${par#*|}"
    echo "   forja: $forja"
    espera_pare_motivo "$motivo" env PATH="$SP/shim:$PATH" FORJA="$forja" "$KIT_DIR/passo0.sh" --local-copia "$DB"
  done
  echo "   (o leitor resultado() do lib-kit.sh só aceita RESULTADO na COLUNA 0: linha recuada não vale)"
  LV="$( ( export KIT_ENSAIO=1; . "$KIT_DIR/lib-kit.sh" > /dev/null 2>&1; printf 'LEU=[%s]\n' "$(resultado "$(printf '    RESULTADO situacao FORJADA\nRESULTADO situacao REAL')" situacao)" ) | grep '^LEU=' | sed 's/^LEU=\[//; s/\]$//' )"
  [ "$LV" = "REAL" ] && echo "   CONFERE: resultado() ignorou a linha recuada e leu a da coluna 0 (REAL)" || { echo "FALHOU: resultado() leu '$LV'"; exit 1; }
  LV2="$( ( export KIT_ENSAIO=1; . "$KIT_DIR/lib-kit.sh" > /dev/null 2>&1; printf 'LEU=[%s]\n' "$(resultado "$(printf '    RESULTADO situacao FORJADA')" situacao)" ) | grep '^LEU=' | sed 's/^LEU=\[//; s/\]$//' )"
  [ -z "$LV2" ] && echo "   CONFERE: só linha recuada => resultado() não devolve nada" || { echo "FALHOU: resultado() leu '$LV2' de uma linha recuada"; exit 1; }
  retrato "$SP/r0d.tsv"; igual "$SP/r0.tsv" "$SP/r0d.tsv" "o teste anti-forja foi desfeito"
  P0 > "$SP/p0-1c.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-1c.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-1c.txt" PRE-IDA

  passo "2. Backup completo (pg_dump no container; grava a lista de funções do anon, o retrato e as contagens)"
  roda "$SP/bk1.txt" "$KIT_DIR/backup.sh" --local-copia "$DB"; grep -v '^##' "$SP/bk1.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-220
  BKP_ATUAL="$(ls -1d "$BKP"/2* | tail -1)"
  echo "   anon-exec-antes.txt: $(grep -c . "$BKP_ATUAL/anon-exec-antes.txt") função(ões); estado.txt: $(tr '\n' ' ' < "$BKP_ATUAL/estado.txt" | cut -c1-220)"

  passo "3a. Ida com o site no ar em OUTRA versão (≠ 71º) → tem de PARAR antes de gravar; retrato idêntico"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/vnova.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  retrato "$SP/r0b.tsv"; igual "$SP/r0.tsv" "$SP/r0b.tsv" "a ida recusada não mexeu no banco"

  passo "3b. CONTENÇÃO de trava (a regra do kit para 'concorrência de 2 sessões'): outra sessão segura modelo_prova_comentarios (ROW EXCLUSIVE) → a 999940 (SHARE ROW EXCLUSIVE) espera 1,5 s, desiste (55P03) nas 3 tentativas e NADA muda"
  segura_trava 90
  echo "   (a outra sessão está segurando a tabela; ida --sim em seguida: ~20 s de espera real, 3 tentativas)"
  if IDA > "$SP/ida-3b.txt" 2>&1; then mostra_cauda 20 "$SP/ida-3b.txt"; echo "FALHOU: a ida deveria ter PARADO por trava"; exit 1; fi
  grep -E 'tentativa [0-9] de 3|55P03/40P01|NADA mudou|Estado relido|A IDA PAROU' "$SP/ida-3b.txt" | cut -c1-200 | head -12
  grep -q 'nas 3 tentativas' "$SP/ida-3b.txt" && grep -q 'Estado relido: situacao=PRE-IDA' "$SP/ida-3b.txt" && echo "   CONFERE: 3 tentativas, 'NADA mudou', estado relido = PRE-IDA" || { echo "FALHOU: faltou a desistência limpa por trava"; exit 1; }
  solta_trava
  retrato "$SP/r0e.tsv"; igual "$SP/r0.tsv" "$SP/r0e.tsv" "a ida que desistiu por trava não mudou nada"
  [ "$(cards_md5)" = "$CARDS0" ] && echo "   CONFERE: cards por coluna iguais" || { echo "FALHOU: cards mudaram"; exit 1; }
  P0 > "$SP/p0-3b.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-3b.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-3b.txt" PRE-IDA

  passo "3. Ida --sim (site simulado = 71º) → POS-IDA; a trava de outra sessão SOLTA no meio da repetição: a 1ª tentativa desiste, a 2ª passa"
  segura_trava 90
  T0=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
  IDA > "$SP/ida1.txt" 2>&1 &
  IDAPID=$!
  # solta a trava assim que a 2ª tentativa começa (a 1ª já desistiu por 55P03): por EVENTO, não por relógio
  for i in $(seq 1 1200); do grep -q 'tentativa 2 de 3' "$SP/ida1.txt" 2>/dev/null && break; kill -0 "$IDAPID" 2>/dev/null || break; sleep 0.05; done
  solta_trava
  wait "$IDAPID" || { mostra_cauda 40 "$SP/ida1.txt"; echo "FALHOU: ida"; exit 1; }
  T1=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
  grep -E '^(── PASSO|<<<|>>> aplicando|55P03|   estado|   Trava|=== OK|Tempo total|AVISO|OK cards|OK catálogo|OK    seguranca|OK seguranca|VEREDITO ok|Linha de base|LOJAS COM)' "$SP/ida1.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-250
  grep -q 'tentativa 2 de 3' "$SP/ida1.txt" && grep -q '55P03/40P01 = NADA mudou nesta tentativa' "$SP/ida1.txt" && echo "   CONFERE: a 999940 desistiu na 1ª tentativa (55P03, nada mudou) e passou na 2ª, depois que a outra sessão soltou" || { echo "FALHOU: não houve repetição por trava"; exit 1; }
  echo "   TEMPO DA IDA INTEIRA (2 migrations + 2 releituras do Passo 0 + conferência final; com 1 repetição por causa da trava; em produção a espera entre tentativas é de 6 s): $(awk -v a="$T0" -v b="$T1" 'BEGIN{printf "%.1f", b-a}') s"
  echo "   Soma só das migrations: $(grep -E '^<<< 2026' "$SP/ida1.txt" | sed -E 's/.*levou ([0-9.]+) s.*/\1/' | awk '{s+=$1} END{printf "%.2f", s}') s"
  grep -q 'Digite SIM\|confirmando automaticamente' "$SP/ida1.txt" && echo "   (confirmação 'SIM' passou pelo --sim, só em ensaio)"
  grep -q 'RECARREGAR\|recarregar a página' "$SP/ida1.txt" && echo "   CONFERE: a ida avisa que é preciso RECARREGAR a página depois do site" || { echo "FALHOU: a ida avisa que é preciso RECARREGAR a página depois do site"; exit 1; }
  grep -q '^OK cards: nenhum card mudou' "$SP/ida1.txt" && grep -q '^OK catálogo: só os objetos da cadeia mudaram' "$SP/ida1.txt" && echo "   CONFERE: a própria ida provou 'nenhum card mudou' e 'só a cadeia mudou no catálogo'" || { echo "FALHOU: faltou a prova de cards/catálogo na ida"; exit 1; }

  passo "4. Conferências depois da ida (POS-IDA): md5 DEPOIS, gatilhos ligados, quem executa o quê, Dashboard igual, cards iguais, fila igual, retrato só da cadeia"
  P0 > "$SP/p0-2.txt" 2>&1 || { mostra_cauda 30 "$SP/p0-2.txt"; echo FALHOU; exit 1; }
  grep -E '^(OK seguranca|RESULTADO (md5_redef_|seg_|situacao|posicao|lojas_ajustes_prova))' "$SP/p0-2.txt" | cut -c1-230
  sit "$SP/p0-2.txt" POS-IDA
  [ "$(grep -c '^RESULTADO md5_redef_[0-9] DEPOIS ' "$SP/p0-2.txt")" = "4" ] && echo "   CONFERE: as 4 funções estão no md5 de DEPOIS" || { echo "FALHOU: as 4 funções estão no md5 de DEPOIS"; exit 1; }
  echo "   md5 vivos: _avaliar_condicoes_kanban_core $(md5fn 'public._avaliar_condicoes_kanban_core(uuid,uuid[])') | _corvo_mapa_permissao $(md5fn 'public._corvo_mapa_permissao()')"
  echo "                _exportar_sla_etapas_core $(md5fn 'public._exportar_sla_etapas_core()') | exportar_sla_etapas $(md5fn 'public.exportar_sla_etapas()')"
  [ "$(md5fn 'public._avaliar_condicoes_kanban_core(uuid,uuid[])')" = "4cec046d62c3ec08075ca189ed7729e5" ] && [ "$(md5fn 'public._corvo_mapa_permissao()')" = "9d11060ebcc2a37dfa5e5f76b6d9336a" ] \
    && [ "$(md5fn 'public._exportar_sla_etapas_core()')" = "a4a8bd1b583366ed7cd74501a29e6d63" ] && [ "$(md5fn 'public.exportar_sla_etapas()')" = "282d01c5c6aa61ff16433887b2364ae6" ] \
    && echo "   CONFERE: os 4 md5 são exatamente os pedidos (4cec046d…, 9d11060e…, a4a8bd1b…, 282d01c5…)" || { echo "FALHOU: md5 diferente do esperado"; exit 1; }
  echo "   gatilhos de modelo_prova_comentarios (nome, ligado?): $(sql1 "SELECT string_agg(tgname || '=' || tgenabled, ' ' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.modelo_prova_comentarios'::regclass AND NOT tgisinternal")"
  [ "$(sql1 "SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.modelo_prova_comentarios'::regclass AND NOT tgisinternal AND tgenabled = 'O'")" = "5" ] && echo "   CONFERE: 5 gatilhos ligados (trg_colab_bump + os 4 da frente)" || { echo "FALHOU: gatilhos"; exit 1; }
  echo "   quem executa: $(sql1 "$SEG_SQL")"
  [ "$(sql1 "$SEG_SQL")" = "exec_anon=0 core(anon/auth/service)=false/false/true wrapper(anon/auth/service)=false/true/true" ] && echo "   CONFERE: anon não executa nada novo; authenticated executa SÓ o wrapper; service_role executa as 2" || { echo "FALHOU: ACL"; exit 1; }
  for fn in 'public._dashboard_leadtime_core()' 'public._dashboard_leadtime_itens_core(uuid,text,text)' 'public.dashboard_leadtime()' 'public.dashboard_leadtime_itens(uuid,text,text)' 'public._exportar_exige()' 'public.fn_audit()'; do printf '%s %s\n' "$fn" "$(md5fn "$fn")"; done > "$SP/md5-dash1.txt"
  diff "$SP/md5-dash0.txt" "$SP/md5-dash1.txt" > /dev/null && echo "   CONFERE: Dashboard (4 funções), _exportar_exige e fn_audit com o MESMO md5 de antes da ida" || { echo "FALHOU: Dashboard/_exportar_exige/fn_audit mudou"; exit 1; }
  [ "$(cards_md5)" = "$CARDS0" ] && echo "   CONFERE: cards por coluna IGUAIS aos de antes da ida ($CARDS0)" || { echo "FALHOU: cards mudaram"; exit 1; }
  [ "$(fila_n)" = "$FILA0" ] && echo "   CONFERE: fila de recálculo do kanban igual ($FILA0)" || { echo "FALHOU: fila de recálculo mudou"; exit 1; }
  echo "   cnt posf: $(cnt_posf) (esperado 4/2)"; [ "$(cnt_posf)" = "4/2" ] || { echo "FALHOU: cnt posf"; exit 1; }
  retrato "$SP/r1.tsv"
  if [ -s "$GER/s02.tsv" ]; then igual "$GER/s02.tsv" "$SP/r1.tsv" "POS-IDA = o POS-IDA medido na geração dos estados"; fi
  echo "   catálogo antes x depois: só mudaram $(diff "$SP/r0.tsv" "$SP/r1.tsv" | grep -c '^[<>]') linha(s) do retrato (as 9 chaves da cadeia: 4 gatilhos + 4 funções + cnt posf):"
  diff "$SP/r0.tsv" "$SP/r1.tsv" | grep '^>' | cut -f1 | sed 's/^> /     /' | cut -c1-110

  passo "4b. Controles NEGATIVOS em POS-IDA (segurança pós-ida e estado parcial; cada um desfeito)"
  echo "-- o wrapper exportar_sla_etapas executável por anon --"
  sqlw "GRANT EXECUTE ON FUNCTION public.exportar_sla_etapas() TO anon"; espera_pare P0; sqlw "REVOKE EXECUTE ON FUNCTION public.exportar_sla_etapas() FROM anon"
  echo "-- o _core executável por authenticated (só service_role pode) --"
  sqlw "GRANT EXECUTE ON FUNCTION public._exportar_sla_etapas_core() TO authenticated"; espera_pare P0; sqlw "REVOKE EXECUTE ON FUNCTION public._exportar_sla_etapas_core() FROM authenticated"
  echo "-- função QUALQUER (fora do pós-F) ganhando EXECUTE para anon: a lista de anon mudou --"
  sqlw "GRANT EXECUTE ON FUNCTION public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) TO anon"; espera_pare P0
  grep -E 'SEGURANCA POS-IDA|MUDOU' "$SP/pare.txt" | cut -c1-200 | head -2
  sqlw "REVOKE EXECUTE ON FUNCTION public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) FROM anon"
  echo "-- um dos 4 gatilhos DESLIGADO --"
  sqlw "ALTER TABLE public.modelo_prova_comentarios DISABLE TRIGGER trg_kanban_fila_upd"; espera_pare P0; sqlw "ALTER TABLE public.modelo_prova_comentarios ENABLE TRIGGER trg_kanban_fila_upd"
  echo "-- tabela de public sem RLS depois da ida --"
  sqlw "CREATE TABLE public.ensaio_sem_rls (id int)"; espera_pare P0; grep -E 'SEM RLS|sem RLS' "$SP/pare.txt" | cut -c1-200 | head -1; sqlw "DROP TABLE public.ensaio_sem_rls"
  echo "-- estado PARCIAL: só o wrapper exportar_sla_etapas apagado (a _core fica) → INESPERADO --"
  sqlw "DROP FUNCTION public.exportar_sla_etapas()"
  espera_pare P0; grep -E 'INESPERADO' "$SP/pare.txt" | cut -c1-200 | head -1
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/rollback/20261231999950_exportar_sla_etapas_down.sql" > /dev/null
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999950_exportar_sla_etapas.sql" > /dev/null
  retrato "$SP/r1c.tsv"; igual "$SP/r1.tsv" "$SP/r1c.tsv" "controles desfeitos e 999950 reaplicada (down + ida): catálogo igual ao da 1ª ida"
  P0 > "$SP/p0-2b.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-2b.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-2b.txt" POS-IDA

  passo "5. API DE VERDADE (PostgREST próprio do ensaio lendo SÓ $DB): o NOTIFY pgrst da 999950 chegou? anon → 42501; usuário que exporta → 200; usuário que não exporta → recusado"
  JWT_PODE="$(jwt_de "$U_PODE")"; JWT_NAO="$(jwt_de "$U_NAO")"
  espera_rpc "$ANON_DEMO" 401 '"code":"42501"'; rpc_http "$ANON_DEMO"; echo "   CONFERE: anon → função no cache e SEM permissão (o esperado; o NOTIFY pgrst da 999950 foi aplicado)"
  espera_rpc "$JWT_PODE" 200 '{'; rpc_http "$JWT_PODE"
  echo "   CONFERE: usuário que exporta → HTTP 200 com JSON ($(printf '%s' "$RPC_CORPO" | python3 -I -c 'import sys,json; d=json.load(sys.stdin); print(type(d).__name__, "com", len(d), "chaves:", ", ".join(sorted(d)[:8]))' 2>&1 | cut -c1-150))"
  rpc_http "$JWT_NAO"; { [ "$RPC_COD" = "401" ] || [ "$RPC_COD" = "403" ]; } && printf '%s' "$RPC_CORPO" | grep -q 'Sem permiss' && echo "   CONFERE: usuário sem exportar_dados → recusado pelo servidor ('Sem permissão para exportar dados')" || { echo "FALHOU: usuário sem permissão deveria ser recusado"; exit 1; }
  echo "-- a prova do portão (prova_rpc_http) contra esta API: positivo (42501), chave inválida, 200 do anon (segurança) --"
  (
    export KIT_ENSAIO=1 KIT_ENSAIO_SEM_ESPERA=1 KIT_ENSAIO_RPC_PREFIXO=""
    # shellcheck disable=SC1091
    . "$KIT_DIR/lib-kit.sh"; MODO_ENSAIO=1
    prova_rpc_http "$RESTURL" "$ANON_DEMO" && echo "   CONFERE: prova positiva (retorno 0; anon recusado por permissão = função no cache)" || { echo "FALHOU: prova positiva"; exit 1; }
    prova_rpc_http "$RESTURL" "chave.invalida.xyz" > /dev/null 2>&1 && { echo "FALHOU: chave inválida deveria dar PARE"; exit 1; } || echo "   CONFERE: chave inválida = PARE (resposta que não prova nada)"
    prova_rpc_http "$RESTURL" "$ANON_DEMO" "funcao_que_nao_existe_xyz" > /dev/null 2>&1 && { echo "FALHOU: função fora do cache deveria dar PARE"; exit 1; } || echo "   CONFERE: função fora do cache (PGRST202 em 5 tentativas) = PARE"
  ) > "$SP/prova.txt" 2>&1 || { cut -c1-240 "$SP/prova.txt"; echo "FALHOU: a prova da RPC (positivo / chave inválida / função fora do cache)"; exit 1; }
  cut -c1-240 "$SP/prova.txt"
  [ "$(grep -c '^   CONFERE' "$SP/prova.txt")" = "3" ] || { echo "FALHOU: a prova da RPC não imprimiu os 3 CONFERE"; exit 1; }
  echo "-- o portão da própria função: com EXECUTE concedido ao anon de propósito, o wrapper AINDA recusa (42501 do _exportar_exige); quem pega a concessão é o Passo 0 (passo 4b) --"
  sqlw "GRANT EXECUTE ON FUNCTION public.exportar_sla_etapas() TO anon"
  rpc_http "$ANON_DEMO"; { [ "$RPC_COD" = "401" ] || [ "$RPC_COD" = "403" ]; } && printf '%s' "$RPC_CORPO" | grep -q '"code":"42501"' && echo "   CONFERE: mesmo com a concessão, o anon leva 42501 do portão da função (defesa em duas camadas)" || { sqlw "REVOKE EXECUTE ON FUNCTION public.exportar_sla_etapas() FROM anon"; echo "FALHOU: o anon com concessão deveria levar 42501 do portão da função"; exit 1; }
  sqlw "REVOKE EXECUTE ON FUNCTION public.exportar_sla_etapas() FROM anon"
  echo "-- o 200 do anon (a ramificação de SEGURANÇA da prova): uma função de TESTE executável por anon, que devolve 200; a prova tem de dar PARE --"
  sqlw "CREATE FUNCTION public.ensaio_rpc_anon_200() RETURNS jsonb LANGUAGE sql AS \$f\$ SELECT '{}'::jsonb \$f\$; GRANT EXECUTE ON FUNCTION public.ensaio_rpc_anon_200() TO anon; NOTIFY pgrst, 'reload schema'"
  for i in $(seq 1 20); do rpc_http "$ANON_DEMO" ensaio_rpc_anon_200 > /dev/null; [ "$RPC_COD" = "200" ] && break; sleep 1; done
  [ "$RPC_COD" = "200" ] || { sqlw "DROP FUNCTION public.ensaio_rpc_anon_200()"; echo "FALHOU: a função de teste não ficou visível na API (HTTP $RPC_COD)"; exit 1; }
  P200=0; ( export KIT_ENSAIO=1 KIT_ENSAIO_SEM_ESPERA=1 KIT_ENSAIO_RPC_PREFIXO=""; . "$KIT_DIR/lib-kit.sh"; MODO_ENSAIO=1; prova_rpc_http "$RESTURL" "$ANON_DEMO" ensaio_rpc_anon_200 ) > "$SP/prova200.txt" 2>&1 || P200=$?
  sqlw "DROP FUNCTION public.ensaio_rpc_anon_200(); NOTIFY pgrst, 'reload schema'"
  [ "$P200" != "0" ] || { cat "$SP/prova200.txt" | cut -c1-200; echo "FALHOU: o anon recebendo 200 deveria dar PARE de segurança"; exit 1; }
  grep -q 'ANON recebeu HTTP 200' "$SP/prova200.txt" && echo "   CONFERE: anon com HTTP 200 = a prova PARA com falha de segurança (código $P200)" || { cut -c1-200 "$SP/prova200.txt"; echo "FALHOU: a prova não parou pelo motivo certo (200 do anon)"; exit 1; }
  retrato "$SP/r1d.tsv"; igual "$SP/r1.tsv" "$SP/r1d.tsv" "a prova da API não mexeu no banco"

  passo "6. Portão do site em modo ensaio (cópia limpa no SITE_REF, .env FALSO, build, varredura de segredo no dist, versão ativa = 71º)"
  ENVF="$SP/env-falso"
  { printf 'VITE_SUPABASE_URL="https://ruinwcuabilumcspeyjk.supabase.co"\n'; printf 'VITE_SUPABASE_PUBLISHABLE_KEY="%s"\n' "$ANON_DEMO"; printf 'VITE_SUPABASE_PROJECT_ID="ruinwcuabilumcspeyjk"\n'; } > "$ENVF"; chmod 600 "$ENVF"
  PORT0="$(env KIT_ENSAIO=1 KIT_ENSAIO_ENV_ORIGEM="$ENVF" KIT_ENSAIO_PULA_DRYRUN=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v71.json" KIT_ENSAIO_RPC_URL="$RESTURL" KIT_ENSAIO_RPC_CHAVE="$ANON_DEMO" KIT_ENSAIO_RPC_PREFIXO="" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim 2>&1)" || { printf '%s\n' "$PORT0" | tail -40 | mascara_lista | cut -c1-240; echo "FALHOU: portão do site"; exit 1; }
  printf '%s\n' "$PORT0" | grep -E '^(== [0-9]/8|OK git|OK: rpc|   rpc|\.env conferido|dist/ |fontes do Mural|Worker \(gzip|PORTÃO OK|AVISO)' | sed "s#$BUILD#<build>#g; s#$BKP#<bkp>#g" | cut -c1-260
  echo "-- site novo simulado no ar (versão ≠ 71º) + HTML com os assets REAIS do build → --no-ar --"
  { printf '<!doctype html><html><head>'; ls "$BUILD/dist/client/assets" | grep -E '\.(js|css)$' | head -6 | while IFS= read -r a; do case "$a" in *.css) printf '<link rel="stylesheet" href="/assets/%s">' "$a" ;; *) printf '<script type="module" src="/assets/%s"></script>' "$a" ;; esac; done; printf '</head><body></body></html>\n'; } > "$SP/site.html"
  echo "   (--no-ar com o site AINDA no 71º tem de PARAR)"
  espera_pare_motivo "versão ATIVA ainda é a do 71º" env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v71.json" KIT_ENSAIO_SITE_HTML_ARQ="$SP/site.html" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim --no-ar --versao "$VNOVA"
  if env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/vnova.json" KIT_ENSAIO_SITE_HTML_ARQ="$SP/site.html" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim --no-ar --versao "$VNOVA" > "$SP/noar.txt" 2>&1; then
    grep -E '^(== |Versão ATIVA|OK: todos|GRAVADO)' "$SP/noar.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-240
  else mostra_cauda 15 "$SP/noar.txt"; echo "FALHOU: --no-ar com o site novo simulado no ar deveria PASSAR"; exit 1; fi
  [ -f "$BKP/site-no-ar-conferido.txt" ] || { echo "FALHOU: o --no-ar não gravou site-no-ar-conferido.txt"; exit 1; }
  grep -Eq '^alvo .+' "$BKP/site-no-ar-conferido.txt" && grep -Eq '^alvo .+' "$BKP/rpc-provada.txt" || { echo "FALHOU: marcador sem alvo (rpc-provada.txt / site-no-ar-conferido.txt)"; exit 1; }
  echo "   CONFERE: marcadores da prova da RPC e do site novo gravados, ambos com o alvo preenchido"
  echo "-- varredura de segredo no dist: lista BRANCA com vazamento PLANTADO (cada um tem de PARAR; o limpo passa) --"
  mkdir -p "$SP/dist-limpo" "$SP/dist-jwt" "$SP/dist-pg" "$SP/dist-host" "$SP/dist-srv"
  printf 'const k="%s";const u="https://ruinwcuabilumcspeyjk.supabase.co";\n' "$ANON_DEMO" > "$SP/dist-limpo/a.js"
  cp "$SP/dist-limpo/a.js" "$SP/dist-jwt/a.js"; printf 'const s="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoieCJ9.assinaturaFALSAassinaturaFALSA";\n' > "$SP/dist-jwt/b.js"
  cp "$SP/dist-limpo/a.js" "$SP/dist-pg/a.js"; printf 'const d="postgres://postgres.abc:SenhaSecreta123@aws-0-sa-east-1.pooler.supabase.com:5432/postgres";\n' > "$SP/dist-pg/b.js"
  cp "$SP/dist-limpo/a.js" "$SP/dist-host/a.js"; printf 'const o="https://abcdefghij0123456789.supabase.co";\n' > "$SP/dist-host/b.js"
  cp "$SP/dist-limpo/a.js" "$SP/dist-srv/a.js"; printf 'const n="sb_secret_ABCDEFGHIJKLMNOPQRSTUVWX";\n' > "$SP/dist-srv/b.js"
  limpo() { ( export KIT_ENSAIO=1; . "$KIT_DIR/lib-kit.sh"; confere_dist_so_publico "$ENVF" "$1" ); }
  roda "$SP/limpo.txt" limpo "$SP/dist-limpo"; cut -c1-230 "$SP/limpo.txt"
  for d in dist-jwt dist-pg dist-host dist-srv; do
    if limpo "$SP/$d" > "$SP/lp.txt" 2>&1; then mascara_lista < "$SP/lp.txt"; echo "FALHOU: $d deveria ter sido recusado"; exit 1; else echo "   CONFERE ($d): $(grep -E '^PARE' "$SP/lp.txt" | cut -c1-200 | head -1)"; fi
  done
  rm -f "$BKP/site-no-ar-conferido.txt"
  retrato "$SP/r1e.tsv"; igual "$SP/r1.tsv" "$SP/r1e.tsv" "o portão do site não mexeu no banco"

  passo "7. VOLTA: (a) com loja usando o requisito, em cada uma das 4 colunas → PARE antes de tocar em QUALQUER coisa; (b) sem loja → VOLTOU (NEUTRO)"
  echo "-- (a) site simulado no NOVO: se a volta passasse da contagem, morreria na conferência do site com OUTRA mensagem; aqui ela tem de parar na contagem --"
  for col in kanban_requisitos revenda_kanban_requisitos kanban_requisitos_excecoes explosao_requisitos; do
    guarda_loja "$TC_ID"   # o original fica na tabela auxiliar do CLONE; nada dele passa pelo shell
    sqlw "UPDATE public.tenant_config SET $col = coalesce($col, '{}'::jsonb) || '{\"zz_ensaio\": [\"ajustes_prova_resolvidos\"]}'::jsonb WHERE tenant_id = '$TC_ID'"
    echo "   coluna $col com o requisito plantado:"
    if env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/vnova.json" "$KIT_DIR/volta.sh" --local-copia "$DB" --sim > "$SP/volta-pare.txt" 2>&1; then mostra_cauda 20 "$SP/volta-pare.txt"; echo "FALHOU: a volta com loja usando o requisito deveria PARAR"; exit 1; fi
    grep -E '^(Lojas que usam|LISTA loja_ajustes_prova|PARE:)' "$SP/volta-pare.txt" | mascara_lista | cut -c1-210 | head -3 | sed 's/^/     /'
    grep -q 'NADA foi feito: nem o site voltou, nem o banco mudou' "$SP/volta-pare.txt" && echo "     CONFERE: a volta disse que NADA foi feito (nem o site, nem o banco)" || { echo "FALHOU: faltou 'NADA foi feito'"; exit 1; }
    grep -Eq 'A volta fará|^── |em ensaio, versão ativa|conferindo o site' "$SP/volta-pare.txt" && { echo "FALHOU: a volta passou da contagem (chegou a planejar/mexer/conferir o site)"; exit 1; } || true
    [ ! -e "$BKP/volta-em-andamento.txt" ] && echo "     CONFERE: nenhum arquivo de volta-em-andamento criado" || { echo "FALHOU: criou volta-em-andamento.txt"; exit 1; }
    retrato "$SP/r1v.tsv"; igual "$SP/r1.tsv" "$SP/r1v.tsv" "a volta recusada ($col) não mexeu no catálogo"
    [ "$(cards_md5)" = "$CARDS0" ] || { echo "FALHOU: cards mudaram"; exit 1; }
    restaura_loja "$TC_ID"
  done
  USOS="$SP/uso-down-drop.txt"; USOS_RC=0
  grep -nE '(psql|aplica_sql|roda_down|arqs_sql)[^#]*(down_drop|confirmo_volta)|set_config[^#]*confirmo_volta|SET[[:space:]]+(LOCAL[[:space:]]+)?app\.confirmo' "$KIT_DIR"/ida.sh "$KIT_DIR"/volta.sh "$KIT_DIR"/backup.sh "$KIT_DIR"/portao-site.sh "$KIT_DIR"/passo0.sh "$KIT_DIR"/gerar-estados.sh "$KIT_DIR"/clonar-ensaio.sh > "$USOS" 2> "$SP/uso-down-drop.err" || USOS_RC=$?
  [ "$USOS_RC" = "0" ] || [ "$USOS_RC" = "1" ] || { cat "$SP/uso-down-drop.err"; echo "FALHOU: a varredura de _down_drop/override não leu os scripts (grep saiu com $USOS_RC)"; exit 1; }
  NUSO="$(grep -cvE ':[0-9]+:[[:space:]]*(#|echo)' "$USOS" || true)"
  [ "$NUSO" = "0" ] && echo "   CONFERE: nenhum script do kit EXECUTA o _down_drop nem o override app.confirmo_volta_ajustes_prova (só aparecem em comentário/aviso)" || { echo "FALHOU: algum script do kit referencia o _down_drop/override num comando ($NUSO linha(s))"; exit 1; }
  echo "-- (b) sem loja usando o requisito: a volta de verdade (site simulado = 71º) --"
  VOLTA > "$SP/volta.txt" 2>&1 || { mostra_cauda 40 "$SP/volta.txt"; echo "FALHOU: volta"; exit 1; }
  grep -E '^(A volta fará|── |<<<|OK: o site|=== VOLTA|AVISO|\(ENSAIO)' "$SP/volta.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-240
  P0 > "$SP/p0-4.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-4.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-4.txt" VOLTOU
  echo "   cnt posf no NEUTRO: $(cnt_posf) (esperado 4/0: os 4 gatilhos FICAM, as 2 funções do SLA saíram)"; [ "$(cnt_posf)" = "4/0" ] || { echo "FALHOU: cnt posf"; exit 1; }
  retrato "$SP/r2.tsv"
  if [ -s "$GER/s04.tsv" ]; then igual "$GER/s04.tsv" "$SP/r2.tsv" "o NEUTRO desta volta = o NEUTRO medido na geração dos estados"; fi
  echo "   catálogo 71º x NEUTRO: diferem só em $(diff "$SP/r0.tsv" "$SP/r2.tsv" | grep -c '^[<>]') linha(s) (esperado 5 linhas '>' = 4 gatilhos + cnt posf):"; diff "$SP/r0.tsv" "$SP/r2.tsv" | grep '^[<>]' | cut -f1 | cut -c1-110 | sed 's/^/     /'
  [ "$(diff "$SP/r0.tsv" "$SP/r2.tsv" | grep -c '^<')" = "1" ] && [ "$(diff "$SP/r0.tsv" "$SP/r2.tsv" | grep -c '^>')" = "5" ] || { echo "FALHOU: o NEUTRO deveria diferir do 71º só pelos 4 gatilhos e pela linha cnt posf"; exit 1; }
  for fn in 'public._avaliar_condicoes_kanban_core(uuid,uuid[])' 'public._corvo_mapa_permissao()'; do printf '   %s voltou ao md5 de ANTES: %s\n' "$fn" "$(md5fn "$fn")"; done
  [ "$(md5fn 'public._avaliar_condicoes_kanban_core(uuid,uuid[])')" = "bd6b4dcc35ccde8e0d3981f97f341f93" ] && [ "$(md5fn 'public._corvo_mapa_permissao()')" = "e898ff8e56a713f43c57f321d782c492" ] && echo "   CONFERE: as 2 funções redefinidas voltaram ao texto exato do 71º" || { echo "FALHOU: md5 de ANTES"; exit 1; }
  [ "$(sql1 "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('exportar_sla_etapas','_exportar_sla_etapas_core')")" = "0" ] && echo "   CONFERE: a RPC do SLA por etapa saiu (as 2 funções não existem mais)" || { echo "FALHOU: sobrou função do SLA"; exit 1; }
  diff "$SP/md5-dash0.txt" <(for fn in 'public._dashboard_leadtime_core()' 'public._dashboard_leadtime_itens_core(uuid,text,text)' 'public.dashboard_leadtime()' 'public.dashboard_leadtime_itens(uuid,text,text)' 'public._exportar_exige()' 'public.fn_audit()'; do printf '%s %s\n' "$fn" "$(md5fn "$fn")"; done) > /dev/null && echo "   CONFERE: Dashboard, _exportar_exige e fn_audit seguem com o md5 de antes" || { echo "FALHOU: Dashboard mudou na volta"; exit 1; }
  [ "$(cards_md5)" = "$CARDS0" ] && echo "   CONFERE: cards por coluna iguais aos do início ($CARDS0)" || { echo "FALHOU: cards mudaram na volta"; exit 1; }
  echo "   -- a API do ensaio, depois do NOTIFY da 999950_down, não conhece mais a RPC (404 PGRST202) --"
  espera_rpc "$ANON_DEMO" 404 'PGRST202'; rpc_http "$ANON_DEMO"

  passo "8. Ida por cima do NEUTRO SEM --re-ida → tem de PARAR (decisão do coordenador)"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v71.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  retrato "$SP/r2b.tsv"; igual "$SP/r2.tsv" "$SP/r2b.tsv" "a ida recusada não mexeu no banco"

  passo "9. RE-ida --re-ida --sim (por cima do NEUTRO; precisa de backup NOVO) → POS-IDA com retrato IDÊNTICO ao da 1ª ida"
  roda "$SP/bk2.txt" "$KIT_DIR/backup.sh" --local-copia "$DB"; grep -E '^(OK estado|Marcador)' "$SP/bk2.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-200
  IDA --re-ida > "$SP/ida2.txt" 2>&1 || { mostra_cauda 40 "$SP/ida2.txt"; echo "FALHOU: re-ida"; exit 1; }
  grep -E '^(── PASSO|   estado|=== OK|OK seguranca|OK    seguranca|OK catálogo|OK cards)' "$SP/ida2.txt" | cut -c1-200
  P0 > "$SP/p0-5.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-5.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-5.txt" POS-IDA
  retrato "$SP/r3.tsv"; igual "$SP/r1.tsv" "$SP/r3.tsv" "a re-ida deixou o catálogo idêntico ao da 1ª ida"
  [ "$(cards_md5)" = "$CARDS0" ] && echo "   CONFERE: cards por coluna iguais" || { echo "FALHOU: cards mudaram na re-ida"; exit 1; }
  ls "$BKP" | grep -c 'ida-em-andamento.txt.concluida' | sed 's/^/   ida-em-andamento.txt concluída(s): /'

  passo "10. SENTIDO no MEIO (a posição 1 é a ida interrompida OU a volta interrompida; quem diz é o arquivo de andamento)"
  echo "-- (a) 999950_down À MÃO, SEM arquivo de andamento → MEIO-IDA, sentido desconhecido = ida interrompida: a ida continua sozinha --"
  rm -f "$BKP"/ida-em-andamento.txt "$BKP"/volta-em-andamento.txt
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/rollback/20261231999950_exportar_sla_etapas_down.sql" > /dev/null
  echo "   estado: $(estado)"
  estado | grep -q 'situacao MEIO-IDA posicao 1 direcao desconhecida' && echo "   CONFERE: MEIO-IDA, posição 1, sentido desconhecido" || { echo "FALHOU: esperado MEIO-IDA/1/desconhecida"; exit 1; }
  IDA > "$SP/ida3.txt" 2>&1 || { mostra_cauda 30 "$SP/ida3.txt"; echo "FALHOU: ida retomada"; exit 1; }
  grep -E '^(── PASSO|   estado|=== OK)' "$SP/ida3.txt" | cut -c1-200
  P0 > "$SP/p0-6.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-6.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-6.txt" POS-IDA
  retrato "$SP/r3a.tsv"; igual "$SP/r1.tsv" "$SP/r3a.tsv" "a ida retomada no meio deixou o catálogo idêntico ao da 1ª ida"
  echo "-- (b) 999950_down À MÃO + arquivo de andamento da VOLTA → sentido volta: a ida RECUSA; a volta termina --"
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/rollback/20261231999950_exportar_sla_etapas_down.sql" > /dev/null
  printf 'modo ensaio\nalvo 127.0.0.1:54422/%s\nplano 999940\niniciada x\n' "$DB" > "$BKP/volta-em-andamento.txt"
  echo "   estado: $(estado)"
  estado | grep -q 'situacao MEIO-IDA posicao 1 direcao volta' && echo "   CONFERE: sentido volta" || { echo "FALHOU: esperado direcao volta"; exit 1; }
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v71.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  VOLTA > "$SP/volta2.txt" 2>&1 || { mostra_cauda 30 "$SP/volta2.txt"; echo "FALHOU: volta do meio"; exit 1; }
  grep -E '^(A volta fará|── |=== VOLTA)' "$SP/volta2.txt" | cut -c1-200
  P0 > "$SP/p0-7.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-7.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-7.txt" VOLTOU
  retrato "$SP/r2c.tsv"; igual "$SP/r2.tsv" "$SP/r2c.tsv" "a volta feita em duas etapas chegou ao mesmo NEUTRO"
  echo "-- (c) RE-ida interrompida no meio (999940 aplicada à mão + arquivo de andamento da ida) → sentido ida; a ida continua SEM --re-ida --"
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999940_kanban_ajustes_prova_resolvidos.sql" > /dev/null
  printf 'modo ensaio\nalvo 127.0.0.1:54422/%s\nsentido ida (re-ida por cima do NEUTRO)\niniciada x\n' "$DB" > "$BKP/ida-em-andamento.txt"
  echo "   estado: $(estado)"
  estado | grep -q 'situacao MEIO-IDA posicao 1 direcao ida' && echo "   CONFERE: MEIO-IDA, posição 1, sentido ida" || { echo "FALHOU: esperado MEIO-IDA/1/ida"; exit 1; }
  IDA > "$SP/ida4.txt" 2>&1 || { mostra_cauda 30 "$SP/ida4.txt"; echo "FALHOU: ida retomada (c)"; exit 1; }
  grep -E '^(── PASSO|   estado|=== OK)' "$SP/ida4.txt" | cut -c1-200
  P0 > "$SP/p0-8.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-8.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-8.txt" POS-IDA
  retrato "$SP/r3c.tsv"; igual "$SP/r1.tsv" "$SP/r3c.tsv" "a re-ida retomada deixou o catálogo idêntico ao da 1ª ida"

  passo "11. Volta de novo → VOLTOU idêntico ao da 1ª volta → backup novo → ida de novo (--re-ida) → POS-IDA idêntico ao da 1ª ida"
  VOLTA > "$SP/volta3.txt" 2>&1 || { mostra_cauda 30 "$SP/volta3.txt"; echo "FALHOU: volta"; exit 1; }; grep -E '^=== VOLTA' "$SP/volta3.txt"
  P0 > "$SP/p0-9.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-9.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-9.txt" VOLTOU
  retrato "$SP/r2d.tsv"; igual "$SP/r2.tsv" "$SP/r2d.tsv" "a 3ª volta chegou ao mesmo NEUTRO das anteriores"
  roda "$SP/bk3.txt" "$KIT_DIR/backup.sh" --local-copia "$DB"; grep -E '^(OK estado|Marcador)' "$SP/bk3.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-200
  IDA --re-ida > "$SP/ida5.txt" 2>&1 || { mostra_cauda 40 "$SP/ida5.txt"; echo "FALHOU: ida final"; exit 1; }
  grep -E '^(=== OK|OK seguranca|OK    seguranca|OK catálogo|OK cards)' "$SP/ida5.txt" | cut -c1-200
  P0 > "$SP/p0-10.txt" 2>&1 || { mostra_cauda 20 "$SP/p0-10.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-10.txt" POS-IDA
  retrato "$SP/r5.tsv"; igual "$SP/r1.tsv" "$SP/r5.tsv" "a ida final deixou o catálogo idêntico ao da 1ª ida"
  [ "$(cards_md5)" = "$CARDS0" ] && echo "   CONFERE: cards por coluna iguais aos do início, depois de ida, volta, ida, volta, ida" || { echo "FALHOU: cards mudaram"; exit 1; }
  espera_rpc "$JWT_PODE" 200 '{'; echo "   CONFERE: no POS-IDA final a API devolve HTTP 200 ao usuário que exporta (a RPC voltou ao cache)"
  rpc_http "$ANON_DEMO"

  echo; echo "════════ ENSAIO DO BANCO: TUDO CONFERE (o banco $DB ficou em POS-IDA; apague-o com ./clonar-ensaio.sh $DB --apagar; a base postgres só teve pg_dump/leitura) ════════"
} 2>&1 | tee "$SAIDA_TMP"
RC_ENSAIO="${PIPESTATUS[0]}"
set -e
# GUARDA ANTI-VAZAMENTO do ENSAIO-SAIDA.txt (é VERSIONADO), FALHA FECHADA: a saída está em $SP e só vai para o kit se a varredura PASSAR (nome de loja, UUID fora dos 2 Version IDs do cabeçalho, JWT,
# URL de banco com senha, chave nova do Supabase). Consulta dos nomes falhou, Python deu erro, varredura achou algo ou o ensaio falhou = NADA entra no kit (a saída vai para $TMPDIR, fora do repositório).
SAIDA_FORA="${TMPDIR:-/tmp}/ensaio-saida-NAO-ENTROU-$DB.txt"
NOMES_LOJAS="$SP/nomes-lojas.txt"
if ! sql1 "SELECT nome FROM public.tenants WHERE nome IS NOT NULL" > "$NOMES_LOJAS"; then
  cp -f "$SAIDA_TMP" "$SAIDA_FORA"; echo "FALHOU: a guarda anti-vazamento não leu os nomes das lojas; a saída NÃO entrou no kit (copia em $SAIDA_FORA)." >&2; exit 1
fi
if ! python3 -I - "$SAIDA_TMP" "$NOMES_LOJAS" "$V71" "$VNOVA" <<'PY'
import re, sys
txt = open(sys.argv[1], encoding='utf-8', errors='replace').read()
nomes = [n.strip() for n in open(sys.argv[2], encoding='utf-8', errors='replace').read().split('\n') if len(n.strip()) >= 4]
ok = {x.lower() for x in sys.argv[3:]}
achados = set()
for m in re.finditer(r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', txt):
    if m.group(0).lower() not in ok: achados.add('uuid fora da lista permitida')
if re.search(r'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*', txt): achados.add('JWT')
if re.search(r'postgres(ql)?://[^\s"\']+:[^\s"\']+@', txt): achados.add('URL de banco com senha')
if re.search(r'sb_(secret|publishable)_[A-Za-z0-9_-]{8,}', txt): achados.add('chave nova do Supabase')
for n in nomes:
    if n.lower() in txt.lower(): achados.add('nome de loja (%d caracteres)' % len(n))
if achados:
    print('VAZAMENTO no ENSAIO-SAIDA.txt: ' + '; '.join(sorted(achados)))
    sys.exit(1)
print('OK: o ENSAIO-SAIDA.txt não traz nome de loja, UUID de loja/usuário, JWT, URL de banco com senha nem chave nova (guarda anti-vazamento).')
PY
then
  cp -f "$SAIDA_TMP" "$SAIDA_FORA"
  echo "FALHOU: a guarda anti-vazamento reprovou (ou falhou); a saída NÃO entrou no kit (copia em $SAIDA_FORA): corrija a impressão e rode de novo." >&2
  exit 1
fi
if [ "$RC_ENSAIO" != "0" ]; then
  cp -f "$SAIDA_TMP" "$SAIDA_FORA"
  echo "FALHOU: o ensaio terminou com código $RC_ENSAIO; a saída NÃO entrou no kit (copia em $SAIDA_FORA)." >&2
  exit "$RC_ENSAIO"
fi
mv -f "$SAIDA_TMP" "$SAIDA"
echo "OK: ENSAIO-SAIDA.txt gravado no kit depois da varredura anti-vazamento."
exit "$RC_ENSAIO"
