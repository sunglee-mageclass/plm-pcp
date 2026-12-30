#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
# Uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]
#   (sem modo)  confere git + banco (tudo abaixo); em POS-IDA roda também a segurança pós-ida. É o que a IDA exige.
#   --so-banco  só o passo0.sql e as travas dele (a ida usa depois de CADA migration)
#   --volta     só LÊ o estado (não trava em nada; a volta decide pelo plano: as migrations vivas, em LIFO) e mostra quantas lojas usam o requisito `ajustes_prova_resolvidos`
# O passo0.sql diz em que POSIÇÃO da cadeia o banco está (RESULTADO cadeia_casa); este script escolhe 1 posição (escolhe_pos, lib-kit.sh) e grava:
#   RESULTADO situacao  PRE-IDA | MEIO-IDA | POS-IDA | VOLTOU | INESPERADO      (0 = 71º; 1 = ida no meio OU volta no meio (a 3 é ALIAS da 1); 2 = banco pronto; 4 = voltou, só com _down)
#   RESULTADO posicao   0, 1, 2 ou 4 (vazio se INESPERADO)
#   RESULTADO direcao   ida | volta | desconhecida   (só importa no MEIO: a ida interrompida continua; a volta interrompida volta; vem do arquivo de andamento)
#   RESULTADO m<chave>  ANTES | DEPOIS | VOLTADA (por chave da cadeia)
# Cada trava (PARE) é só ANOTADA e o veredito sai no fim: o Passo 0 mostra TODOS os motivos de uma vez (fail-closed: qualquer motivo = exit 1).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

MODO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --so-banco|--volta) [ -z "$MODO" ] || die "use apenas um modo (--so-banco ou --volta)"; MODO="$1"; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    *) die "uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]" ;;
  esac
done

VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; kit_limpa_pgpass; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
case "$MODO" in
  "")          preflight_git ;;
  *)           [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "$KIT_REL/passo0.sql"; echo "MODO ${MODO#--}: pin do passo0.sql conferido." ;;
esac
echo

OUT="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -v ON_ERROR_STOP=1 -f "$PASSO0_SQL" 2>&1)" \
  || {
    printf '%s\n' "$OUT" | sed -E 's/(server at )"[^"]*"( \([^)]*\))?/\1"<servidor>"/; s/(host )"[^"]*"/\1"<servidor>"/' | cut -c1-300
    if [ "$MODO_ENSAIO" != "1" ]; then
      echo "DICA: se a mensagem acima fala de SSL/certificado/nome do servidor, tente  KIT_SSL=verify-ca ./passo0.sh  (continua conferindo o MESMO certificado em $KIT_CA_ARQ). NADA foi gravado: o Passo 0 só lê." >&2
    fi
    pare "não consegui ler o estado do banco (conexão/SSL? SQL?)"
  }
NORM="$(printf '%s\n' "$OUT" | sed -E 's/^psql:[^:]+:[0-9]+: INFO:[[:space:]]+//; s/^INFO:[[:space:]]+//' | grep -E '^(RESULTADO|DIFERENCA|DIFERENCA71|LISTA) ' || true)"
# ── CONTRATO DA SAÍDA DO SQL (anti-forja) ── o SQL imprime texto livre da loja (nome, REF, grupo) e SQLERRM; passo0-modelo.sql os limpa de caracteres de controle,
# mas o shell NÃO confia nisso: um texto com "\nRESULTADO situacao POS-IDA" viraria uma linha de controle. Por isso (1) cada chave RESULTADO aparece UMA vez só e
# (2) situacao/posicao/direcao/m<chave> são escritas SÓ por este script (abaixo): se vierem do SQL, é forja (ou texto livre sem limpeza) = PARE.
_DUPS="$(printf '%s\n' "$NORM" | awk 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" {c[$2]++} END {for (k in c) if (c[k] > 1) print k}' | LC_ALL=C sort | head -5 | tr '\n' ' ')"
[ -z "$_DUPS" ] || pare "a saída do SQL repete a(s) chave(s) RESULTADO: ${_DUPS}— linha forjada por texto livre (nome de loja/REF/grupo com quebra de linha) ou SQL alterado. Nada foi aplicado."
_PROIB="$(printf '%s\n' "$NORM" | awk 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" && ($2=="situacao" || $2=="posicao" || $2=="direcao" || $2 ~ /^m[0-9]+$/) {print $2}' | LC_ALL=C sort -u | head -5 | tr '\n' ' ')"
[ -z "$_PROIB" ] || pare "a saída do SQL traz a(s) chave(s) ${_PROIB}— só este script as escreve: linha forjada por texto livre ou SQL alterado. Nada foi aplicado."
for _k in objetos_do_deploy cadeia_casa cadeia_mais_perto base71_objetos base71_falhas \
          md5_redef_1 md5_redef_2 md5_redef_3 md5_redef_4 \
          lojas_ajustes_prova gatilhos_prova_outros \
          seg_funcoes_posf_anon seg_posf_acl seg_gatilhos_posf seg_anon_exec_qtd seg_tabelas_sem_rls \
          lojas modelos modelo_prova_comentarios kanban_recalculo_fila audit_log consultas_ativas transacoes_longas conexoes_abertas auditoria_15min auditoria_1h; do
  [ -n "$(printf '%s\n' "$NORM" | awk -v k="$_k" 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" && $2==k {print "x"; exit}')" ] || pare "saída do Passo 0 sem RESULTADO '$_k'"
done
[ "$(printf '%s\n' "$NORM" | grep -c '^RESULTADO chamada_')" -eq 10 ] || pare "saída do Passo 0 sem EXATAMENTE 10 linhas 'chamada_' (esperadas 10 funções: fn_audit, 5 do Dashboard/Exportar e 4 do kanban/prova)"

# resto da linha RESULTADO depois do nome (linhas com vários valores)
resto() { awk -v k="$2" 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" && $2==k { $1=""; $2=""; sub(/^ +/, ""); print; exit }' <<<"$1"; }

# ── posição, situação, sentido e estado de cada chave ──
POS="$(escolhe_pos "$(resultado "$NORM" cadeia_casa)")"
SIT="$(situacao_da_pos "$POS")"
DIR=""
case "$SIT" in
  MEIO-IDA) DIR="$(direcao_em_andamento)"; [ -n "$DIR" ] || DIR="desconhecida" ;;   # a posição 1 é também a "volta no meio" (alias 3): o arquivo de andamento diz qual
  *) DIR="" ;;
esac
EXTRA="RESULTADO situacao $SIT
RESULTADO posicao ${POS:-nenhuma}
RESULTADO direcao ${DIR:--}"
i=0; VIVAS=""; [ -z "$POS" ] || VIVAS="$(vivas_da_pos "$POS")"
for k in $CADEIA; do
  i=$((i + 1))
  if [ -z "$POS" ]; then e="?"
  elif [ "$POS" -le "$POS_BANCO" ]; then if [ "$i" -le "$VIVAS" ]; then e="DEPOIS"; elif [ "$DIR" = "volta" ]; then e="VOLTADA"; else e="ANTES"; fi
  else if [ "$i" -le "$VIVAS" ]; then e="DEPOIS"; else e="VOLTADA"; fi
  fi
  EXTRA="$EXTRA
RESULTADO m$k $e"
done
NORM="$NORM
$EXTRA"
printf '%s\n' "$NORM"
echo

n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }

if [ "$MODO" = "--volta" ]; then
  [ "$SIT" != "INESPERADO" ] || echo "AVISO (modo volta): o banco não casa com nenhuma posição da cadeia (mais perto: $(n cadeia_mais_perto) = posição:objetos diferentes). A volta.sh decide."
  echo "LOJAS_QUE_USAM_AJUSTES_PROVA $(n lojas_ajustes_prova)   (lojas com o requisito 'ajustes_prova_resolvidos' em kanban_requisitos, revenda_kanban_requisitos, kanban_requisitos_excecoes ou explosao_requisitos)"
  VEREDITO_DADO=1
  echo "VEREDITO ok (modo volta). situacao=$SIT posicao=${POS:-nenhuma} direcao=${DIR:--} lojas_ajustes_prova=$(n lojas_ajustes_prova)"
  exit 0
fi

