-- Frente "Distribuir por loja — Produto Acabado (revenda) + Importado" — T1 (banco). Dá ao COMPRADO a MESMA
-- distribuicao por loja do interno (Plan. Tecido). Spec docs/superpowers/specs/2026-12-07-distribuir-por-loja-pa-pi-design.md;
-- plano linear-crunching-eclipse.md (T1). GERADA por .superpowers/sdd/2026-12-07-distribuir-por-loja-pa-pi/mig/gerar-dist.mjs
-- a partir do texto VIVO de PRODUCAO (pg_get_functiondef, md5 6ee83966 / 4cd3774d, ja com fechamento de custo + tecav) + SO o delta [dist-pa-pi v1]
-- (REGERADA 08/dez: a versao anterior partia de texto antigo 53a0745f/ba8ba0f0 e sobrescreveria fechamento/tecav). NUNCA editar os corpos à mão (gerar.mjs).
-- Molde: 20261006100000_distribuicao_por_produto.sql (plan_tecido_variantes.distribuicao jsonb + CHECK objeto).
-- O que muda:
--   • produto_acabado_variantes + distribuicao jsonb NOT NULL DEFAULT '{}' + CHECK produto_acabado_variantes_distribuicao_objeto
--     (jsonb_typeof(distribuicao) = 'object'). Idem produto_importado_variantes.
--   • _salvar_produto_acabado_core / _salvar_produto_importado_core passam a GRAVAR a distribuicao por variante. O salvar de
--     variantes é DELETE+REINSERT; como a distribuicao vive POR VARIANTE (dentro do array _variantes), o padrao reflexivo
--     "_dados ? chave" nao serve direto. Preservacao (molde do interno "payload sem a chave PRESERVA"): ANTES do delete,
--     v_dist_antes = jsonb_object_agg(ordem::text, distribuicao); no reinsert, chave 'distribuicao' PRESENTE no item = valor do
--     item, AUSENTE = v_dist_antes->(ordem) (o que a variante JA tinha); default '{}'::jsonb. Site/PA-PI que nao mexem na
--     distribuicao NAO zeram. Acessorio = grade ["UN"] -> a distribuicao guarda so a chave UN em grades (o dialog nao espalha).
--   • Validacao: confia no CHECK de objeto (forma), como o interno (o front valida a forma; o banco NAO valida loja_id).
--   • As WRAPPERS (salvar_produto_acabado 2/4 args; salvar_produto_importado 4/5 args) NAO mudam — so delegam ao _core,
--     passando _variantes verbatim (a distribuicao viaja dentro do array).
-- EXECUTE dos _core PRESERVADO (inv. 9): CREATE OR REPLACE mantem a ACL; os 2 _core seguem sem EXECUTE p/ PUBLIC/anon/authenticated.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._salvar_produto_acabado_core(uuid,jsonb,jsonb)
--     ANTES  6ee839664aa50b7a4cf3abb987275d80
--     DEPOIS dfe00a468a421b75e84a3c7f092fff24
--   public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)
--     ANTES  4cd3774dc7b6e60c2435f209485fa923
--     DEPOIS cdab275333f699b98b7a1380ce780a6e
-- ====================================================================================
-- Travas: ADD COLUMN NOT NULL DEFAULT '{}' + ADD CONSTRAINT CHECK em cada tabela de variantes (AccessExclusive por um
-- instante; DEFAULT constante nao reescreve a tabela no PG; lock_timeout 500 ms, horario calmo); o resto e CREATE OR REPLACE.
-- Sem DROP, sem gatilho, sem policy. Idempotente (ADD COLUMN IF NOT EXISTS; CHECK por guarda; md5 aceita antes OU depois).
-- Volta: supabase/rollback/20261223100000_dist_pa_pi_down.sql. Banco ANTES do site (site novo + banco velho = RPC nao aceita o campo; site velho + banco novo = coluna ignorada = ok).
-- Aplicar fora de transação: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '500ms';
SET LOCAL transaction_timeout = '10s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regclass('public.produto_acabado_variantes') IS NULL OR to_regclass('public.produto_importado_variantes') IS NULL THEN
    RAISE EXCEPTION 'dist_pa_pi: tabelas de variantes do comprado ausentes' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)', '6ee839664aa50b7a4cf3abb987275d80', 'dfe00a468a421b75e84a3c7f092fff24'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', '4cd3774dc7b6e60c2435f209485fa923', 'cdab275333f699b98b7a1380ce780a6e')
    ) AS x(f, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS NULL OR v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'dist_pa_pi: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.f, coalesce(v, 'ausente')
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

ALTER TABLE public.produto_acabado_variantes
  ADD COLUMN IF NOT EXISTS distribuicao jsonb NOT NULL DEFAULT '{}'::jsonb;
DO $ck$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.produto_acabado_variantes'::regclass
                   AND conname = 'produto_acabado_variantes_distribuicao_objeto') THEN
    ALTER TABLE public.produto_acabado_variantes ADD CONSTRAINT produto_acabado_variantes_distribuicao_objeto
      CHECK (jsonb_typeof(distribuicao) = 'object');
  END IF;
