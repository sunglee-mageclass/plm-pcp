-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 3C do plano: a TRAVA na M.O., no BOM, na equipe e nos insumos do card, e as 3 PORTAS DE CRIACAO (o passo de criacao do card NOVO nao passa pela trava, C13).
-- Tudo vale so para a loja com a regra ligada (lista do super admin + coluna escolhida: a mesma conta da funcao que diz se a regra esta ativa); sem isso, a unica mudanca visivel e UMA chamada extra que devolve '{}'.
-- REGRA DO DONO (rodada de correcao 1, achado I-1): "a partir da coluna onde os campos sao obrigatorios, nada salva com obrigatorio vazio, sem excecao". A isencao da C13 vale SO para o card que ACABOU DE NASCER, e quem diz isso e um
--   MARCADOR DE CRIACAO escrito so pelo servidor (nunca o navegador, nunca "a tabela filha esta vazia"):
--   * 2 colunas novas em modelos, anulaveis e SEM DEFAULT (so catalogo): obrig_criacao_ate timestamptz e obrig_criacao_por uuid.
--   * gatilho BEFORE INSERT (ultimo da ordem alfabetica): grava now() + 10 minutos e auth.uid() e IGNORA o que o navegador mandar; sem login (auth.uid() NULL: gravacao do proprio servidor) as duas ficam NULL.
--     gatilho BEFORE UPDATE: SEMPRE devolve os valores antigos (NEW := OLD nas 2 colunas): ninguem muda o marcador depois. authenticated tem o privilegio de coluna (tabela inteira), mas o gatilho vence de qualquer jeito.
--   * o marcador VALE so com obrig_criacao_ate > now() E obrig_criacao_por = auth.uid() (quem criou, dentro da janela). Card antigo e card criado pelo servidor ficam NULL e NUNCA valem.
--   * SEM marcador valido a porta NAO recusa so por isso: faz a MESMA conferencia da RPC irma (foto de antes e conferencia depois). Card antigo sem pendencia grava; card antigo com obrigatorio vazio recebe a mesma recusa da irma.
-- O QUE FAZ:
--   * REDEFINE 4 RPCs que o navegador chama, com as mesmas duas linhas do Salvar do Sheet (foto de ANTES do card e conferencia DEPOIS da gravacao):
--       salvar_modelo_servico_mo: SEMPRE confere (e o caminho da M.O. nos cartoes do Produto Acabado e Importado; a M.O. do card novo vai pela porta propria, abaixo). Texto igual ao da 1a versao desta migration.
--       salvar_modelo_bom e salvar_colaboradores_iniciais: o ramo "card sem linhas" so passa (= passo de criacao) COM o marcador valido; card que JA tem linha (BOM: em tecidos, aviamentos ou grades; equipe: na equipe) = edicao, leva a trava.
--       salvar_insumos_iniciais (a RPC dos insumos do card novo; a tela so a chama logo depois do INSERT do card: criar card e "criar varios cards"): so passa SEM conferir com o marcador valido; sem ele confere como as irmas.
--       So o card DESTA loja entra na foto de antes (o mesmo filtro de cada gravacao; quem administra todas as lojas onde a gravacao ja deixa); o super admin leva a trava (C14).
--   * ORDEM DE TRAVAS (fecha o achado M-2): nas 4 RPCs e nas 3 portas, a CHAVE do card (a mesma que o Salvar do Sheet toma primeiro) vem ANTES de ler "ja tem linha", antes de ler o marcador e antes da foto, que trava a linha do card:
--     chave do card, depois (CAD), depois linha de modelos, a ordem unica do Salvar do Sheet. Duas primeiras gravacoes ao mesmo tempo nao passam as duas: a 2a ve as linhas da 1a e confere.
--   * CRIA 3 RPCs de CRIACAO, que NAO conferem obrigatorios com o marcador valido e chamam as mesmas gravacoes de sempre (so authenticated; so a propria loja):
--       salvar_modelo_servico_mo_inicial(_modelo_id, _linhas): mesmas conferencias de modulo e de permissao da irma; card de outra loja = P0002 nao_encontrado: modelo; card que ja tem linha de M.O. = P0001 mo_inicial_ja_existe.
--         O Sheet a chama logo depois do INSERT do card novo (a troca no cliente e da Task 9).
--       salvar_grade_revenda_inicial(_modelo_id, _grades, _rev_base): mesmas conferencias de modulo, pagina e posse da irma; card que ja tem linha de grade = P0001 grade_inicial_ja_existe. Sem marcador valido confere como a irma
--         (trava dura da Lista tipo Excel). Hoje o ramo do cliente que a usara nao e alcancado (a grade so aparece depois do produto vinculado): fica pronta para o E4 (card nasce no Desenvolvimento).
--       salvar_card_planejamento_inicial(<os 11 argumentos do Salvar do Sheet>): a porta do DUPLICAR, ESTREITA e de USO UNICO. Recusas, nesta ordem: card de outra loja = P0002; card comprado (Produto Acabado ou Importado: o mesmo
--         teste de comprado do conferente) = card_inicial_so_fabricado; _header diferente de vazio, ou qualquer de _cad, _mo, _grade_revenda, _revisao, _colaboradores, ou _flags nao vazio = card_inicial_so_bom (a porta aceita SO o
--         BOM e os insumos); _bom sem nenhuma linha (soma de tecidos, aviamentos e grades; o que nao e lista conta 0) = card_inicial_exige_bom; card que ja tem linha em tecidos, aviamentos ou grades = card_inicial_ja_existe.
--         Como a chamada aceita cria pelo menos 1 linha numa das 3 tabelas, a 2a chamada sempre cai em ja_existe: a porta nao se repete (depois da chamada o conferir de novo desfaz tudo se nada ficou). Insumos e equipe ficam de fora da
--         guarda de proposito: o card novo pode ja te-los recebido antes. Passadas as recusas, SO com o marcador valido liga a GUC app.obrig_criacao = id do card (de transacao; so e escrita aqui; o navegador nao tem como chamar a funcao
--         que a escreve; mesmo padrao do app.explosao_sistema), chama o Salvar do Sheet com os mesmos argumentos (que faz as proprias conferencias de login, modulo e pagina) e limpa a GUC antes de devolver o resultado. O conferente
--         de antes ignora o card que esta nessa GUC; sem o marcador a GUC fica vazia e o proprio Salvar confere o card como qualquer outro (um card antigo sem BOM, com insumos, nao troca os insumos com obrigatorio vazio).
--         Antes das recusas ela repete login, modulo e pagina do Salvar, para ninguem descobrir o estado de um card sem poder edita-lo.
--         A guarda de BOM e escrita aqui com as 3 tabelas e NAO copia a conta da excecao do BOM inicial (a de 20261119100000), que so olha tecidos e aviamentos.
-- app.kanban_sistema: o conferente (posicoes de ANTES) nao replica o ramo do gate de status que devolve o status gravado quando essa GUC vale auto, config ou restauracao. Nenhuma das 7 funcoes roda sob ela: nenhuma
--   funcao do banco as chama (so o navegador, numa transacao propria, onde a GUC e vazia; a porta do Duplicar e uma funcao do banco que chama o Salvar do Sheet, mas so o navegador chama a porta). Conferido pelo teste kanban_sistema_vazio_3c.
-- GUARDAS: cada uma das 4 redefinidas so entra se o md5 vivo for o ANTES (o texto da S3c para a M.O. e o BOM, de 20261101160000; o de 20261203110000 para a equipe; o da 20261231410000 para os insumos) ou o DEPOIS (esta migration); a 995000
--   e a 995500 precisam estar aplicadas; as 3 portas, se ja existirem, so aceitam o texto DEPOIS ou o de recusa do _down; a funcao do gatilho so aceita o DEPOIS ou o NEUTRO do _down; as colunas, se ja existem, tem de ter o tipo certo;
--   sobrecarga estranha recusa.
-- DEPENDE DE: 995000 (os dois helpers) e 995500. TRAVA: ADD COLUMN (2 colunas sem DEFAULT: so catalogo) e CREATE TRIGGER pegam trava forte em public.modelos (a tabela mais lida do app) ate o COMMIT: HORARIO CALMO. lock_timeout 1500 ms e
--   ate 3 tentativas dentro do proprio arquivo (1 s entre elas): 55P03 = NADA mudou, e so rodar de novo. NAO toca auth/storage/realtime. Reaplicar com tudo no lugar nao toma trava nenhuma (cada passo so age se falta).
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> 995000 -> 995500 -> 995700 -> ... SITE. As seguintes CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231995700_obrig_portas_criacao_down.sql (devolve os 4 textos de ANTES, deixa as 3 portas recusando com porta_inicial_indisponivel e deixa a funcao do gatilho SO protegendo: nenhum marcador novo e
--   emitido e ninguem forja um; colunas e gatilhos FICAM) e, opcional e em horario calmo, supabase/rollback/20261231995700_obrig_portas_criacao_down_drop.sql (so passa DEPOIS do _down: os 4 textos no ANTES e nenhuma funcao citando o
--   marcador; apaga as 3 portas, os 2 gatilhos, a funcao do gatilho e as 2 colunas). O _down tem de sair ANTES do _down_drop da 995000: enquanto os wrappers citarem os helpers a 995000 nao os apaga.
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
--       ANTES  fc4bfee5ccb47165b5d88116a6458c66 (o texto da 20261231410000, igual na copia local e na producao)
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
--   public.fn_modelo_obrig_criacao() (nova; funcao dos 2 gatilhos trg_zz_obrig_criacao_ins e trg_zz_obrig_criacao_upd)
--       DEPOIS 0e9254be7abba38d0ceedf52b3259731
--       NEUTRO (texto do _down: nao emite marcador, nao deixa mudar) e3954e33d6e72a6cd505b9e3ff6183aa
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
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo', 'salvar_modelo_bom', 'salvar_colaboradores_iniciais', 'salvar_insumos_iniciais')) <> 4
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial', 'fn_modelo_obrig_criacao')) > 4 THEN
    RAISE EXCEPTION 'obrig9957_fn: as RPCs nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1', '156375dc6288bb853c49b7cb18db186d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99', 'ecd24d9a56e543d4a9588cf68c3c248a'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c', '53749b772108260ce54118b77a0a0eea'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'fc4bfee5ccb47165b5d88116a6458c66', 'ec246b78985e17c6c686fa89a007a555')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9957_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 3 portas e a funcao do gatilho, se ja existem (ida repetida ou depois do _down): so o texto DEPOIS ou o de recusa/neutro
  FOR r IN SELECT x.sig, x.depois, x.recusa FROM (VALUES
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', '70fd30af5bfc8f112c529b698d2736c0', '52d4f02992d642aba54705dd41cf0efe'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', '6aa7dcfb2bf754e404f4b0233c55bbb7', 'c960ed0c1e7f29ba9d00b32850d5327c'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'dd7c7501baa73b7cf0c7dc8b44ac8d45', '871541004051bad1cbee688e68635f86'),
      ('public.fn_modelo_obrig_criacao()', '0e9254be7abba38d0ceedf52b3259731', 'e3954e33d6e72a6cd505b9e3ff6183aa')
    ) AS x(sig, depois, recusa) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.recusa THEN
        RAISE EXCEPTION 'obrig9957_fn: % com texto inesperado (md5 %) - outra mudanca por cima', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- as colunas, se ja existem, com o tipo certo
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
               AND ((column_name = 'obrig_criacao_ate' AND data_type <> 'timestamp with time zone') OR (column_name = 'obrig_criacao_por' AND data_type <> 'uuid'))) THEN
    RAISE EXCEPTION 'obrig9957_dep: modelos.obrig_criacao_ate/obrig_criacao_por ja existem com tipo diferente do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- (1) as 2 colunas do marcador (so mexe na tabela se algo falta; sem DEFAULT: so catalogo)
