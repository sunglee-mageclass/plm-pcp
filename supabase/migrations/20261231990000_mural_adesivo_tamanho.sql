-- Mural em Estilo & Engenharia, Parte 2 (Tarefa 12R, BANCO): o TAMANHO do adesivo (pedido do dono, 22/dez). Hoje a largura do adesivo e fixa na tela (176 px em zoom 100%) e a altura segue o texto; a alca do canto de baixo
-- a direita passa a mudar a largura e a altura. A letra nao muda (o texto rola por dentro). Quem pode = quem pode mover o adesivo: o autor ou o admin da loja. Todos veem o mesmo tamanho (Realtime da tabela, como o resto).
--
-- O QUE MUDA:
--   1) A tabela mural_adesivos ganha 2 colunas, `largura` e `altura` (numeric, em pixels do quadro em zoom 100%). As duas NULAS = o tamanho padrao (a tela usa 176 de largura e a altura automatica); adesivos que ja existem
--      ficam NULOS (nada e reescrito). CHECK `mural_adesivos_tamanho_valido`: as duas nulas OU as duas preenchidas, largura de 128 a 480 e altura de 96 a 480. Nenhum privilegio muda: authenticated segue so com SELECT (o privilegio
--      de tabela vale para as colunas novas), anon nada; REPLICA IDENTITY FULL e a publicacao do Realtime ja levam a linha inteira; o gatilho fn_audit ja existe e nao muda.
--   2) 1 RPC nova (wrapper SECURITY DEFINER + _core; login -> modulo Criacao -> pagina criacao_planejamento -> _core; o mesmo portao do mural_salvar_adesivo; nenhuma usa o modulo OTB):
--        mural_redimensionar_adesivo(_id, _largura, _altura, _rev_base) -> {id, rev}. So o autor do adesivo ou o admin da loja (42501 mural_sem_permissao_autor). Largura e altura chegam em numero e sao ARREDONDADAS para
--        inteiro ANTES de conferir os limites (a tela pode mandar fracao do zoom); o valor gravado e o arredondado. Os dois NULOS = volta ao tamanho padrao; um so nulo = recusa.
--        Ordem das recusas (a mesma do mural_salvar_adesivo): adesivo da loja (P0002 nao_encontrado: mural_adesivo; id de outra loja e id inexistente dao o MESMO erro, sem oraculo) -> autor ou admin (42501) -> versao
--        (P0409 conflito_versao: mural_adesivo) -> tamanho (P0001 mural_adesivo_invalido: tamanho). Sobe `rev` e `atualizado_em`. Travas na ordem unica colecao -> linha.
--      O mural_salvar_adesivo NAO muda (assinatura e texto iguais): editar o texto, a cor ou a posicao PRESERVA o tamanho (o UPDATE dele nao toca nas colunas novas).
--      O _core recebe a LOJA por parametro (o wrapper passa get_user_tenant_id()) e o autor vem de auth.uid(). O _core: EXECUTE revogado de PUBLIC, anon e authenticated (invariante 9); o wrapper: authenticated e service_role.
--   3) AUDITORIA: nada a mudar. O gatilho fn_audit de mural_adesivos compara todas as colunas (menos rev e datas) e grava o autor de quem chamou: redimensionar grava 1 registro "editar" com largura e altura (de -> para).
--      Quem NAO ve custo ve largura e altura, como x e y: ate esta migration a funcao _auditoria_numjson_ok (fail closed) ainda nao as conhecia e saiam ocultas; a 991000 as liberou (decisao do dono, 22/dez: tamanho e posicao do adesivo
--      nao sao custo) e a fixture tests/fixtures/audit-campos-sensiveis.ts as lista ao lado de x e y.
--
-- DEPENDENCIAS: a 950000 (adesivos) VIVA - o wrapper e o _core do mural_salvar_adesivo no texto DEPOIS dela (md5 abaixo; neutra ou outro texto = recusa). Nada aqui cita a 960000, a 970000 nem a 980000.
-- NAO MEXE EM funcao ja existente: so cria 2 e acrescenta 2 colunas + 1 CHECK a uma tabela da 950000.
-- DEPLOY: banco ANTES do site (site novo + banco velho = a alca chama uma RPC que nao existe e o quadro le colunas que nao existem; site velho + banco novo = inofensivo, nada chama e as colunas ficam nulas).
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: ALTER TABLE ... ADD COLUMN e ADD CONSTRAINT = ACCESS EXCLUSIVE em mural_adesivos ate o COMMIT (tabela pequena; ADD COLUMN sem DEFAULT so mexe no catalogo; o CHECK confere as linhas que existem, todas nulas); leitura e escrita
-- nela esperam alguns ms. Nada em tenants/colecoes/colecao_subcolecoes (nenhuma FK nova), nada em auth/storage/realtime (nenhuma policy nova, nenhuma publicacao mexida). As 2 funcoes so mexem no catalogo. lock_timeout 1500ms:
-- 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo. Pode ir em qualquer hora; de preferencia calma. Idempotente (ADD COLUMN IF NOT EXISTS; o CHECK so se falta; CREATE OR REPLACE nas funcoes): aceita reaplicar sobre o DEPOIS.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   As 2 funcoes novas: cada uma tem de estar ausente OU no DEPOIS (o _down as APAGA: nao ha texto neutro):
--     public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)    DEPOIS c0515e8658e9010fff9ba1fcebc35a9e
--     public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)               DEPOIS 5c12cd699ecf4e1128d49886f6567b3c
--   As 2 funcoes da 950000 que esta migration exige VIVAS e NAO muda (o texto DEPOIS da 950000):
--     public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)   00a474c41523c52331890905486885de
--     public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)              7365d2ee522b8a2f176a0fe4f912f7e9
-- ====================================================================================
-- Volta: supabase/rollback/20261231990000_mural_adesivo_tamanho_down.sql (APAGA as 2 funcoes, o CHECK e as 2 colunas: a tabela e o resto da 950000 voltam EXATAMENTE ao estado de antes; os tamanhos ja gravados SE PERDEM e os
-- adesivos voltam ao tamanho padrao) e, so por simetria, o _down_drop (nao apaga nada: so confere que o _down ja rodou). Ordem LIFO: SITE primeiro (a alca chama a RPC e o quadro le as colunas), depois o _down desta, depois o da
-- 980000, o da 970000, o da 960000, o da 950000 e o da 940000. COM ESTA VIVA, o _down_drop da 950000 RECUSA (ele varre o texto das funcoes de public atras das tabelas do Mural e o _core daqui usa mural_adesivos): rode o _down
-- desta antes. O _down e o _down_drop da 950000 em si NAO checam esta migration.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: objetos de base, a 950000 VIVA e o texto atual das funcoes novas (ausente ou no DEPOIS)
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.colecoes') IS NULL OR to_regclass('public.mural_adesivos') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.fn_audit()') IS NULL
     OR to_regprocedure('public._exige_modulos(text[])') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.is_tenant_admin()') IS NULL
     OR to_regprocedure('public.is_super_admin()') IS NULL THEN
    RAISE EXCEPTION 'mural_tamanho_dep: objeto de base ausente - aplique antes a 20261231950000_mural_adesivos_referencias (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  -- a 950000 tem de estar VIVA: o salvar do adesivo existe no texto DEPOIS dela (neutro, ausente ou de outra frente = recusa)
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_tamanho_dep: % ausente - aplique antes a 20261231950000_mural_adesivos_referencias (nada foi mudado)', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'mural_tamanho_dep: % com texto inesperado (md5 %) - neutralizada ou alterada por outra frente; a 950000 nao esta viva (nada foi mudado)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 2 funcoes novas: ausentes ou no DEPOIS
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'c0515e8658e9010fff9ba1fcebc35a9e'),
      ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', '5c12cd699ecf4e1128d49886f6567b3c')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'mural_tamanho_dep: % ja existe com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- coluna que ja existe (reaplicar) tem de ser numeric: outra forma = outra frente
  IF EXISTS (SELECT 1 FROM information_schema.columns c
              WHERE c.table_schema = 'public' AND c.table_name = 'mural_adesivos' AND c.column_name IN ('largura', 'altura') AND c.data_type <> 'numeric') THEN
    RAISE EXCEPTION 'mural_tamanho_dep: public.mural_adesivos ja tem largura ou altura com outro tipo - outra frente mexeu (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) COLUNAS + CHECK (as duas nulas = o tamanho padrao; as duas preenchidas dentro dos limites; NaN e infinito nao passam o BETWEEN)
