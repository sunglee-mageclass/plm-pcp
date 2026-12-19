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
# DESFAZER: o --aplica prepara `desfazer-NAO-USAR.sql` e SÓ o renomeia para `desfazer.sql` DEPOIS de o COMMIT estar confirmado (execução recusada, desfeita ou sem confirmação não deixa arquivo que pareça válido: ele
# apagaria valor digitado por gente). O arquivo é uma transação (BEGIN/COMMIT), PARA sozinho se a 440000 já estiver no banco (devolver os valores MUDARIA a baixa) e só devolve a linha que AINDA tem o valor que o kit
# gravou (a que alguém mudou depois NÃO é tocada e é listada). Se a conexão cair no COMMIT, o script RELÊ o banco e diz a verdade (gravou / não gravou / incerto); a pasta de cada execução tem um STATUS e nada de uma
# execução sobrescreve o arquivo de outra. O kit NÃO roda o desfazer (é com o controlador, com a liberação do dono).
# Efeitos que o dono precisa saber ANTES: (1) a Explosão e a ficha desses cards passam a mostrar a SOMA que o estoque já baixava (ex.: 22 onde a pessoa digitou 16); (2) sobe o rev colaborativo do CAD (quem estiver com a Explosão aberta recebe o
# aviso de conflito e recarrega); (3) o card entra na fila de recálculo do kanban (a condição `separar_enviar_preenchido` pode passar a valer: o card pode avançar sozinho); (4) o UPDATE não guarda o valor anterior: o kit salva a lista de ANTES
# (lista-antes.csv) e um desfazer.sql (que o kit NÃO roda; só depois do COMMIT confirmado) na pasta manter-estoque-<data>, e o backup do pg_dump é a rede de segurança.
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

# lista_agora <pasta-de-saida> <arquivo-csv> [<arquivo-pares>]: UMA transação READ ONLY (REPEATABLE READ: CSV, resumo e pares saem da MESMA fotografia). Define N_AGORA e CODIGO_AGORA.
# <arquivo-pares> = 1 linha por linha da lista: ('<uuid>'::uuid, <a_separar de ANTES>::numeric, <planejada = o que o kit grava>::numeric) — é a matéria-prima do desfazer e da conferência depois de uma queda.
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
      echo "SELECT format('(%L::uuid, %s::numeric, %s::numeric)', linha_id, coalesce(a_separar::text, 'NULL'), coalesce(planejada::text, 'NULL')) FROM l ORDER BY linha_id;"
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

# ---- DESFAZER, STATUS e "a verdade do banco" (re-revisão: a execução recusada/caída não pode deixar um desfazer que apagaria valor digitado por gente) ----
# STATUS de cada pasta manter-estoque-<data> (1 linha: "<estado> <data>"): recusado (não chegou a gravar) | tentando (o UPDATE foi mandado; o script ainda não viu o resultado) | gravou | nao-gravou | incerto.
grava_status() { printf '%s %s\n' "$2" "$(date '+%Y-%m-%d %H:%M:%S')" > "$1/STATUS"; }
le_status() { { head -1 "$1/STATUS" 2>/dev/null || true; } | cut -d' ' -f1; }

