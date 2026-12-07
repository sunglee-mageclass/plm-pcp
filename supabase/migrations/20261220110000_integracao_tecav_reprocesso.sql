-- Frente "Integracao + tecido/aviamento" - T2: CORRECAO UNICA depois da T1 (20261220100000_integracao_tecav):
--   (1) BACKFILL da config: toda integracao_config SEM subcategoria_tecido ganha a chave (uniao ordenada pelo layout),
--       rev + 1, 1 registro 'campos' no Log por loja. subcategoria_tecido e PADRAO (molde I3); aviamentos NAO entra no
--       backfill automatico (desmarcado por padrao - so fica disponivel p/ a loja marcar, como a Foto).
--   (2) REPROCESSO dos INTEGRAVEIS: todo integravel com retrato v < 5 (ou seja v = 4, o estado da R8) ganha
--       subcategoria_tecido nos seus campos (NAO aviamentos), refaz o retrato chamando a MESMA funcao viva
--       (_integracao_retrato_core, com os campos + o custo de _custo_unitario_modelos_core), assinatura HMAC refeita,
--       rev + 1, regrava integracao_linhas (DELETE + INSERT do retrato novo, incl. subcategoria_tecido texto e aviamentos
--       jsonb so no produto conforme marcados), 1 registro 'editar' no Log por produto (detalhe {reprocesso:
--       'tecido_aviamento', ...}; quem "Sistema (tecido/aviamento)"). INTEGRADOS INTOCADOS (foto md5 antes/depois de tudo
--       o que nao e reprocessado - integracao_produtos e integracao_linhas).
-- Backup: public._bkp_integracao_tecav_reprocesso (modelo_id, tenant_id, campos_antes, retrato_antes, assinatura_antes,
--   rev_antes, assinatura_depois) - RLS sem policy + REVOKE ALL (so o inverso le). Nao apagar.
-- GERADO por .superpowers/sdd/2026-12-04-integracao-tecido-aviamento/mig/gerar-tecav.mjs (os md5 DEPOIS da T1 embutidos).
-- Molde: I3c 20261030120000 (correcao unica dos integraveis) + R8b 20261103191000 (RECUSA inteira se algum integravel tem
-- retrato v fora de {4}; LOCK EXCLUSIVE com lock_timeout 500ms -> 55P03 = nada mudou; teto 1000).
-- Pos: 0 integraveis com v<>5; 0 config sem subcategoria_tecido; toda assinatura (integravel/integrado) = HMAC(retrato);
--   linhas da API = retrato em todo integravel; backup ilegivel por anon/authenticated. Reaplicar = 0 (idempotente, v ja 5).
-- Trava (HORARIO CALMO): LOCK EXCLUSIVE em integracao_produtos/integracao_linhas (= R8b, sem a config): LEITURAS seguem
--   (API/tela); escritas (marcar/voltar/desfazer/confirmar, Gerar JSON, integracao_salvar) esperam o COMMIT. lock_timeout
--   500ms -> 55P03 = nada mudou, rodar de novo. Uma leitura da API em andamento nao confirma o produto reprocessado
--   (assinatura nova) - ele sai na proxima consulta (= I3c/R8b).
-- Exige a T1 (20261220100000) aplicada: md5 DEPOIS de _integracao_retrato_core / _integracao_extras / etc.
-- Volta (LIFO, a PRIMEIRA da frente): supabase/rollback/20261220110000_integracao_tecav_reprocesso_down.sql - ANTES do
--   20261220100000_integracao_tecav_down.sql (que devolve as funcoes ao estado R8) e dos inversos das frentes anteriores.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
  v_n integer;
BEGIN
  IF to_regclass('public.integracao_config') IS NULL OR to_regclass('public.integracao_produtos') IS NULL
     OR to_regclass('public.integracao_linhas') IS NULL OR to_regclass('public.integracao_log') IS NULL
     OR NOT (EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname = 'subcategoria_tecido' AND NOT a.attisdropped)
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname = 'aviamentos' AND NOT a.attisdropped)) THEN
    RAISE EXCEPTION 'tecav_reproc: exige a T1 (20261220100000) aplicada' USING ERRCODE = 'P0001';
  END IF;
  -- md5 DEPOIS da T1 das funcoes que o reprocesso chama (o gerador aborta se o vivo divergir)
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '6727ce082fb10711c43c146589c19b47'),
      ('public._integracao_extras(uuid)', '6fb2eda6443c6458ba0e4992c083284d'),
      ('public._integracao_layout()', '86e1bbc61d6a4b12734ae2099138f291'),
      ('public._integracao_opcionais()', '25c3e6c800150f9338a8ab0140500a07'),
      ('public._integracao_assinar(jsonb)', 'bbe03c7d24dc3a470387c0164073146b'),
      ('public._integracao_logar(uuid,text,uuid,jsonb,text)', '52b347ee02742906c19765c46e8cfec4'),
      ('public._custo_unitario_modelos_core(uuid[])', '81de3239233d2efb3565ed3c5ce8cfb3')
    ) AS x(f, m) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS DISTINCT FROM r.m THEN
      RAISE EXCEPTION 'tecav_reproc: % com texto inesperado (md5 %) - exige a T1 (20261220100000) aplicada', r.f, coalesce(v, 'ausente')
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM public.integracao_produtos p
   WHERE p.estado = 'integravel' AND coalesce(p.retrato ->> 'v', '') IS DISTINCT FROM '5';
  IF v_n > 1000 THEN
    RAISE EXCEPTION 'tecav_reproc: % integraveis a reprocessar (teto 1000) - dividir a janela', v_n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

