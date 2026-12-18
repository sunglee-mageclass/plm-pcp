#!/usr/bin/env bash
# DEPLOY A2 (63º: LOSS do tecido) — IDA DO BANCO (roda ANTES do site; banco antes do site). Quem roda: o DONO (ou o Claude, com a liberação EXPLÍCITA dele PARA ESTE deploy, na hora/dia que ele marcar).
# ORDEM ÚNICA:  370000 → 375000 → SITE   (as 16 migrations do Deploy A já estão em produção; a 360000 está reservada e não existe).   Depois: ./portao-site.sh e o SITE, por ÚLTIMO.
# As duas são SÓ CATÁLOGO (370000 = 1 CREATE FUNCTION + 2 CREATE OR REPLACE; 375000 = 1 CREATE OR REPLACE): nenhuma trava de tabela, nenhum dado muda, QUALQUER hora. O passo mostra o que faz, pede SIM e é cronometrado; depois dele o Passo 0 (só banco) confere que ELA
# ficou DEPOIS, que a ordem é um prefixo, que nenhuma função saiu da cadeia dos cabeçalhos e que as dependências intocadas seguem iguais. 55P03/40P01 = NADA mudou naquele arquivo: o kit repete o MESMO arquivo (até 3 tentativas).
# É RETOMÁVEL e idempotente: rode ./ida.sh de novo e ele pula o que já está DEPOIS (decide pelo md5 vivo). A migration tem BEGIN/COMMIT e guarda md5 próprios (recusa texto estranho: P0001 loss370_fn / loss375).
#   ./ida.sh [--aceito-sem-dump]
# O BACKUP COMPLETO (OK-COMPLETO, com o pg_dump conferido) é EXIGIDO por padrão (rede de segurança geral do deploy). Como as duas NÃO mudam dado (só texto de função, desfeito pelos _down), seguir só com o backup SEM dump
# (./backup.sh --sem-dump, OK-SEM-DUMP) é DECISÃO DO DONO (painel): só então ./ida.sh --aceito-sem-dump e digitar SEM-DUMP quando o kit pedir.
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

desc_mig() {
  case "$1" in
    370000) echo "LOSS do tecido: necessidade com perda, card cortado pela enviada, crédito do cortado: 1 função nova + 2 funções (só catálogo). Nenhum dado muda." ;;
    375000) echo "% Loss mudado no Plan. Tecido vale também no % Loss CAD (antes o Salvar do Planejamento o desfazia) + linha na Auditoria: 1 função trocada (só catálogo). Nenhum dado muda na ida." ;;
    *) die "ida.sh: falta a descrição da migration $1 em desc_mig (acrescente a linha; a lista é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
trava_mig() {
  case "$1" in
    370000|375000) echo "só catálogo — QUALQUER hora" ;;
    *) die "ida.sh: falta a trava da migration $1 em trava_mig (acrescente $1 à lista 'só catálogo' ou descreva a trava; a lista é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
# Fail-closed ANTES de qualquer coisa: toda migration da lista tem descrição e trava aqui (senão o kit pararia só NO MEIO da ida, depois de já ter aplicado as anteriores).
for _k in $CHAVES_IDA; do _d="$(desc_mig "$_k")" || exit 1; _t="$(trava_mig "$_k")" || exit 1; done

