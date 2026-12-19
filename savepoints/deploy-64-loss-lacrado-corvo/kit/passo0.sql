-- DEPLOY 64 (64º) — LOSS geral + LACRADO (botão Fechar/Fechado + trava) + CORVO + Explosão com conferência — PASSO 0 (SÓ LEITURA).
-- As migrations vêm das listas do lib-kit.sh: CHAVES_BASE (já em produção: as 16 do Deploy A + 370000 + 375000 do 63º) + CHAVES_IDA (as 12 que a ida aplica) + CHAVES_LIGA (a 450000, etapa SEPARADA depois do site).
-- Rodar:  ./passo0.sh   (o passo0.sh lê a URL de ~/.sistrama/producao-db-url, confere o git, roda a consulta do Loss e passa tudo pelos -v abaixo)
--   psql -X -q -v ON_ERROR_STOP=1 -v "pins=$(pins_blob)" -v "pins_md5=..." -v "nmig=$N_TODAS" -v "ordem=$ORDEM_DEPLOY" -v "ida_keys=$CHAVES_IDA" -v "liga_keys=$CHAVES_LIGA" -v lg_<coluna>=<valor> ... -f passo0.sql
-- É uma transação BEGIN TRANSACTION READ ONLY (o servidor RECUSA qualquer escrita) e termina em ROLLBACK. NENHUM md5 está escrito aqui: vêm do pins.txt (-v pins=...), que o repin.sh deriva do TEXTO das
-- migrations (bloco ACCEPTED-MD5 dos cabeçalhos; `deriva-pins.pl`). O estado de cada migration sai da posição do md5 VIVO na cadeia ANTES -> DEPOIS(1) -> DEPOIS(2)... NA ORDEM DO DEPLOY (-v ordem: a 450000 é a ÚLTIMA,
-- embora o número dela fique no meio; por isso a ordem NÃO é a do prefixo numérico).
--
-- O QUE ELE PROVA PARA O DEPLOY 64: (1) as 18 migrations da BASE (Deploy A + 63º) estão TODAS em DEPOIS (funções, objetos, dependências) — o 64º só vale por cima do 63º; (2) as 12 da ida estão todas em ANTES (PRE-IDA) ou
-- todas em DEPOIS (POS-IDA: o que o portão do site exige) ou no meio (MEIO: retomar); (3) a 450000 só pode estar DEPOIS se as outras 12 estão (LIGADA); (4) VOLTOU = ninguém em DEPOIS e alguma NEUTRA (o _down sem _down_drop deixa
-- coluna/gatilho/CHECK no lugar; a ida pode ser refeita); (5) as travas de segurança novas (Loss geral = baixa_mudaria; porta direta de escrita; chave de permissão já concedida) e o estado dos dados.
-- Quem lista as migrations do repositório que NÃO estão em produção é o git (passo0.sh sem argumentos: `git diff` do 63º até o HEAD em supabase/ = só as migrations/inversos/consulta deste deploy).
--
-- COMO LER: todo estado fora do esperado traz a palavra I-N-E-S-P-E-R-A-D-O (escrita junta) na linha de estado e em "RESULTADO ... situacao". Se aparecer = PARE e avise (nada foi aplicado).
-- Cada migration diz ANTES | DEPOIS | NEUTRA | INESPERADO e a "situacao" resume: PRE-IDA | MEIO | POS-IDA | LIGADA | VOLTOU | INESPERADO.
-- Itens que mandam PARAR mesmo com a cadeia em ordem (RESULTADO lossg, grants, chave_lacrado = PARE): Loss geral (antes da 440000), porta direta de escrita nas tabelas travadas, chave de permissão do Lacrado já concedida (antes da 469000).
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
\if :{?pins_md5}
\else
  \echo 'PARE: falta o -v pins_md5 (o md5 do blob de pinos): rode ./passo0.sh.'
  \quit
\endif
\if :{?nmig}
\else
  \echo 'PARE: falta o -v nmig (o número de migrations do blob de pinos): rode ./passo0.sh.'
  \quit
\endif
\if :{?ordem}
\else
  \echo 'PARE: falta o -v ordem (a ORDEM DO DEPLOY das migrations: base, ida, 450000 por último): rode ./passo0.sh.'
  \quit
\endif
\if :{?ida_keys}
\else
  \echo 'PARE: falta o -v ida_keys (as migrations que a IDA aplica): rode ./passo0.sh.'
  \quit
\endif
\if :{?liga_keys}
\else
  \echo 'PARE: falta o -v liga_keys (a migration que LIGA a Explosão, depois do site): rode ./passo0.sh.'
  \quit
\endif
\if :{?lg_baixa_mudaria}
\else
  \echo 'PARE: falta o resultado da consulta do Loss geral (-v lg_*, de supabase/consultas/lossg_passo0.sql): rode ./passo0.sh.'
  \quit
\endif
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '2s';

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- pinos: integridade do blob (o md5 que o shell calculou tem de ser o do texto que o psql recebeu) + todas as migrations do blob na ORDEM do deploy
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
)
SELECT count(*) FILTER (WHERE tag = 'FN') AS p_n_fn, count(DISTINCT k) FILTER (WHERE tag = 'FN') AS p_n_k,
       count(*) FILTER (WHERE tag IN ('FN', 'ALT', 'NEU', 'FICA', 'DEP', 'EXI', 'XTRG', 'XCOL', 'XCHK', 'ACL', 'TRG', 'IDX', 'CHK', 'COL') AND NOT (k = ANY (string_to_array(:'ordem', ' ')))) AS p_fora_da_ordem,
       cardinality(string_to_array(:'ordem', ' ')) AS p_n_ordem,
       (SELECT count(DISTINCT x) FROM unnest(string_to_array(:'ordem', ' ')) AS x) AS p_n_ordem_dist,
       (md5(:'pins') = :'pins_md5') AS p_integro
  FROM p
\gset
SELECT (:'p_integro'::boolean AND :'p_n_k'::int = :'nmig'::int AND :'p_n_ordem'::int = :'nmig'::int AND :'p_n_ordem_dist'::int = :'nmig'::int AND :'p_fora_da_ordem'::int = 0 AND :'p_n_fn'::int > 100) AS pins_completos
\gset
\if :pins_completos
\else
  \echo 'PARE: o blob de pinos está incompleto ou foi alterado no caminho (md5 do blob, número de migrations, ordem do deploy, chave fora da ordem): rode ./repin.sh e confira o pins.txt.'
  \quit