# gera_desfazer <pasta-da-execução> <arquivo-a-escrever>: transação (BEGIN/COMMIT) que devolve o "a separar" ao valor de ANTES, linha a linha, SÓ onde o valor ainda é o que o kit gravou; PARA se a 440000 já está no banco.
gera_desfazer() {
  local pasta="$1" dest="$2"
  {
    echo "-- DESFAZER do manter-estoque.sh — pasta $(basename "$pasta")"
    cat <<'CAB'
-- O QUE FAZ: devolve cad_aviamentos.quantidade_separar das linhas que o --aplica gravou ao valor que elas tinham ANTES (vazio ou 0). Uma transação só (BEGIN/COMMIT). O kit NÃO roda este arquivo.
-- QUANDO: SÓ com a liberação do dono e SÓ ANTES da ida (antes da 440000). Se a 440000 já estiver no banco, este arquivo PARA sem mudar nada (devolver os valores MUDARIA a baixa de estoque).
-- SÓ DEVOLVE A LINHA QUE AINDA TEM O VALOR QUE O KIT GRAVOU: se alguém digitou outro valor depois, a linha NÃO é tocada e aparece como "NAO TOCADA" nas mensagens (decida com o dono o que fazer com ela).
-- Este arquivo só vale se a pasta tem STATUS "gravou": o kit só lhe dá o nome desfazer.sql DEPOIS de o COMMIT estar confirmado (antes disso ele se chama desfazer-NAO-USAR.sql e não deve ser rodado).
-- Rodar: pelo controlador, com a URL do banco do jeito do kit (arquivo ~/.sistrama/producao-db-url, nunca digitada na linha de comando), com ninguém usando a Explosão.
-- Efeito colateral igual ao do UPDATE: sobe o rev do CAD, entra na fila do kanban, registra em estoque_mov_log/audit_log.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '2s';
LOCK TABLE public.cad_aviamentos IN SHARE ROW EXCLUSIVE MODE;
DO $kit$
DECLARE
  r record;
  n_volta int := 0;
  n_fora int := 0;
BEGIN
  IF pg_get_functiondef('public._estoque_aviamento_core(uuid)'::regprocedure) NOT LIKE '%COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)%' THEN
    RAISE EXCEPTION 'desfazer_manter_estoque: a conta NOVA de estoque (a 440000) ja esta no banco; devolver estes valores MUDARIA a baixa. Nada foi alterado.';
  END IF;
  FOR r IN SELECT * FROM (VALUES
CAB
    sed '$!s/$/,/' "$pasta/pares-antes.txt"
    cat <<'RODAPE'
  ) AS v(id, antes, gravado) LOOP
    UPDATE public.cad_aviamentos SET quantidade_separar = r.antes WHERE id = r.id AND quantidade_separar IS NOT DISTINCT FROM r.gravado;
    IF FOUND THEN
      n_volta := n_volta + 1;
    ELSE
      n_fora := n_fora + 1;
      RAISE NOTICE 'NAO TOCADA (o valor mudou depois do kit ou a linha nao existe mais): %', r.id;
    END IF;
  END LOOP;
  RAISE NOTICE 'desfazer_manter_estoque: % linha(s) devolvida(s); % NAO tocada(s)', n_volta, n_fora;
END
$kit$;
COMMIT;
RODAPE
  } > "$dest"
}

