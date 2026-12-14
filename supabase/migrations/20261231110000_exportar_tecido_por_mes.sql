-- Exportar dados > Tecido POR MES + chave `tipo` + oc_pedido_m oculto (lote do 61o, T2 - BANCO).
-- Desenho: docs/superpowers/specs/2026-12-10-exportar-tecido-por-mes-design.md (secao "Banco").
-- GERADO por .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_tecido_mes.py (troca de texto EXATA sobre o vivo; nunca editar a mao).
--
-- O QUE MUDA (so CREATE OR REPLACE de public._exportar_tecidos_core; mesma assinatura, mesmo wrapper exportar_tecidos md5 d7f4b182 INTOCADO; nenhum dado,
-- tabela, gatilho, policy ou coluna):
--   1) CHAVE NOVA `tipo` no v_catalogo, logo depois de `subcategoria_tecido` (29 chaves): Tecido | Forro | Entretela = o papel MAIS USADO do artigo em
--      modelo_tecidos (numero de linhas, so modelos da loja; desempate tecido > forro > entretela); sem uso em nenhuma ficha = 'Sem uso nas fichas'. Vale nos 2 niveis.
--   2) `oc_pedido_m` continua ACEITO pelo servidor (preferencias salvas e testes antigos nao quebram); o front e que o esconde (CampoExport.oculto).
--   3) MODO POR MES, gatilho: v_mes := nivel 2 + as colunas `mes` e `ano` + (`oc_recebido_m` e/ou `oc_a_receber_m`). So nele:
--      - ORDEM Tipo (Tecido, Forro, Entretela, Sem uso) -> Categoria -> Subcategoria (texto agregado, sem valor por ultimo) -> nome -> id; o recorte `_limite`
--        ja sai dessa ordem (o Tipo existe ANTES do LIMIT); fora do modo a ordem segue `ORDER BY a.nome, a.id`;
--      - chaves de meta em TODA linha: `_linha` ('artigo' | 'variante' | 'mes') e `_tipo` (rotulo do Tipo; o front agrupa e subtotaliza por ele);
--      - linhas de mes logo depois de cada variante: `mes` = nome em portugues, `ano` = texto, `oc_a_receber_m` = PEDIDA no mes da data_pedido da OC (kg->m do
--        artigo do item; itens nao cancelados; fora o rolo derivado), `oc_recebido_m` = recebido do item no mes da data_entrega das OCs recebidas
--        (COALESCE(recebida, 0 se reposicao de troca, pedida); kg->m); nome e as demais colunas = null; meses CONTINUOS do primeiro ao ultimo mes datado (0 e 0
--        nos meses sem movimento); `Sem data` (mes e ano) so se existir item sem data. Variante sem OC = nenhuma linha de mes; artigo sem variante = so a linha-pai.
--        Arredondamento ACUMULADO (cada mes = round(acumulado,2) - round(acumulado anterior,2)): a soma dos meses mostrados = round(soma exata,2).
--      - LINHA `Ajuste de rolo` (D4 do plano; mes = 'Ajuste de rolo', ano = '', Recebido = diferenca, A receber 0, _linha = 'mes') depois dos meses da variante,
--        SO quando o Recebido da variante difere da soma dos meses: o Recebido da variante e liquido da separacao de rolo e inclui o item do rolo, os meses
--        contam so a origem (bruta); as duas contas so fecham quando, em todo rolo derivado, a quantidade do item do rolo = a baixa de separacao. Medido nas 6
--        lojas da copia (14/dez): 2 variantes divergem (Ave Rara: rolo de 365,64 kg com 2486,352 m separados, +73,13 m; Loja Teste: +0,02 m); as demais fecham
--        EXATO. A diferenca nunca e escondida: aparece nessa linha, e a soma das linhas de mes (com ela) = o Recebido da variante.
--      FORA do gatilho o resultado e IDENTICO ao do core de antes (teste, 6 lojas reais).
--   4) O CTE rolo_der (OC de rolo derivada de separacao) deixa de morar dentro do v_mov: vira o array v_rolo_der, materializado UMA vez e compartilhado pelo
--      v_mov e pelas linhas de mes. Equivalente (NOT EXISTS no CTE = NOT (id = ANY (array))).
--   5) Defesas (revisao de seguranca): (a) data de pedido/entrega FORA de 1900-01-01..2100-12-31 conta como SEM DATA nas linhas de mes (o eixo de meses de uma
--      variante fica limitado a ~2.400; a soma continua batendo); (b) o join do artigo do item (kg -> m) so aceita artigo da PROPRIA loja (a.tenant_id = _tenant) nas
--      linhas de mes e no CTE oc do v_mov (pedido, cancelado) - em dado normal nao muda nada (a copia local tem 0 item com artigo de outra loja).
--   Invariante: SOMA do Recebido das linhas de mes de uma variante = Recebido da linha da variante (so vale se, em todo rolo derivado, a quantidade do item do
--   rolo = a baixa de separacao; o teste varre as 6 lojas reais, e se alguma divergir a linha `Ajuste de rolo` entra - D4 do plano).
--   Quem chama hoje: o wrapper exportar_tecidos (e, no front, drivers/tecido.tsx). Nenhum outro leitor de _exportar_tecidos_core.
--
-- DEPLOY: banco ANTES do site. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: SO catalogo (1 CREATE OR REPLACE FUNCTION). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 ou 40P01 =
-- nada mudou, rodar de novo. Qualquer hora. Idempotente: a guarda aceita o core no ANTES ou no DEPOIS; qualquer outro texto = P0001 tecmes_dep e nada muda.
-- SITE VELHO x BANCO NOVO NAO E INVISIVEL: o site velho do 60o JA oferece Mes + Ano + Recebido + nivel 2, e com o banco novo passa a receber as linhas de mes e
-- as chaves `_linha`/`_tipo` (sem totais nem pintura, e sem o Tipo ordenando) ate o site novo entrar - publicar o site logo depois do banco.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._exportar_tecidos_core(uuid,text,text[],text[],integer)
--     ANTES  a9b86fc21fef64bd9058b4c9c91c4a17   (= o texto da migration 20261226110000_export_tecido_colunas; igual na copia local e em producao pos-60o)
--     DEPOIS 2790ed75c124bfb21dfebb59c9fee2d1
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231111000_exportar_tecido_por_pedido_down.sql (se a 111000 foi aplicada) -> supabase/rollback/20261231110000_exportar_tecido_por_mes_down.sql
-- (devolve o texto a9b86fc2; a coluna `tipo` e as linhas de mes somem do servidor). O 110000_down deve vir ANTES de supabase/rollback/20261226110000_export_tecido_colunas_down.sql
-- (este RECUSA enquanto a 110000 estiver viva: guarda a9b86fc2/c924f282) e ANTES de supabase/rollback/20261212100000_exportar_por_tipo_down.sql, que DROPa o core SEM
-- guarda - so a ordem LIFO protege. Nenhum dado gravado volta ou se perde (so catalogo).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

