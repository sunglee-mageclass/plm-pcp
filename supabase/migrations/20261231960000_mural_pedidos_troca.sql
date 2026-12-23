-- Mural em Estilo & Engenharia, Parte 3 (Tarefa 14, BANCO): os PEDIDOS DE TROCA DE LANCAMENTO. Desenho: docs/superpowers/specs (Mural) e plano docs/superpowers/plans/2026-12-21-mural-estilo-engenharia.md (D13, D19, D34).
-- Arrastar a peca (card) do Mural para OUTRO lancamento NAO move o card na hora: abre um PEDIDO. Quem tem a secao "Aprovar troca de lancamento" (criacao_planejamento:aprovar_troca_lancamento) aprova ou recusa;
-- so na aprovacao o card muda de colecao/subcolecao/lancamento (e, no card comprado, o produto espelho junto). Quem pediu cancela o proprio (o admin da loja cancela qualquer um).
-- A escrita e SO pelas RPCs; a leitura e da propria loja (RLS) e chega ao vivo pelo Realtime. Esta migration exige so a 940000 viva (D34): a 950000 pode ou nao estar aplicada, e nada aqui a cita, exige ou recusa.
--
-- O QUE MUDA:
--   1) TABELA public.mural_pedidos_troca: o pedido (id, tenant_id, modelo_id -> modelos CASCADE), o "de" (de_colecao_id sem FK, de_colecao_nome, de_subcolecao_id -> SET NULL, de_subcolecao_nome, de_semana), o "para"
--      (para_colecao_id -> SET NULL, para_colecao_nome, para_subcolecao_id -> SET NULL, para_subcolecao_nome, para_semana), motivo, status (pendente | aprovado | recusado | cancelado), quem pediu e quando, quem decidiu e quando e
--      motivo_decisao. Os NOMES sao o retrato do momento do pedido, so para a tela mostrar "de -> para"; NENHUMA regra compara por eles (coleção so em texto nao tem id, entao nao da para embedar). Indices planos em modelo_id e
--      (tenant_id, status); NADA UNIQUE em modelo_id (um card tem varios pedidos ao longo do tempo e a lista embedada do card tem de seguir sendo lista): o "1 pendente por card" e do gatilho.
--      RLS: SELECT da propria loja (policy permissiva unica; NENHUMA restritiva: a leitura do Realtime roda sem contexto de loja). authenticated so tem SELECT; anon nada. Realtime: publicada, REPLICA IDENTITY FULL.
--      SEM gatilho fn_audit: as 3 acoes gravam por _audit_acao com registro = o CARD, para aparecerem no historico dele (entidade Mural).
--   2) GATILHOS: trg_mural_pedido_unico (BEFORE INSERT na tabela): ja existe pendente do mesmo card = P0001 'mural_troca_pendente_existe'.
--      trg_mural_pedido_velho (AFTER UPDATE OF colecao_id, subcolecao, semana em modelos, so quando um dos 3 muda): para cada pedido PENDENTE do card, se o card continua no "de" (mesma colecao, mesmo lancamento e subcolecao =
--      o nome ATUAL de de_subcolecao_id, ou o texto guardado quando nao ha id) so atualiza de_subcolecao_nome (renomear a subcolecao no OTB nao cancela); senao o pedido vira 'cancelado' com motivo_decisao
--      'o card mudou por outro caminho' e a Auditoria registra. Pedido ja decidido nunca e tocado (nem pelo UPDATE da propria aprovacao, que marca o pedido ANTES de mexer no card).
--   3) RPCs (wrapper SECURITY DEFINER + _core; login -> modulo Criacao -> pagina/secao -> _core; nenhuma usa o modulo OTB):
--        mural_pedir_troca(card, colecao_destino, subcolecao_destino, semana_destino, motivo) -> uuid (o pedido). Pagina criacao_planejamento. Card inexistente ou de outra loja = P0002 'nao_encontrado: modelo'. Recusas P0001, nesta ordem:
--          'mural_troca_lacrado', 'mural_troca_lancado', 'mural_troca_integracao' (integracao_produtos integravel ou integrado), 'mural_troca_destino_invalido' (colecao de outra loja ou inexistente, subcolecao que nao e da colecao,
--          lancamento vazio ou que nao e um inteiro positivo), 'mural_troca_destino_igual' (mesma colecao, mesmo lancamento e mesma subcolecao do card), e por ultimo 'mural_troca_card_mudou' (a subcolecao de origem do card virou OUTRA entre a leitura e a trava do card: ver TRAVAS). Motivo opcional (vazio = NULL; no maximo 500 letras).
--          Grava o "de" do card (rotulo da colecao do card, que pode existir so em texto) e os nomes do destino.
--        mural_cancelar_troca(pedido) -> void. Pagina criacao_planejamento. Pedido inexistente ou de outra loja = P0002 'nao_encontrado: mural_pedido'; so quem pediu ou o admin da loja (is_tenant_admin ou super admin):
--          outro = 42501 'mural_sem_permissao_autor'; so pendente (senao P0001 'mural_troca_ja_decidida').
--        mural_decidir_troca(pedido, aprovar, motivo) -> jsonb {status, aviso}. Secao criacao_planejamento:aprovar_troca_lancamento (NAO exige editar a pagina; quem pediu pode decidir o proprio: a Auditoria marca mesma_pessoa).
--          Nao pendente = 'mural_troca_ja_decidida'; recusar sem motivo = 'mural_troca_motivo_obrigatorio' (o card nao muda). Aprovar: confere de novo lacre, lancado e Integracao (mesmos codigos), que o card ainda esta no "de"
--          ('mural_troca_card_mudou') e que o destino ainda existe ('mural_troca_destino_invalido': a colecao ou a subcolecao de destino foi apagada); marca o pedido 'aprovado' ANTES de mexer no card; entao grava no card
--          colecao_id, colecao (o nome), subcolecao (o nome ATUAL da subcolecao de destino ou NULL), semana, data_lancamento (a do destino; sem data la, a do card FICA e aviso = 'sem_data_no_destino') e mes_id/ano_id so se
--          estavam vazios. Card revenda/importado: no mesmo passo o produto espelho recebe colecao_id, subcolecao e semana (D19); se um gatilho do produto recusar, a aprovacao inteira e desfeita e a recusa sobe.
--      Erros ASCII `prefixo: detalhe` (a tela traduz em erro-mensagem.ts). Os 3 _core e as 2 funcoes de gatilho tem o EXECUTE revogado de PUBLIC, anon e authenticated (invariante 9); os 3 wrappers: authenticated e service_role.
--   4) TRAVAS das RPCs (ordem unica, a do Plan. Tecido: colecao antes do card): pedir e aprovar travam o DESTINO (colecoes e colecao_subcolecoes, FOR KEY SHARE) ANTES de modelos FOR UPDATE (o UPDATE do card que muda a
--      colecao toma KEY SHARE na colecao nova; com o Salvar do Plan. Tecido segurando colecoes FOR UPDATE e esperando a linha do card, a ordem inversa daria 40P01). Pedir e aprovar travam tambem a subcolecao de ORIGEM
--      do card, SEMPRE antes do card:
--        - PEDIR: o INSERT do pedido checa a FK de_subcolecao_id (= KEY SHARE nela); renomear ou apagar essa subcolecao no OTB/PV e FOR UPDATE nela e, em seguida, o gatilho fn_sync_modelo_subcolecao vai ao card: com o card ja
--          nosso e a subcolecao pedida so no INSERT seria 40P01. Ordem do pedir: card + subcolecao de origem lidos SEM trava numa so consulta (so para achar a origem; card de outra loja = P0002) -> colecao de destino KEY SHARE ->
--          subcolecoes de destino e de ORIGEM numa so consulta, POR ID e em ordem de id, FOR KEY SHARE (por id e nao por nome: se esperar um renomear que commita, o recheck do WHERE na linha nova nao acharia mais o nome
--          antigo e ficaria sem trava) -> modelos FOR UPDATE -> o "de" recalculado da linha travada. Se a origem do card virou OUTRA subcolecao nesse intervalo (uma que NAO seguramos) = P0001 'mural_troca_card_mudou'
--          (recusa, nao refaz: travar outra subcolecao com o card nas maos repetiria o ciclo; o usuario arrasta de novo); se so foi renomeada (mesmo id) ou apagada, o pedido sai com o nome atual / sem id.
--        - APROVAR: pedido lido sem trava (inclui de_subcolecao_id) -> colecao de destino KEY SHARE -> subcolecoes de destino e de origem por id, em ordem de id, KEY SHARE -> modelos FOR UPDATE -> pedido FOR UPDATE (D13).
--          Nao faz INSERT e o UPDATE do pedido nao muda coluna de FK, mas APAGAR a subcolecao de origem no OTB zera de_subcolecao_id do pedido (ON DELETE SET NULL = toma a linha do pedido) e o mesmo Salvar grava o card
--          em seguida: segurando a subcolecao antes do card, esse Salvar espera a subcolecao e nunca chega ao pedido nem ao card.
--        - Cancelar trava SO o pedido. O gatilho velho roda dentro do UPDATE do card (modelos ja travada) e toma os pedidos do card FOR UPDATE: mesma ordem card -> pedido. Dois pedidos simultaneos do mesmo card: o 2o
--          espera a linha do card e recebe 'mural_troca_pendente_existe'.
--      LIMITE CONHECIDO (nenhuma ordem de travas nas RPCs resolve): o Salvar do OTB que APAGA a subcolecao de origem ou de destino de um pedido pendente toma a linha do pedido (SET NULL) e depois grava o card; qualquer OUTRA
--      sessao que mude o card sem passar por estas RPCs (Sheet do Planejamento, UPDATE direto: card -> gatilho velho -> pedido) cruza com ele em ordem inversa = 40P01, sem gravar nada (o Salvar ou a sessao tenta de novo).
--      LIMITE CONHECIDO, 2o CASO (revisao final, A-M3; mesma classe do residual R5c/Ruling 30 de docs/regras/grade-e1-plano-x-card.md): SALVAR a grade do card no Sheet do Planejamento cruzando com PEDIR ou APROVAR uma troca
--      desse MESMO card dentro da MESMA colecao. O Salvar do Sheet toma o card FOR UPDATE e, se a copia da grade no plano muda, depois a colecao FOR UPDATE (derivar o plano); pedir e aprovar tomam a colecao de destino
--      FOR KEY SHARE e depois o card FOR UPDATE: ordens inversas entre duas frentes, e nenhuma ordem de travas das RPCs do Mural resolve os dois lados. O resultado e 40P01 em UMA das duas pessoas: o Postgres desfaz so essa
--      transacao, NADA SE PERDE (nem card, nem pedido) e quem recebe o erro ve o texto de "tente de novo" (erro-mensagem.ts); tentar de novo passa. Raro (exige duas pessoas no mesmo card no mesmo instante).
--
-- NAO MEXE EM funcao nenhuma ja existente (so CREATE de funcoes novas) e em nenhuma tabela existente (so o gatilho novo em modelos). Depende da 940000 SO pelo auxiliar _mural_data_lancamento(uuid,uuid,text) (a data do lancamento
-- na subcolecao/colecao): a guarda abaixo exige que ele exista com este texto (md5 fe1fe681acb4239b4c7ebf4f5f4b2e1f) e e SO isso que ela confere da 940000: o texto e o MESMO no DEPOIS e no NEUTRO da 940000, entao uma 940000 apenas neutralizada
-- tambem passa (o auxiliar so le; as RPCs de vaga nao entram aqui). Sem o auxiliar, ou com ele mudado, a ida recusa com 'mural_troca_dep'.
-- DEPLOY: banco ANTES do site (site novo + banco velho = o Mural nao acha as RPCs; site velho + banco novo = inofensivo, nada chama). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (medidas na copia por diferenca de pg_locks, numa txn revertida): CREATE TABLE com FK = ShareRowExclusive em `tenants`, `modelos`, `colecoes` e `colecao_subcolecoes` ate o COMMIT (leitura passa; escrita nelas espera);
-- CREATE TRIGGER em `modelos` (o do pedido velho) = ShareRowExclusive em modelos ate o COMMIT (escrever nos cards espera): por isso ele e criado perto do fim do arquivo; o gatilho da tabela nova e os 2 indices so pegam a tabela nova (vazia);
-- ALTER PUBLICATION ADD TABLE = ShareUpdateExclusive so na tabela nova. CREATE POLICY dispara o hook supautils (policy_grants) = AccessExclusive nas 23 tabelas de auth/storage/realtime ATE O COMMIT (login/upload/Realtime
-- esperam): por isso a policy e o ULTIMO comando antes do COMMIT (janela de ms). As 8 funcoes so mexem no catalogo. HORARIO CALMO; lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- Idempotente (CREATE ... IF NOT EXISTS / OR REPLACE; gatilhos, publicacao e policy so se faltam). Aceita reaplicar sobre o DEPOIS e sobre o NEUTRO do inverso.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._mural_data_lancamento(uuid,uuid,text)   (da 940000; so conferido, NAO alterado)
--     fe1fe681acb4239b4c7ebf4f5f4b2e1f
--   As 8 funcoes desta migration: cada uma tem de estar ausente OU no DEPOIS OU no NEUTRO (o texto do _down):
--     fn_mural_pedido_unico()                                     DEPOIS 25caf04d93ea13ff71b749f460e1826f  NEUTRO de051cc41ced379f78cdd60311ae4b95
--     fn_mural_pedido_velho()                                     DEPOIS b3cdbc706f80779509424c1b308bfeeb  NEUTRO 71884ed61b7d055992b715b798c827d7
--     _mural_pedir_troca_core(uuid,uuid,uuid,text,text)           DEPOIS c6a1078938ee8d72b220768fff51130b  NEUTRO 53dec68e22311abdcaa74b2fd65331eb
--     mural_pedir_troca(uuid,uuid,uuid,text,text)                 DEPOIS 4d95079eec4eebb31535c37ef0fb93fb  NEUTRO 39b2c6662c0505c3dfcd02f11445e6bd
--     _mural_cancelar_troca_core(uuid)                            DEPOIS 73b0d2e097ec4db6a1ad5d94b0dac06b  NEUTRO b094c856f2506ef065a67ad82437d52f
--     mural_cancelar_troca(uuid)                                  DEPOIS 80013ed28517bd5f400d91015fb511b1  NEUTRO 4add7b43dea4a695adf0951b3bce3a0d
--     _mural_decidir_troca_core(uuid,boolean,text)                DEPOIS 6274e4e91a4f51dd29cc20cac4849d66  NEUTRO 6c65ece66685e870020c79acb5e95aa1
--     mural_decidir_troca(uuid,boolean,text)                      DEPOIS b5e5bb4f387fd40ea547ccad030fa18e  NEUTRO 55b09b8bd226e1278881a20ccffde59b
-- ====================================================================================
-- Volta: supabase/rollback/20261231960000_mural_pedidos_troca_down.sql (NEUTRO: as 3 RPCs recusam 'mural_desativado' e as 2 funcoes de gatilho viram passa-direto; a TABELA, os pedidos e os gatilhos FICAM) e, opcional e
-- DEPOIS, supabase/rollback/20261231960000_mural_pedidos_troca_down_drop.sql (DROP dos gatilhos e das funcoes; a tabela so cai com a confirmacao explicita). Ordem LIFO: o inverso desta vem ANTES dos da 950000 (se viva) e da 940000
-- (o DROP do auxiliar da 940000 quebraria o decidir daqui). Enquanto esta migration estiver viva, os _down_drop mais antigos que varrem o texto das funcoes por nomes (auditoria, T1, kanban) podem recusar: o que esta aqui usa
-- _audit_acao, _exige_modulos e _seg_exige_pagina, por design.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias, loop generico do wipe da loja, md5 do auxiliar da 940000 e das 8 funcoes proprias
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.colecoes') IS NULL OR to_regclass('public.colecao_subcolecoes') IS NULL
     OR to_regclass('public.modelos') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.audit_log') IS NULL
     OR to_regclass('public.integracao_produtos') IS NULL OR to_regclass('public.produtos_acabados') IS NULL OR to_regclass('public.produtos_importados') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._exige_modulos(text[])') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.is_tenant_admin()') IS NULL
     OR to_regprocedure('public.is_super_admin()') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public._wipe_tenant_core(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'mural_troca_dep: objeto de base ausente (tabelas de modelos/colecoes/integracao/produtos/audit_log ou funcoes de seguranca, modulo e auditoria)' USING ERRCODE = 'P0001';
  END IF;
  -- reset_loja/excluir_loja apagam a tabela nova pelo loop generico de _wipe_tenant_core (toda tabela com tenant_id): ele tem de seguir la
  v := pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'));
  IF position('information_schema.columns' IN v) = 0 OR position('column_name = ''tenant_id''' IN v) = 0 OR position('DELETE FROM public.%I WHERE tenant_id = $1' IN v) = 0 THEN
    RAISE EXCEPTION 'mural_troca_dep: _wipe_tenant_core nao tem mais o loop generico por tenant_id - o reset_loja nao apagaria mural_pedidos_troca' USING ERRCODE = 'P0001';
  END IF;
  -- a 940000 viva (SO ela): o auxiliar da data do lancamento e o contrato desta migration
  IF to_regprocedure('public._mural_data_lancamento(uuid,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'mural_troca_dep: public._mural_data_lancamento(uuid,uuid,text) ausente - aplique antes a 20261231940000_mural_vagas' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._mural_data_lancamento(uuid,uuid,text)')));
  IF v IS DISTINCT FROM 'fe1fe681acb4239b4c7ebf4f5f4b2e1f' THEN
    RAISE EXCEPTION 'mural_troca_dep: public._mural_data_lancamento com texto inesperado (md5 %) - outra frente mexeu; confira o contrato e gere de novo', v USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_unico()', '25caf04d93ea13ff71b749f460e1826f', 'de051cc41ced379f78cdd60311ae4b95'),
      ('public.fn_mural_pedido_velho()', 'b3cdbc706f80779509424c1b308bfeeb', '71884ed61b7d055992b715b798c827d7'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'c6a1078938ee8d72b220768fff51130b', '53dec68e22311abdcaa74b2fd65331eb'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '4d95079eec4eebb31535c37ef0fb93fb', '39b2c6662c0505c3dfcd02f11445e6bd'),
      ('public._mural_cancelar_troca_core(uuid)', '73b0d2e097ec4db6a1ad5d94b0dac06b', 'b094c856f2506ef065a67ad82437d52f'),
      ('public.mural_cancelar_troca(uuid)', '80013ed28517bd5f400d91015fb511b1', '4add7b43dea4a695adf0951b3bce3a0d'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6274e4e91a4f51dd29cc20cac4849d66', '6c65ece66685e870020c79acb5e95aa1'),
      ('public.mural_decidir_troca(uuid,boolean,text)', 'b5e5bb4f387fd40ea547ccad030fa18e', '55b09b8bd226e1278881a20ccffde59b')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v NOT IN (r.depois, r.neutro) THEN
        RAISE EXCEPTION 'mural_troca_dep: % ja existe com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) TABELA + indices + privilegios (RLS ligada aqui; a POLICY e o ultimo comando do arquivo: ver TRAVAS no cabecalho)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.mural_pedidos_troca (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  modelo_id uuid NOT NULL REFERENCES public.modelos(id) ON DELETE CASCADE,
  de_colecao_id uuid,
  de_colecao_nome text,
  de_subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE SET NULL,
  de_subcolecao_nome text,
  de_semana text,
  para_colecao_id uuid REFERENCES public.colecoes(id) ON DELETE SET NULL,
  para_colecao_nome text,
  para_subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE SET NULL,
  para_subcolecao_nome text,
  para_semana text,
  motivo text,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'recusado', 'cancelado')),
  pedido_por uuid,
  pedido_por_nome text,
  pedido_em timestamptz NOT NULL DEFAULT now(),
  decidido_por uuid,
  decidido_por_nome text,
  decidido_em timestamptz,
  motivo_decisao text
);
CREATE INDEX IF NOT EXISTS mural_pedidos_troca_modelo_idx ON public.mural_pedidos_troca (modelo_id);
CREATE INDEX IF NOT EXISTS mural_pedidos_troca_tenant_status_idx ON public.mural_pedidos_troca (tenant_id, status);

