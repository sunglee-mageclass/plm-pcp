-- DEPLOY A2 (63º) — LOSS do tecido (migrations 20261231370000_loss_tecido_compra + 20261231375000_loss_plano_no_cad; as migrations vêm da lista do lib-kit: CHAVES_BASE + CHAVES_IDA) — PASSO 0 (SÓ LEITURA).
-- Rodar:  ./passo0.sh   (o passo0.sh lê a URL de ~/.sistrama/producao-db-url, confere o git e passa os pinos pelo -v pins=...)
--   psql -X -q -v ON_ERROR_STOP=1 -v "pins=$(pins_blob)" -v "nmig=$N_TODAS" -v "ida_keys=$CHAVES_IDA" -f passo0.sql
-- É uma transação BEGIN TRANSACTION READ ONLY (o servidor RECUSA qualquer escrita) e termina em ROLLBACK. NENHUM md5 está escrito aqui: vêm do pins.txt (-v pins=...), que o repin.sh deriva do TEXTO das
-- 18 migrations (as 16 do Deploy A — a BASE, já em produção — + a 370000 + a 375000; bloco ACCEPTED-MD5 dos cabeçalhos; `deriva-pins.pl`). O estado de cada migration sai da posição do md5 VIVO na cadeia ANTES -> DEPOIS(1) -> DEPOIS(2)...
--
-- O QUE ELE PROVA PARA O DEPLOY A2: (1) as 16 migrations do Deploy A estão TODAS em DEPOIS (funções, objetos, dependências) — o Deploy A2 só vale por cima do 62º; (2) a 370000 e a 375000 estão em ANTES (PRE-IDA: pronta para a ida;
-- as funções dela no md5 de ANTES — necessidade e prévia do pedido — e o helper ainda NÃO existe) ou em DEPOIS (POS-IDA: a ida seria no-op); qualquer outra coisa = I-N-E-S-P-E-R-A-D-O.
-- Quem lista as migrations do repositório que NÃO estão em produção é o git (passo0.sh sem argumentos: `git diff` do 62º até o HEAD em supabase/ = só a 370000, a 375000 e os inversos delas).
--
-- COMO LER: todo estado fora do esperado traz a palavra I-N-E-S-P-E-R-A-D-O (escrita junta) na linha de estado e em "RESULTADO ... situacao". Se aparecer = PARE e avise (nada foi aplicado).
-- Cada migration diz ANTES | DEPOIS | NEUTRA (não ocorre com a 370000/375000; vem da base) e a "situacao" resume: PRE-IDA (base toda DEPOIS, ida toda ANTES) | MEIO (ida no meio) | POS-IDA (tudo DEPOIS) | INESPERADO.
--
-- Não ponha a palavra de estado ruim em \echo nem em nome de coluna: só valores de estado podem tê-la.

\set ON_ERROR_STOP on
\pset null '(nulo)'
\pset pager off
\if :{?pins}
\else
  \echo 'PARE: falta o -v pins (os pinos do pins.txt): rode ./passo0.sh.'
  \quit
\endif
\if :{?nmig}
\else
  \echo 'PARE: falta o -v nmig (o número de migrations do blob de pinos: a base do Deploy A + a ida): rode ./passo0.sh.'
  \quit
\endif
\if :{?ida_keys}
\else
  \echo 'PARE: falta o -v ida_keys (as migrations que ESTA ida aplica; as demais do blob são a base e têm de estar em DEPOIS): rode ./passo0.sh.'
  \quit
\endif
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '2s';

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- pinos: conta de linhas por tipo (o blob tem de trazer TODAS as migrations do blob — a base do Deploy A + esta ida: nmig)
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
)
SELECT count(*) FILTER (WHERE tag = 'FN') AS p_n_fn, count(*) FILTER (WHERE tag = 'DEP') AS p_n_dep, count(*) FILTER (WHERE tag = 'NEU') AS p_n_neu,
       count(*) FILTER (WHERE tag = 'TRG') AS p_n_trg, count(*) FILTER (WHERE tag = 'COL') AS p_n_col, count(*) FILTER (WHERE tag = 'NOAR') AS p_n_noar,
       count(DISTINCT k) FILTER (WHERE tag = 'FN') AS p_n_k
  FROM p
