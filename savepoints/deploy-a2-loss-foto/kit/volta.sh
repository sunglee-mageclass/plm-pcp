#!/usr/bin/env bash
# DEPLOY A2 (63º: LOSS do tecido) — VOLTA DO BANCO. 1º o SITE (volta para o 62º = Deploy A, Version ID em VERSAO_62 do lib-kit.sh), depois o banco. SÓ SE PRECISAR. Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTA volta).
# Decide pelo md5 VIVO o que desfazer.
# ORDEM (LIFO da ida):  SITE → 375000_down → 370000_down.   A 375000_down devolve o texto de ANTES (o da 176000) de _e1_card_gravar_do_plano; os % Loss CAD que o usuário já mudou pelo Plan. Tecido FICAM. A 370000_down devolve o texto de ANTES da necessidade (_plan_tecido_nec_variante_core) e da prévia do pedido (_plan_tecido_previa_pedido_core) e apaga o helper
# (_plan_tecido_metros_variante) SÓ se nenhuma outra função de public o cita (senão P0001 loss370_down e NADA muda). SÓ catálogo, QUALQUER hora, nenhum dado muda (ida ou volta).
# O Deploy A (62º, 16 migrations) NÃO é desfeito por este kit: ele tem o kit e a volta próprios (savepoints/deploy-a-2026-12/kit/volta.sh; a LIFO dele começa por 350000_down e só vale com o A2 já desfeito).
#   ./volta.sh        desfaz o que está DEPOIS (um passo por vez, com SIM).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

[ $# -eq 0 ] || die "uso: ./volta.sh   (sem argumentos: o kit do A2 não tem freio, desfazer de correção nem drop)"
db_init

VERSAO_ARQ="$BKP_RAIZ/$VERSAO_ANTES_ARQ_NOME"
echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > Workers > sistrama > Deployments > o Version ID do 62º, a versão que estava ativa ANTES do Deploy A2)."
echo "         o Version ID do 62º (VERSAO_62 do kit): $VERSAO_62"
if [ -s "$VERSAO_ARQ" ]; then
  V="$(head -1 "$VERSAO_ARQ" | tr -d '[:space:]')"
  if [ "$V" = "$VERSAO_62" ]; then echo "         o portão leu o mesmo ID antes do deploy ($VERSAO_ARQ)."
  else echo "         ⚠ o ID que o portão anotou ($VERSAO_ARQ: $V) é DIFERENTE do VERSAO_62: confira no painel qual é o 62º antes de voltar."; fi
fi
echo "         ou pelo terminal (rode de uma pasta que EXISTE; NÃO use a cópia de build ~/deploy-build/deploy-a2, que o roteiro apaga no fim):"
echo "           cd \"$ROOT\" && npx wrangler rollback $VERSAO_62 --name sistrama"
echo "         Site NOVO + banco desfeito = erros (a prévia/necessidade do banco volta sem a perda e sem as chaves novas): o site volta ANTES. Site velho + banco novo é inofensivo."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO m|RESULTADO situacao|RESULTADO ordem|VEREDITO)' <<<"$SAIDA" || true
est() { resultado "$SAIDA" "m$1"; }
for k in $CHAVES_IDA; do
  case "$(est "$k")" in ANTES|DEPOIS) ;; *) die "a migration $(nome_mig "$k") está em estado fora do esperado ('$(est "$k")'): veja o Passo 0 acima. Não desfaço no escuro. Avise." ;; esac
done
[ "$(resultado "$SAIDA" ordem)" = "OK" ] || die "a ordem das migrations no banco não é um prefixo da ida (ordem=$(resultado "$SAIDA" ordem)): não desfaço no escuro. Avise."
[ "$(resultado "$SAIDA" base_depois)" = "$(resultado "$SAIDA" base_total)" ] || die "o Deploy A (a base) NÃO está inteiro em DEPOIS ($(resultado "$SAIDA" base_depois) de $(resultado "$SAIDA" base_total)): este kit só desfaz o A2 por cima do 62º. Não desfaço no escuro. Avise."

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"