DO $colunas$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('obrig_criacao_ate', 'obrig_criacao_por')) < 2 THEN
        ALTER TABLE public.modelos
          ADD COLUMN IF NOT EXISTS obrig_criacao_ate timestamptz,
          ADD COLUMN IF NOT EXISTS obrig_criacao_por uuid;
      END IF;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'obrig9957_trava: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$colunas$;

COMMENT ON COLUMN public.modelos.obrig_criacao_ate IS 'Campos obrigatorios: ate quando o card recem-criado fica isento da trava nos passos de criacao (now() + 10 minutos no INSERT; NULL = card antigo ou criado pelo servidor). Escrita so pelo gatilho: o navegador nao muda.';
COMMENT ON COLUMN public.modelos.obrig_criacao_por IS 'Campos obrigatorios: quem criou o card (auth.uid() no INSERT; NULL = card antigo ou criado pelo servidor). So esse usuario, dentro da janela, usa a isencao. Escrita so pelo gatilho.';

-- (2) a funcao dos gatilhos do marcador (INVOKER, como a do Lacrado: o criterio e auth.uid())
CREATE OR REPLACE FUNCTION public.fn_modelo_obrig_criacao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- [obrig 3C] marcador de criacao: escrito SO pelo servidor. No INSERT: janela de 10 minutos e o autor (auth.uid()); sem login (gravacao do proprio servidor) as duas colunas ficam NULL e o card nunca ganha a isencao.
  -- No UPDATE: devolve sempre os valores antigos. O que o navegador mandar nas 2 colunas e ignorado.
  IF TG_OP = 'INSERT' THEN
    NEW.obrig_criacao_ate := CASE WHEN auth.uid() IS NULL THEN NULL ELSE now() + interval '10 minutes' END;
    NEW.obrig_criacao_por := auth.uid();
  ELSE
    NEW.obrig_criacao_ate := OLD.obrig_criacao_ate;
    NEW.obrig_criacao_por := OLD.obrig_criacao_por;
  END IF;
  RETURN NEW;
