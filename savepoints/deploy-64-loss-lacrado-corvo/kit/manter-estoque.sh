#!/usr/bin/env bash
# DEPLOY 64 — LOSS GERAL: "MANTER O ESTOQUE DE HOJE" (I4). SÓ roda quando o Passo 0 PAROU por `baixa_mudaria > 0` (linhas de aviamento de CAD JÁ CORTADO em que a baixa de estoque MUDARIA com a regra nova da 440000)
# E o DONO decidiu manter o estoque como está (a outra saída é corrigir os dados, sem este script). O padrão é MANTER, mas a lista vai ao dono ANTES e ELE decide.
#
#   ./manter-estoque.sh --lista               SÓ LEITURA. Rode DIAS ANTES do deploy (e leve a lista ao dono). Salva a lista COMPLETA em $BKP_RAIZ/lossg-lista-<data>/lista.csv, mostra N e o CÓDIGO da lista
#                                              (12 caracteres: é a "assinatura" da lista que o dono viu). Pode rodar quantas vezes quiser.
#   ./manter-estoque.sh --aplica <CÓDIGO>     ESCREVE em cad_aviamentos. SÓ na JANELA do deploy, DEPOIS do ./backup.sh, com ninguém usando a Explosão, e IMEDIATAMENTE antes do ./ida.sh. Só roda se a lista de AGORA for
#                                              EXATAMENTE a que o dono viu (mesmo N e mesmo CÓDIGO); senão PARA sem gravar e manda mostrar a lista nova ao dono.
#
# O que o --aplica faz (UMA transação, tudo-ou-nada): trava cad_aviamentos (SHARE ROW EXCLUSIVE, lock_timeout 2 s: 55P03 = nada mudou, o kit repete), RECONFERE N e CÓDIGO já sob a trava, roda o UPDATE aprovado
# (supabase/consultas/lossg_manter_estoque.sql: a quantidade PLANEJADA vira o "a separar" nessas linhas, então a baixa de hoje e a baixa nova passam a ser a MESMA), confere que atualizou EXATAMENTE N linhas e que a lista ficou VAZIA, e só então
# faz o COMMIT (senão ROLLBACK). O arquivo .sql do repositório NUNCA é editado nem copiado com alteração à mão: o UPDATE é extraído, sem alterar uma vírgula, do bloco comentado do arquivo PINADO por md5 (o mesmo que o pins.txt aprovou).
# Efeitos que o dono precisa saber ANTES: (1) a Explosão e a ficha desses cards passam a mostrar a SOMA que o estoque já baixava (ex.: 22 onde a pessoa digitou 16); (2) sobe o rev colaborativo do CAD (quem estiver com a Explosão aberta recebe o
# aviso de conflito e recarrega); (3) o card entra na fila de recálculo do kanban (a condição `separar_enviar_preenchido` pode passar a valer: o card pode avançar sozinho); (4) o UPDATE não guarda o valor anterior: o kit salva a lista de ANTES
# (lista-antes.csv) e um desfazer.sql (que o kit NÃO roda) na pasta manter-estoque-<data>, e o backup do pg_dump é a rede de segurança.
# Depois dele o Passo 0 tem de dar baixa_mudaria = 0 e a ida segue SEM afrouxar nenhuma parada: o Passo 0 e a guarda da 440000 continuam estritos (a ida só segue porque a lista ficou vazia).
# ⚠️ Rode o ./ida.sh logo em seguida: enquanto a conta ANTIGA vale no banco, um Salvar da Explosão depois do UPDATE soma as linhas (16 e 6 viram 22 e 0) e a baixa sobe de 22 para 28.
# ⚠️ As linhas VAZIAS (NULL) de aviamento em CAD cortado COM planejada > 0 entram na lista (situacao 'vazio') e este UPDATE as resolve (grava a planejada = mantém o estoque de hoje: é o que o arquivo
# aprovado faz). NÃO resolve as VAZIAS com planejada 0 nem as de INSUMO ("a enviar" vazio): essas são decisão do dono (digitar 0 ou o número), na tela, e o Passo 0 continua parando por elas.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

