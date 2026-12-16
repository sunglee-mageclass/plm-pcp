-- OC Tecido > campo "Entrada" com sugestoes (frente "Entrada da OC Tecido", T1 - BANCO). Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md (sec. 3.1 a 3.3).
-- GERADO por .superpowers/sdd/2026-12-16-oc-tecido-entrada/mig/gen_entrada.py (troca de texto EXATA sobre o vivo; nunca editar a mao).
--
-- O QUE MUDA:
--   A) public.ocs_tecido ganha 6 colunas, todas NULL e sem default: entrada text (o texto livre), entrada_colecao_id uuid (FK ocs_tecido_entrada_colecao_id_fkey -> colecoes(id) ON DELETE SET NULL; so
--      quando a colecao escolhida e do OTB), entrada_colecao text, entrada_subcolecao text, entrada_mes smallint (CHECK ocs_tecido_entrada_mes_chk: 1..12 = meses.ordem), entrada_ano text.
--      Um unico ALTER TABLE (colunas com a constraint no proprio ADD COLUMN IF NOT EXISTS: reaplicar nao repete a constraint) + indice parcial idx_ocs_tecido_entrada_colecao (entrada_colecao_id)
--      WHERE entrada_colecao_id IS NOT NULL. SEM GRANT UPDATE (coluna): a escrita e SO pela RPC salvar_oc_tecido (S3a); o SELECT ja e da tabela. Sem DDL de policy. O gatilho de auditoria
--      (fn_audit, INTOCADO) ja cobre as colunas novas: grava quem/quando e {de, para} de cada coluna que mudou.
--   B) public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) (wrapper salvar_oc_tecido md5 7febb57d INTOCADO) grava a Entrada. 3 trocas exatas: (1) recusa P0001 entrada_colecao_invalida se
--      _oc->>'entrada_colecao_id' nao e nulo e nao e uma colecao DESTA loja (antes de gravar qualquer coisa); (2) o INSERT grava as 6 chaves do _oc (ausente ou '' = NULL; textos aparados);
--      (3) o UPDATE grava cada uma so se a CHAVE vem no _oc (padrao data_nota_entrada: chave AUSENTE = MANTEM; null limpa). A trava otimista (P0409), a recusa S6 (oc_recebida_so_desmarcar),
--      a marca _apagar_itens (C1, no wrapper) e o resto: byte a byte iguais.
--   C) public.opcoes_entrada_oc_tecido() RETURNS jsonb (funcao NOVA, leitura): {colecoes:[{id|null, nome, subcolecoes:[..]}], meses:[{ordem, rotulo}], anos:[..]} da loja ativa. LANGUAGE sql STABLE
--      SECURITY DEFINER, search_path=public, EXECUTE so authenticated/service_role (nunca anon/PUBLIC). Chama o helper unico do rotulo da colecao (nunca uma 4a copia da regra): enquanto ela
--      existir, o _down_drop da Mod T3 (20261103120000_mod_kanban_colecao_down_drop) RECUSA - volte esta frente ANTES dele (LIFO abaixo).
--   Quem chama o core hoje: salvar_oc_tecido (tela OC Tecido, CQ de Tecido, apagar-tudo), _plan_tecido_fazer_pedido_core (cria OC SEM as chaves: Entrada vazia, ok). Leitor da RPC nova: so a tela.
--
-- DEPLOY: banco ANTES do site (site novo + banco velho: a lista de OCs quebra no embed colecoes!entrada_colecao_id e as sugestoes dao "indisponiveis"; site velho + banco novo: inofensivo, o site
-- velho nao manda as chaves = mantem). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: ALTER TABLE (ADD COLUMN + FK) = AccessExclusive em public.ocs_tecido e ShareRowExclusive em public.colecoes ate o COMMIT; CREATE INDEX = Share em ocs_tecido. As policies de outras tabelas que
-- leem ocs_tecido (enderecamento_tecido, ocs_tecido_itens...) esperam junto. Nada em auth/storage/realtime (sem DDL de policy). HORARIO CALMO. lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou,
-- rodar de novo. Idempotente: a guarda aceita o core no ANTES ou no DEPOIS, a RPC ausente ou no DEPOIS e as colunas todas ausentes ou todas presentes com o tipo certo; reaplicar nao muda nada (as clausulas ADD COLUMN IF NOT EXISTS e o indice IF NOT EXISTS sao puladas; o ALTER TABLE ainda pega a trava de tabela, so que sem criar nem trocar objeto).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)
--     ANTES  c2235ef685c27dfa21aea5dd0de8684a   (= o DEPOIS da 20261107100000_cq_tecido_no_salvar_oc; igual na copia local e em producao pos-61o)
--     DEPOIS f16794002460b3229e41bbb47c9e765a
--   public.opcoes_entrada_oc_tecido()   (funcao NOVA)
--     DEPOIS b3636c3f6a6c4e365f5d5ecf015e430e
--   Dependencias (md5 completo; a guarda recusa se outra frente mexeu):
--     public.salvar_oc_tecido(uuid,jsonb,jsonb,integer,jsonb) 7febb57d57abb6b48f2d779af7050cb8
--     public._modelo_colecao_rotulo(uuid,uuid,text) e9220bc3a67b82ddcd768b8ad5a81a46
--     public._import_nome_norm(text) 1b9ea6b6754ef298c9bd7d2c24039ae8
--     public.fn_audit() 63e5855f24d17914aef609e35ffc499b
--     public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[]) 273ac83855fb291247738e4db20e1bfe
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231260000_exportar_tecido_entrada_down.sql (se a 260000 foi aplicada: devolve dd8baaa5) -> supabase/rollback/20261231250000_oc_tecido_entrada_down.sql
-- (NEUTRO: devolve o core c2235ef6 e apaga a RPC de leitura; colunas, indice, FK e dados FICAM) -> (opcional, destrutivo, horario calmo) supabase/rollback/20261231250000_oc_tecido_entrada_down_drop.sql
-- (DROP das 6 colunas; so depois do _down, so com o site voltado e nenhuma funcao citando as colunas; com Entrada gravada exige SET LOCAL app.confirmo_apagar_entrada_oc = 'sim').
-- Tudo ANTES de: 20261107100000_cq_tecido_no_salvar_oc_down (guarda c2235ef6: recusa com a ida viva), 20261103120000_mod_kanban_colecao_down_drop (recusa enquanto a RPC citar o helper do rotulo)
-- e 20261231112000_exportar_tecido_mes_ajustes_down (guarda dd8baaa5: recusa com a 260000 viva).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: core no ANTES ou no DEPOIS; RPC ausente ou no DEPOIS; dependencias no md5 completo; colunas todas ausentes ou todas presentes com o tipo certo
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
  n integer;
  v_cols constant text[] := ARRAY['entrada', 'entrada_colecao_id', 'entrada_colecao', 'entrada_subcolecao', 'entrada_mes', 'entrada_ano'];
  v_tipos constant text[] := ARRAY['text', 'uuid', 'text', 'text', 'smallint', 'text'];
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)')));
  IF v IS NULL OR v NOT IN ('c2235ef685c27dfa21aea5dd0de8684a', 'f16794002460b3229e41bbb47c9e765a') THEN
    RAISE EXCEPTION 'entrada_dep: public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) com texto inesperado (md5 %) - aplique a 20261107100000 antes ou outra frente mexeu; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.opcoes_entrada_oc_tecido()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.opcoes_entrada_oc_tecido()')));
    IF v IS DISTINCT FROM 'b3636c3f6a6c4e365f5d5ecf015e430e' THEN
      RAISE EXCEPTION 'entrada_dep: public.opcoes_entrada_oc_tecido() ja existe com outro texto (md5 %) - outra frente mexeu', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_oc_tecido(uuid,jsonb,jsonb,integer,jsonb)', '7febb57d57abb6b48f2d779af7050cb8'),
      ('public._modelo_colecao_rotulo(uuid,uuid,text)', 'e9220bc3a67b82ddcd768b8ad5a81a46'),
      ('public._import_nome_norm(text)', '1b9ea6b6754ef298c9bd7d2c24039ae8'),
      ('public.fn_audit()', '63e5855f24d17914aef609e35ffc499b'),
      ('public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])', '273ac83855fb291247738e4db20e1bfe')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'entrada_dep: % md5 % (esperado %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente'), r.esperado USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY (v_cols);
  IF n NOT IN (0, 6) THEN
    RAISE EXCEPTION 'entrada_dep: public.ocs_tecido com % das 6 colunas da Entrada (esperado 0 ou 6)', n USING ERRCODE = 'P0001';
  END IF;
  IF n = 6 THEN
    IF EXISTS (SELECT 1 FROM pg_attribute a
                WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY (v_cols)
                  AND format_type(a.atttypid, a.atttypmod) IS DISTINCT FROM v_tipos[array_position(v_cols, a.attname::text)]) THEN
      RAISE EXCEPTION 'entrada_dep: coluna da Entrada em public.ocs_tecido com tipo diferente do esperado' USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ocs_tecido'::regclass AND k.conname IN ('ocs_tecido_entrada_mes_chk', 'ocs_tecido_entrada_colecao_id_fkey')) <> 2 THEN
      RAISE EXCEPTION 'entrada_dep: colunas da Entrada presentes sem as constraints ocs_tecido_entrada_mes_chk/ocs_tecido_entrada_colecao_id_fkey' USING ERRCODE = 'P0001';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ocs_tecido'::regclass AND k.conname IN ('ocs_tecido_entrada_mes_chk', 'ocs_tecido_entrada_colecao_id_fkey')) THEN
    RAISE EXCEPTION 'entrada_dep: constraint ocs_tecido_entrada_mes_chk/ocs_tecido_entrada_colecao_id_fkey ja existe sem as colunas da Entrada' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relname = 'idx_ocs_tecido_entrada_colecao')
     AND NOT EXISTS (SELECT 1 FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname AND c.relnamespace = 'public'::regnamespace
                      JOIN pg_index ix ON ix.indexrelid = c.oid
                      WHERE i.schemaname = 'public' AND i.indexname = 'idx_ocs_tecido_entrada_colecao' AND i.indexdef = 'CREATE INDEX idx_ocs_tecido_entrada_colecao ON public.ocs_tecido USING btree (entrada_colecao_id) WHERE (entrada_colecao_id IS NOT NULL)' AND ix.indisvalid) THEN
    RAISE EXCEPTION 'entrada_dep: indice idx_ocs_tecido_entrada_colecao ja existe com outra definicao (ou invalido) - remova-o e rode de novo' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 6 COLUNAS (um so ALTER TABLE; a constraint vai no proprio ADD COLUMN IF NOT EXISTS: com a coluna presente a clausula inteira e pulada) + INDICE PARCIAL
