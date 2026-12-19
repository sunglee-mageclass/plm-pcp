-- SALVAR A EXPLOSAO DEPOIS DE ENVIADA REFAZ A BAIXA, COM CONFIRMACAO E REGISTRO (pedido do dono 18/dez/2026, Deploy B; plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md, D1-D8).
-- O banco e quem decide. Num produto JA enviado (cad.enviado_corte), salvar_explosao compara o GRAVADO antes e depois do Salvar: metragem enviada por cor, "a separar" por grupo (aviamento x variante), "a enviar" por
-- linha de insumo (total e mapa por tamanho). Vazio <> 0 (nunca COALESCE para 0). Folhas nao contam.
--   1) salvar_explosao: mudou quantidade e _enviar = false -> P0001 `explosao_muda_baixa` (a txn volta e desfaz o que os 3 gravadores escreveram). _enviar = true e a confirmacao: grava, exige a conferencia (64o), refaz a
--      baixa de tecido (a mesma funcao do Reenviar, que NAO muda) e grava UM registro critico na Auditoria (verbo alterou_baixa se mudou quantidade, refez_baixa se so refez), com quem/quando, antes e depois, por cor
--      (enviada, baixada, falta), por aviamento e por insumo, e a situacao do produto (servico lancado / CQ / lancado). O registro e CRITICO e fica FORA de qualquer EXCEPTION WHEN OTHERS: falhou, a baixa nao muda.
--      Em produto enviado ele SUBSTITUI o "Editou Explosao" do 64o (um registro, nao dois); produto nao enviado: Auditoria igual a antes. O bloco (I3) do 64o (numero -> vazio = explosao_esvaziar_enviado) fica intacto.
--      Em produto enviado a versao da tela e OBRIGATORIA (`explosao_rev_obrigatoria`). Ordem das travas (D4): a trava do corte da loja ANTES da linha do produto (a ordem do Reverter), quando o produto esta enviado ou _enviar = true.
--      O retorno ganha `baixa: {refeita, mudou}`; as chaves de hoje seguem iguais. Nenhuma assinatura muda.
--   2) As 3 estreitas antigas (salvar_explosao_metragem / _aviamento_separar / _etiqueta_enviar) RECUSAM em produto enviado (`explosao_use_salvar`), depois da checagem de existencia/loja. A ACL fica EXATAMENTE como esta
--      (duas delas tem EXECUTE fechado desde a 420000: a guarda grava a ACL de antes e a pos-condicao confere).
--   3) baixar_estoque_tecido_corte (o Reenviar antigo, sem tela): trava do corte da loja antes da versao do produto e o mesmo registro (refez_baixa) em produto ja enviado.
--   4) 5 funcoes NOVAS: _explosao_baixa_foto(uuid) (a foto do que mexe no estoque), _explosao_baixa_conta(uuid[]) (a conta metragem x baixa por cor), _explosao_baixa_divergencia(uuid) (o detector de 1 produto),
--      explosao_baixa_divergencias() (a RPC de leitura da loja: portao de modulo e de ver a pagina) e _explosao_baixa_registrar(...) (o registro critico). Nada e corrigido sozinho: o detector so LE.
--      Limite do detector: 1 CENTAVO (|round(diferenca, 2)| >= 0,01; a diferenca sai arredondada UMA vez a 2 casas), o mesmo da tela e da consulta do Passo 0. A foto compara o mapa por tamanho do insumo
--      NORMALIZADO (so tamanho com valor numerico, em centavos: `{"P": null}` = `{}` = sem mapa); a Explosao NAO grava o mapa (as _core nao mudam), entao antes e depois do Salvar ele e o mesmo.
-- TRAVA: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora; idempotente (aceita o ANTES ou o DEPOIS de cada funcao).
-- GUARDAS (P0001, nada muda): bxe_dep_auditoria (a Auditoria 610000/620000 tem de estar viva: _audit_acao/_audit_autor e a coluna audit_log.verbo), bxe_dep_loss (os helpers da 420000 do loss), bxe_fn (texto inesperado de uma das
--   5 funcoes: outra frente mexeu; gere de novo) e bxe_acl (ACL inesperada). A guarda NAO fixa o md5 das funcoes da Auditoria.
-- DEPLOY: banco ANTES do site (aba velha salvando mudanca de quantidade em produto enviado recebe `explosao_muda_baixa`: "recarregue a pagina"). Ordem: 64o no ar -> migrations da Auditoria ate 620000 -> ESTA -> site.
-- VOLTA: supabase/rollback/20261231700000_explosao_baixa_ao_salvar_down.sql (devolve o texto de ANTES das 5 funcoes e a ACL EXATA; as 5 funcoes novas FICAM no catalogo, INERTES: nada as chama e nenhuma cita os helpers da 420000).
--   Roda ANTES do _down da 420000. Baixas refeitas e registros gravados FICAM (sao a verdade do estoque).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)
--     ANTES  d7849ee9f7515a4bce1fef719df8dde4
--     DEPOIS b745e9ad4cd9b0407d016bc686d59c32
--   public.baixar_estoque_tecido_corte(uuid,integer)
--     ANTES  479cdb6b622619c568872ec6de81f556
--     DEPOIS dda4d222f3117ee89d33b27215aeecb1
--   public.salvar_explosao_metragem(uuid,jsonb,integer)
--     ANTES  c113acb773c52f6d0b5e334e00cbc251
--     DEPOIS 8ef396958f9307dd1113edc0adcc94d6
--   public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)
--     ANTES  0cbf27161f527e91b13a1e625884ec3e
--     DEPOIS 367e4c76b6881f3bd0ffbd0376c916a2
--   public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)
--     ANTES  cbe72977377fe1d243e89aae65fdab74
--     DEPOIS dcecd52a92d317b42a0e749a6d6e27f8
-- Funcoes NOVAS (md5 DEPOIS; a guarda aceita ausente ou este texto, nunca outro):
--   public._explosao_baixa_foto(uuid)
--     NOVA   DEPOIS 87a7eaf985cbe4c5d4f59f7f1a6539e6
--   public._explosao_baixa_conta(uuid[])
--     NOVA   DEPOIS 4fe6e2582db9a690ed160c2102c93820
--   public._explosao_baixa_divergencia(uuid)
--     NOVA   DEPOIS 611e678bb6623310833423b8999bb145
--   public.explosao_baixa_divergencias()
--     NOVA   DEPOIS d5a7ed5cc8e1e035534235f126e15f5a
--   public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)
--     NOVA   DEPOIS 6fd04a1b744417fcfcd6209acad42f06
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
BEGIN
  IF to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL OR to_regprocedure('public._audit_autor()') IS NULL
     OR to_regclass('public.audit_log') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.audit_log') AND a.attname = 'verbo' AND a.attnum > 0 AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'bxe_dep_auditoria: a Auditoria global (610000/620000: _audit_acao, _audit_autor e a coluna audit_log.verbo) nao esta viva - aplique-a antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._explosao_exige_conferencia(uuid)') IS NULL OR to_regprocedure('public._explosao_foto(uuid)') IS NULL THEN
    RAISE EXCEPTION 'bxe_dep_loss: os helpers da 420000 (_explosao_exige_conferencia, _explosao_foto) nao existem - aplique o loss (400000-440000) antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'd7849ee9f7515a4bce1fef719df8dde4', 'b745e9ad4cd9b0407d016bc686d59c32'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '479cdb6b622619c568872ec6de81f556', 'dda4d222f3117ee89d33b27215aeecb1'),
      ('public.salvar_explosao_metragem(uuid,jsonb,integer)', 'c113acb773c52f6d0b5e334e00cbc251', '8ef396958f9307dd1113edc0adcc94d6'),
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)', '0cbf27161f527e91b13a1e625884ec3e', '367e4c76b6881f3bd0ffbd0376c916a2'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)', 'cbe72977377fe1d243e89aae65fdab74', 'dcecd52a92d317b42a0e749a6d6e27f8')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'bxe_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) NOT IN ('{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}', '{postgres=X/postgres,service_role=X/postgres}') THEN
      RAISE EXCEPTION 'bxe_acl: % com ACL inesperada - a volta nao conseguiria devolve-la exata; confira os GRANTs', r.sig USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.bxe700_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_baixa_foto(uuid)', '87a7eaf985cbe4c5d4f59f7f1a6539e6'),
      ('public._explosao_baixa_conta(uuid[])', '4fe6e2582db9a690ed160c2102c93820'),
      ('public._explosao_baixa_divergencia(uuid)', '611e678bb6623310833423b8999bb145'),
      ('public.explosao_baixa_divergencias()', 'd5a7ed5cc8e1e035534235f126e15f5a'),
      ('public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)', '6fd04a1b744417fcfcd6209acad42f06')
    ) AS t(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'bxe_fn: % ja existe com outro texto (md5 %) - gere de novo ou desfaca a frente que o mexeu', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- 5 funcoes NOVAS (texto canonico do catalogo). A de baixo depende das de cima so em tempo de execucao (plpgsql); as SQL (divergencia) dependem da conta: por isso esta ordem.
CREATE OR REPLACE FUNCTION public._explosao_baixa_foto(_cad_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- O que, no CAD de um produto, mexe no estoque (a regra de "mudou" do Salvar depois de enviado; mesma regra da fixture tests/fixtures/explosao-baixa-casos.ts):
  --   "t:<cad_tecido_variantes.id>" = metragem enviada da cor (null = vazio; so linha com cor, que e a que entra na baixa; folhas NAO contam);
  --   "a:<aviamento>|<variante>"    = "a separar" do GRUPO (soma das linhas; null = todas vazias);
  --   "i:<cad_etiquetas.id>"        = {"v": "a enviar" (null = vazio), "m": mapa por tamanho NORMALIZADO: so o tamanho com valor NUMERICO, em centavos (valor nulo ou texto = tamanho que nao existe, como na regra
  --                                   da tela: `{"P": null}` = `{}` = sem mapa; tamanho AUSENTE <> tamanho 0)}.
  -- jsonb compara numero por valor (100.00 = 100) e null <> 0, entao vazio <> 0 sem nenhum COALESCE para 0.
  SELECT coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb)
    FROM (
      SELECT 't:' || ctv.id::text AS k, coalesce(to_jsonb(ctv.metragem_enviada), 'null'::jsonb) AS v
        FROM public.cad_tecidos ct
        JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
       WHERE ct.cad_id = _cad_id AND ctv.variante_tecido_id IS NOT NULL
      UNION ALL
      SELECT 'a:' || ca.aviamento_id::text || '|' || coalesce(ca.variante_aviamento_id::text, '') AS k,
             CASE WHEN count(ca.quantidade_separar) = 0 THEN 'null'::jsonb ELSE to_jsonb(sum(ca.quantidade_separar)) END AS v
        FROM public.cad_aviamentos ca
       WHERE ca.cad_id = _cad_id AND ca.aviamento_id IS NOT NULL
       GROUP BY ca.aviamento_id, ca.variante_aviamento_id
      UNION ALL
      SELECT 'i:' || ce.id::text AS k,
             jsonb_build_object('v', ce.quantidade_enviar,
                                'm', coalesce((SELECT jsonb_object_agg(mk.key, round(mk.value::numeric, 2))
                                                 FROM jsonb_each(CASE WHEN jsonb_typeof(ce.enviar_por_tamanho) = 'object' THEN ce.enviar_por_tamanho ELSE '{}'::jsonb END) AS mk
                                                WHERE jsonb_typeof(mk.value) = 'number'), '{}'::jsonb)) AS v
        FROM public.cad_etiquetas ce
       WHERE ce.cad_id = _cad_id
    ) x
$function$;

CREATE OR REPLACE FUNCTION public._explosao_baixa_conta(_cad_ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- A conta metragem x baixa POR COR de cada produto ENVIADO da lista: enviada = soma da metragem enviada (so linha com cor e metragem > 0: o filtro da baixa); baixada = soma do livro
  -- (estoque_tecido_baixas do produto); falta = soma do `deficit` de cad.deficit_corte, juntado por (tipo, numero, ordem) com a linha do CAD (NAO pelo campo "variante" do deficit, que guarda o
  -- rotulo quando a cor tem nome); diferenca = enviada - (baixada + falta), arredondada UMA vez a 2 casas (centavos; meio centavo sobe). Cor que so existe no livro (saiu do CAD) tambem entra (enviada 0). Nada e corrigido por aqui: so leitura.
  -- Devolve [{cad_id, modelo_id, variante_tecido_id, tecido, variante, enviada, baixada, falta, diferenca}], ordenado por produto, tecido e cor.
  WITH cads AS (
    SELECT c.id, c.modelo_id, c.deficit_corte
      FROM public.cad c
     WHERE c.id = ANY(_cad_ids) AND c.enviado_corte
  ), env AS (
    SELECT c.id AS cad_id, ctv.variante_tecido_id, sum(ctv.metragem_enviada) AS enviada
      FROM cads c
      JOIN public.cad_tecidos ct ON ct.cad_id = c.id
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ctv.variante_tecido_id IS NOT NULL AND COALESCE(ctv.metragem_enviada, 0) > 0
     GROUP BY c.id, ctv.variante_tecido_id
  ), bx AS (
    SELECT b.cad_id, b.variante_tecido_id, sum(b.quantidade) AS baixada
      FROM public.estoque_tecido_baixas b
      JOIN cads c ON c.id = b.cad_id
     GROUP BY b.cad_id, b.variante_tecido_id
  ), fl AS (
    SELECT c.id AS cad_id, ctv.variante_tecido_id, sum((d ->> 'deficit')::numeric) AS falta
      FROM cads c
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.deficit_corte) = 'array' THEN c.deficit_corte ELSE '[]'::jsonb END) AS d
      JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = d ->> 'tipo' AND ct.numero = (d ->> 'numero')::int
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id AND ctv.ordem = (d ->> 'ordem')::int
     WHERE jsonb_typeof(d) = 'object'
       AND COALESCE(d ->> 'deficit', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
       AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$'
       AND ctv.variante_tecido_id IS NOT NULL
     GROUP BY c.id, ctv.variante_tecido_id
  ), conta AS (
    SELECT coalesce(e.cad_id, b.cad_id, f.cad_id) AS cad_id,
           coalesce(e.variante_tecido_id, b.variante_tecido_id, f.variante_tecido_id) AS vid,
           coalesce(e.enviada, 0) AS enviada, coalesce(b.baixada, 0) AS baixada, coalesce(f.falta, 0) AS falta
      FROM env e
      FULL JOIN bx b ON b.cad_id = e.cad_id AND b.variante_tecido_id = e.variante_tecido_id
      FULL JOIN fl f ON f.cad_id = coalesce(e.cad_id, b.cad_id) AND f.variante_tecido_id = coalesce(e.variante_tecido_id, b.variante_tecido_id)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'cad_id', k.cad_id, 'modelo_id', c.modelo_id, 'variante_tecido_id', k.vid,
           'tecido', coalesce(a.nome, 'Tecido'), 'variante', coalesce(vt.nome_variante, k.vid::text),
           'enviada', k.enviada, 'baixada', k.baixada, 'falta', k.falta,
           'diferenca', round(k.enviada - (k.baixada + k.falta), 2))
         ORDER BY k.cad_id, coalesce(a.nome, ''), coalesce(vt.nome_variante, k.vid::text), k.vid), '[]'::jsonb)
    FROM conta k
    JOIN cads c ON c.id = k.cad_id
    LEFT JOIN public.variantes_tecido vt ON vt.id = k.vid
    LEFT JOIN public.artigos a ON a.id = vt.artigo_id
