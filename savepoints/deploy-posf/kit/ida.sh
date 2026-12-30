#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — IDA DO BANCO (roda ANTES do site; molde: kit do 71º). Retomável: lê a POSIÇÃO na cadeia (passo0.sh) e continua da migration seguinte.
# ORDEM (2 migrations; NÃO há chave depois do site): 999940 (requisito "Ajustes resolvidos" do kanban: 2 funções + 4 gatilhos em modelo_prova_comentarios)
# → 999950 (RPC do SLA por etapa do Exportar: 2 funções novas; termina com NOTIFY pgrst) → POS-IDA. Nenhuma migration apaga dado e nenhum card muda de coluna.
# JANELA: o site do 71º continua funcionando com o banco novo (as 2 migrations só ACRESCENTAM: nada que ele use muda de jeito). Só o site novo mostra o requisito na Config da Loja e o
# nível "SLA por etapa" do Exportar; antes do site novo ninguém chama as funções novas. Mesmo assim o site vai logo em seguida (README).
# Retomada: o kit nunca "pula" migration por achar que já está aplicada: só pela posição medida. 55P03 = nada mudou, o kit repete 3×.
# Por cima do NEUTRO (depois de uma volta só com _down): só com --re-ida (decisão do COORDENADOR) + a palavra RE-IDA; o sentido fica no arquivo ida-em-andamento.txt.
# Uso: ./ida.sh [--aceito-sem-dump] [--re-ida] [--so-passo0] [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

ACEITA_SEM_DUMP=0; SO_PASSO0=0; AUTO_SIM=0; LOCAL_DB_ARG=""; RE_IDA=0
while [ $# -gt 0 ]; do
  case "$1" in
    --aceito-sem-dump) ACEITA_SEM_DUMP=1; shift ;;
    --re-ida) RE_IDA=1; shift ;;
    --so-passo0) SO_PASSO0=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; LOCAL_DB_ARG="$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./ida.sh [--aceito-sem-dump] [--re-ida] [--so-passo0] [--local-copia <nome_do_banco>]" ;;
  esac
done
if [ "$SO_PASSO0" = "1" ]; then
  if [ -n "$LOCAL_DB_ARG" ]; then exec "$KIT/passo0.sh" --local-copia "$LOCAL_DB_ARG"; else exec "$KIT/passo0.sh"; fi
fi
[ -z "$LOCAL_DB_ARG" ] || ativa_local_copia "$LOCAL_DB_ARG"
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só é permitido em modo ensaio (KIT_ENSAIO=1 / --local-copia)"

db_init
kit_trava_escrita "ida.sh"

IDA_FASE="antes"; IDA_PARADA_PELO_DONO=0
ida_aviso_parada() {
  local rc="$1" lido
  set +e
  [ "$rc" -ne 0 ] || return 0
  case "$IDA_FASE" in aplicando) ;; *) return 0 ;; esac
  trap 'kit_limpa_pgpass; exit 130' INT; trap 'kit_limpa_pgpass; exit 143' TERM; trap 'kit_limpa_pgpass; exit 131' QUIT; trap 'kit_limpa_pgpass; exit 129' HUP
  echo; echo "(relendo o estado real do banco; só leitura…)"
  lido="$("$KIT/passo0.sh" --volta 2>&1)"
  echo
  if [ "$IDA_PARADA_PELO_DONO" = "1" ]; then echo "=== IDA PARADA POR VOCÊ ==="; else echo "=== A IDA PAROU (código de saída $rc) ==="; fi
  echo "Estado relido: situacao=$(resultado "$lido" situacao) posicao=$(resultado "$lido" posicao) (de $POS_BANCO) sentido=$(resultado "$lido" direcao)."
  echo "Cada migration é gravada inteira (BEGIN…COMMIT): as que entraram estão inteiras; a que parou não deixou nada."
  echo "  • Trava (55P03/40P01), conexão que caiu ou você parou: rode ./ida.sh de novo — ele continua da migration seguinte (sem repetir as que entraram)."
  echo "  • Erro de SQL, PARE de portão ou estado inesperado: NÃO corrija no escuro; avise o coordenador. Para desfazer o que entrou: ./volta.sh (só se o coordenador mandar)."
  echo "  • O site no ar continua o 71º e funciona com o banco no estado em que parou (as migrations só acrescentam), mas o pós-F fica pela metade: termine a ida ou volte, sem deixar assim por dias."
}
trap 'ida_aviso_parada "$?"; kit_limpa_pgpass' EXIT

