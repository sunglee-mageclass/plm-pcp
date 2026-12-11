-- Inverso (NEUTRO) de supabase/migrations/20261230100000_lancamento_opcoes.sql (Lancamento configuravel em Cadastro > Atributos).
-- GERADO por .superpowers/sdd/2026-12-11-lancamentos-atributo/mig/gen.py (nunca editar a mao).
-- O que faz: (1) _seed_tenant_defaults volta ao texto de ANTES (md5 68fa8c350f62838d7c367d0cfae89997): loja nova/reset_loja deixam de semear 1..5;
--   (2) as 3 RPCs viram NEUTRAS - lancamento_opcao_salvar e lancamento_opcao_excluir RECUSAM (P0001 'lancamento_opcoes_desativado'),
--   lancamento_opcoes_uso devolve vazio (no-op). A TABELA lancamento_opcoes, as 2 auxiliares (_lancamento_*_core) e os dados FICAM (sem DROP):
--   quem ja gravou nome/numero nao perde nada, e reaplicar a ida volta a funcionar. O DROP e o 20261230100000_lancamento_opcoes_down_drop.sql.
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio neutro/ANTES, idempotente); recusa se outra frente mexeu nos textos.
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- Ordem (LIFO): SITE primeiro (o card de Atributos chama as RPCs), depois este arquivo, ANTES de 20261007100000_integracao_1_tabelas_down.sql
-- (que fixa o md5 do seed). Site novo + banco neutro: salvar/excluir dao erro (o card avisa), a lista cai no padrao 1..5.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._seed_tenant_defaults(uuid)')));
  IF v IS NULL OR v NOT IN ('68fa8c350f62838d7c367d0cfae89997', 'eb4068c29d4bbf3712526cbb8491019c') THEN
    RAISE EXCEPTION 'lancamento_opcoes_down: _seed_tenant_defaults com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.lancamento_opcao_salvar(uuid,text)', 'e8eb1b39392f289e497faaf59ebe6cc8', 'c356c9a89e5dd2acb14b5e98f8bf14ec'),
      ('public.lancamento_opcao_excluir(uuid)', '080ad775363daab8ee22d0db977a8766', '9fdd0e681e5d73ea7d9f52191c705779'),
      ('public.lancamento_opcoes_uso()', '4cf392746cc022ea2419c062bbb54f69', 'c6c4676fb346c9fc291f0ba4f453485e')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'lancamento_opcoes_down: % ausente - a ida nao esta aplicada', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.depois, r.neutro) THEN
      RAISE EXCEPTION 'lancamento_opcoes_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- (1) seed: texto de ANTES