LOCK TABLE public.integracao_produtos, public.integracao_linhas IN EXCLUSIVE MODE;

-- o teto e reconferido DEPOIS do LOCK (a contagem da guarda e so pre-checagem; = I3c G-MIGRATION L2)
DO $teto$
DECLARE
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM public.integracao_produtos p
   WHERE p.estado = 'integravel' AND coalesce(p.retrato ->> 'v', '') IS DISTINCT FROM '5';
  IF v_n > 1000 THEN
    RAISE EXCEPTION 'tecav_reproc: % integraveis a reprocessar sob o LOCK (teto 1000) - dividir a janela', v_n USING ERRCODE = 'P0001';
  END IF;
END
$teto$;

CREATE TABLE IF NOT EXISTS public._bkp_integracao_tecav_reprocesso (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modelo_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  campos_antes text[] NOT NULL,
  retrato_antes jsonb,
  assinatura_antes text,
  rev_antes integer NOT NULL,
  assinatura_depois text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public._bkp_integracao_tecav_reprocesso IS
  'Backup da correcao unica tecav (20261220110000): integraveis reprocessados (antes/depois). So o inverso le. Nao apagar.';
ALTER TABLE public._bkp_integracao_tecav_reprocesso ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._bkp_integracao_tecav_reprocesso FROM PUBLIC, anon, authenticated, service_role;

DO $reprocessa$
DECLARE
  v_sub text[] := ARRAY['subcategoria_tecido']::text[];  -- so a sub entra no backfill/reprocesso automatico (aviamentos NAO)
  v_layout text[] := public._integracao_layout();
  cfg record;
  ip record;
  v_novos text[];
  v_campos_prod text[];
  v_custo jsonb;
  v_ret_wrap jsonb;
  v_ret jsonb;
  v_ass text;
  v_upd integer;
  v_ids uuid[];
  v_mids uuid[];
  v_intocados_antes text;
  v_intocados_depois text;
  v_loja text;
  v_n_cfg integer := 0;
  v_n_prod integer := 0;
BEGIN
  -- (1) BACKFILL da config: so subcategoria_tecido (uniao ordenada pelo layout); aviamentos fica de fora (desmarcado)
  FOR cfg IN SELECT c.tenant_id, c.campos FROM public.integracao_config c
              WHERE NOT (c.campos @> v_sub)
              ORDER BY c.tenant_id
                FOR UPDATE
  LOOP
    v_novos := ARRAY(SELECT u.x FROM unnest(v_layout) WITH ORDINALITY AS u(x, n)
                      WHERE u.x = ANY(cfg.campos || v_sub) ORDER BY u.n);
    UPDATE public.integracao_config SET campos = v_novos, rev = rev + 1, atualizado_em = now() WHERE tenant_id = cfg.tenant_id;
    PERFORM public._integracao_logar(cfg.tenant_id, 'campos', NULL,
      jsonb_build_object('antes', to_jsonb(cfg.campos), 'depois', to_jsonb(v_novos)), 'Sistema (tecido/aviamento)');
    v_n_cfg := v_n_cfg + 1;
  END LOOP;

  -- (2) REPROCESSO dos integraveis v < 5
  v_ids := ARRAY(SELECT p.id FROM public.integracao_produtos p
                  WHERE p.estado = 'integravel' AND coalesce(p.retrato ->> 'v', '') IS DISTINCT FROM '5' ORDER BY p.modelo_id);
  v_mids := ARRAY(SELECT p.modelo_id FROM public.integracao_produtos p WHERE p.id = ANY(v_ids));
  -- tudo o que NAO e reprocessado (integrados inclusive) - foto antes; conferida no fim deste bloco
  SELECT md5(coalesce((SELECT string_agg(p::text, '|' ORDER BY p.id) FROM public.integracao_produtos p WHERE p.id <> ALL(v_ids)), '')
          || '#' || coalesce((SELECT string_agg(il::text, '|' ORDER BY il.id) FROM public.integracao_linhas il
                               WHERE il.modelo_id <> ALL(v_mids)), ''))
    INTO v_intocados_antes;
  FOR ip IN
    SELECT p.id, p.tenant_id, p.modelo_id, p.campos, p.retrato, p.assinatura, p.rev
      FROM public.integracao_produtos p
     WHERE p.id = ANY(v_ids)
     ORDER BY p.modelo_id
       FOR UPDATE
  LOOP
    IF ip.retrato IS NULL OR jsonb_typeof(ip.retrato -> 'linhas') IS DISTINCT FROM 'array'
       OR jsonb_typeof(ip.retrato -> 'campos') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'tecav_reproc: integravel sem retrato valido (modelo %)', ip.modelo_id USING ERRCODE = 'P0001';
    END IF;
    -- RECUSA INTEIRA (= R8b): o unico v que o reprocesso promove a 5 e o 4 (estado da R8). Qualquer outro v (ou sem v)
    -- num integravel = estado inesperado -> aborta, nada muda.
    IF (ip.retrato ->> 'v') IS NULL OR (ip.retrato ->> 'v') NOT IN ('4') THEN
      RAISE EXCEPTION 'tecav_reproc: integravel com retrato v=% inesperado (modelo %)', coalesce(ip.retrato ->> 'v', 'null'), ip.modelo_id
        USING ERRCODE = 'P0001';
    END IF;
    -- campos do produto = os que ele ja tinha + subcategoria_tecido (NAO aviamentos), na ORDEM do layout
    v_campos_prod := ARRAY(SELECT u.x FROM unnest(v_layout) WITH ORDINALITY AS u(x, n)
                            WHERE u.x = ANY(ip.campos || v_sub) ORDER BY u.n);
    v_custo := coalesce(public._custo_unitario_modelos_core(ARRAY[ip.modelo_id]) -> ip.modelo_id::text, 'null'::jsonb);
    v_ret_wrap := public._integracao_retrato_core(ip.modelo_id, v_campos_prod, v_custo);
    IF v_ret_wrap IS NULL OR jsonb_typeof(v_ret_wrap -> 'retrato') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'tecav_reproc: retrato recalculado invalido (modelo %)', ip.modelo_id USING ERRCODE = 'P0001';
    END IF;
    v_ret := v_ret_wrap -> 'retrato';
    IF (v_ret ->> 'v') IS DISTINCT FROM '5' THEN
      RAISE EXCEPTION 'tecav_reproc: retrato recalculado com v=% (esperado 5) (modelo %)', coalesce(v_ret ->> 'v', 'null'), ip.modelo_id
        USING ERRCODE = 'P0001';
    END IF;
    v_ass := public._integracao_assinar(v_ret);
    INSERT INTO public._bkp_integracao_tecav_reprocesso (modelo_id, tenant_id, campos_antes, retrato_antes, assinatura_antes, rev_antes, assinatura_depois)
    VALUES (ip.modelo_id, ip.tenant_id, ip.campos, ip.retrato, ip.assinatura, ip.rev, v_ass);
    UPDATE public.integracao_produtos
       SET campos = v_campos_prod, retrato = v_ret, assinatura = v_ass, rev = rev + 1, atualizado_em = now()
     WHERE id = ip.id;
    -- regrava integracao_linhas a partir do retrato novo (DELETE + INSERT, = integracao_marcar)
    SELECT coalesce(t.nome, '') INTO v_loja FROM public.tenants t WHERE t.id = ip.tenant_id;
    DELETE FROM public.integracao_linhas WHERE modelo_id = ip.modelo_id;
    INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, nome, ref_sku, preco_anterior,
      preco_venda, peso, ncm, preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords, metatag,
      comprimento, largura, altura, colecao, categoria_tecido, linha, subcategoria_tecido, aviamentos, fotos)
    SELECT ip.tenant_id, v_loja, ip.modelo_id, l.x ->> 'tipo', (l.x ->> 'ordem')::integer,
           l.x -> 'valores' ->> 'nome', l.x -> 'valores' ->> 'ref_sku', l.x -> 'valores' ->> 'preco_anterior',
           l.x -> 'valores' ->> 'preco_venda', l.x -> 'valores' ->> 'peso', l.x -> 'valores' ->> 'ncm',
           l.x -> 'valores' ->> 'preco_custo', l.x -> 'valores' ->> 'cor_base', l.x -> 'valores' ->> 'cor_apelido',
           l.x -> 'valores' ->> 'tamanho', l.x -> 'valores' ->> 'titulo', l.x -> 'valores' ->> 'descricao',
           l.x -> 'valores' ->> 'keywords', l.x -> 'valores' ->> 'metatag', l.x -> 'valores' ->> 'comprimento',
           l.x -> 'valores' ->> 'largura', l.x -> 'valores' ->> 'altura',
           l.x -> 'valores' ->> 'colecao', l.x -> 'valores' ->> 'categoria_tecido', l.x -> 'valores' ->> 'linha',
           l.x -> 'valores' ->> 'subcategoria_tecido',
           CASE WHEN jsonb_typeof(l.x -> 'valores' -> 'aviamentos') = 'array' THEN l.x -> 'valores' -> 'aviamentos' ELSE NULL END,
           ARRAY(SELECT fo.x FROM jsonb_array_elements_text(coalesce(l.x -> 'fotos', '[]'::jsonb)) AS fo(x))
      FROM jsonb_array_elements(v_ret -> 'linhas') AS l(x);
    GET DIAGNOSTICS v_upd = ROW_COUNT;
    IF v_upd <> jsonb_array_length(v_ret -> 'linhas') THEN
      RAISE EXCEPTION 'tecav_reproc: linhas da API (%) diferentes do retrato (%) (modelo %)', v_upd, jsonb_array_length(v_ret -> 'linhas'), ip.modelo_id
        USING ERRCODE = 'P0001';
    END IF;
    PERFORM public._integracao_logar(ip.tenant_id, 'editar', ip.modelo_id,
      jsonb_build_object('reprocesso', 'tecido_aviamento',
                         'subcategoria_tecido', ((v_ret -> 'linhas') -> 0) -> 'valores' ->> 'subcategoria_tecido',
                         'aviamentos', coalesce(((v_ret -> 'linhas') -> 0) -> 'valores' -> 'aviamentos', '[]'::jsonb),
                         'assinatura_antes', ip.assinatura, 'assinatura_depois', v_ass),
      'Sistema (tecido/aviamento)');
    v_n_prod := v_n_prod + 1;
  END LOOP;
  SELECT md5(coalesce((SELECT string_agg(p::text, '|' ORDER BY p.id) FROM public.integracao_produtos p WHERE p.id <> ALL(v_ids)), '')
          || '#' || coalesce((SELECT string_agg(il::text, '|' ORDER BY il.id) FROM public.integracao_linhas il
                               WHERE il.modelo_id <> ALL(v_mids)), ''))
    INTO v_intocados_depois;
  IF v_intocados_depois IS DISTINCT FROM v_intocados_antes THEN
    RAISE EXCEPTION 'tecav_reproc: integrados/outros produtos mudaram no reprocesso' USING ERRCODE = 'P0001';
  END IF;
  RAISE NOTICE 'tecav_reproc: % config(s) com subcategoria_tecido marcada; % integravel(is) reprocessado(s) (% registro(s) no Log)',
    v_n_cfg, v_n_prod, v_n_prod;
