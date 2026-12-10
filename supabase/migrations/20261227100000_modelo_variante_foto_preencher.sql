-- Importar fotos por cor (Tarefa 5B) - BANCO: modelo_variante_foto_preencher(_modelo_id, _variante_tecido_id, _produto_variante_id, _foto_path)
-- RETURNS text ('gravado' | 'ja_tinha'). Grava a foto de UMA cor SO se a cor ainda nao tem foto; se ja tem, NAO mexe e diz 'ja_tinha'.
--
-- POR QUE EXISTE: o importador de fotos por cor (Cadastro > Importar) nunca pode sobrescrever uma foto que ja esta la - nem a que a pessoa
-- pos a mao, nem a que outra importacao/aba gravou entre a previa e a gravacao. modelo_variante_foto_salvar SOBRESCREVE (upsert) e continua
-- exatamente como esta; esta funcao e uma 2a porta, so de "preencher vazio": INSERT ... ON CONFLICT DO NOTHING no mesmo indice unico
-- uq_mvf_variante (modelo, variante_tecido, produto_variante, cor, apelido; NULLS NOT DISTINCT) - sem corrida (o banco decide, nao o front).
--
-- O QUE MUDA (so CATALOGO: 2 CREATE FUNCTION; nenhuma tabela, nenhum dado, nenhuma trava de tabela):
--   1) public._modelo_variante_foto_preencher_core(uuid, uuid, uuid, text) RETURNS text - DEFINER, search_path=public. Path vazio/branco/null
--      = P0001 mvf_path_obrigatorio (aqui NAO remove: remover e do salvar). Depois, a MESMA validacao do _modelo_variante_foto_salvar_core
--      (loja, modelo da loja, ponteiro por origem, variante do Tecido 1; copia literal, sem o parametro de cor: o snapshot de cor e sempre
--      DERIVADO da variante) - as mesmas mensagens mvf_* e o mesmo ERRCODE, para o front traduzir igual nas duas portas.
--   2) public.modelo_variante_foto_preencher(uuid, uuid, uuid, text) RETURNS text - wrapper: login, modulo criacao e pagina
--      criacao_planejamento OU criacao_desenvolvimento (mesmos portoes do salvar) e chama o _core novo (nunca o que sobrescreve).
--   ACL: _core fechado (REVOKE de PUBLIC, anon e authenticated); wrapper so authenticated/service_role.
--
-- NAO MUDA: modelo_variante_foto_salvar, _modelo_variante_foto_salvar_core e modelo_variante_fotos_listar (md5 do prosrc iguais antes e
-- depois; o teste prova). GUARDA: a validacao foi copiada do corpo do _salvar_core com md5 92ac7a0c7e6ae496c54b5d061a05c65f - se o vivo
-- for outro (producao divergiu), a ida RECUSA e nada e criado, para nunca instalar uma copia velha (reler o corpo vivo e recopiar).
--
-- Deploy: BANCO ANTES DO SITE (o site novo chama a RPC; site velho + banco novo e inofensivo). Trava: so catalogo (lock_timeout 3s por
-- seguranca). Idempotente (CREATE OR REPLACE). Mensagens de RAISE so ASCII (P0001 vira 400; a tela traduz pelo prefixo).
-- Aplicar FORA de transacao: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i em BEGIN...ROLLBACK.
-- Volta: supabase/rollback/20261227100000_modelo_variante_foto_preencher_down.sql (so apaga as 2 funcoes; nao ha dado a guardar).
-- LIFO: rodar ANTES do 20261206100000_down (o _down antigo derruba a tabela modelo_variante_fotos e a _modelo_variante_foto_salvar_core;
-- com ele aplicado primeiro, as 2 funcoes novas ficariam no banco falhando com 42P01).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_md5 text;
  v_cols text[];
