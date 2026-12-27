#!/usr/bin/env node
// Gerador da parte (b) SEGURANCA do Deploy E. Um ALVO por migration: `node .superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs 802` (rode de dentro do worktree).
// Molde: .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs. Le o texto VIVO (pg_get_functiondef) da COPIA LOCAL 54422 - NUNCA producao -, confere o md5 ANTES
// (ou aceita o DEPOIS ja aplicado: o texto de ANTES fica em `antes-802/<nome>.sql`, escrito na 1a corrida), aplica TROCAS de texto exatas (cada ancora 1x), roda numa TXN
// REVERTIDA so para ler o texto canonico e o md5 DEPOIS, e escreve a migration + o `_down`. NUNCA editar os corpos gerados a mao: mude o gerador e gere de novo.
//
// ALVO 802 (Tarefa 3 - as 3 funcoes que leem cadastro por id passam a filtrar a LOJA; migration 20261231999802):
//   fn_modelo_markup_congela()  : as 2 leituras `FROM public.linhas l WHERE l.id = NEW.linha_id` ganham `AND l.tenant_id = NEW.tenant_id`.
//   fn_modelo_ref_auto()        : a leitura de categorias_produto, a de subcategorias1_produto e o JOIN do grupo (RODADA 1, I-1 da revisao do Opus: a categoria da propria loja podia apontar
//                                 para grupo de outra loja e o nome do grupo alheio entrava na sigla de reserva) ganham `AND <alias>.tenant_id = NEW.tenant_id`.
//   _ref_montar_sigla(...)      : as 4 leituras de `nome` (grupo, categoria, sub1, sub2) ganham `AND tenant_id = _tenant`.
// Nenhuma funcao nova, nenhum gatilho, nenhuma tabela: so CREATE OR REPLACE (sem trava de tabela). Assinatura, SECURITY, search_path, volatilidade e ACL preservados (a pos-condicao compara antes e depois).
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

// ───────────────────────────── trocas nos textos vivos (cada ancora 1x; comentarios ASCII, sem citar nome de funcao/tabela que a funcao nao usa) ─────────────────────────────
const T802 = {
  markup_congela: [
    [
      "      (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id)\n    );",
      "      (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id AND l.tenant_id = NEW.tenant_id)  -- [seg-b] so a linha da propria loja\n    );",
    ],
    [
      "    NEW.markup_editado := (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id);",
      "    NEW.markup_editado := (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id AND l.tenant_id = NEW.tenant_id);  -- [seg-b] so a linha da propria loja",
    ],
  ],
  ref_auto: [
    [
      "    WHERE c.id = NEW.categoria_principal_id;",
      "    WHERE c.id = NEW.categoria_principal_id AND c.tenant_id = NEW.tenant_id;  -- [seg-b] so cadastro da propria loja",
    ],
    [
      "SELECT s.nome INTO v_sub FROM public.subcategorias1_produto s WHERE s.id = NEW.subcategoria1_id;",
      "SELECT s.nome INTO v_sub FROM public.subcategorias1_produto s WHERE s.id = NEW.subcategoria1_id AND s.tenant_id = NEW.tenant_id;  -- [seg-b] so cadastro da propria loja",
    ],
    [
      "    LEFT JOIN public.grupos_produto gp ON gp.id = c.grupo_id\n",
      "    LEFT JOIN public.grupos_produto gp ON gp.id = c.grupo_id AND gp.tenant_id = NEW.tenant_id  -- [seg-b] so o grupo da propria loja\n",
    ],
  ],
  montar_sigla: [
    [
      "(SELECT nome FROM grupos_produto WHERE id=_grupo_id)",
      "(SELECT nome FROM grupos_produto WHERE id=_grupo_id AND tenant_id = _tenant)",
    ],
    [
      "(SELECT nome FROM categorias_produto WHERE id=_cat_id)",
      "(SELECT nome FROM categorias_produto WHERE id=_cat_id AND tenant_id = _tenant)",
    ],
    [
      "(SELECT nome FROM subcategorias1_produto WHERE id=_sub1_id)",
      "(SELECT nome FROM subcategorias1_produto WHERE id=_sub1_id AND tenant_id = _tenant)",
    ],
    [
      "(SELECT nome FROM subcategorias2_produto WHERE id=_sub2_id)",
      "(SELECT nome FROM subcategorias2_produto WHERE id=_sub2_id AND tenant_id = _tenant)",
    ],
  ],
};

const REDEF_802 = [
  { arq: "markup_congela", fn: "public.fn_modelo_markup_congela()", antes: "0bff70c5a8911ebf0cc9dc3ce829d3ad" },
  { arq: "ref_auto", fn: "public.fn_modelo_ref_auto()", antes: "6d68b20b0e5086a9a9dc0c87a8b42c69" },
  { arq: "montar_sigla", fn: "public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)", antes: "8b6ec6bb734dffef19bdc7dd5b5622be" },
];