MODO=""; CODIGO_VISTO=""
case "${1:-}" in
  --lista) MODO="lista"; [ $# -eq 1 ] || die "uso: ./manter-estoque.sh --lista" ;;
  --aplica) MODO="aplica"; [ $# -eq 2 ] || die "uso: ./manter-estoque.sh --aplica <CÓDIGO da lista que o dono viu (12 caracteres, de ./manter-estoque.sh --lista)>"; CODIGO_VISTO="$2"
            printf '%s' "$CODIGO_VISTO" | LC_ALL=C grep -Eq '^[0-9a-f]{12}$' || die "o CÓDIGO tem de ter 12 caracteres (0-9 a-f), o que o ./manter-estoque.sh --lista mostrou: '$CODIGO_VISTO'" ;;
  *) die "uso: ./manter-estoque.sh --lista   |   ./manter-estoque.sh --aplica <CÓDIGO>" ;;
esac
trap '_rc=$?; kit_limpa_pgpass; exit $_rc' EXIT
db_init
[ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"
CONSULTA_LINHAS="supabase/consultas/lossg_passo0_linhas.sql"
CONSULTA_MANTER="supabase/consultas/lossg_manter_estoque.sql"
for f in "$CONSULTA_LINHAS" "$CONSULTA_MANTER"; do
  [ -f "$ROOT/$f" ] || die "$f não está neste checkout (ela vem com a frente do Loss geral): sem ela o kit não monta a lista nem o UPDATE aprovado. Nada foi feito."
  confere_file_pin "$f"
done

# --- o texto SQL da lista (CTE `l`) e o CÓDIGO da lista: a MESMA definição na leitura (--lista), na conferência de agora e dentro da transação ---
cte_lista() { printf 'WITH l AS (\n'; cat "$ROOT/$CONSULTA_LINHAS"; printf '\n)\n'; }
EXPR_COD="left(md5(coalesce(string_agg(linha_id::text || ':' || coalesce(a_separar::text, '~') || ':' || coalesce(planejada::text, '~'), ',' ORDER BY linha_id), '')), 12)"

# lista_agora <pasta-de-saida> <arquivo-csv> [<arquivo-desfazer>]: UMA transação READ ONLY (REPEATABLE READ: CSV, resumo e desfazer saem da MESMA fotografia). Define N_AGORA e CODIGO_AGORA.
lista_agora() {
  local saida="$1" csv="$2" desf="${3:-}" sql resumo vz
  kit_temp_novo kit64-mantem-lista; sql="$KIT_TEMP_NOVO"; kit_temp_novo kit64-mantem-resumo; resumo="$KIT_TEMP_NOVO"; kit_temp_novo kit64-mantem-vazias; vz="$KIT_TEMP_NOVO"
  {
    echo 'BEGIN TRANSACTION READ ONLY ISOLATION LEVEL REPEATABLE READ;'
    printf '\\pset format csv\n\\o %s\n' "'$csv'"
    cat "$ROOT/$CONSULTA_LINHAS"; printf '\n;\n'
    printf '\\o\n\\pset format unaligned\n\\pset tuples_only on\n'
    printf '\\o %s\n' "'$resumo'"
    cte_lista; echo "SELECT count(*)::text || '|' || $EXPR_COD FROM l;"
    printf '\\o\n'
    printf '\\o %s\n' "'$vz'"
    cte_lista; echo "SELECT count(*) FILTER (WHERE situacao = 'vazio')::text FROM l;"
    printf '\\o\n'
    if [ -n "$desf" ]; then
      printf '\\o %s\n' "'$desf'"
      cte_lista
      echo "SELECT format('UPDATE public.cad_aviamentos SET quantidade_separar = %s WHERE id = %L AND quantidade_separar IS NOT DISTINCT FROM %s;', coalesce(a_separar::text, 'NULL'), linha_id, coalesce(planejada::text, 'NULL')) FROM l ORDER BY linha_id;"
      printf '\\o\n'
    fi
    echo 'ROLLBACK;'
  } > "$sql"
  psql -X -q -v ON_ERROR_STOP=1 -f "$sql" > /dev/null || die "não consegui ler a lista (conexão? SQL?). Nada foi gravado no banco."
  local r; r="$(head -1 "$resumo" | tr -d ' \r')"
  printf '%s' "$r" | LC_ALL=C grep -Eq '^[0-9]+\|[0-9a-f]{12}$' || die "o resumo da lista veio em formato inesperado ('$r'). Nada foi gravado no banco."
  N_AGORA="${r%%|*}"; CODIGO_AGORA="${r##*|}"
  VAZIAS_NA_LISTA="$(head -1 "$vz" | tr -d ' \r')"
  printf '%s' "$VAZIAS_NA_LISTA" | LC_ALL=C grep -Eq '^[0-9]+$' || die "a contagem das linhas vazias da lista veio em formato inesperado ('$VAZIAS_NA_LISTA'). Nada foi gravado no banco."
}

# confere que o Passo 0 (consulta do Loss geral) concorda com a lista: o N da lista = baixa_mudaria (é a MESMA conta)
confere_com_consulta_lossg() {
  local lg a b c d e f g h
  lg="$(roda_lossg estrito)" || exit 1
  IFS='|' read -r a b c d e f g h <<<"$lg"
  LG_NULOS_CORTADO="$c"; LG_MUDARIA="$d"; LG_ANTIGA="$e"; LG_NOVA="$f"
  [ "$LG_MUDARIA" = "$N_AGORA" ] || die "a lista tem $N_AGORA linha(s) mas a consulta do Loss geral (a mesma que a guarda da 440000 usa) conta $LG_MUDARIA: as duas deviam dar o MESMO número. Nada foi gravado. Avise o controlador."
}

# a regra ANTIGA ainda vale no banco? (depois da 440000 este script NÃO serve: o mesmo UPDATE MUDARIA a baixa)
confere_conta_antiga_no_banco() {
  local r
  r="$({ echo 'BEGIN TRANSACTION READ ONLY;'; echo "SELECT CASE WHEN to_regprocedure('public._estoque_aviamento_core(uuid)') IS NULL THEN 'sem-funcao' WHEN pg_get_functiondef('public._estoque_aviamento_core(uuid)'::regprocedure) LIKE '%COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)%' THEN 'antiga' ELSE 'nova' END;"; echo 'ROLLBACK;'; } | psql -X -q -At -v ON_ERROR_STOP=1 -f - | head -1)" || die "não consegui conferir a conta de estoque do banco. Nada foi gravado."
  case "$r" in
    antiga) ;;
    nova)  die "a conta NOVA de estoque (a 440000) JÁ está no banco: este script NÃO serve mais (o mesmo UPDATE MUDARIA a baixa em vez de mantê-la). Nada foi gravado. Avise o controlador." ;;
    *)     die "não achei/entendi a função _estoque_aviamento_core no banco ('$r'): este não é o banco esperado. Nada foi gravado." ;;
  esac
}

