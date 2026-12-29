#!/usr/bin/env bash
# DEPLOY F (71º) — IDA DO BANCO (roda ANTES do site; molde: kit do 70º). Retomável: lê a POSIÇÃO na cadeia (passo0.sh) e continua da migration seguinte.
# ORDEM (4 migrations; NÃO há chave depois do site): 999900 (CQ do PCP: config + tabela + RPCs) → 999910 (Auditoria mostra as medidas) → 999920 (Expedição desfeita
# rebaixa o CQ do PCP) → 999930 (recebimento confirmado trava as etapas anteriores) → POS-IDA. A 999500 (guardas do kanban, só `M`) NÃO roda: só está pinada.
# JANELA CURTA: a 999930 liga a trava no BANCO; o site do 70º (no ar até o site novo) já esbarra nela no painel do Desenvolvimento (grava em chamadas separadas e recebe a
# recusa crua) — por isso a ida e o site vão de seguida, em horário calmo, e quem estiver com a tela aberta recarrega a página depois do site.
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
  echo "  • O site no ar continua o 70º. Com a 999930 já dentro, o painel do Desenvolvimento do site antigo pode receber a recusa crua da trava: não deixe assim por horas."
}
trap 'ida_aviso_parada "$?"; kit_limpa_pgpass' EXIT

desc_ida() {
  cat <<'TXT'
O QUE ESTA IDA FAZ (4 migrations, nenhuma apaga dado):
  999900  CQ do PCP: 4 interruptores na Config da Loja (colunas novas em tenant_config), a tabela producao_cq_pcp (RLS por loja, só leitura direta para o usuário),
          as RPCs salvar_cq_pcp e reabrir_cq_pcp, e a nova salvar_config_loja. Termina com NOTIFY pgrst (o API passa a conhecer a tabela).
  999910  Auditoria mostra as medidas e a revisão do CQ do PCP (só troca _auditoria_numjson_ok).
  999920  Expedição desfeita rebaixa o CQ do PCP confirmado para pendente (função + 5 gatilhos).
  999930  Recebimento CONFIRMADO trava as etapas anteriores de produto INTERNO (9 funções novas, 7 redefinidas, 4 gatilhos): serviços até a costura, Explosão, material/BOM/grade,
          origem e "Devolver ao Desenvolvimento" passam a ser RECUSADOS pelo banco até desconfirmar a Expedição.
EFEITO PARA QUEM ESTÁ USANDO: o site no ar (70º) continua funcionando, mas o painel do Desenvolvimento do site antigo grava em chamadas separadas e pode receber a recusa crua
da trava; só o site novo (portão do site, logo depois desta ida) mostra a mensagem certa. Por isso: ida e site DE SEGUIDA, em horário calmo, e QUEM ESTIVER COM A TELA ABERTA
PRECISA RECARREGAR A PÁGINA (Cmd+Shift+R) depois do site novo.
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
    echo "Próximos passos: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → conferências do README (recarregar as abas)."
    exit 0 ;;
  PRE-IDA|MEIO-IDA) ;;
  VOLTOU)
    [ "$RE_IDA" = "1" ] || die "o banco está VOLTADO só com _down (NEUTRO: gatilhos em passa-direto, funções do F sem efeito). Ida de novo por cima é decisão do COORDENADOR: se ele mandar, rode  ./ida.sh --re-ida . Nada foi aplicado."
    REIDA_NOVA=1 ;;
  VOLTANDO)
    case "$DIR" in
      ida) ;;
      volta) die "a VOLTA está no meio (posição $POS): termine com ./volta.sh. Nada foi aplicado." ;;
      *) die "o banco está no MEIO (posição $POS) e o sentido é DESCONHECIDO (sem arquivo de andamento de ida nem de volta neste banco): o coordenador decide; ./volta.sh é seguro. Nada foi aplicado." ;;
    esac ;;
  *) die "situação '$SIT' inesperada para ida." ;;
esac
if [ "$RE_IDA" = "1" ] && [ "$REIDA_NOVA" = "0" ] && [ "$SIT" != "VOLTANDO" ]; then die "--re-ida só vale com o banco VOLTADO (situação VOLTOU); a situação é $SIT. Nada foi aplicado."; fi