ALTER TABLE public.mural_pedidos_troca ENABLE ROW LEVEL SECURITY;
-- Realtime: o UPDATE/DELETE chega com a linha inteira (o filtro por card do canal precisa dela)
ALTER TABLE public.mural_pedidos_troca REPLICA IDENTITY FULL;
-- escrita SO pelas RPCs (DEFINER): o cliente so le. A tabela nasce arwd para authenticated (default ACL): tira tudo e devolve so o SELECT.
REVOKE ALL ON TABLE public.mural_pedidos_troca FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mural_pedidos_troca TO authenticated;

-- ======================================================================================================================================
-- 2) GATILHOS (funcoes): 1 pendente por card; o pedido velho (o card mudou por outro caminho)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_mural_pedido_unico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'pendente'
     AND EXISTS (SELECT 1 FROM public.mural_pedidos_troca p WHERE p.modelo_id = NEW.modelo_id AND p.status = 'pendente') THEN
    RAISE EXCEPTION 'mural_troca_pendente_existe' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_mural_pedido_velho()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.mural_pedidos_troca%ROWTYPE;
  v_nome text;
BEGIN
  -- a linha do card ja esta travada por este UPDATE: os pedidos dele vem DEPOIS (mesma ordem card -> pedido das RPCs). Roda tambem sem JWT (renomear subcolecao no OTB): o tenant vem do card.
  FOR p IN SELECT t.* FROM public.mural_pedidos_troca t WHERE t.modelo_id = NEW.id AND t.status = 'pendente' ORDER BY t.pedido_em, t.id FOR UPDATE LOOP
    -- o "de" e a subcolecao pelo nome ATUAL (renomear no OTB nao cancela); sem id (ou apagada) vale o texto guardado
    v_nome := nullif(btrim(coalesce((SELECT s.nome FROM public.colecao_subcolecoes s WHERE s.id = p.de_subcolecao_id), p.de_subcolecao_nome, '')), '');
    IF NEW.colecao_id IS NOT DISTINCT FROM p.de_colecao_id
       AND nullif(btrim(coalesce(NEW.semana, '')), '') IS NOT DISTINCT FROM p.de_semana
       AND nullif(btrim(coalesce(NEW.subcolecao, '')), '') IS NOT DISTINCT FROM v_nome THEN
      IF v_nome IS DISTINCT FROM p.de_subcolecao_nome THEN
        UPDATE public.mural_pedidos_troca t SET de_subcolecao_nome = v_nome WHERE t.id = p.id;
      END IF;
    ELSE
      UPDATE public.mural_pedidos_troca t
         SET status = 'cancelado', decidido_em = now(), motivo_decisao = 'o card mudou por outro caminho'
       WHERE t.id = p.id;
      PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', NEW.id, NEW.tenant_id, 'Pedido de troca de lancamento cancelado: o card mudou por outro caminho',
        jsonb_strip_nulls(jsonb_build_object(
          'de', jsonb_build_object('Coleção', p.de_colecao_nome, 'Subcoleção', v_nome, 'Lançamento', p.de_semana),
          'para', jsonb_build_object('Coleção', p.para_colecao_nome, 'Subcoleção', p.para_subcolecao_nome, 'Lançamento', p.para_semana),
          'pedido_por_nome', p.pedido_por_nome,
          'motivo_decisao', 'o card mudou por outro caminho')), false);
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

