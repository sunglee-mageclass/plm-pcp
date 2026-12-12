#!/usr/bin/env bash
# DEPLOY 60º (Lançamento configurável + Status/Lacrado/Molde) — IDA DO BANCO (roda ANTES do site). Quem roda: o DONO. HORÁRIO CALMO.
# Aplica, NESTA ORDEM, as 2 migrations (cada uma com BEGIN/COMMIT próprio e guarda md5 dentro dela; `psql -v ON_ERROR_STOP=1 -f`, FORA de transação de teste):
#   1) 20261230100000_lancamento_opcoes   tabela public.lancamento_opcoes (lista de Lançamento 1 a 5 por loja + nome editável), 3 RPCs novas e 2 auxiliares, _seed_tenant_defaults (loja nova nasce com 1 a 5)
#                                         e o rótulo "Lançamento" do Relatório. CREATE POLICY = o hook do Supabase prende ~23 tabelas de login/arquivos/tempo real até o COMMIT (a policy é o ÚLTIMO comando
#                                         da transação: janela de milissegundos) e a tabela nova referencia tenants. HORÁRIO CALMO. Não muda nenhum dado que já existe.
#   2) 20261230110000_status_lacrado_molde  2 colunas em modelos (lacrado boolean NOT NULL DEFAULT false, molde text) + troca o texto de 5 funções (salvar do card, 2 dashboards, exportar, relatório).
#                                         ALTER TABLE pega AccessExclusive em modelos por instantes (só catálogo, sem reescrever a tabela). Nada em auth/storage/realtime. Não muda nenhum dado.
# 55P03/40P01 (trava de tempo / deadlock) = NADA mudou naquela migration: rode o script de novo (o que já está DEPOIS ele pula) — e a reexecução também em horário calmo.
# O que este script faz: Passo 0 (aborta em qualquer INESPERADO) -> exige backup conferido de menos de 6h (./backup.sh) -> pede SIM -> reconfere os md5 dos SQL -> aplica só o que está
# ANTES (ou NEUTRA = depois da volta) MEDINDO o tempo de cada uma -> depois de CADA migration confere o estado pelo Passo 0 -> no fim exige as 2 DEPOIS, TODA loja com opção de Lançamento (na 1ª ida,
# com a lista 1 a 5 COMPLETA; numa ida refeita depois de uma volta, pelo menos 1 opção: a loja pode ter removido uma que não usava), 0 cards lacrados (ou o mesmo número de antes, se as colunas já
# existiam) e nenhum status mudado -> imprime os md5 vivos e a lista por loja -> "BANCO PRONTO".
# Qualquer outro erro = PARE e avise (não tente de novo no escuro). Smoke de ESCRITA não existe aqui (nada de UPDATE de teste em produção): a prova de comportamento está no ensaio na cópia
# local; aqui só se confere o catálogo (md5, ACL, colunas, policy) e os números.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init

echo "== estado ANTES da ida (Passo 0 inteiro, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|     migrations|RESUMO|  OK |  AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"; TAB0="$(resultado "$SAIDA" tabela_lancamento)"   # TAB0 = a tabela lancamento_opcoes JÁ existia antes desta ida? (t/f)
SEM15_0="$(resultado "$SAIDA" lojas_sem_1a5)"; OPC0="$(resultado "$SAIDA" opcoes)"   # as listas de Lançamento de ANTES (refeitos logo antes de aplicar, depois do SIM; ver abaixo)
LAC0="$(resultado "$SAIDA" lacrados)"; MOL0="$(resultado "$SAIDA" moldes)"; APR0="$(resultado "$SAIDA" aprovados)"; LOJAS0="$(resultado "$SAIDA" lojas)"; INV0="$(resultado "$SAIDA" invalidos)"

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"
DUR_LANC="-"; DUR_SLM="-"

if [ "$E1" = "DEPOIS" ] && [ "$E2" = "DEPOIS" ]; then
  echo
  echo "As 2 migrations JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente). Vou só reconferir o estado e imprimir os números."