END
$function$;

-- public.salvar_modelo_servico_mo(uuid,jsonb) (texto da 1a versao desta migration: a M.O. confere SEMPRE)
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
  -- [obrig 3C] campos obrigatorios: so o card DESTA loja (ou de quem administra todas, como a gravacao) entra na foto de antes. A chave do card vem ANTES de olhar as linhas e o marcador (ordem unica de travas).
  -- Card que JA tem linha em tecidos, aviamentos ou grades = edicao, leva a trava; card sem linhas = passo de criacao, passa SO com o marcador de criacao valido (criado agora, por quem chama).
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id)
       OR NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
      v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
    END IF;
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
  -- [obrig 3C] campos obrigatorios: so o card DESTA loja (ou de quem administra todas, como a gravacao) entra na foto de antes. A chave do card vem ANTES de olhar a equipe e o marcador, e da foto, que trava a linha do card
  -- (ordem unica de travas, a mesma do Salvar do Sheet). Card que JA tem equipe = edicao, leva a trava; card sem equipe = passo de criacao, passa SO com o marcador de criacao valido (criado agora, por quem chama).
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    IF EXISTS (SELECT 1 FROM public.modelo_colaboradores WHERE modelo_id = _modelo_id)
       OR NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
      v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
    END IF;
  END IF;
  -- posse do card, validacao e gravacao ficam no _core (mesmo caminho do Salvar do card)
  PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _linhas);
  PERFORM public._obrig_depois(v_obrig);
