#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — GERADOR DOS ESTADOS (SÓ ENSAIO; NUNCA em produção: só aceita --local-copia ensaio<algo>).
# Anda o banco de ENSAIO pela cadeia inteira (as 2 migrations), tirando o retrato do catálogo (retrato.sql) depois de CADA passo, e grava:
#   estados.tsv  (na pasta do kit)  — para cada objeto que algum passo muda (e para os objetos FIXOS que o pós-F depende): <chave> TAB <de> TAB <até> TAB <valor>, sobre a cadeia de estados
#                                     0 = antes da ida (71º) · 1..2 = depois da n-ésima migration da CADEIA · 3..4 = depois do n-ésimo passo da VOLTA (LIFO).
#                                     A posição 3 (volta no meio: a 999950_down já rodou, a 999940_down não) tem retrato IGUAL ao da 1 (a 999950_down APAGA as 2 funções que a 999950 criou):
#                                     o gerador PROVA a igualdade e grava `# ALIAS 3 1` (monta-passo0.sh tira a 3 das posições possíveis; a direção no meio vem do arquivo de andamento).
#                                     O passo0.sql (montado por ./monta-passo0.sh) compara o banco vivo com estas linhas e diz em que posição ele está.
#   travas.txt   (na pasta do kit)  — as travas de tabela que cada migration segura até o COMMIT (medidas: o arquivo roda com o único "COMMIT;" trocado
#                                     por uma consulta a pg_locks do próprio processo + ROLLBACK; depois roda de verdade) e o tempo de cada uma.
#   passos.txt   (na pasta do kit)  — quantos objetos cada passo mudou (todo passo tem de mudar ao menos 1, exceto o declarado alias; senão o Passo 0 não distinguiria).
#   estados-fontes.txt              — sha256 de cada arquivo de que isso saiu (migrations, rollbacks, retrato.sql e os estados.tsv dos kits do 70º e do 71º).
# Depois da ida e da volta, o gerador faz a RE-IDA por cima do NEUTRO e a volta de novo: o retrato depois de k migrations vivas tem de ser IGUAL ao da volta
# com k vivas (posição 4−k) — é isso que permite ao passo0.sql ter só 5 posições e ao kit saber o sentido pelo arquivo de andamento (README, "Depois de uma volta").
# ⚠️ O kit NUNCA roda o `_down_drop` da 999940 (é o ÚNICO que apaga os 4 gatilhos). Por isso o NEUTRO (posição 4) difere do 71º (posição 0) em EXATAMENTE os 4 gatilhos de
# modelo_prova_comentarios + a linha `cnt posf` (o gerador exige essa diferença exata). O banco de ensaio nasce do 71º de verdade (sem os 4 gatilhos) pelo ./clonar-ensaio.sh.
# Uso: ./gerar-estados.sh --local-copia <ensaio…> --preparar   do estado da prévia (tudo aplicado) até o 71º: a VOLTA inteira (999950_down, 999940_down).
#      ./gerar-estados.sh --local-copia <ensaio…> --gerar      do 71º (PRE-IDA): ida + volta + RE-ida + volta; confere o fim.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

MODO=""; LOCAL_DB_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --preparar|--gerar) MODO="$1"; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; LOCAL_DB_ARG="$2"; shift 2 ;;
    *) die "uso: ./gerar-estados.sh --local-copia <ensaio…> --preparar|--gerar" ;;
  esac
done
[ -n "$MODO" ] || die "diga --preparar ou --gerar"
[ -n "$LOCAL_DB_ARG" ] || die "o gerador SÓ roda em banco de ensaio (--local-copia ensaio<algo>)"
ativa_local_copia "$LOCAL_DB_ARG"
db_init
[ "$MODO_ENSAIO" = "1" ] && [ "$PGHOST" = "127.0.0.1" ] && [ "$PGPORT" = "54422" ] || die "gerador fora da cópia local"
[ "$LOCAL_DB_ARG" != "postgres" ] || die "a base 'postgres' é a prévia do dono: o gerador nunca roda nela"

OUTD="${TMPDIR:-/tmp}/gerar-estados-$LOCAL_DB_ARG"
mkdir -p "$OUTD" && chmod 700 "$OUTD"
LOGG="$OUTD/log.txt"; : > "$LOGG"
TAB="$(printf '\t')"

