#!/usr/bin/env bash
# DEPLOY 64 — VOLTA (SÓ SE PRECISAR). Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTA volta). Decide pelo md5 VIVO o que desfazer, CONDUZ a volta INTEIRA e se recusa a pular passo.
# ORDEM FIXA (a de baixo para cima da ida):
#     1) 450000_down   (SÓ se a 450000 está aplicada)  — PRIMEIRO, antes de tudo e antes do site: com a chave ligada os _down da 420000/430000/440000 recusam;
#     2) SITE velho = o 63º (Version ID $VERSAO_63)     — o script confere no Cloudflare que ele voltou ANTES de seguir (site NOVO + banco desfeito = RPC/coluna inexistente);
#     3) os outros _down, do último para o primeiro:  520000 → 510000 → 500000 → 480000 → 470000 → 469000 → 460000 → 440000 → 430000 → 420000 → 410000 → 400000 → 380000.
#   Só os _down. O kit NUNCA roda um _down_drop (os 6 destroem coluna/gatilho; são opcionais, em horário calmo, DEPOIS de tudo conferido e só a pedido do dono).
# FAÇA A VOLTA INTEIRA, SEM PAUSA (aviso da própria 450000_down): com o site antigo no ar e a 430000/440000 ainda viva, o site antigo não salva a Explosão em card com linha vazia (explosao_versao_antiga) e o Salvar do Sheet troca o vazio
#   pela planejada. Por isso há UMA confirmação no começo (digitar VOLTA) e, se for o caso, as 2 confirmações de dado (abaixo) TAMBÉM no começo; depois o script segue sozinho, dizendo em que passo está.
# DADO QUE PODE MUDAR: se a 440000 está viva e há linha de aviamento de CAD JÁ CORTADO com 0 digitado (ou vazio) e planejada > 0, a 440000_down (e a 450000_down) PARAM (lossg440_down/lossg450_down): a baixa de estoque voltaria
#   a cair na planejada e o estoque MUDARIA sozinho. O script lista essas linhas (e salva a lista em CSV na pasta da volta), e só segue se você digitar as DUAS confirmações (uma por _down, como as migrations pedem; SET de SESSAO, passado só
#   àquele psql). Corrigir os dados antes é a outra saída. Também salva a lista dos CONFERIDOS (supabase/consultas/lossg_conferidos_antes_da_volta.sql, se estiver neste checkout): depois da volta, um Salvar do Sheet troca o número conferido pelo planejado.
#   ./volta.sh [--site-voltou-no-painel]    (a opção troca a leitura do Version ID no Cloudflare por você digitar SITE-VOLTOU: use só se o wrangler não funciona aí e você VIU no painel o 63º ativo)
# Só UMA execução que altera o banco por vez (trava em $BKP_RAIZ/trava-escrita-kit.lock). Todo _down leva idle_in_transaction_session_timeout = 15 s. Confere o backup da ida (backup-usado-na-ida.txt) contra o marcador; se não confere/sumiu, AVISA e só segue se
# você digitar SEM-BACKUP (a volta de EMERGÊNCIA nunca é bloqueada por isso: os _down não dependem do dump). Se a conexão cair no meio de um passo, rode ./volta.sh de novo: ele lê o estado real e retoma.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

SITE_PAINEL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --site-voltou-no-painel) SITE_PAINEL=1; shift ;;
    *) die "uso: ./volta.sh [--site-voltou-no-painel]   (o kit não tem freio, desfazer de correção nem drop)" ;;
  esac
done
db_init
kit_trava_escrita "volta.sh"

