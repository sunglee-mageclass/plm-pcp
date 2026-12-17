-- Inverso de supabase/migrations/20261231370000_loss_tecido_compra.sql (LOSS do tecido no Plan. Tecido, Deploy A) - [VERSAO 2: helper + necessidade; a T3 acrescenta a devolucao da previa do pedido].
-- O QUE FAZ: (1) devolve public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) ao texto de ANTES (md5 825a4b1b1cca8e3309f10b272fc8c76d = o DEPOIS da 20261025400000_plan_tecido_reprovado): a necessidade volta a ser a conta do plano
-- SEM perda e SEM a metragem enviada; (2) apaga public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) (DROP FUNCTION sem CASCADE). Nenhum DADO e tocado (so catalogo).
-- Guarda (`loss370_down`, P0001, nada muda): a necessidade no DEPOIS da ida OU no ANTES (idempotente); o helper AUSENTE ou no DEPOIS da ida (md5); e NENHUMA outra funcao de public cita o nome do helper no texto (prosrc,
--   inclusive comentarios) depois da devolucao da necessidade - desfaca antes quem o chama (a LIFO manda: as funcoes que o usam voltam ao texto de antes ANTES de o helper cair).
--   Pos-condicao: necessidade no ANTES com ACL/atributos iguais aos de antes; o helper nao existe mais.
-- LIFO: roda DEPOIS do SITE e ANTES do 20261231350000_e1_plano_deriva_todos_down. So catalogo: nenhuma trava de tabela; nada em auth/storage/realtime; qualquer hora.
-- O texto de ANTES da necessidade vai byte a byte (os acentos dos comentarios dele fazem parte do md5).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- 0) GUARDA
DO $guarda$
DECLARE
  v text;
  v_h oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')));
  IF v IS DISTINCT FROM '825a4b1b1cca8e3309f10b272fc8c76d' AND v IS DISTINCT FROM '0e690be450a59e108ec95f8aacfac862' THEN
    RAISE EXCEPTION 'loss370_down: public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF v_h IS NOT NULL THEN
    v := md5(pg_get_functiondef(v_h));
    IF v IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
      RAISE EXCEPTION 'loss370_down: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- ACL/atributos da necessidade de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.loss370_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
                                           FROM pg_proc p WHERE p.oid = to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')), true);
END
$guarda$;

-- 1) A NECESSIDADE volta ao texto de ANTES (primeiro: e ela que cita o helper)
CREATE OR REPLACE FUNCTION public._plan_tecido_nec_variante_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(artigo_id uuid, variante_tecido_id uuid, nec_m numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(vt.artigo_id, mt.artigo_id) as artigo_id, vv.variante_tecido_id,
         sum(coalesce(mt.consumo,0) * coalesce(vv.grade_total,0) * coalesce(vv.multiplicador,1))::numeric as nec_m
  from plan_tecido p
  join plan_tecido_subcolecoes s on s.plan_id = p.id
  join plan_tecido_linhas l on l.sub_id = s.id
  join plan_tecido_slots sl on sl.linha_ref_id = l.id  -- flag usar_estoque APOSENTADO (17/ago): TODO card entra na necessidade; cobertura por vínculo abate
  left join modelos mo on mo.id = sl.modelo_id  -- [medios R15b P-198 A] card REPROVADO fica na vaga mas nao conta na necessidade
  join plan_tecido_materiais mt on mt.slot_id = sl.id
  join plan_tecido_variantes vv on vv.material_id = mt.id
  left join variantes_tecido vt on vt.id = vv.variante_tecido_id  -- artigo REAL da variante (raiz do fix de 20260802140000)
  where p.colecao_id = _colecao_id and p.tenant_id = _tenant
    and (_slot_ids is null or sl.id = any(_slot_ids))  -- [G5] filtro por seleção de cards; NULL = coleção inteira (comportamento de hoje)
    and vv.variante_tecido_id is not null
    -- [medios R15b P-198 A + P-213 A + fix1 M2] reprovado (no Dev OU no Planejamento) sai, SALVO se ja foi enviado ao
    -- corte (consumo fisico real) - mesma regra da reserva do _estoque_tecido_core; vaga sem card conta
    and not ((lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(mo.status_planejamento,'')) = 'reprovado')
         and not exists (select 1 from cad cc where cc.modelo_id = mo.id and cc.enviado_corte))
    and coalesce(vt.artigo_id, mt.artigo_id) is not null
  group by coalesce(vt.artigo_id, mt.artigo_id), vv.variante_tecido_id;
$function$;

-- 2) O HELPER cai (so se ninguem mais de public o cita) + pos-condicoes
DO $down$
DECLARE
  v_oid oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
  v_nec oid := to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])');
  n integer;
  nomes text;
BEGIN
  IF v_oid IS NOT NULL THEN
    SELECT count(*), string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO n, nomes
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid AND strpos(p.prosrc, '_plan_tecido_metros_variante') > 0;
    IF n > 0 THEN
      RAISE EXCEPTION 'loss370_down: o helper ainda e citado por % funcao(oes) de public (%) - desfaca-as antes', n, nomes USING ERRCODE = 'P0001';
    END IF;
    DROP FUNCTION public._plan_tecido_metros_variante(numeric, numeric, numeric, numeric);
  END IF;
  IF to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)') IS NOT NULL THEN
    RAISE EXCEPTION 'loss370_down: o helper nao foi apagado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(v_nec)) IS DISTINCT FROM '825a4b1b1cca8e3309f10b272fc8c76d' THEN
    RAISE EXCEPTION 'loss370_down: a necessidade nao voltou ao ANTES esperado (825a4b1b1cca8e3309f10b272fc8c76d)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
        FROM pg_proc p WHERE p.oid = v_nec) IS DISTINCT FROM current_setting('app.loss370_antes', true) THEN
    RAISE EXCEPTION 'loss370_down: ACL/atributos da necessidade mudaram' USING ERRCODE = 'P0001';
  END IF;
END
$down$;

NOTIFY pgrst, 'reload schema';

COMMIT;
