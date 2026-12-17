-- DEPLOY A (grade E1 + Entrada da OC Tecido + Integração pai por cor; 16 migrations) — PASSO 0 (SÓ LEITURA).
-- Rodar:  ./passo0.sh   (o passo0.sh lê a URL de ~/.sistrama/producao-db-url, confere o git e passa os pinos pelo -v pins=...)
--   psql "$DB" -X -q -v ON_ERROR_STOP=1 -v "pins=$(pins_blob)" -f passo0.sql
-- É uma transação BEGIN TRANSACTION READ ONLY (o servidor RECUSA qualquer escrita) e termina em ROLLBACK. NENHUM md5 está escrito aqui: vêm do pins.txt (-v pins=...), que o repin.sh deriva
-- do TEXTO das 16 migrations (bloco ACCEPTED-MD5 dos cabeçalhos; `deriva-pins.pl`). O molde é o do 61º, estendido para uma CADEIA de 16 migrations (várias funções são redefinidas 2 ou 3 vezes:
-- o estado de cada migration sai da posição do md5 VIVO na cadeia ANTES -> DEPOIS(1) -> DEPOIS(2)...), mais o Passo 0 do pai-cor (passo0-paicor.sql) absorvido aqui.
--
-- COMO LER: todo estado fora do esperado traz a palavra I-N-E-S-P-E-R-A-D-O (escrita junta) na linha de estado e em "RESULTADO ... situacao". Se aparecer = PARE e avise (nada foi aplicado).
-- A MESMA leitura serve a ida, a re-ida e a volta: cada migration diz ANTES | DEPOIS | NEUTRA (depois de um _down que deixa objetos: colunas/gatilho/índice; a função do gatilho fica NEUTRA) e a
-- "situacao" resume: PRE-IDA (as 16 em ANTES) | MEIO (ida ou volta no meio: um PREFIXO da ordem da ida em DEPOIS) | POS-IDA (as 16 em DEPOIS) | NEUTRA (voltou sem _down_drop) | INESPERADO.
-- DECISÕES DO DONO (não são erro de banco: o script nunca decide por ele; vira "VEREDITO PARE" no passo0.sh): cards com custo fechado e linha de grade incoerente (Ruling 95/101: a 180000 recusaria
-- `correcao_pendente`); integrável/integrado ≠ 0 ou integracao_linhas ≠ 0 (pai-cor); blocos duplicados em modelo_tecidos (180000 recusaria `bloco_duplicado`).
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
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '2s';

-- a soma dos tamanhos (a conta do gravador único e da trava 180000: por valor, arredonda, negativo = 0) — alias `g` = modelo_grades
\set somag 'CASE WHEN jsonb_typeof(g.grades) = ''object'' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN ''number'' THEN greatest(round((ce.value #>> ''{}'')::numeric), 0) WHEN ''string'' THEN (CASE WHEN btrim(ce.value #>> ''{}'', E'' \\t\\r\\n'') ~ ''^[+-]?([0-9]+(\\.[0-9]*)?|\\.[0-9]+)$'' THEN greatest(round(btrim(ce.value #>> ''{}'', E'' \\t\\r\\n'')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(g.grades) AS ce), 0) ELSE 0 END'

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- pinos: conta de linhas por tipo (o blob tem de trazer TODAS as 16 migrations)
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
)
SELECT count(*) FILTER (WHERE tag = 'FN') AS p_n_fn, count(*) FILTER (WHERE tag = 'DEP') AS p_n_dep, count(*) FILTER (WHERE tag = 'NEU') AS p_n_neu,
       count(*) FILTER (WHERE tag = 'TRG') AS p_n_trg, count(*) FILTER (WHERE tag = 'COL') AS p_n_col, count(*) FILTER (WHERE tag = 'NOAR') AS p_n_noar,
       count(DISTINCT k) FILTER (WHERE tag = 'FN') AS p_n_k
  FROM p
\gset
SELECT (:'p_n_k'::int = 16 AND :'p_n_fn'::int > 60 AND :'p_n_dep'::int > 40 AND :'p_n_neu'::int = 3 AND :'p_n_trg'::int = 6 AND :'p_n_col'::int = 8 AND :'p_n_noar'::int = 1) AS pins_completos
\gset
\if :pins_completos
\else
  \echo 'PARE: o blob de pinos está incompleto (esperado FN de 16 migrations, 3 NEU, 6 TRG, 8 COL, 1 NOAR): rode ./repin.sh e confira o pins.txt.'
  \quit