# verdade_pasta <pasta>: RELÊ o banco e compara com os pares da execução. Define VERDADE = gravou (todas as N linhas têm o valor do kit) | nao_gravou (todas ainda têm o valor de antes) | incerto | ilegivel, e V_N/V_G/V_A.
# ANTES de ler ela ESPERA o COMMIT que ainda esteja pendente: a execução que caiu pode ter deixado no servidor uma transação ainda aberta (ela segura a trava SHARE ROW EXCLUSIVE da tabela até o COMMIT/ROLLBACK).
# A releitura pega a trava SHARE da tabela (conflita com essa) com espera MÁXIMA CURTA ($ESPERA_COMMIT_S s): quando a trava vem, a transação anterior já terminou e a leitura vê o resultado FINAL. Se a espera estoura (a sessão
# anterior segue viva e ainda segura a tabela), a releitura NÃO conclui nada: VERDADE = ilegivel (quem chama trata como "incerto": nunca "nada foi gravado", e o desfazer-NAO-USAR.sql NÃO é apagado). Só leitura de dado: a trava dura ms.
ESPERA_COMMIT_S="${KIT_ESPERA_COMMIT_S:-8}"; case "$ESPERA_COMMIT_S" in ""|*[!0-9]*|0) ESPERA_COMMIT_S=8 ;; esac
verdade_pasta() {
  local pasta="$1" sql out vals r
  VERDADE="ilegivel"; V_N=""; V_G=""; V_A=""
  [ -s "$pasta/pares-antes.txt" ] || return 0
  kit_temp_novo kit64-mantem-verdade; sql="$KIT_TEMP_NOVO"; kit_temp_novo kit64-mantem-verdade-saida; out="$KIT_TEMP_NOVO"
  vals="$(sed '$!s/$/,/' "$pasta/pares-antes.txt")"
  {
    echo 'BEGIN;'
    echo "SET LOCAL lock_timeout = '${ESPERA_COMMIT_S}s';"
    echo 'LOCK TABLE public.cad_aviamentos IN SHARE MODE;'
    printf '\\pset format unaligned\n\\pset tuples_only on\n\\o %s\n' "'$out'"
    echo 'WITH v(id, antes, gravado) AS (VALUES'; echo "$vals"; echo ')'
    echo "SELECT 'N=' || (SELECT count(*) FROM v) || ' G=' || (SELECT count(*) FROM v JOIN public.cad_aviamentos ca ON ca.id = v.id WHERE ca.quantidade_separar IS NOT DISTINCT FROM v.gravado) || ' A=' || (SELECT count(*) FROM v JOIN public.cad_aviamentos ca ON ca.id = v.id WHERE ca.quantidade_separar IS NOT DISTINCT FROM v.antes);"
    printf '\\o\n'
    echo 'ROLLBACK;'
  } > "$sql"
  psql -X -q -v ON_ERROR_STOP=1 -f "$sql" > /dev/null 2>&1 || return 0
  r="$(head -1 "$out" 2>/dev/null | tr -d ' \r')"
  printf '%s' "$r" | LC_ALL=C grep -Eq '^N=[0-9]+G=[0-9]+A=[0-9]+$' || return 0
  V_N="${r#N=}"; V_N="${V_N%%G=*}"; V_G="${r#*G=}"; V_G="${V_G%%A=*}"; V_A="${r##*A=}"
  if [ "$V_N" -gt 0 ] && [ "$V_G" = "$V_N" ]; then VERDADE="gravou"
  elif [ "$V_G" = "0" ] && [ "$V_A" = "$V_N" ]; then VERDADE="nao_gravou"
  else VERDADE="incerto"; fi
}

# checa_pastas_pendentes <pode-completar 0|1> [<pasta-a-ignorar>]: execuções ANTERIORES cujo STATUS ficou "tentando"/"incerto" (o script caiu ou foi morto na hora de gravar). RELÊ o banco e DIZ a verdade; nunca apaga nem
# sobrescreve arquivo de outra execução. Com <pode-completar>=1 (só no --aplica), se a verdade for "gravou" dá o nome final desfazer.sql ao desfazer-NAO-USAR.sql dessa pasta e marca o STATUS "gravou".
PENDENTES=0; ACHADOS=0
checa_pastas_pendentes() {
  local pode="$1" ign="${2:-}" d st
  PENDENTES=0; ACHADOS=0
  for d in "$BKP_RAIZ"/manter-estoque-*; do
    [ -d "$d" ] || continue
    [ "$d" != "$ign" ] || continue
    st="$(le_status "$d")"
    case "$st" in tentando|incerto) ;; *) continue ;; esac
    PENDENTES=$((PENDENTES + 1)); ACHADOS=$((ACHADOS + 1))
    echo
    echo "ATENÇÃO — uma execução ANTERIOR do --aplica não terminou limpa (pasta $d, STATUS '$st': a conexão caiu ou o script foi interrompido na hora de gravar). RELI o banco:"
    verdade_pasta "$d"
    case "$VERDADE" in
      gravou)
        echo "   => ELA GRAVOU: as $V_N linha(s) daquela execução JÁ têm o valor que o kit grava. NÃO é verdade que 'nada foi gravado'."
        if [ "$pode" = "1" ] && [ -f "$d/desfazer-NAO-USAR.sql" ] && [ ! -e "$d/desfazer.sql" ]; then
          mv "$d/desfazer-NAO-USAR.sql" "$d/desfazer.sql"; grava_status "$d" gravou; PENDENTES=$((PENDENTES - 1))
          echo "   O desfazer dela agora é $d/desfazer.sql (STATUS atualizado para 'gravou'; só vale ANTES da ida, com a liberação do dono; o kit NÃO o roda)."
        else
          echo "   O desfazer dela está em $d como desfazer-NAO-USAR.sql (leia o cabeçalho). O nome final desfazer.sql o kit dá quando você rodar ./manter-estoque.sh --aplica <CÓDIGO> (com a lista vazia ele só relê o banco e completa o STATUS; exige backup < 6 h) — ou avise o controlador."
        fi ;;
      nao_gravou)
        echo "   => ELA NÃO GRAVOU: as $V_N linha(s) daquela execução continuam com o valor de ANTES."
        if [ "$pode" = "1" ]; then rm -f "$d/desfazer-NAO-USAR.sql"; grava_status "$d" nao-gravou; PENDENTES=$((PENDENTES - 1)); echo "   (STATUS dela atualizado para 'nao-gravou'; o arquivo desfazer-NAO-USAR.sql dela foi retirado.)"; fi ;;
      incerto)
        echo "   => NÃO FECHA: das $V_N linha(s) daquela execução, $V_G têm o valor que o kit grava, $V_A têm o valor de antes e as outras têm outro valor (alguém mexeu depois, ou a linha sumiu)."
        echo "      NÃO rode a ida nem tente de novo: avise o controlador. O arquivo desfazer-NAO-USAR.sql dela fica na pasta, sem uso." ;;
      *)
        echo "   => não consegui reler o banco agora (conexão? ou a execução anterior ainda segura a tabela por mais de ${ESPERA_COMMIT_S}s, com o COMMIT por terminar). Não conclua que 'nada foi gravado': rode ./manter-estoque.sh --lista de novo daqui a um minuto ou avise o controlador." ;;
    esac
  done
}

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"

