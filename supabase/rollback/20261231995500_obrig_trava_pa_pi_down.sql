-- Inverso de supabase/migrations/20261231995500_obrig_trava_pa_pi.sql: devolve as 5 RPCs (salvar_produto_acabado nas 2 versoes, salvar_produto_importado nas 2, salvar_grade_revenda) ao texto de ANTES (o de 20261101190000, S3d; md5 abaixo).
-- Devolve tambem o conferente (_obrig_depois) ao texto da 995000 (ANTES c9a772b14cc1e7cebc816eefc276cfe7; DEPOIS da 995500 baabe990ac6edee0740b6297526dae42).
-- Nao ha _down_drop: a migration nao cria nada. Esta volta tem de sair ANTES do _down_drop da 995000 (que so apaga os helpers quando nenhuma funcao os cita).
-- Idempotente: aceita o texto DEPOIS da 995500 ou o ANTES (2x = no-op); outro texto = P0001 obrig9955_down, nada muda.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_produto_acabado(uuid,jsonb,jsonb)
--       ANTES  b5c221a6ed46d43da732e411d523dd98
--       DEPOIS 7bcc5588010aa5a69381125e1a702f47
--   public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)
--       ANTES  0c49981e9b459662cc2c6eda97de66d1
--       DEPOIS d7ddc947bf1b6f5dac71047e9c6ac1a1
--   public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)
--       ANTES  6fa4c5eeb72d6464d4b89a4027613c63
--       DEPOIS 75c7c3692f3c5cc2a9401532d37c952b
--   public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  22232a0b47eb0a23e3b464029fc84bbe
--       DEPOIS 4508a20893864993bbb40b9d6765b3f6
--   public.salvar_grade_revenda(uuid,jsonb,integer)
--       ANTES  c994305f2f9b4045a7631f4835f75602
--       DEPOIS 2172a08c7047499bee90e50db9a7bb9b
--   public._obrig_depois(jsonb,boolean)
--       ANTES  c9a772b14cc1e7cebc816eefc276cfe7 (texto de 20261231995000)
--       DEPOIS baabe990ac6edee0740b6297526dae42
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb)', 'b5c221a6ed46d43da732e411d523dd98', '7bcc5588010aa5a69381125e1a702f47'),
      ('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)', '0c49981e9b459662cc2c6eda97de66d1', 'd7ddc947bf1b6f5dac71047e9c6ac1a1'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)', '6fa4c5eeb72d6464d4b89a4027613c63', '75c7c3692f3c5cc2a9401532d37c952b'),
      ('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)', '22232a0b47eb0a23e3b464029fc84bbe', '4508a20893864993bbb40b9d6765b3f6'),
      ('public.salvar_grade_revenda(uuid,jsonb,integer)', 'c994305f2f9b4045a7631f4835f75602', '2172a08c7047499bee90e50db9a7bb9b')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'obrig9955_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  IF to_regprocedure('public._obrig_depois(jsonb,boolean)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._obrig_depois(jsonb,boolean)')));
    IF v IS DISTINCT FROM 'c9a772b14cc1e7cebc816eefc276cfe7' AND v IS DISTINCT FROM 'baabe990ac6edee0740b6297526dae42' THEN
      RAISE EXCEPTION 'obrig9955_down: _obrig_depois com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

-- public.salvar_produto_acabado(uuid,jsonb,jsonb)
DO $r_pa3$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_produto_acabado(uuid,jsonb,jsonb)'))) = '7bcc5588010aa5a69381125e1a702f47' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.tenant_module_enabled('produto_acabado') then
    raise exception 'Módulo Produto Acabado não habilitado para esta loja' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  return public._salvar_produto_acabado_core(_id, _dados, _variantes);
end;
$function$
$sql$;
  END IF;
END
$r_pa3$;

-- public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)
DO $r_pa4$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)'))) = 'd7ddc947bf1b6f5dac71047e9c6ac1a1' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int;
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  -- trava otimista (Fase 3): P0409 se outra pessoa salvou ESTE produto no meio. _rev_base null OU
  -- _id null (criação) = bypass. Bloqueia a linha p/ serializar com o UPDATE do _core.
  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT rev INTO v_rev FROM public.produtos_acabados
      WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN public._salvar_produto_acabado_core(_id, _dados, _variantes);
END;
$function$
$sql$;
  END IF;
END
$r_pa4$;

-- public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)
DO $r_pi4$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)'))) = '75c7c3692f3c5cc2a9401532d37c952b' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.tenant_module_enabled('produto_importado') then
    raise exception 'Módulo Produto Importado não está ativo para esta loja.' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  return public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
end $function$
$sql$;
  END IF;
END
$r_pi4$;

-- public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)
DO $r_pi5$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)'))) = '4508a20893864993bbb40b9d6765b3f6' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int;
BEGIN
  IF NOT public.tenant_module_enabled('produto_importado') THEN
    RAISE EXCEPTION 'Módulo Produto Importado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT rev INTO v_rev FROM public.produtos_importados
      WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
END;
$function$
$sql$;
  END IF;
END
$r_pi5$;