\gset
SELECT (:'p_n_k'::int = :'nmig'::int AND :'p_n_fn'::int > 60 AND :'p_n_dep'::int > 40 AND :'p_n_neu'::int = 3 AND :'p_n_trg'::int = 6 AND :'p_n_col'::int = 8 AND :'p_n_noar'::int = 1) AS pins_completos
\gset
\if :pins_completos
\else
  \echo 'PARE: o blob de pinos está incompleto (esperado FN de todas as migrations do blob (a base do Deploy A + a ida), 3 NEU, 6 TRG, 8 COL, 1 NOAR): rode ./repin.sh e confira o pins.txt.'
  \quit
\endif

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- A. FUNÇÕES: o md5 VIVO de cada função que as migrations criam/trocam (a base do Deploy A + a 370000 + a 375000) x a CADEIA dos cabeçalhos (ANTES -> DEPOIS da 1ª -> DEPOIS da 2ª ...)
--    nível 0 = o ANTES (md5 de produção hoje, ou ausente se a função é NOVA, ou o texto NEUTRO que o _down deixa); nível N = o DEPOIS da N-ésima migration que redefine a função.
--    Uma migration está "aplicada" para uma função se o nível vivo >= a posição dela na cadeia. md5 fora da cadeia = OUTRO (outra frente mexeu / banco defasado) = I-N-E-S-P-E-R-A-D-O.
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== A. Funções: md5 vivo × cadeia dos cabeçalhos (por migration) =='
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), fn AS (
  SELECT k, c3 AS sig, c4 AS antes, c5 AS depois, row_number() OVER (PARTITION BY c3 ORDER BY k) AS pos FROM p WHERE tag = 'FN'
), neu AS (
  SELECT c3 AS sig, c4 AS md5 FROM p WHERE tag = 'NEU'
), live AS (
  SELECT s.sig, to_regprocedure(s.sig) AS oid, md5(pg_get_functiondef(to_regprocedure(s.sig))) AS m FROM (SELECT DISTINCT sig FROM fn) s
), nivel AS (
  SELECT l.sig, l.m,
         CASE WHEN l.oid IS NULL THEN CASE WHEN (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) = '-' THEN 0 END
              WHEN l.m = (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) THEN 0
              WHEN l.m = (SELECT n.md5 FROM neu n WHERE n.sig = l.sig) THEN 0
              ELSE (SELECT max(f.pos)::int FROM fn f WHERE f.sig = l.sig AND f.depois = l.m) END AS nv
    FROM live l
), det AS (
  SELECT f.k, f.sig, f.pos, n.nv, CASE WHEN n.nv IS NULL THEN 'OUTRO' WHEN n.nv >= f.pos THEN 'DEPOIS' ELSE 'ANTES' END AS st FROM fn f JOIN nivel n ON n.sig = f.sig
), por_k AS (
  SELECT k, count(*) AS n, count(*) FILTER (WHERE st = 'DEPOIS') AS n_dep, count(*) FILTER (WHERE st = 'ANTES') AS n_ant, count(*) FILTER (WHERE st = 'OUTRO') AS n_out FROM det GROUP BY k
)
-- fsj = {"<chave>": ANTES|DEPOIS|INESPERADO} por migration (só a parte FUNÇÕES; objetos entram em B). Dinâmico: as chaves vêm do pins.txt (nenhuma lista fixa aqui).
SELECT jsonb_object_agg(k, CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) AS fsj,
       coalesce(sum(n_out), 0) AS fn_fora_da_cadeia
FROM por_k
\gset

