-- Frente "Integração + tecido/aviamento" — T1 (banco, core): 2 campos informativos NOVOS na Integração/API, SEM mudar
-- comportamento existente. Spec docs/superpowers/specs/2026-12-04-integracao-tecido-aviamento-design.md; plano
-- linear-crunching-eclipse.md (T1). GERADA por .superpowers/sdd/2026-12-04-integracao-tecido-aviamento/mig/gerar-tecav.mjs a
-- partir do texto VIVO (pg_get_functiondef) da cópia — NUNCA editar os corpos à mão (mude o gerador e gere de novo).
-- Decisões travadas (dono, 04/dez): subcategoria_tecido = SÓ do Tecido Principal, texto, MARCADA por padrão (junto da Categoria
-- do Tecido Principal). aviamentos = ARRAY estruturado no produto, 1 item por linha do BOM (modelo_aviamentos, ORDER BY
-- numero,id; NÃO deduplicado), {categoria, subcategoria}; DESMARCADO por padrão. Ambos OPCIONAIS (vazio não é falta, não trava).
-- Comprados (revenda/importado): subcategoria_tecido = null, aviamentos = [].
-- ===== COMO 'aviamentos' (array) é reconhecido (não é string posicional do layout) =====
--   A recusa de "campo desconhecido" mora em DOIS gates do layout FORA do escopo do T1: o CHECK integracao_config_campos_chk
--   (campos <@ _integracao_layout()) e integracao_salvar_config (k.x <> ALL(_integracao_layout()) -> "Campo desconhecido").
--   Para 'aviamentos' ser MARCÁVEL sem tocá-los, ele ENTRA em _integracao_layout() (chave nº 23) — mas é tratado À PARTE:
--   NÃO entra em _integracao_padrao() (desmarcado), o retrato o grava SÓ no produto (pulado nas sublinhas) como ARRAY jsonb
--   (não como célula de texto), _integracao_valores emite o array direto da coluna integracao_linhas.aviamentos, e
--   integracao_marcar grava a coluna com -> (jsonb). O site (T4) lê a coluna aviamentos e ANINHA no objeto-produto
--   (CHAVES_RESERVADAS += aviamentos), fora das chaves posicionais. subcategoria_tecido (nº 22) é string, molde exato da I3.
-- O que muda:
--   • integracao_linhas + subcategoria_tecido (text), aviamentos (jsonb).
--   • _integracao_layout (23 chaves: +subcategoria_tecido, +aviamentos) e _integracao_rotulos (2 rótulos). _integracao_padrao
--     (NOVA: layout[1:17] || layout[19:22] — +subcategoria_tecido, sem aviamentos) e _integracao_opcionais (NOVA: +sub +avi).
--   • _integracao_extras: +subcategoria_tecido (texto|null) e +aviamentos (jsonb array; comprado=[]). _integracao_retrato_core:
--     ramo WHEN subcategoria_tecido (produto; sublinha herda pelo ELSE v_prod->c); aviamentos gravado SÓ no produto como array;
--     marcador 'v' 4 → 5. _integracao_valores: +2 WHEN (sub texto, aviamentos array). integracao_marcar: grava as 2 colunas.
--     _integracao_exemplo (modo teste): "Malha Fina" + 2 aviamentos de exemplo.
--   • Nada gravado muda aqui (configs/integráveis existentes: o reprocesso é T2, separado).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._integracao_extras(uuid)
--     ANTES  5458c3c06b60fa70b8254ab8c912c227
--     DEPOIS 6fb2eda6443c6458ba0e4992c083284d
--   public._integracao_layout()
--     ANTES  480106c786ff534affe98e2374c8ce49
--     DEPOIS 86e1bbc61d6a4b12734ae2099138f291
--   public._integracao_rotulos()
--     ANTES  53453ee707edde3b1c41b81386149ec5
--     DEPOIS f7a702ba463f2a46242f53e2c07cdcc8
--   public._integracao_valores(integracao_linhas,text[],text[])
--     ANTES  7d094ada6982728a4dfdc96077d51367
--     DEPOIS 8548d443dd5cd65e6623f67c67bf945d
--   public._integracao_exemplo(text[],integer)
--     ANTES  d57b40f96cc4a4fdbb2f9dc0ddc6c8d7
--     DEPOIS cc50096bc74e356b18d901315ffbf288
--   public._integracao_retrato_core(uuid,text[],jsonb)
--     ANTES  3c04a2396323e078ff681acc55a25776
--     DEPOIS 6727ce082fb10711c43c146589c19b47
--   public.integracao_marcar(jsonb)
--     ANTES  b4400251395251b80a458eb11524d172
--     DEPOIS da016da49706117fce6e5fdfa715a293
--   public._integracao_padrao()
--     ANTES  7fb5e26f7a5ad402f71d8c887968d584
--     DEPOIS 7ad6156602797736353c333a8b0cecb0
--   public._integracao_opcionais()
--     ANTES  d70ec700a5689dc2d76cf71ce30f5a12
--     DEPOIS 25c3e6c800150f9338a8ab0140500a07
--   dep (intocadas): public._integracao_colunas(text[]) 6bc153aa; public._integracao_cfg(uuid) db865044; public.integracao_config_ler() 50aab98e; public.integracao_salvar_config(text[],integer) 277b54ca; public._integracao_ler(text,boolean,text,integer,text,text) 1ac58b34; public._integracao_assinar(jsonb) bbe03c7d
-- ====================================================================================
-- Travas: ADD COLUMN em integracao_linhas (AccessExclusive por um instante; lock_timeout 500 ms, horário calmo); o resto é
-- CREATE OR REPLACE. Sem DROP, sem gatilho, sem policy. Idempotente (guarda aceita antes OU depois). ACL: CREATE OR REPLACE
-- mantém a de hoje; pós confere internos sem EXECUTE para PUBLIC/anon/authenticated e a RPC integracao_marcar com authenticated
-- e sem anon/PUBLIC. O CHECK integracao_config_campos_chk (campos <@ layout) segue válido: aviamentos está no layout.
-- Volta: supabase/rollback/20261220100000_integracao_tecav_down.sql. Banco ANTES do site (site novo + banco velho = coluna/ramo inexistente).
-- Aplicar fora de transação: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '500ms';
SET LOCAL transaction_timeout = '10s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regclass('public.integracao_config') IS NULL OR to_regclass('public.integracao_linhas') IS NULL
     OR to_regclass('public.integracao_produtos') IS NULL THEN
    RAISE EXCEPTION 'tecav: tabelas da Integracao ausentes' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_extras(uuid)', '5458c3c06b60fa70b8254ab8c912c227', '6fb2eda6443c6458ba0e4992c083284d'),
      ('public._integracao_layout()', '480106c786ff534affe98e2374c8ce49', '86e1bbc61d6a4b12734ae2099138f291'),
      ('public._integracao_rotulos()', '53453ee707edde3b1c41b81386149ec5', 'f7a702ba463f2a46242f53e2c07cdcc8'),
      ('public._integracao_valores(integracao_linhas,text[],text[])', '7d094ada6982728a4dfdc96077d51367', '8548d443dd5cd65e6623f67c67bf945d'),
      ('public._integracao_exemplo(text[],integer)', 'd57b40f96cc4a4fdbb2f9dc0ddc6c8d7', 'cc50096bc74e356b18d901315ffbf288'),
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '3c04a2396323e078ff681acc55a25776', '6727ce082fb10711c43c146589c19b47'),
      ('public.integracao_marcar(jsonb)', 'b4400251395251b80a458eb11524d172', 'da016da49706117fce6e5fdfa715a293'),
      ('public._integracao_padrao()', '7fb5e26f7a5ad402f71d8c887968d584', '7ad6156602797736353c333a8b0cecb0'),
      ('public._integracao_opcionais()', 'd70ec700a5689dc2d76cf71ce30f5a12', '25c3e6c800150f9338a8ab0140500a07')
    ) AS x(f, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS NULL OR v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'tecav: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.f, coalesce(v, 'ausente')
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_colunas(text[])', '6bc153aa8d1c205a927ed19b29c7dcda'),
      ('public._integracao_cfg(uuid)', 'db865044a6b9f875c8c920b82f6b9974'),
      ('public.integracao_config_ler()', '50aab98e50e6ae225a276431c1f572f0'),
      ('public.integracao_salvar_config(text[],integer)', '277b54cad770348a150106944af6f3bf'),
      ('public._integracao_ler(text,boolean,text,integer,text,text)', '1ac58b343e992fefe0062dac512e11eb'),
      ('public._integracao_assinar(jsonb)', 'bbe03c7d24dc3a470387c0164073146b')
    ) AS x(f, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS DISTINCT FROM r.md5 THEN
      RAISE EXCEPTION 'tecav: dependencia % com texto inesperado (md5 %) - revise o acoplamento', r.f, coalesce(v, 'ausente')
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

ALTER TABLE public.integracao_linhas
  ADD COLUMN IF NOT EXISTS subcategoria_tecido text,
  ADD COLUMN IF NOT EXISTS aviamentos jsonb;
COMMENT ON COLUMN public.integracao_linhas.subcategoria_tecido IS 'tecav: Subcategoria do Tecido Principal (não obrigatório; integrados antes = null).';
COMMENT ON COLUMN public.integracao_linhas.aviamentos IS 'tecav: Aviamentos (array {categoria, subcategoria}, só na linha do produto; não obrigatório).';

CREATE OR REPLACE FUNCTION public._integracao_layout()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Ordem FIXA do layout do pedido (P-60 B). 1-17 = layout (padrão marcado); 18 = Foto (opcional, P-83 A);
  -- 19-21 = Coleção, Categoria do Tecido Principal, Linha (Release I3: NÃO obrigatórios, marcados no padrão).
  SELECT ARRAY['nome', 'ref_sku', 'preco_anterior', 'preco_venda', 'peso', 'ncm', 'preco_custo', 'cor_base',
               'cor_apelido', 'tamanho', 'titulo', 'descricao', 'keywords', 'metatag', 'comprimento', 'largura',
               'altura', 'foto', 'colecao', 'categoria_tecido', 'linha',
               'subcategoria_tecido', 'aviamentos']::text[]  -- [tecav v1] 22 sub do tecido (string); 23 aviamentos (array, a parte)
$function$;

CREATE OR REPLACE FUNCTION public._integracao_rotulos()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'nome', 'Nome', 'ref_sku', 'REF / SKU', 'preco_anterior', 'Preço anterior', 'preco_venda', 'Preço de venda',
    'peso', 'Peso', 'ncm', 'NCM', 'preco_custo', 'Preço de custo', 'cor_base', 'Cor base', 'cor_apelido', 'Cor apelido',
    'tamanho', 'Tamanho', 'titulo', 'Título para a página', 'descricao', 'Descrição', 'keywords', 'Keywords',
    'metatag', 'Metatag Description', 'comprimento', 'Comprimento', 'largura', 'Largura', 'altura', 'Altura',
    'foto', 'Foto', 'colecao', 'Coleção', 'categoria_tecido', 'Categoria do Tecido Principal', 'linha', 'Linha',
    'subcategoria_tecido', 'Subcategoria do Tecido Principal', 'aviamentos', 'Aviamentos (categoria/subcategoria)')  -- [tecav v1]
