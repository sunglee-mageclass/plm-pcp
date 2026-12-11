#!/usr/bin/env bash
# DEPLOY 59º (NCM só com 8 números + Expedição) — VOLTA DO BANCO (LIFO). 1º o SITE (Version ID do 58º no painel Cloudflare), depois o banco. SÓ SE PRECISAR. Quem roda: o DONO.
# Desfaz as 4 migrations deste kit, na ordem INVERSA da ida (cada inverso tem guarda md5 e é idempotente):
#   130000_down  Replicar volta a copiar o NCM cru (só catálogo).                               [com o gatilho vivo, Replicar de um card com NCM curto volta a dar ncm_invalido]
#   120000_down  exemplo da API volta ao NCM "6109.10.00" (só catálogo)
#   110000_down  devolve o NCM COM PONTO (o "antes" gravado em public._bkp_ncm_digitos) SÓ onde o valor atual ainda é o que a limpeza deixou; quem editou depois NÃO é pisado;
#                relata devolvidos / ja_mudou / travados por tabela. O backup FICA. (Se você quer manter os NCM só com números e só soltar o gatilho, use --freio.)
#   100000_down  NEUTRALIZA a função do gatilho (passa-direto; os 3 gatilhos ficam inertes). SEM trava de tabela, sem tocar auth/storage: qualquer hora.
# Os 3 gatilhos e a função NÃO são apagados aqui: isso é o ./volta-drop.sh (SEPARADO, opcional, em horário calmo: DROP TRIGGER prende auth/storage/realtime até o COMMIT).
#
# ./volta.sh --freio = FREIO DE EMERGÊNCIA: só o 100000_down (neutraliza o gatilho; os NCM já gravados ficam como estão). Rápido, sem trava de tabela, qualquer hora.
#
# ⚠️ LIFO COM OS INVERSOS ANTIGOS: com a 120000 viva, 20261220100000_integracao_tecav_down e a volta de emergência da Integração (.superpowers/integracao/mig/volta-producao.sh)
# RECUSAM (guardam o md5 de _integracao_exemplo): rode ESTA volta (130000_down e 120000_down) ANTES. Com a 130000 viva RECUSAM: 20261018100000_down, 20261014100000_down,
# 20261005100000_down e a guarda da 20261019300000; e SOBRESCREVERIAM em silêncio (CREATE OR REPLACE sem guarda): 20260930180000 (ida e _down), 20260903120000/130000/140000
# e 20260908240000 — NUNCA reaplique nenhuma dessas com a 130000 no banco.
# O SITE precisa ter voltado ANTES: o site novo manda o NCM só com números e mostra a página como "Expedição"; site velho + banco novo por um tempo longo = uma célula de NCM só com
# espaço numa importação de tecido/aviamento apagaria o NCM existente; site novo + banco velho = inofensivo (o servidor só deixa de normalizar).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in ""|--freio) ;; *) die "uso: ./volta.sh [--freio]" ;; esac
db_init

echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > Workers > sistrama > Deployments > Version ID do 58º: $VERSAO_58)."
echo "         ou pelo terminal:  npx wrangler rollback $VERSAO_58 --name sistrama"
echo "         Com a 120000 viva, a volta de emergência da Integração e o 20261220100000_integracao_tecav_down RECUSAM: esta volta vem ANTES deles."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"; E3="$(resultado "$SAIDA" m120000)"; E4="$(resultado "$SAIDA" m130000)"; BKP="$(resultado "$SAIDA" backup_linhas)"
case "$E1" in ANTES|DEPOIS|NEUTRA) ;; *) die "a função/os gatilhos da 100000 estão em estado fora do esperado ('$E1'): veja o bloco A1 do Passo 0 acima. Não desfaço no escuro. Avise." ;; esac
# (o --freio só mexe na função do gatilho: não depende do estado das outras 2 funções, que outra frente pode ter mexido depois do deploy)
[ "$MODO" = "--freio" ] || case "$E3" in ANTES|DEPOIS) ;; *) die "_integracao_exemplo com md5 diferente do esperado ('$E3'): outra frente mexeu na função. A 120000_down RECUSARIA; não desfaço no escuro. Avise." ;; esac
[ "$MODO" = "--freio" ] || case "$E4" in ANTES|DEPOIS) ;; *) die "_replicar_cards_plan_tecido_core com md5 diferente do esperado ('$E4'): outra frente mexeu na função. A 130000_down RECUSARIA; não desfaço no escuro. Avise." ;; esac