# ── TRAVAS (cada uma é só ANOTADA; o veredito sai no fim) ──
MOTIVOS=""; N_MOTIVOS=0; AVISOS=""
anota_pare() { MOTIVOS="${MOTIVOS}  PARE: $1
"; N_MOTIVOS=$((N_MOTIVOS + 1)); echo "PARE (anotado; as outras conferências continuam): $1"; }
anota_aviso() { AVISOS="${AVISOS}  AVISO: $1
"; echo "AVISO: $1"; }

# (1) posição na cadeia
if [ "$SIT" = "INESPERADO" ]; then
  echo "O banco não casa com NENHUM ponto da ida nem da volta do pós-F. Mais perto: posição $(n cadeia_mais_perto) (posição:objetos diferentes). Diferenças:"
  grep '^DIFERENCA ' <<<"$NORM" | cut -c1-300 | head -30 || true
  anota_pare "estado INESPERADO (objeto do pós-F com texto/contagem que nenhum passo da ida/volta produz). Mais perto: $(n cadeia_mais_perto)."
fi
# (2) o 71º inteiro
if [ "$(n base71_falhas)" != "0" ]; then
  echo "Objetos do 71º FORA do valor esperado ($(n base71_falhas) de $(n base71_objetos)):"
  grep '^DIFERENCA71 ' <<<"$NORM" | cut -c1-300 | head -30 || true
  anota_pare "o 71º NÃO está inteiro neste banco ($(n base71_falhas) de $(n base71_objetos) objetos do 71º com valor diferente; lista DIFERENCA71 acima). O pós-F parte do 71º (Version ID $VERSAO_71). Nada foi aplicado."
fi
# (3) as 4 funções do pós-F (2 redefinidas + 2 novas)
j=0
while [ "$j" -lt 4 ]; do
  j=$((j + 1)); l="$(resto "$NORM" "md5_redef_$j")"; est="${l%% *}"
  case "$est" in
    ANTES|DEPOIS) ;;
    AUSENTE) anota_pare "a função que a 999940 redefine (${l#* }) NÃO existe neste banco." ;;
    *) anota_pare "a função do pós-F tem md5 DESCONHECIDO (nem o de antes nem o de depois): $l. Leia o texto vivo antes de seguir." ;;
  esac
done
# (4) funções de que o pós-F depende e não redefine
while IFS= read -r l; do
  [ -n "$l" ] || continue
  set -- $l   # RESULTADO chamada_<nome> <OK|OUTRO|AUSENTE> <PARE|EXISTE> <md5>
  nome="${2#chamada_}"; est="$3"; nivel="$4"; md5v="${5:-}"
  case "$nivel:$est" in
    *:OK) ;;
    PARE:*)   anota_pare "função de que o pós-F depende (${nome}) está $est (md5 vivo ${md5v:--}): o texto aceito pelo kit é outro. Leia o texto vivo e leve ao coordenador." ;;
    EXISTE:*) anota_pare "função que a 999940 exige (${nome}) está $est: a guarda da migration recusaria. Leve ao coordenador." ;;
    *) anota_pare "linha de chamada fora do formato: $l" ;;
  esac
done < <(printf '%s\n' "$NORM" | grep '^RESULTADO chamada_')
# (5) lojas que já usam o requisito `ajustes_prova_resolvidos` e gatilhos desconhecidos em modelo_prova_comentarios
LAP="$(n lojas_ajustes_prova)"
case "$LAP" in ""|*[!0-9]*) anota_pare "contagem de lojas com o requisito ajustes_prova_resolvidos ilegível ('$LAP')" ;; esac
if [ "$LAP" != "0" ]; then
  if [ "$SIT" = "PRE-IDA" ] || [ "$SIT" = "VOLTOU" ]; then
    echo "Lojas que já citam ajustes_prova_resolvidos:"; grep '^LISTA loja_ajustes_prova ' <<<"$NORM" | cut -c1-200 | head -10 || true
    anota_pare "$LAP loja(s) já citam o requisito ajustes_prova_resolvidos ANTES da ida (esperado 0: o site 71º nem desenha essa chave). Algo mexeu no que não devia; leve ao coordenador."
  else
    anota_aviso "$LAP loja(s) usam o requisito ajustes_prova_resolvidos (informativo depois da ida: a VOLTA vai recusar enquanto houver loja usando; ver o README, 'Voltar')."
  fi