END $ck$;
COMMENT ON COLUMN public.produto_acabado_variantes.distribuicao IS 'Distribuir por loja (PA/PI, molde plan_tecido_variantes.distribuicao): {loja_id: {base, grades {tamanho: q}, manuais [tamanho], ocultas?}}. Gravada/lida pelas RPCs salvar_produto_*; chave ausente no payload da variante = mantem.';

ALTER TABLE public.produto_importado_variantes
  ADD COLUMN IF NOT EXISTS distribuicao jsonb NOT NULL DEFAULT '{}'::jsonb;
DO $ck$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.produto_importado_variantes'::regclass
                   AND conname = 'produto_importado_variantes_distribuicao_objeto') THEN
    ALTER TABLE public.produto_importado_variantes ADD CONSTRAINT produto_importado_variantes_distribuicao_objeto
      CHECK (jsonb_typeof(distribuicao) = 'object');
  END IF;
END $ck$;
COMMENT ON COLUMN public.produto_importado_variantes.distribuicao IS 'Distribuir por loja (PA/PI, molde plan_tecido_variantes.distribuicao): {loja_id: {base, grades {tamanho: q}, manuais [tamanho], ocultas?}}. Gravada/lida pelas RPCs salvar_produto_*; chave ausente no payload da variante = mantem.';