descricao_down() {
  case "$1" in
    450000) echo "DESLIGA a chave da Explosão vazia (o card novo volta a chegar pré-preenchido; linhas já vazias FICAM vazias; só catálogo)" ;;
    520000) echo "devolve o texto de salvar_grade_programada sem a trava do produto lacrado (só catálogo)" ;;
    510000) echo "deixa os 10 gatilhos da trava da grade pedida (OC do comprado) e da exclusão do produto comprado INERTES: as funções de gatilho viram passa-direto, a pedida volta a ser editável e o produto de card lacrado volta a poder ser excluído (os gatilhos FICAM; o _down_drop os remove)" ;;
    500000) echo "devolve o texto do Exportar/Relatório sem o status Lacrado (só catálogo)" ;;
    480000) echo "NEUTRALIZA os gatilhos da trava da grade planejada (as funções ficam, o _down_drop remove)" ;;
    470000) echo "NEUTRALIZA o botão Fechar/Reabrir por RPC e o gatilho 'lacrado só pela RPC' (as colunas lacrado_em/lacrado_por_nome e o CHECK FICAM; o _down_drop remove). Quem fechou depois da ida continua fechado, só sem o autor na tela" ;;
    469000) echo "devolve o texto da delegação de permissão (a chave fechar_lacrado deixa de ser delegada; RECUSA se fechar_lacrado/reabrir_lacrado ainda existem)" ;;
    460000) echo "devolve o texto do salvar_config_loja sem as 2 chaves 'pode ir para' (as 2 colunas FICAM, o _down_drop remove)" ;;
    440000) echo "devolve a baixa de aviamento de antes (COALESCE(NULLIF(a_separar,0), planejada, 0)) e a reserva sem Loss — o estoque PODE mudar (veja o aviso acima)" ;;
    430000) echo "devolve os 5 gravadores de antes (RECUSA se a chave da Explosão vazia estiver ligada)" ;;
    420000) echo "devolve o portão da Explosão, devolve o EXECUTE aos 2 gravadores antigos (authenticated) e neutraliza as funções novas (o _down_drop as remove)" ;;
    410000) echo "devolve o texto dos insumos iniciais (volta a nascer com Loss 0; só catálogo)" ;;
    400000) echo "devolve o salvar_config_loja sem o % Loss padrão (a coluna loss_padrao FICA; o _down_drop remove)" ;;
    380000) echo "REMOVE (DROP) as 2 funções novas do corvo (só catálogo; nenhum dado)" ;;
    *) die "volta.sh: falta a descrição do _down da migration $1 em descricao_down (acrescente a linha)" ;;
  esac
}
for _k in $CHAVES_IDA $CHAVES_LIGA; do _d="$(descricao_down "$_k")" || exit 1; done   # fail-closed ANTES de desfazer qualquer coisa

echo "== VOLTA DO DEPLOY 64 — leitura do estado do banco (só leitura) =="
SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
RX64="$(for _k in $CHAVES_IDA $CHAVES_LIGA; do printf 'm%s|' "$_k"; done)"
grep -E "^(banco alvo|MODO|AVISO|RESULTADO (${RX64}situacao|ordem)|VEREDITO)" <<<"$SAIDA" || true
est() { resultado "$SAIDA" "m$1"; }
for k in $CHAVES_IDA $CHAVES_LIGA; do
  case "$(est "$k")" in ANTES|DEPOIS|NEUTRA) ;; *) die "a migration $(nome_mig "$k") está em estado fora do esperado ('$(est "$k")'): veja o Passo 0 acima. Não desfaço no escuro. Avise." ;; esac
done
[ "$(resultado "$SAIDA" ordem)" = "OK" ] || die "a ordem das migrations no banco não é um prefixo da ordem do deploy (ordem=$(resultado "$SAIDA" ordem)): alguém desfez/aplicou fora de ordem. Não desfaço no escuro. Avise."
[ "$(resultado "$SAIDA" base_depois)" = "$(resultado "$SAIDA" base_total)" ] || die "a base do 63º NÃO está inteira em DEPOIS ($(resultado "$SAIDA" base_depois) de $(resultado "$SAIDA" base_total)): este kit só desfaz o 64º por cima do 63º. Não desfaço no escuro. Avise."

LIGA_DEPOIS=0; [ "$(est "$CHAVES_LIGA")" = "DEPOIS" ] && LIGA_DEPOIS=1
PLANO=""
for k in $(chaves_lifo); do [ "$(est "$k")" = "DEPOIS" ] && PLANO="$PLANO $k"; done
PLANO="${PLANO# }"
if [ "$LIGA_DEPOIS" = "0" ] && [ -z "$PLANO" ]; then echo; echo "Nada a desfazer: nenhuma migration do 64º está DEPOIS (situação $(resultado "$SAIDA" situacao))."; exit 0; fi
# o prefixo da ordem garante: com a 450000 DEPOIS, TODA a ida está DEPOIS
if [ "$LIGA_DEPOIS" = "1" ]; then
  for k in $CHAVES_IDA; do [ "$(est "$k")" = "DEPOIS" ] || die "a 450000 está DEPOIS mas a $(nome_mig "$k") não: estado incoerente. Não desfaço no escuro. Avise."; done