snap() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -F "$TAB" -f "$KIT/retrato.sql" > "$OUTD/$1.tsv" 2>>"$LOGG" || die "retrato $1 falhou (veja $LOGG)"; }
roda() {
  local arq="$1" pre="${2:-SELECT 1}" t0 t1
  t0="$(agora_s)"
  if ! psql -X -q -v ON_ERROR_STOP=1 -c "$pre" -f "$ROOT/$arq" >>"$LOGG" 2>&1; then tail -n 15 "$LOGG" | cut -c1-300; die "$arq FALHOU (guarda recusou?). Veja $LOGG"; fi
  t1="$(agora_s)"; DUR="$(dur_s "$t0" "$t1")"
}
travas() {
  local k="$1" arq n tmp
  arq="$MIG/$(nome_mig "$k").sql"
  n="$(grep -c '^COMMIT;$' "$arq" || true)"
  [ "$n" = "1" ] || die "$(basename "$arq"): esperava exatamente 1 linha 'COMMIT;' (achei $n); a medida das travas precisa trocar só ela"
  tmp="$OUTD/sonda-$k.sql"
  sed "s/^COMMIT;\$/SELECT 'TRAVA', l.mode, n.nspname || '.' || c.relname FROM pg_locks l JOIN pg_class c ON c.oid = l.relation JOIN pg_namespace n ON n.oid = c.relnamespace WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND l.granted AND c.relkind IN ('r','p') AND l.mode IN ('ShareLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock') ORDER BY 2, 3; ROLLBACK;/" "$arq" > "$tmp"
  [ "$(grep -c '^COMMIT;$' "$tmp" || true)" = "0" ] || die "sonda de $k ainda tem COMMIT"
  psql -X -At -F ' ' -v ON_ERROR_STOP=1 -f "$tmp" 2>>"$LOGG" | { grep '^TRAVA ' || true; } > "$OUTD/travas-$k.txt" || die "sonda de travas da $k falhou (veja $LOGG)"
  rm -f "$tmp"
}
resumo_travas() {
  local k="$1" f="$OUTD/travas-$k.txt" ae sre outras authrt
  ae="$(awk '$2=="AccessExclusiveLock" && $3 ~ /^public\./ {sub(/^public\./,"",$3); print $3}' "$f" | sort -u | tr '\n' ' ')"
  authrt="$(awk '$2=="AccessExclusiveLock" && $3 !~ /^public\./' "$f" | wc -l | tr -d ' ')"
  sre="$(awk '$2!="AccessExclusiveLock" && $3 ~ /^public\./ {sub(/^public\./,"",$3); print $3 "(" $2 ")"}' "$f" | sed 's/Lock)/)/' | sort -u | tr '\n' ' ')"
  outras="$(awk '$2!="AccessExclusiveLock" && $3 !~ /^public\./ {print $3}' "$f" | wc -l | tr -d ' ')"
  printf '%s | ACCESS EXCLUSIVE em public: %s| ACCESS EXCLUSIVE fora de public (login/arquivos/ao vivo): %s tabela(s) | outras travas fortes: %s| fora de public (outras): %s\n' \
    "$k" "${ae:-nenhuma }" "$authrt" "${sre:-nenhuma }" "$outras"
}
volta_inteira() {   # $1 = prefixo do retrato (vazio = não tira retrato)
  local k j=0
  for k in $CHAVES_LIFO; do
    j=$((j + 1))
    echo "   volta $j/$N_CADEIA: $(basename "$(arq_volta "$k")")"
    roda "$(arq_volta "$k")"
    [ -z "$1" ] || snap "$1$(printf '%02d' $((N_CADEIA + j)))"
  done
}
ida_inteira() {     # $1 = prefixo do retrato; $2 = 1 para medir as travas e os tempos (só na 1ª ida)
  local k i=0
  for k in $CHAVES_IDA; do
    [ "$2" != "1" ] || travas "$k"
    roda "supabase/migrations/$(nome_mig "$k").sql"
    i=$((i + 1)); snap "$1$(printf '%02d' "$i")"
    if [ "$2" = "1" ]; then printf '%s %s\n' "$k" "$DUR" >> "$OUTD/tempos.txt"; echo "   ida $k (${DUR} s): $(resumo_travas "$k" | cut -d'|' -f2- | cut -c1-200)"; else echo "   re-ida $k (${DUR} s)"; fi
  done
  [ "$i" = "$N_CADEIA" ] || die "cadeia com $i passos (esperado $N_CADEIA)"
}
if [ "$MODO" = "--preparar" ]; then
  echo "== PREPARO da base de ensaio $LOCAL_DB_ARG: volta inteira (LIFO, só _down; NUNCA _down_drop) =="
  snap "prep-inicio"
  volta_inteira ""
  snap "prep-fim"
  CNTP="$(awk -F "$TAB" '$1=="cnt posf" {print $2}' "$OUTD/prep-fim.tsv")"
  [ "$CNTP" = "0/0" ] || die "depois da volta a contagem da frente é '$CNTP' (esperado 0/0 = nenhum gatilho e nenhuma função da 999950: a base de ensaio tem de nascer SEM os 4 gatilhos, pelo ./clonar-ensaio.sh)"
  echo "OK: base de ensaio no 71º (retratos em $OUTD: prep-inicio, prep-fim)."
  exit 0
