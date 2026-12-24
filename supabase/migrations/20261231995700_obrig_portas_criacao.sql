-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 3C do plano: a TRAVA na M.O., no BOM e na equipe do card, e as 3 PORTAS DE CRIACAO (o passo de criacao do card novo nao passa pela trava, C13).
-- Tudo vale so para a loja com a regra ligada (lista do super admin + coluna escolhida: a mesma conta da funcao que diz se a regra esta ativa); sem isso, a unica mudanca visivel e UMA chamada extra que devolve '{}'.
-- O QUE FAZ:
--   * REDEFINE 3 RPCs que o navegador chama, com as mesmas duas linhas do Salvar do Sheet (foto de ANTES do card e conferencia DEPOIS da gravacao):
--       salvar_modelo_servico_mo: SEMPRE confere (e o caminho da M.O. nos cartoes do Produto Acabado e Importado; a M.O. do card novo vai pela porta propria, abaixo).
--       salvar_modelo_bom e salvar_colaboradores_iniciais: so confere se o card JA tem linha (BOM: em tecidos, aviamentos ou grades; equipe: na equipe). Card ainda sem linhas = passo de criacao, passa; card com linhas = edicao, leva a trava.
--       Nenhuma das 3 muda de comportamento para o card novo. So o card DESTA loja entra na foto de antes (o mesmo filtro de cada gravacao; quem administra todas as lojas onde a gravacao ja deixa); o super admin leva a trava (C14).
--   * A M.O. e a equipe tomam a CHAVE do card (a mesma que a gravacao toma logo depois) ANTES da foto, que trava a linha do card: a ordem unica de travas (card, depois CAD, depois linha de modelos) do Salvar do Sheet.
--     Sem isso a foto travaria a linha antes da chave e um Salvar do Sheet ao mesmo tempo (chave, depois linha) poderia dar deadlock. O BOM e a grade nao tomam a chave (a gravacao deles tambem nao toma).
--   * CRIA 3 RPCs de CRIACAO, que NAO conferem obrigatorios e chamam as mesmas gravacoes de sempre (so authenticated; so a propria loja):
--       salvar_modelo_servico_mo_inicial(_modelo_id, _linhas): mesmas conferencias de modulo e de permissao da irma; card de outra loja = P0002 nao_encontrado: modelo; card que ja tem linha de M.O. = P0001 mo_inicial_ja_existe.
--         O Sheet a chama logo depois do INSERT do card novo (a troca no cliente e da Task 9).
--       salvar_grade_revenda_inicial(_modelo_id, _grades, _rev_base): mesmas conferencias de modulo, pagina e posse da irma; card que ja tem linha de grade = P0001 grade_inicial_ja_existe. Hoje o ramo do cliente que a
--         usara nao e alcancado (a grade so aparece depois do produto vinculado): fica pronta para o E4 (card nasce no Desenvolvimento).
--       salvar_card_planejamento_inicial(<os 11 argumentos do Salvar do Sheet>): a porta do DUPLICAR, ESTREITA e de USO UNICO. Recusas, nesta ordem: card de outra loja = P0002; card comprado (Produto Acabado ou Importado: o mesmo
--         teste de comprado do conferente) = card_inicial_so_fabricado; _header diferente de vazio, ou qualquer de _cad, _mo, _grade_revenda, _revisao, _colaboradores, ou _flags nao vazio = card_inicial_so_bom (a porta aceita SO o
--         BOM e os insumos); _bom sem nenhuma linha (soma de tecidos, aviamentos e grades; o que nao e lista conta 0) = card_inicial_exige_bom; card que ja tem linha em tecidos, aviamentos ou grades = card_inicial_ja_existe.
--         Como a chamada aceita cria pelo menos 1 linha numa das 3 tabelas, a 2a chamada sempre cai em ja_existe: a porta nao se repete (depois da chamada o conferir de novo desfaz tudo se nada ficou). Insumos e equipe ficam de fora da
--         guarda de proposito: o card novo pode ja te-los recebido antes. Passadas as recusas, liga a GUC app.obrig_criacao = id do card (de transacao; so e escrita aqui; o navegador nao tem como chamar a funcao que a escreve; mesmo
--         padrao do app.explosao_sistema), chama o Salvar do Sheet com os mesmos argumentos (que faz as proprias conferencias de login, modulo e pagina) e limpa a GUC antes de devolver o resultado. O conferente de antes ignora o card
--         que esta nessa GUC; qualquer outro card segue conferido. Antes das recusas ela repete login, modulo e pagina do Salvar, para ninguem descobrir o estado de um card sem poder edita-lo.
--         A guarda de BOM e escrita aqui com as 3 tabelas e NAO copia a conta da excecao do BOM inicial (a de 20261119100000), que so olha tecidos e aviamentos.
-- app.kanban_sistema: o conferente (posicoes de ANTES) nao replica o ramo do gate de status que devolve o status gravado quando essa GUC vale auto, config ou restauracao. Nenhuma das 6 funcoes roda sob ela: nenhuma
--   funcao do banco as chama (so o navegador, numa transacao propria, onde a GUC e vazia; a porta do Duplicar e uma funcao do banco que chama o Salvar do Sheet, mas so o navegador chama a porta). Conferido pelo teste kanban_sistema_vazio_3c.
-- GUARDAS: cada uma das 3 redefinidas so entra se o md5 vivo for o ANTES (o texto da S3c para a M.O. e o BOM, de 20261101160000; o de 20261203110000 para a equipe) ou o DEPOIS (esta migration); a 995000 e a 995500 precisam estar
--   aplicadas; as 3 portas, se ja existirem, so aceitam o texto DEPOIS ou o de recusa do _down; sobrecarga estranha recusa.
-- DEPENDE DE: 995000 (os dois helpers) e 995500. Nenhuma trava de tabela (so CREATE OR REPLACE e CREATE FUNCTION): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> 995000 -> 995500 -> 995700 -> ... SITE. As seguintes CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231995700_obrig_portas_criacao_down.sql (devolve os 3 textos de ANTES e deixa as 3 portas recusando com porta_inicial_indisponivel: a tela do deploy revertido nao as chama) e, opcional e em
--   horario calmo, supabase/rollback/20261231995700_obrig_portas_criacao_down_drop.sql (apaga as 3 portas). O _down tem de sair ANTES do _down_drop da 995000: enquanto os 3 wrappers citarem os helpers a 995000 nao os apaga.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_modelo_servico_mo(uuid,jsonb)
--       ANTES  3afb7fd75fdf4c8e12751d804b2861b1
--       DEPOIS 156375dc6288bb853c49b7cb18db186d
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  42d05bcf0f41a517ab73c7beb37d5c99
--       DEPOIS 9825a7744752b819808c8a011685faf4
--   public.salvar_colaboradores_iniciais(uuid,jsonb)
--       ANTES  b4c4971b9e0090994641704b34316b6c
--       DEPOIS 3a0452f78b6159cbb3cd0975d7d39fcd
--   public.salvar_modelo_servico_mo_inicial(uuid,jsonb) (nova)
--       DEPOIS fab4b221a929aa5f925a1ea9f4411c12
--       RECUSA (texto do _down) 52d4f02992d642aba54705dd41cf0efe
--   public.salvar_grade_revenda_inicial(uuid,jsonb,integer) (nova)
--       DEPOIS e288b9b549717f266ed564c245dc97e1
--       RECUSA (texto do _down) c960ed0c1e7f29ba9d00b32850d5327c
--   public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) (nova)
--       DEPOIS d1c4b35c711e6953de7d50ae7ab40075
--       RECUSA (texto do _down) 871541004051bad1cbee688e68635f86
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._obrig_antes(uuid[])') IS NULL OR to_regprocedure('public._obrig_depois(jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'obrig9957_dep: a 20261231995000_obrig_trava_rpcs precisa estar aplicada antes (o conferente nao existe)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_produto_acabado' AND p.prosrc ~ '_obrig_antes') <> 2 THEN
    RAISE EXCEPTION 'obrig9957_dep: a 20261231995500_obrig_trava_pa_pi precisa estar aplicada antes' USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo', 'salvar_modelo_bom', 'salvar_colaboradores_iniciais')) <> 3
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')) > 3 THEN
    RAISE EXCEPTION 'obrig9957_fn: as RPCs nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1', '156375dc6288bb853c49b7cb18db186d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99', '9825a7744752b819808c8a011685faf4'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c', '3a0452f78b6159cbb3cd0975d7d39fcd')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9957_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 3 portas, se ja existem (ida repetida ou depois do _down): so o texto DEPOIS ou o de recusa
  FOR r IN SELECT x.sig, x.depois, x.recusa FROM (VALUES
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', 'fab4b221a929aa5f925a1ea9f4411c12', '52d4f02992d642aba54705dd41cf0efe'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', 'e288b9b549717f266ed564c245dc97e1', 'c960ed0c1e7f29ba9d00b32850d5327c'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd1c4b35c711e6953de7d50ae7ab40075', '871541004051bad1cbee688e68635f86')
    ) AS x(sig, depois, recusa) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.recusa THEN
        RAISE EXCEPTION 'obrig9957_fn: % com texto inesperado (md5 %) - outra mudanca por cima', r.sig, v USING ERRCODE = 'P0001';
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
DECLARE
  v_obrig jsonb := '{}'::jsonb;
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
  -- [obrig 3C] campos obrigatorios: a M.O. confere SEMPRE (o passo de criacao do card novo e a RPC irma, que nao confere). So o card DESTA loja entra na foto de antes (o mesmo filtro da gravacao).
  -- A chave do card vem ANTES da foto, que trava a linha do card: a ordem unica de travas (card, depois CAD, depois linha) e a mesma do Salvar do Sheet.
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = public.get_user_tenant_id()) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _linhas);
  PERFORM public._obrig_depois(v_obrig);
