#!/usr/bin/env bash
# DEPLOY B — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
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
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "savepoints/deploy-b-auditoria-baixa/kit/passo0.sql"; echo "MODO SO-BANCO: pin do passo0.sql conferido." ;;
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
for _k in situacao base64 base64_450000 base64_520000 perm_auditoria ordem audit_log modelos lojas; do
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
B64="$(resultado "$NORM" base64)"
PERM="$(resultado "$NORM" perm_auditoria)"
if [ "$B64" != "OK" ]; then
  pare "o 64º Deploy NÃO está completo/ligado neste banco (450000=$(resultado "$NORM" base64_450000), 520000=$(resultado "$NORM" base64_520000), 510000=$(resultado "$NORM" base64_510000), 420000=$(resultado "$NORM" base64_420000)): o Deploy B EXIGE o 64º no ar com a 450000 LIGADA. Nada foi aplicado."
fi
if [ "$PERM" = "PARE" ]; then
  pare "existem $(resultado "$NORM" perm_auditoria_linhas) linha(s) com a chave auditoria% em user_permissions/papel_permissoes ANTES da 600000 (a 600000 recusaria). Conferir quem concedeu antes de prosseguir."
fi
if [ "$SIT" = "INESPERADO" ]; then
  echo "Linhas fora do esperado:"
  grep -E "INESPERADO|PARE" <<<"$NORM" | cut -c1-260 | head -30 || true
  pare "alguma migration ou função do Deploy B está fora do esperado (situação INESPERADO). Nada foi aplicado."
fi

# ── RESUMO HUMANO ──
n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; *) echo "$1" ;; esac; }

echo "RESUMO DO PASSO 0:"
echo "  OK    64º Deploy pré-requisito: 450000=$(n base64_450000), 520000=$(n base64_520000), 510000=$(n base64_510000), 420000=$(n base64_420000)."
echo "  OK    situação do Deploy B: $SIT   (ordem=$(n ordem))."
for k in $CHAVES_IDA; do echo "  OK    $(nome_mig "$k"): $(estado_txt "$(n "m$k")")"; done
echo "  OK    $(nome_mig "$CHAVES_LIGA") (liga SÓ DEPOIS do site): $(estado_txt "$(n "m$CHAVES_LIGA")")"
if [ "$PERM" = "OK" ]; then
  echo "  OK    permissões auditoria% pré-existentes: 0."
else
  echo "  AVISO permissões auditoria% existentes (600000 já ativa): $(n perm_auditoria_linhas)."
fi
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) card(s), $(n cad_enviados) CAD(s) enviado(s), $(n audit_log) registro(s) na audit_log ($(n audit_sem_verbo) sem verbo)."

CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). A 610000 e a 630000 pegam trava curta: prefira horário calmo."
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min."
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | audit_log=$(n audit_log) modelos=$(n modelos)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  VOLTOU)  echo "  => VOLTA aplicada (600000 mantida por D2): pronto para nova ida se desejado." ;;
  MEIO)    echo "  => RETOMADA: ./ida.sh aplica apenas o que está ANTES." ;;
  POS-IDA) echo "  => IDA concluída: rode ./passado.sh (se audit_sem_verbo > 0), depois ./portao-site.sh e só então ./liga690.sh." ;;
  LIGADA)  echo "  => Deploy B COMPLETO e 690000 LIGADA. Para desfazer: ./volta.sh." ;;
esac
