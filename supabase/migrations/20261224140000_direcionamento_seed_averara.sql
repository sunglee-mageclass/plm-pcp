-- Reforma do Direcionamento (T6) - SEED das regras de distribuicao da Ave Rara + parametros da leitura (so a Ave Rara, idempotente).
-- Spec: docs/superpowers/specs/2026-12-07-direcionamento-reforma-design.md (3.8 Seed Ave Rara no deploy).
-- O que faz (so DADOS, 1 linha de tenant_config; sem DDL):
--   tenant_config.direcionamento_regras da Ave Rara = a cadeia (a ORDEM e a prioridade), no shape EXATO de src/lib/direcionamento/tipos.ts:
--     1) E-commerce  -> { tipo:'minimo',    lojas:[E-commerce],        params:{ min:8 } }                 loja principal: guarda 8 por cor e pega a sobra final
--     2) Moema       -> { tipo:'proporcao', lojas:[Moema],            params:{ qtd:2 } }                 grade cheia x2, tudo-ou-nada
--     3) Belo Horizonte+Morumbi -> { tipo:'umportam', lojas:[Belo Horizonte,Morumbi], params:{ qtd:1, soSeTodas:true } } 1 peca de cada tamanho, so se ambas recebem
--        (decisao do dono 08/dez: a "Diamond" do spec = a Loja Belo Horizonte, Diamond Mall BH; resolvida pelo nome "Belo Horizonte")
--     4) Atacado     -> { tipo:'cresce',    lojas:[Atacado],          params:{ teto:16 }, pausada:true }   grades inteiras ate 16, PAUSADA
--   tenant_config.direcionamento_leitura da Ave Rara = { margem:3, limiar:0.08, opcao4x:true }.
-- Lojas: resolvidas por NOME em lojas_direcionamento da Ave Rara (ativas): 1o o nome EXATO (sem caixa), senao a palavra isolada no nome
--   (ex.: 'Moema' acha 'Loja Moema'); precisa dar EXATAMENTE 1 loja, senao a loja nomeada e tratada como ausente.
--   Ausente: a regra que a cita e PULADA (sem erro; NOTICE). Sem a E-commerce (a principal) nenhuma regra e gravada. A leitura e
--   independente das lojas. Tenant: nome 'Ave Rara' (sem caixa/espacos); nenhum = no-op com NOTICE; mais de um = recusa.
-- IDEMPOTENCIA (contrato M3 da T5): a guarda e SO "a coluna ainda esta vazia" ('[]' / '{}') - NUNCA id/ativo dentro das regras: o 1o Salvar do
--   drawer reescreve as regras do zero (normaliza ativo:false -> pausada:true), entao um seed guardado por id/ativo duplicaria ou conflitaria.
--   Reaplicar com a coluna ja preenchida = no-op (a loja pode ter editado; o seed nunca sobrescreve).
-- Trava: so o UPDATE de 1 linha de tenant_config (SELECT ... FOR UPDATE da propria linha); lock_timeout 1500ms. Sem DDL. Banco ANTES do site.
-- Depende de 20261224100000_direcionamento_regras (colunas) e do catalogo de regras ate a T7 (percent_lojas) so por contexto.
-- Volta: supabase/rollback/20261224140000_direcionamento_seed_averara_down.sql (so desfaz se as colunas ainda forem EXATAMENTE o que o seed gravou).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $seed$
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
  IF v_n = 0 THEN
    RAISE NOTICE 'seed_averara: nenhuma loja chamada "%" neste banco - nada a fazer.', c_nome;
    RETURN;
  ELSIF v_n > 1 THEN
    RAISE EXCEPTION 'seed_averara: mais de uma loja chamada "%" (%) - resolva a ambiguidade antes.', c_nome, v_n USING ERRCODE = 'P0001';
  END IF;

  -- trava a linha de config da Ave Rara (le o estado vivo; a guarda e SO "coluna vazia")
  SELECT tc.direcionamento_regras, tc.direcionamento_leitura INTO v_regras_atual, v_leitura_atual
    FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'seed_averara: a Ave Rara nao tem linha em tenant_config - nada a fazer.';
    RETURN;
  END IF;

  -- parametros da leitura: independente das lojas
  IF v_leitura_atual = '{}'::jsonb THEN
    UPDATE public.tenant_config SET direcionamento_leitura = '{"margem": 3, "limiar": 0.08, "opcao4x": true}'::jsonb
     WHERE tenant_id = v_tenant AND direcionamento_leitura = '{}'::jsonb;
  ELSE
    RAISE NOTICE 'seed_averara: direcionamento_leitura ja preenchida - mantida.';
  END IF;

  -- regras: so se a coluna esta vazia
  IF v_regras_atual <> '[]'::jsonb THEN
    RAISE NOTICE 'seed_averara: direcionamento_regras ja preenchida - mantida.';
    RETURN;
  END IF;

  -- resolve as 5 lojas por nome (exato sem caixa; senao palavra isolada; precisa ser unica)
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
    ELSE
      RAISE NOTICE 'seed_averara: loja "%" nao encontrada de forma unica (% candidatas) - regra que a cita sera pulada.', v_chave, v_cnt;
    END IF;
  END LOOP;

  IF NOT (v_ids ? 'E-commerce') THEN
    RAISE NOTICE 'seed_averara: sem a loja principal E-commerce - nenhuma regra gravada.';
    RETURN;
  END IF;

  -- 1) E-commerce: minimo 8 + sobra
  v_regras := v_regras || jsonb_build_array(jsonb_build_object(
    'tipo', 'minimo', 'lojas', jsonb_build_array(v_ids -> 'E-commerce'), 'params', jsonb_build_object('min', 8)));
  -- 2) Moema: grade cheia x2, tudo-ou-nada
  IF v_ids ? 'Moema' THEN
    v_regras := v_regras || jsonb_build_array(jsonb_build_object(
      'tipo', 'proporcao', 'lojas', jsonb_build_array(v_ids -> 'Moema'), 'params', jsonb_build_object('qtd', 2)));
  END IF;
  -- 3) Belo Horizonte + Morumbi: 1 peca por tamanho, so se ambas
  IF v_ids ? 'Belo Horizonte' AND v_ids ? 'Morumbi' THEN
    v_regras := v_regras || jsonb_build_array(jsonb_build_object(
      'tipo', 'umportam', 'lojas', jsonb_build_array(v_ids -> 'Belo Horizonte', v_ids -> 'Morumbi'),
      'params', jsonb_build_object('qtd', 1, 'soSeTodas', true)));
  END IF;
  -- 4) Atacado: encher com grades inteiras ate 16, PAUSADA
  IF v_ids ? 'Atacado' THEN
    v_regras := v_regras || jsonb_build_array(jsonb_build_object(
      'tipo', 'cresce', 'lojas', jsonb_build_array(v_ids -> 'Atacado'), 'params', jsonb_build_object('teto', 16), 'pausada', true));
  END IF;

  UPDATE public.tenant_config SET direcionamento_regras = v_regras
   WHERE tenant_id = v_tenant AND direcionamento_regras = '[]'::jsonb;
  RAISE NOTICE 'seed_averara: % regra(s) gravada(s).', jsonb_array_length(v_regras);
END
$seed$;

COMMIT;