-- o relatório: 1 linha por migration (quantas funções no DEPOIS / no ANTES / fora da cadeia) e, logo abaixo, cada função FORA da cadeia (o que o dono cola de volta)
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), fn AS (
  SELECT k, c3 AS sig, c4 AS antes, c5 AS depois, row_number() OVER (PARTITION BY c3 ORDER BY k) AS pos FROM p WHERE tag = 'FN'
), neu AS (
  SELECT c3 AS sig, c4 AS md5 FROM p WHERE tag = 'NEU'
), live AS (
  SELECT s.sig, to_regprocedure(s.sig) AS oid, md5(pg_get_functiondef(to_regprocedure(s.sig))) AS m FROM (SELECT DISTINCT sig FROM fn) s
), nivel AS (
  SELECT l.sig, l.m,
         CASE WHEN l.oid IS NULL THEN CASE WHEN (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) = '-' THEN 0 END
              WHEN l.m = (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) THEN 0
              WHEN l.m = (SELECT n.md5 FROM neu n WHERE n.sig = l.sig) THEN 0
              ELSE (SELECT max(f.pos)::int FROM fn f WHERE f.sig = l.sig AND f.depois = l.m) END AS nv
    FROM live l
), det AS (
  SELECT f.k, f.sig, f.antes, f.depois, f.pos, n.nv, n.m, CASE WHEN n.nv IS NULL THEN 'OUTRO' WHEN n.nv >= f.pos THEN 'DEPOIS' ELSE 'ANTES' END AS st FROM fn f JOIN nivel n ON n.sig = f.sig
)
SELECT k AS migration, count(*) AS funcoes, count(*) FILTER (WHERE st = 'DEPOIS') AS no_depois, count(*) FILTER (WHERE st = 'ANTES') AS no_antes, count(*) FILTER (WHERE st = 'OUTRO') AS fora_da_cadeia
  FROM det GROUP BY k ORDER BY k;
