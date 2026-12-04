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
    'public._salvar_grade_revenda_core(uuid,jsonb,integer)',                                   '84c39b68856276e4045e8ba8fce70556',
    'public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)',                           'ba8ba0f0476c351bfa9d430ec12dc8af'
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
  v_fixo_atacado_atual numeric;
  v_fixo_varejo_atual numeric;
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

  -- [fechamento Task 8] preco do canal FECHADO trava a escrita de usuario (ANTES de recomputar). "Canal tocado" = o UPDATE abaixo
  -- muda ALGO naquele canal: (a) markup mudou vs o atual (IS DISTINCT FROM — cobre ZERAR ->NULL) OU (b) definir o markup
  -- (param NOT NULL) LIMPARIA um preco fixo que estava setado (HIGH round 2: o UPDATE faz preco_x_fixo = NULL quando o markup
  -- vem NOT NULL). Le markup E preco fixo ATUAIS; reenviar o MESMO estado (markup igual, nada a limpar) nao conta.
  select modelo_id, markup_atacado, markup_varejo, preco_atacado_fixo, preco_varejo_fixo
    into v_modelo, v_markup_atacado_atual, v_markup_varejo_atual, v_fixo_atacado_atual, v_fixo_varejo_atual
    from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant;
  if v_modelo is not null then
    perform public._preco_comprado_fechado_barra(
      v_modelo,
      (_markup_varejo  is distinct from v_markup_varejo_atual)  or (_markup_varejo  is not null and v_fixo_varejo_atual  is not null),
      (_markup_atacado is distinct from v_markup_atacado_atual) or (_markup_atacado is not null and v_fixo_atacado_atual is not null));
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


