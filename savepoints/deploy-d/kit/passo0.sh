#!/usr/bin/env bash
# DEPLOY D — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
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
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "savepoints/deploy-d/kit/passo0.sql"; echo "MODO SO-BANCO: pin do passo0.sql conferido." ;;
  --volta)     [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO VOLTA: sem conferência de git." ;;
esac
echo

OUT="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -v ON_ERROR_STOP=1 -f "$PASSO0_SQL" 2>&1)" \
  || { printf '%s\n' "$OUT"; pare "não consegui ler o estado do banco (conexão? SQL?)"; }
NORM="$(printf '%s\n' "$OUT" | sed -E 's/^psql:[^:]+:[0-9]+: INFO:[[:space:]]+//; s/^INFO:[[:space:]]+//')"
printf '%s\n' "$NORM"
echo

SIT="$(resultado "$NORM" situacao)"
for _k in situacao ordem base66 base66_690000 base66_800000 base66_810000 base66_820000 base66_840000 base66_850000 fn_drifts modelos empresas cores_apelido cores audit_log lojas; do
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
B66="$(resultado "$NORM" base66)"
ORD="$(resultado "$NORM" ordem)"
if [ "$B66" != "OK" ]; then
  pare "o 66º Deploy (Deploy C) NÃO está completo neste banco (690=$(resultado "$NORM" base66_690000), 800=$(resultado "$NORM" base66_800000), 810=$(resultado "$NORM" base66_810000), 820=$(resultado "$NORM" base66_820000), 840=$(resultado "$NORM" base66_840000), 850=$(resultado "$NORM" base66_850000), deps=$(resultado "$NORM" base66_deps)): o Deploy D EXIGE o 66º completo. Nada foi aplicado."
fi
if [ "$SIT" = "INESPERADO" ] || [ "$ORD" != "OK" ]; then
  echo "Linhas fora do esperado:"
  grep -E "INESPERADO|PARE" <<<"$NORM" | cut -c1-260 | head -30 || true
  pare "alguma migration ou função do Deploy D está fora do esperado (situação=$SIT, ordem=$ORD, fn_drifts=$(resultado "$NORM" fn_drifts)). Nada foi aplicado."
fi

# ── RESUMO HUMANO ──
n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; *) echo "$1" ;; esac; }

echo "RESUMO DO PASSO 0:"
echo "  OK    66º Deploy (Deploy C) pré-requisito: 690=$(n base66_690000), 800..850=DEPOIS, deps=$(n base66_deps)."
echo "  OK    conferência dos 5 md5s vivos (+ 5 funções novas): 0 divergências (fn_drifts=$(n fn_drifts))."
echo "  OK    situação do Deploy D: $SIT   (ordem=$(n ordem))."
for k in $CHAVES_IDA; do echo "  OK    $(nome_mig "$k"): $(estado_txt "$(n "m$k")")"; done
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n empresas) empresa(s), $(n cores_apelido) cor(es) apelido, $(n cores) cor(es) base, $(n audit_log) registro(s) na audit_log."

CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). 910000/920000 criam gatilhos: prefira horário calmo."
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min."
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | modelos=$(n modelos) empresas=$(n empresas) cores_apelido=$(n cores_apelido) cores=$(n cores) audit_log=$(n audit_log)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  VOLTOU)  echo "  => VOLTA aplicada (gatilhos/funções neutros): pronto para nova ida se desejado." ;;
  MEIO)    echo "  => RETOMADA: ./ida.sh aplica apenas o que está ANTES." ;;
  POS-IDA) echo "  => IDA do banco concluída (4/4 DEPOIS): rode ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>." ;;
esac
