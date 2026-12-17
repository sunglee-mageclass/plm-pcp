#!/usr/bin/env bash
# DEPLOY A — VOLTA DO BANCO (LIFO). 1º o SITE (Version ID do 61º), depois o banco. SÓ SE PRECISAR. Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTA volta). Decide pelo md5 VIVO o que desfazer.
# ORDEM (LIFO da ida):  SITE → 350000_down → 340000_down → 330000_down → 320000_down → 310000_down → 300000_down → 260000_down → 250000_down → 180000_down (o FREIO: só neutraliza a trava)
#   → [_e1_correcao_desfazer — SÓ se o dono mandar: --desfazer-correcao] → 176000_down → 175000_down → 170000_down → 160000_down → 150000_down → 140000_down → 130000_down.
# Os `_down_drop` (DROP de coluna/gatilho/índice/função — DESTRUTIVOS, horário calmo, opcionais) só DEPOIS de todos os `_down`, em LIFO: 340000 → 300000 → 250000 → 180000 → 175000 (Rulings 88/99) — com  --drop.
#   ./volta.sh                       desfaz tudo o que está DEPOIS (um passo por vez, com SIM), na ordem acima.
#   ./volta.sh --freio               SÓ o freio de emergência (qualquer hora, sem trava de tabela): 340000_down + 180000_down (neutralizam o gatilho da proporção e a trava; objetos ficam).
#                                    Isso deixa o banco em "FREIO" (180000/340000 NEUTRAS com o resto DEPOIS): estado CONHECIDO — dali, ./volta.sh desfaz o resto em LIFO (pulando o que já está neutro) e ./ida.sh religa.
#   ./volta.sh --desfazer-correcao   inclui o desfazer da correção única entre o 180000_down e o 176000_down (devolve a foto de ANTES dos cards ainda intactos; pula o que mudou depois; NÃO devolve a coluna do kanban nem o #Erro).
#   ./volta.sh --drop [--apagar-dados]   depois da volta completa: os 5 `_down_drop`, um por vez (horário calmo). --apagar-dados liga as confirmações de perda de valor (sobra/autor, Entrada, pai por cor): só com o dono ciente.
# O que NÃO volta sozinho: marcas e autores gravados (as colunas ficam até o drop), linhas corrigidas pela correção (só o desfazer), `rev` subido pelo autor, valores da Entrada, linhas `pai`/colunas do pai por cor.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

FREIO=0; DESFAZER=0; DROP=0; APAGAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --freio) FREIO=1 ;; --desfazer-correcao) DESFAZER=1 ;; --drop) DROP=1 ;; --apagar-dados) APAGAR=1 ;;
    *) die "uso: ./volta.sh [--freio] [--desfazer-correcao] [--drop [--apagar-dados]]" ;;
  esac
  shift
done
[ "$FREIO" = 0 ] || [ "$DESFAZER$DROP$APAGAR" = "000" ] || die "--freio vale sozinho"
[ "$APAGAR" = 0 ] || [ "$DROP" = 1 ] || die "--apagar-dados só vale com --drop"
db_init

VERSAO_ARQ="$BKP_RAIZ/$VERSAO_ANTES_ARQ_NOME"
echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > Workers > sistrama > Deployments > o Version ID do 61º, a versão que estava ativa ANTES do Deploy A)."
if [ -s "$VERSAO_ARQ" ]; then
  V="$(head -1 "$VERSAO_ARQ" | tr -d '[:space:]')"
  echo "         o Version ID anotado antes do deploy ($VERSAO_ARQ): $V"
  echo "         ou pelo terminal (rode de uma pasta que EXISTE; NÃO use a cópia de build ~/deploy-build/deploy-a, que o roteiro apaga no fim):"
  echo "           cd \"$ROOT\" && npx wrangler rollback $V --name sistrama"
else
  echo "         ⚠ o Version ID do 61º NÃO foi anotado em $VERSAO_ARQ (o projeto nunca o registrou). Pegue-o no painel Cloudflare (a versão anterior à do Deploy A) e volte por lá;"
  echo "           pelo terminal:  cd \"$ROOT\" && npx wrangler rollback <Version ID do 61º> --name sistrama"