mostra_lista_formatada() {   # primeiras 20 linhas, em tabela
  {
    echo 'BEGIN TRANSACTION READ ONLY;'
    cte_lista
    echo "SELECT loja, ref, modelo, aviamento, cor, linha, a_separar, planejada, baixa_hoje, baixa_nova, situacao, outra_linha_tem_numero FROM l LIMIT 20;"
    echo 'ROLLBACK;'
  } | psql -X -q -v ON_ERROR_STOP=1 -f - || true
}

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"

# =====================================================================================================================================
if [ "$MODO" = "lista" ]; then
  PASTA="$BKP_RAIZ/lossg-lista-$STAMP"; mkdir "$PASTA" && chmod 700 "$PASTA"
  echo "== LOSS GERAL — a lista das linhas cuja baixa de estoque MUDARIA (só leitura) =="
  confere_conta_antiga_no_banco
  lista_agora "$PASTA" "$PASTA/lista.csv"
  confere_com_consulta_lossg
  echo "banco alvo: $(db_alvo_seguro "$DB")"
  echo
  echo "N = $N_AGORA linha(s) de aviamento de CAD já cortado   |   CÓDIGO DA LISTA = $CODIGO_AGORA"
  echo "Lista COMPLETA (leve ao dono; GUARDE: é a prova do que ele viu): $PASTA/lista.csv"
  if [ "$N_AGORA" -eq 0 ]; then
    echo
    echo "Nenhuma linha muda a baixa: NÃO há o que manter. (O Passo 0 pode ainda parar por linhas VAZIAS em CAD cortado: $LG_NULOS_CORTADO.)"
    exit 0
  fi
  echo
  echo "As primeiras 20 (a lista inteira está no arquivo):"
  mostra_lista_formatada
  echo
  echo "COMO LER: baixa_hoje = o que o estoque baixa HOJE (a conta antiga: 0 e vazio caem na planejada); baixa_nova = o que baixaria com a regra nova (só o número digitado: 0 e vazio baixam 0)."
  echo "   outra_linha_tem_numero = t: é o formato que a Explosão grava (total na 1ª linha, 0 nas demais) — ninguém digitou aquele 0."
  echo
  echo "O DONO DECIDE (nada disto é decidido pelo kit):"
  echo "   (a) MANTER o estoque de hoje: o kit grava a PLANEJADA como \"a separar\" nessas $N_AGORA linha(s); a baixa não muda. A Explosão e a ficha desses cards passam a mostrar a SOMA que o estoque já baixava (ex.: 22 onde alguém digitou 16)."
  echo "   (b) aceitar que o estoque MUDE: corrigir os dados na tela ANTES (a lista tem de ficar vazia); então este script não é usado."
  echo "Se a decisão for (a): na JANELA do deploy, DEPOIS do ./backup.sh e com ninguém usando a Explosão:   ./manter-estoque.sh --aplica $CODIGO_AGORA   e logo depois ./passo0.sh e ./ida.sh."
  echo "   (se a lista mudar até lá — alguém salvou a Explosão — o código muda e o --aplica PARA sem gravar: mostre a lista nova ao dono.)"
  echo "   Linhas VAZIAS (NULL) em CAD cortado: $LG_NULOS_CORTADO no total. $VAZIAS_NA_LISTA delas (as de aviamento com planejada > 0, situação 'vazio') ESTÃO na lista acima e este script as resolve do mesmo jeito (grava a planejada: mantém o estoque de hoje)."
  echo "   As demais vazias (planejada 0, e toda de INSUMO 'a enviar') este script NÃO resolve: o dono digita 0 ou o número na tela, e o Passo 0 continua parando por elas."
  exit 0