END
$function$;

-- public.salvar_insumos_iniciais(uuid,jsonb): o texto da 20261231410000 mais 3 pontos [obrig 3C] (a chave do card antes da busca com FOR UPDATE; a foto de antes sem o marcador valido; a conferencia depois do INSERT)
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
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- [obrig 3C] campos obrigatorios: a CHAVE do card vem ANTES da busca com FOR UPDATE e de olhar as linhas e o marcador (ordem unica de travas do Salvar do Sheet: chave do card, depois linha). So o card DESTA loja.
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = public.get_user_tenant_id()) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  END IF;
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
  -- [obrig 3C] campos obrigatorios: so o card RECEM-CRIADO por quem chama (marcador de criacao valido) grava os insumos sem conferir; sem o marcador valido confere como as RPCs irmas (foto de antes e conferencia depois do INSERT).
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
  SELECT v_tenant, _modelo_id, u.e, u.c, u.o::integer, u.q, u.l, 0
    FROM unnest(v_es, v_cs, v_qs, v_ls) WITH ORDINALITY AS u(e, c, q, l, o)
   ORDER BY u.o;
  PERFORM public._obrig_depois(v_obrig);
  RETURN cardinality(v_es);
END;
$function$;

-- public.salvar_modelo_servico_mo_inicial(uuid,jsonb) (nova)
CREATE OR REPLACE FUNCTION public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  -- [obrig 3C] porta de CRIACAO da M.O.: a primeira gravacao da M.O. do card novo (o que o Sheet faz logo depois de inserir o card). So o card RECEM-CRIADO por quem chama (marcador de criacao valido) passa sem conferir campos obrigatorios;
  -- sem o marcador valido confere como a RPC irma (um card antigo sem pendencia grava; com obrigatorio vazio e recusado com a mesma mensagem).
  -- As mesmas conferencias de modulo e de permissao da RPC irma; so o card DESTA loja; so o card que ainda NAO tem nenhuma linha de M.O. (nunca apaga nem soma). A chave do card vem antes de olhar as linhas e o marcador.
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
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _linhas);
  PERFORM public._obrig_depois(v_obrig);
