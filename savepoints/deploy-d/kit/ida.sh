#!/usr/bin/env bash
# DEPLOY D — IDA DO BANCO (roda ANTES do site; molde endurecido do Deploy C / Deploy B / 64º).
# ORDEM ÚNICA (4 migrations pré-site): 900000 → 910000 → 920000 → 930000.
# A migration histórica 20261219100000_importar_campos_produto_modelo.sql já está viva em produção e NÃO entra aqui.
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
    900000) echo "Exportar Tecido Base plana: nível 3 por pedido (sem subtotal/estoque) + filtro por Entrada (só base plana)." ;;
    910000) echo "Requisitos PA/PI + todos os campos do Sheet: 23 novas condições (61 total), _kanban_cond_na_comprado e gatilhos de fila." ;;
    920000) echo "Códigos SKU automáticos 2 chars (00..99 → A0..Z9 → AA..ZZ → 0A..9Z) em Fornecedores/Cor apelido + unicidade nos 3 cadastros." ;;
    930000) echo "Exportar Produto Movimentações (E3): nível 4 com passagens/dias corridos/quem moveu + resumo no nível 1." ;;
    *) die "desc_mig: chave desconhecida $1" ;;
  esac
}
trava_mig() {
  case "$1" in
    900000|930000) echo "só catálogo (sem trava de tabela)" ;;
    910000) echo "HORÁRIO CALMO — trava curta em modelos/modelo_skus/modelo_etiquetas/produtos_acabados/produtos_importados (CREATE TRIGGER; lock_timeout 1,5 s; 55P03 repete)" ;;
    920000) echo "HORÁRIO CALMO — trava curta em empresas/cores_apelido/cores (CREATE TRIGGER; lock_timeout 1,5 s; 55P03 repete)" ;;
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
    echo "Próximos passos: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>"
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

MOD_ANTES="$(resultado "$OUTV" modelos)"
EMP_ANTES="$(resultado "$OUTV" empresas)"
COR_ANTES="$(resultado "$OUTV" cores_apelido)"
AUDIT_ANTES="$(resultado "$OUTV" audit_log)"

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
confere_contagem "empresas" "$EMP_ANTES" "$(resultado "$OUTV" empresas)"
confere_contagem "cores_apelido" "$COR_ANTES" "$(resultado "$OUTV" cores_apelido)"
confere_contagem "audit_log" "$AUDIT_ANTES" "$(resultado "$OUTV" audit_log)"

echo
echo "=== OK: IDA DO DEPLOY D CONCLUÍDA ($N_MIGS/$N_MIGS DEPOIS | situação POS-IDA) ==="
echo "Tempos:$TEMPOS"
echo "Log: $LOG"
echo "Próximos passos:"
echo "  1) Portão do site (cópia limpa):         ./portao-site.sh"
echo "  2) Publicar site (wrangler deploy) e:    ./portao-site.sh --no-ar --versao <ID>"
