CREATE OR REPLACE FUNCTION public._salvar_grade_revenda_core(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_user uuid := auth.uid();
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  -- F5-3 Task 3: estado ANTERIOR da grade (variante_numero -> tamanho -> qtd) para o evento "Grade (revenda)"
  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;
  v_e2_antes jsonb;  -- [e2 grade] retrato da grade do card de ANTES
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- trava otimista (molde salvar_modelo_bom / spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.modelos
        where id = _modelo_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  SELECT tenant_id, origem INTO v_tenant, v_origem FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;

  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  IF v_origem IS DISTINCT FROM 'revenda' THEN
    RAISE EXCEPTION 'Este modelo não é de Revenda (Produto Acabado) — grade cor×tamanho não se aplica.' USING ERRCODE='P0001';
  END IF;

  -- [e2 grade] ordem unica de travas de um card comprado (card, CAD, card, produto) e retrato da grade de ANTES; card interno: nulo e nada muda
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  v_e2_antes := public._grade_comprado_foto_card(_modelo_id);
  -- [e2 grade] card comprado: variante_numero fora de ^[0-9]{1,9}$ (o ::integer do gravador aceitaria ' 2' e '+2') recusa antes de gravar; card interno nao passa por aqui
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_exige_linhas(_grades);
  END IF;

  -- [fechamento Task 8] custo fechado trava a grade da revenda (entra na composicao do custo via insumo-por-tamanho).
  -- Recusa escrita de usuario (auth.uid()); o aplicador de custo (GUC app.custo_sistema='on') passa (permite_sistema=true).
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- F5-3 Task 3: fotografa a grade ANTES do delete-and-reinsert. Falha na captura = sem evento.
  BEGIN
    SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb)
      INTO v_aud_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;
    v_aud_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_aud_ok := false;
  END;

  -- [E1 T2] a grade do comprado = a gravacao UNICA (so a diferenca; total = soma; Programada preservada). Revenda = modo TAMANHOS, 'recusa': linha MUDADA que nao fecha
  -- da P0001 grade_nao_fecha. Sem conta unica nem 'fora da proporcao' aqui (so card interno; a chave 'UN' do acessorio nao tem proporcao) e sem captura da Programada.
  -- `_grades` ausente/nao-lista = lista vazia (como o DELETE + loop de antes: a grade some).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END)
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');
  -- [e2 grade] card comprado: o produto acompanha a grade que acabou de ser gravada (so as cores que mudaram neste Salvar; recusa com pedido ou recebimento)
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card');
  END IF;
  -- F5-3 Task 3: 1 evento "Grade (revenda)": diff por (variante, tamanho). Ausente = 0. Protegido: nunca derruba o Salvar.
  BEGIN
    IF v_aud_ok THEN
      WITH antes AS (SELECT COALESCE(v_aud_antes, '{}'::jsonb) m),
           depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb) m
                      FROM public.modelo_grades WHERE modelo_id = _modelo_id),
           vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
           pares AS (
             SELECT vn, tam FROM vns
             CROSS JOIN LATERAL (
               SELECT DISTINCT kk tam FROM (
                 SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
                 UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
               ) t
             ) tt)
      SELECT jsonb_object_agg(
               'v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
               jsonb_build_object(
                 'de',   COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0),
                 'para', COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0)))
        INTO v_aud_diff FROM pares
       WHERE COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0)
         IS DISTINCT FROM COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0);
      PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade (revenda)', 'modelo_grades', v_aud_diff);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;
END
$function$