-- public.salvar_grade_revenda(uuid,jsonb,integer)
DO $r_gr$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_grade_revenda(uuid,jsonb,integer)'))) = '2172a08c7047499bee90e50db9a7bb9b' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.salvar_grade_revenda(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado (Revenda) não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_planejamento OU criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
END
$function$
$sql$;
  END IF;
END
$r_gr$;

-- public._obrig_depois(jsonb,boolean)
DO $r_dep$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._obrig_depois(jsonb,boolean)'))) = 'baabe990ac6edee0740b6297526dae42' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._obrig_depois(_antes jsonb, _regra3 boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ex     jsonb;
  v_t      uuid;
  v_ids    uuid[];
  v_id     uuid;
  v_cond   jsonb;
  v_ant    jsonb;
  v_agora  jsonb;
  v_mud    text[];
  v_unid   text[];
  v_faltam text[];
  v_faltas jsonb := '{}'::jsonb;
BEGIN
  IF _antes IS NULL OR jsonb_typeof(_antes) <> 'object' OR _antes = '{}'::jsonb THEN
    RETURN;
  END IF;
  -- o que cada card tinha de exigido (pela posicao e pelo tipo de ANTES); so quem tem algum exigido precisa de conferencia
  SELECT coalesce(jsonb_object_agg(a.key, to_jsonb(x.ex)), '{}'::jsonb)
    INTO v_ex
    FROM jsonb_each(_antes) a
   CROSS JOIN LATERAL (SELECT public._obrig_exigidos((a.value ->> 't')::uuid, coalesce((a.value ->> 'c')::boolean, false), a.value ->> 'pos') AS ex) x
   WHERE cardinality(x.ex) > 0;
  IF v_ex = '{}'::jsonb THEN
    RETURN;
  END IF;
  -- UMA avaliacao das condicoes por loja
  FOR v_t IN SELECT DISTINCT (a.value ->> 't')::uuid FROM jsonb_each(_antes) a WHERE v_ex ? a.key ORDER BY 1 LOOP
    v_ids := ARRAY(SELECT a.key::uuid FROM jsonb_each(_antes) a WHERE (a.value ->> 't')::uuid = v_t AND v_ex ? a.key ORDER BY a.key);
    v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, v_ids), '{}'::jsonb);
    FOREACH v_id IN ARRAY v_ids LOOP
      -- card que ja nao existe (apagado na propria gravacao): nao ha o que julgar
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = v_id);
      v_ant := coalesce(_antes -> v_id::text -> 'r', '{}'::jsonb);
      v_agora := public._obrig_retrato(v_id);
      -- unidades que mudaram: a chave ausente vale como vazio
      v_mud := ARRAY(
        SELECT k.key
          FROM (SELECT jsonb_object_keys(v_ant) AS key UNION SELECT jsonb_object_keys(v_agora)) k
         WHERE coalesce(v_ant -> k.key, 'null'::jsonb) IS DISTINCT FROM coalesce(v_agora -> k.key, 'null'::jsonb)
         ORDER BY k.key);
      -- espelho do card para o produto comprado: o que o servidor copia sozinho para o produto nao e outra mudanca quando a coluna do card que o origina mudou na mesma chamada
      -- (a categoria leva o grupo, a categoria e as subcategorias que deixam de caber nela; cada subcategoria leva a propria). Mudar so o produto segue valendo como outra mudanca.
      v_unid := ARRAY(
        SELECT x.k
          FROM unnest(v_mud) AS x(k)
         WHERE NOT EXISTS (
                 SELECT 1
                   FROM (VALUES
                          ('pa:grupo_id', 'col:categoria_principal_id'), ('pi:grupo_id', 'col:categoria_principal_id'),
                          ('pa:categoria_id', 'col:categoria_principal_id'), ('pi:categoria_id', 'col:categoria_principal_id'),
                          ('pa:subcategoria1_id', 'col:categoria_principal_id'), ('pa:subcategoria1_id', 'col:subcategoria1_id'),
                          ('pi:subcategoria1_id', 'col:categoria_principal_id'), ('pi:subcategoria1_id', 'col:subcategoria1_id'),
                          ('pa:subcategoria2_id', 'col:categoria_principal_id'), ('pa:subcategoria2_id', 'col:subcategoria2_id'),
                          ('pi:subcategoria2_id', 'col:categoria_principal_id'), ('pi:subcategoria2_id', 'col:subcategoria2_id')
                        ) AS e(produto, card)
                  WHERE e.produto = x.k AND e.card = ANY (v_mud))
         ORDER BY x.k);
      -- card fora da resposta do avaliador = condicoes todas falsas (nunca passa sem conferir)
      v_faltam := public._obrig_veredito(ARRAY(SELECT jsonb_array_elements_text(v_ex -> v_id::text)), coalesce(v_cond -> v_id::text, '{}'::jsonb), v_unid, coalesce(_regra3, false));
      IF cardinality(v_faltam) > 0 THEN
        v_faltas := v_faltas || jsonb_build_object(v_id::text, to_jsonb(v_faltam));
      END IF;
    END LOOP;
  END LOOP;
  IF v_faltas <> '{}'::jsonb THEN
    PERFORM public._obrig_recusar(v_faltas);
  END IF;
END
$function$
$sql$;
  END IF;
END
$r_dep$;

COMMIT;