\endif

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- A. FUNÇÕES: o md5 VIVO de cada função que as migrations criam/trocam x a CADEIA dos cabeçalhos (ANTES -> DEPOIS da 1ª -> DEPOIS da 2ª ...), NA ORDEM DO DEPLOY
--    nível 0 = o ANTES (md5 de produção hoje, ou ausente se a função é NOVA, ou o texto NEUTRO que o _down deixa); nível N = o DEPOIS da N-ésima migration que redefine a função.
--    Uma migration está "aplicada" para uma função se o nível vivo >= a posição dela na cadeia. md5 fora da cadeia = OUTRO (outra frente mexeu / banco defasado) = I-N-E-S-P-E-R-A-D-O.
--    FICA = função NOVA que o _down da migration NÃO apaga (ou troca por outro texto): vale ausente (nível 0) OU no texto DEPOIS; não decide ANTES/DEPOIS da migration, mas, com a migration em DEPOIS, ela TEM de estar lá.
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== A. Funções: md5 vivo × cadeia dos cabeçalhos (por migration, na ordem do deploy) =='
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), ord AS (
  SELECT t.k, t.o::int AS ord FROM unnest(string_to_array(:'ordem', ' ')) WITH ORDINALITY AS t(k, o)
), fn AS (
  SELECT p.k, p.c3 AS sig, p.c4 AS antes, p.c5 AS depois, ord.ord,
         row_number() OVER (PARTITION BY p.c3 ORDER BY ord.ord) AS pos,
         EXISTS (SELECT 1 FROM p f WHERE f.tag = 'FICA' AND f.k = p.k AND f.c3 = p.c3) AS fica
    FROM p JOIN ord ON ord.k = p.k WHERE p.tag = 'FN'
), neu AS (
  SELECT c3 AS sig, c4 AS md5 FROM p WHERE tag = 'NEU'
), alt AS (
  -- 2º texto de ANTES que a guarda da migration k também aceita (a 410000/440000: produção = o FN, cópia local = o ALT): vale como "ainda ANTES de k" = nível (posição de k na cadeia) - 1
  SELECT a.sig, a.md5, (SELECT f.pos - 1 FROM fn f WHERE f.k = a.k AND f.sig = a.sig)::int AS nv
    FROM (SELECT k, c3 AS sig, c4 AS md5 FROM p WHERE tag = 'ALT') a
), live AS (
  SELECT s.sig, to_regprocedure(s.sig) AS oid, md5(pg_get_functiondef(to_regprocedure(s.sig))) AS m FROM (SELECT DISTINCT sig FROM fn) s
), nivel AS (
  SELECT l.sig, l.m,
         CASE WHEN l.oid IS NULL THEN CASE WHEN (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) = '-' THEN 0 END
              WHEN l.m = (SELECT f.antes FROM fn f WHERE f.sig = l.sig AND f.pos = 1) THEN 0
              WHEN l.m = (SELECT n.md5 FROM neu n WHERE n.sig = l.sig) THEN 0
              WHEN l.m IN (SELECT a.md5 FROM alt a WHERE a.sig = l.sig) THEN (SELECT min(a.nv) FROM alt a WHERE a.sig = l.sig AND a.md5 = l.m)
              ELSE (SELECT max(f.pos)::int FROM fn f WHERE f.sig = l.sig AND f.depois = l.m) END AS nv
    FROM live l
), det AS (
  SELECT f.k, f.sig, f.antes, f.depois, f.pos, f.ord, f.fica, n.nv, n.m,
         CASE WHEN n.nv IS NULL THEN 'OUTRO' WHEN n.nv >= f.pos THEN 'DEPOIS' ELSE 'ANTES' END AS st
    FROM fn f JOIN nivel n ON n.sig = f.sig
)
SELECT coalesce(jsonb_agg(to_jsonb(det) ORDER BY ord, sig), '[]'::jsonb) AS fnj FROM det
\gset

-- fsj = {"<chave>": ANTES|DEPOIS|INESPERADO} por migration (só a parte FUNÇÕES; objetos entram em B). Dinâmico: as chaves vêm do pins.txt (nenhuma lista fixa aqui).
SELECT jsonb_object_agg(k, CASE WHEN n_out > 0 THEN 'INESPERADO'
                                WHEN n_nf = 0 THEN CASE WHEN n_f_dep = n_f THEN 'DEPOIS' WHEN n_f_ant = n_f THEN 'ANTES' ELSE 'INESPERADO' END
                                WHEN n_nf_dep = n_nf THEN CASE WHEN n_f_ant > 0 THEN 'INESPERADO' ELSE 'DEPOIS' END
                                WHEN n_nf_ant = n_nf THEN 'ANTES'
                                ELSE 'INESPERADO' END) AS fsj,
       coalesce(sum(n_out), 0) AS fn_fora_da_cadeia
FROM (SELECT d.k, count(*) FILTER (WHERE d.st = 'OUTRO') AS n_out,
             count(*) FILTER (WHERE NOT d.fica) AS n_nf, count(*) FILTER (WHERE NOT d.fica AND d.st = 'DEPOIS') AS n_nf_dep, count(*) FILTER (WHERE NOT d.fica AND d.st = 'ANTES') AS n_nf_ant,
             count(*) FILTER (WHERE d.fica) AS n_f, count(*) FILTER (WHERE d.fica AND d.st = 'DEPOIS') AS n_f_dep, count(*) FILTER (WHERE d.fica AND d.st = 'ANTES') AS n_f_ant
        FROM jsonb_to_recordset(:'fnj'::jsonb) AS d(k text, st text, fica boolean) GROUP BY d.k) x
\gset

-- o relatório: 1 linha por migration (quantas funções no DEPOIS / no ANTES / fora da cadeia) e, logo abaixo, cada função FORA da cadeia (o que o dono cola de volta)
SELECT d.k AS migration, count(*) AS funcoes, count(*) FILTER (WHERE d.st = 'DEPOIS') AS no_depois, count(*) FILTER (WHERE d.st = 'ANTES') AS no_antes, count(*) FILTER (WHERE d.st = 'OUTRO') AS fora_da_cadeia,
       count(*) FILTER (WHERE d.fica) AS que_ficam_no_down
  FROM jsonb_to_recordset(:'fnj'::jsonb) AS d(k text, st text, fica boolean, ord int)
 GROUP BY d.k, d.ord ORDER BY d.ord;
\echo '   Funções FORA da cadeia (md5 vivo que não é o ANTES, nem o DEPOIS de nenhuma migration, nem o NEUTRO) — vazio = tudo no lugar:'
SELECT d.sig AS funcao, coalesce(left(d.m, 8), 'ausente') AS md5_vivo,
       coalesce(left(NULLIF(d.antes, '-'), 8), 'ausente') || ' → ' || (SELECT string_agg(left(x.depois, 8), ' → ' ORDER BY x.pos) FROM jsonb_to_recordset(:'fnj'::jsonb) AS x(sig text, depois text, pos int) WHERE x.sig = d.sig) AS cadeia_esperada
  FROM jsonb_to_recordset(:'fnj'::jsonb) AS d(k text, sig text, antes text, depois text, pos int, m text, st text)
 WHERE d.st = 'OUTRO' AND d.pos = 1 ORDER BY 1;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- B. OBJETOS (colunas, gatilhos, índices, CHECK, ACL) que as migrations criam: ANTES = ausentes; DEPOIS = todos no lugar e na definição do cabeçalho; qualquer meio-termo = I-N-E-S-P-E-R-A-D-O
--    (1) as 5 migrations da BASE com objetos (175000/180000/250000/300000/340000) = blocos fixos do kit do Deploy A (nomes de objeto escritos aqui; md5/definição vêm dos pinos);
--    (2) as migrations NOVAS (64º) = genérico: XTRG (gatilho existe, ligado), XCOL (coluna existe com o tipo), XCHK (CHECK existe), ACL (proacl das funções antigas que a 420000 fecha) — tudo vindo dos pinos.
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== B. Objetos criados pelas migrations (colunas, gatilhos, índices, CHECK, ACL) =='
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

