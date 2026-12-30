#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — VOLTA (LIFO, retomável). Lê o estado (passo0.sh --volta) e desfaz as migrations VIVAS, da última para a primeira:
#   0) ANTES DE TOCAR EM QUALQUER COISA: conta as lojas que usam o requisito `ajustes_prova_resolvidos` (4 colunas de tenant_config). Se houver 1 ou mais: PARE e explica
#      (a 999940_down recusa, e o requisito só sai pela Config da Loja do site NOVO). O kit NUNCA usa o override app.confirmo_volta_ajustes_prova nem o `_down_drop`.
#   1) SITE volta ao 71º (wrangler rollback 89071090…) — o kit confere a versão ativa e espera (se o site novo nem chegou a ser publicado, já está no 71º e segue)
#   2) 999950_down (apaga as 2 funções do SLA; nenhum dado a perder) → 999940_down (FREIO: as 2 funções redefinidas voltam ao texto de antes; os 4 gatilhos FICAM e não fazem mal)
# NENHUM dado se perde. O plano é "as migrations vivas, em LIFO": não depende do sentido (volta no meio ou re-ida no meio).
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
LAP="$(resultado "$EST" lojas_ajustes_prova)"
echo "Estado atual: situacao=$SIT posicao=$POS sentido=$(resultado "$EST" direcao) | lojas com o requisito ajustes_prova_resolvidos=$LAP | alvo=$(db_alvo_seguro "$DB")"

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
# REGRA R2 (revisão final): a 999940_down RECUSA enquanto alguma loja citar `ajustes_prova_resolvidos` (sem a chave no mapa o avaliador a daria como NÃO cumprida e a coluna do kanban que a
# exige travaria TODO card da loja; o kanban automático faria os cards recuarem em massa). Por isso o kit CONTA antes de mexer em qualquer coisa — site incluso. Contagem ilegível = PARE.
case "$LAP" in ""|*[!0-9]*) die "contagem de lojas com o requisito ajustes_prova_resolvidos ilegível ('$LAP'). NADA foi feito (nem o site, nem o banco)." ;; esac
case " $PLANO " in
  *" 999940 "*)
    if [ "$LAP" != "0" ]; then
      echo "Lojas que usam o requisito:"; grep '^LISTA loja_ajustes_prova ' <<<"$EST" | cut -c1-200 | head -10 || true
      echo "PARE: $LAP loja(s) usam o requisito 'ajustes_prova_resolvidos' (kanban_requisitos, revenda_kanban_requisitos, kanban_requisitos_excecoes ou explosao_requisitos)." >&2
      echo "  A volta desfaria a 999940, e sem a chave no mapa de permissão a coluna do kanban que a EXIGE passaria a travar TODO card dessa loja (e o kanban automático faria os cards recuarem em massa)." >&2
      echo "  NADA foi feito: nem o site voltou, nem o banco mudou. Opções (decisão do COORDENADOR, com o dono):" >&2
      echo "   (a) com o site NOVO ainda no ar: tirar o requisito na Config da Loja dessa(s) loja(s) (Kanban / Explosão: coluna que exige Ajustes resolvidos) e rodar ./volta.sh de novo;" >&2
      echo "   (b) deixar a 999940 VIVA (o site 71º funciona com ela; os 4 gatilhos e as 2 funções só reavaliam um card a mais) e voltar só o que o coordenador decidir à mão." >&2
      echo "  Se o site JÁ voltou ao 71º, o requisito não sai mais pela Config da Loja (o editor do 71º não desenha a chave e a preserva ao salvar): então vale a opção (b)." >&2
      echo "  O kit NÃO usa o override app.confirmo_volta_ajustes_prova (só serve para soltar e religar o freio dos obrigatórios, reaplicando a 999940 logo em seguida) nem o _down_drop." >&2
      exit 1
    fi ;;
esac
if [ "$SIT" != "INESPERADO" ]; then
  # a volta passa a mandar no sentido: o arquivo de ida (se sobrou) sai
  rm -f "$IDA_PROG"
  printf 'modo %s\nalvo %s\nplano %s\niniciada %s (situacao %s posicao %s)\n' "$(modo_atual)" "$(alvo_para_marca)" "$PLANO" "$(date '+%Y-%m-%d %H:%M:%S')" "$SIT" "$POS" > "$PROG"; chmod 600 "$PROG"
fi
echo "A volta fará (nesta ordem): SITE no 71º ($VERSAO_71) →$(for k in $PLANO; do printf ' %s' "$(basename "$(arq_volta "$k")" .sql | sed 's/^20261231//')"; done)"
echo "Nenhum dado se perde: o 999950_down só apaga as 2 funções do SLA (nenhum dado) e o 999940_down só devolve o texto das 2 funções redefinidas (os 4 gatilhos FICAM). O _down_drop e o override NUNCA rodam pelo kit."
if [ "$AUTO_SIM" = "0" ]; then ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""; [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }; fi

roda_down() {
  local k="$1" rel; rel="$(arq_volta "$k")"
  confere_file_pin "$rel"
  aplica_sql "$ROOT/$rel" "$(basename "$rel" .sql)" "$LOG"; rm -f "$LOG_ULTIMO"
  printf 'feito %s\n' "$k" >> "$PROG"
}
site_no_71() {
  if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"; return 0; fi
  if [ "$SITE_PAINEL" = "1" ]; then
    echo; echo "Volte o site no painel Cloudflare para o 71º ($VERSAO_71)."
    if [ "$AUTO_SIM" = "0" ]; then s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 71º no ar: " s || s=""; [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site (retomável: ./volta.sh)."; fi
    return 0
  fi
  echo; echo "== conferindo o site no Cloudflare (precisa estar no 71º: $VERSAO_71) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    [ "$VERSAO_ATIVA" != "$VERSAO_71" ] || { echo "OK: o site no ar é o 71º."; return 0; }
    echo "Site ativo ainda é $VERSAO_ATIVA. Rode em outro terminal:  cd \"$ROOT\" && npx wrangler rollback $VERSAO_71 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio, versão ativa simulada não é a do 71º"
    r=""; read -r -p "Enter para conferir de novo (ou PARAR): " r || r=""; [ "$r" != "PARAR" ] || die "parado no passo do site (retomável: ./volta.sh)."
  done
}

# 1) site primeiro (o site novo chama a RPC do SLA e mostra o requisito; o 71º não conhece nada disso: tirar as funções com o site novo no ar daria erro visível)
site_no_71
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
echo "=== VOLTA DO PÓS-F CONCLUÍDA (situação $SIT2) === log: $LOG"
echo "Banco: as 2 funções redefinidas no texto do 71º; a RPC do SLA por etapa apagada; os 4 gatilhos de modelo_prova_comentarios ficam (inofensivos). Nenhum dado se perdeu."
echo "Ida de novo por cima: decisão do coordenador (./ida.sh --re-ida; README, 'Depois de uma volta')."