fi
echo "         Site NOVO + banco desfeito = erros (RPC/coluna que não existe): o site volta ANTES. Site velho + banco novo é inofensivo."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO m|RESULTADO situacao|RESULTADO ordem|VEREDITO)' <<<"$SAIDA" || true
est() { resultado "$SAIDA" "m$1"; }
for k in $CHAVES_IDA; do
  case "$(est "$k")" in ANTES|DEPOIS|NEUTRA) ;; *) die "a migration $(nome_mig "$k") está em estado fora do esperado ('$(est "$k")'): veja o Passo 0 acima. Não desfaço no escuro. Avise." ;; esac
done
[ "$(resultado "$SAIDA" ordem)" = "OK" ] || die "a ordem das migrations no banco não é um prefixo da ida (ordem=$(resultado "$SAIDA" ordem)): não desfaço no escuro. Avise."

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
    350000) echo "devolve o ANTES de 2 funções do Salvar do Plan. Tecido (só catálogo, qualquer hora; os planos já derivados seguem derivados)" ;;
    340000) echo "FREIO: neutraliza a função do gatilho da proporção × marca (o gatilho FICA, sem recusar nada; qualquer hora)" ;;
    330000) echo "devolve o ANTES do Replicar (só catálogo; as réplicas feitas com a regra nova ficam)" ;;
    320000) echo "devolve 3 funções da leitura da API (só catálogo)" ;;
    310000) echo "devolve 3 funções do retrato e APAGA as linhas 'pai' de integracao_linhas (RECUSA com a 320000 viva)" ;;
    300000) echo "CHECK volta a 2 valores (RECUSA com linha pai viva; colunas/índice/helper FICAM)" ;;
    260000) echo "devolve o texto do Exportar de tecido (só catálogo)" ;;
    250000) echo "devolve o core do Salvar da OC Tecido e apaga a RPC de leitura (as 6 colunas e os VALORES da Entrada FICAM)" ;;
    180000) echo "FREIO: neutraliza a função da TRAVA (o gatilho e o índice único FICAM; qualquer hora)" ;;
    176000) echo "devolve os gravadores/derivação ao texto de antes (RECUSA se a 330000/350000 estiverem vivas)" ;;
    175000) echo "neutraliza o gatilho das marcas, devolve 4 funções e apaga 5 (as 8 colunas e seus VALORES — autor/sobra — FICAM; RECUSA com a 340000 viva)" ;;
    170000) echo "apaga as 8 funções da correção única (a tabela _bkp_e1_grade e seus dados FICAM)" ;;
    160000|150000|140000|130000) echo "devolve/apaga as funções desta migration (só catálogo)" ;;
    *) die "volta.sh: falta a descrição do _down da migration $1 em descricao_down (acrescente a linha; a lista única é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
for _k in $CHAVES_IDA; do _d="$(descricao_down "$_k")" || exit 1; done   # fail-closed ANTES de desfazer qualquer coisa

if [ "$FREIO" = 1 ]; then
  echo; echo "FREIO DE EMERGÊNCIA: neutraliza o gatilho da proporção (340000) e a trava (180000). Sem trava de tabela; objetos e dados ficam; a ida religa."
  fez=0
  for k in $CHAVES_FREIO; do
    if [ "$(est "$k")" = "DEPOIS" ]; then echo "   - $(nome_mig "$k")_down: $(descricao_down "$k")"; fez=1; else echo "   ($(nome_mig "$k") já não está DEPOIS: pulo)"; fi
  done
  [ "$fez" = 1 ] || { echo "Nada a neutralizar."; exit 0; }
  pede SIM "Aplicar o freio?"
  for k in $CHAVES_FREIO; do [ "$(est "$k")" != "DEPOIS" ] || desfaz_mig "$k"; done
  echo; echo "FREIO APLICADO: nenhuma recusa nova está ligada (gatilho e trava neutros). O banco fica em \"FREIO\" (estado conhecido do Passo 0). Para voltar o resto: ./volta.sh (LIFO, pula o que já está neutro). Para religar: ./ida.sh."
  exit 0
fi