-- (2) as migrations NOVAS (genérico, vindo dos pinos XTRG/XCOL/XCHK/ACL): por objeto ANTES (ausente / ACL de antes) | DEPOIS (no lugar) | INESPERADO (existe diferente: tipo, desligado, ACL estranha);
--     por migration: todos DEPOIS = DEPOIS; todos ANTES = ANTES; qualquer mistura = INESPERADO (a migration é atômica).
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4, split_part(l, '|', 5) AS c5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), xt AS (
  SELECT k, CASE WHEN en IS NULL THEN 'ANTES' WHEN en = 'O' THEN 'DEPOIS' ELSE 'INESPERADO' END AS s
    FROM (SELECT k, (SELECT t.tgenabled::text FROM pg_trigger t WHERE t.tgname = c4 AND t.tgrelid = to_regclass('public.' || c3) AND NOT t.tgisinternal ORDER BY t.oid LIMIT 1) AS en FROM p WHERE tag = 'XTRG') z
), xc AS (
  SELECT k, CASE WHEN NOT existe THEN 'ANTES' WHEN ok THEN 'DEPOIS' ELSE 'INESPERADO' END AS s
    FROM (SELECT k, EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || c3) AND a.attname = c4 AND NOT a.attisdropped) AS existe,
                 EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || c3) AND a.attname = c4 AND NOT a.attisdropped AND format_type(a.atttypid, a.atttypmod) = c5) AS ok
            FROM p WHERE tag = 'XCOL') z
), xk AS (
  SELECT k, CASE WHEN EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public.' || c3) AND c.conname = c4 AND c.contype = 'c') THEN 'DEPOIS' ELSE 'ANTES' END AS s
    FROM p WHERE tag = 'XCHK'
), xa AS (  -- ACL: o proacl vivo (ordenado) é o de ANTES (c4) ou o de DEPOIS (c5)? função ausente / outra ACL = INESPERADO
  SELECT k, CASE WHEN live_acl IS NOT DISTINCT FROM antes_acl AND live_acl IS NOT NULL THEN 'ANTES'
                 WHEN live_acl IS NOT DISTINCT FROM depois_acl AND live_acl IS NOT NULL THEN 'DEPOIS'
                 ELSE 'INESPERADO' END AS s
    FROM (SELECT k,
                 (SELECT array_agg(a ORDER BY a) FROM unnest(pr.proacl::text[]) AS a) AS live_acl,
                 (SELECT array_agg(a ORDER BY a) FROM unnest(string_to_array(btrim(c4, '{}'), ',')) AS a) AS antes_acl,
                 (SELECT array_agg(a ORDER BY a) FROM unnest(string_to_array(btrim(c5, '{}'), ',')) AS a) AS depois_acl
            FROM p LEFT JOIN pg_proc pr ON pr.oid = to_regprocedure(p.c3) WHERE p.tag = 'ACL') z
), u AS (
  SELECT * FROM xt UNION ALL SELECT * FROM xc UNION ALL SELECT * FROM xk UNION ALL SELECT * FROM xa
)
SELECT coalesce(jsonb_object_agg(k, CASE WHEN n_in > 0 THEN 'INESPERADO' WHEN n_dep = n THEN 'DEPOIS' WHEN n_ant = n THEN 'ANTES' ELSE 'INESPERADO' END), '{}'::jsonb) AS xoj
  FROM (SELECT k, count(*) AS n, count(*) FILTER (WHERE s = 'DEPOIS') AS n_dep, count(*) FILTER (WHERE s = 'ANTES') AS n_ant, count(*) FILTER (WHERE s = 'INESPERADO') AS n_in FROM u GROUP BY k) y
\gset

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- estado final de cada migration
--   sem objetos: = função.  Com objetos: DEPOIS = função DEPOIS + objetos DEPOIS | ANTES = os dois ANTES | NEUTRA = função ANTES (a do gatilho NEUTRA / só as que ficam) com os objetos ainda lá (depois de um _down sem _down_drop)
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- estj = {"<chave>": ANTES|DEPOIS|NEUTRA|INESPERADO}: função (fsj) + objetos (os_* da base + xoj das novas; as demais = 'n/a')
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
    LEFT JOIN (SELECT v.k, v.os FROM (VALUES ('175000', :'os_175000'), ('180000', :'os_180000'), ('250000', :'os_250000'), ('300000', :'os_300000'), ('340000', :'os_340000')) AS v(k, os)
               UNION ALL SELECT x.k, x.os FROM jsonb_each_text(:'xoj'::jsonb) AS x(k, os)) AS o ON o.k = f.k
) x
\gset

\echo '   Estado de cada migration, NA ORDEM DO DEPLOY (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula; NEUTRA = voltou pelo _down e ficaram objetos; a BASE tem de estar toda em DEPOIS):'
SELECT o.k AS migration, e.est AS estado,
       CASE WHEN o.k = ANY (string_to_array(:'liga_keys', ' ')) THEN 'LIGA (depois do site)' WHEN o.k = ANY (string_to_array(:'ida_keys', ' ')) THEN 'ida do 64º' ELSE 'base (já em produção)' END AS papel
  FROM unnest(string_to_array(:'ordem', ' ')) WITH ORDINALITY AS o(k, ord)
  JOIN jsonb_each_text(:'estj'::jsonb) AS e(k, est) ON e.k = o.k ORDER BY o.ord;

-- a ORDEM é um PREFIXO NA ORDEM DO DEPLOY: nenhuma migration em DEPOIS depois de uma que NÃO está em DEPOIS (a ida e a volta são LIFO; a 450000 é a última).
SELECT CASE WHEN count(*) FILTER (WHERE est = 'INESPERADO') > 0 THEN 'INESPERADO'
            WHEN count(*) FILTER (WHERE est = 'DEPOIS' AND antes_nao_depois) > 0 THEN 'INESPERADO'
            ELSE 'OK' END AS est_ordem,
       count(*) FILTER (WHERE est = 'DEPOIS') AS n_depois, count(*) FILTER (WHERE est = 'ANTES') AS n_antes, count(*) FILTER (WHERE est = 'NEUTRA') AS n_neutra,
       count(*) FILTER (WHERE est = 'INESPERADO') AS n_inesperado
  FROM (SELECT e.k, e.est, coalesce(bool_or(e.est <> 'DEPOIS') OVER (ORDER BY o.ord ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), false) AS antes_nao_depois
          FROM jsonb_each_text(:'estj'::jsonb) AS e(k, est)
          JOIN unnest(string_to_array(:'ordem', ' ')) WITH ORDINALITY AS o(k, ord) ON o.k = e.k) z
\gset
SELECT :'est_ordem' AS estado_ordem, :'n_depois' AS em_depois, :'n_antes' AS em_antes, :'n_neutra' AS em_neutra, :'n_inesperado' AS inesperadas;

