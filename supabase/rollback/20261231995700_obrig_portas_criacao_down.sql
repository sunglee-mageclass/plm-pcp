-- Inverso de supabase/migrations/20261231995700_obrig_portas_criacao.sql: devolve salvar_modelo_servico_mo, salvar_modelo_bom, salvar_colaboradores_iniciais e salvar_insumos_iniciais ao texto de ANTES (md5 abaixo; o da S3c nas duas primeiras,
-- o da 20261231410000 na dos insumos) e deixa as 3 portas de criacao RECUSANDO SEMPRE com P0001 porta_inicial_indisponivel (a tela do deploy revertido nao as chama; so as apaga o _down_drop, opcional e em horario calmo).
-- A funcao dos 2 gatilhos do marcador (obrig_criacao_ate/por em modelos) vira o texto NEUTRO: nao emite marcador e continua nao deixando ninguem muda-lo. Colunas e gatilhos FICAM (so os apaga o _down_drop, em horario calmo, sem trava de auth/storage).
-- Esta volta tem de sair ANTES do _down_drop da 995000 (que so apaga os helpers quando nenhuma funcao os cita) e DEPOIS de qualquer mudanca que cite estas funcoes.
-- Idempotente: aceita o texto DEPOIS da 995700 ou o ANTES (2x = no-op); outro texto = P0001 obrig9957_down, nada muda. As portas so sao trocadas se existirem (depois do _down_drop elas nao voltam).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_modelo_servico_mo(uuid,jsonb)
--       ANTES  3afb7fd75fdf4c8e12751d804b2861b1
--       DEPOIS 156375dc6288bb853c49b7cb18db186d
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  42d05bcf0f41a517ab73c7beb37d5c99
--       DEPOIS ecd24d9a56e543d4a9588cf68c3c248a
--   public.salvar_colaboradores_iniciais(uuid,jsonb)
--       ANTES  b4c4971b9e0090994641704b34316b6c
--       DEPOIS 53749b772108260ce54118b77a0a0eea
--   public.salvar_insumos_iniciais(uuid,jsonb)
--       ANTES  fc4bfee5ccb47165b5d88116a6458c66
--       DEPOIS ec246b78985e17c6c686fa89a007a555
--   public.salvar_modelo_servico_mo_inicial(uuid,jsonb) (nova)
--       DEPOIS 70fd30af5bfc8f112c529b698d2736c0
--       RECUSA (texto do _down) 52d4f02992d642aba54705dd41cf0efe
--   public.salvar_grade_revenda_inicial(uuid,jsonb,integer) (nova)
--       DEPOIS 6aa7dcfb2bf754e404f4b0233c55bbb7
--       RECUSA (texto do _down) c960ed0c1e7f29ba9d00b32850d5327c
--   public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) (nova)
--       DEPOIS dd7c7501baa73b7cf0c7dc8b44ac8d45
--       RECUSA (texto do _down) 871541004051bad1cbee688e68635f86
--   public.fn_modelo_obrig_criacao() (nova)
--       DEPOIS 0e9254be7abba38d0ceedf52b3259731
--       NEUTRO (texto deste _down) e3954e33d6e72a6cd505b9e3ff6183aa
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
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1', '156375dc6288bb853c49b7cb18db186d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99', 'ecd24d9a56e543d4a9588cf68c3c248a'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c', '53749b772108260ce54118b77a0a0eea'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'fc4bfee5ccb47165b5d88116a6458c66', 'ec246b78985e17c6c686fa89a007a555')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
        RAISE EXCEPTION 'obrig9957_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  FOR r IN SELECT x.sig, x.depois, x.recusa FROM (VALUES
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', '70fd30af5bfc8f112c529b698d2736c0', '52d4f02992d642aba54705dd41cf0efe'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', '6aa7dcfb2bf754e404f4b0233c55bbb7', 'c960ed0c1e7f29ba9d00b32850d5327c'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'dd7c7501baa73b7cf0c7dc8b44ac8d45', '871541004051bad1cbee688e68635f86'),
      ('public.fn_modelo_obrig_criacao()', '0e9254be7abba38d0ceedf52b3259731', 'e3954e33d6e72a6cd505b9e3ff6183aa')
    ) AS x(sig, depois, recusa) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.recusa THEN
        RAISE EXCEPTION 'obrig9957_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- public.salvar_modelo_servico_mo(uuid,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_modelo_servico_mo(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3c] (Reforco de seguranca S3c, P-244 = B) VALORES de mao de obra: so quem EDITA o Planejamento E ve custos
  -- (_pode_ver_custos). Quem so edita o Desenvolvimento ou o card do Produto Acabado/Importado nao muda valor (os precos sao
  -- dados sensiveis). Aprovar/reprovar segue em aprovar_servico_mo (producao_servico_aprovacao, inv. 12).
  IF NOT (public.user_can_edit('criacao_planejamento') AND public._pode_ver_custos()) THEN
    RAISE EXCEPTION 'mao_obra_sem_permissao: editar criacao_planejamento e ver custos' USING ERRCODE = '42501';
  END IF;
  PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _linhas);
END $function$;

