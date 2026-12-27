-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 7: acerto unico da ida (lista, rodar, desfazer e tabela de backup) (20261231999760).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 760) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: 5 funcoes internas NOVAS (EXECUTE fechado) + nenhuma funcao REDEFINIDA:
--   novas: _e2_grade_acerto_lista_core, _e2_grade_acerto_lista, _e2_grade_acerto_foto, _e2_grade_acerto_rodar, _e2_grade_acerto_desfazer.
--   Acerto UNICO da ida da grade (Deploy E, parte d): leva a grade do PRODUTO (ou do pedido de compra, quando ha) para o CARD, produto por produto, ANTES do site novo. 1 tabela de backup + 5 funcoes internas (EXECUTE fechado), rodadas SO pelo kit, sem login:
--     _e2_grade_acerto_lista_core / _e2_grade_acerto_lista: so leitura; todo produto cujo card ou item de pedido difere do produto, com a acao (acerta, pula_anomalia, pula_lacrado, pula_custo_fechado, pula_oc_invalida,
--       pula_oc_fora_proporcao, pula_integrado_cor, pula_sem_proporcao). A lista dos pulados vai ao dono no kit.
--     _e2_grade_acerto_foto: o retrato (produto, variantes, linhas do card, linhas da Explosao) guardado em antes/depois.
--     _e2_grade_acerto_rodar('sim'): por linha 'acerta': trava (cabecalho da OC, depois card e produto), reavalia, grava pelas funcoes de espelho (a Programada e a real CONFIRMADA nao sao tocadas; a real PROVISORIA da
--       Explosao nao enviada acompanha a planejada, decisao do dono E-d4 A), guarda antes/depois. Recusa de negocio de uma linha nao aborta as outras; conflito, deadlock e permissao propagam. Idempotente.
--     _e2_grade_acerto_desfazer(): SO por ordem do dono (SET LOCAL app.confirmo_acerto_e2 = 'sim'); devolve o retrato de antes onde o estado ainda e o de depois; nenhuma volta depende dele.
--   Roda de DIA com o site no ar: as travas por linha sao curtas e o tempo de espera e 3 s (55P03/40P01 desfazem a rodada; basta repetir). As filas de custo e de Kanban disparam no COMMIT: horario calmo.
-- TRAVAS / JANELA: CREATE TABLE/INDEX/FUNCTION (tabela nova; so leitura de catalogo nas existentes). Nada em auth/storage/realtime. lock_timeout 1500ms. Qualquer hora; banco ANTES do site. Idempotente (a ida aceita a tabela ja criada, com linhas).
-- VOLTA: supabase/rollback/20261231999760_e2_grade_acerto_down.sql (FREIO: apaga as 5 funcoes, nao olha dado nem backup; a tabela FICA, como na E1) e supabase/rollback/20261231999760_e2_grade_acerto_down_drop.sql (apaga a tabela mesmo com linhas; exige SET app.confirmo_apagar_bkp_acerto_e2='sim'; nao depende do desfazer). LIFO: antes da 999755_down, da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._e2_grade_acerto_lista_core(text,uuid)   NOVA 9fc1e8dae014c5827cf511d541a7d600
--   public._e2_grade_acerto_lista()   NOVA bde96d31e8ad6271bafd6c3c02ac22ab
--   public._e2_grade_acerto_foto(text,uuid)   NOVA 3182669047bdb1e7d047cd434f53f0d4
--   public._e2_grade_acerto_rodar(text)   NOVA fbf816a26bf8f0713a992b57dcbdd17f
--   public._e2_grade_acerto_desfazer()   NOVA 71f94d605364c5c5456f3f3a2db2927a
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba'),
      ('public._grade_comprado_oc_para_produto(text,uuid,text,boolean)', '223211bef9699d6afc3d2e229e908a12'),
      ('public._grade_comprado_produto_para_card(text,uuid,text)', 'fd1b674f89ded2afbb654f0dae6990ce'),
      ('public._grade_comprado_explosao(uuid,boolean)', '0e06df5333b68377e205775fa483e816'),
      ('public._grade_comprado_diff(jsonb,jsonb)', 'f41be9c8af4c7209661a60226446bfe0')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g99760_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'e2g99760_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._e2_grade_acerto_lista_core(text,uuid)', '9fc1e8dae014c5827cf511d541a7d600'),
      ('public._e2_grade_acerto_lista()', 'bde96d31e8ad6271bafd6c3c02ac22ab'),
      ('public._e2_grade_acerto_foto(text,uuid)', '3182669047bdb1e7d047cd434f53f0d4'),
      ('public._e2_grade_acerto_rodar(text)', 'fbf816a26bf8f0713a992b57dcbdd17f'),
      ('public._e2_grade_acerto_desfazer()', '71f94d605364c5c5456f3f3a2db2927a')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g99760_nova: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- tabela do backup do acerto (nova; a ida aceita a tabela ja criada, mesmo com linhas, desde que o formato seja este)
DO $tab$
BEGIN
  IF to_regclass('public._bkp_e2_grade_acerto') IS NOT NULL
     AND (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum)
            FROM pg_attribute a WHERE a.attrelid = to_regclass('public._bkp_e2_grade_acerto') AND a.attnum > 0 AND NOT a.attisdropped) IS DISTINCT FROM 'id:bigint,tenant_id:uuid,familia:text,produto_id:uuid,modelo_id:uuid,antes:jsonb,depois:jsonb,aplicado_em:timestamp with time zone,desfeito_em:timestamp with time zone,pulado:text' THEN
    RAISE EXCEPTION 'e2g99760_dep: public._bkp_e2_grade_acerto ja existe com outro formato' USING ERRCODE = 'P0001';
  END IF;