desc_ida() {
  cat <<'TXT'
O QUE ESTA IDA FAZ (2 migrations, nenhuma apaga dado, nenhum card muda de coluna):
  999940  requisito "Ajustes resolvidos" do kanban: troca o texto de 2 funções (o avaliador das condições do kanban e o mapa de permissão do corvo) e cria 4 gatilhos em
          modelo_prova_comentarios (3 de fila do kanban e 1 de auditoria). Só pega SHARE ROW EXCLUSIVE breve nessa tabela (espera no máximo 1,5 s; 3 tentativas). Nenhuma loja
          tem o requisito configurado ainda, então nenhum card se mexe por causa dela.
  999950  RPC do SLA por etapa do Exportar: 2 funções novas (_exportar_sla_etapas_core e exportar_sla_etapas); só catálogo, sem trava de tabela. Termina com NOTIFY pgrst
          (a API passa a conhecer a RPC; o portão do site prova isso antes de publicar).
EFEITO PARA QUEM ESTÁ USANDO: nenhum. O site no ar (71º) continua igual. O requisito e o nível "SLA por etapa" só aparecem depois do site novo; quem estiver com a tela aberta
recarrega a página (Cmd+Shift+R) depois do site novo.
TXT
}
# Linha das travas medidas no ensaio (travas.txt, gerado por ./gerar-estados.sh)
trava_mig() {
  local l; l="$(grep "^$1 " "$KIT/travas.txt" 2>/dev/null | head -1 | cut -d'|' -f2- | sed 's/^ *//')"
  echo "HORÁRIO CALMO — medido no ensaio (sem disputa): ${l:-sem medida em travas.txt}; com disputa a migration desiste sozinha (55P03, nada muda) e o kit repete até $TENTATIVAS_TRAVA vezes"
}
mostra_atividade() {
  local r
  r="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) || ' ativa(s); ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active','idle in transaction') AND pid <> pg_backend_pid()) || ' longa(s) >1min'" 2>/dev/null)" || r=""
  echo "   Atividade AGORA: ${r:-indisponível}"
}
pede_palavra() { # $1 = pergunta, $2 = palavra exigida, $3 = 1 se o --sim NÃO vale
  if [ "$AUTO_SIM" = "1" ] && [ "${3:-0}" != "1" ]; then echo "   [ENSAIO --sim] confirmando automaticamente: $1"; return 0; fi
  [ "$AUTO_SIM" = "0" ] || die "$1 — esta confirmação NÃO vale com --sim (decisão do dono). Nada deste passo foi aplicado."
  local ok=""
  read -r -p "$1 Digite $2 para seguir (Enter para parar; retomável): " ok || ok=""
  [ "$ok" = "$2" ] || { echo "parado por você. Nada deste passo foi aplicado."; IDA_PARADA_PELO_DONO=1; exit 1; }
}