fi

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
STAMP="$(date +%Y%m%d-%H%M%S)"
PASTA="$BKP_RAIZ/volta-$STAMP"; mkdir -p "$PASTA" && chmod 700 "$PASTA"
LOG="$BKP_RAIZ/volta-$STAMP.log"

# ---- o plano, numerado ----
NPASSOS=0; [ "$LIGA_DEPOIS" = "1" ] && NPASSOS=$((NPASSOS + 1)); NPASSOS=$((NPASSOS + 1))   # a 450000_down (se houver) + o SITE
for k in $PLANO; do NPASSOS=$((NPASSOS + 1)); done
echo
echo "ONDE ESTAMOS: situação do banco = $(resultado "$SAIDA" situacao). A volta tem $NPASSOS passo(s), NESTA ordem (o script não pula nem inverte):"
I=0
if [ "$LIGA_DEPOIS" = "1" ]; then I=$((I + 1)); echo "   passo $I de $NPASSOS: $(nome_mig "$CHAVES_LIGA")_down   — $(descricao_down "$CHAVES_LIGA")"; fi
I=$((I + 1)); echo "   passo $I de $NPASSOS: SITE velho = o 63º ($VERSAO_63)   — conferido por leitura do Cloudflare antes de seguir"
for k in $PLANO; do I=$((I + 1)); echo "   passo $I de $NPASSOS: $(nome_mig "$k")_down   — $(descricao_down "$k")"; done
echo "   (os _down_drop NÃO fazem parte: o kit nunca os roda.)"
echo
echo "O QUE VOLTA E O QUE NÃO VOLTA:"
echo "   - Funções: voltam ao texto de antes (as novas ficam neutralizadas/inertes; só as 2 do corvo, da 380000, são removidas). Colunas (tenant_config.loss_padrao, kanban_transicoes, revenda_kanban_transicoes, modelos.lacrado_em/lacrado_por_nome) e CHECKs FICAM (inertes): só o _down_drop os remove."
echo "   - NENHUM dado é apagado pelos _down. Produto que alguém FECHOU (Lacrado) depois da ida continua com lacrado = verdadeiro; só deixa de ter o autor/data visível e a trava de grade deixa de existir."
echo "   - Linhas da Explosão que já ficaram VAZIAS (NULL) ficam vazias; o site antigo as mostra pré-preenchidas e o Salvar dele grava a planejada no lugar do conferido."
echo "   - O estoque de aviamento volta a baixar pela regra de antes (veja a conferência de dado abaixo)."
CHAVE_LAC="$(resultado "$SAIDA" chave_lacrado_linhas)"
case "$CHAVE_LAC" in ""|*[!0-9]*) CHAVE_LAC=0 ;; esac
if [ "$CHAVE_LAC" -gt 0 ]; then
  echo "   - ⚠️ A chave de permissão criacao_planejamento:fechar_lacrado tem $CHAVE_LAC linha(s) (user_permissions/papel_permissoes: o uso normal da delegação do Lacrado). A volta NÃO as apaga e elas FICAM: a ida de novo PARA no Passo 0/469000 (\"alguém recebeu a chave antes da delegação existir\") enquanto elas existirem. Remover é DECISÃO DO DONO/controlador (o kit não apaga dado); anote quem tinha a chave para devolver depois da nova ida."
fi

# ---- o backup da ida: o dump ainda é o que o marcador diz? (a volta de emergência NÃO é bloqueada por isso: só avisa e pede SEM-BACKUP) ----
USADO="$BKP_RAIZ/backup-usado-na-ida.txt"
BK_USADO=""; [ ! -s "$USADO" ] || BK_USADO="$(sed -n 's/^pasta //p' "$USADO" | head -1)"
BK_PROBLEMA=""
if [ -z "$BK_USADO" ]; then BK_PROBLEMA="não achei o registro do backup da ida ($USADO)"
elif [ ! -d "$BK_USADO" ]; then BK_PROBLEMA="a pasta do backup da ida ($BK_USADO) não existe mais"
else BK_PROBLEMA="$(confere_dump_do_backup "$BK_USADO" 2>&1 >/dev/null || true)"; fi
echo
if [ -z "$BK_PROBLEMA" ] && ! backup_da_pasta_confere_alvo "$BK_USADO"; then
  # o dump existe e confere com o marcador, mas o marcador é de OUTRO banco/modo: só AVISO (a volta nunca fica bloqueada por isso; os _down não dependem do dump)
  echo "⚠️ AVISO — BACKUP DA IDA: $(msg_backup_outro_alvo "$BK_USADO")."
  echo "   Ele NÃO é a volta manual dos dados DESTE banco (não conte com ele). A volta SEGUE e NÃO é bloqueada por isso (os _down não dependem do dump); avise o controlador depois."