$function$;

CREATE OR REPLACE FUNCTION public._integracao_padrao()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Release I3 (P-217 A) + tecav (frente tecido/aviamento): o PADRÃO marcado (loja nova, reset_loja, linha ausente da config,
  -- DEFAULT de integracao_config.campos) = layout 1-17 + os 3 NÃO obrigatórios da I3 (19-21) + subcategoria_tecido (22, MARCADA
  -- por padrão, junto da Categoria do Tecido Principal). Foto (18) e aviamentos (23) seguem DESMARCADOS. Espelho TS:
  -- CAMPOS_PADRAO (src/lib/integracao/campos.ts); anti-drift tests/unit/integracao-campos-*.test.ts.
  SELECT (public._integracao_layout())[1:17] || (public._integracao_layout())[19:22]
$function$;

CREATE OR REPLACE FUNCTION public._integracao_opcionais()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Release I3 (P-219 A) + tecav: campos NÃO obrigatórios — vazio no retrato não é falta e não travam nada. subcategoria_tecido
  -- (string) e aviamentos (array jsonb, tratado à parte) entram aqui. Espelho TS: CAMPOS_OPCIONAIS
  -- (src/lib/integracao/campos.ts); anti-drift tests/unit/integracao-campos-*.test.ts.
  SELECT ARRAY['colecao', 'categoria_tecido', 'linha', 'subcategoria_tecido', 'aviamentos']::text[]
$function$;