\endif

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- A. FUNÇÕES: o md5 VIVO de cada função que as 16 migrations criam/trocam x a CADEIA dos cabeçalhos (ANTES -> DEPOIS da 1ª -> DEPOIS da 2ª ...)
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
SELECT
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '130000') AS fs_130000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '140000') AS fs_140000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '150000') AS fs_150000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '160000') AS fs_160000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '170000') AS fs_170000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '175000') AS fs_175000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '176000') AS fs_176000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '180000') AS fs_180000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '250000') AS fs_250000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '260000') AS fs_260000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '300000') AS fs_300000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '310000') AS fs_310000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '320000') AS fs_320000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '330000') AS fs_330000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '340000') AS fs_340000,
  max(CASE WHEN n_out > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END) FILTER (WHERE k = '350000') AS fs_350000,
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
SELECT
  max(est) FILTER (WHERE k = '130000') AS est_130000, max(est) FILTER (WHERE k = '140000') AS est_140000, max(est) FILTER (WHERE k = '150000') AS est_150000,
  max(est) FILTER (WHERE k = '160000') AS est_160000, max(est) FILTER (WHERE k = '170000') AS est_170000, max(est) FILTER (WHERE k = '175000') AS est_175000,
  max(est) FILTER (WHERE k = '176000') AS est_176000, max(est) FILTER (WHERE k = '180000') AS est_180000, max(est) FILTER (WHERE k = '250000') AS est_250000,
  max(est) FILTER (WHERE k = '260000') AS est_260000, max(est) FILTER (WHERE k = '300000') AS est_300000, max(est) FILTER (WHERE k = '310000') AS est_310000,
  max(est) FILTER (WHERE k = '320000') AS est_320000, max(est) FILTER (WHERE k = '330000') AS est_330000, max(est) FILTER (WHERE k = '340000') AS est_340000,
  max(est) FILTER (WHERE k = '350000') AS est_350000
FROM (
  SELECT k, CASE WHEN fs = 'INESPERADO' OR os = 'INESPERADO' THEN 'INESPERADO'
                 WHEN os = 'n/a' THEN fs
                 WHEN fs = 'DEPOIS' AND os = 'DEPOIS' THEN 'DEPOIS'
                 WHEN fs = 'ANTES' AND os = 'ANTES' THEN 'ANTES'
                 WHEN fs = 'ANTES' AND os = 'DEPOIS' THEN 'NEUTRA'
                 WHEN fs = 'DEPOIS' AND os = 'NEUTRA' THEN 'NEUTRA'
                 ELSE 'INESPERADO' END AS est
    FROM (VALUES ('130000', :'fs_130000', 'n/a'), ('140000', :'fs_140000', 'n/a'), ('150000', :'fs_150000', 'n/a'), ('160000', :'fs_160000', 'n/a'), ('170000', :'fs_170000', 'n/a'),
                 ('175000', :'fs_175000', :'os_175000'), ('176000', :'fs_176000', 'n/a'), ('180000', :'fs_180000', :'os_180000'), ('250000', :'fs_250000', :'os_250000'),
                 ('260000', :'fs_260000', 'n/a'), ('300000', :'fs_300000', :'os_300000'), ('310000', :'fs_310000', 'n/a'), ('320000', :'fs_320000', 'n/a'),
                 ('330000', :'fs_330000', 'n/a'), ('340000', :'fs_340000', :'os_340000'), ('350000', :'fs_350000', 'n/a')) AS v(k, fs, os)
) x
\gset

\echo '   Estado de cada migration (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula; NEUTRA = voltou sem _down_drop, a re-ida aplica por cima):'
SELECT v.k AS migration, v.nome, v.est AS estado
  FROM (VALUES ('130000', 'e1_grade_regra', :'est_130000'), ('140000', 'e1_gravar_grade', :'est_140000'), ('150000', 'e1_derivar_plano', :'est_150000'), ('160000', 'e1_salvar_unico', :'est_160000'),
               ('170000', 'e1_correcao', :'est_170000'), ('175000', 'e1_sobra_regra', :'est_175000'), ('176000', 'e1_sobra_gravar', :'est_176000'), ('180000', 'e1_trava', :'est_180000'),
               ('250000', 'oc_tecido_entrada', :'est_250000'), ('260000', 'exportar_tecido_entrada', :'est_260000'), ('300000', 'integracao_pai_cor_schema', :'est_300000'),
               ('310000', 'integracao_pai_cor_retrato', :'est_310000'), ('320000', 'integracao_pai_cor_ler', :'est_320000'), ('330000', 'e1_replicar_vaga_com_dados', :'est_330000'),
               ('340000', 'e1_proporcao_marca', :'est_340000'), ('350000', 'e1_plano_deriva_todos', :'est_350000')) AS v(k, nome, est)
 ORDER BY v.k;

