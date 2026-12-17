-- Inverso de supabase/migrations/20261231320000_integracao_pai_cor_ler.sql (T3 da Integracao pai por cor) - GERADO por .superpowers/sdd/2026-12-16-integracao-pai-por-cor/mig/gen_3.py (nunca editar a mao).
-- O QUE FAZ: devolve os 3 textos de ANTES: _integracao_ler (md5 1ac58b34: a linha sem variante_key/tamanho_key), integracao_gerar_json_ler (5ba46a17: idem) e integracao_listar (5fd15e4b:
-- 'sublinhas' so pelas variantes, sem 'pais'). Nenhum DADO e tocado (so catalogo). As linhas pai gravadas FICAM (a API VELHA as entregaria como tipo desconhecido - por isso o _down da 310000, que as apaga, vem
-- DEPOIS deste: LIFO 320000 -> 310000 -> 300000).
-- Guarda: as 3 funcoes no DEPOIS desta ida OU no ANTES (idempotente); qualquer outro texto = P0001 `paicor3_down: ...` e nada muda (outra frente mexeu; desfaca-a antes). Pos-condicao: md5 ANTES das 3 e
-- ACL/atributos iguais aos de antes.
-- Trava: so catalogo (CREATE OR REPLACE FUNCTION); nada em auth/storage/realtime; qualquer hora.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_ler(text,boolean,text,integer,text,text)', '1ac58b343e992fefe0062dac512e11eb', 'adfa6a2b479043fb3084439a30c90571'),
      ('public.integracao_gerar_json_ler(uuid[],uuid)', '5ba46a17792ddaba7a6e13e1cb1a101d', 'afd57bd3ad166f6203fe4c2f520d864f'),
      ('public.integracao_listar(text,jsonb,integer,integer)', '5fd15e4b95fc5555e055935a67af62e8', 'de5de4e2b65950768a4f82e0a57de4ee')
    ) AS f(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'paicor3_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM set_config('app.paicor3_antes', (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._integracao_ler(text,boolean,text,integer,text,text)'), to_regprocedure('public.integracao_gerar_json_ler(uuid[],uuid)'), to_regprocedure('public.integracao_listar(text,jsonb,integer,integer)')])), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public._integracao_ler(_chave_hash text, _incluir_integrados boolean, _cursor text, _limite integer, _modo text, _ip text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ip text := left(coalesce(nullif(btrim(coalesce(_ip, '')), ''), 'desconhecido'), 64);
  v_min timestamptz := date_trunc('minute', now());
  k public.integracao_chaves%ROWTYPE;
  v_achou boolean;
  v_cfg public.integracao_config;
  v_ativo boolean;
  v_loja text;
  v_limiar integer;
  v_erradas integer;
  v_usadas integer;
  v_mais_velho timestamptz;
  v_retry integer;
  v_acesso uuid;
  v_cur jsonb := '{}'::jsonb;
  v_depois uuid;
  v_pag integer;
  v_lim integer;
  v_mais boolean;
  v_pedidos integer;
  v_ultimo_id uuid;
  v_campos text[];
  v_cols jsonb;
  v_prods jsonb := '[]'::jsonb;
  v_ex jsonb;
  v_linhas integer;
BEGIN
  IF _modo IS NULL OR _modo NOT IN ('normal', 'teste') THEN
    RETURN jsonb_build_object('status', 'parametro_invalido');
  END IF;
  IF nullif(btrim(coalesce(_cursor, '')), '') IS NOT NULL THEN
    BEGIN
      v_cur := convert_from(decode(_cursor, 'base64'), 'UTF8')::jsonb;
      v_depois := (v_cur ->> 'depois')::uuid;
      v_pag := (v_cur ->> 'exemplo')::integer;
    EXCEPTION WHEN others THEN
      RETURN jsonb_build_object('status', 'parametro_invalido');
    END;
    -- ruling do controlador, G-migration fix 1 #G4 (A-M7): cursor do OUTRO modo (ex.: {"exemplo":n} usado com
    -- modo=normal, ou {"depois":...} usado com modo=teste) tem que dar o MESMO parametro_invalido — nunca "voltar
    -- à página 1" em silêncio (v_depois/v_pag ficam NULL quando a chave do cursor não bate com o modo pedido, e
    -- sem esta checagem o código seguia como se nenhum cursor tivesse sido mandado).
    IF (_modo = 'normal' AND v_depois IS NULL) OR (_modo = 'teste' AND v_pag IS NULL) THEN
      RETURN jsonb_build_object('status', 'parametro_invalido');
    END IF;
  END IF;
  SELECT * INTO k FROM public.integracao_chaves WHERE hash = lower(coalesce(_chave_hash, '')) AND revogada_em IS NULL;
  v_achou := FOUND;
  -- D18 (revisto no G-plano do plano): o bloqueio por IP vale SÓ para chave ERRADA/revogada — a chave válida nunca é bloqueada
  -- por IP (192 bits: força bruta inviável; um IP compartilhado não derruba o ERP de outra loja). Limiar = o MENOR
  -- bloqueio_tentativas entre as lojas (padrão 10), porque a loja de uma chave errada é desconhecida.
  IF NOT v_achou THEN
    SELECT coalesce(min(c.bloqueio_tentativas), 10) INTO v_limiar FROM public.integracao_config c;
    SELECT coalesce(sum(a.tentativas), 0), min(a.minuto) INTO v_erradas, v_mais_velho FROM public.integracao_acessos a
     WHERE a.agregado = 'inv:' || v_ip AND a.minuto > now() - interval '10 minutes';
    IF v_erradas >= v_limiar THEN
      INSERT INTO public.integracao_acessos AS a (tenant_id, chave_id, ip, modo, status, agregado, minuto, tentativas)
      VALUES (NULL, NULL, v_ip, _modo, 'ip_bloqueado', 'blq:' || v_ip, v_min, 1)
      ON CONFLICT (agregado, minuto) WHERE agregado IS NOT NULL DO UPDATE SET tentativas = a.tentativas + 1;
      v_retry := greatest(1, ceil(extract(epoch FROM (v_mais_velho + interval '10 minutes' - now())))::integer);
      RETURN jsonb_build_object('status', 'ip_bloqueado', 'retry_after', v_retry);
    END IF;
  END IF;
  IF NOT v_achou THEN
    -- nota 9: NUNCA RAISE aqui — o registro agregado tem de ficar (D19)
    INSERT INTO public.integracao_acessos AS a (tenant_id, chave_id, ip, modo, status, agregado, minuto, tentativas)
    VALUES (NULL, NULL, v_ip, _modo, 'chave_invalida', 'inv:' || v_ip, v_min, 1)
    ON CONFLICT (agregado, minuto) WHERE agregado IS NOT NULL DO UPDATE SET tentativas = a.tentativas + 1;
    RETURN jsonb_build_object('status', 'chave_invalida');
  END IF;
  v_cfg := public._integracao_cfg(k.tenant_id);
  SELECT t.ativo, t.nome INTO v_ativo, v_loja FROM public.tenants t WHERE t.id = k.tenant_id;
  IF NOT coalesce(v_ativo, false) THEN
    INSERT INTO public.integracao_acessos AS a (tenant_id, chave_id, ip, modo, status, agregado, minuto, tentativas)
    VALUES (k.tenant_id, k.id, v_ip, _modo, 'loja_inativa', 'ina:' || k.id::text, v_min, 1)
    ON CONFLICT (agregado, minuto) WHERE agregado IS NOT NULL DO UPDATE SET tentativas = a.tentativas + 1;
    RETURN jsonb_build_object('status', 'loja_inativa', 'tenant_id', k.tenant_id);
  END IF;
  -- R7/V4: limite POR CHAVE contado e RESERVADO sob a trava da chave (rajada paralela não fura); 429 não conta.
  -- revisão T6 #8 (Minor #8): hashtextextended (64-bit, mesmo padrão de integracao_marcar/sku_modelo) em vez de
  -- hashtext (32-bit) — evita compartilhar o namespace de 32 bits com outras travas do sistema.
  PERFORM pg_advisory_xact_lock(hashtextextended('integracao_chave:' || k.id::text, 0));
  SELECT count(*), min(a.criado_em) INTO v_usadas, v_mais_velho FROM public.integracao_acessos a
   WHERE a.chave_id = k.id AND a.agregado IS NULL AND a.criado_em > now() - interval '60 seconds';
  IF v_usadas >= v_cfg.limite_por_minuto THEN
    INSERT INTO public.integracao_acessos AS a (tenant_id, chave_id, ip, modo, status, agregado, minuto, tentativas)
    VALUES (k.tenant_id, k.id, v_ip, _modo, 'limite_excedido', 'lim:' || k.id::text, v_min, 1)
    ON CONFLICT (agregado, minuto) WHERE agregado IS NOT NULL DO UPDATE SET tentativas = a.tentativas + 1;
    v_retry := greatest(1, ceil(extract(epoch FROM (v_mais_velho + interval '60 seconds' - now())))::integer);
    RETURN jsonb_build_object('status', 'limite_excedido', 'retry_after', v_retry, 'tenant_id', k.tenant_id);
  END IF;
  INSERT INTO public.integracao_acessos (tenant_id, chave_id, ip, modo, status)
  VALUES (k.tenant_id, k.id, v_ip, _modo, 'reservado') RETURNING id INTO v_acesso;
  UPDATE public.integracao_chaves SET ultimo_uso_em = now() WHERE id = k.id;

  IF _modo = 'teste' THEN
    -- P-82 A: só EXEMPLOS; não chama _integracao_confirmar; registrado como teste e contou no limite
    v_ex := public._integracao_exemplo(v_cfg.campos, coalesce(v_pag, 1));
    v_cols := public._integracao_colunas(v_cfg.campos);
    SELECT coalesce(sum(jsonb_array_length(p.x -> 'linhas')), 0) INTO v_linhas FROM jsonb_array_elements(v_ex -> 'produtos') AS p(x);
    UPDATE public.integracao_acessos
       SET status = 'teste', linhas = v_linhas, detalhe = jsonb_build_object('exemplos', jsonb_array_length(v_ex -> 'produtos')),
           concluido_em = now()
     WHERE id = v_acesso;
    RETURN jsonb_build_object('status', 'ok', 'modo', 'teste', 'acesso_id', v_acesso, 'chave_id', k.id, 'tenant_id', k.tenant_id,
      'loja', jsonb_build_object('id', k.tenant_id, 'nome', v_loja), 'colunas', v_cols -> 'rotulos',
      'chaves_colunas', v_cols -> 'chaves', 'produtos', v_ex -> 'produtos', 'proximo_cursor', v_ex -> 'proximo_cursor',
      'validade_foto_dias', v_cfg.validade_foto_dias,
      -- D39 (P-89 A): tamanho desta página (exemplo = 2 por página) + o máximo da loja HOJE
      'pagina', jsonb_build_object('limite', 2, 'maximo', v_cfg.max_por_pagina));
  END IF;

  -- D21: página por PRODUTO (um produto nunca é partido), keyset por integracao_produtos.id.
  -- revisão T6 #3 (Minor #3, re-review round 1 — a 1ª rodada NÃO fechou a janela: v_sel e v_prods ainda eram 2
  -- SELECTs/2 fotos separadas sob READ COMMITTED). Fix real desta rodada: TODA a página (seleção com keyset,
  -- corte do "tem mais", união de campos e jsonb_agg de linhas) roda numa ÚNICA instrução com CTEs — uma foto só.
  -- Isso fecha a janela A-B-A (voltar apaga linhas + marcar recria com a MESMA assinatura entre 2 statements
  -- separados não pode mais acontecer, pois não há 2 statements) SEM adicionar nenhuma trava nova (nenhum FOR
  -- SHARE/FOR UPDATE em integracao_produtos aqui — evita qualquer necessidade de reanalisar ordem de lock contra
  -- marcar/voltar/desfazer e os gatilhos do espelho). `pedidos` (a reserva/contagem no acesso) é derivado do
  -- MESMO resultado (agg_pagina.n), não de uma leitura à parte. Formato de saída idêntico ao de antes (mesmas
  -- chaves, mesma ordem por id, mesmo tipo de cada valor).
  -- ruling do controlador, G-migration fix 3 #J3 (P-99 A): produto INTEGRAVEL que está reprovado (mesma definição
  -- do D9 usada em _integracao_base/integracao_previa/integracao_listar-J4: status_planejamento='reprovado' OU
  -- status_desenvolvimento='reprovado') NÃO entra na página nem conta para "pedidos"/"há próxima página" — segue
  -- 'integravel' no banco (nenhuma mudança de ESTADO; a API só não LEVA enquanto reprovado). 'integrado' reprovado
  -- CONTINUA entregue (mesma exceção do D9/G2 — reverter um produto já entregue seria mais surpreendente que
  -- deixar de entregar um NOVO). A checagem entra na MESMA foto/CTE (join em modelos, sem 2º SELECT) — não abre
  -- nova janela de leitura.
  v_lim := least(greatest(coalesce(_limite, v_cfg.max_por_pagina), 1), v_cfg.max_por_pagina);
  WITH pagina AS (
    SELECT ip.id, ip.modelo_id, ip.estado, ip.assinatura, ip.integrado_em, ip.campos
      FROM public.integracao_produtos ip
      JOIN public.modelos m ON m.id = ip.modelo_id
     WHERE ip.tenant_id = k.tenant_id
       AND (ip.estado = 'integravel' OR (coalesce(_incluir_integrados, false) AND ip.estado = 'integrado'))
       AND NOT (ip.estado = 'integravel'
                AND (coalesce(m.status_planejamento, '') = 'reprovado'
                     OR lower(btrim(coalesce(m.status_desenvolvimento, ''))) = 'reprovado'))
       AND (v_depois IS NULL OR ip.id > v_depois)
     ORDER BY ip.id
     LIMIT v_lim + 1
  ), pagina_trim AS (
    SELECT p.*, count(*) OVER () AS n_total
      FROM pagina p
     ORDER BY p.id
     LIMIT v_lim
  ), campos_uniao AS (
    SELECT ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                  WHERE EXISTS (SELECT 1 FROM pagina_trim pt WHERE u.x = ANY(pt.campos))
                  ORDER BY u.n) AS campos
  ), com_linhas AS (
    SELECT pt.id, pt.modelo_id, pt.estado, pt.assinatura, pt.integrado_em, pt.n_total,
           coalesce(ln.linhas, '[]'::jsonb) AS linhas
      FROM pagina_trim pt
      CROSS JOIN campos_uniao cu
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('tipo', l.tipo, 'loja_nome', l.loja_nome,
                 'valores', public._integracao_valores(l, cu.campos, pt.campos)) ORDER BY l.ordem) AS linhas
          FROM public.integracao_linhas l
         WHERE l.modelo_id = pt.modelo_id) ln ON true
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('modelo_id', cl.modelo_id, 'estado', cl.estado,
                                               'assinatura', cl.assinatura, 'integrado_em', cl.integrado_em,
                                               'linhas', cl.linhas) ORDER BY cl.id), '[]'::jsonb),
         coalesce(max(cl.n_total), 0) > v_lim, coalesce(count(*), 0),
         (array_agg(cl.id ORDER BY cl.id DESC))[1],
         coalesce((SELECT cu.campos FROM campos_uniao cu), '{}'::text[])
    INTO v_prods, v_mais, v_pedidos, v_ultimo_id, v_campos
    FROM com_linhas cl;
  v_cols := public._integracao_colunas(v_campos);
  UPDATE public.integracao_acessos SET detalhe = jsonb_build_object('pedidos', v_pedidos) WHERE id = v_acesso;
  RETURN jsonb_build_object('status', 'ok', 'modo', 'normal', 'acesso_id', v_acesso, 'chave_id', k.id, 'tenant_id', k.tenant_id,
    'loja', jsonb_build_object('id', k.tenant_id, 'nome', v_loja), 'colunas', v_cols -> 'rotulos',
    'chaves_colunas', v_cols -> 'chaves', 'produtos', v_prods,
    'proximo_cursor', CASE WHEN v_mais AND v_ultimo_id IS NOT NULL
      THEN to_jsonb(encode(convert_to(jsonb_build_object('depois', v_ultimo_id)::text, 'UTF8'), 'base64'))
      ELSE 'null'::jsonb END,
    'validade_foto_dias', v_cfg.validade_foto_dias,
    -- D39 (P-89 A): o programa do dev se ajusta sozinho se a loja mudar o "Máximo de produtos por página"
    'pagina', jsonb_build_object('limite', v_lim, 'maximo', v_cfg.max_por_pagina));