-- (B / Task 9) Salvar amplo do Importado: respeita o preco FECHADO do canal. O Salvar grava markup/fixo (CASE do J2);
-- o barra (antes do UPDATE principal) so recusa quando MUDA um canal fechado. Chamado so pelos wrappers
-- salvar_produto_importado (user); o receber OC de importado chama _imp_recomputar_precos_modelo DIRETO (liga a GUC),
-- nao este core -> nao e barrado.
CREATE OR REPLACE FUNCTION public._salvar_produto_importado_core(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_id uuid;
  v_nome text;
  v_grupo_id uuid;
  v_categoria_id uuid;
  v_soma_merc numeric;
  v_soma_frete numeric;
  rec jsonb;
  v_ord int;
  v_tt text;  -- [tamanho-em v1]
  v_modelo_id uuid;                     -- [leves L8, sku #22]
  v_ordens_antes int[] := '{}'::int[];  -- [leves L8, sku #22]
  v_vu_m1 numeric := 0;                 -- [leves L8, P-207 A]
  v_cat_tecido uuid;                    -- [i3 v1]
  v_mat_aviamento uuid;                 -- [i3 v1]
  v_linha uuid;                         -- [pa-linha v1]
  v_status text;                        -- [pa-linha v1]
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  v_nome := nullif(_dados->>'nome','');
  v_grupo_id := nullif(_dados->>'grupo_id','')::uuid;
  v_categoria_id := nullif(_dados->>'categoria_id','')::uuid;

  -- Validação Σ% por base = 100 (só quando há etapas da base).
  select coalesce(sum((e->>'percentual')::numeric),0) into v_soma_merc
    from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base' = 'mercadoria';
  select coalesce(sum((e->>'percentual')::numeric),0) into v_soma_frete
    from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base' = 'frete';
  if exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base'='mercadoria') and round(v_soma_merc,2) <> 100 then
    raise exception 'A soma das etapas de mercadoria (%) precisa fechar 100%%.', round(v_soma_merc,2) using errcode = 'P0001';
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base'='frete') and round(v_soma_frete,2) <> 100 then
    raise exception 'A soma das etapas de frete (%) precisa fechar 100%%.', round(v_soma_frete,2) using errcode = 'P0001';
  end if;

  -- [tamanho-em v1] "Tamanho em" (P-85 A): só quando a chave vem no _dados (a tela manda só se mudou). Com card, o
  -- gatilho do produto (fn_produto_tamanho_tipo_handover) leva o valor ao modelo espelho e limpa o do produto.
  if _dados ? 'tamanho_tipo' then
    v_tt := nullif(_dados->>'tamanho_tipo', '');
    if v_tt is null or v_tt not in ('letra', 'numero') then
      raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
    end if;
  end if;

  -- [i3 v1] Release I3: Categoria do tecido (grupo nao Acessorios) / Material do aviamento (Acessorios) do produto - so
  -- quando a chave vem no _dados (padrao tamanho_tipo; a tela manda sempre as 2); vazio = limpa. Fora da trava de
  -- identidade com OC e da trava da Integracao (campo informativo, P-219 A). Id de outra loja = recusa (o gatilho
  -- trg_pi_cat_material_tenant confere de novo).
  if _dados ? 'categoria_tecido_id' then
    v_cat_tecido := nullif(_dados->>'categoria_tecido_id', '')::uuid;
    if v_cat_tecido is not null and not exists (select 1 from public.categorias_tecido ct
                                                 where ct.id = v_cat_tecido and ct.tenant_id = v_tenant) then
      raise exception 'Categoria do tecido não encontrada nesta loja.' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'material_aviamento_id' then
    v_mat_aviamento := nullif(_dados->>'material_aviamento_id', '')::uuid;
    if v_mat_aviamento is not null and not exists (select 1 from public.materiais_aviamento ma
                                                    where ma.id = v_mat_aviamento and ma.tenant_id = v_tenant) then
      raise exception 'Material do aviamento não encontrado nesta loja.' using errcode = 'P0001';
    end if;
  end if;

  -- [pa-linha v1] Paridade com o Plan. Tecido: a LINHA e do MODELO (nao do produto) — chave `linha_id` em _dados e REFLEXIVA (so
  -- grava modelos.linha_id do card espelho, mais abaixo; produto sem card ignora). So quando a chave vem (padrao tamanho_tipo);
  -- vazio = limpa. Linha de outra loja (ou inexistente) = recusa. `status` (so vale p/ produto SEM card; com card manda o kanban):
  -- pendente | reprovado; vazio = limpa; outro valor = recusa. Mensagens so ASCII.
  if _dados ? 'linha_id' then
    v_linha := nullif(_dados->>'linha_id', '')::uuid;
    if v_linha is not null and not exists (select 1 from public.linhas l
                                            where l.id = v_linha and l.tenant_id = v_tenant) then
      raise exception 'Linha de outra loja' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'status' then
    v_status := nullif(_dados->>'status', '');
    if v_status is not null and v_status not in ('pendente', 'reprovado') then
      raise exception 'status invalido: use pendente ou reprovado' using errcode = 'P0001';
    end if;
  end if;

  -- [fechamento Task 8 / Task 9] preco do canal FECHADO trava a escrita de usuario ANTES de gravar (o UPDATE principal abaixo ja
  -- escreve markup/fixo). So para produto EXISTENTE com card (_id + modelo_id); novo produto nao tem fechamento. "Canal tocado" = o
  -- resultado (fixo+markup) que o Salvar vai gravar naquele canal difere do atual (mesma regra J2 do UPDATE de preco; cobre mudar
  -- fixo, mudar markup, zerar->NULL e limpar o fixo ao gravar markup). Recompute de sistema (receber OC) chama _imp_recomputar DIRETO
  -- (liga a GUC) e nao passa por aqui. v_modelo = produtos_importados.modelo_id.
  --
  -- [fechamento Task 8 FIX-ROUND 3] 2 reforcos NOVOS, SO para produto EXISTENTE com card (_id + modelo_id), ANTES de qualquer
  -- mutacao:
  --  (R1) estende o gate de PRECO fechado para cobrir mudanca de CUSTO de compra (valor_unitario_m1, cotacao_ref, cotacao_final,
  --       peso_kg, transporte_m2, desconto_pct e as etapas) — o custo recalcula o preco fechado por baixo via _imp_recomputar_precos_modelo
  --       (L681). Se QUALQUER custo muda vs o atual, mexe no preco derivado dos DOIS canais -> _preco_comprado_fechado_barra(v_mdl,true,true).
  --       "Muda" = a chave de custo veio em _dados E o valor que o UPDATE principal vai gravar (mesmo coalesce de L561-566) e DISTINCT
  --       FROM o atual; OU as etapas (_etapas) diferem do conjunto atual (ordem/base/percentual/cotacao). Mantem o gate markup/fixo (J2).
  --       [FIX-ROUND 4] fecha 2 buracos de gate-vs-acao achados pela revisao de seguranca: (a) #1 HIGH parser-differential — o DELETE
  --       usa coalesce(_etapas,'[]'), entao _etapas NULL/nao-array APAGA as etapas (custo) e o gate tem de comparar normalizando de
  --       coalesce(_etapas,'[]') SEMPRE (nao so quando array); idem _variantes (peso/qtd entram no custo); (b) #2 MEDIUM — soma ao
  --       v_muda_custo as demais entradas de custo que o UPDATE principal grava: moeda_compra, moeda_intermediaria, qtd_total, grade_proporcao.
  --  (R2) barra a edicao quando o CUSTO do modelo espelho esta fechado (a grade/insumo e o custo de compra entram na composicao do
  --       custo) — _custo_fechado_barra(v_mdl,true), MESMA regra do interno e da revenda (espelha L300 do _salvar_grade_revenda_core).
  --       permite_sistema=true: o aplicador de custo (GUC app.custo_sistema='on') passa; so a escrita de USUARIO barra.
  if _id is not null then
    declare
      v_mdl uuid;
      v_af numeric; v_am numeric; v_vf numeric; v_vm numeric;
      v_af0 numeric; v_am0 numeric; v_vf0 numeric; v_vm0 numeric;
      -- [FIX-ROUND 3] CUSTO de compra: valor que o UPDATE principal vai gravar (coalesce da chave vs atual) e o atual, p/ detectar mudanca.
      v_vu_novo numeric; v_cr_novo numeric; v_cf_novo numeric; v_pk_novo numeric; v_tm_novo numeric; v_dp_novo numeric;
      v_vu_at numeric; v_cr_at numeric; v_cf_at numeric; v_pk_at numeric; v_tm_at numeric; v_dp_at numeric;
      v_muda_custo boolean := false;
      v_etapas_atuais jsonb;
      v_etapas_novas jsonb;
      -- [FIX-ROUND 4] outras entradas de custo que o UPDATE principal grava e que entram no preco derivado (achado #2 da revisao):
      -- moeda_compra/intermediaria, qtd_total, grade_proporcao — "gravado vs atual" (mesmo coalesce/CASE do UPDATE principal).
      v_mc_novo text; v_mc_at text; v_mi_novo text; v_mi_at text;
      v_qt_novo int; v_qt_at int; v_gp_novo jsonb; v_gp_at jsonb;
      v_var_atuais jsonb; v_var_novas jsonb;
    begin
      select x.modelo_id,
        case when _dados ? 'preco_atacado_fixo' then nullif(_dados->>'preco_atacado_fixo','')::numeric
             when nullif(_dados->>'markup_atacado','') is not null then null
             else x.preco_atacado_fixo end,
        case when _dados ? 'preco_atacado_fixo' and nullif(_dados->>'preco_atacado_fixo','') is not null then null
             when _dados ? 'preco_atacado_fixo' then coalesce(nullif(_dados->>'markup_atacado','')::numeric, x.markup_atacado)
             when nullif(_dados->>'markup_atacado','') is not null then nullif(_dados->>'markup_atacado','')::numeric
             else x.markup_atacado end,
        case when _dados ? 'preco_varejo_fixo' then nullif(_dados->>'preco_varejo_fixo','')::numeric
             when nullif(_dados->>'markup_varejo','') is not null then null
             else x.preco_varejo_fixo end,
        case when _dados ? 'preco_varejo_fixo' and nullif(_dados->>'preco_varejo_fixo','') is not null then null
             when _dados ? 'preco_varejo_fixo' then coalesce(nullif(_dados->>'markup_varejo','')::numeric, x.markup_varejo)
             when nullif(_dados->>'markup_varejo','') is not null then nullif(_dados->>'markup_varejo','')::numeric
             else x.markup_varejo end,
        x.preco_atacado_fixo, x.markup_atacado, x.preco_varejo_fixo, x.markup_varejo,
        -- [FIX-ROUND 3] CUSTO: o MESMO coalesce((_dados->>'x')::numeric, x) do UPDATE principal (L561-566), e o valor atual.
        coalesce((_dados->>'valor_unitario_m1')::numeric, x.valor_unitario_m1),
        coalesce((_dados->>'cotacao_ref')::numeric,       x.cotacao_ref),
        coalesce((_dados->>'cotacao_final')::numeric,     x.cotacao_final),
        coalesce((_dados->>'peso_kg')::numeric,           x.peso_kg),
        coalesce((_dados->>'transporte_m2')::numeric,     x.transporte_m2),
        coalesce((_dados->>'desconto_pct')::numeric,      x.desconto_pct),
        x.valor_unitario_m1, x.cotacao_ref, x.cotacao_final, x.peso_kg, x.transporte_m2, x.desconto_pct,
        -- [FIX-ROUND 4] moeda/qtd/grade: o MESMO coalesce/CASE do UPDATE principal (moeda_compra com coalesce+nullif; moeda_intermediaria
        -- grava incondicional = nullif; qtd_total coalesce; grade_proporcao coalesce), e o valor atual.
        coalesce(nullif(_dados->>'moeda_compra',''), x.moeda_compra),  nullif(_dados->>'moeda_intermediaria',''),
        coalesce((_dados->>'qtd_total')::int, x.qtd_total),            coalesce(_dados->'grade_proporcao', x.grade_proporcao),
        x.moeda_compra, x.moeda_intermediaria, x.qtd_total, x.grade_proporcao
      into v_mdl, v_af, v_am, v_vf, v_vm, v_af0, v_am0, v_vf0, v_vm0,
           v_vu_novo, v_cr_novo, v_cf_novo, v_pk_novo, v_tm_novo, v_dp_novo,
           v_vu_at, v_cr_at, v_cf_at, v_pk_at, v_tm_at, v_dp_at,
           v_mc_novo, v_mi_novo, v_qt_novo, v_gp_novo,
           v_mc_at, v_mi_at, v_qt_at, v_gp_at
      from public.produtos_importados x where x.id = _id and x.tenant_id = v_tenant;
      if v_mdl is not null then
        -- [FIX-ROUND 3 / R2] CUSTO fechado trava a edicao do comprado ANTES de mutar (espelha L300 do _salvar_grade_revenda_core).
        perform public._custo_fechado_barra(v_mdl, true);

        -- [FIX-ROUND 3 / R1] mudou ALGUM custo de compra? (chave veio E valor gravado difere do atual). As chaves que o UPDATE
        -- principal grava por coalesce so trocam o valor quando vieram NAO-nulas; comparar "gravado vs atual" cobre exatamente isso.
        v_muda_custo := (v_vu_novo is distinct from v_vu_at)
                     or (v_cr_novo is distinct from v_cr_at)
                     or (v_cf_novo is distinct from v_cf_at)
                     or (v_pk_novo is distinct from v_pk_at)
                     or (v_tm_novo is distinct from v_tm_at)
                     or (v_dp_novo is distinct from v_dp_at)
                     -- [FIX-ROUND 4 / achado #2] moeda/qtd/grade: "gravado vs atual" (espelho do UPDATE principal).
                     or (v_mc_novo is distinct from v_mc_at)
                     or (v_mi_novo is distinct from v_mi_at)
                     or (v_qt_novo is distinct from v_qt_at)
                     or (v_gp_novo is distinct from v_gp_at);
        -- etapas de importacao tambem sao CUSTO (percentuais/cotacoes). O DELETE+reinsert abaixo usa coalesce(_etapas,'[]') —
        -- entao _etapas NULL/nao-array APAGA as etapas (achado #1 HIGH, parser-differential). Normalizo SEMPRE de coalesce(_etapas,'[]')
        -- (igual ao DELETE) e comparo com o atual: se difere, mudou o custo. jsonb_typeof(nao-array) -> nao itera -> conjunto vazio,
        -- e apagar etapas existentes conta como mudanca.
        if not v_muda_custo then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce(e.ordem,0),
                   'base', coalesce(nullif(e.base,''),'mercadoria'),
                   'percentual', coalesce(e.percentual,0),
                   'cotacao', coalesce(e.cotacao,0)) order by coalesce(e.ordem,0), e.base), '[]'::jsonb)
            into v_etapas_atuais
            from public.produto_importado_etapas e where e.produto_importado_id = _id;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce((e->>'ordem')::int,0),
                   'base', coalesce(nullif(e->>'base',''),'mercadoria'),
                   'percentual', coalesce((e->>'percentual')::numeric,0),
                   'cotacao', coalesce((e->>'cotacao')::numeric,0)) order by coalesce((e->>'ordem')::int,0), coalesce(nullif(e->>'base',''),'mercadoria')), '[]'::jsonb)
            into v_etapas_novas
            from jsonb_array_elements(case when jsonb_typeof(_etapas) = 'array' then _etapas else '[]'::jsonb end) e;
          if v_etapas_novas is distinct from v_etapas_atuais then
            v_muda_custo := true;
          end if;
        end if;
        -- [FIX-ROUND 4 / achado #2] VARIANTES (peso/qtd entram no custo). Mesmo tratamento das etapas: normalizo de coalesce(_variantes,'[]')
        -- (igual ao DELETE+reinsert de produto_importado_variantes) por ordem->(peso,qtd) e comparo com o atual; _variantes NULL/nao-array
        -- que apague variantes existentes conta como mudanca.
        if not v_muda_custo then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce(piv.ordem,0),
                   'peso', coalesce(piv.peso,0),
                   'qtd', coalesce(piv.qtd,0)) order by coalesce(piv.ordem,0)), '[]'::jsonb)
            into v_var_atuais
            from public.produto_importado_variantes piv where piv.produto_importado_id = _id;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce((e->>'ordem')::int,0),
                   'peso', coalesce((e->>'peso')::numeric,0),
                   'qtd', coalesce((e->>'qtd')::int,0)) order by coalesce((e->>'ordem')::int,0)), '[]'::jsonb)
            into v_var_novas
            from jsonb_array_elements(case when jsonb_typeof(_variantes) = 'array' then _variantes else '[]'::jsonb end) e;
          if v_var_novas is distinct from v_var_atuais then
            v_muda_custo := true;
          end if;
        end if;

        -- gate de PRECO fechado: mudar o custo mexe no preco derivado dos DOIS canais; mais a regra J2 markup/fixo de sempre.
        perform public._preco_comprado_fechado_barra(
          v_mdl,
          v_muda_custo or ((v_vf, v_vm) is distinct from (v_vf0, v_vm0)),
          v_muda_custo or ((v_af, v_am) is distinct from (v_af0, v_am0)));
      end if;
    end;
  end if;

  if _id is null then
    if v_grupo_id is null or v_categoria_id is null then
      raise exception 'Informe grupo e categoria do produto.' using errcode = 'P0001';
    end if;
    if v_nome is null then
      raise exception 'Informe o nome do produto.' using errcode = 'P0001';
    end if;
    insert into public.produtos_importados (
      tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
      colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor,
      composicao, grade_proporcao, qtd_total, foto_url, data_pedido, data_prevista, data_entrega,
      moeda_compra, moeda_intermediaria, valor_unitario_m1, cotacao_ref, peso_kg, transporte_m2,
      desconto_pct, cotacao_final, markup_atacado, markup_varejo, tamanho_tipo, categoria_tecido_id, material_aviamento_id,  -- [i3 v1]
      status,  -- [pa-linha v1]
      linha_id  -- [pa-linha-prod v1]
    ) values (
      -- ref: se o usuário digitou uma REF manual, ela é gravada e o trigger fn_produto_importado_ref
      -- NÃO a sobrescreve (ele só gera quando new.ref é vazio). Senão null → trigger gera a automática.
      v_tenant, v_nome, nullif(_dados->>'ref',''), v_grupo_id, v_categoria_id,
      nullif(_dados->>'subcategoria1_id','')::uuid, nullif(_dados->>'subcategoria2_id','')::uuid,
      nullif(_dados->>'colecao_id','')::uuid, nullif(_dados->>'subcolecao',''), nullif(_dados->>'semana',''),
      nullif(_dados->>'empresa_id','')::uuid, nullif(_dados->>'representante_id','')::uuid, nullif(_dados->>'ref_fornecedor',''),
      nullif(_dados->>'composicao',''), coalesce(_dados->'grade_proporcao','{}'::jsonb), coalesce((_dados->>'qtd_total')::int,0),
      nullif(_dados->>'foto_url',''), nullif(_dados->>'data_pedido','')::date, nullif(_dados->>'data_prevista','')::date, nullif(_dados->>'data_entrega','')::date,
      coalesce(nullif(_dados->>'moeda_compra',''),'RMB'), nullif(_dados->>'moeda_intermediaria',''),
      coalesce((_dados->>'valor_unitario_m1')::numeric,0), coalesce((_dados->>'cotacao_ref')::numeric,0),
      coalesce((_dados->>'peso_kg')::numeric,0), coalesce((_dados->>'transporte_m2')::numeric,0),
      coalesce((_dados->>'desconto_pct')::numeric,0), coalesce((_dados->>'cotacao_final')::numeric,0),
      nullif(_dados->>'markup_atacado','')::numeric, nullif(_dados->>'markup_varejo','')::numeric,
      v_tt,  -- [tamanho-em v1]
      v_cat_tecido, v_mat_aviamento,  -- [i3 v1]
      v_status,  -- [pa-linha v1]
      v_linha  -- [pa-linha-prod v1] linha_id do produto (chave ausente = v_linha nulo = sem linha)
    ) returning id into v_id;
  else
    update public.produtos_importados set
      nome = coalesce(v_nome, nome),
      -- ref: grava a manual digitada; se vier vazia, mantém a atual (não zera a REF existente).
      ref = coalesce(nullif(_dados->>'ref',''), ref),
      grupo_id = coalesce(v_grupo_id, grupo_id),
      categoria_id = coalesce(v_categoria_id, categoria_id),
      subcategoria1_id = nullif(_dados->>'subcategoria1_id','')::uuid,
      subcategoria2_id = nullif(_dados->>'subcategoria2_id','')::uuid,
      subcolecao = nullif(_dados->>'subcolecao',''),
      semana = nullif(_dados->>'semana',''),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      ref_fornecedor = nullif(_dados->>'ref_fornecedor',''),
      composicao = nullif(_dados->>'composicao',''),
      grade_proporcao = coalesce(_dados->'grade_proporcao', grade_proporcao),
      qtd_total = coalesce((_dados->>'qtd_total')::int, qtd_total),
      foto_url = nullif(_dados->>'foto_url',''),
      data_pedido = nullif(_dados->>'data_pedido','')::date,
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      data_entrega = nullif(_dados->>'data_entrega','')::date,
      moeda_compra = coalesce(nullif(_dados->>'moeda_compra',''), moeda_compra),
      moeda_intermediaria = nullif(_dados->>'moeda_intermediaria',''),
      valor_unitario_m1 = coalesce((_dados->>'valor_unitario_m1')::numeric, valor_unitario_m1),
      cotacao_ref = coalesce((_dados->>'cotacao_ref')::numeric, cotacao_ref),
      peso_kg = coalesce((_dados->>'peso_kg')::numeric, peso_kg),
      transporte_m2 = coalesce((_dados->>'transporte_m2')::numeric, transporte_m2),
      desconto_pct = coalesce((_dados->>'desconto_pct')::numeric, desconto_pct),
      cotacao_final = coalesce((_dados->>'cotacao_final')::numeric, cotacao_final),
      markup_atacado = nullif(_dados->>'markup_atacado','')::numeric,
      markup_varejo = nullif(_dados->>'markup_varejo','')::numeric,
      tamanho_tipo = case when _dados ? 'tamanho_tipo' then v_tt else tamanho_tipo end,  -- [tamanho-em v1]
      categoria_tecido_id = case when _dados ? 'categoria_tecido_id' then v_cat_tecido else categoria_tecido_id end,  -- [i3 v1]
      material_aviamento_id = case when _dados ? 'material_aviamento_id' then v_mat_aviamento else material_aviamento_id end,  -- [i3 v1]
      status = case when _dados ? 'status' then v_status else status end,  -- [pa-linha v1]
      -- [pa-linha-prod v1] a Linha agora e tambem do PRODUTO (com ou sem card); chave ausente MANTEM (padrao `_dados ? 'chave'`).
      -- O UPDATE do card (abaixo) so roda DEPOIS deste: o gatilho de espelho modelo->produto ja encontra o valor igual e nao regrava.
      linha_id = case when _dados ? 'linha_id' then v_linha else linha_id end,
      updated_at = now()
    where id = _id and tenant_id = v_tenant
    returning id into v_id;
    if v_id is null then raise exception 'Produto não encontrado'; end if;
  end if;

  -- [leves L8, P-207 A + Q2] etapa de MERCADORIA (base vazia = mercadoria) com % > 0 e cotacao <= 0 nao converte (o landed
  -- a ignora e a parcela da OC sai 0 e e pulada): recusa - mas SO quando a compra tem valor (valor_unitario_m1 > 0, o valor
  -- JA gravado nesta transacao). Produto recem-criado/sem valor salva os outros campos sem a cotacao de referencia. Mesma
  -- regra na tela (erroCotacaoEtapas, src/lib/importado-etapas.ts) e na OC (_salvar_oc_importado_core). Frete com cotacao
  -- 0 segue valendo (= identidade, "deixe 1 se o frete ja esta em R$").
  select pi.modelo_id, coalesce(pi.valor_unitario_m1, 0) into v_modelo_id, v_vu_m1
    from public.produtos_importados pi where pi.id = v_id and pi.tenant_id = v_tenant;
  if v_vu_m1 > 0 and exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e
             where coalesce(nullif(e->>'base',''),'mercadoria') = 'mercadoria'
               and coalesce(nullif(e->>'percentual','')::numeric, 0) > 0
               and coalesce(nullif(e->>'cotacao','')::numeric, 0) <= 0) then
    raise exception 'Informe a cotacao da etapa de mercadoria (percentual maior que zero e cotacao zerada).' using errcode = 'P0001';
  end if;

  -- [pa-linha v1] Linha REFLEXIVA: so quando a chave vem em _dados e o produto tem card (v_modelo_id, lido acima); `IS DISTINCT FROM` =
  -- save sem mudanca de linha nao toca o card (o rev dele nao sobe, a trava da Integracao nao e acionada). A linha ja foi validada acima.
  if v_modelo_id is not null and _dados ? 'linha_id' then
    update public.modelos set linha_id = v_linha
     where id = v_modelo_id and tenant_id = v_tenant and linha_id is distinct from v_linha;
  end if;

  -- [integracao v1] D14/R1: o preço do Importado grava no SALVAR da tela, NESTA transação (a do _rev_base do wrapper).
  -- Preço FIXO no _dados = preço exato do canal e ZERA o markup dele; sem fixo, markup não-nulo LIMPA o fixo ("última
  -- edição manda", como a revenda — fix 2efa2ba); sem nenhum dos dois, o fixo fica (outros gravadores não mandam as chaves).
  -- ruling do controlador, G-migration fix 3 #J2 (P-91 A): a chave preco_atacado_fixo/preco_varejo_fixo PRESENTE com
  -- vazio/NULL (com o markup do canal TAMBÉM vazio/ausente) agora LIMPA o fixo — espelha exatamente o comportamento
  -- do Produto Acabado (o front chama salvar_precos_fixo_produto_acabado com _tocar_varejo=true incondicionalmente a
  -- cada blur que muda o valor exibido, inclusive apagar para vazio: novo=null !== atual dispara _tocar_varejo=true,
  -- _preco_varejo_fixo=null, que grava preco_varejo_fixo=NULL sem olhar o markup — ver ProdutoCard.tsx/
  -- useRevendaPlanejamento.ts). Antes, a chave presente-e-vazia caía no MESMO ramo de "chave ausente" (mantinha o
  -- valor atual, "else x.preco_varejo_fixo") quando o markup também estava vazio — "apagar o Valor" no Importado
  -- não apagava o fixo (D14 do parecer, nuance aceita como bug pelo dono na P-91). Regra final (3 casos, na MESMA
  -- ORDEM de prioridade do código original — fixo primeiro): (1) chave do fixo PRESENTE com número → grava o fixo
  -- exato e zera o markup do canal (prioridade sobre um markup que porventura venha junto no mesmo payload — R1,
  -- "o SALVAR grava o fixo exato e zera o markup"); (2) senão, chave do fixo PRESENTE mas vazia/NULL → NOVO (J2):
  -- limpa o fixo (NULL); o markup do canal só é setado se a chave dele TAMBÉM vier presente com número, senão fica
  -- como estava; (3) chave do fixo AUSENTE e markup do canal PRESENTE e não-vazio → limpa o fixo (NULL) e grava o
  -- markup — "última edição manda" original, preservado byte a byte (era o ÚNICO jeito de limpar o fixo antes do
  -- J2); (4) nenhuma das duas chaves presentes/preenchidas → nada muda (outros gravadores não mandam as chaves).
  if coalesce(nullif(_dados->>'preco_atacado_fixo','')::numeric, 1) <= 0
     or coalesce(nullif(_dados->>'preco_varejo_fixo','')::numeric, 1) <= 0 then
    raise exception 'O preço precisa ser maior que zero.' using errcode = 'P0001';
  end if;
  update public.produtos_importados p
     set preco_atacado_fixo = n.af, markup_atacado = n.am, preco_varejo_fixo = n.vf, markup_varejo = n.vm
    from (select
            case when _dados ? 'preco_atacado_fixo' then nullif(_dados->>'preco_atacado_fixo','')::numeric
                 when nullif(_dados->>'markup_atacado','') is not null then null
                 else x.preco_atacado_fixo end as af,
            case when _dados ? 'preco_atacado_fixo' and nullif(_dados->>'preco_atacado_fixo','') is not null then null
                 when _dados ? 'preco_atacado_fixo' then coalesce(nullif(_dados->>'markup_atacado','')::numeric, x.markup_atacado)
                 when nullif(_dados->>'markup_atacado','') is not null then nullif(_dados->>'markup_atacado','')::numeric
                 else x.markup_atacado end as am,
            case when _dados ? 'preco_varejo_fixo' then nullif(_dados->>'preco_varejo_fixo','')::numeric
                 when nullif(_dados->>'markup_varejo','') is not null then null
                 else x.preco_varejo_fixo end as vf,
            case when _dados ? 'preco_varejo_fixo' and nullif(_dados->>'preco_varejo_fixo','') is not null then null
                 when _dados ? 'preco_varejo_fixo' then coalesce(nullif(_dados->>'markup_varejo','')::numeric, x.markup_varejo)
                 when nullif(_dados->>'markup_varejo','') is not null then nullif(_dados->>'markup_varejo','')::numeric
                 else x.markup_varejo end as vm
            from public.produtos_importados x where x.id = v_id) n
   where p.id = v_id
     and (p.preco_atacado_fixo, p.markup_atacado, p.preco_varejo_fixo, p.markup_varejo) is distinct from (n.af, n.am, n.vf, n.vm);

  -- [leves L8, sku #22] ordens das variantes ANTES deste save (a grade cor x tamanho do card espelho mora em
  -- modelo_grades com variante_numero = ordem).
  select coalesce(array_agg(piv.ordem), '{}'::int[]) into v_ordens_antes
    from public.produto_importado_variantes piv where piv.produto_importado_id = v_id;

  -- Variantes: estado completo (apaga e reinsere pela ordem recebida).
  delete from public.produto_importado_variantes where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) loop
    insert into public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd)
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int, 0),
      nullif(rec->>'cor_id','')::uuid, nullif(rec->>'cor_apelido_id','')::uuid,
      coalesce((rec->>'peso')::numeric,0), coalesce((rec->>'qtd')::int,0));
  end loop;

  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho (mesma regra da revenda,
  -- _salvar_produto_acabado_core): so as ordens que existiam antes e nao vieram agora; card da MESMA loja. Produto travado
  -- pela Integracao ja recusa mudar variantes (trg_zz_integracao_trava_var).
  if v_modelo_id is not null and cardinality(v_ordens_antes) > 0
     and exists (select 1 from public.modelos m where m.id = v_modelo_id and m.tenant_id = v_tenant) then
    delete from public.modelo_grades g
     where g.modelo_id = v_modelo_id
       and g.variante_numero = any (v_ordens_antes)
       and not exists (select 1 from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) e
                        where coalesce((e->>'ordem')::int, 0) = g.variante_numero);
  end if;

  -- Etapas: estado completo.
  delete from public.produto_importado_etapas where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) loop
    insert into public.produto_importado_etapas (tenant_id, produto_importado_id, ordem, rotulo, base, percentual, data_vencimento, cotacao)
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int,0), nullif(rec->>'rotulo',''),
      coalesce(nullif(rec->>'base',''),'mercadoria'), coalesce((rec->>'percentual')::numeric,0),
      nullif(rec->>'data_vencimento','')::date, coalesce((rec->>'cotacao')::numeric,0));
  end loop;

  perform public._imp_recomputar_precos_modelo(v_id);
  return v_id;
end $function$;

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
     OR md5(pg_get_functiondef('public._salvar_grade_revenda_core(uuid,jsonb,integer)'::regprocedure)) = '84c39b68856276e4045e8ba8fce70556'
     OR md5(pg_get_functiondef('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'::regprocedure)) = 'ba8ba0f0476c351bfa9d430ec12dc8af' THEN
    RAISE EXCEPTION 'fechamento Task 8: alguma funcao redefinida ficou com o md5 de antes (CREATE OR REPLACE nao aplicou)' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
