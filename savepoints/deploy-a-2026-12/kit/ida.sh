#!/usr/bin/env bash
# DEPLOY A — IDA DO BANCO (roda ANTES do site; banco INTEIRO antes do site). Quem roda: o DONO (ou o Claude, com a liberação EXPLÍCITA dele PARA ESTE deploy, na hora/dia que ele marcar).
# ORDEM ÚNICA (a canônica; a do plano antigo "… SITE → correção → 180000" está SUPERADA):
#   E1 130000 → 140000 → 150000 → 160000 → 170000 → [175000 + 176000, SEMPRE juntas] → AUTOR (_e1_autor_preencher_rodar) → CORREÇÃO ÚNICA (lista aprovada pelo dono, gerada DEPOIS do autor)
#   → 180000 (trava) → Entrada 250000 → 260000 → pai por cor 300000 → 310000 → 320000 → 330000 → 340000 → 350000.   (depois: ./portao-site.sh e o SITE, por ÚLTIMO)
# UM PASSO POR VEZ: cada passo mostra o que faz e a trava que pega, pede SIM e é cronometrado; depois de cada migration o Passo 0 (só banco) confere que ELA ficou DEPOIS, que a ordem é um prefixo,
# que nenhuma função saiu da cadeia dos cabeçalhos e que as dependências intocadas seguem iguais. 55P03/40P01 = NADA mudou naquele arquivo: o kit repete o MESMO arquivo (até 3 tentativas).
# É RETOMÁVEL: rode ./ida.sh de novo e ele pula o que já está DEPOIS (decide pelo md5 vivo). Cada migration tem BEGIN/COMMIT e guarda md5 próprios.
# A CORREÇÃO ÚNICA só roda com a LISTA APROVADA: o kit gera a lista (lista-correcao.sh), mostra o resumo e o HASH, e SÓ roda quando você digita o hash que o dono aprovou (os 8 primeiros caracteres bastam);
# aprovação PARCIAL = o dono apaga linhas do linhas.txt e você passa o arquivo com  --lista-aprovada <arquivo>  (o kit recalcula o hash dele). Se o card mudou depois da aprovação, a própria
# correção PULA e relata. ANTES da lista, o Passo 0 PARA se houver card de CUSTO FECHADO com linha incoerente (decisão do dono pelo painel: reabrir o custo reabre TAMBÉM os 2 preços).
#   ./ida.sh [--lista-aprovada <linhas.txt>] [--refazer-correcao]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

LISTA_APROVADA=""; REFAZER_CORRECAO=0
while [ $# -gt 0 ]; do
  case "$1" in
    --lista-aprovada) [ -n "${2:-}" ] || die "uso: --lista-aprovada <linhas.txt>"; LISTA_APROVADA="$2"; shift 2 ;;
    --refazer-correcao) REFAZER_CORRECAO=1; shift ;;
    *) die "uso: ./ida.sh [--lista-aprovada <linhas.txt>] [--refazer-correcao]" ;;
  esac
done
[ -z "$LISTA_APROVADA" ] || [ -f "$LISTA_APROVADA" ] || die "a lista aprovada não existe: $LISTA_APROVADA"
db_init

