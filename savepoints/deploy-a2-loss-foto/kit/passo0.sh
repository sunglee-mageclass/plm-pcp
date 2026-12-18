#!/usr/bin/env bash
# DEPLOY A2 (63º: LOSS do tecido; a hierarquia de foto é só site) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTE deploy).
# COLE A SAÍDA INTEIRA DE VOLTA.
# 1) confere pelo GIT: branch, árvore limpa, o 62º (Deploy A) contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), a lista EXPECT = o que o HEAD tem além do 62º,
#    o supabase/ = EXATAMENTE a 370000, a 375000 e os inversos delas (TODA migration do repositório que não está em produção; qualquer outra = PARE) — e LISTA o `git log` das migrations entre o 62º e o HEAD,
#    o md5 dos 2 SQL e dos objetos = pins.txt (derivados do TEXTO das migrations);
# 2) roda passo0.sql (transação READ ONLY): as 16 migrations do Deploy A (a BASE, já em produção) TODAS em DEPOIS (funções contra a cadeia dos cabeçalhos, objetos, dependências, ACL) e a 370000 + a 375000 em ANTES
#    (o md5 de ANTES da necessidade e da prévia do pedido; helper ainda inexistente) — ou em DEPOIS se a ida já foi feita. Qualquer INESPERADO = PARE (exit 1, nada foi aplicado).
#    Saída: o relatório do banco, um "RESUMO" com OK/AVISO e, no fim, "VEREDITO ok ..." ou "VEREDITO PARE <motivo>".
#
# ./passo0.sh --so-banco = só o banco (sem o git; é o que a ida usa DEPOIS da migration, o git já foi conferido no início).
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
[ -n "$SIT" ] && [ -n "$(resultado "$OUT" m${CHAVES_IDA%% *})" ] && [ -n "$(resultado "$OUT" m${CHAVES_IDA##* })" ] && [ -n "$(resultado "$OUT" base_total)" ] && [ -n "$(resultado "$OUT" modelos)" ] \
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
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima: md5 fora da cadeia, o Deploy A não está inteiro em produção, ordem, dependência, ACL...). Se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi

estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; *) echo "$1" ;; esac; }
echo "RESUMO DO PASSO 0 (OK = como esperado; AVISO = só informação, não impede nada):"
echo "  OK    situação do banco: $SIT   [PRE-IDA = pronto para a ida; MEIO = ida no meio (retomar); POS-IDA = tudo aplicado, falta só o site]."
echo "  OK    Deploy A (a base, já em produção): $(resultado "$OUT" base_depois) de $(resultado "$OUT" base_total) migrations em DEPOIS."
for k in $CHAVES_IDA; do
  echo "  OK    $(nome_mig "$k"): $(estado_txt "$(resultado "$OUT" "m$k")")"
done
echo "  OK    funções fora da cadeia dos cabeçalhos: $(resultado "$OUT" funcoes_fora_da_cadeia); dependências que a entrega não toca: $(resultado "$OUT" intocadas); ACL das funções novas: $(resultado "$OUT" acl_novas); ordem (prefixo): $(resultado "$OUT" ordem)."
echo "  OK    dados hoje: $(resultado "$OUT" lojas) loja(s); $(resultado "$OUT" modelos) card(s); $(resultado "$OUT" kanban_hist) movimento(s) de kanban; $(resultado "$OUT" audit_log) registro(s) de auditoria; $(resultado "$OUT" ocs_tecido) OC(s) de tecido; $(resultado "$OUT" vagas_plan_tecido) vaga(s) e $(resultado "$OUT" materiais_plan_tecido) material(is) do Plan. Tecido."
echo "  AVISO a 375000 faz o % Loss mudado no Plan. Tecido valer também no % Loss CAD (card que não foi à Explosão). Nenhum dado é gravado pela migration."
echo "  AVISO a 370000 MUDA a conta de compra de tecido (perda entra; card cortado conta pelo enviado): a necessidade e o \"A comprar\" SOBEM (README, AVISOS DO DIA). Nenhum dado é gravado pela migration."
VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | lojas=$(resultado "$OUT" lojas) modelos=$(resultado "$OUT" modelos) kanban_hist=$(resultado "$OUT" kanban_hist) audit_log=$(resultado "$OUT" audit_log) ocs_tecido=$(resultado "$OUT" ocs_tecido)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para a ida (./backup.sh e depois ./ida.sh)." ;;
  POS-IDA) echo "  => as migrations já estão aplicadas (DEPOIS): a ida seria no-op. Falta só o SITE (./portao-site.sh)." ;;
  MEIO)    echo "  => estado de RETOMADA ($SIT): ./ida.sh aplica só o que está ANTES." ;;
esac
