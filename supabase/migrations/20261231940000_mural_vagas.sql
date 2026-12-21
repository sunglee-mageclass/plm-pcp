-- Mural em Estilo & Engenharia, Parte 2 (Tarefa 8, BANCO): as VAGAS do Mural. Desenho: docs/superpowers/specs (Mural, secoes 5.5 e 6.1) e plano docs/superpowers/plans/2026-12-21-mural-estilo-engenharia.md (D1-D22).
-- Uma vaga do Mural e um "lugar reservado" na coleção/subcolecao/lancamento: Novidade (vai virar um card novo, com o Tecido 1 escolhido) ou Repeticao (vai virar a versao 2+ de um card que ja existe).
-- Quem edita o Planejamento cria, exclui (so o autor ou o admin) e transforma a vaga; a escrita e SO pelas RPCs; a leitura e da propria loja (RLS) e chega ao vivo pelo Realtime.
--
-- O QUE MUDA:
--   1) TABELA public.mural_vagas (id, tenant_id, colecao_id, subcolecao_id, semana, grupo, artigo_id, nome_provisorio, criado_por, criado_por_nome, criado_em). FKs: colecao APAGA a vaga (CASCADE);
--      subcolecao e tecido apagados deixam a vaga viva com o campo NULL (SET NULL). grupo so 'novidade' ou 'repeticao'. Indices planos em colecao_id e subcolecao_id.
--      RLS: SELECT da propria loja (policy permissiva unica; NENHUMA restritiva: a leitura do Realtime roda sem contexto de loja). authenticated so tem SELECT; anon nada.
--      Auditoria: fn_audit (AFTER INSERT/UPDATE/DELETE). Realtime: publicada em supabase_realtime com REPLICA IDENTITY FULL (o DELETE chega com a linha inteira, como as demais tabelas da Onda 1).
--   2) RPCs (wrapper SECURITY DEFINER + _core; login -> modulo Criacao -> pagina criacao_planejamento -> _core; nenhuma usa o modulo OTB):
--        mural_criar_vaga(colecao, subcolecao, semana, grupo, artigo, nome_provisorio) -> uuid. Recusas P0001 'mural_vaga_invalida: <colecao|subcolecao|artigo|grupo|semana|nome>'; tecido obrigatorio;
--          colecao/subcolecao/tecido tem de ser da loja (e a subcolecao, da colecao): id de outra loja e id inexistente dao a MESMA recusa (sem oraculo). semana vazia vira NULL; senao so inteiro positivo (o numero do Lancamento).
--        mural_excluir_vaga(vaga) -> void. So o autor ou o admin da loja (is_tenant_admin ou super admin): outro = 42501 'mural_sem_permissao_autor'; vaga inexistente ou de outra loja = P0002 'nao_encontrado: mural_vaga'.
--        mural_vagas_plano(colecao, tecido) -> jsonb [{slot_id, nome, subcolecao_id, subcolecao_nome, posicao}]: as vagas do Plan. Tecido SEM card, da colecao, com este tecido como Tecido 1 e "simples" (D10: sem OC ligada,
--          sem cor distribuida por loja, sem cor sem variante real, sem "atende a" escolhido a mao numa cor FORA do Tecido 1 (forro/Tecido 2: o payload do Mural nao leva essa ligacao e ocupar a vaga a apagaria); a reprovada tambem fica fora).
--          Devolve [] (nunca erro) se a loja nao tem o modulo OTB ou a pessoa nao edita o Plan. Tecido.
--        mural_vaga_virar_card(vaga, vaga_do_plano default NULL) -> uuid (o card). So Novidade (Repeticao = 'mural_vaga_invalida: repeticao'). Cria o card pelo MESMO caminho do Criar card do Plan. Tecido
--          (colecao, subcolecao, Tecido 1; nome = o provisorio ou 'Novo - <tecido>'), grava semana, versao 1 e data de lancamento (a do Lancamento, ver abaixo), apaga a vaga e registra 'criou' (entidade Mural) na Auditoria.
--          Com `vaga_do_plano`: o card OCUPA essa vaga do Plan. Tecido (herda linha, categoria, preco, custo simulado, familia, fotos de referencia, tecido/forro e as cores com as pecas do plano); o plano NAO muda.
--          2a chamada na mesma vaga = P0002 (nunca 2 cards); vaga do plano fora da lista = P0001 'mural_plano_vaga_indisponivel'; sem editar o Plan. Tecido = 42501 'mural_plano_sem_permissao'.
--        mural_vaga_concluir(vaga, card) -> void (Repeticao, D9). So conclui quem preenche o LUGAR da vaga, por qualquer editor (o autor NAO e exigido): o card tem de ser da loja, da MESMA colecao, de origem interno,
--          versao >= 2, DUPLICADO de outro card (modelo_base_id preenchido), criado DEPOIS da vaga (created_at >= criado_em) e na MESMA semana e subcolecao dela (vazio = vazio; o nome da subcolecao e o de agora).
--          Qualquer outra coisa = 'mural_vaga_invalida: card' e a vaga fica (senao um card v2 antigo qualquer apagaria a vaga alheia, contornando "excluir: so quem criou ou o admin"). Apaga a vaga e registra 'criou'.
--      Auxiliar _mural_data_lancamento(colecao, subcolecao, semana) -> date: colecao Poder de Venda = a data do lancamento na subcolecao (datas_semanas) ou, sem ela, a data da subcolecao; Orcamento = a data da semana em
--      colecao_semanas (a da subcolecao, ou a sem subcolecao); sem semana = NULL. Data ilegivel = NULL (nunca erro).
--      Erros ASCII `prefixo: detalhe` (a tela traduz em erro-mensagem.ts). Os 4 _core e o auxiliar tem o EXECUTE revogado de PUBLIC, anon e authenticated (invariante 9); os 5 wrappers: authenticated e service_role.
--   3) TRAVAS das RPCs (ordem unica, igual a do Plan. Tecido: colecao antes da vaga). Virar card SEM vaga do plano = colecoes FOR KEY SHARE -> mural_vagas FOR UPDATE -> criar card (a derivacao nao acha vaga do plano e nao trava a colecao).
--      Virar card COM vaga do plano = colecoes FOR UPDATE (o MESMO modo do Salvar do Plan. Tecido e da derivacao do criar card, _e1_plano_derivar) -> mural_vagas FOR UPDATE -> a vaga do plano FOR UPDATE (ANTES de reler a lista) -> criar card.
--      Por que FOR UPDATE ja na 1a trava: com KEY SHARE a derivacao subia depois para FOR UPDATE na mesma linha e esperava as KEY SHARE das outras chamadas, que esperavam a vaga que esta ja segurava (clique duplo = 40P01).
--      Agora quem chega espera a colecao SEM segurar nada. Concluir = colecoes FOR KEY SHARE -> mural_vagas FOR UPDATE. Duas chamadas simultaneas na mesma vaga: a 2a espera a 1a e recebe P0002.
--      O Salvar do Plan. Tecido (colecoes FOR UPDATE), o Criar card e as chamadas desta migration comecam todos pela colecao e nunca se cruzam.
--
-- NAO MEXE EM funcao nenhuma ja existente (so CREATE de funcoes novas): o card nasce por _plan_tecido_criar_card_core, que fica como esta (a guarda abaixo pina o texto dela: 4fc98f6c83c88103176530315e6e7c07).
-- DEPLOY: banco ANTES do site (site novo + banco velho = o Mural nao acha as RPCs; site velho + banco novo = inofensivo, nada chama). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (medidas na copia por diferenca de pg_locks, numa txn revertida): CREATE TABLE com FK = ShareRowExclusive em `tenants`, `colecoes`, `colecao_subcolecoes` e `artigos` ate o COMMIT (leitura passa; escrita nelas espera)
-- e CREATE POLICY dispara o hook supautils (policy_grants) = AccessExclusive nas 23 tabelas de auth/storage/realtime ATE O COMMIT (login/upload/Realtime esperam): por isso a policy e o ULTIMO comando antes do COMMIT
-- (janela de ms). ALTER PUBLICATION ADD TABLE = ShareUpdateExclusive so na tabela nova; REPLICA IDENTITY, indices e gatilho tambem so nela (vazia, sem linha). As 11 funcoes so mexem no catalogo.
-- HORARIO CALMO; lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- Idempotente (CREATE ... IF NOT EXISTS / OR REPLACE; gatilho, publicacao e policy so se faltam). Aceita reaplicar sobre o DEPOIS e sobre o NEUTRO do inverso.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._plan_tecido_criar_card_core(uuid,uuid,jsonb)   (so conferido, NAO alterado)
--     4fc98f6c83c88103176530315e6e7c07
--   As 11 funcoes desta migration: cada uma tem de estar ausente OU no DEPOIS OU no NEUTRO (o texto do _down):
--     _mural_data_lancamento(uuid,uuid,text)                      DEPOIS fe1fe681acb4239b4c7ebf4f5f4b2e1f  NEUTRO fe1fe681acb4239b4c7ebf4f5f4b2e1f
--     _mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)       DEPOIS 2812860bdd803b16b487c9e3c3d642e2  NEUTRO 2938f6f5eba7166554d8a99e58934551
--     mural_criar_vaga(uuid,uuid,text,text,uuid,text)             DEPOIS bad18a32841436271b63f4ec08edf1d4  NEUTRO 0c52cfee361b3433594d9dea5ac0b73b
--     _mural_excluir_vaga_core(uuid)                              DEPOIS 82e568da8ccb0654daa217609c70a5df  NEUTRO c6febcf845a100d4375dc6da0797b940
--     mural_excluir_vaga(uuid)                                    DEPOIS d97c066596cd5f6e0cc3801e98bb0e03  NEUTRO 3ffc97e32b6975fe1c6ab896623d27a8
--     _mural_vagas_plano_core(uuid,uuid)                          DEPOIS 1f577a91d6ceadb65dfa12c4a3ba5a76  NEUTRO d95bcfd3f8374e32a73853be7752c993
--     mural_vagas_plano(uuid,uuid)                                DEPOIS a4d0f6175038f8cd0f4b64d03c23be3e  NEUTRO d97b94695afa14f61375ac6efb15ca48
--     _mural_vaga_virar_card_core(uuid,uuid)                      DEPOIS 84a1709f6e19542637566225066c6059  NEUTRO c0cfebd548b13868cfd1f755fe1f9194
--     mural_vaga_virar_card(uuid,uuid)                            DEPOIS fba6f3deefe5c7809183b31cb13acb49  NEUTRO 6e33540a51fa5adfd1e135b2e583bb34
--     _mural_vaga_concluir_core(uuid,uuid)                        DEPOIS bcd4294a5989f3442d88cffe42a01d47  NEUTRO e1a12cb40c5e994a1d2265078e43dd39
--     mural_vaga_concluir(uuid,uuid)                              DEPOIS 525186a0f5e02a0ab814be86f1e34102  NEUTRO de2a88c4a7d8b37ded7d5725e02256f9
-- ====================================================================================
-- Volta: supabase/rollback/20261231940000_mural_vagas_down.sql (NEUTRO: as 5 RPCs e os 4 _core recusam/devolvem vazio; a TABELA, os dados, o gatilho e a publicacao FICAM) e, opcional e DEPOIS,
-- supabase/rollback/20261231940000_mural_vagas_down_drop.sql (DROP das funcoes; a tabela so cai com a confirmacao explicita). Ordem LIFO com 950000 e 960000: o inverso deles vem ANTES.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias, loop generico do wipe da loja, md5 do criar-card e das 11 funcoes proprias
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.colecoes') IS NULL OR to_regclass('public.colecao_subcolecoes') IS NULL
     OR to_regclass('public.colecao_semanas') IS NULL OR to_regclass('public.artigos') IS NULL OR to_regclass('public.modelos') IS NULL
     OR to_regclass('public.users') IS NULL OR to_regclass('public.audit_log') IS NULL
     OR to_regclass('public.plan_tecido') IS NULL OR to_regclass('public.plan_tecido_subcolecoes') IS NULL OR to_regclass('public.plan_tecido_linhas') IS NULL
     OR to_regclass('public.plan_tecido_slots') IS NULL OR to_regclass('public.plan_tecido_materiais') IS NULL OR to_regclass('public.plan_tecido_variantes') IS NULL
     OR to_regclass('public.plan_tecido_slot_oc') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.fn_audit()') IS NULL
     OR to_regprocedure('public._exige_modulos(text[])') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.user_can_edit(text)') IS NULL
     OR to_regprocedure('public.is_tenant_admin()') IS NULL
     OR to_regprocedure('public.is_super_admin()') IS NULL
     OR to_regprocedure('public._tenant_modulo_ligado(uuid,text)') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)') IS NULL
     OR to_regprocedure('public._wipe_tenant_core(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'mural_vagas_dep: objeto de base ausente (tabelas do Plan. Tecido/colecoes/modelos/audit_log ou funcoes de seguranca, modulo, auditoria e criar card)' USING ERRCODE = 'P0001';
  END IF;
  -- reset_loja/excluir_loja apagam a tabela nova pelo loop generico de _wipe_tenant_core (toda tabela com tenant_id): ele tem de seguir la
  v := pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'));
  IF position('information_schema.columns' IN v) = 0 OR position('column_name = ''tenant_id''' IN v) = 0 OR position('DELETE FROM public.%I WHERE tenant_id = $1' IN v) = 0 THEN
    RAISE EXCEPTION 'mural_vagas_dep: _wipe_tenant_core nao tem mais o loop generico por tenant_id - o reset_loja nao apagaria mural_vagas' USING ERRCODE = 'P0001';
  END IF;
  -- o card nasce por esta funcao: o payload que ela le (nome, subcolecao_id, slot_id, linha_id, categoria_id, preco_venda, custo_simulado, mix_id, referencia_paths, materiais) e o contrato desta migration
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)')));
  IF v IS DISTINCT FROM '4fc98f6c83c88103176530315e6e7c07' THEN
    RAISE EXCEPTION 'mural_vagas_dep: _plan_tecido_criar_card_core com texto inesperado (md5 %) - outra frente mexeu; confira o contrato e gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2812860bdd803b16b487c9e3c3d642e2', '2938f6f5eba7166554d8a99e58934551'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'bad18a32841436271b63f4ec08edf1d4', '0c52cfee361b3433594d9dea5ac0b73b'),
      ('public._mural_excluir_vaga_core(uuid)', '82e568da8ccb0654daa217609c70a5df', 'c6febcf845a100d4375dc6da0797b940'),
      ('public.mural_excluir_vaga(uuid)', 'd97c066596cd5f6e0cc3801e98bb0e03', '3ffc97e32b6975fe1c6ab896623d27a8'),
      ('public._mural_vagas_plano_core(uuid,uuid)', '1f577a91d6ceadb65dfa12c4a3ba5a76', 'd95bcfd3f8374e32a73853be7752c993'),
      ('public.mural_vagas_plano(uuid,uuid)', 'a4d0f6175038f8cd0f4b64d03c23be3e', 'd97b94695afa14f61375ac6efb15ca48'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)', '84a1709f6e19542637566225066c6059', 'c0cfebd548b13868cfd1f755fe1f9194'),
      ('public.mural_vaga_virar_card(uuid,uuid)', 'fba6f3deefe5c7809183b31cb13acb49', '6e33540a51fa5adfd1e135b2e583bb34'),
      ('public._mural_vaga_concluir_core(uuid,uuid)', 'bcd4294a5989f3442d88cffe42a01d47', 'e1a12cb40c5e994a1d2265078e43dd39'),
      ('public.mural_vaga_concluir(uuid,uuid)', '525186a0f5e02a0ab814be86f1e34102', 'de2a88c4a7d8b37ded7d5725e02256f9')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v NOT IN (r.depois, r.neutro) THEN
        RAISE EXCEPTION 'mural_vagas_dep: % ja existe com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) TABELA + indices + privilegios (RLS ligada aqui; a POLICY e o ultimo comando do arquivo: ver TRAVAS no cabecalho)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.mural_vagas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  colecao_id uuid NOT NULL REFERENCES public.colecoes(id) ON DELETE CASCADE,
  subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE SET NULL,
  semana text,
  grupo text NOT NULL CHECK (grupo IN ('novidade', 'repeticao')),
  artigo_id uuid REFERENCES public.artigos(id) ON DELETE SET NULL,
  nome_provisorio text,
  criado_por uuid,
  criado_por_nome text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mural_vagas_colecao_idx ON public.mural_vagas (colecao_id);
