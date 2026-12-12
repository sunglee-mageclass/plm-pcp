#!/usr/bin/env bash
# DEPLOY 60º (Lançamento configurável + Status/Lacrado/Molde) — VOLTA DO BANCO (LIFO). 1º o SITE (Version ID do 59º no painel Cloudflare), depois o banco. SÓ SE PRECISAR. Quem roda: o DONO.
# Desfaz as 2 migrations deste kit, na ordem INVERSA da ida (cada inverso tem guarda md5 e é rápido: só catálogo, qualquer hora, sem trava de tabela):
#   1) 20261230110000_status_lacrado_molde_down  devolve o texto de ANTES das 5 funções (salvar do card, 2 dashboards, exportar, relatório). As COLUNAS lacrado/molde e os VALORES gravados FICAM.
#   2) 20261230100000_lancamento_opcoes_down     devolve o seed de lojas ao texto de antes, deixa as 3 RPCs NEUTRAS (recusam / devolvem vazio) e o rótulo do Relatório volta a "Semana".
#                                                A TABELA lancamento_opcoes e os nomes que as lojas configuraram FICAM.
# Os dois deixam o banco no estado NEUTRA (as funções no texto de antes; a tabela e as colunas existem). O ./volta-drop.sh (SEPARADO, opcional, horário calmo) apaga o que sobra.
#
# ⚠️ O SITE precisa ter voltado ANTES: site novo + banco neutro = TODO Salvar do Sheet do Planejamento recusa ("header_campo_invalido: lacrado,molde": a lista fechada do cabeçalho voltou ao
# texto de antes) e a tela de Atributos avisa "lista bloqueada" ao salvar Lançamento. Site velho + banco novo é inofensivo.
#
# ⚠️ LIFO COM OS INVERSOS ANTIGOS: com a ida viva, RECUSAM (guarda md5; P0001, nada muda) 20261221120000_fechamento_travas_down, 20261103120000_mod_kanban_colecao_down,
# 20261226100000_exportar_lancamento_down e 20261219120000_relatorio_export_colaboradores_down (as 5 funções da Status/Lacrado/Molde), 20261007100000_integracao_1_tabelas_down e a
# volta de emergência da Integração (o seed de lojas da Lançamento) e o _down_drop da S3a (20261101100000: o DROP do helper recusa enquanto as RPCs da Lançamento o citam).
# O _down_drop da Modularidade (20261103100000) NÃO recusa por causa desta frente, mas segue a mesma ordem (a frente mais nova sai primeiro). Esta volta vem ANTES de todos eles.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in "") ;; *) die "uso: ./volta.sh" ;; esac
db_init

echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > Workers > sistrama > Deployments > Version ID do 59º: $VERSAO_59)."
echo "         ou pelo terminal (rode de uma pasta que EXISTE; NÃO use a cópia de build ~/deploy-build/lancamento-60, que o Passo 10 do roteiro apaga):"
echo "           cd \"$ROOT\" && npx wrangler rollback $VERSAO_59 --name sistrama"
echo "         Site NOVO + banco neutro = todo Salvar do Sheet recusa: o site volta ANTES."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"
APR="$(resultado "$SAIDA" aprovados)"; LAC="$(resultado "$SAIDA" lacrados)"; MOL="$(resultado "$SAIDA" moldes)"; OPC="$(resultado "$SAIDA" opcoes)"; NOMEDIF="$(resultado "$SAIDA" opcoes_nome_diferente)"; FORA="$(resultado "$SAIDA" fora_de_1a5)"
case "$E1" in ANTES|DEPOIS|NEUTRA) ;; *) die "a Lançamento (20261230100000) está em estado fora do esperado ('$E1'): veja o bloco A1 do Passo 0 acima (outra frente mexeu nas funções?). Não desfaço no escuro. Avise." ;; esac
case "$E2" in ANTES|DEPOIS|NEUTRA) ;; *) die "a Status/Lacrado/Molde (20261230110000) está em estado fora do esperado ('$E2'): veja o bloco A2 do Passo 0 acima. Não desfaço no escuro. Avise." ;; esac

# LIFO: a Status/Lacrado/Molde (a mais nova) sai primeiro. Só roda o inverso de quem está DEPOIS (o _down da Lançamento NÃO é idempotente no ANTES puro: recusa "a ida nao esta aplicada"; NEUTRA = nada a fazer).
PLANO=()
[ "$E2" = "DEPOIS" ] && PLANO+=("m110000:${M_SLM}_down")
[ "$E1" = "DEPOIS" ] && PLANO+=("m100000:${M_LANC}_down")
if [ "${#PLANO[@]}" -eq 0 ]; then
  echo "Nada a desfazer (estados: Lançamento=$E1, Status/Lacrado/Molde=$E2)."
  [ "$E1" = "NEUTRA" ] || [ "$E2" = "NEUTRA" ] && echo "O banco já está NEUTRO (funções no texto de antes; a tabela e as colunas ficam). Para apagar o que sobra: cd \"$KIT\" && ./volta-drop.sh (horário calmo)."
  exit 0
