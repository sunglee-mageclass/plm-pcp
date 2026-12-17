-- LOSS do tecido no Plan. Tecido (Deploy A, 17/dez/2026) - a FONTE UNICA da conta de metros de tecido em SQL (helper), a NECESSIDADE por variante com 2 ramos e a PREVIA do pedido com o credito do card cortado.
-- Desenho: docs/superpowers/specs/2026-12-17-loss-tecido-design.md (3.1, 3.2, 3.3, 6 e 9). Gerada por script fora do git (os 3 textos DEPOIS foram PROVADOS aplicando numa txn revertida). Ainda NAO aplicada em producao.
-- O QUE FAZ (1 CREATE FUNCTION NOVO + 2 CREATE OR REPLACE; nenhum dado muda ao aplicar; assinatura, retorno, ACL e atributos das funcoes antigas IGUAIS):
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
--   3) public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[]) (a previa do "Fazer pedido" / A comprar): herda os 2 ramos pela necessidade (necessidade, nonsel, owner_nec) e ganha:
--      - CTE `cortado` (depois de oc_link, de que depende): o que os cards CORTADOS da selecao (so vagas com alguma cor enviada) ja baixaram de estoque_tecido_baixas, por (artigo, variante):
--        baixado_m = tudo; credito_m = so a baixa cuja fonte a PEDIDA BRUTA da OC nao cobre (item de ROLO, OC FORA do oc_link, ou em oc_link SEM uso real = aplicada pura). OC normal propria/has_card = credito 0;
--        ROLO separado de uma OC que ja cobre a colecao (origem propria ou has_card no oc_link) tambem = credito 0 (a pedida bruta da origem ja contem os metros do rolo; o MESMO not exists do rolo_supply).
--        [RF-3] baixa sem item de OC entra em baixado_m, credito 0 (hoje inalcancavel: oc_tecido_item_id e NOT NULL). O deficit_m desconta `credito_m`; as duas somas viajam na cobertura (cortado_baixado_m/cortado_credito_m).
--      - CTE `cortado_nonsel`: a mesma conta para os slots NAO selecionados (vazia com _slot_ids NULL); `nonsel_net = greatest(0, nec dos nao selecionados - credito deles)` antes de abater o pool proprio [RF-5].
--      - `outras_col` (so exibicao: "i" das outras colecoes) em 2 ramos como a necessidade (perda + enviada), mantendo o `papel` (no ramo b, 'substituto' = a variante e de artigo diferente do que o corte usou).
--      - `nec_m` sai com 4 casas SO na saida da previa (cobertura/fornecedores/outras_colecoes): o helper nao arredonda (sem isto sairia com ~24 casas) e o deficit_m ja era round(,4); o calculo usa a nec crua.
--      INTOCADOS: estoque_m, fisico_m, recebido_m, prev_receb_m, reserva_outras_m, qtd (ceil/10 m, /5 kg), fornecedores, sem_fornecedor, bloqueios. Medido (RESORT 27): deficit 29.247,66 -> 30.667,07; credito novo 427,22 m (4 baixas FIFO em rolos fora do oc_link).
--      Quem consome (intocados): _plan_tecido_fazer_pedido_core (recebe `qtd` do cliente) e G5 (selecao por card).
-- GUARDA (idempotente: aplicar de novo e no-op): o helper AUSENTE ou no DEPOIS; a necessidade e a previa no ANTES (o texto vivo antes da 370000) ou no DEPOIS; outro texto = P0001 `loss370_fn` e nada muda.
-- POS-CONDICAO (`loss370_pos`): md5 DEPOIS das 3 funcoes (helper: dono postgres, 1 assinatura, sem EXECUTE para PUBLIC/anon/authenticated; necessidade e previa: ACL/atributos IGUAIS aos de antes, 1 assinatura por nome),
--   o texto novo da necessidade cita metragem_enviada e o helper e o da previa cita cortado_credito_m e o helper.
-- TRAVAS: so catalogo (CREATE FUNCTION / CREATE OR REPLACE FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a QUALQUER hora.
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A, DEPOIS da 350000 (... 340000 -> 350000 -> 370000 -> SITE). Site velho + banco novo: a necessidade/previa ja vem com a perda, a enviada e o credito; o "a comprar ao vivo"
--   do site velho subestima (nec viva sem perda x deficit_m com perda) ate recarregar; as chaves novas da cobertura sao ignoradas.
-- VOLTA (LIFO; o SITE volta PRIMEIRO): SITE -> 20261231370000_loss_tecido_compra_down (devolve a necessidade e a previa ao texto de antes e apaga o helper SO se nenhuma outra funcao de public o cita; senao P0001 `loss370_down`)
--   -> 20261231350000_e1_plano_deriva_todos_down -> ... Nenhum dado muda (ida ou volta). Com a 370000 viva RECUSAM (P0001, guardas md5; nada muda) os 4 inversos antigos que pinam a previa/necessidade:
--   20261117100000_est_reserva_outras_down, 20261116100000_f3_1_papel_substituto_down, 20261115100000_f3_resumo_transparencia_down e 20261025400000_plan_tecido_reprovado_down. Desfaca a 370000 antes;
--   entre os 4 a ordem e EST -> F3.1 -> F3 -> R15b (cada um so passa depois do anterior; a previa termina no texto da R11).
-- ASCII: a ida e ASCII salvo o literal acentuado da mensagem do RAISE (42501) da previa, que NAO muda de texto (mesma excecao da 350000); os comentarios da previa foram transliterados (sem acento).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 05c54db352c3d4551a3bd06f57bfb682
--   public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])
--     ANTES  825a4b1b1cca8e3309f10b272fc8c76d (= o DEPOIS da 20261025400000_plan_tecido_reprovado)
--     DEPOIS 0e690be450a59e108ec95f8aacfac862
--   public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])
--     ANTES  149ccb37cd945baa9665fcb2217ecc51 (= o DEPOIS da 20261117100000_est_reserva_outras)
--     DEPOIS 8375b916d7d3eaba46449dca2aae33ab
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: o helper ausente ou no DEPOIS; a necessidade e a previa no ANTES ou no DEPOIS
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
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])')));
  IF v IS DISTINCT FROM '149ccb37cd945baa9665fcb2217ecc51' AND v IS DISTINCT FROM '8375b916d7d3eaba46449dca2aae33ab' THEN
    RAISE EXCEPTION 'loss370_fn: public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[]) com texto inesperado (md5 %) - nao sobrescrevo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- ACL/atributos da necessidade e da previa de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.loss370_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
                                           FROM pg_proc p WHERE p.oid = to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')), true);
  PERFORM set_config('app.loss370_antes_previa', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
                                                 FROM pg_proc p WHERE p.oid = to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])')), true);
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
-- 3) A PREVIA DO PEDIDO com `cortado`/`cortado_nonsel`, `outras_col` em 2 ramos e as chaves `cortado_*` na cobertura (CREATE OR REPLACE: a ACL e os atributos ficam)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._plan_tecido_previa_pedido_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_res jsonb;
begin
  if (select tenant_id from colecoes where id = _colecao_id) is distinct from _tenant then
    raise exception 'Coleção de outra loja.' using errcode = '42501';
  end if;

  with necessidade as (
    select n.artigo_id, n.variante_tecido_id, n.nec_m
    from public._plan_tecido_nec_variante_core(_tenant, _colecao_id, _slot_ids) n  -- [G5] necessidade so dos slots selecionados (NULL = todos)
  ),
  nonsel as (  -- [FIX selecao] necessidade dos slots NAO selecionados da PROPRIA colecao, por (artigo, variante):
               -- e o que as OCs/rolos PROPRIOS ja tem de compromisso antes de sobrar pra selecao.
               -- `_slot_ids` NULL -> CTE vazia (nec_nonsel 0) -> credito cheio (comportamento antigo).
    select nn.artigo_id, nn.variante_tecido_id, nn.nec_m
    from public._plan_tecido_nec_variante_core(
           _tenant, _colecao_id,
           (select coalesce(array_agg(sl.id), '{}'::uuid[])
              from plan_tecido p
              join plan_tecido_subcolecoes s on s.plan_id = p.id
              join plan_tecido_linhas l on l.sub_id = s.id
              join plan_tecido_slots sl on sl.linha_ref_id = l.id
             where p.colecao_id = _colecao_id and p.tenant_id = _tenant
               and not (sl.id = any(_slot_ids)))) nn
    where _slot_ids is not null
  ),
  est as ( select variante_tecido_id, previsto, recebido_m, prev_receb_m, fisico, reservado from public._estoque_tecido_core(_tenant) ),  -- [F3] + recebido_m/prev_receb_m/fisico (so exibicao; estoque_m/deficit_m seguem usando so `previsto`)
  reserva_desta as (  -- [EST] reserva DESTA colecao por variante = ESPELHO da `reserva_mod` do `_estoque_tecido_core` (mesmos joins, mesmos filtros -
                      -- reprovado no Dev OU no Planejamento fora, cad enviado_corte fora -, mesma regra de grade/pares), so que com `m.colecao_id = _colecao_id`.
                      -- So exibicao: reserva_outras_m = reservado(core) - reserva desta (card sem colecao conta como OUTRA). Nao entra em nenhuma conta de compra.
    select mv.variante_tecido_id,
           sum(coalesce(mt.consumo,0) * (1 + coalesce(mt.loss_percent,0)/100.0)
               * case
                   when mt.tipo = 'tecido' and mt.numero = 1 then coalesce(g.gt,0)
                   when mv.complementa_variante_ids is not null and cardinality(mv.complementa_variante_ids) > 0
                     then public._grade_soma_pares(mt.modelo_id, mv.complementa_variante_ids)
                   else coalesce(g.gt,0)
                 end
               * coalesce(mv.multiplicador,1)) as m
    from modelo_tecido_variantes mv
    join modelo_tecidos mt on mt.id = mv.modelo_tecido_id
    join modelos m on m.id = mt.modelo_id and m.tenant_id = _tenant and m.colecao_id = _colecao_id
      and lower(coalesce(m.status_desenvolvimento,'')) <> 'reprovado'
      and lower(coalesce(m.status_planejamento,'')) <> 'reprovado'
      and not exists (select 1 from cad c where c.modelo_id = m.id and c.enviado_corte)
    left join (select modelo_id, variante_numero, sum(coalesce(grade_total,0)) as gt
                 from modelo_grades where variante_numero is not null
                group by modelo_id, variante_numero) g
      on g.modelo_id = mt.modelo_id and g.variante_numero = mv.ordem
    where mv.variante_tecido_id is not null
    group by mv.variante_tecido_id
  ),
  -- OCs ligadas a C: propria (plan_tecido_ocs) tem prioridade; NAO-propria (aplicada/vinculo/hint)
  -- so se nao for propria. has_card = a OC tem USO PLANEJADO REAL desta colecao (card do Dev vinculado
  -- OU hint de slot) - a "aplicada" pura (so marcada no seletor) tem has_card=false. Opcao B: cobertura
  -- de OC nao-propria so sai quando has_card (ver CTE supply). Decisao do dono ago/2026.
  oc_link as (
    select po.oc_tecido_id, true as owned, po.colecao_id as owner_col, true as has_card
    from plan_tecido_ocs po where po.colecao_id = _colecao_id
    union
    -- Fontes de vinculo (mesma uniao da RPC de situacao, auditoria jul/2026): aplicada + vinculos do
    -- Dev (modelo_tecido_oc_links) + hints de slot. Todas entram como NAO-proprias; cobertura = SOBRA
    -- do dono (pedida - necessidade da colecao dona) - MAS so quando has_card (uso real). owner_col NULL
    -- = OC orfa (sem dona); com card => pedida cheia (owner_nec 0), sem card => 0.
    select x.oc_tecido_id, false as owned,
           (select po2.colecao_id from plan_tecido_ocs po2 where po2.oc_tecido_id = x.oc_tecido_id limit 1) as owner_col,
           x.has_card
    from (
      select s.oc_tecido_id, bool_or(s.has_card) as has_card
      from (
        select a.oc_tecido_id, false as has_card   -- aplicada pura = acompanhamento (sem uso real)
          from plan_tecido_oc_aplicada a
         where a.colecao_id = _colecao_id and a.tenant_id = _tenant
        union all
        select it2.oc_tecido_id, true as has_card   -- card do Dev vinculado a esta OC
          from modelo_tecido_oc_links l
          join modelos m on m.id = l.modelo_id and m.colecao_id = _colecao_id and m.tenant_id = _tenant
          join ocs_tecido_itens it2 on it2.id = l.oc_tecido_item_id
         -- [medios R15b fix1 M1] vinculo de card REPROVADO (nao enviado ao corte) nao liga a OC a colecao
         where not ((lower(coalesce(m.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(m.status_planejamento,'')) = 'reprovado')
              and not exists (select 1 from cad cc where cc.modelo_id = m.id and cc.enviado_corte))
        union all
        select so.oc_tecido_id, true as has_card    -- hint de slot (uso planejado no card)
          from plan_tecido_slot_oc so
          left join plan_tecido_slots hs on hs.id = so.slot_id
          left join modelos hm on hm.id = hs.modelo_id
         where so.colecao_id = _colecao_id and so.tenant_id = _tenant
           -- [medios R15b fix1 M1] hint da vaga de card REPROVADO (nao enviado ao corte) nao liga a OC; vaga sem card liga
           and not ((lower(coalesce(hm.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(hm.status_planejamento,'')) = 'reprovado')
                and not exists (select 1 from cad cc where cc.modelo_id = hm.id and cc.enviado_corte))
      ) s
      group by s.oc_tecido_id
    ) x
    where not exists (select 1 from plan_tecido_ocs po3 where po3.oc_tecido_id = x.oc_tecido_id and po3.colecao_id = _colecao_id)
  ),
  oc_pedida as (  -- pedida por (oc, artigo, variante), kg->m
    select it.oc_tecido_id, it.artigo_id, it.variante_tecido_id,
           sum(case when ar.unidade_medida='kg' then coalesce(it.quantidade_pedida,0)*coalesce(ar.rendimento,0)
                    else coalesce(it.quantidade_pedida,0) end) as pedida_m
    from ocs_tecido oc
    join ocs_tecido_itens it on it.oc_tecido_id = oc.id and coalesce(it.cancelado,false)=false and it.variante_tecido_id is not null
    join artigos ar on ar.id = it.artigo_id
    where oc.tenant_id = _tenant and not coalesce(oc.is_rolo,false)
      and oc.id in (select oc_tecido_id from oc_link)
    group by it.oc_tecido_id, it.artigo_id, it.variante_tecido_id
  ),
  owner_nec as (  -- necessidade do DONO de cada OC aplicada (uma chamada por dono distinto)
    select o.owner_col, nn.artigo_id, nn.variante_tecido_id, nn.nec_m
    from (select distinct owner_col from oc_link where not owned and owner_col is not null) o
    cross join lateral public._plan_tecido_nec_variante_core(_tenant, o.owner_col) nn
  ),
  supply as (  -- cobertura por (artigo, variante), SEPARADA em propria x nao-propria:
               -- propria (own_m) = soma pedida das OCs da colecao - o credito efetivo (sobra p/ a
               -- selecao) e aplicado na CTE base, agregado com o rolo proprio [FIX selecao];
               -- NAO-propria (nonown_m) so credita com USO PLANEJADO REAL (has_card) - ai = sobra
               -- do dono. Sem card -> 0 (so acompanhamento). Opcao B, decisao do dono ago/2026.
    select op.artigo_id, op.variante_tecido_id,
           coalesce(sum(op.pedida_m) filter (where ol.owned), 0) as own_m,
           coalesce(sum(greatest(0, op.pedida_m - coalesce(onec.nec_m, 0)))
                    filter (where not ol.owned and ol.has_card), 0) as nonown_m
    from oc_pedida op
    join oc_link ol on ol.oc_tecido_id = op.oc_tecido_id
    left join owner_nec onec on onec.owner_col = ol.owner_col
      and onec.artigo_id = op.artigo_id and onec.variante_tecido_id = op.variante_tecido_id
    group by op.artigo_id, op.variante_tecido_id
  ),
  rolo_supply as (  -- SALDO do rolo VINCULADO credita cobertura como OC. [medios R11 est #10] saldo = o do ITEM do rolo pela
                    -- MESMA regra de saldo_oc_item_m / CTE receb do core: OC recebida e item nao cancelado; recebida, senao a
                    -- pedida (0 se troca); menos as baixas do PROPRIO item (corte/ajuste). Antes era pedida - separacao_rolo
                    -- (que mora no item de ORIGEM): rolo separado ficava 0 e rolo avulso nao descontava corte/ajuste.
                    -- rolo_m = TOTAL (abate do estoque exibido, inalterado); rolo_own_m = so rolos PROPRIOS
                    -- (plan_tecido_ocs desta colecao) - entram no pool proprio do [FIX selecao].
    select it.artigo_id, it.variante_tecido_id,
           sum(greatest(0, rsi.saldo_m)) as rolo_m,
           coalesce(sum(greatest(0, rsi.saldo_m)) filter (where ol.owned), 0) as rolo_own_m
    from oc_link ol
    join ocs_tecido oc on oc.id = ol.oc_tecido_id and oc.tenant_id = _tenant and coalesce(oc.is_rolo,false)
    join ocs_tecido_itens it on it.oc_tecido_id = oc.id and coalesce(it.cancelado,false)=false and it.variante_tecido_id is not null
    join artigos ar on ar.id = it.artigo_id
    cross join lateral (
      select case when oc.status is distinct from 'recebido' then 0::numeric
                  else (case when ar.unidade_medida='kg'
                               then coalesce(it.quantidade_recebida, case when it.substitui_item_id is not null then 0 else it.quantidade_pedida end, 0)*coalesce(ar.rendimento,0)
                             else coalesce(it.quantidade_recebida, case when it.substitui_item_id is not null then 0 else it.quantidade_pedida end, 0) end)
                       - coalesce((select sum(b.quantidade) from estoque_tecido_baixas b where b.oc_tecido_item_id = it.id), 0)
             end as saldo_m
    ) rsi
    -- [medios R11 fix M1] rolo SEPARADO de uma OC que ja credita esta colecao no supply (propria, ou nao-propria com
    -- has_card) NAO credita de novo: o supply conta a OC de origem pela PEDIDA, que a separacao nao baixa - os metros
    -- do rolo ja estao la (senao contaria 2x e o "a comprar" sub-pediria).
    where not exists (
      select 1
        from ocs_tecido_itens oi
        join ocs_tecido ooc on ooc.id = oi.oc_tecido_id and ooc.tenant_id = _tenant and not coalesce(ooc.is_rolo,false)
        join oc_link ol2 on ol2.oc_tecido_id = ooc.id and (ol2.owned or ol2.has_card)
       where oi.id = oc.rolo_origem_item_id
         and coalesce(oi.cancelado,false) = false and oi.variante_tecido_id is not null)
    group by it.artigo_id, it.variante_tecido_id
  ),
  cortado as (  -- [loss-tecido T3] o que os cards CORTADOS da SELECAO ja baixaram do estoque (estoque_tecido_baixas do CAD), por (artigo, variante). Depois de oc_link (le dele).
    select vt.artigo_id, b.variante_tecido_id,
           sum(b.quantidade) as baixado_m,
           -- credito = so a baixa cuja fonte a PEDIDA BRUTA da OC nao cobre: ROLO (menos o separado de OC que ja cobre a colecao), OC FORA do oc_link ou em oc_link SEM uso real (aplicada pura).
           -- OC normal propria/has_card = 0 (a pedida bruta ja contem o que saiu; a nec subiu pelo enviado: fecha, nada 2x). [RF-3] baixa sem item (oc.id nulo) entra em baixado_m, credito 0.
           -- ROLO separado de uma OC (rolo_origem_item_id) que ja cobre a colecao (propria ou has_card no oc_link) NAO credita: a pedida bruta dela ja contem os metros do rolo - o MESMO not exists do
           -- `rolo_supply` (rolo que o rolo_supply exclui <=> rolo que nao credita). Rolo avulso (sem origem) ou de origem que nao cobre a colecao credita.
           sum(b.quantidade) filter (where oc.id is not null
                                       and (case when coalesce(oc.is_rolo, false)
                                                 then not exists (select 1
                                                                    from ocs_tecido_itens oi
                                                                    join ocs_tecido ooc on ooc.id = oi.oc_tecido_id and ooc.tenant_id = _tenant and not coalesce(ooc.is_rolo,false)
                                                                    join oc_link ol2 on ol2.oc_tecido_id = ooc.id and (ol2.owned or ol2.has_card)
                                                                   where oi.id = oc.rolo_origem_item_id
                                                                     and coalesce(oi.cancelado,false) = false and oi.variante_tecido_id is not null)
                                                 else (ol.oc_tecido_id is null or not (ol.owned or ol.has_card))
                                            end)) as credito_m
    from plan_tecido p
    join plan_tecido_subcolecoes s on s.plan_id = p.id
    join plan_tecido_linhas l on l.sub_id = s.id
    join plan_tecido_slots sl on sl.linha_ref_id = l.id
    join cad c on c.modelo_id = sl.modelo_id and c.enviado_corte
    join estoque_tecido_baixas b on b.cad_id = c.id and b.tenant_id = _tenant
    left join ocs_tecido_itens it on it.id = b.oc_tecido_item_id
    left join ocs_tecido oc on oc.id = it.oc_tecido_id
    left join oc_link ol on ol.oc_tecido_id = oc.id
    join variantes_tecido vt on vt.id = b.variante_tecido_id
    where p.colecao_id = _colecao_id and p.tenant_id = _tenant
      and (_slot_ids is null or sl.id = any(_slot_ids))
      -- mesma elegibilidade do core da necessidade: so a vaga CORTADA com alguma cor enviada (> 0) conta pela enviada (ramo b); o resto fica no ramo (a) e nao tem baixa a creditar
      and exists (select 1 from cad_tecidos cxt join cad_tecido_variantes cxv on cxv.cad_tecido_id = cxt.id
                   where cxt.cad_id = c.id and cxv.metragem_enviada > 0 and cxv.variante_tecido_id is not null)
    group by vt.artigo_id, b.variante_tecido_id
  ),
  cortado_nonsel as (  -- [loss-tecido T3] a MESMA conta para os slots NAO selecionados da propria colecao (vazia com _slot_ids NULL): o pool proprio (OC/rolo proprios) so perde a nec dos nao selecionados
                          -- ja descontado o credito deles (`nonsel_net` na base) - senao a vaga cortada fora da selecao comeria o pool por metros que sairam de um rolo [RF-5].
    select vt.artigo_id, b.variante_tecido_id,
           sum(b.quantidade) as baixado_m,
           -- credito = so a baixa cuja fonte a PEDIDA BRUTA da OC nao cobre: ROLO (menos o separado de OC que ja cobre a colecao), OC FORA do oc_link ou em oc_link SEM uso real (aplicada pura).
           -- OC normal propria/has_card = 0 (a pedida bruta ja contem o que saiu; a nec subiu pelo enviado: fecha, nada 2x). [RF-3] baixa sem item (oc.id nulo) entra em baixado_m, credito 0.
           -- ROLO separado de uma OC (rolo_origem_item_id) que ja cobre a colecao (propria ou has_card no oc_link) NAO credita: a pedida bruta dela ja contem os metros do rolo - o MESMO not exists do
           -- `rolo_supply` (rolo que o rolo_supply exclui <=> rolo que nao credita). Rolo avulso (sem origem) ou de origem que nao cobre a colecao credita.
           sum(b.quantidade) filter (where oc.id is not null
                                       and (case when coalesce(oc.is_rolo, false)
                                                 then not exists (select 1
                                                                    from ocs_tecido_itens oi
                                                                    join ocs_tecido ooc on ooc.id = oi.oc_tecido_id and ooc.tenant_id = _tenant and not coalesce(ooc.is_rolo,false)
                                                                    join oc_link ol2 on ol2.oc_tecido_id = ooc.id and (ol2.owned or ol2.has_card)
                                                                   where oi.id = oc.rolo_origem_item_id
                                                                     and coalesce(oi.cancelado,false) = false and oi.variante_tecido_id is not null)
                                                 else (ol.oc_tecido_id is null or not (ol.owned or ol.has_card))
                                            end)) as credito_m
    from plan_tecido p
    join plan_tecido_subcolecoes s on s.plan_id = p.id
    join plan_tecido_linhas l on l.sub_id = s.id
    join plan_tecido_slots sl on sl.linha_ref_id = l.id
    join cad c on c.modelo_id = sl.modelo_id and c.enviado_corte
    join estoque_tecido_baixas b on b.cad_id = c.id and b.tenant_id = _tenant
    left join ocs_tecido_itens it on it.id = b.oc_tecido_item_id
    left join ocs_tecido oc on oc.id = it.oc_tecido_id
    left join oc_link ol on ol.oc_tecido_id = oc.id
    join variantes_tecido vt on vt.id = b.variante_tecido_id
    where p.colecao_id = _colecao_id and p.tenant_id = _tenant
      and _slot_ids is not null and not (sl.id = any(_slot_ids))
      -- mesma elegibilidade do core da necessidade: so a vaga CORTADA com alguma cor enviada (> 0) conta pela enviada (ramo b); o resto fica no ramo (a) e nao tem baixa a creditar
      and exists (select 1 from cad_tecidos cxt join cad_tecido_variantes cxv on cxv.cad_tecido_id = cxt.id
                   where cxt.cad_id = c.id and cxv.metragem_enviada > 0 and cxv.variante_tecido_id is not null)
    group by vt.artigo_id, b.variante_tecido_id
  ),
  base as (
    select n.artigo_id, n.variante_tecido_id,
           round(n.nec_m, 4) as nec_m,  -- [loss-tecido T3] 4 casas SO na saida (o helper de metros nao arredonda: sem isto a nec sairia com ~24 casas); o deficit abaixo usa n.nec_m cru e arredonda ele mesmo
           coalesce(ct.baixado_m,0) as cortado_baixado_m, coalesce(ct.credito_m,0) as cortado_credito_m,  -- [loss-tecido T3] so exibicao (cobertura): o que os cortados da selecao baixaram / o que entrou no deficit
           greatest(0, coalesce(e.previsto,0) - coalesce(rs.rolo_m,0)) as estoque_m,  -- rolo vinculado sai do estoque -> vira cobertura
           -- deficit = nec da selecao
           --   - credito PROPRIO agregado (OC propria + saldo de rolo proprio, POOL) ja descontada a
           --     necessidade dos slots NAO selecionados [FIX selecao; _slot_ids NULL -> desconto 0]
           --   - sobra de OC nao-propria - saldo de rolo nao-proprio (inalterados)
           round(greatest(0, n.nec_m
             - greatest(0, coalesce(sup.own_m,0) + coalesce(rs.rolo_own_m,0) - greatest(0, coalesce(ns.nec_m,0) - coalesce(cns.credito_m,0)))  -- [loss-tecido T3] nonsel_net [RF-5]
             - coalesce(sup.nonown_m,0)
             - (coalesce(rs.rolo_m,0) - coalesce(rs.rolo_own_m,0))
             - coalesce(ct.credito_m,0)  -- [loss-tecido T3] o que o card cortado ja baixou de fonte que a pedida bruta nao cobre (rolo, OC fora do oc_link, aplicada pura)
           )::numeric, 4) as deficit_m,
           a.nome as artigo_nome, a.unidade_medida, a.rendimento, a.empresa_id, a.representante_id,
           concat_ws(' - ', cor.nome, ap.nome) as label,  -- so cor base - apelido (item 15)
           coalesce(vt.preco, a.preco, 0) as preco,
           coalesce(e.recebido_m,0) as recebido_m, coalesce(e.prev_receb_m,0) as prev_receb_m,
           coalesce(e.fisico,0) as fisico_m,  -- [F3] so exibicao (hover do estoque; fisico = recebido - baixas = DISPONIVEL, ja desconta corte/ajuste/peca-teste)
           greatest(0, coalesce(e.reservado,0) - coalesce(rd.m,0)) as reserva_outras_m  -- [EST] so exibicao: reservado do core - reserva DESTA colecao (>= 0); card sem colecao conta como OUTRA
    from necessidade n
    join artigos a on a.id = n.artigo_id
    left join variantes_tecido vt on vt.id = n.variante_tecido_id
    left join cores cor on cor.id = vt.cor_id
    left join cores_apelido ap on ap.id = vt.cor_apelido_id
    left join est e on e.variante_tecido_id = n.variante_tecido_id
    left join reserva_desta rd on rd.variante_tecido_id = n.variante_tecido_id  -- [EST]
    left join supply sup on sup.artigo_id = n.artigo_id and sup.variante_tecido_id = n.variante_tecido_id  -- KEY (artigo, variante) [bug C]
    left join rolo_supply rs on rs.artigo_id = n.artigo_id and rs.variante_tecido_id = n.variante_tecido_id
    left join nonsel ns on ns.artigo_id = n.artigo_id and ns.variante_tecido_id = n.variante_tecido_id
    left join cortado ct on ct.artigo_id = n.artigo_id and ct.variante_tecido_id = n.variante_tecido_id  -- [loss-tecido T3]
    left join cortado_nonsel cns on cns.artigo_id = n.artigo_id and cns.variante_tecido_id = n.variante_tecido_id  -- [loss-tecido T3]
  ),
  outras_col as (  -- [F3 + F3.1 + loss-tecido T3] OUTRAS colecoes (mesmo tenant, != atual) que usam os artigos da colecao atual: nec_m por (artigo, colecao, PAPEL).
                   -- So exibicao ("i" ao lado do tecido); nao entra em nenhuma conta. Travessia PROPRIA com os MESMOS 2 RAMOS de `_plan_tecido_nec_variante_core` (mesmos joins, mesmo filtro de reprovado,
                   -- todos os slots) porque o core descarta o artigo PRINCIPAL do material (mt.artigo_id) e o papel precisa dele:
                   --   (a) vaga NAO cortada (ou cortada sem nenhuma cor com metragem_enviada > 0): a conta do plano COM a perda (o helper de metros);
                   --   (b) vaga CORTADA com alguma cor enviada: a metragem ENVIADA por cor da Explosao, com o artigo REAL da variante.
                   -- papel = 'substituto' quando a VARIANTE (vt.artigo_id) e de artigo DIFERENTE do principal ((a) o do material, mt.artigo_id; (b) o do corte, cad_tecidos.artigo_id); senao 'principal'.
                   -- Mesmo artigo principal E substituto na mesma colecao => 2 linhas (nao soma os papeis).
    select x.artigo_id,
           jsonb_agg(jsonb_build_object('colecao_id', x.colecao_id, 'colecao_nome', x.colecao_nome, 'nec_m', round(x.nec_m, 4), 'papel', x.papel)
                     order by x.colecao_nome, x.colecao_id, x.papel) as colecoes
    from (
      select u.artigo_id, u.colecao_id, u.colecao_nome, u.papel, sum(u.m)::numeric as nec_m
      from (
        select coalesce(vt.artigo_id, mt.artigo_id) as artigo_id, o.colecao_id, o.colecao_nome,
               case when vt.artigo_id is not null and mt.artigo_id is not null and vt.artigo_id <> mt.artigo_id
                    then 'substituto' else 'principal' end as papel,
               public._plan_tecido_metros_variante(mt.consumo, mt.loss_percent, vv.grade_total, vv.multiplicador) as m
        from (
          select distinct pp.colecao_id, co.nome as colecao_nome
          from plan_tecido pp
          join colecoes co on co.id = pp.colecao_id and co.tenant_id = _tenant
          where pp.tenant_id = _tenant and pp.colecao_id <> _colecao_id
        ) o
        join plan_tecido p on p.colecao_id = o.colecao_id and p.tenant_id = _tenant
        join plan_tecido_subcolecoes s on s.plan_id = p.id
        join plan_tecido_linhas l on l.sub_id = s.id
        join plan_tecido_slots sl on sl.linha_ref_id = l.id
        left join modelos mo on mo.id = sl.modelo_id
        join plan_tecido_materiais mt on mt.slot_id = sl.id
        join plan_tecido_variantes vv on vv.material_id = mt.id
        left join variantes_tecido vt on vt.id = vv.variante_tecido_id
        where vv.variante_tecido_id is not null
          -- mesma regra de reprovado do core (R15b): reprovado no Dev OU no Planejamento sai, SALVO se ja enviado ao corte; vaga sem card conta
          and not ((lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(mo.status_planejamento,'')) = 'reprovado')
               and not exists (select 1 from cad cc where cc.modelo_id = mo.id and cc.enviado_corte))
          and coalesce(vt.artigo_id, mt.artigo_id) is not null
          and coalesce(vt.artigo_id, mt.artigo_id) in (select nec.artigo_id from necessidade nec)
          -- so sai do ramo (a) quando o card ja foi cortado E alguma cor tem metragem enviada > 0 (o MESMO seletor do core da necessidade e do ramo b)
          and not exists (select 1
                            from cad cc2
                            join cad_tecidos cct on cct.cad_id = cc2.id
                            join cad_tecido_variantes cctv on cctv.cad_tecido_id = cct.id
                           where cc2.modelo_id = sl.modelo_id and cc2.enviado_corte
                             and cctv.metragem_enviada > 0 and cctv.variante_tecido_id is not null)
        union all
        select vt.artigo_id as artigo_id, o.colecao_id, o.colecao_nome,
               case when cdt.artigo_id is not null and vt.artigo_id <> cdt.artigo_id
                    then 'substituto' else 'principal' end as papel,
               ctv.metragem_enviada as m
        from (
          select distinct pp.colecao_id, co.nome as colecao_nome
          from plan_tecido pp
          join colecoes co on co.id = pp.colecao_id and co.tenant_id = _tenant
          where pp.tenant_id = _tenant and pp.colecao_id <> _colecao_id
        ) o
        join plan_tecido p on p.colecao_id = o.colecao_id and p.tenant_id = _tenant
        join plan_tecido_subcolecoes s on s.plan_id = p.id
        join plan_tecido_linhas l on l.sub_id = s.id
        join plan_tecido_slots sl on sl.linha_ref_id = l.id
        join cad c on c.modelo_id = sl.modelo_id and c.enviado_corte
        join cad_tecidos cdt on cdt.cad_id = c.id
        join cad_tecido_variantes ctv on ctv.cad_tecido_id = cdt.id and ctv.metragem_enviada > 0 and ctv.variante_tecido_id is not null
        join variantes_tecido vt on vt.id = ctv.variante_tecido_id
        where vt.artigo_id is not null
          and vt.artigo_id in (select nec.artigo_id from necessidade nec)
      ) u
      group by u.artigo_id, u.colecao_id, u.colecao_nome, u.papel
      having sum(u.m) > 0
    ) x
    group by x.artigo_id
  ),
  calc as (
    select *,
      case when deficit_m <= 0 then 0
           when unidade_medida = 'kg' then
             case when coalesce(rendimento,0) > 0 then ceil((deficit_m / rendimento) / 5.0) * 5 else null end
           else ceil(deficit_m / 10.0) * 10 end as qtd
    from base
  )
  select jsonb_build_object(
    'fornecedores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'empresa_id', emp_id, 'representante_id', rep_id,
        'empresa_nome', emp_nome, 'representante_nome', rep_nome,
        'itens', itens) order by emp_nome)
      from (
        select c.empresa_id as emp_id, c.representante_id as rep_id,
               e.nome_fantasia as emp_nome, r.nome as rep_nome,
               jsonb_agg(jsonb_build_object(
                 'artigo_id', c.artigo_id, 'artigo_nome', c.artigo_nome,
                 'unidade_medida', c.unidade_medida, 'rendimento', c.rendimento,
                 'variante_tecido_id', c.variante_tecido_id, 'label', c.label,
                 'necessidade_m', c.nec_m, 'estoque_m', c.estoque_m, 'deficit_m', c.deficit_m,
                 'qtd', c.qtd, 'unidade', coalesce(c.unidade_medida,'metro'), 'preco', c.preco)
                 order by c.artigo_nome, c.label) as itens
        from calc c
        left join empresas e on e.id = c.empresa_id
        left join representantes r on r.id = c.representante_id
        where c.empresa_id is not null and c.deficit_m > 0
        group by c.empresa_id, c.representante_id, e.nome_fantasia, r.nome
      ) f), '[]'::jsonb),
    'sem_fornecedor', coalesce((
      select jsonb_agg(distinct jsonb_build_object('artigo_id', c.artigo_id, 'artigo_nome', c.artigo_nome))
      from calc c where c.empresa_id is null and c.deficit_m > 0), '[]'::jsonb),
    'cobertura', coalesce((
      select jsonb_agg(jsonb_build_object(
        'artigo_id', c.artigo_id, 'artigo_nome', c.artigo_nome,
        'variante_tecido_id', c.variante_tecido_id, 'label', c.label,
        'nec_m', c.nec_m, 'estoque_m', c.estoque_m, 'deficit_m', c.deficit_m,
        'recebido_m', c.recebido_m, 'prev_receb_m', c.prev_receb_m, 'fisico_m', c.fisico_m,  -- [F3] aditivo
        'reserva_outras_m', c.reserva_outras_m,  -- [EST] aditivo (so exibicao)
        'cortado_baixado_m', c.cortado_baixado_m, 'cortado_credito_m', c.cortado_credito_m)  -- [loss-tecido T3] aditivo (so exibicao)
        order by c.artigo_nome, c.label)
      from calc c), '[]'::jsonb),
    'bloqueios', coalesce((
      select jsonb_agg(distinct jsonb_build_object('artigo_nome', c.artigo_nome, 'motivo', 'Artigo em kg sem rendimento cadastrado'))
      from calc c where c.unidade_medida = 'kg' and coalesce(c.rendimento,0) <= 0 and c.deficit_m > 0), '[]'::jsonb),
    'outras_colecoes', coalesce((  -- [F3 + F3.1] aditivo: [{artigo_id, colecoes:[{colecao_id, colecao_nome, nec_m, papel}]}]
      select jsonb_agg(jsonb_build_object('artigo_id', oc.artigo_id, 'colecoes', oc.colecoes) order by oc.artigo_id)
      from outras_col oc), '[]'::jsonb)
  ) into v_res;

  return v_res;