CREATE OR REPLACE FUNCTION public._salvar_produto_acabado_core(_id uuid, _dados jsonb, _variantes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_id uuid;
  v_modelo_id uuid;
  v_grupo_id uuid;
  v_categoria_id uuid;
  v_sub1_id uuid;
  v_sub2_id uuid;
  v_nome text;
  v_qtd_total int;
  v_valor_unitario numeric;
  v_desconto_pct numeric;
  v_markup_atacado numeric;
  v_markup_varejo numeric;
  v_insumos numeric := 0;
  v_redistribuir boolean;
  v_soma_var int := 0;
  v_pesos jsonb := '{}'::jsonb;
  v_split jsonb := '{}'::jsonb;
  v_variantes_final jsonb := '[]'::jsonb;
  v_nome_final text;
  v_categoria_final uuid;
  v_sub1_final uuid;
  v_sub2_final uuid;
  v_nome_atual text;
  v_grupo_atual uuid;
  v_categoria_atual uuid;
  v_sub1_atual uuid;
  v_sub2_atual uuid;
  v_tem_oc boolean;
  v_tt text;  -- [tamanho-em v1]
  v_ordens_antes int[] := '{}'::int[];  -- [leves L8, sku #22]
  v_cat_tecido uuid;     -- [i3 v1]
  v_mat_aviamento uuid;  -- [i3 v1]
  v_linha uuid;          -- [pa-linha v1]
  v_status text;         -- [pa-linha v1]
  v_valor_unitario_atual numeric;  -- [fechamento 11.9]
  v_desconto_pct_atual numeric;    -- [fechamento 11.9]
  v_dist_antes jsonb;    -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  v_nome := nullif(_dados->>'nome', '');
  v_grupo_id := nullif(_dados->>'grupo_id', '')::uuid;
  v_categoria_id := nullif(_dados->>'categoria_id', '')::uuid;
  v_sub1_id := nullif(_dados->>'subcategoria1_id', '')::uuid;
  v_sub2_id := nullif(_dados->>'subcategoria2_id', '')::uuid;

  if _id is null then
    if v_grupo_id is null or v_categoria_id is null then
      raise exception 'Informe grupo e categoria do produto.' using errcode = 'P0001';
    end if;
    if v_nome is null then
      raise exception 'Informe o nome do produto.' using errcode = 'P0001';
    end if;
    v_modelo_id := null;
  else
    select modelo_id, nome, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id, valor_unitario, desconto_pct  -- [fechamento 11.9]
      into v_modelo_id, v_nome_atual, v_grupo_atual, v_categoria_atual, v_sub1_atual, v_sub2_atual, v_valor_unitario_atual, v_desconto_pct_atual
      from public.produtos_acabados
      where id = _id and tenant_id = v_tenant
      for update;  -- [pa-sync v1] trava a linha: o "antes" comparado abaixo e o UPDATE veem o MESMO estado
    if not found then
      raise exception 'Produto não encontrado';
    end if;

    v_tem_oc := exists (select 1 from public.ocs_p_acabado_itens where produto_acabado_id = _id);  -- [r13] produto agora e item
    if v_tem_oc and (
      coalesce(v_nome, v_nome_atual) is distinct from v_nome_atual
      or v_grupo_id is distinct from v_grupo_atual
      or v_categoria_id is distinct from v_categoria_atual
      or v_sub1_id is distinct from v_sub1_atual
      or v_sub2_id is distinct from v_sub2_atual
    ) then
      raise exception 'Produto com pedido vinculado — desvincule a OC para alterar a identidade.'
        using errcode = 'P0001';
    end if;
  end if;

  v_qtd_total := coalesce(nullif(_dados->>'qtd_total', '')::int, 0);
  v_valor_unitario := coalesce(nullif(_dados->>'valor_unitario', '')::numeric, 0);
  v_desconto_pct := coalesce(nullif(_dados->>'desconto_pct', '')::numeric, 0);
  v_redistribuir := coalesce(_dados->>'redistribuir', 'false') = 'true';

  v_markup_atacado := nullif(_dados->>'markup_atacado', '')::numeric;
  v_markup_varejo := nullif(_dados->>'markup_varejo', '')::numeric;
  if (v_markup_atacado is not null and v_markup_atacado <= 0)
     or (v_markup_varejo is not null and v_markup_varejo <= 0) then
    raise exception 'O markup precisa ser maior que zero.' using errcode = 'P0001';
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
  -- trg_pa_cat_material_tenant confere de novo).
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

  select coalesce(jsonb_object_agg(v->>'ordem', coalesce(nullif(v->>'peso', '')::numeric, 0)), '{}'::jsonb)
    into v_pesos
    from jsonb_array_elements(coalesce(_variantes, '[]'::jsonb)) v;

  if v_redistribuir then
    v_split := public._split_maior_resto(v_qtd_total, v_pesos);
  end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(  -- [dist-pa-pi v1]
      'ordem', (v->>'ordem')::int,
      'cor_id', nullif(v->>'cor_id', ''),
      'cor_apelido_id', nullif(v->>'cor_apelido_id', ''),
      'peso', coalesce(nullif(v->>'peso', '')::numeric, 0),
      'qtd', case when v_redistribuir
                  then coalesce((v_split->>(v->>'ordem'))::int, 0)
                  else coalesce(nullif(v->>'qtd', '')::int, 0)
             end
    ) || case when v ? 'distribuicao' then jsonb_build_object('distribuicao', v->'distribuicao') else '{}'::jsonb end), '[]'::jsonb),  -- [dist-pa-pi v1]
    coalesce(sum(case when v_redistribuir
                       then coalesce((v_split->>(v->>'ordem'))::int, 0)
                       else coalesce(nullif(v->>'qtd', '')::int, 0)
                  end), 0)
  into v_variantes_final, v_soma_var
  from jsonb_array_elements(coalesce(_variantes, '[]'::jsonb)) v;

  if not v_redistribuir and v_soma_var <> v_qtd_total then
    raise exception 'A soma das variantes (%) difere da quantidade total (%)', v_soma_var, v_qtd_total
      using errcode = 'P0001';
  end if;

  if v_modelo_id is not null then
    -- [leves L8, preco M1] custo_previsto da linha JA e preco x consumo x (1 + perda) (por peca) -> soma direta (antes
    -- multiplicava o consumo de novo); = _pa_recomputar_precos_modelo e _custo_unitario_modelos_core (CTE pa).
    select coalesce(sum(coalesce(me.custo_previsto, 0)), 0) into v_insumos
      from public.modelo_etiquetas me where me.modelo_id = v_modelo_id;
  end if;

  if _id is null then
    insert into public.produtos_acabados (
      tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
      colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
      grade_proporcao, qtd_total, valor_unitario, desconto_pct, insumos_total,
      markup_atacado, markup_varejo, foto_url, tamanho_tipo, categoria_tecido_id, material_aviamento_id,  -- [i3 v1]
      status,  -- [pa-linha v1]
      linha_id  -- [pa-linha-prod v1]
    ) values (
      v_tenant, v_nome, nullif(_dados->>'ref', ''), v_grupo_id, v_categoria_id,
      v_sub1_id, v_sub2_id,
      nullif(_dados->>'colecao_id', '')::uuid, _dados->>'subcolecao', _dados->>'semana',
      nullif(_dados->>'empresa_id', '')::uuid, nullif(_dados->>'representante_id', '')::uuid,
      _dados->>'ref_fornecedor', _dados->>'composicao',
      coalesce(_dados->'grade_proporcao', '{}'::jsonb), v_qtd_total, v_valor_unitario, v_desconto_pct, v_insumos,
      v_markup_atacado, v_markup_varejo, nullif(_dados->>'foto_url', ''), v_tt,  -- [tamanho-em v1]
      v_cat_tecido, v_mat_aviamento,  -- [i3 v1]
      v_status,  -- [pa-linha v1]
      v_linha  -- [pa-linha-prod v1] linha_id do produto (chave ausente = v_linha nulo = sem linha)
    ) returning id into v_id;
  else
    -- [fechamento 11.9] SIMETRIA com o importado: com o CUSTO do card FECHADO, mudar o custo de COMPRA do produto acabado
    -- (valor_unitario / desconto_pct) e barrado (42501 custo_fechado), IGUAL a _salvar_produto_importado_core (R2 condicional a
    -- v_muda_custo). So morde quando o valor DE FATO muda (round(,2) = a escala da coluna: o que o UPDATE grava vs o atual); nome/foto/
    -- markup/linha passam (o preco fechado segue guardado pelo recompute de resultado, 150000). Produto SEM card (v_modelo_id nulo) e a
    -- CRIACAO (ramo acima: card novo nasce aberto) nao passam por aqui. DEFINER, mas a barra usa auth.uid() (JWT da chamada).
    if v_modelo_id is not null
       and (round(v_valor_unitario, 2) is distinct from v_valor_unitario_atual
            or round(v_desconto_pct, 2) is distinct from v_desconto_pct_atual) then
      perform public._custo_fechado_barra(v_modelo_id, true);
    end if;

    update public.produtos_acabados set
      nome = coalesce(v_nome, nome),
      ref = coalesce(nullif(_dados->>'ref', ''), ref),
      grupo_id = v_grupo_id,
      categoria_id = v_categoria_id,
      subcategoria1_id = v_sub1_id,
      subcategoria2_id = v_sub2_id,
      colecao_id = nullif(_dados->>'colecao_id', '')::uuid,
      subcolecao = _dados->>'subcolecao',
      semana = _dados->>'semana',
      empresa_id = nullif(_dados->>'empresa_id', '')::uuid,
      representante_id = nullif(_dados->>'representante_id', '')::uuid,
      ref_fornecedor = _dados->>'ref_fornecedor',
      composicao = _dados->>'composicao',
      grade_proporcao = coalesce(_dados->'grade_proporcao', '{}'::jsonb),
      qtd_total = v_qtd_total,
      valor_unitario = v_valor_unitario,
      desconto_pct = v_desconto_pct,
      insumos_total = v_insumos,
      markup_atacado = v_markup_atacado,
      markup_varejo = v_markup_varejo,
      -- Última edição manda (set/2026): markup não-null LIMPA o preço fixo do canal, espelhando a RPC
      -- dedicada `_salvar_precos_fixo_produto_acabado_core`. Sem isto o save em LOTE deixava fixo E
      -- markup no mesmo canal (banco inconsistente + arredondamento ressuscitava no próximo ciclo).
      preco_atacado_fixo = case when v_markup_atacado is not null then null else preco_atacado_fixo end,
      preco_varejo_fixo = case when v_markup_varejo is not null then null else preco_varejo_fixo end,
      foto_url = nullif(_dados->>'foto_url', ''),
      tamanho_tipo = case when _dados ? 'tamanho_tipo' then v_tt else tamanho_tipo end,  -- [tamanho-em v1]
      categoria_tecido_id = case when _dados ? 'categoria_tecido_id' then v_cat_tecido else categoria_tecido_id end,  -- [i3 v1]
      material_aviamento_id = case when _dados ? 'material_aviamento_id' then v_mat_aviamento else material_aviamento_id end,  -- [i3 v1]
      status = case when _dados ? 'status' then v_status else status end,  -- [pa-linha v1]
      -- [pa-linha-prod v1] a Linha agora e tambem do PRODUTO (com ou sem card); chave ausente MANTEM (padrao `_dados ? 'chave'`).
      -- O UPDATE do card (abaixo) so roda DEPOIS deste: o gatilho de espelho modelo->produto ja encontra o valor igual e nao regrava.
      linha_id = case when _dados ? 'linha_id' then v_linha else linha_id end,
      updated_at = now()
    where id = _id and tenant_id = v_tenant
    returning nome, categoria_id, subcategoria1_id, subcategoria2_id
      into v_nome_final, v_categoria_final, v_sub1_final, v_sub2_final;
    v_id := _id;

    -- [pa-sync v1] P-136 A: o card só recebe do produto o que MUDOU neste save (valor novo IS DISTINCT FROM o gravado
    -- antes, lido acima), coluna a coluna; o resto fica como está no card (ex.: Categoria trocada no Planejamento).
    -- Nada mudou (ou o card já tem o valor, ex.: nome já levado por trg_espelho_modelo_nome_ref) = nenhum UPDATE:
    -- o rev do card não sobe e a trava da Integração (trg_zz_integracao_trava) não é acionada.
    if v_modelo_id is not null then
      update public.modelos set
        nome = case when v_nome_final is distinct from v_nome_atual then v_nome_final else nome end,
        categoria_principal_id = case when v_categoria_final is distinct from v_categoria_atual
                                      then v_categoria_final else categoria_principal_id end,
        subcategoria1_id = case when v_sub1_final is distinct from v_sub1_atual then v_sub1_final else subcategoria1_id end,
        subcategoria2_id = case when v_sub2_final is distinct from v_sub2_atual then v_sub2_final else subcategoria2_id end
      where id = v_modelo_id
        and ((v_nome_final is distinct from v_nome_atual and nome is distinct from v_nome_final)
          or (v_categoria_final is distinct from v_categoria_atual and categoria_principal_id is distinct from v_categoria_final)
          or (v_sub1_final is distinct from v_sub1_atual and subcategoria1_id is distinct from v_sub1_final)
          or (v_sub2_final is distinct from v_sub2_atual and subcategoria2_id is distinct from v_sub2_final));
    end if;

    -- [pa-linha v1] Linha REFLEXIVA: so quando a chave vem em _dados e o produto tem card; `IS DISTINCT FROM` = save sem mudanca
    -- de linha nao toca o card (o rev dele nao sobe, a trava da Integracao nao e acionada). A linha ja foi validada acima.
    if v_modelo_id is not null and _dados ? 'linha_id' then
      update public.modelos set linha_id = v_linha
       where id = v_modelo_id and tenant_id = v_tenant and linha_id is distinct from v_linha;
    end if;
  end if;

  -- [leves L8, sku #22] ordens das variantes ANTES deste save (a grade cor x tamanho do card espelho mora em
  -- modelo_grades com variante_numero = ordem).
  select coalesce(array_agg(pav.ordem), '{}'::int[]) into v_ordens_antes
    from public.produto_acabado_variantes pav where pav.produto_acabado_id = v_id;

  -- [dist-pa-pi v1] foto da distribuicao atual por ordem (payload sem a chave 'distribuicao' = MANTEM; estado completo com preservacao).
  select coalesce(jsonb_object_agg(pav.ordem::text, pav.distribuicao), '{}'::jsonb) into v_dist_antes
    from public.produto_acabado_variantes pav where pav.produto_acabado_id = v_id;
  delete from public.produto_acabado_variantes where produto_acabado_id = v_id;
  insert into public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)  -- [dist-pa-pi v1]
  select v_tenant, v_id,
         (elem->>'ordem')::int,
         nullif(elem->>'cor_id', '')::uuid,
         nullif(elem->>'cor_apelido_id', '')::uuid,
         coalesce((elem->>'peso')::numeric, 0),
         coalesce((elem->>'qtd')::int, 0),
         coalesce(case when elem ? 'distribuicao' then elem->'distribuicao'
                       else v_dist_antes->(elem->>'ordem') end, '{}'::jsonb)  -- [dist-pa-pi v1] chave ausente = MANTEM
  from jsonb_array_elements(v_variantes_final) elem;

  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho: sem isto, uma variante
  -- nova que reusasse a mesma ordem herdava a grade da apagada. So as ordens que existiam antes e nao vieram agora (a
  -- grade de quem fica nao muda). Produto travado pela Integracao ja recusa mudar variantes (trg_zz_integracao_trava_var).
  if v_modelo_id is not null and cardinality(v_ordens_antes) > 0 then
    delete from public.modelo_grades g
     where g.modelo_id = v_modelo_id
       and g.variante_numero = any (v_ordens_antes)
       and not exists (select 1 from jsonb_array_elements(v_variantes_final) e
                        where (e->>'ordem')::int = g.variante_numero);
  end if;

  perform public._pa_recomputar_precos_modelo(v_id);

  return v_id;