desc_mig() {
  case "$1" in
    130000) echo "a CONTA ÚNICA da grade: 6 funções novas (só catálogo). Nenhum dado muda." ;;
    140000) echo "a GRAVAÇÃO ÚNICA da grade: 4 funções novas + 6 gravadores redefinidos (só catálogo). Nenhum dado muda." ;;
    150000) echo "a cópia do plano DERIVADA do card: 1 função nova + 1 redefinida (só catálogo). Nenhum dado muda." ;;
    160000) echo "o SALVAR ÚNICO do Plan. Tecido: 4 funções novas + 4 redefinidas (só catálogo). Nenhum dado muda." ;;
    170000) echo "a CORREÇÃO ÚNICA (só as ferramentas): tabela NOVA de backup _bkp_e1_grade (vazia) + 8 funções. A correção NÃO roda sozinha." ;;
    175000) echo "autor do total e SOBRA CONFIRMADA: 8 colunas novas (nulas) em modelo_grades e plan_tecido_variantes + gatilho das marcas + 6 funções novas + 4 redefinidas." ;;
    176000) echo "gravadores e derivação com a regra da sobra: 16 funções (só catálogo). Vai SEMPRE junto da 175000." ;;
    180000) echo "a TRAVA: total = soma em modelo_grades (gatilho) + índice ÚNICO do bloco em modelo_tecidos. RECUSA (nada muda) se sobrar linha incoerente ou bloco duplicado." ;;
    250000) echo "campo ENTRADA da OC Tecido: 6 colunas novas em ocs_tecido (+ índice, FK, CHECK) + core do Salvar + RPC de leitura. Nenhum dado muda." ;;
    260000) echo "Exportar de tecido com as 5 colunas da Entrada: 1 função (só catálogo)." ;;
    300000) echo "PAI POR COR, schema: 2 colunas nulas + CHECK de 3 valores + índice único em integracao_linhas + 1 helper. Nenhum dado muda." ;;
    310000) echo "PAI POR COR, retrato v=6 (linha 'pai' por cor): 3 funções (só catálogo)." ;;
    320000) echo "PAI POR COR, leitura da API/Gerar JSON/lista: 3 funções (só catálogo)." ;;
    330000) echo "Replicar não apaga a vaga que tem dados da pessoa: 1 função (só catálogo)." ;;
    340000) echo "guarda da PROPORÇÃO × marca da sobra: 1 função + gatilho ADIADO em modelos (recusa no COMMIT a proporção que invalida uma sobra confirmada)." ;;
    350000) echo "o Salvar do Plan. Tecido deriva o plano de TODO card e não carimba autor falso: 2 funções (só catálogo)." ;;
  esac
}
trava_mig() {
  case "$1" in
    130000|140000|150000|160000|176000|260000|310000|320000|330000|350000) echo "só catálogo — QUALQUER hora" ;;
    170000) echo "só catálogo + 1 tabela nova — qualquer hora" ;;
    175000) echo "HORÁRIO CALMO: ADD COLUMN (AccessExclusive por instantes em plan_tecido_variantes e modelo_grades) + CREATE TRIGGER (ShareRowExclusive em modelo_grades)" ;;
    180000) echo "HORÁRIO CALMO: LOCK SHARE em modelo_tecidos + SHARE ROW EXCLUSIVE em modelo_grades (bloqueia ESCRITA por ms; leitura segue)" ;;
    250000) echo "HORÁRIO CALMO: ALTER TABLE ocs_tecido (AccessExclusive por instantes) + CREATE INDEX (Share)" ;;
    300000) echo "HORÁRIO CALMO: AccessExclusive em integracao_linhas por ms" ;;
    340000) echo "HORÁRIO CALMO: ShareRowExclusive em modelos (a tabela mais quente; bloqueia ESCRITA por ms; leitura segue)" ;;
  esac
}

pede_sim() {   # $1 = pergunta
  local ok=""
  read -r -p "$1 Digite SIM para aplicar (qualquer outra coisa para PARAR; é seguro parar, a ida é retomável): " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "parado por você. Nada deste passo foi aplicado; rode ./ida.sh de novo para retomar."; exit 1; }
}

OUTV=""; TEMPOS=""
le_estado() {   # relê o estado vivo (só banco, modo --volta: não para por "decisão do dono"; as conferências abaixo são explícitas)
  OUTV="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$OUTV"; die "não consegui LER o banco (a conexão caiu?). Nada de novo foi aplicado: rode ./ida.sh de novo — ele é retomável e decide pelo md5 vivo. Log: ${LOG:-}"; }
}
confere_estado_pos() {   # $1 = chave que acabou de ser aplicada (ou vazio)
  local k="${1:-}"
  le_estado
  if [ -n "$k" ] && [ "$(resultado "$OUTV" "m$k")" != "DEPOIS" ]; then
    mostra_falha_passo0 "$OUTV"; die "depois de aplicar $(nome_mig "$k") o estado dela é '$(resultado "$OUTV" "m$k")', não DEPOIS. PARE e avise (NÃO rode a volta sem falar com o controlador). Log: $LOG"
  fi
  [ "$(resultado "$OUTV" ordem)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "a ordem das migrations ficou fora do prefixo esperado. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" funcoes_fora_da_cadeia)" = "0" ] || { mostra_falha_passo0 "$OUTV"; die "há função fora da cadeia dos cabeçalhos depois deste passo. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" intocadas)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "uma dependência que a entrega não toca mudou de md5. PARE e avise. Log: $LOG"; }
  [ "$(resultado "$OUTV" acl_novas)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "uma função NOVA interna ficou executável por anon/PUBLIC/authenticated. PARE e avise. Log: $LOG"; }
}
guarda_tempo() { TEMPOS="$TEMPOS
   $1: ${DURACAO_ULTIMA} s"; }

aplica_mig() {   # $1 = chave; confere o pino, aplica (com repetição em 55P03/40P01) e confere o estado depois
  local k="$1" n; n="$(nome_mig "$k")"
  confere_file_pin "supabase/migrations/$n.sql"
  aplica_sql "$MIG/$n.sql" "$n" "$LOG"
  rm -f "$LOG_ULTIMO"
  guarda_tempo "$n"
  confere_estado_pos "$k"
  echo "   estado: m$k = DEPOIS ✔ (ordem OK, 0 função fora da cadeia, dependências intocadas iguais)"
}

passo_mig() {   # uma migration por passo, com SIM
  local k="$1" n est; n="$(nome_mig "$k")"; est="$(resultado "$OUTV" "m$k")"
  case "$est" in
    DEPOIS) echo "   ($n já está DEPOIS: pulo)"; return 0 ;;
    ANTES|NEUTRA) ;;
    *) die "$n em estado '$est' antes de aplicar: PARE e avise (nada foi aplicado neste passo)." ;;
  esac
  echo; echo "── PASSO: $n   [estado $est]"
  echo "   O que faz: $(desc_mig "$k")"
  echo "   Trava    : $(trava_mig "$k")"
  pede_sim "Aplicar $n?"
  aplica_mig "$k"
}