fi

echo "== GERAR: ida da cadeia (travas medidas + retrato a cada passo) =="
snap "s00"
CNT0_P="$(awk -F "$TAB" '$1=="cnt posf" {print $2}' "$OUTD/s00.tsv")"
[ "$CNT0_P" = "0/0" ] || die "a base de ensaio NÃO está no 71º puro (contagem da frente '$CNT0_P'; esperado 0/0). Rode --preparar antes (e a base tem de ter nascido do ./clonar-ensaio.sh)."
: > "$OUTD/tempos.txt"
ida_inteira "s" 1
echo "== GERAR: volta inteira (LIFO, só _down) =="
volta_inteira "s"
echo "== GERAR: RE-ida por cima do NEUTRO (retrato a cada passo) =="
ida_inteira "r" 0
echo "== GERAR: volta inteira de novo =="
volta_inteira "w"
snap "fim"

{
  echo "# travas.txt — gerado por ./gerar-estados.sh --gerar em $(date '+%Y-%m-%d %H:%M') no banco de ensaio $LOCAL_DB_ARG (cópia local; tempos SEM disputa)."
  echo "# Cada linha: migration | travas fortes de tabela seguradas até o COMMIT (medidas em pg_locks antes do COMMIT, na transação desfeita) | tempo da ida de verdade."
  for k in $CHAVES_IDA; do printf '%s | tempo %s s\n' "$(resumo_travas "$k")" "$(awk -v k="$k" '$1==k {print $2}' "$OUTD/tempos.txt")"; done
} > "$KIT/travas.txt"

echo "== GERAR: estados.tsv =="
NOOP=""; j=0; for k in $CHAVES_LIFO; do j=$((j + 1)); case " $CHAVES_DOWN_SEM_EFEITO " in *" $k "*) NOOP="$NOOP $((N_CADEIA + j))" ;; esac; done
python3 -I - "$OUTD" "$KIT" "$N_CADEIA" "$NOOP" "$ALIAS_POS" "$ALIAS_DE" <<'PY'
import sys, os, re
outd, kit, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
noop = {int(x) for x in sys.argv[4].split()}        # passos da VOLTA cujo _down não muda nada (só confere): o estado repete o anterior
alias_pos = [int(x) for x in sys.argv[5].split()]   # posições que SÃO iguais a outra (retrato IDÊNTICO)
alias_de = [int(x) for x in sys.argv[6].split()]    # ... e de quem são alias
assert len(alias_pos) == len(alias_de)
alias = dict(zip(alias_pos, alias_de))
def le(nome):
    d = {}
    with open(os.path.join(outd, nome + '.tsv'), encoding='utf-8') as f:
        for linha in f:
            linha = linha.rstrip('\n')
            if not linha: continue
            k, v = linha.split('\t', 1)
            if k in d: raise SystemExit('chave repetida no retrato %s: %s' % (nome, k))
            d[k] = v
    return d
