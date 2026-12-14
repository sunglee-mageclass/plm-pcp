#!/usr/bin/env bash
# DEPLOY 61º (Exportar: obrigatórios em vermelho + tecido por mês/pedido; Histórico "quem moveu") — IDA DO BANCO (roda ANTES do site). Quem roda: o DONO. Qualquer hora (só catálogo), melhor fora de pico.
# Aplica, NESTA ORDEM, as 5 migrations (cada uma com BEGIN/COMMIT próprio e guarda md5 dentro dela; `psql -v ON_ERROR_STOP=1 -f`, FORA de transação de teste):
#   1) 20261231100000_exportar_obrigatorios        CRIA 2 funções (exportar_obrigatorios + o _core dela): a lista de colunas obrigatórias da Integração, para o Exportar pintar de vermelho o que está vazio.
#   2) 20261231110000_exportar_tecido_por_mes      troca o texto do core do tecido (a9b86fc2 -> 2790ed75): linhas por MÊS, coluna "Tipo".
#   3) 20261231111000_exportar_tecido_por_pedido   troca o texto do core do tecido (2790ed75 -> 44a6bb16): linhas por Nº DO PEDIDO.
#   4) 20261231112000_exportar_tecido_mes_ajustes  troca o texto do core do tecido (44a6bb16 -> dd8baaa5): "A receber" do mês = o que AINDA falta chegar; só meses com movimento.
#   5) 20261231120000_historico_quem_moveu         troca o texto de historico_modelo (0962a09b -> dc0828e8): mostra QUEM moveu o card em cada etapa e tira a duplicidade.
# Só CATÁLOGO: nenhuma tabela, coluna, gatilho ou policy; NENHUM dado muda; nenhuma trava de tabela, nada em auth/storage/realtime. lock_timeout 1500ms por migration: 55P03/40P01 = NADA mudou naquela migration:
# rode o script de novo (o que já está DEPOIS ele pula, DECIDINDO POR md5 VIVO — a guarda de cada migration do tecido recusa o texto do sucessor, então ela nunca é reaplicada por cima de outra).
# O que este script faz: Passo 0 (aborta em qualquer INESPERADO) -> exige backup conferido de menos de 6h (./backup.sh) -> pede SIM -> reconfere os md5 dos SQL -> aplica só o que está ANTES MEDINDO o
# tempo de cada uma -> depois de CADA migration confere o estado pelo Passo 0 -> no fim exige as 5 DEPOIS, as contagens de modelo_kanban_historico/audit_log/ocs_tecido sem DIMINUIR (as migrations não
# apagam nada) -> imprime os md5 vivos -> "BANCO PRONTO". Qualquer outro erro = PARE e avise (não tente de novo no escuro).
# Smoke de ESCRITA não existe aqui (nada de UPDATE de teste em produção): a prova de comportamento está no ensaio na cópia local e nos testes de integração; aqui só se confere o catálogo (md5, ACL) e os números.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init

# O Passo 0 de DEPOIS de uma migration (ou da ida inteira) falhou: separa FALHA DE LEITURA (rede/conexão: o certo é rodar ./ida.sh de novo, que é idempotente e retoma pelo md5) de INESPERADO (aí sim: parar e avisar).
# $1 = saída do passo0.sh, $2 = contexto ("depois de <migration>" / "depois da ida"). Nunca manda para a volta: cada migration é atômica e o site velho aguenta o banco novo.
falha_passo0() {
  mostra_falha_passo0 "$1"
  if grep -q "não consegui ler o estado do banco" <<<"$1"; then
    die "não consegui LER o banco $2 (a conexão caiu?). Isto NÃO é sinal de problema na migration: rode ./ida.sh de novo — ele é idempotente e retoma só o que falta, decidindo pelo md5 vivo. Log: $LOG"
  fi
  die "o Passo 0 $2 achou algo INESPERADO (linhas acima). PARE: NÃO aplique mais nada nem publique o site; avise o controlador. NÃO rode a volta sem falar com ele: cada migration é atômica e o site velho aguenta o banco novo. Log: $LOG"
}