END
$tab$;

CREATE TABLE IF NOT EXISTS public._bkp_e2_grade_acerto (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL,
  familia text NOT NULL CHECK (familia IN ('pa', 'pi')),
  produto_id uuid NOT NULL,
  modelo_id uuid,
  antes jsonb,
  depois jsonb,
  aplicado_em timestamp with time zone,
  desfeito_em timestamp with time zone,
  pulado text
);
COMMENT ON TABLE public._bkp_e2_grade_acerto IS 'Acerto unico da ida da grade PA/PI (E2, 20261231999760): o retrato (produto, variantes, linhas do card e da Explosao) ANTES e DEPOIS de cada produto acertado e, em linha sem depois, o produto que o acerto pulou com o motivo em pulado. desfeito_em marca o que foi devolvido. RLS sem policy e sem grant: so o dono (postgres) le.';
ALTER TABLE public._bkp_e2_grade_acerto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._bkp_e2_grade_acerto FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public._bkp_e2_grade_acerto_id_seq FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX IF NOT EXISTS _bkp_e2_grade_acerto_produto_idx ON public._bkp_e2_grade_acerto (familia, produto_id);

CREATE OR REPLACE FUNCTION public._e2_grade_acerto_lista_core(_familia text DEFAULT NULL::text, _produto_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(tenant_id uuid, loja text, familia text, produto_id uuid, modelo_id uuid, ref text, nome text, estado text, fonte text, acao text, muda jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  r record;
  v_dono jsonb;
  v_estado text;
  v_item uuid;
  v_fonte text;
  v_acessorio boolean;
  v_prop jsonb;
  v_pg jsonb;
  v_cg jsonb;
  v_card_dif boolean;
  v_oc_dif boolean;
  v_sem_prop boolean;
  v_anom text;
  v_inv text;
  v_fora text;
  v_integ boolean;
  v_acao text;
  v_motivo text;
  v_loja text;
  v_ctenant uuid;
  v_it_tenant uuid;
  v_it_grupo uuid;
  v_it_prop jsonb;
  v_it_grade jsonb;
  v_it_var jsonb;
  v_it_qtd integer;
  v_pedida jsonb;
  v_var jsonb;
  v_lin jsonb;
  v_soma numeric;
  v_img_it jsonb;
  v_img_p jsonb;
  v_esp uuid[];
  v_novo uuid[];
  v_msg text;
  v_muda jsonb;
BEGIN
  -- LISTA do acerto da ida (so leitura): todo produto acabado/importado cujo CARD difere do produto OU cujo item de OC (encomendado ou recebido) difere do produto, com a acao que o acerto tomaria.
  -- _familia/_produto_id nulos = todos; com valor = so aquele produto (o acerto reavalia a linha depois de travar). Nunca grava (o teste prova).
  -- Acoes (primeira que casa): pula_anomalia (card de outra loja, card com 2 produtos, item de outra loja) -> pula_lacrado -> pula_custo_fechado -> [fonte oc] pula_oc_invalida (sem cores, grupo diferente, cor de outra loja, dado malformado,
  -- total diferente da pedida) -> [fonte oc] pula_oc_fora_proporcao -> [fonte oc] pula_integrado_cor (cores do pedido diferem das chaves da Integracao: o mesmo criterio da funcao do pedido) -> [fonte produto]
  -- pula_sem_proporcao (nao-acessorio sem proporcao e com pecas) -> acerta. fonte = oc quando o produto tem item de pedido (o pedido manda), senao produto (o produto manda no card).
  IF _familia IS NOT NULL AND _familia NOT IN ('pa', 'pi') THEN
    RAISE EXCEPTION 'acerto_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN
    SELECT 'pa'::text AS fam, p.id AS pid, p.tenant_id AS ptenant, p.modelo_id AS pmodelo, p.grupo_id AS pgrupo, p.grade_proporcao AS pprop, p.qtd_total AS pqtd, p.ref AS pref, p.nome AS pnome
      FROM public.produtos_acabados p WHERE (_familia IS NULL OR _familia = 'pa') AND (_produto_id IS NULL OR p.id = _produto_id)
    UNION ALL
    SELECT 'pi'::text, p.id, p.tenant_id, p.modelo_id, p.grupo_id, p.grade_proporcao, p.qtd_total, p.ref, p.nome
      FROM public.produtos_importados p WHERE (_familia IS NULL OR _familia = 'pi') AND (_produto_id IS NULL OR p.id = _produto_id)
    ORDER BY 1, 2
  LOOP
    v_dono := public._grade_comprado_dono(r.fam, r.pid);
    v_estado := v_dono ->> 'estado';
    v_item := nullif(v_dono ->> 'item_id', '')::uuid;
    v_fonte := CASE WHEN v_item IS NOT NULL THEN 'oc' ELSE 'produto' END;
    v_acessorio := coalesce(public._grupo_eh_acessorio(r.pgrupo), false);
    v_prop := public._grade_comprado_prop_canon(r.pprop);
    v_anom := NULL;
    v_inv := NULL;
    v_fora := NULL;
    v_integ := false;
    v_oc_dif := false;
    v_card_dif := false;
    v_sem_prop := false;
    v_it_tenant := NULL;
    v_esp := NULL;
    -- (a) o card difere do produto? mesma conta da sondagem: a grade do produto (proporcao x quantidade por cor) contra as linhas do card, so as cores com grade
    IF r.pmodelo IS NOT NULL THEN
      v_sem_prop := NOT v_acessorio AND v_prop = '{}'::jsonb AND EXISTS (SELECT 1 FROM (SELECT a.qtd FROM public.produto_acabado_variantes a WHERE r.fam = 'pa' AND a.produto_acabado_id = r.pid
                   UNION ALL
                   SELECT b.qtd FROM public.produto_importado_variantes b WHERE r.fam = 'pi' AND b.produto_importado_id = r.pid) v WHERE v.qtd > 0);
      IF v_sem_prop THEN
        v_pg := '{}'::jsonb;
      ELSE
        v_pg := coalesce((SELECT jsonb_object_agg(x.ordem::text, x.g)
                            FROM (SELECT v.ordem, public._grade_comprado_canon(public._pa_grade_variante(r.pgrupo, v_prop, v.qtd)) AS g FROM (SELECT a.ordem, a.qtd FROM public.produto_acabado_variantes a WHERE r.fam = 'pa' AND a.produto_acabado_id = r.pid
                   UNION ALL
                   SELECT b.ordem, b.qtd FROM public.produto_importado_variantes b WHERE r.fam = 'pi' AND b.produto_importado_id = r.pid) v WHERE v.qtd > 0) x
                           WHERE x.g <> '{}'::jsonb), '{}'::jsonb);
      END IF;
      v_cg := coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, public._grade_comprado_canon(mg.grades))
                          FROM public.modelo_grades mg WHERE mg.modelo_id = r.pmodelo AND public._grade_comprado_canon(mg.grades) <> '{}'::jsonb), '{}'::jsonb);
      v_card_dif := v_pg IS DISTINCT FROM v_cg;
    END IF;
    -- (b) o item de OC difere do produto? valida o item como a funcao do pedido valida (a rodada nunca depende desta lista para nao quebrar: ela repete a conferencia por linha)
    IF v_item IS NOT NULL THEN
      IF r.fam = 'pa' THEN
        SELECT it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
          INTO v_it_tenant, v_it_grupo, v_it_prop, v_it_grade, v_it_var, v_it_qtd FROM public.ocs_p_acabado_itens it WHERE it.id = v_item;
      ELSE
        SELECT it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
          INTO v_it_tenant, v_it_grupo, v_it_prop, v_it_grade, v_it_var, v_it_qtd FROM public.ocs_importado_itens it WHERE it.id = v_item;
      END IF;
      BEGIN
        v_pedida := public._pa_grade_pedida_only(coalesce(v_it_grade, '{}'::jsonb));
        v_var := CASE WHEN jsonb_typeof(v_it_var) = 'array' THEN v_it_var ELSE '[]'::jsonb END;
        IF v_it_grupo IS NOT NULL AND v_it_grupo IS DISTINCT FROM r.pgrupo THEN
          v_inv := 'grupo_diferente';
        ELSIF EXISTS (SELECT 1 FROM jsonb_object_keys(v_pedida) k WHERE k !~ '^[0-9]{1,9}$') THEN
          v_inv := 'cor_do_pedido_invalida';
        ELSIF (SELECT count(*) <> count(DISTINCT k::integer) FROM jsonb_object_keys(v_pedida) k) THEN
          v_inv := 'cor_repetida_no_pedido';
        ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE jsonb_typeof(e) <> 'object' OR coalesce(e ->> 'ordem', '') !~ '^[0-9]{1,9}$') THEN
          v_inv := 'ordem_de_cor_invalida';
        ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
                       WHERE nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
          v_inv := 'cor_ou_apelido_invalido';
        ELSIF jsonb_array_length(v_var) = 0 THEN
          v_inv := 'sem_cores';
        ELSIF (SELECT count(*) <> count(DISTINCT (e ->> 'ordem')::integer) FROM jsonb_array_elements(v_var) e) THEN
          v_inv := 'ordem_de_cor_repetida';
        END IF;
        -- cor e apelido do pedido so valem se forem da loja do produto (a mesma conferencia que o pedido faz ao gravar): senao a linha nunca sairia da lista
        IF v_inv IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
                                      WHERE (nullif(e ->> 'cor_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores c WHERE c.id = (e ->> 'cor_id')::uuid AND c.tenant_id = r.ptenant))
                                         OR (nullif(e ->> 'cor_apelido_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores_apelido ap WHERE ap.id = (e ->> 'cor_apelido_id')::uuid AND ap.tenant_id = r.ptenant))) THEN
          v_inv := 'cor_de_outra_loja';
        END IF;
        IF v_inv IS NULL THEN
          v_lin := coalesce((SELECT jsonb_agg(jsonb_build_object('variante_numero', k.key::integer, 'grades', public._grade_comprado_canon(k.value)) ORDER BY k.key::integer) FROM jsonb_each(v_pedida) k), '[]'::jsonb);
          IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lin) l
                      WHERE public._grade_comprado_canon(l -> 'grades') <> '{}'::jsonb
                        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = (l ->> 'variante_numero')::integer)) THEN
            v_inv := 'cor_sem_variante';
          END IF;
        END IF;
        IF v_inv IS NULL THEN
          v_soma := coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_array_elements(v_lin) l, jsonb_each(l -> 'grades') g), 0);
          IF v_soma < 0 OR v_soma > 2147483647 THEN
            v_inv := 'quantidade_fora_do_limite';
          ELSIF v_it_qtd IS DISTINCT FROM v_soma::integer THEN
            v_inv := 'total_diferente_da_pedida';
          END IF;
        END IF;
        IF v_inv IS NULL THEN
          BEGIN
            PERFORM public._grade_comprado_confere(r.pgrupo, v_it_prop, v_lin);
          EXCEPTION WHEN SQLSTATE 'P0001' THEN
            GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
            v_fora := coalesce(nullif(btrim(split_part(v_msg, ':', 1)), ''), 'fora_da_proporcao');
          END;
        END IF;
        IF v_inv IS NULL AND r.pmodelo IS NOT NULL THEN
          SELECT ip.variantes_chaves INTO v_esp FROM public.integracao_produtos ip
           WHERE ip.modelo_id = r.pmodelo AND ip.tenant_id = r.ptenant AND ip.estado IN ('integravel', 'integrado');
          IF FOUND AND v_esp IS NOT NULL THEN
            v_novo := ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid) FROM jsonb_array_elements(v_var) e ORDER BY 1);
            v_integ := v_novo IS DISTINCT FROM v_esp;
          END IF;
        END IF;
        -- a imagem do pedido contra a do produto: quando o dado nao da para ler, conta como diferente
        BEGIN
          v_img_it := coalesce((SELECT jsonb_agg(jsonb_build_array((e ->> 'ordem')::integer, lower(nullif(e ->> 'cor_id', '')), lower(nullif(e ->> 'cor_apelido_id', '')),
                                                                     (SELECT coalesce(sum((g.value #>> '{}')::numeric), 0) FROM jsonb_each(v_pedida -> (e ->> 'ordem')) g)) ORDER BY (e ->> 'ordem')::integer)
                                  FROM jsonb_array_elements(v_var) e), '[]'::jsonb);
          v_img_p := coalesce((SELECT jsonb_agg(jsonb_build_array(v.ordem, lower(v.cor_id::text), lower(v.cor_apelido_id::text), v.qtd::numeric) ORDER BY v.ordem)
                                 FROM (SELECT a.ordem, a.cor_id, a.cor_apelido_id, a.qtd FROM public.produto_acabado_variantes a WHERE r.fam = 'pa' AND a.produto_acabado_id = r.pid
                   UNION ALL
                   SELECT b.ordem, b.cor_id, b.cor_apelido_id, b.qtd FROM public.produto_importado_variantes b WHERE r.fam = 'pi' AND b.produto_importado_id = r.pid) v), '[]'::jsonb);
          v_oc_dif := public._grade_comprado_prop_canon(v_it_prop) IS DISTINCT FROM v_prop OR v_it_qtd IS DISTINCT FROM r.pqtd OR v_img_it IS DISTINCT FROM v_img_p;
        EXCEPTION WHEN OTHERS THEN
          v_oc_dif := true;
        END;
      EXCEPTION WHEN OTHERS THEN
        v_inv := 'dado_malformado';
        v_oc_dif := true;
      END;
    END IF;
    IF NOT v_card_dif AND NOT v_oc_dif THEN
      CONTINUE;
    END IF;
    -- anomalias (loja, vinculo duplo): conferidas ANTES de qualquer trava, porque sem usuario a trava nao confere posse
    IF r.pmodelo IS NOT NULL THEN
      SELECT m.tenant_id INTO v_ctenant FROM public.modelos m WHERE m.id = r.pmodelo;
      IF v_ctenant IS DISTINCT FROM r.ptenant THEN
        v_anom := 'card_de_outra_loja';
      ELSIF (SELECT count(*) FROM public._grade_comprado_produto_do_card(r.pmodelo)) > 1 THEN
        v_anom := 'card_com_dois_produtos';
      END IF;
    END IF;
    IF v_anom IS NULL AND v_item IS NOT NULL AND v_it_tenant IS DISTINCT FROM r.ptenant THEN
      v_anom := 'item_de_outra_loja';
    END IF;
    v_acao := CASE
      WHEN v_anom IS NOT NULL THEN 'pula_anomalia'
      WHEN coalesce((v_dono ->> 'lacrado')::boolean, false) THEN 'pula_lacrado'
      WHEN coalesce((v_dono ->> 'custo_fechado')::boolean, false) THEN 'pula_custo_fechado'
      WHEN v_fonte = 'oc' AND v_inv IS NOT NULL THEN 'pula_oc_invalida'
      WHEN v_fonte = 'oc' AND v_fora IS NOT NULL THEN 'pula_oc_fora_proporcao'
      WHEN v_fonte = 'oc' AND v_integ THEN 'pula_integrado_cor'
      WHEN v_fonte = 'produto' AND v_sem_prop THEN 'pula_sem_proporcao'
      ELSE 'acerta' END;
    v_motivo := CASE v_acao
      WHEN 'pula_anomalia' THEN v_anom
      WHEN 'pula_lacrado' THEN 'card_lacrado'
      WHEN 'pula_custo_fechado' THEN 'custo_fechado'
      WHEN 'pula_oc_invalida' THEN v_inv
      WHEN 'pula_oc_fora_proporcao' THEN v_fora
      WHEN 'pula_integrado_cor' THEN 'cores_do_pedido_diferem_das_da_integracao'
      WHEN 'pula_sem_proporcao' THEN 'produto_sem_proporcao'
      ELSE NULL END;
    SELECT t.nome::text INTO v_loja FROM public.tenants t WHERE t.id = r.ptenant;
    v_muda := jsonb_strip_nulls(jsonb_build_object('card_difere', v_card_dif, 'oc_difere', v_oc_dif, 'oc_numero', v_dono ->> 'oc_numero', 'motivo', v_motivo,
                                                   'qtd_total_produto', r.pqtd, 'qtd_total_item', CASE WHEN v_item IS NOT NULL THEN v_it_qtd END));
    RETURN QUERY SELECT r.ptenant, v_loja, r.fam, r.pid, r.pmodelo, r.pref::text, r.pnome::text, v_estado, v_fonte, v_acao, v_muda;
  END LOOP;
  RETURN;
END
$function$;

CREATE OR REPLACE FUNCTION public._e2_grade_acerto_lista()
 RETURNS TABLE(tenant_id uuid, loja text, familia text, produto_id uuid, modelo_id uuid, ref text, nome text, estado text, fonte text, acao text, muda jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  -- todos os produtos do acerto da ida (so leitura): ver a lista de _familia/_produto_id nulos
  RETURN QUERY SELECT * FROM public._e2_grade_acerto_lista_core(NULL, NULL);
END
$function$;

CREATE OR REPLACE FUNCTION public._e2_grade_acerto_foto(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
DECLARE
  v_modelo uuid;
  v_prod jsonb;
  v_var jsonb;
  v_mg jsonb;
  v_cg jsonb;
BEGIN
  -- retrato do que o acerto pode mudar: a proporcao e a quantidade total do produto, as variantes (linha inteira), as linhas do card e as linhas da Explosao (linha inteira). Fuso fixo: o texto de data e igual em qualquer sessao.
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, jsonb_build_object('grade_proporcao', p.grade_proporcao, 'qtd_total', p.qtd_total) INTO v_modelo, v_prod FROM public.produtos_acabados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.ordem, v.id), '[]'::jsonb) INTO v_var FROM public.produto_acabado_variantes v WHERE v.produto_acabado_id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.modelo_id, jsonb_build_object('grade_proporcao', p.grade_proporcao, 'qtd_total', p.qtd_total) INTO v_modelo, v_prod FROM public.produtos_importados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.ordem, v.id), '[]'::jsonb) INTO v_var FROM public.produto_importado_variantes v WHERE v.produto_importado_id = _produto_id;
  ELSE
    RAISE EXCEPTION 'acerto_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  v_mg := '[]'::jsonb;
  v_cg := '[]'::jsonb;
  IF v_modelo IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.variante_numero, g.id), '[]'::jsonb) INTO v_mg FROM public.modelo_grades g WHERE g.modelo_id = v_modelo;
    SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.variante_numero, g.id), '[]'::jsonb) INTO v_cg FROM public.cad_grades g JOIN public.cad c ON c.id = g.cad_id WHERE c.modelo_id = v_modelo;
  END IF;
  RETURN jsonb_build_object('produto', coalesce(v_prod, '{}'::jsonb), 'variantes', v_var, 'modelo_grades', v_mg, 'cad_grades', v_cg);
