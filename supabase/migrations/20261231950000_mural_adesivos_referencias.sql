-- Mural em Estilo & Engenharia, Parte 2 (Tarefa 11, BANCO): os ADESIVOS, as FOTOS DE REFERENCIA (subidas no Mural, a ordem e as escondidas) e a APARENCIA da faixa de cada colecao e do painel de cada subcolecao.
-- Desenho: docs/superpowers/specs (Mural, secoes 5.4, 5.6, 5.9, 6.2, 6.3 e 6.6) e plano docs/superpowers/plans/2026-12-21-mural-estilo-engenharia.md (D23-D25, D27, D35-D37, D43). A escrita e SO pelas RPCs; a leitura e da propria loja (RLS)
-- e chega ao vivo pelo Realtime. Qualquer pessoa que EDITA o Planejamento muda a aparencia e as fotos de referencia de qualquer colecao/subcolecao da loja (e a parede da equipe).
--
-- O QUE MUDA:
--   1) 4 TABELAS (todas com tenant_id e RLS por loja; authenticated so tem SELECT; anon nada; gatilho fn_audit; REPLICA IDENTITY FULL; publicadas em supabase_realtime):
--        mural_adesivos(id, tenant_id, colecao_id -> colecoes CASCADE, subcolecao_id -> colecao_subcolecoes SET NULL, x, y, texto, cor [amarelo|rosa|azul|verde|laranja], autor_id, autor_nome, criado_em, atualizado_em, rev).
--        mural_referencias(id, tenant_id, colecao_id CASCADE, subcolecao_id SET NULL, path, enviado_por, enviado_por_nome, criado_em): SO as fotos SUBIDAS no Mural (uma linha por arquivo; a foto de card NUNCA ganha linha).
--        mural_referencias_arranjo(id, tenant_id, colecao_id CASCADE, subcolecao_id CASCADE, ordem text[], escondidas text[], rev, atualizado_por, atualizado_por_nome, atualizado_em): UMA linha por escopo (colecao + subcolecao;
--          subcolecao nula = o painel "Sem subcolecao" da colecao). `ordem` = os caminhos das DUAS fontes na ordem em que aparecem; `escondidas` = caminhos de fotos de card escondidas no Mural. Os caminhos sao so rotulos.
--        mural_aparencia(id, tenant_id, colecao_id CASCADE, subcolecao_id CASCADE, alvo [faixa|painel], cor_fundo, cor_titulo, fonte_titulo, tamanho_titulo, rev, atualizado_por, atualizado_por_nome, atualizado_em): UMA linha por alvo
--          (colecao, subcolecao, alvo); campo nulo = o padrao do sistema naquele campo. As chaves de fonte e de tamanho sao as MESMAS de FONTES_TITULO/TAMANHOS_TITULO da tela (um teste da Task 12C compara lendo este arquivo).
--        Unicidade SEM `UNIQUE` (a regra do embed; e `UNIQUE` nao segura o escopo nulo): indice plano + gatilho BEFORE INSERT (P0001 mural_referencias_arranjo_duplicado / mural_aparencia_duplicada).
--        Indices planos em colecao_id e subcolecao_id (adesivos e referencias), em (colecao_id, subcolecao_id) (arranjo) e em (colecao_id, subcolecao_id, alvo) (aparencia). Apagar a subcolecao no OTB nao falha: adesivo e foto subida
--        ficam sem subcolecao (vao para o painel "Sem subcolecao"); o arranjo e a aparencia DELA somem (cascata); apagar a colecao leva as 4 tabelas.
--   2) 5 RPCs (wrapper SECURITY DEFINER + _core; login -> modulo Criacao -> pagina criacao_planejamento -> _core; nenhuma usa o modulo OTB). Erros ASCII `prefixo: detalhe` (a tela os traduz em src/lib/erro-mensagem.ts):
--        mural_salvar_adesivo(id, colecao, subcolecao, x, y, texto, cor, rev_base) -> {id, rev}: id nulo CRIA (autor = quem chama); senao EDITA texto, cor, posicao e a subcolecao (o adesivo muda de painel arrastando), so o autor ou o admin da loja
--          (42501 mural_sem_permissao_autor); rev diferente = P0409 conflito_versao: mural_adesivo; P0001 mural_adesivo_texto_vazio | mural_adesivo_texto_longo (500) | mural_cor_invalida | mural_adesivo_invalido: colecao|subcolecao|posicao.
--        mural_excluir_adesivo(id) -> void: o autor ou o admin; inexistente ou de outra loja = P0002 nao_encontrado: mural_adesivo (o mesmo erro, sem oraculo).
--        mural_salvar_referencias(colecao, subcolecao, ordem, escondidas, adicionar, remover, rev_base) -> {rev, removidos, adicionados:[{id, path}]}: a UNICA porta de escrita das 2 tabelas de referencias; a janela grava tudo de uma vez.
--          `removidos` = so os caminhos cujo ARQUIVO a tela apaga do bucket: o caminho removido que volta em `adicionar` na MESMA chamada NAO entra (a linha nova usa o mesmo arquivo) e fica na posicao que a ordem enviada deu; a Auditoria (removeu/adicionou) conta os dois.
--          Ordem das checagens: colecao/subcolecao da loja (mural_referencia_invalida), trava por escopo (pg_advisory_xact_lock), versao (P0409 conflito_versao: mural_referencias), listas limpas e limitadas (mural_referencias_limite),
--          remover (P0002 nao_encontrado: mural_referencia), adicionar (mural_path_invalido), escondidas (mural_referencia_invalida: escondida - foto subida se EXCLUI, nao se esconde), depois as gravacoes e UM registro na Auditoria.
--        mural_salvar_aparencia(colecao, subcolecao, alvo, cor_fundo, cor_titulo, fonte, tamanho, rev_base) -> {id, rev}: cores #rrggbb (so minusculas gravadas; #AABBCC e aceito), em par; fonte e tamanho da lista; ao menos um campo;
--          P0001 mural_aparencia_invalida: alvo|colecao|subcolecao|cor_fundo|cor_titulo|cores|fonte|tamanho|vazia; P0409 conflito_versao: mural_aparencia.
--        mural_limpar_aparencia(colecao, subcolecao, alvo, rev_base) -> {removida}: o "Voltar ao padrao"; confere o rev; sem linha e rev_base 0 = {removida: false} sem gravar nem auditar.
--      Todo _core recebe a LOJA por parametro (o wrapper passa get_user_tenant_id()) e o autor vem de auth.uid(). Os _core e as 2 funcoes de gatilho: EXECUTE revogado de PUBLIC, anon e authenticated (invariante 9); os 5 wrappers:
--      authenticated e service_role. Travas na ordem unica colecao -> subcolecao -> (trava do escopo) -> linha: o Salvar do OTB que apaga subcolecao nunca fecha ciclo com elas.
--   3) AUDITORIA: o gatilho fn_audit das 4 tabelas grava toda escrita feita por fora das RPCs; dentro de mural_salvar_referencias e mural_salvar_aparencia/mural_limpar_aparencia o gatilho das tabelas delas fica calado
--      (app.audit_silencio, devolvido ao valor de antes na saida) porque a propria funcao grava UM registro nomeado por _audit_acao (entidade Mural, verbo editou, autor = quem chamou, com o que mudou).
--      Adesivos: o proprio gatilho registra criar, editar e excluir (autor = quem chamou).
--   4) _auditoria_area(text) REDEFINIDA (a da 20261231650000): toda tabela cujo nome comeca por `mural_` cai na area Planejamento (hoje cairiam em "outros"). So a lista fechada de prefixos ganha 1 clausula; a ACL
--      (so service_role) e a pureza ficam. Por prefixo, nao por nome: serve para as tabelas das outras migrations do Mural, na ordem em que forem aplicadas (nenhuma precisa existir). O `_down` devolve o texto EXATO de antes.
--      ATENCAO: Com esta viva o md5 de _auditoria_area NAO e o pinado pela 650000: reaplicar a 650000 ou rodar o `_down` dela RECUSA (audg650_texto / audg650_down_texto) - desfaca ESTA antes (LIFO). O espelho do teste vive em
--      tests/integration/audg-sucessores-md5.ts (MD5_650_SUCESSORES) e na fixture AREAS_POR_TABELA.
--
-- DEPENDENCIAS: a 940000 (as vagas) VIVA - nao neutralizada - e a 650000 da Auditoria (a _auditoria_area). NAO exige nem recusa a 960000/970000 (nada aqui as cita; na copia local elas ja estao vivas, no kit vem depois).
-- NAO MEXE EM tabela nem funcao ja existente, EXCETO `_auditoria_area` (item 4).
-- DEPLOY: banco ANTES do site (site novo + banco velho = o Mural nao acha as RPCs; site velho + banco novo = inofensivo, nada chama). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (CREATE TABLE com FK = ShareRowExclusive em `tenants`, `colecoes` e `colecao_subcolecoes` ate o COMMIT: leitura passa, escrita nelas espera; CREATE POLICY dispara o hook supautils (policy_grants) = AccessExclusive nas
-- 23 tabelas de auth/storage/realtime ATE O COMMIT: por isso as 4 policies sao o ULTIMO comando antes do COMMIT, numa janela de ms). ALTER PUBLICATION ADD TABLE = ShareUpdateExclusive so na tabela nova; REPLICA IDENTITY, indices e
-- gatilhos tambem so nela (vazia). As 13 funcoes so mexem no catalogo. HORARIO CALMO; lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- Idempotente (CREATE ... IF NOT EXISTS / OR REPLACE; gatilho, publicacao e policy so se faltam). Aceita reaplicar sobre o DEPOIS e sobre o NEUTRO do inverso.
-- ARQUIVOS DO BUCKET: as fotos subidas ficam no bucket `modelos`, pasta `<loja>/mural/<colecao>/`; nenhum dos 3 arquivos (ida, _down, _down_drop) apaga arquivo do bucket (quem os apaga e a tela, pelo `removidos` da RPC).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._auditoria_area(text)   ANTES e961103cf0f1f5c2ca0adcad6880dca4 (a da 650000)  DEPOIS 4d0254b7752424a01a8c9d5292fc5e11   (o _down devolve o ANTES)
--   As 12 funcoes novas: cada uma tem de estar ausente OU no DEPOIS OU no NEUTRO (o texto do _down):
--     _mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)                  DEPOIS 00a474c41523c52331890905486885de  NEUTRO b9cfc569f4477991b1177cf627303650
--     mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)                             DEPOIS 7365d2ee522b8a2f176a0fe4f912f7e9  NEUTRO 48621fb584a77dda6896666fa88cec94
--     _mural_excluir_adesivo_core(uuid,uuid)                                                             DEPOIS f5127e62488ffd21366a4fb0ce9695b7  NEUTRO 882bcd9b0d757bd381f17ed3f41402c4
--     mural_excluir_adesivo(uuid)                                                                        DEPOIS 7ba41d4f41567e96011ebb6996d48694  NEUTRO 3aba9721438f0772423a55618a980dd7
--     _mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)                 DEPOIS 21929e3c83eada011d120fb9d3861282  NEUTRO 0e49b8f3187609a7c2b0b89bc30e9030
--     mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)                            DEPOIS 8171228415bbb5e37783651e21679a65  NEUTRO 04110a928e1fa22a7b56a5987c62e868
--     _mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)                      DEPOIS 862054aac9a784b6e03b04ce8d83b591  NEUTRO 2cff8e1bff407cae7996bf9140658a80
--     mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)                                 DEPOIS 0527a7e8a6c31bec0df4c6dfa8949ef0  NEUTRO a5b12eed818b796d631fba9d89e89059
--     _mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)                                          DEPOIS 3eea4b00fe545cbd425e035e7eee4695  NEUTRO 3d8c5d2cce70ee3ec3dbe624f135b95b
--     mural_limpar_aparencia(uuid,uuid,text,integer)                                                     DEPOIS 716952aec4925e7b7cacc7ec1a90c6c0  NEUTRO 93afe038dd466db660b7107a96aefd76
--     _mural_referencias_arranjo_unico()                                                                 DEPOIS 483d4c40b682fc0bfcc7583ced18ce64  NEUTRO fbf53949da60e679d1b77fa55d50cbd5
--     _mural_aparencia_unica()                                                                           DEPOIS d3029e9671fc16437018c697b875a814  NEUTRO 8e2a465c73d5c1600d6338c3110bf624
-- ====================================================================================
-- Volta: supabase/rollback/20261231950000_mural_adesivos_referencias_down.sql (NEUTRO: as 5 RPCs e os 5 _core recusam 'mural_desativado', as 2 funcoes de gatilho viram passa-direto e a _auditoria_area volta ao texto de ANTES;
-- as 4 TABELAS, os dados, os gatilhos e a publicacao FICAM) e, opcional e DEPOIS, supabase/rollback/20261231950000_mural_adesivos_referencias_down_drop.sql (DROP das funcoes e dos gatilhos; as 4 tabelas so caem com a confirmacao
-- explicita). Ordem LIFO com as irmas: o inverso da 970000, o da 960000 (se vivas) vem ANTES deste; o da 940000 vem DEPOIS. E ANTES de qualquer reaplicacao ou inverso da 650000 (ver item 4).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias (a 940000 VIVA e a 650000), loop generico do wipe da loja, md5 da _auditoria_area e das 12 funcoes proprias
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.colecoes') IS NULL OR to_regclass('public.colecao_subcolecoes') IS NULL
     OR to_regclass('public.users') IS NULL OR to_regclass('public.audit_log') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.fn_audit()') IS NULL
     OR to_regprocedure('public._exige_modulos(text[])') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.is_tenant_admin()') IS NULL
     OR to_regprocedure('public.is_super_admin()') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public._wipe_tenant_core(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'mural_adesivos_dep: objeto de base ausente (tabelas de loja/colecoes/audit_log ou funcoes de seguranca, modulo e auditoria)' USING ERRCODE = 'P0001';
  END IF;
  -- reset_loja/excluir_loja apagam as tabelas novas pelo loop generico de _wipe_tenant_core (toda tabela com tenant_id): ele tem de seguir la
  v := pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'));
  IF position('information_schema.columns' IN v) = 0 OR position('column_name = ''tenant_id''' IN v) = 0 OR position('DELETE FROM public.%I WHERE tenant_id = $1' IN v) = 0 THEN
    RAISE EXCEPTION 'mural_adesivos_dep: _wipe_tenant_core nao tem mais o loop generico por tenant_id - o reset_loja nao apagaria as tabelas do Mural' USING ERRCODE = 'P0001';
  END IF;
  -- a 940000 (as vagas) tem de estar VIVA: a tabela existe e o wrapper de criar nao esta neutro
  IF to_regclass('public.mural_vagas') IS NULL OR to_regprocedure('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)') IS NULL
     OR pg_get_functiondef(to_regprocedure('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)')) ~ 'mural_desativado' THEN
    RAISE EXCEPTION 'mural_adesivos_dep: a 20261231940000_mural_vagas nao esta viva - aplique-a antes (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  -- a 650000 (Auditoria, leitura): a _auditoria_area existe e esta no texto dela (ANTES) ou ja no desta migration (DEPOIS)
  IF to_regprocedure('public._auditoria_area(text)') IS NULL THEN
    RAISE EXCEPTION 'mural_adesivos_dep: public._auditoria_area(text) ausente - aplique antes a 20261231650000_auditoria_leitura (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._auditoria_area(text)')));
  IF v NOT IN ('e961103cf0f1f5c2ca0adcad6880dca4', '4d0254b7752424a01a8c9d5292fc5e11') THEN
    RAISE EXCEPTION 'mural_adesivos_dep: public._auditoria_area com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', v USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de', 'b9cfc569f4477991b1177cf627303650'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9', '48621fb584a77dda6896666fa88cec94'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)', 'f5127e62488ffd21366a4fb0ce9695b7', '882bcd9b0d757bd381f17ed3f41402c4'),
      ('public.mural_excluir_adesivo(uuid)', '7ba41d4f41567e96011ebb6996d48694', '3aba9721438f0772423a55618a980dd7'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '21929e3c83eada011d120fb9d3861282', '0e49b8f3187609a7c2b0b89bc30e9030'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '8171228415bbb5e37783651e21679a65', '04110a928e1fa22a7b56a5987c62e868'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '862054aac9a784b6e03b04ce8d83b591', '2cff8e1bff407cae7996bf9140658a80'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '0527a7e8a6c31bec0df4c6dfa8949ef0', 'a5b12eed818b796d631fba9d89e89059'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3eea4b00fe545cbd425e035e7eee4695', '3d8c5d2cce70ee3ec3dbe624f135b95b'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '716952aec4925e7b7cacc7ec1a90c6c0', '93afe038dd466db660b7107a96aefd76'),
      ('public._mural_referencias_arranjo_unico()', '483d4c40b682fc0bfcc7583ced18ce64', 'fbf53949da60e679d1b77fa55d50cbd5'),
      ('public._mural_aparencia_unica()', 'd3029e9671fc16437018c697b875a814', '8e2a465c73d5c1600d6338c3110bf624')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v NOT IN (r.depois, r.neutro) THEN
        RAISE EXCEPTION 'mural_adesivos_dep: % ja existe com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) TABELAS + indices + privilegios (RLS ligada aqui; as POLICIES sao o ultimo comando do arquivo: ver TRAVAS no cabecalho)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.mural_adesivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  colecao_id uuid NOT NULL REFERENCES public.colecoes(id) ON DELETE CASCADE,
  subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE SET NULL,
  x numeric NOT NULL,
  y numeric NOT NULL,
  texto text NOT NULL,
  cor text NOT NULL CHECK (cor IN ('amarelo', 'rosa', 'azul', 'verde', 'laranja')),
  autor_id uuid,
  autor_nome text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  rev integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS mural_adesivos_colecao_idx ON public.mural_adesivos (colecao_id);
CREATE INDEX IF NOT EXISTS mural_adesivos_subcolecao_idx ON public.mural_adesivos (subcolecao_id);

CREATE TABLE IF NOT EXISTS public.mural_referencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  colecao_id uuid NOT NULL REFERENCES public.colecoes(id) ON DELETE CASCADE,
  subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE SET NULL,
  path text NOT NULL,
  enviado_por uuid,
  enviado_por_nome text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mural_referencias_colecao_idx ON public.mural_referencias (colecao_id);
CREATE INDEX IF NOT EXISTS mural_referencias_subcolecao_idx ON public.mural_referencias (subcolecao_id);

CREATE TABLE IF NOT EXISTS public.mural_referencias_arranjo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  colecao_id uuid NOT NULL REFERENCES public.colecoes(id) ON DELETE CASCADE,
  subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE CASCADE,
  ordem text[] NOT NULL DEFAULT '{}',
  escondidas text[] NOT NULL DEFAULT '{}',
  rev integer NOT NULL DEFAULT 1,
  atualizado_por uuid,
  atualizado_por_nome text,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mural_referencias_arranjo_escopo_idx ON public.mural_referencias_arranjo (colecao_id, subcolecao_id);

CREATE TABLE IF NOT EXISTS public.mural_aparencia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  colecao_id uuid NOT NULL REFERENCES public.colecoes(id) ON DELETE CASCADE,
  subcolecao_id uuid REFERENCES public.colecao_subcolecoes(id) ON DELETE CASCADE,
  alvo text NOT NULL CHECK (alvo IN ('faixa', 'painel')),
  cor_fundo text CHECK (cor_fundo ~ '^#[0-9a-f]{6}$'),
  cor_titulo text CHECK (cor_titulo ~ '^#[0-9a-f]{6}$'),
  fonte_titulo text CHECK (fonte_titulo IN ('outfit', 'figtree', 'playfair', 'cormorant', 'dm_serif', 'bodoni', 'bebas', 'caveat')),
  tamanho_titulo text CHECK (tamanho_titulo IN ('P', 'M', 'G', 'GG')),
  rev integer NOT NULL DEFAULT 1,
  atualizado_por uuid,
  atualizado_por_nome text,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mural_aparencia_faixa_sem_sub CHECK (alvo <> 'faixa' OR subcolecao_id IS NULL),
  CONSTRAINT mural_aparencia_cores_em_par CHECK ((cor_fundo IS NULL) = (cor_titulo IS NULL)),
  CONSTRAINT mural_aparencia_nao_vazia CHECK (num_nonnulls(cor_fundo, fonte_titulo, tamanho_titulo) > 0)
);
CREATE INDEX IF NOT EXISTS mural_aparencia_alvo_idx ON public.mural_aparencia (colecao_id, subcolecao_id, alvo);