fi

# =====================================================================================================================================
# --aplica
kit_trava_escrita "manter-estoque.sh"
echo "== LOSS GERAL — MANTER O ESTOQUE DE HOJE (ESCREVE em cad_aviamentos; uma transação) =="
echo "banco alvo: $(db_alvo_seguro "$DB")   |   modo: $(modo_atual)"
confere_conta_antiga_no_banco

BK="$(backup_recente)"
[ -n "$BK" ] || die "este script ESCREVE no banco e não guarda o valor anterior: ele EXIGE um backup CONFERIDO de menos de 6 h, do mesmo modo/alvo. Rode ./backup.sh e volte. Nada foi gravado."
confere_dump_do_backup "$BK" || die "o backup $BK não confere com o marcador (motivo acima): rode ./backup.sh de novo. Nada foi gravado."
echo "backup conferido (< 6 h): $BK"

PASTA="$BKP_RAIZ/manter-estoque-$STAMP"; mkdir "$PASTA" && chmod 700 "$PASTA"
lista_agora "$PASTA" "$PASTA/lista-antes.csv" "$PASTA/desfazer.sql"
confere_com_consulta_lossg
echo "lista de AGORA: N = $N_AGORA, CÓDIGO = $CODIGO_AGORA   (o dono viu o CÓDIGO $CODIGO_VISTO)"
if [ "$N_AGORA" -eq 0 ]; then echo "A lista está VAZIA: não há o que manter. Nada foi gravado."; exit 0; fi
if [ "$CODIGO_AGORA" != "$CODIGO_VISTO" ]; then
  echo
  echo "A LISTA MUDOU desde que o dono a viu (agora $N_AGORA linha(s), código $CODIGO_AGORA; ele viu o código $CODIGO_VISTO). NÃO gravei nada."
  echo "   A lista de agora está em $PASTA/lista-antes.csv. Mostre-a ao dono e peça uma NOVA decisão; se ele aprovar, rode:  ./manter-estoque.sh --aplica $CODIGO_AGORA"
  die "a lista de agora não é a que o dono aprovou (nada foi gravado)."
