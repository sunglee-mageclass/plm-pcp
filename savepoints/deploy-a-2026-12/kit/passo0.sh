#!/usr/bin/env bash
# DEPLOY A (grade E1 + Entrada da OC Tecido + Integração pai por cor) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTE deploy).
# COLE A SAÍDA INTEIRA DE VOLTA.
# 1) confere pelo GIT: branch, árvore limpa, o 61º contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), a lista EXPECT = o que o HEAD tem além do 61º,
#    o supabase/ = EXATAMENTE as 16 migrations (+ 21 inversos + a consulta da correção) — e LISTA o `git log` das migrations entre o 61º e o HEAD (nenhuma outra pode aparecer), o md5 dos 38 SQL
#    e dos objetos = pins.txt (derivados do TEXTO das migrations);
# 2) roda passo0.sql (transação READ ONLY): o md5 VIVO de TODAS as funções das migrations da lista única (hoje 16) contra a CADEIA dos cabeçalhos (ANTES -> DEPOIS(1) -> DEPOIS(2)...), objetos (colunas/gatilhos/índices/CHECK),
#    dependências que a entrega não toca, ACL, contagens (linhas incoerentes, internas sem célula, cards de custo fechado com linha incoerente, blocos duplicados, integráveis/integrados = 0,
#    integracao_linhas = 0, falta nova por loja, "substitutos" O-1, proporção × marca pendente) e dá o VEREDITO. Qualquer INESPERADO ou DECISÃO DO DONO pendente = PARE (exit 1, nada foi aplicado).
#    Saída: o relatório do banco, um "RESUMO" com OK/AVISO e, no fim, "VEREDITO ok ..." ou "VEREDITO PARE <motivo>".
#
# ./passo0.sh --so-banco = só o banco (sem o git; é o que a ida usa DEPOIS de cada migration, o git já foi conferido no início).
# ./passo0.sh --volta    = modo da VOLTA (emergência): NÃO confere branch/git/pins-do-git e NÃO trava em linha fora do esperado de OUTRA coisa (avisa). Só PARA se não conseguir ler o banco.
#                          Quem decide é o volta.sh, pelas linhas RESULTADO.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in ""|--so-banco|--volta) ;; *) die "uso: ./passo0.sh [--so-banco|--volta]" ;; esac