CREATE OR REPLACE FUNCTION public._seed_tenant_defaults(_tid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.tenant_config (tenant_id) VALUES (_tid)
  ON CONFLICT (tenant_id) DO NOTHING;

  INSERT INTO public.categorias_terceirizado (tenant_id, nome, ordem) VALUES
    (_tid, 'Corte', 0), (_tid, 'Oficina', 1), (_tid, 'PL', 2)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- 12 meses FIXOS (ordem 1..12) — a UI não deixa criar (atributo `fixed`), então precisam
  -- existir sempre; senão o dropdown de Mês (Planejamento/CAD/CQ/OTB/Lançamentos) fica vazio.
  INSERT INTO public.meses (tenant_id, mes, ordem) VALUES
    (_tid, 'Janeiro', 1), (_tid, 'Fevereiro', 2), (_tid, 'Março', 3),
    (_tid, 'Abril', 4), (_tid, 'Maio', 5), (_tid, 'Junho', 6),
    (_tid, 'Julho', 7), (_tid, 'Agosto', 8), (_tid, 'Setembro', 9),
    (_tid, 'Outubro', 10), (_tid, 'Novembro', 11), (_tid, 'Dezembro', 12)
  ON CONFLICT (tenant_id, mes) DO NOTHING;

  -- Ano corrente + próximo, p/ a loja já posicionar modelos no calendário ao abrir/resetar.
  INSERT INTO public.anos (tenant_id, ano) VALUES
    (_tid, EXTRACT(YEAR FROM CURRENT_DATE)::int::text),
    (_tid, (EXTRACT(YEAR FROM CURRENT_DATE)::int + 1)::text)
  ON CONFLICT (tenant_id, ano) DO NOTHING;

  -- Lojas do Direcionamento: E-commerce (padrão) + Loja Física — renomeáveis depois.
  INSERT INTO public.lojas_direcionamento (tenant_id, nome, ativo, is_default, ordem) VALUES
    (_tid, 'E-commerce', true, true, 1),
    (_tid, 'Loja Física', true, false, 2)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- Categorias de fornecedor fixas (Aviamento/Insumo/Produto Acabado/Tecido/Produto Importado).
  INSERT INTO public.categorias_fornecedor (tenant_id, nome, fixa) VALUES
    (_tid, 'Aviamento', true),
    (_tid, 'Insumo', true),
    (_tid, 'Produto Acabado', true),
    (_tid, 'Tecido', true),
    (_tid, 'Produto Importado', true)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- 7º BLOCO (D2): tipos de insumo iniciais — Cartão/Croqui/Etiqueta (protegido: não excluíveis).
  INSERT INTO public.tipos_insumo (tenant_id, nome, protegido) VALUES
    (_tid, 'Cartão', true),
    (_tid, 'Croqui', true),
    (_tid, 'Etiqueta', true)
  ON CONFLICT (tenant_id, nome) DO NOTHING;

  -- [integracao v1] Integração + API (set/2026): a config nasce com o padrão (campos do layout #1-#17 marcados, Foto
  -- desmarcada — P-83 A). reset_loja e a criação de loja passam por aqui (N9/n6).
  INSERT INTO public.integracao_config (tenant_id) VALUES (_tid)
  ON CONFLICT (tenant_id) DO NOTHING;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public._seed_tenant_defaults(uuid) FROM PUBLIC, anon, authenticated;

-- (2) RPCs neutras (assinatura, DEFINER, search_path e ACL preservados)
CREATE OR REPLACE FUNCTION public.lancamento_opcao_salvar(_id uuid, _nome text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'lancamento_opcoes_desativado' USING ERRCODE = 'P0001';
END;
$function$;

CREATE OR REPLACE FUNCTION public.lancamento_opcao_excluir(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'lancamento_opcoes_desativado' USING ERRCODE = 'P0001';
END;
$function$;

CREATE OR REPLACE FUNCTION public.lancamento_opcoes_uso()
 RETURNS TABLE(numero integer, qtd bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN;
END;
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._seed_tenant_defaults(uuid)'))) IS DISTINCT FROM '68fa8c350f62838d7c367d0cfae89997' THEN
    RAISE EXCEPTION 'lancamento_opcoes_down: pos-condicao falhou em _seed_tenant_defaults (esperado 68fa8c350f62838d7c367d0cfae89997)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.lancamento_opcao_salvar(uuid,text)'))) IS DISTINCT FROM 'c356c9a89e5dd2acb14b5e98f8bf14ec'
     OR md5(pg_get_functiondef(to_regprocedure('public.lancamento_opcao_excluir(uuid)'))) IS DISTINCT FROM '9fdd0e681e5d73ea7d9f52191c705779'
     OR md5(pg_get_functiondef(to_regprocedure('public.lancamento_opcoes_uso()'))) IS DISTINCT FROM 'c6c4676fb346c9fc291f0ba4f453485e' THEN
    RAISE EXCEPTION 'lancamento_opcoes_down: pos-condicao falhou nas RPCs neutras' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.lancamento_opcao_salvar(uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.lancamento_opcao_excluir(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.lancamento_opcoes_uso()', 'EXECUTE') OR has_function_privilege('anon', 'public._seed_tenant_defaults(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._seed_tenant_defaults(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'lancamento_opcoes_down: pos-condicao falhou na ACL' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
