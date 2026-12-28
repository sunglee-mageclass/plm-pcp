#!/usr/bin/env bash
# DEPLOY E (70º) — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
# Uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]
#   (sem modo)  confere git + banco; em PRE-IDA roda também as 2 consultas da frente (seg_b_passo0 -v momento=antes e e2_grade_passo0). É o que a IDA exige.
#   --so-banco  só o passo0.sql (a ida usa depois de CADA migration)
#   --volta     só LÊ o estado (não trava em nada; a volta decide pela posição)
# O passo0.sql diz em que POSIÇÃO da cadeia o banco está (RESULTADO cadeia_casa); este script escolhe 1 posição (escolhe_pos, lib-kit.sh) e grava:
#   RESULTADO situacao  PRE-IDA | MEIO-IDA | POS-IDA | POS-CHAVE | VOLTANDO | VOLTOU | INESPERADO
#   RESULTADO posicao   0..66 (vazio se INESPERADO)
#   RESULTADO m<chave>  ANTES | DEPOIS | VOLTADA (por chave da cadeia) e m999800 ANTES | DEPOIS (tabelas _bkp_ sem RLS / com grant).
# O estados.tsv (de onde o passo0.sql tira o valor esperado de cada objeto em cada posição) é gerado no ensaio por ./gerar-estados.sh; README, "Passo 0".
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
NORM="$(printf '%s\n' "$OUT" | sed -E 's/^psql:[^:]+:[0-9]+: INFO:[[:space:]]+//; s/^INFO:[[:space:]]+//' | grep -E '^(RESULTADO|DIFERENCA) ' || true)"
for _k in base69_falhas base69_690000 objetos_do_deploy cadeia_casa cadeia_mais_perto bkp_tabelas bkp_sem_rls bkp_com_grant tabelas_sem_rls_fora_bkp \
          acerto_pendente acerto_pulados acerto_bkp_linhas lojas modelos produtos_acabados produtos_importados ocs_p_acabado_itens ocs_importado_itens audit_log \
          consultas_ativas transacoes_longas conexoes_abertas auditoria_15min auditoria_1h corvo460_citam_kanban_transicoes; do
  [ -n "$(resultado "$NORM" "$_k")" ] || pare "saída do Passo 0 sem RESULTADO '$_k'"
done

# ── posição, situação e estado de cada chave ──
POS="$(escolhe_pos "$(resultado "$NORM" cadeia_casa)")"
SIT="$(situacao_da_pos "$POS")"
EXTRA="RESULTADO situacao $SIT
RESULTADO posicao ${POS:-nenhuma}"
i=0
for k in $CADEIA; do
  i=$((i + 1))
  if [ -z "$POS" ]; then e="?"
  elif [ "$POS" -le "$POS_CHAVE" ]; then if [ "$i" -le "$POS" ]; then e="DEPOIS"; else e="ANTES"; fi
  else if [ "$i" -gt $((N_CADEIA - (POS - N_CADEIA))) ]; then e="VOLTADA"; else e="DEPOIS"; fi
  fi
  EXTRA="$EXTRA
RESULTADO m$k $e"
done
if [ "$(resultado "$NORM" bkp_sem_rls)" = "0" ] && [ "$(resultado "$NORM" bkp_com_grant)" = "0" ]; then M800="DEPOIS"; else M800="ANTES"; fi
EXTRA="$EXTRA
RESULTADO m999800 $M800"
NORM="$NORM
$EXTRA"
printf '%s\n' "$NORM"
echo

n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }
estados_txt() { local k s=""; for k in $ORDEM_DEPLOY; do s="$s $k=$(n "m$k")"; done; printf '%s' "${s# }"; }

if [ "$MODO" = "--volta" ]; then
  [ "$SIT" != "INESPERADO" ] || echo "AVISO (modo volta): o banco não casa com nenhuma posição da cadeia (mais perto: $(n cadeia_mais_perto) = posição:objetos diferentes). A volta.sh decide."
  VEREDITO_DADO=1
  echo "VEREDITO ok (modo volta). situacao=$SIT posicao=${POS:-nenhuma} | 999800=$M800"
  exit 0
fi

# ── TRAVAS ESTRITAS (cada uma PARA com exit 1) ──
if [ "$(n base69_falhas)" != "nenhuma" ] || [ "$(n base69_690000)" != "LIGADA" ]; then
  pare "o 69º (permissão própria do Mural) NÃO está inteiro neste banco (funções fora do texto do 69º: $(n base69_falhas); chave 690000: $(n base69_690000)). O Deploy E parte do 69º. Nada foi aplicado."
