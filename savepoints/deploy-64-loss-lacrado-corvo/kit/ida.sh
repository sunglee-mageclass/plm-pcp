#!/usr/bin/env bash
# DEPLOY 64 (Loss geral + Lacrado + Corvo) — IDA DO BANCO (roda ANTES do site; banco antes do site). Quem roda: o DONO (ou o Claude, com a liberação EXPLÍCITA dele PARA ESTE deploy, na hora/dia que ele marcar).
# ORDEM ÚNICA DA IDA (13 migrations; 20261231<chave>):  380000 → 400000 → 410000 → 420000 → 430000 → 440000 → 460000 → 469000 → 470000 → 480000 → 500000 → 510000 → 520000 → SITE → 450000.
#   A 450000 (a que LIGA a Explosão vazia) NÃO é desta ida: ela roda por ÚLTIMO, SÓ depois do site novo no ar e conferido (./portao-site.sh --no-ar), com ./liga.sh. Esta ida PARA antes dela, de propósito.
# ⚠️ HORÁRIO CALMO: o 64º cria gatilhos e colunas em tabelas que TODOS usam (tenant_config, modelos, modelo_grades e 6 tabelas dos pedidos de OC). Cada uma dessas pega uma trava curta (lock_timeout; 55P03 = NADA mudou,
#   o kit repete o MESMO arquivo, até 3 tentativas). As que só trocam texto de função (380000, 410000, 420000, 430000, 440000, 469000, 500000) não travam tabela. Quem NÃO pode errar: rode quando ninguém estiver salvando.
# O passo mostra o que faz, pede SIM e é cronometrado; ANTES de cada passo e DEPOIS dele o Passo 0 (só banco, ESTRITO) confere: a migration ficou DEPOIS, a ordem é um prefixo, nenhuma função saiu da cadeia dos cabeçalhos,
# as dependências intocadas seguem iguais e as travas do 64º (Loss geral, porta direta de escrita, chave do Lacrado) continuam livres.
# É RETOMÁVEL e idempotente: rode ./ida.sh de novo e ele pula o que já está DEPOIS (decide pelo md5 vivo). Cada migration tem BEGIN/COMMIT e guardas próprias (recusam texto estranho, P0001).
#   ./ida.sh [--aceito-sem-dump]
# O BACKUP COMPLETO (OK-COMPLETO, com o pg_dump conferido) é EXIGIDO por padrão. Seguir só com o backup SEM dump (./backup.sh --sem-dump, OK-SEM-DUMP) é DECISÃO DO DONO (painel): só então ./ida.sh --aceito-sem-dump e digitar SEM-DUMP.
#   (Desta vez a ida CRIA colunas, CHECKs e gatilhos — o que não volta sozinho por pg_dump parcial —: sem o dump completo, a volta só desfaz o que o _down desfaz.)
# O DUMP do backup é conferido AQUI contra o marcador (existência, tamanho e md5: pega arquivo cortado/trocado/apagado depois do backup). A pasta usada fica registrada em backup-usado-na-ida.txt (a liga e a volta conferem a MESMA).
# Só UMA execução que altera o banco por vez (trava em $BKP_RAIZ/trava-escrita-kit.lock; se uma queda deixar a trava, a mensagem diz o comando para soltá-la). Todo SQL aplicado leva idle_in_transaction_session_timeout = 15 s (transação presa é derrubada e desfeita).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

ACEITA_SEM_DUMP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --aceito-sem-dump) ACEITA_SEM_DUMP=1; shift ;;
    *) die "uso: ./ida.sh [--aceito-sem-dump]" ;;
  esac
done
db_init
kit_trava_escrita "ida.sh"

