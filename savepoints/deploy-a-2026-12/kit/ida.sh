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
#   ./ida.sh [--lista-aprovada <linhas.txt>] [--refazer-correcao] [--aceito-sem-dump]
# O BACKUP COMPLETO (OK-COMPLETO, com o pg_dump conferido) é EXIGIDO: backup SEM dump (./backup.sh --sem-dump, OK-SEM-DUMP) NÃO vale — a correção única e o autor MUDAM dado. Só por decisão do DONO (painel) rode com
# --aceito-sem-dump e digite SEM-DUMP quando o kit pedir.
# DEPOIS DE UM `./volta.sh --freio` (situação FREIO: a 180000 e/ou a 340000 NEUTRAS): ./ida.sh RELIGA só o que está NEUTRA/ANTES na ordem única (autor e correção NÃO repetem; antes da 180000 o kit confere o que ela recusaria agora).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

LISTA_APROVADA=""; REFAZER_CORRECAO=0; ACEITA_SEM_DUMP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --lista-aprovada) [ -n "${2:-}" ] || die "uso: --lista-aprovada <linhas.txt>"; LISTA_APROVADA="$2"; shift 2 ;;
    --refazer-correcao) REFAZER_CORRECAO=1; shift ;;
    --aceito-sem-dump) ACEITA_SEM_DUMP=1; shift ;;
    *) die "uso: ./ida.sh [--lista-aprovada <linhas.txt>] [--refazer-correcao] [--aceito-sem-dump]" ;;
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
    *) die "ida.sh: falta a descrição da migration $1 em desc_mig (acrescente a linha; a lista única é CHAVES_IDA do lib-kit.sh)" ;;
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
    *) die "ida.sh: falta a trava da migration $1 em trava_mig (acrescente $1 à lista 'só catálogo' ou descreva a trava; a lista única é CHAVES_IDA do lib-kit.sh)" ;;
  esac
}
# Fail-closed ANTES de qualquer coisa: toda migration da lista única tem descrição e trava aqui (senão o kit pararia só NO MEIO da ida, depois de já ter aplicado as anteriores).
for _k in $CHAVES_IDA; do _d="$(desc_mig "$_k")" || exit 1; _t="$(trava_mig "$_k")" || exit 1; done

mostra_atividade() {   # M9: a leitura "horário calmo?" do Passo 0 (E3e), REPETIDA agora, na hora de cada passo que pega trava (só leitura; falha = só avisa)
  local r
  r="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) || ' consulta(s) ativa(s); ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) || ' transação(ões) aberta(s) há mais de 1 min (esperado 0)'" 2>/dev/null)" || r=""
  if [ -n "$r" ]; then echo "   Atividade AGORA: $r"; else echo "   (não consegui medir a atividade agora; confira que o horário é calmo)"; fi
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

confere_pai_cor_antes_se_for() { case "$1" in 300000|310000) confere_pai_cor_antes_de "$1" ;; esac; }
confere_pai_cor_antes_de() {   # I4/N2: a precondição do pai por cor vale NA HORA de aplicar a 300000 (schema) E a 310000 (retrato v=6 com a linha pai), não só no começo da rodada: alguém pode marcar produto Integrável durante a espera.
                               # Antes da 310000 o `integracao_marcar` ainda é o ANTIGO (grava `variante` sem `pai`): produto marcado nessa janela viraria órfão. Vale também quando a ida é RETOMADA com a 300000 já aplicada.
  local k="$1" ni nl ruim=0
  [ "$(resultado "$OUTV" "m$k")" != "DEPOIS" ] || return 0
  ni="$(resultado "$OUTV" integraveis_integrados)"; nl="$(resultado "$OUTV" integracao_linhas)"
  if [ "$k" = "300000" ]; then [ "$(resultado "$OUTV" integracao)" = "OK" ] || ruim=1; fi
  if [ "$k" = "310000" ]; then [ "$ni" = "0" ] && [ "$nl" = "0" ] && [ "$(resultado "$OUTV" produtos_variante_sem_pai)" = "0" ] || ruim=1; fi
  if [ "$ruim" = "1" ]; then
    die "ANTES da $k (pai por cor) a Integração tem de estar vazia e AGORA não está: integrável/integrado = $ni, integracao_linhas = $nl, produtos com variante sem pai = $(resultado "$OUTV" produtos_variante_sem_pai) (alguém marcou produto Integrável durante a janela?). Nada da $k foi aplicado. Pergunte ao dono pelo painel (reprocesso, ou voltar + marcar de novo) e rode ./ida.sh de novo."
  fi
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
  case "$(trava_mig "$k")" in "HORÁRIO CALMO"*) mostra_atividade ;; esac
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
  mostra_atividade
  echo "   176000: $(desc_mig 176000)"
  pede_sim "Aplicar 175000 e 176000, uma logo depois da outra?"
  [ "$e5" = "DEPOIS" ] || aplica_mig 175000
  echo "   >>> a 176000 vem AGORA, sem pausa (se ela falhar, rode ./ida.sh de novo: ele continua dela; se não passar, ./volta.sh)."
  aplica_mig 176000
}