END $function$;

-- public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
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
  -- [obrig 3C] campos obrigatorios: card que JA tem linha em tecidos, aviamentos ou grades = edicao, leva a trava; card ainda sem linhas = passo de criacao, passa (criar card nao passa pela trava).
  -- So o card DESTA loja (ou de quem administra todas, como a gravacao) entra na foto de antes.
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id) THEN
    v_obrig := public._obrig_antes(ARRAY(SELECT m.id FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())));
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig);
END $function$;

-- public.salvar_colaboradores_iniciais(uuid,jsonb)
CREATE OR REPLACE FUNCTION public.salvar_colaboradores_iniciais(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- [obrig 3C] campos obrigatorios: card que JA tem equipe = edicao, leva a trava; card ainda sem equipe = passo de criacao, passa. So o card DESTA loja (ou de quem administra todas, como a gravacao).
  -- A chave do card vem ANTES da foto, que trava a linha do card: a ordem unica de travas (card, depois CAD, depois linha) e a mesma do Salvar do Sheet.
  IF EXISTS (SELECT 1 FROM public.modelo_colaboradores WHERE modelo_id = _modelo_id)
     AND EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  -- posse do card, validacao e gravacao ficam no _core (mesmo caminho do Salvar do card)
  PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _linhas);
  PERFORM public._obrig_depois(v_obrig);