CREATE INDEX IF NOT EXISTS mural_vagas_subcolecao_idx ON public.mural_vagas (subcolecao_id);

ALTER TABLE public.mural_vagas ENABLE ROW LEVEL SECURITY;
-- Realtime: o DELETE chega com a linha inteira (o filtro por colecao do canal precisa dela)
ALTER TABLE public.mural_vagas REPLICA IDENTITY FULL;

-- escrita SO pelas RPCs (DEFINER): o cliente so le. A tabela nasce arwd para authenticated (default ACL): tira tudo e devolve so o SELECT.
REVOKE ALL ON TABLE public.mural_vagas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mural_vagas TO authenticated;

DO $audit$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_vagas'::regclass AND t.tgname = 'audit_mural_vagas' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER audit_mural_vagas AFTER INSERT OR DELETE OR UPDATE ON public.mural_vagas
      FOR EACH ROW EXECUTE FUNCTION public.fn_audit();
  END IF;
END
$audit$;

-- ======================================================================================================================================
-- 2) AUXILIAR: a data do lancamento (so leitura; tenant ja validado por quem chama)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_data_lancamento(_colecao_id uuid, _subcolecao_id uuid, _semana text)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sem text := nullif(btrim(coalesce(_semana, '')), '');
  v_tipo text;
  v_txt text;
  v_data date;