fi
echo
echo "VAI DESFAZER (nesta ordem):"
for item in "${PLANO[@]}"; do echo "   - ${item#*:}.sql"; done
echo
echo "O QUE NÃO VOLTA SOZINHO (leia antes de dizer SIM):"
echo "   - Status 'aprovado': hoje $APR card(s) estão em 'aprovado'. A volta NÃO mexe em nenhum card. No site VELHO eles aparecem SEM status e o 'Enviar Ordem de Criação' deles fica BLOQUEADO"
echo "     até alguém passar o card para 'Planejado' (pelo Sheet ou pela edição em massa). Um filtro salvo 'Status = Aprovado' continua filtrando a lista sem a opção visível: limpe o filtro Status salvo."
echo "   - Lacrado e Molde: $LAC card(s) lacrado(s) e $MOL com molde preenchido FICAM gravados (as colunas ficam; ninguém as vê no site velho)."
echo "   - Lançamento: a tabela com $OPC opção(ões) FICA ($NOMEDIF com nome diferente do número, ou seja, renomeadas pelas lojas); o site velho volta a mostrar 1 a 5 e os cards continuam com o número."
if [ "${FORA:-0}" != "0" ]; then
  echo "   - Lançamento ACIMA de 5: hoje há ${FORA} ocorrência(s) de Lançamento com número MAIOR que 5 (opção que uma loja criou: 6, 7...). O site VELHO só conhece 1 a 5: esses cards aparecem SEM Lançamento,"
  echo "     e um filtro salvo 'Lançamento nº = 6' filtra sem a opção visível (limpe os filtros salvos de 'Lançamento nº'). Nada se perde: o número continua gravado no card e volta a aparecer no site novo."
else
  echo "   - Lançamento ACIMA de 5: hoje nenhuma ocorrência (nenhuma loja criou a opção 6 ou maior). Se houvesse, o site VELHO (que só conhece 1 a 5) mostraria esses cards SEM Lançamento."
fi
ok=""; read -r -p "Site já voltado? Digite SIM para desfazer o banco: " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
for item in "${PLANO[@]}"; do
  nome="${item#*:}"
  # o --volta não passa pelo preflight do git (a árvore pode ter andado): o inverso, prestes a rodar em PRODUÇÃO, é conferido aqui contra o md5 aprovado no pins.txt
  confere_file_pin "supabase/rollback/$nome.sql"
  aplica_sql "$ROLL/$nome.sql" "$nome" "$LOG"
  rm -f "$LOG_ULTIMO"
done

echo
echo "== estado depois da volta =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-volta não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
R1="$(resultado "$SAIDA2" m100000)"; R2="$(resultado "$SAIDA2" m110000)"
[ "$R2" = "NEUTRA" ] || [ "$R2" = "ANTES" ] || die "a Status/Lacrado/Molde não ficou NEUTRA (estado '$R2'). Avise."
[ "$R1" = "NEUTRA" ] || [ "$R1" = "ANTES" ] || die "a Lançamento não ficou NEUTRA (estado '$R1'). Avise."
echo
echo "BANCO VOLTOU (estado NEUTRA/NEUTRA): as 5 funções da Status/Lacrado/Molde e o seed de lojas estão no texto de antes; as 3 RPCs da Lançamento recusam/devolvem vazio; o rótulo do Relatório voltou a \"Semana\"."
echo "O que FICA de propósito: a tabela public.lancamento_opcoes (com os nomes das lojas), as colunas modelos.lacrado e modelos.molde e os valores gravados."
echo "Para apagar o que sobra (opcional, só depois, HORÁRIO CALMO):  cd \"$KIT\" && ./volta-drop.sh"
echo "Para aplicar de novo: cd \"$KIT\" && ./ida.sh   (o estado NEUTRA conta como 'a ida restaura')."
echo "⚠️ Nunca reaplique migrations ANTIGAS com a ida deste deploy no banco (elas redefinem as mesmas funções SEM guarda e desfariam esta entrega calados): 20261108100000, 20261122100000, 20261125105000, 20261007100000"
echo "   (desta entrega) e 20261018100000, 20261014100000, 20261005100000, 20261019300000, 20260930180000, 20260903120000/130000/140000 e 20260908240000 (do 59º, que continua valendo)."
