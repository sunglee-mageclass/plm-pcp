#!/usr/bin/env bash
# DEPLOY DO MURAL — VOLTA (LIFO fixa, retomável; NUNCA roda _down_drop).
# Ordem fixa:
#   1) VOLTAR O SITE NO CLOUDFLARE PARA O 67º (4364e4c4-fc4f-4900-a057-1832d91cbd7c)  — o site novo chama as funções do Mural
#   2) 990000_down → 980000_down → 970000_down → 960000_down → 950000_down → 940000_down
# O que FICA depois da volta: tabelas do Mural, as linhas e as fotos (nada é apagado); as funções viram "neutras" (recusam).
# O que SE PERDE: só o TAMANHO dos adesivos (990000_down apaga as colunas largura/altura). O kit grava um CSV antes.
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
estados=""; for k in $ORDEM_DEPLOY; do estados="$estados $k=$(resultado "$EST" "m$k")"; done
echo "Estado atual: situacao=$SIT | alvo=$(db_alvo_seguro "$DB")"
echo "  migrations:${estados}"
echo "A volta fará: SITE voltar ao 67º ($VERSAO_67) -> LIFO ($CHAVES_LIFO)."
echo "Nota: *_down_drop.sql NÃO são executados: as tabelas, as linhas e as fotos do Mural FICAM; só as funções viram neutras."
if [ "$(resultado "$EST" m990000)" = "DEPOIS" ]; then
  echo "AVISO: a volta do 990000 APAGA o tamanho dos adesivos ($(resultado "$EST" mural_adesivos_com_tamanho) adesivo(s) com tamanho hoje); o kit grava um CSV (id, largura, altura) antes. O resto do adesivo não muda."
fi
case "$SIT" in
  VOLTOU|PRE-IDA) echo "Nada a voltar neste banco (situação $SIT)." ;;
esac

if [ "$AUTO_SIM" = "0" ]; then
  ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""
  [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }
fi

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"

# 1) Site voltar ao 67º
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
elif [ "$SITE_PAINEL" = "1" ]; then
  echo; echo "Volte o site no painel Cloudflare para o 67º ($VERSAO_67)."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 67º no ar: " s || s=""
    [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site."
  fi
else
  echo; echo "== conferindo site no Cloudflare (precisa estar no 67º: $VERSAO_67) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    if [ "$VERSAO_ATIVA" = "$VERSAO_67" ]; then
      echo "OK: site no ar voltou ao 67º ($VERSAO_67)."
      break
    fi
    echo "Site ativo ainda é $VERSAO_ATIVA (esperado 67º $VERSAO_67)."
    echo "Rode em outro terminal:"
    echo "  cd \"$ROOT\" && npx wrangler rollback $VERSAO_67 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio com KIT_ENSAIO_VERSAO_ATIVA_ARQ, versão ativa não é $VERSAO_67"
    r=""; read -r -p "Pressione Enter para conferir de novo (ou digite PARAR): " r || r=""
    [ "$r" != "PARAR" ] || die "parado pelo operador no passo do site."
  done
fi

# 2) LIFO das 6 migrations (cada _down: sem trava de tabela, exceto 990000_down em mural_adesivos e 970000_down em mural_pedidos_troca)
for k in $CHAVES_LIFO; do
  n="$(nome_mig "$k")"
  est="$(resultado "$EST" "m$k")"
  # Migration que a ida NÃO aplicou (ANTES) ou que já está neutra (NEUTRO, só 940–970): não roda o _down dela.
  # (Sem isto, o _down criaria funções neutras num banco que nunca as teve e o Passo 0 leria INESPERADO.)
  case "$est" in
    ANTES)  echo "── ${n}_down: pulado (esta migration não está aplicada; estado ANTES)."; continue ;;
    NEUTRO) echo "── ${n}_down: pulado (já está neutra; estado NEUTRO)."; continue ;;
  esac
  if [ "$k" = "990000" ]; then
    # O ÚNICO _down que perde dado: guarda o tamanho dos adesivos ANTES (arquivo só do dono: umask 077).
    CSV="$BKP_RAIZ/mural-tamanhos-adesivos-$(date +%Y%m%d-%H%M%S).csv"
    if [ "$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -c "SELECT to_regclass('public.mural_adesivos') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='mural_adesivos' AND column_name IN ('largura','altura'))")" = "t" ]; then
      PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -v ON_ERROR_STOP=1 -c "\\copy (SELECT id, largura, altura FROM public.mural_adesivos WHERE largura IS NOT NULL OR altura IS NOT NULL ORDER BY id) TO '$CSV' WITH (FORMAT csv, HEADER true)" \
        || die "não consegui gravar o CSV dos tamanhos dos adesivos (nada foi desfeito ainda). Log: $LOG"
      chmod 600 "$CSV"
      echo "── tamanhos dos adesivos guardados em $CSV ($(($(wc -l < "$CSV") - 1)) linha(s)). O 990000_down vai APAGAR as colunas."
    else
      echo "── (a tabela/colunas de tamanho não existem: nada para guardar)"
    fi
  fi
  if [ "$k" = "980000" ]; then
    PSL="$(resultado "$EST" mural_pedidos_pendentes_sem_lancamento)"
    case "$PSL" in ""|*[!0-9]*) PSL="?" ;; esac
    if [ "$PSL" != "0" ]; then
      echo "── AVISO: $PSL pedido(s) de troca PENDENTE(S) sem lançamento de destino. Com o texto da 960000 a aprovação deles manteria a data antiga do card (aviso 'sem_data_no_destino'); como o Mural volta neutro, ninguém os decide até a nova ida. Os pedidos ficam na tabela (nada é apagado)."
    fi
  fi
  confere_file_pin "supabase/rollback/${n}_down.sql"
  aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
  echo "── ${n}_down aplicado."
done

EST2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST2"; die "erro lendo estado final da volta. Log: $LOG"; }
SIT2="$(resultado "$EST2" situacao)"
case "$SIT2" in
  VOLTOU|PRE-IDA) ;;
  *) mostra_falha_passo0 "$EST2"; die "após a volta o estado ficou '$SIT2' (esperado VOLTOU ou PRE-IDA). Log: $LOG" ;;
esac
estados2=""; for k in $ORDEM_DEPLOY; do estados2="$estados2 $k=$(resultado "$EST2" "m$k")"; done
echo
echo "=== VOLTA DO DEPLOY DO MURAL CONCLUÍDA ==="
echo "Estado final: situacao=$SIT2 |${estados2} | log: $LOG"
echo "Nota: tabelas, linhas e fotos do Mural ficaram; as funções estão neutras (nenhum _down_drop rodou). Nova ida reaplica por cima (./ida.sh)."