$function$;

CREATE OR REPLACE FUNCTION public._explosao_baixa_divergencia(_cad_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- O detector de UM produto: {cad_id, modelo_id, cores: [{variante, enviada, baixada, falta, diferenca}]} so com as cores em que a metragem enviada NAO fecha com baixa + falta
  -- (limite de 1 centavo, o mesmo da tela e do Passo 0: |diferenca| >= 0,01 com a diferenca ja arredondada a 2 casas). Sem divergencia: cores = []. Produto que nao existe: null. Produto nao enviado: cores = [] (ainda nao ha baixa a conferir).
  SELECT CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object(
           'cad_id', c.id, 'modelo_id', c.modelo_id,
           'cores', coalesce((
             SELECT jsonb_agg(jsonb_build_object('variante', e.v -> 'variante', 'enviada', e.v -> 'enviada', 'baixada', e.v -> 'baixada', 'falta', e.v -> 'falta', 'diferenca', e.v -> 'diferenca') ORDER BY e.o)
               FROM jsonb_array_elements(public._explosao_baixa_conta(ARRAY[_cad_id])) WITH ORDINALITY AS e(v, o)
              WHERE abs((e.v ->> 'diferenca')::numeric) >= 0.01), '[]'::jsonb)) END
    FROM (SELECT 1) x
    LEFT JOIN public.cad c ON c.id = _cad_id
$function$;

CREATE OR REPLACE FUNCTION public.explosao_baixa_divergencias()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  IF NOT public.user_can_view('producao_explosao') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: producao_explosao' USING ERRCODE='42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  -- A lista da loja (so leitura; nada e corrigido): os produtos ENVIADOS em que a metragem nao fecha com baixa + falta, so com as cores que divergem. Sem nenhum: [].
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('cad_id', g.cad_id, 'modelo_id', g.modelo_id, 'cores', g.cores) ORDER BY g.cad_id)
      FROM (
        SELECT (e.v ->> 'cad_id')::uuid AS cad_id, (e.v ->> 'modelo_id')::uuid AS modelo_id,
               jsonb_agg(jsonb_build_object('variante', e.v -> 'variante', 'enviada', e.v -> 'enviada', 'baixada', e.v -> 'baixada', 'falta', e.v -> 'falta', 'diferenca', e.v -> 'diferenca') ORDER BY e.o) AS cores
          FROM jsonb_array_elements(public._explosao_baixa_conta((SELECT array_agg(c.id) FROM public.cad c WHERE c.tenant_id = v_tenant AND c.enviado_corte))) WITH ORDINALITY AS e(v, o)
         WHERE abs((e.v ->> 'diferenca')::numeric) >= 0.01
         GROUP BY (e.v ->> 'cad_id')::uuid, (e.v ->> 'modelo_id')::uuid
      ) g
  ), '[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public._explosao_baixa_registrar(_cad_id uuid, _mudou boolean, _foto_antes jsonb, _foto_depois jsonb, _cores_antes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid; v_modelo uuid; v_cores1 jsonb; v_dados jsonb := '{}'::jsonb; v_x jsonb; v_sit text;