if [ "$DROP" = 1 ]; then
  echo; echo "DROPS OPCIONAIS (DESTRUTIVOS; horário calmo; só com o SITE voltado e DEPOIS de todos os _down). Ordem LIFO: 340000 → 300000 → 250000 → 180000 → 175000."
  for k in $CHAVES_IDA; do
    [ "$(est "$k")" != "DEPOIS" ] || die "a migration $(nome_mig "$k") ainda está DEPOIS: desfaça primeiro todas (./volta.sh) e só então rode --drop."
  done
  echo "   (Se um drop recusar com 'confirmacao_ausente: N linha(s) ...', é a trava de DADO: há valor gravado nas colunas que o drop apagaria — autor/sobra confirmada, Entrada das OCs, pai por cor. Nada foi apagado; só com o dono ciente rode  ./volta.sh --drop --apagar-dados .)"
  [ "$APAGAR" = 0 ] || { echo "   --apagar-dados LIGADO: os drops podem APAGAR valores (autor/sobra confirmada das 8 colunas, Entrada das OCs, colunas do pai por cor)."; pede APAGAR "Você confirmou com o dono que esses valores podem ser perdidos?"; export PGOPTIONS="${PGOPTIONS:-} -c app.confirmo_apagar_sobra_autoria=sim -c app.confirmo_apagar_entrada_oc=sim -c app.confirmo_apagar_pai_cor=sim"; }
  fez=0
  for k in $CHAVES_DROP_LIFO; do
    n="$(nome_mig "$k")"
    if [ "$(est "$k")" != "NEUTRA" ]; then echo "   ($n não está NEUTRA: não há o que apagar; pulo)"; continue; fi
    echo; echo "── DROP: ${n}_down_drop   [estado NEUTRA]   (horário calmo; AccessExclusive por instantes; o DROP TRIGGER pode prender ~23 tabelas de auth/storage/realtime até o COMMIT)"
    pede SIM "Apagar os objetos de $n?"
    rel="supabase/rollback/${n}_down_drop.sql"; confere_file_pin "$rel"
    aplica_sql "$ROLL/${n}_down_drop.sql" "${n}_down_drop" "$LOG"; rm -f "$LOG_ULTIMO"
    SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "não consegui ler o banco depois do drop de $n."; }
    echo "   $n: estado agora = $(est "$k")"; fez=1
  done
  [ "$fez" = 1 ] || echo "Nenhum drop a fazer."
  exit 0
fi

# ---- volta completa (LIFO) ----
# M6: o desfazer da correção usa a função _e1_correcao_desfazer, que é da 170000: com ela já desfeita não há o que chamar
if [ "$DESFAZER" = 1 ] && [ "$(est 170000)" != "DEPOIS" ]; then
  die "--desfazer-correcao exige a 170000 DEPOIS (é ela que tem a função _e1_correcao_desfazer), e ela está '$(est 170000)'. Se a correção ainda precisa ser desfeita, a 170000 tem de voltar antes (a re-ida a reaplica na ordem; o backup _bkp_e1_grade continua lá) — decisão do controlador/dono; senão rode ./volta.sh sem essa opção."
fi
if [ "$(resultado "$SAIDA" freio)" != "0" ]; then
  echo; echo "ESTADO DE FREIO (conhecido): a 180000 e/ou a 340000 já estão NEUTRAS (o ./volta.sh --freio): o plano abaixo PULA o que não está DEPOIS e desfaz o resto em LIFO."
fi
PLANO=""
for k in $(chaves_lifo); do   # a ordem da volta = a inversa da ida; o desfazer da correção entra logo depois da 180000 (= antes da 176000)
  [ "$k" != "176000" ] || [ "$DESFAZER" = 0 ] || PLANO="$PLANO correcao"
  [ "$(est "$k")" = "DEPOIS" ] && PLANO="$PLANO $k"
done
PLANO="${PLANO# }"
if [ -z "$PLANO" ]; then echo "Nada a desfazer: nenhuma migration está DEPOIS (o banco já está no ANTES/NEUTRA)."; exit 0; fi
echo
echo "VAI DESFAZER (nesta ordem; um passo por vez):"
for k in $PLANO; do
  if [ "$k" = "correcao" ]; then echo "   - _e1_correcao_desfazer (a correção única; SÓ com a trava neutra) — a pedido do dono"
  else echo "   - $(nome_mig "$k")_down   — $(descricao_down "$k")"; fi