-- ======================================================================================================================================
-- 3) PEDIR a troca
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_pedir_troca_core(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_sem text := nullif(btrim(coalesce(_para_semana, '')), '');
  v_mot text := left(nullif(btrim(coalesce(_motivo, '')), ''), 500);
  v_m public.modelos%ROWTYPE;
  v_para_col text;
  v_col_ok boolean := false;
  v_para_sub text;
  v_sub_ok boolean := false;
  v_de_col text;
  v_de_sub text;
  v_de_sub_id uuid;
  v_de_sem text;
  v_nome text;
  v_id uuid;
  v_o_sub_id uuid;
  v_o_seg uuid;
  v_r record;
BEGIN
  -- ORDEM UNICA de travas (a do Plan. Tecido: colecao antes do card; e toda linha que o INSERT confere por FK antes do card): o DESTINO e a subcolecao de ORIGEM do card (FOR KEY SHARE: ninguem a apaga nem
  -- renomeia no meio) ANTES da linha do card. Origem travada DEPOIS do card = 40P01 contra o Salvar do OTB/PV (renomear/apagar a subcolecao: FOR UPDATE nela e o gatilho que leva o nome novo aos cards vai ao card).
  -- 1) o card e a subcolecao de origem dele lidos SEM trava e numa so consulta (um so retrato), so para saber que linhas travar (card de outra loja e card inexistente: o MESMO P0002)
  SELECT s.id INTO v_o_sub_id
    FROM public.modelos m
    LEFT JOIN public.colecao_subcolecoes s ON s.colecao_id = m.colecao_id AND s.tenant_id = v_tenant AND s.nome = nullif(btrim(coalesce(m.subcolecao, '')), '')
   WHERE m.id = _modelo_id AND m.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- 2) a colecao de destino e, numa so consulta e em ordem de id, as subcolecoes de destino e de origem (POR ID: esperando um renomear que commita, o recheck do WHERE por nome nao acharia a linha nova)
  IF _para_colecao_id IS NOT NULL THEN
    SELECT c.nome INTO v_para_col FROM public.colecoes c WHERE c.id = _para_colecao_id AND c.tenant_id = v_tenant FOR KEY SHARE;
    v_col_ok := FOUND;
  END IF;
  FOR v_r IN SELECT s.id, s.colecao_id, s.nome FROM public.colecao_subcolecoes s
              WHERE s.tenant_id = v_tenant AND s.id IN (v_o_sub_id, _para_subcolecao_id) ORDER BY s.id FOR KEY SHARE LOOP
    IF v_r.id = v_o_sub_id THEN
      v_o_seg := v_r.id;  -- a subcolecao de origem que seguramos
    END IF;
    IF v_col_ok AND v_r.id = _para_subcolecao_id AND v_r.colecao_id = _para_colecao_id THEN
      v_para_sub := nullif(btrim(v_r.nome), '');
      v_sub_ok := true;
    END IF;
  END LOOP;
  -- 3) so agora o card
  SELECT * INTO v_m FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';  -- card de outra loja e card inexistente: o MESMO erro
  END IF;
  IF coalesce(v_m.lacrado, false) THEN
    RAISE EXCEPTION 'mural_troca_lacrado' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_m.lancado, false) THEN
    RAISE EXCEPTION 'mural_troca_lancado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.integracao_produtos i WHERE i.modelo_id = v_m.id AND i.tenant_id = v_tenant AND i.estado IN ('integravel', 'integrado')) THEN
    RAISE EXCEPTION 'mural_troca_integracao' USING ERRCODE = 'P0001';
  END IF;
  -- destino: colecao da loja, subcolecao dessa colecao (se veio), lancamento = o numero (inteiro positivo, como nas vagas)
  IF NOT v_col_ok OR (_para_subcolecao_id IS NOT NULL AND NOT v_sub_ok) OR v_sem IS NULL OR v_sem !~ '^[1-9][0-9]{0,8}$' THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  v_de_sem := nullif(btrim(coalesce(v_m.semana, '')), '');
  v_de_sub := nullif(btrim(coalesce(v_m.subcolecao, '')), '');
  IF v_m.colecao_id IS NOT DISTINCT FROM _para_colecao_id AND v_de_sem IS NOT DISTINCT FROM v_sem AND v_de_sub IS NOT DISTINCT FROM v_para_sub THEN
    RAISE EXCEPTION 'mural_troca_destino_igual' USING ERRCODE = 'P0001';
  END IF;
  -- o "de": o rotulo da colecao do card (pelo id, ou o texto quando o card so tem o texto) e a subcolecao da colecao com o nome do card
  v_de_col := coalesce((SELECT nullif(btrim(c.nome), '') FROM public.colecoes c WHERE c.id = v_m.colecao_id AND c.tenant_id = v_tenant), nullif(btrim(v_m.colecao), ''));
  IF v_de_sub IS NOT NULL AND v_m.colecao_id IS NOT NULL THEN
    SELECT s.id INTO v_de_sub_id FROM public.colecao_subcolecoes s WHERE s.colecao_id = v_m.colecao_id AND s.tenant_id = v_tenant AND s.nome = v_de_sub;
  END IF;
  -- a origem do card (relida da linha TRAVADA) ainda e a subcolecao que seguramos (mesmo id, mesmo renomeada), ou nao tem id (sem subcolecao, texto solto ou subcolecao apagada)? Se virou OUTRA subcolecao, ela nao esta
  -- travada e travar agora, com o card nas maos, repetiria o ciclo: recusa (o card mudou entre a leitura e a trava) e o usuario arrasta de novo.
  IF v_de_sub_id IS NOT NULL AND v_de_sub_id IS DISTINCT FROM v_o_seg THEN
    RAISE EXCEPTION 'mural_troca_card_mudou' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(nullif(btrim(u.nome), ''), 'Sem nome') INTO v_nome FROM public.users u WHERE u.id = v_uid;
  v_nome := coalesce(v_nome, 'Sem nome');
  -- o gatilho trg_mural_pedido_unico recusa o 2o pendente do card (a linha dele esta travada acima: o 2o pedido simultaneo espera e recebe a recusa)
  INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, de_colecao_id, de_colecao_nome, de_subcolecao_id, de_subcolecao_nome, de_semana,
                                          para_colecao_id, para_colecao_nome, para_subcolecao_id, para_subcolecao_nome, para_semana, motivo, pedido_por, pedido_por_nome)
  VALUES (v_tenant, v_m.id, v_m.colecao_id, v_de_col, v_de_sub_id, v_de_sub, v_de_sem,
          _para_colecao_id, v_para_col, _para_subcolecao_id, v_para_sub, v_sem, v_mot, v_uid, v_nome)
  RETURNING id INTO v_id;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_m.id, v_tenant, 'Pedido de troca de lancamento',
    jsonb_strip_nulls(jsonb_build_object(
      'de', jsonb_build_object('Coleção', v_de_col, 'Subcoleção', v_de_sub, 'Lançamento', v_de_sem),
      'para', jsonb_build_object('Coleção', v_para_col, 'Subcoleção', v_para_sub, 'Lançamento', v_sem),
      'motivo', v_mot)), false);
  RETURN v_id;
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_pedir_troca(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text)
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
  RETURN public._mural_pedir_troca_core(_modelo_id, _para_colecao_id, _para_subcolecao_id, _para_semana, _motivo);