BEGIN
  -- UM registro por Salvar/Reenviar de produto JA enviado (D6): verbo alterou_baixa (mudou quantidade) ou refez_baixa (so refez), ligado ao produto (entidade Explosao, tabela cad, registro = o card),
  -- no formato PLANO que a tela e o historico do produto ja abrem: {rotulo: {de, para}}. CRITICO: a falha do registro derruba a txn inteira (auditoria_obrigatoria) - a baixa nao muda sem registro.
  -- O chamador entrega as fotos (antes e depois do "a separar/a enviar", pelos rotulos do 64o) e o livro por cor de ANTES; o livro de DEPOIS e lido aqui.
  SELECT k.tenant_id, k.modelo_id INTO v_tenant, v_modelo FROM public.cad k WHERE k.id = _cad_id;
  IF v_modelo IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  -- aviamento e insumo: "<item> · <variante> — a separar" / "<insumo> · <cor> — a enviar" (vazio = null)
  SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', _foto_antes -> ks.k, 'para', _foto_depois -> ks.k))
    INTO v_x
    FROM (SELECT k FROM jsonb_object_keys(coalesce(_foto_antes, '{}'::jsonb) || coalesce(_foto_depois, '{}'::jsonb)) k) ks
   WHERE coalesce(_foto_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(_foto_depois -> ks.k, 'null'::jsonb);
  v_dados := v_dados || coalesce(v_x, '{}'::jsonb);
  -- tecido: por cor, "<tecido> · <cor> — enviada (m)" / "— baixada (m)" / "— falta (m)" (so o que mudou; cor que so existe de um lado conta 0 do outro)
  v_cores1 := public._explosao_baixa_conta(ARRAY[_cad_id]);
  SELECT jsonb_object_agg(l.k, jsonb_build_object('de', l.de, 'para', l.para))
    INTO v_x
    FROM (
      SELECT (c.tecido || ' · ' || c.variante || ' — ' || m.campo) AS k, m.de, m.para
        FROM (
          SELECT coalesce(d.tecido, a.tecido) AS tecido, coalesce(d.variante, a.variante) AS variante,
                 coalesce(a.enviada, 0) AS e0, coalesce(d.enviada, 0) AS e1,
                 coalesce(a.baixada, 0) AS b0, coalesce(d.baixada, 0) AS b1,
                 coalesce(a.falta, 0) AS f0, coalesce(d.falta, 0) AS f1
            FROM jsonb_to_recordset(coalesce(_cores_antes, '[]'::jsonb)) AS a(variante_tecido_id uuid, tecido text, variante text, enviada numeric, baixada numeric, falta numeric)
            FULL JOIN jsonb_to_recordset(v_cores1) AS d(variante_tecido_id uuid, tecido text, variante text, enviada numeric, baixada numeric, falta numeric)
              ON d.variante_tecido_id = a.variante_tecido_id
        ) c
       CROSS JOIN LATERAL (VALUES ('enviada (m)', c.e0, c.e1), ('baixada (m)', c.b0, c.b1), ('falta (m)', c.f0, c.f1)) AS m(campo, de, para)
       WHERE m.de IS DISTINCT FROM m.para
    ) l;
  v_dados := v_dados || coalesce(v_x, '{}'::jsonb);
  -- a situacao do produto na hora (o dono decidiu: passou do corte pode ter a baixa mudada, com aviso e registro)
  SELECT concat_ws(', ',
           CASE WHEN EXISTS (SELECT 1 FROM public.producao_terceirizados p WHERE p.cad_id = _cad_id) THEN 'serviço lançado' END,
           CASE WHEN EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = _cad_id AND q.status = 'confirmado') THEN 'CQ Pré confirmado' END,
           CASE WHEN EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = _cad_id AND q.status_pos = 'confirmado') THEN 'CQ Pós confirmado' END,
           CASE WHEN EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = v_modelo AND coalesce(m.lancado, false)) THEN 'produto lançado' END)
    INTO v_sit;
  IF coalesce(v_sit, '') <> '' THEN
    v_dados := v_dados || jsonb_build_object('Situação do produto', jsonb_build_object('de', NULL::text, 'para', v_sit));
  END IF;
  PERFORM public._audit_acao(
    CASE WHEN coalesce(_mudou, false) THEN 'alterou_baixa' ELSE 'refez_baixa' END,
    'Explosão', 'cad', v_modelo, v_tenant,
    CASE WHEN coalesce(_mudou, false) THEN 'Alterou a baixa de estoque' ELSE 'Refez a baixa de estoque' END,
    v_dados, true);