-- a ORDEM é um PREFIXO: nenhuma migration em DEPOIS depois de uma que NÃO está em DEPOIS (a ida e a volta são LIFO)
SELECT CASE WHEN count(*) FILTER (WHERE est = 'INESPERADO') > 0 THEN 'INESPERADO'
            WHEN count(*) FILTER (WHERE est = 'DEPOIS' AND antes_nao_depois) > 0 THEN 'INESPERADO'
            ELSE 'OK' END AS est_ordem,
       count(*) FILTER (WHERE est = 'DEPOIS') AS n_depois, count(*) FILTER (WHERE est = 'ANTES') AS n_antes, count(*) FILTER (WHERE est = 'NEUTRA') AS n_neutra,
       count(*) FILTER (WHERE est = 'INESPERADO') AS n_inesperado
  FROM (SELECT k, est, coalesce(bool_or(est <> 'DEPOIS') OVER (ORDER BY k ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), false) AS antes_nao_depois
          FROM (VALUES ('130000', :'est_130000'), ('140000', :'est_140000'), ('150000', :'est_150000'), ('160000', :'est_160000'), ('170000', :'est_170000'), ('175000', :'est_175000'),
                       ('176000', :'est_176000'), ('180000', :'est_180000'), ('250000', :'est_250000'), ('260000', :'est_260000'), ('300000', :'est_300000'), ('310000', :'est_310000'),
                       ('320000', :'est_320000'), ('330000', :'est_330000'), ('340000', :'est_340000'), ('350000', :'est_350000')) AS v(k, est)) y
\gset
SELECT :'est_ordem' AS estado_ordem, :'n_depois' AS em_depois, :'n_antes' AS em_antes, :'n_neutra' AS em_neutra, :'n_inesperado' AS inesperadas;

SELECT CASE WHEN :'n_inesperado'::int > 0 OR :'est_ordem' = 'INESPERADO' THEN 'INESPERADO'
            WHEN :'n_depois'::int = 16 THEN 'POS-IDA'
            WHEN :'n_antes'::int = 16 THEN 'PRE-IDA'
            WHEN :'n_depois'::int = 0 AND :'n_neutra'::int > 0 THEN 'NEUTRA'
            ELSE 'MEIO' END AS situacao_banco
\gset

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- C. O QUE A ENTREGA NÃO TOCA mas depende (md5 COMPLETO exigido pelas guardas): dependências que não são funções da cadeia + a função "intocada" do pai-cor + o gatilho do kanban (PINADO que não é nosso)
--    Valem em QUALQUER estado (nenhuma migration as muda). Dependência que é função da cadeia (ex.: _e1_tamanhos_loja) é conferida pela própria guarda de cada migration, no momento de aplicar.
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== C. Dependências e funções que a entrega NÃO toca (md5 de produção hoje; fora do esperado = outra frente mexeu) =='
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), externas AS (
  SELECT DISTINCT d.c3 AS sig, d.c4 AS esperado FROM p d WHERE d.tag = 'DEP' AND NOT EXISTS (SELECT 1 FROM p f WHERE f.tag = 'FN' AND f.c3 = d.c3)
  UNION
  SELECT k, c3 FROM p WHERE tag = 'NOAR'
), ext AS (
  SELECT e.sig, e.esperado, md5(pg_get_functiondef(to_regprocedure(e.sig))) AS vivo FROM externas e
)
SELECT count(*) AS dependencias_externas, count(*) FILTER (WHERE vivo IS DISTINCT FROM esperado) AS fora_do_esperado,
       count(DISTINCT sig) FILTER (WHERE vivo IS DISTINCT FROM esperado) AS funcoes_fora_do_esperado
  FROM ext
