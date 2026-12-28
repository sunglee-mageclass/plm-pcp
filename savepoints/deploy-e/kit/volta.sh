#!/usr/bin/env bash
# DEPLOY E (70º) — VOLTA (LIFO, retomável). Lê a POSIÇÃO na cadeia (passo0.sh --volta) e desfaz do último passo aplicado para trás:
#   1) 999890_down (se a chave está aplicada) — ANTES do site: o site 69º liga produto por UPDATE direto da coluna modelo_id
#   2) SITE volta ao 69º (wrangler rollback 45dc2f7e…) — o kit confere a versão ativa e espera
#   3) 999808_down … 999801_down (FREIO: os gatilhos viram passa-direto; a 999800 NÃO tem volta executável: reabrir _bkp_ devolveria o furo)
#   4) [--desfazer-acerto: _e2_grade_acerto_desfazer() com SET LOCAL app.confirmo_acerto_e2='sim' na MESMA transação — SÓ por ordem do dono]
#   5) 999760_down … 999710_down → 999700_down → 999600_down … 993000_down (998900 e 999000 só têm _down_drop: é ele que roda; arq_volta, lib-kit.sh)
# NENHUM dado se perde: os `_down` trocam texto de função/regra e apagam funções/gatilhos novos; a tabela de backup do acerto FICA. O acerto da E2 (grades)
# só é desfeito com --desfazer-acerto. Os outros `_down_drop` (faxina) NUNCA rodam pelo kit.
# Volta de emergência do LACRADO com a 999740 viva: README, "Volta" (precisa do FREIO 510000 E do _down da 480000, ou a volta da (d) primeiro).
# Uso: ./volta.sh [--desfazer-acerto] [--site-voltou-no-painel] [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

SITE_PAINEL=0; AUTO_SIM=0; DESFAZER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --site-voltou-no-painel) SITE_PAINEL=1; shift ;;
    --desfazer-acerto) DESFAZER=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./volta.sh [--desfazer-acerto] [--site-voltou-no-painel] [--local-copia <nome_do_banco>]" ;;
  esac
done
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só em modo ensaio"

db_init
kit_trava_escrita "volta.sh"
pins_ok
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
PROG="$BKP_RAIZ/volta-em-andamento.txt"

EST="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST"; die "não consegui ler o estado do banco."; }
SIT="$(resultado "$EST" situacao)"; POS="$(resultado "$EST" posicao)"
echo "Estado atual: situacao=$SIT posicao=$POS | alvo=$(db_alvo_seguro "$DB")"

# A decisão de desfazer o acerto é tomada no INÍCIO da volta e fica gravada no arquivo de andamento: o 999760_down apaga
# _e2_grade_acerto_desfazer(), então uma retomada com a opção trocada perderia (ou faria) o desfazer em silêncio. Retomada = mesma opção.
case "$SIT" in VOLTANDO|INESPERADO)
  if [ -f "$PROG" ] && marcador_confere "$PROG" "$(modo_atual)" "$(alvo_para_marca)"; then
    DA_GRAVADO="$(sed -n 's/^desfazer_acerto //p' "$PROG" | head -1)"
    [ -z "$DA_GRAVADO" ] || [ "$DA_GRAVADO" = "$DESFAZER" ] || die "esta volta começou $( [ "$DA_GRAVADO" = 1 ] && echo COM || echo SEM ) --desfazer-acerto ($PROG): rode ./volta.sh $( [ "$DA_GRAVADO" = 1 ] && echo '--desfazer-acerto ' )de novo, com a MESMA opção. Nada foi feito."
  fi ;;
esac

# ── PLANO (lista de chaves a desfazer, na ordem) ──
PLANO=""
case "$SIT" in
  PRE-IDA|VOLTOU) echo "Nada a voltar neste banco (situação $SIT)."; rm -f "$PROG"; exit 0 ;;
  MEIO-IDA|POS-IDA|POS-CHAVE)
    i="$POS"; while [ "$i" -ge 1 ]; do PLANO="$PLANO $(chave_da_pos "$i")"; i=$((i - 1)); done ;;
  VOLTANDO)
    j=$((POS - N_CADEIA)); i=0; for k in $CHAVES_LIFO; do i=$((i + 1)); [ "$i" -le "$j" ] || PLANO="$PLANO $k"; done ;;
  INESPERADO)
    # Só continua uma volta que ESTE kit começou (arquivo de andamento do mesmo banco/modo): ex.: volta a partir do MEIO da ida, cujos estados
    # intermediários não estão no estados.tsv. Sem o arquivo: PARE.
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
  printf 'modo %s\nalvo %s\nplano %s\ndesfazer_acerto %s\niniciada %s (situacao %s posicao %s)\n' "$(modo_atual)" "$(alvo_para_marca)" "$PLANO" "$DESFAZER" "$(date '+%Y-%m-%d %H:%M:%S')" "$SIT" "$POS" > "$PROG"
