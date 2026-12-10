#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR (10/dez) — IDA DO BANCO (roda ANTES do site). Quem roda: o DONO.
# Aplica a ÚNICA migration: 20261227100000_modelo_variante_foto_preencher (cria 2 FUNÇÕES: o wrapper modelo_variante_foto_preencher e o _core).
# Só CREATE FUNCTION: nenhuma tabela/dado/policy muda e não há trava de tabela (lock_timeout 3s dentro da migration) -> NÃO precisa de horário calmo
# (se 55P03/40P01: nada mudou, rode de novo).
# O que este script faz: Passo 0 (aborta em qualquer INESPERADO; exige ANTES ou DEPOIS) -> avisa se não há backup recente -> pede SIM -> se ANTES aplica a
# migration (psql -v ON_ERROR_STOP=1 -f, FORA de transação: ela tem BEGIN/COMMIT próprio e guarda md5); se DEPOIS PULA (rodar de novo é seguro) ->
# exige as 2 funções DEPOIS (md5 do prosrc = pins.txt) e a ACL certa -> smoke-depois.sql (só leitura) -> "BANCO PRONTO".
# Qualquer outro erro = PARE e avise (não tente de novo no escuro).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init

echo "== estado ANTES da ida (Passo 0, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
EN="$(resultado "$SAIDA" funcoes_novas)"
case "$EN" in ANTES|DEPOIS) ;; *) die "funcoes_novas=$EN fora do esperado (nada foi aplicado)" ;; esac

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

if [ "$EN" = "DEPOIS" ]; then
  echo
  echo "As 2 funções JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente)."
else
  # Esta migration só CRIA funções novas (não altera nenhuma função, tabela ou linha que já existe) e a volta é um DROP: o backup abaixo é rede de segurança, não pré-requisito.
  if [ -z "$(find "$BKP_RAIZ" -name funcoes-antes.sql -mmin -360 2>/dev/null | head -1)" ]; then
    echo
    echo "AVISO: não achei backup recente (< 6h) em $BKP_RAIZ. Recomendado: Ctrl+C, rodar ./backup-antes.sh e voltar. (Esta ida só cria 2 funções; a volta é um DROP: seguir sem backup é seguro, mas o backup é grátis.)"
  else
    echo; echo "Backup recente (< 6h) encontrado em $BKP_RAIZ."
  fi
  echo
  echo "VAI APLICAR:  $M  (2 funções novas; nenhum dado muda)"
  ok=""; read -r -p "Estado conferido (nenhum INESPERADO)? Digite SIM para aplicar: " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
  # Confere DE NOVO, logo antes do psql e DEPOIS da espera do SIM, que a migration (e o inverso) ainda são os aprovados no pins.txt: o arquivo pode ter
  # mudado enquanto você lia a tela. Nada que ninguém revisou é aplicado.
  pins_ok
  aplica_sql "$MIG/$M.sql" "$M" "$LOG"
fi

echo
echo "== estado DEPOIS da ida (Passo 0 de novo; as 2 funções têm de estar DEPOIS, com a ACL certa) =="
SAIDA2="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-ida não está limpo. NÃO publique o site; avise (a volta é ./volta-fotos.sh)."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
[ "$(resultado "$SAIDA2" funcoes_novas)" = "DEPOIS" ] || die "as 2 funções não ficaram DEPOIS (md5 do prosrc esperado: pins.txt). NÃO publique o site."
[ "$(resultado "$SAIDA2" acl_novas)" = "OK" ] || die "a ACL das 2 funções novas não é a esperada (_core sem EXECUTE para PUBLIC/anon/authenticated; wrapper com authenticated e service_role, sem anon/PUBLIC). NÃO publique o site."

echo
echo "== smoke (metadados + 1 chamada do wrapper SEM login, em transação READ ONLY: tem de falhar com 'sem login' e não gravar nada) =="
SM="$(psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$KIT/smoke-depois.sql" 2>&1)" || { printf '%s\n' "$SM"; die "o smoke deu erro SQL. NÃO publique o site; rode ./volta-fotos.sh (só as 2 funções novas saem)."; }
printf '%s\n' "$SM"
grep -q 'SMOKE .* FALHOU' <<<"$SM" && die "o smoke FALHOU (linha acima). NÃO publique o site; rode ./volta-fotos.sh."
grep -q '^SMOKE metadados OK' <<<"$SM" || die "o smoke não confirmou os metadados (SMOKE metadados OK ausente). NÃO publique o site."
grep -q '^SMOKE chamada_sem_login OK' <<<"$SM" || die "o smoke não confirmou a chamada sem login (SMOKE chamada_sem_login OK ausente). NÃO publique o site."
grep -q '^SMOKE sem_escrita OK' <<<"$SM" || die "o smoke não confirmou que nada foi gravado (SMOKE sem_escrita OK ausente). NÃO publique o site."

echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh"