REVOKE EXECUTE ON FUNCTION
  public._integracao_padrao(),
  public._integracao_opcionais()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._integracao_extras(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Release I3 (P-217..P-221): os 3 NÃO obrigatórios da Integração, fonte ÚNICA do retrato (_integracao_retrato_core) e do
  -- reprocesso (20261030120000). Vazio = null (nunca vira falta). Modelo inexistente = NULL. Todo cadastro lido é filtrado pela
  -- LOJA do modelo (defesa em profundidade: vale mesmo com o gatilho de loja da I3a neutralizado — G-MIGRATION L3); id de outra
  -- loja = vazio.
  --   colecao: a MESMA regra do filtro Coleção da Integração (_integracao_base) e do OTB — nome da coleção, senão o texto livre.
  --   linha: nome da linha do card (da MESMA loja).
  --   tecido: nome do artigo do Tecido 1 (interno); revenda/importado = null.
  --   categoria_tecido: interno (inclusive grupo Acessórios) = categoria PRINCIPAL do artigo do Tecido 1 (tipo 'tecido',
  --     numero 1; sem UNIQUE: o mais antigo) — artigos.categoria_tecido_id; vazia = a 1ª por nome das categorias do artigo;
  --     revenda/importado = o campo do produto espelho: grupo Acessórios = Material do aviamento, senão Categoria do tecido.
  SELECT jsonb_build_object(
    'colecao', coalesce(co.nome::text, nullif(btrim(coalesce(m.colecao::text, '')), '')),
    'categoria_tecido', CASE
      WHEN coalesce(m.origem, 'interno') = 'revenda' THEN (
        SELECT CASE WHEN public._grupo_eh_acessorio(pa.grupo_id) THEN ma.nome::text ELSE ct.nome::text END
          FROM public.produtos_acabados pa
          LEFT JOIN public.categorias_tecido ct ON ct.id = pa.categoria_tecido_id AND ct.tenant_id = m.tenant_id
          LEFT JOIN public.materiais_aviamento ma ON ma.id = pa.material_aviamento_id AND ma.tenant_id = m.tenant_id
         WHERE pa.modelo_id = m.id AND pa.tenant_id = m.tenant_id
         LIMIT 1)
      WHEN m.origem = 'importado' THEN (
        SELECT CASE WHEN public._grupo_eh_acessorio(pi.grupo_id) THEN ma.nome::text ELSE ct.nome::text END
          FROM public.produtos_importados pi
          LEFT JOIN public.categorias_tecido ct ON ct.id = pi.categoria_tecido_id AND ct.tenant_id = m.tenant_id
          LEFT JOIN public.materiais_aviamento ma ON ma.id = pi.material_aviamento_id AND ma.tenant_id = m.tenant_id
         WHERE pi.modelo_id = m.id AND pi.tenant_id = m.tenant_id
         LIMIT 1)
      ELSE (
        SELECT coalesce(ctp.nome::text,
                 (SELECT c2.nome::text
                    FROM public.artigo_categorias_tecido act
                    JOIN public.categorias_tecido c2 ON c2.id = act.categoria_tecido_id AND c2.tenant_id = m.tenant_id
                   WHERE act.artigo_id = a.id
                   ORDER BY c2.nome, c2.id
                   LIMIT 1))
          FROM public.modelo_tecidos mt
          JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = m.tenant_id
          LEFT JOIN public.categorias_tecido ctp ON ctp.id = a.categoria_tecido_id AND ctp.tenant_id = m.tenant_id
         WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
         ORDER BY mt.created_at, mt.id
         LIMIT 1)
    END,
    -- tecido: nome do artigo do Tecido 1 (interno); revenda/importado = null (sem Tecido 1 interno). Fase 1 Exportar (20261216130000).
    'tecido', CASE
      WHEN coalesce(m.origem, 'interno') IN ('revenda', 'importado') THEN NULL
      ELSE (
        SELECT nullif(btrim(a.nome::text), '')
          FROM public.modelo_tecidos mt
          JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = m.tenant_id
         WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
         ORDER BY mt.created_at, mt.id
         LIMIT 1)
    END,
    'linha', (SELECT nullif(btrim(l.nome::text), '') FROM public.linhas l WHERE l.id = m.linha_id AND l.tenant_id = m.tenant_id),
    -- [tecav v1] subcategoria do Tecido Principal: interno = subcategoria do MESMO par artigo_categorias_tecido da categoria
    -- principal do artigo do Tecido 1 (artigos.categoria_tecido_id; vazia = a 1a por nome, mesma ordem c2.nome,c2.id da
    -- categoria_tecido). artigo_categorias_tecido.subcategoria_tecido_id -> subcategorias_tecido.nome. Comprado = null.
    'subcategoria_tecido', CASE
      WHEN coalesce(m.origem, 'interno') IN ('revenda', 'importado') THEN NULL
      ELSE (
        SELECT (SELECT st.nome::text
                  FROM public.artigo_categorias_tecido act
                  JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = m.tenant_id
                 WHERE act.artigo_id = a.id
                   AND act.categoria_tecido_id = coalesce(a.categoria_tecido_id,
                         (SELECT act2.categoria_tecido_id
                            FROM public.artigo_categorias_tecido act2
                            JOIN public.categorias_tecido c2 ON c2.id = act2.categoria_tecido_id AND c2.tenant_id = m.tenant_id
                           WHERE act2.artigo_id = a.id ORDER BY c2.nome, c2.id LIMIT 1))
                 LIMIT 1)
          FROM public.modelo_tecidos mt
          JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = m.tenant_id
         WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
         ORDER BY mt.created_at, mt.id
         LIMIT 1)
    END,
    -- [tecav v1] aviamentos: 1 item por linha de modelo_aviamentos (ORDER BY numero, id; NAO deduplicado), {categoria,
    -- subcategoria} (so taxonomia). Interno = agregado; comprado (revenda/importado) = '[]'::jsonb (sem BOM de aviamento
    -- no espelho). Filtro pela loja do modelo em todo join (defesa em profundidade).
    'aviamentos', CASE
      WHEN coalesce(m.origem, 'interno') IN ('revenda', 'importado') THEN '[]'::jsonb
      ELSE coalesce((
        SELECT jsonb_agg(jsonb_build_object('categoria', ca.nome::text, 'subcategoria', sa.nome::text)
                 ORDER BY ma.numero, ma.id)
          FROM public.modelo_aviamentos ma
          JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = m.tenant_id
          LEFT JOIN public.categorias_aviamento ca ON ca.id = av.categoria_aviamento_id AND ca.tenant_id = m.tenant_id
          LEFT JOIN public.subcategorias_aviamento sa ON sa.id = av.subcategoria_aviamento_id AND sa.tenant_id = m.tenant_id
         WHERE ma.modelo_id = m.id), '[]'::jsonb)
    END)
    FROM public.modelos m
    LEFT JOIN public.colecoes co ON co.id = m.colecao_id AND co.tenant_id = m.tenant_id
   WHERE m.id = _modelo_id
$function$;

CREATE OR REPLACE FUNCTION public._integracao_valores(_l integracao_linhas, _chaves text[], _campos_produto text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- valores na ordem de _chaves; campo fora do retrato DESTE produto = null (D6); foto = lista de caminhos (D5)
  SELECT coalesce(jsonb_agg(CASE WHEN NOT (u.k = ANY(coalesce(_campos_produto, '{}'::text[]))) THEN 'null'::jsonb
    ELSE coalesce(CASE u.k
      WHEN 'nome' THEN to_jsonb(_l.nome) WHEN 'ref_sku' THEN to_jsonb(_l.ref_sku)
      WHEN 'preco_anterior' THEN to_jsonb(_l.preco_anterior) WHEN 'preco_venda' THEN to_jsonb(_l.preco_venda)
      WHEN 'peso' THEN to_jsonb(_l.peso) WHEN 'ncm' THEN to_jsonb(_l.ncm) WHEN 'preco_custo' THEN to_jsonb(_l.preco_custo)
      WHEN 'cor_base' THEN to_jsonb(_l.cor_base) WHEN 'cor_apelido' THEN to_jsonb(_l.cor_apelido)
      WHEN 'tamanho' THEN to_jsonb(_l.tamanho) WHEN 'titulo' THEN to_jsonb(_l.titulo)
      WHEN 'descricao' THEN to_jsonb(_l.descricao) WHEN 'keywords' THEN to_jsonb(_l.keywords)
      WHEN 'metatag' THEN to_jsonb(_l.metatag) WHEN 'comprimento' THEN to_jsonb(_l.comprimento)
      WHEN 'largura' THEN to_jsonb(_l.largura) WHEN 'altura' THEN to_jsonb(_l.altura)
      WHEN 'colecao' THEN to_jsonb(_l.colecao) WHEN 'categoria_tecido' THEN to_jsonb(_l.categoria_tecido)
      WHEN 'linha' THEN to_jsonb(_l.linha)
      WHEN 'subcategoria_tecido' THEN to_jsonb(_l.subcategoria_tecido)  -- [tecav v1]
      WHEN 'aviamentos' THEN coalesce(_l.aviamentos, '[]'::jsonb)  -- [tecav v1] array jsonb direto da coluna (so na linha do produto)
      WHEN 'foto' THEN to_jsonb(coalesce(_l.fotos, '{}'::text[]))
    END, 'null'::jsonb) END ORDER BY u.n), '[]'::jsonb)
    FROM unnest(_chaves) WITH ORDINALITY AS u(k, n)
$function$;

CREATE OR REPLACE FUNCTION public._integracao_exemplo(_campos text[], _pagina integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_campos text[] := ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                            WHERE u.x = ANY(coalesce(_campos, '{}'::text[])) ORDER BY u.n);
  v_pag integer := least(greatest(coalesce(_pagina, 1), 1), 2);
  v_out jsonb := '[]'::jsonb;
  v_i integer;
  v_ref text;
  v_nome text;
  v_desc text;
  v_base jsonb;
  v_linha jsonb;
  v_linhas jsonb;
  v_tam text;
BEGIN
  -- P-82 A: produtos FICTÍCIOS no formato real (mesmas colunas marcadas da loja), 2 por página, 2 páginas. NUNCA lê produto.
  FOR v_i IN ((v_pag - 1) * 2 + 1)..((v_pag - 1) * 2 + 2) LOOP
    v_ref := 'EXPL' || lpad(v_i::text, 4, '0');
    v_nome := 'Produto Exemplo ' || v_i;
    v_desc := 'Descrição de exemplo do produto ' || v_i || '.';
    v_base := jsonb_build_object('nome', v_nome, 'ref_sku', v_ref, 'preco_anterior', '109.90', 'preco_venda', '99.90',
      'peso', '0.300', 'ncm', '6109.10.00', 'preco_custo', '42.00', 'cor_base', NULL, 'cor_apelido', NULL, 'tamanho', NULL,
      'titulo', v_nome || ' - exemplo', 'descricao', v_desc, 'keywords', 'exemplo, teste', 'metatag', v_desc,
      'comprimento', '60', 'largura', '40', 'altura', '2',
      'colecao', 'Coleção Exemplo', 'categoria_tecido', 'Malha', 'linha', 'Casual',  -- Release I3 (não obrigatórios)
      'subcategoria_tecido', 'Malha Fina',  -- [tecav v1]
      'aviamentos', jsonb_build_array(jsonb_build_object('categoria', 'Botão', 'subcategoria', 'Metal'),
                                      jsonb_build_object('categoria', 'Zíper', 'subcategoria', 'Invisível')));  -- [tecav v1]
    v_linhas := jsonb_build_array(jsonb_build_object('tipo', 'produto', 'valores',
      (SELECT coalesce(jsonb_agg(CASE WHEN u.x = 'foto' THEN '["exemplo"]'::jsonb ELSE coalesce(v_base -> u.x, 'null'::jsonb) END
                                 ORDER BY u.n), '[]'::jsonb)
         FROM unnest(v_campos) WITH ORDINALITY AS u(x, n))));
    FOREACH v_tam IN ARRAY ARRAY['P', 'M'] LOOP
      v_linha := v_base || jsonb_build_object('nome', v_nome || ' Cor Exemplo ' || v_tam, 'ref_sku', v_ref || '-COR-' || v_tam,
        'titulo', public._integracao_titulo_sublinha(v_base ->> 'titulo', 'Cor Exemplo', 'Apelido Exemplo', 'cor_base'),  -- [urg r8]
        'cor_base', 'Cor Exemplo', 'cor_apelido', 'Apelido Exemplo', 'tamanho', v_tam);
      v_linhas := v_linhas || jsonb_build_array(jsonb_build_object('tipo', 'variante', 'valores',
        (SELECT coalesce(jsonb_agg(CASE WHEN u.x = 'foto' THEN '[]'::jsonb ELSE coalesce(v_linha -> u.x, 'null'::jsonb) END
                                   ORDER BY u.n), '[]'::jsonb)
           FROM unnest(v_campos) WITH ORDINALITY AS u(x, n))));
    END LOOP;
    v_out := v_out || jsonb_build_array(jsonb_build_object('modelo_id', 'exemplo-' || lpad(v_i::text, 4, '0'),
      'estado', 'teste', 'assinatura', NULL, 'integrado_em', NULL, 'linhas', v_linhas));
  END LOOP;
  RETURN jsonb_build_object('produtos', v_out, 'proximo_cursor',
    CASE WHEN v_pag = 1 THEN to_jsonb(encode(convert_to('{"exemplo": 2}', 'UTF8'), 'base64')) ELSE 'null'::jsonb END);
END
$function$;

CREATE OR REPLACE FUNCTION public._integracao_retrato_core(_modelo_id uuid, _campos text[], _custo jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  m public.modelos%ROWTYPE;
  v_campos text[];
  v_rot jsonb := public._integracao_rotulos();
  v_kw text;
  v_loja_nome text;
  v_tipo text;
  v_custo numeric;
  v_titulo_auto text;
  v_preco_venda_efetivo numeric;
  v_preco_anterior_auto numeric;
  c text;
  v_val jsonb;
  v_prod jsonb := '{}'::jsonb;
  v_fotos text[] := '{}'::text[];
  v_linhas jsonb := '[]'::jsonb;
  v_meta jsonb := '[]'::jsonb;
  v_faltas jsonb := '[]'::jsonb;
  v_n integer := 0;
  v_sem_sku integer := 0;
  v_ex_sku text;
  v_sku_desat integer := 0;  -- medios R14 sku #3: SKU gravado (nao manual) diferente do previsto
  v_ex_desat text;
  v_sem_cor integer := 0;
  v_sem_tam integer := 0;
  v_tam text;
  v_linha jsonb;
  v_chaves uuid[];
  s record;
  v_skucfg jsonb;
  v_modo text;
  v_extras jsonb;  -- [i3 v1] Coleção / Categoria do Tecido Principal / Linha
BEGIN
  SELECT * INTO m FROM public.modelos WHERE id = _modelo_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- só chaves conhecidas, na ORDEM FIXA do layout (P-60 B)
  v_campos := ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                     WHERE u.x = ANY(coalesce(_campos, '{}'::text[])) ORDER BY u.n);
  SELECT tc.keywords, tc.sku_config INTO v_kw, v_skucfg FROM public.tenant_config tc WHERE tc.tenant_id = m.tenant_id;
  -- Cor no nome da sublinha (P-126): Cor base | Apelido da loja (a escolha do Formato do SKU, senão derivada das partes)
  v_modo := public._integracao_cor_no_nome(v_skucfg);
  -- [i3 v1] Release I3: os 3 NÃO obrigatórios vêm de UMA leitura (_integracao_extras — a mesma fonte do reprocesso da
  -- 20261030120000), só quando algum deles está marcado.
  IF v_campos && public._integracao_opcionais() THEN
    v_extras := public._integracao_extras(m.id);
  END IF;
  v_tipo := coalesce(m.tamanho_tipo, 'letra');
  v_custo := CASE WHEN coalesce((_custo ->> 'confirmado')::boolean, false) THEN (_custo ->> 'real')::numeric
                  ELSE (_custo ->> 'previsto')::numeric END;
  -- ruling do controlador, G-migration fix 1 #G1 (A-I1 + B-I-1): titulo_pagina/preco_anterior NULL = automatico
  -- (contrato da coluna, 20261005100000:760/:766) — o retrato NUNCA le cru (senão TODO produto nasce com falta,
  -- 272/272 na copia). [preco-versao v1] Titulo e Preco anterior automaticos = _modelo_automaticos (abaixo): v2+ = da
  -- VERSAO ANTERIOR (titulo herdado, recursivo; preco de venda GRAVADO > 0 da anterior, senao vazio = falta); v1/orfa =
  -- titulo calculado do nome + loja e o proprio preco_venda. v_loja_nome/v_preco_venda_efetivo ficaram sem uso (diff minimo).
  SELECT t.nome INTO v_loja_nome FROM public.tenants t WHERE t.id = m.tenant_id;
  -- [preco-versao v1] P-146/P-155 B/P-158: automáticos pela VERSÃO ANTERIOR (_modelo_automaticos)
  SELECT a.titulo_auto, a.preco_auto INTO v_titulo_auto, v_preco_anterior_auto FROM public._modelo_automaticos(m.id) a;
  -- [preco-versao v1] sem uso desde a 20261018100000 (o Preco anterior automatico vem de _modelo_automaticos acima).
  v_preco_venda_efetivo := m.preco_venda;

  -- linha do PRODUTO
  FOREACH c IN ARRAY v_campos LOOP
    CONTINUE WHEN c = 'foto';
    CONTINUE WHEN c = 'aviamentos';  -- [tecav v1] array, tratado a parte (so no produto)
    IF c IN ('cor_base', 'cor_apelido', 'tamanho') THEN
      v_prod := v_prod || jsonb_build_object(c, NULL::text);  -- "só variante": vazia na linha do produto
      CONTINUE;
    END IF;
    v_val := CASE c
      WHEN 'nome' THEN to_jsonb(nullif(btrim(m.nome), ''))
      WHEN 'ref_sku' THEN to_jsonb(nullif(btrim(coalesce(m.ref, '')), ''))
      WHEN 'preco_anterior' THEN to_jsonb(public._integracao_num(coalesce(m.preco_anterior, v_preco_anterior_auto), 2))
      WHEN 'preco_venda' THEN to_jsonb(public._integracao_num(m.preco_venda, 2))
      WHEN 'peso' THEN to_jsonb(public._integracao_num(m.peso_kg, 3))
      WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(m.ncm, '')), ''))
      WHEN 'preco_custo' THEN to_jsonb(public._integracao_num(v_custo, 2))
      WHEN 'titulo' THEN to_jsonb(coalesce(nullif(btrim(coalesce(m.titulo_pagina, '')), ''), v_titulo_auto))
      WHEN 'descricao' THEN to_jsonb(nullif(btrim(coalesce(m.descricao_produto, '')), ''))
      WHEN 'keywords' THEN to_jsonb(coalesce(nullif(btrim(coalesce(m.keywords, '')), ''), nullif(btrim(coalesce(v_kw, '')), ''))) -- keywords por produto (T2): o proprio do produto; vazio/so espacos = herda o padrao da loja AO VIVO (as sublinhas herdam o do produto)
      WHEN 'metatag' THEN to_jsonb(nullif(btrim(coalesce(m.descricao_produto, '')), ''))
      WHEN 'comprimento' THEN to_jsonb(public._integracao_num(m.comprimento_cm, NULL))
      WHEN 'largura' THEN to_jsonb(public._integracao_num(m.largura_cm, NULL))
      WHEN 'altura' THEN to_jsonb(public._integracao_num(m.altura_cm, NULL))
      WHEN 'colecao' THEN to_jsonb(v_extras ->> 'colecao')  -- [i3 v1]
      WHEN 'categoria_tecido' THEN to_jsonb(v_extras ->> 'categoria_tecido')  -- [i3 v1]
      WHEN 'linha' THEN to_jsonb(v_extras ->> 'linha')  -- [i3 v1]
      WHEN 'subcategoria_tecido' THEN to_jsonb(v_extras ->> 'subcategoria_tecido')  -- [tecav v1]
    END;
    v_prod := v_prod || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    -- [i3 v1] os NÃO obrigatórios (Coleção / Categoria do Tecido Principal / Linha) vazios NÃO são falta (P-219 A); as
    -- sublinhas herdam o valor do produto (ELSE v_prod -> c, abaixo).
    IF v_val IS NULL AND NOT (c = ANY(public._integracao_opcionais())) THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', c, 'texto',
        CASE c WHEN 'ref_sku' THEN 'REF' WHEN 'preco_custo' THEN 'Preço de custo (o estimado não conta)'
               ELSE v_rot ->> c END));
    END IF;
  END LOOP;

  -- [tecav v1] aviamentos: array jsonb SO na linha do produto (nunca nas sublinhas); vazio [] nao e falta (opcional).
  IF 'aviamentos' = ANY(v_campos) THEN
    v_prod := v_prod || jsonb_build_object('aviamentos', coalesce(v_extras -> 'aviamentos', '[]'::jsonb));
  END IF;

  -- SUBLINHAS: variante × tamanho com grade > 0 (mesma matriz do SKU) + o SKU GRAVADO (D7)
  FOR s IN
    SELECT k.variante_key, k.variante_ordem, k.cor_nome, k.apelido_nome, k.tamanho_key, k.tamanho_ordem,
           sk.id AS sku_id, sk.sku AS sku, sk.rev AS sku_rev, sk.manual AS manual, k.sku AS sku_previsto
      FROM public._skus_calc_ref_tipo(m.id, m.ref, v_tipo) k
      LEFT JOIN public.modelo_skus sk
        ON sk.modelo_id = m.id AND sk.variante_key = k.variante_key AND sk.tamanho_key = k.tamanho_key
     ORDER BY k.variante_ordem NULLS LAST, k.tamanho_ordem NULLS LAST, k.tamanho_key, k.variante_key
  LOOP
    v_n := v_n + 1;
    v_tam := nullif(coalesce(public._sku_tamanho_lado(s.tamanho_key, v_tipo), s.tamanho_key), '');
    v_linha := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      CONTINUE WHEN c = 'foto';
      CONTINUE WHEN c = 'aviamentos';  -- [tecav v1] array so no produto
      v_linha := v_linha || jsonb_build_object(c, CASE c
        WHEN 'nome' THEN coalesce(to_jsonb(public._integracao_nome_sublinha(m.nome, s.cor_nome, s.apelido_nome, v_tam, v_modo)), 'null'::jsonb)
        WHEN 'ref_sku' THEN coalesce(to_jsonb(nullif(btrim(coalesce(s.sku, '')), '')), 'null'::jsonb)
        WHEN 'cor_base' THEN coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)
        WHEN 'cor_apelido' THEN coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)
        WHEN 'tamanho' THEN coalesce(to_jsonb(v_tam), 'null'::jsonb)
        -- [urg r8] titulo da sublinha = titulo efetivo do produto + cor antes do ultimo ' | ' (calculado; nao editavel na filha)
        WHEN 'titulo' THEN coalesce(to_jsonb(public._integracao_titulo_sublinha(v_prod ->> 'titulo', s.cor_nome, s.apelido_nome, v_modo)), 'null'::jsonb)
        ELSE coalesce(v_prod -> c, 'null'::jsonb)
      END);
    END LOOP;
    IF 'ref_sku' = ANY(v_campos) AND nullif(btrim(coalesce(s.sku, '')), '') IS NULL THEN
      v_sem_sku := v_sem_sku + 1;
      IF v_ex_sku IS NULL THEN
        v_ex_sku := coalesce(s.cor_nome, 'sem cor') || ', tam. ' || coalesce(v_tam, s.tamanho_key);
      END IF;
    END IF;
    -- medios R14 sku #3: SKU gravado automatico (nao manual) diferente do PREVISTO (_skus_calc_ref_tipo.sku = o que o
    -- Regerar gravaria; mesma regra do 'muda' do _skus_plano) = falta "SKU desatualizado - Regerar". So conta com o
    -- previsto calculavel (sem falta de sigla/REF) e o gravado preenchido; manual nunca. Muda so faltas/completo - o
    -- retrato (valores, marcador v=2) e o mesmo de antes.
    IF 'ref_sku' = ANY(v_campos) AND nullif(btrim(coalesce(s.sku, '')), '') IS NOT NULL
       AND NOT coalesce(s.manual, false) AND nullif(btrim(coalesce(s.sku_previsto, '')), '') IS NOT NULL
       AND s.sku IS DISTINCT FROM s.sku_previsto THEN
      v_sku_desat := v_sku_desat + 1;
      IF v_ex_desat IS NULL THEN
        v_ex_desat := coalesce(s.cor_nome, 'sem cor') || ', tam. ' || coalesce(v_tam, s.tamanho_key) || ': ' || s.sku || ' -> ' || s.sku_previsto;
      END IF;
    END IF;
    IF 'cor_base' = ANY(v_campos) AND s.cor_nome IS NULL THEN
      v_sem_cor := v_sem_cor + 1;
    END IF;
    IF 'tamanho' = ANY(v_campos) AND v_tam IS NULL THEN
      v_sem_tam := v_sem_tam + 1;
    END IF;
    v_linhas := v_linhas || jsonb_build_array(jsonb_build_object(
      'tipo', 'variante', 'ordem', v_n, 'variante_key', s.variante_key, 'tamanho_key', s.tamanho_key,
      'valores', v_linha, 'fotos', '[]'::jsonb));
    v_meta := v_meta || jsonb_build_array(jsonb_build_object(
      'variante_key', s.variante_key, 'tamanho_key', s.tamanho_key, 'variante_ordem', s.variante_ordem,
      'tamanho_ordem', s.tamanho_ordem, 'cor_nome', s.cor_nome, 'apelido_nome', s.apelido_nome, 'tamanho', v_tam,
      'sku_id', s.sku_id, 'sku', s.sku, 'sku_rev', s.sku_rev, 'manual', coalesce(s.manual, false)));
  END LOOP;

  IF v_n = 0 AND v_campos && ARRAY['ref_sku', 'cor_base', 'cor_apelido', 'tamanho']::text[] THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'variantes', 'texto', 'variantes cor × tamanho'));
  END IF;
  IF v_sem_sku = 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto', '1 variante sem SKU (' || v_ex_sku || ')'));
  ELSIF v_sem_sku > 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sem_sku || ' variantes sem SKU (ex.: ' || v_ex_sku || ')'));
  END IF;
  IF v_sku_desat = 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      '1 SKU desatualizado — Regerar (' || v_ex_desat || ')'));
  ELSIF v_sku_desat > 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sku_desat || ' SKUs desatualizados — Regerar (ex.: ' || v_ex_desat || ')'));
  END IF;
  IF v_sem_cor > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'cor_base', 'texto', v_sem_cor || ' variante(s) sem cor base'));
  END IF;
  IF v_sem_tam > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'tamanho', 'texto', v_sem_tam || ' variante(s) sem tamanho'));
  END IF;
  -- ruling do controlador, revisão T2 Minor #5: "Tamanho em" NULL nunca é assumido como letra em silêncio — vira
  -- falta sempre que tamanho/ref_sku estiver marcado (mesmo v_tipo continuando 'letra' só para montar a matriz acima).
  IF m.tamanho_tipo IS NULL AND v_campos && ARRAY['tamanho', 'ref_sku']::text[] THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'tamanho_tipo', 'texto', 'Tamanho em'));
  END IF;

  -- FOTOS (só se "Foto do Modelo" marcado): modelos.fotos_modelo nas 3 origens (B1b)
  IF 'foto' = ANY(v_campos) THEN
    v_fotos := coalesce(m.fotos_modelo, '{}'::text[]);
    IF cardinality(v_fotos) = 0 THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'foto', 'texto', 'Foto do Modelo'));
    -- Minor #6: além do prefixo <tenant>/, falha fechado em qualquer segmento '..'/'.'/vazio (rejeita '//','/./','/../')
    ELSIF EXISTS (SELECT 1 FROM unnest(v_fotos) AS p(x)
                   WHERE p.x IS NULL OR NOT starts_with(p.x, m.tenant_id::text || '/')
                      OR EXISTS (SELECT 1 FROM unnest(string_to_array(p.x, '/')) AS seg(s) WHERE seg.s IN ('', '.', '..'))) THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'foto', 'texto', 'foto de outra loja'));
    END IF;
  END IF;

  -- conjunto de cores do ESPELHO do comprado (trava das variantes — D11)
  IF m.origem = 'revenda' THEN
    v_chaves := ARRAY(SELECT DISTINCT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id)
                        FROM public.produtos_acabados pa
                        JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
                       WHERE pa.modelo_id = m.id ORDER BY 1);
  ELSIF m.origem = 'importado' THEN
    v_chaves := ARRAY(SELECT DISTINCT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id)
                        FROM public.produtos_importados pi
                        JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
                       WHERE pi.modelo_id = m.id ORDER BY 1);
  END IF;

  -- ruling do controlador, revisão T4 #1 (Important #1, opção b) + re-review A (Important, residual do #1):
  -- 'nome' marcado em produto revenda/importado vira falta quando o nome do card (modelos.nome) diverge do
  -- nome do PRODUTO ESPELHO. O card do Produto Acabado (_salvar_produto_acabado_core) sempre copia
  -- produtos_acabados.nome -> modelos.nome a cada save — se o usuário renomeou só o card no Sheet do
  -- Planejamento, todo save do PA volta a travar com integracao_travado: nome mesmo sem editar nada de fato.
  -- A falta avisa ANTES do marcar (o retrato fica incompleto e marcar recusa) em vez de deixar o produto
  -- travado destravável só por voltar/desfazer. _salvar_produto_importado_core NÃO grava nome/ref em modelos
  -- (confirmado lendo 20260904180000_produto_importado_fixes_review.sql) — mas a checagem entra igual para o
  -- importado por SIMETRIA/robustez a uma mudança futura desse core (o teste cobre só o caso revenda, que é
  -- o alcançável hoje). Re-review A: a comparação tem que ser EXATA como o save do espelho grava e como a
  -- trava (fn_integracao_trava_modelos, NEW.nome IS DISTINCT FROM OLD.nome) compara — SEM btrim. O
  -- _salvar_produto_acabado_core grava `v_nome := nullif(_dados->>'nome','')` (raw, sem trim) direto em
  -- modelos.nome; comparar com btrim aqui deixava passar uma diferença SÓ de espaço ('Blusa ' × 'Blusa'),
  -- que a trava recusaria do mesmo jeito (ela também não faz trim) — o mesmo beco sem saída que a falta foi
  -- criada pra evitar. Fix: `nullif(x,'') IS DISTINCT FROM nullif(y,'')` dos dois lados (raw, não btrim) —
  -- '' e NULL contam como iguais (o mesmo `nullif` que o _core usa), mas qualquer outra diferença, inclusive
  -- só de espaço, vira falta.
  IF 'nome' = ANY(v_campos) THEN
    IF m.origem = 'revenda' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_acabados pa
                  WHERE pa.modelo_id = m.id
                    AND nullif(pa.nome::text, '') IS DISTINCT FROM nullif(m.nome::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'nome',
          'texto', 'Nome diferente do Produto Acabado'));
      END IF;
    ELSIF m.origem = 'importado' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_importados pi
                  WHERE pi.modelo_id = m.id
                    AND nullif(pi.nome::text, '') IS DISTINCT FROM nullif(m.nome::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'nome',
          'texto', 'Nome diferente do Produto Importado'));
      END IF;
    END IF;
  END IF;

  -- ruling do controlador, revisão T5 #2 (Important #1 parte 2, plan-mandated): mesmo padrão da falta de nome
  -- acima, agora para REF — 'ref_sku' marcado e a REF do card diferente da REF do espelho vira falta ANTES do
  -- marcar (o usuário vê e resolve igualando as REFs, em vez de a mão dupla da migration 5 sobrescrever uma REF
  -- em silêncio). Comparação EXATA (nullif dos dois lados, sem btrim) — mesmo estilo da falta de nome. A
  -- reconciliação ÚNICA dos 34 pares já divergentes na cópia (achado da revisão) fica PENDENTE de decisão do
  -- dono — nenhum backfill é feito aqui, só o check daqui pra frente.
  IF 'ref_sku' = ANY(v_campos) THEN
    IF m.origem = 'revenda' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_acabados pa
                  WHERE pa.modelo_id = m.id
                    AND nullif(pa.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku',
          'texto', 'REF diferente do Produto Acabado'));
      END IF;
    ELSIF m.origem = 'importado' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_importados pi
                  WHERE pi.modelo_id = m.id
                    AND nullif(pi.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku',
          'texto', 'REF diferente do Produto Importado'));
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'retrato', jsonb_build_object('v', 5, 'campos', to_jsonb(v_campos),
      'linhas', jsonb_build_array(jsonb_build_object('tipo', 'produto', 'ordem', 0, 'valores', v_prod,
                                                      'fotos', to_jsonb(v_fotos))) || v_linhas),
    'faltas', v_faltas,
    'completo', jsonb_array_length(v_faltas) = 0,
    'variantes_chaves', to_jsonb(v_chaves),
    'meta', v_meta);