ALTER TABLE public.mural_adesivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mural_referencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mural_referencias_arranjo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mural_aparencia ENABLE ROW LEVEL SECURITY;
-- Realtime: o UPDATE/DELETE chega com a linha inteira (o filtro por colecao do canal precisa dela)
ALTER TABLE public.mural_adesivos REPLICA IDENTITY FULL;
ALTER TABLE public.mural_referencias REPLICA IDENTITY FULL;
ALTER TABLE public.mural_referencias_arranjo REPLICA IDENTITY FULL;
ALTER TABLE public.mural_aparencia REPLICA IDENTITY FULL;

-- escrita SO pelas RPCs (DEFINER): o cliente so le. A tabela nasce arwd para authenticated (default ACL): tira tudo e devolve so o SELECT.
REVOKE ALL ON TABLE public.mural_adesivos FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.mural_referencias FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.mural_referencias_arranjo FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.mural_aparencia FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mural_adesivos TO authenticated;
GRANT SELECT ON TABLE public.mural_referencias TO authenticated;
GRANT SELECT ON TABLE public.mural_referencias_arranjo TO authenticated;
GRANT SELECT ON TABLE public.mural_aparencia TO authenticated;

-- ======================================================================================================================================
-- 2) _auditoria_area: as tabelas `mural_*` caem na area Planejamento (so a 1 clausula nova; o resto e o texto da 650000)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._auditoria_area(_tabela text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Area da tela (filtro "Area") pelo NOME TECNICO da tabela. Pura. Tabela que nao casa com nada cai em 'outros': nunca some.
  -- Espelho TS: a fixture tests/fixtures/audit-campos-sensiveis.ts (AREAS_POR_TABELA) e o anti-drift de audg-leitura.test.ts.
  IF _tabela IS NULL OR btrim(_tabela) = '' THEN
    RETURN 'outros';
  END IF;
  IF _tabela IN ('tenants', 'system_settings', 'audit_log') THEN
    RETURN 'sistema';
  END IF;
  IF _tabela IN ('users', 'user_roles', 'user_permissions', 'papeis', 'profiles', 'user_ui_prefs') OR starts_with(_tabela, 'papel_') THEN
    RETURN 'usuarios';
  END IF;
  IF starts_with(_tabela, 'tenant_config') OR starts_with(_tabela, 'markup_') OR _tabela = 'relatorios_salvos' THEN
    RETURN 'configuracoes';
  END IF;
  IF starts_with(_tabela, 'integracao') THEN
    RETURN 'integracao';
  END IF;
  IF starts_with(_tabela, 'ocs_') OR starts_with(_tabela, 'oc_') THEN
    RETURN 'compras';
  END IF;
  IF starts_with(_tabela, 'parcelas') THEN
    RETURN 'financeiro';
  END IF;
  IF _tabela IN ('controle_qualidade', 'lancamentos') OR starts_with(_tabela, 'cq_') OR starts_with(_tabela, 'direcionamento') OR starts_with(_tabela, 'loja_direcionamento') THEN
    RETURN 'cq_expedicao';
  END IF;
  IF starts_with(_tabela, 'producao_') THEN
    RETURN 'pcp_servicos';
  END IF;
  IF _tabela = 'cad' OR starts_with(_tabela, 'cad_') THEN
    RETURN 'explosao';
  END IF;
  IF starts_with(_tabela, 'estoque_') OR starts_with(_tabela, 'ordens_saida') OR starts_with(_tabela, 'rolos') OR starts_with(_tabela, 'armario')
     OR _tabela IN ('enderecamento_tecido', 'destinos_saida') THEN
    RETURN 'estoque';
  END IF;
  IF _tabela IN ('modelos', 'colecoes', 'produtos_acabados', 'produtos_importados') OR starts_with(_tabela, 'modelo_') OR starts_with(_tabela, 'plan_tecido')
     OR starts_with(_tabela, 'colecao_') OR starts_with(_tabela, 'otb_') OR starts_with(_tabela, 'mix_') OR starts_with(_tabela, 'produto_acabado')
     OR starts_with(_tabela, 'produto_importado') OR starts_with(_tabela, 'mural_') THEN
    RETURN 'planejamento';
  END IF;
  IF _tabela IN ('artigos', 'aviamentos', 'etiquetas', 'colaboradores', 'empresas', 'representantes', 'cores', 'cores_apelido', 'linhas', 'grupos', 'grupos_produto', 'tamanhos_grade',
                 'lojas_direcionamento', 'lancamento_opcoes', 'unidades', 'meses', 'anos', 'servicos', 'intervalos_largura')
     OR starts_with(_tabela, 'artigo') OR starts_with(_tabela, 'variantes_') OR starts_with(_tabela, 'aviamento') OR starts_with(_tabela, 'etiqueta')
     OR starts_with(_tabela, 'categorias_') OR starts_with(_tabela, 'subcategorias') OR starts_with(_tabela, 'materiais_') OR starts_with(_tabela, 'colaborador')
     OR starts_with(_tabela, 'empresa_') OR starts_with(_tabela, 'tipos_') OR starts_with(_tabela, 'servicos') THEN
    RETURN 'cadastros';
  END IF;
  RETURN 'outros';
END
$function$;

-- ======================================================================================================================================
-- 3) GATILHOS (funcoes): a unicidade por escopo/alvo SEM `UNIQUE`
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_referencias_arranjo_unico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mural_referencias_arranjo r WHERE r.colecao_id = NEW.colecao_id AND r.subcolecao_id IS NOT DISTINCT FROM NEW.subcolecao_id) THEN
    RAISE EXCEPTION 'mural_referencias_arranjo_duplicado' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_aparencia_unica()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mural_aparencia a WHERE a.colecao_id = NEW.colecao_id AND a.alvo = NEW.alvo AND a.subcolecao_id IS NOT DISTINCT FROM NEW.subcolecao_id) THEN
    RAISE EXCEPTION 'mural_aparencia_duplicada' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;

