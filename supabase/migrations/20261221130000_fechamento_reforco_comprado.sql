-- Fechamento de custo/preco — Task 8 (SENSIVEL): reforco no BANCO das RPCs de preco do COMPRADO (revenda/importado) e da grade
-- da revenda. Base: Task 1 (colunas/permissoes, 20261221100000), Task 2 (RPCs fechar/reabrir, 20261221110000) e Task 3 (travas +
-- gate de preco fechado, 20261221120000). Spec: docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md.
--
-- PROBLEMA (buraco que a Task 3 nao cobriu): o preco dos produtos COMPRADOS (revenda/importado) NAO e gravado em
-- modelos.preco_venda/preco_atacado pelo caminho normal — e gravado por RPCs proprias (salvar_precos_fixo_* / salvar_markups_*)
-- que RECOMPUTAM ligando a GUC app.preco_comprado_sistema='on', entao fn_modelo_preco_venda_gate NUNCA morde nelas (o ramo
-- preco_fechado da Task 3 tem a clausula "... AND app.preco_comprado_sistema <> 'on'"). E a grade da revenda grava por
-- _salvar_grade_revenda_core, que nao checa custo fechado (a grade entra na composicao do custo via insumo-por-tamanho).
--
-- (A) Helper NOVO _preco_comprado_fechado_barra(_modelo_id, _tocar_varejo, _tocar_atacado): DEFINER, EXECUTE revogado dos 3.
--     - Sem JWT (auth.uid() IS NULL: migration/psql/service_role) = passa.
--     - RECOMPUTE de sistema (app.preco_comprado_sistema='on', ligado por _pa_/_imp_recomputar_precos_modelo no caminho do
--       receber OC de revenda) = passa. Recusar ANTES de recomputar, so a escrita de USUARIO.
--     - So o canal TOCADO e barrado: varejo fechado (preco_varejo_fechado_em NOT NULL) + _tocar_varejo = 42501 'preco_fechado';
--       idem atacado. Se so varejo fechado, mexer so o atacado PASSA.
--     RAISE 'preco_fechado' ASCII (o MESMO codigo/mensagem do gate da Task 3 — a tela ja traduz por codigo).
-- (B) Os 3 _core de preco do comprado chamam o helper ANTES do recompute (o modelo_id espelho vem de
--     produtos_acabados.modelo_id / produtos_importados.modelo_id). Para salvar_markups: o canal e "tocado" quando o markup
--     daquele canal vem NOT NULL (definir markup = mudar o preco daquele canal). Para preco fixo: os proprios _tocar_*.
--     Importado so tem RPC de preco FIXO (nao ha salvar_markups_produto_importado — o markup do importado e gravado dentro de
--     _salvar_produto_importado_core, o Salvar amplo da aba Importado, FORA do escopo desta task); basta a de preco fixo.
-- (C) _salvar_grade_revenda_core chama _custo_fechado_barra(_modelo_id, true) para escrita de usuario (a grade entra na
--     composicao do custo). GUC de sistema (app.custo_sistema='on') passa — permite_sistema=true ja trata.
--
-- RECOMPUTE legitimo NAO barrado (Review Focus 3, CONFIRMADO na copia): receber_oc_p_acabado / receber_item_oc_p_acabado chamam
-- _pa_recomputar_precos_modelo DIRETO (que liga a GUC) — NUNCA passam pelas RPCs salvar_precos_fixo_*/salvar_markups_* que esta
-- migration reforca. Logo, o recebimento de OC de revenda com preco fechado NAO quebra (provado no teste).
--
-- Trava desta migration: so CATALOGO (CREATE/REPLACE de funcoes; nenhuma tabela, nenhum gatilho). RAISE 5xx so ASCII.
-- Reencadeia o md5 de _salvar_precos_fixo_produto_acabado_core / _salvar_precos_fixo_produto_importado_core /
-- _salvar_markups_produto_acabado_core / _salvar_grade_revenda_core. Idempotente: CREATE OR REPLACE.
-- Volta: supabase/rollback/20261221130000_fechamento_reforco_comprado_down.sql.