\gset
\echo '   Dependências fora do esperado (vazio = tudo igual ao cabeçalho das migrations):'
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), externas AS (
  SELECT DISTINCT d.c3 AS sig, d.c4 AS esperado FROM p d WHERE d.tag = 'DEP' AND NOT EXISTS (SELECT 1 FROM p f WHERE f.tag = 'FN' AND f.c3 = d.c3)
  UNION
  SELECT k, c3 FROM p WHERE tag = 'NOAR'
)
SELECT e.sig AS funcao, coalesce(left(md5(pg_get_functiondef(to_regprocedure(e.sig))), 8), 'ausente') AS achado, left(e.esperado, 8) AS esperado
  FROM externas e WHERE md5(pg_get_functiondef(to_regprocedure(e.sig))) IS DISTINCT FROM e.esperado ORDER BY 1;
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
-- E. DADOS
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== E1. Grade (modelo_grades): linhas com total <> soma dos tamanhos, internas com total > 0 e SEM célula, blocos duplicados =='
\echo '   (PRE-IDA: o número que a correção única trata; depois da ida: 0 incoerente nas internas elegíveis. Só informação, salvo os 2 itens de decisão abaixo.)'
SELECT count(*) FILTER (WHERE coalesce(g.grade_total, 0) <> :somag) AS linhas_incoerentes,
       count(DISTINCT g.modelo_id) FILTER (WHERE coalesce(g.grade_total, 0) <> :somag) AS cards_incoerentes,
       count(*) FILTER (WHERE m.origem = 'interno' AND coalesce(g.grade_total, 0) > 0 AND :somag = 0) AS internas_sem_celula,
       count(DISTINCT g.modelo_id) FILTER (WHERE m.origem = 'interno' AND coalesce(g.grade_total, 0) > 0 AND :somag = 0) AS cards_internas_sem_celula,
       coalesce(sum(g.grade_total), 0) AS soma_grade_total
  FROM public.modelo_grades g LEFT JOIN public.modelos m ON m.id = g.modelo_id
\gset
SELECT :'linhas_incoerentes' AS linhas_incoerentes, :'cards_incoerentes' AS cards, :'internas_sem_celula' AS internas_sem_celula, :'cards_internas_sem_celula' AS cards, :'soma_grade_total' AS soma_grade_total_das_linhas;
SELECT coalesce(m.origem, '(sem card)') AS origem, count(*) AS linhas_incoerentes, count(DISTINCT g.modelo_id) AS cards
  FROM public.modelo_grades g LEFT JOIN public.modelos m ON m.id = g.modelo_id
 WHERE coalesce(g.grade_total, 0) <> :somag GROUP BY ROLLUP(1) ORDER BY 1;
SELECT count(*) AS blocos_duplicados FROM (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id IS NOT NULL GROUP BY modelo_id, tipo, numero HAVING count(*) > 1) d
\gset
-- "linha incoerente" como a trava 180000 a entende: total <> soma E NÃO é uma sobra confirmada válida (depois da 175000 a marca existe; antes, a conta é a crua). Evita falso "decisão do dono" numa re-ida com o site já no ar.
SELECT (to_regprocedure('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)') IS NOT NULL AND to_regprocedure('public._e1_tamanhos_loja(uuid)') IS NOT NULL
        AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.modelo_grades') AND a.attname = 'sobra_confirmada_em' AND NOT a.attisdropped)) AS tem_sobra
\gset
\if :tem_sobra
  \set incoer 'coalesce(g.grade_total, 0) <> ' :somag ' AND NOT (g.sobra_confirmada_em IS NOT NULL AND EXISTS (SELECT 1 FROM public.modelos mm WHERE mm.id = g.modelo_id AND coalesce(mm.origem, ''interno'') = ''interno'' AND public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), coalesce(mm.proporcoes, ''{}''::jsonb), public._e1_tamanhos_loja(mm.tenant_id), mm.tamanho_tipo)))'
\else
  \set incoer 'coalesce(g.grade_total, 0) <> ' :somag
\endif
\echo '   E1b. Cards com CUSTO FECHADO e linha de grade incoerente (Ruling 95/101: a correção não os toca e a 180000 recusaria `correcao_pendente`; reabrir o custo REABRE TAMBÉM os 2 preços; decisão do DONO pelo painel — e ANTES de gerar a lista da correção, porque muda o hash):'
SELECT t.nome AS loja, coalesce(nullif(m.ref, ''), '(sem REF)') AS ref, m.nome AS card, m.custo_fechado_em::date AS custo_fechado_em, m.custo_fechado_por_nome AS fechado_por,
       (m.preco_varejo_fechado_em IS NOT NULL) AS preco_varejo_fechado, (m.preco_atacado_fechado_em IS NOT NULL) AS preco_atacado_fechado,
       (SELECT count(*) FROM public.modelo_grades g WHERE g.modelo_id = m.id AND :incoer) AS linhas_incoerentes
  FROM public.modelos m JOIN public.tenants t ON t.id = m.tenant_id
 WHERE m.custo_fechado_em IS NOT NULL
   AND EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = m.id AND :incoer)
 ORDER BY 1, 3;
SELECT count(*) AS custo_fechado_total,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = m.id AND :incoer)) AS custo_fechado_incoerente
  FROM public.modelos m WHERE m.custo_fechado_em IS NOT NULL
\gset
-- (1) card com sobra confirmada cuja marca JÁ não vale com a proporção de hoje (a 340000 recusaria `proporcao_marca_pendente`); só existe depois da 175000
DO $marca$
DECLARE
  n bigint := 0;