BEGIN
  IF v_sem IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT c.tipo INTO v_tipo FROM public.colecoes c WHERE c.id = _colecao_id;
  IF v_tipo = 'poder_venda' THEN
    IF _subcolecao_id IS NULL THEN
      RETURN NULL;
    END IF;
    -- a data do proprio lancamento (datas_semanas) vale mais que a data da subcolecao
    SELECT nullif(btrim(s.datas_semanas ->> v_sem), ''), s.data_lancamento INTO v_txt, v_data
      FROM public.colecao_subcolecoes s
     WHERE s.id = _subcolecao_id AND s.colecao_id = _colecao_id;
    IF v_txt IS NOT NULL THEN
      BEGIN
        RETURN v_txt::date;
      EXCEPTION WHEN others THEN
        NULL;  -- data ilegivel: cai na data da subcolecao
      END;
    END IF;
    RETURN v_data;
  ELSIF v_tipo = 'orcamento' THEN
    -- a linha da propria subcolecao ganha da linha sem subcolecao
    SELECT w.data INTO v_data
      FROM public.colecao_semanas w
     WHERE w.colecao_id = _colecao_id AND w.semana = v_sem AND w.data IS NOT NULL
       AND (w.subcolecao_id IS NULL OR w.subcolecao_id = _subcolecao_id)
     ORDER BY (w.subcolecao_id IS NULL), w.id
     LIMIT 1;
    RETURN v_data;
  END IF;
  RETURN NULL;
