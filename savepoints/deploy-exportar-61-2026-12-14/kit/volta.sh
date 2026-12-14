#!/usr/bin/env bash
# DEPLOY 61º (Exportar: obrigatórios em vermelho + tecido por mês/pedido; Histórico "quem moveu") — VOLTA DO BANCO (LIFO). 1º o SITE (Version ID do 60º no painel Cloudflare), depois o banco. SÓ SE PRECISAR. Quem roda: o DONO.
# Desfaz as migrations deste kit, na ordem INVERSA da ida (cada inverso tem guarda md5 e é rápido: só catálogo, qualquer hora, sem trava de tabela, nenhum dado a perder):
#   1) 20261231120000_historico_quem_moveu_down      devolve o texto de ANTES de historico_modelo (0962a09b): a etapa volta a aparecer sem o nome de quem moveu e com a duplicidade de antes.
#   2) 20261231112000_exportar_tecido_mes_ajustes_down  core do tecido dd8baaa5 -> 44a6bb16.
#   3) 20261231111000_exportar_tecido_por_pedido_down   core do tecido 44a6bb16 -> 2790ed75 (este RECUSA enquanto a 112000 estiver viva: só aceita o texto dele).
#   4) 20261231110000_exportar_tecido_por_mes_down      core do tecido 2790ed75 -> a9b86fc2 (o texto de produção hoje; este RECUSA enquanto a 111000 estiver viva).
#   5) 20261231100000_exportar_obrigatorios_down        APAGA as 2 funções novas (exportar_obrigatorios e o _core dela). Nenhum dado.
# O plano é feito pelo md5 VIVO do core do tecido: só se desfaz o que está DEPOIS (core no nível 3 = 112000, 111000 e 110000; nível 2 = 111000 e 110000; nível 1 = só a 110000). Depois da volta o banco é ANTES de
# verdade (não existe estado NEUTRA neste lote). Nenhum dado gravado depende destas migrations: não há nada que "não volte sozinho".
#
# ⚠️ O SITE precisa ter voltado ANTES: o site novo chama exportar_obrigatorios() (o "Baixar com destaque" dá erro visível e não baixa nada se a função não existe) e lê as linhas do tecido por mês/pedido
# (um site novo contra o core de antes pede os campos Tipo e Nº do pedido, que o core de antes recusa: "exportar_campo_invalido: tipo|oc_numero_pedido"). Site velho + banco novo é inofensivo.
#
# ⚠️ LIFO COM OS INVERSOS ANTIGOS: com a ida viva, o 20261226110000_export_tecido_colunas_down RECUSA (guarda md5 a9b86fc2/c924f282 do core do tecido) — rode ESTA volta antes. O 20261212100000_exportar_por_tipo_down
# faz DROP do core SEM guarda e o 20261121100000_f5_historico_audit_down faz DROP de historico_modelo SEM guarda de md5: NÃO recusam com o lote vivo, só a ordem LIFO protege (esta volta vem ANTES deles).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in "") ;; *) die "uso: ./volta.sh" ;; esac
db_init

echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > Workers > sistrama > Deployments > Version ID do 60º: $VERSAO_60)."
echo "         ou pelo terminal (rode de uma pasta que EXISTE; NÃO use a cópia de build ~/deploy-build/exportar-61, que o Passo 10 do roteiro apaga):"
echo "           cd \"$ROOT\" && npx wrangler rollback $VERSAO_60 --name sistrama"
echo "         Site NOVO + banco desfeito = o Baixar com destaque e o tecido por mês/pedido dão erro: o site volta ANTES."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"; E3="$(resultado "$SAIDA" m111000)"; E4="$(resultado "$SAIDA" m112000)"; E5="$(resultado "$SAIDA" m120000)"
NIV="$(resultado "$SAIDA" tec_nivel)"
case "$E1" in ANTES|DEPOIS) ;; *) die "o Exportar obrigatórios (20261231100000) está em estado fora do esperado ('$E1'): veja o bloco A1 do Passo 0 acima (só 1 das 2 funções? outra frente mexeu?). Não desfaço no escuro. Avise." ;; esac
case "$E5" in ANTES|DEPOIS) ;; *) die "o Histórico quem moveu (20261231120000) está em estado fora do esperado ('$E5'): veja o bloco A3 do Passo 0 acima. Não desfaço no escuro. Avise." ;; esac
case "$NIV" in 0|1|2|3) ;; *) die "o core do tecido (_exportar_tecidos_core) está fora da cadeia a9b86fc2 -> 2790ed75 -> 44a6bb16 -> dd8baaa5 (nível '$NIV'): veja o bloco A2 do Passo 0 acima. Não desfaço no escuro. Avise." ;; esac

