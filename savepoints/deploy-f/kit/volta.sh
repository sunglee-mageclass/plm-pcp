#!/usr/bin/env bash
# DEPLOY F (71º) — VOLTA (LIFO, retomável). Lê o estado (passo0.sh --volta) e desfaz as migrations VIVAS, da última para a primeira:
#   1) SITE volta ao 70º (wrangler rollback 1996f72a…) — o kit confere a versão ativa e espera (se o site novo nem chegou a ser publicado, já está no 70º e segue)
#   2) 999930_down → 999920_down → 999910_down → 999900_down  (FREIO: gatilhos viram passa-direto, funções novas ficam sem efeito, textos das funções antigas voltam)
# NENHUM dado se perde: os `_down` trocam texto de função/regra e freiam gatilhos; a tabela producao_cq_pcp, as colunas cq_pcp_* e o conteúdo FICAM (só os `_down_drop`
# opcionais, faxina/ensaio, apagariam — e o kit NUNCA os roda). O plano é "as migrations vivas, em LIFO": não depende do sentido (volta no meio ou re-ida no meio).
# O 999500 (guardas do kanban, só `M`) NÃO tem volta neste kit: não roda na ida.
# Uso: ./volta.sh [--site-voltou-no-painel] [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

SITE_PAINEL=0; AUTO_SIM=0
while [ $# -gt 0 ]; do
  case "$1" in
    --site-voltou-no-painel) SITE_PAINEL=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./volta.sh [--site-voltou-no-painel] [--local-copia <nome_do_banco>]" ;;
  esac
done
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só em modo ensaio"

db_init
kit_trava_escrita "volta.sh"
pins_ok
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
PROG="$BKP_RAIZ/$VOLTA_PROG_NOME"; IDA_PROG="$BKP_RAIZ/$IDA_PROG_NOME"

EST="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST"; die "não consegui ler o estado do banco."; }
SIT="$(resultado "$EST" situacao)"; POS="$(resultado "$EST" posicao)"
echo "Estado atual: situacao=$SIT posicao=$POS sentido=$(resultado "$EST" direcao) | alvo=$(db_alvo_seguro "$DB")"

# ── PLANO (lista de chaves a desfazer, na ordem) ──
PLANO=""
case "$SIT" in
  PRE-IDA|VOLTOU) echo "Nada a voltar neste banco (situação $SIT)."; rm -f "$PROG"; exit 0 ;;
  MEIO-IDA|POS-IDA|VOLTANDO)
    i="$(vivas_da_pos "$POS")"; while [ "$i" -ge 1 ]; do PLANO="$PLANO $(chave_da_pos "$i")"; i=$((i - 1)); done ;;
  INESPERADO)
    # Só continua uma volta que ESTE kit começou (arquivo de andamento do mesmo banco/modo). Sem o arquivo: PARE.
    [ -f "$PROG" ] && marcador_confere "$PROG" "$(modo_atual)" "$(alvo_para_marca)" \
      || die "estado INESPERADO e nenhuma volta deste kit em andamento neste banco: avise o coordenador (mais perto: $(resultado "$EST" cadeia_mais_perto)). Nada foi feito."
    FEITOS="$(sed -n 's/^feito //p' "$PROG" | tr '\n' ' ')"
    for k in $(sed -n 's/^plano //p' "$PROG" | head -1); do case " $FEITOS " in *" $k "*) ;; *) PLANO="$PLANO $k" ;; esac; done
    echo "Retomando a volta registrada em $PROG (já feitos: ${FEITOS:-nenhum})." ;;
  *) die "situação '$SIT' inesperada." ;;
esac
PLANO="${PLANO# }"
[ -n "$PLANO" ] || { echo "Nada a voltar."; rm -f "$PROG"; exit 0; }
if [ "$SIT" != "INESPERADO" ]; then
  # a volta passa a mandar no sentido: o arquivo de ida (se sobrou) sai
  rm -f "$IDA_PROG"
  printf 'modo %s\nalvo %s\nplano %s\niniciada %s (situacao %s posicao %s)\n' "$(modo_atual)" "$(alvo_para_marca)" "$PLANO" "$(date '+%Y-%m-%d %H:%M:%S')" "$SIT" "$POS" > "$PROG"; chmod 600 "$PROG"
fi
echo "A volta fará (nesta ordem): SITE no 70º ($VERSAO_70) →$(for k in $PLANO; do printf ' %s' "$(basename "$(arq_volta "$k")" .sql | sed 's/^20261231//')"; done)"
echo "Nenhum dado se perde: a tabela producao_cq_pcp e as colunas cq_pcp_* FICAM (os _down só freiam gatilhos e devolvem o texto das funções antigas). Os _down_drop NUNCA rodam pelo kit."
if [ "$AUTO_SIM" = "0" ]; then ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""; [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }; fi

roda_down() {
  local k="$1" rel; rel="$(arq_volta "$k")"
  confere_file_pin "$rel"
  aplica_sql "$ROOT/$rel" "$(basename "$rel" .sql)" "$LOG"; rm -f "$LOG_ULTIMO"
  printf 'feito %s\n' "$k" >> "$PROG"
}
site_no_70() {
  if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"; return 0; fi
  if [ "$SITE_PAINEL" = "1" ]; then
    echo; echo "Volte o site no painel Cloudflare para o 70º ($VERSAO_70)."
    if [ "$AUTO_SIM" = "0" ]; then s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 70º no ar: " s || s=""; [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site (retomável: ./volta.sh)."; fi
    return 0
  fi
  echo; echo "== conferindo o site no Cloudflare (precisa estar no 70º: $VERSAO_70) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    [ "$VERSAO_ATIVA" != "$VERSAO_70" ] || { echo "OK: o site no ar é o 70º."; return 0; }
    echo "Site ativo ainda é $VERSAO_ATIVA. Rode em outro terminal:  cd \"$ROOT\" && npx wrangler rollback $VERSAO_70 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio, versão ativa simulada não é a do 70º"
    r=""; read -r -p "Enter para conferir de novo (ou PARAR): " r || r=""; [ "$r" != "PARAR" ] || die "parado no passo do site (retomável: ./volta.sh)."
  done
}

# 1) site primeiro (o servidor novo grava o CQ do PCP e depende das RPCs; o 70º não conhece nada disso)
site_no_70
# 2) os _down, LIFO
for k in $PLANO; do
  echo; echo "── $(basename "$(arq_volta "$k")" .sql)"
  roda_down "$k"
done

EST2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST2"; die "erro lendo o estado final da volta. Log: $LOG"; }
SIT2="$(resultado "$EST2" situacao)"
case "$SIT2" in
  VOLTOU) ;;
  INESPERADO) echo "AVISO: o estado final não é um ponto da cadeia (esperado quando a volta começou no MEIO da ida: os estados intermediários não estão no estados.tsv). Todos os _down do plano rodaram sem recusa." ;;
  *) mostra_falha_passo0 "$EST2"; die "depois da volta o estado ficou '$SIT2' (esperado VOLTOU). Log: $LOG" ;;
esac
mv -f "$PROG" "$PROG.concluida-$(date +%Y%m%d-%H%M%S)"
echo
echo "=== VOLTA DO DEPLOY F CONCLUÍDA (situação $SIT2) === log: $LOG"
echo "Banco: funções antigas no texto do 70º; gatilhos do F em FREIO (passa-direto); tabela producao_cq_pcp e colunas cq_pcp_* ficam; funções novas sem efeito. Nenhum dado se perdeu."
echo "Ida de novo por cima: decisão do coordenador (./ida.sh --re-ida; README, 'Depois de uma volta')."