END
$function$;

-- ======================================================================================================================================
-- 4) CANCELAR o pedido (so quem pediu ou o admin da loja)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_cancelar_troca_core(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_autor uuid;
  v_p public.mural_pedidos_troca%ROWTYPE;
  v_nome text;
BEGIN
  -- posse ANTES de tudo (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002)
  SELECT t.pedido_por INTO v_autor FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';
  END IF;
  IF v_autor IS DISTINCT FROM v_uid AND NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'mural_sem_permissao_autor' USING ERRCODE = '42501';
  END IF;
  -- so o pedido e travado (o card nao): nenhum ciclo possivel com o gatilho velho nem com a aprovacao
  SELECT * INTO v_p FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';  -- o card foi apagado no meio e levou o pedido
  END IF;
  IF v_p.status <> 'pendente' THEN
    RAISE EXCEPTION 'mural_troca_ja_decidida' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(nullif(btrim(u.nome), ''), 'Sem nome') INTO v_nome FROM public.users u WHERE u.id = v_uid;
  v_nome := coalesce(v_nome, 'Sem nome');
  UPDATE public.mural_pedidos_troca t
     SET status = 'cancelado', decidido_por = v_uid, decidido_por_nome = v_nome, decidido_em = now()
   WHERE t.id = v_p.id;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_p.modelo_id, v_tenant, 'Pedido de troca de lancamento cancelado',
    jsonb_strip_nulls(jsonb_build_object(
      'de', jsonb_build_object('Coleção', v_p.de_colecao_nome, 'Subcoleção', v_p.de_subcolecao_nome, 'Lançamento', v_p.de_semana),
      'para', jsonb_build_object('Coleção', v_p.para_colecao_nome, 'Subcoleção', v_p.para_subcolecao_nome, 'Lançamento', v_p.para_semana),
      'pedido_por_nome', v_p.pedido_por_nome,
      'decidido_por_nome', v_nome)), false);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_cancelar_troca(_pedido_id uuid)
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
  PERFORM public._mural_cancelar_troca_core(_pedido_id);
