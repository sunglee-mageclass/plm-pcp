-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 2: checagem de LOJA por chave estrangeira em card, produto e variantes (20261231999801).
-- O FURO (conferido na copia local em 27/dez, dentro de ROLLBACK): usuario COMUM da Delight fez UPDATE modelos.linha_id = linha da Ave Rara (que ele nem le)
--   e o gatilho DEFINER do markup copiou o markup 4.84 da linha alheia para o card dele. A FK so confere que o id EXISTE, nao de quem e. Vale para todo
--   cadastro que o card, o produto e as variantes apontam (45 colunas em 5 tabelas), tambem pelos 2 nucleos de salvar produto (R-1).
--   RODADA 1 DA TAREFA 3 (I-1 da revisao): entra tambem a 6a tabela, categorias_produto (1 par: grupo_id -> grupos_produto), que e a ORIGEM do grupo de outra loja que a
--   REF do card lia (a categoria da propria loja apontando para grupo alheio; a RLS de UPDATE da categoria so confere a loja da propria linha). Sao 6 tabelas, 12 gatilhos, 40 pares.
-- O QUE FAZ:
--   (a) funcao de gatilho fn_seg_loja_fk() (DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated): para cada par 'coluna:alvo'
--       em TG_ARGV com valor novo (INSERT, ou coluna mudou, ou a loja da linha mudou) exige o alvo na MESMA loja; senao RAISE 'loja_diferente: <coluna>' (P0001).
--       Id inexistente e de outra loja dao o mesmo erro; loja da linha nula recusa; vale para todo chamador (com ou sem JWT, DEFINER inclusive).
--   (b) em cada uma das 6 tabelas (as 5 acima + categorias_produto), 2 gatilhos: trg_aab_loja_fk_ins (BEFORE INSERT) e trg_aab_loja_fk_upd (BEFORE UPDATE ... WHEN ligado so a essas colunas e ao
--       tenant_id: UPDATE que nao toca em FK nao chama a funcao). Pares e WHEN sao GERADOS de pg_constraint aqui dentro (toda FK de coluna unica cujo alvo tem
--       tenant_id), ordenados por coluna, MENOS as 6 colunas que ja tem gatilho proprio de loja (modelo_id, categoria_tecido_id, material_aviamento_id dos 2 produtos;
--       lista fixa por tabela+coluna): o nome 'aab_loja' dispararia antes de 'pa_'/'pi_' e trocaria o texto dessas 3 recusas antigas (I-3). Ficam 39 pares nas 5 tabelas + 1 em categorias_produto = 40.
--   (c) guardas segb801_*: nome de gatilho ja usado por outra funcao; gatilho proprio ausente (producao e desconhecida); FK que nao aponta para id.
--       Pos-condicao: 12 gatilhos, cobertura = pg_constraint menos as 6 proprias, ACL fechada, e 0 linhas cruzadas nas 40 colunas (a contagem usa
--       IS DISTINCT FROM, nunca <>: alvo com loja nula conta como cruzado, porque o gatilho o recusaria e o Salvar do produto, que regrava todas as variantes, travaria).
-- ORDEM: set_tenant_id_trg < trg_aaa_seg_pagina < trg_aab_loja_fk_* < gatilhos que leem cadastro (markup, ref). Nenhum gatilho BEFORE posterior grava FK (conferido).
-- CASCATA/RESET: reset e exclusao de loja rodam com session_replication_role = replica (gatilho nao dispara), como os outros.
-- TRAVAS / JANELA: CREATE TRIGGER pega SHARE ROW EXCLUSIVE nas 6 tabelas por milissegundos (lock_timeout 3s). Reaplicar nao muda nada (gatilho em dia e pulado).
--   Banco ANTES do site (nao muda o que o site grava com cadastro da propria loja).
--   REAPLICAR depois da ida da 1a versao (so 5 tabelas): cria so o que falta (os 2 gatilhos de categorias_produto); os das outras 5 estao em dia e sao pulados.
--   PASSO 0 DE PRODUCAO: contar linhas ja cruzadas em categorias_produto.grupo_id (SELECT count(*) FROM categorias_produto c JOIN grupos_produto g ON g.id = c.grupo_id WHERE g.tenant_id IS DISTINCT FROM c.tenant_id); a pos-condicao RECUSA se houver.
-- VOLTA: supabase/rollback/20261231999801_seg_b_loja_fk_down.sql (FREIO: a funcao vira passa-direto, gatilhos ficam) e _down_drop.sql (apaga gatilhos e funcao).
-- Como alguem fura esta trava? FK nova numa das 6 tabelas: o anti-drift (seg-b-loja-fk-drift) acusa; tabela filha fora das 6: fica na lista congelada de pendentes;
--   linha antiga: a trava nao revalida, o Passo 0 conta (copia = 0); as 3 colunas de gatilho proprio: o teste exige o gatilho vivo cobrindo a coluna.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_tab text;
  v_g text;
  v_prop record;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['modelos','produtos_acabados','produtos_importados','produto_acabado_variantes','produto_importado_variantes','categorias_produto'] LOOP
    FOREACH v_g IN ARRAY ARRAY['trg_aab_loja_fk_ins', 'trg_aab_loja_fk_upd'] LOOP
      IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || v_tab) AND t.tgname = v_g AND NOT t.tgisinternal)
         AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || v_tab) AND t.tgname = v_g AND NOT t.tgisinternal
                           AND t.tgfoid = to_regprocedure('public.fn_seg_loja_fk()')) THEN
        RAISE EXCEPTION 'segb801_gatilho: % em % ja existe e nao e desta migration - outra frente usou o nome', v_g, v_tab USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END LOOP;
  FOR v_prop IN SELECT * FROM (VALUES
      ('produtos_acabados', 'trg_pa_modelo_tenant', 'modelo_id'),
      ('produtos_acabados', 'trg_pa_cat_material_tenant', 'categoria_tecido_id'),
      ('produtos_acabados', 'trg_pa_cat_material_tenant', 'material_aviamento_id'),
      ('produtos_importados', 'trg_pi_modelo_tenant', 'modelo_id'),
      ('produtos_importados', 'trg_pi_cat_material_tenant', 'categoria_tecido_id'),
      ('produtos_importados', 'trg_pi_cat_material_tenant', 'material_aviamento_id')) AS x(tab, gat, col) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = to_regclass('public.' || v_prop.tab) AND t.tgname = v_prop.gat AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgtype = 23 AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = t.tgrelid AND a.attnum = ANY (t.tgattr::int2[]) AND a.attname = v_prop.col)) THEN
      RAISE EXCEPTION 'segb801_propria_ausente: o gatilho % de % nao esta vivo cobrindo %', v_prop.gat, v_prop.tab, v_prop.col USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_loja_fk()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_novo jsonb;
  v_velho jsonb;
  v_par text;
  v_col text;
  v_alvo text;
  v_val text;
  v_ok boolean;