\echo '   Funções FORA da cadeia (md5 vivo que não é o ANTES, nem o DEPOIS de nenhuma migration, nem o NEUTRO) — vazio = tudo no lugar:'
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), fn AS (
  SELECT k, c3 AS sig, c4 AS antes, c5 AS depois, row_number() OVER (PARTITION BY c3 ORDER BY k) AS pos FROM p WHERE tag = 'FN'
), neu AS (
  SELECT c3 AS sig, c4 AS md5 FROM p WHERE tag = 'NEU'
), live AS (
  SELECT s.sig, to_regprocedure(s.sig) AS oid, md5(pg_get_functiondef(to_regprocedure(s.sig))) AS m FROM (SELECT DISTINCT sig FROM fn) s
), nivel AS (
  SELECT l.sig, l.m,
         CASE WHEN l.oid IS NULL THEN CASE WHEN (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) = '-' THEN 0 END
              WHEN l.m = (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) THEN 0
              WHEN l.m = (SELECT n.md5 FROM neu n WHERE n.sig = l.sig) THEN 0
              ELSE (SELECT max(f.pos)::int FROM fn f WHERE f.sig = l.sig AND f.depois = l.m) END AS nv
    FROM live l
)
SELECT n.sig AS funcao, coalesce(left(n.m, 8), 'ausente') AS md5_vivo,
       (SELECT coalesce(left(NULLIF(f.antes, '-'), 8), 'ausente') FROM fn f WHERE f.sig = n.sig AND f.pos = 1) || ' → ' || (SELECT string_agg(left(f.depois, 8), ' → ' ORDER BY f.pos) FROM fn f WHERE f.sig = n.sig) AS cadeia_esperada
  FROM nivel n WHERE n.nv IS NULL ORDER BY 1;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- B. OBJETOS (colunas, gatilhos, índices, CHECK) que as migrations criam: ANTES = ausentes; DEPOIS = todos no lugar e na definição do cabeçalho; qualquer meio-termo = I-N-E-S-P-E-R-A-D-O
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== B. Objetos criados pelas migrations (colunas, gatilhos, índices, CHECK) =='
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5, split_part(l, '|', 6) AS c6
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), trg AS (  -- só os gatilhos PRÓPRIOS (os PINADOS são conferidos na seção C)
  SELECT k, c4 AS nome, c5 AS def,
         (SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text FROM pg_trigger t WHERE t.tgname = c4 AND NOT t.tgisinternal ORDER BY t.oid LIMIT 1) AS vivo
    FROM p WHERE tag = 'TRG' AND c3 = 'PROPRIO'
), idx AS (
  SELECT k, c3 AS nome, c4 AS def,
         (SELECT replace(pg_get_indexdef(i.indexrelid), 'public.', '') || '|' || i.indisunique::text || '|' || i.indisvalid::text || '|' || i.indisready::text FROM pg_index i WHERE i.indexrelid = to_regclass('public.' || c3)) AS vivo
    FROM p WHERE tag = 'IDX'
), col AS (
  SELECT k, c3 AS tabela, c4 AS coluna, c5 AS tipo,
         EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || c3) AND a.attname = c4 AND NOT a.attisdropped AND NOT a.attnotnull AND NOT a.atthasdef AND format_type(a.atttypid, a.atttypmod) = c5) AS ok,
         EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || c3) AND a.attname = c4 AND NOT a.attisdropped) AS existe
    FROM p WHERE tag = 'COL'
)
SELECT
  -- 175000: 8 colunas (nulas, sem default) + o gatilho das marcas
  (SELECT count(*) FROM col WHERE k = '175000' AND ok) AS n_col175, (SELECT count(*) FROM col WHERE k = '175000' AND existe) AS n_col175_ex,
  coalesce((SELECT CASE WHEN vivo IS NULL THEN 'ausente' WHEN vivo = def || '|O' THEN 'ok' ELSE 'DIFERENTE' END FROM trg WHERE k = '175000'), 'sem-pino') AS trg175,
  -- 180000: gatilho da trava + índice único do bloco
  coalesce((SELECT CASE WHEN vivo IS NULL THEN 'ausente' WHEN vivo = def || '|O' THEN 'ok' ELSE 'DIFERENTE' END FROM trg WHERE k = '180000'), 'sem-pino') AS trg180,
  coalesce((SELECT CASE WHEN vivo IS NULL THEN 'ausente' WHEN vivo = def || '|true|true|true' THEN 'ok' ELSE 'DIFERENTE' END FROM idx WHERE k = '180000'), 'sem-pino') AS idx180,
  -- 340000: gatilho adiado da proporção × marca
  coalesce((SELECT CASE WHEN vivo IS NULL THEN 'ausente' WHEN vivo = def || '|O' THEN 'ok' ELSE 'DIFERENTE' END FROM trg WHERE k = '340000'), 'sem-pino') AS trg340,
  -- 250000: as 6 colunas da Entrada em ocs_tecido (o texto das 2 funções diz o resto; nomes fixos da migration)
  (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.ocs_tecido') AND NOT a.attisdropped
      AND a.attname IN ('entrada', 'entrada_colecao_id', 'entrada_colecao', 'entrada_subcolecao', 'entrada_mes', 'entrada_ano')) AS n_col250,
  -- 300000: colunas variante_key uuid / tamanho_key text (nulas, sem default), CHECK de 2 ou 3 valores, índice único parcial do pai
  (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND NOT a.attisdropped AND a.attname IN ('variante_key', 'tamanho_key')) AS n_col300,
  (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND NOT a.attisdropped AND NOT a.attnotnull AND a.atthasdef IS FALSE
      AND ((a.attname = 'variante_key' AND format_type(a.atttypid, a.atttypmod) = 'uuid') OR (a.attname = 'tamanho_key' AND format_type(a.atttypid, a.atttypmod) = 'text'))) AS n_col300_ok,
  coalesce((SELECT replace(pg_get_constraintdef(c.oid), 'public.', '') || '|' || c.convalidated::text FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk'), 'ausente') AS chk300,
  coalesce((SELECT CASE WHEN vivo IS NULL THEN 'ausente' WHEN vivo = replace(def, 'public.', '') || '|true|true|true' THEN 'ok' ELSE 'DIFERENTE' END FROM idx WHERE k = '300000'), 'sem-pino') AS idx300,
  coalesce((SELECT c5 FROM p WHERE tag = 'CHK' AND k = '300000' AND c4 = 'antes'), '') AS chk300_antes,
  coalesce((SELECT c5 FROM p WHERE tag = 'CHK' AND k = '300000' AND c4 = 'depois'), '') AS chk300_depois
\gset
SELECT :'n_col175' AS colunas_175000_ok_de_8, :'n_col175_ex' AS colunas_175000_existentes, :'trg175' AS gatilho_trg_aabz_grade_marcas,
       :'trg180' AS gatilho_trg_aac_grade_fecha, :'idx180' AS indice_modelo_tecidos_uq, :'trg340' AS gatilho_trg_e1_proporcao_marca,
       :'n_col250' AS colunas_entrada_de_6, :'n_col300_ok' AS colunas_pai_cor_ok_de_2, :'idx300' AS indice_pai_unico,
       CASE WHEN :'chk300' = 'ausente' THEN 'ausente' WHEN replace(:'chk300', '|true', '') = :'chk300_depois' THEN '3 valores' WHEN replace(:'chk300', '|true', '') = :'chk300_antes' THEN '2 valores' ELSE 'DIFERENTE' END AS check_tipo_integracao_linhas;

-- estado de cada migration = função (A) + objetos (B)
SELECT
  CASE WHEN :'n_col175'::int = 0 AND :'n_col175_ex'::int = 0 AND :'trg175' = 'ausente' THEN 'ANTES'
       WHEN :'n_col175'::int = 8 AND :'trg175' = 'ok' THEN 'DEPOIS' ELSE 'INESPERADO' END AS os_175000,
  CASE WHEN :'trg180' = 'ausente' AND :'idx180' = 'ausente' THEN 'ANTES'
       WHEN :'trg180' = 'ok' AND :'idx180' = 'ok' THEN 'DEPOIS' ELSE 'INESPERADO' END AS os_180000,
  CASE WHEN :'n_col250'::int = 0 THEN 'ANTES' WHEN :'n_col250'::int = 6 THEN 'DEPOIS' ELSE 'INESPERADO' END AS os_250000,
  CASE WHEN :'n_col300'::int = 0 AND :'idx300' = 'ausente' AND replace(:'chk300', '|true', '') = :'chk300_antes' THEN 'ANTES'
       WHEN :'n_col300_ok'::int = 2 AND :'idx300' = 'ok' AND replace(:'chk300', '|true', '') = :'chk300_depois' AND :'chk300' LIKE '%|true' THEN 'DEPOIS'
       WHEN :'n_col300_ok'::int = 2 AND :'idx300' = 'ok' AND replace(:'chk300', '|true', '') = :'chk300_antes' AND :'chk300' LIKE '%|true' THEN 'NEUTRA'
       ELSE 'INESPERADO' END AS os_300000,
  CASE WHEN :'trg340' = 'ausente' THEN 'ANTES' WHEN :'trg340' = 'ok' THEN 'DEPOIS' ELSE 'INESPERADO' END AS os_340000
\gset

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- estado final de cada migration
--   sem objetos: = função.  Com objetos: DEPOIS = função DEPOIS + objetos DEPOIS | ANTES = os dois ANTES | NEUTRA = função ANTES (a do gatilho NEUTRA) com os objetos ainda lá (depois de um _down sem _down_drop)
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- estj = {"<chave>": ANTES|DEPOIS|NEUTRA|INESPERADO}: função (fsj) + objetos (os_*, só as migrations que criam coluna/gatilho/índice/CHECK; as demais = 'n/a')
SELECT jsonb_object_agg(k, est) AS estj
FROM (
  SELECT f.k, CASE WHEN f.fs = 'INESPERADO' OR coalesce(o.os, 'n/a') = 'INESPERADO' THEN 'INESPERADO'
                   WHEN coalesce(o.os, 'n/a') = 'n/a' THEN f.fs
                   WHEN f.fs = 'DEPOIS' AND o.os = 'DEPOIS' THEN 'DEPOIS'
                   WHEN f.fs = 'ANTES' AND o.os = 'ANTES' THEN 'ANTES'
                   WHEN f.fs = 'ANTES' AND o.os = 'DEPOIS' THEN 'NEUTRA'
                   WHEN f.fs = 'DEPOIS' AND o.os = 'NEUTRA' THEN 'NEUTRA'
                   ELSE 'INESPERADO' END AS est
    FROM jsonb_each_text(:'fsj'::jsonb) AS f(k, fs)
    LEFT JOIN (VALUES ('175000', :'os_175000'), ('180000', :'os_180000'), ('250000', :'os_250000'), ('300000', :'os_300000'), ('340000', :'os_340000')) AS o(k, os) ON o.k = f.k
) x
\gset

\echo '   Estado de cada migration (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula; a BASE do Deploy A tem de estar toda em DEPOIS):'
SELECT k AS migration, est AS estado, CASE WHEN k = ANY (string_to_array(:'ida_keys', ' ')) THEN 'ida do A2' ELSE 'base (Deploy A)' END AS papel FROM jsonb_each_text(:'estj'::jsonb) AS e(k, est) ORDER BY k;

-- a ORDEM é um PREFIXO: nenhuma migration em DEPOIS depois de uma que NÃO está em DEPOIS (a ida e a volta são LIFO). Sem exceção (o kit do A2 não tem FREIO).
SELECT CASE WHEN count(*) FILTER (WHERE est = 'INESPERADO') > 0 THEN 'INESPERADO'
            WHEN count(*) FILTER (WHERE est = 'DEPOIS' AND antes_nao_depois) > 0 THEN 'INESPERADO'
            ELSE 'OK' END AS est_ordem,
       count(*) FILTER (WHERE est = 'DEPOIS') AS n_depois, count(*) FILTER (WHERE est = 'ANTES') AS n_antes, count(*) FILTER (WHERE est = 'NEUTRA') AS n_neutra,
       count(*) FILTER (WHERE est = 'INESPERADO') AS n_inesperado
  FROM (SELECT k, est, coalesce(bool_or(est <> 'DEPOIS') OVER (ORDER BY k ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), false) AS antes_nao_depois
          FROM jsonb_each_text(:'estj'::jsonb) AS e(k, est)) z
\gset
SELECT :'est_ordem' AS estado_ordem, :'n_depois' AS em_depois, :'n_antes' AS em_antes, :'n_neutra' AS em_neutra, :'n_inesperado' AS inesperadas;

-- a BASE (as chaves que NÃO são desta ida) e a IDA (ida_keys), cada uma com a sua conta
SELECT count(*) FILTER (WHERE NOT (k = ANY (string_to_array(:'ida_keys', ' ')))) AS base_total,
       count(*) FILTER (WHERE NOT (k = ANY (string_to_array(:'ida_keys', ' '))) AND est = 'DEPOIS') AS base_depois,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' '))) AS ida_total,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' ')) AND est = 'DEPOIS') AS ida_depois,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' ')) AND est = 'ANTES') AS ida_antes
  FROM jsonb_each_text(:'estj'::jsonb) AS e(k, est)
