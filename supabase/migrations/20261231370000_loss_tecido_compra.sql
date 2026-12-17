-- LOSS do tecido no Plan. Tecido (Deploy A, 17/dez/2026) - T1+T2: a FONTE UNICA da conta de metros de tecido em SQL (helper) e a NECESSIDADE por variante com 2 ramos. Desenho: docs/superpowers/specs/2026-12-17-loss-tecido-design.md (3.1, 3.2, 6 e 9).
-- [VERSAO 2 de 3 deste MESMO arquivo: helper + necessidade. A T3 acrescenta a previa do pedido (_plan_tecido_previa_pedido_core); o gerador fora do git regenera este arquivo e o _down a cada tarefa. Ainda NAO aplicada na copia nem em producao.]
-- O QUE FAZ (1 CREATE FUNCTION NOVO + 1 CREATE OR REPLACE; nenhum dado muda ao aplicar; assinatura, retorno, ACL e atributos da funcao antiga IGUAIS):
--   1) public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric) RETURNS numeric - LANGUAGE sql IMMUTABLE, SET search_path = public (nao e STRICT, nao e DEFINER):
--      coalesce(_consumo,0) * (1 + coalesce(_loss,0)/100.0) * coalesce(_grade,0) * coalesce(_mult,1), SEM arredondar (a previa do pedido arredonda o deficit a 4 casas, como hoje).
--      Espelho TS: metrosVariante (src/lib/plan-tecido/calc.ts). Anti-drift SQL x TS: tests/fixtures/loss-tecido-casos.ts (tests/unit/plan-tecido-loss.test.ts e tests/integration/loss-tecido.test.ts).
--      EXECUTE revogado de PUBLIC/anon/authenticated = o padrao da _custo_linha (20261019300000): quem a chama sao as funcoes DEFINER (donas: postgres).
--   2) public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) (a necessidade por artigo x variante que a previa do pedido e o resto leem): agora UNION ALL de 2 RAMOS, agregado por (artigo, variante):
--      (a) vaga NAO cortada - ou cortada SEM nenhuma cor com metragem_enviada > 0 (regra do dono, 17/dez, 06h12: segue na conta do plano ate a enviada existir): os joins e filtros de sempre
--          (reprovado sai, salvo se cortado; vaga sem card conta; _slot_ids) com m = o helper(consumo, perda do material, grade da variante, multiplicador) = a PERDA entra na compra;
--      (b) vaga CORTADA com alguma cor enviada: ignora o plano e conta o que o CAD ENVIOU ao corte, por cor da Explosao (cad_tecido_variantes.metragem_enviada > 0 e variante_tecido_id nao nulo),
--          com o artigo REAL da variante; sem perda e sem multiplicador (a enviada ja e o total; inclui o deficit de corte); a cor da Explosao fora do BOM da vaga tambem conta.
--      Os 2 ramos sao disjuntos por vaga: o `not exists` do ramo (a) usa o MESMO seletor do ramo (b). Medido na copia (Ave Rara, RESORT 27, 17/dez): necessidade 97.417,25 -> 101.336,34 m.
--      Quem consome (intocados): _plan_tecido_previa_pedido_core (3 pontos; a T3 o altera), _plan_tecido_fazer_pedido_core, G5 (selecao por card); assinatura/retorno/ACL IGUAIS.
-- GUARDA (idempotente: aplicar de novo e no-op): o helper AUSENTE ou no DEPOIS; a necessidade no ANTES (o texto vivo antes da 370000) ou no DEPOIS; outro texto = P0001 `loss370_fn` e nada muda.
-- POS-CONDICAO (`loss370_pos`): md5 DEPOIS do helper (dono postgres, 1 assinatura, sem EXECUTE para PUBLIC/anon/authenticated) e da necessidade (ACL/atributos IGUAIS aos de antes, 1 assinatura por nome,
--   o texto novo cita metragem_enviada e o helper).
-- TRAVAS: so catalogo (CREATE FUNCTION / CREATE OR REPLACE FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a QUALQUER hora.
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A, DEPOIS da 350000 (... 340000 -> 350000 -> 370000 -> SITE). Site velho + banco novo: a necessidade ja vem com a perda e a enviada; o resto do site velho segue como antes.
-- VOLTA (LIFO; o SITE volta PRIMEIRO): SITE -> 20261231370000_loss_tecido_compra_down (devolve a necessidade ao texto de antes e apaga o helper SO se nenhuma funcao de public o cita; senao P0001 `loss370_down`)
--   ANTES do 20261231350000_e1_plano_deriva_todos_down. Nenhum dado muda (ida ou volta).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Gerada por script fora do git; os md5 DEPOIS foram PROVADOS aplicando numa txn revertida.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 05c54db352c3d4551a3bd06f57bfb682
--   public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])
--     ANTES  825a4b1b1cca8e3309f10b272fc8c76d (= o DEPOIS da 20261025400000_plan_tecido_reprovado)
--     DEPOIS 0e690be450a59e108ec95f8aacfac862
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: o helper ausente ou no DEPOIS; a necessidade no ANTES ou no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)')));
  IF v IS NOT NULL AND v IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
    RAISE EXCEPTION 'loss370_fn: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) com texto inesperado (md5 %) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')));
  IF v IS DISTINCT FROM '825a4b1b1cca8e3309f10b272fc8c76d' AND v IS DISTINCT FROM '0e690be450a59e108ec95f8aacfac862' THEN
    RAISE EXCEPTION 'loss370_fn: public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) com texto inesperado (md5 %) - nao sobrescrevo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- ACL/atributos da necessidade de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.loss370_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
                                           FROM pg_proc p WHERE p.oid = to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')), true);