BEGIN
  -- gatilho BEFORE generico de checagem de loja por chave estrangeira. Cada argumento e um par 'coluna:tabela_alvo'.
  -- Para cada par cuja coluna nao e nula e que e novo (INSERT, valor diferente do antigo ou loja da linha diferente do antigo),
  -- exige que o alvo exista E seja da mesma loja da linha. Id inexistente e id de outra loja dao a MESMA recusa (sem oraculo).
  -- Loja da linha nula tambem recusa (falha fechado). Vale para todo chamador: roda como dono, sem depender da leitura de quem grava.
  v_novo := to_jsonb(NEW);
  IF TG_OP = 'UPDATE' THEN
    v_velho := to_jsonb(OLD);
  END IF;
  FOREACH v_par IN ARRAY TG_ARGV LOOP
    v_col := split_part(v_par, ':', 1);
    v_alvo := split_part(v_par, ':', 2);
    v_val := v_novo ->> v_col;
    IF v_val IS NULL THEN
      CONTINUE;
    END IF;
    IF TG_OP = 'UPDATE'
       AND (v_velho ->> v_col) IS NOT DISTINCT FROM v_val
       AND (v_velho ->> 'tenant_id') IS NOT DISTINCT FROM (v_novo ->> 'tenant_id') THEN
      CONTINUE;
    END IF;
    IF NEW.tenant_id IS NULL THEN
      RAISE EXCEPTION 'loja_diferente: %', v_col USING ERRCODE = 'P0001';
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1 AND tenant_id = $2)', v_alvo)
      INTO v_ok USING v_val::uuid, NEW.tenant_id;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'loja_diferente: %', v_col USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_loja_fk() FROM PUBLIC, anon, authenticated;