-- ======================================================================================================================================
ALTER TABLE public.mural_adesivos ADD COLUMN IF NOT EXISTS largura numeric, ADD COLUMN IF NOT EXISTS altura numeric;
COMMENT ON COLUMN public.mural_adesivos.largura IS 'Largura do adesivo em pixels do quadro (zoom 100%), de 128 a 480; NULL (com a altura NULL) = tamanho padrao da tela.';
COMMENT ON COLUMN public.mural_adesivos.altura IS 'Altura do adesivo em pixels do quadro (zoom 100%), de 96 a 480; NULL (com a largura NULL) = altura automatica pelo texto.';

DO $chk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.mural_adesivos'::regclass AND k.conname = 'mural_adesivos_tamanho_valido') THEN
    ALTER TABLE public.mural_adesivos ADD CONSTRAINT mural_adesivos_tamanho_valido CHECK (
      (largura IS NULL AND altura IS NULL)
      OR (largura IS NOT NULL AND altura IS NOT NULL AND largura BETWEEN 128 AND 480 AND altura BETWEEN 96 AND 480)
    );
  END IF;
END
$chk$;

-- ======================================================================================================================================
-- 2) REDIMENSIONAR o adesivo
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_redimensionar_adesivo_core(_tenant uuid, _id uuid, _largura numeric, _altura numeric, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_col uuid;
  v_row public.mural_adesivos%ROWTYPE;
  v_l numeric;
  v_a numeric;
  v_id uuid;
  v_rev integer;
BEGIN
  -- posse ANTES de tudo (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002)
  SELECT a.colecao_id INTO v_col FROM public.mural_adesivos a WHERE a.id = _id AND a.tenant_id = _tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';
  END IF;
  -- travas na ordem unica: colecao -> a linha (a mesma do salvar). FOR KEY SHARE: ninguem a apaga no meio.
  PERFORM 1 FROM public.colecoes c WHERE c.id = v_col AND c.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';  -- a colecao foi apagada no meio e levou o adesivo
  END IF;
  SELECT * INTO v_row FROM public.mural_adesivos a WHERE a.id = _id AND a.tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';  -- outra pessoa excluiu no meio
  END IF;
  IF v_row.autor_id IS DISTINCT FROM v_uid AND NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'mural_sem_permissao_autor' USING ERRCODE = '42501';
  END IF;
  IF _rev_base IS DISTINCT FROM v_row.rev THEN
    RAISE EXCEPTION 'conflito_versao: mural_adesivo' USING ERRCODE = 'P0409';
  END IF;
  -- tamanho: os dois nulos voltam ao padrao; um so nulo e recusado; senao arredonda para inteiro e confere os limites (NaN e infinito nao passam)
  IF (_largura IS NULL) <> (_altura IS NULL) THEN
    RAISE EXCEPTION 'mural_adesivo_invalido: tamanho' USING ERRCODE = 'P0001';
  END IF;
  IF _largura IS NOT NULL THEN
    v_l := round(_largura);
    v_a := round(_altura);
    IF v_l NOT BETWEEN 128 AND 480 OR v_a NOT BETWEEN 96 AND 480 THEN
      RAISE EXCEPTION 'mural_adesivo_invalido: tamanho' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  UPDATE public.mural_adesivos a
     SET largura = v_l, altura = v_a, atualizado_em = now(), rev = a.rev + 1
   WHERE a.id = _id AND a.tenant_id = _tenant
  RETURNING a.id, a.rev INTO v_id, v_rev;
  RETURN jsonb_build_object('id', v_id, 'rev', v_rev);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_redimensionar_adesivo(_id uuid, _largura numeric, _altura numeric, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  RETURN public._mural_redimensionar_adesivo_core(public.get_user_tenant_id(), _id, _largura, _altura, _rev_base);
END
$function$;

-- ======================================================================================================================================
-- 3) PRIVILEGIOS DAS FUNCOES (invariante 9): o _core so por dentro; o wrapper so para quem esta logado
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._mural_redimensionar_adesivo_core(uuid, uuid, numeric, numeric, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mural_redimensionar_adesivo(uuid, numeric, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_redimensionar_adesivo(uuid, numeric, numeric, integer) TO authenticated, service_role;

-- ======================================================================================================================================
-- 4) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
  r record;
BEGIN
  -- as 2 funcoes novas no DEPOIS; as 2 da 950000 intactas
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'c0515e8658e9010fff9ba1fcebc35a9e'),
      ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', '5c12cd699ecf4e1128d49886f6567b3c'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_tamanho_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- DEFINER + search_path=public; sem EXECUTE para PUBLIC
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)'), to_regprocedure('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)')]::oid[] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mural_tamanho_pos: funcao fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_tamanho_pos: PUBLIC com EXECUTE (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o _core: nem anon nem authenticated; o wrapper: authenticated e service_role sim, anon nao
  IF has_function_privilege('anon', 'public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_tamanho_pos: grants de EXECUTE errados' USING ERRCODE = 'P0001';
  END IF;
  -- as 2 colunas: numeric, anulaveis, sem default; o CHECK existe; authenticated le e nao escreve; anon nada
  IF (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'mural_adesivos'
         AND c.column_name IN ('largura', 'altura') AND c.data_type = 'numeric' AND c.is_nullable = 'YES' AND c.column_default IS NULL) <> 2 THEN
    RAISE EXCEPTION 'mural_tamanho_pos: largura e altura nao ficaram numeric anulaveis e sem default' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.mural_adesivos'::regclass AND k.conname = 'mural_adesivos_tamanho_valido' AND k.contype = 'c' AND k.convalidated
                    AND pg_get_constraintdef(k.oid) ~ '128' AND pg_get_constraintdef(k.oid) ~ '480' AND pg_get_constraintdef(k.oid) ~ '96') THEN
    RAISE EXCEPTION 'mural_tamanho_pos: o CHECK do tamanho nao existe ou nao esta validado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.mural_adesivos', 'largura', 'SELECT') OR NOT has_column_privilege('authenticated', 'public.mural_adesivos', 'altura', 'SELECT')
     OR has_column_privilege('authenticated', 'public.mural_adesivos', 'largura', 'INSERT') OR has_column_privilege('authenticated', 'public.mural_adesivos', 'largura', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.mural_adesivos', 'altura', 'INSERT') OR has_column_privilege('authenticated', 'public.mural_adesivos', 'altura', 'UPDATE')
     OR has_column_privilege('anon', 'public.mural_adesivos', 'largura', 'SELECT') OR has_column_privilege('anon', 'public.mural_adesivos', 'altura', 'SELECT') THEN
    RAISE EXCEPTION 'mural_tamanho_pos: privilegios das colunas do tamanho errados (authenticated so SELECT; anon nada)' USING ERRCODE = 'P0001';
  END IF;
  -- nada mais mudou na tabela: o gatilho de auditoria, a RLS e a REPLICA IDENTITY FULL seguem
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.mural_adesivos'::regclass AND g.tgname = 'audit_mural_adesivos' AND NOT g.tgisinternal AND g.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.mural_adesivos'::regclass AND c.relrowsecurity AND c.relreplident = 'f') THEN
    RAISE EXCEPTION 'mural_tamanho_pos: gatilho de auditoria, RLS ou REPLICA IDENTITY de mural_adesivos fora do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