-- ======================================================================================================================================
-- 4) ADESIVOS: salvar (cria ou edita) e excluir
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_salvar_adesivo_core(_tenant uuid, _id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_texto text := btrim(coalesce(_texto, ''), E' \t\r\n');
  v_cor text := btrim(coalesce(_cor, ''));
  v_col uuid;
  v_row public.mural_adesivos%ROWTYPE;
  v_autor text;
  v_id uuid;
  v_rev integer;
BEGIN
  -- edicao: a posse vem ANTES de tudo (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002); a colecao e a do proprio adesivo
  IF _id IS NOT NULL THEN
    SELECT a.colecao_id INTO v_col FROM public.mural_adesivos a WHERE a.id = _id AND a.tenant_id = _tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';
    END IF;
    IF _colecao_id IS DISTINCT FROM v_col THEN
      RAISE EXCEPTION 'mural_adesivo_invalido: colecao' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_col := _colecao_id;
  END IF;
  -- travas na ordem unica: colecao -> subcolecao -> a linha (o Salvar do OTB que apaga subcolecao segue a mesma ordem). FOR KEY SHARE: ninguem as apaga no meio.
  PERFORM 1 FROM public.colecoes c WHERE c.id = v_col AND c.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    IF _id IS NULL THEN
      RAISE EXCEPTION 'mural_adesivo_invalido: colecao' USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';  -- a colecao foi apagada no meio e levou o adesivo
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.id = _subcolecao_id AND s.tenant_id = _tenant AND s.colecao_id = v_col FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_adesivo_invalido: subcolecao' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF _id IS NOT NULL THEN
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
  END IF;
  IF v_texto = '' THEN
    RAISE EXCEPTION 'mural_adesivo_texto_vazio' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_texto) > 500 THEN
    RAISE EXCEPTION 'mural_adesivo_texto_longo' USING ERRCODE = 'P0001';
  END IF;
  IF v_cor NOT IN ('amarelo', 'rosa', 'azul', 'verde', 'laranja') THEN
    RAISE EXCEPTION 'mural_cor_invalida' USING ERRCODE = 'P0001';
  END IF;
  IF _x IS NULL OR _y IS NULL OR _x = 'NaN'::numeric OR _y = 'NaN'::numeric OR abs(_x) > 100000 OR abs(_y) > 100000 THEN
    RAISE EXCEPTION 'mural_adesivo_invalido: posicao' USING ERRCODE = 'P0001';
  END IF;
  IF _id IS NULL THEN
    SELECT nullif(btrim(u.nome), '') INTO v_autor FROM public.users u WHERE u.id = v_uid;
    INSERT INTO public.mural_adesivos (tenant_id, colecao_id, subcolecao_id, x, y, texto, cor, autor_id, autor_nome)
    VALUES (_tenant, v_col, _subcolecao_id, _x, _y, v_texto, v_cor, v_uid, coalesce(v_autor, 'Sem nome'))
    RETURNING id, rev INTO v_id, v_rev;
  ELSE
    UPDATE public.mural_adesivos a
       SET subcolecao_id = _subcolecao_id, x = _x, y = _y, texto = v_texto, cor = v_cor, atualizado_em = now(), rev = a.rev + 1
     WHERE a.id = _id AND a.tenant_id = _tenant
    RETURNING a.id, a.rev INTO v_id, v_rev;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'rev', v_rev);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_salvar_adesivo(_id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer)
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
  RETURN public._mural_salvar_adesivo_core(public.get_user_tenant_id(), _id, _colecao_id, _subcolecao_id, _x, _y, _texto, _cor, _rev_base);
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_excluir_adesivo_core(_tenant uuid, _id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_autor uuid;
BEGIN
  -- posse ANTES de tudo (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002)
  SELECT a.autor_id INTO v_autor FROM public.mural_adesivos a WHERE a.id = _id AND a.tenant_id = _tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';
  END IF;
  IF v_autor IS DISTINCT FROM auth.uid() AND NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'mural_sem_permissao_autor' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.mural_adesivos a WHERE a.id = _id AND a.tenant_id = _tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002';  -- outra pessoa excluiu no meio
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_excluir_adesivo(_id uuid)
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
  PERFORM public._mural_excluir_adesivo_core(public.get_user_tenant_id(), _id);
END
$function$;

-- ======================================================================================================================================
-- 5) FOTOS DE REFERENCIA: a janela grava tudo de uma vez (ordem, escondidas, adicionar, remover)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_salvar_referencias_core(_tenant uuid, _colecao_id uuid, _subcolecao_id uuid, _ordem text[], _escondidas text[], _adicionar text[], _remover uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_autor text;
  v_arr public.mural_referencias_arranjo%ROWTYPE;
  v_achou boolean;
  v_ordem text[];
  v_esc text[];
  v_esc_antes text[];
  v_add text[];
  v_rem uuid[];
  v_removidos text[] := '{}';
  v_apagar text[] := '{}';
  v_adicionados jsonb := '[]'::jsonb;
  v_prefixo text := _tenant::text || '/mural/' || _colecao_id::text || '/';
  v_n integer;
  v_sil text;
  v_id uuid;
  v_rev integer;
BEGIN
  -- 1) a colecao da loja e a subcolecao da colecao (FOR KEY SHARE: ninguem as apaga no meio); nesta ordem
  PERFORM 1 FROM public.colecoes c WHERE c.id = _colecao_id AND c.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_referencia_invalida: colecao' USING ERRCODE = 'P0001';
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.id = _subcolecao_id AND s.tenant_id = _tenant AND s.colecao_id = _colecao_id FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_referencia_invalida: subcolecao' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- 2) dois salvamentos do MESMO escopo andam em fila
  PERFORM pg_advisory_xact_lock(hashtextextended('mural_referencias:' || _colecao_id::text || ':' || coalesce(_subcolecao_id::text, ''), 0));
  -- 3) versao: a linha do arranjo do escopo (travada: a cascata do OTB espera) contra o rev que a tela viu
  SELECT * INTO v_arr FROM public.mural_referencias_arranjo r WHERE r.tenant_id = _tenant AND r.colecao_id = _colecao_id AND r.subcolecao_id IS NOT DISTINCT FROM _subcolecao_id FOR UPDATE;
  v_achou := FOUND;
  IF (v_achou AND _rev_base IS DISTINCT FROM v_arr.rev) OR (NOT v_achou AND _rev_base IS DISTINCT FROM 0) THEN
    RAISE EXCEPTION 'conflito_versao: mural_referencias' USING ERRCODE = 'P0409';
  END IF;
  -- 4) as listas: aparadas, sem vazios e sem repetidos (fica a 1a vez); limites; o caminho das duas listas fica so em escondidas
  IF coalesce(cardinality(_ordem), 0) > 5000 OR coalesce(cardinality(_escondidas), 0) > 5000 OR coalesce(cardinality(_adicionar), 0) > 5000 OR coalesce(cardinality(_remover), 0) > 5000 THEN
    RAISE EXCEPTION 'mural_referencias_limite' USING ERRCODE = 'P0001';
  END IF;
  v_ordem := ARRAY(SELECT s.x FROM (SELECT btrim(u.e) AS x, u.n, row_number() OVER (PARTITION BY btrim(u.e) ORDER BY u.n) AS rn
                                      FROM unnest(coalesce(_ordem, '{}'::text[])) WITH ORDINALITY AS u(e, n) WHERE nullif(btrim(u.e), '') IS NOT NULL) s WHERE s.rn = 1 ORDER BY s.n);
  v_esc := ARRAY(SELECT s.x FROM (SELECT btrim(u.e) AS x, u.n, row_number() OVER (PARTITION BY btrim(u.e) ORDER BY u.n) AS rn
                                    FROM unnest(coalesce(_escondidas, '{}'::text[])) WITH ORDINALITY AS u(e, n) WHERE nullif(btrim(u.e), '') IS NOT NULL) s WHERE s.rn = 1 ORDER BY s.n);
  v_add := ARRAY(SELECT s.x FROM (SELECT btrim(u.e) AS x, u.n, row_number() OVER (PARTITION BY btrim(u.e) ORDER BY u.n) AS rn
                                    FROM unnest(coalesce(_adicionar, '{}'::text[])) WITH ORDINALITY AS u(e, n) WHERE nullif(btrim(u.e), '') IS NOT NULL) s WHERE s.rn = 1 ORDER BY s.n);
  v_rem := ARRAY(SELECT DISTINCT u.e FROM unnest(coalesce(_remover, '{}'::uuid[])) AS u(e) WHERE u.e IS NOT NULL);
  IF cardinality(v_ordem) > 500 OR cardinality(v_esc) > 500 OR cardinality(v_add) > 50 OR cardinality(v_rem) > 500
     OR EXISTS (SELECT 1 FROM unnest(v_ordem || v_esc || v_add) AS p(x) WHERE char_length(p.x) > 1000) THEN
    RAISE EXCEPTION 'mural_referencias_limite' USING ERRCODE = 'P0001';
  END IF;
  v_ordem := ARRAY(SELECT u.x FROM unnest(v_ordem) WITH ORDINALITY AS u(x, n) WHERE u.x <> ALL (v_esc) ORDER BY u.n);
  -- 5) remover: cada id tem de ser foto subida DESTE escopo da loja (id de outro escopo, de outra loja e id inexistente dao o MESMO P0002)
  IF cardinality(v_rem) > 0 THEN
    SELECT count(*)::integer, coalesce(array_agg(x.path ORDER BY x.criado_em, x.id), '{}'::text[]) INTO v_n, v_removidos
      FROM public.mural_referencias x
     WHERE x.id = ANY (v_rem) AND x.tenant_id = _tenant AND x.colecao_id = _colecao_id AND x.subcolecao_id IS NOT DISTINCT FROM _subcolecao_id;
    IF v_n <> cardinality(v_rem) THEN
      RAISE EXCEPTION 'nao_encontrado: mural_referencia' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  -- 6) adicionar: o caminho tem de ser da pasta desta colecao (`<loja>/mural/<colecao>/...`, sem `..`) e ainda sem linha na loja. Quem adiciona o MESMO caminho (numa colecao so, onde ele mora) anda em fila.
  IF cardinality(v_add) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('mural_referencias_caminhos:' || _colecao_id::text, 0));
    IF EXISTS (SELECT 1 FROM unnest(v_add) AS u(p)
                WHERE left(u.p, char_length(v_prefixo)) <> v_prefixo OR char_length(u.p) = char_length(v_prefixo) OR u.p ~ '(^|/)\.\.(/|$)'
                   OR EXISTS (SELECT 1 FROM public.mural_referencias x WHERE x.tenant_id = _tenant AND x.path = u.p AND x.id <> ALL (v_rem))) THEN
      RAISE EXCEPTION 'mural_path_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- os caminhos cujo ARQUIVO a tela apaga do bucket: so os que ninguem mais usa; o caminho removido que entra de novo nesta mesma chamada fica com a linha nova (o arquivo e o mesmo) e na posicao que a ordem enviada deu
  v_apagar := ARRAY(SELECT u.x FROM unnest(v_removidos) WITH ORDINALITY AS u(x, n) WHERE u.x <> ALL (v_add) ORDER BY u.n);
  -- 7) foto subida se EXCLUI, nao se esconde: nenhum caminho de `mural_referencias` da loja (os que sobram e os que entram) pode estar em escondidas; o que sai de vez nao fica na lista
  v_esc := ARRAY(SELECT u.x FROM unnest(v_esc) WITH ORDINALITY AS u(x, n) WHERE u.x <> ALL (v_apagar) ORDER BY u.n);
  IF EXISTS (SELECT 1 FROM unnest(v_esc) AS u(p)
              WHERE u.p = ANY (v_add) OR EXISTS (SELECT 1 FROM public.mural_referencias x WHERE x.tenant_id = _tenant AND x.path = u.p AND x.id <> ALL (v_rem))) THEN
    RAISE EXCEPTION 'mural_referencia_invalida: escondida' USING ERRCODE = 'P0001';
  END IF;
  -- a ordem nova: sem as removidas; as adicionadas que a ordem nao citou vao para o fim dela (na ordem em que vieram)
  v_ordem := ARRAY(SELECT u.x FROM unnest(v_ordem) WITH ORDINALITY AS u(x, n) WHERE u.x <> ALL (v_apagar) ORDER BY u.n);
  v_ordem := v_ordem || ARRAY(SELECT u.x FROM unnest(v_add) WITH ORDINALITY AS u(x, n) WHERE u.x <> ALL (v_ordem) ORDER BY u.n);
  -- as gravacoes: os gatilhos das 2 tabelas ficam calados SO aqui dentro (a funcao grava o proprio registro); o valor de antes da configuracao e devolvido antes de sair
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'mural_referencias,mural_referencias_arranjo' ELSE v_sil || ',mural_referencias,mural_referencias_arranjo' END, true);
  SELECT nullif(btrim(u.nome), '') INTO v_autor FROM public.users u WHERE u.id = v_uid;
  v_autor := coalesce(v_autor, 'Sem nome');
  IF cardinality(v_rem) > 0 THEN
    DELETE FROM public.mural_referencias x WHERE x.id = ANY (v_rem) AND x.tenant_id = _tenant;
  END IF;
  IF cardinality(v_add) > 0 THEN
    WITH ins AS (
      INSERT INTO public.mural_referencias (tenant_id, colecao_id, subcolecao_id, path, enviado_por, enviado_por_nome)
      SELECT _tenant, _colecao_id, _subcolecao_id, u.p, v_uid, v_autor FROM unnest(v_add) WITH ORDINALITY AS u(p, n) ORDER BY u.n
      RETURNING id, path
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', ins.id, 'path', ins.path) ORDER BY array_position(v_add, ins.path)), '[]'::jsonb) INTO v_adicionados FROM ins;
  END IF;
  v_esc_antes := coalesce(v_arr.escondidas, '{}'::text[]);
  IF v_achou THEN
    UPDATE public.mural_referencias_arranjo r
       SET ordem = v_ordem, escondidas = v_esc, rev = r.rev + 1, atualizado_por = v_uid, atualizado_por_nome = v_autor, atualizado_em = now()
     WHERE r.id = v_arr.id
    RETURNING r.id, r.rev INTO v_id, v_rev;
  ELSE
    INSERT INTO public.mural_referencias_arranjo (tenant_id, colecao_id, subcolecao_id, ordem, escondidas, atualizado_por, atualizado_por_nome)
    VALUES (_tenant, _colecao_id, _subcolecao_id, v_ordem, v_esc, v_uid, v_autor)
    RETURNING id, rev INTO v_id, v_rev;
  END IF;
  PERFORM set_config('app.audit_silencio', v_sil, true);
  -- 9) UM registro na Auditoria (autor = quem chamou), com o que mudou
  PERFORM public._audit_acao('editou', 'Mural', 'mural_referencias_arranjo', v_id, _tenant, 'Fotos de referencia do Mural reorganizadas',
    jsonb_build_object(
      'colecao_id', _colecao_id, 'subcolecao_id', _subcolecao_id, 'fotos_na_ordem', cardinality(v_ordem),
      'escondeu', to_jsonb(ARRAY(SELECT u.x FROM unnest(v_esc) AS u(x) WHERE u.x <> ALL (v_esc_antes))),
      'voltou_a_mostrar', to_jsonb(ARRAY(SELECT u.x FROM unnest(v_esc_antes) AS u(x) WHERE u.x <> ALL (v_esc))),
      'adicionou', to_jsonb(v_add), 'removeu', to_jsonb(v_removidos)), false);
  RETURN jsonb_build_object('rev', v_rev, 'removidos', to_jsonb(v_apagar), 'adicionados', v_adicionados);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_salvar_referencias(_colecao_id uuid, _subcolecao_id uuid, _ordem text[], _escondidas text[], _adicionar text[], _remover uuid[], _rev_base integer)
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
  RETURN public._mural_salvar_referencias_core(public.get_user_tenant_id(), _colecao_id, _subcolecao_id, _ordem, _escondidas, _adicionar, _remover, _rev_base);