DO $gat$
DECLARE
  v_tab text;
  v_trg text;
  v_pares text[];
  v_nid int;
  v_args text;
  v_when text;
  v_exec text;
  v_oid oid;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['modelos','produtos_acabados','produtos_importados','produto_acabado_variantes','produto_importado_variantes','categorias_produto'] LOOP
    SELECT array_agg(a.attname::text || ':' || d.relname::text ORDER BY a.attname),
           count(*) FILTER (WHERE r.attname <> 'id')
      INTO v_pares, v_nid
      FROM pg_constraint k
      JOIN pg_class d ON d.oid = k.confrelid AND d.relnamespace = 'public'::regnamespace
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
      JOIN pg_attribute r ON r.attrelid = k.confrelid AND r.attnum = k.confkey[1]
     WHERE k.contype = 'f' AND k.conrelid = to_regclass('public.' || v_tab) AND array_length(k.conkey, 1) = 1
       AND EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = k.confrelid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
       AND NOT (v_tab IN ('produtos_acabados', 'produtos_importados') AND a.attname IN ('modelo_id', 'categoria_tecido_id', 'material_aviamento_id'));
    IF v_pares IS NULL OR coalesce(v_nid, 0) > 0 THEN
      RAISE EXCEPTION 'segb801_pares: % sem pares ou com FK que nao aponta para id (%)', v_tab, coalesce(v_nid, 0) USING ERRCODE = 'P0001';
    END IF;
    SELECT string_agg(quote_literal(x.p), ', ' ORDER BY x.n),
           string_agg(format('OLD.%1$I IS DISTINCT FROM NEW.%1$I', split_part(x.p, ':', 1)), ' OR ' ORDER BY x.n)
      INTO v_args, v_when
      FROM unnest(v_pares) WITH ORDINALITY AS x(p, n);
    v_exec := 'fn_seg_loja_fk(' || v_args || ')';
    FOREACH v_trg IN ARRAY ARRAY['trg_aab_loja_fk_ins', 'trg_aab_loja_fk_upd'] LOOP
      v_oid := NULL;
      SELECT t.oid INTO v_oid FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || v_tab) AND t.tgname = v_trg AND NOT t.tgisinternal;
      IF v_oid IS NOT NULL THEN
        IF right(pg_get_triggerdef(v_oid), length(v_exec)) = v_exec THEN
          CONTINUE; -- em dia: nao pega trava da tabela de novo
        END IF;
        EXECUTE format('DROP TRIGGER %I ON public.%I', v_trg, v_tab);
      END IF;
      IF v_trg = 'trg_aab_loja_fk_ins' THEN
        EXECUTE format('CREATE TRIGGER %I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_seg_loja_fk(%s)', v_trg, v_tab, v_args);
      ELSE
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW WHEN (OLD.tenant_id IS DISTINCT FROM NEW.tenant_id OR %s) EXECUTE FUNCTION public.fn_seg_loja_fk(%s)',
                       v_trg, v_tab, v_when, v_args);
      END IF;
    END LOOP;
  END LOOP;
END
$gat$;