END $function$;

REVOKE EXECUTE ON FUNCTION public._explosao_baixa_foto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._explosao_baixa_foto(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public._explosao_baixa_conta(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._explosao_baixa_conta(uuid[]) TO service_role;
REVOKE EXECUTE ON FUNCTION public._explosao_baixa_divergencia(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._explosao_baixa_divergencia(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.explosao_baixa_divergencias() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.explosao_baixa_divergencias() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb) TO service_role;

-- 5 funcoes TROCADAS (troca exata sobre o texto vivo; CREATE OR REPLACE mantem a ACL)
CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_modelo uuid; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
  v_antes jsonb; v_depois jsonb; v_diff jsonb;
  v_ja boolean; v_det text; v_vz0 jsonb; v_vz1 jsonb; v_novo_avi jsonb; v_novo_etq jsonb;
  v_env0 boolean; v_env boolean; v_fb0 jsonb; v_fb1 jsonb; v_cor0 jsonb; v_mudou boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id, modelo_id INTO v_tenant, v_modelo FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissao para este CAD' USING ERRCODE='42501';
  END IF;
  -- (700000 D4/D5) produto JA enviado (ou envio em curso): a trava do corte da loja vem ANTES da versao do produto (a ordem do Reverter: corte da loja -> produto). Sem isso, Salvar confirmado e Reverter
  -- o corte no mesmo produto se travam um no outro (40P01). Esta 1a leitura NAO e trancada: so decide a ordem. Em produto enviado a versao da tela e OBRIGATORIA (sem ela nao da para saber se outra pessoa mexeu).
  v_env0 := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_env0 AND _rev_base IS NULL THEN
    RAISE EXCEPTION 'explosao_rev_obrigatoria: recarregue a pagina e salve de novo' USING ERRCODE = 'P0001';
  END IF;
  IF v_env0 OR coalesce(_enviar, false) THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));  -- a mesma chave do _baixar_estoque_tecido_corte_core (reentrante: o core a pede de novo sem travar)
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  -- leitura que vale (com a linha do produto trancada): se entre a 1a leitura e a trava outro envio marcou o produto como enviado, esta chamada nao tem a trava do corte da loja - refaz.
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_env AND NOT (v_env0 OR coalesce(_enviar, false)) THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
  END IF;
  -- (I3) card JA enviado ao corte (cad.enviado_corte) + Salvar SEM enviar: trocar um numero conferido por vazio mexeria na baixa de aviamento/insumo (calculada ao vivo sobre o CAD enviado) sem portao.
  -- Foto dos "vazios" ANTES, pela MESMA regra do portao (_explosao_exige_conferencia: grupo aviamento x variante = todas as linhas NULL; insumo = NULL e nada por tamanho).
  v_ja := NOT coalesce(_enviar, false) AND coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_ja THEN
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz0 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz0 := v_det::jsonb;
    END;
  END IF;
  BEGIN
    v_antes := public._explosao_foto(_cad_id);  -- foto do "a separar/a enviar" ANTES (Auditoria); se falhar, o Salvar segue sem o evento
  EXCEPTION WHEN OTHERS THEN
    v_antes := NULL;
  END;
  IF v_env THEN
    -- (700000 D3) foto do que mexe no estoque ANTES (metragem por cor, "a separar" por grupo, "a enviar" por linha e por tamanho) e o livro da baixa por cor (enviada/baixada/falta).
    -- FORA de qualquer bloco que engole erro: o registro de uma mudanca de baixa e critico (falhou, a txn inteira volta). A foto do 64o (rotulos) e refeita aqui, sem engolir erro.
    v_fb0 := public._explosao_baixa_foto(_cad_id);
    v_cor0 := public._explosao_baixa_conta(ARRAY[_cad_id]);
    v_antes := public._explosao_foto(_cad_id);
  END IF;
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  IF v_ja THEN
    -- (I3) vazios DEPOIS menos vazios ANTES = linhas que passaram de numero para vazio: recusa o Salvar inteiro (P0001; a txn volta; DETAIL no formato do portao).
    -- 0 passa; vazio que ja era vazio passa; fora do BEGIN...EXCEPTION da Auditoria (o RAISE nao pode ser engolido).
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz1 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz1 := v_det::jsonb;
    END;
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_avi
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'aviamentos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'aviamentos', '[]'::jsonb) @> jsonb_build_array(e.v));
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_etq
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'insumos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'insumos', '[]'::jsonb) @> jsonb_build_array(e.v));
    IF v_novo_avi IS NOT NULL OR v_novo_etq IS NOT NULL THEN
      RAISE EXCEPTION 'explosao_esvaziar_enviado: aviamentos=% insumos=%',
        coalesce(jsonb_array_length(v_novo_avi), 0), coalesce(jsonb_array_length(v_novo_etq), 0)
        USING ERRCODE = 'P0001',
              DETAIL = jsonb_build_object('aviamentos', coalesce(v_novo_avi, '[]'::jsonb), 'insumos', coalesce(v_novo_etq, '[]'::jsonb))::text;
    END IF;
  END IF;
  IF v_env THEN
    -- (700000 D1/D3) produto JA enviado: compara o GRAVADO antes e depois deste Salvar (vazio <> 0; metragem por cor, "a separar" por grupo, "a enviar" por linha e mapa por tamanho; folhas nao contam).
    -- Mudou e o Salvar NAO confirma (_enviar = false): recusa; a txn volta e desfaz o que os 3 gravadores acabaram de escrever. Fica DEPOIS do bloco (I3) de cima: esvaziar uma linha segue dando explosao_esvaziar_enviado.
    v_fb1 := public._explosao_baixa_foto(_cad_id);
    v_mudou := v_fb0 IS DISTINCT FROM v_fb1;
    IF v_mudou AND NOT coalesce(_enviar, false) THEN
      RAISE EXCEPTION 'explosao_muda_baixa: recarregue a pagina e confirme a mudanca' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- (700000 D6) em produto JA enviado o registro da baixa (mais abaixo, critico, fora de qualquer EXCEPTION WHEN OTHERS) SUBSTITUI este evento: um registro, nao dois. Produto nao enviado: igual a antes.
  IF NOT v_env THEN
    -- Auditoria: 1 evento por Salvar que mudou algum "a separar/a enviar" (quem, de, para; vazio = null). NUNCA derruba o Salvar (sem a foto de antes, nao grava o evento).
    BEGIN
      IF v_antes IS NOT NULL THEN
        v_depois := public._explosao_foto(_cad_id);
        SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_antes -> ks.k, 'para', v_depois -> ks.k))
          INTO v_diff
          FROM (SELECT k FROM jsonb_object_keys(coalesce(v_antes, '{}'::jsonb) || coalesce(v_depois, '{}'::jsonb)) k) ks
         WHERE coalesce(v_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_depois -> ks.k, 'null'::jsonb);
        PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  IF _enviar THEN
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio (P0001; a txn inteira volta)
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  END IF;
  IF v_env AND coalesce(_enviar, false) THEN
    -- (700000 D6) UM registro por Salvar confirmado em produto JA enviado: 'alterou_baixa' (mudou quantidade) ou 'refez_baixa' (so refez), com quem/quando, antes e depois. CRITICO e FORA de qualquer EXCEPTION WHEN OTHERS:
    -- se o registro falhar, a txn inteira volta e a baixa nao muda. O 1o envio (produto ainda nao enviado) nao ganha esta chamada: 'Enviou para PCP' ja sai do gatilho de cad.enviado_corte.
    PERFORM public._explosao_baixa_registrar(_cad_id, v_mudou, v_antes, public._explosao_foto(_cad_id), v_cor0);
  END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id;  -- rev final pos-bump
  RETURN jsonb_build_object('cad_id', _cad_id, 'rev', v_rev, 'deficit', COALESCE(v_baixa->'deficit', '[]'::jsonb),
                            'baixa', jsonb_build_object('refeita', coalesce(_enviar, false), 'mudou', v_mudou));