END
$function$;

-- ======================================================================================================================================
-- 6) APARENCIA da faixa e dos paineis: salvar e limpar ("Voltar ao padrao")
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_salvar_aparencia_core(_tenant uuid, _colecao_id uuid, _subcolecao_id uuid, _alvo text, _cor_fundo text, _cor_titulo text, _fonte_titulo text, _tamanho_titulo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_autor text;
  v_cf text := nullif(lower(btrim(coalesce(_cor_fundo, ''))), '');
  v_ct text := nullif(lower(btrim(coalesce(_cor_titulo, ''))), '');
  v_fonte text := nullif(btrim(coalesce(_fonte_titulo, '')), '');
  v_tam text := nullif(btrim(coalesce(_tamanho_titulo, '')), '');
  v_row public.mural_aparencia%ROWTYPE;
  v_achou boolean;
  v_sil text;
  v_id uuid;
  v_rev integer;
BEGIN
  -- 1) o alvo, a colecao da loja e a subcolecao da colecao (a faixa nao tem subcolecao); nesta ordem
  IF _alvo IS NULL OR _alvo NOT IN ('faixa', 'painel') OR (_alvo = 'faixa' AND _subcolecao_id IS NOT NULL) THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: alvo' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.colecoes c WHERE c.id = _colecao_id AND c.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: colecao' USING ERRCODE = 'P0001';
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.id = _subcolecao_id AND s.tenant_id = _tenant AND s.colecao_id = _colecao_id FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_aparencia_invalida: subcolecao' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- 2) dois salvamentos do MESMO alvo andam em fila
  PERFORM pg_advisory_xact_lock(hashtextextended('mural_aparencia:' || _colecao_id::text || ':' || coalesce(_subcolecao_id::text, '') || ':' || _alvo, 0));
  -- 3) os valores: cor so #rrggbb (as 2 em par), fonte e tamanho so da lista, ao menos um campo; campo vazio = nulo = o padrao do sistema
  IF v_cf IS NOT NULL AND v_cf !~ '^#[0-9a-f]{6}$' THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: cor_fundo' USING ERRCODE = 'P0001';
  END IF;
  IF v_ct IS NOT NULL AND v_ct !~ '^#[0-9a-f]{6}$' THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: cor_titulo' USING ERRCODE = 'P0001';
  END IF;
  IF (v_cf IS NULL) <> (v_ct IS NULL) THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: cores' USING ERRCODE = 'P0001';
  END IF;
  IF v_fonte IS NOT NULL AND v_fonte NOT IN ('outfit', 'figtree', 'playfair', 'cormorant', 'dm_serif', 'bodoni', 'bebas', 'caveat') THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: fonte' USING ERRCODE = 'P0001';
  END IF;
  IF v_tam IS NOT NULL AND v_tam NOT IN ('P', 'M', 'G', 'GG') THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: tamanho' USING ERRCODE = 'P0001';
  END IF;
  IF v_cf IS NULL AND v_fonte IS NULL AND v_tam IS NULL THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: vazia' USING ERRCODE = 'P0001';
  END IF;
  -- 4) versao: a linha do alvo (travada) contra o rev que a tela viu
  SELECT * INTO v_row FROM public.mural_aparencia a
   WHERE a.tenant_id = _tenant AND a.colecao_id = _colecao_id AND a.alvo = _alvo AND a.subcolecao_id IS NOT DISTINCT FROM _subcolecao_id FOR UPDATE;
  v_achou := FOUND;
  IF (v_achou AND _rev_base IS DISTINCT FROM v_row.rev) OR (NOT v_achou AND _rev_base IS DISTINCT FROM 0) THEN
    RAISE EXCEPTION 'conflito_versao: mural_aparencia' USING ERRCODE = 'P0409';
  END IF;
  -- 5) grava: o gatilho da tabela fica calado SO aqui dentro (a funcao grava o proprio registro); o valor de antes da configuracao e devolvido antes de sair
  SELECT nullif(btrim(u.nome), '') INTO v_autor FROM public.users u WHERE u.id = v_uid;
  v_autor := coalesce(v_autor, 'Sem nome');
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'mural_aparencia' ELSE v_sil || ',mural_aparencia' END, true);
  IF v_achou THEN
    UPDATE public.mural_aparencia a
       SET cor_fundo = v_cf, cor_titulo = v_ct, fonte_titulo = v_fonte, tamanho_titulo = v_tam, rev = a.rev + 1, atualizado_por = v_uid, atualizado_por_nome = v_autor, atualizado_em = now()
     WHERE a.id = v_row.id
    RETURNING a.id, a.rev INTO v_id, v_rev;
  ELSE
    INSERT INTO public.mural_aparencia (tenant_id, colecao_id, subcolecao_id, alvo, cor_fundo, cor_titulo, fonte_titulo, tamanho_titulo, atualizado_por, atualizado_por_nome)
    VALUES (_tenant, _colecao_id, _subcolecao_id, _alvo, v_cf, v_ct, v_fonte, v_tam, v_uid, v_autor)
    RETURNING id, rev INTO v_id, v_rev;
  END IF;
  PERFORM set_config('app.audit_silencio', v_sil, true);
  -- 6) UM registro na Auditoria (autor = quem chamou): o antes (nulo se nao havia linha) e o depois dos 4 campos
  PERFORM public._audit_acao('editou', 'Mural', 'mural_aparencia', v_id, _tenant, 'Aparencia do Mural alterada',
    jsonb_build_object(
      'alvo', _alvo, 'colecao_id', _colecao_id, 'subcolecao_id', _subcolecao_id,
      'de', CASE WHEN v_achou THEN jsonb_build_object('cor_fundo', v_row.cor_fundo, 'cor_titulo', v_row.cor_titulo, 'fonte_titulo', v_row.fonte_titulo, 'tamanho_titulo', v_row.tamanho_titulo) ELSE NULL END,
      'para', jsonb_build_object('cor_fundo', v_cf, 'cor_titulo', v_ct, 'fonte_titulo', v_fonte, 'tamanho_titulo', v_tam)), false);
  RETURN jsonb_build_object('id', v_id, 'rev', v_rev);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_salvar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _cor_fundo text, _cor_titulo text, _fonte_titulo text, _tamanho_titulo text, _rev_base integer)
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
  RETURN public._mural_salvar_aparencia_core(public.get_user_tenant_id(), _colecao_id, _subcolecao_id, _alvo, _cor_fundo, _cor_titulo, _fonte_titulo, _tamanho_titulo, _rev_base);
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_limpar_aparencia_core(_tenant uuid, _colecao_id uuid, _subcolecao_id uuid, _alvo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row public.mural_aparencia%ROWTYPE;
  v_achou boolean;
  v_sil text;
BEGIN
  -- 1) o alvo, a colecao da loja e a subcolecao da colecao (a faixa nao tem subcolecao); nesta ordem
  IF _alvo IS NULL OR _alvo NOT IN ('faixa', 'painel') OR (_alvo = 'faixa' AND _subcolecao_id IS NOT NULL) THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: alvo' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.colecoes c WHERE c.id = _colecao_id AND c.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_aparencia_invalida: colecao' USING ERRCODE = 'P0001';
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.id = _subcolecao_id AND s.tenant_id = _tenant AND s.colecao_id = _colecao_id FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_aparencia_invalida: subcolecao' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- 2) a mesma fila do salvar
  PERFORM pg_advisory_xact_lock(hashtextextended('mural_aparencia:' || _colecao_id::text || ':' || coalesce(_subcolecao_id::text, '') || ':' || _alvo, 0));
  -- 4) versao: sem linha e rev_base 0 = nada a limpar (sem gravar, sem auditar); qualquer outra divergencia = conflito
  SELECT * INTO v_row FROM public.mural_aparencia a
   WHERE a.tenant_id = _tenant AND a.colecao_id = _colecao_id AND a.alvo = _alvo AND a.subcolecao_id IS NOT DISTINCT FROM _subcolecao_id FOR UPDATE;
  v_achou := FOUND;
  IF (v_achou AND _rev_base IS DISTINCT FROM v_row.rev) OR (NOT v_achou AND _rev_base IS DISTINCT FROM 0) THEN
    RAISE EXCEPTION 'conflito_versao: mural_aparencia' USING ERRCODE = 'P0409';
  END IF;
  IF NOT v_achou THEN
    RETURN jsonb_build_object('removida', false);
  END IF;
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'mural_aparencia' ELSE v_sil || ',mural_aparencia' END, true);
  DELETE FROM public.mural_aparencia a WHERE a.id = v_row.id;
  PERFORM set_config('app.audit_silencio', v_sil, true);
  PERFORM public._audit_acao('editou', 'Mural', 'mural_aparencia', v_row.id, _tenant, 'Aparencia do Mural voltou ao padrao',
    jsonb_build_object(
      'alvo', _alvo, 'colecao_id', _colecao_id, 'subcolecao_id', _subcolecao_id,
      'de', jsonb_build_object('cor_fundo', v_row.cor_fundo, 'cor_titulo', v_row.cor_titulo, 'fonte_titulo', v_row.fonte_titulo, 'tamanho_titulo', v_row.tamanho_titulo)), false);
  RETURN jsonb_build_object('removida', true);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_limpar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _rev_base integer)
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
  RETURN public._mural_limpar_aparencia_core(public.get_user_tenant_id(), _colecao_id, _subcolecao_id, _alvo, _rev_base);