fi
if [ "$SIT" = "INESPERADO" ]; then
  echo "O banco não casa com NENHUM ponto da ida nem da volta do Deploy E. Mais perto: posição $(n cadeia_mais_perto) (posição:objetos diferentes). Diferenças:"
  grep '^DIFERENCA ' <<<"$NORM" | cut -c1-300 | head -30 || true
  pare "estado INESPERADO (objeto do Deploy E com texto que nenhum passo da ida/volta produz). Nada foi aplicado — avise o coordenador."
fi

# ── Em PRE-IDA (só no modo completo): as 2 consultas da frente, rodada de ANTES ──
# (28/dez, causa 3) As 2 consultas rodam SEMPRE por inteiro e mostram TODAS as linhas PARE/PARE-RT/ALERTA; cada motivo de PARE é só ANOTADO (MOTIVOS)
# e o veredito sai no fim: qualquer motivo = pare (exit 1, como antes). Fail-closed: erro de SQL/conexão, veredito fora do formato ou linha 1 da 5a
# diferente de "ok" também contam como motivo.
MOTIVOS=""; N_MOTIVOS=0
anota_pare() { MOTIVOS="${MOTIVOS}  PARE: $1
"; N_MOTIVOS=$((N_MOTIVOS + 1)); echo "PARE (anotado; as outras conferências continuam): $1"; }
# linhas-problema da e2 (saída alinhada; tira os espaços de cada coluna antes de cortar): md5 OUTRO, AUSENTE que não é função nova, e todo campo que começa por PARE
e2_linhas_problema() { printf '%s\n' "$CONS_SAIDA" | awk -F'|' '{ for (i = 1; i <= NF; i++) gsub(/^ +| +$/, "", $i); p = 0
    if ($1 == "2 md5" && ($5 == "OUTRO" || ($5 == "AUSENTE" && $4 != "nova"))) p = 1
    for (i = 1; i <= NF; i++) if ($i ~ /^PARE/) p = 1
    if (p) { s = $1; for (i = 2; i <= NF; i++) if ($i != "") s = s " | " $i; print s } }' | cut -c1-300 | head -40 || true; }
if [ -z "$MODO" ] && [ "$SIT" = "PRE-IDA" ]; then
  echo "== seg_b_passo0.sql -v momento=antes (parte b; só informativa, NÃO libera a 999800: a ida repete com momento=janela) =="
  roda_consulta "$SEGB_PASSO0_REL" antes
  if [ "$CONS_RC" != "0" ]; then
    printf '%s\n' "$CONS_SAIDA" | tail -n 15
    anota_pare "seg_b_passo0.sql (momento=antes) falhou com código $CONS_RC (erro de SQL/conexão)."
  else
    printf '%s\n' "$CONS_SAIDA" | grep -E '\| (PARE|PARE-RT|ALERTA|AVISO) *$' | cut -c1-260 | head -40 || true
    SB="$(segb_ultima)"; echo "$SB" | cut -c1-300
    case "$SB" in
      *"| PARE-RT") anota_pare "seg_b_passo0 (antes) = PARE-RT: algo do Realtime Authorization falta ou mudou; a 999805 é OBRIGATÓRIA neste deploy: PARE e chame o coordenador." ;;
      *"| PARE") anota_pare "seg_b_passo0 (antes) = PARE: a parte (b) recusaria. Leve o texto acima ao coordenador." ;;
      "- | VEREDITO | OK (rodada ANTES"*"| INFO") echo "OK    seg_b (antes): sem PARE." ;;
      *) anota_pare "seg_b_passo0 (antes): última linha fora do formato esperado (\"- | VEREDITO | OK (rodada ANTES … | INFO\")." ;;
    esac
  fi
  echo
  echo "== e2_grade_passo0.sql (parte d; rodada de ANTES; a ida repete com -v momento=pre710 logo antes da 999710) =="
  roda_consulta "$E2_PASSO0_REL" ""
  if [ "$CONS_RC" != "0" ]; then
    printf '%s\n' "$CONS_SAIDA" | tail -n 15
    anota_pare "e2_grade_passo0.sql falhou com código $CONS_RC (erro de SQL/conexão)."
  else
    e2_linhas_problema
    E2V="$(e2_veredito)"; echo "VEREDITO e2: $E2V"
    case "$E2V" in
      "OK so ANTES das partes"*|"OK: todas no ANTES"*) echo "OK    e2: ponto de partida certo." ;;
      *) anota_pare "e2_grade_passo0: veredito '$E2V' (esperado 'OK so ANTES das partes…' antes da ida). Leve ao coordenador." ;;
    esac
    L5A1="$(e2_5a_linha1)"
    if [ "$L5A1" = "ok" ]; then
      echo "OK    e2 5a linha 1: as 4 funções da conta de preço = texto da cópia local (a linha 22 vale)."
    else
      anota_pare "e2_grade_passo0, parte 5a linha 1: as 4 funções da conta de preço (_pa_/_imp_recomputar_precos_modelo_core, _imp_custo_landed, _integracao_campo_travado) NÃO têm o texto da cópia local ($L5A1): a conta do preço FECHADO (linha 22) não vale aqui. Nada foi gravado; leve ao coordenador."
    fi
  fi
  echo
  if [ "$N_MOTIVOS" -gt 0 ]; then
    echo "PASSO 0 (PRE-IDA): as 2 consultas rodaram por inteiro; $N_MOTIVOS motivo(s) de PARE:"
    printf '%s' "$MOTIVOS"
    pare "$N_MOTIVOS motivo(s) de PARE nas consultas da frente (lista acima; seg_b e e2 rodaram por inteiro). Nada foi gravado; leve ao coordenador."
  fi
