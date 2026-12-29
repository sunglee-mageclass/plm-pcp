-- DEPLOY F (71º) — PASSO 0 (SÓ LEITURA). ⚠️ O passo0.sql é MONTADO por ./monta-passo0.sh a partir deste modelo + retrato.sql + estados.tsv + base70.tsv: edite
-- o modelo (ou regere os estados com ./gerar-estados.sh no banco de ensaio) e rode ./monta-passo0.sh; nunca edite o passo0.sql à mão.
-- Rodado pelo passo0.sh SEMPRE em sessão somente-leitura (PGOPTIONS default_transaction_read_only=on) e numa transação READ ONLY; nada é gravado,
-- nenhuma função/tabela é criada. Saída: linhas "RESULTADO <nome> <valor>" (o shell lê), "DIFERENCA …"/"DIFERENCA70 …" e "LISTA …".
-- Confere (os md5 e as contagens vêm de deploys-e-volta.md, "Deploy F (71º)" e "A 999930", e de revisao-forte-F-inteiro.md, "O que o KIT 71º precisa conferir"):
--   (1) EM QUE PONTO DA CADEIA o banco está (4 migrations; 0 = 70º, 1..4 ida, 5..8 volta): cada objeto que o F muda (estados.tsv: funções pelo md5 do texto + quem
--       executa, gatilhos, policies, colunas, tabelas, restrições, índices, publicação e as 2 CONTAGENS `cnt`) contra o valor esperado em cada posição.
--       Nenhuma posição = INESPERADO (as DIFERENCA mostram o que diverge da posição mais próxima). Estado parcial ou md5 desconhecido = PARE.
--   (2) o 70º INTEIRO (base70): os objetos que a cadeia do 70º mudou, fora os que o F também muda, no valor da posição final do 70º (a posição 33 do estados.tsv do kit
--       do 70º; o kit do 70º só chegava a POS-CHAVE casando essa posição, então ela já foi conferida em produção). Falha = o 70º NÃO está inteiro: PARE.
--   (3) o md5 das 9 funções que o F redefine (7 da 999930 + salvar_config_loja + _auditoria_numjson_ok), em ordem de risco: ANTES ou DEPOIS; outro = PARE.
--   (4) o md5 das funções que o F CHAMA ou cujas escritas disparam os gatilhos, sem redefini-las: PARE (texto único ou 2 textos aceitos), LER (_desmarcar_cq_core: a única
--       saída da trava; md5 diferente = alguém LÊ o texto antes de seguir) e AVISO (a produção pode ter comentário diferente).
--   (5) locale do banco (os 7 valores) e papéis da publicação supabase_realtime; (6) divergência "Acessório" (só INFO); (7) segurança (anon, RLS, privilégios da tabela nova).
--   (8) informativos: contagens (a ida PARA se modelos ou audit_log diminuírem), atividade (horário calmo).
-- ⚠️ CONTRATO DE SAÍDA: o passo0.sh decide o portão lendo as linhas RESULTADO/DIFERENCA/DIFERENCA70/LISTA. TODO texto livre (nome da loja, REF, nome do grupo,
-- SQLERRM, papel, locale) passa por regexp_replace(..., '[[:cntrl:]]', ' ', 'g') ANTES de entrar numa linha: um \n dentro do texto forjaria uma linha de controle
-- (ex.: "\nRESULTADO situacao POS-IDA"). O passo0.sh ainda recusa chave RESULTADO repetida e as chaves situacao/posicao/direcao/m<chave> vindas do SQL.
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path TO "$user", public, extensions;

-- (1) posição na cadeia + (2) o 70º inteiro -------------------------------------------------------------------------------------------------------
WITH ret(k, v) AS (
--@@RETRATO@@
),
est(k, de, ate, v) AS (VALUES
--@@ESTADOS@@
),
b70(k, v) AS (VALUES
--@@BASE70@@
),
chaves AS (SELECT DISTINCT k FROM est),
vivo AS (SELECT c.k, coalesce(r.v, 'AUSENTE') AS v FROM chaves c LEFT JOIN ret r ON r.k = c.k),
pos AS (SELECT generate_series(0, --@@MAXPOS@@) AS i),
casa AS (SELECT p.i, count(*) AS n_ok FROM pos p JOIN est e ON p.i BETWEEN e.de AND e.ate JOIN vivo w ON w.k = e.k AND w.v = e.v GROUP BY p.i),
falta AS (SELECT p.i, (SELECT count(*) FROM chaves) - coalesce(c.n_ok, 0) AS n FROM pos p LEFT JOIN casa c ON c.i = p.i),
melhor AS (SELECT i, n FROM falta ORDER BY n, i LIMIT 1),
dif AS (
  SELECT w.k, w.v AS vivo, e.v AS esperado
    FROM vivo w JOIN est e ON e.k = w.k JOIN melhor m ON m.i BETWEEN e.de AND e.ate
   WHERE m.n > 0 AND w.v IS DISTINCT FROM e.v),