passo_autor() {
  local e180; e180="$(resultado "$OUTV" m180000)"
  case "$e180" in
    ANTES) ;;
    DEPOIS|NEUTRA) echo "   (a trava 180000 já foi aplicada uma vez [estado $e180]: o autor já passou; pulo)"; return 0 ;;
    *) die "180000 em estado '$e180': PARE e avise." ;;
  esac
  [ "$(resultado "$OUTV" m176000)" = "DEPOIS" ] || die "o autor exige a 176000 DEPOIS."
  echo; echo "── PASSO: AUTOR do total (_e1_autor_preencher_rodar)"
  echo "   O que faz: PREENCHE UMA VEZ o autor do total (grade_total_por/em) das linhas que já existem, a partir do audit_log (e o espelho no plano). Sobe o rev de cada card tocado 1× (por isso roda ANTES do site)."
  echo "   É IDEMPOTENTE (a 2ª rodada = 0). Trava: UPDATE de ~1.600 linhas numa transação — HORÁRIO CALMO. Com lock_timeout de 5 s: linha presa por alguém = 55P03, NADA muda e o kit repete (até 3×). Resultado: {modelo_grades, plan_tecido_variantes, sem_registro}."
  mostra_atividade
  pede_sim "Rodar o autor?"
  local f; kit_temp_novo kitA-autor; f="$KIT_TEMP_NOVO"
  # (I1) lock_timeout/statement_timeout NO SQL do kit (a função da migration não os tem): sem eles uma linha presa por uma transação aberta de usuário PENDURARIA o passo segurando as linhas já tocadas
  printf '%s\n' "\\set ON_ERROR_STOP on" "BEGIN;" "SET LOCAL lock_timeout = '5s';" "SET LOCAL statement_timeout = '120s';" "SET LOCAL app.confirmo_autor_total = 'sim';" "SELECT jsonb_pretty(public._e1_autor_preencher_rodar());" "COMMIT;" > "$f"
  aplica_sql "$f" "autor (_e1_autor_preencher_rodar)" "$LOG"; rm -f "$f" "$LOG_ULTIMO"
  guarda_tempo "autor"
}