\gset
SELECT :'base_depois' || ' de ' || :'base_total' AS base_do_deploy_a_em_depois, :'ida_depois' || ' de ' || :'ida_total' AS ida_em_depois, :'ida_antes' || ' de ' || :'ida_total' AS ida_em_antes;

-- situacao: INESPERADO se algo saiu da cadeia/ordem OU se o Deploy A (a base) NÃO está inteiro em DEPOIS (o A2 só vale por cima do 62º); POS-IDA = a ida toda em DEPOIS; PRE-IDA = a ida toda em ANTES; MEIO = o resto
SELECT CASE WHEN :'n_inesperado'::int > 0 OR :'est_ordem' = 'INESPERADO' THEN 'INESPERADO'
            WHEN :'base_depois'::int <> :'base_total'::int THEN 'INESPERADO'
            WHEN :'ida_depois'::int = :'ida_total'::int THEN 'POS-IDA'
            WHEN :'ida_antes'::int = :'ida_total'::int THEN 'PRE-IDA'
            ELSE 'MEIO' END AS situacao_banco
\gset


-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- C. O QUE A ENTREGA NÃO TOCA mas depende (md5 COMPLETO exigido pelas guardas): dependências que não são funções da cadeia + a função "intocada" do pai-cor + o gatilho do kanban (PINADO que não é nosso)
--    Valem em QUALQUER estado (nenhuma migration as muda). Inclui as dependências das 16 migrations do Deploy A (já em produção). Dependência que é função da cadeia (ex.: _e1_tamanhos_loja) é conferida pela própria guarda de cada migration, no momento de aplicar.
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== C. Dependências e funções que a entrega NÃO toca (md5 de produção hoje; fora do esperado = outra frente mexeu) =='
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), externas AS (  -- uma linha por (migration, função): `esperados` = TODOS os md5 que ESSA migration aceita para a função (1 normalmente; 2 quando o cabeçalho lista 2 linhas DEP da mesma função,
                   -- ex.: _modelo_eh_reprovado = texto da cópia 9e0f976a OU o texto oficial de produção aa2a5c16). Vale se o md5 vivo é UM dos aceitos.
  SELECT d.k AS mig, d.c3 AS sig, array_agg(DISTINCT d.c4) AS esperados FROM p d WHERE d.tag = 'DEP' AND NOT EXISTS (SELECT 1 FROM p f WHERE f.tag = 'FN' AND f.c3 = d.c3) GROUP BY d.k, d.c3
  UNION ALL
  SELECT 'NOAR', k, ARRAY[c3] FROM p WHERE tag = 'NOAR'
), ext AS (
  SELECT e.mig, e.sig, e.esperados, md5(pg_get_functiondef(to_regprocedure(e.sig))) AS vivo FROM externas e
)
SELECT count(DISTINCT sig) AS dependencias_externas, count(*) FILTER (WHERE vivo IS NULL OR NOT (vivo = ANY (esperados))) AS fora_do_esperado,
       count(DISTINCT sig) FILTER (WHERE vivo IS NULL OR NOT (vivo = ANY (esperados))) AS funcoes_fora_do_esperado
  FROM ext