END
$function$;

-- ======================================================================================================================================
-- 3) CRIAR a vaga
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_criar_vaga_core(_colecao_id uuid, _subcolecao_id uuid, _semana text, _grupo text, _artigo_id uuid, _nome_provisorio text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_sem text := nullif(btrim(coalesce(_semana, '')), '');
  v_nome text := nullif(btrim(coalesce(_nome_provisorio, '')), '');
  v_autor text;
  v_id uuid;
BEGIN
  IF _grupo IS NULL OR _grupo NOT IN ('novidade', 'repeticao') THEN
    RAISE EXCEPTION 'mural_vaga_invalida: grupo' USING ERRCODE = 'P0001';
  END IF;
  -- colecao, subcolecao e tecido da LOJA (FOR KEY SHARE: a vaga os referencia por FK; ninguem os apaga no meio). Id de outra loja e id inexistente dao a mesma recusa.
  PERFORM 1 FROM public.colecoes c WHERE c.id = _colecao_id AND c.tenant_id = v_tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_vaga_invalida: colecao' USING ERRCODE = 'P0001';
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.id = _subcolecao_id AND s.tenant_id = v_tenant AND s.colecao_id = _colecao_id FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_vaga_invalida: subcolecao' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF _artigo_id IS NULL THEN
    RAISE EXCEPTION 'mural_vaga_invalida: artigo' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.artigos a WHERE a.id = _artigo_id AND a.tenant_id = v_tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_vaga_invalida: artigo' USING ERRCODE = 'P0001';
  END IF;
  -- o lancamento guarda o NUMERO (inteiro positivo, sem zero a esquerda)
  IF v_sem IS NOT NULL AND v_sem !~ '^[1-9][0-9]{0,8}$' THEN
    RAISE EXCEPTION 'mural_vaga_invalida: semana' USING ERRCODE = 'P0001';
  END IF;
  IF v_nome IS NOT NULL AND length(v_nome) > 200 THEN
    RAISE EXCEPTION 'mural_vaga_invalida: nome' USING ERRCODE = 'P0001';
  END IF;
  SELECT nullif(btrim(u.nome), '') INTO v_autor FROM public.users u WHERE u.id = v_uid;
  INSERT INTO public.mural_vagas (tenant_id, colecao_id, subcolecao_id, semana, grupo, artigo_id, nome_provisorio, criado_por, criado_por_nome)
  VALUES (v_tenant, _colecao_id, _subcolecao_id, v_sem, _grupo, _artigo_id, v_nome, v_uid, coalesce(v_autor, 'Sem nome'))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_criar_vaga(_colecao_id uuid, _subcolecao_id uuid, _semana text, _grupo text, _artigo_id uuid, _nome_provisorio text)
 RETURNS uuid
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
  RETURN public._mural_criar_vaga_core(_colecao_id, _subcolecao_id, _semana, _grupo, _artigo_id, _nome_provisorio);
END
$function$;

-- ======================================================================================================================================
-- 4) EXCLUIR a vaga (so o autor ou o admin da loja)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_excluir_vaga_core(_vaga_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_autor uuid;
BEGIN
  -- posse ANTES de tudo (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002)
  SELECT v.criado_por INTO v_autor FROM public.mural_vagas v WHERE v.id = _vaga_id AND v.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_vaga' USING ERRCODE = 'P0002';
  END IF;
  IF v_autor IS DISTINCT FROM auth.uid() AND NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'mural_sem_permissao_autor' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.mural_vagas v WHERE v.id = _vaga_id AND v.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_vaga' USING ERRCODE = 'P0002';  -- outra pessoa apagou no meio
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_excluir_vaga(_vaga_id uuid)
 RETURNS void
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
  PERFORM public._mural_excluir_vaga_core(_vaga_id);
END
$function$;

-- ======================================================================================================================================
-- 5) As vagas do Plan. Tecido que a vaga pode ocupar (D10)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_vagas_plano_core(_colecao_id uuid, _artigo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
BEGIN
  IF _colecao_id IS NULL OR _artigo_id IS NULL
     OR NOT public._tenant_modulo_ligado(v_tenant, 'otb') OR NOT public.user_can_edit('criacao_plan_tecido') THEN
    RETURN '[]'::jsonb;
  END IF;
  -- vaga SIMPLES e livre: sem card, nao reprovada, Tecido 1 = o tecido pedido, sem OC ligada, nenhuma cor distribuida por loja, nenhuma cor sem variante real e nenhum "atende a" escolhido a mao
  -- numa cor de material que NAO e o Tecido 1 (o plano seria mexido ou o card sairia diferente dele: o card do Mural nao leva essa ligacao e a escolha do plano se perderia)
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('slot_id', x.slot_id, 'nome', x.nome, 'subcolecao_id', x.subcolecao_id, 'subcolecao_nome', x.subcolecao_nome, 'posicao', x.posicao)
                     ORDER BY x.sub_ordem, x.linha_ordem, x.slot_index, x.slot_id)
      FROM (
        SELECT s.id AS slot_id, s.nome, ps.subcolecao_id, cs.nome AS subcolecao_nome, s.slot_index + 1 AS posicao,
               ps.ordem AS sub_ordem, l.ordem AS linha_ordem, s.slot_index
          FROM public.plan_tecido pt
          JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = pt.id
          JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
          JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
          JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
          LEFT JOIN public.colecao_subcolecoes cs ON cs.id = ps.subcolecao_id
         WHERE pt.colecao_id = _colecao_id AND pt.tenant_id = v_tenant AND s.tenant_id = v_tenant
           AND s.modelo_id IS NULL AND s.status <> 'reprovado'
           AND pm.artigo_id = _artigo_id
           AND NOT EXISTS (SELECT 1 FROM public.plan_tecido_slot_oc o WHERE o.slot_id = s.id)
           AND NOT EXISTS (SELECT 1 FROM public.plan_tecido_materiais m2 JOIN public.plan_tecido_variantes pv ON pv.material_id = m2.id
                            WHERE m2.slot_id = s.id
                              AND (pv.variante_tecido_id IS NULL OR (jsonb_typeof(pv.distribuicao) = 'object' AND pv.distribuicao <> '{}'::jsonb)
                                   OR (NOT (m2.tipo = 'tecido' AND m2.numero = 1) AND jsonb_typeof(pv.atende) = 'array')))
      ) x
  ), '[]'::jsonb);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_vagas_plano(_colecao_id uuid, _artigo_id uuid)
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
  RETURN public._mural_vagas_plano_core(_colecao_id, _artigo_id);