-- ======================================================================================================================================
ALTER TABLE public.ocs_tecido
  ADD COLUMN IF NOT EXISTS entrada text,
  ADD COLUMN IF NOT EXISTS entrada_colecao_id uuid CONSTRAINT ocs_tecido_entrada_colecao_id_fkey REFERENCES public.colecoes (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS entrada_colecao text,
  ADD COLUMN IF NOT EXISTS entrada_subcolecao text,
  ADD COLUMN IF NOT EXISTS entrada_mes smallint CONSTRAINT ocs_tecido_entrada_mes_chk CHECK (entrada_mes BETWEEN 1 AND 12),
  ADD COLUMN IF NOT EXISTS entrada_ano text;

CREATE INDEX IF NOT EXISTS idx_ocs_tecido_entrada_colecao ON public.ocs_tecido (entrada_colecao_id) WHERE entrada_colecao_id IS NOT NULL;

-- ======================================================================================================================================
-- 2) O CORE (texto DEPOIS; assinatura, DEFINER, volatilidade, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._salvar_oc_tecido_core(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer, _cq_rolos jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  r jsonb;
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.ocs_tecido
        where id = _oc_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    JOIN public.artigos a ON a.id = (e->>'artigo_id')::uuid
    WHERE e->>'artigo_id' IS NOT NULL AND a.tenant_id IS DISTINCT FROM v_tenant
  ) THEN
    RAISE EXCEPTION 'Tecido de outra loja não pode ser adicionado à OC.';
  END IF;

  -- [entrada oc tecido] a colecao do OTB escolhida na Entrada tem de ser DESTA loja (a tela so manda o id que veio das sugestoes da propria loja). Chave ausente ou vazia = nada a
  -- validar. Recusa ANTES de gravar qualquer coisa (linha, itens, parcelas e rev ficam como estavam). Mensagem so ASCII.
  IF nullif(_oc->>'entrada_colecao_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.colecoes c WHERE c.id = nullif(_oc->>'entrada_colecao_id', '')::uuid AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'entrada_colecao_invalida: colecao de outra loja ou inexistente' USING ERRCODE = 'P0001';
  END IF;

  IF v_oc_id IS NULL THEN
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_tecido WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_tecido
      (tenant_id, numero_pedido, responsavel_id, responsavel_nome, empresa_id, representante_id,
       data_pedido, data_prevista_entrega, data_entrega, prazo_pagamento, quantidade_prazos,
       observacoes_entrega, observacoes_defeitos, anexo_pedido_url, modelo_sugerido_url, nf_url,
       parcelas_recebimento, valor_previsto_total, valor_real_total, status, data_nota_entrada,
       entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano)
    VALUES
      (v_tenant, v_num, (_oc->>'responsavel_id')::uuid, _oc->>'responsavel_nome',
       (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int, 1),
       _oc->>'observacoes_entrega', _oc->>'observacoes_defeitos', _oc->>'anexo_pedido_url',
       _oc->>'modelo_sugerido_url', _oc->>'nf_url', COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
       COALESCE((_oc->>'valor_previsto_total')::numeric, 0), COALESCE((_oc->>'valor_real_total')::numeric, 0),
       'encomendado', NULLIF(_oc->>'data_nota_entrada', '')::date,
       nullif(btrim(_oc->>'entrada'), ''), nullif(_oc->>'entrada_colecao_id', '')::uuid, nullif(btrim(_oc->>'entrada_colecao'), ''),
       nullif(btrim(_oc->>'entrada_subcolecao'), ''), nullif(_oc->>'entrada_mes', '')::smallint, nullif(btrim(_oc->>'entrada_ano'), ''))
    RETURNING id INTO v_oc_id;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    IF v_recebido THEN
      UPDATE public.ocs_tecido SET status = 'recebido' WHERE id = v_oc_id;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_tecido
                   WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_tecido o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL);
    DELETE FROM public.ocs_tecido_itens WHERE oc_tecido_id = v_oc_id AND NOT (id = ANY(v_keep));

    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_tecido_itens SET
        artigo_id = (r->>'artigo_id')::uuid,
        artigo_numero = (r->>'artigo_numero')::int,
        variante_tecido_id = (r->>'variante_tecido_id')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        rendimento = (r->>'rendimento')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean, false),
        rolos_planejados = r->'rolos_planejados',
        preco = NULLIF(r->>'preco','')::numeric,
        -- [cq no salvar] chave presente = grava; chave ausente = mantem (preserva a resolucao feita nos Alertas)
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, cq_ok) ELSE cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE cq_observacao END
      WHERE id = (r->>'id')::uuid AND oc_tecido_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    UPDATE public.ocs_tecido SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_id = (_oc->>'responsavel_id')::uuid,
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int, 1),
      observacoes_entrega = _oc->>'observacoes_entrega',
      observacoes_defeitos = _oc->>'observacoes_defeitos',
      anexo_pedido_url = _oc->>'anexo_pedido_url',
      modelo_sugerido_url = _oc->>'modelo_sugerido_url',
      nf_url = _oc->>'nf_url',
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
      valor_previsto_total = COALESCE((_oc->>'valor_previsto_total')::numeric, 0),
      valor_real_total = COALESCE((_oc->>'valor_real_total')::numeric, 0),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      entrada = CASE WHEN _oc ? 'entrada' THEN nullif(btrim(_oc->>'entrada'), '') ELSE entrada END,  -- [entrada oc tecido] chave ausente (aba velha, CQ de Tecido, OC do Plan. Tecido) = mantem; presente (null limpa) = grava
      entrada_colecao_id = CASE WHEN _oc ? 'entrada_colecao_id' THEN nullif(_oc->>'entrada_colecao_id', '')::uuid ELSE entrada_colecao_id END,
      entrada_colecao = CASE WHEN _oc ? 'entrada_colecao' THEN nullif(btrim(_oc->>'entrada_colecao'), '') ELSE entrada_colecao END,
      entrada_subcolecao = CASE WHEN _oc ? 'entrada_subcolecao' THEN nullif(btrim(_oc->>'entrada_subcolecao'), '') ELSE entrada_subcolecao END,
      entrada_mes = CASE WHEN _oc ? 'entrada_mes' THEN nullif(_oc->>'entrada_mes', '')::smallint ELSE entrada_mes END,
      entrada_ano = CASE WHEN _oc ? 'entrada_ano' THEN nullif(btrim(_oc->>'entrada_ano'), '') ELSE entrada_ano END,
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  -- A OC dita o preço, mas o cadastro reflete o preço da OC MAIS RECENTE por variante (por
  -- data_pedido, depois created_at). Editar uma OC antiga NÃO muda o cadastro se há OC mais recente.
  UPDATE public.variantes_tecido vt SET preco = latest.preco
  FROM (
    SELECT DISTINCT ON (oti.variante_tecido_id) oti.variante_tecido_id, oti.preco
    FROM public.ocs_tecido_itens oti
    JOIN public.ocs_tecido oc ON oc.id = oti.oc_tecido_id
    WHERE oc.tenant_id = v_tenant
      AND oti.preco IS NOT NULL
      AND COALESCE(oti.cancelado, false) = false
      AND oti.variante_tecido_id IN (
        SELECT (e->>'variante_tecido_id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
        WHERE e->>'variante_tecido_id' IS NOT NULL
      )
    ORDER BY oti.variante_tecido_id, oc.data_pedido DESC NULLS LAST, oc.created_at DESC
  ) latest
  WHERE vt.id = latest.variante_tecido_id AND vt.tenant_id = v_tenant AND vt.preco IS DISTINCT FROM latest.preco;

  -- [cq no salvar] CQ dos itens de ROLO existentes desta OC (modo rolo): chave presente = grava, ausente = mantem.
  -- Restrito a item de um rolo cuja origem e item DESTA OC e da mesma loja; id de outra OC/loja nao casa (silencioso). Nao mexe em parcelas.
  IF _cq_rolos IS NOT NULL AND jsonb_typeof(_cq_rolos) = 'array' THEN
    FOR r IN SELECT e FROM jsonb_array_elements(_cq_rolos) e WHERE e->>'item_id' IS NOT NULL LOOP
      UPDATE public.ocs_tecido_itens oti SET
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, oti.cq_ok) ELSE oti.cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE oti.cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE oti.cq_observacao END
      WHERE oti.id = (r->>'item_id')::uuid
        AND EXISTS (
          SELECT 1 FROM public.ocs_tecido rolo
          JOIN public.ocs_tecido_itens orig ON orig.id = rolo.rolo_origem_item_id
          WHERE rolo.id = oti.oc_tecido_id
            AND rolo.is_rolo = true
            AND rolo.tenant_id = v_tenant
            AND orig.oc_tecido_id = v_oc_id
        );
    END LOOP;
  END IF;

  IF v_recebido THEN
    PERFORM public._recalcular_parcelas_core(v_oc_id, 'tecido');
  END IF;

  RETURN v_oc_id;
