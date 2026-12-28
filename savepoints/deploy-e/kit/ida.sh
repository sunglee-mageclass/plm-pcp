#!/usr/bin/env bash
# DEPLOY E (70º) — IDA DO BANCO (roda ANTES do site; molde: kit do 69º). Retomável: lê a POSIÇÃO na cadeia (passo0.sh) e continua do passo seguinte.
# ORDEM (33 passos antes do site; a chave 999890 é o ./chave.sh, DEPOIS do site novo):
#   (a) 993000 … 999600 → (c) 999700 → [portão e2_grade_passo0 -v momento=pre710: exige "OK: todas no ANTES"] → (d) 999710 … 999760
#   → ACERTO da E2 (lista + preço ao dono; _e2_grade_acerto_rodar('sim') na sua transação) → [portão seg_b_passo0 -v momento=janela: rc 0 E última linha
#   "- | VEREDITO | OK: PONTO DE PARTIDA CERTO … | OK"] → 999800 → (b) 999801 999802 999803 999804 999805 999807 999808 → POS-IDA.
# Retomada: o portão da (b) só roda quando a próxima migration é a 999801 (a (b) ainda não começou). 55P03 na 999808 = o kit repete SÓ a 808 (3×; e, se você
# rodar ./ida.sh de novo, a posição 31 leva direto à 808, sem portão). O kit nunca "pula" migration por achar que já está aplicada: só pela posição medida.
# Uso: ./ida.sh [--aceito-sem-dump] [--so-passo0] [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

ACEITA_SEM_DUMP=0; SO_PASSO0=0; AUTO_SIM=0; LOCAL_DB_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --aceito-sem-dump) ACEITA_SEM_DUMP=1; shift ;;
    --so-passo0) SO_PASSO0=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; LOCAL_DB_ARG="$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./ida.sh [--aceito-sem-dump] [--so-passo0] [--local-copia <nome_do_banco>]" ;;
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
  echo "Estado relido: situacao=$(resultado "$lido" situacao) posicao=$(resultado "$lido" posicao) (de $POS_BANCO) | 999800=$(resultado "$lido" m999800)."
  echo "Cada migration é gravada inteira (BEGIN…COMMIT): as que entraram estão inteiras; a que parou não deixou nada."
  echo "  • Trava (55P03/40P01), conexão que caiu ou você parou: rode ./ida.sh de novo — ele continua do passo seguinte (sem repetir as que entraram)."
  echo "  • Erro de SQL, PARE de portão ou estado inesperado: NÃO corrija no escuro; avise o coordenador. Para desfazer o que entrou: ./volta.sh (só se o coordenador mandar)."
  echo "  • O site no ar continua o 69º e funciona com o banco no meio da ida (as migrations são compatíveis com o site antigo); não deixe assim por horas."
}
trap 'ida_aviso_parada "$?"; kit_limpa_pgpass' EXIT