END
$function$;

-- ======================================================================================================================================
-- 6) VIRAR CARD (Novidade), com ou sem ocupar uma vaga do Plan. Tecido
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_vaga_virar_card_core(_vaga_id uuid, _slot_plano_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_col uuid;
  v_vaga public.mural_vagas%ROWTYPE;
  v_tecido text;
  v_slot jsonb;
  v_pl record;
  v_mats jsonb;
  v_mid uuid;
  v_data date;
  v_sub_nome text;
  v_dados jsonb;
BEGIN
  -- posse ANTES das travas (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002)
  SELECT v.colecao_id INTO v_col FROM public.mural_vagas v WHERE v.id = _vaga_id AND v.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_vaga' USING ERRCODE = 'P0002';
  END IF;
  -- ORDEM UNICA de travas (a do Plan. Tecido: colecao antes da vaga). Com vaga do plano: colecoes FOR UPDATE (o modo do Salvar do Plan. Tecido e da derivacao do criar card: com KEY SHARE ela subia para FOR UPDATE
  -- na mesma linha e esperava as KEY SHARE das outras chamadas, que esperavam a vaga que esta ja segurava = 40P01) -> mural_vagas FOR UPDATE -> a vaga do plano FOR UPDATE (antes de ler a lista).
  -- Sem vaga do plano: colecoes FOR KEY SHARE (a derivacao nao acha vaga do plano e nao trava a colecao) -> mural_vagas FOR UPDATE. A permissao do Plan. Tecido vem ANTES da trava (quem nao pode nao segura a colecao).
  IF _slot_plano_id IS NOT NULL THEN
    IF NOT public.user_can_edit('criacao_plan_tecido') THEN
      RAISE EXCEPTION 'mural_plano_sem_permissao' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.colecoes c WHERE c.id = v_col AND c.tenant_id = v_tenant FOR UPDATE;
  ELSE
    PERFORM 1 FROM public.colecoes c WHERE c.id = v_col AND c.tenant_id = v_tenant FOR KEY SHARE;
  END IF;
  SELECT * INTO v_vaga FROM public.mural_vagas v WHERE v.id = _vaga_id AND v.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_vaga' USING ERRCODE = 'P0002';  -- a 1a chamada (ou a exclusao) ja levou a vaga
  END IF;
  IF v_vaga.grupo <> 'novidade' THEN
    RAISE EXCEPTION 'mural_vaga_invalida: repeticao' USING ERRCODE = 'P0001';
  END IF;
  SELECT a.nome INTO v_tecido FROM public.artigos a WHERE a.id = v_vaga.artigo_id AND a.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_vaga_invalida: artigo' USING ERRCODE = 'P0001';
  END IF;

  v_slot := jsonb_build_object(
    'nome', coalesce(v_vaga.nome_provisorio, 'Novo — ' || v_tecido),
    'subcolecao_id', v_vaga.subcolecao_id,
    'materiais', jsonb_build_array(jsonb_build_object('tipo', 'tecido', 'numero', 1, 'artigo_id', v_vaga.artigo_id, 'variantes', '[]'::jsonb)));

  IF _slot_plano_id IS NOT NULL THEN
    -- trava a vaga do plano (da MESMA colecao) ANTES de reler a lista: quem ocupou antes ja gravou o modelo_id e a vaga sai da lista
    PERFORM 1
      FROM public.plan_tecido_slots s
      JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id
      JOIN public.plan_tecido_subcolecoes ps ON ps.id = l.sub_id
      JOIN public.plan_tecido pt ON pt.id = ps.plan_id
     WHERE s.id = _slot_plano_id AND s.tenant_id = v_tenant AND pt.colecao_id = v_vaga.colecao_id
       FOR UPDATE OF s;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public._mural_vagas_plano_core(v_vaga.colecao_id, v_vaga.artigo_id)) e WHERE e ->> 'slot_id' = _slot_plano_id::text) THEN
      RAISE EXCEPTION 'mural_plano_vaga_indisponivel' USING ERRCODE = 'P0001';
    END IF;
    SELECT l.linha_id, coalesce(s.categoria_id, l.categoria_id) AS categoria_id, s.preco_venda, coalesce(s.custo_simulado, '{}'::jsonb) AS custo_simulado,
           s.mix_id, to_jsonb(s.referencia_paths) AS referencia_paths
      INTO v_pl
      FROM public.plan_tecido_slots s JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id
     WHERE s.id = _slot_plano_id AND s.tenant_id = v_tenant;
    -- tecido e forro do plano, com as cores e as pecas dele (o Tecido 1 manda a cor sem peca ou ocultada com 0: o banco a tira do card, como no Criar card do Plan. Tecido)
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'tipo', pm.tipo, 'numero', pm.numero, 'artigo_id', pm.artigo_id, 'consumo', pm.consumo, 'loss_percent', pm.loss_percent,
             'variantes', coalesce((
               SELECT jsonb_agg(jsonb_build_object(
                        'variante_tecido_id', pv.variante_tecido_id, 'ordem', pv.ordem, 'multiplicador', pv.multiplicador,
                        'grade_total', CASE WHEN pm.tipo = 'tecido' AND pm.numero = 1 AND (pv.oculta OR pv.grade_total <= 0) THEN 0 ELSE pv.grade_total END)
                      ORDER BY pv.ordem, pv.id)
                 FROM public.plan_tecido_variantes pv
                WHERE pv.material_id = pm.id AND pv.variante_tecido_id IS NOT NULL AND ((pm.tipo = 'tecido' AND pm.numero = 1) OR NOT pv.oculta)), '[]'::jsonb))
             ORDER BY CASE pm.tipo WHEN 'tecido' THEN 0 ELSE 1 END, pm.numero, pm.ordem), '[]'::jsonb)
      INTO v_mats
      FROM public.plan_tecido_materiais pm
     WHERE pm.slot_id = _slot_plano_id AND pm.tipo IN ('tecido', 'forro');
    v_slot := v_slot || jsonb_build_object(
      'slot_id', _slot_plano_id, 'linha_id', v_pl.linha_id, 'categoria_id', v_pl.categoria_id, 'preco_venda', v_pl.preco_venda,
      'custo_simulado', v_pl.custo_simulado, 'mix_id', v_pl.mix_id, 'referencia_paths', v_pl.referencia_paths, 'materiais', v_mats);
  END IF;

  v_mid := public._plan_tecido_criar_card_core(v_tenant, v_vaga.colecao_id, v_slot);
  v_data := public._mural_data_lancamento(v_vaga.colecao_id, v_vaga.subcolecao_id, v_vaga.semana);
  UPDATE public.modelos m SET semana = v_vaga.semana, versao = 1, data_lancamento = coalesce(v_data, m.data_lancamento) WHERE m.id = v_mid;
  DELETE FROM public.mural_vagas v WHERE v.id = v_vaga.id;

  -- o que a Auditoria mostra: so o que existe
  v_dados := jsonb_build_object('Coleção', jsonb_build_object('para', (SELECT c.nome FROM public.colecoes c WHERE c.id = v_vaga.colecao_id)),
                                'Tecido', jsonb_build_object('para', v_tecido));
  SELECT s.nome INTO v_sub_nome FROM public.colecao_subcolecoes s WHERE s.id = v_vaga.subcolecao_id;
  IF v_sub_nome IS NOT NULL THEN
    v_dados := v_dados || jsonb_build_object('Subcoleção', jsonb_build_object('para', v_sub_nome));
  END IF;
  IF v_vaga.semana IS NOT NULL THEN
    v_dados := v_dados || jsonb_build_object('Lançamento', jsonb_build_object('para', v_vaga.semana));
  END IF;
  IF _slot_plano_id IS NOT NULL THEN
    v_dados := v_dados || jsonb_build_object('Vaga do Plan. Tecido', jsonb_build_object('para', 'ocupada'));
  END IF;
  PERFORM public._audit_acao('criou', 'Mural', 'modelos', v_mid, v_tenant, 'Card criado pela vaga do Mural', v_dados, false);
  RETURN v_mid;
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_vaga_virar_card(_vaga_id uuid, _slot_plano_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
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
  RETURN public._mural_vaga_virar_card_core(_vaga_id, _slot_plano_id);
END
$function$;

-- ======================================================================================================================================
-- 7) CONCLUIR a Repeticao (D9): a vaga some quando o card versao 2+ existe
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_vaga_concluir_core(_vaga_id uuid, _modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_col uuid;
  v_vaga public.mural_vagas%ROWTYPE;
  v_ver integer;
  v_sub text;
  v_dados jsonb;
BEGIN
  SELECT v.colecao_id INTO v_col FROM public.mural_vagas v WHERE v.id = _vaga_id AND v.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_vaga' USING ERRCODE = 'P0002';
  END IF;
  -- mesma ordem de travas do virar card: colecoes FOR KEY SHARE -> mural_vagas FOR UPDATE
  PERFORM 1 FROM public.colecoes c WHERE c.id = v_col AND c.tenant_id = v_tenant FOR KEY SHARE;
  SELECT * INTO v_vaga FROM public.mural_vagas v WHERE v.id = _vaga_id AND v.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_vaga' USING ERRCODE = 'P0002';
  END IF;
  IF v_vaga.grupo <> 'repeticao' THEN
    RAISE EXCEPTION 'mural_vaga_invalida: novidade' USING ERRCODE = 'P0001';
  END IF;
  -- o card: da loja, da MESMA colecao da vaga, interno, versao 2 ou mais E LIGADO AO LUGAR DA VAGA: duplicado de outro card (modelo_base_id), criado DEPOIS da vaga e na MESMA semana e subcolecao dela
  -- (vazio = vazio: ha cards com semana ''). O AUTOR da vaga nao entra: a Repeticao e um lugar reservado que qualquer editor preenche. O que nao serve = 'card' (a vaga alheia nao some com um card v2 antigo).
  -- FOR KEY SHARE: ninguem o apaga no meio.
  SELECT nullif(btrim(s.nome), '') INTO v_sub FROM public.colecao_subcolecoes s WHERE s.id = v_vaga.subcolecao_id;
  SELECT m.versao INTO v_ver FROM public.modelos m
   WHERE m.id = _modelo_id AND m.tenant_id = v_tenant AND m.colecao_id = v_vaga.colecao_id AND m.origem = 'interno' AND m.versao >= 2
     AND m.modelo_base_id IS NOT NULL
     AND m.created_at >= v_vaga.criado_em
     AND nullif(btrim(m.semana), '') IS NOT DISTINCT FROM v_vaga.semana
     AND nullif(btrim(m.subcolecao), '') IS NOT DISTINCT FROM v_sub
     FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_vaga_invalida: card' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.mural_vagas v WHERE v.id = v_vaga.id;
  v_dados := jsonb_build_object('Coleção', jsonb_build_object('para', (SELECT c.nome FROM public.colecoes c WHERE c.id = v_vaga.colecao_id)),
                                'Versão', jsonb_build_object('para', v_ver));
  IF v_vaga.semana IS NOT NULL THEN
    v_dados := v_dados || jsonb_build_object('Lançamento', jsonb_build_object('para', v_vaga.semana));
  END IF;
  PERFORM public._audit_acao('criou', 'Mural', 'modelos', _modelo_id, v_tenant, 'Repeticao criada pela vaga do Mural', v_dados, false);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_vaga_concluir(_vaga_id uuid, _modelo_id uuid)
 RETURNS void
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
  PERFORM public._mural_vaga_concluir_core(_vaga_id, _modelo_id);
END
$function$;

-- ======================================================================================================================================
-- 8) PRIVILEGIOS DAS FUNCOES (invariante 9): os _core e o auxiliar so por dentro; os wrappers so para quem esta logado
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._mural_data_lancamento(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_criar_vaga_core(uuid, uuid, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_excluir_vaga_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_vagas_plano_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_vaga_virar_card_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_vaga_concluir_core(uuid, uuid) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.mural_criar_vaga(uuid, uuid, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_criar_vaga(uuid, uuid, text, text, uuid, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_excluir_vaga(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_excluir_vaga(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_vagas_plano(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_vagas_plano(uuid, uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_vaga_virar_card(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_vaga_virar_card(uuid, uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_vaga_concluir(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_vaga_concluir(uuid, uuid) TO authenticated, service_role;

-- ======================================================================================================================================
-- 9) REALTIME (so se a publicacao existe e a tabela ainda nao esta nela)
-- ======================================================================================================================================
DO $rt$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_vagas') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mural_vagas;
  END IF;
END
$rt$;

-- ======================================================================================================================================
-- 10) POS-CONDICOES (tudo menos a policy)
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2812860bdd803b16b487c9e3c3d642e2'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'bad18a32841436271b63f4ec08edf1d4'),
      ('public._mural_excluir_vaga_core(uuid)', '82e568da8ccb0654daa217609c70a5df'),
      ('public.mural_excluir_vaga(uuid)', 'd97c066596cd5f6e0cc3801e98bb0e03'),
      ('public._mural_vagas_plano_core(uuid,uuid)', '1f577a91d6ceadb65dfa12c4a3ba5a76'),
      ('public.mural_vagas_plano(uuid,uuid)', 'a4d0f6175038f8cd0f4b64d03c23be3e'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)', '84a1709f6e19542637566225066c6059'),
      ('public.mural_vaga_virar_card(uuid,uuid)', 'fba6f3deefe5c7809183b31cb13acb49'),
      ('public._mural_vaga_concluir_core(uuid,uuid)', 'bcd4294a5989f3442d88cffe42a01d47'),
      ('public.mural_vaga_concluir(uuid,uuid)', '525186a0f5e02a0ab814be86f1e34102')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_vagas_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 11 funcoes: DEFINER + search_path=public; sem EXECUTE para PUBLIC
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public._mural_data_lancamento(uuid,uuid,text)'), to_regprocedure('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)'),
                             to_regprocedure('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)'), to_regprocedure('public._mural_excluir_vaga_core(uuid)'),
                             to_regprocedure('public.mural_excluir_vaga(uuid)'), to_regprocedure('public._mural_vagas_plano_core(uuid,uuid)'),
                             to_regprocedure('public.mural_vagas_plano(uuid,uuid)'), to_regprocedure('public._mural_vaga_virar_card_core(uuid,uuid)'),
                             to_regprocedure('public.mural_vaga_virar_card(uuid,uuid)'), to_regprocedure('public._mural_vaga_concluir_core(uuid,uuid)'),
                             to_regprocedure('public.mural_vaga_concluir(uuid,uuid)')]::oid[] LOOP
    IF v_o IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mural_vagas_pos: funcao ausente ou fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_vagas_pos: PUBLIC com EXECUTE (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- os 6 de dentro: nem anon nem authenticated; os 5 wrappers: authenticated e service_role sim, anon nao
  IF has_function_privilege('anon', 'public._mural_data_lancamento(uuid,uuid,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_data_lancamento(uuid,uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_excluir_vaga_core(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_excluir_vaga_core(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_vagas_plano_core(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_vagas_plano_core(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_vaga_virar_card_core(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_vaga_virar_card_core(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_vaga_concluir_core(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_vaga_concluir_core(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_excluir_vaga(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_vagas_plano(uuid,uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_vaga_virar_card(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_vaga_concluir(uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_excluir_vaga(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_vagas_plano(uuid,uuid)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_vaga_virar_card(uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_vaga_concluir(uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'EXECUTE') OR NOT has_function_privilege('service_role', 'public.mural_excluir_vaga(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_vagas_plano(uuid,uuid)', 'EXECUTE') OR NOT has_function_privilege('service_role', 'public.mural_vaga_virar_card(uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_vaga_concluir(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_vagas_pos: grants de EXECUTE errados' USING ERRCODE = 'P0001';
  END IF;
  -- tabela: authenticated SO le; anon nada; RLS ligada; gatilho de auditoria; publicada no Realtime
  IF NOT has_table_privilege('authenticated', 'public.mural_vagas', 'SELECT')
     OR has_table_privilege('authenticated', 'public.mural_vagas', 'INSERT') OR has_table_privilege('authenticated', 'public.mural_vagas', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.mural_vagas', 'DELETE') OR has_table_privilege('authenticated', 'public.mural_vagas', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.mural_vagas', 'REFERENCES') OR has_table_privilege('authenticated', 'public.mural_vagas', 'TRIGGER')
     OR has_table_privilege('anon', 'public.mural_vagas', 'SELECT') OR has_table_privilege('anon', 'public.mural_vagas', 'INSERT')
     OR has_table_privilege('anon', 'public.mural_vagas', 'UPDATE') OR has_table_privilege('anon', 'public.mural_vagas', 'DELETE') THEN
    RAISE EXCEPTION 'mural_vagas_pos: privilegios da tabela errados (authenticated so SELECT; anon nada)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.mural_vagas'::regclass AND c.relrowsecurity AND c.relreplident = 'f') THEN
    RAISE EXCEPTION 'mural_vagas_pos: RLS desligada ou REPLICA IDENTITY diferente de FULL' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_vagas'::regclass AND t.tgname = 'audit_mural_vagas' AND NOT t.tgisinternal AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'mural_vagas_pos: gatilho de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_vagas') THEN
    RAISE EXCEPTION 'mural_vagas_pos: tabela fora da publicacao supabase_realtime' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- ======================================================================================================================================
-- 11) POLICY (o ULTIMO comando antes do COMMIT: o hook supautils prende ~23 tabelas de auth/storage/realtime ate o COMMIT)
-- ======================================================================================================================================
DO $pol$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_vagas' AND policyname = 'mural_vagas_sel') THEN
    CREATE POLICY mural_vagas_sel ON public.mural_vagas FOR SELECT
      USING (tenant_id = get_user_tenant_id());
  END IF;
END
$pol$;

NOTIFY pgrst, 'reload schema';

COMMIT;