echo "== estado ANTES da ida (Passo 0 inteiro, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|     migrations|RESUMO|  OK |  AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"; E3="$(resultado "$SAIDA" m111000)"; E4="$(resultado "$SAIDA" m112000)"; E5="$(resultado "$SAIDA" m120000)"
NIV0="$(resultado "$SAIDA" tec_nivel)"
KH0="$(resultado "$SAIDA" kanban_hist)"; AL0="$(resultado "$SAIDA" audit_log)"; OCS0="$(resultado "$SAIDA" ocs_tecido)"   # refeitos logo antes de aplicar (depois do SIM; ver abaixo)

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"
DUR_OBR="-"; DUR_TMES="-"; DUR_TPED="-"; DUR_TAJU="-"; DUR_HIST="-"

if [ "$E1" = "DEPOIS" ] && [ "$E2" = "DEPOIS" ] && [ "$E3" = "DEPOIS" ] && [ "$E4" = "DEPOIS" ] && [ "$E5" = "DEPOIS" ]; then
  echo
  echo "As 5 migrations JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente). Vou só reconferir o estado e imprimir os números."
else
  BK="$(backup_recente)"
  [ -n "$BK" ] || die "não achei backup CONFERIDO de menos de 6h, do MESMO modo ($(modo_atual)) e do MESMO alvo ($(alvo_para_marca)) desta ida, em $BKP_RAIZ (marcador OK-COMPLETO; backup de outro banco/modo não vale). Rode ./backup.sh e volte. Nada foi aplicado."
  echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: escolha sua" ))"
  echo
  echo "VAI APLICAR (em ordem; o que já está DEPOIS é pulado):"
  if [ "$E1" = "DEPOIS" ]; then echo "   1) $M_OBR   (já aplicada: pulo)"; else
    echo "   1) $M_OBR   [estado $E1] cria 2 funções novas (exportar_obrigatorios e o _core dela). Nada existente muda."; fi
  if [ "$E2" = "DEPOIS" ]; then echo "   2) $M_TMES   (já aplicada: pulo)"; else
    echo "   2) $M_TMES   [estado $E2] troca o texto do core do tecido (a9b86fc2 -> 2790ed75): linhas por mês e coluna Tipo."; fi
  if [ "$E3" = "DEPOIS" ]; then echo "   3) $M_TPED   (já aplicada: pulo)"; else
    echo "   3) $M_TPED   [estado $E3] troca o texto do core do tecido (2790ed75 -> 44a6bb16): linhas por nº do pedido."; fi
  if [ "$E4" = "DEPOIS" ]; then echo "   4) $M_TAJU   (já aplicada: pulo)"; else
    echo "   4) $M_TAJU   [estado $E4] troca o texto do core do tecido (44a6bb16 -> dd8baaa5): 'A receber' do mês e só meses com movimento."; fi
  if [ "$E5" = "DEPOIS" ]; then echo "   5) $M_HIST   (já aplicada: pulo)"; else
    echo "   5) $M_HIST   [estado $E5] troca o texto de historico_modelo (0962a09b -> dc0828e8): mostra quem moveu o card."; fi
  echo "   TRAVA: nenhuma de tabela (só catálogo); cada migration leva ~milissegundos. NENHUM dado muda."
  echo
  echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
  echo "PASSO 0 DE AGORA: $(resultado "$SAIDA" lojas) loja(s) | movimentos de kanban: $KH0 | registros de auditoria: $AL0 | OCs de tecido: $OCS0 | core do tecido no nível $NIV0 de 3."
  echo
  echo "Logo depois: ./portao-site.sh e PUBLIQUE O SITE sem demora. (Site VELHO + banco novo por alguns minutos é aceitável: no Exportar de Tecido o site velho mostra as linhas de mês SEM os totais e com o Mês/Ano do artigo/cor em branco, e o resto não muda. Site NOVO + banco VELHO NÃO pode: por isso o banco vem antes.)"
  ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | estado conferido e backup feito? Digite SIM para aplicar: " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
  # Confere DE NOVO, depois da espera do SIM, que os SQL (e o pins.txt) ainda são os aprovados: o arquivo pode ter mudado enquanto você lia a tela.
  pins_ok
  # Refaz os números de ANTES logo antes de aplicar (depois da sua espera do SIM): é com ELES que o fim da ida compara as contagens (alguém pode ter usado o sistema enquanto você lia a tela).
  PRE="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$PRE"; die "o Passo 0 de antes de aplicar não está limpo (veja acima): nada foi aplicado."; }
  KH0="$(resultado "$PRE" kanban_hist)"; AL0="$(resultado "$PRE" audit_log)"; OCS0="$(resultado "$PRE" ocs_tecido)"
  # o estado também pode ter mudado enquanto você esperava (outra rodada da ida): lê DE NOVO e só aplica o que ainda está ANTES
  E1="$(resultado "$PRE" m100000)"; E2="$(resultado "$PRE" m110000)"; E3="$(resultado "$PRE" m111000)"; E4="$(resultado "$PRE" m112000)"; E5="$(resultado "$PRE" m120000)"

  estado_de() { case "$1" in m100000) echo "$E1" ;; m110000) echo "$E2" ;; m111000) echo "$E3" ;; m112000) echo "$E4" ;; m120000) echo "$E5" ;; esac; }
  # a ORDEM é a da cadeia do core (110000 -> 111000 -> 112000); a 100000 e a 120000 são independentes dela
  for par in "m100000:$M_OBR" "m110000:$M_TMES" "m111000:$M_TPED" "m112000:$M_TAJU" "m120000:$M_HIST"; do
    chave="${par%%:*}"; mig="${par#*:}"
    if [ "$(estado_de "$chave")" = "DEPOIS" ]; then echo "   ($mig já está DEPOIS: pulo)"; continue; fi
    confere_file_pin "supabase/migrations/$mig.sql"
    aplica_sql "$MIG/$mig.sql" "$mig" "$LOG"
    case "$chave" in m100000) DUR_OBR="$DURACAO_ULTIMA" ;; m110000) DUR_TMES="$DURACAO_ULTIMA" ;; m111000) DUR_TPED="$DURACAO_ULTIMA" ;; m112000) DUR_TAJU="$DURACAO_ULTIMA" ;; m120000) DUR_HIST="$DURACAO_ULTIMA" ;; esac
    rm -f "$LOG_ULTIMO"
    # estado depois DESTA migration (só banco): a migration tem de estar DEPOIS
    R="$("$KIT/passo0.sh" --so-banco 2>&1)" || falha_passo0 "$R" "depois de $mig"
    [ "$(resultado "$R" "$chave")" = "DEPOIS" ] || die "depois de aplicar $mig o estado dela é '$(resultado "$R" "$chave")', não DEPOIS. PARE e avise. Log: $LOG"
    echo "   estado: $chave = DEPOIS"
  done