-- public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A; M1): exige EDITAR criacao_desenvolvimento.
  -- Excecao do BOM INICIAL (card novo e Duplicar do Planejamento): modelo SEM nenhuma linha em modelo_tecidos/modelo_aviamentos
  -- tambem aceita criacao_planejamento.
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id) THEN
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  ELSE
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
END $function$;

-- public.salvar_colaboradores_iniciais(uuid,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_colaboradores_iniciais(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- posse do card, validacao e gravacao ficam no _core (mesmo caminho do Salvar do card)
  PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _linhas);
END
$function$;

-- public.salvar_insumos_iniciais(uuid,jsonb): o texto da 20261231410000 (o de ANTES)
CREATE OR REPLACE FUNCTION public.salvar_insumos_iniciais(_modelo_id uuid, _linhas jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- [urg R2] BOM INICIAL de insumo (modelo_etiquetas) do card INTERNO novo, gravado pelo CLIENTE logo depois do INSERT do card: o 1o
  -- Salvar do Dialog "Novo Modelo" (linhas pre-preenchidas pela lista "Insumos padrao" da loja e ajustadas na tela) e "Criar varios
  -- cards" (P-306 B). Portoes: login; modulo Criacao (_exige_modulos); pagina Planejamento OU Desenvolvimento (_seg_exige_pagina - BOM
  -- inicial, precedente M1 da S3c), ANTES de qualquer busca. So card DA LOJA (senao nao_encontrado), so interno, so SEM nenhuma linha
  -- de insumo (nunca apaga nem soma). Linhas: lista de ate 20 (limite do editor) de {etiqueta_id: insumo DA LOJA, cor_id: ausente,
  -- null, "" ou cor DA LOJA, consumo: numero JSON de 0 a 9999 com no maximo 4 casas, loss_percent (Perda %, opcional): ausente/null = % Loss padrao da loja (0 se a loja nao definiu),
  -- numero JSON de 0 a 100 com no maximo 2 casas (as casas das colunas de modelo_etiquetas)}; numero = posicao, custo 0 (a fila de custo
  -- calcula no COMMIT;
  -- o gatilho de pagina de modelo_etiquetas so morde o papel do cliente e o B3 dele confere a loja de novo). Recusas ASCII com prefixo
  -- (a tela traduz). Devolve quantas linhas gravou.
  -- [loss 410000] Perda ausente ou JSON null = % Loss padrao da loja (tenant_config.loss_padrao, 0 se nao definiu); o numero informado vale como veio, inclusive 0.
DECLARE
  v_tenant uuid;
  v_origem text;
  v_it jsonb;
  v_i integer;
  v_ct text;
  v_es uuid[] := ARRAY[]::uuid[];
  v_cs uuid[] := ARRAY[]::uuid[];
  v_qs numeric[] := ARRAY[]::numeric[];
  v_ls numeric[] := ARRAY[]::numeric[];
  v_l numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  SELECT m.tenant_id, m.origem INTO v_tenant, v_origem
    FROM public.modelos m
   WHERE m.id = _modelo_id
     AND m.tenant_id = public.get_user_tenant_id()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0001';
  END IF;
  IF v_origem IS DISTINCT FROM 'interno' THEN
    RAISE EXCEPTION 'insumos_iniciais_so_interno: o card nao e interno' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'insumos_iniciais_ja_existem: o card ja tem insumos' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'insumos_iniciais_invalidos: precisa ser uma lista' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(_linhas) > 20 THEN
    RAISE EXCEPTION 'insumos_iniciais_invalidos: no maximo 20 linhas (veio %)', jsonb_array_length(_linhas) USING ERRCODE = 'P0001';
  END IF;
  FOR v_it, v_i IN
    SELECT a.value, a.ord::integer FROM jsonb_array_elements(_linhas) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
  LOOP
    IF jsonb_typeof(v_it) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: formato invalido', v_i USING ERRCODE = 'P0001';
    END IF;
    -- insumo: texto uuid de etiquetas da loja
    IF jsonb_typeof(v_it -> 'etiqueta_id') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: insumo nao encontrado nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    IF (v_it ->> 'etiqueta_id') !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: insumo nao encontrado nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.etiquetas e WHERE e.id = (v_it ->> 'etiqueta_id')::uuid AND e.tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: insumo nao encontrado nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    -- cor: ausente, null ou "" = sem cor; texto nao vazio = uuid de cores da loja; outro tipo = recusa
    v_ct := NULL;
    IF jsonb_typeof(v_it -> 'cor_id') = 'string' AND (v_it ->> 'cor_id') <> '' THEN
      v_ct := v_it ->> 'cor_id';
      IF v_ct !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: cor nao encontrada nesta loja', v_i USING ERRCODE = 'P0001';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.cores co WHERE co.id = v_ct::uuid AND co.tenant_id = v_tenant) THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: cor nao encontrada nesta loja', v_i USING ERRCODE = 'P0001';
      END IF;
    ELSIF jsonb_typeof(v_it -> 'cor_id') IS NOT NULL AND jsonb_typeof(v_it -> 'cor_id') NOT IN ('null', 'string') THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: cor nao encontrada nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    -- consumo: numero JSON de 0 a 9999
    IF jsonb_typeof(v_it -> 'consumo') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: consumo precisa ser um numero de 0 a 9999', v_i USING ERRCODE = 'P0001';
    END IF;
    IF (v_it ->> 'consumo')::numeric < 0 OR (v_it ->> 'consumo')::numeric > 9999 THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: consumo precisa ser um numero de 0 a 9999', v_i USING ERRCODE = 'P0001';
    END IF;
    IF (v_it ->> 'consumo')::numeric <> round((v_it ->> 'consumo')::numeric, 4) THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: consumo com no maximo 4 casas decimais', v_i USING ERRCODE = 'P0001';
    END IF;
    -- perda (opcional): ausente ou null = % Loss padrao da loja (0 se a loja nao definiu); numero JSON de 0 a 100 com no maximo 2 casas (loss_percent numeric(10,2)): o que vier vale, inclusive 0
    v_l := coalesce((SELECT least(100, greatest(0, tc.loss_padrao)) FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant), 0);
    IF coalesce(jsonb_typeof(v_it -> 'loss_percent'), 'null') <> 'null' THEN
      IF jsonb_typeof(v_it -> 'loss_percent') <> 'number' THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: perda precisa ser um numero de 0 a 100', v_i USING ERRCODE = 'P0001';
      END IF;
      v_l := (v_it ->> 'loss_percent')::numeric;
      IF v_l < 0 OR v_l > 100 THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: perda precisa ser um numero de 0 a 100', v_i USING ERRCODE = 'P0001';
      END IF;
      IF v_l <> round(v_l, 2) THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: perda com no maximo 2 casas decimais', v_i USING ERRCODE = 'P0001';
      END IF;
    END IF;
    v_es := array_append(v_es, (v_it ->> 'etiqueta_id')::uuid);
    v_cs := array_append(v_cs, v_ct::uuid);
    v_qs := array_append(v_qs, (v_it ->> 'consumo')::numeric);
    v_ls := array_append(v_ls, v_l);
  END LOOP;
  IF cardinality(v_es) = 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
  SELECT v_tenant, _modelo_id, u.e, u.c, u.o::integer, u.q, u.l, 0
    FROM unnest(v_es, v_cs, v_qs, v_ls) WITH ORDINALITY AS u(e, c, q, l, o)
   ORDER BY u.o;
  RETURN cardinality(v_es);
END;
$function$;

-- a funcao dos 2 gatilhos do marcador vira o texto neutro (so se existe: o _down_drop a apaga)
DO $trgdo$ BEGIN IF to_regprocedure('public.fn_modelo_obrig_criacao()') IS NOT NULL THEN EXECUTE $trgq$CREATE OR REPLACE FUNCTION public.fn_modelo_obrig_criacao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- [obrig 3C down] neutro: nao emite marcador (no INSERT as 2 colunas ficam NULL) e continua nao deixando ninguem mudar o marcador (no UPDATE devolve o antigo).
  IF TG_OP = 'INSERT' THEN
    NEW.obrig_criacao_ate := NULL;
    NEW.obrig_criacao_por := NULL;
  ELSE
    NEW.obrig_criacao_ate := OLD.obrig_criacao_ate;
    NEW.obrig_criacao_por := OLD.obrig_criacao_por;
  END IF;
  RETURN NEW;
END
$function$;$trgq$; END IF; END $trgdo$;

-- as 3 portas novas viram um texto que recusa sempre (a tela do deploy revertido nao as chama); so se existirem: o _down_drop as apaga
DO $stubdo$ BEGIN IF to_regprocedure('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)') IS NOT NULL THEN EXECUTE $stubq$CREATE OR REPLACE FUNCTION public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $stub$ BEGIN RAISE EXCEPTION 'porta_inicial_indisponivel' USING ERRCODE = 'P0001'; END $stub$$stubq$; END IF; END $stubdo$;
DO $stubdo$ BEGIN IF to_regprocedure('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)') IS NOT NULL THEN EXECUTE $stubq$CREATE OR REPLACE FUNCTION public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $stub$ BEGIN RAISE EXCEPTION 'porta_inicial_indisponivel' USING ERRCODE = 'P0001'; END $stub$$stubq$; END IF; END $stubdo$;
DO $stubdo$ BEGIN IF to_regprocedure('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL THEN EXECUTE $stubq$CREATE OR REPLACE FUNCTION public.salvar_card_planejamento_inicial(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $stub$ BEGIN RAISE EXCEPTION 'porta_inicial_indisponivel' USING ERRCODE = 'P0001'; END $stub$$stubq$; END IF; END $stubdo$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT x.sig, x.antes FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'fc4bfee5ccb47165b5d88116a6458c66')
    ) AS x(sig, antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'obrig9957_down_pos: % nao voltou ao texto de antes', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_modelo_obrig_criacao()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_obrig_criacao()'))) IS DISTINCT FROM 'e3954e33d6e72a6cd505b9e3ff6183aa' THEN
    RAISE EXCEPTION 'obrig9957_down_pos: a funcao dos gatilhos nao ficou no texto neutro' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
