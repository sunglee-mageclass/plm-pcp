-- Inverso de supabase/migrations/20261224140000_direcionamento_seed_averara.sql (Reforma do Direcionamento T6).
-- Devolve as 2 colunas da Ave Rara a '[]' / '{}' SOMENTE se ainda forem EXATAMENTE o que o seed gravou (a loja pode ter editado no drawer:
-- nesse caso NAO mexe - NOTICE). O que o seed gravaria e RECONSTRUIDO aqui pelas mesmas regras de resolucao de lojas por nome; se alguma
-- loja foi renomeada/apagada depois, a reconstrucao difere e a coluna fica como esta (de proposito: nunca apaga trabalho do dono).
-- A leitura {margem:3, limiar:0.08, opcao4x:true} volta a '{}' so se for exatamente esse objeto (nao depende de lojas).
-- Trava: so UPDATE de 1 linha de tenant_config; lock_timeout 1500ms. Sem DDL.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $down$
DECLARE
  c_nome constant text := 'Ave Rara';
  v_n integer;
  v_tenant uuid;
  v_regras_atual jsonb;
  v_leitura_atual jsonb;
  v_ids jsonb := '{}'::jsonb;
  v_chave text;
  v_cnt integer;
  v_id uuid;
  v_regras jsonb := '[]'::jsonb;
BEGIN
  SELECT count(*), (array_agg(t.id))[1] INTO v_n, v_tenant
    FROM public.tenants t WHERE lower(btrim(t.nome)) = lower(c_nome);
  IF v_n <> 1 THEN
    RAISE NOTICE 'seed_averara_down: % loja(s) chamada(s) "%" - nada a fazer.', v_n, c_nome;
    RETURN;
  END IF;
  SELECT tc.direcionamento_regras, tc.direcionamento_leitura INTO v_regras_atual, v_leitura_atual
    FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_leitura_atual = '{"margem": 3, "limiar": 0.08, "opcao4x": true}'::jsonb THEN
    UPDATE public.tenant_config SET direcionamento_leitura = '{}'::jsonb
     WHERE tenant_id = v_tenant AND direcionamento_leitura = '{"margem": 3, "limiar": 0.08, "opcao4x": true}'::jsonb;
  ELSE
    RAISE NOTICE 'seed_averara_down: direcionamento_leitura difere do seed - mantida.';
  END IF;

  -- reconstroi o que o seed teria gravado (mesma resolucao de lojas da ida)
  FOREACH v_chave IN ARRAY ARRAY['E-commerce', 'Moema', 'Belo Horizonte', 'Morumbi', 'Atacado'] LOOP
    SELECT count(*), (array_agg(l.id))[1] INTO v_cnt, v_id
      FROM public.lojas_direcionamento l
     WHERE l.tenant_id = v_tenant AND l.ativo AND lower(btrim(l.nome)) = lower(v_chave);
    IF v_cnt <> 1 THEN
      SELECT count(*), (array_agg(l.id))[1] INTO v_cnt, v_id
        FROM public.lojas_direcionamento l
       WHERE l.tenant_id = v_tenant AND l.ativo
         AND lower(l.nome) ~ ('(^|[^[:alnum:]])' || lower(v_chave) || '($|[^[:alnum:]])');
    END IF;
    IF v_cnt = 1 THEN
      v_ids := v_ids || jsonb_build_object(v_chave, v_id);
    END IF;
  END LOOP;
  IF NOT (v_ids ? 'E-commerce') THEN
    RAISE NOTICE 'seed_averara_down: nao reconstroi o seed (sem E-commerce) - regras mantidas.';
    RETURN;
  END IF;
  v_regras := v_regras || jsonb_build_array(jsonb_build_object(
    'tipo', 'minimo', 'lojas', jsonb_build_array(v_ids -> 'E-commerce'), 'params', jsonb_build_object('min', 8)));
  IF v_ids ? 'Moema' THEN
    v_regras := v_regras || jsonb_build_array(jsonb_build_object(
      'tipo', 'proporcao', 'lojas', jsonb_build_array(v_ids -> 'Moema'), 'params', jsonb_build_object('qtd', 2)));
  END IF;
  IF v_ids ? 'Belo Horizonte' AND v_ids ? 'Morumbi' THEN
    v_regras := v_regras || jsonb_build_array(jsonb_build_object(
      'tipo', 'umportam', 'lojas', jsonb_build_array(v_ids -> 'Belo Horizonte', v_ids -> 'Morumbi'),
      'params', jsonb_build_object('qtd', 1, 'soSeTodas', true)));
  END IF;
  IF v_ids ? 'Atacado' THEN
    v_regras := v_regras || jsonb_build_array(jsonb_build_object(
      'tipo', 'cresce', 'lojas', jsonb_build_array(v_ids -> 'Atacado'), 'params', jsonb_build_object('teto', 16), 'pausada', true));
  END IF;

  IF v_regras_atual = v_regras THEN
    UPDATE public.tenant_config SET direcionamento_regras = '[]'::jsonb
     WHERE tenant_id = v_tenant AND direcionamento_regras = v_regras;
  ELSE
    RAISE NOTICE 'seed_averara_down: direcionamento_regras difere do seed (editada) - mantida.';
  END IF;
END
$down$;

COMMIT;
