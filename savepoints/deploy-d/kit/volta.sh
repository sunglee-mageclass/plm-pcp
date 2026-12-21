#!/usr/bin/env bash
# DEPLOY D — VOLTA (LIFO fixa, retomável; nunca roda _down_drop).
# Ordem fixa:
#   1) VOLTAR O SITE NO CLOUDFLARE PARA O 66º (e40f8812-a084-491b-9253-6a090e38b366)
#   2) 930000_down → 920000_down → 910000_down → 900000_down
# Uso: ./volta.sh [--site-voltou-no-painel] [--local-copia <nome_do_banco>] [--sim (só em KIT_ENSAIO=1)]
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

EST="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST"; die "não consegui ler o estado do banco."; }
SIT="$(resultado "$EST" situacao)"
echo "Estado atual: situacao=$SIT | alvo=$(db_alvo_seguro "$DB")"
echo "A volta fará: SITE voltar ao 66º ($VERSAO_66) -> LIFO ($CHAVES_LIFO)."
echo "Nota: *_down_drop.sql NÃO são executados (gatilhos aditivos ficam neutralizados, sem apagar dados)."

if [ "$AUTO_SIM" = "0" ]; then
  ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""
  [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }
fi

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"

# 1) Site voltar ao 66º (e40f8812-a084-491b-9253-6a090e38b366)
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
elif [ "$SITE_PAINEL" = "1" ]; then
  echo; echo "Volte o site no painel Cloudflare para o 66º ($VERSAO_66)."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 66º no ar: " s || s=""
    [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site."
  fi
else
  echo; echo "== conferindo site no Cloudflare (precisa estar no 66º: $VERSAO_66) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    if [ "$VERSAO_ATIVA" = "$VERSAO_66" ]; then
      echo "OK: site no ar voltou ao 66º ($VERSAO_66)."
      break
    fi
    echo "Site ativo ainda é $VERSAO_ATIVA (esperado 66º $VERSAO_66)."
    echo "Rode em outro terminal:"
    echo "  cd \"$ROOT\" && npx wrangler rollback $VERSAO_66 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio com KIT_ENSAIO_VERSAO_ATIVA_ARQ, versão ativa não é $VERSAO_66"
    r=""; read -r -p "Pressione Enter para conferir de novo (ou digite PARAR): " r || r=""
    [ "$r" != "PARAR" ] || die "parado pelo operador no passo do site."
  done
fi

# 2) LIFO das 4 migrations do Deploy D (todas as _down são só catálogo, sem trava de tabela)
for k in $CHAVES_LIFO; do
  n="$(nome_mig "$k")"
  # Migration que a ida NÃO chegou a aplicar (estado ANTES no início da volta): não roda o _down dela.
  # (Sem isto, o _down da 920000 criaria as 2 funções neutras num banco que nunca as teve e o Passo 0
  # passaria a ler o estado como INESPERADO, travando passo0/ida/portão — achado I-1 da revisão de 21/dez.)
  if [ "$(resultado "$EST" "m$k")" = "ANTES" ]; then
    echo "── ${n}_down: pulado (a ida não tinha aplicado esta migration; estado ANTES)."
    continue
  fi
  confere_file_pin "supabase/rollback/${n}_down.sql"
  aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
done

EST2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST2"; die "erro lendo estado final da volta. Log: $LOG"; }
SIT2="$(resultado "$EST2" situacao)"
case "$SIT2" in
  VOLTOU|PRE-IDA) ;;
  *) mostra_falha_passo0 "$EST2"; die "após a volta o estado ficou '$SIT2' (esperado VOLTOU ou PRE-IDA). Log: $LOG" ;;
esac
echo
echo "=== VOLTA DO DEPLOY D CONCLUÍDA ==="
echo "Estado final: situacao=$SIT2 | log: $LOG"
echo "Nota: gatilhos aditivos (910000/920000) foram neutralizados sem apagar dados (nenhum _down_drop rodou)."
