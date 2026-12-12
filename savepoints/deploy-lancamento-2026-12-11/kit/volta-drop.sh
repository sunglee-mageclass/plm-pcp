#!/usr/bin/env bash
# DEPLOY 60º (Lançamento configurável + Status/Lacrado/Molde) — _DOWN_DROP das 2 migrations, em LIFO (a Status/Lacrado/Molde primeiro): APAGA o que o ./volta.sh deixou de propósito.
# SEPARADO e OPCIONAL: só depois do ./volta.sh (que deixa o banco NEUTRO), com o SITE já voltado. Quem roda: o DONO.
#   1) 20261230110000_status_lacrado_molde_down_drop  DROP COLUMN lacrado, molde em modelos. AccessExclusive em modelos por instantes. Se ALGUM card tem Lacrado = Sim ou Molde preenchido, os valores se
#                                                     PERDEM: este script só aplica com você digitando a frase de confirmação (ele passa a confirmação app.confirmo_apagar_lacrado_molde ao SQL).
#                                                     Sem dado a perder, apaga direto. Sem a frase, esta etapa É PULADA (as colunas ficam).
#   2) 20261230100000_lancamento_opcoes_down_drop     DROP das 3 RPCs e das 2 auxiliares (só catálogo). A TABELA public.lancamento_opcoes (os nomes que as lojas configuraram; NÃO se reconstroi) só cai
#                                                     se você digitar a frase de confirmação (app.confirmo_apagar_lancamento_opcoes): o DROP TABLE toma AccessExclusive nela e, por causa da FK, em tenants
#                                                     (toda checagem de RLS lê tenants: fila de até 1,5 s) e, como nos outros DROP de tabela do projeto, pode prender TAMBÉM o login, os envios de arquivo e o
#                                                     tempo real até o COMMIT (hook do Supabase). Sem a frase, as funções saem e a tabela FICA.
# ⚠️ HORÁRIO CALMO. Cada arquivo é uma transação curtíssima com lock_timeout 1500ms: 55P03/40P01 = nada mudou naquela etapa, rode de novo.
# ⚠️ BACKUP (FALHA FECHADA): confirmar a perda de dado (qualquer das 2 frases) EXIGE um backup que PROVE ter esses dados: conferido (OK-COMPLETO, < 6 h, mesmo modo/alvo), com o estado.txt que o
#    ./backup.sh grava dizendo que as colunas (m110000 = DEPOIS/NEUTRA) ou a tabela (tabela_lancamento = t) JÁ existiam quando ele foi feito, e mais novo que a última ida deste kit (se houver ida-*.log).
#    O backup do Passo 2 é de ANTES da ida (estado.txt = ANTES) e NÃO tem os valores de Lacrado/Molde nem os nomes que as lojas deram aos Lançamentos; backup sem estado.txt (de outra versão do kit) também
#    NÃO vale. Rode ./backup.sh antes (funciona no estado NEUTRA); sem prova o script PARA, antes de apagar qualquer coisa.
# ⚠️ ORDEM: se você NÃO apagar as colunas lacrado/molde, o script NÃO oferece apagar a tabela (sem a tabela a ida não poderia ser refeita: a Status/Lacrado/Molde exige a tabela da Lançamento).
# Aplicado com `psql -v ON_ERROR_STOP=1 -f` (nunca -1: os arquivos já têm BEGIN/COMMIT). O arquivo é conferido contra o pins.txt ANTES; a confirmação vira uma linha `SET LOCAL ... = 'sim'` logo
# depois do BEGIN num arquivo temporário (é o que o cabeçalho de cada _down_drop manda; funciona também atrás do pooler).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco: não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"
LAC="$(resultado "$SAIDA" lacrados)"; MOL="$(resultado "$SAIDA" moldes)"; OPC="$(resultado "$SAIDA" opcoes)"; TAB="$(resultado "$SAIDA" tabela_lancamento)"; NOMEDIF="$(resultado "$SAIDA" opcoes_nome_diferente)"

[ "$E2" != "DEPOIS" ] || die "a Status/Lacrado/Molde ainda está no texto da IDA (estado DEPOIS): rode antes (cd \"$KIT\" && ./volta.sh) para deixá-la NEUTRA; o _down_drop recusa função que não esteja no texto de antes."
[ "$E1" != "DEPOIS" ] || die "a Lançamento ainda está no texto da IDA (estado DEPOIS): rode antes (cd \"$KIT\" && ./volta.sh) para deixá-la NEUTRA; o _down_drop recusa função que não seja a neutra."
case "$E1" in ANTES|NEUTRA) ;; *) die "a Lançamento está em estado fora do esperado ('$E1'): veja o bloco A1 do Passo 0 acima. Não desfaço no escuro. Avise." ;; esac
case "$E2" in ANTES|NEUTRA) ;; *) die "a Status/Lacrado/Molde está em estado fora do esperado ('$E2'): veja o bloco A2 do Passo 0 acima. Não desfaço no escuro. Avise." ;; esac