# plano (LIFO). Cada item: "chave:arquivo-de-rollback-sem-.sql"
PLANO=()
if [ "$MODO" = "--freio" ]; then
  [ "$E1" = "DEPOIS" ] && PLANO+=("m100000:${M_GATILHO}_down")
else
  [ "$E4" = "DEPOIS" ] && PLANO+=("m130000:${M_REPLICAR}_down")
  [ "$E3" = "DEPOIS" ] && PLANO+=("m120000:${M_EXEMPLO}_down")
  if [ "$BKP" != "0" ] && [ "$BKP" != "" ]; then PLANO+=("m110000:${M_LIMPEZA}_down"); fi
  [ "$E1" = "DEPOIS" ] && PLANO+=("m100000:${M_GATILHO}_down")
fi
if [ "${#PLANO[@]}" -eq 0 ]; then
  echo "Nada a desfazer neste modo (estados: 100000=$E1 120000=$E3 130000=$E4 backup_linhas=$BKP)."
  [ "$E1" = "NEUTRA" ] && echo "A função do gatilho já está NEUTRA (os gatilhos ficam inertes). Para tirá-los de vez: ./volta-drop.sh (horário calmo)."
  exit 0
fi
echo
echo "VAI DESFAZER (nesta ordem):"
for item in "${PLANO[@]}"; do echo "   - ${item#*:}.sql"; done
if printf '%s\n' "${PLANO[@]}" | grep -q '^m110000:'; then
  echo "   (a limpeza será desfeita: o NCM COM PONTO volta onde o valor ainda é o que a limpeza deixou; o backup tem $BKP linha(s) e FICA)"
fi
ok=""; read -r -p "Site já voltado? Digite SIM para desfazer o banco: " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
for item in "${PLANO[@]}"; do
  chave="${item%%:*}"; nome="${item#*:}"
  # o --volta não passa pelo preflight do git (a árvore pode ter andado): o inverso, prestes a rodar em PRODUÇÃO, é conferido aqui contra o md5 aprovado no pins.txt
  confere_file_pin "supabase/rollback/$nome.sql"
  aplica_sql "$ROLL/$nome.sql" "$nome" "$LOG"
  NOTICES="$(notices_de "$LOG_ULTIMO" 'ncm_(limpeza_down|exemplo_api_down|replicar_down|oito_digitos_down)')"
  rm -f "$LOG_ULTIMO"
  [ -z "$NOTICES" ] || printf '%s\n' "$NOTICES" | sed 's/^/   /'
done

echo
echo "== estado depois da volta =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-volta não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
R1="$(resultado "$SAIDA2" m100000)"; R3="$(resultado "$SAIDA2" m120000)"; R4="$(resultado "$SAIDA2" m130000)"
if [ "$MODO" = "--freio" ]; then
  [ "$R1" = "NEUTRA" ] || die "a função do gatilho não ficou NEUTRA (estado '$R1'). Avise."
  echo
  echo "FREIO APLICADO: a função do gatilho está NEUTRA (passa-direto; os gatilhos ficam inertes). Os NCM já gravados ficam como estão. As outras 3 migrations NÃO foram desfeitas."
else
  [ "$R4" = "ANTES" ] || die "_replicar_cards_plan_tecido_core não voltou ao ANTES (estado '$R4'). Avise."
  [ "$R3" = "ANTES" ] || die "_integracao_exemplo não voltou ao ANTES (estado '$R3'). Avise."
  [ "$R1" = "NEUTRA" ] || [ "$R1" = "ANTES" ] || die "a função do gatilho não ficou NEUTRA (estado '$R1'). Avise."
  echo
  echo "BANCO VOLTOU: Replicar e o exemplo da API no texto de antes; a limpeza desfeita (o NCM com ponto voltou onde ainda era o da limpeza); a função do gatilho está $R1."
  echo "O que FICA de propósito: os 3 gatilhos trg_ncm_digitos (inertes), public.fn_ncm_oito_digitos (neutra) e a tabela de backup public._bkp_ncm_digitos."
  echo "Para tirar os gatilhos e a função de vez: ./volta-drop.sh (HORÁRIO CALMO)."
fi