desc_mig() {
  case "$1" in
    380000) echo "Corvo (fase 1): 2 funções NOVAS (quem pode preencher cada pendência — só nomes). Nenhum dado muda." ;;
    400000) echo "% Loss padrão da loja: coluna NOVA tenant_config.loss_padrao (vazia em todas as lojas) + CHECK 0..100 e salvar_config_loja aceita a chave. Nenhum dado muda (a coluna nasce NULL)." ;;
    410000) echo "Insumos/aviamentos criados pelo sistema nascem com o % Loss padrão da loja: 2 funções trocadas. Nenhum dado muda; linha que já existe não muda." ;;
    420000) echo "Explosão: linha vazia existe e o ENVIO sem conferência é BLOQUEADO (a chave nasce DESLIGADA: só a 450000 a liga, depois do site); Salvar entra na Auditoria; REVOGA o EXECUTE de 2 gravadores antigos (authenticated). 7 funções. Nenhum dado muda." ;;
    430000) echo "Explosão: gravadores de fora da Explosão deixam de criar/apagar conferência (tudo atrás da chave, DESLIGADA até a 450000): 5 funções trocadas. Nenhum dado muda." ;;
    440000) echo "Estoque de aviamento: a baixa passa a ser SÓ o número informado e a reserva conta o % Loss: 3 funções trocadas. A guarda recusa se a baixa de algum CAD já cortado MUDARIA (o Passo 0 já olhou). Nenhum dado muda." ;;
    460000) echo "Corvo (fase 2): 2 colunas NOVAS em tenant_config (\"pode ir para\" por coluna do kanban; nascem '{}') + 2 CHECKs e salvar_config_loja aceita as chaves. Nenhum dado muda." ;;
    469000) echo "Lacrado: a permissão \"Fechar/reabrir lacrado\" entra na DELEGAÇÃO (só quem tem a chave concede/retira): 2 funções trocadas. Recusa se alguém já recebeu a chave. Nenhum dado muda." ;;
    470000) echo "Lacrado: botão Fechar/Reabrir por RPC: 2 colunas NOVAS em modelos (lacrado_em, lacrado_por_nome) + CHECK + gatilho \"a coluna lacrado só muda pela RPC\" + 6 funções. Nenhum dado muda (o Lacrado antigo fica sem autor, como 'Sistema')." ;;
    480000) echo "Lacrado: a grade PLANEJADA do produto lacrado fica TRAVADA no banco (gatilhos em modelo_grades e na exclusão do card) + 3 funções. Nenhum dado muda." ;;
    500000) echo "Lacrado aparece como STATUS no Exportar e no Relatório (só exibição): 2 funções trocadas. Nenhum dado muda." ;;
    510000) echo "Lacrado: a grade PEDIDA da OC do produto COMPRADO (acabado e importado) fica travada quando o card está lacrado, e o produto comprado de card lacrado não se exclui pela tela dele: 10 gatilhos em 6 tabelas + 9 funções. A guarda recusa se authenticated/anon têm escrita direta nessas tabelas. Nenhum dado muda." ;;
    520000) echo "Lacrado: a grade PROGRAMADA também fica travada quando o produto está fechado (salvar_grade_programada recusa com 42501 lacrado_grade_travada; só a grade real continua livre): 1 função trocada. Nenhum dado muda." ;;
    *) die "ida.sh: falta a descrição da migration $1 em desc_mig (acrescente a linha; a lista é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
trava_mig() {
  case "$1" in
    380000|410000|420000|430000|440000|469000|500000|520000) echo "só catálogo (sem trava de tabela)" ;;
    400000) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em tenant_config por instantes (lock_timeout 1,5 s; 55P03 = nada mudou, o kit repete)" ;;
    460000) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em tenant_config por instantes (lock_timeout; 55P03 = nada mudou, o kit repete)" ;;
    470000) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em modelos por instantes (colunas + CHECK + gatilho; lock_timeout; 55P03 = nada mudou, o kit repete)" ;;
    480000) echo "HORÁRIO CALMO — trava curta em modelo_grades e modelos (2 gatilhos; lock_timeout; 55P03 = nada mudou, o kit repete)" ;;
    510000) echo "HORÁRIO CALMO — trava curta em 6 tabelas dos pedidos de OC (10 gatilhos; lock_timeout; 55P03 = nada mudou, o kit repete)" ;;
    *) die "ida.sh: falta a trava da migration $1 em trava_mig (acrescente $1 à lista 'só catálogo' ou descreva a trava; a lista é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
# Fail-closed ANTES de qualquer coisa: toda migration da lista tem descrição e trava aqui (senão o kit pararia só NO MEIO da ida, depois de já ter aplicado as anteriores).
for _k in $CHAVES_IDA; do _d="$(desc_mig "$_k")" || exit 1; _t="$(trava_mig "$_k")" || exit 1; done

mostra_atividade() {   # a leitura "horário calmo?" do Passo 0, REPETIDA agora, na hora de cada passo que pega trava (só leitura; falha = só avisa)
  local r
  r="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) || ' consulta(s) ativa(s); ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) || ' transação(ões) aberta(s) há mais de 1 min (esperado 0)'" 2>/dev/null)" || r=""
  if [ -n "$r" ]; then echo "   Atividade AGORA: $r"; else echo "   (não consegui medir a atividade agora; confira que o horário é calmo)"; fi
}
pede_sim() {   # $1 = pergunta
  local ok=""
  read -r -p "$1 Digite SIM para aplicar (qualquer outra coisa para PARAR; é seguro parar, a ida é retomável): " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "parado por você. Nada deste passo foi aplicado; rode ./ida.sh de novo para retomar."; exit 1; }
}