-- a BASE (nem ida nem liga), a IDA (ida_keys) e a LIGA (liga_keys), cada uma com a sua conta
SELECT count(*) FILTER (WHERE NOT (k = ANY (string_to_array(:'ida_keys', ' '))) AND NOT (k = ANY (string_to_array(:'liga_keys', ' ')))) AS base_total,
       count(*) FILTER (WHERE NOT (k = ANY (string_to_array(:'ida_keys', ' '))) AND NOT (k = ANY (string_to_array(:'liga_keys', ' '))) AND est = 'DEPOIS') AS base_depois,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' '))) AS ida_total,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' ')) AND est = 'DEPOIS') AS ida_depois,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' ')) AND est = 'ANTES') AS ida_antes,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'ida_keys', ' ')) AND est = 'NEUTRA') AS ida_neutra,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'liga_keys', ' '))) AS liga_total,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'liga_keys', ' ')) AND est = 'DEPOIS') AS liga_depois,
       count(*) FILTER (WHERE k = ANY (string_to_array(:'liga_keys', ' ')) AND est = 'ANTES') AS liga_antes
  FROM jsonb_each_text(:'estj'::jsonb) AS e(k, est)
\gset
SELECT :'base_depois' || ' de ' || :'base_total' AS base_63_em_depois, :'ida_depois' || ' de ' || :'ida_total' AS ida_em_depois, :'ida_antes' || ' de ' || :'ida_total' AS ida_em_antes,
       :'ida_neutra' || ' de ' || :'ida_total' AS ida_em_neutra, :'liga_depois' || ' de ' || :'liga_total' AS liga_em_depois;

-- situacao do BANCO (cadeia): INESPERADO se algo saiu da cadeia/ordem OU se a base (Deploy A + 63º) NÃO está inteira em DEPOIS (o 64º só vale por cima do 63º);
--   LIGADA = ida toda + 450000 em DEPOIS | POS-IDA = ida toda em DEPOIS, 450000 em ANTES (o que o portão do site exige) | PRE-IDA = ida toda em ANTES | VOLTOU = nenhuma da ida em DEPOIS e alguma NEUTRA | MEIO = o resto
SELECT CASE WHEN :'n_inesperado'::int > 0 OR :'est_ordem' = 'INESPERADO' THEN 'INESPERADO'
            WHEN :'base_depois'::int <> :'base_total'::int THEN 'INESPERADO'
            WHEN :'liga_total'::int > 0 AND :'liga_depois'::int = :'liga_total'::int AND :'ida_depois'::int = :'ida_total'::int THEN 'LIGADA'
            WHEN :'liga_depois'::int > 0 THEN 'INESPERADO'
            WHEN :'ida_depois'::int = :'ida_total'::int THEN 'POS-IDA'
            WHEN :'ida_antes'::int = :'ida_total'::int THEN 'PRE-IDA'
            WHEN :'ida_depois'::int = 0 THEN 'VOLTOU'
            ELSE 'MEIO' END AS situacao_banco
\gset


-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- C. O QUE A ENTREGA NÃO TOCA mas depende (md5 COMPLETO exigido pelas guardas): dependências que não são funções da cadeia + a função "intocada" do pai-cor + o gatilho do kanban (PINADO que não é nosso)
--    + as dependências por EXISTÊNCIA/RETORNO (EXI: funções que a migration só chama; o texto delas muda com o tempo, mas o nome, os argumentos e o tipo de retorno não) + a coluna modelos.lacrado (60º)
--    Valem em QUALQUER estado (nenhuma migration as muda). Dependência que é função da cadeia (ex.: _lacrado_card) é conferida pela própria guarda de cada migration, no momento de aplicar.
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
-- dependências por EXISTÊNCIA + tipo de retorno (EXI): a função tem de existir com os mesmos argumentos e o mesmo retorno (espaços ignorados)
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
), exi AS (
  SELECT k, c3 AS sig, c4 AS retorno, to_regprocedure(c3) AS oid FROM p WHERE tag = 'EXI'
)
SELECT count(*) AS exi_total, count(*) FILTER (WHERE oid IS NULL OR replace(pg_get_function_result(oid), ' ', '') IS DISTINCT FROM replace(retorno, ' ', '')) AS exi_fora
  FROM exi
\gset
\echo '   Dependências por existência/retorno fora do esperado (vazio = tudo no lugar):'
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS k, split_part(l, '|', 3) AS c3, split_part(l, '|', 4) AS c4
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
)
SELECT k AS migration, c3 AS funcao, coalesce(pg_get_function_result(to_regprocedure(c3)), 'ausente') AS achado, c4 AS esperado
  FROM p WHERE tag = 'EXI' AND (to_regprocedure(c3) IS NULL OR replace(pg_get_function_result(to_regprocedure(c3)), ' ', '') IS DISTINCT FROM replace(c4, ' ', '')) ORDER BY 1, 2;
-- modelos.lacrado (boolean NOT NULL, do 60º): a 470000/480000/510000 recusam sem ela
SELECT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.modelos') AND a.attname = 'lacrado' AND NOT a.attisdropped AND a.attnotnull AND format_type(a.atttypid, a.atttypmod) = 'boolean') AS col_lacrado_ok
\gset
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
SELECT CASE WHEN :'fora_do_esperado'::int = 0 AND :'gatilhos_fora'::int = 0 AND :'exi_fora'::int = 0 AND :'col_lacrado_ok'::boolean THEN 'OK' ELSE 'INESPERADO' END AS est_intocadas
\gset
SELECT :'dependencias_externas' AS dependencias_externas_conferidas, :'fora_do_esperado' AS fora_do_esperado, :'exi_total' AS dependencias_exi_conferidas, :'exi_fora' AS exi_fora,
       :'col_lacrado_ok' AS coluna_modelos_lacrado_ok, :'gatilhos_pinados_externos' AS gatilhos_pinados_externos, :'gatilhos_fora' AS gatilhos_fora, :'est_intocadas' AS estado_intocadas;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- D. SEGURANÇA / AMBIENTE
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== D. pg_default_acl do postgres em public para FUNÇÕES (a pós-condição das migrations exige a ACL exata; vale até a ida terminar) =='
SELECT coalesce((SELECT array_agg(a::text ORDER BY a::text)::text FROM pg_default_acl d, unnest(d.defaclacl) AS a
                  WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = 'f'), '(nenhum)') AS defacl
