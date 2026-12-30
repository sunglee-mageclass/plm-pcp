-- DEPLOY PÓS-F (72º) — PASSO 0 (SÓ LEITURA). ⚠️ O passo0.sql é MONTADO por ./monta-passo0.sh a partir deste modelo + retrato.sql + estados.tsv + base71: edite
-- o modelo (ou regere os estados com ./gerar-estados.sh no banco de ensaio) e rode ./monta-passo0.sh; nunca edite o passo0.sql à mão.
-- Rodado pelo passo0.sh SEMPRE em sessão somente-leitura (PGOPTIONS default_transaction_read_only=on) e numa transação READ ONLY; nada é gravado,
-- nenhuma função/tabela é criada. Saída: linhas "RESULTADO <nome> <valor>" (o shell lê), "DIFERENCA …"/"DIFERENCA71 …" e "LISTA …".
-- Confere (os md5 vêm dos cabeçalhos das 2 migrations e de deploys-e-volta.md, "Pós-F (72º)"; a conferência final é .superpowers/sdd/pos-f/final-review.md, §5):
--   (1) EM QUE PONTO DA CADEIA o banco está (2 migrations; 0 = 71º, 1 = 999940 viva e 999950 ausente, 2 = banco pronto, 3 = volta no meio, 4 = volta inteira só com `_down`):
--       cada objeto que o pós-F muda (estados.tsv: funções pelo md5 do texto + quem executa, gatilhos, policies, colunas, tabelas, restrições, índices, publicação e a contagem `cnt posf`)
--       contra o valor esperado em cada posição, MAIS os objetos FIXOS de que as 2 migrations dependem (a tabela modelo_prova_comentarios com o gatilho trg_colab_bump, o Dashboard de
--       lead time, `_exportar_exige` e `fn_audit`). A posição 3 tem retrato IDÊNTICO ao da 1 (a 999950_down apaga as 2 funções que ela criou): é um ALIAS declarado, nunca devolvido
--       (`--@@ALIAS@@` abaixo); quem diz a direção é o arquivo de andamento do kit. Nenhuma posição = INESPERADO (as DIFERENCA mostram o que diverge da posição mais próxima).
--   (2) o 71º INTEIRO (base71): os objetos que as cadeias do 70º e do 71º mudaram, fora os que o pós-F também trata, no valor da posição final do 71º. Falha = o 71º NÃO está inteiro: PARE.
--   (3) o md5 das 4 funções do pós-F (2 redefinidas pela 999940 + 2 criadas pela 999950): ANTES, DEPOIS ou AUSENTE (as 2 novas: AUSENTE = ANTES); outro = PARE.
--   (4) o md5 das funções que o pós-F CHAMA ou de que ele depende sem redefinir: PARE se diferente (o Dashboard de lead time, `_exportar_exige`, `fn_audit`) ou só a EXISTÊNCIA
--       (fila do kanban, enfileirar, nao-se-aplica dos comprados, prova_resolver).
--   (5) lojas que JÁ usam o requisito `ajustes_prova_resolvidos` (4 colunas de tenant_config, o mesmo teste do `_down` da 999940) e gatilhos "outros" de modelo_prova_comentarios.
--   (6) segurança (anon não executa nada novo; ACL das 2 funções; 4 gatilhos ligados; nenhuma tabela sem RLS).
--   (7) informativos: contagens (a ida PARA se modelos ou audit_log diminuírem), atividade (horário calmo).
-- ⚠️ CONTRATO DE SAÍDA: o passo0.sh decide o portão lendo as linhas RESULTADO/DIFERENCA/DIFERENCA71/LISTA. TODO texto livre (nome da loja) passa por
-- regexp_replace(..., '[[:cntrl:]]', ' ', 'g') ANTES de entrar numa linha: um \n dentro do texto forjaria uma linha de controle
-- (ex.: "\nRESULTADO situacao POS-IDA"). O passo0.sh ainda recusa chave RESULTADO repetida e as chaves situacao/posicao/direcao/m<chave> vindas do SQL.
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path TO "$user", public, extensions;