fi

echo
echo "== estado DEPOIS da ida (Passo 0 de novo: as 5 têm de estar DEPOIS) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || falha_passo0 "$SAIDA2" "depois da ida"
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
for k in base60:OK m100000:DEPOIS m110000:DEPOIS m111000:DEPOIS m112000:DEPOIS m120000:DEPOIS tec_nivel:3; do
  [ "$(resultado "$SAIDA2" "${k%%:*}")" = "${k#*:}" ] || die "${k%%:*} não ficou ${k#*:} ('$(resultado "$SAIDA2" "${k%%:*}")'). NÃO publique o site."
done
# a ida NÃO apaga dado (só catálogo): as contagens não podem DIMINUIR em relação às de antes de aplicar (AUMENTAR = alguém usou o sistema: só aviso; ver lib-kit.sh)
confere_contagem "modelo_kanban_historico" "$KH0" "$(resultado "$SAIDA2" kanban_hist)"
confere_contagem "audit_log" "$AL0" "$(resultado "$SAIDA2" audit_log)"
confere_contagem "ocs_tecido" "$OCS0" "$(resultado "$SAIDA2" ocs_tecido)"
echo
echo "== PÓS-IDA: os md5 vivos das funções do lote (têm de ser iguais ao esperado) =="
sed -n '/^== P\./,/^== FIM P/p' <<<"$SAIDA2" | sed '1d;$d'
echo "OK: as 5 migrations DEPOIS | core do tecido no nível 3 (dd8baaa5) | historico_modelo no dc0828e8 | exportar_obrigatorios() existe | modelo_kanban_historico $KH0 -> $(resultado "$SAIDA2" kanban_hist), audit_log $AL0 -> $(resultado "$SAIDA2" audit_log), ocs_tecido $OCS0 -> $(resultado "$SAIDA2" ocs_tecido) (nenhuma diminuiu)."
[ "$DUR_OBR$DUR_TMES$DUR_TPED$DUR_TAJU$DUR_HIST" = "-----" ] || echo "TEMPO desta ida: obrigatórios ${DUR_OBR} s | tecido por mês ${DUR_TMES} s | por pedido ${DUR_TPED} s | ajustes ${DUR_TAJU} s | histórico ${DUR_HIST} s   (log: $LOG)"

echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R) depois do site novo."