passo_par_175_176() {   # 175000 e 176000 SEMPRE juntas (Ruling 70)
  local e5 e6; e5="$(resultado "$OUTV" m175000)"; e6="$(resultado "$OUTV" m176000)"
  if [ "$e5" = "DEPOIS" ] && [ "$e6" = "DEPOIS" ]; then echo "   (175000 e 176000 já estão DEPOIS: pulo)"; return 0; fi
  case "$e5" in ANTES|NEUTRA|DEPOIS) ;; *) die "175000 em estado '$e5': PARE e avise." ;; esac
  case "$e6" in ANTES|NEUTRA|DEPOIS) ;; *) die "176000 em estado '$e6': PARE e avise." ;; esac
  echo; echo "── PASSO: 175000 + 176000 (SEMPRE JUNTAS — uma sem a outra deixa o gravador sem as marcas; reaplicar a 175000 depois da 176000 é RECUSADO)   [175000=$e5, 176000=$e6]"
  echo "   175000: $(desc_mig 175000)"
  echo "           Trava: $(trava_mig 175000)"
  echo "   176000: $(desc_mig 176000)"
  pede_sim "Aplicar 175000 e 176000, uma logo depois da outra?"
  [ "$e5" = "DEPOIS" ] || aplica_mig 175000
  echo "   >>> a 176000 vem AGORA, sem pausa (se ela falhar, rode ./ida.sh de novo: ele continua dela; se não passar, ./volta.sh)."
  aplica_mig 176000
}

passo_autor() {
  [ "$(resultado "$OUTV" m180000)" != "DEPOIS" ] || { echo "   (a trava 180000 já está DEPOIS: o autor já passou; pulo)"; return 0; }
  [ "$(resultado "$OUTV" m176000)" = "DEPOIS" ] || die "o autor exige a 176000 DEPOIS."
  echo; echo "── PASSO: AUTOR do total (_e1_autor_preencher_rodar)"
  echo "   O que faz: PREENCHE UMA VEZ o autor do total (grade_total_por/em) das linhas que já existem, a partir do audit_log (e o espelho no plano). Sobe o rev de cada card tocado 1× (por isso roda ANTES do site)."
  echo "   É IDEMPOTENTE (a 2ª rodada = 0). Trava: UPDATE de ~1.600 linhas fora da txn do ADD COLUMN — horário calmo recomendado. Resultado: {modelo_grades, plan_tecido_variantes, sem_registro}."
  pede_sim "Rodar o autor?"
  local f; f="$(mktemp "${TMPDIR:-/tmp}/kitA-autor.XXXXXX")"
  printf '%s\n' "\\set ON_ERROR_STOP on" "BEGIN;" "SET LOCAL app.confirmo_autor_total = 'sim';" "SELECT jsonb_pretty(public._e1_autor_preencher_rodar());" "COMMIT;" > "$f"
  aplica_sql "$f" "autor (_e1_autor_preencher_rodar)" "$LOG"; rm -f "$f" "$LOG_ULTIMO"
  guarda_tempo "autor"
}