done
echo
echo "O QUE VOLTA E O QUE NÃO VOLTA:"
echo "   - As migrations só trocam texto de função e neutralizam gatilhos: o que volta é o COMPORTAMENTO de antes. As colunas, os gatilhos neutros, os índices e os VALORES gravados (autor do total, sobra confirmada, Entrada das OCs, colunas do pai por cor) FICAM até o --drop."
echo "   - A correção única da grade (linhas apagadas/regravadas) NÃO volta sozinha: só com --desfazer-correcao (devolve a foto de ANTES dos cards intactos; pula o card mexido depois; NÃO devolve a coluna do kanban nem o #Erro)."
echo "   - O \`rev\` que o autor subiu e os planos que a derivação reescreveu seguem como estão."
echo "   - 175000_down RECUSA com a 340000 viva; 176000_down RECUSA com a 330000/350000 vivas; 310000_down RECUSA com a 320000 viva — a ordem acima já respeita (o kit PARA no primeiro erro)."
pede SIM "O SITE já voltou?"
# a correção única rodou (há backup não devolvido) e a volta inclui o 170000_down, que APAGA a função de desfazer: depois disso só reaplicando a 170000 (o backup _bkp_e1_grade continua lá)
case " $PLANO " in
  *" 170000 "*)
    if [ "$DESFAZER" = 0 ] && [ "$(resultado "$SAIDA" correcao_cards)" != "0" ]; then
      echo
      echo "⚠️ A correção única da grade JÁ RODOU ($(resultado "$SAIDA" correcao_cards) card(s) no backup _bkp_e1_grade) e esta volta inclui o 170000_down, que APAGA a função que a desfaz."
      echo "   Se o dono pode querer devolver as linhas de grade ao estado de ANTES, interrompa AGORA e rode  ./volta.sh --desfazer-correcao  (o desfazer vem antes do 176000_down)."
      echo "   Seguir sem desfazer NÃO apaga nada (o backup fica e a ida do 170000 traz o desfazer de volta), mas as linhas corrigidas ficam como estão."
      pede SEM-DESFAZER "Seguir a volta SEM desfazer a correção?"
    fi ;;
esac
for k in $PLANO; do
  if [ "$k" = "correcao" ]; then
    if [ "$(est 180000)" = "DEPOIS" ]; then die "o desfazer da correção exige a trava NEUTRA (180000_down antes)."; fi
    echo; echo "── DESFAZER A CORREÇÃO ÚNICA (a pedido do dono): devolve a foto de ANTES dos cards ainda intactos; pula (nunca apaga trabalho de ninguém) o card mexido depois; NÃO devolve a coluna do kanban nem o #Erro que a correção possa ter gravado."
    pede DESFAZER "Desfazer a correção única?"
    kit_temp_novo kitA-desfaz; f="$KIT_TEMP_NOVO"
    printf '%s\n' "\\set ON_ERROR_STOP on" "BEGIN;" "SET LOCAL app.confirmo_correcao_grade = 'sim';" "SELECT jsonb_pretty(public._e1_correcao_desfazer(NULL));" "COMMIT;" > "$f"
    aplica_sql "$f" "_e1_correcao_desfazer" "$LOG"; rm -f "$f" "$LOG_ULTIMO"
    continue
  fi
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
echo "BANCO VOLTOU (nenhuma migration DEPOIS; as que deixam objetos ficam NEUTRA até o --drop): o comportamento é o do 61º. Nenhum dado foi apagado pelos _down."
echo "Para aplicar de novo: cd \"$KIT\" && ./ida.sh   (a ida decide por md5 o que aplicar; a re-ida da 300000 repete o Passo 0 do pai por cor: integrável/integrado = 0)."
echo "Para apagar os objetos que ficaram (opcional, horário calmo): ./volta.sh --drop."
echo "⚠️ Nunca reaplique migrations ANTIGAS por cima da ida deste deploy no banco (a 160000/140000/150000 com a 176000 viva RECUSAM; a 175000 depois da 176000 RECUSA); e os inversos antigos do 61º/pai-cor só rodam DEPOIS desta volta."