fi

# ── RESUMO HUMANO ──
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
echo "RESUMO DO PASSO 0:"
echo "  OK    69º no ar neste banco: 17 funções no texto do 69º e a chave 690000 (Auditoria exige autor) LIGADA."
echo "  OK    situação: $SIT (posição ${POS} de 0..$POS_VOLTOU na cadeia; $(n objetos_do_deploy) objetos do Deploy E conferidos)."
echo "  INFO  999800 (tabelas _bkp_ fechadas): $M800 — $(n bkp_tabelas) tabela(s) _bkp_, $(n bkp_sem_rls) sem RLS, $(n bkp_com_grant) com grant a todos/anon/authenticated."
echo "  INFO  acerto da E2: $(n acerto_pendente) linha(s) 'acerta' pendente(s), $(n acerto_pulados) pulada(s), $(n acerto_bkp_linhas) no backup do acerto (AUSENTE = a 999760 ainda não entrou)."
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n produtos_acabados) Produto(s) Acabado(s), $(n produtos_importados) Importado(s), $(n ocs_p_acabado_itens)+$(n ocs_importado_itens) item(ns) de OC, $(n audit_log) na Auditoria."
echo "  INFO  (obrigação 6) funções que citam kanban_transicoes: $(n corvo460_citam_kanban_transicoes). Enquanto houver alguma, o _down_drop da 460000 (corvo) RECUSA (guarda _auditoria_numjson_ok); não afeta a ida nem a volta deste kit (o kit nunca roda aquele _down_drop)."
CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
TRAVAS_TXT="a ida pega ACCESS EXCLUSIVE (trava que para até leitura) em 23 tabelas de login/arquivos/ao vivo (auth, storage, realtime) nas 993000, 999803, 999804, 999807, 999808 e em 24 na 999805, e em modelos (995700, 999803), tenant_config (993000, 999700), produtos e itens de OC (999804, 999807, 999808); no ensaio cada migration levou 0,04 a 0,08 s sem disputa (travas.txt). Com disputa a migration desiste sozinha (55P03, nada muda) e o kit repete até 3 vezes."
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). $TRAVAS_TXT"
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min. (Lembrete: $TRAVAS_TXT)"
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT posicao=$POS | 999800=$M800 | lojas=$(n lojas) modelos=$(n modelos) produtos_acabados=$(n produtos_acabados) produtos_importados=$(n produtos_importados) audit_log=$(n audit_log)"
case "$SIT" in
  PRE-IDA)   echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  MEIO-IDA)  echo "  => IDA NO MEIO ($POS de $POS_BANCO migrations): rode ./ida.sh de novo (continua de onde parou) — ou ./volta.sh, se o coordenador mandar." ;;
  POS-IDA)   echo "  => BANCO PRONTO: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → conferências → ./chave.sh" ;;
  POS-CHAVE) echo "  => DEPLOY E COMPLETO (banco + chave). Falta só o roteiro de conferência do README." ;;
  VOLTANDO)  echo "  => VOLTA NO MEIO: rode ./volta.sh de novo (continua de onde parou)." ;;
  VOLTOU)    echo "  => VOLTA FEITA (só com _down: gatilhos em FREIO, funções novas inertes). Ida de novo por cima é DECISÃO DO COORDENADOR (README, 'Depois de uma volta')." ;;
esac