\gset
SELECT CASE WHEN :'situacao_banco' IN ('POS-IDA', 'LIGADA') THEN 'n/a'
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
-- F. TRAVAS DE SEGURANÇA DO 64º (cada uma manda PARAR; só leitura)
--    F1. LOSS GERAL (consulta supabase/consultas/lossg_passo0.sql, rodada pelo shell: os valores chegam em -v lg_*): a 440000 troca a baixa de aviamento; a guarda dela recusa a ida se a baixa MUDARIA.
--        PARE (antes da 440000 em DEPOIS): nulos_em_cad_cortado > 0 OU baixa_mudaria > 0 OU baixa_antiga <> baixa_nova. Depois da 440000 os números mudam com o USO e viram só informação.
--    F2. PORTA DIRETA DE ESCRITA: as travas (gatilhos por auth.uid()) NÃO barram quem escreve SEM JWT. anon/PUBLIC com INSERT/UPDATE/DELETE nas tabelas travadas (ou authenticated nas 8 do pedido da OC do comprado
--        + modelo_grades/cad_grades) = a trava seria contornável = PARE (é o mesmo teste da guarda da 510000, estendido). authenticated com escrita SÓ POR COLUNA nessas tabelas também é PARE, exceto mix_id/modelo_id
--        de produtos_acabados/produtos_importados (as 2 colunas inofensivas conhecidas: só AVISO).
--    F3. A chave criacao_planejamento:fechar_lacrado JÁ concedida em user_permissions/papel_permissoes: a 469000 RECUSA (alguém a concedeu antes de a delegação existir).
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== F1. Loss geral (lossg_passo0.sql): baixa de aviamento e linhas vazias da Explosão =='
SELECT :'lg_nulos_aviamento' AS nulos_aviamento, :'lg_nulos_insumo' AS nulos_insumo, :'lg_nulos_em_cad_cortado' AS nulos_em_cad_cortado, :'lg_baixa_mudaria' AS baixa_mudaria,
       :'lg_baixa_antiga' AS baixa_antiga, :'lg_baixa_nova' AS baixa_nova, :'lg_zero_com_planejada_nao_cortado' AS zero_com_planejada_nao_cortado, :'lg_lojas_com_requisito_separar_enviar' AS lojas_com_requisito_separar_enviar;
SELECT coalesce((:'estj'::jsonb ->> '440000'), 'n/a') AS estado_440000
\gset
SELECT CASE WHEN :'estado_440000' = 'DEPOIS' THEN 'INFO'
            WHEN :'lg_nulos_em_cad_cortado'::numeric > 0 OR :'lg_baixa_mudaria'::numeric > 0 OR :'lg_baixa_antiga'::numeric <> :'lg_baixa_nova'::numeric THEN 'PARE'
            ELSE 'OK' END AS est_lossg
\gset
\echo '   (a) Linhas de aviamento (CAD enviado ao corte) cuja baixa MUDARIA com a regra nova (mostro até 40; o total vem na linha de baixo; a lista COMPLETA, em arquivo: ./manter-estoque.sh --lista). Vazio = nenhuma:'
SELECT t.nome AS loja, m.ref AS ref, m.nome AS produto, av.codigo AS aviamento, ca.quantidade_separar AS a_separar, ca.quantidade_enviar AS planejada,
       COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) AS baixa_de_hoje, COALESCE(ca.quantidade_separar, 0) AS baixa_nova
  FROM public.cad_aviamentos ca
  JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
  LEFT JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
  LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id
 WHERE ca.aviamento_id IS NOT NULL
   AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0)
 ORDER BY 1, 2, 4 LIMIT 40;
SELECT :'lg_baixa_mudaria' AS total_de_linhas_que_mudariam, (:'lg_baixa_mudaria'::int > 40) AS mostrei_so_as_40_primeiras;
\echo '   (b) Linhas VAZIAS (NULL = ninguém conferiu) em CAD JÁ CORTADO: aviamento ("a separar") e insumo ("a enviar"). Cada uma é motivo de PARE (com a regra nova a baixa dela seria 0). Mostro até 40; o total vem na linha de baixo. Vazio = nenhuma:'
SELECT 'aviamento' AS tipo, t.nome AS loja, m.ref AS ref, m.nome AS produto, av.codigo AS item, ca.quantidade_enviar AS planejada
  FROM public.cad_aviamentos ca
  JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
  LEFT JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
  LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id
 WHERE ca.quantidade_separar IS NULL
UNION ALL
SELECT 'insumo', t.nome, m.ref, m.nome, e.nome, ce.quantidade_planejada
  FROM public.cad_etiquetas ce
  JOIN public.cad c ON c.id = ce.cad_id AND c.enviado_corte
  LEFT JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
  LEFT JOIN public.etiquetas e ON e.id = ce.etiqueta_id
 WHERE ce.quantidade_enviar IS NULL
 ORDER BY 1, 2, 3, 5 LIMIT 40;
SELECT :'lg_nulos_em_cad_cortado' AS total_de_linhas_vazias_em_cad_cortado, (:'lg_nulos_em_cad_cortado'::int > 40) AS mostrei_so_as_40_primeiras;
\echo '   Linhas VAZIAS (nulas) que NÃO estão em CAD cortado (com a 450000 ligada, o envio à Explosão exige o preenchimento): aviamento + insumo'
SELECT (:'lg_nulos_aviamento'::int + :'lg_nulos_insumo'::int - :'lg_nulos_em_cad_cortado'::int) AS vazias_fora_de_cad_cortado
\gset
SELECT :'vazias_fora_de_cad_cortado' AS vazias_fora_de_cad_cortado;

\echo
\echo '== F2. Porta direta de escrita nas tabelas travadas (anon/PUBLIC em qualquer uma; authenticated nas do pedido da OC do comprado e na grade) =='
WITH alvo(tab, familia) AS (
  VALUES ('ocs_p_acabado_itens', 'oc'), ('ocs_importado_itens', 'oc'), ('ocs_p_acabado', 'oc'), ('ocs_importado', 'oc'), ('produto_acabado_variantes', 'oc'), ('produto_importado_variantes', 'oc'),
         ('produtos_acabados', 'oc'), ('produtos_importados', 'oc'), ('modelo_grades', 'grade'), ('cad_grades', 'grade'), ('modelos', 'card')
), priv(p) AS (VALUES ('INSERT'), ('UPDATE'), ('DELETE')), papel(r) AS (VALUES ('authenticated'), ('anon')),
abertas AS (
  SELECT a.tab, pa.r AS papel, pr.p AS privilegio
    FROM alvo a CROSS JOIN papel pa CROSS JOIN priv pr
   WHERE to_regclass('public.' || a.tab) IS NOT NULL
     AND (CASE WHEN pa.r = 'anon' AND pr.p <> 'DELETE' THEN has_any_column_privilege(pa.r, 'public.' || a.tab, pr.p) ELSE has_table_privilege(pa.r, 'public.' || a.tab, pr.p) END)   -- anon: QUALQUER coluna já é porta aberta (tabela inteira OU só uma coluna); authenticated: tabela inteira (por coluna = só AVISO, abaixo)
     AND (pa.r = 'anon' OR a.familia IN ('oc', 'grade'))   -- authenticated em `modelos` é NORMAL (o gatilho por auth.uid() barra a coluna lacrado e a exclusão do card lacrado)
  UNION ALL
  SELECT a.tab, 'PUBLIC', x.privilege_type
    FROM alvo a JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
   WHERE x.grantee = 0 AND x.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
  UNION ALL
  -- authenticated com escrita SÓ POR COLUNA: qualquer coluna é porta aberta (o gatilho barra por auth.uid(), mas coluna solta em grade/pedido é caminho de escrita direto), EXCETO as 2 colunas conhecidas e inofensivas
  -- mix_id/modelo_id de produtos_acabados/produtos_importados (vínculo do produto com o padrão de mix e com o card; não são de grade nem de pedido)
  SELECT a.tab, 'authenticated (coluna ' || at.attname || ')', x.privilege_type
    FROM alvo a JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
    JOIN pg_attribute at ON at.attrelid = c.oid AND at.attnum > 0 AND NOT at.attisdropped AND at.attacl IS NOT NULL
    CROSS JOIN LATERAL aclexplode(at.attacl) x
   WHERE a.familia IN ('oc', 'grade') AND x.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AND x.privilege_type IN ('INSERT', 'UPDATE')
     AND NOT (a.tab IN ('produtos_acabados', 'produtos_importados') AND at.attname IN ('mix_id', 'modelo_id'))
)
SELECT count(*) AS portas_abertas FROM abertas
\gset
SELECT CASE WHEN :'portas_abertas'::int = 0 THEN 'OK' ELSE 'PARE' END AS est_grants
\gset
SELECT :'portas_abertas' AS portas_abertas_esperado_0, :'est_grants' AS estado_grants;
\echo '   Quais (vazio = nenhuma):'
WITH alvo(tab, familia) AS (
  VALUES ('ocs_p_acabado_itens', 'oc'), ('ocs_importado_itens', 'oc'), ('ocs_p_acabado', 'oc'), ('ocs_importado', 'oc'), ('produto_acabado_variantes', 'oc'), ('produto_importado_variantes', 'oc'),
         ('produtos_acabados', 'oc'), ('produtos_importados', 'oc'), ('modelo_grades', 'grade'), ('cad_grades', 'grade'), ('modelos', 'card')
), priv(p) AS (VALUES ('INSERT'), ('UPDATE'), ('DELETE')), papel(r) AS (VALUES ('authenticated'), ('anon'))
SELECT a.tab AS tabela, pa.r AS papel, pr.p AS privilegio
  FROM alvo a CROSS JOIN papel pa CROSS JOIN priv pr
 WHERE to_regclass('public.' || a.tab) IS NOT NULL AND (CASE WHEN pa.r = 'anon' AND pr.p <> 'DELETE' THEN has_any_column_privilege(pa.r, 'public.' || a.tab, pr.p) ELSE has_table_privilege(pa.r, 'public.' || a.tab, pr.p) END) AND (pa.r = 'anon' OR a.familia IN ('oc', 'grade'))