END
$function$;

CREATE OR REPLACE FUNCTION public._e2_grade_acerto_rodar(_confirma text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
#variable_conflict use_column
DECLARE
  r record;
  l record;
  v_dono jsonb;
  v_dono2 jsonb;
  v_oc uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_res jsonb;
  v_pulado text;
  v_st text;
  v_msg text;
  v_cod text;
  v_acertados integer := 0;
  v_ja_iguais integer := 0;
  v_total integer := 0;
  v_lista jsonb := '[]'::jsonb;
BEGIN
  -- ACERTO UNICO DA IDA: para cada linha 'acerta' da lista, o pedido (fonte oc) ou o produto (fonte produto) manda; grava pelas funcoes de espelho (a Programada e a real confirmada nunca sao tocadas; a real PROVISORIA
  -- da Explosao nao enviada acompanha a planejada, como o Salvar de hoje). Roda sem usuario: os gatilhos de Lacrado, custo fechado e Integracao nao barram aqui, por isso toda acao pula_* e pulada NO CODIGO.
  -- Por linha: familia/ids conferidos, cabecalho da OC e depois card/produto travados (ordem unica), a linha reavaliada DEPOIS de travar, foto de antes, sub-bloco com a lista fechada de recusas de negocio
  -- (conflito de versao, deadlock, tempo de trava e permissao SOBEM), foto de depois. Idempotente: a 2a rodada nao muda nada. Cada pulo fica 1x na tabela de backup com o motivo.
  IF _confirma IS DISTINCT FROM 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: passe sim' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('lock_timeout', '3s', true);
  PERFORM set_config('app.audit_motivo', 'acerto da ida E2', true);
  FOR r IN SELECT * FROM public._e2_grade_acerto_lista() ORDER BY modelo_id NULLS LAST, familia, produto_id LOOP
    v_total := v_total + 1;
    v_pulado := NULL;
    v_antes := NULL;
    <<linha>>
    BEGIN
      IF r.acao <> 'acerta' THEN
        v_pulado := r.acao;
        EXIT linha;
      END IF;
      v_dono := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono ->> 'modelo_id') IS DISTINCT FROM r.modelo_id::text THEN
        v_pulado := 'recusa:vinculo_mudou';
        EXIT linha;
      END IF;
      v_oc := nullif(v_dono ->> 'oc_id', '')::uuid;
      IF v_oc IS NOT NULL THEN
        IF r.familia = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = v_oc FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = v_oc FOR UPDATE;
        END IF;
      END IF;
      PERFORM public._grade_comprado_travar(ARRAY[r.modelo_id], r.familia, ARRAY[r.produto_id]);
      v_dono2 := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono2 ->> 'modelo_id') IS DISTINCT FROM (v_dono ->> 'modelo_id') OR (v_dono2 ->> 'oc_id') IS DISTINCT FROM (v_dono ->> 'oc_id') THEN
        v_pulado := 'recusa:vinculo_mudou';
        EXIT linha;
      END IF;
      SELECT * INTO l FROM public._e2_grade_acerto_lista_core(r.familia, r.produto_id);
      IF NOT FOUND THEN
        v_ja_iguais := v_ja_iguais + 1;
        EXIT linha;
      END IF;
      IF l.acao <> 'acerta' THEN
        v_pulado := l.acao;
        EXIT linha;
      END IF;
      v_antes := public._e2_grade_acerto_foto(r.familia, r.produto_id);
      BEGIN
        IF l.fonte = 'oc' THEN
          v_res := public._grade_comprado_oc_para_produto(r.familia, nullif(v_dono2 ->> 'item_id', '')::uuid, 'Acerto da ida E2', true);
        ELSE
          v_res := public._grade_comprado_produto_para_card(r.familia, r.produto_id, 'Acerto da ida E2');
        END IF;
      EXCEPTION WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
        GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        v_cod := btrim(split_part(v_msg, ':', 1));
        IF NOT ((v_st = 'P0001' AND v_cod = ANY (ARRAY['grade_fora_proporcao', 'grade_grupo_diferente', 'grade_linhas_invalidas', 'grade_linha_invalida', 'grade_cor_sem_variante', 'grade_total_invalido',
                                                     'grade_nao_fecha', 'grade_pc_so_interno', 'grade_incoerente_invalido', 'sobra_nao_confirmada', 'loja_diferente']))
             OR (v_st = '42501' AND v_cod = ANY (ARRAY['integracao_travado', 'lacrado_grade_travada']))) THEN
          RAISE;
        END IF;
        v_pulado := 'recusa:' || v_cod;
      END;
      IF v_pulado IS NOT NULL THEN
        EXIT linha;
      END IF;
      v_depois := public._e2_grade_acerto_foto(r.familia, r.produto_id);
      IF v_depois IS NOT DISTINCT FROM v_antes THEN
        v_pulado := 'sem_efeito' || coalesce(':' || (v_res ->> 'pulou'), '');
        EXIT linha;
      END IF;
      INSERT INTO public._bkp_e2_grade_acerto (tenant_id, familia, produto_id, modelo_id, antes, depois, aplicado_em)
      VALUES (r.tenant_id, r.familia, r.produto_id, r.modelo_id, v_antes, v_depois, now());
      v_acertados := v_acertados + 1;
    END linha;
    IF v_pulado IS NOT NULL THEN
      INSERT INTO public._bkp_e2_grade_acerto (tenant_id, familia, produto_id, modelo_id, antes, pulado)
      SELECT r.tenant_id, r.familia, r.produto_id, r.modelo_id, v_antes, v_pulado
       WHERE NOT EXISTS (SELECT 1 FROM public._bkp_e2_grade_acerto b WHERE b.familia = r.familia AND b.produto_id = r.produto_id AND b.pulado = v_pulado AND b.aplicado_em IS NULL AND b.desfeito_em IS NULL);
      v_lista := v_lista || jsonb_build_array(jsonb_build_object('familia', r.familia, 'produto_id', r.produto_id, 'ref', r.ref, 'pulado', v_pulado, 'muda', r.muda));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('acertados', v_acertados, 'ja_iguais', v_ja_iguais, 'na_lista', v_total, 'pulados', v_lista);