END
$function$;

-- public.salvar_modelo_servico_mo_inicial(uuid,jsonb) (nova)
CREATE OR REPLACE FUNCTION public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- [obrig 3C] porta de CRIACAO da M.O.: a primeira gravacao da M.O. do card novo (o que o Sheet faz logo depois de inserir o card). Nao confere campos obrigatorios (criar card nao passa pela trava).
  -- As mesmas conferencias de modulo e de permissao da RPC irma; so o card DESTA loja; so o card que ainda NAO tem nenhuma linha de M.O. (nunca apaga nem soma). A chave do card vem antes de olhar as linhas.
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.user_can_edit('criacao_planejamento') AND public._pode_ver_custos()) THEN
    RAISE EXCEPTION 'mao_obra_sem_permissao: editar criacao_planejamento e ver custos' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = public.get_user_tenant_id()) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  IF EXISTS (SELECT 1 FROM public.modelo_servico_mo x WHERE x.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'mo_inicial_ja_existe' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _linhas);
END
$function$;

-- public.salvar_grade_revenda_inicial(uuid,jsonb,integer) (nova)
CREATE OR REPLACE FUNCTION public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- [obrig 3C] porta de CRIACAO da grade da revenda: a primeira gravacao da grade do card novo do Produto Acabado. Nao confere campos obrigatorios (criar card nao passa pela trava).
  -- As mesmas conferencias de modulo, de pagina e de posse da RPC irma (a loja de quem chama, ou quem administra todas); so o card que ainda NAO tem nenhuma linha de grade.
  -- A linha do card fica travada antes de olhar as linhas, para duas chamadas ao mesmo tempo nao gravarem as duas.
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Modulo Produto Acabado (Revenda) nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'grade_inicial_ja_existe' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
END
$function$;