OUTV=""; TEMPOS=""; T_IDA0=""
le_estado() { OUTV="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$OUTV"; die "Passo 0 (só banco) falhou. Log: ${LOG:-}"; }; }
aplica_mig() { # $1 = chave, $2 = posição esperada depois
  local k="$1" n; n="$(nome_mig "$k")"
  confere_file_pin "supabase/migrations/$n.sql"
  aplica_sql "$MIG/$n.sql" "$n" "$LOG"
  rm -f "$LOG_ULTIMO"
  TEMPOS="$TEMPOS
   $n: ${DURACAO_ULTIMA} s"
  le_estado
  if [ -n "$2" ]; then
    [ "$(resultado "$OUTV" posicao)" = "$2" ] || { mostra_falha_passo0 "$OUTV"; die "depois de $n a posição ficou '$(resultado "$OUTV" posicao)' (esperada $2; situação $(resultado "$OUTV" situacao)). Log: $LOG"; }
    echo "   estado: posição $2 ✔"
  fi
}

echo "== estado ANTES da ida (Passo 0 inteiro, estrito) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo. Nada foi aplicado."; }
grep -E '^(OK git|RESUMO|  OK |  INFO |  AVISO|  =>|OK    |INFO  |AVISO|VEREDITO)' <<<"$SAIDA" | cut -c1-420 || true
SIT="$(resultado "$SAIDA" situacao)"; POS="$(resultado "$SAIDA" posicao)"; DIR="$(resultado "$SAIDA" direcao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"
IDA_PROG="$BKP_RAIZ/$IDA_PROG_NOME"; VOLTA_PROG="$BKP_RAIZ/$VOLTA_PROG_NOME"

REIDA_NOVA=0   # 1 = começando por cima do NEUTRO (precisa de backup novo e do arquivo de andamento)
case "$SIT" in
  POS-IDA)
    echo; echo "O banco JÁ está pronto (POS-IDA)."; garante_registro_do_backup
    echo "Próximos passos: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → conferências do README."
    exit 0 ;;
  PRE-IDA) ;;
  MEIO-IDA)
    # a posição 1 é a MESMA para uma ida interrompida e para uma volta interrompida (a 999950_down apaga o que a 999950 criou): quem diz o sentido é o arquivo de andamento
    case "$DIR" in
      volta) die "a VOLTA está no meio (a 999950 já saiu, a 999940 não): termine com ./volta.sh. Nada foi aplicado." ;;
      *) ;;   # ida (arquivo de re-ida) ou desconhecido sem arquivo = a ida normal interrompida: continua da migration seguinte
    esac ;;
  VOLTOU)
    [ "$RE_IDA" = "1" ] || die "o banco está VOLTADO só com _down (NEUTRO: os 4 gatilhos ficam, as 2 funções redefinidas voltaram ao texto de antes, a RPC do SLA sumiu). Ida de novo por cima é decisão do COORDENADOR: se ele mandar, rode  ./ida.sh --re-ida . Nada foi aplicado."
    REIDA_NOVA=1 ;;
  *) die "situação '$SIT' inesperada para ida." ;;
esac
if [ "$RE_IDA" = "1" ] && [ "$REIDA_NOVA" = "0" ]; then die "--re-ida só vale com o banco VOLTADO (situação VOLTOU); a situação é $SIT. Nada foi aplicado."; fi

# Banco ANTES do site: o site no ar TEM de ser o 71º (em PRE, MEIO e VOLTOU). Conferido ANTES do backup e de qualquer SIM: parar aqui não grava nada.
echo; echo "== site no ar no Cloudflare (tem de ser o 71º: $VERSAO_71) — conferido ANTES de gravar =="
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
else
  le_versao_ativa "$(dir_wrangler)"
  [ "$VERSAO_ATIVA" = "$VERSAO_71" ] || die "o site ATIVO no Cloudflare ($VERSAO_ATIVA) NÃO é o 71º ($VERSAO_71). NADA foi gravado no banco. O banco só vai ANTES do site e este kit parte do 71º: avise o coordenador."
  echo "OK: o site no ar é o 71º ($VERSAO_ATIVA)."
fi