\gset
\echo '   Dependências fora do esperado (vazio = tudo igual ao cabeçalho das migrations):'
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), externas AS (
  SELECT d.k AS mig, d.c3 AS sig, array_agg(DISTINCT d.c4) AS esperados FROM p d WHERE d.tag = 'DEP' AND NOT EXISTS (SELECT 1 FROM p f WHERE f.tag = 'FN' AND f.c3 = d.c3) GROUP BY d.k, d.c3
  UNION ALL
  SELECT 'NOAR', k, ARRAY[c3] FROM p WHERE tag = 'NOAR'
)
SELECT e.mig AS migration, e.sig AS funcao, coalesce(left(md5(pg_get_functiondef(to_regprocedure(e.sig))), 8), 'ausente') AS achado,
       (SELECT string_agg(left(x, 8), ' ou ' ORDER BY x) FROM unnest(e.esperados) AS x) AS esperado
  FROM externas e
 WHERE md5(pg_get_functiondef(to_regprocedure(e.sig))) IS NULL OR NOT (md5(pg_get_functiondef(to_regprocedure(e.sig))) = ANY (e.esperados)) ORDER BY 1, 2;
-- gatilhos PINADOS que não são de nenhuma migration da entrega (o do kanban): definição + ligado
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), pin AS (
  SELECT c4 AS nome, c5 AS def FROM p t WHERE tag = 'TRG' AND c3 = 'PINADO' AND NOT EXISTS (SELECT 1 FROM p o WHERE o.tag = 'TRG' AND o.c3 = 'PROPRIO' AND o.c4 = t.c4)
)
SELECT count(*) AS gatilhos_pinados_externos,
       count(*) FILTER (WHERE (SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text FROM pg_trigger t WHERE t.tgname = pin.nome AND NOT t.tgisinternal ORDER BY t.oid LIMIT 1) IS DISTINCT FROM pin.def || '|O') AS gatilhos_fora
  FROM pin