# Textos por PARTE (1 confirmação por parte; cada migration é mostrada antes de entrar).
desc_parte() {
  case "$1" in
    a) echo "PARTE (a) — campos obrigatórios em 2 níveis (17 migrations 993000…999600): config da loja, régua e travas de salvar/criar/enviar, Auditoria dos campos. Nenhum dado muda; as travas só valem quando a loja ligar os obrigatórios." ;;
    c) echo "PARTE (c) — card nasce no Desenvolvimento por tipo (999700): 3 opções novas na config (desligadas) e 2 gatilhos. Nenhum dado muda." ;;
    d) echo "PARTE (d) — grade PA/PI ↔ card em mão dupla (999710…999760): funções de espelho, gatilhos, OC, vínculo travado, acerto (lista/rodar/desfazer). Nenhum dado muda nas migrations; o ACERTO (passo à parte, logo depois) muda grades." ;;
    b) echo "PARTE (b) — segurança (999800 + 999801…999808): tabelas _bkp_ fechadas, loja nas FKs e leituras, card com OC, criar/ligar produto, presença ao vivo privada (Realtime), grade real do produto, item de OC recebido não se desliga. Nenhum dado muda." ;;
  esac
}
trava_mig() { # texto conferido contra travas.txt (medido no ensaio); com disputa, cada tentativa espera até o lock_timeout (1,5 s; 3 s na 999801/803–808) e os pedidos novos às tabelas travadas esperam junto
  local r="55P03 = nada mudou, o kit repete (3×)"
  case "$1" in
    993000) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo (auth, storage, realtime) e em tenant_config até o COMMIT; ~0,06 s sem disputa; $r" ;;
    999803) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo e em modelos até o COMMIT; ~0,05 s sem disputa; $r" ;;
    999804) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo, produtos_acabados/importados e itens de OC (PA e importado) até o COMMIT; ~0,05 s sem disputa; $r" ;;
    999807) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo e produtos_acabados/importados até o COMMIT; ~0,05 s sem disputa; $r" ;;
    999808) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo e itens de OC (PA e importado) até o COMMIT; ~0,05 s sem disputa; $r" ;;
    999805) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em 24 tabelas de login/arquivos/ao vivo, inclusive realtime.messages, até o COMMIT; ~0,05 s sem disputa; 55P03/40P01 = nada mudou, o kit repete (3×)" ;;
    995700) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em modelos (trava até leitura dos cards) por milissegundos; $r" ;;
    999700) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE em tenant_config (config da loja) e SHARE ROW EXCLUSIVE em modelos e modelo_grades por milissegundos; $r" ;;
    996000) echo "HORÁRIO CALMO — SHARE ROW EXCLUSIVE (bloqueia gravação, não leitura) em modelos, modelo_etiquetas e produtos_acabados/importados por milissegundos; $r" ;;
    999801) echo "HORÁRIO CALMO — SHARE ROW EXCLUSIVE em modelos, categorias_produto, produtos_acabados/importados e variantes deles por milissegundos; $r" ;;
    999730) echo "HORÁRIO CALMO — SHARE ROW EXCLUSIVE em modelos por milissegundos; $r" ;;
    999755) echo "HORÁRIO CALMO — SHARE ROW EXCLUSIVE em produtos_acabados/importados por milissegundos; $r" ;;
    999760) echo "ACCESS EXCLUSIVE só na tabela nova de backup do acerto (_bkp_e2_grade_acerto); resto catálogo" ;;
    *) echo "só catálogo/funções (travas curtas; ver travas.txt)" ;;
  esac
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

