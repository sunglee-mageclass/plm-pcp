#!/usr/bin/env bash
# DEPLOY E (70º) — GERADOR DOS ESTADOS (SÓ ENSAIO; NUNCA em produção: só aceita --local-copia ensaio<algo>).
# Anda o banco de ENSAIO pela cadeia inteira, tirando o retrato do catálogo (retrato.sql) depois de CADA passo, e grava:
#   estados.tsv  (na pasta do kit)  — para cada objeto que algum passo muda: <chave> TAB <de> TAB <até> TAB <valor>, sobre a cadeia de estados
#                                     0 = antes da ida (69º) · 1..33 = depois da n-ésima migration da CADEIA · 34..66 = depois do n-ésimo passo da VOLTA.
#                                     O passo0.sql (montado por ./monta-passo0.sh) compara o banco vivo com estas linhas e diz em que posição ele está.
#   travas.txt   (na pasta do kit)  — as travas de tabela que cada migration segura até o COMMIT (medidas: o arquivo roda com o único "COMMIT;" trocado
#                                     por uma consulta a pg_locks do próprio processo + ROLLBACK; depois roda de verdade) e o tempo de cada uma.
#   passos.txt   (na pasta do kit)  — quantos objetos cada passo mudou (todo passo tem de mudar ao menos 1; senão o Passo 0 não distinguiria).
# Uso: ./gerar-estados.sh --local-copia <ensaio…> --preparar   do estado da prévia (tudo aplicado) até o 69º: a VOLTA inteira e depois os _down_drop em LIFO
#                                                                e o "furo" de antes da 999800 nas 5 tabelas _bkp_ que a cópia tinha sem RLS (só no ensaio).
#      ./gerar-estados.sh --local-copia <ensaio…> --gerar      do 69º (PRE-IDA): ida da cadeia + volta + _down_drop; confere que o fim é IGUAL ao começo.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

MODO=""; LOCAL_DB_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --preparar|--gerar|--furo|--drops) MODO="$1"; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; LOCAL_DB_ARG="$2"; shift 2 ;;
    *) die "uso: ./gerar-estados.sh --local-copia <ensaio…> --preparar|--gerar|--furo|--drops" ;;
  esac
done
[ -n "$MODO" ] || die "diga --preparar ou --gerar"
[ -n "$LOCAL_DB_ARG" ] || die "o gerador SÓ roda em banco de ensaio (--local-copia ensaio<algo>)"
ativa_local_copia "$LOCAL_DB_ARG"
db_init
[ "$MODO_ENSAIO" = "1" ] && [ "$PGHOST" = "127.0.0.1" ] && [ "$PGPORT" = "54422" ] || die "gerador fora da cópia local"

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
drops_lifo() { local k; for k in $CHAVES_LIFO; do so_drop "$k" && continue; tem_drop "$k" && printf '%s ' "$k"; done; return 0; }

volta_inteira() {   # $1 = prefixo do retrato (vazio = não tira retrato)
  local k j=0
  for k in $CHAVES_LIFO; do
    j=$((j + 1))
    echo "   volta $j/$N_CADEIA: $(basename "$(arq_volta "$k")")"
    roda "$(arq_volta "$k")"
    [ -z "$1" ] || snap "$1$(printf '%02d' $((N_CADEIA + j)))"
  done
}
drops_todos() {
  local k
  for k in $(drops_lifo); do
    echo "   _down_drop: $(nome_mig "$k")_down_drop.sql"
    roda "supabase/rollback/$(nome_mig "$k")_down_drop.sql" "$SET_CONFIRMA_DROP"
  done
}