# Todo caminho de saída com erro imprime UMA linha "VEREDITO PARE ..." no stdout (além da linha "PARE: ..." no stderr).
VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; kit_limpa_pgpass; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
case "$MODO" in
  "")          preflight_git ;;
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO SO-BANCO: sem conferência do git (já conferido no início); pinos do pins.txt." ;;
  --volta)     [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO VOLTA: sem conferência de branch/git; os pinos vêm do pins.txt." ;;
esac
[ -n "$(pins_blob)" ] || die "pins.txt sem linhas derivadas (rode ./repin.sh)"
echo

OUT="$(roda_passo0 2>&1)" || { printf '%s\n' "$OUT"; pare "não consegui ler o estado do banco (conexão? SQL?) — nada foi aplicado"; }
printf '%s\n' "$OUT"
echo

SIT="$(resultado "$OUT" situacao)"
[ -n "$SIT" ] && [ -n "$(resultado "$OUT" m${CHAVES_IDA%% *})" ] && [ -n "$(resultado "$OUT" m${CHAVES_IDA##* })" ] && [ -n "$(resultado "$OUT" freio)" ] && [ -n "$(resultado "$OUT" modelos)" ] \
  || pare "a saída do Passo 0 não trouxe as linhas RESULTADO esperadas (o SQL parou antes do fim?)"

estados_txt() { local k s=""; for k in $CHAVES_IDA; do s="$s $k=$(resultado "$OUT" "m$k")"; done; printf '%s' "${s# }"; }

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$OUT"; then
    echo "AVISO (modo volta): há linhas fora do esperado (abaixo). Elas NÃO impedem a leitura do estado; quem decide o que desfazer é o volta.sh, pelas linhas RESULTADO."
    grep "INESPERADO" <<<"$OUT" | cut -c1-240 | head -20 || true
  fi
  echo "VEREDITO ok (modo volta). situacao=$SIT | $(estados_txt)"
  exit 0
fi

# ---- modo normal / so-banco: tudo tem de estar no esperado ----
if [ "$SIT" = "INESPERADO" ]; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-260 | head -30 || true
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima: md5 fora da cadeia, objeto, dependência, ACL, ordem...). Se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi
if [ "$SIT" = "DECIDIR" ]; then
  echo "DECISÕES DO DONO pendentes (o kit NUNCA decide por ele — pergunte pelo painel e só rode a ida depois da resposta):"
  [ "$(resultado "$OUT" custo_fechado_incoerente)" = "0" ] || echo "  - $(resultado "$OUT" custo_fechado_incoerente) card(s) com CUSTO FECHADO e linha de grade incoerente (a correção não os toca e a 180000 recusaria 'correcao_pendente'): o dono REABRE o custo pelo sistema (isso reabre TAMBÉM os 2 preços) ou decide outro caminho — e isso vem ANTES da lista da correção (muda o hash)."
  [ "$(resultado "$OUT" blocos_duplicados)" = "0" ] || echo "  - $(resultado "$OUT" blocos_duplicados) grupo(s) de bloco DUPLICADO em modelo_tecidos (a 180000 recusaria 'bloco_duplicado'): corrigir os dados antes."
  [ "$(resultado "$OUT" proporcao_marca_pendente)" = "0" ] || echo "  - $(resultado "$OUT" proporcao_marca_pendente) linha(s) com sobra confirmada que JÁ não vale com a proporção de hoje (a 340000 recusaria 'proporcao_marca_pendente'). SAÍDAS: o dono refaz a confirmação da sobra no Sheet do card (Salvar com a proporção/total de hoje) e roda o Passo 0 de novo; ou, se não der, ./volta.sh (o banco volta ao comportamento do 61º)."
  [ "$(resultado "$OUT" integraveis_integrados)" = "0" ] || echo "  - $(resultado "$OUT" integraveis_integrados) produto(s) integrável/integrado: reprocesso ou voltar + marcar de novo (decisão do dono; o pai por cor exige 0 enquanto a 300000 não está aplicada)."
  [ "$(resultado "$OUT" integracao_linhas)" = "0" ] || echo "  - $(resultado "$OUT" integracao_linhas) linha(s) em integracao_linhas (esperado 0 antes da 300000)."
  pare "há DECISÃO DO DONO pendente (linhas acima). Nada foi aplicado."
fi

estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; NEUTRA) echo "NEUTRA (voltou sem _down_drop; a re-ida aplica por cima)" ;; *) echo "$1" ;; esac; }
echo "RESUMO DO PASSO 0 (OK = como esperado; AVISO = só informação, não impede nada):"
echo "  OK    situação do banco: $SIT   [PRE-IDA = pronto para a ida; MEIO = ida/volta no meio (retomar); POS-IDA = tudo aplicado; NEUTRA = voltou sem drop; FREIO = depois do ./volta.sh --freio]."
for k in $CHAVES_IDA; do
  echo "  OK    $(nome_mig "$k"): $(estado_txt "$(resultado "$OUT" "m$k")")"