mostra_atividade() {   # M9: a leitura "horário calmo?" do Passo 0 (E3e), REPETIDA agora, na hora de cada passo que pega trava (só leitura; falha = só avisa)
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
le_estado() {   # relê o estado vivo (só banco, modo --volta: não para por "decisão do dono"; as conferências abaixo são explícitas)
  OUTV="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$OUTV"; die "não consegui LER o banco (a conexão caiu?). Nada de novo foi aplicado: rode ./ida.sh de novo — ele é retomável e decide pelo md5 vivo. Log: ${LOG:-}"; }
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
  echo "   estado: m$k = DEPOIS ✔ (ordem OK, 0 função fora da cadeia, dependências intocadas iguais)"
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
echo "== estado ANTES da ida (Passo 0 inteiro: git + banco, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|     migrations|       |RESUMO|  OK |  AVISO|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-260 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"
if [ "$SIT" = "POS-IDA" ]; then
  echo
  echo "As $N_MIGS migrations JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente). Só reconferi o estado."
  echo "Falta o SITE: ./portao-site.sh."
  exit 0
fi
OUTV="$SAIDA"
BK="$(backup_recente)"
if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
  BACKUP_ACEITA_SEM_DUMP=1; BK="$(backup_recente)"
  if [ -n "$BK" ] && [ ! -f "$BK/OK-COMPLETO" ]; then
    echo; echo "⚠️ ATENÇÃO: o backup mais recente ($BK) NÃO tem o pg_dump (OK-SEM-DUMP). As migrations não mudam dado (só texto de função; o texto de antes está em funcoes-antes.sql e os _down o devolvem), mas isto é DECISÃO DO DONO (pelo painel)."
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
echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: decisão do dono, SEM-DUMP digitado" ))"
echo
echo "VAI APLICAR (um passo por vez; o que já está DEPOIS é pulado):"
for k in $CHAVES_IDA; do echo "   - $(nome_mig "$k")   [$(resultado "$SAIDA" "m$k")]"; done
echo "   Só catálogo — QUALQUER hora (nenhuma trava de tabela). 55P03/40P01 = nada mudou; o kit repete o arquivo."
echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
echo "PASSO 0 DE AGORA: $(resultado "$SAIDA" lojas) loja(s) | $(resultado "$SAIDA" modelos) cards | movimentos de kanban $(resultado "$SAIDA" kanban_hist) | auditoria $(resultado "$SAIDA" audit_log) | OCs de tecido $(resultado "$SAIDA" ocs_tecido)"
echo
echo "Logo depois da ida: ./portao-site.sh e PUBLIQUE O SITE sem demora (site VELHO + banco novo por minutos é aceitável: o \"a comprar ao vivo\" do site velho subestima até recarregar; site NOVO + banco VELHO NÃO)."
ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | estado conferido e backup feito? Digite SIM para COMEÇAR (cada passo ainda pede o seu SIM): " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
# Confere DE NOVO, depois da espera do SIM, que os SQL (e o pins.txt) ainda são os aprovados e relê o estado e as contagens de ANTES.
pins_ok
le_estado
MODELOS0="$(resultado "$OUTV" modelos)"; OCS0="$(resultado "$OUTV" ocs_tecido)"; KH0="$(resultado "$OUTV" kanban_hist)"; AL0="$(resultado "$OUTV" audit_log)"

for k in $CHAVES_IDA; do passo_mig "$k"; le_estado; done

echo
echo "== estado DEPOIS da ida (Passo 0 inteiro, só banco) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 depois da ida NÃO está limpo (veja acima). NÃO publique o site; avise o controlador. NÃO rode a volta sem falar com ele. Log: $LOG"; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" | cut -c1-200 || true
[ "$(resultado "$SAIDA2" situacao)" = "POS-IDA" ] || die "a situação final não é POS-IDA ($(resultado "$SAIDA2" situacao)). NÃO publique o site."
# a ida NÃO apaga linha de tabela nenhuma: as contagens não podem DIMINUIR (AUMENTAR = alguém usou o sistema durante a janela: só aviso)
confere_contagem "modelos (cards)" "$MODELOS0" "$(resultado "$SAIDA2" modelos)"
confere_contagem "ocs_tecido" "$OCS0" "$(resultado "$SAIDA2" ocs_tecido)"
confere_contagem "modelo_kanban_historico" "$KH0" "$(resultado "$SAIDA2" kanban_hist)"
confere_contagem "audit_log" "$AL0" "$(resultado "$SAIDA2" audit_log)"
echo
echo "OK: as $N_MIGS migrations DEPOIS | situação POS-IDA | cards $MODELOS0 -> $(resultado "$SAIDA2" modelos), OCs de tecido $OCS0 -> $(resultado "$SAIDA2" ocs_tecido)."
echo "TEMPOS desta ida:$TEMPOS"
echo "(log: $LOG)"
echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R) depois do site novo."