\gset
SELECT CASE WHEN :'fora_do_esperado'::int = 0 AND :'gatilhos_fora'::int = 0 THEN 'OK' ELSE 'INESPERADO' END AS est_intocadas
\gset
SELECT :'dependencias_externas' AS dependencias_externas_conferidas, :'fora_do_esperado' AS fora_do_esperado, :'gatilhos_pinados_externos' AS gatilhos_pinados_externos, :'gatilhos_fora' AS gatilhos_fora, :'est_intocadas' AS estado_intocadas;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- D. SEGURANÇA / AMBIENTE
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== D. pg_default_acl do postgres em public para FUNÇÕES (a pós-condição das migrations exige a ACL exata; vale até a ida terminar) =='
SELECT coalesce((SELECT array_agg(a::text ORDER BY a::text)::text FROM pg_default_acl d, unnest(d.defaclacl) AS a
                  WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = 'f'), '(nenhum)') AS defacl
\gset
SELECT CASE WHEN :'situacao_banco' = 'POS-IDA' THEN 'n/a'
            WHEN :'defacl' = '{authenticated=X/postgres,postgres=X/postgres,service_role=X/postgres}' THEN 'OK'
            ELSE 'INESPERADO' END AS est_defacl
\gset
SELECT :'defacl' AS pg_default_acl_postgres_public_funcoes, '{authenticated=X/postgres,postgres=X/postgres,service_role=X/postgres}' AS esperado, :'est_defacl' AS estado_default_acl;

