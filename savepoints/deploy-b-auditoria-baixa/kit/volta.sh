#!/usr/bin/env bash
# DEPLOY B — VOLTA (LIFO fixa, retomável; 600000 mantida por D2; nunca roda _down_drop).
# Ordem fixa:
#   1) 690000_down (se LIGADA)
#   2) VOLTAR O SITE NO CLOUDFLARE PARA O 64º (52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29)
#   3) 700000_down → 680000_down → 670000_down → 660000_down → 640000_down → 630000_down → 650000_down → 620000_down → 610000_down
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
echo "A volta fará: 690000_down (se ativa) -> SITE voltar ao 64º ($VERSAO_64) -> LIFO ($CHAVES_LIFO)."
echo "Nota: 600000 permanece ativa (D2) e *_down_drop.sql NÃO são executados."

if [ "$AUTO_SIM" = "0" ]; then
  ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""
  [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }
fi

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"

# 1) 690000_down primeiro
if [ "$(resultado "$EST" m690000)" = "DEPOIS" ]; then
  n690="$(nome_mig 690000)"
  confere_file_pin "supabase/rollback/${n690}_down.sql"
  aplica_sql "$ROLL/${n690}_down.sql" "${n690}_down" "$LOG"; rm -f "$LOG_ULTIMO"
else
  echo "(690000 já está em ANTES: pulo)"
fi

# 2) Site voltar ao 64º (52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29)
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
elif [ "$SITE_PAINEL" = "1" ]; then
  echo; echo "Volte o site no painel Cloudflare para o 64º ($VERSAO_64)."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 64º no ar: " s || s=""
    [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site (690000 já desligada)."
  fi
else
  echo; echo "== conferindo site no Cloudflare (precisa estar no 64º: $VERSAO_64) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    if [ "$VERSAO_ATIVA" = "$VERSAO_64" ]; then
      echo "OK: site no ar voltou ao 64º ($VERSAO_64)."
      break
    fi
    echo "Site ativo ainda é $VERSAO_ATIVA (esperado 64º $VERSAO_64)."
    echo "Rode em outro terminal:"
    echo "  cd \"$ROOT\" && npx wrangler rollback $VERSAO_64 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio com KIT_ENSAIO_VERSAO_ATIVA_ARQ, versão ativa não é $VERSAO_64"
    r=""; read -r -p "Pressione Enter para rechecked (ou digite PARAR): " r || r=""
    [ "$r" != "PARAR" ] || die "parado pelo operador no passo do site (690000 já desligada)."
  done
fi

# 3) LIFO das migrations da ida (600000 permanece por D2)
for k in $CHAVES_LIFO; do
  n="$(nome_mig "$k")"
  confere_file_pin "supabase/rollback/${n}_down.sql"
  aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
done

EST2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST2"; die "erro lendo estado final da volta. Log: $LOG"; }
echo
echo "=== VOLTA DO DEPLOY B CONCLUÍDA ==="
echo "Estado final: situacao=$(resultado "$EST2" situacao) | log: $LOG"
echo "Nota: 600000 mantida (D2); colunas/tabelas/gatilhos/índices aditivos ficaram inertes (nenhum _down_drop rodou)."
