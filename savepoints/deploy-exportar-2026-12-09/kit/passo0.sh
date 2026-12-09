#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO.
# 1) confere pelo GIT: branch, árvore limpa, base do 55º contida, o HEAD só acrescenta as 2 migrations desta ida (e a lista do Passo 0 as cobre todas);
# 2) lê os md5 ANTES/DEPOIS das funções DAS PRÓPRIAS migrations (nada fixo no kit);
# 3) roda passo0-exportar.sql (transação READ ONLY) e dá o VEREDITO. Qualquer INESPERADO = PARE e avise (exit 1, nada foi aplicado).
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"
db_init
preflight_git
echo

OUT="$(roda_passo0 2>&1)" || { printf '%s\n' "$OUT"; die "não consegui ler o estado do banco (conexão? SQL?) — nada foi aplicado"; }
printf '%s\n' "$OUT"
echo

VER="$(resultado "$OUT" versao)"
if [ "$VER" != "OK" ]; then
  die "o Postgres deste banco ($(resultado "$OUT" versao_pg)) é anterior ao 17: a migration do tecido usa transaction_timeout e trim_scale — NÃO aplique. Nada foi aplicado."
fi
EP="$(resultado "$OUT" produto_core)"
ET="$(resultado "$OUT" tecido_core)"
case "$EP" in ANTES|DEPOIS) ;; *) die "_exportar_produtos_core fora do esperado (estado '$EP'): outra frente mexeu na função — gere a migration de novo. Nada foi aplicado." ;; esac
case "$ET" in ANTES|DEPOIS) ;; *) die "_exportar_tecidos_core fora do esperado (estado '$ET'): outra frente mexeu na função — gere a migration de novo. Nada foi aplicado." ;; esac
if grep -q "INESPERADO" <<<"$OUT"; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-240
  die "algum bloco do Passo 0 saiu fora do esperado (outra frente mexeu no banco; se este for o banco LOCAL, a cópia está defasada em relação a produção). Nada foi aplicado."
fi
echo "VEREDITO: ok. produto_core=$EP, tecido_core=$ET (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula). Nenhum bloco fora do esperado."