END
$function$;

CREATE OR REPLACE FUNCTION public.integracao_marcar(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._integracao_exige(true);
  v_cfg public.integracao_config;
  v_ids uuid[];
  v_id uuid;
  v_custos jsonb;
  v_loja text;
  v_ret jsonb;
  v_ass text;
  v_chaves uuid[];
  v_n integer := 0;
  r record;
BEGIN
  IF jsonb_typeof(_itens) IS DISTINCT FROM 'array' OR jsonb_array_length(_itens) = 0 OR jsonb_array_length(_itens) > 200 THEN
    RAISE EXCEPTION 'Envie de 1 a 200 produtos para integrar.' USING ERRCODE = 'P0001';
  END IF;
  -- Revisão T3 #3 (Minor #3): modelo_id duplicado no payload tornaria o DISTINCT ON abaixo não-determinístico
  -- (2 assinaturas diferentes pro mesmo produto — qual vale?); recusa cedo, ANTES de qualquer trava.
  -- resíduos T7 #6 (T3 C, ruling do controlador): (a) item SEM modelo_id é recusado com mensagem PRÓPRIA, ANTES do
  -- check de duplicata (senão 2 itens sem modelo_id caem no check de baixo com count(DISTINCT NULL)=0, que NUNCA
  -- bate com count(*), e o usuário veria "Produto repetido" para um erro que não é sobre repetição); (b) a
  -- comparação de duplicata agora casta pra uuid ANTES do DISTINCT — um mesmo UUID em caixa alta/baixa
  -- (ex.: 'ABC...' vs 'abc...') tem representação TEXTUAL diferente mas é o MESMO produto; sem o cast, count(DISTINCT
  -- text) contaria os 2 como produtos diferentes e o duplicado passaria batido.
  -- ruling do controlador, revisão T7 #11 (fix round 1, Minor 3): o mesmo check agora recusa também um modelo_id
  -- que NÃO é string (número, objeto, array, jsonb null) e uma string que não tem cara de uuid — ANTES do cast
  -- ::uuid mais abaixo, que doutra forma estouraria 22P02 cru (sem tradução PT). Comportamento ESCOLHIDO (documentado
  -- aqui, não é acidental): o formato aceito é o MESMO que o cast ::uuid do Postgres aceita de fato — 32 hex, com OU
  -- sem os hifens 8-4-4-4-12, opcionalmente entre chaves ('{...}') — não só a grafia canônica com hifens. Uma string
  -- MAIS RESTRITIVA (só a forma com hifens) rejeitaria como "sem modelo_id" um id que o ::uuid abaixo aceitaria de
  -- bom grado, recusando por engano uma requisição válida só por causa da formatação. O count(DISTINCT ...::uuid) e
  -- os JOINs abaixo continuam castando a MESMA string (agora garantidamente aceita pelo cast) — nada muda ali.
  -- ruling do controlador, revisão T7 #12 (fix round 2, re-review round 1 Minor 3): a 1ª versão do regex tinha
  -- \{? e \}? INDEPENDENTES, então uma string com só UMA chave ("{<uuid>" ou "<uuid>}") passava o regex mas o
  -- ::uuid rejeita chaves desbalanceadas — 22P02 cru continuava alcançável nesses 2 casos. Fix: as chaves agora
  -- são um par ATÔMICO — '^(\{H\}|H)$', H = 8-4-4-4-12 hex com hifens opcionais — então só "sem chave nenhuma" ou
  -- "as duas chaves" passam; uma chave sozinha cai no "sem modelo_id" (P0001), nunca chega ao cast.
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                  OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
        FROM jsonb_array_elements(_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista — envie cada produto uma vez só.' USING ERRCODE = 'P0001';
  END IF;
  v_cfg := public._integracao_cfg(v_tenant);
  -- P-75 A: com "Preço de custo" marcado, só integra quem pode VER custos
  IF 'preco_custo' = ANY(v_cfg.campos) AND NOT public._pode_ver_custos() THEN
    RAISE EXCEPTION 'integracao_sem_custo: preco de custo marcado exige ver custos' USING ERRCODE = '42501';
  END IF;
  v_ids := ARRAY(SELECT DISTINCT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(_itens) AS e(x) ORDER BY 1);
  IF (SELECT count(*) FROM public.modelos m WHERE m.id = ANY(v_ids) AND m.tenant_id = v_tenant) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Produto não encontrado nesta loja.' USING ERRCODE = 'P0001';
  END IF;
  -- Revisão T3 #1 (Important #1, plan-mandated): serializa com os gravadores de SKU ANTES do lock de linha em
  -- modelos — mesma chave ('sku_modelo:'||id), MESMO hashtextextended, loop FOREACH (não PERFORM…FROM unnest: o
  -- planner pode avaliar a função volátil do target-list antes do ORDER BY). v_ids já vem ordenado (linha acima),
  -- então 2 marcar em massa concorrentes pedem as travas na MESMA ordem — sem deadlock com eles mesmos nem com os
  -- gravadores de SKU (que travam 1 modelo por vez).
  FOREACH v_id IN ARRAY v_ids LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('sku_modelo:' || v_id::text, 0));
  END LOOP;
  -- trava em ordem estável (2 integrações em massa não se travam mutuamente) e serializa com a edição do card (§9)
  -- N3 (G-plano do plano): FOR NO KEY UPDATE basta (não bloqueia FKs que apontam para modelos)
  PERFORM 1 FROM public.modelos m WHERE m.id = ANY(v_ids) ORDER BY m.id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = ANY(v_ids) ORDER BY ip.modelo_id FOR UPDATE;
  v_custos := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  SELECT t.nome INTO v_loja FROM public.tenants t WHERE t.id = v_tenant;
  FOR r IN
    SELECT DISTINCT ON (m.id) m.id AS modelo_id, e.x ->> 'assinatura' AS assinatura, m.nome AS nome,
           coalesce(ip.estado, 'nao_integravel') AS estado, ip.id AS ip_id,
           (coalesce(m.status_planejamento, '') = 'reprovado'
            OR lower(btrim(coalesce(m.status_desenvolvimento, ''))) = 'reprovado') AS reprovado
      FROM jsonb_array_elements(_itens) AS e(x)
      JOIN public.modelos m ON m.id = (e.x ->> 'modelo_id')::uuid
      LEFT JOIN public.integracao_produtos ip ON ip.modelo_id = m.id
     ORDER BY m.id
  LOOP
    IF r.estado <> 'nao_integravel' THEN
      RAISE EXCEPTION 'integracao_mudou: produto % ja esta %', r.modelo_id, r.estado USING ERRCODE = 'P0409';
    END IF;
    -- ruling do controlador, G-migration fix 1 #G6 (B-M10): reconfere o modulo `criacao` E o modulo da ORIGEM
    -- (produto_acabado/produto_importado), o MESMO predicado base que integracao_salvar reconfere via
    -- _integracao_gates — sem isso, dava pra marcar (e travar) um produto de revenda com o modulo
    -- produto_acabado desligado. Mesma mensagem/ERRCODE do salvar (integracao_sem_permissao: <gate>, 42501).
    -- ruling do controlador, G-migration fix 2 #H3 (A + B-DM-3): a checagem NÃO compara mais o TEXTO do motivo
    -- (frágil — qualquer edição de copy destravaria isto em silêncio). _integracao_gates agora expõe
    -- 'modulo_bloqueado' (chave ASCII estável, true só quando o motivo de base é de módulo) — usa ISSO.
    IF coalesce((public._integracao_gates(r.modelo_id) ->> 'modulo_bloqueado')::boolean, false) THEN
      RAISE EXCEPTION 'integracao_sem_permissao: compartilhado' USING ERRCODE = '42501';
    END IF;
    IF r.reprovado THEN
      RAISE EXCEPTION 'O produto "%" está reprovado e não pode ser integrado.', r.nome USING ERRCODE = 'P0001';
    END IF;
    v_ret := public._integracao_retrato_core(r.modelo_id, v_cfg.campos, v_custos -> r.modelo_id::text);
    v_ass := public._integracao_assinar(v_ret -> 'retrato');
    IF v_ass IS DISTINCT FROM r.assinatura THEN
      RAISE EXCEPTION 'integracao_mudou: produto % mudou desde o resumo', r.modelo_id USING ERRCODE = 'P0409';
    END IF;
    IF NOT (v_ret ->> 'completo')::boolean THEN
      RAISE EXCEPTION 'O produto "%" está incompleto — faltam: %.', r.nome,
        (SELECT string_agg(f.x ->> 'texto', ', ') FROM jsonb_array_elements(v_ret -> 'faltas') AS f(x))
        USING ERRCODE = 'P0001';
    END IF;
    v_chaves := CASE WHEN jsonb_typeof(v_ret -> 'variantes_chaves') = 'array'
                     THEN ARRAY(SELECT k.x::uuid FROM jsonb_array_elements_text(v_ret -> 'variantes_chaves') AS k(x)) END;
    IF r.ip_id IS NULL THEN
      INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos, retrato, assinatura, variantes_chaves,
                                              marcado_por, marcado_em)
      VALUES (v_tenant, r.modelo_id, 'integravel', v_cfg.campos, v_ret -> 'retrato', v_ass, v_chaves, auth.uid(), now());
    ELSE
      UPDATE public.integracao_produtos
         SET estado = 'integravel', campos = v_cfg.campos, retrato = v_ret -> 'retrato', assinatura = v_ass,
             variantes_chaves = v_chaves, marcado_por = auth.uid(), marcado_em = now(), integrado_em = NULL,
             integrado_chave_id = NULL, rev = rev + 1, atualizado_em = now()
       WHERE id = r.ip_id;
    END IF;
    DELETE FROM public.integracao_linhas WHERE modelo_id = r.modelo_id;
    INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, nome, ref_sku, preco_anterior,
      preco_venda, peso, ncm, preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords, metatag,
      comprimento, largura, altura, colecao, categoria_tecido, linha, subcategoria_tecido, aviamentos, fotos)  -- [tecav v1]
    SELECT v_tenant, coalesce(v_loja, ''), r.modelo_id, l.x ->> 'tipo', (l.x ->> 'ordem')::integer,
           l.x -> 'valores' ->> 'nome', l.x -> 'valores' ->> 'ref_sku', l.x -> 'valores' ->> 'preco_anterior',
           l.x -> 'valores' ->> 'preco_venda', l.x -> 'valores' ->> 'peso', l.x -> 'valores' ->> 'ncm',
           l.x -> 'valores' ->> 'preco_custo', l.x -> 'valores' ->> 'cor_base', l.x -> 'valores' ->> 'cor_apelido',
           l.x -> 'valores' ->> 'tamanho', l.x -> 'valores' ->> 'titulo', l.x -> 'valores' ->> 'descricao',
           l.x -> 'valores' ->> 'keywords', l.x -> 'valores' ->> 'metatag', l.x -> 'valores' ->> 'comprimento',
           l.x -> 'valores' ->> 'largura', l.x -> 'valores' ->> 'altura',
           l.x -> 'valores' ->> 'colecao', l.x -> 'valores' ->> 'categoria_tecido', l.x -> 'valores' ->> 'linha',  -- Release I3
           l.x -> 'valores' ->> 'subcategoria_tecido',  -- [tecav v1] texto
           CASE WHEN jsonb_typeof(l.x -> 'valores' -> 'aviamentos') = 'array' THEN l.x -> 'valores' -> 'aviamentos' ELSE NULL END,  -- [tecav v1] array jsonb (so no produto)
           ARRAY(SELECT fo.x FROM jsonb_array_elements_text(coalesce(l.x -> 'fotos', '[]'::jsonb)) AS fo(x))
      FROM jsonb_array_elements(v_ret -> 'retrato' -> 'linhas') AS l(x);
    PERFORM public._integracao_logar(v_tenant, 'integrar', r.modelo_id,
      jsonb_build_object('campos', cardinality(v_cfg.campos),
                         'sublinhas', jsonb_array_length(v_ret -> 'retrato' -> 'linhas') - 1), NULL);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('marcados', v_n);