pede() {   # $1 = palavra que tem de ser digitada, $2 = pergunta
  local ok=""
  read -r -p "$2 Digite $1 para continuar (qualquer outra coisa PARA; é seguro parar, nada do passo seguinte foi aplicado): " ok || ok=""
  [ "$ok" = "$1" ] || { echo "parado por você."; exit 1; }
}
desfaz_mig() {   # $1 = chave; aplica o _down dela (pino + repetição em 55P03/40P01) e confere que NÃO ficou DEPOIS
  local k="$1" n rel; n="$(nome_mig "$k")"; rel="supabase/rollback/${n}_down.sql"
  confere_file_pin "$rel"
  aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
  echo "   ${k} desfeita em ${DURACAO_ULTIMA} s"
  SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 depois de ${n}_down não conseguiu ler o banco. Avise. Log: $LOG"; }
  [ "$(est "$k")" != "DEPOIS" ] || die "$n continua DEPOIS depois do _down. Avise. Log: $LOG"
}
descricao_down() {
  case "$1" in
    375000) echo "devolve o ANTES da gravação do card pelo Plan. Tecido (o % Loss CAD deixa de acompanhar; os valores já gravados ficam; só catálogo, qualquer hora)" ;;
    370000) echo "devolve o ANTES da necessidade e da prévia do pedido e apaga o helper de metros (só catálogo, qualquer hora; RECUSA com loss370_down se outra função usar o helper; nenhum dado muda)" ;;
    *) die "volta.sh: falta a descrição do _down da migration $1 em descricao_down (acrescente a linha; a lista é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
for _k in $CHAVES_IDA; do _d="$(descricao_down "$_k")" || exit 1; done   # fail-closed ANTES de desfazer qualquer coisa

# ---- volta completa (LIFO) ----
PLANO=""
for k in $(chaves_lifo); do   # a ordem da volta = a inversa da ida
  [ "$(est "$k")" = "DEPOIS" ] && PLANO="$PLANO $k"
done
PLANO="${PLANO# }"
if [ -z "$PLANO" ]; then echo "Nada a desfazer: nenhuma migration do A2 está DEPOIS (o banco já está no ANTES)."; exit 0; fi
echo
echo "VAI DESFAZER (nesta ordem; um passo por vez):"
for k in $PLANO; do echo "   - $(nome_mig "$k")_down   — $(descricao_down "$k")"; done
echo
echo "O QUE VOLTA E O QUE NÃO VOLTA:"
echo "   - A 370000 só troca texto de função e cria 1 helper: o que volta é o COMPORTAMENTO de antes (necessidade e \"A comprar\" sem a perda, card cortado pela grade, prévia sem o crédito). A ida não escreveu dado nenhum."
echo "   - A 375000 só troca o texto de 1 função: depois dela o % Loss mudado no Plan. Tecido volta a ser desfeito pelo Salvar do Planejamento quando o CAD tem outro valor. Os % Loss CAD, o custo do CAD e as linhas de Auditoria que os usuários gravaram nesse meio-tempo FICAM (são edições deles)."
echo "   - Pedidos (OCs) que o dono gerou DEPOIS da ida seguem como foram gerados (com a quantidade da prévia nova); a volta não os muda."
echo "   - Com a 370000 DESFEITA, os 4 inversos antigos que a recusavam (20261117100000, 20261116100000, 20261115100000, 20261025400000) voltam ao que eram (a LIFO deles é EST → F3.1 → F3 → R15b)."
pede SIM "O SITE já voltou para o 62º?"
for k in $PLANO; do
  n="$(nome_mig "$k")"
  echo; echo "── DESFAZER: ${n}_down   — $(descricao_down "$k")"
  pede SIM "Desfazer $n?"
  desfaz_mig "$k"
done

echo
echo "== estado depois da volta =="
grep -E '^(RESULTADO m|RESULTADO situacao|RESULTADO ordem)' <<<"$SAIDA" || true
for k in $CHAVES_IDA; do
  [ "$(est "$k")" != "DEPOIS" ] || die "$(nome_mig "$k") ainda está DEPOIS. Avise."
done
echo
echo "BANCO VOLTOU (nenhuma migration do A2 está mais DEPOIS): o comportamento é o do 62º (Deploy A). Nenhum dado foi alterado pelo _down."
echo "Para aplicar de novo: cd \"$KIT\" && ./ida.sh   (a ida decide por md5 o que aplicar)."
echo "⚠️ Não desfaça o Deploy A (kit dele) sem antes desfazer o A2 por aqui: a LIFO é SITE → 375000_down → 370000_down → (Deploy A: 350000_down → ... → 130000_down). O 176000_down RECUSA (e1b8_down) enquanto a 375000 estiver viva."