END;
$function$;

-- ======================================================================================================================================
-- 3) A RPC DE LEITURA + ACL (so authenticated e service_role; nunca anon nem PUBLIC)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.opcoes_entrada_oc_tecido()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- [entrada oc tecido] opcoes do campo Entrada da OC de Tecido (sugestoes de colecao, subcolecao, mes e ano), numa chamada so e sem o teto de 1000 linhas do PostgREST.
  -- Loja = a ativa do usuario (get_user_tenant_id: loja inativa ou sem login = sentinela = listas vazias). Leitura: sem portao de modulo nem de pagina (mesma decisao da RPC de opcoes de Colecao do PCP).
  -- Colecoes = TODAS as do OTB da loja ({id, nome}, mesmo sem card) + os rotulos de texto livre dos cards (helper unico do rotulo da colecao) cujo nome normalizado (sem acento,
  -- caixa e espacos repetidos) NAO casa com o de nenhuma do OTB ({id: null, nome}; 1 por nome normalizado). Ordem = nome normalizado, OTB antes no empate.
  -- Subcolecoes de cada colecao = as de colecao_subcolecoes (por ordem) e depois as de modelos.subcolecao (aparadas) dos cards com aquele rotulo, por nome, sem repetir (normalizado).
  -- Meses = os da loja por ordem (rotulo = o nome que a loja usa); loja REAL sem nenhum mes cadastrado cai nos 12 nomes em portugues (mesmo fallback do Exportar). Anos = os da loja, aparados, distintos, crescentes.
  WITH t AS (
    SELECT public.get_user_tenant_id() AS id
  ),
  otb AS (
    SELECT c.id, c.nome::text AS nome, public._import_nome_norm(c.nome::text) AS nn
      FROM public.colecoes c JOIN t ON c.tenant_id = t.id
  ),
  cards AS (
    SELECT x.rot, public._import_nome_norm(x.rot) AS rn, x.sub
      FROM (SELECT public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) AS rot,
                   nullif(btrim(coalesce(m.subcolecao, '')), '') AS sub
              FROM public.modelos m JOIN t ON m.tenant_id = t.id) x
     WHERE x.rot IS NOT NULL
  ),
  livres AS (
    SELECT DISTINCT ON (cd.rn) cd.rot AS nome, cd.rn AS nn
      FROM cards cd
     WHERE NOT EXISTS (SELECT 1 FROM otb o WHERE o.nn = cd.rn)
     ORDER BY cd.rn, cd.rot
  ),
  col AS (
    SELECT o.id, o.nome, o.nn, 0 AS pri FROM otb o
    UNION ALL
    SELECT NULL::uuid, l.nome, l.nn, 1 FROM livres l
  ),
  colj AS (
    SELECT k.id, k.nome, k.nn, k.pri,
           coalesce((SELECT jsonb_agg(s.nome ORDER BY s.grp, s.ord, s.nn, s.nome)
                       FROM (SELECT DISTINCT ON (u.nn) u.nome, u.nn, u.grp, u.ord
                               FROM (SELECT cs.nome AS nome, public._import_nome_norm(cs.nome) AS nn, 0 AS grp, cs.ordem AS ord
                                       FROM public.colecao_subcolecoes cs
                                      WHERE k.id IS NOT NULL AND cs.colecao_id = k.id
                                     UNION ALL
                                     SELECT cd.sub, public._import_nome_norm(cd.sub), 1, 0
                                       FROM cards cd
                                      WHERE cd.sub IS NOT NULL AND cd.rn = k.nn) u
                              ORDER BY u.nn, u.grp, u.ord, u.nome) s), '[]'::jsonb) AS subs
      FROM col k
  )
  SELECT jsonb_build_object(
    'colecoes', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'subcolecoes', c.subs) ORDER BY c.nn, c.pri, c.nome) FROM colj c), '[]'::jsonb),
    'meses', CASE
      WHEN EXISTS (SELECT 1 FROM public.meses me JOIN t ON me.tenant_id = t.id)
        THEN (SELECT jsonb_agg(jsonb_build_object('ordem', me.ordem, 'rotulo', me.mes) ORDER BY me.ordem) FROM public.meses me JOIN t ON me.tenant_id = t.id)
      WHEN EXISTS (SELECT 1 FROM public.tenants te JOIN t ON te.id = t.id)
        THEN (SELECT jsonb_agg(jsonb_build_object('ordem', n, 'rotulo', (ARRAY['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'])[n]) ORDER BY n)
                FROM generate_series(1, 12) AS n)
      ELSE '[]'::jsonb END,
    'anos', coalesce((SELECT jsonb_agg(x.ano ORDER BY x.num, x.ano)
                        FROM (SELECT DISTINCT btrim(a.ano) AS ano,
                                     CASE WHEN btrim(a.ano) ~ '^[0-9]{1,9}$' THEN btrim(a.ano)::integer END AS num
                                FROM public.anos a JOIN t ON a.tenant_id = t.id
                               WHERE btrim(a.ano) <> '') x), '[]'::jsonb));