END
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_extras(uuid)', '6fb2eda6443c6458ba0e4992c083284d'),
      ('public._integracao_layout()', '86e1bbc61d6a4b12734ae2099138f291'),
      ('public._integracao_rotulos()', 'f7a702ba463f2a46242f53e2c07cdcc8'),
      ('public._integracao_valores(integracao_linhas,text[],text[])', '8548d443dd5cd65e6623f67c67bf945d'),
      ('public._integracao_exemplo(text[],integer)', 'cc50096bc74e356b18d901315ffbf288'),
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '6727ce082fb10711c43c146589c19b47'),
      ('public.integracao_marcar(jsonb)', 'da016da49706117fce6e5fdfa715a293'),
      ('public._integracao_padrao()', '7ad6156602797736353c333a8b0cecb0'),
      ('public._integracao_opcionais()', '25c3e6c800150f9338a8ab0140500a07')
    ) AS x(f, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS DISTINCT FROM r.md5 THEN
      RAISE EXCEPTION 'tecav: pos-condicao falhou em % (md5 %)', r.f, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_extras(uuid)'),
      ('public._integracao_layout()'),
      ('public._integracao_rotulos()'),
      ('public._integracao_valores(integracao_linhas,text[],text[])'),
      ('public._integracao_exemplo(text[],integer)'),
      ('public._integracao_retrato_core(uuid,text[],jsonb)'),
      ('public._integracao_padrao()'),
      ('public._integracao_opcionais()')
    ) AS x(f) LOOP
    IF has_function_privilege('anon', r.f, 'EXECUTE') OR has_function_privilege('authenticated', r.f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce((SELECT p.proacl FROM pg_proc p WHERE p.oid = to_regprocedure(r.f)),
                    acldefault('f', (SELECT p.proowner FROM pg_proc p WHERE p.oid = to_regprocedure(r.f))))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
      RAISE EXCEPTION 'tecav: % executavel por PUBLIC/anon/authenticated (inv. 9)', r.f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public.integracao_marcar(jsonb)')
    ) AS x(f) LOOP
    IF has_function_privilege('anon', r.f, 'EXECUTE') OR NOT has_function_privilege('authenticated', r.f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce((SELECT p.proacl FROM pg_proc p WHERE p.oid = to_regprocedure(r.f)),
                    acldefault('f', (SELECT p.proowner FROM pg_proc p WHERE p.oid = to_regprocedure(r.f))))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
      RAISE EXCEPTION 'tecav: ACL inesperada em % (RPC da tela: authenticated sim, anon/PUBLIC nao)', r.f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname = 'subcategoria_tecido' AND NOT a.attisdropped) AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname = 'aviamentos' AND NOT a.attisdropped)) THEN
    RAISE EXCEPTION 'tecav: pos-condicao falhou nas colunas de integracao_linhas' USING ERRCODE = 'P0001';
  END IF;
  IF public._integracao_padrao() IS DISTINCT FROM ARRAY['nome', 'ref_sku', 'preco_anterior', 'preco_venda', 'peso', 'ncm',
       'preco_custo', 'cor_base', 'cor_apelido', 'tamanho', 'titulo', 'descricao', 'keywords', 'metatag', 'comprimento', 'largura',
       'altura', 'colecao', 'categoria_tecido', 'linha', 'subcategoria_tecido']::text[] THEN
    RAISE EXCEPTION 'tecav: pos-condicao falhou em _integracao_padrao() (sub marcada, aviamentos fora)' USING ERRCODE = 'P0001';
  END IF;
  IF public._integracao_opcionais() IS DISTINCT FROM
       ARRAY['colecao', 'categoria_tecido', 'linha', 'subcategoria_tecido', 'aviamentos']::text[] THEN
    RAISE EXCEPTION 'tecav: pos-condicao falhou em _integracao_opcionais()' USING ERRCODE = 'P0001';
  END IF;
  IF NOT ('subcategoria_tecido' = ANY(public._integracao_layout()) AND 'aviamentos' = ANY(public._integracao_layout())) THEN
    RAISE EXCEPTION 'tecav: layout sem as 2 chaves novas' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
