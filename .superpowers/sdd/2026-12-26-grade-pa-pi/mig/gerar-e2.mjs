#!/usr/bin/env node
// Gerador da frente "Grade PA/PI <-> card em mao dupla" (Deploy E, parte d / E2). Um ALVO por migration: `node gerar-e2.mjs 720` (rode de dentro do repo/worktree).
// Molde: plm-pcp/.superpowers/sdd/2026-12-07-distribuir-por-loja-pa-pi/mig/gerar-dist.mjs. Le o texto VIVO (pg_get_functiondef) da COPIA LOCAL 54422 - NUNCA producao -, confere o md5
// ANTES (ou aceita o DEPOIS ja aplicado: o texto de ANTES fica em `antes/<nome>.sql`, escrito na 1a corrida), aplica TROCAS de texto exatas (cada ancora 1x), roda numa TXN REVERTIDA so para ler
// o texto canonico e o md5 DEPOIS e escreve a migration + o `_down` + o `_down_drop`. NUNCA editar os corpos gerados a mao: mude o gerador e gere de novo.
//
// ALVO 720 (Tarefa 2 - produto -> card e Explosao):
//   funcoes NOVAS (corpo escrito aqui, ASCII; o md5 sai do texto canonico lido na txn): _grade_comprado_explosao_difere, _grade_comprado_diff, _grade_comprado_explosao,
//     _grade_comprado_produto_foto, _grade_comprado_exige_livre, _grade_comprado_produto_para_card.
//   funcoes REDEFINIDAS (texto vivo + trocas): 4 wrappers de salvar_produto_*, _salvar_produto_acabado_com_preco_core, os 2 nucleos de produto, importar_produto_linha, salvar_explosao.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { A730 } from "./alvo-730.mjs";
import { A740 } from "./alvo-740.mjs";
import { A750 } from "./alvo-750.mjs";
import { A755 } from "./alvo-755.mjs";
import { A760 } from "./alvo-760.mjs";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const ROOT = process.cwd();
if (!existsSync(join(ROOT, "supabase/migrations")) || !existsSync(join(ROOT, "package.json"))) {
  throw new Error(`rode de dentro do repo do banco (cwd ${ROOT} sem supabase/migrations)`);
}
const require = createRequire(join(ROOT, "package.json"));
const { Client } = require("pg");
const COPIA = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const md5 = (s) => createHash("md5").update(s, "utf8").digest("hex");
const ALVO = process.argv[2];

// as 7 funcoes da base (Tarefa 1, migration 999710): so conferidas
const BASE = [
  ["public._grade_comprado_produto_do_card(uuid)", "fb670e69d4b8a7079b936f185d25486a"],
  ["public._grade_comprado_dono(text,uuid)", "03b53cc325a82bf94da070af5671e03c"],
  ["public._grade_comprado_canon(jsonb)", "b1c2a7b7b49f1c7a941891ac90952ecf"],
  ["public._grade_comprado_prop_canon(jsonb)", "838f25850400f0ea7c4d94a02ff1abf2"],
  ["public._grade_comprado_confere(uuid,jsonb,jsonb)", "cba41b826c1d5519f3c86dcfe2c94ecc"],
  ["public._grade_comprado_linhas_do_produto(text,uuid)", "37ca44a6ed631d7598e4f21dfca7d119"],
  ["public._grade_comprado_travar(uuid[],text,uuid[])", "94c7861e896800225a44483c124ff6ba"],
];