OUTV=""; TEMPOS=""
le_estado() {   # relê o estado vivo pelo Passo 0 ESTRITO (só banco): INESPERADO e as travas do 64º (Loss geral, porta direta, chave do Lacrado) PARAM aqui, antes de aplicar qualquer passo
  OUTV="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$OUTV"; die "o Passo 0 (só banco, estrito) não está limpo ou não consegui LER o banco (veja acima). NADA de novo foi aplicado neste passo: resolva o que ele aponta e rode ./ida.sh de novo — ele é retomável e decide pelo md5 vivo. Log: ${LOG:-}"; }
}
confere_estado_pos() {   # $1 = chave que acabou de ser aplicada (ou vazio)
  local k="${1:-}"
  le_estado
  if [ -n "$k" ] && [ "$(resultado "$OUTV" "m$k")" != "DEPOIS" ]; then
    mostra_falha_passo0 "$OUTV"; die "depois de aplicar $(nome_mig "$k") o estado dela é '$(resultado "$OUTV" "m$k")', não DEPOIS. PARE e avise (NÃO rode a volta sem falar com o controlador). Log: $LOG"
  fi
  [ "$(resultado "$OUTV" ordem)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "a ordem das migrations ficou fora do prefixo esperado. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" funcoes_fora_da_cadeia)" = "0" ] || { mostra_falha_passo0 "$OUTV"; die "há função fora da cadeia dos cabeçalhos depois deste passo. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" intocadas)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "uma dependência que a entrega não toca mudou de md5. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" acl_novas)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "uma função NOVA interna ficou executável por anon/PUBLIC/authenticated. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" "m$CHAVES_LIGA")" = "ANTES" ] || { mostra_falha_passo0 "$OUTV"; die "a 450000 (a que liga a Explosão vazia) NÃO está em ANTES: ela só roda DEPOIS do site (./liga.sh). PARE e avise. Log: $LOG"; }
}
guarda_tempo() { TEMPOS="$TEMPOS
   $1: ${DURACAO_ULTIMA} s"; }

aplica_mig() {   # $1 = chave; confere o pino, aplica (com repetição em 55P03/40P01) e confere o estado depois
  local k="$1" n; n="$(nome_mig "$k")"
  confere_file_pin "supabase/migrations/$n.sql"
  aplica_sql "$MIG/$n.sql" "$n" "$LOG"
  rm -f "$LOG_ULTIMO"
  guarda_tempo "$n"
  confere_estado_pos "$k"
  echo "   estado: m$k = DEPOIS ✔ (ordem OK, 0 função fora da cadeia, dependências intocadas iguais, travas do 64º livres)"
}

passo_mig() {   # uma migration por passo, com SIM
  local k="$1" n est; n="$(nome_mig "$k")"; est="$(resultado "$OUTV" "m$k")"
  case "$est" in
    DEPOIS) echo "   ($n já está DEPOIS: pulo)"; return 0 ;;
    ANTES|NEUTRA) ;;
    *) die "$n em estado '$est' antes de aplicar: PARE e avise (nada foi aplicado neste passo)." ;;
  esac
  echo; echo "── PASSO: $n   [estado $est]"
  echo "   O que faz: $(desc_mig "$k")"
  echo "   Trava    : $(trava_mig "$k")"
  case "$(trava_mig "$k")" in "HORÁRIO CALMO"*) mostra_atividade ;; esac
  pede_sim "Aplicar $n?"
  aplica_mig "$k"
}


# ---------------------------------------------------------------------------------------------------------------------
echo "== estado ANTES da ida (Passo 0 inteiro: git + banco, só leitura, ESTRITO) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|     migrations|       |RESUMO|  OK |  AVISO|  PARAR|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-300 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"
case "$SIT" in
  POS-IDA)
    echo
    echo "As $N_MIGS migrations da ida JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente). Só reconferi o estado."
    garante_registro_do_backup   # a liga EXIGE o registro do backup da ida: se ele sumiu, é aqui que se refaz (sem aplicar nada)
    echo "Falta o SITE: ./portao-site.sh. A 450000 só DEPOIS do site (./liga.sh)."
    exit 0 ;;
  LIGADA)
    echo
    echo "O banco JÁ está completo (a ida E a 450000 estão DEPOIS): nada a aplicar. Para desfazer: ./volta.sh."
    exit 0 ;;
  PRE-IDA|MEIO|VOLTOU) ;;
  *) die "situação '$SIT' inesperada para a ida (esperado PRE-IDA, MEIO ou VOLTOU). Nada foi aplicado." ;;