BEGIN
  IF to_regprocedure('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)') IS NOT NULL AND to_regprocedure('public._e1_tamanhos_loja(uuid)') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.modelo_grades') AND a.attname = 'sobra_confirmada_em' AND NOT a.attisdropped) THEN
    EXECUTE $q$SELECT count(*) FROM public.modelo_grades g JOIN public.modelos m ON m.id = g.modelo_id
      WHERE g.sobra_confirmada_em IS NOT NULL AND coalesce(m.origem, 'interno') = 'interno'
        AND coalesce(g.grade_total, 0) <> CASE WHEN jsonb_typeof(g.grades) = 'object' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(g.grades) AS ce), 0) ELSE 0 END
        AND NOT public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), coalesce(m.proporcoes, '{}'::jsonb), public._e1_tamanhos_loja(m.tenant_id), m.tamanho_tipo)$q$ INTO n;
  END IF;
  PERFORM set_config('kit.marca_pendente', n::text, true);
END
$marca$;
SELECT current_setting('kit.marca_pendente') AS proporcao_marca_pendente
\gset
-- (1b) a correção única JÁ rodou? = há linha de backup NÃO restaurada em _bkp_e1_grade (a tabela nasce na 170000). A lista da correção continua mostrando cards "elegíveis" mesmo depois dela (grupos
--      informativos como FORRO_SEM_PAR), então "lista vazia" NÃO prova que a correção foi feita: é este número que o ida.sh usa para não pedir a aprovação de novo ao retomar.
DO $bkp$
DECLARE
  n bigint := 0;
BEGIN
  IF to_regclass('public._bkp_e1_grade') IS NOT NULL THEN
    EXECUTE 'SELECT count(DISTINCT modelo_id) FROM public._bkp_e1_grade WHERE restaurado_em IS NULL' INTO n;
  END IF;
  PERFORM set_config('kit.correcao_cards', n::text, true);
END
$bkp$;
SELECT current_setting('kit.correcao_cards') AS correcao_cards
\gset
-- (2) antes da 180000: bloco duplicado e custo fechado × incoerente são decisões do dono; antes da 340000: marca pendente. Depois delas, o índice/gatilho já garantem.
SELECT CASE WHEN :'est_180000' = 'DEPOIS' THEN 'OK'
            WHEN :'blocos_duplicados'::int > 0 OR :'custo_fechado_incoerente'::int > 0 THEN 'DECIDIR' ELSE 'OK' END AS est_grade,
       CASE WHEN :'est_340000' = 'DEPOIS' THEN CASE WHEN :'proporcao_marca_pendente'::int = 0 THEN 'OK' ELSE 'INESPERADO' END
            WHEN :'proporcao_marca_pendente'::int > 0 THEN 'DECIDIR' ELSE 'OK' END AS est_marca
\gset
SELECT :'blocos_duplicados' AS blocos_duplicados_esperado_0, :'custo_fechado_total' AS cards_com_custo_fechado, :'custo_fechado_incoerente' AS custo_fechado_e_linha_incoerente_esperado_0,
       :'proporcao_marca_pendente' AS proporcao_marca_pendente_esperado_0, :'est_grade' AS estado_grade, :'est_marca' AS estado_marca;

\echo
\echo '== E2. Integração (pai por cor): integrável/integrado e linhas (a ida exige 0/0 enquanto a 300000 não está DEPOIS) e produto com variante sem pai =='
SELECT count(*) FILTER (WHERE estado IN ('integravel', 'integrado')) AS n_int, count(*) FILTER (WHERE estado = 'integrado') AS n_integrado, count(*) AS n_ip FROM public.integracao_produtos
\gset
SELECT count(*) AS n_lin, count(*) FILTER (WHERE tipo = 'pai') AS n_pai FROM public.integracao_linhas
\gset
-- to_jsonb(...)->>'variante_key' funciona mesmo ANTES da 300000 (a coluna ainda não existe: vira NULL; o resultado só é lido com as colunas no lugar)
SELECT CASE WHEN :'n_col300'::int = 2
            THEN (SELECT count(DISTINCT l.modelo_id) FROM public.integracao_linhas l
                   WHERE l.tipo = 'variante'
                     AND NOT EXISTS (SELECT 1 FROM public.integracao_linhas p
                                      WHERE p.modelo_id = l.modelo_id AND p.tipo = 'pai' AND to_jsonb(p) ->> 'variante_key' = to_jsonb(l) ->> 'variante_key'))
            ELSE 0 END AS n_orfas