$function$;

REVOKE EXECUTE ON FUNCTION public.opcoes_entrada_oc_tecido() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.opcoes_entrada_oc_tecido() TO authenticated, service_role;

-- ======================================================================================================================================
-- 4) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
  c text;
  v_cols constant text[] := ARRAY['entrada', 'entrada_colecao_id', 'entrada_colecao', 'entrada_subcolecao', 'entrada_mes', 'entrada_ano'];
  v_tipos constant text[] := ARRAY['text', 'uuid', 'text', 'text', 'smallint', 'text'];
  i integer;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)'))) IS DISTINCT FROM 'f16794002460b3229e41bbb47c9e765a' THEN
    RAISE EXCEPTION 'entrada_pos: public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) nao ficou no DEPOIS esperado (f16794002460b3229e41bbb47c9e765a)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'uuid'::regtype) THEN
    RAISE EXCEPTION 'entrada_pos: ACL/atributos de public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'entrada_pos: EXECUTE de public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) fora do esperado (so service_role)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_salvar_oc_tecido_core') <> 1 THEN
    RAISE EXCEPTION 'entrada_pos: _salvar_oc_tecido_core com mais de uma assinatura' USING ERRCODE = 'P0001';
  END IF;

  IF md5(pg_get_functiondef(to_regprocedure('public.opcoes_entrada_oc_tecido()'))) IS DISTINCT FROM 'b3636c3f6a6c4e365f5d5ecf015e430e' THEN
    RAISE EXCEPTION 'entrada_pos: public.opcoes_entrada_oc_tecido() nao ficou no DEPOIS esperado (b3636c3f6a6c4e365f5d5ecf015e430e)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.opcoes_entrada_oc_tecido()') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype) THEN
    RAISE EXCEPTION 'entrada_pos: ACL/atributos de public.opcoes_entrada_oc_tecido() mudaram (%)', (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.opcoes_entrada_oc_tecido()')) USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.opcoes_entrada_oc_tecido()', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.opcoes_entrada_oc_tecido()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.opcoes_entrada_oc_tecido()', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = to_regprocedure('public.opcoes_entrada_oc_tecido()') AND a.grantee = 0) THEN
    RAISE EXCEPTION 'entrada_pos: EXECUTE de public.opcoes_entrada_oc_tecido() fora do esperado (authenticated e service_role, nunca anon nem PUBLIC)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'opcoes_entrada_oc_tecido') <> 1 THEN
    RAISE EXCEPTION 'entrada_pos: opcoes_entrada_oc_tecido com mais de uma assinatura' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_oc_tecido(uuid,jsonb,jsonb,integer,jsonb)', '7febb57d57abb6b48f2d779af7050cb8'),
      ('public._modelo_colecao_rotulo(uuid,uuid,text)', 'e9220bc3a67b82ddcd768b8ad5a81a46'),
      ('public._import_nome_norm(text)', '1b9ea6b6754ef298c9bd7d2c24039ae8'),
      ('public.fn_audit()', '63e5855f24d17914aef609e35ffc499b'),
      ('public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])', '273ac83855fb291247738e4db20e1bfe')
    ) AS f(sig, esperado)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'entrada_pos: dependencia % mudou', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  FOR i IN 1 .. array_length(v_cols, 1) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attname::text = v_cols[i] AND a.attnum > 0 AND NOT a.attisdropped
                      AND format_type(a.atttypid, a.atttypmod) = v_tipos[i] AND NOT a.attnotnull AND NOT a.atthasdef) THEN
      RAISE EXCEPTION 'entrada_pos: coluna public.ocs_tecido.% ausente ou diferente (esperado % NULL sem default)', v_cols[i], v_tipos[i] USING ERRCODE = 'P0001';
    END IF;
    IF has_column_privilege('authenticated', 'public.ocs_tecido', v_cols[i], 'UPDATE') OR has_column_privilege('anon', 'public.ocs_tecido', v_cols[i], 'UPDATE') THEN
      RAISE EXCEPTION 'entrada_pos: public.ocs_tecido.% com UPDATE para authenticated/anon (a escrita e so pela RPC)', v_cols[i] USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ocs_tecido'::regclass AND k.conname = 'ocs_tecido_entrada_mes_chk' AND k.contype = 'c' AND k.convalidated
                    AND pg_get_constraintdef(k.oid) = 'CHECK (((entrada_mes >= 1) AND (entrada_mes <= 12)))') THEN
    RAISE EXCEPTION 'entrada_pos: constraint ocs_tecido_entrada_mes_chk ausente ou diferente' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ocs_tecido'::regclass AND k.conname = 'ocs_tecido_entrada_colecao_id_fkey' AND k.contype = 'f' AND k.convalidated
                    AND k.confrelid = 'public.colecoes'::regclass AND k.confdeltype = 'n'
                    AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attname = 'entrada_colecao_id')]) THEN
    RAISE EXCEPTION 'entrada_pos: FK ocs_tecido_entrada_colecao_id_fkey ausente ou diferente (esperado entrada_colecao_id -> colecoes(id) ON DELETE SET NULL)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname AND c.relnamespace = 'public'::regnamespace JOIN pg_index ix ON ix.indexrelid = c.oid
                  WHERE i.schemaname = 'public' AND i.indexname = 'idx_ocs_tecido_entrada_colecao' AND i.indexdef = 'CREATE INDEX idx_ocs_tecido_entrada_colecao ON public.ocs_tecido USING btree (entrada_colecao_id) WHERE (entrada_colecao_id IS NOT NULL)' AND ix.indisvalid) THEN
    RAISE EXCEPTION 'entrada_pos: indice idx_ocs_tecido_entrada_colecao ausente, invalido ou com outra definicao' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