const ALVOS = {
  "802": { ts: "20261231999802", nome: "seg_b_loja_leituras", tag: "segb802", trocas: T802, redef: REDEF_802 },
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
  if (!A) throw new Error(`alvo desconhecido: ${ALVO} (use 802)`);
  const MIG = `supabase/migrations/${A.ts}_${A.nome}.sql`;
  const DOWN = `supabase/rollback/${A.ts}_${A.nome}_down.sql`;
  const dirAntes = join(AQUI, `antes-${ALVO}`);
  const dirDepois = join(AQUI, `depois-${ALVO}`);
  mkdirSync(dirAntes, { recursive: true });
  mkdirSync(dirDepois, { recursive: true });

  const c = new Client({ connectionString: COPIA, ssl: false });
  await c.connect();
  const def = async (fn) => (await c.query("SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [fn])).rows[0]?.d ?? null;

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
      antes[f.arq] = readFileSync(arq, "utf8");
    } else {
      throw new Error(`${f.fn}: md5 vivo ${md5(vivo)} nao e o ANTES ${f.antes} e nao ha texto de ANTES guardado em ${arq}. PARE.`);
    }
  }
  const bruto = Object.fromEntries(A.redef.map((f) => [f.arq, aplicaTrocas(antes[f.arq], A.trocas[f.arq], f.fn)]));

  // txn REVERTIDA: redefine e le o texto canonico (md5 DEPOIS)
  const depois = {};
  await c.query("BEGIN");
  try {
    await c.query("SET LOCAL lock_timeout = '2s'");
    for (const f of A.redef) await c.query(bruto[f.arq]);
    for (const f of A.redef) depois[f.arq] = await def(f.fn);
  } finally {
    await c.query("ROLLBACK");
  }
  for (const f of A.redef) if (depois[f.arq] !== bruto[f.arq]) throw new Error(`${f.fn}: canonico != trocado (o gerador nao pode reformatar)`);
  for (const f of A.redef) {
    const vivo = await def(f.fn);
    if (md5(vivo) !== f.antes && md5(vivo) !== md5(depois[f.arq])) throw new Error(`${f.fn}: a copia mudou durante a geracao?!`);
  }
  await c.end();

  const M = (arq) => md5(depois[arq]);
  const cria = (d) => (d.endsWith("\n") ? d.slice(0, -1) : d) + ";";
  for (const f of A.redef) writeFileSync(join(dirDepois, `${f.arq}.sql`), depois[f.arq]);
  writeFileSync(join(AQUI, `md5-${ALVO}.txt`), A.redef.map((f) => `${f.fn}\tantes=${f.antes}\tdepois=${M(f.arq)}`).join("\n") + "\n");

  const vals = (l) => l.map((x) => `      (${x})`).join(",\n");
  const redefVals = vals(A.redef.map((f) => `'${f.fn}', '${f.antes}', '${M(f.arq)}'`));
  const posVals = vals(A.redef.map((f) => `'${f.fn}', '${M(f.arq)}'`));
  const downVals = vals(A.redef.map((f) => `'${f.fn}', '${f.antes}'`));
  // retrato do que NAO pode mudar: ACL, DEFINER/INVOKER, volatilidade, search_path (proconfig), paralelismo e dono, por funcao
  const retrato = `SELECT string_agg(x.sig || '|' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || coalesce(p.proconfig::text, '') || '|' || p.proparallel::text || '|' || p.proowner::regrole::text, E'\\n' ORDER BY x.sig)
         FROM (VALUES
${A.redef.map((f) => `      ('${f.fn}')`).join(",\n")}) AS x(sig)
         JOIN pg_proc p ON p.oid = to_regprocedure(x.sig)`;
  const TAG = A.tag;

  const mig = `-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 3: as 3 funcoes que LEEM cadastro por id passam a filtrar a LOJA (${A.ts}).
-- GERADA por .superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs (alvo ${ALVO}) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O FURO (27/dez, copia local, dentro de ROLLBACK): a chave estrangeira so confere que o id EXISTE; a funcao DEFINER do markup lia a linha de OUTRA loja pelo id e gravava o markup dela no
--   card da primeira. A 999801 (gatilho de loja) ja recusa essa gravacao; esta migration fecha a LEITURA por dentro (2a camada: quem chegar aqui por outro caminho nao le cadastro alheio).
-- O QUE FAZ (3 funcoes REDEFINIDAS, texto vivo + trocas exatas, 1x cada; assinatura, DEFINER/INVOKER, search_path, volatilidade e ACL iguais, a pos-condicao compara antes e depois):
--   markup do card: as 2 leituras da linha ganham "AND l.tenant_id = NEW.tenant_id" (linha de outra loja ou inexistente = markup nulo, sem erro: quem recusa e a 999801).
--   REF do card:    a leitura da categoria, a da subcategoria 1 e o JOIN do grupo ganham "AND <alias>.tenant_id = NEW.tenant_id" (o JOIN do grupo e da RODADA 1, I-1 da revisao).
--   sigla da REF:   as 4 leituras de nome (grupo, categoria, sub1, sub2) ganham "AND tenant_id = _tenant" (os 5 chamadores passam a loja da propria linha).
--   Linha normal (cadastro da propria loja) gera o MESMO markup e a MESMA REF de antes.
-- RODADA 1 (I-1 da revisao do Opus): o JOIN do grupo dentro da leitura da categoria tambem filtra a loja. A categoria da PROPRIA loja podia apontar para grupo de outra loja e o nome do grupo
--   alheio entrava na sigla do caminho de reserva (loja sem montagem da REF). A ORIGEM tambem foi fechada: a 999801 passou a recusar grupo_id de outra loja em categorias_produto (duas camadas);
--   o calculo do botao Regerar (texto fixado por 20261201110000) NAO muda: a origem fechada o cobre.
-- NAO MUDA (fica como pendencia, fora das 3 funcoes): as funcoes de REF dos produtos acabado e importado (reserva sem montagem configurada; a 999801 confere o grupo, a categoria e a sub1 deles antes
--   de gravar) e o espelho de categoria do card.
-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site. Aceita cada funcao no ANTES ou no DEPOIS (idempotente).
-- LIFO / PINOS: o texto de ANTES de fn_modelo_ref_auto e fixado por guardas de migrations antigas e por 3 testes; o de fn_modelo_markup_congela, pela guarda 'dep' de uma migration antiga.
--   Com esta viva, esses inversos e idas antigos RECUSAM (e o certo: o texto mudou); quem os aplicar volta esta ANTES (tests/integration/seg-b-helpers.ts: desfazSegB802SePreciso).
-- VOLTA: supabase/rollback/${A.ts}_${A.nome}_down.sql (devolve os 3 textos de ANTES; ACL mantida). Nao criou nada: nao ha _down_drop.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
${A.redef.map((f) => `--   ${f.fn}\n--     ANTES  ${f.antes}\n--     DEPOIS ${M(f.arq)}`).join("\n")}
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
${redefVals}) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.antes, f.depois) THEN
      RAISE EXCEPTION '${TAG}_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o que nao pode mudar (ACL, DEFINER/INVOKER, volatilidade, search_path, paralelismo, dono): foto de antes
  PERFORM set_config('${TAG}.retrato', coalesce((${retrato}), ''), true);
END
$guarda$;

${A.redef.map((f) => cria(depois[f.arq])).join("\n\n")}

-- Pos-condicao: md5 de cada funcao no DEPOIS e o retrato (ACL, DEFINER/INVOKER, volatilidade, search_path, paralelismo, dono) igual ao de antes
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
${posVals}) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION '${TAG}_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((${retrato}), '') IS DISTINCT FROM coalesce(current_setting('${TAG}.retrato', true), '') THEN
    RAISE EXCEPTION '${TAG}_pos: ACL, DEFINER/INVOKER, volatilidade ou search_path das 3 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
`;

  const down = `-- Inverso (FREIO) de ${MIG} - GERADO por gerar-segb.mjs (alvo ${ALVO}; os textos de ANTES, lidos da copia - nunca editar a mao).
--   1. guarda: md5 das 3 funcoes em (depois, antes); outra coisa = alguem mexeu por cima (desfaca antes o que veio depois).
--   2. devolve os 3 textos de ANTES (CREATE OR REPLACE; ACL mantida). Nao criou nada: nao ha _down_drop.
-- Sem trava de tabela. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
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
${redefVals}) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.depois, f.antes) THEN
      RAISE EXCEPTION '${TAG}_down: % mudou depois da ida (md5 %) - desfaca antes o que veio por cima', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM set_config('${TAG}.retrato', coalesce((${retrato}), ''), true);
END
$guarda$;

${A.redef.map((f) => cria(antes[f.arq])).join("\n\n")}

DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
${downVals}) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION '${TAG}_down: % nao voltou ao texto de antes', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((${retrato}), '') IS DISTINCT FROM coalesce(current_setting('${TAG}.retrato', true), '') THEN
    RAISE EXCEPTION '${TAG}_down: ACL, DEFINER/INVOKER, volatilidade ou search_path das 3 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
`;

  writeFileSync(join(ROOT, MIG), mig);
  writeFileSync(join(ROOT, DOWN), down);
  console.log("OK:");
  console.log("  " + MIG);
  console.log("  " + DOWN);
  for (const f of A.redef) console.log(`  REDEF ${f.fn}: antes=${f.antes} depois=${M(f.arq)}`);
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