END
$function$;

-- public.salvar_grade_revenda_inicial(uuid,jsonb,integer) (nova)
CREATE OR REPLACE FUNCTION public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  -- [obrig 3C] porta de CRIACAO da grade da revenda: a primeira gravacao da grade do card novo do Produto Acabado. So o card RECEM-CRIADO por quem chama (marcador de criacao valido) passa sem conferir campos obrigatorios;
  -- sem o marcador valido confere como a RPC irma (trava dura da Lista tipo Excel: o segundo argumento false).
  -- As mesmas conferencias de modulo, de pagina e de posse da RPC irma (a loja de quem chama, ou quem administra todas); so o card que ainda NAO tem nenhuma linha de grade.
  -- A chave do card vem antes de olhar as linhas e o marcador, e a linha do card fica travada em seguida, para duas chamadas ao mesmo tempo nao gravarem as duas.
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Modulo Produto Acabado (Revenda) nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'grade_inicial_ja_existe' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig, false);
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
  -- O card fica isento so DENTRO desta chamada e so com o marcador de criacao valido (criado agora, por quem chama): a GUC e de transacao, so e escrita aqui (o navegador nao tem como chamar a funcao que a escreve)
  -- e e limpa antes de devolver. Sem o marcador a GUC fica vazia e o Salvar do Sheet confere o card como qualquer outro.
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
  -- a chave do card (a 1a da ordem unica de travas) vem antes de olhar as linhas e o marcador: duas chamadas ao mesmo tempo nao passam as duas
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
  -- 6. o card fica isento so nesta chamada, e so com o marcador de criacao valido
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
    PERFORM set_config('app.obrig_criacao', _modelo_id::text, true);
  END IF;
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

-- (3) os 2 gatilhos do marcador: os ULTIMOS da ordem alfabetica (vencem qualquer outro). Guarda DEFINITION-AWARE (tgtype 7 = BEFORE INSERT e 19 = BEFORE UPDATE, FOR EACH ROW); sem DROP TRIGGER na ida.
DO $trg$
DECLARE
  r record;
  v_existe boolean;
  v_ok boolean;
  v_lt text := current_setting('lock_timeout', true);
  v_tent int;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('trg_zz_obrig_criacao_ins', 7, 'INSERT'), ('trg_zz_obrig_criacao_upd', 19, 'UPDATE')) AS x(nome, tipo, ev) LOOP
    SELECT
      EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = r.nome AND NOT tgisinternal),
      EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = r.nome AND NOT tgisinternal
                AND tgenabled = 'O' AND tgfoid = 'public.fn_modelo_obrig_criacao()'::regprocedure AND tgtype = r.tipo AND tgnargs = 0)
      INTO v_existe, v_ok;
    IF v_ok THEN
      CONTINUE;
    END IF;
    IF v_existe THEN
      RAISE EXCEPTION 'obrig9957_dep: % existe divergente (desabilitado ou outra funcao/evento) - rode o _down_drop e reaplique a ida em horario calmo', r.nome USING ERRCODE = 'P0001';
    END IF;
    v_tent := 0;
    LOOP
      v_tent := v_tent + 1;
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        IF r.ev = 'INSERT' THEN
          CREATE TRIGGER trg_zz_obrig_criacao_ins BEFORE INSERT ON public.modelos FOR EACH ROW EXECUTE FUNCTION public.fn_modelo_obrig_criacao();
        ELSE
          CREATE TRIGGER trg_zz_obrig_criacao_upd BEFORE UPDATE ON public.modelos FOR EACH ROW EXECUTE FUNCTION public.fn_modelo_obrig_criacao();
        END IF;
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        EXIT;
      EXCEPTION WHEN lock_not_available THEN
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        IF v_tent >= 3 THEN
          RAISE EXCEPTION 'obrig9957_trava: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
        END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END LOOP;