END
$guarda$;

-- ======================================================================================================================================
-- 1) O HELPER (funcao NOVA) + o REVOKE dos 3 (inv. 9) - ANTES da necessidade, que o chama
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- [loss-tecido T1] FONTE UNICA da conta de metros de tecido: consumo x (1 + perda/100) x grade x multiplicador, SEM arredondar
  -- (a previa do pedido arredonda o deficit a 4 casas). Espelho TS: metrosVariante (src/lib/plan-tecido/calc.ts). Nulo: consumo/perda/grade = 0, multiplicador = 1.
  SELECT coalesce(_consumo,0) * (1 + coalesce(_loss,0)/100.0) * coalesce(_grade,0) * coalesce(_mult,1);
$function$;

REVOKE EXECUTE ON FUNCTION public._plan_tecido_metros_variante(numeric, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 2) A NECESSIDADE POR VARIANTE com os 2 ramos (CREATE OR REPLACE: a ACL e os atributos ficam)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._plan_tecido_nec_variante_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(artigo_id uuid, variante_tecido_id uuid, nec_m numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- [loss-tecido T2] Necessidade de tecido por (artigo, variante) com 2 RAMOS (a fonte unica da conta de metros e o helper _plan_tecido_metros_variante):
  --  (a) vaga NAO cortada, ou cortada SEM nenhuma cor com metragem_enviada > 0 (regra do dono, 17/dez): a conta do plano com a PERDA (loss) = consumo x (1 + perda/100) x grade x multiplicador.
  --  (b) vaga CORTADA com alguma cor enviada (metragem_enviada > 0): ignora o plano e conta o que o CAD ENVIOU ao corte, por cor da Explosao (a enviada ja e o total: sem perda, sem multiplicador).
  -- Os 2 ramos sao disjuntos por vaga (o not exists do ramo a e o seletor do ramo b); filtro de _slot_ids nos dois; agrega por (artigo, variante).
  select x.artigo_id, x.variante_tecido_id, sum(x.m)::numeric as nec_m
  from (
    -- (a) os joins e filtros de sempre (reprovado sai, salvo se cortado; vaga sem card conta; _slot_ids)
    select coalesce(vt.artigo_id, mt.artigo_id) as artigo_id, vv.variante_tecido_id,
           public._plan_tecido_metros_variante(mt.consumo, mt.loss_percent, vv.grade_total, vv.multiplicador) as m
    from plan_tecido p
    join plan_tecido_subcolecoes s on s.plan_id = p.id
    join plan_tecido_linhas l on l.sub_id = s.id
    join plan_tecido_slots sl on sl.linha_ref_id = l.id  -- flag usar_estoque APOSENTADO (17/ago): TODO card entra na necessidade; cobertura por vinculo abate
    left join modelos mo on mo.id = sl.modelo_id  -- [medios R15b P-198 A] card REPROVADO fica na vaga mas nao conta na necessidade
    join plan_tecido_materiais mt on mt.slot_id = sl.id
    join plan_tecido_variantes vv on vv.material_id = mt.id
    left join variantes_tecido vt on vt.id = vv.variante_tecido_id  -- artigo REAL da variante (raiz do fix de 20260802140000)
    where p.colecao_id = _colecao_id and p.tenant_id = _tenant
      and (_slot_ids is null or sl.id = any(_slot_ids))  -- [G5] filtro por selecao de cards; NULL = colecao inteira
      and vv.variante_tecido_id is not null
      -- reprovado (no Dev OU no Planejamento) sai, SALVO se ja foi enviado ao corte (consumo fisico real); vaga sem card conta
      and not ((lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(mo.status_planejamento,'')) = 'reprovado')
           and not exists (select 1 from cad cc where cc.modelo_id = mo.id and cc.enviado_corte))
      and coalesce(vt.artigo_id, mt.artigo_id) is not null
      -- so sai do ramo (a) quando o card ja foi cortado E alguma cor tem metragem enviada > 0 (vai para o ramo b); cortado sem nenhuma enviada fica aqui
      and not exists (select 1
                        from cad c
                        join cad_tecidos ct on ct.cad_id = c.id
                        join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id
                       where c.modelo_id = sl.modelo_id and c.enviado_corte
                         and ctv.metragem_enviada > 0 and ctv.variante_tecido_id is not null)
    union all
    -- (b) card CORTADO: a metragem ENVIADA ao corte por cor da Explosao (cad_tecido_variantes), com o artigo REAL da variante; reprovado cortado entra, como sempre
    select vt.artigo_id as artigo_id, ctv.variante_tecido_id, ctv.metragem_enviada as m
    from plan_tecido p
    join plan_tecido_subcolecoes s on s.plan_id = p.id
    join plan_tecido_linhas l on l.sub_id = s.id
    join plan_tecido_slots sl on sl.linha_ref_id = l.id
    join cad c on c.modelo_id = sl.modelo_id and c.enviado_corte
    join cad_tecidos ct on ct.cad_id = c.id
    join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id and ctv.metragem_enviada > 0 and ctv.variante_tecido_id is not null
    join variantes_tecido vt on vt.id = ctv.variante_tecido_id
    where p.colecao_id = _colecao_id and p.tenant_id = _tenant
      and (_slot_ids is null or sl.id = any(_slot_ids))
      and vt.artigo_id is not null
  ) x
  group by 1, 2;
