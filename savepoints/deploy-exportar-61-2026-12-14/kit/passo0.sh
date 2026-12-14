#!/usr/bin/env bash
# DEPLOY 61º (Exportar: obrigatórios em vermelho + tecido por mês/pedido; Histórico "quem moveu") — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO. COLE A SAÍDA INTEIRA DE VOLTA.
# 1) confere pelo GIT: branch, árvore limpa, o 60º (Lançamento + Status/Lacrado/Molde) contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), a lista EXPECT = o que o HEAD
#    tem além do 60º, o supabase/ = EXATAMENTE as 5 migrations (+ 5 inversos) desta entrega — e LISTA as migrations entre o 60º e o código revisado (nenhuma outra pode aparecer), o md5 dos 10 SQL
#    e das funções = pins.txt;
# 2) roda passo0.sql (transação READ ONLY): a base é o 60º; o estado de cada migration (ANTES / DEPOIS, pelo md5 vivo das funções + ACL + atributos; o core do tecido tem uma CADEIA de 4 textos e UM md5
#    diz o estado das 3 migrations dele); os dados informativos (movimentos × gêmeo, OCs sem data, artigos sem uso); o horário calmo; dá o VEREDITO. Qualquer INESPERADO = PARE e avise (exit 1, nada foi aplicado).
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

BASE="$(resultado "$OUT" base60)"; M1="$(resultado "$OUT" m100000)"; M2="$(resultado "$OUT" m110000)"; M3="$(resultado "$OUT" m111000)"; M4="$(resultado "$OUT" m112000)"; M5="$(resultado "$OUT" m120000)"
NIV="$(resultado "$OUT" tec_nivel)"; LOJAS="$(resultado "$OUT" lojas)"; KH="$(resultado "$OUT" kanban_hist)"; AL="$(resultado "$OUT" audit_log)"; OCS="$(resultado "$OUT" ocs_tecido)"
MOV="$(resultado "$OUT" movimentos)"; GEM="$(resultado "$OUT" gemeos)"; SEMDATA="$(resultado "$OUT" ocs_sem_data_entrega)"; SEMUSO="$(resultado "$OUT" artigos_sem_uso)"; LOC="$(resultado "$OUT" datlocprovider)"
[ -n "$BASE" ] && [ -n "$M1" ] && [ -n "$M2" ] && [ -n "$M3" ] && [ -n "$M4" ] && [ -n "$M5" ] && [ -n "$NIV" ] && [ -n "$KH" ] && [ -n "$AL" ] && [ -n "$OCS" ] \
  || pare "a saída do Passo 0 não trouxe as linhas RESULTADO esperadas (o SQL parou antes do fim?)"

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$OUT"; then
    echo "AVISO (modo volta): há linhas fora do esperado (abaixo). Elas NÃO impedem a volta (só o estado das 5 migrations importa aqui)."
    grep "INESPERADO" <<<"$OUT" | cut -c1-240
  fi
  echo "VEREDITO ok (modo volta). m100000=$M1 m110000=$M2 m111000=$M3 m112000=$M4 m120000=$M5 tec_nivel=$NIV kanban_hist=$KH audit_log=$AL ocs_tecido=$OCS"
  exit 0
fi

# ---- modo normal / so-banco: tudo tem de estar no esperado ----
[ "$BASE" = "OK" ] || pare "a BASE não é o 60º (Lançamento configurável + Status/Lacrado/Molde): veja o bloco C acima (tabela lancamento_opcoes ou salvar_card_planejamento/_exportar_produtos_core fora do texto do 60º). Nada foi aplicado."
case "$M1" in ANTES|DEPOIS) ;; *) pare "20261231100000 (Exportar obrigatórios) em estado fora do esperado ('$M1'): veja o bloco A1 acima (md5 achado x esperado, só 1 das 2 funções, ACL, dependências). Nada foi aplicado." ;; esac
case "$M2:$M3:$M4" in
  ANTES:ANTES:ANTES|DEPOIS:ANTES:ANTES|DEPOIS:DEPOIS:ANTES|DEPOIS:DEPOIS:DEPOIS) ;;
  *) pare "o core do tecido (_exportar_tecidos_core) está fora da cadeia a9b86fc2 -> 2790ed75 -> 44a6bb16 -> dd8baaa5 (110000='$M2' 111000='$M3' 112000='$M4', nível $NIV): veja o bloco A2 acima (md5 achado x esperado, ACL, core de estoque com as colunas de CQ). Nada foi aplicado." ;;
esac
case "$M5" in ANTES|DEPOIS) ;; *) pare "20261231120000 (Histórico quem moveu) em estado fora do esperado ('$M5'): veja o bloco A3 acima (md5 achado x esperado; se for o DEPOIS antigo f1ab0ed5, leia o README). Nada foi aplicado." ;; esac
if grep -q "INESPERADO" <<<"$OUT"; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-260 | head -30 || true
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima: md5, ACL, base...). Se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi

estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; *) echo "$1" ;; esac; }
echo "RESUMO DO PASSO 0 (OK = como esperado; AVISO = só informação, não impede nada):"
echo "  OK    base: o banco está no 60º (Lançamento configurável + Status/Lacrado/Molde): tabela lancamento_opcoes, salvar do card e exportar de produtos no texto dele."
echo "  OK    Exportar obrigatórios (20261231100000; 2 funções novas): $(estado_txt "$M1")."
echo "  OK    Tecido por mês (20261231110000): $(estado_txt "$M2")."
echo "  OK    Tecido por nº do pedido (20261231111000): $(estado_txt "$M3")."
echo "  OK    Tecido, ajustes da prévia (20261231112000): $(estado_txt "$M4")   [core do tecido no nível $NIV de 3: 0=a9b86fc2 1=2790ed75 2=44a6bb16 3=dd8baaa5]."
echo "  OK    Histórico quem moveu (20261231120000): $(estado_txt "$M5")."
echo "  OK    dados hoje: $LOJAS loja(s); $KH movimento(s) de kanban (antes da ida: o mesmo número tem de voltar depois); $AL registro(s) de auditoria; $OCS OC(s) de tecido."
echo "  OK    histórico: $GEM de $MOV movimento(s) de kanban têm o evento gêmeo no audit_log (é por ele que aparece 'quem moveu'; os demais são de antes da auditoria e continuam sem nome — normal)."
[ "${SEMDATA:-0}" = "0" ] || echo "  AVISO ${SEMDATA} OC(s) de tecido RECEBIDA(s) sem data de entrega: no tecido por mês elas caem na linha 'Sem data' (não é erro)."
[ "${SEMUSO:-0}" = "0" ] || echo "  AVISO ${SEMUSO} artigo(s) sem uso nas fichas dos produtos: a coluna 'Tipo' do tecido mostra 'Sem uso nas fichas' para eles (não é erro)."
[ -z "$LOC" ] || echo "  AVISO provedor de locale do banco = '$LOC' (i = ICU, c = libc): informativo (a ordem dos nomes na tela não depende disto)."
VEREDITO_DADO=1
echo "VEREDITO ok. base60=$BASE m100000=$M1 m110000=$M2 m111000=$M3 m112000=$M4 m120000=$M5 tec_nivel=$NIV | lojas=$LOJAS kanban_hist=$KH audit_log=$AL ocs_tecido=$OCS gemeos=$GEM/$MOV  (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula)."