# =====================================================================================================================================
if [ "$MODO" = "lista" ]; then
  PASTA="$BKP_RAIZ/lossg-lista-$STAMP"; mkdir "$PASTA" || die "não consegui criar a pasta $PASTA (já existe? rode de novo em 1 segundo)"; chmod 700 "$PASTA"
  echo "== LOSS GERAL — a lista das linhas cuja baixa de estoque MUDARIA (só leitura) =="
  confere_conta_antiga_no_banco
  lista_agora "$PASTA" "$PASTA/lista.csv"
  confere_com_consulta_lossg
  echo "banco alvo: $(db_alvo_seguro "$DB")"
  echo
  echo "N = $N_AGORA linha(s) de aviamento de CAD já cortado   |   CÓDIGO DA LISTA = $CODIGO_AGORA"
  echo "Lista COMPLETA (leve ao dono; GUARDE: é a prova do que ele viu): $PASTA/lista.csv"
  checa_pastas_pendentes 0
  if [ "$N_AGORA" -eq 0 ]; then
    echo
    if [ "$ACHADOS" -gt 0 ]; then echo "A lista de AGORA está vazia, mas veja acima o que a execução anterior do --aplica fez (ela pode ter gravado). (O Passo 0 pode ainda parar por linhas VAZIAS em CAD cortado: $LG_NULOS_CORTADO.)"
    else echo "Nenhuma linha muda a baixa: NÃO há o que manter. (O Passo 0 pode ainda parar por linhas VAZIAS em CAD cortado: $LG_NULOS_CORTADO.)"; fi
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

PASTA="$BKP_RAIZ/manter-estoque-$STAMP"; mkdir "$PASTA" || die "não consegui criar a pasta $PASTA (já existe? rode de novo em 1 segundo). Nada foi gravado."; chmod 700 "$PASTA"
grava_status "$PASTA" recusado   # vale até o UPDATE ser mandado: recusa, lista vazia, palavra errada, qualquer PARE antes da gravação
lista_agora "$PASTA" "$PASTA/lista-antes.csv" "$PASTA/pares-antes.txt"
confere_com_consulta_lossg
echo "lista de AGORA: N = $N_AGORA, CÓDIGO = $CODIGO_AGORA   (o dono viu o CÓDIGO $CODIGO_VISTO)"
if [ "$N_AGORA" -eq 0 ]; then
  rm -f "$PASTA/pares-antes.txt"
  checa_pastas_pendentes 1 "$PASTA"
  ULT=""
  for d in "$BKP_RAIZ"/manter-estoque-*; do
    if [ -d "$d" ] && [ "$d" != "$PASTA" ] && [ "$(le_status "$d")" = "gravou" ]; then ULT="$d"; fi
  done
  if [ -n "$ULT" ]; then echo "Obs.: a execução anterior mais recente que GRAVOU está em $ULT (STATUS gravou; o desfazer dela está lá, só vale ANTES da ida)."; fi
  echo
  if [ "$ACHADOS" -gt 0 ]; then echo "A lista de agora está VAZIA e ESTA execução não gravou nada (acima: o que a execução anterior fez — não é verdade que 'nada foi gravado' se ela gravou)."
  else echo "A lista está VAZIA: não há o que manter. Esta execução não gravou nada."; fi
  exit 0
