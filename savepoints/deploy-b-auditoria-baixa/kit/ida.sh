#!/usr/bin/env bash
# DEPLOY B — IDA DO BANCO (roda ANTES do site; molde do 64º).
# ORDEM ÚNICA (10 migrations pré-site): 600000 → 610000 → 620000 → 650000 → 630000 → 640000 → 660000 → 670000 → 680000 → 700000.
# A 690000 NÃO roda aqui: só depois do site novo no ar e conferido (./liga690.sh).
# Uso: ./ida.sh [--aceito-sem-dump] [--so-passo0] [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

ACEITA_SEM_DUMP=0
SO_PASSO0=0
AUTO_SIM=0
LOCAL_DB_ARG=""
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

desc_mig() {
  case "$1" in
    600000) echo "Permissão 'Ver Auditoria' nasce protegida (só super admin concede; papel nunca carrega)." ;;
    610000) echo "Base da Auditoria: 6 colunas nulas em audit_log, tabela audit_falhas e 7 auxiliares (chave exige_ator nasce FALSE)." ;;
    620000) echo "Gravadores: fn_audit e _audit_evento_secao com verbo, autor, ficha de excluído e falha crítica." ;;
    650000) echo "Leitura e máscara de custo (D4) ANTES dos gatilhos novos: auditoria_listar, historico_modelo mascarado, registrar exportação + pg_trgm." ;;
    630000) echo "Gatilhos novos nas tabelas-raiz (OCs, OTB, armário, markup, papel_permissoes crítico)." ;;
    640000) echo "Ações nomeadas e seções (permissões, papéis, M.O., OCs, Plan. Tecido, OTB, etiquetas)." ;;
    660000) echo "3 índices CONCURRENTLY em audit_log (fora de transação; sem travar escritas)." ;;
    670000) echo "Preenchimento do passado: cria _audit_passado_rodar / _desfazer e audit_passado_marca (roda depois em lotes)." ;;
    680000) echo "RPC admin_trocar_acesso para trocar acesso/papel de usuário com autor registrado." ;;
    700000) echo "Explosão depois de enviada refaz a baixa com confirmação, registro crítico e detector de divergência." ;;
    *) die "desc_mig: chave desconhecida $1" ;;
  esac
}
trava_mig() {
  case "$1" in
    600000|620000|650000|640000|670000|680000|700000) echo "só catálogo (sem trava de tabela)" ;;
    610000) echo "HORÁRIO CALMO — ACCESS EXCLUSIVE curto em audit_log (ADD COLUMN nulo; lock_timeout 1,5 s; 55P03 repete)" ;;
    630000) echo "HORÁRIO CALMO — trava curta nas tabelas com novos gatilhos (lock_timeout 1,5 s; 55P03 repete)" ;;
    660000) echo "CONCURRENTLY (fora de transação; sem bloquear leituras/escritas)" ;;
    *) die "trava_mig: chave desconhecida $1" ;;
  esac
}
for _k in $CHAVES_IDA; do desc_mig "$_k" >/dev/null; trava_mig "$_k" >/dev/null; done

mostra_atividade() {
  local r
  r="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) || ' ativa(s); ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active','idle in transaction') AND pid <> pg_backend_pid()) || ' longa(s) >1min'" 2>/dev/null)" || r=""
  echo "   Atividade AGORA: ${r:-indisponível}"
}
pede_sim() {
  if [ "$AUTO_SIM" = "1" ]; then echo "   [ENSAIO --sim] confirmando automaticamente: $1"; return 0; fi
  local ok=""
  read -r -p "$1 Digite SIM para aplicar (Enter para parar; retomável): " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "parado por você. Nada deste passo foi aplicado."; exit 1; }
}

OUTV=""; TEMPOS=""
le_estado() {
  OUTV="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$OUTV"; die "Passo 0 (só banco) falhou. Log: ${LOG:-}"; }
}
aplica_mig() {
  local k="$1" n; n="$(nome_mig "$k")"
  confere_file_pin "supabase/migrations/$n.sql"
  aplica_sql "$MIG/$n.sql" "$n" "$LOG"
  rm -f "$LOG_ULTIMO"
  TEMPOS="$TEMPOS
   $n: ${DURACAO_ULTIMA} s"
  le_estado
  [ "$(resultado "$OUTV" "m$k")" = "DEPOIS" ] || { mostra_falha_passo0 "$OUTV"; die "após aplicar $n o estado ficou '$(resultado "$OUTV" "m$k")'. Log: $LOG"; }
  [ "$(resultado "$OUTV" ordem)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "ordem fora do esperado após $n. Log: $LOG"; }
  [ "$(resultado "$OUTV" "m$CHAVES_LIGA")" = "ANTES" ] || die "690000 não está em ANTES: só liga depois do site."
  echo "   estado: m$k = DEPOIS ✔"
}

echo "== estado ANTES da ida (Passo 0 inteiro, estrito) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo. Nada foi aplicado."; }
grep -E '^(OK git|RESUMO|  OK |  AVISO|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-300 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