passo_correcao() {
  local e180; e180="$(resultado "$OUTV" m180000)"
  [ "$e180" != "DEPOIS" ] || { echo "   (a trava 180000 já está DEPOIS: a correção já passou; pulo)"; return 0; }
  if [ "$e180" = "NEUTRA" ] && [ "$REFAZER_CORRECAO" = "0" ]; then
    echo "   (a trava 180000 já foi aplicada uma vez [NEUTRA: voltou/freio]: a correção única já passou; NÃO peço a aprovação de novo. Se entrou linha incoerente enquanto a trava estava neutra: ./ida.sh --refazer-correcao)"
    confere_pendentes_180000
    return 0
  fi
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
  mostra_atividade
  pede_sim "Rodar a correção única de $n card(s) com o hash $hash?"
  local f res; kit_temp_novo kitA-correcao; f="$KIT_TEMP_NOVO"; res="$pasta/correcao-resultado-$(date +%H%M%S).json"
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
  o="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -v ON_ERROR_STOP=1 -f "$KIT/pendentes-180000.sql" 2>&1)" || { printf '%s\n' "$o" | tail -20; die "não consegui conferir o que a trava recusaria"; }
  p="$(resultado "$o" pendentes_180000)"; d="$(resultado "$o" blocos_duplicados)"
  if [ "${p:-x}" != "0" ] || [ "${d:-x}" != "0" ]; then
    { printf '%s\n' "$o" | grep -v '^RESULTADO' | cut -c1-230; } || true
    die "a trava 180000 RECUSARIA agora (linhas incoerentes: ${p:-?}; blocos duplicados: ${d:-?}). Pergunte ao dono pelo painel e NÃO aplique a 180000. SAÍDAS (nenhuma exige SQL à mão): (a) card INTERNO ainda não corrigido (ex.: linha que entrou incoerente com a trava neutra, ou card de CUSTO FECHADO depois de o dono reabrir o custo — isso reabre TAMBÉM os 2 preços): ./ida.sh --refazer-correcao (nova lista, novo hash, nova aprovação do dono); (b) card JÁ corrigido pela correção única (está em _bkp_e1_grade: a correção o PULA) ou NÃO elegível (revenda/importado, lançado, enviado à Explosão, integrado): --refazer-correcao NÃO resolve — corrija a grade desse card PELO SISTEMA (Sheet do Planejamento) e rode ./ida.sh de novo; (c) bloco duplicado: corrija o card pelo sistema; (d) sem como resolver agora: ./volta.sh (o banco volta ao comportamento do 61º)."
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
  echo "As $N_MIGS migrations JÁ estão aplicadas (DEPOIS): nada a aplicar (rodar a ida de novo é seguro — idempotente). Só reconferi o estado."
  echo "Falta o SITE: ./portao-site.sh."
  exit 0
fi
OUTV="$SAIDA"
if [ "$SIT" = "FREIO" ]; then
  echo
  echo "ESTADO DE FREIO (conhecido): o ./volta.sh --freio neutralizou a trava 180000 e/ou a guarda da proporção 340000 e o resto da ida segue DEPOIS."
  echo "   Esta rodada RELIGA só o que está NEUTRA/ANTES, na ordem única. O autor e a correção única NÃO repetem (já passaram); antes de religar a 180000 o kit confere o que ela recusaria AGORA"
  echo "   (linha de grade que entrou incoerente enquanto a trava estava neutra, bloco duplicado) — se aparecer, é decisão do dono (./ida.sh --refazer-correcao depois de aprovada a nova lista)."
fi
BK="$(backup_recente)"
if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
  BACKUP_ACEITA_SEM_DUMP=1; BK="$(backup_recente)"
  if [ -n "$BK" ] && [ ! -f "$BK/OK-COMPLETO" ]; then
    echo; echo "⚠️ ATENÇÃO: o backup mais recente ($BK) NÃO tem o pg_dump (OK-SEM-DUMP). A correção única e o autor MUDAM dado: sem o dump não há rede de segurança de DADO (só o texto das funções). Isto é DECISÃO DO DONO (pelo painel)."
    sem=""; read -r -p "Digite SEM-DUMP para seguir mesmo assim (qualquer outra coisa PARA; nada foi aplicado): " sem || sem=""
    [ "$sem" = "SEM-DUMP" ] || { echo "parado por você. Rode ./backup.sh (completo) e depois ./ida.sh."; exit 1; }
  fi
fi
if [ -z "$BK" ]; then
  if tem_backup_sem_dump; then
    die "só achei backup SEM o pg_dump (OK-SEM-DUMP, < 6h): a ida EXIGE o backup COMPLETO (OK-COMPLETO, dump conferido) porque a correção única e o autor mudam dado. Rode ./backup.sh (sem --sem-dump; o Docker tem de estar no ar). Seguir sem dump é decisão do DONO (painel): só então ./ida.sh --aceito-sem-dump. Nada foi aplicado."
  fi
  die "não achei backup CONFERIDO de menos de 6h, do MESMO modo ($(modo_atual)) e do MESMO alvo ($(alvo_para_marca)) desta ida, em $BKP_RAIZ (marcador OK-COMPLETO; backup de outro banco/modo não vale). Rode ./backup.sh e volte. Nada foi aplicado."
fi
echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: decisão do dono, SEM-DUMP digitado" ))"
echo
echo "VAI APLICAR, NESTA ORDEM, um passo por vez (o que já está DEPOIS é pulado):"
for k in $CHAVES_PRE_175000; do echo "   - $(nome_mig "$k")   [$(resultado "$SAIDA" "m$k")]"; done
echo "   - $(nome_mig 175000) + $(nome_mig 176000)   [$(resultado "$SAIDA" m175000) / $(resultado "$SAIDA" m176000)]   (sempre juntas)"
echo "   - AUTOR do total (_e1_autor_preencher_rodar)   - CORREÇÃO ÚNICA da grade (lista aprovada pelo dono; já rodou antes: $(resultado "$SAIDA" correcao_cards) card(s))"
for k in 180000 $CHAVES_APOS_180000; do echo "   - $(nome_mig "$k")   [$(resultado "$SAIDA" "m$k")]"; done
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

for k in $CHAVES_PRE_175000; do passo_mig "$k"; le_estado; done
passo_par_175_176
le_estado; passo_autor
le_estado; passo_correcao
le_estado; passo_mig 180000
for k in $CHAVES_APOS_180000; do le_estado; confere_pai_cor_antes_se_for "$k"; passo_mig "$k"; done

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
echo "OK: as $N_MIGS migrations DEPOIS | situação POS-IDA | cards $MODELOS0 -> $(resultado "$SAIDA2" modelos), OCs de tecido $OCS0 -> $(resultado "$SAIDA2" ocs_tecido), grade $SOMA0 -> $SOMA1 peças."
echo "TEMPOS desta ida:$TEMPOS"
echo "(log: $LOG)"
echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "Quem estiver com o sistema aberto precisa RECARREGAR (Cmd+Shift+R) depois do site novo."