done
echo "  OK    funções fora da cadeia dos cabeçalhos: $(resultado "$OUT" funcoes_fora_da_cadeia); dependências que a entrega não toca: $(resultado "$OUT" intocadas); ACL das funções novas: $(resultado "$OUT" acl_novas); ordem (prefixo da ida): $(resultado "$OUT" ordem)."
echo "  OK    dados hoje: $(resultado "$OUT" lojas) loja(s); $(resultado "$OUT" modelos) card(s); $(resultado "$OUT" kanban_hist) movimento(s) de kanban; $(resultado "$OUT" audit_log) registro(s) de auditoria; $(resultado "$OUT" ocs_tecido) OC(s) de tecido; soma das linhas de grade = $(resultado "$OUT" soma_grade_total) peça(s)."
echo "  OK    grade: linhas incoerentes (total ≠ soma) $(resultado "$OUT" linhas_incoerentes) em $(resultado "$OUT" cards_incoerentes) card(s); internas com total > 0 e SEM célula $(resultado "$OUT" internas_sem_celula); custo fechado × linha incoerente $(resultado "$OUT" custo_fechado_incoerente); bloco duplicado $(resultado "$OUT" blocos_duplicados); proporção × marca pendente $(resultado "$OUT" proporcao_marca_pendente)."
echo "  OK    pai por cor: integrável/integrado $(resultado "$OUT" integraveis_integrados); integracao_linhas $(resultado "$OUT" integracao_linhas) (pai $(resultado "$OUT" linhas_pai)); produtos com variante sem pai $(resultado "$OUT" produtos_variante_sem_pai)."
[ "$(resultado "$OUT" produtos_com_falta_nova)" = "0" ] || echo "  AVISO a FALTA NOVA do pai por cor (decisão A do dono) atinge $(resultado "$OUT" produtos_com_falta_nova) produto(s) hoje (a cópia: 1 French + 2 Delight): eles ganham 'N cor(es) sem SKU até a cor' e NÃO ficam integráveis. Confira que o número bate com o do dia e AVISE o dono."
[ "$(resultado "$OUT" chaves_ativas)" = "0" ] || echo "  AVISO $(resultado "$OUT" chaves_ativas) chave(s) de API ativa(s): o contrato da API MUDA (1 objeto por COR) — AVISAR o ERP no dia (a chave existente continua valendo, no mesmo endereço)."
[ "$(resultado "$OUT" substitutos_cards)" = "0" ] || echo "  AVISO O-1 'substitutos': $(resultado "$OUT" substitutos_cards) card(s) / $(resultado "$OUT" substitutos_variantes) variante(s) trocam de material no 1º Salvar depois da 350000 (nenhuma se perde; a tela pode mostrar pç diferente da prévia do pedido para essas cores). Avisar o dono."
[ "$(resultado "$OUT" marca)" != "AVISO" ] || echo "  AVISO $(resultado "$OUT" proporcao_marca_pendente) linha(s) com sobra confirmada que JÁ não vale com a proporção/tamanhos de hoje (a 340000 só guarda a proporção: mudar o cadastro de tamanhos da loja ou o \"Tamanho em\" invalida a marca sem gatilho). Não impede nada: o dono refaz a confirmação no Sheet do card se quiser."
[ "$(resultado "$OUT" linhas_incoerentes)" = "0" ] || echo "  AVISO $(resultado "$OUT" linhas_incoerentes) linha(s) de grade incoerente(s): a correção única (lista aprovada pelo dono, gerada DEPOIS do autor) trata as dos cards elegíveis."
VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | lojas=$(resultado "$OUT" lojas) modelos=$(resultado "$OUT" modelos) kanban_hist=$(resultado "$OUT" kanban_hist) audit_log=$(resultado "$OUT" audit_log) ocs_tecido=$(resultado "$OUT" ocs_tecido)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para a ida (./backup.sh e depois ./ida.sh)." ;;
  POS-IDA) echo "  => as $N_MIGS migrations já estão aplicadas (DEPOIS): a ida seria no-op. Falta só o SITE (./portao-site.sh)." ;;
  FREIO) echo "  => estado de FREIO (conhecido, NÃO inesperado): a trava 180000 e/ou a guarda da proporção 340000 estão NEUTRAS (./volta.sh --freio). Para RELIGAR: ./ida.sh (reaplica só o que está NEUTRA/ANTES, na ordem). Para voltar o resto: ./volta.sh (LIFO, pula as já neutras)." ;;
  MEIO|NEUTRA) echo "  => estado de RETOMADA ($SIT): ./ida.sh aplica só o que está ANTES/NEUTRA, na ordem única." ;;
esac