-- (1) posição na cadeia + (2) o 71º inteiro -------------------------------------------------------------------------------------------------------
WITH ret(k, v) AS (
--@@RETRATO@@
),
est(k, de, ate, v) AS (VALUES
--@@ESTADOS@@
),
b71(k, v) AS (VALUES
--@@BASE71@@
),
chaves AS (SELECT DISTINCT k FROM est),
vivo AS (SELECT c.k, coalesce(r.v, 'AUSENTE') AS v FROM chaves c LEFT JOIN ret r ON r.k = c.k),
pos AS (SELECT i FROM generate_series(0, --@@MAXPOS@@) AS i WHERE i <> ALL (ARRAY[--@@ALIAS@@])),
casa AS (SELECT p.i, count(*) AS n_ok FROM pos p JOIN est e ON p.i BETWEEN e.de AND e.ate JOIN vivo w ON w.k = e.k AND w.v = e.v GROUP BY p.i),
falta AS (SELECT p.i, (SELECT count(*) FROM chaves) - coalesce(c.n_ok, 0) AS n FROM pos p LEFT JOIN casa c ON c.i = p.i),
melhor AS (SELECT i, n FROM falta ORDER BY n, i LIMIT 1),
dif AS (
  SELECT w.k, w.v AS vivo, e.v AS esperado
    FROM vivo w JOIN est e ON e.k = w.k JOIN melhor m ON m.i BETWEEN e.de AND e.ate
   WHERE m.n > 0 AND w.v IS DISTINCT FROM e.v),