case "$SIT" in
  POS-IDA)
    echo; echo "As $N_MIGS migrations da ida JÁ estão em DEPOIS (idempotente)."
    garante_registro_do_backup
    echo "Próximos passos: ./passado.sh (se audit_sem_verbo > 0) → ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → ./liga690.sh"
    exit 0 ;;
  LIGADA)
    echo; echo "Deploy B JÁ está completo no banco (inclusive 690000 LIGADA). Para desfazer: ./volta.sh."
    exit 0 ;;
  PRE-IDA|MEIO|VOLTOU) ;;
  *) die "situação '$SIT' inesperada para ida." ;;
esac

OUTV="$SAIDA"
BK="$(backup_recente)"
if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
  BACKUP_ACEITA_SEM_DUMP=1 BK="$(backup_recente)"
  [ -n "$BK" ] || die "sem backup recente (< 6 h) deste modo/alvo. Rode ./backup.sh primeiro."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "ATENÇÃO: seguindo SEM pg_dump (--aceito-sem-dump). Digite SEM-DUMP para confirmar: " s || s=""
    [ "$s" = "SEM-DUMP" ] || die "cancelado."
  fi
fi
[ -n "$BK" ] || {
  if tem_backup_sem_dump; then die "só há backup OK-SEM-DUMP: a ida EXIGE ./backup.sh completo (ou decisão do dono: ./ida.sh --aceito-sem-dump)."; fi
  die "não há backup CONFERIDO < 6 h para $(modo_atual) / $(alvo_para_marca). Rode ./backup.sh primeiro."
}
confere_dump_do_backup "$BK" || die "backup $BK não confere com o marcador. Refaça ./backup.sh."
printf 'pasta %s\nsituacao_na_ida %s\nmodo %s\nalvo %s\ngravado em %s\n' "$BK" "$SIT" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$BKP_RAIZ/backup-usado-na-ida.txt"
echo "Backup conferido: $BK"

AUDIT_ANTES="$(resultado "$OUTV" audit_log)"
MOD_ANTES="$(resultado "$OUTV" modelos)"

for k in $CHAVES_IDA; do
  n="$(nome_mig "$k")"
  est="$(resultado "$OUTV" "m$k")"
  if [ "$est" = "DEPOIS" ]; then
    echo "   ($n já está DEPOIS: pulo)"
    continue
  fi
  echo; echo "── PASSO: $n   [estado $est]"
  echo "   O que faz: $(desc_mig "$k")"
  echo "   Trava    : $(trava_mig "$k")"
  case "$(trava_mig "$k")" in "HORÁRIO CALMO"*) mostra_atividade ;; esac
  pede_sim "Aplicar $n?"
  aplica_mig "$k"
done

le_estado
[ "$(resultado "$OUTV" situacao)" = "POS-IDA" ] || die "situação final não é POS-IDA ($(resultado "$OUTV" situacao)). Log: $LOG"
confere_contagem "modelos" "$MOD_ANTES" "$(resultado "$OUTV" modelos)"
confere_contagem "audit_log" "$AUDIT_ANTES" "$(resultado "$OUTV" audit_log)"

echo
echo "=== OK: IDA DO DEPLOY B CONCLUÍDA (10/10 DEPOIS | 690000 ANTES | situação POS-IDA) ==="
echo "Tempos:$TEMPOS"
echo "Log: $LOG"
echo "Próximos passos:"
echo "  1) Preencher histórico antigo em lotes:  ./passado.sh"
echo "  2) Portão do site (cópia limpa):         ./portao-site.sh"
echo "  3) Publicar site (wrangler deploy) e:    ./portao-site.sh --no-ar --versao <ID>"
echo "  4) Só depois do site conferido no ar:    ./liga690.sh"