UNION ALL
SELECT a.tab, 'PUBLIC', x.privilege_type
  FROM alvo a JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab) CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
 WHERE x.grantee = 0 AND x.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
UNION ALL
SELECT a.tab, 'authenticated (coluna ' || at.attname || ')', x.privilege_type
  FROM alvo a JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
  JOIN pg_attribute at ON at.attrelid = c.oid AND at.attnum > 0 AND NOT at.attisdropped AND at.attacl IS NOT NULL
  CROSS JOIN LATERAL aclexplode(at.attacl) x
 WHERE a.familia IN ('oc', 'grade') AND x.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AND x.privilege_type IN ('INSERT', 'UPDATE')
   AND NOT (a.tab IN ('produtos_acabados', 'produtos_importados') AND at.attname IN ('mix_id', 'modelo_id'))
 ORDER BY 1, 2, 3;
\echo '   Outros papéis (que não são postgres/service_role/supabase_admin/authenticated/anon) com escrita de tabela nessas tabelas — só AVISO (quem escreve sem JWT não é barrado pelo gatilho):'
SELECT pg_get_userbyid(x.grantee) AS papel, a.tab AS tabela, string_agg(x.privilege_type, ',' ORDER BY x.privilege_type) AS privilegios
  FROM (VALUES ('ocs_p_acabado_itens'), ('ocs_importado_itens'), ('ocs_p_acabado'), ('ocs_importado'), ('produto_acabado_variantes'), ('produto_importado_variantes'), ('produtos_acabados'), ('produtos_importados'),
               ('modelo_grades'), ('cad_grades'), ('modelos')) AS a(tab)
  JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
  CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
 WHERE x.grantee <> 0 AND x.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
   AND pg_get_userbyid(x.grantee) NOT IN ('postgres', 'service_role', 'supabase_admin', 'authenticated', 'anon')
 GROUP BY 1, 2 ORDER BY 1, 2;
SELECT count(*) AS grants_outros_papeis
  FROM (VALUES ('ocs_p_acabado_itens'), ('ocs_importado_itens'), ('ocs_p_acabado'), ('ocs_importado'), ('produto_acabado_variantes'), ('produto_importado_variantes'), ('produtos_acabados'), ('produtos_importados'),
               ('modelo_grades'), ('cad_grades'), ('modelos')) AS a(tab)
  JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
  CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
 WHERE x.grantee <> 0 AND x.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
   AND pg_get_userbyid(x.grantee) NOT IN ('postgres', 'service_role', 'supabase_admin', 'authenticated', 'anon')
\gset
\echo '   Colunas com escrita direta SÓ POR COLUNA para authenticated nas tabelas da OC/grade. mix_id e modelo_id de produtos_acabados/produtos_importados são as inofensivas CONHECIDAS (só AVISO); QUALQUER OUTRA coluna aqui é PARE (aparece também em "Quais" acima):'
SELECT c.relname AS tabela, string_agg(DISTINCT at.attname || ' (' || x.privilege_type || ')', ', ' ORDER BY at.attname || ' (' || x.privilege_type || ')') AS colunas
  FROM (VALUES ('ocs_p_acabado_itens'), ('ocs_importado_itens'), ('ocs_p_acabado'), ('ocs_importado'), ('produto_acabado_variantes'), ('produto_importado_variantes'), ('produtos_acabados'), ('produtos_importados'),
               ('modelo_grades'), ('cad_grades')) AS a(tab)
  JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
  JOIN pg_attribute at ON at.attrelid = c.oid AND at.attnum > 0 AND NOT at.attisdropped AND at.attacl IS NOT NULL
  CROSS JOIN LATERAL aclexplode(at.attacl) x
 WHERE x.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AND x.privilege_type IN ('INSERT', 'UPDATE')
 GROUP BY 1 ORDER BY 1;
SELECT count(*) AS grants_coluna_authenticated
  FROM (VALUES ('ocs_p_acabado_itens'), ('ocs_importado_itens'), ('ocs_p_acabado'), ('ocs_importado'), ('produto_acabado_variantes'), ('produto_importado_variantes'), ('produtos_acabados'), ('produtos_importados'),
               ('modelo_grades'), ('cad_grades')) AS a(tab)
  JOIN pg_class c ON c.oid = to_regclass('public.' || a.tab)
  JOIN pg_attribute at ON at.attrelid = c.oid AND at.attnum > 0 AND NOT at.attisdropped AND at.attacl IS NOT NULL
  CROSS JOIN LATERAL aclexplode(at.attacl) x
 WHERE x.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AND x.privilege_type IN ('INSERT', 'UPDATE')
   AND a.tab IN ('produtos_acabados', 'produtos_importados') AND at.attname IN ('mix_id', 'modelo_id')   -- só as inofensivas conhecidas (as outras já estão em portas_abertas = PARE)
\gset

\echo
\echo '== F3. Chave criacao_planejamento:fechar_lacrado já concedida (a 469000 recusa se houver) =='
SELECT (SELECT count(*) FROM public.user_permissions WHERE pagina = 'criacao_planejamento:fechar_lacrado')
     + (SELECT count(*) FROM public.papel_permissoes WHERE pagina = 'criacao_planejamento:fechar_lacrado') AS chave_lacrado_linhas