elif [ -z "$BK_PROBLEMA" ]; then
  echo "BACKUP DA IDA: $BK_USADO — dump conferido contra o marcador (existe, tamanho e md5 certos; mesmo modo e alvo). Ele É a volta manual dos dados: não o apague."
  if grep -q '^situacao_na_ida .*REFEITO' "$USADO" 2>/dev/null; then echo "   (o registro foi REFEITO depois da ida: o kit não sabe se este dump é de antes ou de depois dela; não conte com ele como o estado de antes. Os _down desta volta é que desfazem a ida.)"; fi
else
  echo "⚠️ BACKUP DA IDA: $BK_PROBLEMA."
  echo "   Os _down NÃO dependem do dump (eles desfazem funções/gatilhos; nenhum deles restaura dado), então a volta ainda é possível — mas se algo der errado DEPOIS, não haverá a rede de segurança do dump. A volta NÃO é bloqueada."
  c=""; read -r -p "Digite SEM-BACKUP para seguir assim mesmo (qualquer outra coisa PARA; nada foi desfeito): " c || c=""
  [ "$c" = "SEM-BACKUP" ] || { echo "parado por você. Nada foi desfeito."; exit 1; }
fi

# ---- conferência de dado (a baixa de aviamento) e listas a guardar ----
N_BAIXA=0
if [ "$(est 440000)" = "DEPOIS" ]; then
  SQL_BAIXA="FROM public.cad_aviamentos ca JOIN public.cad k ON k.id = ca.cad_id AND k.enviado_corte WHERE ca.aviamento_id IS NOT NULL AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0)"
  N_BAIXA="$({ echo 'BEGIN TRANSACTION READ ONLY;'; echo "SELECT count(*) $SQL_BAIXA;"; echo 'ROLLBACK;'; } | psql -X -q -At -v ON_ERROR_STOP=1 -f -)" || die "não consegui contar as linhas que a volta faria mudar a baixa de aviamento: não desfaço no escuro."
  case "$N_BAIXA" in ""|*[!0-9]*) die "contagem inesperada da baixa de aviamento ('$N_BAIXA'): não desfaço no escuro." ;; esac
fi
CSV_BAIXA="$PASTA/linhas-baixa-mudaria.csv"
if [ "$N_BAIXA" -gt 0 ]; then
  echo
  echo "⚠️ DADO: $N_BAIXA linha(s) de aviamento de CAD JÁ CORTADO (0 digitado ou vazio, com planejada > 0) MUDARIAM a baixa de estoque ao voltar (a baixa de hoje -> a baixa depois da volta):"
  { echo 'BEGIN TRANSACTION READ ONLY;'; echo "SELECT t.nome AS loja, m.ref, m.nome AS produto, av.codigo AS aviamento, ca.quantidade_separar AS a_separar, ca.quantidade_enviar AS planejada, COALESCE(ca.quantidade_separar, 0) AS baixa_hoje, COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) AS baixa_depois_da_volta, k.id AS cad_id FROM public.cad_aviamentos ca JOIN public.cad k ON k.id = ca.cad_id AND k.enviado_corte JOIN public.modelos m ON m.id = k.modelo_id JOIN public.tenants t ON t.id = m.tenant_id LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id WHERE ca.aviamento_id IS NOT NULL AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0) ORDER BY 1, 2, 4;"; echo 'ROLLBACK;'; } | psql -X -q -v ON_ERROR_STOP=1 --csv -f - > "$CSV_BAIXA" || die "não consegui salvar a lista das linhas em $CSV_BAIXA: não desfaço no escuro."
  head -41 "$CSV_BAIXA" | cut -c1-200
  [ "$N_BAIXA" -le 40 ] || echo "   ... (só as 40 primeiras; a lista COMPLETA com $N_BAIXA linhas está em $CSV_BAIXA)"
  echo "   Lista salva em: $CSV_BAIXA"
  echo "   Guarde também a lista INTEIRA dos itens CONFERIDOS (a 450000_down avisa que, depois da volta, um Salvar do Sheet troca o número conferido pelo planejado): este script a salva em $PASTA/conferidos-antes-da-volta.csv quando supabase/consultas/lossg_conferidos_antes_da_volta.sql está no checkout."
  echo "   Duas saídas: (a) aceitar que a baixa desses CADs volte a ser a planejada (digite as confirmações abaixo) ou (b) corrigir os dados ANTES (então responda qualquer outra coisa e rode ./volta.sh de novo)."
