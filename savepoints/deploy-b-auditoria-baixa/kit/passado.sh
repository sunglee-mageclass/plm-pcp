#!/usr/bin/env bash
# DEPLOY B — PREENCHER PASSADO DA AUDITORIA EM LOTES (sem trava de tabela; SKIP LOCKED; retomável).
# Uso: ./passado.sh [--lote 2000] [--local-copia <nome_do_banco>]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

LOTE=2000
while [ $# -gt 0 ]; do
  case "$1" in
    --lote) [ $# -ge 2 ] || die "--lote exige número"; LOTE="$2"; shift 2 ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    *) die "uso: ./passado.sh [--lote 2000] [--local-copia <nome_do_banco>]" ;;
  esac
done
case "$LOTE" in ""|*[!0-9]*) die "--lote inválido: $LOTE" ;; esac
[ "$LOTE" -ge 100 ] && [ "$LOTE" -le 10000 ] || die "--lote deve ficar entre 100 e 10000"

db_init
kit_trava_escrita "passado.sh"
SAIDA="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 falhou."; }
[ "$(resultado "$SAIDA" m670000)" = "DEPOIS" ] || die "670000 ainda não está aplicada (rode ./ida.sh primeiro)."

n=0
while :; do
  n=$((n + 1))
  faltam="$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT public._audit_passado_rodar($LOTE)")"
  echo "lote $n (tamanho $LOTE): faltam = $faltam"
  case "$faltam" in ""|*[!0-9]*) die "retorno inesperado de _audit_passado_rodar: '$faltam'" ;; esac
  [ "$faltam" -gt 0 ] || break
  [ "$n" -lt 2000 ] || die "limite de 2000 lotes atingido; rode ./passado.sh de novo para continuar"
  [ "$MODO_ENSAIO" = "1" ] || sleep 0.1
done

echo "OK: preenchimento do passado concluído (faltam = 0)."
psql -X -v ON_ERROR_STOP=1 -c "SELECT count(*) AS total_audit, count(verbo) AS com_verbo, count(origem) AS com_origem, count(modelo_id) AS com_modelo FROM public.audit_log;"