fi
if [ "$CODIGO_AGORA" != "$CODIGO_VISTO" ]; then
  rm -f "$PASTA/pares-antes.txt"
  echo
  echo "A LISTA MUDOU desde que o dono a viu (agora $N_AGORA linha(s), código $CODIGO_AGORA; ele viu o código $CODIGO_VISTO). NÃO gravei nada."
  echo "   A lista de agora está em $PASTA/lista-antes.csv. Mostre-a ao dono e peça uma NOVA decisão; se ele aprovar, rode:  ./manter-estoque.sh --aplica $CODIGO_AGORA"
  die "a lista de agora não é a que o dono aprovou (nada foi gravado)."
fi
checa_pastas_pendentes 1 "$PASTA"
if [ "$PENDENTES" -gt 0 ]; then
  rm -f "$PASTA/pares-antes.txt"
  die "há execução ANTERIOR sem desfecho claro (acima) e a lista de agora não está vazia: NÃO gravei nada. Avise o controlador antes de qualquer nova gravação."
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
echo "   - Guardo a lista de ANTES e preparo o desfazer em $PASTA; o desfazer só ganha o nome desfazer.sql DEPOIS de o COMMIT estar confirmado (o kit NÃO o roda)."
echo "   - Depois: ./passo0.sh e IMEDIATAMENTE ./ida.sh (enquanto a conta antiga vale, um Salvar da Explosão soma as linhas e a baixa sobe)."
echo "   Ninguém pode estar usando a Explosão agora."
ok=""; read -r -p "Digite MANTER-ESTOQUE-$N_AGORA para GRAVAR (qualquer outra coisa PARA; nada foi gravado): " ok || ok=""
[ "$ok" = "MANTER-ESTOQUE-$N_AGORA" ] || { rm -f "$PASTA/pares-antes.txt"; echo "parado por você. Nada foi gravado."; exit 1; }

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
# o desfazer é PREPARADO agora, mas com nome que avisa (desfazer-NAO-USAR.sql): só vira desfazer.sql depois do COMMIT confirmado (pelo log ou, se a conexão cair, relendo o banco)
gera_desfazer "$PASTA" "$PASTA/desfazer-NAO-USAR.sql"
grava_status "$PASTA" tentando
# a aplicação roda numa subshell: se a conexão cair (ou o aplica_sql der PARE), o controle VOLTA aqui e o script relê o banco para dizer a verdade, em vez de morrer sem saber se gravou
if ( aplica_sql "$APLICA_SQL" "manter-estoque (UPDATE aprovado do Loss geral)" "$LOG"; rm -f "$LOG_ULTIMO" ); then APLICOU=1; else APLICOU=0; fi
if grep -q 'KIT: COMMIT feito' "$LOG" 2>/dev/null; then
  :   # o log mostra o COMMIT: gravou (mesmo que a conexão tenha caído depois dele)
elif [ "$APLICOU" = "1" ]; then
  # terminou sem erro e sem COMMIT: a transação foi DESFEITA pelo próprio SQL (lista mudou sob a trava, ou N/lista não fecharam)
  grep 'KIT: DESFEITO' "$LOG" | head -3 || true
  rm -f "$PASTA/desfazer-NAO-USAR.sql" "$PASTA/pares-antes.txt"; grava_status "$PASTA" nao-gravou
  die "a transação foi DESFEITA: NADA foi gravado (motivo acima). Rode ./manter-estoque.sh --lista de novo, mostre a lista ao dono e tente outra vez. Log: $LOG"