total = 2 * n
S = [le('s%02d' % i) for i in range(total + 1)]
R = {k: le('r%02d' % k) for k in range(1, n + 1)}
W = {j: le('w%02d' % j) for j in range(n + 1, total + 1)}
fim = le('fim')
erros = []
def difs(a, b): return sorted(set(a) ^ set(b)) + sorted(k for k in set(a) & set(b) if a[k] != b[k])
# 1) a volta é FREIO (só `_down`; o `_down_drop` NUNCA roda): depois da volta inteira o catálogo difere do 71º em EXATAMENTE os 4 gatilhos de modelo_prova_comentarios
#    (que só o `_down_drop` apaga) e na linha `cnt posf`. Qualquer outra diferença = a volta deixou lixo ou desfez demais.
GAT = {'trg modelo_prova_comentarios ' + g for g in ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios')}
esperado_dif = sorted(GAT | {'cnt posf'})
dif = difs(S[0], fim)
if sorted(dif) != esperado_dif: erros.append('fim (volta, sem _down_drop) difere do começo em %s; esperado EXATAMENTE %s' % (dif, esperado_dif))
# o fim da 2ª volta é IGUAL ao fim da 1ª (o NEUTRO é estável)
d = difs(S[total], fim)
if d: erros.append('o fim da 2ª volta difere do da 1ª em %d objeto(s): %s' % (len(d), ', '.join(d[:12])))
# 2) os alias declarados têm retrato IDÊNTICO ao de quem eles repetem (o catálogo INTEIRO, não só as chaves do estados.tsv)
for ap, ad in alias.items():
    d = difs(S[ap], S[ad])
    if d: erros.append('alias %d=%d declarado, mas os retratos diferem em %d objeto(s): %s' % (ap, ad, len(d), ', '.join(d[:12])))
# 3) todo passo muda ao menos 1 objeto do retrato (o passo cujo estado é alias de outro mudaria o mesmo que o anterior; só vale o aviso)
U = sorted({k for i in range(total) for k in set(S[i]) | set(S[i + 1]) if S[i].get(k) != S[i + 1].get(k)})
passos = []
for i in range(total):
    m = [k for k in U if S[i].get(k) != S[i + 1].get(k)]
    passos.append((i + 1, len(m), m))
    if not m and (i + 1) not in noop: erros.append('o passo %d da cadeia não muda nenhum objeto do retrato (o Passo 0 não o distinguiria)' % (i + 1))
# 4) NENHUM par de posições (fora o alias declarado) pode ter o mesmo retrato (senão o Passo 0 casaria duas posições e viraria INESPERADO)
def aplicadas(i): return i if i <= n else total - i
fp = [tuple(S[i].get(k, 'AUSENTE') for k in U) for i in range(total + 1)]
for a in range(total + 1):
    for b in range(a + 1, total + 1):
        so_noop = all(x in noop for x in range(a + 1, b + 1))
        if fp[a] == fp[b] and not so_noop and alias.get(b) != a:
            erros.append('estados %d e %d têm o MESMO retrato (conjuntos aplicados %d e %d) e NÃO são um alias declarado: o Passo 0 não os distinguiria' % (a, b, aplicadas(a), aplicadas(b)))
for ap, ad in alias.items():
    if fp[ap] != fp[ad]: erros.append('alias %d=%d: as chaves do estados.tsv deveriam coincidir' % (ap, ad))
# 5) RE-ida por cima do NEUTRO: depois da k-ésima migration há k vivas = posição 2n-k da volta (retrato IGUAL; é o que o kit assume)
for k in range(1, n + 1):
    d = difs(R[k], S[total - k])
    if d: erros.append('a RE-ida depois da migration %d (%d viva(s)) NÃO é igual à posição %d da volta: %d objeto(s) diferem: %s' % (k, k, total - k, len(d), ', '.join(d[:12])))
# 6) a 2ª volta repete a 1ª passo a passo
for j in range(n + 1, total + 1):
    d = difs(W[j], S[j])
    if d: erros.append('a 2ª volta, passo %d, difere da 1ª em %d objeto(s): %s' % (j, len(d), ', '.join(d[:12])))
# 7) contagens (deploys-e-volta.md, "Pós-F (72º)"): `cnt posf` = <gatilhos da frente>/<funções da 999950>. Esperado por posição; as do 71º (CQ do PCP e trava) NÃO mudam em nenhuma posição.
def cnt(i, nome): return S[i].get('cnt ' + nome, 'AUSENTE')
esp_posf = {0: '0/0', 1: '4/0', 2: '4/2', 3: '4/0', 4: '4/0'}
for i in range(total + 1):
    if cnt(i, 'posf') != esp_posf[i]: erros.append('contagem posf na posição %d = %s (esperado %s)' % (i, cnt(i, 'posf'), esp_posf[i]))
    for nome in ('frente_cq_pcp', 'exp_trava'):
        if cnt(i, nome) != cnt(0, nome): erros.append('a contagem %s MUDOU na posição %d (%s -> %s): o pós-F não deveria tocar a frente do 71º' % (nome, i, cnt(0, nome), cnt(i, nome)))
# 8) objetos FIXOS (valor igual em TODAS as posições; entram no estados.tsv para o Passo 0 conferi-los em qualquer posição): tudo o que é da tabela modelo_prova_comentarios (menos os 4
#    gatilhos da frente) e as funções que a 999950 e a 999940 usam sem redefinir (Dashboard de lead time, `_exportar_exige`, `fn_audit`).
FIX_FN = re.compile(r'^fn public\.(_dashboard_leadtime_core|_dashboard_leadtime_itens_core|dashboard_leadtime|dashboard_leadtime_itens|_exportar_exige|fn_audit)\(')
FIX = sorted(k for k in S[0] if k not in set(U) and ('modelo_prova_comentarios' in k or FIX_FN.match(k)) and all(S[i].get(k) == S[0][k] for i in range(total + 1)))
fn_esperadas = {'_dashboard_leadtime_core', '_dashboard_leadtime_itens_core', 'dashboard_leadtime', 'dashboard_leadtime_itens', '_exportar_exige', 'fn_audit'}
fn_achadas = {FIX_FN.match(k).group(1) for k in FIX if FIX_FN.match(k)}
if fn_achadas != fn_esperadas: erros.append('funções FIXAS achadas %s; esperado %s' % (sorted(fn_achadas), sorted(fn_esperadas)))
if 'trg modelo_prova_comentarios trg_colab_bump' not in FIX: erros.append('o gatilho trg_colab_bump de modelo_prova_comentarios não está nos FIXOS (o 71º tem esse gatilho)')
TODAS = sorted(set(U) | set(FIX))
with open(os.path.join(kit, 'estados.tsv'), 'w', encoding='utf-8') as f:
    f.write('# estados.tsv — gerado por ./gerar-estados.sh --gerar (NÃO editar à mão). chave TAB de TAB até TAB valor; posições 0..%d (0 = 71º; 1..%d ida; %d..%d volta).\n' % (total, n, n + 1, total))
    for ap, ad in sorted(alias.items()): f.write('# ALIAS %d %d\n' % (ap, ad))
    for k in TODAS:
        i0 = 0
        for i in range(1, total + 2):
            if i == total + 1 or S[i].get(k, 'AUSENTE') != S[i0].get(k, 'AUSENTE'):
                f.write('%s\t%d\t%d\t%s\n' % (k, i0, i - 1, S[i0].get(k, 'AUSENTE')))
                i0 = i
with open(os.path.join(kit, 'passos.txt'), 'w', encoding='utf-8') as f:
    f.write('# passos.txt — gerado por ./gerar-estados.sh --gerar. passo | objetos do retrato que ele muda | primeiros nomes\n')
    for p, q, m in passos: f.write('%d | %d | %s\n' % (p, q, ' '.join(m[:6])))
print('objetos que o pós-F muda (chaves do estados.tsv): %d; fixos conferidos junto: %d; posições: %d (alias: %s)' % (len(U), len(FIX), total + 1, ', '.join('%d=%d' % x for x in sorted(alias.items())) or 'nenhum'))
print('contagem posf por posição: ' + ' '.join('%d=%s' % (i, cnt(i, 'posf')) for i in range(total + 1)))
print('volta (neutro) difere do 71º em: ' + ', '.join(dif))
print('RE-ida: retrato depois de 1..%d migrations = posições %s da volta (iguais)' % (n, ', '.join(str(total - k) for k in range(1, n + 1))))
if erros:
    for e in erros: print('ERRO: ' + e)
    raise SystemExit(1)
print('OK: todo passo muda o retrato; as %d posições distintas têm retratos DISTINTOS (3=1 provado); re-ida = volta; 2ª volta = 1ª; fim = neutro = 71º + só os 4 gatilhos.' % (total + 1 - len(alias)))
PY
# Fontes: sha256 de cada SQL rodado + do retrato.sql + dos estados.tsv dos kits do 70º e do 71º (de onde o base71 do passo0.sql sai). O repin.sh confere que o estados.tsv saiu EXATAMENTE destes arquivos.
{ echo "# estados-fontes.txt — gerado por ./gerar-estados.sh --gerar (NÃO editar). sha256 dos arquivos de que o estados.tsv saiu."
  arqs_sql | while IFS= read -r f; do printf 'FONTE %s %s\n' "$f" "$(sha256f "$ROOT/$f")"; done
  printf 'FONTE %s %s\n' "$KIT_REL/retrato.sql" "$(sha256f "$KIT/retrato.sql")"
  printf 'FONTE %s %s\n' "$KITE_REL/estados.tsv" "$(sha256f "$ROOT/$KITE_REL/estados.tsv")"
  printf 'FONTE %s %s\n' "$KITF_REL/estados.tsv" "$(sha256f "$ROOT/$KITF_REL/estados.tsv")"; } > "$KIT/estados-fontes.txt"
echo "OK: estados.tsv, estados-fontes.txt, travas.txt e passos.txt gravados em $KIT. Agora: ./monta-passo0.sh e ./repin.sh."