esac
OUTV="$SAIDA"
BK="$(backup_recente)"
if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
  BACKUP_ACEITA_SEM_DUMP=1; BK="$(backup_recente)"
  if [ -n "$BK" ] && [ ! -f "$BK/OK-COMPLETO" ]; then
    echo; echo "⚠️ ATENÇÃO: o backup mais recente ($BK) NÃO tem o pg_dump (OK-SEM-DUMP). A ida não muda dado de usuário, mas CRIA colunas, CHECKs e gatilhos (o _down os desfaz); o texto de antes das funções está em funcoes-antes.sql. Isto é DECISÃO DO DONO (pelo painel)."
    sem=""; read -r -p "Digite SEM-DUMP para seguir mesmo assim (qualquer outra coisa PARA; nada foi aplicado): " sem || sem=""
    [ "$sem" = "SEM-DUMP" ] || { echo "parado por você. Rode ./backup.sh (completo) e depois ./ida.sh."; exit 1; }
  fi
fi
if [ -z "$BK" ]; then
  if tem_backup_sem_dump; then
    die "só achei backup SEM o pg_dump (OK-SEM-DUMP, < 6h): a ida EXIGE o backup COMPLETO (OK-COMPLETO, dump conferido). Rode ./backup.sh (sem --sem-dump; o Docker tem de estar no ar). Seguir sem dump é decisão do DONO (painel): só então ./ida.sh --aceito-sem-dump. Nada foi aplicado."
  fi
  die "não achei backup CONFERIDO de menos de 6h, do MESMO modo ($(modo_atual)) e do MESMO alvo ($(alvo_para_marca)) desta ida, em $BKP_RAIZ (marcador OK-COMPLETO; backup de outro banco/modo não vale). Rode ./backup.sh e volte. Nada foi aplicado."
fi
echo; echo "Conferindo o arquivo do dump contra o marcador do backup (existência, tamanho e md5; pode levar alguns segundos)..."
confere_dump_do_backup "$BK" || die "o backup $BK NÃO confere com o marcador dele (motivo acima): o dump está cortado, trocado ou sumiu, então NÃO serve de volta. Rode ./backup.sh de novo e depois ./ida.sh. Nada foi aplicado."
echo "OK dump conferido."
echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: decisão do dono, SEM-DUMP digitado" ))"
echo
echo "VAI APLICAR (um passo por vez, NESTA ordem; o que já está DEPOIS é pulado):"
for k in $CHAVES_IDA; do echo "   - $(nome_mig "$k")   [$(resultado "$SAIDA" "m$k")]   $(trava_mig "$k")"; done
echo "   NÃO entra nesta ida: $(nome_mig "$CHAVES_LIGA") — roda só DEPOIS do site (./liga.sh)."
echo "   55P03/40P01 = nada mudou; o kit repete o arquivo (até $TENTATIVAS_TRAVA tentativas)."
echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
echo "PASSO 0 DE AGORA: $(resultado "$SAIDA" lojas) loja(s) | $(resultado "$SAIDA" modelos) cards | movimentos de kanban $(resultado "$SAIDA" kanban_hist) | auditoria $(resultado "$SAIDA" audit_log) | OCs de tecido $(resultado "$SAIDA" ocs_tecido)"
echo "ATIVIDADE (auditoria nos últimos 15 min: $(resultado "$SAIDA" auditoria_15min); transações longas: $(resultado "$SAIDA" transacoes_longas)). Este deploy pega trava curta em tabelas de uso geral: só siga em HORÁRIO CALMO."
echo
echo "Logo depois da ida: ./portao-site.sh e PUBLIQUE O SITE sem demora (site VELHO + banco novo por minutos é aceitável: quem tiver o site velho aberto e mexer em produto FECHADO (Lacrado) vê \"Você não tem permissão para esta ação\" até recarregar; site NOVO + banco VELHO NÃO)."
ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | estado conferido, backup feito e horário calmo? Digite SIM para COMEÇAR (cada passo ainda pede o seu SIM): " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
# Confere DE NOVO, depois da espera do SIM, que os SQL (e o pins.txt) ainda são os aprovados e relê o estado e as contagens de ANTES.
pins_ok
le_estado
# Registra QUAL backup esta ida usou (a liga e a volta conferem o MESMO). Retomada (MEIO) mantém o registro se aquele backup ainda confere (o 1º backup é o ANTES verdadeiro); senão grava o de agora, com aviso.
USADO="$BKP_RAIZ/backup-usado-na-ida.txt"
GRAVA_USADO=1
if [ "$SIT" = "MEIO" ] && [ -f "$USADO" ]; then
  _pasta_antes="$(sed -n 's/^pasta //p' "$USADO" | head -1)"
  if [ -n "$_pasta_antes" ] && [ -d "$_pasta_antes" ] && confere_dump_do_backup "$_pasta_antes" 2>/dev/null && backup_da_pasta_confere_alvo "$_pasta_antes"; then GRAVA_USADO=0; echo "(retomada: mantenho o registro do backup da 1ª rodada: $_pasta_antes)"; else echo "AVISO: o backup registrado na 1ª rodada ($_pasta_antes) não confere mais, sumiu ou é de outro banco/modo: passo a registrar o de agora ($BK) — ele pode já ter sido feito com a ida pela metade."; fi