-- public.salvar_card_planejamento_inicial(...) (nova)
CREATE OR REPLACE FUNCTION public.salvar_card_planejamento_inicial(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_origem text;
  v_soma integer := 0;
  v_res jsonb;
BEGIN
  -- [obrig 3C] porta do DUPLICAR: ESTREITA e de USO UNICO. Grava o BOM completo (e os insumos) de um card fabricado que acabou de nascer, sem conferir campos obrigatorios (criar card nao passa pela trava).
  -- So aceita o que o Duplicar manda: o BOM e os insumos. Qualquer outro bloco, ou um cabecalho nao vazio, recusa; e so passa o card que ainda NAO tem nenhuma linha de BOM, de modo que a 2a chamada sempre recusa.
  -- O cartao fica isento so DENTRO desta chamada: a GUC e de transacao, so e escrita aqui (o navegador nao tem como chamar a funcao que a escreve) e e limpa antes de devolver.
  -- login, modulo e pagina primeiro (como o Salvar do Sheet): ninguem descobre o estado de um card sem poder editar
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- JSON null vale como bloco ausente (como no Salvar do Sheet)
  _header := NULLIF(_header, 'null'::jsonb);
  _bom := NULLIF(_bom, 'null'::jsonb);
  _etiquetas := NULLIF(_etiquetas, 'null'::jsonb);
  _cad := NULLIF(_cad, 'null'::jsonb);
  _mo := NULLIF(_mo, 'null'::jsonb);
  _grade_revenda := NULLIF(_grade_revenda, 'null'::jsonb);
  _revisao := NULLIF(_revisao, 'null'::jsonb);
  _flags := NULLIF(_flags, 'null'::jsonb);
  _colaboradores := NULLIF(_colaboradores, 'null'::jsonb);
  -- 1. posse (a mesma do Salvar do Sheet: a loja de quem chama, ou quem administra todas)
  SELECT m.origem INTO v_origem
    FROM public.modelos m
   WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- a chave do card (a 1a da ordem unica de travas) vem antes de olhar as linhas: duas chamadas ao mesmo tempo nao passam as duas
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  -- 2. so card fabricado (o Duplicar de comprado nao passa por aqui)
  IF coalesce(v_origem, 'interno') IN ('revenda', 'importado') THEN
    RAISE EXCEPTION 'card_inicial_so_fabricado' USING ERRCODE = 'P0001';
  END IF;
  -- 3. so o BOM e os insumos
  IF (_header IS NOT NULL AND _header <> '{}'::jsonb)
     OR _cad IS NOT NULL OR _mo IS NOT NULL OR _grade_revenda IS NOT NULL OR _revisao IS NOT NULL OR _colaboradores IS NOT NULL
     OR (_flags IS NOT NULL AND _flags <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'card_inicial_so_bom' USING ERRCODE = 'P0001';
  END IF;
  -- 4. o BOM tem de trazer pelo menos 1 linha (tecidos, aviamentos ou grades; o que nao for lista conta 0)
  IF jsonb_typeof(_bom) = 'object' THEN
    v_soma := CASE WHEN jsonb_typeof(_bom -> 'tecidos') = 'array' THEN jsonb_array_length(_bom -> 'tecidos') ELSE 0 END
            + CASE WHEN jsonb_typeof(_bom -> 'aviamentos') = 'array' THEN jsonb_array_length(_bom -> 'aviamentos') ELSE 0 END
            + CASE WHEN jsonb_typeof(_bom -> 'grades') = 'array' THEN jsonb_array_length(_bom -> 'grades') ELSE 0 END;
  END IF;
  IF v_soma = 0 THEN
    RAISE EXCEPTION 'card_inicial_exige_bom' USING ERRCODE = 'P0001';
  END IF;
  -- 5. uso unico: card que ja tem linha em tecidos, aviamentos ou grades nao passa (insumos e equipe ficam de fora de proposito: o card novo pode te-los recebido antes)
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'card_inicial_ja_existe' USING ERRCODE = 'P0001';
  END IF;
  -- 6. o card fica isento so nesta chamada
  PERFORM set_config('app.obrig_criacao', _modelo_id::text, true);
  v_res := public.salvar_card_planejamento(_modelo_id, _header, _rev_base, _bom, _etiquetas, _cad, _mo, _grade_revenda, _revisao, _flags, _colaboradores);
  PERFORM set_config('app.obrig_criacao', '', true);
  -- a chamada aceita tem de criar pelo menos 1 linha (se o BOM foi descartado, desfaz tudo)
  IF NOT (EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
          OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
          OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id)) THEN
    RAISE EXCEPTION 'card_inicial_exige_bom' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_res;
END
$function$;

-- ACL: so o navegador autenticado chama as 3 portas (nem anon nem PUBLIC); os 3 wrappers redefinidos mantem o ACL (CREATE OR REPLACE)
REVOKE EXECUTE ON FUNCTION public.salvar_modelo_servico_mo_inicial(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_modelo_servico_mo_inicial(uuid, jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.salvar_grade_revenda_inicial(uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_grade_revenda_inicial(uuid, jsonb, integer) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.salvar_card_planejamento_inicial(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_card_planejamento_inicial(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) TO authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '156375dc6288bb853c49b7cb18db186d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '9825a7744752b819808c8a011685faf4'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', '3a0452f78b6159cbb3cd0975d7d39fcd'),
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', 'fab4b221a929aa5f925a1ea9f4411c12'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', 'e288b9b549717f266ed564c245dc97e1'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd1c4b35c711e6953de7d50ae7ab40075')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9957_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    -- so o navegador autenticado chama: sem anon e sem PUBLIC
    IF NOT has_function_privilege('authenticated', r.sig, 'EXECUTE') OR has_function_privilege('anon', r.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
      RAISE EXCEPTION 'obrig9957_pos: a ACL de % ficou errada', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- cada wrapper cita a foto de antes e a conferencia exatamente uma vez; as 3 portas nao citam nenhuma
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo', 'salvar_modelo_bom', 'salvar_colaboradores_iniciais')
                AND ((length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_antes(', ''))) <> length('public._obrig_antes(')
                  OR (length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_depois(', ''))) <> length('public._obrig_depois('))) THEN
    RAISE EXCEPTION 'obrig9957_pos: o antes e o depois do conferente nao entraram exatamente uma vez em cada RPC' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND p.proname IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial') AND p.prosrc ~ '_obrig_(antes|depois)') THEN
    RAISE EXCEPTION 'obrig9957_pos: uma porta de criacao cita o conferente' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
