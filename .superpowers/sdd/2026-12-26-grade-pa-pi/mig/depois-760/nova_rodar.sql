CREATE OR REPLACE FUNCTION public._e2_grade_acerto_rodar(_confirma text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
#variable_conflict use_column
DECLARE
  r record;
  l record;
  v_dono jsonb;
  v_dono2 jsonb;
  v_oc uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_res jsonb;
  v_pulado text;
  v_st text;
  v_msg text;
  v_cod text;
  v_acertados integer := 0;
  v_ja_iguais integer := 0;
  v_total integer := 0;
  v_lista jsonb := '[]'::jsonb;
BEGIN
  -- ACERTO UNICO DA IDA: para cada linha 'acerta' da lista, o pedido (fonte oc) ou o produto (fonte produto) manda; grava pelas funcoes de espelho (a Programada e a real confirmada nunca sao tocadas; a real PROVISORIA
  -- da Explosao nao enviada acompanha a planejada, como o Salvar de hoje). Roda sem usuario: os gatilhos de Lacrado, custo fechado e Integracao nao barram aqui, por isso toda acao pula_* e pulada NO CODIGO.
  -- Por linha: familia/ids conferidos, cabecalho da OC e depois card/produto travados (ordem unica), a linha reavaliada DEPOIS de travar, foto de antes, sub-bloco com a lista fechada de recusas de negocio
  -- (conflito de versao, deadlock, tempo de trava e permissao SOBEM), foto de depois. Idempotente: a 2a rodada nao muda nada. Cada pulo fica 1x na tabela de backup com o motivo.
  IF _confirma IS DISTINCT FROM 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: passe sim' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('lock_timeout', '3s', true);
  PERFORM set_config('app.audit_motivo', 'acerto da ida E2', true);
  FOR r IN SELECT * FROM public._e2_grade_acerto_lista() ORDER BY modelo_id NULLS LAST, familia, produto_id LOOP
    v_total := v_total + 1;
    v_pulado := NULL;
    v_antes := NULL;
    <<linha>>
    BEGIN
      IF r.acao <> 'acerta' THEN
        v_pulado := r.acao;
        EXIT linha;
      END IF;
      v_dono := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono ->> 'modelo_id') IS DISTINCT FROM r.modelo_id::text THEN
        v_pulado := 'recusa:vinculo_mudou';
        EXIT linha;
      END IF;
      v_oc := nullif(v_dono ->> 'oc_id', '')::uuid;
      IF v_oc IS NOT NULL THEN
        IF r.familia = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = v_oc FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = v_oc FOR UPDATE;
        END IF;
      END IF;
      PERFORM public._grade_comprado_travar(ARRAY[r.modelo_id], r.familia, ARRAY[r.produto_id]);
      v_dono2 := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono2 ->> 'modelo_id') IS DISTINCT FROM (v_dono ->> 'modelo_id') OR (v_dono2 ->> 'oc_id') IS DISTINCT FROM (v_dono ->> 'oc_id') THEN
        v_pulado := 'recusa:vinculo_mudou';
        EXIT linha;
      END IF;
      SELECT * INTO l FROM public._e2_grade_acerto_lista_core(r.familia, r.produto_id);
      IF NOT FOUND THEN
        v_ja_iguais := v_ja_iguais + 1;
        EXIT linha;
      END IF;
      IF l.acao <> 'acerta' THEN
        v_pulado := l.acao;
        EXIT linha;
      END IF;
      v_antes := public._e2_grade_acerto_foto(r.familia, r.produto_id);
      BEGIN
        IF l.fonte = 'oc' THEN
          v_res := public._grade_comprado_oc_para_produto(r.familia, nullif(v_dono2 ->> 'item_id', '')::uuid, 'Acerto da ida E2', true);
        ELSE
          v_res := public._grade_comprado_produto_para_card(r.familia, r.produto_id, 'Acerto da ida E2');
        END IF;
      EXCEPTION WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
        GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        v_cod := btrim(split_part(v_msg, ':', 1));
        IF NOT ((v_st = 'P0001' AND v_cod = ANY (ARRAY['grade_fora_proporcao', 'grade_grupo_diferente', 'grade_linhas_invalidas', 'grade_linha_invalida', 'grade_cor_sem_variante', 'grade_total_invalido',
                                                     'grade_nao_fecha', 'grade_pc_so_interno', 'grade_incoerente_invalido', 'sobra_nao_confirmada', 'loja_diferente']))
             OR (v_st = '42501' AND v_cod = ANY (ARRAY['integracao_travado', 'lacrado_grade_travada']))) THEN
          RAISE;
        END IF;
        v_pulado := 'recusa:' || v_cod;
      END;
      IF v_pulado IS NOT NULL THEN
        EXIT linha;
      END IF;
      v_depois := public._e2_grade_acerto_foto(r.familia, r.produto_id);
      IF v_depois IS NOT DISTINCT FROM v_antes THEN
        v_pulado := 'sem_efeito' || coalesce(':' || (v_res ->> 'pulou'), '');
        EXIT linha;
      END IF;
      INSERT INTO public._bkp_e2_grade_acerto (tenant_id, familia, produto_id, modelo_id, antes, depois, aplicado_em)
      VALUES (r.tenant_id, r.familia, r.produto_id, r.modelo_id, v_antes, v_depois, now());
      v_acertados := v_acertados + 1;
    END linha;
    IF v_pulado IS NOT NULL THEN
      INSERT INTO public._bkp_e2_grade_acerto (tenant_id, familia, produto_id, modelo_id, antes, pulado)
      SELECT r.tenant_id, r.familia, r.produto_id, r.modelo_id, v_antes, v_pulado
       WHERE NOT EXISTS (SELECT 1 FROM public._bkp_e2_grade_acerto b WHERE b.familia = r.familia AND b.produto_id = r.produto_id AND b.pulado = v_pulado AND b.aplicado_em IS NULL AND b.desfeito_em IS NULL);
      v_lista := v_lista || jsonb_build_array(jsonb_build_object('familia', r.familia, 'produto_id', r.produto_id, 'ref', r.ref, 'pulado', v_pulado, 'muda', r.muda));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('acertados', v_acertados, 'ja_iguais', v_ja_iguais, 'na_lista', v_total, 'pulados', v_lista);
END
$function$