BEGIN
  IF to_regclass('public.modelo_variante_fotos') IS NULL THEN
    RAISE EXCEPTION 'mvf_preencher_dep: tabela modelo_variante_fotos ausente (aplicar a 20261206100000 antes)' USING ERRCODE = 'P0001';
  END IF;
  -- o alvo do ON CONFLICT e o indice unico uq_mvf_variante: precisa existir, ser unico, NULLS NOT DISTINCT e ter EXATAMENTE as 5 colunas
  SELECT array_agg(a.attname::text ORDER BY k.ord) INTO v_cols
    FROM pg_index i
    CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
   WHERE i.indexrelid = to_regclass('public.uq_mvf_variante')
     AND i.indrelid = 'public.modelo_variante_fotos'::regclass
     AND i.indisunique AND i.indisvalid AND i.indnullsnotdistinct AND i.indpred IS NULL;
  IF v_cols IS DISTINCT FROM ARRAY['modelo_id', 'variante_tecido_id', 'produto_variante_id', 'cor_id', 'cor_apelido_id'] THEN
    RAISE EXCEPTION 'mvf_preencher_dep: indice uq_mvf_variante ausente ou diferente do esperado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL THEN
    RAISE EXCEPTION 'mvf_preencher_dep: helper ausente (_seg_exige_pagina/get_user_tenant_id/tenant_module_enabled)' USING ERRCODE = 'P0001';
  END IF;
  -- GUARDA MD5: a validacao abaixo e copia do corpo do _salvar_core esperado; se ele mudou, PARE e recopie.
  SELECT md5(p.prosrc) INTO v_md5
    FROM pg_proc p WHERE p.oid = to_regprocedure('public._modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)');
  IF v_md5 IS NULL THEN
    RAISE EXCEPTION 'mvf_preencher_dep: _modelo_variante_foto_salvar_core ausente (aplicar a 20261206100000 antes)' USING ERRCODE = 'P0001';
  END IF;
  IF v_md5 <> '92ac7a0c7e6ae496c54b5d061a05c65f' THEN
    RAISE EXCEPTION 'mvf_preencher_dep: corpo vivo de _modelo_variante_foto_salvar_core difere do esperado (md5 %); recopiar a validacao', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) _core: valida (identico ao salvar) e grava SO se a cor esta vazia
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._modelo_variante_foto_preencher_core(
  _modelo_id uuid, _variante_tecido_id uuid, _produto_variante_id uuid, _foto_path text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_origem text;
  v_path   text := nullif(btrim(coalesce(_foto_path, '')), '');
  v_cor    uuid;
  v_ap     uuid;
  v_achou  boolean := false;
  v_id     uuid;
BEGIN
  -- aqui path vazio NAO remove (remover e do salvar): sem foto nao ha o que preencher
  IF v_path IS NULL THEN
    RAISE EXCEPTION 'mvf_path_obrigatorio: informe a foto' USING ERRCODE = 'P0001';
  END IF;

  -- validacao: copia literal da que o salvar de foto por cor usa (mesmas mensagens e ERRCODE)
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'mvf_sem_loja: usuario sem loja ativa' USING ERRCODE = '42501';
  END IF;
  IF _modelo_id IS NULL THEN
    RAISE EXCEPTION 'mvf_modelo_obrigatorio: informe o modelo' USING ERRCODE = 'P0001';
  END IF;
  IF _variante_tecido_id IS NULL AND _produto_variante_id IS NULL THEN
    RAISE EXCEPTION 'mvf_sem_variante: informe a variante (produto sem cor nao tem foto por cor)' USING ERRCODE = 'P0001';
  END IF;
  IF _variante_tecido_id IS NOT NULL AND _produto_variante_id IS NOT NULL THEN
    RAISE EXCEPTION 'mvf_variante_ambigua: informe apenas um ponteiro de variante' USING ERRCODE = 'P0001';
  END IF;

  -- modelo da loja (ANTI-CROSS-TENANT) + origem decide o ponteiro valido
  SELECT m.origem::text INTO v_origem FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mvf_modelo_invalido: modelo inexistente ou de outra loja' USING ERRCODE = 'P0001';
  END IF;

  -- deriva/valida a cor do PONTEIRO (a origem do modelo decide qual ponteiro vale) - snapshot da loja do modelo
  IF v_origem = 'revenda' THEN
    IF _variante_tecido_id IS NOT NULL OR _produto_variante_id IS NULL THEN
      RAISE EXCEPTION 'mvf_variante_invalida: produto de revenda usa produto_variante_id' USING ERRCODE = 'P0001';
    END IF;
    SELECT true, pav.cor_id, pav.cor_apelido_id INTO v_achou, v_cor, v_ap
      FROM public.produto_acabado_variantes pav
      JOIN public.produtos_acabados pa ON pa.id = pav.produto_acabado_id AND pa.tenant_id = v_tenant
     WHERE pav.id = _produto_variante_id AND pav.tenant_id = v_tenant AND pa.modelo_id = _modelo_id;
  ELSIF v_origem = 'importado' THEN
    IF _variante_tecido_id IS NOT NULL OR _produto_variante_id IS NULL THEN
      RAISE EXCEPTION 'mvf_variante_invalida: produto importado usa produto_variante_id' USING ERRCODE = 'P0001';
    END IF;
    SELECT true, piv.cor_id, piv.cor_apelido_id INTO v_achou, v_cor, v_ap
      FROM public.produto_importado_variantes piv
      JOIN public.produtos_importados pi ON pi.id = piv.produto_importado_id AND pi.tenant_id = v_tenant
     WHERE piv.id = _produto_variante_id AND piv.tenant_id = v_tenant AND pi.modelo_id = _modelo_id;
  ELSE
    IF _produto_variante_id IS NOT NULL OR _variante_tecido_id IS NULL THEN
      RAISE EXCEPTION 'mvf_variante_invalida: produto interno usa variante_tecido_id' USING ERRCODE = 'P0001';
    END IF;
    -- interno: a variante tem que ser do Tecido 1 do BOM do modelo (mesma regra da C1 do armario)
    SELECT true, vt.cor_id, vt.cor_apelido_id INTO v_achou, v_cor, v_ap
      FROM public.variantes_tecido vt
     WHERE vt.id = _variante_tecido_id AND vt.tenant_id = v_tenant
       AND EXISTS (SELECT 1
                     FROM public.modelo_tecido_variantes mtv
                     JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
                    WHERE mtv.variante_tecido_id = vt.id AND mt.modelo_id = _modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1);
  END IF;

  IF NOT coalesce(v_achou, false) THEN
    RAISE EXCEPTION 'mvf_variante_invalida: variante inexistente ou que nao pertence a este produto' USING ERRCODE = 'P0001';
  END IF;

  -- PREENCHE SO SE VAZIO: se a cor (tupla) ja tem foto, nao grava e nao devolve linha -> 'ja_tinha'. O alvo e o indice unico
  -- uq_mvf_variante (NULLS NOT DISTINCT): o banco decide a corrida entre duas gravacoes da mesma cor, nunca o chamador.
  INSERT INTO public.modelo_variante_fotos (tenant_id, modelo_id, variante_tecido_id, produto_variante_id, cor_id, cor_apelido_id, foto_path)
  VALUES (v_tenant, _modelo_id, _variante_tecido_id, _produto_variante_id, v_cor, v_ap, v_path)
  ON CONFLICT (modelo_id, variante_tecido_id, produto_variante_id, cor_id, cor_apelido_id)
    DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN 'ja_tinha';
  END IF;
  RETURN 'gravado';
END;
$function$;

-- ======================================================================================================================================
-- 2) wrapper: mesmos portoes do modelo_variante_foto_salvar (login, modulo criacao, pagina de edicao) e chama o _core novo
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.modelo_variante_foto_preencher(
  _modelo_id uuid, _variante_tecido_id uuid, _produto_variante_id uuid, _foto_path text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'mvf_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  RETURN public._modelo_variante_foto_preencher_core(_modelo_id, _variante_tecido_id, _produto_variante_id, _foto_path);
END;
$function$;

-- ======================================================================================================================================
-- ACL: _core fechado (so o wrapper alcanca); wrapper so authenticated/service_role
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._modelo_variante_foto_preencher_core(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.modelo_variante_foto_preencher(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.modelo_variante_foto_preencher(uuid, uuid, uuid, text) TO authenticated, service_role;

DO $pos$
DECLARE
  v_core oid := to_regprocedure('public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text)');
  v_w    oid := to_regprocedure('public.modelo_variante_foto_preencher(uuid,uuid,uuid,text)');
  v_o    oid;
BEGIN
  IF v_core IS NULL OR v_w IS NULL THEN
    RAISE EXCEPTION 'mvf_preencher_pos: funcao ausente' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_o IN ARRAY ARRAY[v_core, v_w] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mvf_preencher_pos: % deve ser SECURITY DEFINER com search_path=public', v_o::regprocedure USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF has_function_privilege('anon', v_core, 'EXECUTE') OR has_function_privilege('authenticated', v_core, 'EXECUTE') THEN
    RAISE EXCEPTION 'mvf_preencher_pos: _core exposto' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', v_w, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_w, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_w, 'EXECUTE') THEN
    RAISE EXCEPTION 'mvf_preencher_pos: grants errados no wrapper' USING ERRCODE = 'P0001';
  END IF;
  -- proacl NULL = PUBLIC executa por padrao; e qualquer entrada de PUBLIC (grantee 0) tambem e recusada
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (v_core, v_w) AND p.proacl IS NULL)
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid IN (v_core, v_w) AND a.grantee = 0) THEN
    RAISE EXCEPTION 'mvf_preencher_pos: PUBLIC com EXECUTE' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