else
  BK="$(backup_recente)"
  [ -n "$BK" ] || die "não achei backup CONFERIDO de menos de 6h, do MESMO modo ($(modo_atual)) e do MESMO alvo ($(alvo_para_marca)) desta ida, em $BKP_RAIZ (marcador OK-COMPLETO; backup de outro banco/modo não vale). Rode ./backup.sh e volte. Nada foi aplicado."
  echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: escolha sua" ))"
  echo
  echo "VAI APLICAR (em ordem):"
  if [ "$E1" = "DEPOIS" ]; then echo "   1) $M_LANC   (já aplicada: pulo)"; else
    echo "   1) $M_LANC   [estado $E1] cria a tabela da lista de Lançamento (1 a 5 em cada uma das $LOJAS0 lojas), 3 funções novas e troca o texto de 2 funções."
    echo "      TRAVA: cria 1 policy no fim da transação: por alguns instantes o login, os uploads e o tempo real podem esperar (HORÁRIO CALMO). Não muda nenhum dado que já existe."
  fi
  if [ "$E2" = "DEPOIS" ]; then echo "   2) $M_SLM   (já aplicada: pulo)"; else
    echo "   2) $M_SLM   [estado $E2] acrescenta as colunas Lacrado e Molde em modelos (nenhum card muda) e troca o texto de 5 funções."
    echo "      TRAVA: a tabela modelos fica parada (leitura e escrita) por instantes (milissegundos; se houver fila, até ~1,5 s)."
  fi
  echo
  echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
  echo "PASSO 0 DE AGORA: lojas $LOJAS0 | valores de Lançamento inválidos em uso: $INV0 (tem de ser 0) | cards em 'aprovado': $APR0 | lacrados: $LAC0 | com molde: $MOL0."
  echo
  echo "Logo depois: ./portao-site.sh e PUBLIQUE O SITE sem demora. (Site VELHO + banco novo por um tempo é inofensivo: as telas novas só aparecem com o site novo. Site NOVO + banco VELHO quebra: por isso o banco vem antes.)"
  ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | estado conferido, backup feito e horário calmo? Digite SIM para aplicar: " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
  # Confere DE NOVO, depois da espera do SIM, que os SQL (e o pins.txt) ainda são os aprovados: o arquivo pode ter mudado enquanto você lia a tela.
  pins_ok
  # Refaz os números de ANTES logo antes de aplicar (depois da sua espera do SIM): é com ELES que o fim da ida compara as listas de Lançamento (uma loja pode ter mexido na lista enquanto você lia a tela).
  PRE="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$PRE"; die "o Passo 0 de antes de aplicar não está limpo (veja acima): nada foi aplicado."; }
  SEM15_0="$(resultado "$PRE" lojas_sem_1a5)"; OPC0="$(resultado "$PRE" opcoes)"

  estado_de() { case "$1" in m100000) echo "$E1" ;; m110000) echo "$E2" ;; esac; }
  for par in "m100000:$M_LANC" "m110000:$M_SLM"; do
    chave="${par%%:*}"; mig="${par#*:}"
    if [ "$(estado_de "$chave")" = "DEPOIS" ]; then continue; fi
    confere_file_pin "supabase/migrations/$mig.sql"
    aplica_sql "$MIG/$mig.sql" "$mig" "$LOG"
    [ "$chave" = "m100000" ] && DUR_LANC="$DURACAO_ULTIMA" || DUR_SLM="$DURACAO_ULTIMA"
    NOTICES="$(notices_de "$LOG_ULTIMO" 'lancamento_opcoes|slm')"
    rm -f "$LOG_ULTIMO"
    [ -z "$NOTICES" ] || printf '%s\n' "$NOTICES" | sed 's/^/   /'
    # estado depois DESTA migration (só banco): a migration tem de estar DEPOIS
    R="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$R"; die "o Passo 0 depois de $mig não está limpo. PARE: NÃO aplique mais nada nem publique o site; avise (a volta: cd \"$KIT\" && ./volta.sh). Log: $LOG"; }
    [ "$(resultado "$R" "$chave")" = "DEPOIS" ] || die "depois de aplicar $mig o estado dela é '$(resultado "$R" "$chave")', não DEPOIS. PARE e avise. Log: $LOG"
    echo "   estado: $chave = DEPOIS"
  done