fi
[ "$(n gatilhos_prova_outros)" = "1" ] || anota_pare "modelo_prova_comentarios tem $(n gatilhos_prova_outros) gatilho(s) além dos 4 do pós-F (esperado 1: trg_colab_bump). Há gatilho desconhecido; leve ao coordenador."
# (6) segurança: nenhuma tabela de public sem RLS (em qualquer posição); em POS-IDA a segurança pós-ida inteira (modo completo)
if [ "$SIT" != "POS-IDA" ]; then
  [ "$(n seg_tabelas_sem_rls)" = "0" ] || anota_pare "há $(n seg_tabelas_sem_rls) tabela(s) de public SEM RLS (esperado 0): a segurança pós-ida não poderia fechar. Leve ao coordenador."
fi
if [ -z "$MODO" ] && [ "$SIT" = "POS-IDA" ]; then
  seguranca_pos_ida "$NORM" || anota_pare "a segurança pós-ida FALHOU (motivos acima, em PARE:)."
fi

if [ "$N_MOTIVOS" -gt 0 ]; then
  echo "PASSO 0 ($SIT): $N_MOTIVOS motivo(s) de PARE:"
  printf '%s' "$MOTIVOS"
  pare "$N_MOTIVOS motivo(s) de PARE (lista acima). Nada foi gravado; leve ao coordenador."
fi

# ── RESUMO HUMANO ──
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
echo "RESUMO DO PASSO 0:"
echo "  OK    71º no ar neste banco: $(n base71_objetos) objetos do 71º conferidos (nenhum fora do valor)."
echo "  OK    situação: $SIT (posição ${POS} da cadeia 0, 1, 2 e 4$( [ -z "$DIR" ] || echo "; sentido: $DIR" ); $(n objetos_do_deploy) objetos do pós-F conferidos)."
echo "  OK    as 4 funções do pós-F (2 redefinidas, 2 novas) com md5 de ANTES ou de DEPOIS; as funções de que ele depende (Dashboard de lead time, _exportar_exige, fn_audit, fila do kanban) conferidas."
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n modelo_prova_comentarios) comentário(s) de prova, $(n kanban_recalculo_fila) na fila de recálculo, $(n audit_log) na Auditoria; $LAP loja(s) com o requisito ajustes_prova_resolvidos."
[ -z "$AVISOS" ] || { echo "  AVISOS (não bloqueiam):"; printf '%s' "$AVISOS"; }
CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
TRAVAS_TXT="a ida pega só SHARE ROW EXCLUSIVE breve em modelo_prova_comentarios (999940; espera no máximo 1,5 s e tenta 3 vezes; nada mais de tabela) e a 999950 só mexe em catálogo; qualquer horário serve"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). $TRAVAS_TXT."
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min. (Lembrete: $TRAVAS_TXT.)"
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT posicao=$POS | lojas=$(n lojas) modelos=$(n modelos) modelo_prova_comentarios=$(n modelo_prova_comentarios) kanban_recalculo_fila=$(n kanban_recalculo_fila) audit_log=$(n audit_log) lojas_ajustes_prova=$LAP"
case "$SIT" in
  PRE-IDA)   echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  MEIO-IDA)
    case "$DIR" in
      volta) echo "  => VOLTA NO MEIO (a 999950 já saiu, a 999940 ainda não): rode ./volta.sh de novo (continua de onde parou)." ;;
      *)     echo "  => IDA NO MEIO ($POS de $POS_BANCO migrations): rode ./ida.sh de novo (continua de onde parou) — ou ./volta.sh, se o coordenador mandar." ;;
    esac ;;
  POS-IDA)   echo "  => BANCO PRONTO: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → conferências do README (recarregar as abas)." ;;
  VOLTOU)    echo "  => VOLTA FEITA (só com _down: NEUTRO; os 4 gatilhos ficam, as 2 funções redefinidas voltam ao texto de antes, a RPC do SLA some). Ida de novo por cima é DECISÃO DO COORDENADOR (README, 'Depois de uma volta')." ;;
esac
