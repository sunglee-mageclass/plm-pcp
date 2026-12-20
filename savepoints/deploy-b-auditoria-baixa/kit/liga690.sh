#!/usr/bin/env bash
# DEPLOY B — LIGA 690000 (_audit_exige_ator() = true): ÚLTIMO passo, SÓ DEPOIS do site novo no ar e conferido.
# Uso: ./liga690.sh [--local-copia <nome_do_banco>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

AUTO_SIM=0
while [ $# -gt 0 ]; do
  case "$1" in
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./liga690.sh [--local-copia <nome_do_banco>]" ;;
  esac
done
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só em modo ensaio"

db_init
kit_trava_escrita "liga690.sh"
K="$CHAVES_LIGA"; N690="$(nome_mig "$K")"

echo "== (a) marcador do site no ar =="
M="$BKP_RAIZ/$SITE_NO_AR_ARQ_NOME"
[ -s "$M" ] || die "marcador $M ausente: publique o site e rode ./portao-site.sh --no-ar --versao <ID>."
marcador_confere "$M" "$(modo_atual)" "$(alvo_para_marca)" || die "marcador $M é de outro modo/alvo."
[ -n "$(find "$M" -mmin -1440 2>/dev/null)" ] || die "marcador $M tem mais de 24 h: refaça ./portao-site.sh --no-ar."
V_MARCA="$(sed -n 's/^versao_no_ar //p' "$M" | head -1)"
PM_MARCA="$(sed -n 's/^pins_txt_md5 //p' "$M" | head -1)"
V64_MARCA="$(sed -n 's/^versao_64 //p' "$M" | head -1)"
[ "$V64_MARCA" = "$VERSAO_64" ] || die "marcador gravado com outro VERSAO_64 ($V64_MARCA)."
pins_ok
[ "$PM_MARCA" = "$(pins_arquivo_md5)" ] || die "pins.txt mudou após o portão --no-ar."
echo "OK marcador: site no ar $V_MARCA | assets conferidos: $(sed -n 's/^assets_conferidos //p' "$M" | head -1)"

echo; echo "== (a2) backup da ida =="
USADO="$BKP_RAIZ/backup-usado-na-ida.txt"
[ -s "$USADO" ] || die "$USADO ausente: rode ./backup.sh e ./ida.sh."
BK_USADO="$(sed -n 's/^pasta //p' "$USADO" | head -1)"
[ -n "$BK_USADO" ] && [ -d "$BK_USADO" ] || die "backup $BK_USADO ausente."
confere_dump_do_backup "$BK_USADO" || die "dump de $BK_USADO não confere."
backup_da_pasta_confere_alvo "$BK_USADO" || die "backup $BK_USADO é de outro banco/modo."
echo "OK backup: $BK_USADO"

echo; echo "== (b) versão ativa no Cloudflare =="
le_versao_ativa "$(dir_wrangler)"
confere_site_novo_no_ar
[ "$VERSAO_ATIVA" = "$V_MARCA" ] || die "Version ID ativo ($VERSAO_ATIVA) ≠ marcador ($V_MARCA)."
echo "OK Cloudflare: $VERSAO_ATIVA (≠ 64º $VERSAO_64)."

echo; echo "== (c) Passo 0 estrito =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo."; }
SIT="$(resultado "$SAIDA" situacao)"
LOG="$BKP_RAIZ/liga690-$(date +%Y%m%d-%H%M%S).log"
case "$SIT" in
  LIGADA) echo "690000 JÁ está LIGADA: nada a fazer."; exit 0 ;;
  POS-IDA) ;;
  *) die "situação '$SIT' inesperada (esperado POS-IDA)." ;;
esac
SEM_VERBO="$(resultado "$SAIDA" audit_sem_verbo)"
if [ -n "$SEM_VERBO" ] && [ "$SEM_VERBO" != "0" ]; then
  echo "AVISO: ainda há $SEM_VERBO linha(s) antiga(s) em audit_log sem verbo (rode ./passado.sh antes ou depois — não impede a 690000)."
fi

echo; echo "== (d) aplicar $N690 =="
confere_file_pin "supabase/migrations/$N690.sql"
echo "VAI APLICAR: $N690 — liga _audit_exige_ator() = true (ações críticas via chave de serviço exigem cabeçalho do autor)."
if [ "$AUTO_SIM" = "0" ]; then
  ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | site conferido? Digite SIM para LIGAR a 690000: " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "cancelado."; exit 1; }
fi
pins_ok
aplica_sql "$MIG/$N690.sql" "$N690" "$LOG"; rm -f "$LOG_ULTIMO"

SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "Passo 0 pós-690000 falhou. Log: $LOG"; }
[ "$(resultado "$SAIDA2" situacao)" = "LIGADA" ] || die "situação final não é LIGADA ($(resultado "$SAIDA2" situacao))."
echo "LIGADA: 690000 aplicada (${DURACAO_ULTIMA} s). Deploy B COMPLETO no banco e no site. Log: $LOG"