portao_e2_pre710() {
  echo; echo "== PORTÃO da (d): e2_grade_passo0.sql -v momento=pre710 (exige 'OK: todas no ANTES') =="
  roda_consulta "$E2_PASSO0_REL" pre710
  [ "$CONS_RC" = "0" ] || { printf '%s\n' "$CONS_SAIDA" | tail -n 15; die "e2_grade_passo0 (pre710) falhou com código $CONS_RC: nada da (d) foi aplicado."; }
  local v; v="$(e2_veredito)"; echo "VEREDITO e2 (pre710): $v"
  case "$v" in "OK: todas no ANTES"*) echo "OK: ponto de partida certo para a 999710." ;;
    *) die "portão e2 (pre710) NÃO deu 'OK: todas no ANTES' ($v). Nada da (d) foi aplicado; leve ao coordenador." ;; esac
}
portao_segb_janela() {
  echo; echo "== PORTÃO da (b): seg_b_passo0.sql -v momento=janela (exige rc 0 E a última linha 'OK: PONTO DE PARTIDA CERTO … | OK') =="
  roda_consulta "$SEGB_PASSO0_REL" janela
  printf '%s\n' "$CONS_SAIDA" | grep -E '\| (PARE|PARE-RT|ALERTA|AVISO) *$' | cut -c1-260 | head -40 || true
  local u; u="$(segb_ultima)"; echo "$u" | cut -c1-300
  [ "$CONS_RC" = "0" ] || die "seg_b_passo0 (janela) saiu com código $CONS_RC (erro de SQL/conexão): nada da (b) foi aplicado."
  case "$u" in
    "- | VEREDITO | OK: PONTO DE PARTIDA CERTO"*"| OK") echo "OK: portão da (b) liberado." ;;
    *"| PARE-RT") die "seg_b (janela) = PARE-RT: Realtime Authorization fora do esperado. A 999805 é OBRIGATÓRIA: PARE e chame o coordenador. Nada da (b) foi aplicado (a, c, d e o acerto ficam; o site antigo funciona com eles)." ;;
    *) die "seg_b (janela) NÃO liberou (última linha acima). Nada da (b) foi aplicado; leve ao coordenador." ;;
  esac
}
acerto_e2() {
  echo; echo "== ACERTO ÚNICO DA E2 (grades PA/PI ↔ card; depois da 999760, antes da (b) e do site) =="
  roda_consulta "$E2_PASSO0_REL" ""
  [ "$CONS_RC" = "0" ] || { printf '%s\n' "$CONS_SAIDA" | tail -n 15; die "e2_grade_passo0 (lista do acerto) falhou com código $CONS_RC."; }
  local arq="$BKP_RAIZ/acerto-e2-lista-$(date +%Y%m%d-%H%M%S).txt"
  printf '%s\n' "$CONS_SAIDA" > "$arq"; chmod 600 "$arq"
  echo "Lista completa (partes 1 a 5) gravada em $arq. Partes 3, 4 e 5a (o que vai ao dono ANTES do rodar):"
  printf '%s\n' "$CONS_SAIDA" | grep -E '^ *(3 |4 |5a )' | cut -c1-240 | head -80 || true
  local l22 l5a1
  l5a1="$(e2_5a_linha1)"
  [ "$l5a1" = "ok" ] || die "parte 5a linha 1 do e2_grade_passo0: as 4 funções da conta de preço NÃO têm o texto da cópia local ($l5a1). A linha 22 (preço FECHADO) não vale: o acerto NÃO roda e nada foi perguntado. Leve ao coordenador (a, c e d ficam; o site 69º funciona com elas). Veja $arq."
  echo "Linha 1 da 5a: as 4 funções da conta de preço = texto da cópia local (ok)."
  l22="$(printf '%s\n' "$CONS_SAIDA" | awk -F'|' '{ for (i = 1; i <= NF; i++) gsub(/^ +| +$/, "", $i) } $1 ~ /^5a/ && $2 == "22" { print ($4 + 0) + ($5 + 0); f = 1 } END { if (!f) print "X" }' | head -1)"
  case "$l22" in ""|X|*[!0-9]*) die "não achei a linha 22 da parte 5a (preço FECHADO que o acerto reescreveria) na saída: fail-closed, nada foi rodado. Veja $arq." ;; esac
  echo "Linha 22 (canal com preço FECHADO que o recálculo reescreveria): $l22"
  if [ "$l22" -gt 0 ]; then
    echo "⚠️  $l22 produto(s) com PREÇO FECHADO seriam reescritos pelo acerto (o desfazer NÃO devolve preço). Lista na parte 5b de $arq."
    pede_palavra "DECISÃO DO DONO: rodar o acerto mesmo reescrevendo esses preços fechados?" "REESCREVE-PRECO" 1
  fi
  local pend bkp
  pend="$(resultado "$OUTV" acerto_pendente)"; bkp="$(resultado "$OUTV" acerto_bkp_linhas)"
  echo "Linhas 'acerta' pendentes: $pend | linhas no backup do acerto: $bkp"
  if [ "$pend" = "0" ]; then echo "Nada a acertar (0 linhas 'acerta'): o rodar não é chamado."; return 0; fi
  case "$bkp" in 0|AUSENTE) ;; *) echo "AVISO: o acerto JÁ rodou antes ($bkp linha(s) no backup) e ainda há $pend 'acerta' (o rodar pula com motivo). NÃO roda de novo; siga e informe o coordenador."; return 0 ;; esac
  pede_palavra "Rodar o acerto (_e2_grade_acerto_rodar('sim'), $pend linha(s); muda grades, com backup próprio na _bkp_e2_grade_acerto)?" "SIM"
  roda_funcao_kit "_e2_grade_acerto_rodar('sim')" "SET lock_timeout = '3s';
SELECT public._e2_grade_acerto_rodar('sim');" "$LOG"
  printf '%s\n' "$FUNC_SAIDA" | grep -v '^SET$' | cut -c1-300 | head -20
  le_estado
  echo "Depois do acerto: pendentes=$(resultado "$OUTV" acerto_pendente), no backup=$(resultado "$OUTV" acerto_bkp_linhas)."
}

echo "== estado ANTES da ida (Passo 0 inteiro, estrito) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo. Nada foi aplicado."; }
grep -E '^(OK git|RESUMO|  OK |  INFO |  AVISO|  =>|OK    |VEREDITO)' <<<"$SAIDA" | cut -c1-420 || true
SIT="$(resultado "$SAIDA" situacao)"; POS="$(resultado "$SAIDA" posicao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

