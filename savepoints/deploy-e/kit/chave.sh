#!/usr/bin/env bash
# DEPLOY E (70º) — CHAVE (20261231999890_seg_b_vinculo_so_rpc): o ÚLTIMO passo da ida, DEPOIS do site novo no ar, conferido, e de TODAS as abas recarregadas.
# Tira de `authenticated` o UPDATE da coluna modelo_id em produtos_acabados/produtos_importados (ligar produto a card passa a ser só pela RPC do site novo).
# Aba ANTIGA (site 69º) que tentar criar produto pelo Sheet depois da chave recebe "não deu para confirmar se foi ligado" e deixa produto sem card: por isso recarregar.
# Exige: banco em POS-IDA, site no ar ≠ 69º e IGUAL ao marcador gravado pelo ./portao-site.sh --no-ar. Só catálogo (GRANT/REVOKE), sem trava de dado.
# Uso: ./chave.sh [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
AUTO_SIM=0
while [ $# -gt 0 ]; do
  case "$1" in
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./chave.sh [--local-copia <nome_do_banco>]" ;;
  esac
done
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só em modo ensaio"
db_init
kit_trava_escrita "chave.sh"
pins_ok

SAIDA="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo. Nada foi aplicado."; }
SIT="$(resultado "$SAIDA" situacao)"
case "$SIT" in
  POS-CHAVE) echo "A chave JÁ está aplicada (POS-CHAVE). Nada a fazer."; exit 0 ;;
  POS-IDA) ;;
  *) die "banco em '$SIT' (a chave só entra com o banco em POS-IDA, depois do site novo). Nada foi aplicado." ;;
esac
[ "$(resultado "$SAIDA" m999800)" = "DEPOIS" ] || die "banco em POS-IDA mas a 999800 está ANTES (tabela _bkp_ aberta): rode ./ida.sh (reaplica a 999800) antes da chave. Nada foi aplicado."

echo "== site no ar: tem de ser o NOVO (≠ 69º) e o mesmo do marcador do portão (--no-ar) =="
le_versao_ativa "$(dir_wrangler)"
confere_site_novo_no_ar
M="$BKP_RAIZ/$SITE_NO_AR_ARQ_NOME"
[ -f "$M" ] || die "falta $M: rode ./portao-site.sh --no-ar --versao <ID> depois de publicar o site. Nada foi aplicado."
marcador_confere "$M" "$(modo_atual)" "$(alvo_para_marca)" || die "o marcador $M é de outro banco/modo. Nada foi aplicado."
[ "$(sed -n 's/^versao_no_ar //p' "$M" | head -1)" = "$VERSAO_ATIVA" ] || die "o site ativo ($VERSAO_ATIVA) não é o conferido pelo portão ($(sed -n 's/^versao_no_ar //p' "$M" | head -1)). Nada foi aplicado."
echo "OK: site novo no ar = $VERSAO_ATIVA (conferido pelo portão)."

echo
echo "ANTES DA CHAVE: (1) as conferências do README ('Para o dono', passo 4) estão OK; (2) TODAS as abas abertas do sistema foram recarregadas (Cmd+Shift+R),"
echo "inclusive de outras pessoas. Aba antiga que criar produto pelo Sheet depois da chave deixa o produto sem card."
if [ "$AUTO_SIM" = "1" ]; then echo "   [ENSAIO --sim] confirmando: CHAVE"; else
  ok=""; read -r -p "Digite CHAVE para aplicar a 999890: " ok || ok=""; [ "$ok" = "CHAVE" ] || { echo "parado por você. Nada foi aplicado."; exit 1; }
fi
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/chave-$(date +%Y%m%d-%H%M%S).log"
n="$(nome_mig 999890)"
confere_file_pin "supabase/migrations/$n.sql"
aplica_sql "$MIG/$n.sql" "$n" "$LOG"; rm -f "$LOG_ULTIMO"
SAIDA="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "a chave foi gravada, mas a releitura falhou: rode ./passo0.sh e avise o coordenador. Log: $LOG"; }
[ "$(resultado "$SAIDA" situacao)" = "POS-CHAVE" ] || die "depois da chave a situação ficou '$(resultado "$SAIDA" situacao)' (esperado POS-CHAVE). Log: $LOG"
echo
echo "=== OK: CHAVE APLICADA (POS-CHAVE). DEPLOY E COMPLETO NO BANCO. === (levou ${DURACAO_ULTIMA} s; log $LOG)"
echo "Falta: o roteiro do README depois do deploy (inclui repetir a prova P2b no ar)."