fi
TEM_CHAVE=""; case " $PLANO " in *" 999890 "*) TEM_CHAVE=" 999890_down →" ;; esac
echo "A volta fará (nesta ordem):$TEM_CHAVE SITE no 69º ($VERSAO_69) →$(for k in $PLANO; do [ "$k" = 999890 ] || printf ' %s' "$(basename "$(arq_volta "$k")" .sql | sed 's/^20261231//')"; [ "$k" != 999760 ] || [ "$DESFAZER" = 0 ] || printf ' [antes dele: desfazer do acerto]'; done)"
echo "Nenhum dado se perde. O acerto da E2 (grades) $( [ "$DESFAZER" = 1 ] && echo 'SERÁ desfeito (--desfazer-acerto, ordem do dono)' || echo 'NÃO é desfeito (só com --desfazer-acerto, por ordem do dono)')."
echo "A 999800 (tabelas _bkp_ fechadas) fica: não tem volta executável."
if [ "$AUTO_SIM" = "0" ]; then ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""; [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }; fi

roda_down() {
  local k="$1" rel; rel="$(arq_volta "$k")"
  confere_file_pin "$rel"
  aplica_sql "$ROOT/$rel" "$(basename "$rel" .sql)" "$LOG"; rm -f "$LOG_ULTIMO"
  printf 'feito %s\n' "$k" >> "$PROG"
}
site_no_69() {
  if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"; return 0; fi
  if [ "$SITE_PAINEL" = "1" ]; then
    echo; echo "Volte o site no painel Cloudflare para o 69º ($VERSAO_69)."
    if [ "$AUTO_SIM" = "0" ]; then s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 69º no ar: " s || s=""; [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site (retomável: ./volta.sh)."; fi
    return 0
  fi
  echo; echo "== conferindo o site no Cloudflare (precisa estar no 69º: $VERSAO_69) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    [ "$VERSAO_ATIVA" != "$VERSAO_69" ] || { echo "OK: o site no ar é o 69º."; return 0; }
    echo "Site ativo ainda é $VERSAO_ATIVA. Rode em outro terminal:  cd \"$ROOT\" && npx wrangler rollback $VERSAO_69 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio, versão ativa simulada não é a do 69º"
    r=""; read -r -p "Enter para conferir de novo (ou PARAR): " r || r=""; [ "$r" != "PARAR" ] || die "parado no passo do site (retomável: ./volta.sh)."
  done
}

# 1) chave primeiro (ANTES do site)
case " $PLANO " in *" 999890 "*) echo; echo "── 1) 999890_down (devolve o UPDATE de modelo_id ao site antigo; ANTES do site)"; roda_down 999890 ;; esac
# 2) site
site_no_69
# 3..5) o resto, LIFO
for k in $PLANO; do
  [ "$k" != "999890" ] || continue
  if [ "$k" = "999760" ] && [ "$DESFAZER" = "1" ]; then
    E2="$("$KIT/passo0.sh" --volta 2>&1)" || true
    if [ "$(resultado "$E2" acerto_bkp_linhas)" = "0" ] || [ "$(resultado "$E2" acerto_bkp_linhas)" = "AUSENTE" ]; then
      echo "(desfazer do acerto: o backup do acerto está vazio — nada a desfazer)"
    else
      echo; echo "── DESFAZER DO ACERTO DA E2 (ordem do dono): $(resultado "$E2" acerto_bkp_linhas) linha(s) no backup"
      roda_funcao_kit "_e2_grade_acerto_desfazer()" "BEGIN;
SET LOCAL app.confirmo_acerto_e2 = 'sim';
SET LOCAL lock_timeout = '3s';
SELECT * FROM public._e2_grade_acerto_desfazer();
COMMIT;" "$LOG"
      printf '%s\n' "$FUNC_SAIDA" | grep -v -E '^(BEGIN|SET|COMMIT)$' | cut -c1-300 | head -30
      echo "(o kit lê SÓ o motivo dos não desfeitos, acima; linhas não desfeitas ficam como estão — leve ao coordenador se houver)"
    fi
  fi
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
echo "=== VOLTA DO DEPLOY E CONCLUÍDA (situação $SIT2) === log: $LOG"
echo "Banco: funções e regras no texto do 69º; gatilhos das partes (b) em FREIO (passa-direto); funções novas sem uso. A 999800 fica. Nenhum dado se perdeu."
echo "Ida de novo por cima: decisão do coordenador (README, 'Depois de uma volta')."
