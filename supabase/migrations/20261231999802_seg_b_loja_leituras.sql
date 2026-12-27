-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 3: as 3 funcoes que LEEM cadastro por id passam a filtrar a LOJA (20261231999802).
-- GERADA por .superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs (alvo 802) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O FURO (27/dez, copia local, dentro de ROLLBACK): a chave estrangeira so confere que o id EXISTE; a funcao DEFINER do markup lia a linha de OUTRA loja pelo id e gravava o markup dela no
--   card da primeira. A 999801 (gatilho de loja) ja recusa essa gravacao; esta migration fecha a LEITURA por dentro (2a camada: quem chegar aqui por outro caminho nao le cadastro alheio).
-- O QUE FAZ (3 funcoes REDEFINIDAS, texto vivo + trocas exatas, 1x cada; assinatura, DEFINER/INVOKER, search_path, volatilidade e ACL iguais, a pos-condicao compara antes e depois):
--   markup do card: as 2 leituras da linha ganham "AND l.tenant_id = NEW.tenant_id" (linha de outra loja ou inexistente = markup nulo, sem erro: quem recusa e a 999801).
--   REF do card:    a leitura da categoria, a da subcategoria 1 e o JOIN do grupo ganham "AND <alias>.tenant_id = NEW.tenant_id" (o JOIN do grupo e da RODADA 1, I-1 da revisao).
--   sigla da REF:   as 4 leituras de nome (grupo, categoria, sub1, sub2) ganham "AND tenant_id = _tenant" (os 5 chamadores passam a loja da propria linha).
--   Linha normal (cadastro da propria loja) gera o MESMO markup e a MESMA REF de antes.
-- RODADA 1 (I-1 da revisao do Opus): o JOIN do grupo dentro da leitura da categoria tambem filtra a loja. A categoria da PROPRIA loja podia apontar para grupo de outra loja e o nome do grupo
--   alheio entrava na sigla do caminho de reserva (loja sem montagem da REF). A ORIGEM tambem foi fechada: a 999801 passou a recusar grupo_id de outra loja em categorias_produto (duas camadas);
--   o calculo do botao Regerar (texto fixado por 20261201110000) NAO muda: a origem fechada o cobre.
-- NAO MUDA (fica como pendencia, fora das 3 funcoes): as funcoes de REF dos produtos acabado e importado (reserva sem montagem configurada; a 999801 confere o grupo, a categoria e a sub1 deles antes
--   de gravar) e o espelho de categoria do card.
-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site. Aceita cada funcao no ANTES ou no DEPOIS (idempotente).
-- LIFO / PINOS: o texto de ANTES de fn_modelo_ref_auto e fixado por guardas de migrations antigas e por 3 testes; o de fn_modelo_markup_congela, pela guarda 'dep' de uma migration antiga.
--   Com esta viva, esses inversos e idas antigos RECUSAM (e o certo: o texto mudou); quem os aplicar volta esta ANTES (tests/integration/seg-b-helpers.ts: desfazSegB802SePreciso).
-- VOLTA: supabase/rollback/20261231999802_seg_b_loja_leituras_down.sql (devolve os 3 textos de ANTES; ACL mantida). Nao criou nada: nao ha _down_drop.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public.fn_modelo_markup_congela()
--     ANTES  0bff70c5a8911ebf0cc9dc3ce829d3ad
--     DEPOIS c76e5c546b805e0c7cca08da184874cf
--   public.fn_modelo_ref_auto()
--     ANTES  6d68b20b0e5086a9a9dc0c87a8b42c69
--     DEPOIS 665defd8df5243442ea1ec8e37dec0c7
--   public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)
--     ANTES  8b6ec6bb734dffef19bdc7dd5b5622be
--     DEPOIS 60ef45d20768e4bad1e06a91244bbe1e
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public.fn_modelo_markup_congela()', '0bff70c5a8911ebf0cc9dc3ce829d3ad', 'c76e5c546b805e0c7cca08da184874cf'),
      ('public.fn_modelo_ref_auto()', '6d68b20b0e5086a9a9dc0c87a8b42c69', '665defd8df5243442ea1ec8e37dec0c7'),
      ('public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)', '8b6ec6bb734dffef19bdc7dd5b5622be', '60ef45d20768e4bad1e06a91244bbe1e')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION 'segb802_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o que nao pode mudar (ACL, DEFINER/INVOKER, volatilidade, search_path, paralelismo, dono): foto de antes
  PERFORM set_config('segb802.retrato', coalesce((SELECT string_agg(x.sig || '|' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || coalesce(p.proconfig::text, '') || '|' || p.proparallel::text || '|' || p.proowner::regrole::text, E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public.fn_modelo_markup_congela()'),
      ('public.fn_modelo_ref_auto()'),
      ('public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)')) AS x(sig)
         JOIN pg_proc p ON p.oid = to_regprocedure(x.sig)), ''), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_modelo_markup_congela()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- CONGELA no nascimento: sem valor explícito, carimba o markup da linha do Cadastro.
    -- (Duplicar card passa o valor do original — o coalesce o preserva.)
    NEW.markup_editado := coalesce(
      NEW.markup_editado,
      (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id AND l.tenant_id = NEW.tenant_id)  -- [seg-b] so a linha da propria loja
    );
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  -- (a) AUTO-PREENCHIMENTO DE SISTEMA: ganhou/trocou linha e nunca teve markup próprio
  --     (cliente mandou o campo inalterado: OLD e NEW ambos NULL). Valor vem do Cadastro
  --     via o PRÓPRIO trigger → não é edição manual → não passa pelo gate (b).
  IF NEW.linha_id IS DISTINCT FROM OLD.linha_id
     AND OLD.markup_editado IS NULL
     AND NEW.markup_editado IS NULL THEN
    NEW.markup_editado := (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id AND l.tenant_id = NEW.tenant_id);  -- [seg-b] so a linha da propria loja
    RETURN NEW;
  END IF;

  -- (b) GATE: mudança de markup_editado vinda do payload do cliente = edição MANUAL.
  --     Se o modelo JÁ tinha valor, trocar de linha NÃO mexe nele (cai aqui com
  --     NEW = OLD → gate silencioso, valor preservado — decisão do dono).
  IF NEW.markup_editado IS DISTINCT FROM OLD.markup_editado
     AND NOT public.user_can_edit('criacao_planejamento:custos') THEN
    RAISE EXCEPTION 'Sem permissão para editar o markup aplicado do modelo'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.fn_modelo_ref_auto()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sigla text; v_grupo text; v_cat text; v_sub text; v_num bigint;
  v_revelar boolean; v_relevante boolean; v_grupo_id uuid;
BEGIN
  IF NOT coalesce(NEW.ordem_criacao_enviada, false) THEN RETURN NEW; END IF;

  v_relevante := (TG_OP = 'INSERT')
    OR (NEW.ordem_criacao_enviada IS DISTINCT FROM OLD.ordem_criacao_enviada)
    OR (NEW.categoria_principal_id IS DISTINCT FROM OLD.categoria_principal_id)
    OR (NEW.subcategoria1_id IS DISTINCT FROM OLD.subcategoria1_id)
    OR (NEW.status_desenvolvimento IS DISTINCT FROM OLD.status_desenvolvimento)
    OR (coalesce(NEW.ref_auto,'') = '');
  IF NOT v_relevante THEN RETURN NEW; END IF;

  -- leves L3 fix round 1 (A1, P-213 A + P-190 A): reprovado no PLANEJAMENTO nunca revela (NEW: vale no mesmo UPDATE que o marca;
  -- o _kanban_status_gate le a linha gravada). Reprovado no Dev segue a regra da R14 (chave ligada) via _kanban_status_gate.
  v_revelar := public._kanban_norm(NEW.status_planejamento) IS DISTINCT FROM 'reprovado'
    AND coalesce(public._ref_exibir_gate(NEW.tenant_id, public._kanban_status_gate(NEW.tenant_id, NEW.id, NEW.status_desenvolvimento)), false);

  SELECT c.nome, gp.nome, c.grupo_id INTO v_cat, v_grupo, v_grupo_id
    FROM public.categorias_produto c
    LEFT JOIN public.grupos_produto gp ON gp.id = c.grupo_id AND gp.tenant_id = NEW.tenant_id  -- [seg-b] so o grupo da propria loja
    WHERE c.id = NEW.categoria_principal_id AND c.tenant_id = NEW.tenant_id;  -- [seg-b] so cadastro da propria loja
  SELECT s.nome INTO v_sub FROM public.subcategorias1_produto s WHERE s.id = NEW.subcategoria1_id AND s.tenant_id = NEW.tenant_id;  -- [seg-b] so cadastro da propria loja

  v_sigla := public._ref_montar_sigla(NEW.tenant_id, 'interno', v_grupo_id, NEW.categoria_principal_id, NEW.subcategoria1_id, NULL);
  IF v_sigla IS NULL THEN
    v_sigla := public._modelo_ref_sigla(v_grupo, v_cat, v_sub);
  END IF;

  IF NOT v_revelar THEN
    IF v_sigla <> '' THEN
      -- Número fixo na chegada: extrai o bloco final de dígitos do ref_auto atual, senão gera.
      IF coalesce(NEW.ref_auto,'') ~ '[0-9]+$' THEN
        v_num := substring(NEW.ref_auto from '([0-9]+)$')::bigint;
      ELSE
        v_num := public._modelo_ref_next_num(NEW.tenant_id);
      END IF;
      NEW.ref_auto := public._ref_juntar(NEW.tenant_id, v_sigla, public._ref_num_fmt(NEW.tenant_id, v_num));
    END IF;
  ELSE
    IF coalesce(NEW.ref_auto,'') = '' AND v_sigla <> '' THEN
      v_num := public._modelo_ref_next_num(NEW.tenant_id);
      NEW.ref_auto := public._ref_juntar(NEW.tenant_id, v_sigla, public._ref_num_fmt(NEW.tenant_id, v_num));
    END IF;
    IF coalesce(NEW.ref,'') = '' AND coalesce(NEW.ref_auto,'') <> '' THEN
      NEW.ref := NEW.ref_auto;
    END IF;
  END IF;

  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public._ref_montar_sigla(_tenant uuid, _familia text, _grupo_id uuid, _cat_id uuid, _sub1_id uuid, _sub2_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_partes jsonb; v_sep text; v_out text[] := '{}'; v_p text; v_val text;
BEGIN
  v_partes := public._ref_cfg(_tenant)->'partes';
  IF v_partes IS NULL OR jsonb_typeof(v_partes) <> 'array' THEN
    RETURN NULL;  -- sem config de montagem: sinaliza fallback histórico ao trigger
  END IF;
  v_sep := COALESCE(public._ref_cfg(_tenant)->>'separador', '');
  FOR v_p IN SELECT jsonb_array_elements_text(v_partes) LOOP
    v_val := NULL;
    IF v_p = 'familia' THEN
      v_val := public._ref_sigla_familia(_tenant, _familia);
    ELSIF v_p = 'grupo' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _grupo_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM grupos_produto WHERE id=_grupo_id AND tenant_id = _tenant)),1,2); END IF;
    ELSIF v_p = 'categoria' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _cat_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM categorias_produto WHERE id=_cat_id AND tenant_id = _tenant)),1,1); END IF;
    ELSIF v_p = 'sub1' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _sub1_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM subcategorias1_produto WHERE id=_sub1_id AND tenant_id = _tenant)),1,2); END IF;
    ELSIF v_p = 'sub2' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _sub2_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM subcategorias2_produto WHERE id=_sub2_id AND tenant_id = _tenant)),1,2); END IF;
    ELSIF v_p = 'numero' THEN
      CONTINUE;  -- o número é anexado pelo trigger (controla lpad/largura/revelação)
    ELSE
      CONTINUE;  -- parte desconhecida: ignora
    END IF;
    IF v_val IS NOT NULL AND v_val <> '' THEN v_out := array_append(v_out, v_val); END IF;
  END LOOP;
  RETURN array_to_string(v_out, v_sep);
END $function$;

-- Pos-condicao: md5 de cada funcao no DEPOIS e o retrato (ACL, DEFINER/INVOKER, volatilidade, search_path, paralelismo, dono) igual ao de antes
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public.fn_modelo_markup_congela()', 'c76e5c546b805e0c7cca08da184874cf'),
      ('public.fn_modelo_ref_auto()', '665defd8df5243442ea1ec8e37dec0c7'),
      ('public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)', '60ef45d20768e4bad1e06a91244bbe1e')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'segb802_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '|' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || coalesce(p.proconfig::text, '') || '|' || p.proparallel::text || '|' || p.proowner::regrole::text, E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public.fn_modelo_markup_congela()'),
      ('public.fn_modelo_ref_auto()'),
      ('public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)')) AS x(sig)
         JOIN pg_proc p ON p.oid = to_regprocedure(x.sig)), '') IS DISTINCT FROM coalesce(current_setting('segb802.retrato', true), '') THEN
    RAISE EXCEPTION 'segb802_pos: ACL, DEFINER/INVOKER, volatilidade ou search_path das 3 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