end;
$function$;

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
  v_dist_antes jsonb;                   -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)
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

        -- [fechamento 11.4 / I3] R2 CONDICIONAL: o _custo_fechado_barra(v_mdl,true) deixou de ser incondicional no topo (que travava o
        -- Salvar INTEIRO do importado com custo fechado e tornava o gate granular codigo morto). Agora so barra se algo MUDA o custo
        -- (v_muda_custo ja cobre compra, etapas, variantes e moedas); nome/foto/categoria/linha passam. Grade/insumo ficam com o gatilho
        -- de composicao (11.3). A barra de custo vem ANTES da de preco (precedencia: custo+preco fechados e mudar custo -> custo_fechado).
        if v_muda_custo then
          perform public._custo_fechado_barra(v_mdl, true);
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
  -- [dist-pa-pi v1] foto da distribuicao atual por ordem (payload sem a chave 'distribuicao' = MANTEM; estado completo com preservacao).
  select coalesce(jsonb_object_agg(piv.ordem::text, piv.distribuicao), '{}'::jsonb) into v_dist_antes
    from public.produto_importado_variantes piv where piv.produto_importado_id = v_id;
  delete from public.produto_importado_variantes where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) loop
    insert into public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)  -- [dist-pa-pi v1]
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int, 0),
      nullif(rec->>'cor_id','')::uuid, nullif(rec->>'cor_apelido_id','')::uuid,
      coalesce((rec->>'peso')::numeric,0), coalesce((rec->>'qtd')::int,0),
      coalesce(case when rec ? 'distribuicao' then rec->'distribuicao'
                    else v_dist_antes->((coalesce((rec->>'ordem')::int, 0))::text) end, '{}'::jsonb));  -- [dist-pa-pi v1] chave ausente = MANTEM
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

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)', 'dfe00a468a421b75e84a3c7f092fff24'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', 'cdab275333f699b98b7a1380ce780a6e')
    ) AS x(f, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS DISTINCT FROM r.md5 THEN
      RAISE EXCEPTION 'dist_pa_pi: pos-condicao falhou em % (md5 %)', r.f, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)'),
      ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)')
    ) AS x(f) LOOP
    IF has_function_privilege('anon', r.f, 'EXECUTE') OR has_function_privilege('authenticated', r.f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce((SELECT p.proacl FROM pg_proc p WHERE p.oid = to_regprocedure(r.f)),
                    acldefault('f', (SELECT p.proowner FROM pg_proc p WHERE p.oid = to_regprocedure(r.f))))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
      RAISE EXCEPTION 'dist_pa_pi: % executavel por PUBLIC/anon/authenticated (inv. 9)', r.f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
     WHERE a.attrelid = 'public.produto_acabado_variantes'::regclass AND a.attname = 'distribuicao' AND NOT a.attisdropped
       AND format_type(a.atttypid, a.atttypmod) = 'jsonb' AND a.attnotnull
       AND EXISTS (SELECT 1 FROM pg_attrdef d WHERE d.adrelid = a.attrelid AND d.adnum = a.attnum
                    AND pg_get_expr(d.adbin, d.adrelid) = '''{}''::jsonb')
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.produto_acabado_variantes'::regclass
       AND conname = 'produto_acabado_variantes_distribuicao_objeto'
       AND pg_get_constraintdef(oid) LIKE '%jsonb_typeof(distribuicao) = ''object''%'
  ) THEN
    RAISE EXCEPTION 'dist_pa_pi: pos-condicao falhou em public.produto_acabado_variantes (coluna/CHECK)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
     WHERE a.attrelid = 'public.produto_importado_variantes'::regclass AND a.attname = 'distribuicao' AND NOT a.attisdropped
       AND format_type(a.atttypid, a.atttypmod) = 'jsonb' AND a.attnotnull
       AND EXISTS (SELECT 1 FROM pg_attrdef d WHERE d.adrelid = a.attrelid AND d.adnum = a.attnum
                    AND pg_get_expr(d.adbin, d.adrelid) = '''{}''::jsonb')
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.produto_importado_variantes'::regclass
       AND conname = 'produto_importado_variantes_distribuicao_objeto'
       AND pg_get_constraintdef(oid) LIKE '%jsonb_typeof(distribuicao) = ''object''%'
  ) THEN
    RAISE EXCEPTION 'dist_pa_pi: pos-condicao falhou em public.produto_importado_variantes (coluna/CHECK)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