FAZ_SLM=0; FAZ_LANC=0; PULOU_SLM=0
[ "$E2" = "NEUTRA" ] && FAZ_SLM=1
{ [ "$E1" = "NEUTRA" ] || [ "$TAB" = "t" ]; } && FAZ_LANC=1
if [ "$FAZ_SLM" = 0 ] && [ "$FAZ_LANC" = 0 ]; then
  echo "Nada a apagar: as colunas lacrado/molde e a tabela/as funções da Lançamento já não existem (estado ANTES nas duas)."
  exit 0
fi

pergunta_frase() { local r=""; read -r -p "$1" r || r=""; [ "$r" = "$2" ]; }
# Backup que PROVA ter o dado que vai ser apagado (FALHA FECHADA: na dúvida, recusa). Precisa de TODOS estes fatos, lidos do próprio backup (o estado.txt é gravado pelo ./backup.sh na hora do backup):
#   - marcador OK-COMPLETO (com dump) conferido, de menos de 6 h, do mesmo modo e do mesmo alvo (é o que o backup_recente do kit já exige);
#   - estado.txt presente, e nele a coisa JÁ EXISTIA quando o backup foi feito: colunas lacrado/molde (m110000 = DEPOIS ou NEUTRA) ou a tabela lancamento_opcoes (tabela_lancamento = t) —
#     um backup de ANTES da ida diz ANTES/ANTES e não vale; um backup sem estado.txt (feito por outra versão do kit) não vale;
#   - o backup é mais NOVO que a última ida deste kit (ida-*.log), quando existe alguma.
# $1 = slm | lanc. Imprime a pasta do backup que prova, ou NADA.
estado_do_backup() { awk -v k="$2" '$1 == k { print $2; exit }' "$1/estado.txt" 2>/dev/null || true; }
backup_prova_dado() {
  local b ult_ida est
  b="$(backup_recente)" || true
  { [ -n "$b" ] && [ -f "$b/OK-COMPLETO" ] && [ -f "$b/estado.txt" ]; } || return 0
  case "$1" in
    slm)  est="$(estado_do_backup "$b" m110000)"; case "$est" in DEPOIS|NEUTRA) ;; *) return 0 ;; esac ;;
    lanc) est="$(estado_do_backup "$b" tabela_lancamento)"; [ "$est" = "t" ] || return 0 ;;
    *) return 0 ;;
  esac
  ult_ida="$(ls -t "$BKP_RAIZ"/ida-*.log 2>/dev/null | head -1 || true)"
  if [ -n "$ult_ida" ] && [ ! "$b/OK-COMPLETO" -nt "$ult_ida" ]; then return 0; fi
  printf '%s' "$b"
}
exige_backup_que_prova() {
  local b; b="$(backup_prova_dado "$1")"
  [ -n "$b" ] || die "você confirmou APAGAR dado, mas não achei um backup que PROVE ter esse dado: precisa ser conferido (OK-COMPLETO), de menos de 6 horas, feito DEPOIS da ida (as colunas Lacrado/Molde ou a tabela de Lançamento já existindo, o que o ./backup.sh registra no estado.txt dele) e mais novo que a última ida. O backup do Passo 2 é de ANTES da ida e NÃO serve. Rode agora:  cd \"$KIT\" && ./backup.sh   (funciona no estado NEUTRA) e depois ./volta-drop.sh de novo. NADA foi apagado."
  echo "      backup que prova ter estes dados: $b"
}

echo
echo "VAI RODAR (nesta ordem; LIFO):"
CONFIRMA_SLM=0; CONFIRMA_LANC=0
if [ "$FAZ_SLM" = 1 ]; then
  echo "   1) ${M_SLM}_down_drop.sql  — apaga as colunas modelos.lacrado e modelos.molde (AccessExclusive em modelos por instantes)."
  if [ "$LAC" != "0" ] || [ "$MOL" != "0" ]; then
    echo "      ⚠️ Existem $LAC card(s) com Lacrado = Sim e $MOL card(s) com Molde preenchido: apagar as colunas PERDE esses valores (não há como reconstruir)."
    echo "      (Confirmar a perda exige um backup que PROVE ter estes dados — feito DEPOIS da ida: ./backup.sh funciona no estado NEUTRA.)"
    if pergunta_frase "      Para apagar as colunas e PERDER esses valores, digite exatamente APAGAR LACRADO E MOLDE (qualquer outra coisa = esta etapa é PULADA e as colunas ficam): " "APAGAR LACRADO E MOLDE"; then
      CONFIRMA_SLM=1; exige_backup_que_prova slm
    else
      FAZ_SLM=0; PULOU_SLM=1; echo "      -> etapa PULADA: as colunas lacrado/molde ficam com os valores."
    fi
  else
    echo "      (nenhum card tem Lacrado = Sim nem Molde preenchido: nada a perder; apaga direto.)"
  fi