\gset
SELECT coalesce((:'estj'::jsonb ->> '469000'), 'n/a') AS estado_469000
\gset
SELECT CASE WHEN :'chave_lacrado_linhas'::int = 0 THEN 'OK' WHEN :'estado_469000' = 'ANTES' THEN 'PARE' ELSE 'INFO' END AS est_chave469
\gset
SELECT :'chave_lacrado_linhas' AS linhas_com_a_chave, :'estado_469000' AS estado_469000, :'est_chave469' AS estado_chave;

\echo
\echo '== F4. Kanban: lojas e colunas cuja configuração usa a condição separar_enviar_preenchido (só AVISO, nunca PARE) =='
WITH uso AS (
  SELECT tc.tenant_id, 'interno' AS fluxo, j.key AS coluna
    FROM public.tenant_config tc, LATERAL jsonb_each(CASE WHEN jsonb_typeof(tc.kanban_requisitos) = 'object' THEN tc.kanban_requisitos ELSE '{}'::jsonb END) j
   WHERE jsonb_typeof(j.value) = 'array' AND j.value @> '"separar_enviar_preenchido"'::jsonb
  UNION ALL
  SELECT tc.tenant_id, 'revenda/importado', j.key
    FROM public.tenant_config tc, LATERAL jsonb_each(CASE WHEN jsonb_typeof(tc.revenda_kanban_requisitos) = 'object' THEN tc.revenda_kanban_requisitos ELSE '{}'::jsonb END) j
   WHERE jsonb_typeof(j.value) = 'array' AND j.value @> '"separar_enviar_preenchido"'::jsonb
)
SELECT count(DISTINCT tenant_id) AS kanban_sep_env_lojas, count(*) AS kanban_sep_env_colunas FROM uso
\gset
SELECT :'kanban_sep_env_lojas' AS lojas_com_a_condicao, :'kanban_sep_env_colunas' AS colunas_com_a_condicao;
\echo '   Quais (loja, fluxo, coluna; vazio = nenhuma):'
SELECT t.nome AS loja, u.fluxo, u.coluna
  FROM (
    SELECT tc.tenant_id, 'interno' AS fluxo, j.key AS coluna FROM public.tenant_config tc, LATERAL jsonb_each(CASE WHEN jsonb_typeof(tc.kanban_requisitos) = 'object' THEN tc.kanban_requisitos ELSE '{}'::jsonb END) j
     WHERE jsonb_typeof(j.value) = 'array' AND j.value @> '"separar_enviar_preenchido"'::jsonb
    UNION ALL
    SELECT tc.tenant_id, 'revenda/importado', j.key FROM public.tenant_config tc, LATERAL jsonb_each(CASE WHEN jsonb_typeof(tc.revenda_kanban_requisitos) = 'object' THEN tc.revenda_kanban_requisitos ELSE '{}'::jsonb END) j
     WHERE jsonb_typeof(j.value) = 'array' AND j.value @> '"separar_enviar_preenchido"'::jsonb
  ) u LEFT JOIN public.tenants t ON t.id = u.tenant_id
 ORDER BY 1, 2, 3 LIMIT 40;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- E. DADOS (só contagens: o que a ida compara ANTES x DEPOIS — as migrations do 64º só trocam texto de função e criam coluna/gatilho; NÃO apagam nem reescrevem dado) + o que a equipe vai perceber (Lacrado)
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== E. Contagens de hoje (as migrations não apagam nem escrevem dado: as contagens NÃO podem diminuir) =='
SELECT (SELECT count(*) FROM public.tenants) AS lojas, (SELECT count(*) FROM public.modelos) AS modelos, (SELECT count(*) FROM public.modelo_kanban_historico) AS kanban_hist,
       (SELECT count(*) FROM public.audit_log) AS audit_log, (SELECT count(*) FROM public.ocs_tecido) AS ocs_tecido,
       (SELECT count(*) FROM public.plan_tecido_slots) AS vagas_plan_tecido, (SELECT count(*) FROM public.plan_tecido_materiais) AS materiais_plan_tecido,
       (SELECT count(*) FROM public.tenant_config) AS tenant_config, (SELECT count(*) FROM public.modelo_grades) AS modelo_grades,
       (SELECT count(*) FROM public.cad_aviamentos) AS cad_aviamentos, (SELECT count(*) FROM public.cad_etiquetas) AS cad_etiquetas,
       (SELECT count(*) FROM public.ocs_p_acabado_itens) AS oc_pa_itens, (SELECT count(*) FROM public.ocs_importado_itens) AS oc_pi_itens
\gset
SELECT :'lojas' AS lojas, :'modelos' AS modelos, :'kanban_hist' AS kanban_hist, :'audit_log' AS audit_log, :'ocs_tecido' AS ocs_tecido, :'vagas_plan_tecido' AS vagas_plan_tecido, :'materiais_plan_tecido' AS materiais_plan_tecido,
       :'tenant_config' AS tenant_config, :'modelo_grades' AS modelo_grades, :'cad_aviamentos' AS cad_aviamentos, :'cad_etiquetas' AS cad_etiquetas, :'oc_pa_itens' AS oc_pa_itens, :'oc_pi_itens' AS oc_pi_itens;

\echo
\echo '== E2. Produtos LACRADOS ("Sim") e pedido na OC (a grade pedida desses produtos fica TRAVADA pela 510000; o card inteiro pela 480000) =='
WITH lac AS (
  SELECT m.id, m.tenant_id, m.nome, m.ref, (to_jsonb(m) ->> 'lacrado_em') IS NULL AS antigo FROM public.modelos m WHERE m.lacrado
), it AS (
  SELECT p.modelo_id AS modelo_id, i.status, 'PA' AS fam FROM public.ocs_p_acabado_itens i JOIN public.produtos_acabados p ON p.id = i.produto_acabado_id WHERE p.modelo_id IS NOT NULL
  UNION ALL
  SELECT p.modelo_id, i.status, 'PI' FROM public.ocs_importado_itens i JOIN public.produtos_importados p ON p.id = i.produto_importado_id WHERE p.modelo_id IS NOT NULL
)
SELECT (SELECT count(*) FROM lac) AS lacrado_sim, (SELECT count(*) FROM lac WHERE antigo) AS lacrado_sem_autor_antigo,
       (SELECT count(DISTINCT l.id) FROM lac l JOIN it ON it.modelo_id = l.id) AS lacrado_com_pedido_na_oc,
       (SELECT count(DISTINCT l.id) FROM lac l JOIN it ON it.modelo_id = l.id AND it.status IS DISTINCT FROM 'recebido') AS lacrado_com_pedido_aberto,
       (SELECT count(*) FROM lac l JOIN it ON it.modelo_id = l.id AND it.status IS DISTINCT FROM 'recebido') AS itens_de_oc_travados_abertos