fi
if [ "$GRAVA_USADO" = "1" ]; then
  printf 'pasta %s\nsituacao_na_ida %s\nmodo %s\nalvo %s\ngravado em %s\n' "$BK" "$SIT" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$USADO"
fi
CONT0="$(for c in modelos ocs_tecido kanban_hist audit_log tenant_config; do printf '%s=%s ' "$c" "$(resultado "$OUTV" "$c")"; done)"
INFO0="$(for c in modelo_grades cad_aviamentos cad_etiquetas oc_pa_itens oc_pi_itens; do printf '%s=%s ' "$c" "$(resultado "$OUTV" "$c")"; done)"
cont() { awk -v k="$1" '{ for (i = 1; i <= NF; i++) { split($i, a, "="); if (a[1] == k) { print a[2]; exit } } }' <<<"$2"; }

for k in $CHAVES_IDA; do passo_mig "$k"; done

echo
echo "== estado DEPOIS da ida (Passo 0 inteiro, só banco, estrito) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 depois da ida NÃO está limpo (veja acima). NÃO publique o site; avise o controlador. NÃO rode a volta sem falar com ele. Log: $LOG"; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" | cut -c1-200 || true
[ "$(resultado "$SAIDA2" situacao)" = "POS-IDA" ] || die "a situação final não é POS-IDA ($(resultado "$SAIDA2" situacao)). NÃO publique o site."
# a ida NÃO apaga linha de tabela nenhuma: as contagens (das tabelas que só crescem) não podem DIMINUIR (AUMENTAR = alguém usou o sistema durante a janela: só aviso)
confere_contagem "modelos (cards)" "$(cont modelos "$CONT0")" "$(resultado "$SAIDA2" modelos)"
confere_contagem "ocs_tecido" "$(cont ocs_tecido "$CONT0")" "$(resultado "$SAIDA2" ocs_tecido)"
confere_contagem "modelo_kanban_historico" "$(cont kanban_hist "$CONT0")" "$(resultado "$SAIDA2" kanban_hist)"
confere_contagem "audit_log" "$(cont audit_log "$CONT0")" "$(resultado "$SAIDA2" audit_log)"
confere_contagem "tenant_config" "$(cont tenant_config "$CONT0")" "$(resultado "$SAIDA2" tenant_config)"
# as demais tabelas que o 64º toca são regravadas pelo uso normal (a grade e a Explosão apagam e regravam linhas): só INFORMAÇÃO, sem PARE
echo "Tabelas regravadas pelo uso normal (só informação; antes -> depois):"
for c in modelo_grades cad_aviamentos cad_etiquetas oc_pa_itens oc_pi_itens; do echo "   $c: $(cont "$c" "$INFO0") -> $(resultado "$SAIDA2" "$c")"; done
echo
echo "OK: as $N_MIGS migrations da ida DEPOIS | a 450000 ANTES (de propósito) | situação POS-IDA | cards $(cont modelos "$CONT0") -> $(resultado "$SAIDA2" modelos), OCs de tecido $(cont ocs_tecido "$CONT0") -> $(resultado "$SAIDA2" ocs_tecido)."
echo "TEMPOS desta ida:$TEMPOS"
echo "(log: $LOG)"
echo
echo "BANCO PRONTO PARA O SITE — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "DEPOIS do site no ar: ./portao-site.sh --no-ar (confere o site novo) e SÓ ENTÃO ./liga.sh (a 450000: liga a Explosão vazia). NÃO rode a 450000 antes do site."
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R) depois do site novo."