END
$function$;;

CREATE OR REPLACE FUNCTION public.integracao_gerar_json_ler(_modelo_ids uuid[], _loja uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(true);
  v_cfg public.integracao_config;
  v_teto integer;
  v_ids uuid[];
  v_ver boolean;
  v_loja text;
  v_usadas integer;
  v_mais_velho timestamptz;
  v_entram uuid[];
  v_fora jsonb;
  v_prods jsonb := '[]'::jsonb;
  v_pagina_ids uuid[];
  v_campos text[];
  v_cols jsonb;
  v_acesso uuid;
BEGIN
  -- Gerar JSON, fase 1 (plano 2026-10-04-gerar-json). D7: _integracao_exige(true) (P-107 A), NAO _seg_exige_pagina.
  IF _loja IS NULL OR _loja <> v_tenant THEN
    RAISE EXCEPTION 'gerar_json_loja_mudou: loja ativa diferente' USING ERRCODE = 'P0001';
  END IF;
  v_cfg := public._integracao_cfg(v_tenant);
  -- Ruling Q4: teto = MENOR entre 100 e o maximo de produtos por pagina da loja (P-89 A) - fonte unica compartilhada
  v_teto := public._integracao_gerar_json_teto(v_tenant);
  IF _modelo_ids IS NULL OR coalesce(array_ndims(_modelo_ids), 0) <> 1 THEN
    RAISE EXCEPTION 'gerar_json_itens: envie de 1 a % produtos', v_teto USING ERRCODE = 'P0001';
  END IF;
  IF cardinality(_modelo_ids) > v_teto OR array_position(_modelo_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'gerar_json_itens: envie de 1 a % produtos', v_teto USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(DISTINCT u.x) FROM unnest(_modelo_ids) AS u(x)) <> cardinality(_modelo_ids) THEN
    RAISE EXCEPTION 'gerar_json_itens: produto repetido' USING ERRCODE = 'P0001';
  END IF;
  v_ids := ARRAY(SELECT u.x FROM unnest(_modelo_ids) AS u(x) ORDER BY 1);
  -- todos da loja ativa (sem reservar nada e sem revelar nome)
  IF (SELECT count(*) FROM public.modelos m WHERE m.id = ANY(v_ids) AND m.tenant_id = v_tenant) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'gerar_json_loja: produto nao encontrado nesta loja' USING ERRCODE = 'P0001';
  END IF;
  v_ver := public._pode_ver_custos();
  SELECT t.nome INTO v_loja FROM public.tenants t WHERE t.id = v_tenant;
  -- D9: limite por minuto da loja, contado SO sobre as geracoes MANUAIS (chave_id NULL: nao consome o limite da chave do ERP)
  PERFORM pg_advisory_xact_lock(hashtextextended('integracao_manual:' || v_tenant::text, 0));
  SELECT count(*), min(a.criado_em) INTO v_usadas, v_mais_velho FROM public.integracao_acessos a
   WHERE a.tenant_id = v_tenant AND a.modo = 'manual' AND a.agregado IS NULL AND a.criado_em > now() - interval '60 seconds';
  IF v_usadas >= v_cfg.limite_por_minuto THEN
    RAISE EXCEPTION 'gerar_json_limite: aguarde % s',
      greatest(1, ceil(extract(epoch FROM (v_mais_velho + interval '60 seconds' - now())))::integer) USING ERRCODE = 'P0001';
  END IF;
  -- D1/D2/D6: classificacao (MESMA expressao de reprovado do _integracao_ler; integrado reprovado CONTINUA entrando)
  WITH cl AS (
    SELECT m.id, m.nome, m.ref,
           CASE WHEN coalesce(ip.estado, 'nao_integravel') = 'nao_integravel' THEN 'nao_integravel'
                WHEN ip.estado = 'integravel'
                     AND (coalesce(m.status_planejamento, '') = 'reprovado'
                          OR lower(btrim(coalesce(m.status_desenvolvimento, ''))) = 'reprovado') THEN 'reprovado'
                WHEN 'preco_custo' = ANY(ip.campos) AND NOT v_ver THEN 'sem_custo'
           END AS motivo
      FROM public.modelos m
      LEFT JOIN public.integracao_produtos ip ON ip.modelo_id = m.id AND ip.tenant_id = v_tenant
     WHERE m.id = ANY(v_ids) AND m.tenant_id = v_tenant
  )
  SELECT coalesce(array_agg(cl.id ORDER BY cl.id) FILTER (WHERE cl.motivo IS NULL), '{}'::uuid[]),
         jsonb_agg(jsonb_build_object('modelo_id', cl.id, 'nome', cl.nome, 'ref', cl.ref, 'motivo', cl.motivo)
                   ORDER BY cl.nome, cl.id) FILTER (WHERE cl.motivo IS NOT NULL)
    INTO v_entram, v_fora
    FROM cl;
  -- ESPELHO de _integracao_ler (1ac58b34): mudar la => mudar aqui (anti-drift: integracao-11-gerar-json.test.ts)
  -- Troca SO a selecao (`pagina`): lista de ids em vez de keyset (sem LIMIT/pagina_trim/n_total). O estado, o reprovado (mesma
  -- expressao/JOIN do _integracao_ler) e o custo sao reconferidos NA MESMA FOTO da pagina: quem mudou entre a classificacao e
  -- aqui (voltou, desfeito, reprovado) nao sai no arquivo - vai para o `fora` como 'mudou' logo abaixo.
  WITH pagina AS (
    SELECT ip.id, ip.modelo_id, ip.estado, ip.assinatura, ip.integrado_em, ip.campos
      FROM public.integracao_produtos ip
      JOIN public.modelos m ON m.id = ip.modelo_id
     WHERE ip.tenant_id = v_tenant
       AND ip.modelo_id = ANY(v_entram)
       AND ip.estado IN ('integravel', 'integrado')
       AND NOT (ip.estado = 'integravel'
                AND (coalesce(m.status_planejamento, '') = 'reprovado'
                     OR lower(btrim(coalesce(m.status_desenvolvimento, ''))) = 'reprovado'))
       AND NOT ('preco_custo' = ANY(ip.campos) AND NOT v_ver)
  ), campos_uniao AS (
    SELECT ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                  WHERE EXISTS (SELECT 1 FROM pagina pt WHERE u.x = ANY(pt.campos))
                  ORDER BY u.n) AS campos
  ), com_linhas AS (
    SELECT pt.id, pt.modelo_id, pt.estado, pt.assinatura, pt.integrado_em,
           coalesce(ln.linhas, '[]'::jsonb) AS linhas
      FROM pagina pt
      CROSS JOIN campos_uniao cu
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('tipo', l.tipo, 'loja_nome', l.loja_nome,
                 'valores', public._integracao_valores(l, cu.campos, pt.campos)) ORDER BY l.ordem) AS linhas
          FROM public.integracao_linhas l
         WHERE l.modelo_id = pt.modelo_id) ln ON true
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('modelo_id', cl.modelo_id, 'estado', cl.estado,
                                               'assinatura', cl.assinatura, 'integrado_em', cl.integrado_em,
                                               'linhas', cl.linhas) ORDER BY cl.id), '[]'::jsonb),
         coalesce(array_agg(cl.modelo_id ORDER BY cl.modelo_id), '{}'::uuid[]),
         coalesce((SELECT cu.campos FROM campos_uniao cu), '{}'::text[])
    INTO v_prods, v_pagina_ids, v_campos
    FROM com_linhas cl;
  IF cardinality(v_pagina_ids) < cardinality(v_entram) THEN
    SELECT coalesce(v_fora, '[]'::jsonb)
           || coalesce(jsonb_agg(jsonb_build_object('modelo_id', m.id, 'nome', m.nome, 'ref', m.ref, 'motivo', 'mudou')
                                 ORDER BY m.nome, m.id), '[]'::jsonb)
      INTO v_fora
      FROM public.modelos m
     WHERE m.id = ANY(v_entram) AND NOT (m.id = ANY(v_pagina_ids));
    v_entram := v_pagina_ids;
  END IF;
  IF cardinality(v_entram) = 0 THEN
    -- nenhum elegivel: NAO grava acesso
    RETURN jsonb_build_object('status', 'ok', 'modo', 'manual', 'acesso_id', NULL, 'chave_id', NULL, 'tenant_id', v_tenant,
      'loja', jsonb_build_object('id', v_tenant, 'nome', v_loja), 'colunas', '[]'::jsonb, 'chaves_colunas', '[]'::jsonb,
      'produtos', '[]'::jsonb, 'proximo_cursor', NULL, 'validade_foto_dias', v_cfg.validade_foto_dias,
      'pagina', jsonb_build_object('limite', 0, 'maximo', v_teto), 'fora', coalesce(v_fora, '[]'::jsonb));
  END IF;
  -- reserva (D10): so a MESMA loja e o MESMO usuario confirmam, so estes ids, em ate 10 min
  INSERT INTO public.integracao_acessos (tenant_id, chave_id, ip, modo, status, detalhe)
  VALUES (v_tenant, NULL, NULL, 'manual', 'reservado',
          jsonb_build_object('usuario_id', auth.uid(), 'quem', public._integracao_quem(),
                             'pedidos', cardinality(v_entram), 'produtos', to_jsonb(v_entram)))
  RETURNING id INTO v_acesso;
  v_cols := public._integracao_colunas(v_campos);
  RETURN jsonb_build_object('status', 'ok', 'modo', 'manual', 'acesso_id', v_acesso, 'chave_id', NULL, 'tenant_id', v_tenant,
    'loja', jsonb_build_object('id', v_tenant, 'nome', v_loja), 'colunas', v_cols -> 'rotulos',
    'chaves_colunas', v_cols -> 'chaves', 'produtos', v_prods, 'proximo_cursor', NULL,
    'validade_foto_dias', v_cfg.validade_foto_dias,
    -- Ruling Q6: mesmo formato da API (limite = produtos desta geracao; maximo = teto)
    'pagina', jsonb_build_object('limite', cardinality(v_entram), 'maximo', v_teto),
    'fora', coalesce(v_fora, '[]'::jsonb));