\gset
SELECT CASE WHEN :'est_300000' = 'ANTES' AND :'est_310000' = 'ANTES' AND :'est_320000' = 'ANTES' THEN CASE WHEN :'n_int'::int = 0 AND :'n_lin'::int = 0 THEN 'OK' ELSE 'DECIDIR' END
            WHEN :'est_300000' = 'NEUTRA' THEN CASE WHEN :'n_int'::int = 0 AND :'n_orfas'::int = 0 THEN 'OK' ELSE 'DECIDIR' END
            ELSE CASE WHEN :'n_orfas'::int = 0 THEN 'OK' ELSE 'INESPERADO' END END AS est_integracao
\gset
SELECT :'n_int' AS integraveis_ou_integrados_esperado_0_antes_da_ida, :'n_integrado' AS so_integrados, :'n_ip' AS linhas_em_integracao_produtos,
       :'n_lin' AS integracao_linhas_esperado_0_antes_da_ida, :'n_pai' AS linhas_pai, :'n_orfas' AS produtos_com_variante_sem_pai, :'est_integracao' AS estado_integracao;
\echo '   Integração › Produtos por loja e estado:'
SELECT coalesce(t.nome, '(sem loja)') AS loja, ip.estado, count(*) AS produtos FROM public.integracao_produtos ip LEFT JOIN public.tenants t ON t.id = ip.tenant_id GROUP BY 1, 2 ORDER BY 1, 2;

\echo
\echo '== E3. Informativo (não decide nada) =='
\echo '   E3a. Chaves da API ATIVAS (ficam; o mesmo endereço continua valendo — nunca imprime o hash):'
SELECT coalesce(t.nome, '(sem loja)') AS loja, c.nome AS chave, c.final AS final_da_chave, c.criada_em::date AS criada, c.ultimo_uso_em::date AS ultimo_uso
  FROM public.integracao_chaves c LEFT JOIN public.tenants t ON t.id = c.tenant_id WHERE c.revogada_em IS NULL ORDER BY 1, 2;
SELECT count(*) AS n_chaves FROM public.integracao_chaves WHERE revogada_em IS NULL
\gset
\echo '   E3b. Formato do SKU (partes) por loja × ref_sku marcado. Decisão A do dono: loja SEM formato com ref_sku marcado = TODO produto com variantes ganha a falta nova "N cor(es) sem SKU até a cor"; loja COM formato só ganha se alguma cor ficar sem sigla:'
SELECT coalesce(t.nome, '(sem loja)') AS loja, coalesce((tc.sku_config -> 'partes')::text, '(sem formato)') AS partes, coalesce('ref_sku' = ANY (ic.campos), false) AS ref_sku_marcado,
       CASE WHEN CASE WHEN jsonb_typeof(tc.sku_config -> 'partes') = 'array' THEN jsonb_array_length(tc.sku_config -> 'partes') = 0 ELSE true END THEN 'SEM formato' ELSE 'com formato' END AS formato_do_sku
  FROM public.tenants t LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id LEFT JOIN public.integracao_config ic ON ic.tenant_id = t.id ORDER BY 1;
\echo '   E3c. QUANTOS produtos ganham a falta nova, por loja (aproximação por SQL com as MESMAS 3 origens de cor do retrato; a conta exata é a do retrato v=6). É o número para AVISAR O DONO no dia (a cópia: 1 French + 2 Delight):'
WITH va AS (
  SELECT m.id AS modelo_id, m.tenant_id, vt.cor_id
    FROM public.modelos m JOIN public.modelo_tecidos mt ON mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE coalesce(m.origem, 'interno') = 'interno'
  UNION ALL
  SELECT m.id, m.tenant_id, pv.cor_id
    FROM public.modelos m JOIN public.produtos_acabados pa ON pa.modelo_id = m.id JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
   WHERE coalesce(m.origem, 'interno') = 'revenda'
  UNION ALL
  SELECT m.id, m.tenant_id, iv.cor_id
    FROM public.modelos m JOIN public.produtos_importados pi ON pi.modelo_id = m.id JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
   WHERE coalesce(m.origem, 'interno') = 'importado'
), por_loja AS (
  SELECT va.tenant_id, count(DISTINCT va.modelo_id) AS com_variantes,
         count(DISTINCT va.modelo_id) FILTER (WHERE c.id IS NULL OR coalesce(btrim(c.sigla_sku), '') = '') AS com_cor_sem_sigla
    FROM va LEFT JOIN public.cores c ON c.id = va.cor_id GROUP BY 1
), cfg AS (
  SELECT t.id AS tenant_id, t.nome, coalesce('ref_sku' = ANY (ic.campos), false) AS ref_marcado,
         CASE WHEN jsonb_typeof(tc.sku_config -> 'partes') = 'array' THEN jsonb_array_length(tc.sku_config -> 'partes') = 0 ELSE true END AS sem_formato
    FROM public.tenants t LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id LEFT JOIN public.integracao_config ic ON ic.tenant_id = t.id
)
SELECT cfg.nome AS loja, pl.com_variantes AS produtos_com_variantes, pl.com_cor_sem_sigla AS com_cor_sem_sigla,
       CASE WHEN NOT cfg.ref_marcado THEN 0 WHEN cfg.sem_formato THEN pl.com_variantes ELSE pl.com_cor_sem_sigla END AS ganham_a_falta_nova
  FROM por_loja pl JOIN cfg ON cfg.tenant_id = pl.tenant_id ORDER BY 1;