END
$function$;

-- ======================================================================================================================================
-- 5) DECIDIR o pedido (aprovar move o card; recusar so fecha o pedido)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_decidir_troca_core(_pedido_id uuid, _aprovar boolean, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_aprovar boolean := coalesce(_aprovar, false);
  v_mot text := left(nullif(btrim(coalesce(_motivo, '')), ''), 500);
  v_modelo uuid;
  v_pcol uuid;
  v_psub uuid;
  v_osub uuid;
  v_p public.mural_pedidos_troca%ROWTYPE;
  v_m public.modelos%ROWTYPE;
  v_nome text;
  v_de_nome text;
  v_cnome text;
  v_cmes uuid;
  v_cano uuid;
  v_sub_nome text;
  v_data date;
  v_mesma boolean;
BEGIN
  -- 1) o pedido lido SEM trava (so o card e o destino): sem oraculo, id de outra loja e id inexistente dao o MESMO P0002
  SELECT t.modelo_id, t.para_colecao_id, t.para_subcolecao_id, t.de_subcolecao_id INTO v_modelo, v_pcol, v_psub, v_osub
    FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';
  END IF;
  -- 2) ORDEM UNICA de travas (D13, a do Plan. Tecido): colecao de destino e subcolecoes de destino e de ORIGEM (FOR KEY SHARE, por id, em ordem de id) -> card FOR UPDATE -> pedido FOR UPDATE. So aprovar mexe no card,
  -- entao so ele trava o card e o destino. A subcolecao de origem entra porque apagar essa subcolecao no OTB zera de_subcolecao_id do pedido (ON DELETE SET NULL = a linha do pedido) e o mesmo Salvar grava o card em seguida:
  -- com o card e o pedido ja nossos, em ordem inversa, seria 40P01. Segurando a subcolecao antes do card, esse Salvar espera a subcolecao e nunca chega ao pedido nem ao card.
  IF v_aprovar THEN
    IF v_pcol IS NOT NULL THEN
      PERFORM 1 FROM public.colecoes c WHERE c.id = v_pcol AND c.tenant_id = v_tenant FOR KEY SHARE;
    END IF;
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.tenant_id = v_tenant AND s.id IN (v_osub, v_psub) ORDER BY s.id FOR KEY SHARE;
    SELECT * INTO v_m FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';  -- o card foi apagado no meio e levou o pedido
    END IF;
  END IF;
  SELECT * INTO v_p FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';
  END IF;
  IF v_p.status <> 'pendente' THEN
    RAISE EXCEPTION 'mural_troca_ja_decidida' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_aprovar AND v_mot IS NULL THEN
    RAISE EXCEPTION 'mural_troca_motivo_obrigatorio' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(nullif(btrim(u.nome), ''), 'Sem nome') INTO v_nome FROM public.users u WHERE u.id = v_uid;
  v_nome := coalesce(v_nome, 'Sem nome');
  v_mesma := v_p.pedido_por IS NOT DISTINCT FROM v_uid;

  -- RECUSAR: so fecha o pedido; o card nao muda
  IF NOT v_aprovar THEN
    UPDATE public.mural_pedidos_troca t
       SET status = 'recusado', decidido_por = v_uid, decidido_por_nome = v_nome, decidido_em = now(), motivo_decisao = v_mot
     WHERE t.id = v_p.id;
    PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_p.modelo_id, v_tenant, 'Troca de lancamento recusada',
      jsonb_strip_nulls(jsonb_build_object(
        'de', jsonb_build_object('Coleção', v_p.de_colecao_nome, 'Subcoleção', v_p.de_subcolecao_nome, 'Lançamento', v_p.de_semana),
        'para', jsonb_build_object('Coleção', v_p.para_colecao_nome, 'Subcoleção', v_p.para_subcolecao_nome, 'Lançamento', v_p.para_semana),
        'pedido_por_nome', v_p.pedido_por_nome,
        'decidido_por_nome', v_nome,
        'mesma_pessoa', v_mesma,
        'motivo_decisao', v_mot)), false);
    RETURN jsonb_build_object('status', 'recusado', 'aviso', NULL::text);
  END IF;

  -- APROVAR: confere de novo tudo que pode ter mudado desde o pedido
  IF coalesce(v_m.lacrado, false) THEN
    RAISE EXCEPTION 'mural_troca_lacrado' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_m.lancado, false) THEN
    RAISE EXCEPTION 'mural_troca_lancado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.integracao_produtos i WHERE i.modelo_id = v_m.id AND i.tenant_id = v_tenant AND i.estado IN ('integravel', 'integrado')) THEN
    RAISE EXCEPTION 'mural_troca_integracao' USING ERRCODE = 'P0001';
  END IF;
  -- o card ainda esta no "de"? (o MESMO predicado do gatilho velho: a subcolecao pelo nome ATUAL do id, ou o texto guardado)
  v_de_nome := nullif(btrim(coalesce((SELECT s.nome FROM public.colecao_subcolecoes s WHERE s.id = v_p.de_subcolecao_id), v_p.de_subcolecao_nome, '')), '');
  IF NOT (v_m.colecao_id IS NOT DISTINCT FROM v_p.de_colecao_id
          AND nullif(btrim(coalesce(v_m.semana, '')), '') IS NOT DISTINCT FROM v_p.de_semana
          AND nullif(btrim(coalesce(v_m.subcolecao, '')), '') IS NOT DISTINCT FROM v_de_nome) THEN
    RAISE EXCEPTION 'mural_troca_card_mudou' USING ERRCODE = 'P0001';
  END IF;
  -- o destino ainda existe? (apagar a colecao ou a subcolecao zera o id no pedido: SET NULL)
  IF v_p.para_colecao_id IS NULL OR (v_p.para_subcolecao_nome IS NOT NULL AND v_p.para_subcolecao_id IS NULL) THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  SELECT c.nome, c.mes_id, c.ano_id INTO v_cnome, v_cmes, v_cano FROM public.colecoes c WHERE c.id = v_p.para_colecao_id AND c.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF v_p.para_subcolecao_id IS NOT NULL THEN
    SELECT s.nome INTO v_sub_nome FROM public.colecao_subcolecoes s WHERE s.id = v_p.para_subcolecao_id AND s.colecao_id = v_p.para_colecao_id AND s.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- o pedido vira 'aprovado' ANTES de mexer no card: o gatilho velho (que dispara no UPDATE do card) so olha pendentes e nao o toca
  UPDATE public.mural_pedidos_troca t
     SET status = 'aprovado', decidido_por = v_uid, decidido_por_nome = v_nome, decidido_em = now(), motivo_decisao = v_mot
   WHERE t.id = v_p.id;
  v_data := public._mural_data_lancamento(v_p.para_colecao_id, v_p.para_subcolecao_id, v_p.para_semana);
  UPDATE public.modelos m
     SET colecao_id = v_p.para_colecao_id, colecao = v_cnome, subcolecao = v_sub_nome, semana = v_p.para_semana,
         data_lancamento = coalesce(v_data, m.data_lancamento), mes_id = coalesce(m.mes_id, v_cmes), ano_id = coalesce(m.ano_id, v_cano)
   WHERE m.id = v_m.id AND m.tenant_id = v_tenant;
  -- card comprado: o produto espelho acompanha (D19); recusa de gatilho do produto sobe e desfaz a aprovacao inteira
  IF v_m.origem = 'revenda' THEN
    UPDATE public.produtos_acabados x SET colecao_id = v_p.para_colecao_id, subcolecao = v_sub_nome, semana = v_p.para_semana
     WHERE x.modelo_id = v_m.id AND x.tenant_id = v_tenant;
  ELSIF v_m.origem = 'importado' THEN
    UPDATE public.produtos_importados x SET colecao_id = v_p.para_colecao_id, subcolecao = v_sub_nome, semana = v_p.para_semana
     WHERE x.modelo_id = v_m.id AND x.tenant_id = v_tenant;
  END IF;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_m.id, v_tenant, 'Troca de lancamento aprovada',
    jsonb_strip_nulls(jsonb_build_object(
      'de', jsonb_build_object('Coleção', v_p.de_colecao_nome, 'Subcoleção', v_de_nome, 'Lançamento', v_p.de_semana),
      'para', jsonb_build_object('Coleção', v_cnome, 'Subcoleção', v_sub_nome, 'Lançamento', v_p.para_semana),
      'pedido_por_nome', v_p.pedido_por_nome,
      'decidido_por_nome', v_nome,
      'mesma_pessoa', v_mesma,
      'motivo_decisao', v_mot)), false);
  RETURN jsonb_build_object('status', 'aprovado', 'aviso', CASE WHEN v_data IS NULL THEN 'sem_data_no_destino' ELSE NULL END);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_decidir_troca(_pedido_id uuid, _aprovar boolean, _motivo text)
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
  PERFORM public._seg_exige_pagina('criacao_planejamento:aprovar_troca_lancamento');
  RETURN public._mural_decidir_troca_core(_pedido_id, _aprovar, _motivo);