passo_correcao() {
  [ "$(resultado "$OUTV" m180000)" != "DEPOIS" ] || { echo "   (a trava 180000 já está DEPOIS: a correção já passou; pulo)"; return 0; }
  echo; echo "── PASSO: CORREÇÃO ÚNICA da grade (SÓ com a lista aprovada pelo dono)"
  local feitas; feitas="$(resultado "$OUTV" correcao_cards)"
  if [ "${feitas:-0}" -gt 0 ] && [ "$REFAZER_CORRECAO" = "0" ]; then
    echo "   (a correção única JÁ rodou: $feitas card(s) no backup _bkp_e1_grade; NÃO peço a aprovação de novo. Use --refazer-correcao para gerar/aprovar outra lista.)"
    confere_pendentes_180000
    return 0
  fi
  [ "$(resultado "$OUTV" custo_fechado_incoerente)" = "0" ] || die "há $(resultado "$OUTV" custo_fechado_incoerente) card(s) de CUSTO FECHADO com linha incoerente: decisão do DONO (pelo painel) — reabrir o custo (reabre também os 2 preços) ANTES da lista, porque muda o hash. Nada foi aplicado neste passo."
  local pasta hash n linhas
  if [ -n "$LISTA_APROVADA" ]; then
    echo "   Usando a lista APROVADA que você passou: $LISTA_APROVADA"
    linhas="$LISTA_APROVADA"
    local hn; hn="$("$KIT/lista-correcao.sh" --hash "$linhas" | tail -1)"; hash="${hn% *}"; n="${hn#* }"
    pasta="$(dirname "$LISTA_APROVADA")"
  else
    local saida; saida="$("$KIT/lista-correcao.sh" 2>&1)" || { printf '%s\n' "$saida" | tail -30; die "não consegui gerar a lista da correção (veja acima)"; }
    printf '%s\n' "$saida" | grep -v '^CORRECAO_' | sed -n '/RESUMO DA LISTA/,$p'
    pasta="$(awk '$1=="CORRECAO_DIR"{print substr($0, index($0,$2)); exit}' <<<"$saida")"
    hash="$(awk '$1=="CORRECAO_HASH"{print $2; exit}' <<<"$saida")"; n="$(awk '$1=="CORRECAO_N"{print $2; exit}' <<<"$saida")"
    linhas="$pasta/linhas.txt"
  fi
  [ -n "$hash" ] && [ -n "$n" ] || die "não consegui ler o hash/n da lista"
  if [ "$n" = "0" ]; then echo "   Nenhum card elegível na lista aprovada (n = 0): nada a corrigir; pulo."; confere_pendentes_180000; return 0; fi
  echo
  echo "   >>> ${n} card(s) na lista; HASH = $hash"
  echo "   >>> Mostre ao dono (painel) o arquivo $pasta/lista.txt e o $linhas; a correção só roda com o hash que ELE aprovou."
  local h=""
  read -r -p "   Digite o HASH aprovado (os 8 primeiros caracteres bastam; ENTER vazio = PARAR e aguardar a aprovação): " h || h=""
  if [ -z "$h" ]; then echo "   parado: aguardando a aprovação do dono. Nada deste passo foi aplicado; quando ele aprovar, rode ./ida.sh de novo (o kit gera a lista outra vez; o hash só muda se algum card mudar)."; exit 0; fi
  [ "${#h}" -ge 8 ] || die "digite pelo menos 8 caracteres do hash"
  case "$hash" in "$h"*) ;; *) die "o hash digitado ($h) NÃO é o da lista de agora ($hash): ou o dono aprovou outra lista, ou algum card mudou desde que ela foi gerada. Mostre a lista de agora ao dono e peça a aprovação do hash novo. Nada foi aplicado." ;; esac
  pede_sim "Rodar a correção única de $n card(s) com o hash $hash?"
  local f res; f="$(mktemp "${TMPDIR:-/tmp}/kitA-correcao.XXXXXX")"; res="$pasta/correcao-resultado-$(date +%H%M%S).json"
  gera_sql_correcao "$linhas" "$hash" "$res" > "$f"
  aplica_sql "$f" "correcao unica da grade (_e1_correcao_rodar, $n cards)" "$LOG"; rm -f "$f" "$LOG_ULTIMO"
  guarda_tempo "correcao unica"
  echo "   Resultado completo (por card) em: $res"
  confere_pendentes_180000
}