case "$SIT" in
  POS-IDA|POS-CHAVE)
    echo; echo "O banco JÁ está pronto ($SIT)."; garante_registro_do_backup
    # A 999800 fica FORA da cadeia (não tem volta): o banco pode estar em POS-IDA/POS-CHAVE com alguma _bkp_ aberta de novo (m999800=ANTES).
    # Nesse caso reaplica a 999800 (idempotente: liga RLS e tira grants das _bkp_), confere e só então segue. Sem isso o portão/chave não liberam.
    if [ "$(resultado "$SAIDA" m999800)" != "DEPOIS" ]; then
      echo "⚠️  999800 em ANTES: $(resultado "$SAIDA" bkp_sem_rls) tabela(s) _bkp_ sem RLS / $(resultado "$SAIDA" bkp_com_grant) com grant aberto. Reaplicando a 999800 (idempotente)."
      pede_palavra "Reaplicar a $(nome_mig 999800)?" "SIM"
      IDA_FASE="aplicando"; aplica_mig 999800 "$POS"; IDA_FASE="fim"
      [ "$(resultado "$OUTV" m999800)" = "DEPOIS" ] || die "depois de reaplicar a 999800 ainda há _bkp_ aberta (sem_rls=$(resultado "$OUTV" bkp_sem_rls), com_grant=$(resultado "$OUTV" bkp_com_grant)). Log: $LOG"
      echo "   999800: as _bkp_ estão fechadas ✔"
    fi
    [ "$SIT" = "POS-CHAVE" ] || echo "Próximos passos: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → conferências → ./chave.sh"
    exit 0 ;;
  PRE-IDA|MEIO-IDA) ;;
  VOLTANDO) die "a VOLTA está no meio (posição $POS): termine com ./volta.sh. Nada foi aplicado." ;;
  VOLTOU) die "o banco está VOLTADO só com _down (gatilhos em FREIO). Ida de novo por cima é decisão do COORDENADOR (README, 'Depois de uma volta'); o kit não faz sozinho. Nada foi aplicado." ;;
  *) die "situação '$SIT' inesperada para ida." ;;
esac

# Banco ANTES do site: o site no ar TEM de ser o 69º (em PRE e em MEIO). Conferido ANTES do backup e de qualquer SIM: parar aqui não grava nada.
echo; echo "== site no ar no Cloudflare (tem de ser o 69º: $VERSAO_69) — conferido ANTES de gravar =="
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
else
  le_versao_ativa "$(dir_wrangler)"
  [ "$VERSAO_ATIVA" = "$VERSAO_69" ] || die "o site ATIVO no Cloudflare ($VERSAO_ATIVA) NÃO é o 69º ($VERSAO_69). NADA foi gravado no banco. O banco só vai ANTES do site e este kit parte do 69º: avise o coordenador."
  echo "OK: o site no ar é o 69º ($VERSAO_ATIVA)."
fi

if [ "$SIT" = "PRE-IDA" ]; then
  BK="$(backup_recente)"
  if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
    BACKUP_ACEITA_SEM_DUMP=1 BK="$(backup_recente)"
    [ -n "$BK" ] || die "sem backup recente (< 6 h) deste modo/alvo. Rode ./backup.sh primeiro."
    if [ "$AUTO_SIM" = "0" ]; then s=""; read -r -p "ATENÇÃO: seguindo SEM pg_dump (--aceito-sem-dump). Digite SEM-DUMP para confirmar: " s || s=""; [ "$s" = "SEM-DUMP" ] || die "cancelado."; fi
  fi
  [ -n "$BK" ] || { if tem_backup_sem_dump; then die "só há backup OK-SEM-DUMP: a ida EXIGE ./backup.sh completo (ou decisão do dono: ./ida.sh --aceito-sem-dump)."; fi; die "não há backup CONFERIDO < 6 h para $(modo_atual) / $(alvo_para_marca). Rode ./backup.sh primeiro."; }
  confere_dump_do_backup "$BK" || die "backup $BK não confere com o marcador. Refaça ./backup.sh."
  printf 'pasta %s\nsituacao_na_ida %s\nmodo %s\nalvo %s\ngravado em %s\n' "$BK" "$SIT" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$BKP_RAIZ/backup-usado-na-ida.txt"
  echo "Backup conferido: $BK"
else
  echo "Retomada (posição $POS de $POS_BANCO): conferindo o backup registrado na 1ª parte da ida."
  garante_registro_do_backup
fi

