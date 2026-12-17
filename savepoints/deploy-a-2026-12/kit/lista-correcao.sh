#!/usr/bin/env bash
# DEPLOY A — LISTA DA CORREÇÃO ÚNICA DA GRADE (SÓ LEITURA). Gera os arquivos que o dono aprova (pelo painel) ANTES de a correção rodar.
# A lista só vale DEPOIS de 175000 + 176000 + o autor (`_e1_autor_preencher_rodar`): o `antes_md5` de cada card muda com qualquer gravação (inclusive o autor), e a correção PULA o card que mudou
# depois da aprovação (Ruling 70). Se o dono reabrir o custo de um card (decisão dele, Ruling 101), isso vem ANTES de gerar a lista (muda o hash).
# Tudo aqui é só leitura (PGOPTIONS default_transaction_read_only=on: o servidor RECUSA qualquer escrita).
#   ./lista-correcao.sh              gera a pasta $BKP_RAIZ/correcao-AAAAMMDD-HHMMSS/ com lista.txt (a lista inteira, em português: resumo, efeitos, cards), linhas.txt (o ARQUIVO CANÔNICO: uma linha
#                                    por card ELEGÍVEL, ordenada), e imprime o resumo, o HASH e o N. O dono aprova linha a linha (pode aprovar PARTE: apague as linhas que ele NÃO aprovou do linhas.txt).
#   ./lista-correcao.sh --hash ARQ   imprime "<hash> <n>" de um linhas.txt (o inteiro ou o editado pelo dono) — o hash que o ida.sh pede para rodar.
# Saída final (uma por linha, para o ida.sh ler): CORRECAO_DIR <pasta> / CORRECAO_HASH <md5> / CORRECAO_N <n>.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

hash_do_arquivo() {   # $1 = linhas.txt  ->  "<hash> <n>" (calculado PELO BANCO, com a MESMA função que a correção usa)
  local arq="$1" sql
  [ -f "$arq" ] || die "arquivo não existe: $arq"
  if grep -q 'kitlista' "$arq"; then die "o arquivo $arq tem o texto proibido kitlista"; fi
  kit_temp_novo kitA-hash; sql="$KIT_TEMP_NOVO"   # (registrado: some mesmo se o script for interrompido)
  {
    printf '%s\n' "SELECT public._e1_correcao_hash(coalesce(jsonb_agg(l ORDER BY l COLLATE \"C\"), '[]'::jsonb)) || ' ' || count(*)"
    printf '%s\n' "  FROM regexp_split_to_table(\$kitlista\$"
    cat "$arq"
    printf '%s\n' "\$kitlista\$, E'\\n') AS l WHERE l <> '';"
  } > "$sql"
  PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -f "$sql" || { rm -f "$sql"; die "não consegui calcular o hash da lista (a 170000 está aplicada?)"; }
  rm -f "$sql"
}

db_init
case "${1:-}" in
  --hash) [ -n "${2:-}" ] || die "uso: ./lista-correcao.sh --hash <linhas.txt>"; hash_do_arquivo "$2"; exit 0 ;;
  "") ;;
  *) die "uso: ./lista-correcao.sh [--hash <linhas.txt>]" ;;
esac
[ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"
confere_file_pin "$LISTA_CORRECAO_SQL"

# a lista só existe depois da 170000; só vale depois da 175000+176000 (o antes_md5 leva as 4 colunas novas)
EST="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST"; die "não consegui ler o estado do banco"; }
for k in 170000 175000 176000; do
  [ "$(resultado "$EST" "m$k")" = "DEPOIS" ] || die "a migration $(nome_mig "$k") não está DEPOIS ($(resultado "$EST" "m$k")): a lista da correção só vale depois da 170000 + 175000 + 176000 (e do autor). Rode ./ida.sh."
done

PASTA="$BKP_RAIZ/correcao-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
[ ! -e "$PASTA" ] || die "$PASTA já existe (rode de novo em 1 segundo)"
mkdir "$PASTA" && chmod 700 "$PASTA"

echo ">>> a lista inteira (só leitura) -> $PASTA/lista.txt"
PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -f "$ROOT/$LISTA_CORRECAO_SQL" > "$PASTA/lista.txt" || die "a consulta da lista falhou (a 170000 está aplicada?)"
echo ">>> o arquivo canônico (uma linha por card ELEGÍVEL) -> $PASTA/linhas.txt"
PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 \
  -c 'SELECT linha FROM public._e1_correcao_lista() WHERE elegivel ORDER BY linha COLLATE "C"' > "$PASTA/linhas.txt" || die "a consulta das linhas canônicas falhou"
HN="$(hash_do_arquivo "$PASTA/linhas.txt")"
HASH="${HN% *}"; N="${HN#* }"
# confere com o hash que a própria consulta da lista imprime (seção 6): o arquivo canônico tem de dar o MESMO
HASH_LISTA="$(awk '/^######## 6\)/{f=1; next} f && NF {print $1; exit}' "$PASTA/lista.txt")"
[ -z "$HASH_LISTA" ] || [ "$HASH_LISTA" = "$HASH" ] || die "o hash do linhas.txt ($HASH) não bate com o da seção 6 da lista ($HASH_LISTA): alguém gravou entre as duas leituras (rode de novo)"
chmod 600 "$PASTA"/*

echo
echo "================ RESUMO DA LISTA (seções 1 a 3 do lista.txt) ================"
awk '/^######## 4\)/{exit} /^(Pager usage|Null display|Output format|Field separator)/{next} /^(BEGIN|SET)$/{next} {print}' "$PASTA/lista.txt" | cut -c1-230
echo "============================================================================="
echo "Cards ELEGÍVEIS (a correção trata): $N   |   HASH da lista: $HASH"
echo "Arquivos: $PASTA/lista.txt (inteira) e $PASTA/linhas.txt (o que o dono aprova; pode aprovar PARTE: apague as linhas que ele não aprovou e rode  ./lista-correcao.sh --hash <arquivo>  para o novo hash)."
echo "CORRECAO_DIR $PASTA"
echo "CORRECAO_HASH $HASH"
echo "CORRECAO_N $N"