fi
CONF_CSV="supabase/consultas/lossg_conferidos_antes_da_volta.sql"
if [ "$LIGA_DEPOIS" = "1" ] || [ "$(est 430000)" = "DEPOIS" ]; then
  if [ -f "$ROOT/$CONF_CSV" ]; then
    roda_consulta_ro "$CONF_CSV" "$PASTA/conferidos-antes-da-volta.csv" || die "não consegui rodar/salvar a lista dos CONFERIDOS ($CONF_CSV): GUARDE-A antes de voltar (é ela que permite refazer a conferência). Não desfaço sem ela."
    echo
    echo "Lista dos itens CONFERIDOS na Explosão (para refazer a conferência depois da volta) salva em: $PASTA/conferidos-antes-da-volta.csv ($(( $(wc -l < "$PASTA/conferidos-antes-da-volta.csv") - 1 )) item(ns))."
  else
    echo
    echo "AVISO: $CONF_CSV NÃO está neste checkout (ela vem com a frente do Loss): a lista dos itens CONFERIDOS NÃO foi salva. Depois da volta o Salvar do Sheet troca o número conferido pelo planejado; se você precisa dela, rode essa consulta (só leitura) a partir da worktree da frente do Loss ANTES de seguir."
    c=""; read -r -p "Digite SEM-LISTA para seguir mesmo assim (qualquer outra coisa PARA; nada foi desfeito): " c || c=""
    [ "$c" = "SEM-LISTA" ] || { echo "parado por você. Nada foi desfeito."; exit 1; }
  fi
fi

JA_DESFEZ=0   # vira 1 depois do 1º _down aplicado: a mensagem de "parado por você" não pode dizer "nada foi desfeito" quando já houve passo desfeito (M1)
pede() {   # $1 = palavra que tem de ser digitada, $2 = pergunta
  local ok="" suf="nada foi desfeito ainda"
  [ "$JA_DESFEZ" = "0" ] || suf="o que já foi desfeito continua desfeito"
  read -r -p "$2 Digite $1 para continuar (qualquer outra coisa PARA; $suf): " ok || ok=""
  if [ "$ok" != "$1" ]; then
    if [ "$JA_DESFEZ" = "0" ]; then echo "parado por você. Nada foi desfeito."
    else echo "parado por você. O que JÁ foi desfeito ANTES continua desfeito (o plano acima mostra quais passos); este passo e os seguintes NÃO foram feitos. Rode ./volta.sh de novo para retomar de onde parou: ele lê o estado real do banco e continua."; fi
    exit 1
  fi
}
echo
echo "Alvo (sem senha): $(db_alvo_seguro "$DB")  |  modo: $(modo_atual)"
pede VOLTA "VOLTA INTEIRA, sem pausa, nos $NPASSOS passo(s) acima?"
CONF450=""; CONF440=""
if [ "$N_BAIXA" -gt 0 ]; then
  [ "$LIGA_DEPOIS" = "0" ] || { pede ACEITO-BAIXA-450000 "Aceita que a baixa de $N_BAIXA linha(s) de aviamento volte a ser a PLANEJADA (confirmação da 450000_down)?"; CONF450="app.confirmo_baixa_voltar_450000"; }
  pede ACEITO-BAIXA-440000 "Aceita que a baixa de $N_BAIXA linha(s) de aviamento volte a ser a PLANEJADA (confirmação da 440000_down)?"; CONF440="app.confirmo_baixa_voltar_440000"
fi