# O SQL que roda a correção: GUC de confirmação, a lista aprovada (as MESMAS linhas do arquivo), o hash recalculado PELO BANCO e conferido com o aprovado (senão ERRO e nada roda), o rodar, o resultado.
gera_sql_correcao() {   # $1 = linhas.txt  $2 = hash aprovado  $3 = onde gravar o resultado completo (json)
  local arq="$1" hash="$2" res="$3" resq
  resq="$(printf '%s' "$res" | sed "s/'/''/g")"
  printf '%s\n' "\\set ON_ERROR_STOP on" "\\pset pager off" "\\set hash_aprovado '$hash'" "BEGIN;" "SET LOCAL app.confirmo_correcao_grade = 'sim';"
  printf '%s\n' "SELECT jsonb_agg(l ORDER BY l COLLATE \"C\") AS arr, count(*)::int AS n FROM regexp_split_to_table(\$kitlista\$"
  cat "$arq"
  printf '%s\n' "\$kitlista\$, E'\\n') AS l WHERE l <> '' \\gset"
  printf '%s\n' "SELECT public._e1_correcao_hash(:'arr'::jsonb) AS h \\gset" "\\echo hash recalculado pelo banco = :h   n = :n" "SELECT (:'h' = :'hash_aprovado') AS hash_ok \\gset" "\\if :hash_ok" "\\else"
  printf '%s\n' "  DO \$\$ BEGIN RAISE EXCEPTION 'o hash da lista que vai rodar difere do hash aprovado: nada foi corrigido'; END \$\$;" "\\endif"
  printf '%s\n' "SELECT public._e1_correcao_rodar(:'arr'::jsonb, :'h', :n) AS r \\gset" "\\o '$resq'" "SELECT jsonb_pretty(:'r'::jsonb);" "\\o"
  printf '%s\n' "SELECT (:'r'::jsonb)->'corrigidos' AS corrigidos, jsonb_array_length((:'r'::jsonb)->'pulados') AS pulados, (:'r'::jsonb)->>'n' AS n_da_lista;"
  printf '%s\n' "SELECT p->>'motivo' AS motivo_do_pulo, count(*) AS cards FROM jsonb_array_elements((:'r'::jsonb)->'pulados') p GROUP BY 1 ORDER BY 2 DESC;" "COMMIT;"
}

confere_pendentes_180000() {   # o que a trava recusaria hoje (mesmas contas da guarda da 180000), ANTES de aplicá-la
  local o p d
  o="$(PGOPTIONS='-c default_transaction_read_only=on' psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$KIT/pendentes-180000.sql" 2>&1)" || { printf '%s\n' "$o" | tail -20; die "não consegui conferir o que a trava recusaria"; }
  p="$(resultado "$o" pendentes_180000)"; d="$(resultado "$o" blocos_duplicados)"
  if [ "${p:-x}" != "0" ] || [ "${d:-x}" != "0" ]; then
    { printf '%s\n' "$o" | grep -v '^RESULTADO' | cut -c1-230; } || true
    die "a trava 180000 RECUSARIA agora (linhas incoerentes: ${p:-?}; blocos duplicados: ${d:-?}). Pergunte ao dono pelo painel (ex.: card de CUSTO FECHADO: reabrir o custo reabre TAMBÉM os 2 preços; depois rode ./ida.sh --refazer-correcao). NÃO aplique a 180000."
  fi
  echo "   OK: a trava 180000 não encontraria linha incoerente nem bloco duplicado."
}

# ---------------------------------------------------------------------------------------------------------------------
echo "== estado ANTES da ida (Passo 0 inteiro: git + banco, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|     migrations|       |RESUMO|  OK |  AVISO|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-260 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"
if [ "$SIT" = "POS-IDA" ]; then
  echo
  echo "As 16 migrations JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente). Só reconferi o estado."
  echo "Falta o SITE: ./portao-site.sh."
  exit 0
