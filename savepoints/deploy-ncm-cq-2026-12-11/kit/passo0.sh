#!/usr/bin/env bash
# DEPLOY 59º (NCM só com 8 números + Expedição) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO. COLE A SAÍDA INTEIRA DE VOLTA.
# 1) confere pelo GIT: branch, árvore limpa, o 58º (Ficha Técnica) contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), a lista EXPECT = o que o HEAD
#    tem além do 58º, o supabase/ = EXATAMENTE as 4 migrations (+ 5 inversos) desta entrega, o md5 dos 9 SQL e das funções = pins.txt, e que TODA migration de 20261214 em diante tem linha na lista do Passo 0;
# 2) roda passo0.sql (transação READ ONLY): estado das 4 migrations, os md5 de ANTES em produção, os NCM por tabela e por loja (limpáveis, TRAVADOS, curtos, vazios — com as listas),
#    TODA migration de 20261214 em diante (uma por uma), as lojas com nome próprio para a aba producao_cq e o horário calmo; dá o VEREDITO. Qualquer INESPERADO = PARE e avise (exit 1, nada foi aplicado).
#    Saída: linhas "RESULTADO <chave> <valor>" e, no fim, "VEREDITO ok ..." ou "VEREDITO PARE <motivo>".
#
# ./passo0.sh --so-banco = só o banco (sem o git; é o que a ida usa DEPOIS de cada migration, o git já foi conferido no início).
# ./passo0.sh --volta    = modo da VOLTA (emergência): NÃO confere branch/git/pins (a árvore pode ter andado depois do deploy) e NÃO trava em linha fora do esperado de OUTRA coisa (avisa).
#                          Só PARA se não conseguir ler o banco. Quem decide é o volta.sh, pelas linhas RESULTADO.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in ""|--so-banco|--volta) ;; *) die "uso: ./passo0.sh [--so-banco|--volta]" ;; esac

# Todo caminho de saída com erro imprime UMA linha "VEREDITO PARE ..." no stdout (além da linha "PARE: ..." no stderr).
VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
case "$MODO" in
  "")          preflight_git ;;
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO SO-BANCO: sem conferência do git (já conferido no início); md5 do pins.txt." ;;
  --volta)     [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO VOLTA: sem conferência de branch/git/pins; os md5 vêm do pins.txt." ;;
esac
[ -n "$(pins_blob)" ] || die "pins.txt sem linhas FN/NOAR (rode ./repin.sh)"
echo

OUT="$(roda_passo0 2>&1)" || { printf '%s\n' "$OUT"; pare "não consegui ler o estado do banco (conexão? SQL?) — nada foi aplicado"; }
printf '%s\n' "$OUT"
echo

M1="$(resultado "$OUT" m100000)"; M2="$(resultado "$OUT" m110000)"; M3="$(resultado "$OUT" m120000)"; M4="$(resultado "$OUT" m130000)"
LIM="$(resultado "$OUT" limpaveis)"; TRAV="$(resultado "$OUT" travados)"; CUR="$(resultado "$OUT" curtos)"
VAZ="$(resultado "$OUT" vazios)"; CQ="$(resultado "$OUT" lojas_nome_proprio_cq)"
[ -n "$M1" ] && [ -n "$M2" ] && [ -n "$M3" ] && [ -n "$M4" ] && [ -n "$LIM" ] && [ -n "$TRAV" ] \
  || pare "a saída do Passo 0 não trouxe as linhas RESULTADO esperadas (o SQL parou antes do fim?)"

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$OUT"; then
    echo "AVISO (modo volta): há linhas fora do esperado (abaixo). Elas NÃO impedem a volta (só o estado das 4 migrations importa aqui)."
    grep "INESPERADO" <<<"$OUT" | cut -c1-240
  fi
  echo "VEREDITO ok (modo volta). m100000=$M1 m110000=$M2 m120000=$M3 m130000=$M4 backup_linhas=$(resultado "$OUT" backup_linhas)"
  exit 0
fi

# ---- modo normal / so-banco: tudo tem de estar no esperado ----
case "$M1" in ANTES|DEPOIS|NEUTRA) ;; *) pare "20261229100000 (função + 3 gatilhos) em estado fora do esperado ('$M1'): veja o bloco A1 acima. Nada foi aplicado." ;; esac
case "$M2" in ANTES|DEPOIS) ;; *) pare "20261229110000 (limpeza) em estado fora do esperado ('$M2'): veja o bloco B4 acima. Nada foi aplicado." ;; esac
case "$M3" in ANTES|DEPOIS) ;; *) pare "_integracao_exemplo tem md5 diferente do esperado ('$M3'): produção divergiu da cópia (o md5 achado está no bloco A2 acima — leve ao controlador). Nada foi aplicado." ;; esac
case "$M4" in ANTES|DEPOIS) ;; *) pare "_replicar_cards_plan_tecido_core tem md5 diferente do esperado ('$M4'): produção divergiu da cópia (o md5 achado está no bloco A2 acima — leve ao controlador). Nada foi aplicado." ;; esac
if grep -q "INESPERADO" <<<"$OUT"; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-260 | head -30 || true
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima: md5, migration do HEAD ausente em produção, gatilhos do fechamento...). Se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi
if [ "$TRAV" != "0" ]; then
  echo "ATENÇÃO: $TRAV produto(s) INTEGRÁVEL/INTEGRADO com NCM com ponto (lista no bloco B2). A limpeza NÃO mexe neles (a trava da Integração vale); ficam com ponto até um 2º passo com o dono"
  echo "         (Voltar o produto na Integração, editar o NCM, marcar de novo). Isto NÃO impede a ida."
fi
if [ "$CUR" != "0" ]; then
  echo "AVISO: $CUR NCM não fechariam 8 números (lista no bloco B3). Ficam como estão; só aparecem em vermelho na tela quando alguém mexer no NCM."
fi
if [ "$CQ" != "0" ]; then
  echo "AVISO: $CQ loja(s) têm NOME PRÓPRIO para a aba producao_cq (bloco E): continuam vendo o nome delas, não 'Expedição'."
fi
VEREDITO_DADO=1
echo "VEREDITO ok. m100000=$M1 m110000=$M2 m120000=$M3 m130000=$M4 | limpaveis=$LIM travados=$TRAV curtos=$CUR vazios=$VAZ lojas_nome_proprio_cq=$CQ  (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula; NEUTRA = só depois do freio de emergência)."