END
$function$;

-- ======================================================================================================================================
-- 6) PRIVILEGIOS DAS FUNCOES (invariante 9): os _core e as funcoes de gatilho so por dentro; os wrappers so para quem esta logado
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public.fn_mural_pedido_unico() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_mural_pedido_velho() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_pedir_troca_core(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_cancelar_troca_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_decidir_troca_core(uuid, boolean, text) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.mural_pedir_troca(uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_pedir_troca(uuid, uuid, uuid, text, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_cancelar_troca(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_cancelar_troca(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_decidir_troca(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_decidir_troca(uuid, boolean, text) TO authenticated, service_role;

-- ======================================================================================================================================
-- 7) GATILHO "1 pendente por card" (na tabela nova, vazia) e REALTIME (so se a publicacao existe e a tabela ainda nao esta nela)
-- ======================================================================================================================================
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND t.tgname = 'trg_mural_pedido_unico' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_mural_pedido_unico BEFORE INSERT ON public.mural_pedidos_troca
      FOR EACH ROW EXECUTE FUNCTION public.fn_mural_pedido_unico();
  END IF;
END
$gat$;

DO $rt$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mural_pedidos_troca;
  END IF;
END
$rt$;

-- ======================================================================================================================================
-- 8) GATILHO DO PEDIDO VELHO em modelos: criado AQUI, perto do fim (CREATE TRIGGER = ShareRowExclusive em modelos ate o COMMIT: a janela e so o que falta do arquivo)
-- ======================================================================================================================================
DO $velho$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_mural_pedido_velho' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_mural_pedido_velho AFTER UPDATE OF colecao_id, subcolecao, semana ON public.modelos
      FOR EACH ROW
      WHEN (OLD.colecao_id IS DISTINCT FROM NEW.colecao_id OR OLD.subcolecao IS DISTINCT FROM NEW.subcolecao OR OLD.semana IS DISTINCT FROM NEW.semana)
      EXECUTE FUNCTION public.fn_mural_pedido_velho();
  END IF;
END
$velho$;

-- ======================================================================================================================================
-- 9) POS-CONDICOES (tudo menos a policy)
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_unico()', '25caf04d93ea13ff71b749f460e1826f'),
      ('public.fn_mural_pedido_velho()', 'b3cdbc706f80779509424c1b308bfeeb'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'c6a1078938ee8d72b220768fff51130b'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '4d95079eec4eebb31535c37ef0fb93fb'),
      ('public._mural_cancelar_troca_core(uuid)', '73b0d2e097ec4db6a1ad5d94b0dac06b'),
      ('public.mural_cancelar_troca(uuid)', '80013ed28517bd5f400d91015fb511b1'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6274e4e91a4f51dd29cc20cac4849d66'),
      ('public.mural_decidir_troca(uuid,boolean,text)', 'b5e5bb4f387fd40ea547ccad030fa18e')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_troca_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 8 funcoes: DEFINER + search_path=public; sem EXECUTE para PUBLIC
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public.fn_mural_pedido_unico()'), to_regprocedure('public.fn_mural_pedido_velho()'),
                             to_regprocedure('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'), to_regprocedure('public.mural_pedir_troca(uuid,uuid,uuid,text,text)'),
                             to_regprocedure('public._mural_cancelar_troca_core(uuid)'), to_regprocedure('public.mural_cancelar_troca(uuid)'),
                             to_regprocedure('public._mural_decidir_troca_core(uuid,boolean,text)'), to_regprocedure('public.mural_decidir_troca(uuid,boolean,text)')]::oid[] LOOP
    IF v_o IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mural_troca_pos: funcao ausente ou fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_troca_pos: PUBLIC com EXECUTE (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- os 5 de dentro: nem anon nem authenticated; os 3 wrappers: authenticated e service_role sim, anon nao
  IF has_function_privilege('anon', 'public.fn_mural_pedido_unico()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_mural_pedido_unico()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_mural_pedido_velho()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_mural_pedido_velho()', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_cancelar_troca_core(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_cancelar_troca_core(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_cancelar_troca(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_cancelar_troca(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR NOT has_function_privilege('service_role', 'public.mural_cancelar_troca(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_troca_pos: grants de EXECUTE errados' USING ERRCODE = 'P0001';
  END IF;
  -- tabela: authenticated SO le; anon nada; RLS ligada; REPLICA IDENTITY FULL; os 2 gatilhos; publicada no Realtime
  IF NOT has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'SELECT')
     OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'INSERT') OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'DELETE') OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'REFERENCES') OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'TRIGGER')
     OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'SELECT') OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'INSERT')
     OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'UPDATE') OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'DELETE') THEN
    RAISE EXCEPTION 'mural_troca_pos: privilegios da tabela errados (authenticated so SELECT; anon nada)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.mural_pedidos_troca'::regclass AND c.relrowsecurity AND c.relreplident = 'f') THEN
    RAISE EXCEPTION 'mural_troca_pos: RLS desligada ou REPLICA IDENTITY diferente de FULL' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND t.tgname = 'trg_mural_pedido_unico' AND NOT t.tgisinternal AND t.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_mural_pedido_velho' AND NOT t.tgisinternal AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'mural_troca_pos: gatilho trg_mural_pedido_unico ou trg_mural_pedido_velho ausente' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca') THEN
    RAISE EXCEPTION 'mural_troca_pos: tabela fora da publicacao supabase_realtime' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- ======================================================================================================================================
-- 10) POLICY (o ULTIMO comando antes do COMMIT: o hook supautils prende ~23 tabelas de auth/storage/realtime ate o COMMIT)
-- ======================================================================================================================================
DO $pol$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND policyname = 'mural_pedidos_troca_sel') THEN
    CREATE POLICY mural_pedidos_troca_sel ON public.mural_pedidos_troca FOR SELECT
      USING (tenant_id = get_user_tenant_id());
  END IF;
END
$pol$;

NOTIFY pgrst, 'reload schema';

COMMIT;