fi
if [ "$FAZ_LANC" = 1 ]; then
  if [ "$E1" = "NEUTRA" ]; then echo "   2) ${M_LANC}_down_drop.sql — apaga as 3 RPCs e as 2 auxiliares (só catálogo)."; else echo "   2) ${M_LANC}_down_drop.sql — as funções já saíram; só a tabela sobrou."; fi
  echo "      A TABELA public.lancamento_opcoes tem $OPC opção(ões) ($NOMEDIF renomeada(s) pelas lojas): por padrão ela FICA."
  if [ "$PULOU_SLM" = 1 ]; then
    # as colunas lacrado/molde ficaram: sem a tabela da Lançamento a Status/Lacrado/Molde não poderia ser aplicada de novo (a ordem fica INESPERADA no Passo 0 e a ida não a restaura sozinha)
    echo "      -> a tabela FICA (não ofereço apagar): você manteve as colunas lacrado/molde, e sem a tabela a ida NÃO poderia ser refeita (a Status/Lacrado/Molde exige a tabela da Lançamento). Apague as colunas antes, se quiser apagar a tabela."
    [ "$E1" = "NEUTRA" ] || { FAZ_LANC=0; echo "      (as funções já tinham saído: nada mais a fazer na Lançamento.)"; }
  elif pergunta_frase "      Para APAGAR a tabela e PERDER os nomes configurados pelas lojas, digite exatamente APAGAR TABELA DE LANCAMENTOS (qualquer outra coisa = a tabela fica; exige backup que prove ter os dados, feito DEPOIS da ida: ./backup.sh): " "APAGAR TABELA DE LANCAMENTOS"; then
    CONFIRMA_LANC=1; exige_backup_que_prova lanc
  else
    echo "      -> a tabela FICA."
    [ "$E1" = "NEUTRA" ] || { FAZ_LANC=0; echo "      (as funções já tinham saído: nada mais a fazer na Lançamento.)"; }
  fi
fi
if [ "$FAZ_SLM" = 0 ] && [ "$FAZ_LANC" = 0 ]; then echo "Nada a rodar depois das suas respostas."; exit 0; fi
echo
ok=""; read -r -p "Site já voltado e é HORÁRIO CALMO? Digite SIM: " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-drop-$(date +%Y%m%d-%H%M%S).log"
if [ "$FAZ_SLM" = 1 ]; then
  REL="supabase/rollback/${M_SLM}_down_drop.sql"
  confere_file_pin "$REL"   # depois da espera do SIM (o arquivo pode ter mudado enquanto você lia)
  if [ "$CONFIRMA_SLM" = 1 ]; then aplica_sql_com_guc "$ROLL/${M_SLM}_down_drop.sql" "${M_SLM}_down_drop" "$LOG" "app.confirmo_apagar_lacrado_molde"
  else aplica_sql "$ROLL/${M_SLM}_down_drop.sql" "${M_SLM}_down_drop" "$LOG"; fi
  rm -f "$LOG_ULTIMO" 2>/dev/null || true
fi
if [ "$FAZ_LANC" = 1 ]; then
  REL="supabase/rollback/${M_LANC}_down_drop.sql"
  confere_file_pin "$REL"
  if [ "$CONFIRMA_LANC" = 1 ]; then aplica_sql_com_guc "$ROLL/${M_LANC}_down_drop.sql" "${M_LANC}_down_drop" "$LOG" "app.confirmo_apagar_lancamento_opcoes"
  else aplica_sql "$ROLL/${M_LANC}_down_drop.sql" "${M_LANC}_down_drop" "$LOG"; fi
  rm -f "$LOG_ULTIMO" 2>/dev/null || true
fi

echo
echo "== estado depois do _down_drop =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-drop não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
R1="$(resultado "$SAIDA2" m100000)"; R2="$(resultado "$SAIDA2" m110000)"; RT="$(resultado "$SAIDA2" tabela_lancamento)"
if [ "$FAZ_SLM" = 1 ]; then
  [ "$R2" = "ANTES" ] || die "a Status/Lacrado/Molde NÃO voltou ao estado ANTES (estado '$R2'): 55P03 nas tentativas? Rode de novo em horário mais calmo. Log: $LOG"
fi
if [ "$FAZ_LANC" = 1 ]; then
  [ "$R1" = "ANTES" ] || die "a Lançamento NÃO voltou ao estado ANTES (estado '$R1'): rode de novo em horário mais calmo. Log: $LOG"
  if [ "$CONFIRMA_LANC" = 1 ]; then [ "$RT" = "f" ] || die "a tabela lancamento_opcoes NÃO foi apagada (tabela_lancamento=$RT). Avise. Log: $LOG"; fi
fi
echo
[ "$PULOU_SLM" = 0 ] || echo "As colunas lacrado/molde FICARAM (você não confirmou a perda dos valores): rode ./volta-drop.sh de novo se mudar de ideia."
echo "FEITO: $( [ "$FAZ_SLM" = 1 ] && echo "as colunas lacrado/molde saíram; " )$( [ "$FAZ_LANC" = 1 ] && echo "as RPCs da Lançamento saíram; " )$( [ "$CONFIRMA_LANC" = 1 ] && echo "a tabela lancamento_opcoes foi APAGADA." || echo "a tabela lancamento_opcoes FICA." )"
