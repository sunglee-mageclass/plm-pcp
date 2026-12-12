#!/usr/bin/env bash
# DEPLOY 60º (Lançamento configurável + Status/Lacrado/Molde) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO. COLE A SAÍDA INTEIRA DE VOLTA.
# 1) confere pelo GIT: branch, árvore limpa, o 59º (NCM + Expedição) contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), a lista EXPECT = o que o HEAD
#    tem além do 59º, o supabase/ = EXATAMENTE as 2 migrations (+ 4 inversos) desta entrega — e LISTA as migrations entre o 59º e o código revisado (nenhuma outra pode aparecer), o md5 dos 6 SQL
#    e das funções = pins.txt;
# 2) roda passo0.sql (transação READ ONLY): a base é o 59º; o estado de cada migration (ANTES / DEPOIS / NEUTRA, pelo md5 vivo das funções + ACL + colunas); os valores de Lançamento em uso
#    (todos têm de ser inteiro positivo); os dados novos (lacrados, moldes, opções por loja); o horário calmo; dá o VEREDITO. Qualquer INESPERADO = PARE e avise (exit 1, nada foi aplicado).
#    Saída: o relatório do banco, uma lista "RESUMO" com OK/AVISO/PARE e, no fim, "VEREDITO ok ..." ou "VEREDITO PARE <motivo>".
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

BASE="$(resultado "$OUT" base59)"; M1="$(resultado "$OUT" m100000)"; M2="$(resultado "$OUT" m110000)"; ORD="$(resultado "$OUT" ordem)"
INV="$(resultado "$OUT" invalidos)"; FORA="$(resultado "$OUT" fora_de_1a5)"; LOJAS="$(resultado "$OUT" lojas)"; OPC="$(resultado "$OUT" opcoes)"
SEM15="$(resultado "$OUT" lojas_sem_1a5)"; SEMOPC="$(resultado "$OUT" lojas_sem_opcao)"; NOMEDIF="$(resultado "$OUT" opcoes_nome_diferente)"
APR="$(resultado "$OUT" aprovados)"; LAC="$(resultado "$OUT" lacrados)"; MOL="$(resultado "$OUT" moldes)"; LOC="$(resultado "$OUT" datlocprovider)"
[ -n "$BASE" ] && [ -n "$M1" ] && [ -n "$M2" ] && [ -n "$ORD" ] && [ -n "$INV" ] && [ -n "$LAC" ] \
  || pare "a saída do Passo 0 não trouxe as linhas RESULTADO esperadas (o SQL parou antes do fim?)"

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$OUT"; then
    echo "AVISO (modo volta): há linhas fora do esperado (abaixo). Elas NÃO impedem a volta (só o estado das 2 migrations importa aqui)."
    grep "INESPERADO" <<<"$OUT" | cut -c1-240
  fi
  echo "VEREDITO ok (modo volta). m100000=$M1 m110000=$M2 ordem=$ORD aprovados=$APR lacrados=$LAC moldes=$MOL opcoes=$OPC"
  exit 0
fi

# ---- modo normal / so-banco: tudo tem de estar no esperado ----
[ "$BASE" = "OK" ] || pare "a BASE não é o 59º (NCM 8 números + Expedição): veja o bloco C acima (função/gatilhos do NCM ou _integracao_exemplo/_replicar_cards_plan_tecido_core fora do texto do 59º). Nada foi aplicado."
case "$M1" in ANTES|DEPOIS|NEUTRA) ;; *) pare "20261230100000 (Lançamento) em estado fora do esperado ('$M1'): veja o bloco A1 acima (md5 achado x esperado, ACL, _wipe_tenant_core). Nada foi aplicado." ;; esac
case "$M2" in ANTES|DEPOIS|NEUTRA) ;; *) pare "20261230110000 (Status/Lacrado/Molde) em estado fora do esperado ('$M2'): veja o bloco A2 acima (md5 achado x esperado, colunas, ACL). Nada foi aplicado." ;; esac
[ "$ORD" = "OK" ] || pare "a ORDEM das 2 migrations está errada (Status/Lacrado/Molde só pode estar DEPOIS com a Lançamento DEPOIS, e ela exige a tabela da Lançamento): veja o bloco A2. Nada foi aplicado."
if grep -q "INESPERADO" <<<"$OUT"; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-260 | head -30 || true
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima: md5, ACL, ordem...). Se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi
if [ "$M1" != "DEPOIS" ] && [ "$INV" != "0" ]; then
  pare "$INV valor(es) de Lançamento em uso NÃO são inteiro positivo (lista '1_invalido' no bloco B): a ida da Lançamento RECUSARIA (lancamento_valor_invalido). Corrija o dado e rode de novo. Nada foi aplicado."
fi

estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; NEUTRA) echo "NEUTRA (depois da volta: a ida restaura)" ;; *) echo "$1" ;; esac; }
echo "RESUMO DO PASSO 0 (OK = como esperado; AVISO = só informação, não impede nada):"
echo "  OK    base: o banco está no 59º (NCM só com 8 números + Expedição): função e 3 gatilhos do NCM, exemplo da API e Replicar no texto dele."
echo "  OK    Lançamento configurável (20261230100000): $(estado_txt "$M1")."
echo "  OK    Status/Lacrado/Molde (20261230110000): $(estado_txt "$M2")."
echo "  OK    ordem: Lançamento primeiro, Status/Lacrado/Molde depois (a segunda exige a tabela da primeira)."
if [ "$M1" = "DEPOIS" ]; then
  echo "  OK    Lançamento em uso: $LOJAS loja(s), $OPC opção(ões) gravadas; lojas sem a lista 1 a 5: $SEM15; lojas sem NENHUMA opção: ${SEMOPC:-0}; opções com nome diferente do número: $NOMEDIF."
  [ "${SEMOPC:-0}" = "0" ] || echo "  AVISO ${SEMOPC} loja(s) estão SEM nenhuma opção de Lançamento com a migration DEPOIS: não deveria acontecer (a ida semeia 1 a 5 e a RPC de excluir recusa a última). Avise antes de publicar o site."
else
  echo "  OK    valores de Lançamento já em uso: todos são inteiro positivo (0 inválidos); $FORA fora de 1 a 5 (cada um vira uma opção a mais na loja dele)."
fi
echo "  OK    cards hoje: $APR em 'aprovado' (esperado 0 antes da ida), $LAC lacrado(s), $MOL com molde preenchido."
[ "$FORA" = "0" ] || echo "  AVISO $FORA ocorrência(s) de Lançamento fora de 1 a 5 (bloco B): a ida cria a opção (nome = o próprio número) para cada loja; confirme que é isto que você espera."
if [ "$M1" = "ANTES" ] && [ "$M2" = "ANTES" ] && [ "$APR" != "0" ]; then
  echo "  AVISO $APR card(s) já estão em 'aprovado' antes da ida (o valor ainda não existe na tela): confira o bloco D."
fi
[ -z "$LOC" ] || echo "  AVISO provedor de locale do banco = '$LOC' (i = ICU, c = libc): só importa para um Molde com espaço não separável enviado CRU pela API; a tela nunca manda isso."
VEREDITO_DADO=1
echo "VEREDITO ok. base59=$BASE m100000=$M1 m110000=$M2 | invalidos=$INV fora_de_1a5=$FORA lojas=$LOJAS opcoes=$OPC lojas_sem_1a5=$SEM15 aprovados=$APR lacrados=$LAC moldes=$MOL  (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula; NEUTRA = depois da volta, a ida restaura)."