OUTV="$SAIDA"
C_MOD="$(resultado "$OUTV" modelos)"; C_PA="$(resultado "$OUTV" produtos_acabados)"; C_PI="$(resultado "$OUTV" produtos_importados)"; C_AUD="$(resultado "$OUTV" audit_log)"
C_OCA="$(resultado "$OUTV" ocs_p_acabado_itens)"; C_OCI="$(resultado "$OUTV" ocs_importado_itens)"

IDA_FASE="aplicando"; T_IDA0="$(agora_s)"
PARTE_ATUAL=""
p="$POS"
while [ "$p" -lt "$POS_BANCO" ]; do
  prox=$((p + 1)); k="$(chave_da_pos "$prox")"; n="$(nome_mig "$k")"; pt="$(parte_da_chave "$k")"
  [ "$k" != "999710" ] || portao_e2_pre710
  if [ "$k" = "999801" ]; then
    acerto_e2
    portao_segb_janela
    if [ "$(resultado "$OUTV" m999800)" = "ANTES" ]; then
      echo; echo "$(desc_parte b)"; pede_palavra "Aplicar a PARTE (b)?" "SIM"; PARTE_ATUAL="b"
      echo; echo "── PASSO: $(nome_mig 999800)   [fecha as tabelas _bkp_; fora da cadeia]"; echo "   Trava    : só as tabelas _bkp_ (ACCESS EXCLUSIVE por milissegundos)"
      aplica_mig 999800 "$p"
      [ "$(resultado "$OUTV" m999800)" = "DEPOIS" ] || die "depois da 999800 ainda há tabela _bkp_ sem RLS ou com grant (sem_rls=$(resultado "$OUTV" bkp_sem_rls), com_grant=$(resultado "$OUTV" bkp_com_grant)). Log: $LOG"
      echo "   999800: as _bkp_ estão fechadas ✔"
    else
      echo "(999800 já em DEPOIS: as tabelas _bkp_ já estão fechadas; não reaplica.)"
    fi
  fi
  if [ "$pt" != "$PARTE_ATUAL" ]; then echo; echo "$(desc_parte "$pt")"; pede_palavra "Aplicar a PARTE ($pt)?" "SIM"; PARTE_ATUAL="$pt"; fi
  echo; echo "── PASSO $prox/$POS_BANCO: $n"
  echo "   Trava    : $(trava_mig "$k")"
  case "$(trava_mig "$k")" in "HORÁRIO CALMO"*) mostra_atividade ;; esac
  aplica_mig "$k" "$prox"
  p="$prox"
done
T_IDA1="$(agora_s)"

[ "$(resultado "$OUTV" situacao)" = "POS-IDA" ] || die "situação final não é POS-IDA ($(resultado "$OUTV" situacao)). Log: $LOG"
[ "$(resultado "$OUTV" m999800)" = "DEPOIS" ] || die "banco em POS-IDA mas a 999800 não está DEPOIS (tabela _bkp_ aberta). Log: $LOG"
confere_contagem "modelos" "$C_MOD" "$(resultado "$OUTV" modelos)"
confere_contagem "produtos_acabados" "$C_PA" "$(resultado "$OUTV" produtos_acabados)"
confere_contagem "produtos_importados" "$C_PI" "$(resultado "$OUTV" produtos_importados)"
confere_contagem "audit_log" "$C_AUD" "$(resultado "$OUTV" audit_log)"
avisa_contagem "itens de OC de Produto Acabado" "$C_OCA" "$(resultado "$OUTV" ocs_p_acabado_itens)"
avisa_contagem "itens de OC de Importado" "$C_OCI" "$(resultado "$OUTV" ocs_importado_itens)"

IDA_FASE="fim"
echo
echo "=== OK: IDA DO BANCO DO DEPLOY E CONCLUÍDA (posição $POS_BANCO = POS-IDA; 999800 DEPOIS) ==="
echo "Tempo total desta execução (com conferências e confirmações): $(dur_s "$T_IDA0" "$T_IDA1") s. Por migration:$TEMPOS"
echo "Log: $LOG"
echo "O site 69º continua funcionando com este banco. Próximos passos, sem pausa longa:"
echo "  1) ./portao-site.sh                         (cópia limpa, build, conferências; NÃO publica)"
echo "  2) wrangler deploy  e  ./portao-site.sh --no-ar --versao <ID>"
echo "  3) conferências do README (Para o dono) + recarregar TODAS as abas abertas"
echo "  4) ./chave.sh                               (999890, o último passo)"