if [ "$SIT" = "PRE-IDA" ] || [ "$REIDA_NOVA" = "1" ]; then
  BK="$(backup_recente)"
  if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
    BACKUP_ACEITA_SEM_DUMP=1 BK="$(backup_recente)"
    [ -n "$BK" ] || die "sem backup recente (< 6 h) deste modo/alvo. Rode ./backup.sh primeiro."
    if [ "$AUTO_SIM" = "0" ]; then s=""; read -r -p "ATENÇÃO: seguindo SEM pg_dump (--aceito-sem-dump). Digite SEM-DUMP para confirmar: " s || s=""; [ "$s" = "SEM-DUMP" ] || die "cancelado."; fi
  fi
  [ -n "$BK" ] || { if tem_backup_sem_dump; then die "só há backup OK-SEM-DUMP: a ida EXIGE ./backup.sh completo (ou decisão do dono: ./ida.sh --aceito-sem-dump)."; fi; die "não há backup CONFERIDO < 6 h para $(modo_atual) / $(alvo_para_marca). Rode ./backup.sh primeiro."; }
  confere_dump_do_backup "$BK" || die "backup $BK não confere com o marcador. Refaça ./backup.sh."
  BK_SIT="$(sed -n 's/^situacao //p' "$BK/estado.txt" 2>/dev/null | head -1)"
  case "$BK_SIT" in PRE-IDA|VOLTOU) ;; *) die "o backup $BK foi tirado com o banco em '${BK_SIT:-?}' (esperado PRE-IDA ou VOLTOU): a linha de base do anon dele não vale. Refaça ./backup.sh com o banco no estado de agora." ;; esac
  [ -s "$BK/anon-exec-antes.txt" ] || [ -f "$BK/anon-exec-antes.txt" ] || die "o backup $BK não tem anon-exec-antes.txt: refaça ./backup.sh (este kit prova depois da ida que o anon não ganhou função)."
  printf 'pasta %s\nsituacao_na_ida %s\nmodo %s\nalvo %s\ngravado em %s\n' "$BK" "$SIT" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$BKP_RAIZ/backup-usado-na-ida.txt"
  echo "Backup conferido: $BK (banco em $BK_SIT na hora do backup)."
else
  echo "Retomada (posição $POS de $POS_BANCO): conferindo o backup registrado na 1ª parte da ida."
  garante_registro_do_backup
fi

OUTV="$SAIDA"
C_MOD="$(resultado "$OUTV" modelos)"; C_PROVA="$(resultado "$OUTV" modelo_prova_comentarios)"; C_FILA="$(resultado "$OUTV" kanban_recalculo_fila)"; C_AUD="$(resultado "$OUTV" audit_log)"

# O que esta ida faz + a contagem informativa da trava, ANTES da confirmação (o dono VÊ estes números)
echo; desc_ida
if [ "$SIT" = "PRE-IDA" ] || [ "$REIDA_NOVA" = "1" ]; then
  echo; echo "LOJAS COM O REQUISITO 'ajustes_prova_resolvidos' HOJE: $(resultado "$OUTV" lojas_ajustes_prova) (esperado 0: o site 71º nem desenha essa chave; a volta recusa enquanto houver alguma)."
fi
mostra_atividade
if [ "$SIT" = "PRE-IDA" ] || [ "$REIDA_NOVA" = "1" ]; then
  [ "$REIDA_NOVA" = "0" ] || pede_palavra "RE-IDA por cima do NEUTRO (decisão do coordenador; o sentido fica gravado em $IDA_PROG)." "RE-IDA"
  pede_palavra "Aplicar a ida inteira (2 migrations; o site novo vai LOGO DEPOIS)?" "SIM"
else
  echo "Retomada: a confirmação desta ida já foi dada na primeira parte."
fi

# Sentido da ida: o estado sozinho não diz (as posições 5..7 também são da volta). Gravado ANTES da 1ª migration de uma re-ida; a volta apaga este arquivo ao começar.
if [ "$REIDA_NOVA" = "1" ]; then
  rm -f "$VOLTA_PROG"
  printf 'modo %s\nalvo %s\nsentido ida (re-ida por cima do NEUTRO)\niniciada %s\n' "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$IDA_PROG"; chmod 600 "$IDA_PROG"