BEGIN;

-- Passo 0: guarda md5 do VIVO (as 4 funcoes redefinidas) — RECUSA se o vivo divergir do esperado (base = Tasks 1-7 aplicadas).
DO $guard$
DECLARE
  esperado jsonb := jsonb_build_object(
    'public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)',   '76db2ed10460b2eb763e284084d813c0',
    'public._salvar_precos_fixo_produto_importado_core(uuid,boolean,numeric,boolean,numeric)', '92b54f6baad1d4d35e0304028a087835',
    'public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)',                       'e6710f556a822972d613efd705f0a856',
    'public._salvar_grade_revenda_core(uuid,jsonb,integer)',                                   '84c39b68856276e4045e8ba8fce70556'
  );
  k text;
  got text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(esperado) LOOP
    got := md5(pg_get_functiondef(k::regprocedure));
    IF got <> (esperado->>k) THEN
      RAISE EXCEPTION 'fechamento Task 8: md5 do vivo divergente para % (vivo %, esperado %)', k, got, esperado->>k USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END $guard$;

-- As colunas de fechamento TEM de existir (Task 1) e o helper de custo (Task 3).
DO $dep$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='modelos' AND column_name='preco_varejo_fechado_em') THEN
    RAISE EXCEPTION 'fechamento Task 8: coluna modelos.preco_varejo_fechado_em ausente — aplique a Task 1 (20261221100000) antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'fechamento Task 8: helper _custo_fechado_barra ausente — aplique a Task 3 (20261221120000) antes' USING ERRCODE = 'P0001';
  END IF;
END $dep$;