\gset
SELECT :'lacrado_sim' AS lacrado_sim, :'lacrado_sem_autor_antigo' AS lacrado_antigo_sem_nome, :'lacrado_com_pedido_na_oc' AS com_pedido_na_oc, :'lacrado_com_pedido_aberto' AS com_pedido_ainda_aberto, :'itens_de_oc_travados_abertos' AS itens_de_oc_abertos;
\echo '   Produtos lacrados com pedido ainda ABERTO na OC (a grade pedida deles passa a ficar travada; até 40):'
WITH lac AS (SELECT m.id, m.tenant_id, m.nome, m.ref FROM public.modelos m WHERE m.lacrado), it AS (
  SELECT p.modelo_id AS modelo_id, i.status FROM public.ocs_p_acabado_itens i JOIN public.produtos_acabados p ON p.id = i.produto_acabado_id WHERE p.modelo_id IS NOT NULL
  UNION ALL
  SELECT p.modelo_id, i.status FROM public.ocs_importado_itens i JOIN public.produtos_importados p ON p.id = i.produto_importado_id WHERE p.modelo_id IS NOT NULL
)
SELECT t.nome AS loja, l.ref AS ref, l.nome AS produto, count(*) AS itens_abertos
  FROM lac l JOIN it ON it.modelo_id = l.id AND it.status IS DISTINCT FROM 'recebido' LEFT JOIN public.tenants t ON t.id = l.tenant_id GROUP BY 1, 2, 3 ORDER BY 1, 2 LIMIT 40;

\echo
\echo '== E3. Horário calmo? (a 400000 trava tenant_config; a 470000/480000 travam modelos e modelo_grades; a 510000 trava 6 tabelas da OC do comprado — todas com lock_timeout, 55P03 = nada mudou) =='
SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) AS consultas_ativas,
       (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) AS transacoes_com_mais_de_1min,
       (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()) AS conexoes_abertas,
       (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '15 minutes') AS auditoria_ultimos_15min,
       (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '1 hour') AS auditoria_ultima_hora
\gset
SELECT :'consultas_ativas' AS consultas_ativas, :'transacoes_com_mais_de_1min' AS transacoes_com_mais_de_1min, :'conexoes_abertas' AS conexoes_abertas, :'auditoria_ultimos_15min' AS auditoria_ultimos_15min, :'auditoria_ultima_hora' AS auditoria_ultima_hora;

-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
-- SITUAÇÃO
-- ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
\echo
\echo '== SITUAÇÃO =='
SELECT CASE WHEN 'INESPERADO' IN (:'situacao_banco', :'est_intocadas', :'est_defacl', :'est_acl_novas') THEN 'INESPERADO' ELSE :'situacao_banco' END AS situacao
\gset
SELECT (:'est_lossg' = 'PARE' OR :'est_grants' = 'PARE' OR :'est_chave469' = 'PARE') AS pare_travas
\gset
SELECT :'situacao' = 'INESPERADO' AS pare_inesperado
\gset
\if :pare_inesperado
  \echo 'VEREDITO PARE: há estado fora do esperado (linhas acima: md5 fora da cadeia, a base 63º não está inteira em produção, ordem, dependência ou ACL). Nada foi aplicado.'
\elif :pare_travas
  \echo 'VEREDITO PARE: uma trava de segurança do 64º manda parar (linhas RESULTADO lossg, grants ou chave_lacrado = PARE, abaixo: Loss geral, porta direta de escrita ou chave de permissão do Lacrado). Nada foi aplicado.'
\else
  \echo 'VEREDITO ok (a situação vem na linha RESULTADO situacao abaixo; só PRE-IDA permite começar a ida; POS-IDA = a ida está feita, falta o site e depois a 450000).'
\endif

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/liga.sh/volta.sh leem; não edite) =='
-- 1 linha "RESULTADO m<chave> <estado>" por migration (dinâmico: sai do estj, na ordem do deploy)
\t on
\pset format unaligned
SELECT 'RESULTADO m' || o.k || ' ' || e.est FROM unnest(string_to_array(:'ordem', ' ')) WITH ORDINALITY AS o(k, ord) JOIN jsonb_each_text(:'estj'::jsonb) AS e(k, est) ON e.k = o.k ORDER BY o.ord;
\pset format aligned
\t off
\echo RESULTADO base_depois :base_depois
\echo RESULTADO base_total :base_total
\echo RESULTADO ida_depois :ida_depois
\echo RESULTADO ida_total :ida_total
\echo RESULTADO ida_antes :ida_antes
\echo RESULTADO ida_neutra :ida_neutra
\echo RESULTADO liga_depois :liga_depois
\echo RESULTADO ordem :est_ordem
\echo RESULTADO intocadas :est_intocadas
\echo RESULTADO default_acl :est_defacl
\echo RESULTADO acl_novas :est_acl_novas
\echo RESULTADO funcoes_fora_da_cadeia :fn_fora_da_cadeia
\echo RESULTADO lossg :est_lossg
\echo RESULTADO lossg_nulos_em_cad_cortado :lg_nulos_em_cad_cortado
\echo RESULTADO lossg_baixa_mudaria :lg_baixa_mudaria
\echo RESULTADO lossg_baixa_antiga :lg_baixa_antiga
\echo RESULTADO lossg_baixa_nova :lg_baixa_nova
\echo RESULTADO lossg_zero_com_planejada_nao_cortado :lg_zero_com_planejada_nao_cortado
\echo RESULTADO lossg_lojas_com_requisito :lg_lojas_com_requisito_separar_enviar
\echo RESULTADO kanban_sep_env_lojas :kanban_sep_env_lojas
\echo RESULTADO kanban_sep_env_colunas :kanban_sep_env_colunas
\echo RESULTADO vazias_fora_de_cad_cortado :vazias_fora_de_cad_cortado
\echo RESULTADO grants :est_grants
\echo RESULTADO portas_abertas :portas_abertas
\echo RESULTADO grants_outros_papeis :grants_outros_papeis
\echo RESULTADO grants_coluna_authenticated :grants_coluna_authenticated
\echo RESULTADO chave_lacrado :est_chave469
\echo RESULTADO chave_lacrado_linhas :chave_lacrado_linhas
\echo RESULTADO lacrado_sim :lacrado_sim
\echo RESULTADO lacrado_antigo :lacrado_sem_autor_antigo
\echo RESULTADO lacrado_com_pedido :lacrado_com_pedido_na_oc
\echo RESULTADO lacrado_com_pedido_aberto :lacrado_com_pedido_aberto
\echo RESULTADO consultas_ativas :consultas_ativas
\echo RESULTADO transacoes_longas :transacoes_com_mais_de_1min
\echo RESULTADO conexoes_abertas :conexoes_abertas
\echo RESULTADO auditoria_15min :auditoria_ultimos_15min
\echo RESULTADO auditoria_1h :auditoria_ultima_hora
\echo RESULTADO lojas :lojas
\echo RESULTADO modelos :modelos
\echo RESULTADO kanban_hist :kanban_hist
\echo RESULTADO audit_log :audit_log
\echo RESULTADO ocs_tecido :ocs_tecido
\echo RESULTADO vagas_plan_tecido :vagas_plan_tecido
\echo RESULTADO materiais_plan_tecido :materiais_plan_tecido
\echo RESULTADO tenant_config :tenant_config
\echo RESULTADO modelo_grades :modelo_grades
\echo RESULTADO cad_aviamentos :cad_aviamentos
\echo RESULTADO cad_etiquetas :cad_etiquetas
\echo RESULTADO oc_pa_itens :oc_pa_itens
\echo RESULTADO oc_pi_itens :oc_pi_itens
\echo RESULTADO situacao :situacao
ROLLBACK;