WITH va AS (
  SELECT m.id AS modelo_id, m.tenant_id, vt.cor_id
    FROM public.modelos m JOIN public.modelo_tecidos mt ON mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE coalesce(m.origem, 'interno') = 'interno'
  UNION ALL
  SELECT m.id, m.tenant_id, pv.cor_id
    FROM public.modelos m JOIN public.produtos_acabados pa ON pa.modelo_id = m.id JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
   WHERE coalesce(m.origem, 'interno') = 'revenda'
  UNION ALL
  SELECT m.id, m.tenant_id, iv.cor_id
    FROM public.modelos m JOIN public.produtos_importados pi ON pi.modelo_id = m.id JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
   WHERE coalesce(m.origem, 'interno') = 'importado'
), por_loja AS (
  SELECT va.tenant_id, count(DISTINCT va.modelo_id) AS com_variantes,
         count(DISTINCT va.modelo_id) FILTER (WHERE c.id IS NULL OR coalesce(btrim(c.sigla_sku), '') = '') AS com_cor_sem_sigla
    FROM va LEFT JOIN public.cores c ON c.id = va.cor_id GROUP BY 1
), cfg AS (
  SELECT t.id AS tenant_id, coalesce('ref_sku' = ANY (ic.campos), false) AS ref_marcado,
         CASE WHEN jsonb_typeof(tc.sku_config -> 'partes') = 'array' THEN jsonb_array_length(tc.sku_config -> 'partes') = 0 ELSE true END AS sem_formato
    FROM public.tenants t LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id LEFT JOIN public.integracao_config ic ON ic.tenant_id = t.id
)
SELECT coalesce(sum(CASE WHEN NOT cfg.ref_marcado THEN 0 WHEN cfg.sem_formato THEN pl.com_variantes ELSE pl.com_cor_sem_sigla END), 0) AS n_falta_nova
  FROM por_loja pl JOIN cfg ON cfg.tenant_id = pl.tenant_id
\gset
\echo '   E3d. O-1 "substitutos" (pré-existente; a 350000 só aumenta a frequência): cards com vaga cuja cor SUBSTITUTA tem artigo com bloco próprio no mesmo card (a tela põe a cor no bloco do ARTIGO; a derivação, no da VARIANTE).'
\echo '        No 1º Salvar depois da 350000 esses cards trocam a cor de material (nenhuma se perde). A cópia tem 9 cards / 20 variantes (Resort 27: 2; RESORT 27: 7):'
SELECT c.nome AS colecao, count(DISTINCT mo.id) AS cards, count(*) AS variantes
  FROM public.modelos mo JOIN public.colecoes c ON c.id = mo.colecao_id
  JOIN public.modelo_tecidos mt ON mt.modelo_id = mo.id AND mt.tipo::text IN ('tecido', 'forro')
  JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
 WHERE vt.artigo_id IS DISTINCT FROM mt.artigo_id
   AND EXISTS (SELECT 1 FROM public.modelo_tecidos o WHERE o.modelo_id = mo.id AND o.id <> mt.id AND o.tipo::text IN ('tecido', 'forro') AND o.artigo_id = vt.artigo_id)
   AND EXISTS (SELECT 1 FROM public.plan_tecido_slots s WHERE s.modelo_id = mo.id)
 GROUP BY 1 ORDER BY 1;
SELECT count(DISTINCT mo.id) AS subst_cards, count(*) AS subst_variantes
  FROM public.modelos mo JOIN public.modelo_tecidos mt ON mt.modelo_id = mo.id AND mt.tipo::text IN ('tecido', 'forro')
  JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
 WHERE vt.artigo_id IS DISTINCT FROM mt.artigo_id
   AND EXISTS (SELECT 1 FROM public.modelo_tecidos o WHERE o.modelo_id = mo.id AND o.id <> mt.id AND o.tipo::text IN ('tecido', 'forro') AND o.artigo_id = vt.artigo_id)
   AND EXISTS (SELECT 1 FROM public.plan_tecido_slots s WHERE s.modelo_id = mo.id)
