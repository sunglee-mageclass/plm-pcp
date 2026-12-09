#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO.
# 1) confere pelo GIT: branch, árvore limpa, base do 55º contida, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), o HEAD só acrescenta as 2 migrations desta ida (e a lista do Passo 0 as cobre todas);
# 2) lê os md5 ANTES/DEPOIS das funções DAS PRÓPRIAS migrations (nada fixo no kit);
# 3) roda passo0-exportar.sql (transação READ ONLY) e dá o VEREDITO. Qualquer INESPERADO = PARE e avise (exit 1, nada foi aplicado).
#
# ./passo0.sh --volta  = modo da VOLTA (emergência): NÃO confere branch/git/pins (a árvore pode ter andado depois do deploy) e NÃO trava em
#   linha fora do esperado de OUTRA coisa (avisa). Mantém só o que a volta precisa: cada inverso fecha com a sua ida (md5 lido dos arquivos) e as 2
#   funções estão em ANTES ou DEPOIS. Se nem isso (a migration foi regerada depois do deploy e o inverso não aceita o DEPOIS que está no ar):
#   volta MANUAL com o backup MAIS ANTIGO (caso típico: migration regerada depois do deploy; cole como está, sem editar):
#   psql "$(cat /tmp/dburl.txt)" -X -1 -v ON_ERROR_STOP=1 -f "$(ls -d ~/backup-exportar-0912/2*/ | head -1)funcoes-antes.sql"
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in ""|--volta) ;; *) die "uso: ./passo0.sh [--volta]" ;; esac
db_init
if [ "$MODO" = "--volta" ]; then
  carrega_md5s
  echo "MODO VOLTA: sem conferência de branch/git/pins; ida e inversos fecham entre si (md5 lidos dos arquivos)."
else
  preflight_git
fi
echo

OUT="$(roda_passo0 2>&1)" || { printf '%s\n' "$OUT"; die "não consegui ler o estado do banco (conexão? SQL?) — nada foi aplicado"; }
printf '%s\n' "$OUT"
echo

VER="$(resultado "$OUT" versao)"
if [ "$VER" != "OK" ] && [ "$MODO" != "--volta" ]; then
  die "o Postgres deste banco ($(resultado "$OUT" versao_pg)) é anterior ao 17: a migration do tecido usa transaction_timeout e trim_scale — NÃO aplique. Nada foi aplicado."
fi
EP="$(resultado "$OUT" produto_core)"
ET="$(resultado "$OUT" tecido_core)"
case "$EP" in ANTES|DEPOIS) ;; *) die "_exportar_produtos_core fora do esperado (estado '$EP'): outra frente mexeu na função (ou a migration foi regerada). Nada foi aplicado." ;; esac
case "$ET" in ANTES|DEPOIS) ;; *) die "_exportar_tecidos_core fora do esperado (estado '$ET'): outra frente mexeu na função (ou a migration foi regerada). Nada foi aplicado." ;; esac
if grep -q "INESPERADO" <<<"$OUT"; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-240
  if [ "$MODO" = "--volta" ]; then
    echo "AVISO (modo volta): as linhas acima NÃO impedem a volta (só as 2 funções importam aqui). Anote e avise depois."
  else
    die "algum bloco do Passo 0 saiu fora do esperado (outra frente mexeu no banco; se este for o banco LOCAL, a cópia está defasada em relação a produção). Nada foi aplicado."
  fi
fi
echo "VEREDITO: ok. produto_core=$EP, tecido_core=$ET (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula)."