fi

# o UPDATE aprovado, extraído (sem alterar) do bloco comentado do arquivo PINADO; vira um CTE com RETURNING para contar as linhas gravadas
UPD="$(awk '/^-- UPDATE public\.cad_aviamentos ca/ { p = 1 } p { sub(/^-- ?/, ""); print } p && /;[[:space:]]*$/ { exit }' "$ROOT/$CONSULTA_MANTER")"
case "$UPD" in "UPDATE public.cad_aviamentos ca"*) ;; *) die "não achei o UPDATE aprovado no bloco comentado de $CONSULTA_MANTER (o arquivo mudou de forma?). Nada foi gravado." ;; esac
printf '%s' "$UPD" | grep -q 'SET quantidade_separar = ca.quantidade_enviar' || die "o UPDATE extraído de $CONSULTA_MANTER não é o aprovado (SET quantidade_separar = ca.quantidade_enviar). Nada foi gravado."
printf '%s' "$UPD" | grep -q "LIKE '%COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)%'" || die "o UPDATE extraído de $CONSULTA_MANTER não tem a trava de 'só enquanto a conta antiga vale'. Nada foi gravado."
case "$UPD" in *\;) UPD="${UPD%;}" ;; *) die "o UPDATE extraído não termina em ';'. Nada foi gravado." ;; esac

echo
echo "O QUE VAI ACONTECER (uma transação; tudo-ou-nada):"
echo "   - $N_AGORA linha(s) de aviamento de CAD cortado passam a ter \"a separar\" = a PLANEJADA (a baixa de estoque de hoje NÃO muda)."
echo "   - A Explosão/ficha desses cards passa a mostrar a SOMA que o estoque já baixava (ex.: 22 onde alguém digitou 16). Quem estiver com a Explosão aberta recebe o aviso de conflito."
echo "   - O kanban recalcula esses cards (a condição 'separar_enviar_preenchido' pode passar a valer; o card pode avançar sozinho)."
echo "   - Guardei a lista de ANTES e um desfazer.sql (o kit NÃO o roda) em $PASTA."
echo "   - Depois: ./passo0.sh e IMEDIATAMENTE ./ida.sh (enquanto a conta antiga vale, um Salvar da Explosão soma as linhas e a baixa sobe)."
echo "   Ninguém pode estar usando a Explosão agora."
ok=""; read -r -p "Digite MANTER-ESTOQUE-$N_AGORA para GRAVAR (qualquer outra coisa PARA; nada foi gravado): " ok || ok=""
[ "$ok" = "MANTER-ESTOQUE-$N_AGORA" ] || { echo "parado por você. Nada foi gravado."; exit 1; }

