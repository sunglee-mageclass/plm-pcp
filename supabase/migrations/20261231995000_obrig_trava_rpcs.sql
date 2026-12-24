-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 3 do plano: a FOTO do card (retrato), o CONFERENTE (antes/depois) e a TRAVA no nucleo do Sheet. Tudo vale so para a loja com a regra ligada
-- (lista do super admin + coluna escolhida: a mesma conta da funcao que diz se a regra esta ativa); sem isso, a unica mudanca visivel e UMA chamada extra que devolve '{}'.
-- O QUE FAZ:
--   1) 5 funcoes novas em public, TODAS sem EXECUTE para PUBLIC/anon/authenticated (invariante 9; so as funcoes DEFINER do banco chamam):
--      _obrig_retrato(card) jsonb STABLE DEFINER = { "<unidade>": <valor> } so das unidades de "o que a pessoa digita": cada col: do card (texto sem espaco nas pontas; '' = vazio; numero 0, lista e objeto vazios = vazio;
--        no card comprado ficam FORA o preco de venda e o de atacado, que o servidor deriva), cada tab: (md5 do conteudo SEM ids: numeros normalizados, variantes dentro da linha-mae; grade sem nenhuma quantidade = ausente)
--        e, do produto ligado ao card (revenda = Acabado, importado = Importado; sem produto = ausentes), as variantes e cada pa:/pi:. As chaves vem de _obrig_unidades() (nao ha lista escrita a mao aqui).
--      _obrig_posicoes(loja, ids) jsonb STABLE DEFINER = { "<id>": <coluna | null> } em lote: a MESMA conta do gate de status do kanban, mais a regra "sem etapa" (sem Ordem de Criacao enviada = sem posicao) e o Reprovado do
--        Desenvolvimento ou do Planejamento (sem posicao). Chave do kanban desligada = o status gravado; ligada = UMA derivacao para o lote (o alvo, quando derivavel; senao o gravado).
--      _obrig_antes(ids) jsonb VOLATILE DEFINER = ignora NULL, id inexistente e o id da GUC de transacao app.obrig_criacao (a porta de criacao dos cards novos, Task 3C); '{}' quando a loja do card nao tem a regra ligada;
--        senao TRAVA os cards (SELECT ... ORDER BY id FOR UPDATE) e devolve { "<id>": {"t": loja, "c": comprado, "pos": <posicao>, "r": <retrato>} }.
--      _obrig_depois(antes, regra3 = true) void VOLATILE DEFINER = '{}' sai. Para cada card com algum campo exigido na posicao de ANTES: unidades = as que mudaram entre a foto de antes e a de agora (chave ausente = vazio);
--        UMA avaliacao das condicoes por loja; o veredito da regra 7.3 (regra3 = false e a trava dura da R2: so a gravacao da Lista tipo Excel do comprado, Task 3B, passa false; regra3 NULL tambem vale como trava dura:
--        falha para o lado seguro); se algum card faltar, recusa a chamada inteira. Card que o avaliador das condicoes nao devolve conta como condicoes todas falsas (nunca passa calado); card que ja nao existe (apagado
--        na propria gravacao) nao e julgado. ESPELHO card -> produto (comprado): o gatilho da categoria copia, DENTRO do Salvar, Grupo, Categoria e Subcategorias do card para o produto ligado; essas unidades do produto
--        (pa:/pi: grupo_id, categoria_id, subcategoria1_id, subcategoria2_id) NAO contam como outra mudanca quando a coluna do card que as origina mudou na mesma chamada (Categoria -> grupo, categoria e as subs que o
--        servidor limpa por serem de outra categoria; Subcategoria N -> a propria). Mudar so o produto (a tela do produto, sem a coluna do card) segue sendo outra mudanca.
--      _obrig_recusar(faltas, prefixo) void = RAISE P0001 '<prefixo>: <id>=<chave>,<chave>;<id>=<chave>' (ate 40 cards; depois ';+<n>'); o prefixo so aceita os 3 da secao 7.6.
--   2) salvar_card_planejamento (11 args) ganha 3 linhas: a declaracao v_obrig, 'v_obrig := _obrig_antes(ARRAY[_modelo_id])' logo DEPOIS da conferencia do rev (FOR UPDATE + P0409) e ANTES do 1o UPDATE, e
--      'PERFORM _obrig_depois(v_obrig)' como ultima instrucao antes do RETURN. Nada mais muda no texto (diff pg_get_functiondef conferido).
-- NAO MUDA NADA para loja sem a regra ligada, nem para quem salva sem nada exigido. O estado de depois e lido no fim da propria RPC (ve inclusive as tabelas-filhas); a recusa desfaz a chamada inteira.
-- DECISOES: (a) _obrig_posicoes NAO replica o ramo do gate que devolve o status gravado quando a GUC app.kanban_sistema esta ligada (ramo de recalculo do sistema, nunca presente numa gravacao de pessoa);
--   (b) filtro "secao desligada no Fluxo de Revenda" (M-6) NAO entra aqui: as chaves de secao da config nao mapeiam limpo para as 24 chaves do comprado (ver o relatorio da Task 3).
-- GUARDAS: salvar_card_planejamento so entra se o md5 vivo for o ANTES (f00b92ca43be2f2141087abe18eaecfc) ou o DEPOIS (esta migration); as 5 novas, se ja existem, tem de estar no texto DEPOIS (a _obrig_antes tambem aceita o NEUTRO do _down).
-- DEPENDE DE: 993000 e 994000 (catalogo, unidades, regua e veredito) e das funcoes do kanban de uso interno. Nenhuma trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> 995000 -> ... SITE. As migrations seguintes CITAM estas funcoes: nao desfazer (nem o _down_drop) sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql (devolve salvar_card_planejamento ao texto ANTES e deixa _obrig_antes devolvendo '{}': as seguintes que a citam ficam sem efeito) e, depois e opcional,
--   ..._down_drop.sql (DROP das 5; recusa enquanto outra funcao as citar).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)
--       ANTES  f00b92ca43be2f2141087abe18eaecfc (texto de 20261231840000_modelos_data_lancamento_real.sql, igual ao vivo)
--       DEPOIS c62fcd83a40dbb270cb23e7d50ce875e
--   public._obrig_retrato(uuid)              DEPOIS 04e4040e0b58573637ecffec7a72133c
--   public._obrig_posicoes(uuid,uuid[])      DEPOIS cb801b066749bcd86402ca7dff0be450
--   public._obrig_antes(uuid[])              DEPOIS c26e4ef12d8d56088a11ee5490c6f2a8   NEUTRO 7610722df420d5258abe802804026e51
--   public._obrig_recusar(jsonb,text)        DEPOIS 97781ad0ac264c38ff423d5037ff826e
--   public._obrig_depois(jsonb,boolean)      DEPOIS c9a772b14cc1e7cebc816eefc276cfe7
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
  IF to_regprocedure('public._obrig_exigidos(uuid,boolean,text)') IS NULL OR to_regprocedure('public._obrig_veredito(text[],jsonb,text[],boolean)') IS NULL
     OR to_regprocedure('public._obrig_unidades()') IS NULL OR to_regprocedure('public._obrig_ativo(uuid)') IS NULL THEN
    RAISE EXCEPTION 'obrig995_dep: a 20261231994000_obrig_regua_veredito precisa estar aplicada antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._kanban_derivar_lote(uuid,uuid[],jsonb)') IS NULL OR to_regprocedure('public._kanban_ligado(uuid)') IS NULL
     OR to_regprocedure('public._kanban_norm(text)') IS NULL OR to_regprocedure('public._avaliar_condicoes_kanban_core(uuid,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'obrig995_dep: faltam as funcoes do kanban de uso interno (derivar lote, ligado, norm, avaliador)' USING ERRCODE = 'P0001';
  END IF;
  -- salvar_card_planejamento: uma assinatura so, e o texto tem de ser o ANTES ou o DEPOIS
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_card_planejamento') <> 1
     OR to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'obrig995_fn: salvar_card_planejamento nao existe com a assinatura esperada (ou tem sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)')));
  IF v IS DISTINCT FROM 'f00b92ca43be2f2141087abe18eaecfc' AND v IS DISTINCT FROM 'c62fcd83a40dbb270cb23e7d50ce875e' THEN
    RAISE EXCEPTION 'obrig995_fn: salvar_card_planejamento com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', v USING ERRCODE = 'P0001';
  END IF;
  -- sobrecarga estranha nas 5 novas
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_retrato', '_obrig_posicoes', '_obrig_antes', '_obrig_recusar', '_obrig_depois']))
     <> (SELECT count(*) FROM unnest(ARRAY['public._obrig_retrato(uuid)', 'public._obrig_posicoes(uuid,uuid[])', 'public._obrig_antes(uuid[])', 'public._obrig_recusar(jsonb,text)', 'public._obrig_depois(jsonb,boolean)']) AS s(s) WHERE to_regprocedure(s.s) IS NOT NULL) THEN
    RAISE EXCEPTION 'obrig995_fn: ja existe funcao com o nome de uma das 5 e com OUTRA assinatura - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.depois, x.neutro FROM (VALUES
      ('public._obrig_retrato(uuid)', '04e4040e0b58573637ecffec7a72133c', NULL::text),
      ('public._obrig_posicoes(uuid,uuid[])', 'cb801b066749bcd86402ca7dff0be450', NULL::text),
      ('public._obrig_antes(uuid[])', 'c26e4ef12d8d56088a11ee5490c6f2a8', '7610722df420d5258abe802804026e51'),
      ('public._obrig_recusar(jsonb,text)', '97781ad0ac264c38ff423d5037ff826e', NULL::text),
      ('public._obrig_depois(jsonb,boolean)', 'c9a772b14cc1e7cebc816eefc276cfe7', NULL::text)
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'obrig995_fn: % ja existe com texto inesperado (md5 %) - outra mudanca por cima; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) _obrig_retrato(card): a foto do card - { "<unidade>": <valor normalizado> } - so do que a PESSOA digita (as unidades de _obrig_unidades())
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_retrato(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH m AS (
    SELECT mm.id, mm.tenant_id, coalesce(mm.origem, 'interno') AS origem, to_jsonb(mm) AS j
      FROM public.modelos mm
     WHERE mm.id = _modelo_id
  ), pa AS (
    SELECT p.id, to_jsonb(p) AS j
      FROM m JOIN public.produtos_acabados p ON p.modelo_id = m.id AND p.tenant_id = m.tenant_id
     WHERE m.origem = 'revenda'
     ORDER BY p.id LIMIT 1
  ), pi AS (
    SELECT p.id, to_jsonb(p) AS j
      FROM m JOIN public.produtos_importados p ON p.modelo_id = m.id AND p.tenant_id = m.tenant_id
     WHERE m.origem = 'importado'
     ORDER BY p.id LIMIT 1
  ), raw AS (
    -- colunas do card (no card comprado o preco de venda e o de atacado sao derivados pelo servidor: ficam fora da foto)
    SELECT u.key, m.j -> substr(u.key, 5) AS v
      FROM m, jsonb_object_keys(public._obrig_unidades()) AS u(key)
     WHERE u.key LIKE 'col:%'
       AND NOT (m.origem IN ('revenda', 'importado') AND u.key IN ('col:preco_venda', 'col:preco_atacado'))
    UNION ALL
    SELECT u.key, pa.j -> substr(u.key, 4)
      FROM pa, jsonb_object_keys(public._obrig_unidades()) AS u(key)
     WHERE u.key LIKE 'pa:%'
    UNION ALL
    SELECT u.key, pi.j -> substr(u.key, 4)
      FROM pi, jsonb_object_keys(public._obrig_unidades()) AS u(key)
     WHERE u.key LIKE 'pi:%'
  ), tabs AS (
    SELECT 'tab:modelo_tecidos'::text AS key,
           (SELECT md5(jsonb_agg(r.o ORDER BY r.numero, r.tipo, r.artigo_id, r.o::text)::text)
              FROM (SELECT t.numero, coalesce(t.tipo, '') AS tipo, t.artigo_id,
                           jsonb_build_object('numero', t.numero, 'tipo', coalesce(t.tipo, ''), 'artigo_id', t.artigo_id,
                                              'consumo', trim_scale(coalesce(t.consumo, 0)), 'loss_percent', trim_scale(coalesce(t.loss_percent, 0)),
                                              'variantes', coalesce((SELECT jsonb_agg(jsonb_build_array(v.ordem, v.variante_tecido_id, trim_scale(coalesce(v.multiplicador, 1)),
                                                                                                   coalesce(to_jsonb(nullif(v.complementa_variante_ids, '{}'::uuid[])), 'null'::jsonb))
                                                                                       ORDER BY v.ordem, v.variante_tecido_id)
                                                                       FROM public.modelo_tecido_variantes v WHERE v.modelo_tecido_id = t.id), '[]'::jsonb)) AS o
                      FROM public.modelo_tecidos t WHERE t.modelo_id = m.id) r) AS val
      FROM m
    UNION ALL
    SELECT 'tab:modelo_aviamentos',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.numero, r.aviamento_id, r.o::text)::text)
              FROM (SELECT a.numero, a.aviamento_id,
                           jsonb_build_object('numero', a.numero, 'aviamento_id', a.aviamento_id, 'variante_aviamento_id', a.variante_aviamento_id,
                                              'consumo', trim_scale(coalesce(a.consumo, 0)), 'loss_percent', trim_scale(coalesce(a.loss_percent, 0))) AS o
                      FROM public.modelo_aviamentos a WHERE a.modelo_id = m.id) r)
      FROM m
    UNION ALL
    SELECT 'tab:modelo_etiquetas',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.numero, r.etiqueta_id, r.o::text)::text)
              FROM (SELECT e.numero, e.etiqueta_id,
                           jsonb_build_object('numero', e.numero, 'etiqueta_id', e.etiqueta_id, 'cor_id', e.cor_id,
                                              'consumo', trim_scale(coalesce(e.consumo, 0)), 'loss_percent', trim_scale(coalesce(e.loss_percent, 0))) AS o
                      FROM public.modelo_etiquetas e WHERE e.modelo_id = m.id) r)
      FROM m
    UNION ALL
    -- grade: linha sem nenhuma quantidade (so zeros ou vazia) e o mesmo que linha ausente
    SELECT 'tab:modelo_grades',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.variante_numero, r.o::text)::text)
              FROM (SELECT g.variante_numero,
                           jsonb_build_object('variante_numero', g.variante_numero, 'grade_total', coalesce(g.grade_total, 0), 'grades', z.gr, 'grades_programada', z.pr) AS o
                      FROM public.modelo_grades g
                      CROSS JOIN LATERAL (SELECT coalesce((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(CASE WHEN jsonb_typeof(g.grades) = 'object' THEN g.grades ELSE '{}'::jsonb END) e WHERE e.value <> '0'::jsonb), '{}'::jsonb) AS gr,
                                                 coalesce((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(CASE WHEN jsonb_typeof(g.grades_programada) = 'object' THEN g.grades_programada ELSE '{}'::jsonb END) e WHERE e.value <> '0'::jsonb), '{}'::jsonb) AS pr) z
                     WHERE g.modelo_id = m.id AND NOT (coalesce(g.grade_total, 0) = 0 AND z.gr = '{}'::jsonb AND z.pr = '{}'::jsonb)) r)
      FROM m
    UNION ALL
    SELECT 'tab:modelo_colaboradores',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.ordem, r.tipo, r.colaborador_id, r.o::text)::text)
              FROM (SELECT c.ordem, coalesce(c.tipo, '') AS tipo, c.colaborador_id,
                           jsonb_build_object('tipo', coalesce(c.tipo, ''), 'colaborador_id', c.colaborador_id, 'data', c.data, 'ordem', c.ordem) AS o
                      FROM public.modelo_colaboradores c WHERE c.modelo_id = m.id) r)
      FROM m
    UNION ALL
    SELECT 'tab:modelo_servico_mo',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.categoria_terceirizado_id, r.empresa_id, r.o::text)::text)
              FROM (SELECT s.categoria_terceirizado_id, s.empresa_id,
                           jsonb_build_object('categoria_terceirizado_id', s.categoria_terceirizado_id, 'empresa_id', s.empresa_id,
                                              'valor', trim_scale(coalesce(s.valor, 0)), 'observacoes', coalesce(nullif(btrim(s.observacoes), ''), '')) AS o
                      FROM public.modelo_servico_mo s WHERE s.modelo_id = m.id) r)
      FROM m
    UNION ALL
    -- variantes do produto comprado ligado ao card (so existem com o produto): a cor, o peso e a quantidade de cada linha
    SELECT 'tab:produto_acabado_variantes',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.ordem, r.cor_id, r.o::text)::text)
              FROM (SELECT v.ordem, v.cor_id,
                           jsonb_build_object('ordem', v.ordem, 'cor_id', v.cor_id, 'cor_apelido_id', v.cor_apelido_id, 'peso', trim_scale(coalesce(v.peso, 0)),
                                              'qtd', coalesce(v.qtd, 0), 'distribuicao', coalesce(nullif(v.distribuicao, '{}'::jsonb), 'null'::jsonb)) AS o
                      FROM public.produto_acabado_variantes v WHERE v.produto_acabado_id = pa.id) r)
      FROM pa
    UNION ALL
    SELECT 'tab:produto_importado_variantes',
           (SELECT md5(jsonb_agg(r.o ORDER BY r.ordem, r.cor_id, r.o::text)::text)
              FROM (SELECT v.ordem, v.cor_id,
                           jsonb_build_object('ordem', v.ordem, 'cor_id', v.cor_id, 'cor_apelido_id', v.cor_apelido_id, 'peso', trim_scale(coalesce(v.peso, 0)),
                                              'qtd', coalesce(v.qtd, 0), 'distribuicao', coalesce(nullif(v.distribuicao, '{}'::jsonb), 'null'::jsonb)) AS o
                      FROM public.produto_importado_variantes v WHERE v.produto_importado_id = pi.id) r)
      FROM pi
  )
  SELECT coalesce(jsonb_object_agg(z.key, z.val), '{}'::jsonb)
    FROM (
      -- texto: sem espaco nas pontas e '' = vazio; numero 0, lista vazia e objeto vazio = vazio (vazio e sempre o JSON null)
      SELECT r.key,
             CASE jsonb_typeof(r.v)
               WHEN 'string' THEN CASE WHEN btrim(r.v #>> '{}') = '' THEN 'null'::jsonb ELSE to_jsonb(btrim(r.v #>> '{}')) END
               WHEN 'number' THEN CASE WHEN (r.v #>> '{}')::numeric = 0 THEN 'null'::jsonb ELSE r.v END
               WHEN 'array' THEN CASE WHEN jsonb_array_length(r.v) = 0 THEN 'null'::jsonb ELSE r.v END
               WHEN 'object' THEN CASE WHEN r.v = '{}'::jsonb THEN 'null'::jsonb ELSE r.v END
               ELSE coalesce(r.v, 'null'::jsonb)
             END AS val
        FROM raw r
      UNION ALL
      SELECT t.key, coalesce(to_jsonb(t.val), 'null'::jsonb) FROM tabs t
    ) z;
$function$;

-- ======================================================================================================================================
-- 2) _obrig_posicoes(loja, ids): a posicao de cada card para a regua - { "<id>": <coluna | null> } - em lote
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_posicoes(_tenant uuid, _ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ligado boolean;
  v_der    jsonb := '{}'::jsonb;
BEGIN
  IF _tenant IS NULL OR _ids IS NULL OR cardinality(_ids) = 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  v_ligado := public._kanban_ligado(_tenant);
  -- chave ligada: UMA derivacao para o lote inteiro (a mesma conta do gate de status); desligada: o status gravado
  IF v_ligado THEN
    SELECT coalesce(jsonb_object_agg(d.modelo_id::text, jsonb_build_object('derivavel', coalesce(d.derivavel, false), 'alvo', d.alvo)), '{}'::jsonb)
      INTO v_der
      FROM public._kanban_derivar_lote(_tenant, _ids) d;
  END IF;
  RETURN coalesce((
    SELECT jsonb_object_agg(b.id::text,
             coalesce(to_jsonb(
               CASE
                 -- sem Ordem de Criacao enviada = sem etapa (o card que voltou ao Planejamento guarda o status antigo, mas nao esta no kanban)
                 WHEN NOT coalesce(b.ordem_criacao_enviada, false) THEN NULL
                 -- Reprovado no Desenvolvimento ou no Planejamento: sem posicao
                 WHEN public._kanban_norm(b.status_desenvolvimento) = 'reprovado' OR public._kanban_norm(b.status_planejamento) = 'reprovado' THEN NULL
                 WHEN NOT v_ligado THEN b.status_desenvolvimento::text
                 WHEN coalesce((v_der -> b.id::text ->> 'derivavel')::boolean, false) AND (v_der -> b.id::text ->> 'alvo') IS NOT NULL THEN v_der -> b.id::text ->> 'alvo'
                 ELSE b.status_desenvolvimento::text
               END), 'null'::jsonb))
      FROM public.modelos b
     WHERE b.tenant_id = _tenant AND b.id = ANY (_ids)
  ), '{}'::jsonb);
END
$function$;

-- ======================================================================================================================================
-- 3) _obrig_antes(ids): trava os cards e tira a foto de ANTES (so nas lojas com a regra ligada); '{}' = nada a conferir depois
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_antes(_modelo_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_crit text := nullif(current_setting('app.obrig_criacao', true), '');
  v_ids  uuid[];
  v_t    uuid;
  v_pos  jsonb := '{}'::jsonb;
  v_out  jsonb := '{}'::jsonb;
BEGIN
  IF _modelo_ids IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;
  -- ignora NULL, id que nao existe e o card que esta sendo CRIADO nesta transacao (porta de criacao); so entra loja com a regra ligada
  SELECT coalesce(array_agg(m.id ORDER BY m.id), '{}'::uuid[])
    INTO v_ids
    FROM public.modelos m
   WHERE m.id = ANY (_modelo_ids)
     AND (v_crit IS NULL OR m.id::text <> v_crit)
     AND m.tenant_id IN (SELECT t.tenant_id
                           FROM (SELECT DISTINCT m2.tenant_id FROM public.modelos m2 WHERE m2.id = ANY (_modelo_ids)) t
                          WHERE public._obrig_ativo(t.tenant_id));
  IF cardinality(v_ids) = 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  -- trava na ordem do id (nenhuma gravacao do sistema cai entre a foto de antes e a de depois)
  PERFORM 1 FROM public.modelos m WHERE m.id = ANY (v_ids) ORDER BY m.id FOR UPDATE;
  FOR v_t IN SELECT DISTINCT m.tenant_id FROM public.modelos m WHERE m.id = ANY (v_ids) ORDER BY 1 LOOP
    v_pos := v_pos || public._obrig_posicoes(v_t, ARRAY(SELECT m.id FROM public.modelos m WHERE m.id = ANY (v_ids) AND m.tenant_id = v_t));
  END LOOP;
  SELECT coalesce(jsonb_object_agg(m.id::text, jsonb_build_object(
           't', m.tenant_id,
           'c', coalesce(m.origem, 'interno') IN ('revenda', 'importado'),
           'pos', coalesce(v_pos -> m.id::text, 'null'::jsonb),
           'r', public._obrig_retrato(m.id))), '{}'::jsonb)
    INTO v_out
    FROM public.modelos m
   WHERE m.id = ANY (v_ids);
  RETURN v_out;
END
$function$;

-- ======================================================================================================================================
-- 4) _obrig_recusar(faltas, prefixo): a recusa P0001 com o texto da secao 7.6 (ate 40 cards; depois ';+<n>')
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_recusar(_faltas jsonb, _prefixo text DEFAULT 'obrigatorios_faltando'::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_txt text;
  v_n   integer;
BEGIN
  IF _prefixo IS NULL OR _prefixo <> ALL (ARRAY['obrigatorios_faltando', 'obrigatorios_faltando_envio', 'obrigatorios_faltando_mover']) THEN
    RAISE EXCEPTION 'obrigatorios_prefixo_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF _faltas IS NULL OR jsonb_typeof(_faltas) <> 'object' OR _faltas = '{}'::jsonb THEN
    RETURN;
  END IF;
  SELECT string_agg(s.item, ';' ORDER BY s.rn) FILTER (WHERE s.rn <= 40), count(*)
    INTO v_txt, v_n
    FROM (SELECT row_number() OVER (ORDER BY e.key) AS rn,
                 e.key || '=' || (SELECT string_agg(x.k, ',' ORDER BY x.o) FROM jsonb_array_elements_text(e.value) WITH ORDINALITY AS x(k, o)) AS item
            FROM jsonb_each(_faltas) e) s;
  IF v_n > 40 THEN
    v_txt := v_txt || ';+' || (v_n - 40)::text;
  END IF;
  RAISE EXCEPTION '%: %', _prefixo, v_txt USING ERRCODE = 'P0001';
END
$function$;

-- ======================================================================================================================================
-- 5) _obrig_depois(antes, regra3): confere o estado de DEPOIS (condicoes + foto) contra a foto de antes; recusa a chamada inteira se faltar obrigatorio
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_depois(_antes jsonb, _regra3 boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ex     jsonb;
  v_t      uuid;
  v_ids    uuid[];
  v_id     uuid;
  v_cond   jsonb;
  v_ant    jsonb;
  v_agora  jsonb;
  v_mud    text[];
  v_unid   text[];
  v_faltam text[];
  v_faltas jsonb := '{}'::jsonb;
BEGIN
  IF _antes IS NULL OR jsonb_typeof(_antes) <> 'object' OR _antes = '{}'::jsonb THEN
    RETURN;
  END IF;
  -- o que cada card tinha de exigido (pela posicao e pelo tipo de ANTES); so quem tem algum exigido precisa de conferencia
  SELECT coalesce(jsonb_object_agg(a.key, to_jsonb(x.ex)), '{}'::jsonb)
    INTO v_ex
    FROM jsonb_each(_antes) a
   CROSS JOIN LATERAL (SELECT public._obrig_exigidos((a.value ->> 't')::uuid, coalesce((a.value ->> 'c')::boolean, false), a.value ->> 'pos') AS ex) x
   WHERE cardinality(x.ex) > 0;
  IF v_ex = '{}'::jsonb THEN
    RETURN;
  END IF;
  -- UMA avaliacao das condicoes por loja
  FOR v_t IN SELECT DISTINCT (a.value ->> 't')::uuid FROM jsonb_each(_antes) a WHERE v_ex ? a.key ORDER BY 1 LOOP
    v_ids := ARRAY(SELECT a.key::uuid FROM jsonb_each(_antes) a WHERE (a.value ->> 't')::uuid = v_t AND v_ex ? a.key ORDER BY a.key);
    v_cond := coalesce(public._avaliar_condicoes_kanban_core(v_t, v_ids), '{}'::jsonb);
    FOREACH v_id IN ARRAY v_ids LOOP
      -- card que ja nao existe (apagado na propria gravacao): nao ha o que julgar
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = v_id);
      v_ant := coalesce(_antes -> v_id::text -> 'r', '{}'::jsonb);
      v_agora := public._obrig_retrato(v_id);
      -- unidades que mudaram: a chave ausente vale como vazio
      v_mud := ARRAY(
        SELECT k.key
          FROM (SELECT jsonb_object_keys(v_ant) AS key UNION SELECT jsonb_object_keys(v_agora)) k
         WHERE coalesce(v_ant -> k.key, 'null'::jsonb) IS DISTINCT FROM coalesce(v_agora -> k.key, 'null'::jsonb)
         ORDER BY k.key);
      -- espelho do card para o produto comprado: o que o servidor copia sozinho para o produto nao e outra mudanca quando a coluna do card que o origina mudou na mesma chamada
      -- (a categoria leva o grupo, a categoria e as subcategorias que deixam de caber nela; cada subcategoria leva a propria). Mudar so o produto segue valendo como outra mudanca.
      v_unid := ARRAY(
        SELECT x.k
          FROM unnest(v_mud) AS x(k)
         WHERE NOT EXISTS (
                 SELECT 1
                   FROM (VALUES
                          ('pa:grupo_id', 'col:categoria_principal_id'), ('pi:grupo_id', 'col:categoria_principal_id'),
                          ('pa:categoria_id', 'col:categoria_principal_id'), ('pi:categoria_id', 'col:categoria_principal_id'),
                          ('pa:subcategoria1_id', 'col:categoria_principal_id'), ('pa:subcategoria1_id', 'col:subcategoria1_id'),
                          ('pi:subcategoria1_id', 'col:categoria_principal_id'), ('pi:subcategoria1_id', 'col:subcategoria1_id'),
                          ('pa:subcategoria2_id', 'col:categoria_principal_id'), ('pa:subcategoria2_id', 'col:subcategoria2_id'),
                          ('pi:subcategoria2_id', 'col:categoria_principal_id'), ('pi:subcategoria2_id', 'col:subcategoria2_id')
                        ) AS e(produto, card)
                  WHERE e.produto = x.k AND e.card = ANY (v_mud))
         ORDER BY x.k);
      -- card fora da resposta do avaliador = condicoes todas falsas (nunca passa sem conferir)
      v_faltam := public._obrig_veredito(ARRAY(SELECT jsonb_array_elements_text(v_ex -> v_id::text)), coalesce(v_cond -> v_id::text, '{}'::jsonb), v_unid, coalesce(_regra3, false));
      IF cardinality(v_faltam) > 0 THEN
        v_faltas := v_faltas || jsonb_build_object(v_id::text, to_jsonb(v_faltam));
      END IF;
    END LOOP;
  END LOOP;
  IF v_faltas <> '{}'::jsonb THEN
    PERFORM public._obrig_recusar(v_faltas);
  END IF;
END
$function$;

-- ======================================================================================================================================
-- 6) salvar_card_planejamento: so 3 linhas novas (a declaracao, o antes e o depois); o resto e o texto vivo, intacto
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Colunas de modelos que o Salvar do Sheet grava (Draft de modelo-shared.ts + tecidos_planejados). Lista FECHADA.
  c_header_ok constant text[] := ARRAY[
    'nome','ref','estilista_id','linha_id','colecao','colecao_id','subcolecao','semana','mes_id','ano_id',
    'categoria_principal_id','subcategoria1_id','subcategoria2_id','origem','preco_venda','preco_atacado',
    'markup_editado','data_lancamento','data_lancamento_real','tecidos_planejados','status_planejamento','croqui_url','desenho_tecnico_url',
    'fotos_modelo','fotos_referencia','observacoes_gerais','observacoes_mao_obra','versao','modelo_base_id','custo_simulado',
    'data_desenho_tecnico','data_aprovacao','observacoes_tecnicas','motivo_cancelamento','ficha_medida_url',
    'descricao_produto','proporcoes','custos_adicionais','tamanho_tipo','titulo_pagina','peso_kg','comprimento_cm',
    'largura_cm','altura_cm','ncm','preco_anterior',
    'keywords', -- keywords por produto (NULL = herda o padrao da loja)
    'lacrado', 'molde' -- status lacrado molde: Lacrado (boolean NOT NULL) e Molde (texto livre; vazio = NULL)
  ];
  v_tenant uuid;
  v_rev integer;
  v_ruins text;
  v_sets text;
  v_bom_inicial boolean;
  v_proporcoes jsonb;
  v_marcadas jsonb := '{}'::jsonb;
  v_obrig jsonb;