\echo
\echo '== D2. ACL das funções NOVAS da entrega (as internas — nome começando por _ ou fn_ — não podem ser executáveis por anon, PUBLIC nem authenticated) =='
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 3) AS sig, split_part(l, '|', 4) AS antes FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), novas AS (
  SELECT DISTINCT sig FROM p WHERE tag = 'FN' AND antes = '-' AND to_regprocedure(sig) IS NOT NULL
), abertas AS (
  SELECT n.sig FROM novas n JOIN pg_proc pr ON pr.oid = to_regprocedure(n.sig)
   WHERE (pr.proname LIKE E'\\_%' OR pr.proname LIKE 'fn\_%')
     AND (has_function_privilege('anon', pr.oid, 'EXECUTE') OR has_function_privilege('authenticated', pr.oid, 'EXECUTE')
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(pr.proacl, acldefault('f', pr.proowner))) x WHERE x.grantee = 0))
)
SELECT (SELECT count(*) FROM novas) AS funcoes_novas_ja_criadas, (SELECT count(*) FROM abertas) AS internas_abertas_esperado_0
\gset
SELECT CASE WHEN :'internas_abertas_esperado_0'::int = 0 THEN 'OK' ELSE 'INESPERADO' END AS est_acl_novas
\gset
SELECT :'funcoes_novas_ja_criadas' AS funcoes_novas_ja_criadas, :'internas_abertas_esperado_0' AS internas_abertas_esperado_0, :'est_acl_novas' AS estado_acl_novas;


-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- E. DADOS (só contagens: o que a ida compara ANTES x DEPOIS — as duas só trocam texto de função e NÃO escrevem dado)
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== E. Contagens de hoje (a 370000 e a 375000 não apagam nem escrevem dado: as contagens NÃO podem diminuir) =='
SELECT (SELECT count(*) FROM public.tenants) AS lojas, (SELECT count(*) FROM public.modelos) AS modelos, (SELECT count(*) FROM public.modelo_kanban_historico) AS kanban_hist,
       (SELECT count(*) FROM public.audit_log) AS audit_log, (SELECT count(*) FROM public.ocs_tecido) AS ocs_tecido,
       (SELECT count(*) FROM public.plan_tecido_slots) AS vagas_plan_tecido, (SELECT count(*) FROM public.plan_tecido_materiais) AS materiais_plan_tecido
\gset
SELECT :'lojas' AS lojas, :'modelos' AS modelos, :'kanban_hist' AS kanban_hist, :'audit_log' AS audit_log, :'ocs_tecido' AS ocs_tecido, :'vagas_plan_tecido' AS vagas_plan_tecido, :'materiais_plan_tecido' AS materiais_plan_tecido;
\echo '   Horário calmo? (as duas só mexem no catálogo, em qualquer hora; só informação):'
SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) AS consultas_ativas,
       (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) AS transacoes_com_mais_de_1min;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- SITUAÇÃO
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== SITUAÇÃO =='
SELECT CASE WHEN 'INESPERADO' IN (:'situacao_banco', :'est_intocadas', :'est_defacl', :'est_acl_novas') THEN 'INESPERADO' ELSE :'situacao_banco' END AS situacao
\gset
SELECT :'situacao' = 'INESPERADO' AS pare_inesperado
\gset
\if :pare_inesperado
  \echo 'VEREDITO PARE: há estado fora do esperado (linhas acima: md5 fora da cadeia, o Deploy A não está inteiro em produção, ordem, dependência ou ACL). Nada foi aplicado.'
\else
  \echo 'VEREDITO ok (a situação vem na linha RESULTADO situacao abaixo; só PRE-IDA permite começar a ida; POS-IDA = a ida seria no-op, falta só o site).'
\endif

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/volta.sh leem; não edite) =='
-- 1 linha "RESULTADO m<chave> <estado>" por migration (dinâmico: sai do estj; a base do Deploy A e a ida)
\t on
\pset format unaligned
SELECT 'RESULTADO m' || k || ' ' || est FROM jsonb_each_text(:'estj'::jsonb) AS e(k, est) ORDER BY k;
\pset format aligned
\t off
\echo RESULTADO base_depois :base_depois
\echo RESULTADO base_total :base_total
\echo RESULTADO ordem :est_ordem
\echo RESULTADO intocadas :est_intocadas
\echo RESULTADO default_acl :est_defacl
\echo RESULTADO acl_novas :est_acl_novas
\echo RESULTADO funcoes_fora_da_cadeia :fn_fora_da_cadeia
\echo RESULTADO lojas :lojas
\echo RESULTADO modelos :modelos
\echo RESULTADO kanban_hist :kanban_hist
\echo RESULTADO audit_log :audit_log
\echo RESULTADO ocs_tecido :ocs_tecido
\echo RESULTADO vagas_plan_tecido :vagas_plan_tecido
\echo RESULTADO materiais_plan_tecido :materiais_plan_tecido
\echo RESULTADO situacao :situacao
ROLLBACK;