# SQL de aplicação, gerado em temporário (apagado na saída; fora do repositório). N e CÓDIGO entram como TEXTO já validado ([0-9]+ e [0-9a-f]{12}).
printf '%s' "$N_AGORA" | LC_ALL=C grep -Eq '^[0-9]+$' && printf '%s' "$CODIGO_AGORA" | LC_ALL=C grep -Eq '^[0-9a-f]{12}$' || die "N/CÓDIGO em formato inesperado. Nada foi gravado."
kit_temp_novo kit64-mantem-aplica; APLICA_SQL="$KIT_TEMP_NOVO"
{
  echo '\set ON_ERROR_STOP on'
  echo 'BEGIN;'
  echo "SET LOCAL lock_timeout = '2s';"
  echo 'LOCK TABLE public.cad_aviamentos IN SHARE ROW EXCLUSIVE MODE;'
  # (1) reconfere N e CÓDIGO JÁ SOB A TRAVA: ninguém grava em cad_aviamentos entre a conferência e o UPDATE
  cte_lista; echo "SELECT count(*)::text AS n_agora, $EXPR_COD AS codigo_agora FROM l"; echo '\gset'
  echo "SELECT (:'n_agora' = '$N_AGORA' AND :'codigo_agora' = '$CODIGO_AGORA') AS igual"; echo '\gset'
  echo '\if :igual'
  echo '\echo KIT: lista sob a trava = a que o dono aprovou'
  # (2) o UPDATE aprovado, com RETURNING para contar
  echo 'WITH u AS ('; echo "$UPD"; echo 'RETURNING ca.id'; echo ') SELECT count(*)::text AS n_gravadas FROM u'; echo '\gset'
  echo "\\echo KIT: linhas gravadas: :n_gravadas"
  # (3) a lista tem de ficar VAZIA (a baixa de hoje = a baixa nova em todas) e as gravadas = N
  cte_lista; echo 'SELECT count(*)::text AS n_restam FROM l'; echo '\gset'
  echo "SELECT (:'n_gravadas' = '$N_AGORA' AND :'n_restam' = '0') AS ok_final"; echo '\gset'
  echo '\if :ok_final'
  echo 'COMMIT;'
  echo '\echo KIT: COMMIT feito'
  echo '\else'
  echo 'ROLLBACK;'
  echo '\echo KIT: DESFEITO: o UPDATE não gravou exatamente N linhas ou a lista não ficou vazia; nada foi gravado'
  echo '\endif'
  echo '\else'
  echo 'ROLLBACK;'
  echo '\echo KIT: DESFEITO: a lista sob a trava NÃO é a que o dono aprovou (alguém gravou na Explosão); nada foi gravado'
  echo '\endif'
} > "$APLICA_SQL"
LOG="$PASTA/manter-estoque.log"
aplica_sql "$APLICA_SQL" "manter-estoque (UPDATE aprovado do Loss geral)" "$LOG"; rm -f "$LOG_ULTIMO"
if ! grep -q 'KIT: COMMIT feito' "$LOG"; then
  grep 'KIT: DESFEITO' "$LOG" | head -3 || true
  die "a transação foi DESFEITA: NADA foi gravado (motivo acima). Rode ./manter-estoque.sh --lista de novo, mostre a lista ao dono e tente outra vez. Log: $LOG"
fi
grep -E 'KIT:' "$LOG" | sed 's/^/   /' || true

echo
echo "== conferência: a consulta do Loss geral DEPOIS do UPDATE =="
lg="$(roda_lossg estrito)" || exit 1
IFS='|' read -r a b c d e f g h <<<"$lg"
echo "   baixa_mudaria = $d (tem de ser 0) | baixa_antiga = $e | baixa_nova = $f (têm de ser iguais) | nulos em CAD cortado = $c"
[ "$d" = "0" ] || die "baixa_mudaria deveria ser 0 e é $d: AVISE (não rode a ida). Log: $LOG"
[ "$e" = "$f" ] || die "baixa_antiga ($e) ≠ baixa_nova ($f) depois do UPDATE: AVISE (não rode a ida). Log: $LOG"
echo
echo "FEITO: $N_AGORA linha(s) gravadas (a baixa de estoque não mudou). Lista de antes: $PASTA/lista-antes.csv | desfazer (NÃO rodado): $PASTA/desfazer.sql | log: $LOG"
if [ "$c" != "0" ]; then
  echo "AVISO: ainda há $c linha(s) VAZIA(S) (NULL) em CAD cortado que este script NÃO resolve (planejada 0, ou insumo): o Passo 0 continua PARANDO por elas até o dono decidir o que digitar (0 ou o número), na tela."
  echo "   Resolva isso na tela e então rode ./passo0.sh e ./ida.sh, sem demora (a conta antiga ainda vale no banco: um Salvar da Explosão agora soma as linhas)."
else
  echo "AGORA, sem demora:  ./passo0.sh   e depois   ./ida.sh   (a conta antiga ainda vale no banco: um Salvar da Explosão agora soma as linhas)."
fi