DO $pos$
DECLARE
  v_tab text;
  v_trg text;
  v_pares text[];
  v_nid int;
  v_args text;
  v_when text;
  v_exec text;
  v_oid oid;
  v_def text;
  v_p text;
  v_n bigint;
  v_cruz text := '';
  v_tot int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_loja_fk()') AND p.prosecdef AND p.proconfig::text = '{search_path=public}' AND md5(p.prosrc) = '237c956e02cba88e73a21061bb645993') THEN
    RAISE EXCEPTION 'segb801_pos: fn_seg_loja_fk nao ficou como esperado (DEFINER, search_path = public, texto)' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_loja_fk()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_loja_fk()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_loja_fk()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb801_pos: fn_seg_loja_fk ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_tab IN ARRAY ARRAY['modelos','produtos_acabados','produtos_importados','produto_acabado_variantes','produto_importado_variantes','categorias_produto'] LOOP
    SELECT array_agg(a.attname::text || ':' || d.relname::text ORDER BY a.attname),
           count(*) FILTER (WHERE r.attname <> 'id')
      INTO v_pares, v_nid
      FROM pg_constraint k
      JOIN pg_class d ON d.oid = k.confrelid AND d.relnamespace = 'public'::regnamespace
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
      JOIN pg_attribute r ON r.attrelid = k.confrelid AND r.attnum = k.confkey[1]
     WHERE k.contype = 'f' AND k.conrelid = to_regclass('public.' || v_tab) AND array_length(k.conkey, 1) = 1
       AND EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = k.confrelid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
       AND NOT (v_tab IN ('produtos_acabados', 'produtos_importados') AND a.attname IN ('modelo_id', 'categoria_tecido_id', 'material_aviamento_id'));
    IF v_pares IS NULL OR coalesce(v_nid, 0) > 0 THEN
      RAISE EXCEPTION 'segb801_pares: % sem pares ou com FK que nao aponta para id (%)', v_tab, coalesce(v_nid, 0) USING ERRCODE = 'P0001';
    END IF;
    SELECT string_agg(quote_literal(x.p), ', ' ORDER BY x.n),
           string_agg(format('OLD.%1$I IS DISTINCT FROM NEW.%1$I', split_part(x.p, ':', 1)), ' OR ' ORDER BY x.n)
      INTO v_args, v_when
      FROM unnest(v_pares) WITH ORDINALITY AS x(p, n);
    v_exec := 'fn_seg_loja_fk(' || v_args || ')';
    FOREACH v_trg IN ARRAY ARRAY['trg_aab_loja_fk_ins', 'trg_aab_loja_fk_upd'] LOOP
      SELECT t.oid INTO v_oid FROM pg_trigger t
       WHERE t.tgrelid = to_regclass('public.' || v_tab) AND t.tgname = v_trg AND NOT t.tgisinternal AND t.tgenabled = 'O'
         AND t.tgfoid = to_regprocedure('public.fn_seg_loja_fk()') AND t.tgtype = CASE WHEN v_trg = 'trg_aab_loja_fk_ins' THEN 7 ELSE 19 END;
      IF v_oid IS NULL THEN
        RAISE EXCEPTION 'segb801_pos: gatilho % de % ausente ou diferente do esperado', v_trg, v_tab USING ERRCODE = 'P0001';
      END IF;
      v_def := pg_get_triggerdef(v_oid);
      IF right(v_def, length(v_exec)) <> v_exec THEN
        RAISE EXCEPTION 'segb801_pos: gatilho % de % nao cobre exatamente os pares das FKs', v_trg, v_tab USING ERRCODE = 'P0001';
      END IF;
      IF v_trg = 'trg_aab_loja_fk_upd' THEN
        FOREACH v_p IN ARRAY v_pares LOOP
          IF position(lower('old.' || split_part(v_p, ':', 1) || ' is distinct from new.' || split_part(v_p, ':', 1)) IN lower(v_def)) = 0 THEN
            RAISE EXCEPTION 'segb801_pos: o WHEN de % em % nao cita %', v_trg, v_tab, split_part(v_p, ':', 1) USING ERRCODE = 'P0001';
          END IF;
        END LOOP;
      END IF;
    END LOOP;
    FOREACH v_p IN ARRAY v_pares LOOP
      v_tot := v_tot + 1;
      EXECUTE format('SELECT count(*) FROM public.%I o JOIN public.%I a ON a.id = o.%I WHERE a.tenant_id IS DISTINCT FROM o.tenant_id',
                     v_tab, split_part(v_p, ':', 2), split_part(v_p, ':', 1)) INTO v_n;
      IF v_n > 0 THEN
        v_cruz := v_cruz || v_tab || '.' || split_part(v_p, ':', 1) || '=' || v_n || ' ';
      END IF;
    END LOOP;
  END LOOP;
  IF v_tot <> 40 THEN
    RAISE EXCEPTION 'segb801_pos: esperava 40 pares e gerou %', v_tot USING ERRCODE = 'P0001';
  END IF;
  IF v_cruz <> '' THEN
    RAISE EXCEPTION 'segb801_linhas_cruzadas: % (linhas que apontam para cadastro de outra loja ou de loja nula; corrija antes)', v_cruz USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
