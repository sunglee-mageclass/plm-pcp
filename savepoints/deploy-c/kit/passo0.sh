#!/usr/bin/env bash
# DEPLOY C — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
# Uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco>]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

MODO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --so-banco|--volta) [ -z "$MODO" ] || die "use apenas um modo (--so-banco ou --volta)"; MODO="$1"; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    *) die "uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco>]" ;;
  esac
done

VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; kit_limpa_pgpass; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
case "$MODO" in
  "")          preflight_git ;;
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "savepoints/deploy-c/kit/passo0.sql"; echo "MODO SO-BANCO: pin do passo0.sql conferido." ;;
  --volta)     [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO VOLTA: sem conferência de git." ;;
esac
echo

OUT="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -v ON_ERROR_STOP=1 -f "$PASSO0_SQL" 2>&1)" \
  || { printf '%s\n' "$OUT"; pare "não consegui ler o estado do banco (conexão? SQL?)"; }
# Normaliza prefixo `psql:...: INFO:  RESULTADO ...` para `RESULTADO ...`
NORM="$(printf '%s\n' "$OUT" | sed -E 's/^psql:[^:]+:[0-9]+: INFO:[[:space:]]+//; s/^INFO:[[:space:]]+//')"
printf '%s\n' "$NORM"
echo

SIT="$(resultado "$NORM" situacao)"
for _k in situacao ordem base65 base65_690000 base65_700000 base65_520000 fn_drifts modelos empresas cores_apelido audit_log lojas; do
  [ -n "$(resultado "$NORM" "$_k")" ] || pare "saída do Passo 0 sem RESULTADO '$_k'"
done
for _k in $ORDEM_DEPLOY; do
  [ -n "$(resultado "$NORM" "m$_k")" ] || pare "saída do Passo 0 sem RESULTADO 'm$_k'"
done

estados_txt() { local k s=""; for k in $ORDEM_DEPLOY; do s="$s $k=$(resultado "$NORM" "m$k")"; done; printf '%s' "${s# }"; }

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$NORM"; then
    echo "AVISO (modo volta): há linhas INESPERADO (não impedem a volta; volta.sh decide pelos RESULTADO)."
  fi
  VEREDITO_DADO=1
  echo "VEREDITO ok (modo volta). situacao=$SIT | $(estados_txt)"
  exit 0
fi

# ── TRAVAS ESTRITAS (cada uma PARA com exit 1) ──
B65="$(resultado "$NORM" base65)"
ORD="$(resultado "$NORM" ordem)"
if [ "$B65" != "OK" ]; then
  pare "o 65º Deploy (Deploy B) NÃO está completo/ligado neste banco (690000=$(resultado "$NORM" base65_690000), 700000=$(resultado "$NORM" base65_700000), 520000=$(resultado "$NORM" base65_520000), sku_deps=$(resultado "$NORM" base65_sku_deps)): o Deploy C EXIGE o 65º no ar com a 690000 LIGADA. Nada foi aplicado."
fi
if [ "$SIT" = "INESPERADO" ] || [ "$ORD" != "OK" ]; then
  echo "Linhas fora do esperado:"
  grep -E "INESPERADO|PARE" <<<"$NORM" | cut -c1-260 | head -30 || true
  pare "alguma migration ou função do Deploy C está fora do esperado (situação=$SIT, ordem=$ORD, fn_drifts=$(resultado "$NORM" fn_drifts)). Nada foi aplicado."
fi

# ── RESUMO HUMANO ──
n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; *) echo "$1" ;; esac; }

echo "RESUMO DO PASSO 0:"
echo "  OK    65º Deploy (Deploy B) pré-requisito: 690000=$(n base65_690000), 700000=$(n base65_700000), 520000=$(n base65_520000), sku_deps=$(n base65_sku_deps)."
echo "  OK    conferência dos 17 md5s vivos (+ 2 funções novas): 0 divergências (fn_drifts=$(n fn_drifts))."
echo "  OK    situação do Deploy C: $SIT   (ordem=$(n ordem))."
for k in $CHAVES_IDA; do echo "  OK    $(nome_mig "$k"): $(estado_txt "$(n "m$k")")"; done
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n empresas) empresa(s), $(n cores_apelido) cor(es) apelido, $(n audit_log) registro(s) na audit_log."
if ge1 "$(n lojas_sku_fornecedor)"; then
  echo "  AVISO $(n lojas_sku_fornecedor) loja(s) já usam 'fornecedor' no Formato do SKU (se precisar voltar 810000_down, remova antes do Formato)."
fi

CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). 800000/820000/840000 pegam trava curta: prefira horário calmo."
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min."
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | modelos=$(n modelos) empresas=$(n empresas) cores_apelido=$(n cores_apelido) audit_log=$(n audit_log)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  VOLTOU)  echo "  => VOLTA aplicada (colunas/gatilhos aditivos inertes): pronto para nova ida se desejado." ;;
  MEIO)    echo "  => RETOMADA: ./ida.sh aplica apenas o que está ANTES." ;;
  POS-IDA) echo "  => IDA do banco concluída (6/6 DEPOIS): rode ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>." ;;
esac