END
$function$;

-- ======================================================================================================================================
-- 7) PRIVILEGIOS DAS FUNCOES (invariante 9): os _core e as funcoes de gatilho so por dentro; os wrappers so para quem esta logado
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._mural_referencias_arranjo_unico() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_aparencia_unica() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_salvar_adesivo_core(uuid, uuid, uuid, uuid, numeric, numeric, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_excluir_adesivo_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_salvar_referencias_core(uuid, uuid, uuid, text[], text[], text[], uuid[], integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_salvar_aparencia_core(uuid, uuid, uuid, text, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_limpar_aparencia_core(uuid, uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.mural_salvar_adesivo(uuid, uuid, uuid, numeric, numeric, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_salvar_adesivo(uuid, uuid, uuid, numeric, numeric, text, text, integer) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_excluir_adesivo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_excluir_adesivo(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_salvar_referencias(uuid, uuid, text[], text[], text[], uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_salvar_referencias(uuid, uuid, text[], text[], text[], uuid[], integer) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_salvar_aparencia(uuid, uuid, text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_salvar_aparencia(uuid, uuid, text, text, text, text, text, integer) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mural_limpar_aparencia(uuid, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_limpar_aparencia(uuid, uuid, text, integer) TO authenticated, service_role;

-- ======================================================================================================================================
-- 8) GATILHOS (auditoria das 4 tabelas e a unicidade das 2) e REALTIME (so se a publicacao existe e a tabela ainda nao esta nela)
-- ======================================================================================================================================
DO $gat$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = ('public.' || t)::regclass AND g.tgname = 'audit_' || t AND NOT g.tgisinternal) THEN
      EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR DELETE OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_audit()', 'audit_' || t, t);
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.mural_referencias_arranjo'::regclass AND g.tgname = 'trg_mural_referencias_arranjo_unico' AND NOT g.tgisinternal) THEN
    CREATE TRIGGER trg_mural_referencias_arranjo_unico BEFORE INSERT ON public.mural_referencias_arranjo
      FOR EACH ROW EXECUTE FUNCTION public._mural_referencias_arranjo_unico();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.mural_aparencia'::regclass AND g.tgname = 'trg_mural_aparencia_unica' AND NOT g.tgisinternal) THEN
    CREATE TRIGGER trg_mural_aparencia_unica BEFORE INSERT ON public.mural_aparencia
      FOR EACH ROW EXECUTE FUNCTION public._mural_aparencia_unica();
  END IF;
END
$gat$;

DO $rt$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END
$rt$;

-- ======================================================================================================================================
-- 9) POS-CONDICOES (tudo menos as policies)
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
  r record;
  t text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', '4d0254b7752424a01a8c9d5292fc5e11'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)', 'f5127e62488ffd21366a4fb0ce9695b7'),
      ('public.mural_excluir_adesivo(uuid)', '7ba41d4f41567e96011ebb6996d48694'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '21929e3c83eada011d120fb9d3861282'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '8171228415bbb5e37783651e21679a65'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '862054aac9a784b6e03b04ce8d83b591'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '0527a7e8a6c31bec0df4c6dfa8949ef0'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3eea4b00fe545cbd425e035e7eee4695'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '716952aec4925e7b7cacc7ec1a90c6c0'),
      ('public._mural_referencias_arranjo_unico()', '483d4c40b682fc0bfcc7583ced18ce64'),
      ('public._mural_aparencia_unica()', 'd3029e9671fc16437018c697b875a814')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_adesivos_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 12 funcoes novas: DEFINER + search_path=public; sem EXECUTE para PUBLIC
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)'), to_regprocedure('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)'),
                             to_regprocedure('public._mural_excluir_adesivo_core(uuid,uuid)'), to_regprocedure('public.mural_excluir_adesivo(uuid)'),
                             to_regprocedure('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)'), to_regprocedure('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)'),
                             to_regprocedure('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)'), to_regprocedure('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)'),
                             to_regprocedure('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)'), to_regprocedure('public.mural_limpar_aparencia(uuid,uuid,text,integer)'),
                             to_regprocedure('public._mural_referencias_arranjo_unico()'), to_regprocedure('public._mural_aparencia_unica()')]::oid[] LOOP
    IF v_o IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mural_adesivos_pos: funcao ausente ou fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_adesivos_pos: PUBLIC com EXECUTE (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- os 7 de dentro: nem anon nem authenticated; os 5 wrappers: authenticated e service_role sim, anon nao
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)'), to_regprocedure('public._mural_excluir_adesivo_core(uuid,uuid)'),
                             to_regprocedure('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)'), to_regprocedure('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)'),
                             to_regprocedure('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)'), to_regprocedure('public._mural_referencias_arranjo_unico()'),
                             to_regprocedure('public._mural_aparencia_unica()')]::oid[] LOOP
    IF has_function_privilege('anon', v_o, 'EXECUTE') OR has_function_privilege('authenticated', v_o, 'EXECUTE') THEN
      RAISE EXCEPTION 'mural_adesivos_pos: funcao interna executavel por anon ou authenticated (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)'), to_regprocedure('public.mural_excluir_adesivo(uuid)'),
                             to_regprocedure('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)'), to_regprocedure('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)'),
                             to_regprocedure('public.mural_limpar_aparencia(uuid,uuid,text,integer)')]::oid[] LOOP
    IF has_function_privilege('anon', v_o, 'EXECUTE') OR NOT has_function_privilege('authenticated', v_o, 'EXECUTE') OR NOT has_function_privilege('service_role', v_o, 'EXECUTE') THEN
      RAISE EXCEPTION 'mural_adesivos_pos: grants de EXECUTE errados (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a _auditoria_area segue pura e fechada (so service_role) e ensina o prefixo; o que ninguem conhece continua em `outros`
  IF has_function_privilege('anon', 'public._auditoria_area(text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._auditoria_area(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._auditoria_area(text)', 'EXECUTE')
     OR public._auditoria_area('mural_adesivos') <> 'planejamento' OR public._auditoria_area('mural_qualquer_outra') <> 'planejamento' OR public._auditoria_area('tabela_que_nao_existe') <> 'outros' THEN
    RAISE EXCEPTION 'mural_adesivos_pos: _auditoria_area fora do esperado (ACL ou area)' USING ERRCODE = 'P0001';
  END IF;
  -- tabelas: authenticated SO le; anon nada; RLS ligada; REPLICA IDENTITY FULL; gatilho de auditoria; publicadas no Realtime
  FOREACH t IN ARRAY ARRAY['mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.' || t, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || t, 'INSERT') OR has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
       OR has_table_privilege('authenticated', 'public.' || t, 'DELETE') OR has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE')
       OR has_table_privilege('authenticated', 'public.' || t, 'REFERENCES') OR has_table_privilege('authenticated', 'public.' || t, 'TRIGGER')
       OR has_table_privilege('anon', 'public.' || t, 'SELECT') OR has_table_privilege('anon', 'public.' || t, 'INSERT')
       OR has_table_privilege('anon', 'public.' || t, 'UPDATE') OR has_table_privilege('anon', 'public.' || t, 'DELETE') THEN
      RAISE EXCEPTION 'mural_adesivos_pos: privilegios da tabela % errados (authenticated so SELECT; anon nada)', t USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = ('public.' || t)::regclass AND c.relrowsecurity AND c.relreplident = 'f') THEN
      RAISE EXCEPTION 'mural_adesivos_pos: % com RLS desligada ou REPLICA IDENTITY diferente de FULL', t USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = ('public.' || t)::regclass AND g.tgname = 'audit_' || t AND NOT g.tgisinternal AND g.tgenabled = 'O') THEN
      RAISE EXCEPTION 'mural_adesivos_pos: gatilho de auditoria ausente em %', t USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      RAISE EXCEPTION 'mural_adesivos_pos: tabela % fora da publicacao supabase_realtime', t USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.mural_referencias_arranjo'::regclass AND g.tgname = 'trg_mural_referencias_arranjo_unico' AND NOT g.tgisinternal AND g.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.mural_aparencia'::regclass AND g.tgname = 'trg_mural_aparencia_unica' AND NOT g.tgisinternal AND g.tgenabled = 'O') THEN
    RAISE EXCEPTION 'mural_adesivos_pos: gatilho de unicidade ausente' USING ERRCODE = 'P0001';
  END IF;
  -- sem UNIQUE nas 4 tabelas (a regra do embed); as 3 CHECKs de linha da aparencia existem
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid IN ('public.mural_referencias_arranjo'::regclass, 'public.mural_aparencia'::regclass) AND k.contype = 'u') THEN
    RAISE EXCEPTION 'mural_adesivos_pos: UNIQUE onde a unicidade e por gatilho' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.mural_aparencia'::regclass AND k.contype = 'c'
         AND k.conname IN ('mural_aparencia_faixa_sem_sub', 'mural_aparencia_cores_em_par', 'mural_aparencia_nao_vazia')) <> 3 THEN
    RAISE EXCEPTION 'mural_adesivos_pos: as 3 CHECKs de linha da aparencia nao existem' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- ======================================================================================================================================
-- 10) POLICIES (o ULTIMO comando antes do COMMIT: o hook supautils prende ~23 tabelas de auth/storage/realtime ate o COMMIT)
-- ======================================================================================================================================
DO $pol$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = t || '_sel') THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (tenant_id = get_user_tenant_id())', t || '_sel', t);
    END IF;
  END LOOP;
END
$pol$;

NOTIFY pgrst, 'reload schema';

COMMIT;