end $function$;

-- ======================================================================================================================================
-- 4) POS-CONDICOES: md5 DEPOIS das 3, dono postgres, 1 assinatura por nome, ACL/atributos da necessidade e da previa iguais aos de antes, o texto novo cita o que a migration traz
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_oid oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
  v_nec oid := to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])');
  v_prv oid := to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])');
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
  IF v_prv IS NULL OR md5(pg_get_functiondef(v_prv)) IS DISTINCT FROM '8375b916d7d3eaba46449dca2aae33ab' THEN
    RAISE EXCEPTION 'loss370_pos: public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[]) nao ficou no DEPOIS esperado (8375b916d7d3eaba46449dca2aae33ab)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
        FROM pg_proc p WHERE p.oid = v_prv) IS DISTINCT FROM current_setting('app.loss370_antes_previa', true) THEN
    RAISE EXCEPTION 'loss370_pos: ACL/atributos da previa mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_plan_tecido_previa_pedido_core') <> 1 THEN
    RAISE EXCEPTION 'loss370_pos: sobrecarga inesperada da previa' USING ERRCODE = 'P0001';
  END IF;
  IF strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = v_prv), 'cortado_credito_m') = 0
     OR strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = v_prv), '_plan_tecido_metros_variante') = 0 THEN
    RAISE EXCEPTION 'loss370_pos: o texto novo da previa nao cita cortado_credito_m / o helper' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