b70v AS (SELECT b.k, b.v AS esperado, coalesce(r.v, 'AUSENTE') AS vivo FROM b70 b LEFT JOIN ret r ON r.k = b.k),
b70dif AS (SELECT k, vivo, esperado FROM b70v WHERE vivo IS DISTINCT FROM esperado)
SELECT 'RESULTADO objetos_do_deploy ' || (SELECT count(*) FROM chaves)
UNION ALL SELECT 'RESULTADO cadeia_casa ' || coalesce((SELECT string_agg(i::text, ',' ORDER BY i) FROM falta WHERE n = 0), 'nenhuma')
UNION ALL SELECT 'RESULTADO cadeia_mais_perto ' || (SELECT i || ':' || n FROM melhor)
UNION ALL SELECT 'RESULTADO base70_objetos ' || (SELECT count(*) FROM b70)
UNION ALL SELECT 'RESULTADO base70_falhas ' || (SELECT count(*) FROM b70dif)
UNION ALL (SELECT 'DIFERENCA ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM dif ORDER BY k LIMIT 30)
UNION ALL (SELECT 'DIFERENCA70 ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM b70dif ORDER BY k LIMIT 30);

-- (3) as 9 funções que o F REDEFINE, em ordem de risco (a 1ª NUNCA foi fixada em produção: só medida na cópia) ------------------------------------------------
WITH f(ordem, sig, antes, depois) AS (VALUES
  (1, 'public._explosao_check_rev(uuid,integer)', '8ebef8fdeafdc55fcb6d8616cd9b58c7', '1bd0939e819ce56b20e0293c0c0fff41'),
  (2, 'public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', '6c8c12d01dcc19b38c2a81c25c895c45', 'ccb7fcd2da333d659ed5aaa910081c43'),
  (3, 'public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'eba98c3bed577eedfdb5aad91a8a9b50', '88d3b04bbe4202faa879cbf067e0f06e'),
  (4, 'public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'a8a4e3897521959ed703a3ed3334d2a1', '39f735a448ccb699eb45eaa91e7dbeff'),
  (5, 'public.reverter_corte_tecido(uuid)', '4d396d24df2de754981e39eac12a64ac', 'e9b3a66b51f9577375ae8ea3bfb61e1b'),
  (6, 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '16e639b95b1c66c3d6120a4b951c0256', 'd16a2ec820a573aef6733206c234a98f'),
  (7, 'public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '52dea1d74aefeb293904fb22782ed541', '938a4ee6b9bf021f3452247481858931'),
  (8, 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', 'e7133f6e7e2ae345b50598ba56ace974', '7bfbf7431d63bddab711878ce6adefb5'),
  (9, 'public._auditoria_numjson_ok(text,text)', '9f2df31547925d63339f9a6c07c6f309', '0562e18ff1e07b580e26f0fa6b83721f')),
v AS (SELECT ordem, sig, antes, depois, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM f)
SELECT 'RESULTADO md5_redef_' || ordem || ' '
       || CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = antes THEN 'ANTES' WHEN vivo = depois THEN 'DEPOIS' ELSE 'OUTRO' END
       || ' ' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' ' || coalesce(left(vivo, 8), '-')
  FROM v ORDER BY ordem;

-- (4) funções que o F CHAMA (ou cujas escritas disparam os gatilhos) e NÃO redefine ---------------------------------------------------------------------------
-- nivel PARE = md5 diferente de TODOS os aceitos para o kit; LER = md5 diferente para até alguém LER o texto (_desmarcar_cq_core: a única saída da trava);
-- AVISO = só avisa (a produção pode ter comentário diferente; o que importa é a ordem dos comandos dentro delas).
WITH c(sig, nivel, aceitos) AS (VALUES
  ('public._cq_liberado(uuid)', 'PARE', ARRAY['55a5f7ad704a061087e0fc154d4605e7']),
  ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', 'PARE', ARRAY['216e0868db2e6f8e7b4b9888ebea3807']),
  ('public.fn_audit()', 'PARE', ARRAY['2b907aa7457ce5b39c94fa80b5f56ce1']),
  ('public._seg_exige_pagina(text[])', 'PARE', ARRAY['ee2e3b2e35c272bb2f44791564d9d285', '85eff0037e61fdecefb46154ac9479d2']),
  ('public._exige_modulos(text[])', 'PARE', ARRAY['ea6840434971899f01cb47e9f2a14f73', 'b1d4958f65df2c593366926e2b56903e']),
  ('public.user_can_view(text)', 'PARE', ARRAY['643c9aa7ef41d52e3193b1e1561e1375']),
  ('public.fn_seg_loja_fk()', 'PARE', ARRAY['4df4dfbc9d716b4718a2fbe2e922ce82']),
  ('public._wipe_tenant_core(uuid,boolean)', 'PARE', ARRAY['97002b2c0b2313e9df8db3c449232874']),
  ('public._grupo_eh_acessorio(uuid)', 'PARE', ARRAY['359584cea22810caa21985c2c1a4b18a']),
  ('public._desmarcar_cq_core(uuid)', 'LER', ARRAY['47888f082026a4f87d0761427af28448']),
  ('public._salvar_cq_core(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'AVISO', ARRAY['3e8dc987ed35806afbad8cece86562f0']),
  ('public._reverter_corte_tecido_core(uuid)', 'AVISO', ARRAY['c3ca9c2102f75b085f92380f24f371c0']),
  ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'AVISO', ARRAY['5ae9379a08a446a1c13ad3a1f6c2a3c6']),
  ('public.baixar_estoque_tecido_corte(uuid,integer)', 'AVISO', ARRAY['c30f6bd022e767ae34b686b765a41b59']),
  ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'AVISO', ARRAY['a2770de6fd9b977e923df8ee86d8c52d']),
  ('public.voltar_modelo_desenvolvimento(uuid)', 'AVISO', ARRAY['1c032fe33f9ca7b6c8433e27700c4f3a']),
  ('public.excluir_cad(uuid)', 'AVISO', ARRAY['a1e9336258c76ca1fc266c6313dcba4f']),
  ('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)', 'AVISO', ARRAY['3b665f6b4fe47366cf785a119106541d']),
  ('public.desmarcar_cq(uuid)', 'AVISO', ARRAY['8f60caff1f81f138f7e94c8f422608e9']),
  ('public.desmarcar_cq_pos(uuid)', 'AVISO', ARRAY['fe4290b5047b7e901f105ac310788e5e']),
  ('public._voltar_cq_para_servico_core(uuid)', 'AVISO', ARRAY['263d1d86801f8d281776a8f50ad21f81']),
  ('public.voltar_cq_para_servico(uuid)', 'AVISO', ARRAY['0864b68c5b72e7a3ad5962fe2436f76c']),
  ('public.salvar_terceirizados(uuid,jsonb,text,jsonb)', 'AVISO', ARRAY['388454fc81028e43d60878fa75132db2'])),
v AS (SELECT sig, nivel, aceitos, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM c)
SELECT 'RESULTADO chamada_' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' '
       || CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = ANY (aceitos) THEN 'OK' ELSE 'OUTRO' END
       || ' ' || nivel || ' ' || coalesce(vivo, '-')
  FROM v ORDER BY CASE nivel WHEN 'PARE' THEN 1 WHEN 'LER' THEN 2 ELSE 3 END, sig;
-- get_user_tenant_id(): SÓ a existência (não há md5 fixado em nenhum arquivo do repositório; um PARE por md5 seria, provavelmente, falso)
SELECT 'RESULTADO chamada_get_user_tenant_id ' || CASE WHEN to_regprocedure('public.get_user_tenant_id()') IS NULL THEN 'AUSENTE' ELSE 'OK' END || ' PARE -';
-- o que o `_desmarcar_cq_core` tem de continuar fazendo (ajuda a quem LÊ o texto, quando o md5 diverge): tirar controle_qualidade.status de `confirmado` (vira `pendente`)
SELECT 'RESULTADO desmarcar_cq_core_tira_confirmado ' || CASE WHEN to_regprocedure('public._desmarcar_cq_core(uuid)') IS NULL THEN 'AUSENTE'
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public._desmarcar_cq_core(uuid)')) ~ 'UPDATE public\.controle_qualidade\s+SET status = ''pendente'''
         THEN 'sim' ELSE 'NAO' END;

-- (5) locale do banco (a normalização do rótulo e `_grupo_eh_acessorio` usam lower(), que depende do locale) e papéis da publicação do Realtime ------------------
SET client_encoding = 'UTF8';
SELECT 'RESULTADO locale provider=' || d.datlocprovider::text || ' collate=' || regexp_replace(d.datcollate, '[[:cntrl:]]', ' ', 'g') || ' ctype=' || regexp_replace(d.datctype, '[[:cntrl:]]', ' ', 'g')
       || ' datlocale=' || regexp_replace(coalesce(to_jsonb(d)->>'datlocale', to_jsonb(d)->>'daticulocale', '-'), '[[:cntrl:]]', ' ', 'g')
       || ' lower_pt_md5=' || md5(lower('ABCDEFGHIJKLMNOPQRSTUVWXYZ ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ'))
       || ' lower_uni_md5=' || md5(lower('İ Σ ǅ ẞ'))
       || ' trad_md5=' || md5(lower(translate('ÁÀÂÃÉÊÍÓÔÕÚÇ', 'ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç', 'AAAAEEIOOOUCaaaaeeiooouc')))
  FROM pg_database d WHERE d.datname = current_database();
SELECT 'RESULTADO realtime publicacao=' || regexp_replace(p.pubname, '[[:cntrl:]]', ' ', 'g') || ' dono=' || regexp_replace(p.pubowner::regrole::text, '[[:cntrl:]]', ' ', 'g') || ' todas_as_tabelas=' || p.puballtables::text
       || ' papel_do_kit=' || regexp_replace(current_user, '[[:cntrl:]]', ' ', 'g') || ' superusuario=' || (SELECT r.rolsuper FROM pg_roles r WHERE r.rolname = current_user)::text
       || ' membro_do_dono=' || pg_has_role(current_user, p.pubowner, 'USAGE')::text
  FROM pg_publication p WHERE p.pubname = 'supabase_realtime'
UNION ALL SELECT 'RESULTADO realtime AUSENTE' WHERE NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime');

-- (6) divergência "Acessório" (SÓ INFO: nunca para o kit). O servidor decide pelo caminho modelos.categoria_principal_id → categorias_produto.grupo_id → _grupo_eh_acessorio();
-- o grupo próprio do PA/PI (produtos_*.grupo_id) é outra fonte. Só chama a função se o md5 dela for o conhecido (DO + RAISE INFO: nada para a 1ª consulta que falhar).
DO $acess$
DECLARE
  r record;
  v_fn regprocedure := to_regprocedure('public._grupo_eh_acessorio(uuid)');
BEGIN
  IF v_fn IS NULL OR md5(pg_get_functiondef(v_fn)) <> '359584cea22810caa21985c2c1a4b18a' THEN
    RAISE INFO 'RESULTADO acessorio PULADO';
    RETURN;
  END IF;
  FOR r IN
    WITH base AS (
      SELECT 'PA' AS tipo, p.grupo_id AS grupo_proprio, c.grupo_id AS grupo_categoria, (c.id IS NULL) AS sem_categoria
        FROM public.produtos_acabados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id
      UNION ALL
      SELECT 'PI', p.grupo_id, c.grupo_id, (c.id IS NULL)
        FROM public.produtos_importados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id)
    SELECT tipo, count(*) AS produtos, count(*) FILTER (WHERE sem_categoria) AS sem_categoria,
           count(*) FILTER (WHERE NOT sem_categoria AND grupo_proprio IS DISTINCT FROM grupo_categoria) AS grupo_difere,
           count(*) FILTER (WHERE public._grupo_eh_acessorio(grupo_proprio) IS DISTINCT FROM public._grupo_eh_acessorio(grupo_categoria)) AS acessorio_difere
      FROM base GROUP BY tipo ORDER BY tipo
  LOOP
    RAISE INFO 'RESULTADO acessorio_% produtos=% sem_categoria=% grupo_difere=% acessorio_difere=%', r.tipo, r.produtos, r.sem_categoria, r.grupo_difere, r.acessorio_difere;
  END LOOP;
  FOR r IN
    WITH base AS (
      SELECT 'PA' AS tipo, p.tenant_id, p.id AS produto_id, p.ref AS produto_ref, p.grupo_id AS grupo_proprio, c.grupo_id AS grupo_categoria, (c.id IS NULL) AS sem_categoria
        FROM public.produtos_acabados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id
      UNION ALL
      SELECT 'PI', p.tenant_id, p.id, p.ref, p.grupo_id, c.grupo_id, (c.id IS NULL)
        FROM public.produtos_importados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id)
    SELECT b.tipo, regexp_replace(coalesce(t.nome, '?'), '[[:cntrl:]]', ' ', 'g') AS loja, b.tenant_id, b.produto_id, regexp_replace(coalesce(b.produto_ref, '-'), '[[:cntrl:]]', ' ', 'g') AS ref,
           regexp_replace(coalesce(gp.nome, '-'), '[[:cntrl:]]', ' ', 'g') AS gp_nome, coalesce(b.grupo_proprio::text, '-') AS gp_id, regexp_replace(coalesce(gc.nome, '-'), '[[:cntrl:]]', ' ', 'g') AS gc_nome, coalesce(b.grupo_categoria::text, '-') AS gc_id, b.sem_categoria
      FROM base b
      LEFT JOIN public.tenants t ON t.id = b.tenant_id
      LEFT JOIN public.grupos_produto gp ON gp.id = b.grupo_proprio
      LEFT JOIN public.grupos_produto gc ON gc.id = b.grupo_categoria
     WHERE public._grupo_eh_acessorio(b.grupo_proprio) IS DISTINCT FROM public._grupo_eh_acessorio(b.grupo_categoria)
     ORDER BY b.tipo, t.nome, b.produto_ref, b.produto_id
     LIMIT 200
  LOOP
    RAISE INFO 'LISTA acessorio_difere tipo=% loja=% tenant=% produto=% ref=% grupo_proprio=% (%) grupo_categoria=% (%) sem_categoria=%', r.tipo, r.loja, r.tenant_id, r.produto_id, r.ref, r.gp_nome, r.gp_id, r.gc_nome, r.gc_id, r.sem_categoria;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  RAISE INFO 'RESULTADO acessorio ERRO %', left(regexp_replace(SQLERRM, '[[:cntrl:]]', ' ', 'g'), 120);
END
$acess$;

-- (7) segurança (item 7 da revisão forte). seg_funcoes_f_anon / seg_tabelas_sem_rls / seg_cqpcp_* valem DEPOIS da ida (antes, a tabela não existe: AUSENTE); o shell só os cobra em POS-IDA
-- e antes da ida cobra seg_tabelas_sem_rls = 0 (se já houver tabela sem RLS, PARE antes de gravar). A lista de funções executáveis por anon é comparada pelo shell com a do backup.
SELECT 'RESULTADO seg_funcoes_f_anon ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p')
          AND p.proname IN ('_producao_cq_pcp_unico','_salvar_cq_pcp_core','salvar_cq_pcp','_reabrir_cq_pcp_core','reabrir_cq_pcp','fn_rebaixa_cq_pcp',
                            '_exp_recebimento_confirmado_origem','_exp_recebimento_confirmado','_exp_trava_exigir','_exp_pre_finalizado','_exp_explosao_retrato',
                            'fn_exp_trava_servico','fn_exp_trava_origem','fn_exp_trava_devolucao','fn_exp_trava_modelo_etiquetas')
          AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_anon_exec_qtd ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_tabelas_sem_rls ' || (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity)
UNION ALL SELECT 'RESULTADO seg_cqpcp_authenticated ' || coalesce((SELECT has_table_privilege('authenticated', c.oid, 'INSERT')::int::text || has_table_privilege('authenticated', c.oid, 'UPDATE')::int::text
                  || has_table_privilege('authenticated', c.oid, 'DELETE')::int::text || has_table_privilege('authenticated', c.oid, 'TRUNCATE')::int::text FROM pg_class c WHERE c.oid = to_regclass('public.producao_cq_pcp')), 'AUSENTE')
UNION ALL SELECT 'RESULTADO seg_cqpcp_anon ' || coalesce((SELECT has_table_privilege('anon', c.oid, 'SELECT')::int::text || has_table_privilege('anon', c.oid, 'INSERT')::int::text || has_table_privilege('anon', c.oid, 'UPDATE')::int::text
                  || has_table_privilege('anon', c.oid, 'DELETE')::int::text || has_table_privilege('anon', c.oid, 'TRUNCATE')::int::text FROM pg_class c WHERE c.oid = to_regclass('public.producao_cq_pcp')), 'AUSENTE');

-- (8) informativos --------------------------------------------------------------------------------------------------------------------------------
SELECT 'RESULTADO lojas ' || (SELECT count(*) FROM public.tenants)
UNION ALL SELECT 'RESULTADO modelos ' || (SELECT count(*) FROM public.modelos)
UNION ALL SELECT 'RESULTADO controle_qualidade ' || (SELECT count(*) FROM public.controle_qualidade)
UNION ALL SELECT 'RESULTADO producao_terceirizados ' || (SELECT count(*) FROM public.producao_terceirizados)
UNION ALL SELECT 'RESULTADO audit_log ' || (SELECT count(*) FROM public.audit_log)
UNION ALL SELECT 'RESULTADO consultas_ativas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO transacoes_longas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO conexoes_abertas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())
UNION ALL SELECT 'RESULTADO auditoria_15min ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '15 minutes')
UNION ALL SELECT 'RESULTADO auditoria_1h ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '1 hour');
COMMIT;