END
$function$;;

CREATE OR REPLACE FUNCTION public.integracao_listar(_situacao text, _filtros jsonb, _pagina integer, _limite integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(false);
  v_cfg public.integracao_config;
  v_ver boolean := public._pode_ver_custos();
  v_sit text := coalesce(nullif(btrim(coalesce(_situacao, '')), ''), 'nao_integrados');
  v_f jsonb := coalesce(_filtros, '{}'::jsonb);
  v_busca text := nullif(btrim(coalesce(_filtros ->> 'busca', '')), '');
  v_pag integer := greatest(coalesce(_pagina, 1), 1);
  v_lim integer := coalesce(_limite, 50);  -- P-130 A: produtos por página (1..500; sem o parâmetro = 50, como antes)
  v_total integer;
  v_cont jsonb;
  v_pagina jsonb;
  v_colecoes jsonb;
  v_ids uuid[];
  v_custos jsonb := '{}'::jsonb;
  v_prod jsonb := '[]'::jsonb;
  v_ret jsonb;
  v_gravado jsonb;
  v_difere jsonb;
  v_kw text;
  v_etapas jsonb;
  r record;
BEGIN
  IF v_sit NOT IN ('nao_integrados', 'integrados', 'todos') THEN
    RAISE EXCEPTION 'Situação inválida.' USING ERRCODE = 'P0001';
  END IF;
  IF v_lim < 1 OR v_lim > 500 THEN
    RAISE EXCEPTION 'Limite de produtos por página inválido (use de 1 a 500).' USING ERRCODE = 'P0001';
  END IF;
  v_cfg := public._integracao_cfg(v_tenant);

  WITH b AS (SELECT * FROM public._integracao_base(v_tenant)),
       f AS (
         SELECT b.* FROM b
          WHERE (v_sit = 'todos' OR (v_sit = 'integrados' AND b.estado = 'integrado')
                 OR (v_sit = 'nao_integrados' AND b.estado <> 'integrado'))
            AND (v_f ->> 'colecao' IS NULL OR b.colecao = v_f ->> 'colecao')
            AND (v_f ->> 'etapa' IS NULL OR b.etapa = v_f ->> 'etapa')
            AND (v_f ->> 'origem' IS NULL OR b.origem = v_f ->> 'origem')
            AND (v_f ->> 'estado' IS NULL OR b.estado = v_f ->> 'estado')
            AND (v_busca IS NULL OR b.nome ILIKE '%' || v_busca || '%' OR coalesce(b.ref, '') ILIKE '%' || v_busca || '%'))
  SELECT jsonb_build_object(
           'nao_integrados', (SELECT count(*) FROM b WHERE b.estado <> 'integrado'),
           'integrados', (SELECT count(*) FROM b WHERE b.estado = 'integrado'),
           'todos', (SELECT count(*) FROM b)),
         (SELECT count(*) FROM f),
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'colecao', p.colecao, 'etapa', p.etapa, 'estado', p.estado,
                                                        'marcado_em', p.marcado_em, 'integrado_em', p.integrado_em)
                                    ORDER BY p.nome, p.id)
                     FROM (SELECT f.* FROM f ORDER BY f.nome, f.id OFFSET (v_pag - 1) * v_lim LIMIT v_lim) p), '[]'::jsonb),
         coalesce((SELECT jsonb_agg(DISTINCT b.colecao ORDER BY b.colecao) FROM b WHERE b.colecao IS NOT NULL), '[]'::jsonb)
    INTO v_cont, v_total, v_pagina, v_colecoes;

  v_ids := ARRAY(SELECT (x.p ->> 'id')::uuid FROM jsonb_array_elements(v_pagina) AS x(p));
  IF cardinality(v_ids) > 0 THEN
    v_custos := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  END IF;
  FOR r IN
    SELECT m.*, e.p ->> 'colecao' AS b_colecao, e.p ->> 'etapa' AS b_etapa, e.p ->> 'estado' AS b_estado,
           e.p -> 'marcado_em' AS b_marcado, e.p -> 'integrado_em' AS b_integrado, ip.retrato AS ip_retrato, e.n AS b_n
      FROM jsonb_array_elements(v_pagina) WITH ORDINALITY AS e(p, n)
      JOIN public.modelos m ON m.id = (e.p ->> 'id')::uuid
      LEFT JOIN public.integracao_produtos ip ON ip.modelo_id = m.id
     ORDER BY e.n
  LOOP
    v_ret := public._integracao_retrato_core(r.id, v_cfg.campos, v_custos -> r.id::text);
    v_gravado := CASE WHEN r.ip_retrato IS NULL THEN NULL WHEN v_ver THEN r.ip_retrato
                      ELSE public._integracao_mascarar(r.ip_retrato) END;
    -- N10: linha integrável/integrada mostra o RETRATO; o "i" avisa quais campos do produto mudaram depois dele
    v_difere := CASE WHEN r.ip_retrato IS NULL THEN '[]'::jsonb ELSE coalesce((
      SELECT jsonb_agg(k.k ORDER BY k.k)
        FROM jsonb_object_keys(r.ip_retrato -> 'linhas' -> 0 -> 'valores') AS k(k)
       WHERE (v_ver OR k.k <> 'preco_custo')
         AND (r.ip_retrato -> 'linhas' -> 0 -> 'valores' -> k.k)
             IS DISTINCT FROM (v_ret -> 'retrato' -> 'linhas' -> 0 -> 'valores' -> k.k)), '[]'::jsonb) END;
    -- medios R14 sku #10: as SUBLINHAS (variante x tamanho) tambem: o conjunto (variante_key, tamanho_key) e os valores
    -- PROPRIOS de cada uma (SKU, cor base, apelido, tamanho; nome da sublinha so quando o retrato gravado e v>=2 - o v=1
    -- tinha o nome sem a cor e acenderia o aviso em todo integrado antigo), so dos campos do RETRATO GRAVADO (como a
    -- linha do produto acima). Os campos herdados do produto ja sao comparados acima. Diferente -> 'sublinhas' no "i".
    IF r.ip_retrato IS NOT NULL AND EXISTS (
         WITH g AS (
           SELECT l.v ->> 'variante_key' AS vk, l.v ->> 'tamanho_key' AS tk,
                  (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) FROM jsonb_each(l.v -> 'valores') AS e
                    WHERE (r.ip_retrato -> 'campos') ? e.key
                      AND (e.key IN ('ref_sku', 'cor_base', 'cor_apelido', 'tamanho')
                           OR (e.key = 'nome' AND coalesce(r.ip_retrato -> 'v', '1'::jsonb) <> '1'::jsonb)
                           -- [urg r8] titulo da sublinha e PROPRIO desde o retrato v=4 (o v<=3 herdava o do produto)
                           OR (e.key = 'titulo' AND coalesce((r.ip_retrato ->> 'v')::int, 1) >= 4))) AS val
             FROM jsonb_array_elements(r.ip_retrato -> 'linhas') AS l(v)
            WHERE l.v ->> 'tipo' = 'variante'),
         h AS (
           SELECT l.v ->> 'variante_key' AS vk, l.v ->> 'tamanho_key' AS tk,
                  (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) FROM jsonb_each(l.v -> 'valores') AS e
                    WHERE (r.ip_retrato -> 'campos') ? e.key
                      AND (e.key IN ('ref_sku', 'cor_base', 'cor_apelido', 'tamanho')
                           OR (e.key = 'nome' AND coalesce(r.ip_retrato -> 'v', '1'::jsonb) <> '1'::jsonb)
                           -- [urg r8] titulo da sublinha e PROPRIO desde o retrato v=4 (o v<=3 herdava o do produto)
                           OR (e.key = 'titulo' AND coalesce((r.ip_retrato ->> 'v')::int, 1) >= 4))) AS val
             FROM jsonb_array_elements(v_ret -> 'retrato' -> 'linhas') AS l(v)
            WHERE l.v ->> 'tipo' = 'variante')
         (SELECT * FROM g EXCEPT SELECT * FROM h) UNION ALL (SELECT * FROM h EXCEPT SELECT * FROM g)) THEN
      v_difere := v_difere || '["sublinhas"]'::jsonb;
    END IF;
    v_prod := v_prod || jsonb_build_array(jsonb_build_object(
      'modelo_id', r.id, 'origem', coalesce(r.origem, 'interno'), 'colecao', r.b_colecao, 'etapa', r.b_etapa,
      'estado', r.b_estado, 'marcado_em', r.b_marcado, 'integrado_em', r.b_integrado, 'rev', r.rev,
      'raw', jsonb_build_object(
        'nome', r.nome, 'ref', r.ref, 'preco_anterior', r.preco_anterior, 'preco_venda', r.preco_venda,
        'peso_kg', r.peso_kg, 'ncm', r.ncm, 'titulo_pagina', r.titulo_pagina, 'descricao_produto', r.descricao_produto,
        'comprimento_cm', r.comprimento_cm, 'largura_cm', r.largura_cm, 'altura_cm', r.altura_cm,
        'fotos_modelo', to_jsonb(coalesce(r.fotos_modelo, '{}'::text[])), 'tamanho_tipo', r.tamanho_tipo),
      'vivo', CASE WHEN v_ver THEN v_ret -> 'retrato' ELSE public._integracao_mascarar(v_ret -> 'retrato') END,
      'faltas', v_ret -> 'faltas', 'completo', (v_ret ->> 'completo')::boolean, 'sublinhas', v_ret -> 'meta',
      'retrato', v_gravado, 'retrato_difere', v_difere, 'gates', public._integracao_gates(r.id),
      -- ruling do controlador, G-migration fix 3 #J4: selo "Reprovado — não vai para a API" (T12a) precisa do
      -- boolean por produto na LISTA (integracao_listar), não só na prévia (integracao_previa já mandava). MESMA
      -- definição do D9 (_integracao_base): status_planejamento='reprovado' OU status_desenvolvimento='reprovado'.
      'reprovado', (coalesce(r.status_planejamento, '') = 'reprovado'
                    OR lower(btrim(coalesce(r.status_desenvolvimento, ''))) = 'reprovado')));
  END LOOP;

  SELECT tc.keywords INTO v_kw FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant;
  v_etapas := jsonb_build_array(jsonb_build_object('key', 'planejamento', 'label', 'Planejamento'))
    || coalesce((SELECT jsonb_agg(jsonb_build_object('key', s.key, 'label', s.lbl) ORDER BY s.ord)
                   FROM public._kanban_status_rows(v_tenant) s), '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('key', 'lancado', 'label', 'Lançado'));
  RETURN jsonb_build_object(
    'pagina', v_pag, 'por_pagina', v_lim, 'total', v_total, 'contagens', v_cont,
    'campos', to_jsonb(v_cfg.campos), 'rotulos', public._integracao_rotulos(),
    'opcoes', jsonb_build_object('colecoes', v_colecoes, 'etapas', v_etapas),
    'pode', jsonb_build_object('editar', public._integracao_pode(true), 'ver_custos', v_ver,
                               'super', public.is_super_admin(), 'keywords', public.is_tenant_admin() OR public.is_super_admin()),
    'keywords', v_kw,
    'produtos', v_prod);
END
$function$;;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_ler(text,boolean,text,integer,text,text)', '1ac58b343e992fefe0062dac512e11eb'),
      ('public.integracao_gerar_json_ler(uuid[],uuid)', '5ba46a17792ddaba7a6e13e1cb1a101d'),
      ('public.integracao_listar(text,jsonb,integer,integer)', '5fd15e4b95fc5555e055935a67af62e8')
    ) AS f(sig, antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'paicor3_down: pos-condicao falhou (% nao voltou ao ANTES %)', r.sig, r.antes USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._integracao_ler(text,boolean,text,integer,text,text)'), to_regprocedure('public.integracao_gerar_json_ler(uuid[],uuid)'), to_regprocedure('public.integracao_listar(text,jsonb,integer,integer)')])) IS DISTINCT FROM current_setting('app.paicor3_antes', true) THEN
    RAISE EXCEPTION 'paicor3_down: pos-condicao falhou (ACL/atributos das 3 funcoes mudaram)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