END; $function$;

CREATE OR REPLACE FUNCTION public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_r jsonb; v_tenant uuid; v_env boolean; v_antes jsonb; v_cor0 jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  -- CAD de outra loja: recusa ANTES de dizer qual linha esta sem conferencia (sem oraculo; mesma mensagem do _core)
  IF EXISTS (SELECT 1 FROM public.cad k WHERE k.id = _cad_id
                AND k.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  -- (700000 D4) esta funcao SEMPRE refaz a baixa: a trava do corte da loja vem ANTES da versao do produto (a ordem do Reverter). So depois da checagem de loja (a chave nao serve de oraculo entre lojas).
  SELECT k.tenant_id INTO v_tenant FROM public.cad k WHERE k.id = _cad_id;
  IF v_tenant IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_env THEN
    v_antes := public._explosao_foto(_cad_id);
    v_cor0 := public._explosao_baixa_conta(ARRAY[_cad_id]);
  END IF;
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio ao corte
  v_r := public._baixar_estoque_tecido_corte_core(_cad_id);
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  IF v_env THEN
    -- (700000 D6/D8) produto JA enviado: refazer a baixa por aqui tambem deixa o registro critico ('refez_baixa': nenhuma quantidade foi salva por esta funcao). Primeiro envio: sem registro, como no Salvar.
    PERFORM public._explosao_baixa_registrar(_cad_id, false, v_antes, public._explosao_foto(_cad_id), v_cor0);
  END IF;
  RETURN v_r;
END $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao_metragem(_cad_id uuid, _variantes jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; it jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'CAD não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  -- (700000 D8) produto JA enviado: mudar quantidade por aqui mudaria a baixa de estoque sem a confirmacao e sem o registro - o caminho e salvar_explosao. Vem DEPOIS da checagem de existencia/loja.
  IF coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false) THEN
    RAISE EXCEPTION 'explosao_use_salvar: este produto ja foi enviado; salve pela tela da Explosao' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  IF jsonb_typeof(_variantes) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_variantes) LOOP
      UPDATE public.cad_tecido_variantes ctv
         SET metragem_enviada  = COALESCE((it->>'metragem_enviada')::numeric, ctv.metragem_enviada),
             quantidade_folhas = COALESCE((it->>'quantidade_folhas')::numeric, ctv.quantidade_folhas)
       WHERE ctv.id = (it->>'id')::uuid
         AND ctv.cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = _cad_id);
    END LOOP;
  END IF;
  RETURN _cad_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao_aviamento_separar(_cad_id uuid, _linhas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; it jsonb; v_avi uuid; v_var uuid; v_val numeric; v_first uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'CAD não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  -- (700000 D8) produto JA enviado: mudar quantidade por aqui mudaria a baixa de estoque sem a confirmacao e sem o registro - o caminho e salvar_explosao. Vem DEPOIS da checagem de existencia/loja.
  IF coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false) THEN
    RAISE EXCEPTION 'explosao_use_salvar: este produto ja foi enviado; salve pela tela da Explosao' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_avi := NULLIF(it->>'aviamento_id','')::uuid;
      v_var := NULLIF(it->>'variante_aviamento_id','')::uuid;
      v_val := GREATEST(COALESCE((it->>'quantidade_separar')::numeric, 0), 0);
      IF v_avi IS NULL THEN CONTINUE; END IF;
      SELECT id INTO v_first FROM public.cad_aviamentos
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
       ORDER BY numero NULLS LAST, id LIMIT 1;
      IF v_first IS NULL THEN CONTINUE; END IF;
      UPDATE public.cad_aviamentos
         SET quantidade_separar = CASE WHEN id = v_first THEN v_val ELSE 0 END
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var;
    END LOOP;
  END IF;
  RETURN _cad_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao_etiqueta_enviar(_cad_id uuid, _linhas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; it jsonb; v_id uuid; v_val numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'CAD não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  -- (700000 D8) produto JA enviado: mudar quantidade por aqui mudaria a baixa de estoque sem a confirmacao e sem o registro - o caminho e salvar_explosao. Vem DEPOIS da checagem de existencia/loja.
  IF coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false) THEN
    RAISE EXCEPTION 'explosao_use_salvar: este produto ja foi enviado; salve pela tela da Explosao' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_id  := NULLIF(it->>'id','')::uuid;
      v_val := GREATEST(COALESCE((it->>'quantidade_enviar')::numeric, 0), 0);
      IF v_id IS NULL THEN CONTINUE; END IF;
      UPDATE public.cad_etiquetas SET quantidade_enviar = v_val WHERE id = v_id AND cad_id = _cad_id;
    END LOOP;
  END IF;
  RETURN _cad_id;