else
  echo
  echo "== a gravação NÃO terminou normalmente (veja a mensagem acima). Vou RELER o banco para saber se o UPDATE valeu =="
  verdade_pasta "$PASTA"
  case "$VERDADE" in
    gravou)
      echo "   => GRAVOU: as $V_N linha(s) JÁ têm o valor que o kit grava (o COMMIT chegou ao banco: antes da queda, ou terminou durante a espera desta releitura). Sigo para a conferência."
      echo "KIT: COMMIT confirmado pela releitura do banco (a conexão caiu depois dele)" >> "$LOG" ;;
    nao_gravou)
      rm -f "$PASTA/desfazer-NAO-USAR.sql" "$PASTA/pares-antes.txt"; grava_status "$PASTA" nao-gravou
      die "RELI o banco: as $V_N linha(s) continuam com o valor de ANTES = NADA foi gravado. Rode ./manter-estoque.sh --lista de novo, mostre a lista ao dono e tente outra vez. Log: $LOG" ;;
    incerto)
      grava_status "$PASTA" incerto
      die "RELI o banco e os números NÃO fecham: das $V_N linha(s), $V_G têm o valor que o kit grava, $V_A têm o valor de antes e as outras têm outro valor. NÃO rode a ida nem tente de novo: avise o controlador. O desfazer-NAO-USAR.sql fica em $PASTA, sem uso. Log: $LOG" ;;
    *)
      grava_status "$PASTA" incerto
      die "não consegui reler o banco para saber se gravou (conexão? ou a execução que caiu ainda segura a tabela, com o COMMIT por terminar: esperei ${ESPERA_COMMIT_S}s). Resultado INCERTO: NÃO conclua que 'nada foi gravado', NÃO rode a ida e NÃO apague o desfazer-NAO-USAR.sql: rode ./manter-estoque.sh --lista daqui a um minuto (ele relê e diz a verdade sobre esta execução, pasta $PASTA) ou avise o controlador." ;;
  esac
fi
# COMMIT confirmado (pelo log ou pela releitura): AGORA o desfazer ganha o nome final
mv "$PASTA/desfazer-NAO-USAR.sql" "$PASTA/desfazer.sql"; grava_status "$PASTA" gravou
grep -E 'KIT:' "$LOG" | sed 's/^/   /' || true

echo
echo "== conferência: a consulta do Loss geral DEPOIS do UPDATE =="
lg="$(roda_lossg estrito)" || exit 1
IFS='|' read -r a b c d e f g h <<<"$lg"
echo "   baixa_mudaria = $d (tem de ser 0) | baixa_antiga = $e | baixa_nova = $f (têm de ser iguais) | nulos em CAD cortado = $c"
[ "$d" = "0" ] || die "baixa_mudaria deveria ser 0 e é $d: AVISE (não rode a ida). Log: $LOG"
[ "$e" = "$f" ] || die "baixa_antiga ($e) ≠ baixa_nova ($f) depois do UPDATE: AVISE (não rode a ida). Log: $LOG"
echo
echo "FEITO: $N_AGORA linha(s) gravadas (a baixa de estoque não mudou). Lista de antes: $PASTA/lista-antes.csv | desfazer (SÓ antes da ida, com liberação do dono; o kit NÃO o roda): $PASTA/desfazer.sql | log: $LOG"
if [ "$c" != "0" ]; then
  echo "AVISO: ainda há $c linha(s) VAZIA(S) (NULL) em CAD cortado que este script NÃO resolve (planejada 0, ou insumo): o Passo 0 continua PARANDO por elas até o dono decidir o que digitar (0 ou o número), na tela."
  echo "   Resolva isso na tela e então rode ./passo0.sh e ./ida.sh, sem demora (a conta antiga ainda vale no banco: um Salvar da Explosão agora soma as linhas)."
else
  echo "AGORA, sem demora:  ./passo0.sh   e depois   ./ida.sh   (a conta antiga ainda vale no banco: um Salvar da Explosão agora soma as linhas)."
fi