# Banco ANTES do site: o site no ar TEM de ser o 70º (em PRE, MEIO e VOLTOU). Conferido ANTES do backup e de qualquer SIM: parar aqui não grava nada.
echo; echo "== site no ar no Cloudflare (tem de ser o 70º: $VERSAO_70) — conferido ANTES de gravar =="
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
else
  le_versao_ativa "$(dir_wrangler)"
  [ "$VERSAO_ATIVA" = "$VERSAO_70" ] || die "o site ATIVO no Cloudflare ($VERSAO_ATIVA) NÃO é o 70º ($VERSAO_70). NADA foi gravado no banco. O banco só vai ANTES do site e este kit parte do 70º: avise o coordenador."
  echo "OK: o site no ar é o 70º ($VERSAO_ATIVA)."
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
C_MOD="$(resultado "$OUTV" modelos)"; C_CQ="$(resultado "$OUTV" controle_qualidade)"; C_TER="$(resultado "$OUTV" producao_terceirizados)"; C_AUD="$(resultado "$OUTV" audit_log)"

# O que esta ida faz + a contagem informativa da trava, ANTES da confirmação (o dono VÊ estes números)
echo; desc_ida
if [ "$SIT" = "PRE-IDA" ] || [ "$REIDA_NOVA" = "1" ]; then
  echo; echo "CONTAGEM DA TRAVA (exp_trava_passo0.sql, informativa — o que a 999930 passa a recusar; nunca bloqueia o kit):"
  awk '/^== exp_trava_passo0/{p=1; next} /^RESUMO DO PASSO 0/{p=0} p' <<<"$SAIDA" | cut -c1-260 | head -40 || true
fi
mostra_atividade
if [ "$SIT" = "PRE-IDA" ] || [ "$REIDA_NOVA" = "1" ]; then
  [ "$REIDA_NOVA" = "0" ] || pede_palavra "RE-IDA por cima do NEUTRO (decisão do coordenador; o sentido fica gravado em $IDA_PROG)." "RE-IDA"
  pede_palavra "Aplicar a ida inteira (4 migrations; o site novo vai LOGO DEPOIS, na mesma janela)?" "SIM"
else
  echo "Retomada: a confirmação desta ida já foi dada na primeira parte."
fi

# Sentido da ida: o estado sozinho não diz (as posições 5..7 também são da volta). Gravado ANTES da 1ª migration de uma re-ida; a volta apaga este arquivo ao começar.
if [ "$REIDA_NOVA" = "1" ]; then
  rm -f "$VOLTA_PROG"
  printf 'modo %s\nalvo %s\nsentido ida (re-ida por cima do NEUTRO)\niniciada %s\n' "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$IDA_PROG"; chmod 600 "$IDA_PROG"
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
avisa_contagem "CQs (controle_qualidade)" "$C_CQ" "$(resultado "$OUTV" controle_qualidade)"
avisa_contagem "serviços terceirizados" "$C_TER" "$(resultado "$OUTV" producao_terceirizados)"

# Segurança pós-ida (item 7 da revisão) e estado completo: o Passo 0 inteiro em POS-IDA roda seguranca_pos_ida.
echo; echo "== conferência final (Passo 0 inteiro em POS-IDA, com a segurança pós-ida) =="
FIM="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$FIM"; echo "PARE: o banco JÁ foi gravado (4 migrations), mas a conferência final falhou: NÃO publique o site; avise o coordenador, que decide a volta (./volta.sh)." >&2; die "conferência final da ida falhou. Log: $LOG"; }
grep -E '^(OK    seguranca|OK seguranca|  OK |  AVISO|VEREDITO)' <<<"$FIM" | cut -c1-300 || true
[ "$(resultado "$FIM" situacao)" = "POS-IDA" ] || die "conferência final: situação '$(resultado "$FIM" situacao)' (esperado POS-IDA). Log: $LOG"
[ ! -f "$IDA_PROG" ] || mv -f "$IDA_PROG" "$IDA_PROG.concluida-$(date +%Y%m%d-%H%M%S)"

IDA_FASE="fim"
echo
echo "=== OK: IDA DO BANCO DO DEPLOY F CONCLUÍDA (posição $POS_BANCO = POS-IDA) ==="
echo "Tempo total desta execução (com conferências e confirmações): $(dur_s "$T_IDA0" "$T_IDA1") s. Por migration:$TEMPOS"
echo "Log: $LOG"
echo "O site 70º continua funcionando com este banco, mas o painel do Desenvolvimento dele pode receber a recusa crua da trava: siga SEM PAUSA LONGA:"
echo "  1) ./portao-site.sh                         (prova do embed + cópia limpa, build, varredura de segredo; NÃO publica)"
echo "  2) wrangler deploy  e  ./portao-site.sh --no-ar --versao <ID>"
echo "  3) conferências do README (Para o dono) + AVISAR todos para recarregar a página (Cmd+Shift+R)"