b71v AS (SELECT b.k, b.v AS esperado, coalesce(r.v, 'AUSENTE') AS vivo FROM b71 b LEFT JOIN ret r ON r.k = b.k),
b71dif AS (SELECT k, vivo, esperado FROM b71v WHERE vivo IS DISTINCT FROM esperado)
SELECT 'RESULTADO objetos_do_deploy ' || (SELECT count(*) FROM chaves)
UNION ALL SELECT 'RESULTADO cadeia_casa ' || coalesce((SELECT string_agg(i::text, ',' ORDER BY i) FROM falta WHERE n = 0), 'nenhuma')
UNION ALL SELECT 'RESULTADO cadeia_mais_perto ' || (SELECT i || ':' || n FROM melhor)
UNION ALL SELECT 'RESULTADO base71_objetos ' || (SELECT count(*) FROM b71)
UNION ALL SELECT 'RESULTADO base71_falhas ' || (SELECT count(*) FROM b71dif)
UNION ALL (SELECT 'DIFERENCA ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM dif ORDER BY k LIMIT 30)
UNION ALL (SELECT 'DIFERENCA71 ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM b71dif ORDER BY k LIMIT 30);

-- (3) as 4 funções do pós-F: 2 REDEFINIDAS pela 999940 (a ordem é a da migration) e 2 CRIADAS pela 999950 (ausentes antes) --------------------------------------
-- antes = '-' quer dizer "função nova": AUSENTE vale ANTES. Os md5 são os do cabeçalho de cada migration (ACCEPTED-MD5); o gerar-estados.sh prova que os do banco de ensaio batem.
WITH f(ordem, sig, antes, depois) AS (VALUES
  (1, 'public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93', '4cec046d62c3ec08075ca189ed7729e5'),
  (2, 'public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492', '9d11060ebcc2a37dfa5e5f76b6d9336a'),
  (3, 'public._exportar_sla_etapas_core()', '-', 'a4a8bd1b583366ed7cd74501a29e6d63'),
  (4, 'public.exportar_sla_etapas()', '-', '282d01c5c6aa61ff16433887b2364ae6')),
v AS (SELECT ordem, sig, antes, depois, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM f)
SELECT 'RESULTADO md5_redef_' || ordem || ' '
       || CASE WHEN vivo IS NULL AND antes = '-' THEN 'ANTES' WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = antes THEN 'ANTES' WHEN vivo = depois THEN 'DEPOIS' ELSE 'OUTRO' END
       || ' ' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' ' || coalesce(left(vivo, 8), '-')
  FROM v ORDER BY ordem;

-- (4) funções de que o pós-F depende e NÃO redefine ----------------------------------------------------------------------------------------------------------
-- nivel PARE = md5 diferente do aceito (as 5 do 999950, "dependencias" do cabeçalho dele, e fn_audit, usada pelo gatilho de auditoria da 999940);
-- nivel EXISTE = só a existência (as 4 que a guarda da 999940 exige e que o kit não pina por md5; o md5 vivo sai na linha, para quem for ler).
WITH c(sig, nivel, aceitos) AS (VALUES
  ('public.fn_audit()', 'PARE', ARRAY['2b907aa7457ce5b39c94fa80b5f56ce1']),
  ('public._dashboard_leadtime_core()', 'PARE', ARRAY['520312bb84b32f35b63f056e93d51c54']),
  ('public._dashboard_leadtime_itens_core(uuid,text,text)', 'PARE', ARRAY['2f563c9fcf2587abd3d5442e647f59ee']),
  ('public.dashboard_leadtime()', 'PARE', ARRAY['47bef54fa70d56072403d24dd801992f']),
  ('public.dashboard_leadtime_itens(uuid,text,text)', 'PARE', ARRAY['b30fe5ac56471bede81b160629a6e107']),
  ('public._exportar_exige()', 'PARE', ARRAY['b67f190fdbe65e7a37998f887a79f532']),
  ('public.fn_kanban_fila_por_modelo()', 'EXISTE', ARRAY[]::text[]),
  ('public._kanban_enfileirar(uuid[])', 'EXISTE', ARRAY[]::text[]),
  ('public._kanban_cond_na_comprado()', 'EXISTE', ARRAY[]::text[]),
  ('public.prova_resolver(uuid,boolean)', 'EXISTE', ARRAY[]::text[])),
v AS (SELECT sig, nivel, aceitos, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM c)
SELECT 'RESULTADO chamada_' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' '
       || CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN nivel = 'EXISTE' OR vivo = ANY (aceitos) THEN 'OK' ELSE 'OUTRO' END
       || ' ' || nivel || ' ' || coalesce(vivo, '-')
  FROM v ORDER BY CASE nivel WHEN 'PARE' THEN 1 ELSE 2 END, sig;

-- (5) lojas que JÁ usam o requisito `ajustes_prova_resolvidos` (o mesmo teste do `_down` da 999940, nas 4 colunas) e gatilhos que NÃO são da frente ----------------
-- A volta (999940_down) RECUSA enquanto houver 1: o passo0.sh --volta e a volta.sh usam a contagem ANTES de tocar em qualquer coisa. Na PRE-IDA o esperado é 0 (ninguém pode ter
-- a chave antes de o site novo existir); depois da ida a contagem é só informativa. O nome da loja é texto livre: sem caractere de controle.
SELECT 'RESULTADO lojas_ajustes_prova ' || (SELECT count(*) FROM public.tenant_config tc
        WHERE coalesce(tc.kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
           OR coalesce(tc.revenda_kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
           OR coalesce(tc.kanban_requisitos_excecoes::text, '') LIKE '%"ajustes_prova_resolvidos"%'
           OR coalesce(tc.explosao_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%');
SELECT 'LISTA loja_ajustes_prova ' || regexp_replace(coalesce(t.nome, '?'), '[[:cntrl:]]', ' ', 'g') || ' (' || tc.tenant_id::text || ')'
  FROM public.tenant_config tc LEFT JOIN public.tenants t ON t.id = tc.tenant_id
 WHERE coalesce(tc.kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
    OR coalesce(tc.revenda_kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
    OR coalesce(tc.kanban_requisitos_excecoes::text, '') LIKE '%"ajustes_prova_resolvidos"%'
    OR coalesce(tc.explosao_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
 ORDER BY t.nome, tc.tenant_id LIMIT 50;
-- gatilhos de modelo_prova_comentarios que NÃO são os 4 da frente: no 71º só existe trg_colab_bump (1). Mais do que isso = gatilho desconhecido que a regra do kanban não previu: PARE.
SELECT 'RESULTADO gatilhos_prova_outros ' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
        AND t.tgname NOT IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios'));

-- (6) segurança. seg_funcoes_posf_anon / seg_posf_acl / seg_gatilhos_posf valem DEPOIS da ida (antes, as 2 funções e os gatilhos não existem: 0 / AUSENTE / 0/0); o shell só os cobra em
-- POS-IDA. seg_tabelas_sem_rls vale em qualquer posição (antes da ida: se já houver tabela sem RLS, PARE antes de gravar). A lista de funções executáveis por anon é comparada pelo shell com a do backup.
-- ACL esperada em POS-IDA: core=001 (anon 0, authenticated 0, service_role 1) e wrap=011 (anon 0, authenticated 1, service_role 1).
SELECT 'RESULTADO seg_funcoes_posf_anon ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p')
          AND p.proname IN ('exportar_sla_etapas','_exportar_sla_etapas_core') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_posf_acl core=' || coalesce((SELECT has_function_privilege('anon', f.oid, 'EXECUTE')::int::text || has_function_privilege('authenticated', f.oid, 'EXECUTE')::int::text
                  || has_function_privilege('service_role', f.oid, 'EXECUTE')::int::text FROM (SELECT to_regprocedure('public._exportar_sla_etapas_core()') AS oid) f WHERE f.oid IS NOT NULL), 'AUSENTE')
                  || ',wrap=' || coalesce((SELECT has_function_privilege('anon', f.oid, 'EXECUTE')::int::text || has_function_privilege('authenticated', f.oid, 'EXECUTE')::int::text
                  || has_function_privilege('service_role', f.oid, 'EXECUTE')::int::text FROM (SELECT to_regprocedure('public.exportar_sla_etapas()') AS oid) f WHERE f.oid IS NOT NULL), 'AUSENTE')
UNION ALL SELECT 'RESULTADO seg_gatilhos_posf ' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
          AND t.tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios'))::text
       || '/' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
          AND t.tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios') AND t.tgenabled = 'O')::text
UNION ALL SELECT 'RESULTADO seg_anon_exec_qtd ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_tabelas_sem_rls ' || (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity);

-- (7) informativos --------------------------------------------------------------------------------------------------------------------------------
-- modelo_prova_comentarios e kanban_recalculo_fila: o gatilho novo só enfileira recálculo quando alguém mexe num ajuste; a contagem de antes e depois mostra que a ida não mexeu em nada.
SELECT 'RESULTADO lojas ' || (SELECT count(*) FROM public.tenants)
UNION ALL SELECT 'RESULTADO modelos ' || (SELECT count(*) FROM public.modelos)
UNION ALL SELECT 'RESULTADO modelo_prova_comentarios ' || (SELECT count(*) FROM public.modelo_prova_comentarios)
UNION ALL SELECT 'RESULTADO kanban_recalculo_fila ' || (SELECT count(*) FROM public.kanban_recalculo_fila)
UNION ALL SELECT 'RESULTADO audit_log ' || (SELECT count(*) FROM public.audit_log)
UNION ALL SELECT 'RESULTADO consultas_ativas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO transacoes_longas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO conexoes_abertas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())
UNION ALL SELECT 'RESULTADO auditoria_15min ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '15 minutes')
UNION ALL SELECT 'RESULTADO auditoria_1h ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '1 hour');
COMMIT;