BEGIN
  -- 1. login, modulo e portoes de pagina (todos ANTES de qualquer escrita; sem oraculo: id inexistente e sem permissao
  --    dao o mesmo 42501 de pagina porque o portao vem antes da busca).
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');

  -- Posse do card (sem oraculo): o id de outra loja / inexistente e recusado AQUI, antes de qualquer leitura condicional do BOM
  -- (a RPC e DEFINER: sem este check o v_bom_inicial leria o BOM de qualquer loja e a pagina exigida variaria com ele).
  -- Sem trava aqui; o FOR UPDATE (uma vez so) vem no passo 2, depois das advisory.
  SELECT m.tenant_id INTO v_tenant
    FROM public.modelos m
   WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- JSON null (e nao so SQL NULL) tambem significa "bloco ausente".
  _header := NULLIF(_header, 'null'::jsonb);
  _bom := NULLIF(_bom, 'null'::jsonb);
  _etiquetas := NULLIF(_etiquetas, 'null'::jsonb);
  _cad := NULLIF(_cad, 'null'::jsonb);
  _mo := NULLIF(_mo, 'null'::jsonb);
  _grade_revenda := NULLIF(_grade_revenda, 'null'::jsonb);
  _revisao := NULLIF(_revisao, 'null'::jsonb);
  _flags := NULLIF(_flags, 'null'::jsonb);
  _colaboradores := NULLIF(_colaboradores, 'null'::jsonb);

  IF _header IS NOT NULL AND jsonb_typeof(_header) <> 'object' THEN
    RAISE EXCEPTION 'header_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _flags IS NOT NULL AND jsonb_typeof(_flags) <> 'object' THEN
    RAISE EXCEPTION 'flags_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;

  -- [F5] "BOM inicial" (card novo/sem ficha) = modelo SEM tecidos E SEM aviamentos. MESMO criterio de antes (o `_bom`
  -- ja usava este), agora computado tambem quando so `_etiquetas` vem, para os DOIS blocos usarem a mesma regra.
  -- ⚠️ NAO conta insumos de proposito: um card interno recem-criado nasce com os "insumos padrao" da loja (R2) mas sem
  -- tecido — contar insumos classificaria esse card normal como "nao-inicial" e exigiria Desenvolvimento para quem tem
  -- so Planejamento montar o 1o BOM/insumo (regressao). Sem tecido/aviamento = ainda em planejamento = inicial.
  IF _bom IS NOT NULL OR _etiquetas IS NOT NULL THEN
    v_bom_inicial := NOT (EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
                          OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id));
  END IF;

  -- Portoes por bloco = os dos wrappers que a tela chamava antes.
  IF _bom IS NOT NULL THEN
    IF jsonb_typeof(_bom) <> 'object'
       OR jsonb_typeof(_bom->'tecidos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_bom->'aviamentos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_bom->'grades') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'bom_invalido: esperado tecidos, aviamentos e grades (listas)' USING ERRCODE = 'P0001';
    END IF;
    IF v_bom_inicial THEN
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
    ELSE
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
    END IF;
  END IF;
  IF _etiquetas IS NOT NULL THEN
    IF jsonb_typeof(_etiquetas) <> 'array' THEN
      RAISE EXCEPTION 'etiquetas_invalidas: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    -- [F5] insumos do card novo/vazio (Duplicar) aceitam Planejamento; card ja com ficha segue exigindo Desenvolvimento.
    IF v_bom_inicial THEN
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
    ELSE
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
    END IF;
  END IF;
  IF _cad IS NOT NULL THEN
    IF jsonb_typeof(_cad) <> 'object'
       OR jsonb_typeof(_cad->'tecidos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'grades') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'aviamentos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'etiquetas') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'cad_invalido: esperado tecidos, grades, aviamentos e etiquetas (listas)' USING ERRCODE = 'P0001';
    END IF;
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  END IF;
  IF _mo IS NOT NULL THEN
    IF jsonb_typeof(_mo) <> 'array' THEN
      RAISE EXCEPTION 'mo_invalida: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    IF NOT (public.user_can_edit('criacao_planejamento') AND public._pode_ver_custos()) THEN
      RAISE EXCEPTION 'mao_obra_sem_permissao: editar criacao_planejamento e ver custos' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF _grade_revenda IS NOT NULL THEN
    IF jsonb_typeof(_grade_revenda) <> 'array' THEN
      RAISE EXCEPTION 'grade_invalida: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public.tenant_module_enabled('produto_acabado') THEN
      RAISE EXCEPTION 'Módulo Produto Acabado (Revenda) não habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF _revisao IS NOT NULL AND jsonb_typeof(_revisao) <> 'object' THEN
    RAISE EXCEPTION 'revisao_invalida: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _colaboradores IS NOT NULL AND jsonb_typeof(_colaboradores) <> 'array' THEN
    RAISE EXCEPTION 'colaboradores_invalidos: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;

  -- Cabecalho: so colunas da lista fechada.
  IF _header IS NOT NULL THEN
    SELECT string_agg(k, ',' ORDER BY k) INTO v_ruins
      FROM jsonb_object_keys(_header) AS k
     WHERE k <> ALL (c_header_ok);
    IF v_ruins IS NOT NULL THEN
      RAISE EXCEPTION 'header_campo_invalido: %', v_ruins USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- status lacrado molde: Lacrado so aceita booleano JSON (a coluna e NOT NULL: null, texto ou numero = recusa, e nada grava porque a
  -- recusa vem antes de qualquer escrita); Molde e aparado nas pontas ([[:space:]]; vazio = NULL, que e o JSON null para o UPDATE
  -- abaixo). So age quando a chave veio no cabecalho: header sem elas nao mexe nos valores ja gravados.
  IF _header IS NOT NULL AND _header ? 'lacrado' AND jsonb_typeof(_header -> 'lacrado') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'lacrado_invalido: esperado true ou false' USING ERRCODE = 'P0001';
  END IF;
  IF _header IS NOT NULL AND _header ? 'molde' THEN
    _header := jsonb_set(_header, '{molde}',
      coalesce(to_jsonb(nullif(btrim(regexp_replace(coalesce(_header ->> 'molde', ''), '^[[:space:]]+|[[:space:]]+$', '', 'g')), '')), 'null'::jsonb));
  END IF;

  -- 2. travas na ORDEM UNICA (card -> CAD -> linha de modelos) e trava otimista. A posse do card ja foi conferida no passo 1
  --    (antes de qualquer leitura de BOM), entao nao se toma trava de id alheio.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;

  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: card' USING ERRCODE = 'P0409';
  END IF;

  -- [campos obrigatorios] foto do card ANTES de qualquer escrita ('{}' = loja sem a regra ligada: nada mais custa)
  v_obrig := public._obrig_antes(ARRAY[_modelo_id]);

  -- [fechamento Task 3] custos_adicionais (jsonb no header) faz parte da composicao do custo: trava com custo fechado.
  IF _header IS NOT NULL AND (_header ? 'custos_adicionais') THEN
    PERFORM public._custo_fechado_barra(_modelo_id, true);
  END IF;

  -- 3. cabecalho (so as chaves presentes; o merge/omissao por permissao e decidido pela tela, como antes).
  IF _header IS NOT NULL AND _header <> '{}'::jsonb THEN
    SELECT string_agg(format('%1$I = r.%1$I', k), ', ') INTO v_sets FROM jsonb_object_keys(_header) AS k;
    EXECUTE format(
      'UPDATE public.modelos m SET %s FROM jsonb_populate_record(NULL::public.modelos, $1) r WHERE m.id = $2', v_sets)
      USING _header, _modelo_id;
  END IF;

  -- 4. BOM (rev ja conferido acima: _rev_base => NULL no _core)
  IF _bom IS NOT NULL THEN
    PERFORM public._salvar_modelo_bom_core(_modelo_id, _bom->'tecidos', _bom->'aviamentos', _bom->'grades', NULL);
  END IF;

  -- 5. insumos/etiquetas (diff do estado completo)
  IF _etiquetas IS NOT NULL THEN
    PERFORM public._salvar_etiquetas_modelo_core(_modelo_id, _etiquetas);
  END IF;

  -- 6. CAD (proporcoes ausentes = mantem as do card, nunca zera)
  IF _cad IS NOT NULL THEN
    IF jsonb_typeof(_cad->'proporcoes') = 'object' THEN
      v_proporcoes := _cad->'proporcoes';
    ELSE
      SELECT COALESCE(m.proporcoes, '{}'::jsonb) INTO v_proporcoes FROM public.modelos m WHERE m.id = _modelo_id;
    END IF;
    PERFORM public._salvar_cad_completo_core(
      _modelo_id, _cad->'tecidos', _cad->'grades', _cad->'aviamentos', _cad->'etiquetas', v_proporcoes,
      _cad->>'observacoes_molde', NULLIF(_cad->>'data_previsao_corte', '')::date);
  END IF;

  -- 7. mao de obra por servico (estado completo)
  IF _mo IS NOT NULL THEN
    PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _mo);
  END IF;

  -- 7b. equipe do card (colaborador + tipo + data; estado completo). Ausente/null = mantem; lista vazia = esvazia a equipe.
  IF _colaboradores IS NOT NULL THEN
    PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _colaboradores);
  END IF;

  -- 8. grade da revenda
  IF _grade_revenda IS NOT NULL THEN
    PERFORM public._salvar_grade_revenda_core(_modelo_id, _grade_revenda, NULL);
  END IF;

  -- 9. #Erro nas etapas seguintes (so o que o BOM gravado mudou)
  IF _revisao IS NOT NULL THEN
    v_marcadas := public.marcar_revisao_por_mudanca(
      _modelo_id,
      COALESCE((_revisao->>'grade')::boolean, false),
      COALESCE((_revisao->>'consumo')::boolean, false),
      COALESCE((_revisao->>'aviamentos')::boolean, false));
  END IF;

  -- 10. rev atual (o processador adiado do custo pode somar 1 no COMMIT: a tela releia se precisar do rev final)
  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id;
  -- [campos obrigatorios] confere o estado de DEPOIS contra a foto de antes; a recusa desfaz a chamada inteira
  PERFORM public._obrig_depois(v_obrig);

  RETURN jsonb_build_object('modelo_id', _modelo_id, 'rev', v_rev, 'revisao_marcada', COALESCE(v_marcadas, '{}'::jsonb));