END
$trg$;

-- ACL: so o navegador autenticado chama as 3 portas (nem anon nem PUBLIC); os 4 wrappers redefinidos mantem o ACL (CREATE OR REPLACE). A funcao dos gatilhos nao e chamavel por ninguem (o gatilho dispara sem EXECUTE).
REVOKE EXECUTE ON FUNCTION public.salvar_modelo_servico_mo_inicial(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_modelo_servico_mo_inicial(uuid, jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.salvar_grade_revenda_inicial(uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_grade_revenda_inicial(uuid, jsonb, integer) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.salvar_card_planejamento_inicial(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_card_planejamento_inicial(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_modelo_obrig_criacao() FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '156375dc6288bb853c49b7cb18db186d'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', 'ecd24d9a56e543d4a9588cf68c3c248a'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', '53749b772108260ce54118b77a0a0eea'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'ec246b78985e17c6c686fa89a007a555'),
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', '70fd30af5bfc8f112c529b698d2736c0'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', '6aa7dcfb2bf754e404f4b0233c55bbb7'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'dd7c7501baa73b7cf0c7dc8b44ac8d45'),
      ('public.fn_modelo_obrig_criacao()', '0e9254be7abba38d0ceedf52b3259731')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9957_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    -- so o navegador autenticado chama (as 7 RPCs); a funcao dos gatilhos nao e chamavel por ninguem; nenhuma com anon nem PUBLIC
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0)
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') IS DISTINCT FROM (r.sig NOT LIKE 'public.fn_modelo_obrig_criacao%') THEN
      RAISE EXCEPTION 'obrig9957_pos: a ACL de % ficou errada', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- cada wrapper cita a foto de antes e a conferencia exatamente uma vez (as 3 portas de criacao e os insumos tambem: a conferencia vale sem o marcador valido)
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace
                AND p.proname IN ('salvar_modelo_servico_mo', 'salvar_modelo_bom', 'salvar_colaboradores_iniciais', 'salvar_insumos_iniciais', 'salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial')
                AND ((length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_antes(', ''))) <> length('public._obrig_antes(')
                  OR (length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_depois(', ''))) <> length('public._obrig_depois('))) THEN
    RAISE EXCEPTION 'obrig9957_pos: o antes e o depois do conferente nao entraram exatamente uma vez em cada RPC' USING ERRCODE = 'P0001';
  END IF;
  -- a porta do Duplicar NAO chama o conferente (quem confere e o Salvar do Sheet que ela chama)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_card_planejamento_inicial' AND p.prosrc ~ '_obrig_(antes|depois)') THEN
    RAISE EXCEPTION 'obrig9957_pos: a porta do Duplicar cita o conferente' USING ERRCODE = 'P0001';
  END IF;
  -- as colunas e os 2 gatilhos
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
        AND ((column_name = 'obrig_criacao_ate' AND data_type = 'timestamp with time zone') OR (column_name = 'obrig_criacao_por' AND data_type = 'uuid'))) <> 2 THEN
    RAISE EXCEPTION 'obrig9957_pos: colunas obrig_criacao_ate/obrig_criacao_por ausentes ou com tipo errado' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND NOT tgisinternal AND tgenabled = 'O' AND tgfoid = 'public.fn_modelo_obrig_criacao()'::regprocedure
        AND ((tgname = 'trg_zz_obrig_criacao_ins' AND tgtype = 7) OR (tgname = 'trg_zz_obrig_criacao_upd' AND tgtype = 19))) <> 2 THEN
    RAISE EXCEPTION 'obrig9957_pos: gatilhos trg_zz_obrig_criacao_ins/upd ausentes ou divergentes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