# LIFO: a mais nova sai primeiro (120000, 112000, 111000, 110000, 100000). Só roda o inverso de quem está DEPOIS (decidido pelo md5 vivo; a ordem entre os 3 do tecido é obrigatória: cada _down recusa o sucessor vivo).
PLANO=()
[ "$E5" = "DEPOIS" ] && PLANO+=("m120000:${M_HIST}_down")
[ "$NIV" -ge 3 ] && PLANO+=("m112000:${M_TAJU}_down")
[ "$NIV" -ge 2 ] && PLANO+=("m111000:${M_TPED}_down")
[ "$NIV" -ge 1 ] && PLANO+=("m110000:${M_TMES}_down")
[ "$E1" = "DEPOIS" ] && PLANO+=("m100000:${M_OBR}_down")
if [ "${#PLANO[@]}" -eq 0 ]; then
  echo "Nada a desfazer (estados: obrigatórios=$E1, tecido nível $NIV, histórico=$E5): o banco já está no ANTES."
  exit 0
fi
echo
echo "VAI DESFAZER (nesta ordem):"
for item in "${PLANO[@]}"; do echo "   - ${item#*:}.sql"; done
echo
echo "O QUE VOLTA E O QUE NÃO PRECISA VOLTAR:"
echo "   - Nenhum dado é apagado nem alterado: as 5 migrations só trocam texto de função e criam 2 funções. A volta só devolve os textos de antes (e apaga as 2 funções novas se estiverem DEPOIS)."
echo "   - Exportar de Tecido: o core volta ao texto de produção antes do lote (sem linhas por mês, sem coluna Tipo, sem Nº do pedido). Um site NOVO contra ele dá erro: por isso o SITE volta ANTES."
echo "   - Exportar de Produto: sem exportar_obrigatorios(), o 'Baixar com destaque em vermelho' do site novo dá erro visível e não baixa; o site velho nem tem essa opção."
echo "   - Histórico: volta a mostrar a etapa sem 'quem moveu' e com o 'Editou Modelo' duplicado do movimento (como era em produção)."
ok=""; read -r -p "Site já voltado? Digite SIM para desfazer o banco: " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
for item in "${PLANO[@]}"; do
  nome="${item#*:}"; chave="${item%%:*}"
  # o --volta não passa pelo preflight do git (a árvore pode ter andado): o inverso, prestes a rodar em PRODUÇÃO, é conferido aqui contra o md5 aprovado no pins.txt
  confere_file_pin "supabase/rollback/$nome.sql"
  aplica_sql "$ROLL/$nome.sql" "$nome" "$LOG"
  rm -f "$LOG_ULTIMO"
  echo "   $chave desfeita em ${DURACAO_ULTIMA} s"
done

echo
echo "== estado depois da volta =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-volta não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
for k in m100000 m110000 m111000 m112000 m120000; do
  [ "$(resultado "$SAIDA2" "$k")" = "ANTES" ] || die "$k não ficou ANTES ('$(resultado "$SAIDA2" "$k")'). Avise."
done
[ "$(resultado "$SAIDA2" tec_nivel)" = "0" ] || die "o core do tecido não voltou ao texto a9b86fc2 (nível $(resultado "$SAIDA2" tec_nivel)). Avise."
echo
echo "BANCO VOLTOU (as 5 em ANTES): o core do tecido está no texto de produção antes do lote (a9b86fc2), historico_modelo no 0962a09b e exportar_obrigatorios() não existe mais. Nenhum dado mudou."
echo "Para aplicar de novo: cd \"$KIT\" && ./ida.sh   (a ida decide por md5 o que aplicar)."
echo "⚠️ Nunca reaplique migrations ANTIGAS com a ida deste deploy no banco: 20261212100000 faz CREATE OR REPLACE do core do tecido SEM guarda de md5 (voltaria calada ao texto de 12/dez); 20261226110000 TEM guarda"
echo "   (só aceita c924f282/a9b86fc2) e RECUSA com o lote vivo; 20261121100000 refaz historico_modelo e tem guardas md5 de 3 outros _core que hoje divergem (recusaria antes) — e, como já valia no 60º, 20261108100000, 20261122100000, 20261125105000, 20261007100000, 20261018100000, 20261014100000, 20261005100000, 20261019300000,"
echo "   20260930180000, 20260903120000/130000/140000 e 20260908240000. Os inversos ANTIGOS 20261226110000_export_tecido_colunas_down (recusa: md5 a9b86fc2) e 20261121100000_f5_historico_audit_down (NÃO recusa: DROP sem md5) só rodam DEPOIS desta volta."
