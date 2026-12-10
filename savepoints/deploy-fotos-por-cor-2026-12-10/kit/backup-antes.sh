#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR (10/dez) — BACKUP ANTES DA IDA (só leitura em produção). Quem roda: o DONO.
# Gera uma pasta NOVA (nunca sobrescreve) em ~/backup-fotos-por-cor-1012/AAAAMMDD-HHMMSS/ com:
#  1) modelo_variante_fotos-dados.csv  — os DADOS da tabela das fotos por cor (COPY ... TO STDOUT, dentro de uma transação READ ONLY). Esta entrega só cria
#     2 funções e NÃO mexe em nenhuma linha dela: o arquivo é a rede de segurança de quem tem medo (volta manual de dado: \copy ... FROM ... CSV HEADER).
#  2) funcoes-antes.sql — o texto EXATO (pg_get_functiondef) das 3 funções de foto por cor que já existem (e que a entrega NÃO toca), com o md5 do prosrc no cabeçalho;
#  3) funcoes-acl.txt   — o proacl de TODAS as funções "*foto*" (antes da ida: as 2 novas ainda não existem);
#  4) indice-uq_mvf_variante.sql — o pg_get_indexdef do índice que a nova função usa no ON CONFLICT.
# O storage (bucket "modelos") NÃO é tocado por esta entrega: não há backup de arquivos. A pasta tem DADO DE PRODUÇÃO: só você lê (chmod 700/600).
# Rerodar NÃO apaga o anterior: o 1º backup (antes de qualquer ida) é o ANTES verdadeiro.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
OUT="$BKP_RAIZ/$(date +%Y%m%d-%H%M%S)"
[ ! -e "$OUT" ] || die "$OUT já existe (rode de novo em 1 segundo)"
mkdir "$OUT" && chmod 700 "$OUT"
falhou() { rm -f "$OUT"/* 2>/dev/null || true; rmdir "$OUT" 2>/dev/null || true; die "$1 (nada foi aplicado em produção; apaguei os arquivos parciais e a pasta)"; }

echo ">>> 1/4 dados de modelo_variante_fotos (psql, transação READ ONLY) -> $OUT/modelo_variante_fotos-dados.csv"
psql "$DB" -X -q -v ON_ERROR_STOP=1 \
  -c "BEGIN TRANSACTION READ ONLY" \
  -c "COPY (SELECT * FROM public.modelo_variante_fotos ORDER BY id) TO STDOUT WITH (FORMAT csv, HEADER true)" \
  -c "ROLLBACK" > "$OUT/modelo_variante_fotos-dados.csv" || falhou "falhou o passo 1 (tabela ausente? conexão?)"
LINHAS=$(( $(wc -l < "$OUT/modelo_variante_fotos-dados.csv") - 1 ))
NTAB="$(psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.modelo_variante_fotos")" || falhou "falhou a contagem da tabela"
if [ "$LINHAS" -eq "$NTAB" ]; then
  echo "OK $NTAB linha(s) de dados salvas."
else
  echo "AVISO: o CSV tem $LINHAS linha(s) de dados e a tabela tem $NTAB agora (alguém gravou foto entre as duas leituras, ou há quebra de linha em algum campo). Se for gravação concorrente, rode de novo."
fi

echo ">>> 2/4 texto das 3 funções antigas (só SELECT) -> $OUT/funcoes-antes.sql"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5(prosrc)=' || md5(p.prosrc) || ' md5(def)=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (
  to_regprocedure('public._modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)'),
  to_regprocedure('public.modelo_variante_foto_salvar(uuid,uuid,uuid,uuid,uuid,text)'),
  to_regprocedure('public.modelo_variante_fotos_listar(uuid)'))
ORDER BY p.proname" > "$OUT/funcoes-antes.sql" || falhou "falhou o passo 2"
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq 3 ] || { mv "$OUT/funcoes-antes.sql" "$OUT/INCOMPLETO-funcoes-antes.sql"; die "BACKUP INCOMPLETO: achei $N de 3 funções (renomeei para $OUT/INCOMPLETO-funcoes-antes.sql). Nada foi aplicado."; }
for par in "_modelo_variante_foto_salvar_core:$MD5_SALVAR_CORE" "modelo_variante_foto_salvar:$MD5_SALVAR" "modelo_variante_fotos_listar:$MD5_LISTAR"; do
  nome="${par%%:*}"; md="${par#*:}"
  grep -q -E "^-- (public\.)?${nome}\(.*\) md5\(prosrc\)=${md} " "$OUT/funcoes-antes.sql" \
    || echo "AVISO: o md5(prosrc) de $nome no backup NÃO é o esperado ($md): o Passo 0 vai PARAR por isso (a cópia local estava defasada)."
done
echo "OK 3 funções, $(wc -l < "$OUT/funcoes-antes.sql") linhas."

echo ">>> 3/4 ACL de todas as funções *foto* -> $OUT/funcoes-acl.txt"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT p.oid::regprocedure::text || ' | proacl=' || coalesce(p.proacl::text, 'NULL') || ' | secdef=' || p.prosecdef::text || ' | config=' || coalesce(p.proconfig::text, 'NULL')
FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ILIKE '%foto%' ORDER BY 1" > "$OUT/funcoes-acl.txt" || falhou "falhou o passo 3"
echo "OK $(wc -l < "$OUT/funcoes-acl.txt") função(ões) *foto*."

echo ">>> 4/4 índice uq_mvf_variante -> $OUT/indice-uq_mvf_variante.sql"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "SELECT pg_get_indexdef(to_regclass('public.uq_mvf_variante')) || ';'" > "$OUT/indice-uq_mvf_variante.sql" || falhou "falhou o passo 4"
grep -q 'CREATE UNIQUE INDEX' "$OUT/indice-uq_mvf_variante.sql" || falhou "o índice uq_mvf_variante não existe (a 20261206100000 não está no ar?)"
echo "OK $(cut -c1-150 "$OUT/indice-uq_mvf_variante.sql")"

chmod 600 "$OUT"/* 2>/dev/null || true
ls -la "$OUT"
echo "ATENÇÃO: a pasta $OUT tem DADO DE PRODUÇÃO (só você lê). NÃO apague $BKP_RAIZ agora: ainda há deploys na fila (tecido por mês, preço do conjunto etc.)."