fi

# LINHA DE BASE desta ida, tirada AGORA (depois da última confirmação, antes da 1ª migration; só leitura): o retrato do catálogo, os cards por coluna e as contagens. Na retomada
# (MEIO-IDA) vale a da 1ª parte, que já está gravada; sem ela a conferência correspondente só avisa.
BASE_RETRATO="$BKP_RAIZ/retrato-antes-da-ida.tsv"; BASE_CARDS="$BKP_RAIZ/cards-antes-da-ida.tsv"; BASE_CONT="$BKP_RAIZ/contagens-antes-da-ida.txt"
if [ "$SIT" = "PRE-IDA" ] || [ "$REIDA_NOVA" = "1" ]; then
  PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 -f "$KIT/retrato.sql" > "$BASE_RETRATO.tmp" || die "falhou o retrato de antes da ida (nada foi aplicado)"
  mv -f "$BASE_RETRATO.tmp" "$BASE_RETRATO"
  cards_tsv > "$BASE_CARDS.tmp" || die "falhou a leitura dos cards de antes da ida (nada foi aplicado)"
  mv -f "$BASE_CARDS.tmp" "$BASE_CARDS"
  printf 'modelos %s\nmodelo_prova_comentarios %s\nkanban_recalculo_fila %s\naudit_log %s\ngravado %s\n' "$C_MOD" "$C_PROVA" "$C_FILA" "$C_AUD" "$(date '+%Y-%m-%d %H:%M:%S')" > "$BASE_CONT"
  chmod 600 "$BASE_RETRATO" "$BASE_CARDS" "$BASE_CONT" 2>/dev/null || true
  echo "Linha de base gravada: $(wc -l < "$BASE_CARDS" | tr -d ' ') cards por coluna, retrato do catálogo e contagens."
fi
IDA_FASE="aplicando"; T_IDA0="$(agora_s)"
p="$POS"
while :; do
  idx="$(proximo_idx_da_pos "$p")"
  [ "$idx" -le "$N_CADEIA" ] || break
  k="$(chave_da_pos "$idx")"; n="$(nome_mig "$k")"; alvo_pos="$(pos_depois_da_migration "$p" "$idx")"
  echo; echo "── PASSO $idx/$N_CADEIA: $n   (posição $p → $alvo_pos)"
  echo "   Trava    : $(trava_mig "$k")"
  mostra_atividade
  aplica_mig "$k" "$alvo_pos"
  p="$alvo_pos"
done
T_IDA1="$(agora_s)"

[ "$(resultado "$OUTV" situacao)" = "POS-IDA" ] || die "situação final não é POS-IDA ($(resultado "$OUTV" situacao)). Log: $LOG"
confere_contagem "modelos" "$C_MOD" "$(resultado "$OUTV" modelos)"
confere_contagem "audit_log" "$C_AUD" "$(resultado "$OUTV" audit_log)"
avisa_contagem "comentários de prova (modelo_prova_comentarios)" "$C_PROVA" "$(resultado "$OUTV" modelo_prova_comentarios)"
avisa_contagem "fila de recálculo do kanban" "$C_FILA" "$(resultado "$OUTV" kanban_recalculo_fila)"