// ───────────────────────────── funcoes NOVAS (ASCII; nenhum comentario cita nome de funcao) ─────────────────────────────
const NOVAS_720 = [
  {
    nome: "explosao_difere",
    sig: "public._grade_comprado_explosao_difere(uuid)",
    sql: `CREATE OR REPLACE FUNCTION public._grade_comprado_explosao_difere(_cad_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_env boolean;
  v_fam text;
  v_prod uuid;
BEGIN
  -- verdadeiro so em card comprado, com a Explosao ja enviada ao PCP, fora do estado real, quando a grade planejada da Explosao difere da do card (formas canonicas)
  SELECT c.modelo_id, coalesce(c.enviado_corte, false) INTO v_modelo, v_env FROM public.cad c WHERE c.id = _cad_id;
  IF v_modelo IS NULL OR NOT v_env THEN
    RETURN false;
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(v_modelo) f LIMIT 1;
  IF v_prod IS NULL OR (public._grade_comprado_dono(v_fam, v_prod) ->> 'estado') = 'real' THEN
    RETURN false;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(x.vn::text, x.g)
                     FROM (SELECT cg.variante_numero AS vn, public._grade_comprado_canon(cg.grades_planejadas) AS g FROM public.cad_grades cg WHERE cg.cad_id = _cad_id) x
                    WHERE x.g <> '{}'::jsonb), '{}'::jsonb)
         IS DISTINCT FROM
         coalesce((SELECT jsonb_object_agg(y.vn::text, y.g)
                     FROM (SELECT mg.variante_numero AS vn, public._grade_comprado_canon(mg.grades) AS g FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo) y
                    WHERE y.g <> '{}'::jsonb), '{}'::jsonb);
END
$function$
`,
  },
  {
    nome: "diff",
    sig: "public._grade_comprado_diff(jsonb,jsonb)",
    sql: `CREATE OR REPLACE FUNCTION public._grade_comprado_diff(_antes jsonb, _depois jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- diferenca entre duas fotos da grade ({numero da cor: {"g": {tamanho: quantidade}}}) no formato do registro de auditoria da casa: 'Grade v<n> <tamanho>' -> {de, para}; so o que mudou.
  -- A chave segue o padrao que a Auditoria mostra a quem nao ve custo (quantidade de grade nao e dado de custo): nada de nome de cor na chave.
  RETURN coalesce((
    WITH a AS (
      SELECT e.key::integer AS vn, g.key AS tam, g.value AS n
        FROM jsonb_each(coalesce(_antes, '{}'::jsonb)) e CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(e.value -> 'g')) g),
    d AS (
      SELECT e.key::integer AS vn, g.key AS tam, g.value AS n
        FROM jsonb_each(coalesce(_depois, '{}'::jsonb)) e CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(e.value -> 'g')) g),
    u AS (
      SELECT coalesce(d.vn, a.vn) AS vn, coalesce(d.tam, a.tam) AS tam, a.n AS de, d.n AS para
        FROM a FULL JOIN d ON d.vn = a.vn AND d.tam = a.tam)
    SELECT jsonb_object_agg(
             'Grade v' || u.vn || ' ' || CASE WHEN position('|' in u.tam) > 0 THEN split_part(u.tam, '|', 2) ELSE u.tam END,
             jsonb_strip_nulls(jsonb_build_object('de', u.de, 'para', u.para)))
      FROM u WHERE u.de IS DISTINCT FROM u.para), '{}'::jsonb);
END
$function$
`,
  },
  {
    nome: "explosao",
    sig: "public._grade_comprado_explosao(uuid,boolean)",
    sql: `CREATE OR REPLACE FUNCTION public._grade_comprado_explosao(_modelo_id uuid, _confirmado boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cad uuid;
  v_tenant uuid;
  v_env boolean;
  v_fam text;
  v_prod uuid;
  v_cq boolean;
  v_mudou boolean := false;
  v_p0 jsonb;
  v_r0 jsonb;
  v_d jsonb;
  r record;
BEGIN
  -- espelha a grade do card comprado na grade da Explosao (cad_grades): planejada = linhas do card; a real provisoria acompanha SO enquanto o controle de qualidade nao esta confirmado.
  -- Sem Explosao, sem produto ou no estado real: nao faz nada. Explosao ja enviada ao PCP: so grava com _confirmado (quem salva a Explosao confirma); o espelho comum chama sem ele.
  -- Nunca recalcula etiquetas nem aviamentos da Explosao. O que mudou na planejada e na real provisoria fica na Auditoria em DOIS registros separados (chave da casa 'Grade v<n> <tamanho>').
  SELECT c.id, coalesce(c.enviado_corte, false), c.tenant_id INTO v_cad, v_env, v_tenant FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.created_at, c.id LIMIT 1;
  IF v_cad IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL OR (public._grade_comprado_dono(v_fam, v_prod) ->> 'estado') = 'real' THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  IF v_env AND NOT coalesce(_confirmado, false) THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  v_cq := EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = v_cad AND q.status = 'confirmado');
  SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_planejadas)), '{}'::jsonb),
         coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_reais)), '{}'::jsonb)
    INTO v_p0, v_r0 FROM public.cad_grades k WHERE k.cad_id = v_cad;
  FOR r IN
    SELECT coalesce(mg.variante_numero, cg.variante_numero) AS vn, mg.grades AS g, mg.soma AS t,
           cg.id AS cg_id, cg.grades_planejadas AS gp, cg.grades_reais AS gr, cg.grade_total_planejada AS tp, cg.grade_total_real AS tr
      FROM (SELECT m.variante_numero, m.grades,
                   (SELECT coalesce(sum((e.value #>> '{}')::numeric), 0)::integer FROM jsonb_each(public._grade_comprado_canon(m.grades)) e) AS soma
              FROM public.modelo_grades m
             WHERE m.modelo_id = _modelo_id AND public._grade_comprado_canon(m.grades) <> '{}'::jsonb) mg
      FULL JOIN (SELECT k.id, k.variante_numero, k.grades_planejadas, k.grades_reais, k.grade_total_planejada, k.grade_total_real
                   FROM public.cad_grades k WHERE k.cad_id = v_cad) cg ON cg.variante_numero = mg.variante_numero
     ORDER BY 1, cg.id
  LOOP
    IF r.g IS NULL THEN
      -- cor sem linha no card
      DELETE FROM public.cad_grades WHERE id = r.cg_id;
      v_mudou := true;
    ELSIF r.cg_id IS NULL THEN
      -- cor nova no card
      INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad, r.vn, r.g, CASE WHEN v_cq THEN NULL ELSE r.g END, r.t, CASE WHEN v_cq THEN NULL ELSE r.t END);
      v_mudou := true;
    ELSIF public._grade_comprado_canon(r.gp) IS DISTINCT FROM public._grade_comprado_canon(r.g) OR r.tp IS DISTINCT FROM r.t
          OR (NOT v_cq AND (public._grade_comprado_canon(r.gr) IS DISTINCT FROM public._grade_comprado_canon(r.g) OR r.tr IS DISTINCT FROM r.t)) THEN
      UPDATE public.cad_grades
         SET grades_planejadas = r.g, grade_total_planejada = r.t,
             grades_reais = CASE WHEN v_cq THEN grades_reais ELSE r.g END,
             grade_total_real = CASE WHEN v_cq THEN grade_total_real ELSE r.t END
       WHERE id = r.cg_id;
      v_mudou := true;
    END IF;
  END LOOP;
  IF v_mudou THEN
    -- registro 1: a grade planejada da Explosao
    SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_planejadas)), '{}'::jsonb) INTO v_d FROM public.cad_grades k WHERE k.cad_id = v_cad;
    v_d := public._grade_comprado_diff(v_p0, v_d);
    IF v_d <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', _modelo_id, v_tenant,
        CASE WHEN v_env THEN 'Explosao enviada: grade planejada levada ao card (confirmado ao salvar a Explosao)' ELSE 'Explosao: grade planejada acompanhou o card' END, v_d);
    END IF;
    -- registro 2: a grade real provisoria da Explosao (so muda enquanto nao ha recebimento nem controle de qualidade confirmado)
    SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_reais)), '{}'::jsonb) INTO v_d FROM public.cad_grades k WHERE k.cad_id = v_cad;
    v_d := public._grade_comprado_diff(v_r0, v_d);
    IF v_d <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', _modelo_id, v_tenant,
        CASE WHEN v_env THEN 'Explosao enviada: grade real provisoria levada ao card (confirmado ao salvar a Explosao)' ELSE 'Explosao: grade real provisoria acompanhou o card' END, v_d);
    END IF;
  END IF;
  RETURN jsonb_build_object('mudou', v_mudou);
END
$function$
`,
  },
  {
    nome: "produto_foto",
    sig: "public._grade_comprado_produto_foto(text,uuid)",
    sql: `CREATE OR REPLACE FUNCTION public._grade_comprado_produto_foto(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_q integer;
  v_p jsonb;
  v_v jsonb;
BEGIN
  -- retrato da grade gravada do produto: quantidade total, proporcao canonica e as variantes (ordem, cor, apelido, peso, quantidade); comparar dois retratos diz se a grade mudou
  IF _familia = 'pa' THEN
    SELECT p.qtd_total, p.grade_proporcao INTO v_q, v_p FROM public.produtos_acabados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(jsonb_build_array(pv.ordem, pv.cor_id, pv.cor_apelido_id, coalesce(pv.peso, 0), coalesce(pv.qtd, 0)) ORDER BY pv.ordem, pv.id), '[]'::jsonb)
      INTO v_v FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.qtd_total, p.grade_proporcao INTO v_q, v_p FROM public.produtos_importados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(jsonb_build_array(pv.ordem, pv.cor_id, pv.cor_apelido_id, coalesce(pv.peso, 0), coalesce(pv.qtd, 0)) ORDER BY pv.ordem, pv.id), '[]'::jsonb)
      INTO v_v FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = _produto_id;
  ELSE
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('qtd_total', v_q, 'proporcao', public._grade_comprado_prop_canon(v_p), 'variantes', v_v);
END
$function$
`,
  },
  {
    nome: "exige_livre",
    sig: "public._grade_comprado_exige_livre(text,uuid)",
    sql: `CREATE OR REPLACE FUNCTION public._grade_comprado_exige_livre(_familia text, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_d jsonb;
BEGIN
  -- a grade so muda pelo produto e pelo card quando ninguem mais manda nela: com pedido encomendado manda a OC; com recebimento (ou controle de qualidade confirmado) existe a grade real
  v_d := public._grade_comprado_dono(_familia, _produto_id);
  IF (v_d ->> 'estado') = 'oc' THEN
    RAISE EXCEPTION 'grade_pela_oc: %', regexp_replace(coalesce(v_d ->> 'oc_numero', ''), '[^ -~]', '?', 'g') USING ERRCODE = 'P0001';
  ELSIF (v_d ->> 'estado') = 'real' THEN
    RAISE EXCEPTION 'grade_real_existe' USING ERRCODE = 'P0001';
  END IF;
END
$function$
`,
  },
  {
    nome: "produto_para_card",
    sig: "public._grade_comprado_produto_para_card(text,uuid,text)",
    sql: `CREATE OR REPLACE FUNCTION public._grade_comprado_produto_para_card(_familia text, _produto_id uuid, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_tenant uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_diff jsonb;
  v_cores text;
  v_ant jsonb;
BEGIN
  -- foto do produto de ANTES do Salvar: os nucleos a deixam numa configuracao da transacao so para esta chamada (a cor que saiu ja foi apagada das variantes e o nome dela vem daqui); consome e limpa
  v_ant := nullif(current_setting('app.e2g_foto_antes', true), '')::jsonb;
  PERFORM set_config('app.e2g_foto_antes', '', true);
  -- grava no card a grade do produto (so a diferenca, pela gravacao unica do card: Programada preservada, lacrado e custo fechado herdados dos gatilhos); se alguma linha mudou, a Explosao
  -- acompanha (quando pode) e fica 1 evento na Auditoria com o autor, o motivo e o antes/depois por cor e tamanho. Quem chama ja travou card e produto e ja conferiu quem manda na grade.
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, p.tenant_id INTO v_modelo, v_tenant FROM public.produtos_acabados p WHERE p.id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.modelo_id, p.tenant_id INTO v_modelo, v_tenant FROM public.produtos_importados p WHERE p.id = _produto_id;
  ELSE
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF v_modelo IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades, 't', mg.grade_total)), '{}'::jsonb)
    INTO v_antes FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo;
  PERFORM public._e1_grade_gravar(v_modelo, public._grade_comprado_linhas_do_produto(_familia, _produto_id), NULL, 'recusa');
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades, 't', mg.grade_total)), '{}'::jsonb)
    INTO v_depois FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo;
  IF v_antes IS NOT DISTINCT FROM v_depois THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  PERFORM public._grade_comprado_explosao(v_modelo);
  v_diff := public._grade_comprado_diff(v_antes, v_depois);
  IF v_diff <> '{}'::jsonb THEN
    -- nome das cores que mudaram, em texto (a chave da casa nao leva o nome da cor): ajuda a ler a Auditoria; texto passa para todos. A cor que SAIU nao esta mais nas variantes: o nome vem da foto de antes e leva "(saiu)".
    -- Variante que ficou mostra o estado de AGORA (sem cor, so v<n>), nunca o nome de antes. So conta cor e apelido da MESMA loja do produto: cor de outra loja nunca aparece pelo nome (cai em v<n>)
    SELECT string_agg('v' || x.vn || coalesce(' ' || x.nome, '') || CASE WHEN x.saiu THEN ' (saiu)' ELSE '' END, '; ' ORDER BY x.vn)
      INTO v_cores
      FROM (SELECT d.vn, CASE WHEN a.vn IS NULL THEN p.nome ELSE a.nome END AS nome, a.vn IS NULL AS saiu
              FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k) d
              LEFT JOIN (SELECT pv.ordem AS vn, nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
                           FROM public.produto_acabado_variantes pv
                           LEFT JOIN public.cores c ON c.id = pv.cor_id AND c.tenant_id = v_tenant LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id AND ap.tenant_id = v_tenant
                          WHERE _familia = 'pa' AND pv.produto_acabado_id = _produto_id
                         UNION ALL
                         SELECT pv.ordem, nullif(concat_ws('/', c.nome, ap.nome), '')
                           FROM public.produto_importado_variantes pv
                           LEFT JOIN public.cores c ON c.id = pv.cor_id AND c.tenant_id = v_tenant LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id AND ap.tenant_id = v_tenant
                          WHERE _familia = 'pi' AND pv.produto_importado_id = _produto_id) a ON a.vn = d.vn
              LEFT JOIN (SELECT (e ->> 0)::integer AS vn, nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
                           FROM jsonb_array_elements(coalesce(v_ant -> 'variantes', '[]'::jsonb)) e
                           LEFT JOIN public.cores c ON c.id = nullif(e ->> 1, '')::uuid AND c.tenant_id = v_tenant
                           LEFT JOIN public.cores_apelido ap ON ap.id = nullif(e ->> 2, '')::uuid AND ap.tenant_id = v_tenant) p ON p.vn = d.vn) x;
    IF v_cores IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
    END IF;
  END IF;
  PERFORM public._audit_acao('editou', 'Grade', 'modelo_grades', v_modelo, v_tenant, coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada do produto'), v_diff);
  RETURN jsonb_build_object('mudou', true);
END
$function$
`,
  },
];

