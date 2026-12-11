#!/usr/bin/env bash
# DEPLOY 59º (NCM só com 8 números + Expedição) — _DOWN_DROP da 100000: DROPA os 3 gatilhos trg_ncm_digitos (modelos, artigos, aviamentos) e a função fn_ncm_oito_digitos,
# e devolve os comentários das colunas ncm. SEPARADO e OPCIONAL: só depois do ./volta.sh (que deixa a função NEUTRA), com o SITE já voltado. Quem roda: o DONO.
# ⚠️ HORÁRIO CALMO OBRIGATÓRIO: DROP TRIGGER toma AccessExclusive nas 3 tabelas + ~16 de auth + 5 de storage + 2 de realtime ATÉ O COMMIT (supautils policy_grants; medido) -> o login
# espera. O arquivo faz 1 transação por tabela (lock_timeout 1500ms, até 3 tentativas): 55P03 depois das 3 = nada mudou naquela tabela, rode de novo.
# Não apaga a tabela de backup public._bkp_ncm_digitos (ela FICA). Aplicado com `psql -v ON_ERROR_STOP=1 -f` (nunca -1: o arquivo não tem BEGIN externo de propósito).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init
REL="supabase/rollback/${M_GATILHO}_down_drop.sql"

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco: não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"
case "$E1" in
  ANTES)  echo "A função e os gatilhos já não existem (estado ANTES): nada a fazer."; exit 0 ;;
  NEUTRA) ;;
  DEPOIS) die "a função do gatilho ainda é a da IDA (estado DEPOIS): rode antes (cd \"$KIT\" && ./volta.sh  ou  cd \"$KIT\" && ./volta.sh --freio) para deixá-la NEUTRA; o _down_drop recusa função que não seja a neutra." ;;
  *)      die "estado fora do esperado ('$E1'): veja o bloco A1 do Passo 0 acima. Não desfaço no escuro. Avise." ;;
esac
echo
echo "VAI RODAR: $REL  (DROP TRIGGER x3 + DROP FUNCTION; trava AccessExclusive em modelos, artigos, aviamentos e ~23 tabelas de auth/storage/realtime, por instante, 1 tabela por vez)."
ok=""; read -r -p "Site já voltado e é HORÁRIO CALMO? Digite SIM: " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }
confere_file_pin "$REL"   # depois da espera do SIM (o arquivo pode ter mudado enquanto você lia)

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-drop-$(date +%Y%m%d-%H%M%S).log"
aplica_sql "$ROLL/${M_GATILHO}_down_drop.sql" "${M_GATILHO}_down_drop" "$LOG"
rm -f "$LOG_ULTIMO"

echo
echo "== estado depois do _down_drop (função e gatilhos têm de ter sumido) =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-drop não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
[ "$(resultado "$SAIDA2" m100000)" = "ANTES" ] || die "a função/os gatilhos NÃO sumiram (estado '$(resultado "$SAIDA2" m100000)'): 55P03 nas 3 tentativas? Rode de novo em horário mais calmo. Log: $LOG"
echo
echo "FEITO: os 3 gatilhos trg_ncm_digitos e a função fn_ncm_oito_digitos saíram (estado ANTES da entrega). A tabela public._bkp_ncm_digitos FICA."