furo() {
  # O "furo" de antes da 999800 (cabeçalho dela: na cópia, 5 _bkp_ sem RLS e com grants a authenticated). Só para a 999800 ter o que fazer no ensaio.
  psql -X -q -v ON_ERROR_STOP=1 >>"$LOGG" 2>&1 <<'SQL' || die "não consegui recriar o furo das 5 _bkp_ (só ensaio)"
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['_bkp_msm_dup_20261113','_bkp_vagas_fantasma_2026_11_09_ids','_bkp_vagas_fantasma_2026_11_09_materiais','_bkp_vagas_fantasma_2026_11_09_slots','_bkp_vagas_fantasma_2026_11_09_variantes'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.%I TO authenticated, anon', t);
    END IF;
  END LOOP; END $$;
SQL
}
if [ "$MODO" = "--drops" ]; then echo "== FAXINA (só ensaio): os _down_drop em LIFO, depois de uma volta só com _down =="; drops_todos; echo "OK: _down_drop em LIFO sem recusa."; exit 0; fi
if [ "$MODO" = "--furo" ]; then furo; echo "OK: furo das 5 _bkp_ recriado (só ensaio: a 999800 da próxima ida tem o que fazer)."; exit 0; fi
if [ "$MODO" = "--preparar" ]; then
  echo "== PREPARO da base de ensaio $LOCAL_DB_ARG: volta inteira (LIFO) e depois os _down_drop (LIFO) =="
  snap "prep-inicio"
  volta_inteira ""
  snap "prep-voltou"
  drops_todos
  furo
  snap "prep-fim"
  echo "OK: base de ensaio no 69º (retratos em $OUTD: prep-inicio, prep-voltou, prep-fim)."
  exit 0
fi

echo "== GERAR: ida da cadeia (travas medidas + retrato a cada passo) =="
snap "s00"
: > "$OUTD/tempos.txt"
i=0
for k in $CHAVES_IDA $CHAVE_POS_SITE; do
  travas "$k"
  roda "supabase/migrations/$(nome_mig "$k").sql"
  printf '%s %s\n' "$k" "$DUR" >> "$OUTD/tempos.txt"
  echo "   ida $k (${DUR} s): $(resumo_travas "$k" | cut -d'|' -f2- | cut -c1-200)"
  if [ "$k" = "999800" ]; then snap "s800"; continue; fi
  i=$((i + 1)); snap "s$(printf '%02d' "$i")"
done
[ "$i" = "$N_CADEIA" ] || die "cadeia com $i passos (esperado $N_CADEIA)"
echo "== GERAR: volta inteira (LIFO, só _down; 998900/999000 pelo _down_drop) =="
volta_inteira "s"
echo "== GERAR: _down_drop em LIFO (só ensaio) =="
drops_todos
snap "fim"

{
  echo "# travas.txt — gerado por ./gerar-estados.sh --gerar em $(date '+%Y-%m-%d %H:%M') no banco de ensaio $LOCAL_DB_ARG (cópia local; tempos SEM disputa)."
  echo "# Cada linha: migration | travas fortes de tabela seguradas até o COMMIT (medidas em pg_locks antes do COMMIT, na transação desfeita) | tempo da ida de verdade."
  for k in $CHAVES_IDA $CHAVE_POS_SITE; do printf '%s | tempo %s s\n' "$(resumo_travas "$k")" "$(awk -v k="$k" '$1==k {print $2}' "$OUTD/tempos.txt")"; done
} > "$KIT/travas.txt"

echo "== GERAR: estados.tsv =="
NOOP=""; j=0; for k in $CHAVES_LIFO; do j=$((j + 1)); case " $CHAVES_DOWN_SEM_EFEITO " in *" $k "*) NOOP="$NOOP $((N_CADEIA + j))" ;; esac; done
python3 -I - "$OUTD" "$KIT" "$N_CADEIA" "$NOOP" <<'PY'
import sys, os
outd, kit, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
noop = {int(x) for x in sys.argv[4].split()}   # passos da VOLTA cujo _down não muda nada (só confere): o estado repete o anterior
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
fim = le('fim'); s800 = le('s800')
erros = []
# 1) depois da volta inteira + _down_drop, o catálogo é IGUAL ao de antes da ida
dif = sorted(set(S[0]) ^ set(fim)) + sorted(k for k in set(S[0]) & set(fim) if S[0][k] != fim[k])
if dif: erros.append('fim (volta + _down_drop) difere do começo em %d objeto(s): %s' % (len(dif), ', '.join(dif[:15])))
# 2) a 999800 não muda nada do retrato (RLS/ACL das _bkp_ estão fora da conta)
d800 = [k for k in set(S[n - 8]) | set(s800) if S[n - 8].get(k) != s800.get(k)]
U = sorted({k for i in range(total) for k in set(S[i]) | set(S[i + 1]) if S[i].get(k) != S[i + 1].get(k)})
passos = []
for i in range(total):
    m = [k for k in U if S[i].get(k) != S[i + 1].get(k)]
    passos.append((i + 1, len(m), m))
    if not m and (i + 1) not in noop: erros.append('o passo %d da cadeia não muda nenhum objeto do retrato (o Passo 0 não o distinguiria)' % (i + 1))