$function$;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS das 2, dono postgres, 1 assinatura por nome, ACL/atributos da necessidade iguais aos de antes, o texto novo cita o que a migration traz
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_oid oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
  v_nec oid := to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])');
BEGIN
  IF v_oid IS NULL OR md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
    RAISE EXCEPTION 'loss370_pos: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) nao ficou no DEPOIS esperado (05c54db352c3d4551a3bd06f57bfb682)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT p.proowner::regrole::text FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'loss370_pos: o helper tem de ser do postgres (as funcoes DEFINER que o chamam sao do postgres)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_plan_tecido_metros_variante') <> 1 THEN
    RAISE EXCEPTION 'loss370_pos: sobrecarga inesperada do helper' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', v_oid, 'EXECUTE') OR has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'loss370_pos: o helper ficou com EXECUTE para PUBLIC/anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF v_nec IS NULL OR md5(pg_get_functiondef(v_nec)) IS DISTINCT FROM '0e690be450a59e108ec95f8aacfac862' THEN
    RAISE EXCEPTION 'loss370_pos: public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) nao ficou no DEPOIS esperado (0e690be450a59e108ec95f8aacfac862)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
        FROM pg_proc p WHERE p.oid = v_nec) IS DISTINCT FROM current_setting('app.loss370_antes', true) THEN
    RAISE EXCEPTION 'loss370_pos: ACL/atributos da necessidade mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_plan_tecido_nec_variante_core') <> 1 THEN
    RAISE EXCEPTION 'loss370_pos: sobrecarga inesperada da necessidade' USING ERRCODE = 'P0001';
  END IF;
  IF strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = v_nec), 'metragem_enviada') = 0
     OR strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = v_nec), '_plan_tecido_metros_variante') = 0 THEN
    RAISE EXCEPTION 'loss370_pos: o texto novo da necessidade nao cita metragem_enviada / o helper' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
