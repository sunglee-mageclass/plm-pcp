-- Shooting por COR, Task 2 (BANCO). Cria public.shooting_definir(_modelo_id uuid, _por_variante jsonb) RETURNS jsonb: o ESCRITOR do shooting
-- (foto + data POR COR) pelo Planejamento / Visao Geral. Spec: docs/superpowers/specs/2026-11-26-shooting-planejamento-design.md s4a.
--   Entrada: _por_variante = {"<ordem>": {"foto": bool, "data": "yyyy-mm-dd"|null}} - SO as cores TOCADAS; cada entrada pode ter so foto, so data
--   ou as duas (chave ausente = nao mexe naquele campo; "data": null ou "" LIMPA a data). Saida: {status:'ok', shooting_variantes} |
--   {status:'erro', motivo} com motivos ASCII fixos: 'nao_encontrado_nesta_loja', 'sem_cq', 'por_variante_invalido', 'data_invalida'.
--   1. Portao: tenant = get_user_tenant_id() (NUNCA vem do cliente); _seg_exige_pagina('criacao_planejamento','producao_lancamentos') = OU (quem
--      EDITA Planejamento OU Lancamentos passa; admins furam) - 42501 sem_permissao_pagina. A trava de pagina de controle_qualidade so deixa
--      Lancamentos gravar a foto direto; esta RPC e DEFINER e faz o proprio portao (Planejamento tambem pode).
--   2. Estrutura (retorno erro, nada grava): _por_variante objeto; chave = inteiro 1..1000; valor objeto; foto, se presente, boolean; data, se
--      presente, null ou string vazia ou 'yyyy-mm-dd' que seja data de calendario valida (cast ::date; 22007/22008/22P02 -> 'data_invalida').
--   3. Acha o CQ: modelo da LOJA (modelos.tenant_id = tenant; outra loja e inexistente dao o MESMO 'nao_encontrado_nesta_loja'), cad mais recente
--      do modelo -> controle_qualidade mais recente do cad (ORDER BY created_at DESC, id DESC = deterministico). Sem cad/CQ = 'sem_cq' (NAO cria CQ).
--      Trava a linha do CQ (FOR UPDATE) antes do merge (sem lost-update entre dois Salvar).
--   4. MERGE por variante (estado completo por cor, preserva as nao tocadas): parte de shooting_variantes do CQ; para cada ordem em
--      _por_variante aplica foto e/ou data; a ordem final = {foto, data} SO com o que tem valor; foto nao-true E data nula = REMOVE a ordem
--      (mesma regra da Task 1). UPDATE controle_qualidade SET shooting_variantes (o gatilho trg_zz_shooting_sync projeta fotografado_variantes -
--      esta RPC NAO grava fotografado_variantes). UPDATE so se mudou (IS DISTINCT FROM), para nao subir rev a toa.
--   5. EXCEPTION so para datas (22007/22008/22P02 no cast); NAO ha WHEN OTHERS: erro de infra (55P03/40P01/23xxx) PROPAGA.
-- ASSINATURA NOVA, sem substituir nada. Idempotente (CREATE OR REPLACE). Trava: so catalogo. Nada em auth/storage/realtime.
-- Volta: supabase/rollback/20261216160000_shooting_definir_down.sql (DROP FUNCTION). Banco ANTES do site. Exige a Task 1 (20261216150000).
-- Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
BEGIN
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='controle_qualidade' AND column_name='shooting_variantes') THEN
    RAISE EXCEPTION 'shooting_definir_dep: falta funcao/coluna da qual a gravacao depende (aplique a 20261216150000)' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.shooting_definir(_modelo_id uuid, _por_variante jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_in jsonb := coalesce(_por_variante, '{}'::jsonb);
  v_cq_id uuid;
  v_atual jsonb;
  v_novo jsonb;
  e record;
  v_cur jsonb;
  v_foto boolean;
  v_data text;
  v_dt date;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'shooting_sem_loja' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'producao_lancamentos');

  -- estrutura (nada grava se algo estiver errado)
  IF jsonb_typeof(v_in) <> 'object' THEN
    RETURN jsonb_build_object('status', 'erro', 'motivo', 'por_variante_invalido');
  END IF;
  FOR e IN SELECT k.key AS k, k.value AS v FROM jsonb_each(v_in) AS k(key, value) LOOP
    IF e.k !~ '^[0-9]{1,4}$' OR e.k::integer NOT BETWEEN 1 AND 1000
       OR jsonb_typeof(e.v) <> 'object'
       OR (e.v ? 'foto' AND jsonb_typeof(e.v -> 'foto') <> 'boolean')
       OR (e.v ? 'data' AND jsonb_typeof(e.v -> 'data') NOT IN ('null', 'string')) THEN
      RETURN jsonb_build_object('status', 'erro', 'motivo', 'por_variante_invalido');
    END IF;
    IF e.v ? 'data' AND jsonb_typeof(e.v -> 'data') = 'string' AND (e.v ->> 'data') <> '' THEN
      BEGIN
        IF (e.v ->> 'data') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RETURN jsonb_build_object('status', 'erro', 'motivo', 'data_invalida');
        END IF;
        v_dt := (e.v ->> 'data')::date;
      EXCEPTION
        -- SO as esperadas do cast de data; nada de WHEN OTHERS (infra propaga).
        WHEN SQLSTATE '22007' OR SQLSTATE '22008' OR SQLSTATE '22P02' THEN
          RETURN jsonb_build_object('status', 'erro', 'motivo', 'data_invalida');
      END;
    END IF;
  END LOOP;

  -- CQ do modelo da loja: cad mais recente -> CQ mais recente
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('status', 'erro', 'motivo', 'nao_encontrado_nesta_loja');
  END IF;
  SELECT q.id INTO v_cq_id
    FROM public.cad c
    JOIN public.controle_qualidade q ON q.cad_id = c.id AND q.tenant_id = v_tenant
   WHERE c.modelo_id = _modelo_id AND c.tenant_id = v_tenant
   ORDER BY c.created_at DESC, c.id DESC, q.created_at DESC, q.id DESC
   LIMIT 1;
  IF v_cq_id IS NULL THEN
    RETURN jsonb_build_object('status', 'erro', 'motivo', 'sem_cq');
  END IF;
  SELECT q.shooting_variantes INTO v_atual FROM public.controle_qualidade q WHERE q.id = v_cq_id FOR UPDATE;
  v_novo := coalesce(v_atual, '{}'::jsonb);

  -- merge por variante: so as ordens enviadas; as demais ficam intactas
  FOR e IN SELECT k.key AS k, k.value AS v FROM jsonb_each(v_in) AS k(key, value) ORDER BY k.key LOOP
    v_cur := coalesce(v_novo -> e.k, '{}'::jsonb);
    v_foto := coalesce(v_cur -> 'foto' = 'true'::jsonb, false);
    v_data := CASE WHEN jsonb_typeof(v_cur -> 'data') = 'string' THEN nullif(v_cur ->> 'data', '') END;
    IF e.v ? 'foto' THEN
      v_foto := (e.v -> 'foto') = 'true'::jsonb;
    END IF;
    IF e.v ? 'data' THEN
      v_data := nullif(e.v ->> 'data', '');   -- jsonb null -> NULL; '' -> NULL
    END IF;
    IF v_foto OR v_data IS NOT NULL THEN
      v_novo := jsonb_set(v_novo, ARRAY[e.k],
                  CASE WHEN v_data IS NULL THEN jsonb_build_object('foto', v_foto)
                       ELSE jsonb_build_object('foto', v_foto, 'data', v_data) END, true);
    ELSE
      v_novo := v_novo - e.k;
    END IF;
  END LOOP;

  IF v_novo IS DISTINCT FROM coalesce(v_atual, '{}'::jsonb) THEN
    UPDATE public.controle_qualidade SET shooting_variantes = v_novo WHERE id = v_cq_id;  -- trg_zz_shooting_sync projeta fotografado_variantes
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'shooting_variantes', v_novo);
END
$function$;

REVOKE EXECUTE ON FUNCTION public.shooting_definir(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shooting_definir(uuid, jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.shooting_definir(uuid, jsonb) IS
  'Shooting por cor: grava foto e/ou data por variante ({"<ordem>":{foto,data}}, so as tocadas) no CQ do modelo, com merge que preserva as nao tocadas; gate Planejamento OU Lancamentos; sem CQ = erro sem_cq.';

DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public.shooting_definir(uuid,jsonb)', 'EXECUTE')
     OR has_function_privilege('public', 'public.shooting_definir(uuid,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.shooting_definir(uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'shooting_definir_pos: ACL errada em shooting_definir' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;

NOTIFY pgrst, 'reload schema';