END; $function$;

DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'd7849ee9f7515a4bce1fef719df8dde4', 'b745e9ad4cd9b0407d016bc686d59c32'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '479cdb6b622619c568872ec6de81f556', 'dda4d222f3117ee89d33b27215aeecb1'),
      ('public.salvar_explosao_metragem(uuid,jsonb,integer)', 'c113acb773c52f6d0b5e334e00cbc251', '8ef396958f9307dd1113edc0adcc94d6'),
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)', '0cbf27161f527e91b13a1e625884ec3e', '367e4c76b6881f3bd0ffbd0376c916a2'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)', 'cbe72977377fe1d243e89aae65fdab74', 'dcecd52a92d317b42a0e749a6d6e27f8')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'bxe_pos: % nao ficou no texto esperado (%) - o md5 vivo e %', r.sig, r.depois, md5(pg_get_functiondef(to_regprocedure(r.sig))) USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.bxe700_antes_' || i, true) THEN
      RAISE EXCEPTION 'bxe_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_baixa_foto(uuid)', '87a7eaf985cbe4c5d4f59f7f1a6539e6'),
      ('public._explosao_baixa_conta(uuid[])', '4fe6e2582db9a690ed160c2102c93820'),
      ('public._explosao_baixa_divergencia(uuid)', '611e678bb6623310833423b8999bb145'),
      ('public.explosao_baixa_divergencias()', 'd5a7ed5cc8e1e035534235f126e15f5a'),
      ('public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)', '6fd04a1b744417fcfcd6209acad42f06')
    ) AS t(sig, depois)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'bxe_pos: % nao ficou no texto esperado (%) - o md5 vivo e %', r.sig, r.depois, md5(pg_get_functiondef(to_regprocedure(r.sig))) USING ERRCODE = 'P0001';
    END IF;
    IF r.sig = 'public.explosao_baixa_divergencias()' THEN
      IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR NOT has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
         OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0) THEN
        RAISE EXCEPTION 'bxe_pos: % tem de ser executavel por authenticated e por mais ninguem alem do servico', r.sig USING ERRCODE = 'P0001';
      END IF;
    ELSIF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'bxe_pos: % ainda executavel por anon/authenticated/PUBLIC (ou service_role perdeu o EXECUTE)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('salvar_explosao', 'baixar_estoque_tecido_corte', 'salvar_explosao_metragem', 'salvar_explosao_aviamento_separar', 'salvar_explosao_etiqueta_enviar',
                           '_explosao_baixa_foto', '_explosao_baixa_conta', '_explosao_baixa_divergencia', 'explosao_baixa_divergencias', '_explosao_baixa_registrar')) <> 10 THEN
    RAISE EXCEPTION 'bxe_pos: sobrecarga inesperada de uma das 10 funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