END
$function$;

REVOKE EXECUTE ON FUNCTION public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) TO authenticated, service_role;

-- ======================================================================================================================================
-- ACL: nenhuma das 5 e chamada pelo navegador (invariante 9)
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._obrig_retrato(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_posicoes(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_antes(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_recusar(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_depois(jsonb, boolean) FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'c62fcd83a40dbb270cb23e7d50ce875e'),
      ('public._obrig_retrato(uuid)', '04e4040e0b58573637ecffec7a72133c'),
      ('public._obrig_posicoes(uuid,uuid[])', 'cb801b066749bcd86402ca7dff0be450'),
      ('public._obrig_antes(uuid[])', 'c26e4ef12d8d56088a11ee5490c6f2a8'),
      ('public._obrig_recusar(jsonb,text)', '97781ad0ac264c38ff423d5037ff826e'),
      ('public._obrig_depois(jsonb,boolean)', 'c9a772b14cc1e7cebc816eefc276cfe7')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'obrig995_pos: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig995_pos: % nao ficou no texto esperado (md5 %)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- atributos: volatilidade, DEFINER e search_path fixo
  IF EXISTS (SELECT 1 FROM (VALUES ('_obrig_retrato', 's', true), ('_obrig_posicoes', 's', true), ('_obrig_antes', 'v', true), ('_obrig_recusar', 'v', false), ('_obrig_depois', 'v', true)) AS a(nome, vol, definer)
              WHERE NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = a.nome
                                   AND p.provolatile = a.vol::"char" AND p.prosecdef = a.definer AND p.proconfig = ARRAY['search_path=public'])) THEN
    RAISE EXCEPTION 'obrig995_pos: volatilidade, SECURITY DEFINER ou search_path de uma das 5 nao ficou como esperado' USING ERRCODE = 'P0001';
  END IF;
  -- ACL: nenhuma das 5 com EXECUTE para PUBLIC, anon ou authenticated
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_retrato', '_obrig_posicoes', '_obrig_antes', '_obrig_recusar', '_obrig_depois'])
                AND x.privilege_type = 'EXECUTE' AND (x.grantee = 0 OR x.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))) THEN
    RAISE EXCEPTION 'obrig995_pos: alguma das 5 ficou com EXECUTE para PUBLIC, anon ou authenticated' USING ERRCODE = 'P0001';
  END IF;
  -- o card salvo continua com a mesma ACL do texto antigo (quem o chama e o navegador autenticado)
  IF NOT has_function_privilege('authenticated', 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'EXECUTE') OR has_function_privilege('anon', 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig995_pos: a ACL de salvar_card_planejamento mudou' USING ERRCODE = 'P0001';
  END IF;
  -- as 3 linhas novas entraram uma vez so
  IF (SELECT length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_antes(ARRAY[_modelo_id])', '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)')) <> length('public._obrig_antes(ARRAY[_modelo_id])')
     OR (SELECT length(p.prosrc) - length(replace(p.prosrc, 'PERFORM public._obrig_depois(v_obrig)', '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)')) <> length('PERFORM public._obrig_depois(v_obrig)') THEN
    RAISE EXCEPTION 'obrig995_pos: as linhas do antes e do depois nao entraram exatamente uma vez' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