END
$function$;

CREATE OR REPLACE FUNCTION public._e2_grade_acerto_desfazer()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
#variable_conflict use_column
DECLARE
  r record;
  v_dono jsonb;
  v_dono2 jsonb;
  v_atual jsonb;
  v_pulado text;
  v_motivo text;
  v_tab text;
  v_ent text;
  v_msg text;
  v_esp uuid[];
  v_novo uuid[];
  v_sil text;
  v_ma jsonb;
  v_md jsonb;
  v_d jsonb;
  v_restaurados integer := 0;
  v_editados jsonb := '[]'::jsonb;
  v_nao jsonb := '[]'::jsonb;
BEGIN
  -- DESFAZER do acerto (SO por ordem do dono; nenhuma volta depende dele): devolve o retrato de ANTES onde o estado de agora ainda e o de DEPOIS (o mais novo primeiro); o que mudou depois NAO e tocado:
  -- recebe desfeito_em + pulado = editado_depois e volta na lista. Card lacrado, custo fechado ou cores travadas pela Integracao agora: nao desfaz essa linha (ela segue aberta; volta na lista do retorno).
  -- Confere o retrato inteiro depois de devolver; se nao fechar, o sub-bloco desfaz so aquela linha. Cada linha devolvida deixa 1 evento na Auditoria (autor: sistema, motivo declarado).
  IF coalesce(current_setting('app.confirmo_acerto_e2', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: rode dentro de BEGIN com SET LOCAL app.confirmo_acerto_e2 = sim' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('lock_timeout', '3s', true);
  PERFORM set_config('app.audit_motivo', 'desfazer do acerto da ida E2', true);
  FOR r IN SELECT b.* FROM public._bkp_e2_grade_acerto b WHERE b.aplicado_em IS NOT NULL AND b.desfeito_em IS NULL AND b.pulado IS NULL ORDER BY b.modelo_id NULLS LAST, b.id DESC LOOP
    v_pulado := NULL;
    v_motivo := NULL;
    <<linha>>
    BEGIN
      v_dono := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono ->> 'oc_id') IS NOT NULL THEN
        IF r.familia = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = (v_dono ->> 'oc_id')::uuid FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = (v_dono ->> 'oc_id')::uuid FOR UPDATE;
        END IF;
      END IF;
      PERFORM public._grade_comprado_travar(ARRAY[(v_dono ->> 'modelo_id')::uuid], r.familia, ARRAY[r.produto_id]);
      v_dono2 := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono2 ->> 'modelo_id') IS DISTINCT FROM (v_dono ->> 'modelo_id') OR (v_dono2 ->> 'oc_id') IS DISTINCT FROM (v_dono ->> 'oc_id') OR (v_dono2 ->> 'modelo_id') IS DISTINCT FROM r.modelo_id::text THEN
        v_motivo := 'vinculo_mudou';
        EXIT linha;
      END IF;
      v_atual := public._e2_grade_acerto_foto(r.familia, r.produto_id);
      IF v_atual IS DISTINCT FROM r.depois THEN
        v_pulado := 'editado_depois';
        EXIT linha;
      END IF;
      IF coalesce((v_dono2 ->> 'lacrado')::boolean, false) THEN
        v_motivo := 'card_lacrado_agora';
        EXIT linha;
      END IF;
      IF coalesce((v_dono2 ->> 'custo_fechado')::boolean, false) THEN
        v_motivo := 'custo_fechado_agora';
        EXIT linha;
      END IF;
      -- a real recebida ou confirmada pelo controle de qualidade e a Explosao enviada ao PCP nunca sao tocadas: se o recebimento, o controle de qualidade ou o envio vieram DEPOIS do acerto e devolver o retrato mudaria
      -- as linhas da Explosao, a linha INTEIRA fica como esta (produto e card tambem; devolver so uma parte deixaria o produto diferente da real). Linha em estado real cujo retrato de antes ja tinha a mesma Explosao segue desfazendo.
      IF r.modelo_id IS NOT NULL
         AND (coalesce(v_dono2 ->> 'estado', '') = 'real' OR EXISTS (SELECT 1 FROM public.cad c WHERE c.modelo_id = r.modelo_id AND coalesce(c.enviado_corte, false)))
         AND (r.antes -> 'cad_grades') IS DISTINCT FROM (v_atual -> 'cad_grades') THEN
        v_motivo := 'real_ou_enviado_depois';
        EXIT linha;
      END IF;
      IF r.modelo_id IS NOT NULL THEN
        SELECT ip.variantes_chaves INTO v_esp FROM public.integracao_produtos ip
         WHERE ip.modelo_id = r.modelo_id AND ip.tenant_id = r.tenant_id AND ip.estado IN ('integravel', 'integrado');
        IF FOUND AND v_esp IS NOT NULL THEN
          v_novo := ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid) FROM jsonb_array_elements(r.antes -> 'variantes') e ORDER BY 1);
          IF v_novo IS DISTINCT FROM v_esp THEN
            v_motivo := 'integracao_travada_agora';
            EXIT linha;
          END IF;
        END IF;
      END IF;
      v_tab := CASE WHEN r.familia = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END;
      v_ent := CASE WHEN r.familia = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END;
      -- grade do card de agora (antes de devolver): serve de base para o registro da volta, com as chaves da casa 'Grade v<n> <tamanho>'
      v_ma := coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades)) FROM public.modelo_grades mg WHERE mg.modelo_id = r.modelo_id), '{}'::jsonb);
      BEGIN
        -- o UPDATE do produto fica sem o registro automatico (o evento proprio abaixo leva o autor e o motivo)
        v_sil := coalesce(current_setting('app.audit_silencio', true), '');
        PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
        IF r.familia = 'pa' THEN
          UPDATE public.produtos_acabados SET grade_proporcao = nullif(r.antes #> '{produto,grade_proporcao}', 'null'::jsonb), qtd_total = (r.antes #>> '{produto,qtd_total}')::integer, updated_at = now() WHERE id = r.produto_id;
          DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = r.produto_id;
          INSERT INTO public.produto_acabado_variantes SELECT (jsonb_populate_record(NULL::public.produto_acabado_variantes, e)).* FROM jsonb_array_elements(r.antes -> 'variantes') e;
        ELSE
          UPDATE public.produtos_importados SET grade_proporcao = nullif(r.antes #> '{produto,grade_proporcao}', 'null'::jsonb), qtd_total = (r.antes #>> '{produto,qtd_total}')::integer, updated_at = now() WHERE id = r.produto_id;
          DELETE FROM public.produto_importado_variantes WHERE produto_importado_id = r.produto_id;
          INSERT INTO public.produto_importado_variantes SELECT (jsonb_populate_record(NULL::public.produto_importado_variantes, e)).* FROM jsonb_array_elements(r.antes -> 'variantes') e;
        END IF;
        PERFORM set_config('app.audit_silencio', v_sil, true);
        IF r.modelo_id IS NOT NULL THEN
          DELETE FROM public.modelo_grades WHERE modelo_id = r.modelo_id;
          INSERT INTO public.modelo_grades SELECT (jsonb_populate_record(NULL::public.modelo_grades, e)).* FROM jsonb_array_elements(r.antes -> 'modelo_grades') e;
          DELETE FROM public.cad_grades g USING public.cad c
           WHERE g.cad_id = c.id AND c.modelo_id = r.modelo_id
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r.antes -> 'cad_grades') e WHERE (e ->> 'id')::uuid = g.id);
          INSERT INTO public.cad_grades SELECT (jsonb_populate_record(NULL::public.cad_grades, e)).* FROM jsonb_array_elements(r.antes -> 'cad_grades') e
          ON CONFLICT (id) DO UPDATE SET cad_id = EXCLUDED.cad_id, variante_numero = EXCLUDED.variante_numero, grades_planejadas = EXCLUDED.grades_planejadas, grades_reais = EXCLUDED.grades_reais,
                                         grade_total_planejada = EXCLUDED.grade_total_planejada, grade_total_real = EXCLUDED.grade_total_real;
        END IF;
        IF public._e2_grade_acerto_foto(r.familia, r.produto_id) IS DISTINCT FROM r.antes THEN
          RAISE EXCEPTION 'acerto_desfazer_incoerente: o retrato nao fechou' USING ERRCODE = 'P0001';
        END IF;
        PERFORM public._audit_acao('editou', v_ent, v_tab, r.produto_id, r.tenant_id, 'Acerto da ida E2 desfeito', jsonb_build_object('Acerto da ida E2', jsonb_build_object('para', 'grade devolvida ao estado de antes')));
        -- o card tambem deixa o rastro da volta: o que mudou na grade do card e nas linhas da Explosao (planejada e real provisoria, 2 registros), com as chaves da casa 'Grade v<n> <tamanho>' (de/para)
        IF r.modelo_id IS NOT NULL THEN
          v_md := coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades)) FROM public.modelo_grades mg WHERE mg.modelo_id = r.modelo_id), '{}'::jsonb);
          v_d := public._grade_comprado_diff(v_ma, v_md);
          IF v_d <> '{}'::jsonb THEN
            PERFORM public._audit_acao('editou', 'Grade', 'modelo_grades', r.modelo_id, r.tenant_id, 'Acerto da ida E2 desfeito: grade devolvida ao card', v_d);
          END IF;
          v_d := public._grade_comprado_diff(
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_planejadas')) FROM jsonb_array_elements(r.depois -> 'cad_grades') e), '{}'::jsonb),
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_planejadas')) FROM jsonb_array_elements(r.antes -> 'cad_grades') e), '{}'::jsonb));
          IF v_d <> '{}'::jsonb THEN
            PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', r.modelo_id, r.tenant_id, 'Acerto da ida E2 desfeito: grade planejada da Explosao devolvida', v_d);
          END IF;
          v_d := public._grade_comprado_diff(
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_reais')) FROM jsonb_array_elements(r.depois -> 'cad_grades') e), '{}'::jsonb),
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_reais')) FROM jsonb_array_elements(r.antes -> 'cad_grades') e), '{}'::jsonb));
          IF v_d <> '{}'::jsonb THEN
            PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', r.modelo_id, r.tenant_id, 'Acerto da ida E2 desfeito: grade real provisoria da Explosao devolvida', v_d);
          END IF;
        END IF;
      EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
        IF btrim(split_part(v_msg, ':', 1)) <> 'acerto_desfazer_incoerente' THEN
          RAISE;
        END IF;
        v_motivo := 'restauro_incoerente';
      END;
    END linha;
    IF v_pulado IS NOT NULL THEN
      UPDATE public._bkp_e2_grade_acerto SET desfeito_em = now(), pulado = v_pulado WHERE id = r.id;
      v_editados := v_editados || jsonb_build_array(jsonb_build_object('id', r.id, 'familia', r.familia, 'produto_id', r.produto_id, 'pulado', v_pulado));
    ELSIF v_motivo IS NOT NULL THEN
      v_nao := v_nao || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', r.id, 'familia', r.familia, 'produto_id', r.produto_id, 'motivo', v_motivo,
                                                                                 'pulado', CASE WHEN v_motivo = 'real_ou_enviado_depois' THEN v_motivo END)));
    ELSE
      UPDATE public._bkp_e2_grade_acerto SET desfeito_em = now() WHERE id = r.id;
      v_restaurados := v_restaurados + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('restaurados', v_restaurados, 'editados_depois', v_editados, 'nao_desfeitos', v_nao);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._e2_grade_acerto_lista_core(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._e2_grade_acerto_lista() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._e2_grade_acerto_foto(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._e2_grade_acerto_rodar(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._e2_grade_acerto_desfazer() FROM PUBLIC, anon, authenticated;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._e2_grade_acerto_lista_core(text,uuid)', '9fc1e8dae014c5827cf511d541a7d600'),
      ('public._e2_grade_acerto_lista()', 'bde96d31e8ad6271bafd6c3c02ac22ab'),
      ('public._e2_grade_acerto_foto(text,uuid)', '3182669047bdb1e7d047cd434f53f0d4'),
      ('public._e2_grade_acerto_rodar(text)', 'fbf816a26bf8f0713a992b57dcbdd17f'),
      ('public._e2_grade_acerto_desfazer()', '71f94d605364c5c5456f3f3a2db2927a')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g99760_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text IN ('{search_path=public}', '{search_path=public,TimeZone=UTC}') FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION 'e2g99760_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e2g99760_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regclass('public._bkp_e2_grade_acerto') IS NULL OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public._bkp_e2_grade_acerto')) THEN
    RAISE EXCEPTION 'e2g99760_pos: a tabela do backup nao existe ou esta sem RLS' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = to_regclass('public._bkp_e2_grade_acerto')) THEN
    RAISE EXCEPTION 'e2g99760_pos: a tabela do backup nao pode ter policy' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) AS papel LOOP
    IF has_table_privilege(f.papel, to_regclass('public._bkp_e2_grade_acerto'), 'SELECT, INSERT, UPDATE, DELETE') THEN
      RAISE EXCEPTION 'e2g99760_pos: % ficou com acesso a tabela do backup', f.papel USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