fi

echo
echo "== estado DEPOIS da ida (Passo 0 de novo: as 2 têm de estar DEPOIS) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-ida não está limpo. NÃO publique o site; avise (a volta: cd \"$KIT\" && ./volta.sh)."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
for k in base59:OK m100000:DEPOIS m110000:DEPOIS; do
  [ "$(resultado "$SAIDA2" "${k%%:*}")" = "${k#*:}" ] || die "${k%%:*} não ficou ${k#*:} ('$(resultado "$SAIDA2" "${k%%:*}")'). NÃO publique o site."
done
LOJAS1="$(resultado "$SAIDA2" lojas)"; OPC1="$(resultado "$SAIDA2" opcoes)"; SEM15_1="$(resultado "$SAIDA2" lojas_sem_1a5)"; SEMOPC1="$(resultado "$SAIDA2" lojas_sem_opcao)"
# Listas de Lançamento por loja (regra e mensagens em lib-kit.sh): SEMPRE nenhuma loja sem opção; 1ª ida de verdade (ANTES e sem a tabela) = lista 1 a 5 COMPLETA em todas; ida refeita = o número de
# lojas sem a lista completa não pode AUMENTAR em relação ao de antes de aplicar (igual = só aviso: a loja removeu uma opção que não usava) e o total de opções não pode diminuir.
confere_listas_lancamento "$E1" "$TAB0" "$SEM15_0" "$OPC0" "$SEM15_1" "$SEMOPC1" "$OPC1" "$LOJAS1"
# a ida NÃO muda dado nenhum: o status 'aprovado' e os Lacrados/Moldes têm de ser os de antes (0 se as colunas ainda não existiam)
[ "$(resultado "$SAIDA2" aprovados)" = "$APR0" ] || die "o número de cards em 'aprovado' mudou durante a ida ($APR0 -> $(resultado "$SAIDA2" aprovados)): avise."
if [ "$E2" = "ANTES" ]; then LAC_ESP=0; MOL_ESP=0; else LAC_ESP="$LAC0"; MOL_ESP="$MOL0"; fi
[ "$(resultado "$SAIDA2" lacrados)" = "$LAC_ESP" ] || die "cards lacrados = $(resultado "$SAIDA2" lacrados), esperado $LAC_ESP: avise."
[ "$(resultado "$SAIDA2" moldes)" = "$MOL_ESP" ] || die "cards com molde = $(resultado "$SAIDA2" moldes), esperado $MOL_ESP: avise."
echo
echo "== PÓS-IDA: a lista de Lançamento por loja e os md5 vivos (têm de ser iguais ao esperado) =="
sed -n '/^== P\./,/^== FIM P/p' <<<"$SAIDA2" | sed '1d;$d'
if [ "$E1" = "ANTES" ] && [ "$TAB0" = "f" ]; then LISTA_OK="$LOJAS1 loja(s) com a lista 1 a 5 ($OPC1 opções) | 0 loja sem lista"
else LISTA_OK="$LOJAS1 loja(s) com opção de Lançamento ($OPC1 opções no total; $SEM15_1 sem a lista 1 a 5 completa) | 0 loja sem nenhuma opção"; fi
echo "OK: as 2 migrations DEPOIS | $LISTA_OK | cards lacrados = $(resultado "$SAIDA2" lacrados) | cards com molde = $(resultado "$SAIDA2" moldes) | cards em 'aprovado' = $(resultado "$SAIDA2" aprovados) (inalterado)."
[ "$DUR_LANC" = "-" ] && [ "$DUR_SLM" = "-" ] || echo "TEMPO desta ida: Lançamento ${DUR_LANC} s | Status/Lacrado/Molde ${DUR_SLM} s   (log: $LOG)"

echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R) depois do site novo."