# 3) estados iguais só quando o conjunto aplicado é o mesmo (posição p na ida = posição 2n-p na volta)
def aplicadas(i): return i if i <= n else total - i
fp = [tuple(S[i].get(k, 'AUSENTE') for k in U) for i in range(total + 1)]
for a in range(total + 1):
    for b in range(a + 1, total + 1):
        so_noop = all(x in noop for x in range(a + 1, b + 1))
        if fp[a] == fp[b] and aplicadas(a) != aplicadas(b) and not so_noop:
            erros.append('estados %d e %d têm o mesmo retrato mas conjuntos aplicados diferentes (%d x %d)' % (a, b, aplicadas(a), aplicadas(b)))
with open(os.path.join(kit, 'estados.tsv'), 'w', encoding='utf-8') as f:
    f.write('# estados.tsv — gerado por ./gerar-estados.sh --gerar (NÃO editar à mão). chave TAB de TAB até TAB valor; posições 0..%d (0 = 69º; 1..%d ida; %d..%d volta).\n' % (total, n, n + 1, total))
    for k in U:
        i0 = 0
        for i in range(1, total + 2):
            if i == total + 1 or S[i].get(k, 'AUSENTE') != S[i0].get(k, 'AUSENTE'):
                f.write('%s\t%d\t%d\t%s\n' % (k, i0, i - 1, S[i0].get(k, 'AUSENTE')))
                i0 = i
with open(os.path.join(kit, 'passos.txt'), 'w', encoding='utf-8') as f:
    f.write('# passos.txt — gerado por ./gerar-estados.sh --gerar. passo | objetos do retrato que ele muda | primeiros nomes\n')
    f.write('999800 (fora da cadeia) | %d | %s\n' % (len(d800), ' '.join(d800[:6])))
    for p, q, m in passos: f.write('%d | %d | %s\n' % (p, q, ' '.join(m[:6])))
print('objetos que o Deploy E muda (chaves do estados.tsv): %d; posições: %d' % (len(U), total + 1))
print('999800 mudou %d objeto(s) do retrato (esperado 0)' % len(d800))
if d800: erros.append('a 999800 mudou o retrato: %s' % ', '.join(d800[:10]))
if erros:
    for e in erros: print('ERRO: ' + e)
    raise SystemExit(1)
print('OK: todo passo muda o retrato; estados iguais só com o mesmo conjunto aplicado; fim == começo.')
PY
# Fontes: sha256 de cada SQL rodado + do retrato.sql. O repin.sh confere que o estados.tsv saiu EXATAMENTE destes arquivos (migration editada = regerar).
{ echo "# estados-fontes.txt — gerado por ./gerar-estados.sh --gerar (NÃO editar). sha256 dos arquivos de que o estados.tsv saiu."
  arqs_sql | while IFS= read -r f; do printf 'FONTE %s %s\n' "$f" "$(sha256f "$ROOT/$f")"; done
  printf 'FONTE %s %s\n' "$KIT_REL/retrato.sql" "$(sha256f "$KIT/retrato.sql")"; } > "$KIT/estados-fontes.txt"
echo "OK: estados.tsv, estados-fontes.txt, travas.txt e passos.txt gravados em $KIT. Agora: ./monta-passo0.sh, ./gerar-estados.sh --furo (ensaio) e ./repin.sh."