// ───────────────────────────── trocas nos textos vivos ─────────────────────────────
const blocoTrava = (fam, tab) =>
  `  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.${tab} p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.${tab} p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], '${fam}', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.${tab} p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
`;

const T720 = {
  // wrappers: 2 assinaturas de cada familia
  "salvar_produto_acabado_4": [
    ["DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;\n", "DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;\n  v_e2_mdl uuid; v_e2_mdl2 uuid;  -- [e2 grade]\n"],
    ["  -- trava otimista (Fase 3): P0409 se outra pessoa salvou ESTE produto no meio.", blocoTrava("pa", "produtos_acabados") + "  -- trava otimista (Fase 3): P0409 se outra pessoa salvou ESTE produto no meio."],
  ],
  "salvar_produto_acabado_3": [
    ["  v_obrig jsonb;\n  v_ret uuid;\nbegin\n", "  v_obrig jsonb;\n  v_ret uuid;\n  v_e2_mdl uuid;   -- [e2 grade]\n  v_e2_mdl2 uuid;  -- [e2 grade]\nbegin\n"],
    ["  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card", blocoTrava("pa", "produtos_acabados") + "  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card"],
  ],
  "salvar_produto_importado_5": [
    ["DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;\n", "DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;\n  v_e2_mdl uuid; v_e2_mdl2 uuid;  -- [e2 grade]\n"],
    ["  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN\n", blocoTrava("pi", "produtos_importados") + "  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN\n"],
  ],
  "salvar_produto_importado_4": [
    ["  v_obrig jsonb;\n  v_ret uuid;\nbegin\n", "  v_obrig jsonb;\n  v_ret uuid;\n  v_e2_mdl uuid;   -- [e2 grade]\n  v_e2_mdl2 uuid;  -- [e2 grade]\nbegin\n"],
    ["  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card", blocoTrava("pi", "produtos_importados") + "  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card"],
  ],
  "salvar_produto_acabado_com_preco_core": [
    ["  v_toca_varejo boolean := coalesce((_preco ->> 'tocar_varejo')::boolean, false);\nBEGIN\n",
     "  v_toca_varejo boolean := coalesce((_preco ->> 'tocar_varejo')::boolean, false);\n  v_e2_mdl uuid;  -- [e2 grade]\nBEGIN\n"],
    ["  SELECT pa.rev, pa.modelo_id, pa.markup_atacado, pa.markup_varejo INTO v_rev, v_modelo, v_mk_atacado, v_mk_varejo\n",
     "  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava e trava pela base ANTES da primeira trava do produto\n" +
     "  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN\n" +
     "    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();\n" +
     "    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pa', ARRAY[_id]);\n" +
     "  END IF;\n" +
     "  SELECT pa.rev, pa.modelo_id, pa.markup_atacado, pa.markup_varejo INTO v_rev, v_modelo, v_mk_atacado, v_mk_varejo\n"],
    ["  IF v_modelo IS NOT NULL THEN\n    PERFORM 1 FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = public.get_user_tenant_id() FOR UPDATE;\n  END IF;\n",
     "  IF v_modelo IS DISTINCT FROM v_e2_mdl THEN\n    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';  -- [e2 grade] o card do produto mudou entre a leitura e a trava\n  END IF;\n" +
     "  IF v_modelo IS NOT NULL THEN\n    PERFORM 1 FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = public.get_user_tenant_id() FOR UPDATE;\n  END IF;\n"],
  ],
  // nucleos
  "_salvar_produto_acabado_core": [
    ["  v_dist_antes jsonb;    -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)\n",
     "  v_dist_antes jsonb;    -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)\n  v_e2_antes jsonb;      -- [e2 grade] retrato da grade gravada do produto ANTES deste Salvar\n"],
    ["    v_tem_oc := exists (select 1 from public.ocs_p_acabado_itens where produto_acabado_id = _id);  -- [r13] produto agora e item\n",
     "    v_e2_antes := public._grade_comprado_produto_foto('pa', _id);  -- [e2 grade]\n    v_tem_oc := exists (select 1 from public.ocs_p_acabado_itens where produto_acabado_id = _id);  -- [r13] produto agora e item\n"],
    ["  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho: sem isto, uma variante\n",
     "  -- [e2 grade] a grade do produto MUDOU neste Salvar (cores, quantidade total ou proporcao)? So entao: com pedido ou recebimento a grade nao muda por aqui (o resto do produto salva); sem eles, o card acompanha. Antes da limpeza da cor que saiu: o card e a Explosao veem a cor sair.\n" +
     "  if v_e2_antes is not null and public._grade_comprado_produto_foto('pa', v_id) is distinct from v_e2_antes then\n" +
     "    perform public._grade_comprado_exige_livre('pa', v_id);\n" +
     "    if v_modelo_id is not null then\n" +
     "      perform set_config('app.e2g_foto_antes', v_e2_antes::text, true);  -- para a Auditoria nomear a cor que saiu (a chamada abaixo consome e limpa)\n" +
     "      perform public._grade_comprado_produto_para_card('pa', v_id, 'Grade espelhada do produto');\n" +
     "    end if;\n" +
     "  end if;\n\n" +
     "  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho: sem isto, uma variante\n"],
  ],
  "_salvar_produto_importado_core": [
    ["  v_dist_antes jsonb;                   -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)\n",
     "  v_dist_antes jsonb;                   -- [dist-pa-pi v1] {ordem::text: distribuicao} de ANTES (preserva chave ausente)\n  v_e2_antes jsonb;                     -- [e2 grade] retrato da grade gravada do produto ANTES deste Salvar\n  v_e2_soma int;                        -- [e2 grade]\n  v_e2_total int;                       -- [e2 grade]\n"],
    ["  -- [fechamento Task 8 / Task 9] preco do canal FECHADO trava a escrita de usuario ANTES de gravar",
     "  -- [e2 grade] a soma das quantidades das cores precisa fechar a quantidade total (como no Produto Acabado), antes de gravar qualquer coisa; o retrato de antes serve para saber se a grade mudou\n" +
     "  if _id is not null then\n" +
     "    v_e2_antes := public._grade_comprado_produto_foto('pi', _id);\n" +
     "  end if;\n" +
     "  select coalesce(sum(coalesce(nullif(e->>'qtd','')::int, 0)), 0) into v_e2_soma\n" +
     "    from jsonb_array_elements(case when jsonb_typeof(_variantes) = 'array' then _variantes else '[]'::jsonb end) e;\n" +
     "  v_e2_total := coalesce((_dados->>'qtd_total')::int, (select x.qtd_total from public.produtos_importados x where x.id = _id and x.tenant_id = v_tenant), 0);\n" +
     "  if v_e2_soma <> v_e2_total then\n" +
     "    raise exception 'A soma das variantes (%) difere da quantidade total (%)', v_e2_soma, v_e2_total using errcode = 'P0001';\n" +
     "  end if;\n\n" +
     "  -- [fechamento Task 8 / Task 9] preco do canal FECHADO trava a escrita de usuario ANTES de gravar"],
    ["  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho (mesma regra da revenda,\n",
     "  -- [e2 grade] a grade do produto MUDOU neste Salvar (cores, quantidade total ou proporcao)? So entao: com pedido ou recebimento a grade nao muda por aqui (o resto do produto salva); sem eles, o card acompanha. Antes da limpeza da cor que saiu: o card e a Explosao veem a cor sair.\n" +
     "  if v_e2_antes is not null and public._grade_comprado_produto_foto('pi', v_id) is distinct from v_e2_antes then\n" +
     "    perform public._grade_comprado_exige_livre('pi', v_id);\n" +
     "    if v_modelo_id is not null then\n" +
     "      perform set_config('app.e2g_foto_antes', v_e2_antes::text, true);  -- para a Auditoria nomear a cor que saiu (a chamada abaixo consome e limpa)\n" +
     "      perform public._grade_comprado_produto_para_card('pi', v_id, 'Grade espelhada do produto');\n" +
     "    end if;\n" +
     "  end if;\n\n" +
     "  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho (mesma regra da revenda,\n"],
  ],
  "importar_produto_linha": [
    ["  v_obrig jsonb := '{}'::jsonb;\nBEGIN\n",
     "  v_obrig jsonb := '{}'::jsonb;\n  v_e2_mdl uuid;        -- [e2 grade]\n  v_e2_fam text;        -- [e2 grade]\n  v_e2_antes jsonb;     -- [e2 grade] retrato da grade gravada do produto ANTES do complementar\n  v_e2_card uuid;       -- [e2 grade] card que o produto ja tinha antes do complementar\nBEGIN\n"],
    ["  IF v_existe_modelo IS NOT NULL THEN\n    IF _tipo = 'revenda' THEN\n      PERFORM 1 FROM produtos_acabados WHERE id = v_existe_id AND tenant_id = v_tenant FOR UPDATE;\n",
     "  IF v_existe_modelo IS NOT NULL THEN\n" +
     "    -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE) ANTES da primeira trava do produto; depois da trava le o modelo_id de novo (sumiu = nao encontrado; outro = conflito)\n" +
     "    PERFORM public._grade_comprado_travar(ARRAY[v_existe_modelo], CASE WHEN _tipo = 'revenda' THEN 'pa' ELSE 'pi' END, ARRAY[v_existe_id]);\n" +
     "    IF _tipo = 'revenda' THEN\n" +
     "      SELECT p.modelo_id INTO v_e2_mdl FROM produtos_acabados p WHERE p.id = v_existe_id AND p.tenant_id = v_tenant;\n" +
     "    ELSE\n" +
     "      SELECT p.modelo_id INTO v_e2_mdl FROM produtos_importados p WHERE p.id = v_existe_id AND p.tenant_id = v_tenant;\n" +
     "    END IF;\n" +
     "    IF NOT FOUND THEN\n" +
     "      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';\n" +
     "    END IF;\n" +
     "    IF v_e2_mdl IS DISTINCT FROM v_existe_modelo THEN\n" +
     "      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';\n" +
     "    END IF;\n" +
     "    IF _tipo = 'revenda' THEN\n      PERFORM 1 FROM produtos_acabados WHERE id = v_existe_id AND tenant_id = v_tenant FOR UPDATE;\n"],
    ["    v_id := v_existe_id;\n    -- [fechamento 11.8 / I-1] O complementar mexe",
     "    v_id := v_existe_id;\n" +
     "    v_e2_card := v_existe_modelo;  -- [e2 grade]\n" +
     "    v_e2_fam := CASE WHEN _tipo = 'revenda' THEN 'pa' ELSE 'pi' END;\n" +
     "    v_e2_antes := public._grade_comprado_produto_foto(v_e2_fam, v_id);\n" +
     "    -- [fechamento 11.8 / I-1] O complementar mexe"],
    ["  -- =========================================================================\n  -- Card-espelho em modelos (o que faz o produto aparecer no Planejamento).",
     "  -- [e2 grade] complementar: a grade do produto MUDOU (total, proporcao ou cor nova)? Com pedido ou recebimento recusa (a linha inteira volta); sem eles, o card que o produto ja tinha acompanha.\n" +
     "  IF v_e2_antes IS NOT NULL AND public._grade_comprado_produto_foto(v_e2_fam, v_id) IS DISTINCT FROM v_e2_antes THEN\n" +
     "    PERFORM public._grade_comprado_exige_livre(v_e2_fam, v_id);\n" +
     "    IF v_e2_card IS NOT NULL THEN\n" +
     "      PERFORM public._grade_comprado_produto_para_card(v_e2_fam, v_id, 'Grade espelhada do produto (importacao)');\n" +
     "    END IF;\n" +
     "  END IF;\n\n" +
     "  -- =========================================================================\n  -- Card-espelho em modelos (o que faz o produto aparecer no Planejamento)."],
  ],
  "salvar_explosao": [
    ["  v_env0 boolean; v_env boolean; v_fb0 jsonb; v_fb1 jsonb; v_cor0 jsonb; v_mudou boolean := false;\n",
     "  v_env0 boolean; v_env boolean; v_fb0 jsonb; v_fb1 jsonb; v_cor0 jsonb; v_mudou boolean := false;\n  v_dif boolean := false;  -- [e2 grade]\n"],
    ["    v_mudou := v_fb0 IS DISTINCT FROM v_fb1;\n",
     "    -- [e2 grade P2] card comprado cuja grade planejada difere da da Explosao ja enviada: o Salvar conta como mudanca de baixa (so confirmando, com _enviar, a planejada passa a ser a do card)\n" +
     "    v_dif := public._grade_comprado_explosao_difere(_cad_id);\n" +
     "    v_mudou := v_fb0 IS DISTINCT FROM v_fb1 OR v_dif;\n"],
    ["  IF _enviar THEN\n    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio",
     "  IF v_env AND coalesce(_enviar, false) AND v_dif THEN\n" +
     "    -- [e2 grade P2] a confirmacao de sempre: a planejada (e a real provisoria) passa a ser a do card ANTES de refazer a baixa; a mudanca da grade fica na Auditoria em dois registros (planejada e real provisoria), o registro critico da baixa segue como esta\n" +
     "    PERFORM public._grade_comprado_explosao(v_modelo, true);\n" +
     "  END IF;\n" +
     "  IF _enviar THEN\n    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio"],
  ],
};