-- ======================================================================================================================================
-- 0) GUARDA: o core no texto de ANTES ou de DEPOIS; o core de estoque com as colunas de CQ (dependencia da 20261226110000)
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')));
  IF v IS NULL OR v NOT IN ('a9b86fc21fef64bd9058b4c9c91c4a17', '2790ed75c124bfb21dfebb59c9fee2d1') THEN
    RAISE EXCEPTION 'tecmes_dep: public._exportar_tecidos_core(uuid,text,text[],text[],integer) com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._estoque_tecido_core(uuid)') IS NULL
     OR pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) NOT LIKE '%recebido_cq_ok_m%'
     OR pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) NOT LIKE '%recebido_cq_pendente_m%'
     OR pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) NOT LIKE '%recebido_cq_alerta_m%' THEN
    RAISE EXCEPTION 'tecmes_dep: _estoque_tecido_core sem as colunas recebido_cq_*_m - aplicar 20261224200000_cq_tecido_estoque_buckets antes'
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) O CORE (texto DEPOIS; assinatura, DEFINER, volatilidade, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'unidade', 'composicao', 'rendimento', 'ncm', 'preco', 'preco_por_metro',
    'largura', 'fornecedor', 'mes', 'ano', 'categorias', 'subcategoria_tecido', 'tipo', 'cor_base', 'cor_apelido', 'codigo_variante',
    'oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m',
    'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_cat text := nullif(btrim(coalesce(_categoria, '')), '');
  v_filtro uuid;
  v_n1 boolean;
  v_n2 boolean;
  v_total integer;
  v_ids uuid[];
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_cod boolean;
  v_tem_cats boolean;
  v_tem_subs boolean;
  r record;
  s record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_fil jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
  -- [export-tecido-colunas 09/dez] colunas de OC / estoque / CQ / compras (12 chaves): so viram calculo quando alguma e pedida
  v_mov_chaves constant text[] := ARRAY['oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m', 'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega'];
  v_tem_est boolean;
  v_tem_oc boolean;
  v_tem_mov boolean;
  v_mov jsonb := '{}'::jsonb;
  -- [exportar tecido por mes, 14/dez] chave `tipo` (v_tem_tipo) e MODO POR MES (v_mes): ver o gatilho antes do recorte
  v_tem_tipo boolean;
  v_mes boolean;
  v_tipos jsonb := '{}'::jsonb;
  v_meses jsonb := '{}'::jsonb;
  v_meses_pt constant text[] := ARRAY['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  m jsonb;
  v_lm jsonb;
  v_la jsonb;
  v_nulos jsonb;
  v_soma_rec numeric;
  v_aj numeric;
  v_rolo_der uuid[] := '{}'::uuid[];
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;

  -- campos: so chaves do catalogo, sem repetir, na ORDEM pedida
  IF _campos IS NULL OR cardinality(_campos) = 0 THEN
    RAISE EXCEPTION 'exportar_campos_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_campos) AS u(x) WHERE x IS NULL OR NOT (x = ANY (v_catalogo)) LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_campo_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_campos := ARRAY(SELECT d.x FROM (SELECT DISTINCT ON (u.x) u.x, u.n FROM unnest(_campos) WITH ORDINALITY AS u(x, n)
                                      ORDER BY u.x, u.n) d ORDER BY d.n);

  -- niveis: '1' | '2' (tecido nao tem nivel 3)
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);

  IF _limite IS NOT NULL AND _limite < 1 THEN
    RAISE EXCEPTION 'exportar_limite_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- filtro de categoria (N:N): id em texto; vazio/NULL = todas; nao-uuid ou de outra loja = exportar_filtro_invalido
  IF v_cat IS NOT NULL THEN
    IF v_cat !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
    v_filtro := v_cat::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.categorias_tecido ct WHERE ct.id = v_filtro AND ct.tenant_id = _tenant) THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- RECORTE: artigos da loja; com filtro, EXISTS no par (NAO join => 1 linha por tecido, mesmo com a categoria em 2+ pares)
  SELECT count(*) INTO v_total
    FROM public.artigos a
   WHERE a.tenant_id = _tenant
     AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                       WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro));

  -- [exportar tecido por mes, 14/dez] GATILHO do modo "por mes": nivel 2 + as colunas mes e ano + recebido e/ou a receber. So nesse modo mudam a ORDEM
  -- das linhas, a meta (_linha, _tipo) e as linhas de mes; fora dele o resultado e IDENTICO ao do core de antes. O gatilho fica aqui (antes do recorte)
  -- porque o Tipo precisa existir ANTES do LIMIT: o _limite pega os primeiros N dessa ordem.
  v_tem_tipo := 'tipo' = ANY (v_campos);
  v_mes := v_n2 AND v_campos @> ARRAY['mes', 'ano']::text[] AND (v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m']::text[]);

  IF v_mes THEN
    -- ordem: Tipo (papel mais usado do artigo em modelo_tecidos da loja; desempate tecido > forro > entretela; sem uso = 4o) -> Categoria -> Subcategoria
    -- (texto agregado ja exportado; sem valor por ultimo) -> nome -> id. A mesma regra do rotulo v_tipos (abaixo): um teste prova que concordam.
    v_ids := ARRAY(
      SELECT a.id
        FROM public.artigos a
       WHERE a.tenant_id = _tenant
         AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                           WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
       ORDER BY COALESCE((SELECT CASE mt.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
                            FROM public.modelo_tecidos mt
                            JOIN public.modelos mo ON mo.id = mt.modelo_id AND mo.tenant_id = _tenant
                           WHERE mt.artigo_id = a.id
                           GROUP BY mt.tipo
                           ORDER BY count(*) DESC, CASE mt.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
                           LIMIT 1), 4),
                (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                   FROM public.artigo_categorias_tecido act
                   JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
                  WHERE act.artigo_id = a.id) NULLS LAST,
                (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                   FROM public.artigo_categorias_tecido act
                   JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
                  WHERE act.artigo_id = a.id) NULLS LAST,
                a.nome, a.id
       LIMIT _limite);
  ELSE
    v_ids := ARRAY(
      SELECT a.id
        FROM public.artigos a
       WHERE a.tenant_id = _tenant
         AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                           WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
       ORDER BY a.nome, a.id
       LIMIT _limite);
  END IF;

  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_cod := 'codigo_variante' = ANY (v_campos);
  v_tem_cats := 'categorias' = ANY (v_campos);
  v_tem_subs := 'subcategoria_tecido' = ANY (v_campos);

  -- [exportar tecido por mes] Tipo de cada artigo do recorte, so para EXIBIR (coluna `tipo`) e para a meta _tipo: o papel MAIS USADO em modelo_tecidos
  -- (numero de linhas, so modelos da loja), desempate tecido > forro > entretela; artigo ausente do mapa = 'Sem uso nas fichas' (no uso, abaixo).
  IF v_tem_tipo OR v_mes THEN
    SELECT coalesce(jsonb_object_agg(x.aid::text, x.rotulo), '{}'::jsonb) INTO v_tipos
      FROM (
        SELECT DISTINCT ON (g.aid) g.aid, CASE g.tipo WHEN 'tecido' THEN 'Tecido' WHEN 'forro' THEN 'Forro' ELSE 'Entretela' END AS rotulo
          FROM (SELECT mt.artigo_id AS aid, mt.tipo, count(*) AS n
                  FROM public.modelo_tecidos mt
                  JOIN public.modelos mo ON mo.id = mt.modelo_id AND mo.tenant_id = _tenant
                 WHERE mt.artigo_id = ANY (v_ids)
                 GROUP BY mt.artigo_id, mt.tipo) g
         ORDER BY g.aid, g.n DESC, CASE g.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
      ) x;
  END IF;

  -- [export-tecido-colunas 09/dez] OC / estoque / CQ / compras: UMA pre-carga, so do que foi pedido. O mapa e por uuid (variante OU artigo: coalesce(vid, aid);
  -- ids de tabelas diferentes nunca colidem). Recebido / a receber / estoque / CQ vem do _estoque_tecido_core (fonte unica da tela de Estoque, inv. #4):
  -- oc_recebido_m = recebido_m (LIQUIDO da separacao de rolo), oc_a_receber_m = prev_receb_m; 1 chamada para a loja toda, NUNCA por artigo.
  -- Pedido / cancelado / no de OCs / ultima entrega = sub-agregado de ocs_tecido_itens com a MESMA conversao kg->m do core (rendimento do artigo do item;
  -- kg sem rendimento = 0 m), sem a OC de rolo DERIVADA de separacao (tem origem OU o core a netra do item de origem, ver rolo_der; transferencia interna, nao compra);
  -- o rolo AVULSO (sem origem e sem baixa de separacao) conta como compra, coerente com o Recebido. O total do ARTIGO sai do proprio GROUPING SETS
  -- (oc_qtd e distinct e a ultima entrega e max: nao se derivam da soma das variantes).
  v_tem_est := v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m']::text[];
  v_tem_oc := v_campos && ARRAY['oc_pedido_m', 'oc_cancelado_m', 'oc_qtd', 'oc_ultima_entrega']::text[];
  v_tem_mov := v_tem_est OR v_tem_oc;
  -- [exportar tecido por mes] OC de rolo DERIVADA de separacao = (a) a que tem rolo_origem_item_id - inclusive a que o "Cancelar rolo" deixou SEM baixa (o item
  -- vira cancelado e a baixa e apagada, mas a origem fica; o item cancelado do rolo NAO e compra cancelada) - OU (b) a que o _estoque_tecido_core netra (baixa
  -- 'separacao_rolo' ligada ao rolo (rolo_id) cujo item de ORIGEM o core conta: nao cancelado, com variante, de OC recebida da loja). Rolo AVULSO (sem origem e
  -- sem baixa) NAO entra aqui: conta como compra. Materializada UMA vez (era o CTE rolo_der dentro do v_mov): o v_mov (pedido/cancelado/qtd/ultima) e as linhas
  -- de mes usam o MESMO conjunto. So se calcula quando alguem usa (v_tem_oc ou v_mes).
  IF v_tem_oc OR v_mes THEN
    v_rolo_der := ARRAY(
      SELECT ro0.id
        FROM public.ocs_tecido ro0
       WHERE ro0.tenant_id = _tenant AND ro0.is_rolo AND ro0.rolo_origem_item_id IS NOT NULL
      UNION
      SELECT b.rolo_id AS id
        FROM public.estoque_tecido_baixas b
        JOIN public.ocs_tecido_itens oi ON oi.id = b.oc_tecido_item_id AND oi.variante_tecido_id IS NOT NULL AND NOT coalesce(oi.cancelado, false)
        JOIN public.ocs_tecido oo ON oo.id = oi.oc_tecido_id AND oo.tenant_id = _tenant AND oo.status = 'recebido'
        JOIN public.ocs_tecido ro ON ro.id = b.rolo_id AND ro.tenant_id = _tenant AND ro.is_rolo
       WHERE b.origem = 'separacao_rolo');
  END IF;
  IF v_tem_mov THEN
    SELECT coalesce(jsonb_object_agg(x.k::text, x.j), '{}'::jsonb) INTO v_mov
      FROM (
        WITH est AS (
          SELECT coalesce(e.variante_tecido_id, e.artigo_id) AS k,
                 sum(e.recebido_m) AS recebido, sum(e.prev_receb_m) AS a_receber, sum(e.fisico) AS fisico, sum(e.previsto) AS previsto,
                 sum(e.reservado) AS reservado, sum(e.recebido_cq_ok_m) AS cq_ok, sum(e.recebido_cq_pendente_m) AS cq_pendente,
                 sum(e.recebido_cq_alerta_m) AS cq_alerta
            FROM public._estoque_tecido_core(_tenant) e
           WHERE v_tem_est AND e.artigo_id = ANY (v_ids)
           GROUP BY GROUPING SETS ((e.artigo_id, e.variante_tecido_id), (e.artigo_id))
        ),
        oc AS (
          SELECT coalesce(it.variante_tecido_id, vt.artigo_id) AS k,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS pedido,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE coalesce(it.cancelado, false)) AS cancelado,
                 count(DISTINCT o.id) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS qtd,
                 max(o.data_entrega) FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)) AS ultima
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE v_tem_oc AND vt.artigo_id = ANY (v_ids) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY GROUPING SETS ((vt.artigo_id, it.variante_tecido_id), (vt.artigo_id))
        )
        SELECT coalesce(est.k, oc.k) AS k,
               jsonb_build_object(
                 'oc_pedido_m', trim_scale(round(coalesce(oc.pedido, 0), 2)),
                 'oc_recebido_m', trim_scale(round(coalesce(est.recebido, 0), 2)),
                 'oc_a_receber_m', trim_scale(round(coalesce(est.a_receber, 0), 2)),
                 'est_fisico_m', trim_scale(round(coalesce(est.fisico, 0), 2)),
                 'est_previsto_m', trim_scale(round(coalesce(est.previsto, 0), 2)),
                 'est_reservado_m', trim_scale(round(coalesce(est.reservado, 0), 2)),
                 'cq_ok_m', trim_scale(round(coalesce(est.cq_ok, 0), 2)),
                 'cq_pendente_m', trim_scale(round(coalesce(est.cq_pendente, 0), 2)),
                 'cq_alerta_m', trim_scale(round(coalesce(est.cq_alerta, 0), 2)),
                 'oc_qtd', coalesce(oc.qtd, 0),
                 'oc_cancelado_m', trim_scale(round(coalesce(oc.cancelado, 0), 2)),
                 'oc_ultima_entrega', to_char(oc.ultima, 'DD/MM/YYYY')) AS j
          FROM est FULL JOIN oc ON oc.k = est.k
      ) x;
  END IF;

  -- [exportar tecido por mes] MESES por variante (so no modo por mes): A receber = pedida (kg->m do artigo do ITEM; itens nao cancelados; fora o rolo derivado)
  -- no mes da data_pedido da OC (qualquer status: Pedido e A receber sao a mesma coisa nas linhas de mes); Recebido = recebido do item (COALESCE(recebida, 0 se
  -- reposicao de troca, senao a pedida); kg->m) das OCs 'recebido' no mes da data_entrega. Meses CONTINUOS do primeiro ao ultimo mes datado, com 0 e 0 nos
  -- meses sem movimento; 'Sem data' (mes e ano com esse texto) so se existir item sem data. Rolo derivado fora = chegada fisica (so a origem conta, bruta).
  -- DATA FORA DE 1900-01-01..2100-12-31 (dado antigo ou via API; a tela so aceita esse intervalo) = SEM DATA: cai na linha 'Sem data' (a soma dos meses continua
  -- batendo com a variante) e o eixo de meses de uma variante fica limitado (~2.400 meses), nunca milhares por causa de um ano digitado errado.
  -- ARREDONDAMENTO ACUMULADO: cada mes mostra round(acumulado, 2) - round(acumulado anterior, 2), entao a SOMA dos meses mostrados = round(soma exata, 2) e,
  -- sem divergencia de rolo, = o Recebido mostrado na linha da variante (arredondar mes a mes deixava ruido de 0,01 que nao e rolo).
  IF v_mes THEN
    v_nulos := (SELECT jsonb_object_agg(u.k, 'null'::jsonb) FROM unnest(v_campos) AS u(k));
    SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_meses
      FROM (
        WITH ped AS (
          SELECT it.variante_tecido_id AS vid,
                 CASE WHEN o.data_pedido BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', o.data_pedido::timestamp)::date END AS b,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) AS v
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY 1, 2
        ),
        rec AS (
          SELECT it.variante_tecido_id AS vid,
                 CASE WHEN o.data_entrega BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', o.data_entrega::timestamp)::date END AS b,
                 sum(CASE WHEN a.unidade_medida = 'kg'
                          THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS v
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant AND o.status = 'recebido'
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY 1, 2
        ),
        uniao AS (
          SELECT vid, b FROM ped
          UNION
          SELECT vid, b FROM rec
        ),
        eixo AS (
          SELECT u.vid, d::date AS b
            FROM (SELECT vid, min(b) AS b0, max(b) AS b1 FROM uniao WHERE b IS NOT NULL GROUP BY vid) u
           CROSS JOIN LATERAL generate_series(u.b0::timestamp, u.b1::timestamp, interval '1 month') AS d
        ),
        todos AS (
          SELECT vid, b FROM eixo
          UNION ALL
          SELECT vid, NULL::date FROM uniao WHERE b IS NULL
        ),
        lin AS (
          SELECT t.vid, t.b, coalesce(rc.v, 0) AS rv, coalesce(pd.v, 0) AS pv
            FROM todos t
            LEFT JOIN ped pd ON pd.vid = t.vid AND pd.b IS NOT DISTINCT FROM t.b
            LEFT JOIN rec rc ON rc.vid = t.vid AND rc.b IS NOT DISTINCT FROM t.b
        ),
        acum AS (
          SELECT l.vid, l.b, l.rv, l.pv,
                 sum(l.rv) OVER (PARTITION BY l.vid ORDER BY l.b NULLS LAST) AS crv,
                 sum(l.pv) OVER (PARTITION BY l.vid ORDER BY l.b NULLS LAST) AS cpv
            FROM lin l
        )
        SELECT k.vid,
               jsonb_agg(jsonb_build_object(
                 'mes', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE v_meses_pt[extract(month FROM k.b)::int] END,
                 'ano', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE to_char(k.b, 'YYYY') END,
                 'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                 'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.b NULLS LAST) AS arr
          FROM acum k
         GROUP BY k.vid
      ) z;
  END IF;

  FOR r IN
    SELECT a.id, a.nome::text AS nome, a.unidade_medida::text AS unidade, a.composicao, a.rendimento, a.ncm, a.preco,
           a.preco_por_metro, a.largura_estimada,
           nullif(concat_ws(' - ', nullif(btrim(e.nome_fantasia::text), ''), nullif(btrim(rp.nome::text), '')), '') AS fornecedor,
           me.mes::text AS mes, an.ano::text AS ano,
           CASE WHEN v_tem_cats THEN
             (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                FROM public.artigo_categorias_tecido act
                JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
               WHERE act.artigo_id = a.id) END AS categorias,
           CASE WHEN v_tem_subs THEN
             (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                FROM public.artigo_categorias_tecido act
                JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
               WHERE act.artigo_id = a.id) END AS subcategorias
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
      JOIN public.artigos a ON a.id = u.id AND a.tenant_id = _tenant
      LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = a.tenant_id
      LEFT JOIN public.representantes rp ON rp.id = a.representante_id AND rp.tenant_id = a.tenant_id
      LEFT JOIN public.meses me ON me.id = a.mes_id AND me.tenant_id = a.tenant_id
      LEFT JOIN public.anos an ON an.id = a.ano_id AND an.tenant_id = a.tenant_id
     ORDER BY u.n
  LOOP
    -- linha do PAI: os campos pedidos (cor_base/cor_apelido/codigo_variante so existem nas linhas de variante)
    v_pai := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      v_val := CASE c
        WHEN 'nome' THEN to_jsonb(nullif(btrim(coalesce(r.nome, '')), ''))
        WHEN 'unidade' THEN to_jsonb(nullif(btrim(coalesce(r.unidade, '')), ''))
        WHEN 'composicao' THEN to_jsonb(nullif(btrim(coalesce(r.composicao, '')), ''))
        WHEN 'rendimento' THEN to_jsonb(public._integracao_num(r.rendimento, NULL)::numeric)
        WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(r.ncm, '')), ''))
        WHEN 'preco' THEN to_jsonb(public._integracao_num(r.preco, 2)::numeric)
        WHEN 'preco_por_metro' THEN to_jsonb(public._integracao_num(r.preco_por_metro, 2)::numeric)
        WHEN 'largura' THEN to_jsonb(public._integracao_num(r.largura_estimada, NULL)::numeric)
        WHEN 'fornecedor' THEN to_jsonb(r.fornecedor)
        WHEN 'mes' THEN to_jsonb(nullif(btrim(coalesce(r.mes, '')), ''))
        WHEN 'ano' THEN to_jsonb(nullif(btrim(coalesce(r.ano, '')), ''))
        WHEN 'categorias' THEN to_jsonb(nullif(btrim(coalesce(r.categorias, '')), ''))
        WHEN 'subcategoria_tecido' THEN to_jsonb(nullif(btrim(coalesce(r.subcategorias, '')), ''))
        WHEN 'tipo' THEN to_jsonb(coalesce(v_tipos ->> r.id::text, 'Sem uso nas fichas'))
        ELSE (CASE WHEN c = ANY (v_mov_chaves) THEN
                 -- [export-tecido-colunas] total do ARTIGO (soma das variantes; oc_qtd distinct; ultima entrega max). Sem OC/estoque = 0 (ultima entrega = null)
                 coalesce(v_mov -> r.id::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END)
               END)  -- cor_base / cor_apelido / codigo_variante: so nas linhas de variante (NULL)
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;
    -- [exportar tecido por mes] meta do modo por mes: _linha (artigo | variante | mes) e _tipo (o front agrupa/subtotaliza por Tipo mesmo com a coluna desmarcada)
    IF v_mes THEN
      v_pai := v_pai || jsonb_build_object('_linha', 'artigo', '_tipo', coalesce(v_tipos ->> r.id::text, 'Sem uso nas fichas'));
    END IF;

    IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
    IF v_n2 THEN
      v_l2 := v_l2 || v_pai;
      -- filhas: 1 linha por variante (cor base + apelido) do tecido, da loja
      FOR s IN
        SELECT co.nome::text AS cor_nome, ap.nome::text AS apelido_nome, vt.codigo_variante::text AS codigo, vt.id AS vid
          FROM public.variantes_tecido vt
          LEFT JOIN public.cores co ON co.id = vt.cor_id AND co.tenant_id = _tenant
          LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id AND ap.tenant_id = _tenant
         WHERE vt.artigo_id = r.id AND vt.tenant_id = _tenant
         ORDER BY co.nome NULLS LAST, ap.nome NULLS LAST, vt.created_at, vt.id
      LOOP
        v_fil := v_pai;
        IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(nullif(btrim(coalesce(s.cor_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(nullif(btrim(coalesce(s.apelido_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_cod THEN v_fil := v_fil || jsonb_build_object('codigo_variante', coalesce(to_jsonb(nullif(btrim(coalesce(s.codigo, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_mov THEN
          -- [export-tecido-colunas] a filha comeca como copia do pai (total do artigo): sobrescreve cada nova com o da PROPRIA variante (sem OC/estoque = 0)
          FOREACH c IN ARRAY v_campos LOOP
            IF c = ANY (v_mov_chaves) THEN
              v_fil := v_fil || jsonb_build_object(c, coalesce(v_mov -> s.vid::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END));
            END IF;
          END LOOP;
        END IF;
        IF v_mes THEN v_fil := v_fil || jsonb_build_object('_linha', 'variante'); END IF;
        v_l2 := v_l2 || v_fil;
        IF v_mes THEN
          -- linhas de mes da variante, na ordem do mapa: so Mes, Ano, Recebido e A receber (se pedidos) tem valor; nome e as demais colunas = null
          v_soma_rec := 0;
          FOR m IN SELECT value FROM jsonb_array_elements(coalesce(v_meses -> s.vid::text, '[]'::jsonb)) LOOP
            v_lm := v_nulos || jsonb_build_object('mes', m -> 'mes', 'ano', m -> 'ano');
            IF 'oc_recebido_m' = ANY (v_campos) THEN v_lm := v_lm || jsonb_build_object('oc_recebido_m', m -> 'recebido'); END IF;
            IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lm := v_lm || jsonb_build_object('oc_a_receber_m', m -> 'a_receber'); END IF;
            v_lm := v_lm || jsonb_build_object('_linha', 'mes', '_tipo', v_pai -> '_tipo');
            v_l2 := v_l2 || v_lm;
            v_soma_rec := v_soma_rec + (m ->> 'recebido')::numeric;
          END LOOP;
          -- AJUSTE DE ROLO (D4): o Recebido da variante e liquido da separacao de rolo e inclui o item do rolo; os meses nao (o rolo derivado e transferencia
          -- interna). So fecham iguais quando, em todo rolo derivado, a quantidade do item do rolo = a baixa de separacao. Se nao fecham, a diferenca NAO e
          -- escondida: vira uma linha extra (mes = 'Ajuste de rolo', ano vazio, A receber 0) depois dos meses, e a soma das linhas de mes = Recebido da variante.
          IF 'oc_recebido_m' = ANY (v_campos) THEN
            v_aj := coalesce((v_mov -> s.vid::text ->> 'oc_recebido_m')::numeric, 0) - v_soma_rec;
            IF v_aj <> 0 THEN
              v_la := v_nulos || jsonb_build_object('mes', 'Ajuste de rolo', 'ano', '', 'oc_recebido_m', trim_scale(v_aj));
              IF 'oc_a_receber_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_a_receber_m', 0); END IF;
              v_la := v_la || jsonb_build_object('_linha', 'mes', '_tipo', v_pai -> '_tipo');
              v_l2 := v_l2 || v_la;
            END IF;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$;

-- ======================================================================================================================================
-- 2) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'))) IS DISTINCT FROM '2790ed75c124bfb21dfebb59c9fee2d1' THEN
    RAISE EXCEPTION 'tecmes_pos: public._exportar_tecidos_core(uuid,text,text[],text[],integer) nao ficou no DEPOIS esperado (2790ed75c124bfb21dfebb59c9fee2d1)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype) THEN
    RAISE EXCEPTION 'tecmes_pos: ACL/atributos de public._exportar_tecidos_core(uuid,text,text[],text[],integer) mudaram' USING ERRCODE = 'P0001';
  END IF;
  -- o CREATE OR REPLACE tem de ter trocado a MESMA funcao (nenhuma sobrecarga nova)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_exportar_tecidos_core') <> 1 THEN
    RAISE EXCEPTION 'tecmes_pos: _exportar_tecidos_core com mais de uma assinatura' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'tecmes_pos: EXECUTE de public._exportar_tecidos_core(uuid,text,text[],text[],integer) fora do esperado (so service_role)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
