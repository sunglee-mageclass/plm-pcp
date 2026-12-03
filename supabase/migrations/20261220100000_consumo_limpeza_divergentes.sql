-- Consumo CAD zerado - Etapa 1: LIMPEZA UNICA dos dados divergentes entre Plan. Tecido, BOM (modelo_tecidos) e CAD (cad_tecidos).
-- Spec: docs/superpowers/specs/2026-12-03-consumo-cad-zerado-design.md (Etapa 1, as 4 regras). Inverso: supabase/rollback/20261220100000_consumo_limpeza_divergentes_down.sql
--
-- ENTENDIMENTO-RAIZ: o CAD so deveria carregar consumo preenchido por alguem na etapa certa. Valor no CAD que seja eco da copia
-- automatica Plan.Tecido -> BOM -> CAD e invalido. Aqui se limpa o que ja existe (a mudanca de FLUXO e a Etapa 2, outra migration).
--
-- JUNCAO (SEMPRE dentro da mesma loja; a loja de BOM/CAD vem de modelos.tenant_id / cad.tenant_id - modelo_tecidos e cad_tecidos
-- NAO tem tenant_id):
--   plan_tecido_slots(modelo_id, tenant_id) -> plan_tecido_materiais(slot_id, tipo, numero, consumo)
--     = modelo_tecidos(modelo_id, tipo, numero, consumo)   [BOM]
--     = cad(modelo_id, tenant_id, enviado_corte) -> cad_tecidos(cad_id, tipo, numero, consumo_cad, loss_percent_cad, custo_cad)
--   exige s.modelo_id NOT NULL, modelos.tenant_id = s.tenant_id e cad.tenant_id = s.tenant_id (1 cad por modelo - invariante 7).
--
-- AS 4 REGRAS (condicao -> acao):
--   R1  BOM > 0 e CAD = BOM e Plan <> BOM            -> Plan recebe o valor (reflete para baixo).
--   R2  BOM > 0 e CAD > 0 e CAD <> BOM               -> (a) Plan recebe o BOM (BOM vence); (b) CAD zera consumo+perda+custo
--                                                       (era eco do Plan) - SALVO CAD ja enviado ao corte (nunca mexe).
--   R3  BOM = 0 e CAD = 0 e Plan > 0                 -> NADA (ainda nao progrediu; o Plan mantem). So conta e relata.
--   R4  BOM = 0 e CAD > 0                            -> CAD zera consumo+perda+custo (eco puro) - SALVO enviado ao corte.
--   Os ids-alvo sao CAPTURADOS numa tabela temporaria ANTES de qualquer UPDATE (a condicao do R2 deixa de valer depois de zerar o CAD).
--
-- SEGURANCA/REVERSAO: BEGIN...COMMIT; idempotente (2a rodada = 0 mudancas, 0 linhas novas no backup); o estado de ANTES das linhas
-- tocadas fica em `_bkp_consumo_limpeza_20261220` (RLS ligada sem policy + REVOKE ALL; so postgres/service_role leem).
-- Gatilhos: UPDATE em plan_tecido_materiais nao cascateia (so set_tenant_id BEFORE INSERT); UPDATE em cad_tecidos dispara so
-- trg_kanban_fila_* (statement, inocuo). Nenhum recalculo de custo e disparado por esta migration.
--
-- GUARDA DE CONTAGEM (parametrizavel, NAO fixa no codigo): a migration SEMPRE relata as contagens (RAISE NOTICE) antes de gravar.
-- Para conferir contra o que o dono viu em producao, passe a GUC `app.consumo_limpeza_esperado` = 'R1,R2,R3,R4' (so digitos e
-- virgulas), por exemplo:  PGOPTIONS='-c app.consumo_limpeza_esperado=6,1,6,0' psql "$(cat /tmp/dburl.txt)" -v ON_ERROR_STOP=1 -f <este arquivo>
-- Se informada e diferente do que a migration encontra, ela ABORTA (P0001) e nada muda. Sem a GUC, apenas relata e segue.
-- Passo 0 (so leitura, mesmas contagens): supabase/consultas/consumo_limpeza_passo0.sql
--
-- HORARIO CALMO: a aba do Plan. Tecido aberta nao recebe Realtime desta limpeza (plan_tecido_materiais nao tem bump de rev).
-- Texto das mensagens: SO ASCII (RAISE que vira 5xx pelo PostgREST).

BEGIN;

SET LOCAL lock_timeout = '5s';