# Segurança pós-ida (item 7 da revisão) e estado completo: o Passo 0 inteiro em POS-IDA roda seguranca_pos_ida.
echo; echo "== conferência final (Passo 0 inteiro em POS-IDA, com a segurança pós-ida) =="
FIM="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$FIM"; echo "PARE: o banco JÁ foi gravado (4 migrations), mas a conferência final falhou: NÃO publique o site; avise o coordenador, que decide a volta (./volta.sh)." >&2; die "conferência final da ida falhou. Log: $LOG"; }
grep -E '^(OK    seguranca|OK seguranca|  OK |  AVISO|VEREDITO)' <<<"$FIM" | cut -c1-300 || true
[ "$(resultado "$FIM" situacao)" = "POS-IDA" ] || die "conferência final: situação '$(resultado "$FIM" situacao)' (esperado POS-IDA). Log: $LOG"
# NENHUM card mudou de coluna e NENHUM objeto fora da cadeia mudou no catálogo (o retrato de antes x agora: só as chaves do estados.tsv podem diferir; é a prova de que o Dashboard,
# o `_exportar_exige` e o resto ficaram como estavam). No ensaio (sem ninguém usando) qualquer card diferente é PARE; em produção as pessoas movem cards no uso normal: só AVISA.
if [ -s "$BASE_RETRATO" ] && [ -s "$BASE_CARDS" ]; then
  RET_AGORA="$(mktemp "${TMPDIR:-/tmp}/kitposf-retrato.XXXXXX")"; CARDS_AGORA="$(mktemp "${TMPDIR:-/tmp}/kitposf-cards.XXXXXX")"
  KIT_TEMPS="$KIT_TEMPS
$RET_AGORA
$CARDS_AGORA"
  PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 -f "$KIT/retrato.sql" > "$RET_AGORA" || die "falhou o retrato de depois da ida. Log: $LOG"
  confere_retrato_so_o_esperado "$BASE_RETRATO" "$RET_AGORA" || die "o catálogo mudou fora da cadeia (acima). O banco JÁ foi gravado: NÃO publique o site; avise o coordenador. Log: $LOG"
  echo "OK catálogo: só os objetos da cadeia mudaram (Dashboard, _exportar_exige, fn_audit e o resto ficaram iguais)."
  cards_tsv > "$CARDS_AGORA" || die "falhou a leitura dos cards de depois da ida. Log: $LOG"
  CARDS_DIF="$(cards_diferenca "$BASE_CARDS" "$CARDS_AGORA")"
  case "$CARDS_DIF" in
    "mudaram=0 novos=0 sumiram=0") echo "OK cards: nenhum card mudou de coluna, nasceu ou sumiu durante a ida ($(wc -l < "$CARDS_AGORA" | tr -d ' ') cards)." ;;
    *) if [ "$MODO_ENSAIO" = "1" ]; then die "no ENSAIO (ninguém usando) os cards por coluna mudaram durante a ida: $CARDS_DIF. A ida não podia mexer em card. Log: $LOG"
       else echo "AVISO cards: $CARDS_DIF durante a ida (pessoas usando o sistema movem e criam cards; a ida não toca em modelos). Confira se o número é compatível com a atividade; se estiver estranho, avise o coordenador ANTES do site."; fi ;;
  esac
else
  echo "AVISO: sem a linha de base de antes da ida (retrato/cards: a 1ª parte da ida não os gravou neste banco); a conferência de catálogo e de cards NÃO foi feita."
fi
[ ! -f "$IDA_PROG" ] || mv -f "$IDA_PROG" "$IDA_PROG.concluida-$(date +%Y%m%d-%H%M%S)"

IDA_FASE="fim"
echo
echo "=== OK: IDA DO BANCO DO PÓS-F CONCLUÍDA (posição $POS_BANCO = POS-IDA) ==="
echo "Tempo total desta execução (com conferências e confirmações): $(dur_s "$T_IDA0" "$T_IDA1") s. Por migration:$TEMPOS"
echo "Log: $LOG"
echo "O site 71º continua funcionando com este banco. Siga SEM PAUSA LONGA:"
echo "  1) ./portao-site.sh                         (prova do NOTIFY pgrst + cópia limpa, build, varredura de segredo; NÃO publica)"
echo "  2) wrangler deploy  e  ./portao-site.sh --no-ar --versao <ID>"
echo "  3) conferências do README (Para o dono) + AVISAR todos para recarregar a página (Cmd+Shift+R)"