fi
OUTV="$SAIDA"
BK="$(backup_recente)"
[ -n "$BK" ] || die "não achei backup CONFERIDO de menos de 6h, do MESMO modo ($(modo_atual)) e do MESMO alvo ($(alvo_para_marca)) desta ida, em $BKP_RAIZ (marcador OK-COMPLETO; backup de outro banco/modo não vale). Rode ./backup.sh e volte. Nada foi aplicado."
echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: escolha sua" ))"
echo
echo "VAI APLICAR, NESTA ORDEM, um passo por vez (o que já está DEPOIS é pulado):"
for k in 130000 140000 150000 160000 170000; do echo "   - $(nome_mig "$k")   [$(resultado "$SAIDA" "m$k")]"; done
echo "   - $(nome_mig 175000) + $(nome_mig 176000)   [$(resultado "$SAIDA" m175000) / $(resultado "$SAIDA" m176000)]   (sempre juntas)"
echo "   - AUTOR do total (_e1_autor_preencher_rodar)   - CORREÇÃO ÚNICA da grade (lista aprovada pelo dono; já rodou antes: $(resultado "$SAIDA" correcao_cards) card(s))"
for k in 180000 250000 260000 300000 310000 320000 330000 340000 350000; do echo "   - $(nome_mig "$k")   [$(resultado "$SAIDA" "m$k")]"; done
echo "   HORÁRIO CALMO: 175000(+176000), correção, 180000, 250000, 300000 e 340000 (o resto é só catálogo). 55P03/40P01 = nada mudou; o kit repete o arquivo."
echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
echo "PASSO 0 DE AGORA: $(resultado "$SAIDA" lojas) loja(s) | $(resultado "$SAIDA" modelos) cards | grade: $(resultado "$SAIDA" soma_grade_total) peças | movimentos de kanban $(resultado "$SAIDA" kanban_hist) | auditoria $(resultado "$SAIDA" audit_log) | OCs de tecido $(resultado "$SAIDA" ocs_tecido)"
echo
echo "Logo depois da ida: ./portao-site.sh e PUBLIQUE O SITE sem demora (site VELHO + banco novo por minutos é aceitável; site NOVO + banco VELHO NÃO)."
ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | estado conferido e backup feito? Digite SIM para COMEÇAR (cada passo ainda pede o seu SIM): " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
# Confere DE NOVO, depois da espera do SIM, que os SQL (e o pins.txt) ainda são os aprovados e relê o estado e as contagens de ANTES.
pins_ok
le_estado
MODELOS0="$(resultado "$OUTV" modelos)"; OCS0="$(resultado "$OUTV" ocs_tecido)"; KH0="$(resultado "$OUTV" kanban_hist)"; AL0="$(resultado "$OUTV" audit_log)"; SOMA0="$(resultado "$OUTV" soma_grade_total)"

passo_mig 130000
le_estado; passo_mig 140000
le_estado; passo_mig 150000
le_estado; passo_mig 160000
le_estado; passo_mig 170000
le_estado; passo_par_175_176
le_estado; passo_autor
le_estado; passo_correcao
le_estado; passo_mig 180000
for k in 250000 260000 300000 310000 320000 330000 340000 350000; do le_estado; passo_mig "$k"; done

echo
echo "== estado DEPOIS da ida (Passo 0 inteiro, só banco) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 depois da ida NÃO está limpo (veja acima). NÃO publique o site; avise o controlador. NÃO rode a volta sem falar com ele. Log: $LOG"; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" | cut -c1-200 || true
[ "$(resultado "$SAIDA2" situacao)" = "POS-IDA" ] || die "a situação final não é POS-IDA ($(resultado "$SAIDA2" situacao)). NÃO publique o site."
# a ida NÃO apaga linha de tabela que ela não toca: as contagens não podem DIMINUIR (AUMENTAR = alguém usou o sistema durante a janela: só aviso)
confere_contagem "modelos (cards)" "$MODELOS0" "$(resultado "$SAIDA2" modelos)"
confere_contagem "ocs_tecido" "$OCS0" "$(resultado "$SAIDA2" ocs_tecido)"
confere_contagem "modelo_kanban_historico" "$KH0" "$(resultado "$SAIDA2" kanban_hist)"
confere_contagem "audit_log" "$AL0" "$(resultado "$SAIDA2" audit_log)"
SOMA1="$(resultado "$SAIDA2" soma_grade_total)"
if [ "$SOMA0" != "$SOMA1" ]; then echo "AVISO: a soma das linhas de grade (grade_total) mudou: $SOMA0 -> $SOMA1. A correção única preserva o total das linhas (maior resto); confira com o dono a lista de pulados/corrigidos acima."; fi
echo
echo "OK: as 16 migrations DEPOIS | situação POS-IDA | cards $MODELOS0 -> $(resultado "$SAIDA2" modelos), OCs de tecido $OCS0 -> $(resultado "$SAIDA2" ocs_tecido), grade $SOMA0 -> $SOMA1 peças."
echo "TEMPOS desta ida:$TEMPOS"
echo "(log: $LOG)"
echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R) depois do site novo."
