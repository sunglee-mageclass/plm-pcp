#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — IDA DO BANCO (roda ANTES do site). Quem roda: o DONO.
# Ordem: 20261226100000 (coluna Lançamento do produto) -> 20261226110000 (12 colunas do tecido). Só CREATE OR REPLACE de FUNÇÃO:
# nenhuma trava de tabela, nenhum dado muda -> NÃO precisa de horário calmo (se 55P03/40P01: nada mudou naquela migration, rode de novo).
# O que este script faz: Passo 0 (aborta em qualquer INESPERADO) -> backup do texto das 2 funções (reusa o seu, se for de menos de 6h) -> pede SIM ->
# aplica só o que ainda está ANTES (idempotente: o que já está DEPOIS é pulado) -> confere o DEPOIS (aborta se não for exatamente o esperado) ->
# smoke (chama as 2 funções de verdade, só leitura) -> "BANCO PRONTO". Cada migration tem BEGIN/COMMIT próprio e guarda md5.
# Qualquer outro erro = PARE e avise (não tente de novo no escuro).
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"
db_init

echo "== estado ANTES da ida (Passo 0, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { printf '%s\n' "$SAIDA" | tail -n 40; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
EP="$(resultado "$SAIDA" produto_core)"; ET="$(resultado "$SAIDA" tecido_core)"

carrega_md5s   # M1_ANTES/DEPOIS, M2_ANTES/DEPOIS para a conferência final

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

if [ "$EP" = "DEPOIS" ] && [ "$ET" = "DEPOIS" ]; then
  echo
  echo "As 2 migrations JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente)."
else
  # backup do texto das 2 funções: usa o MAIS RECENTE (< 6h, por mtime) se o md5 ANTES de cada função pendente bater; senão faz agora (só funções).
  # Nunca sobrescreve: cada backup é uma pasta nova com data/hora.
  BK="$(backup_recente)"
  if [ -n "$BK" ] && ! valida_backup "$BK" "$EP" "$ET"; then
    die "o backup mais recente não vale (acima). Rode ./backup-antes.sh --so-funcoes (e, se o estado do banco já mudou desde o backup, avise)."
  fi
  if [ -z "$BK" ]; then
    echo; echo "Sem backup recente (< 6h): fazendo o das 2 funções agora."
    "$KIT/backup-antes.sh" --so-funcoes
    BK="$(backup_recente)"
    [ -n "$BK" ] || die "sem backup do texto das funções — não aplico sem ele"
    valida_backup "$BK" "$EP" "$ET" || die "o backup recém-feito não tem o ANTES esperado (acima): o banco mudou durante o deploy? Avise; nada foi aplicado."
  fi
  echo; echo "Backup usado (mais recente, conferido contra o md5 ANTES das migrations): $BK"
  echo
  echo "VAI APLICAR:  $( [ "$EP" = "ANTES" ] && echo "$M1 (produto)" || echo "(produto já aplicado)" )  e  $( [ "$ET" = "ANTES" ] && echo "$M2 (tecido)" || echo "(tecido já aplicado)" )"
  read -r -p "Estado conferido (nenhum INESPERADO) e backup feito? Digite SIM para aplicar: " ok
  [ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }

  if [ "$EP" = "ANTES" ]; then aplica_sql "$MIG/$M1.sql" "$M1" "$LOG"; fi
  if [ "$ET" = "ANTES" ]; then aplica_sql "$MIG/$M2.sql" "$M2" "$LOG"; fi
fi

echo
echo "== estado DEPOIS da ida (Passo 0 de novo; as 2 funções têm de estar DEPOIS) =="
SAIDA2="$("$KIT/passo0.sh" 2>&1)" || { printf '%s\n' "$SAIDA2" | tail -n 40; die "o Passo 0 pós-ida não está limpo. NÃO publique o site; avise (a volta é ./volta-exportar.sh)."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
[ "$(resultado "$SAIDA2" produto_core)" = "DEPOIS" ] || die "produto_core não ficou DEPOIS (md5 esperado ${M1_DEPOIS}). NÃO publique o site."
[ "$(resultado "$SAIDA2" tecido_core)" = "DEPOIS" ] || die "tecido_core não ficou DEPOIS (md5 esperado ${M2_DEPOIS}). NÃO publique o site."

echo
echo "== smoke (chama as 2 funções novas de verdade, só leitura) =="
SM="$(psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$KIT/smoke-depois.sql" 2>&1)" || { printf '%s\n' "$SM"; die "o smoke deu erro SQL. NÃO publique o site; rode ./volta-exportar.sh (só as 2 funções voltam)."; }
printf '%s\n' "$SM"
grep -q 'SMOKE produto FALHOU' <<<"$SM" && die "smoke do produto FALHOU. NÃO publique o site; rode ./volta-exportar.sh."
grep -q 'SMOKE tecido FALHOU' <<<"$SM" && die "smoke do tecido FALHOU. NÃO publique o site; rode ./volta-exportar.sh."
grep -q 'SMOKE produto OK' <<<"$SM" || echo "AVISO: smoke do produto não rodou (sem loja com produto?)."
grep -q 'SMOKE tecido OK' <<<"$SM" || echo "AVISO: smoke do tecido não rodou (sem loja com tecido?)."

echo
echo "BANCO PRONTO — pode publicar o site (próximo passo: ./portao-site.sh e depois o wrangler deploy; roteiro no painel)."