const REDEF_720 = [
  { arq: "salvar_produto_acabado_3", fn: "public.salvar_produto_acabado(uuid,jsonb,jsonb)", antes: "7bcc5588010aa5a69381125e1a702f47" },
  { arq: "salvar_produto_acabado_4", fn: "public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)", antes: "d7ddc947bf1b6f5dac71047e9c6ac1a1" },
  { arq: "salvar_produto_importado_4", fn: "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)", antes: "75c7c3692f3c5cc2a9401532d37c952b" },
  { arq: "salvar_produto_importado_5", fn: "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)", antes: "4508a20893864993bbb40b9d6765b3f6" },
  { arq: "salvar_produto_acabado_com_preco_core", fn: "public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)", antes: "7f998632f702dd5ba276d1ddebe9f245" },
  { arq: "_salvar_produto_acabado_core", fn: "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)", antes: "dfe00a468a421b75e84a3c7f092fff24" },
  { arq: "_salvar_produto_importado_core", fn: "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)", antes: "cdab275333f699b98b7a1380ce780a6e" },
  { arq: "importar_produto_linha", fn: "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)", antes: "2f9cba23c715142a5dabceec885e49ed" },
  { arq: "salvar_explosao", fn: "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)", antes: "e88bbaacbe0f36571dcbb9ab826dfe97" },
];

