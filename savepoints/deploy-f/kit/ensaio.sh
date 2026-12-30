#!/usr/bin/env bash
# DEPLOY F (71º) — ENSAIO (rodado de verdade na cópia local; a saída fica em ENSAIO-SAIDA.txt).
# SÓ na cópia local (127.0.0.1:54422), SÓ em banco ensaio<algo>. NUNCA produção, nunca o banco `postgres` (é a prévia 5190), nunca ~/.sistrama/.
# Sequência (selagem COM a 999930):
#   1 passo0 → PRE-IDA, 9 md5 de ANTES, base70 inteiro, 0/0/0/0/0/0 e 0/0 · 1b controles negativos (função alterada, chamada alterada, estado parcial, tabela sem RLS)
#   1c anti-forja do portão (nome de loja com quebra de linha + RESULTADO; 7 linhas forjadas no shell)
#   2 backup completo · 3a ida com o site ≠ 70º → PARE, retrato IDÊNTICO · 3 ida → POS-IDA (tempo medido) · 4 conferências (4/6/9/4/1/1 e 9/4; segurança pós-ida)
#   4b controles negativos em POS-IDA (anon, authenticated, RLS, estado parcial)
#   5 prova do embed (forma, contra o REST local) · 6 portão do site em modo ensaio (cópia limpa, build, varredura de segredo no dist; lista branca com vazamento PLANTADO)
#   7 volta (NEUTRO) · 8 ida sem --re-ida recusada · 9 RE-ida por cima do NEUTRO = retrato da 1ª ida · 9b freio 994000_down → 994000 → 998600 → 999500 → 999600 COM a frente viva
#   10 sentido nas posições 5..7 (desconhecido / volta / re-ida no meio) · 11 volta + faxina só de ensaio (_down_drop LIFO: 4/9 → 0/0) → catálogo IGUAL ao do passo 1
#   12 ida de novo → POS-IDA idêntico ao da 1ª ida.
# Antes: o banco ensaio<algo> tem de estar no 70º puro (PRE-IDA: ./gerar-estados.sh --local-copia <db> --preparar) e o pins.txt gerado (./repin.sh).
# Uso: ./ensaio.sh <banco_ensaio>
set -euo pipefail
umask 077
KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(git -C "$KIT_DIR" rev-parse --show-toplevel)"
DB="${1:-}"
[ -n "$DB" ] || { echo "uso: ./ensaio.sh <banco_ensaio>" >&2; exit 2; }
LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$DB" || { echo "PARE: o banco de ensaio tem de se chamar ensaio<algo> (recebi '$DB')." >&2; exit 2; }
[ "$DB" != "ensaiodeploye" ] || { echo "PARE: ensaiodeploye é o banco de ensaio do 70º: não use." >&2; exit 2; }
URL="postgresql://postgres:postgres@127.0.0.1:54422/$DB"
SAIDA="$KIT_DIR/ENSAIO-SAIDA.txt"
SP="$(mktemp -d "${TMPDIR:-/tmp}/ensaio-deploy-f.XXXXXX")"
BKP="${TMPDIR:-/tmp}/backup-deploy-f-local-$DB"
BUILD="${TMPDIR:-/tmp}/build-deploy-f-local-$DB"
GER="${TMPDIR:-/tmp}/gerar-estados-$DB"
trap 'rm -rf "$SP"' EXIT
V70="1996f72a-c874-42cc-8ea2-593a6df6767d"
VNOVA="22222222-3333-4444-5555-666666666666"
printf '{"versions":[{"version_id":"%s","percentage":100}]}\n' "$V70" > "$SP/v70.json"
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
espera_pare_motivo() { local pad="$1"; shift; if "$@" > "$SP/pare.txt" 2>&1; then tail -20 "$SP/pare.txt"; echo "FALHOU: deveria ter PARADO"; exit 1; elif grep -Eq "$pad" "$SP/pare.txt"; then grep -E "$pad" "$SP/pare.txt" | cut -c1-260 | head -2; echo "   [o PARE é o esperado, pelo motivo certo]"; else tail -12 "$SP/pare.txt" | cut -c1-240; echo "FALHOU: parou, mas por OUTRO motivo (esperado: $pad)"; exit 1; fi; }
espera_pare() { if "$@" > "$SP/pare.txt" 2>&1; then cat "$SP/pare.txt" | tail -20; echo "FALHOU: deveria ter PARADO"; exit 1; else grep -E '^PARE|PARE:|^  PARE' "$SP/pare.txt" | cut -c1-260 | head -4; echo "   [o PARE é o esperado]"; fi; }
# roda um comando do kit gravando a saída num arquivo; se ele falhar, o ensaio PARA aqui (um `| grep | cut` não pode engolir o código de saída, pois o grupo roda com pipefail desligado)
roda() { local arq="$1" rc=0; shift; "$@" > "$arq" 2>&1 || rc=$?; if [ "$rc" != 0 ]; then tail -30 "$arq" | cut -c1-240; echo "FALHOU: $(basename "$1") saiu com código $rc"; exit 1; fi; }
passa() { if "$@" > "$SP/passa.txt" 2>&1; then echo "   [passou, como esperado]"; else tail -20 "$SP/passa.txt"; echo "FALHOU: deveria ter passado"; exit 1; fi; }
P0() { "$KIT_DIR/passo0.sh" --local-copia "$DB" "$@"; }
IDA() { env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim "$@"; }
VOLTA() { env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" "$KIT_DIR/volta.sh" --local-copia "$DB" --sim "$@"; }
md5fn() { sql1 "SELECT md5(pg_get_functiondef('$1'::regprocedure))"; }
mexe_fn() { sqlw "ALTER FUNCTION $1 COST 101"; }          # muda o texto (md5) sem mudar o comportamento; desfaz com COST 100
desmexe_fn() { sqlw "ALTER FUNCTION $1 COST 100"; }
cnts() { sql1 "SELECT 'frente_cq_pcp=' || (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname LIKE 'producao\_cq\_pcp%') || '/' || (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('_producao_cq_pcp_unico','_salvar_cq_pcp_core','salvar_cq_pcp','_reabrir_cq_pcp_core','reabrir_cq_pcp','fn_rebaixa_cq_pcp')) || ' exp_trava=' || (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('_exp_recebimento_confirmado_origem','_exp_recebimento_confirmado','_exp_trava_exigir','_exp_pre_finalizado','_exp_explosao_retrato','fn_exp_trava_servico','fn_exp_trava_origem','fn_exp_trava_devolucao','fn_exp_trava_modelo_etiquetas')) || '/' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\_zz\_exp\_trava\_%')"; }
estado() { P0 --volta 2>&1 | grep -E '^RESULTADO (situacao|posicao|direcao) ' | tr '\n' ' ' | sed 's/RESULTADO //g'; echo; }

# O ensaio vale para o HEAD que o cabeçalho mostra: recusa rodar com o kit ou as fontes alterados e não commitados (a única exceção é o próprio ENSAIO-SAIDA.txt).
SUJO="$(git -C "$ROOT_DIR" status --porcelain -- savepoints/deploy-f/kit supabase src tests docs/regras | grep -v 'savepoints/deploy-f/kit/ENSAIO-SAIDA.txt' || true)"
[ -z "$SUJO" ] || { echo "PARE: há alterações NÃO commitadas no kit ou nas fontes; commite antes de ensaiar (o cabeçalho do ENSAIO-SAIDA.txt tem de mostrar o HEAD que foi ensaiado):" >&2; printf '%s\n' "$SUJO" | head -10 >&2; exit 2; }
{
  set +o pipefail   # os greps de relatório abaixo podem não achar nada; o status do ensaio vem das conferências (exit 1) e do PIPESTATUS do grupo
  echo "ENSAIO do Deploy F (71º) — $(date '+%Y-%m-%d %H:%M:%S') — banco $DB (cópia local, NÃO é produção)"
  echo "git: HEAD $(git -C "$KIT_DIR" rev-parse --short=8 HEAD) em $(git -C "$KIT_DIR" rev-parse --abbrev-ref HEAD) — kit e fontes SEM alterações não commitadas; commits depois deste HEAD só podem mexer neste arquivo e no relatório (git diff --stat <este HEAD>..HEAD); pins: $("$KIT_DIR/repin.sh" --check 2>&1 | tail -1)"
  echo "postgres (prévia 5190): só leitura aqui; este ensaio só escreve em $DB."

  passo "1. Passo 0 completo (esperado: PRE-IDA; 9 md5 de ANTES; base70 inteiro; contagens 0/0/0/0/0/0 e 0/0; exp_trava_passo0 mostrada)"
  P0 > "$SP/p0-1.txt" 2>&1 || { tail -30 "$SP/p0-1.txt"; echo FALHOU; exit 1; }
  grep -E '^(OK git|RESULTADO (objetos_do_deploy|cadeia_casa|base70_|md5_redef_|situacao|posicao|seg_)|OK    |INFO  |  OK |  AVISO|VEREDITO| \(TOTAL\))' "$SP/p0-1.txt" | cut -c1-230
  sit "$SP/p0-1.txt" PRE-IDA
  echo "-- contagem informativa da trava (exp_trava_passo0), como o Passo 0 a mostra --"; awk '/^== exp_trava_passo0/{p=1;next} /^$/{p=0} p' "$SP/p0-1.txt" | cut -c1-200 | head -14
  grep -q '^RESULTADO base70_falhas 0$' "$SP/p0-1.txt" && echo "   CONFERE: o 70º inteiro (base70) sem nenhuma falha" || { echo "FALHOU: o 70º inteiro (base70) sem nenhuma falha"; exit 1; }
  [ "$(grep -c '^RESULTADO md5_redef_[0-9] ANTES ' "$SP/p0-1.txt")" = "9" ] && echo "   CONFERE: as 9 funções que o F redefine estão no md5 de ANTES (a 1ª, _explosao_check_rev, também: medida independente)" || { echo "FALHOU: as 9 funções que o F redefine estão no md5 de ANTES (a 1ª, _explosao_check_rev, também: medida independente)"; exit 1; }
  grep -q '(TOTAL)' "$SP/p0-1.txt" && echo "   CONFERE: a contagem informativa da trava (exp_trava_passo0) foi mostrada" || { echo "FALHOU: a contagem informativa da trava (exp_trava_passo0) foi mostrada"; exit 1; }
  echo "   contagens: $(cnts)"
  retrato "$SP/r0.tsv"

  passo "1b. Controles NEGATIVOS no 70º puro (cada um desfeito; o catálogo tem de voltar idêntico)"
  echo "-- user_can_view alterada (PARE: texto único) --"
  mexe_fn 'public.user_can_view(text)'; espera_pare P0; desmexe_fn 'public.user_can_view(text)'
  echo "-- salvar_cq (uma das 9 que o F redefine) com md5 desconhecido --"
  mexe_fn 'public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'; espera_pare P0; desmexe_fn 'public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'
  echo "-- _desmarcar_cq_core alterada: PARE até alguém LER (md5 lido no ambiente) --"
  mexe_fn 'public._desmarcar_cq_core(uuid)'; MD5L="$(md5fn 'public._desmarcar_cq_core(uuid)')"
  espera_pare P0
  echo "   (com KIT_LI_DESMARCAR_CQ_CORE_MD5 de OUTRO valor: PARE)"
  espera_pare env KIT_LI_DESMARCAR_CQ_CORE_MD5=00000000000000000000000000000000 "$KIT_DIR/passo0.sh" --local-copia "$DB"
  echo "   (com o md5 vivo no ambiente, como quem LEU o texto: passa, com AVISO)"
  passa env KIT_LI_DESMARCAR_CQ_CORE_MD5="$MD5L" "$KIT_DIR/passo0.sh" --local-copia "$DB"; grep -E 'AVISO: _desmarcar_cq_core|ACEITO' "$SP/passa.txt" | cut -c1-200 | head -2
  desmexe_fn 'public._desmarcar_cq_core(uuid)'
  echo "-- as 6 funções 'não chamadas, mas cujas escritas disparam os gatilhos da 999920' alteradas, uma de cada vez: PARE pelo motivo certo (ruling kit-I1) --"
  for fn in 'public.desmarcar_cq(uuid)' 'public.desmarcar_cq_pos(uuid)' 'public._voltar_cq_para_servico_core(uuid)' 'public.voltar_cq_para_servico(uuid)' 'public.excluir_cad(uuid)' 'public.salvar_terceirizados(uuid,jsonb,text,jsonb)'; do
    nm="${fn#public.}"; nm="${nm%%(*}"
    echo "   $nm:"; mexe_fn "$fn"; espera_pare_motivo "função que o F chama \\($nm\\) está OUTRO" P0; desmexe_fn "$fn"
  done
  echo "-- função de AVISO (voltar_modelo_desenvolvimento) alterada: só avisa, segue --"
  mexe_fn 'public.voltar_modelo_desenvolvimento(uuid)'; passa P0; grep -E 'AVISO: função voltar_modelo_desenvolvimento' "$SP/passa.txt" | cut -c1-200 | head -1; desmexe_fn 'public.voltar_modelo_desenvolvimento(uuid)'
  grep -q 'AVISO: função voltar_modelo_desenvolvimento' "$SP/passa.txt" && echo "   CONFERE: AVISO (não PARE) para função de nível AVISO" || { echo "FALHOU: faltou o AVISO de voltar_modelo_desenvolvimento"; exit 1; }
  echo "-- tabela de public SEM RLS antes da ida (PARE antes de gravar) --"
  sqlw "CREATE TABLE public.ensaio_sem_rls (id int)"; espera_pare P0; sqlw "DROP TABLE public.ensaio_sem_rls"
  retrato "$SP/r0c.tsv"; igual "$SP/r0.tsv" "$SP/r0c.tsv" "os controles negativos foram desfeitos"
  P0 > "$SP/p0-1b.txt" 2>&1 || { tail -20 "$SP/p0-1b.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-1b.txt" PRE-IDA

  passo "1c. ANTI-FORJA do portão: texto livre da loja com quebra de linha + \"RESULTADO situacao POS-IDA\" (o nome da loja, o REF e o grupo vão para a lista LISTA do Passo 0)"
  # (A) DADO REAL: uma loja com o nome forjado e 1 produto cujo grupo difere do da categoria (entra na lista LISTA do Acessório). O SQL limpa o texto; o portão não pode ser enganado.
  ACE="$(sql1 "SELECT id FROM public.grupos_produto WHERE public._grupo_eh_acessorio(id) ORDER BY id LIMIT 1")"
  ALVO1="$(sql1 "SELECT p.id || '|' || p.tenant_id || '|' || coalesce(p.grupo_id::text, '') || '|' || t.nome FROM public.produtos_acabados p JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id JOIN public.categorias_produto c ON c.id = m.categoria_principal_id JOIN public.tenants t ON t.id = p.tenant_id WHERE NOT public._grupo_eh_acessorio(c.grupo_id) AND p.grupo_id IS NOT NULL ORDER BY (t.nome = 'Ave Rara') DESC, p.id LIMIT 1")"
  [ -n "$ACE" ] && [ -n "$ALVO1" ] || { echo "FALHOU: não achei dado para a forja (grupo acessório / produto PA)"; exit 1; }
  F_PID="${ALVO1%%|*}"; _r="${ALVO1#*|}"; F_TID="${_r%%|*}"; _r="${_r#*|}"; F_GRUPO="${_r%%|*}"; F_NOME="${_r#*|}"
  F_ESQ="$(printf '%s' "$F_NOME" | sed "s/'/''/g")"
  sqlw "UPDATE public.tenants SET nome = E'Loja Forja\\nRESULTADO situacao POS-IDA | x\\nRESULTADO base70_falhas 0\\nRESULTADO m999900 DEPOIS' WHERE id = '$F_TID'"
  sqlw "UPDATE public.produtos_acabados SET grupo_id = '$ACE' WHERE id = '$F_PID'"
  P0 > "$SP/p0-forja.txt" 2>&1 || { tail -20 "$SP/p0-forja.txt"; echo "FALHOU: o Passo 0 com a loja de nome forjado deveria passar (a lista foi limpa)"; exit 1; }
  grep -E '^LISTA acessorio_difere' "$SP/p0-forja.txt" | cut -c1-170 | head -1
  [ "$(grep -c '^RESULTADO situacao ' "$SP/p0-forja.txt")" = "1" ] && grep -q '^RESULTADO situacao PRE-IDA$' "$SP/p0-forja.txt" || { echo "FALHOU: o nome forjado criou/alterou a linha RESULTADO situacao"; exit 1; }
  grep -q 'loja=Loja Forja RESULTADO situacao POS-IDA | x RESULTADO base70_falhas 0 RESULTADO m999900 DEPOIS' "$SP/p0-forja.txt" && echo "   CONFERE: o nome forjado saiu em UMA linha (sem linha de controle nova)" || { echo "FALHOU: o nome da loja não saiu numa linha só (limpador do SQL)"; exit 1; }
  sit "$SP/p0-forja.txt" PRE-IDA
  [ "$(grep -c '^RESULTADO base70_falhas ' "$SP/p0-forja.txt")" = "1" ] && [ "$(grep -c '^RESULTADO m999900 ' "$SP/p0-forja.txt")" = "1" ] && grep -q '^RESULTADO m999900 ANTES$' "$SP/p0-forja.txt" || { echo "FALHOU: linha de controle forjada na saída do Passo 0"; exit 1; }
  echo "   (linhas do Passo 0 que citam a loja forjada: $(grep -c 'Forja' "$SP/p0-forja.txt") — todas recuadas ou dentro da LISTA, nenhuma começando em RESULTADO)"
  echo "   (linhas que citam a loja forjada na coluna 0 — só a LISTA pode aparecer:)"; grep '^[^ ].*Forja' "$SP/p0-forja.txt" | cut -c1-34 | sort -u | head -3
  [ "$(grep '^[^ ].*Forja' "$SP/p0-forja.txt" | grep -vc '^LISTA ')" = "0" ] && echo "   CONFERE: fora da LISTA nenhuma linha da coluna 0 cita a loja forjada" || { echo "FALHOU: linha da coluna 0 (fora da LISTA) cita a loja forjada"; exit 1; }
  echo "   (a contagem da trava mostrada nesta rodada, com a loja forjada, recuada:)"; awk '/^== exp_trava_passo0/{p=1;next} /^$/{p=0} p' "$SP/p0-forja.txt" | cut -c1-200 | head -12
  sqlw "UPDATE public.tenants SET nome = '$F_ESQ' WHERE id = '$F_TID'"
  sqlw "UPDATE public.produtos_acabados SET grupo_id = '$F_GRUPO' WHERE id = '$F_PID'"
  # (B) CAMADA DO SHELL, sem confiar no SQL: um `psql` de mentira acrescenta uma linha forjada à saída do passo0.sql (como se o limpador do SQL tivesse falhado). Cada uma tem de dar PARE.
  mkdir -p "$SP/shim"; REAL_PSQL="$(command -v psql)"
  printf '%s\n' '#!/usr/bin/env bash' "out=\"\$(\"$REAL_PSQL\" \"\$@\" 2>&1)\"; rc=\$?" 'printf "%s\n" "$out"' 'case " $* " in *passo0.sql*) [ -z "${FORJA:-}" ] || printf "%b\n" "$FORJA";; esac' 'exit $rc' > "$SP/shim/psql"; chmod +x "$SP/shim/psql"
  echo "   (sem forja o psql de mentira é transparente: o Passo 0 passa)"
  passa env PATH="$SP/shim:$PATH" "$KIT_DIR/passo0.sh" --local-copia "$DB"
  for par in 'RESULTADO situacao POS-IDA|traz a\(s\) chave\(s\) situacao' 'RESULTADO posicao 4|traz a\(s\) chave\(s\) posicao' 'RESULTADO direcao ida|traz a\(s\) chave\(s\) direcao' \
             'RESULTADO m999900 DEPOIS|traz a\(s\) chave\(s\) m999900' 'RESULTADO lojas 1|repete a\(s\) chave\(s\) RESULTADO: lojas' \
             'RESULTADO base70_falhas 0|repete a\(s\) chave\(s\) RESULTADO: base70_falhas' 'RESULTADO chamada_zzz OK PARE x|sem EXATAMENTE 24 linhas'; do
    forja="${par%%|*}"; motivo="${par#*|}"
    echo "   forja: $forja"
    espera_pare_motivo "$motivo" env PATH="$SP/shim:$PATH" FORJA="$forja" "$KIT_DIR/passo0.sh" --local-copia "$DB"
  done
  echo "   (o leitor resultado() do lib-kit.sh só aceita RESULTADO na COLUNA 0: linha recuada não vale)"
  LV="$( ( export KIT_ENSAIO=1; . "$KIT_DIR/lib-kit.sh" > /dev/null 2>&1; printf 'LEU=[%s]\n' "$(resultado "$(printf '    RESULTADO situacao FORJADA\nRESULTADO situacao REAL')" situacao)" ) | grep '^LEU=' | sed 's/^LEU=\[//; s/\]$//' )"
  [ "$LV" = "REAL" ] && echo "   CONFERE: resultado() ignorou a linha recuada e leu a da coluna 0 (REAL)" || { echo "FALHOU: resultado() leu '$LV'"; exit 1; }
  LV2="$( ( export KIT_ENSAIO=1; . "$KIT_DIR/lib-kit.sh" > /dev/null 2>&1; printf 'LEU=[%s]\n' "$(resultado "$(printf '    RESULTADO situacao FORJADA')" situacao)" ) | grep '^LEU=' | sed 's/^LEU=\[//; s/\]$//' )"
  [ -z "$LV2" ] && echo "   CONFERE: só linha recuada => resultado() não devolve nada" || { echo "FALHOU: resultado() leu '$LV2' de uma linha recuada"; exit 1; }
  sql1 "SELECT nome FROM public.tenants WHERE id = '$F_TID'" | grep -qxF "$F_NOME" || { echo "FALHOU: não restaurei o nome da loja"; exit 1; }
  retrato "$SP/r0d.tsv"; igual "$SP/r0.tsv" "$SP/r0d.tsv" "o teste anti-forja foi desfeito"

  passo "2. Backup completo (pg_dump no container; grava a lista de funções do anon)"
  roda "$SP/bk1.txt" "$KIT_DIR/backup.sh" --local-copia "$DB"; grep -v '^##' "$SP/bk1.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-220
  BKP_ATUAL="$(ls -1d "$BKP"/2* | tail -1)"
  echo "   anon-exec-antes.txt: $(grep -c . "$BKP_ATUAL/anon-exec-antes.txt") função(ões); estado.txt: $(tr '\n' ' ' < "$BKP_ATUAL/estado.txt" | cut -c1-200)"

  passo "3a. Ida com o site no ar em OUTRA versão (≠ 70º) → tem de PARAR antes de gravar; retrato idêntico"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/vnova.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  retrato "$SP/r0b.tsv"; igual "$SP/r0.tsv" "$SP/r0b.tsv" "a ida recusada não mexeu no banco"

  passo "3. Ida --sim (site simulado = 70º) → POS-IDA"
  T0=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
  IDA > "$SP/ida1.txt" 2>&1 || { tail -40 "$SP/ida1.txt"; echo "FALHOU: ida"; exit 1; }
  T1=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
  grep -E '^(── PASSO|<<<|   estado|   Trava|=== OK|Tempo total|AVISO|OK    seguranca|OK seguranca|VEREDITO ok|CONTAGEM DA TRAVA| \(TOTAL\))' "$SP/ida1.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-250
  echo "   TEMPO DA IDA INTEIRA (4 migrations + 4 releituras do Passo 0 + conferência final, sem disputa): $(awk -v a="$T0" -v b="$T1" 'BEGIN{printf "%.1f", b-a}') s"
  echo "   Soma só das migrations: $(grep -E '^<<< 2026' "$SP/ida1.txt" | sed -E 's/.*levou ([0-9.]+) s.*/\1/' | awk '{s+=$1} END{printf "%.2f", s}') s"
  grep -q 'Digite SIM\|confirmando automaticamente' "$SP/ida1.txt" && echo "   (confirmação 'SIM' passou pelo --sim, só em ensaio)"
  grep -q 'RECARREGAR\|recarregar a página' "$SP/ida1.txt" && echo "   CONFERE: a ida avisa que é preciso RECARREGAR a página depois do site" || { echo "FALHOU: a ida avisa que é preciso RECARREGAR a página depois do site"; exit 1; }

  passo "4. Conferências depois da ida (POS-IDA; contagens 4/6/9/4/1/1 e 9/4; segurança pós-ida; 9 md5 de DEPOIS)"
  P0 > "$SP/p0-2.txt" 2>&1 || { tail -30 "$SP/p0-2.txt"; echo FALHOU; exit 1; }
  grep -E '^(OK seguranca|RESULTADO (md5_redef_|seg_|situacao|posicao))' "$SP/p0-2.txt" | cut -c1-230
  sit "$SP/p0-2.txt" POS-IDA
  [ "$(grep -c '^RESULTADO md5_redef_[0-9] DEPOIS ' "$SP/p0-2.txt")" = "9" ] && echo "   CONFERE: as 9 funções estão no md5 de DEPOIS" || { echo "FALHOU: as 9 funções estão no md5 de DEPOIS"; exit 1; }
  echo "   contagens: $(cnts)"
  [ "$(cnts)" = "frente_cq_pcp=4/6 exp_trava=9/4" ] || { echo "FALHOU: contagens"; exit 1; }
  echo "   authenticated em producao_cq_pcp (INSERT/UPDATE/DELETE/TRUNCATE): $(sql1 "SELECT has_table_privilege('authenticated','public.producao_cq_pcp','INSERT')::text || ' ' || has_table_privilege('authenticated','public.producao_cq_pcp','UPDATE')::text || ' ' || has_table_privilege('authenticated','public.producao_cq_pcp','DELETE')::text || ' ' || has_table_privilege('authenticated','public.producao_cq_pcp','TRUNCATE')::text")"
  retrato "$SP/r1.tsv"

  passo "4b. Controles NEGATIVOS em POS-IDA (segurança pós-ida e estado parcial; cada um desfeito)"
  echo "-- função do F executável por anon --"
  sqlw "GRANT EXECUTE ON FUNCTION public.fn_exp_trava_origem() TO anon"; espera_pare P0; sqlw "REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_origem() FROM anon"
  echo "-- função QUALQUER (fora do F) ganhando EXECUTE para anon: a lista de anon mudou --"
  ANTES_ANON="$(sql1 "SELECT count(*) FROM pg_proc WHERE proname='_audit_acao' AND pronamespace='public'::regnamespace AND has_function_privilege('anon', oid, 'EXECUTE')")"
  echo "   (_audit_acao executável por anon antes do teste: $ANTES_ANON; esperado 0)"
  sqlw "GRANT EXECUTE ON FUNCTION public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) TO anon"; espera_pare P0
  grep -E 'SEGURANCA POS-IDA|MUDOU' "$SP/pare.txt" | cut -c1-200 | head -2
  sqlw "REVOKE EXECUTE ON FUNCTION public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) FROM anon"
  echo "-- authenticated com INSERT em producao_cq_pcp (a tabela é só de leitura direta) --"
  sqlw "GRANT INSERT ON public.producao_cq_pcp TO authenticated"; espera_pare P0; sqlw "REVOKE INSERT ON public.producao_cq_pcp FROM authenticated"
  echo "-- tabela de public sem RLS depois da ida --"
  sqlw "CREATE TABLE public.ensaio_sem_rls (id int)"; espera_pare P0; grep -E 'SEM RLS|sem RLS' "$SP/pare.txt" | cut -c1-200 | head -1; sqlw "DROP TABLE public.ensaio_sem_rls"
  echo "-- estado PARCIAL: só o 999920_down aplicado (as outras 3 no DEPOIS) → INESPERADO --"
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/rollback/20261231999920_cq_pcp_rebaixa_expedicao_down.sql" > /dev/null
  espera_pare P0; grep -E 'INESPERADO' "$SP/pare.txt" | cut -c1-200 | head -1
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999920_cq_pcp_rebaixa_expedicao.sql" > /dev/null
  retrato "$SP/r1c.tsv"; igual "$SP/r1.tsv" "$SP/r1c.tsv" "controles desfeitos e 999920 reaplicada: catálogo igual ao da 1ª ida"
  P0 > "$SP/p0-2b.txt" 2>&1 || { tail -20 "$SP/p0-2b.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-2b.txt" POS-IDA

  passo "5. Prova do embed producao_cq_pcp(...) (FORMA, contra o REST local; só a produção prova a produção)"
  (
    export KIT_ENSAIO=1 KIT_ENSAIO_SEM_ESPERA=1
    # shellcheck disable=SC1091
    . "$KIT_DIR/lib-kit.sh"; MODO_ENSAIO=1
    echo "-- positivo: a relação existe no cache (o REST local lê a base 'postgres', onde a frente está viva) --"
    prova_embed_http "http://127.0.0.1:54321" "$ANON_DEMO" && echo "   CONFERE: prova positiva (retorno 0)" || { echo "FALHOU: prova positiva (retorno 0)"; exit 1; }
    echo "-- negativo: relação inexistente = PGRST200 = NÃO recarregou → PARE (5 tentativas, sem espera em ensaio) --"
    prova_embed_http "http://127.0.0.1:54321" "$ANON_DEMO" "id,relacao_que_nao_existe_xyz(id)" 2>&1 | tail -2 | cut -c1-230 || true
    prova_embed_http "http://127.0.0.1:54321" "$ANON_DEMO" "id,relacao_que_nao_existe_xyz(id)" > /dev/null 2>&1 && { echo "FALHOU: a prova negativa deveria dar PARE"; exit 1; } || echo "   CONFERE: prova negativa (retorno ≠ 0)"
    echo "-- chave inválida: resposta que não prova nada → PARE --"
    prova_embed_http "http://127.0.0.1:54321" "chave.invalida.xyz" > /dev/null 2>&1 && { echo "FALHOU: chave inválida deveria dar PARE"; exit 1; } || echo "   CONFERE: chave inválida = PARE"
  ) 2>&1 | cut -c1-240

  passo "6. Portão do site em modo ensaio (cópia limpa no SITE_REF, .env FALSO, build, varredura de segredo no dist, versão ativa = 70º)"
  ENVF="$SP/env-falso"
  { printf 'VITE_SUPABASE_URL="https://ruinwcuabilumcspeyjk.supabase.co"\n'; printf 'VITE_SUPABASE_PUBLISHABLE_KEY="%s"\n' "$ANON_DEMO"; printf 'VITE_SUPABASE_PROJECT_ID="ruinwcuabilumcspeyjk"\n'; } > "$ENVF"; chmod 600 "$ENVF"
  PORT0="$(env KIT_ENSAIO=1 KIT_ENSAIO_ENV_ORIGEM="$ENVF" KIT_ENSAIO_PULA_DRYRUN=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" KIT_ENSAIO_EMBED_URL="http://127.0.0.1:54321" KIT_ENSAIO_EMBED_CHAVE="$ANON_DEMO" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim 2>&1)" || { printf '%s\n' "$PORT0" | tail -40 | cut -c1-240; echo "FALHOU: portão do site"; exit 1; }
  printf '%s\n' "$PORT0" | grep -E '^(== [0-9]/8|OK git|OK: o embed|   embed|\.env conferido|dist/ |fontes do Mural|Worker \(gzip|PORTÃO OK|AVISO)' | sed "s#$BUILD#<build>#g; s#$BKP#<bkp>#g" | cut -c1-260
  echo "-- site novo simulado no ar (versão ≠ 70º) + HTML com os assets REAIS do build → --no-ar --"
  { printf '<!doctype html><html><head>'; ls "$BUILD/dist/client/assets" | grep -E '\.(js|css)$' | head -6 | while IFS= read -r a; do case "$a" in *.css) printf '<link rel="stylesheet" href="/assets/%s">' "$a" ;; *) printf '<script type="module" src="/assets/%s"></script>' "$a" ;; esac; done; printf '</head><body></body></html>\n'; } > "$SP/site.html"
  echo "   (--no-ar com o site AINDA no 70º tem de PARAR)"
  espera_pare_motivo "versão ATIVA ainda é a do 70º" env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" KIT_ENSAIO_SITE_HTML_ARQ="$SP/site.html" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim --no-ar --versao "$VNOVA"
  if env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/vnova.json" KIT_ENSAIO_SITE_HTML_ARQ="$SP/site.html" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim --no-ar --versao "$VNOVA" > "$SP/noar.txt" 2>&1; then
    grep -E '^(== |Versão ATIVA|OK: todos|GRAVADO)' "$SP/noar.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-240
  else tail -15 "$SP/noar.txt" | cut -c1-240; echo "FALHOU: --no-ar com o site novo simulado no ar deveria PASSAR"; exit 1; fi
  [ -f "$BKP/site-no-ar-conferido.txt" ] || { echo "FALHOU: o --no-ar não gravou site-no-ar-conferido.txt"; exit 1; }
  grep -Eq '^alvo .+' "$BKP/site-no-ar-conferido.txt" && grep -Eq '^alvo .+' "$BKP/embed-provado.txt" || { echo "FALHOU: marcador sem alvo (embed-provado.txt / site-no-ar-conferido.txt)"; exit 1; }
  echo "   CONFERE: marcadores do embed e do site novo gravados, ambos com o alvo preenchido"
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
    if limpo "$SP/$d" > "$SP/lp.txt" 2>&1; then cat "$SP/lp.txt"; echo "FALHOU: $d deveria ter sido recusado"; exit 1; else echo "   CONFERE ($d): $(grep -E '^PARE' "$SP/lp.txt" | cut -c1-200 | head -1)"; fi
  done
  rm -f "$BKP/site-no-ar-conferido.txt"
  retrato "$SP/r1d.tsv"; igual "$SP/r1.tsv" "$SP/r1d.tsv" "o portão do site não mexeu no banco"

  passo "7. Volta --sim (site simulado = 70º) → VOLTOU (NEUTRO)"
  VOLTA > "$SP/volta.txt" 2>&1 || { tail -40 "$SP/volta.txt"; echo "FALHOU: volta"; exit 1; }
  grep -E '^(A volta fará|── |<<<|OK: o site|=== VOLTA|AVISO|\(ENSAIO)' "$SP/volta.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-240
  P0 > "$SP/p0-4.txt" 2>&1 || { tail -20 "$SP/p0-4.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-4.txt" VOLTOU
  echo "   contagens no NEUTRO (a tabela e as funções FICAM; os gatilhos viram passa-direto): $(cnts)"
  retrato "$SP/r2.tsv"
  if [ -s "$GER/s08.tsv" ]; then igual "$GER/s08.tsv" "$SP/r2.tsv" "o NEUTRO desta volta = o NEUTRO medido na geração dos estados"; fi
  echo "   (a volta não perdeu dado: $(sql1 "SELECT 'producao_cq_pcp=' || (SELECT count(*) FROM public.producao_cq_pcp) || ' cq_pcp_pp em tenant_config: ' || count(*) FROM public.tenant_config WHERE cq_pcp_pp IS NOT NULL"))"

  passo "8. Ida por cima do NEUTRO SEM --re-ida → tem de PARAR (decisão do coordenador)"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  retrato "$SP/r2b.tsv"; igual "$SP/r2.tsv" "$SP/r2b.tsv" "a ida recusada não mexeu no banco"

  passo "9. RE-ida --re-ida --sim (por cima do NEUTRO; precisa de backup NOVO) → POS-IDA com retrato IDÊNTICO ao da 1ª ida"
  roda "$SP/bk2.txt" "$KIT_DIR/backup.sh" --local-copia "$DB"; grep -E '^(OK estado|Marcador)' "$SP/bk2.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-200
  IDA --re-ida > "$SP/ida2.txt" 2>&1 || { tail -40 "$SP/ida2.txt"; echo "FALHOU: re-ida"; exit 1; }
  grep -E '^(── PASSO|   estado|=== OK|OK seguranca|OK    seguranca)' "$SP/ida2.txt" | cut -c1-200
  P0 > "$SP/p0-5.txt" 2>&1 || { tail -20 "$SP/p0-5.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-5.txt" POS-IDA
  retrato "$SP/r3.tsv"; igual "$SP/r1.tsv" "$SP/r3.tsv" "a re-ida deixou o catálogo idêntico ao da 1ª ida"
  ls "$BKP" | grep -c 'ida-em-andamento.txt.concluida' | sed 's/^/   ida-em-andamento.txt concluída(s): /'

  passo "9b. FREIO dos campos obrigatórios COM a frente viva: 994000_down → 994000 → 998600 → 999500 (a pinada) → 999600 (salvar_config_loja tem de seguir 7bfbf743…)"
  echo "   salvar_config_loja antes: $(md5fn 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')"
  for f in rollback/20261231994000_obrig_regua_veredito_down migrations/20261231994000_obrig_regua_veredito migrations/20261231998600_obrig_colunas_materialized migrations/20261231999500_obrig_inicio_kanban migrations/20261231999600_obrig_campos_integracao; do
    psql -X -q -v ON_ERROR_STOP=1 -c "SET lock_timeout='5s'" "$URL" -f "$ROOT_DIR/supabase/$f.sql" > "$SP/freio.txt" 2>&1 || { tail -15 "$SP/freio.txt"; echo "FALHOU: $f"; exit 1; }
    echo "   OK $(basename "$f")"
  done
  echo "   salvar_config_loja depois: $(md5fn 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')"
  [ "$(md5fn 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')" = "7bfbf7431d63bddab711878ce6adefb5" ] || { echo "FALHOU: salvar_config_loja não seguiu 7bfbf743…"; exit 1; }
  retrato "$SP/r3b.tsv"; igual "$SP/r1.tsv" "$SP/r3b.tsv" "o freio religado com a frente viva deixou o catálogo idêntico (a 999500 pinada é a versão selada)"
  P0 > "$SP/p0-5b.txt" 2>&1 || { tail -20 "$SP/p0-5b.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-5b.txt" POS-IDA

  passo "10. SENTIDO nas posições 5..7 (a volta e a re-ida passam pelos mesmos estados)"
  echo "-- (a) volta feita À MÃO até o meio (999930_down e 999920_down), SEM arquivo de andamento → sentido DESCONHECIDO --"
  rm -f "$BKP"/ida-em-andamento.txt "$BKP"/volta-em-andamento.txt
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down.sql" > /dev/null
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/rollback/20261231999920_cq_pcp_rebaixa_expedicao_down.sql" > /dev/null
  echo "   estado: $(estado)"
  echo "$(estado)" | grep -q 'situacao VOLTANDO posicao 6 direcao desconhecida' && echo "   CONFERE: VOLTANDO, posição 6, sentido desconhecido" || { echo "FALHOU: esperado VOLTANDO/6/desconhecida"; exit 1; }
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  echo "-- (b) com o arquivo de andamento da VOLTA → sentido volta; a ida recusa; a volta termina --"
  printf 'modo ensaio\nalvo 127.0.0.1:54422/%s\nplano 999910 999900\niniciada x\n' "$DB" > "$BKP/volta-em-andamento.txt"
  echo "$(estado)" | grep -q 'direcao volta' && echo "   CONFERE: sentido volta" || { echo "FALHOU: esperado direcao volta"; exit 1; }
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v70.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  VOLTA > "$SP/volta2.txt" 2>&1 || { tail -30 "$SP/volta2.txt"; echo "FALHOU: volta do meio"; exit 1; }
  grep -E '^(A volta fará|── |=== VOLTA)' "$SP/volta2.txt" | cut -c1-200
  P0 > "$SP/p0-6.txt" 2>&1 || { tail -20 "$SP/p0-6.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-6.txt" VOLTOU
  retrato "$SP/r2c.tsv"; igual "$SP/r2.tsv" "$SP/r2c.tsv" "a volta feita em duas etapas chegou ao mesmo NEUTRO"
  echo "-- (c) RE-ida interrompida no meio (999900 e 999910 aplicadas à mão + arquivo de andamento da ida) → sentido ida; a ida continua SEM --re-ida --"
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql" > /dev/null
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$ROOT_DIR/supabase/migrations/20261231999910_cq_pcp_auditoria_valores.sql" > /dev/null
  printf 'modo ensaio\nalvo 127.0.0.1:54422/%s\nsentido ida (re-ida por cima do NEUTRO)\niniciada x\n' "$DB" > "$BKP/ida-em-andamento.txt"
  echo "   estado: $(estado)"
  echo "$(estado)" | grep -q 'situacao VOLTANDO posicao 6 direcao ida' && echo "   CONFERE: VOLTANDO, posição 6, sentido ida" || { echo "FALHOU: esperado VOLTANDO/6/ida"; exit 1; }
  IDA > "$SP/ida3.txt" 2>&1 || { tail -30 "$SP/ida3.txt"; echo "FALHOU: ida retomada"; exit 1; }
  grep -E '^(── PASSO|   estado|=== OK)' "$SP/ida3.txt" | cut -c1-200
  P0 > "$SP/p0-7.txt" 2>&1 || { tail -20 "$SP/p0-7.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-7.txt" POS-IDA
  retrato "$SP/r3c.tsv"; igual "$SP/r1.tsv" "$SP/r3c.tsv" "a re-ida retomada deixou o catálogo idêntico ao da 1ª ida"

  passo "11. Volta + FAXINA só de ensaio (_down_drop em LIFO: 999930 → 999920 → 999900) → PRE-IDA com o catálogo IGUAL ao do passo 1"
  VOLTA > "$SP/volta3.txt" 2>&1 || { tail -30 "$SP/volta3.txt"; echo "FALHOU: volta"; exit 1; }; grep -E '^=== VOLTA' "$SP/volta3.txt"
  echo "   antes da faxina: $(cnts)"
  roda "$SP/drops.txt" "$KIT_DIR/gerar-estados.sh" --local-copia "$DB" --drops; grep -E '^(   _down_drop|OK|PARE)' "$SP/drops.txt" | cut -c1-200
  echo "   depois da faxina: $(cnts)"
  [ "$(cnts)" = "frente_cq_pcp=0/0 exp_trava=0/0" ] || { echo "FALHOU: sobrou objeto da frente depois da faxina"; exit 1; }
  P0 > "$SP/p0-8.txt" 2>&1 || { tail -20 "$SP/p0-8.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-8.txt" PRE-IDA
  retrato "$SP/r4.tsv"; igual "$SP/r0.tsv" "$SP/r4.tsv" "volta + faxina devolveram o catálogo do 70º"
  echo "   md5 devolvidos: salvar_config_loja $(md5fn 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)' | cut -c1-8) (esperado e7133f6e), _auditoria_numjson_ok $(md5fn 'public._auditoria_numjson_ok(text,text)' | cut -c1-8) (esperado 9f2df315), salvar_cq $(md5fn 'public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)' | cut -c1-8) (esperado a8a4e389)"

  passo "12. Ida de novo (do PRE-IDA, com backup novo) → POS-IDA idêntico ao da 1ª ida"
  roda "$SP/bk3.txt" "$KIT_DIR/backup.sh" --local-copia "$DB"; grep -E '^(OK estado|Marcador)' "$SP/bk3.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-200
  IDA > "$SP/ida4.txt" 2>&1 || { tail -40 "$SP/ida4.txt"; echo "FALHOU: ida final"; exit 1; }
  grep -E '^(=== OK|OK seguranca|OK    seguranca)' "$SP/ida4.txt" | cut -c1-200
  P0 > "$SP/p0-9.txt" 2>&1 || { tail -20 "$SP/p0-9.txt"; echo FALHOU; exit 1; }; sit "$SP/p0-9.txt" POS-IDA
  retrato "$SP/r5.tsv"; igual "$SP/r1.tsv" "$SP/r5.tsv" "a ida final deixou o catálogo idêntico ao da 1ª ida"

  echo; echo "════════ ENSAIO DO BANCO: TUDO CONFERE (o banco $DB ficou em POS-IDA; apague-o com DROP DATABASE; a base postgres só teve pg_dump) ════════"
} 2>&1 | tee "$SAIDA"
exit "${PIPESTATUS[0]}"