-- (A) Helper NOVO: barra a escrita de USUARIO no canal de preco FECHADO do comprado; recompute de sistema passa.
CREATE OR REPLACE FUNCTION public._preco_comprado_fechado_barra(_modelo_id uuid, _tocar_varejo boolean, _tocar_atacado boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_varejo_fechado boolean;
  v_atacado_fechado boolean;
BEGIN
  -- so morde escrita de USUARIO (tem JWT). Sistema sem JWT (migration/psql/service_role) passa.
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  -- RECOMPUTE do comprado (app.preco_comprado_sistema='on', ligado por _pa_/_imp_recomputar_precos_modelo) NAO e travado —
  -- senao o receber OC de revenda com preco fechado quebraria.
  IF coalesce(current_setting('app.preco_comprado_sistema', true), '') = 'on' THEN
    RETURN;
  END IF;
  SELECT (m.preco_varejo_fechado_em IS NOT NULL), (m.preco_atacado_fechado_em IS NOT NULL)
    INTO v_varejo_fechado, v_atacado_fechado
    FROM public.modelos m WHERE m.id = _modelo_id;
  -- so o canal TOCADO e barrado (so varejo fechado = atacado ainda edita).
  IF (_tocar_varejo AND v_varejo_fechado) OR (_tocar_atacado AND v_atacado_fechado) THEN
    RAISE EXCEPTION 'preco_fechado' USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._preco_comprado_fechado_barra(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;

-- (B) Preco fixo (acabado): barra ANTES do recompute. _tocar_* indicam o canal tocado.
CREATE OR REPLACE FUNCTION public._salvar_precos_fixo_produto_acabado_core(_produto_id uuid, _tocar_atacado boolean, _preco_atacado_fixo numeric, _tocar_varejo boolean, _preco_varejo_fixo numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_modelo uuid;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  if (_tocar_atacado and _preco_atacado_fixo is not null and _preco_atacado_fixo <= 0)
     or (_tocar_varejo and _preco_varejo_fixo is not null and _preco_varejo_fixo <= 0) then
    raise exception 'O preço precisa ser maior que zero.' using errcode = 'P0001';
  end if;

  -- [fechamento Task 8] preco do canal FECHADO trava a escrita de usuario (ANTES de recomputar). Recompute de sistema passa.
  select modelo_id into v_modelo from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant;
  if v_modelo is not null then
    perform public._preco_comprado_fechado_barra(v_modelo, _tocar_varejo, _tocar_atacado);
  end if;

  update public.produtos_acabados
    set preco_atacado_fixo = case when _tocar_atacado then _preco_atacado_fixo else preco_atacado_fixo end,
        markup_atacado = case when _tocar_atacado and _preco_atacado_fixo is not null then null else markup_atacado end,
        preco_varejo_fixo = case when _tocar_varejo then _preco_varejo_fixo else preco_varejo_fixo end,
        markup_varejo = case when _tocar_varejo and _preco_varejo_fixo is not null then null else markup_varejo end,
        updated_at = now()
    where id = _produto_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Produto não encontrado';
  end if;

  perform public._pa_recomputar_precos_modelo(_produto_id);
end;
$function$;

-- (B) Preco fixo (importado): espelho.
CREATE OR REPLACE FUNCTION public._salvar_precos_fixo_produto_importado_core(_produto_id uuid, _tocar_atacado boolean, _preco_atacado_fixo numeric, _tocar_varejo boolean, _preco_varejo_fixo numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_modelo uuid;
begin
  -- D14: espelho de _salvar_precos_fixo_produto_acabado_core — preço EXATO; fixar um canal LIMPA o markup dele.
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;
  if (_tocar_atacado and _preco_atacado_fixo is not null and _preco_atacado_fixo <= 0)
     or (_tocar_varejo and _preco_varejo_fixo is not null and _preco_varejo_fixo <= 0) then
    raise exception 'O preço precisa ser maior que zero.' using errcode = 'P0001';
  end if;
  -- [fechamento Task 8] preco do canal FECHADO trava a escrita de usuario (ANTES de recomputar). Recompute de sistema passa.
  select modelo_id into v_modelo from public.produtos_importados where id = _produto_id and tenant_id = v_tenant;
  if v_modelo is not null then
    perform public._preco_comprado_fechado_barra(v_modelo, _tocar_varejo, _tocar_atacado);
  end if;
  update public.produtos_importados
    set preco_atacado_fixo = case when _tocar_atacado then _preco_atacado_fixo else preco_atacado_fixo end,
        markup_atacado = case when _tocar_atacado and _preco_atacado_fixo is not null then null else markup_atacado end,
        preco_varejo_fixo = case when _tocar_varejo then _preco_varejo_fixo else preco_varejo_fixo end,
        markup_varejo = case when _tocar_varejo and _preco_varejo_fixo is not null then null else markup_varejo end,
        updated_at = now()
    where id = _produto_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Produto não encontrado' using errcode = 'P0001';
  end if;
  perform public._imp_recomputar_precos_modelo(_produto_id);
end;
$function$;

-- (B) Markups (acabado): o UPDATE grava markup_x INCONDICIONAL (NULL tambem grava). Entao "canal tocado" NAO pode ser
-- "markup NOT NULL" (bypass: passar NULL ZERA o markup de um canal FECHADO sem ser barrado). Tocado = MUDANCA REAL vs o
-- valor atual (IS DISTINCT FROM) — barra qualquer mudanca no canal fechado, inclusive ZERAR (->NULL); reenviar o MESMO valor
-- do canal fechado (o que o front faz no canal intocado) NAO barra.
CREATE OR REPLACE FUNCTION public._salvar_markups_produto_acabado_core(_produto_id uuid, _markup_atacado numeric, _markup_varejo numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_modelo uuid;
  v_markup_atacado_atual numeric;
  v_markup_varejo_atual numeric;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  if (_markup_atacado is not null and _markup_atacado <= 0)
     or (_markup_varejo is not null and _markup_varejo <= 0) then
    raise exception 'O markup precisa ser maior que zero.' using errcode = 'P0001';
  end if;

  -- [fechamento Task 8] preco do canal FECHADO trava a escrita de usuario (ANTES de recomputar). Canal tocado = MUDANCA REAL
  -- (IS DISTINCT FROM o atual) — cobre ZERAR (->NULL). Le o markup ATUAL para comparar; reenviar o mesmo valor nao conta.
  select modelo_id, markup_atacado, markup_varejo
    into v_modelo, v_markup_atacado_atual, v_markup_varejo_atual
    from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant;
  if v_modelo is not null then
    perform public._preco_comprado_fechado_barra(
      v_modelo,
      _markup_varejo  is distinct from v_markup_varejo_atual,
      _markup_atacado is distinct from v_markup_atacado_atual);
  end if;

  -- Definir markup num canal DESTRAVA aquele canal (limpa o preço fixo) — o markup volta a mandar.
  update public.produtos_acabados
    set markup_atacado = _markup_atacado,
        preco_atacado_fixo = case when _markup_atacado is not null then null else preco_atacado_fixo end,
        markup_varejo = _markup_varejo,
        preco_varejo_fixo = case when _markup_varejo is not null then null else preco_varejo_fixo end,
        updated_at = now()
    where id = _produto_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Produto não encontrado';
  end if;

  perform public._pa_recomputar_precos_modelo(_produto_id);
end;
$function$;

-- (C) Grade da revenda: respeita o CUSTO fechado (a grade entra na composicao do custo). _custo_fechado_barra ja trata sistema.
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
  g jsonb;
  v_grades jsonb;
  v_grade_total numeric;
  v_has_value boolean;
  -- F5-3 Task 3: estado ANTERIOR da grade (variante_numero -> tamanho -> qtd) para o evento "Grade (revenda)"
  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;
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

  DELETE FROM public.modelo_grades WHERE modelo_id = _modelo_id;

  IF jsonb_typeof(_grades) = 'array' THEN
    FOR g IN SELECT value FROM jsonb_array_elements(COALESCE(_grades, '[]'::jsonb)) LOOP
      v_grades := COALESCE(g->'grades', '{}'::jsonb);
      v_grade_total := COALESCE((g->>'grade_total')::numeric, 0);
      v_has_value := false;
      IF v_grade_total > 0 THEN
        v_has_value := true;
      ELSIF jsonb_typeof(v_grades) = 'object' THEN
        SELECT EXISTS(
          SELECT 1 FROM jsonb_each_text(v_grades)
          WHERE NULLIF(value,'')::numeric > 0
        ) INTO v_has_value;
      END IF;
      IF v_has_value THEN
        INSERT INTO public.modelo_grades
          (modelo_id, variante_numero, grades, grade_total)
        VALUES
          (_modelo_id,
           (g->>'variante_numero')::int,
           v_grades,
           v_grade_total);
      END IF;
    END LOOP;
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
$function$;

-- Pos-condicao: helper presente + sem EXECUTE para anon/authenticated; os 4 md5 reencadeados diferentes do vivo de antes.
DO $pos$
BEGIN
  IF to_regprocedure('public._preco_comprado_fechado_barra(uuid,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION 'fechamento Task 8: helper _preco_comprado_fechado_barra ausente' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('authenticated', 'public._preco_comprado_fechado_barra(uuid,boolean,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._preco_comprado_fechado_barra(uuid,boolean,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'fechamento Task 8: _preco_comprado_fechado_barra nao deveria ter EXECUTE para anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef('public._salvar_precos_fixo_produto_acabado_core(uuid,boolean,numeric,boolean,numeric)'::regprocedure)) = '76db2ed10460b2eb763e284084d813c0'
     OR md5(pg_get_functiondef('public._salvar_precos_fixo_produto_importado_core(uuid,boolean,numeric,boolean,numeric)'::regprocedure)) = '92b54f6baad1d4d35e0304028a087835'
     OR md5(pg_get_functiondef('public._salvar_markups_produto_acabado_core(uuid,numeric,numeric)'::regprocedure)) = 'e6710f556a822972d613efd705f0a856'
     OR md5(pg_get_functiondef('public._salvar_grade_revenda_core(uuid,jsonb,integer)'::regprocedure)) = '84c39b68856276e4045e8ba8fce70556' THEN
    RAISE EXCEPTION 'fechamento Task 8: alguma funcao redefinida ficou com o md5 de antes (CREATE OR REPLACE nao aplicou)' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