\gset
\echo '   E3e. Horário calmo? (175000/180000/340000 travam tabela por milissegundos; 300000 também; lock_timeout 1500ms — 55P03/40P01 = nada mudou, rodar de novo):'
SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) AS consultas_ativas,
       (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) AS transacoes_com_mais_de_1min__esperado_0;
\echo '   E3f. Provedor de locale do banco (i = ICU, c = libc):'
SELECT datlocprovider FROM pg_database WHERE datname = current_database();
SELECT (SELECT count(*) FROM public.tenants) AS lojas, (SELECT count(*) FROM public.modelos) AS modelos, (SELECT count(*) FROM public.modelo_kanban_historico) AS kanban_hist,
       (SELECT count(*) FROM public.audit_log) AS audit_log, (SELECT count(*) FROM public.ocs_tecido) AS ocs_tecido
\gset

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- SITUAÇÃO
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== SITUAÇÃO =='
SELECT CASE WHEN 'INESPERADO' IN (:'situacao_banco', :'est_intocadas', :'est_defacl', :'est_acl_novas', :'est_integracao', :'est_marca') THEN 'INESPERADO'
            WHEN 'DECIDIR' IN (:'est_grade', :'est_marca', :'est_integracao') THEN 'DECIDIR'
            ELSE :'situacao_banco' END AS situacao
\gset
SELECT :'situacao' = 'INESPERADO' AS pare_inesperado, :'situacao' = 'DECIDIR' AS pare_decidir
\gset
\if :pare_inesperado
  \echo 'VEREDITO PARE: há estado fora do esperado (linhas acima). Nada foi aplicado.'
\elif :pare_decidir
  \echo 'VEREDITO PARE: há DECISÃO DO DONO pendente (custo fechado com grade incoerente, bloco duplicado, marca pendente ou integrável/integrado ≠ 0): PERGUNTE pelo painel; este script nunca decide por ele.'
\else
  \echo 'VEREDITO ok (a situação vem na linha RESULTADO situacao abaixo; só PRE-IDA permite começar a ida; MEIO/NEUTRA = retomar).'
\endif

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/volta.sh leem; não edite) =='
\echo RESULTADO m130000 :est_130000
\echo RESULTADO m140000 :est_140000
\echo RESULTADO m150000 :est_150000
\echo RESULTADO m160000 :est_160000
\echo RESULTADO m170000 :est_170000
\echo RESULTADO m175000 :est_175000
\echo RESULTADO m176000 :est_176000
\echo RESULTADO m180000 :est_180000
\echo RESULTADO m250000 :est_250000
\echo RESULTADO m260000 :est_260000
\echo RESULTADO m300000 :est_300000
\echo RESULTADO m310000 :est_310000
\echo RESULTADO m320000 :est_320000
\echo RESULTADO m330000 :est_330000
\echo RESULTADO m340000 :est_340000
\echo RESULTADO m350000 :est_350000
\echo RESULTADO ordem :est_ordem
\echo RESULTADO intocadas :est_intocadas
\echo RESULTADO default_acl :est_defacl
\echo RESULTADO acl_novas :est_acl_novas
\echo RESULTADO grade :est_grade
\echo RESULTADO marca :est_marca
\echo RESULTADO integracao :est_integracao
\echo RESULTADO funcoes_fora_da_cadeia :fn_fora_da_cadeia
\echo RESULTADO linhas_incoerentes :linhas_incoerentes
\echo RESULTADO cards_incoerentes :cards_incoerentes
\echo RESULTADO internas_sem_celula :internas_sem_celula
\echo RESULTADO custo_fechado_incoerente :custo_fechado_incoerente
\echo RESULTADO blocos_duplicados :blocos_duplicados
\echo RESULTADO proporcao_marca_pendente :proporcao_marca_pendente
\echo RESULTADO correcao_cards :correcao_cards
\echo RESULTADO integraveis_integrados :n_int
\echo RESULTADO integracao_linhas :n_lin
\echo RESULTADO linhas_pai :n_pai
\echo RESULTADO produtos_variante_sem_pai :n_orfas
\echo RESULTADO chaves_ativas :n_chaves
\echo RESULTADO produtos_com_falta_nova :n_falta_nova
\echo RESULTADO substitutos_cards :subst_cards
\echo RESULTADO substitutos_variantes :subst_variantes
\echo RESULTADO soma_grade_total :soma_grade_total
\echo RESULTADO lojas :lojas
\echo RESULTADO modelos :modelos
\echo RESULTADO kanban_hist :kanban_hist
\echo RESULTADO audit_log :audit_log
\echo RESULTADO ocs_tecido :ocs_tecido
\echo RESULTADO situacao :situacao
ROLLBACK;