-- (1) Backup (estado de ANTES). Sem UNIQUE de proposito: so entra linha que VAI mudar; a volta usa a MAIS ANTIGA por linha.
CREATE TABLE IF NOT EXISTS public._bkp_consumo_limpeza_20261220 (
  id        bigserial PRIMARY KEY,
  regra     text        NOT NULL,
  tabela    text        NOT NULL,
  linha_id  uuid        NOT NULL,
  tenant_id uuid,
  modelo_id uuid,
  antes     jsonb       NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public._bkp_consumo_limpeza_20261220 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._bkp_consumo_limpeza_20261220 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public._bkp_consumo_limpeza_20261220_id_seq FROM PUBLIC, anon, authenticated;

DO $limpeza$
DECLARE
  v_esperado  text := nullif(btrim(coalesce(current_setting('app.consumo_limpeza_esperado', true), '')), '');
  v_r1 int; v_r2 int; v_r3 int; v_r4 int;
  v_plan_mud int; v_cad_mud int; v_cad_corte int; v_bkp int;
  v_res int;
BEGIN
  -- (2) Captura dos alvos ANTES de gravar qualquer coisa.
  DROP TABLE IF EXISTS _cl_alvos;
  CREATE TEMP TABLE _cl_alvos ON COMMIT DROP AS
  SELECT x.*,
         -- o Plan so muda nas R1/R2 e so se ainda difere do BOM
         (x.regra IN ('R1', 'R2') AND x.plan_antes IS DISTINCT FROM x.bom)                  AS muda_plan,
         -- o CAD so zera nas R2/R4, com linha de cad_tecidos e CAD NAO enviado ao corte
         (x.regra IN ('R2', 'R4') AND x.ct_id IS NOT NULL AND NOT x.enviado_corte)           AS muda_cad
    FROM (
      SELECT CASE
               WHEN mt.consumo > 0 AND ct.consumo_cad = mt.consumo AND pm.consumo IS DISTINCT FROM mt.consumo THEN 'R1'
               WHEN mt.consumo > 0 AND ct.consumo_cad > 0 AND ct.consumo_cad <> mt.consumo                    THEN 'R2'
               WHEN COALESCE(mt.consumo, 0) = 0 AND COALESCE(ct.consumo_cad, 0) = 0 AND pm.consumo > 0        THEN 'R3'
               WHEN COALESCE(mt.consumo, 0) = 0 AND ct.consumo_cad > 0                                        THEN 'R4'
             END                                  AS regra,
             s.tenant_id                          AS tenant_id,
             s.modelo_id                          AS modelo_id,
             pm.id                                AS pm_id,
             pm.consumo                           AS plan_antes,
             mt.consumo                           AS bom,
             c.id                                 AS cad_id,
             COALESCE(c.enviado_corte, false)     AS enviado_corte,
             ct.id                                AS ct_id,
             ct.consumo_cad                       AS cad_antes,
             ct.loss_percent_cad                  AS loss_antes,
             ct.custo_cad                         AS custo_antes
        FROM public.plan_tecido_slots s
        JOIN public.modelos mo               ON mo.id = s.modelo_id AND mo.tenant_id = s.tenant_id
        JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id
        LEFT JOIN public.modelo_tecidos mt   ON mt.modelo_id = s.modelo_id AND mt.tipo = pm.tipo AND mt.numero = pm.numero
        LEFT JOIN public.cad c               ON c.modelo_id = s.modelo_id AND c.tenant_id = s.tenant_id
        LEFT JOIN public.cad_tecidos ct      ON ct.cad_id = c.id AND ct.tipo = pm.tipo AND ct.numero = pm.numero
       WHERE s.modelo_id IS NOT NULL
    ) x
   WHERE x.regra IS NOT NULL;

  SELECT count(*) FILTER (WHERE regra = 'R1'), count(*) FILTER (WHERE regra = 'R2'),
         count(*) FILTER (WHERE regra = 'R3'), count(*) FILTER (WHERE regra = 'R4'),
         count(*) FILTER (WHERE muda_plan), count(DISTINCT ct_id) FILTER (WHERE muda_cad),
         count(DISTINCT ct_id) FILTER (WHERE regra IN ('R2', 'R4') AND ct_id IS NOT NULL AND enviado_corte)
    INTO v_r1, v_r2, v_r3, v_r4, v_plan_mud, v_cad_mud, v_cad_corte
    FROM _cl_alvos;

  RAISE NOTICE 'consumo_limpeza: encontrados R1=% R2=% R3=% R4=% | vao mudar: plan=% cad_zerados=% | cad enviado ao corte (nao zera)=%',
    v_r1, v_r2, v_r3, v_r4, v_plan_mud, v_cad_mud, v_cad_corte;

  -- Guarda de contagem parametrizavel (so se a GUC foi informada).
  IF v_esperado IS NOT NULL THEN
    IF v_esperado !~ '^[0-9]+,[0-9]+,[0-9]+,[0-9]+$' THEN
      RAISE EXCEPTION 'consumo_limpeza_esperado_invalido: use R1,R2,R3,R4 (so digitos e virgulas), recebido %', v_esperado
        USING ERRCODE = 'P0001';
    END IF;
    IF v_esperado <> format('%s,%s,%s,%s', v_r1, v_r2, v_r3, v_r4) THEN
      RAISE EXCEPTION 'consumo_limpeza_contagem_divergente: esperado % mas encontrado %,%,%,% - nada foi alterado',
        v_esperado, v_r1, v_r2, v_r3, v_r4 USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- (3) Backup do estado de ANTES (so das linhas que vao mudar).
  INSERT INTO public._bkp_consumo_limpeza_20261220 (regra, tabela, linha_id, tenant_id, modelo_id, antes)
  SELECT a.regra, 'plan_tecido_materiais', a.pm_id, a.tenant_id, a.modelo_id,
         jsonb_build_object('consumo', a.plan_antes, 'bom_consumo', a.bom, 'cad_consumo', a.cad_antes)
    FROM _cl_alvos a
   WHERE a.muda_plan;

  INSERT INTO public._bkp_consumo_limpeza_20261220 (regra, tabela, linha_id, tenant_id, modelo_id, antes)
  SELECT DISTINCT ON (a.ct_id) a.regra, 'cad_tecidos', a.ct_id, a.tenant_id, a.modelo_id,
         jsonb_build_object('consumo_cad', a.cad_antes, 'loss_percent_cad', a.loss_antes, 'custo_cad', a.custo_antes,
                            'cad_id', a.cad_id, 'bom_consumo', a.bom, 'plan_consumo', a.plan_antes)
    FROM _cl_alvos a
   WHERE a.muda_cad
   ORDER BY a.ct_id, a.pm_id;
  GET DIAGNOSTICS v_bkp = ROW_COUNT;

  -- (4) Aplicacao. R1 e R2(a): Plan <- BOM.
  UPDATE public.plan_tecido_materiais pm
     SET consumo = a.bom
    FROM _cl_alvos a
   WHERE a.muda_plan
     AND pm.id = a.pm_id
     AND pm.consumo IS DISTINCT FROM a.bom;
  GET DIAGNOSTICS v_res = ROW_COUNT;
  RAISE NOTICE 'consumo_limpeza: plan_tecido_materiais atualizados (R1+R2a) = %', v_res;

  -- R2(b) e R4: zera o CAD (consumo+perda+custo), nunca o ja enviado ao corte (rechecado aqui por causa de corrida).
  UPDATE public.cad_tecidos ct
     SET consumo_cad = 0, custo_cad = 0, loss_percent_cad = 0
   WHERE ct.id IN (SELECT a.ct_id FROM _cl_alvos a WHERE a.muda_cad)
     AND NOT EXISTS (SELECT 1 FROM public.cad cc WHERE cc.id = ct.cad_id AND cc.enviado_corte);
  GET DIAGNOSTICS v_res = ROW_COUNT;
  RAISE NOTICE 'consumo_limpeza: cad_tecidos zerados (R2b+R4) = % (backup: % linhas de cad)', v_res, v_bkp;

  -- R3: nada (so relatado acima).

  -- Pos-condicao: o que era para mudar mudou.
  IF EXISTS (SELECT 1 FROM _cl_alvos a JOIN public.plan_tecido_materiais pm ON pm.id = a.pm_id
              WHERE a.muda_plan AND pm.consumo IS DISTINCT FROM a.bom) THEN
    RAISE EXCEPTION 'consumo_limpeza_poscondicao: plan nao refletiu o BOM em alguma linha' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM _cl_alvos a JOIN public.cad_tecidos ct ON ct.id = a.ct_id JOIN public.cad cc ON cc.id = ct.cad_id
              WHERE a.muda_cad AND NOT cc.enviado_corte
                AND (ct.consumo_cad IS DISTINCT FROM 0 OR ct.custo_cad IS DISTINCT FROM 0 OR ct.loss_percent_cad IS DISTINCT FROM 0)) THEN
    RAISE EXCEPTION 'consumo_limpeza_poscondicao: cad nao zerou em alguma linha' USING ERRCODE = 'P0001';
  END IF;
END
$limpeza$;

COMMIT;