END
$reprocessa$;

DO $pos$
DECLARE
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM public.integracao_config c WHERE NOT (c.campos @> ARRAY['subcategoria_tecido']::text[]);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'tecav_reproc: % config(s) ainda sem subcategoria_tecido', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_n FROM public.integracao_produtos p
   WHERE p.estado = 'integravel' AND coalesce(p.retrato ->> 'v', '') IS DISTINCT FROM '5';
  IF v_n > 0 THEN
    RAISE EXCEPTION 'tecav_reproc: % integravel(is) ainda com retrato v<>5', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_n FROM public.integracao_produtos p
   WHERE p.estado IN ('integravel', 'integrado') AND p.retrato IS NOT NULL
     AND p.assinatura IS DISTINCT FROM public._integracao_assinar(p.retrato);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'tecav_reproc: % assinatura(s) nao conferem com o retrato', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_n FROM public.integracao_produtos p
   WHERE p.estado = 'integravel' AND p.retrato IS NOT NULL
     AND (SELECT count(*) FROM public.integracao_linhas il WHERE il.modelo_id = p.modelo_id) <> jsonb_array_length(p.retrato -> 'linhas');
  IF v_n > 0 THEN
    RAISE EXCEPTION 'tecav_reproc: % integravel(is) com numero de linhas da API diferente do retrato', v_n USING ERRCODE = 'P0001';
  END IF;
  IF has_table_privilege('anon', 'public._bkp_integracao_tecav_reprocesso', 'SELECT')
     OR has_table_privilege('authenticated', 'public._bkp_integracao_tecav_reprocesso', 'SELECT') THEN
    RAISE EXCEPTION 'tecav_reproc: backup legivel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