const ALVOS = {
  "760": A760,
  "755": A755,
  "750": A750,
  "740": A740,
  "730": A730,
  "720": {
    ts: "20261231999720",
    nome: "e2_grade_produto_card",
    tag: "e2g9972",
    guc: "app.confirmo_apagar_e2_grade",
    novas: NOVAS_720,
    redef: REDEF_720,
    trocas: T720,
    titulo: "Tarefa 2: produto -> card e Explosao",
  },
};

function aplicaTrocas(texto, trocas, nome) {
  let t = texto;
  for (const [de, para] of trocas) {
    const n = t.split(de).length - 1;
    if (n !== 1) throw new Error(`${nome}: ancora aparece ${n}x (esperado 1): ${JSON.stringify(de.slice(0, 100))}`);
    t = t.split(de).join(para);
  }
  return t;
}

async function main() {
  const A = ALVOS[ALVO];
  if (!A) throw new Error(`alvo desconhecido: ${ALVO} (use 720, 730, 740, 750, 755 ou 760)`);
  const GAT = A.gatilhos ?? [];
  // alvo sem funcoes NOVAS (ex.: 750, que so redefine um nucleo): nada de bloco de novas, REVOKE nem `_down_drop`
  const TEM_NOVAS = A.novas.length > 0;
  // alvo sem funcao REDEFINIDA (ex.: 755, so funcao nova de gatilho + gatilhos): nada de laco de md5/ACL de redefinidas (um VALUES vazio e SQL invalido)
  const TEM_REDEF = A.redef.length > 0;
  const qtdRedef = !TEM_REDEF ? "nenhuma funcao REDEFINIDA" : A.redef.length === 1 ? "1 funcao REDEFINIDA" : `${A.redef.length} funcoes REDEFINIDAS`;
  // SQL de conferencia de um gatilho (existe na tabela, ligado ao funcao certa, antes/por linha/update, habilitado, com o texto da definicao esperado em partes)
  const gatOk = (g) => `EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('${g.tabela}') AND t.tgname = '${g.nome}' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('${g.fn}') AND t.tgenabled = 'O' AND t.tgtype = ${g.tgtype} AND pg_get_triggerdef(t.oid) ~ '${g.defRe}')`;
  const gatExiste = (g) => `EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('${g.tabela}') AND t.tgname = '${g.nome}' AND NOT t.tgisinternal)`;
  const MIG = `supabase/migrations/${A.ts}_${A.nome}.sql`;
  const DOWN = `supabase/rollback/${A.ts}_${A.nome}_down.sql`;
  const DROP = `supabase/rollback/${A.ts}_${A.nome}_down_drop.sql`;
  const dirAntes = join(AQUI, `antes-${ALVO}`);
  const dirDepois = join(AQUI, `depois-${ALVO}`);
  mkdirSync(dirAntes, { recursive: true });
  mkdirSync(dirDepois, { recursive: true });

  const c = new Client({ connectionString: COPIA, ssl: false });
  await c.connect();
  const def = async (fn) => (await c.query("SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [fn])).rows[0]?.d ?? null;

  // a base (Tarefa 1) tem de estar viva e no texto esperado
  for (const [sig, m] of [...BASE, ...(A.deps720 ?? [])]) {
    const d = await def(sig);
    if (!d || md5(d) !== m) throw new Error(`base ${sig}: md5 vivo ${d ? md5(d) : "ausente"} != ${m} - aplique a 999710 antes. PARE.`);
  }
  // texto de ANTES: do vivo (md5 = antes) ou do arquivo guardado na 1a corrida (vivo ja no DEPOIS)
  const antes = {};
  for (const f of A.redef) {
    const vivo = await def(f.fn);
    if (!vivo) throw new Error(`${f.fn} ausente na copia`);
    const arq = join(dirAntes, `${f.arq}.sql`);
    if (md5(vivo) === f.antes) {
      antes[f.arq] = vivo;
      writeFileSync(arq, vivo);
    } else if (existsSync(arq) && md5(readFileSync(arq, "utf8")) === f.antes) {
      antes[f.arq] = readFileSync(arq, "utf8"); // o vivo ja esta no DEPOIS (ida aplicada): parte do ANTES guardado
    } else {
      throw new Error(`${f.fn}: md5 vivo ${md5(vivo)} nao e o ANTES ${f.antes} e nao ha texto de ANTES guardado em ${arq}. PARE.`);
    }
  }
  const bruto = Object.fromEntries(A.redef.map((f) => [f.arq, aplicaTrocas(antes[f.arq], A.trocas[f.arq], f.fn)]));

  // txn REVERTIDA: cria as novas, redefine os nucleos e le o texto canonico (md5 DEPOIS)
  const novasDepois = {};
  const depois = {};
  await c.query("BEGIN");
  try {
    await c.query("SET LOCAL lock_timeout = '2s'");
    if (A.tabela) await c.query(A.tabela.ddl);
    for (const n of A.novas) await c.query(n.sql);
    for (const n of A.novas) novasDepois[n.nome] = await def(n.sig);
    for (const f of A.redef) await c.query(bruto[f.arq]);
    for (const f of A.redef) depois[f.arq] = await def(f.fn);
    // gatilhos (so alvos com `gatilhos`): cria na txn revertida para provar que o DDL roda; a copia nao muda
    for (const g of GAT) {
      await c.query(`DROP TRIGGER IF EXISTS ${g.nome} ON ${g.tabela}`);
      await c.query(g.ddl);
    }
  } finally {
    await c.query("ROLLBACK");
  }
  for (const f of A.redef) if (depois[f.arq] !== bruto[f.arq]) throw new Error(`${f.fn}: canonico != trocado (o gerador nao pode reformatar)`);
  for (const n of A.novas) if (!novasDepois[n.nome]) throw new Error(`${n.sig}: nao foi criada`);
  // a copia nao pode ter mudado
  for (const f of A.redef) {
    const vivo = await def(f.fn);
    if (md5(vivo) !== f.antes && md5(vivo) !== md5(depois[f.arq])) throw new Error(`${f.fn}: a copia mudou durante a geracao?!`);
  }
  await c.end();

  const M = (arq) => md5(depois[arq]);
  const MN = (n) => md5(novasDepois[n.nome]);
  const cria = (d) => (d.endsWith("\n") ? d.slice(0, -1) : d) + ";";
  for (const f of A.redef) {
    writeFileSync(join(dirDepois, `${f.arq}.sql`), depois[f.arq]);
  }
  for (const n of A.novas) writeFileSync(join(dirDepois, `nova_${n.nome}.sql`), novasDepois[n.nome]);
  writeFileSync(
    join(AQUI, `md5-${ALVO}.txt`),
    [...A.redef.map((f) => `${f.fn}\tantes=${f.antes}\tdepois=${M(f.arq)}`), ...A.novas.map((n) => `${n.sig}\tnova\tdepois=${MN(n)}`)].join("\n") + "\n",
  );

  const vals = (l) => l.map((x) => `      (${x})`).join(",\n");
  const baseVals = vals([...BASE, ...(A.deps720 ?? [])].map(([s, m]) => `'${s}', '${m}'`));
  const redefVals = vals(A.redef.map((f) => `'${f.fn}', '${f.antes}', '${M(f.arq)}'`));
  const novasVals = vals(A.novas.map((n) => `'${n.sig}', '${MN(n)}'`));
  const novasSigs = vals(A.novas.map((n) => `'${n.sig}'`));
  const aclSql = `SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\\n' ORDER BY x.sig)
         FROM (VALUES
${A.redef.map((f) => `      ('${f.fn}')`).join(",\n")}) AS x(sig)`;
  const nomesNovas = A.novas.map((n) => n.sig.replace(/^public\./, "").replace(/\(.*$/, ""));

  // ═════════════ migration ═════════════
  const mig = `-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - ${A.titulo} (${A.ts}).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo ${ALVO}) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: ${TEM_NOVAS ? `${A.novas.length === 1 ? "1 funcao interna NOVA" : `${A.novas.length} funcoes internas NOVAS`} (EXECUTE fechado) + ` : "nenhuma funcao nova; "}${qtdRedef}${TEM_REDEF ? ` (texto vivo + ${A.redef.length === 1 ? "troca exata" : "trocas exatas"})` : ""}:
${TEM_NOVAS ? `--   novas: ${nomesNovas.join(", ")}.` : "--   (sem funcoes novas)"}
${A.oQueFaz ?? `--   Produto -> card: salvar o produto (os 2 nucleos e o ramo "complementar" de importar_produto_linha) que MUDA a grade (cores, quantidade total ou proporcao) passa a (1) recusar com
--     P0001 'grade_pela_oc: <numero da OC>' (pedido encomendado: a OC manda) ou 'grade_real_existe' (recebido ou controle de qualidade confirmado) - o resto do produto salva -, e
--     (2) sem OC/recebimento, gravar a mesma grade no card pela gravacao unica (so a diferenca; Programada preservada; lacrado e custo fechado herdados dos gatilhos), levar a planejada e a
--     real provisoria para a Explosao NAO enviada e deixar 1 evento na Auditoria (autor, motivo, antes/depois por cor e tamanho). Produto que nao mudou a grade (ex.: so o nome) nao toca no card.
--   O nucleo do Importado passa a exigir soma das cores = quantidade total (como o Produto Acabado). Os 4 wrappers, o preco+produto e o importar travam pela ordem unica (card, CAD, card, produto).
--   Explosao ja enviada ao PCP (P2): o espelho NAO mexe; o Salvar da Explosao conta a diferenca como mudanca de baixa e, confirmando, leva a grade (a planejada e a real provisoria, 2 registros na Auditoria com a chave da casa 'Grade v<n> <tamanho>') antes de refazer a baixa.`}
${GAT.length ? `-- TRAVAS / JANELA: CREATE OR REPLACE FUNCTION (sem trava de tabela) e ${GAT.length} CREATE TRIGGER em ${GAT.map((g) => g.tabela).join(", ")} (trava SHARE ROW EXCLUSIVE da tabela por milissegundos: bloqueia gravacao, nao leitura; lock_timeout 1500ms - se
--   houver gravacao longa em curso a ida desiste com 55P03 e basta repetir). Banco ANTES do site. Aceita ${TEM_REDEF ? "cada funcao redefinida no ANTES ou no DEPOIS e " : ""}o gatilho ja criado (idempotente).` : `-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site. Aceita cada funcao redefinida no ANTES ou no DEPOIS (idempotente).`}
-- VOLTA: ${DOWN} (FREIO: ${TEM_REDEF ? `devolve ${TEM_NOVAS ? `os ${A.redef.length} textos` : "o texto"} de ANTES${GAT.length ? " e apaga o gatilho" : ""}` : "apaga o(s) gatilho(s)"}; ${TEM_NOVAS ? "as novas ficam inertes" : "a funcao fica, aposentada: so a faxina a apaga"})${TEM_NOVAS ? ` e ${DROP} (apaga as novas; exige SET ${A.guc}='sim')` : "; sem _down_drop (nada novo a apagar)"}. ${A.lifo ?? 'LIFO: antes da 999710_down.'}
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
${TEM_REDEF ? A.redef.map((f) => `--   ${f.fn}\n--     ANTES  ${f.antes}\n--     DEPOIS ${M(f.arq)}`).join("\n") + "\n" : ""}${A.novas.map((n) => `--   ${n.sig}   NOVA ${MN(n)}`).join("\n")}
${GAT.map((g) => `--   gatilho ${g.nome} ON ${g.tabela} -> ${g.fn}`).join("\n")}${GAT.length ? "\n" : ""}-- =======================================================================================================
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
${baseVals}) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION '${A.tag}_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION '${A.tag}_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
${TEM_REDEF ? `  FOR f IN SELECT * FROM (VALUES
${redefVals}) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION '${A.tag}_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
` : ""}${TEM_NOVAS ? `  FOR f IN SELECT * FROM (VALUES
${novasVals}) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION '${A.tag}_nova: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
` : ""}${GAT.map((g) => `  -- gatilho ${g.nome}: se ja existe, tem de ser o desta migration (a mesma funcao); de outra frente, para
  IF ${gatExiste(g)} AND NOT ${gatOk(g)} THEN
    RAISE EXCEPTION '${A.tag}_gat: o gatilho ${g.nome} ja existe com outra definicao - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
`).join("")}${TEM_REDEF ? `  -- a ACL das funcoes redefinidas (wrappers com EXECUTE para authenticated; nucleos sem) tem de sair igual: foto de antes
  PERFORM set_config('${A.tag}.acl', coalesce((${aclSql}), ''), true);
` : ""}END
$guarda$;

${A.tabela ? A.tabela.mig + "\n\n" : ""}${TEM_NOVAS ? A.novas.map((n) => cria(novasDepois[n.nome])).join("\n\n") + "\n\n" : ""}${A.redef.map((f) => cria(depois[f.arq])).join("\n\n")}${TEM_NOVAS && TEM_REDEF ? "\n\n" : ""}${A.novas.map((n) => `REVOKE EXECUTE ON FUNCTION ${n.sig.replace(/\((.*)\)$/, (_, a) => "(" + a.split(",").join(", ") + ")")} FROM PUBLIC, anon, authenticated;`).join("\n")}${GAT.map((g) => `

-- gatilho ${g.nome} (so cria se ainda nao existe: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT ${gatExiste(g)} THEN
    ${g.ddl};
  END IF;
END
$gat$;`).join("")}

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
${TEM_REDEF ? `  FOR f IN SELECT * FROM (VALUES
${vals(A.redef.map((x) => `'${x.fn}', '${M(x.arq)}'`))}) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION '${A.tag}_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((${aclSql}), '') IS DISTINCT FROM coalesce(current_setting('${A.tag}.acl', true), '') THEN
    RAISE EXCEPTION '${A.tag}_pos: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
` : ""}${TEM_NOVAS ? `  FOR f IN SELECT * FROM (VALUES
${novasVals}) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION '${A.tag}_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text ${A.proconfigUtc ? "IN ('{search_path=public}', '{search_path=public,TimeZone=UTC}')" : "= '{search_path=public}'"} FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION '${A.tag}_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION '${A.tag}_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
` : ""}${GAT.map((g) => `  IF NOT ${gatOk(g)} THEN
    RAISE EXCEPTION '${A.tag}_pos: o gatilho ${g.nome} nao ficou como esperado (existe, ligado, antes/por linha/update, na funcao certa)' USING ERRCODE = 'P0001';
  END IF;
`).join("")}${A.tabela ? A.tabela.pos : ""}END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
`;

  // ═════════════ inverso (FREIO) ═════════════
  const down = `-- Inverso (FREIO) de ${MIG} - GERADO por gerar-e2.mjs (alvo ${ALVO}; os textos de ANTES, lidos da copia - nunca editar a mao).
${TEM_REDEF ? `--   1. guarda: md5 das ${A.redef.length} funcoes redefinidas em (depois, antes). LIFO: rode ANTES dos inversos de tarefas posteriores da frente que redefinam estes nucleos e DEPOIS das que os chamam.` : `--   1. guarda: o gatilho, se ja existe, tem de ser o desta migration (outra frente: para). ${A.lifo ?? "LIFO: rode ANTES dos inversos das tarefas anteriores da frente."}`}
${GAT.length ? `--   2. apaga o(s) gatilho(s) (${[...new Set(GAT.map((g) => g.nome))].join(", ")})${TEM_REDEF ? ` ANTES de devolver os textos (LIFO) e depois devolve os ${A.redef.length} textos de ANTES (CREATE OR REPLACE; ACL mantida)` : ""}. ${A.novas.length === 1 ? "A funcao nova FICA inerte (ninguem a chama)" : `As ${A.novas.length} funcoes novas FICAM inertes (ninguem as chama)`}: apagar de vez = ${DROP}.
-- Trava SHARE ROW EXCLUSIVE de ${GAT.map((g) => g.tabela).join(", ")} por milissegundos (DROP TRIGGER), lock_timeout 1500ms. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.` : TEM_NOVAS ? `--   2. devolve os ${A.redef.length} textos de ANTES (CREATE OR REPLACE; ACL mantida). As ${A.novas.length} funcoes novas FICAM inertes (ninguem as chama): apagar de vez = ${DROP}.
-- Sem trava de tabela. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.` : `--   2. devolve o texto de ANTES (CREATE OR REPLACE; ACL mantida). Esta migration nao criou nada: nao ha _down_drop; a funcao aposentada so sai de vez na faxina.
-- Sem trava de tabela. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.`}
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
${TEM_REDEF ? `  FOR f IN SELECT * FROM (VALUES
${redefVals}) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.depois, f.antes) THEN
      RAISE EXCEPTION '${A.tag}_down: % mudou depois da ida (md5 %) - desfaca antes o que veio por cima', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM set_config('${A.tag}.acl', coalesce((${aclSql}), ''), true);
` : ""}${GAT.map((g) => `  IF ${gatExiste(g)} AND NOT ${gatOk(g)} THEN
    RAISE EXCEPTION '${A.tag}_down: o gatilho ${g.nome} existe com outra definicao - nao e o desta migration' USING ERRCODE = 'P0001';
  END IF;
`).join("")}END
$guarda$;${GAT.map((g) => `

DROP TRIGGER IF EXISTS ${g.nome} ON ${g.tabela};`).join("")}

${TEM_REDEF ? A.redef.map((f) => cria(antes[f.arq])).join("\n\n") + "\n\n" : ""}DO $pos$
DECLARE
  f record;
BEGIN
${TEM_REDEF ? `  FOR f IN SELECT * FROM (VALUES
${vals(A.redef.map((x) => `'${x.fn}', '${x.antes}'`))}) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION '${A.tag}_down: % nao voltou ao texto de antes', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((${aclSql}), '') IS DISTINCT FROM coalesce(current_setting('${A.tag}.acl', true), '') THEN
    RAISE EXCEPTION '${A.tag}_down: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
` : ""}${GAT.map((g) => `  IF ${gatExiste(g)} THEN
    RAISE EXCEPTION '${A.tag}_down: o gatilho ${g.nome} ainda existe' USING ERRCODE = 'P0001';
  END IF;
`).join("")}END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
`;

  // ═════════════ _down_drop ═════════════
  const dropList = A.novas.map((n) => n.sig.replace(/^public\./, "").replace(/\(.*$/, ""));
  const dropDdl = [...A.novas].reverse().map((n) => `DROP FUNCTION IF EXISTS ${n.sig.replace(/\((.*)\)$/, (_, a) => "(" + a.split(",").join(", ") + ")")};`).join("\n");
  const drop = `-- DROP opcional das funcoes novas da ${A.titulo} (${A.ts}): apaga ${A.novas.length === 1 ? "1 funcao" : `${A.novas.length} funcoes`}. Rode SO depois do ${DOWN} (os nucleos de antes nao as chamam) e dos _down_drop das tarefas seguintes da frente.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET ${A.guc}='sim'" -f ${DROP}
-- Recusa enquanto qualquer outra funcao de public citar uma delas. ${GAT.length ? `Apaga tambem o(s) gatilho(s) (${[...new Set(GAT.map((g) => g.nome))].join(", ")}) antes das funcoes (trava curta da tabela, lock_timeout 1500ms).` : "Sem trava de tabela."}
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
  n text;
BEGIN
  IF coalesce(current_setting('${A.guc}', true), '') <> 'sim' THEN
    RAISE EXCEPTION '${A.tag}_down_drop: confirme na mesma sessao: psql -c "SET ${A.guc}=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
${novasVals}) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION '${A.tag}_down_drop: % com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN (${dropList.map((x) => `'${x}'`).join(", ")})
     AND p.prosrc ~ '(${dropList.join("|")})';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION '${A.tag}_down_drop: funcoes ainda citam as novas da E2 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

${GAT.map((g) => `DROP TRIGGER IF EXISTS ${g.nome} ON ${g.tabela};\n`).join("")}${dropDdl}

NOTIFY pgrst, 'reload schema';
COMMIT;
`;

  const ctx = { novas: A.novas, novasVals, MIG, DOWN, DROP, A };
  writeFileSync(join(ROOT, MIG), A.migPos ? A.migPos(mig, ctx) : mig);
  writeFileSync(join(ROOT, DOWN), A.customDown ? A.customDown(ctx) : down);
  if (TEM_NOVAS) writeFileSync(join(ROOT, DROP), A.customDrop ? A.customDrop(ctx) : drop); // sem funcoes novas nao ha `_down_drop`
  console.log("OK:");
  console.log("  " + MIG);
  console.log("  " + DOWN);
  if (TEM_NOVAS) console.log("  " + DROP);
  for (const f of A.redef) console.log(`  REDEF ${f.fn}: antes=${f.antes} depois=${M(f.arq)}`);
  for (const n of A.novas) console.log(`  NOVA  ${n.sig}: ${MN(n)}`);
  for (const g of GAT) console.log(`  GATILHO ${g.nome} ON ${g.tabela} -> ${g.fn}`);
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