# ---- execução ----
desfaz_mig() {   # $1 = chave, $2 = passo (texto), $3 = NOME da GUC de confirmação (ou vazio); aplica o _down dela (pino + repetição em 55P03/40P01) e confere que NÃO ficou DEPOIS
  local k="$1" n rel; n="$(nome_mig "$k")"; rel="supabase/rollback/${n}_down.sql"
  echo; echo "── $2: ${n}_down   — $(descricao_down "$k")"
  confere_file_pin "$rel"
  APLICA_GUC="${3:-}" aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
  echo "   $k desfeita em ${DURACAO_ULTIMA} s"
  SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 depois de ${n}_down não conseguiu ler o banco. Avise. Log: $LOG"; }
  [ "$(est "$k")" != "DEPOIS" ] || die "$n continua DEPOIS depois do _down. Avise. Log: $LOG"
  JA_DESFEZ=1
}
site_voltou() {   # o SITE velho (63º) tem de estar ativo ANTES de qualquer _down que não seja o da 450000
  echo; echo "── $1: SITE velho = o 63º ($VERSAO_63)"
  if [ "$SITE_PAINEL" = "1" ]; then
    echo "   (modo --site-voltou-no-painel: a leitura no Cloudflare foi trocada pela sua palavra)"
    pede SITE-VOLTOU "Você VIU no painel (Workers > sistrama > Deployments) o 63º ($VERSAO_63) como versão ATIVA a 100%?"
    return 0
  fi
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    if [ "$VERSAO_ATIVA" = "$VERSAO_63" ]; then echo "   site ATIVO = o 63º ($VERSAO_63) ✔ (única versão a 100%)."; return 0; fi
    echo "   O site ATIVO agora é $VERSAO_ATIVA — NÃO é o 63º. Volte o site AGORA (o resto da volta espera):"
    echo "     painel Cloudflare (Workers > sistrama > Deployments > a versão $VERSAO_63 > Rollback)   ou"
    echo "     cd \"$ROOT\" && npx wrangler rollback $VERSAO_63 --name sistrama"
    c=""; read -r -p "   Quando o site tiver voltado, aperte ENTER para eu conferir de novo (ou digite PARAR para sair; o banco continua como está): " c || c="PARAR"
    [ "$c" != "PARAR" ] || { echo "parado por você. NÃO desfiz mais nada. O banco está como estava neste ponto (rode ./volta.sh de novo: ele retoma por onde parou)."; exit 1; }
  done
}

I=0
if [ "$LIGA_DEPOIS" = "1" ]; then I=$((I + 1)); desfaz_mig "$CHAVES_LIGA" "passo $I de $NPASSOS" "$CONF450"; fi
I=$((I + 1)); site_voltou "passo $I de $NPASSOS"
for k in $PLANO; do
  I=$((I + 1))
  if [ "$k" = "440000" ]; then desfaz_mig "$k" "passo $I de $NPASSOS" "$CONF440"; else desfaz_mig "$k" "passo $I de $NPASSOS" ""; fi
done

echo
echo "== estado depois da volta =="
grep -E "^RESULTADO (${RX64}situacao|ordem)" <<<"$SAIDA" || true
for k in $CHAVES_IDA $CHAVES_LIGA; do
  [ "$(est "$k")" != "DEPOIS" ] || die "$(nome_mig "$k") ainda está DEPOIS. Avise."
done
echo
echo "BANCO VOLTOU (nenhuma migration do 64º está mais DEPOIS) e o SITE é o 63º. Nenhum dado foi apagado pelos _down. Log: $LOG | pasta da volta: $PASTA"
echo "Colunas e funções neutralizadas FICAM (inertes). Os 6 _down_drop NÃO foram rodados (por desenho): rodá-los é decisão do dono, em horário calmo, só depois de tudo conferido."
echo "Para aplicar de novo: cd \"$KIT\" && ./ida.sh   (a ida decide por md5 o que aplicar; a 450000 só depois do site; ela EXIGE um backup NOVO de menos de 6 h: rode ./backup.sh antes)."
CHAVE_LAC_FIM="$(resultado "$SAIDA" chave_lacrado_linhas)"; case "$CHAVE_LAC_FIM" in ""|*[!0-9]*) CHAVE_LAC_FIM=0 ;; esac
if [ "$CHAVE_LAC_FIM" -gt 0 ]; then echo "⚠️ ATENÇÃO: $CHAVE_LAC_FIM linha(s) da chave criacao_planejamento:fechar_lacrado (user_permissions/papel_permissoes) FICARAM: a ida de novo vai PARAR no Passo 0 (a 469000 recusa) até o dono/controlador decidir remover (o kit não apaga dado)."; fi
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R)."
