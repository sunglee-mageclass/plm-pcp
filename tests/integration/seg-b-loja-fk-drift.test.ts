// Segurança do Deploy E, parte (b) — Tarefa 2 (20261231999801): ANTI-DRIFT da checagem de loja por chave estrangeira.
// (1) COBERTURA EXATA nas 7 tabelas cobertas (as 5 de card e produto + `categorias_produto`, acrescentada na Rodada 1 da Tarefa 3, I-1, + `producao_cq_pcp`, a 7a, do CQ do PCP: o Deploy F): as FKs de pg_constraint (coluna única, alvo com `tenant_id`) = os pares `coluna:alvo` dos
//     gatilhos genéricos (`tgargs`) + a lista FIXA das 6 que já têm gatilho próprio de loja (as 6 PRÓPRIAS seguem 6: a 7a tabela só tem o par genérico) (cada uma com o gatilho vivo pelo nome e a coluna em
//     `UPDATE OF`). FK nova numa das 7 tabelas, sem checagem, reprova com o nome dela.
// (2) CATRACA no resto de `public`: toda FK de coluna única de tabela com `tenant_id` para alvo com `tenant_id`, FORA das 7 tabelas, tem de estar
//     na lista congelada `SEG_B_LOJA_FK_PENDENTES` (dívida visível). FK nova fora da lista reprova com o nome; a lista só pode encolher.
// (3) CORPO dos 6 gatilhos próprios: o gatilho vivo pelo nome não basta (o `_down` da I3a troca `fn_produto_cat_material_tenant` por uma versão NEUTRA, `RETURN NEW`,
//     e deixa o gatilho de pé); o corpo, sem comentários, tem de usar `NEW.<coluna>`, `tenant_id` e `RAISE`. Há um caso que prova que a versão neutra é ACUSADA.
// SÓ leitura do catálogo da cópia local (BEGIN…ROLLBACK); aplica a 999801 dentro da transação se ainda não estiver viva.
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB } from "./seg-b-helpers";
import { aplicarArquivo } from "./mig-txn";
import { SEG_B_LOJA_FK_PENDENTES } from "./seg-b-loja-fk-pendentes";
import { aplicaCqPcp } from "./cq-pcp-helpers";

const MIG = "supabase/migrations/20261231999801_seg_b_loja_fk.sql";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
/** As 5 de card e produto + `categorias_produto` (a origem do grupo de outra loja na REF, Rodada 1 da Tarefa 3). */
const COBERTAS = ["categorias_produto", "modelos", "producao_cq_pcp", "produto_acabado_variantes", "produto_importado_variantes", "produtos_acabados", "produtos_importados"] as const;

/** As 6 colunas com gatilho PRÓPRIO de loja (ficam fora dos pares do genérico para não trocar o texto das 3 travas antigas, I-3). */
const PROPRIAS: { tabela: string; coluna: string; gatilho: string }[] = [
  { tabela: "produtos_acabados", coluna: "modelo_id", gatilho: "trg_pa_modelo_tenant" },
  { tabela: "produtos_acabados", coluna: "categoria_tecido_id", gatilho: "trg_pa_cat_material_tenant" },
  { tabela: "produtos_acabados", coluna: "material_aviamento_id", gatilho: "trg_pa_cat_material_tenant" },
  { tabela: "produtos_importados", coluna: "modelo_id", gatilho: "trg_pi_modelo_tenant" },
  { tabela: "produtos_importados", coluna: "categoria_tecido_id", gatilho: "trg_pi_cat_material_tenant" },
  { tabela: "produtos_importados", coluna: "material_aviamento_id", gatilho: "trg_pi_cat_material_tenant" },
];

async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '10s'");
  const viva = await um<{ v: boolean }>(
    c, `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.categorias_produto'::regclass AND tgname = 'trg_aab_loja_fk_upd' AND NOT tgisinternal) AS v`);
  if (!viva.v && existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG);
  // a 7a tabela coberta (`producao_cq_pcp`) nasce na 999900 do CQ do PCP: viva = no-op; fora do ar, entra na txn (a 999801 acima ja existe, e dela que a 999900 usa `fn_seg_loja_fk`)
  await aplicaCqPcp(c);
}

/** Toda FK de COLUNA ÚNICA de `public`, de tabela com `tenant_id`, para alvo com `tenant_id`: "tabela.coluna>alvo". */
async function fksComLoja(c: Client): Promise<{ tabela: string; coluna: string; alvo: string }[]> {
  return (await c.query(
    `SELECT o.relname AS tabela, a.attname AS coluna, d.relname AS alvo
       FROM pg_constraint k
       JOIN pg_class o ON o.oid = k.conrelid AND o.relnamespace = 'public'::regnamespace
       JOIN pg_class d ON d.oid = k.confrelid AND d.relnamespace = 'public'::regnamespace
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
      WHERE k.contype = 'f' AND array_length(k.conkey, 1) = 1
        AND EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = k.conrelid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
        AND EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = k.confrelid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
      ORDER BY 1, 2`)).rows as { tabela: string; coluna: string; alvo: string }[];
}
const chave = (f: { tabela: string; coluna: string; alvo: string }) => `${f.tabela}.${f.coluna}>${f.alvo}`;

/** Os argumentos (`pares coluna:alvo`) e a definição dos 2 gatilhos genéricos de uma tabela. */
async function gatilhosGenericos(c: Client, tabela: string): Promise<{ ins: string[]; upd: string[]; updDef: string; insDef: string }> {
  const rs = (await c.query(
    `SELECT t.tgname, encode(t.tgargs, 'hex') AS args, pg_get_triggerdef(t.oid) AS def
       FROM pg_trigger t WHERE t.tgrelid = $1::regclass AND t.tgname IN ('trg_aab_loja_fk_ins', 'trg_aab_loja_fk_upd') AND NOT t.tgisinternal`, [`public.${tabela}`])).rows;
  const args = (hex: string) => Buffer.from(hex, "hex").toString("utf8").split("\0").filter((x) => x !== "");
  const ins = rs.find((r) => r.tgname === "trg_aab_loja_fk_ins");
  const upd = rs.find((r) => r.tgname === "trg_aab_loja_fk_upd");
  expect(ins, `${tabela}: falta o gatilho trg_aab_loja_fk_ins`).toBeTruthy();
  expect(upd, `${tabela}: falta o gatilho trg_aab_loja_fk_upd`).toBeTruthy();
  return { ins: args(ins!.args), upd: args(upd!.args), insDef: String(ins!.def), updDef: String(upd!.def) };
}

/** Os 6 gatilhos próprios têm de CONFERIR a loja no corpo (sem comentários): usar `NEW.<coluna>`, `tenant_id` e `RAISE`. Devolve as colunas cujo corpo virou versão neutra. */
async function corposProprios(c: Client): Promise<string[]> {
  const erros: string[] = [];
  for (const p of PROPRIAS) {
    const r = await c.query(
      `SELECT pr.prosrc FROM pg_trigger t JOIN pg_proc pr ON pr.oid = t.tgfoid
        WHERE t.tgrelid = $1::regclass AND t.tgname = $2 AND NOT t.tgisinternal`, [`public.${p.tabela}`, p.gatilho]);
    if (r.rows.length !== 1) continue; // gatilho ausente: quem acusa e o teste de cobertura ("NAO esta vivo")
    const codigo = String(r.rows[0].prosrc).replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
    const usaColuna = new RegExp(`\\bNEW\\.${p.coluna}\\b`, "i").test(codigo);
    const recusaPorLoja = /\bRAISE\b/i.test(codigo) && /\btenant_id\b/i.test(codigo);
    if (!usaColuna || !recusaPorLoja) erros.push(`${p.tabela}.${p.coluna}: o corpo de ${p.gatilho} nao confere a loja (versao neutra? falta ${!usaColuna ? `NEW.${p.coluna}` : "RAISE/tenant_id"})`);
  }
  return erros;
}

describe.skipIf(!RODA_SEGB)("seg-b 999801 anti-drift — cobertura exata das 7 tabelas (card, produtos, variantes, categorias_produto e producao_cq_pcp)", () => {
  it("FKs de pg_constraint = pares dos gatilhos genéricos + as 6 de gatilho próprio (cada uma com o gatilho vivo e a coluna em UPDATE OF)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fks = (await fksComLoja(c)).filter((f) => (COBERTAS as readonly string[]).includes(f.tabela));
      const erros: string[] = [];
      for (const tabela of COBERTAS) {
        const g = await gatilhosGenericos(c, tabela);
        if (JSON.stringify(g.ins) !== JSON.stringify(g.upd)) erros.push(`${tabela}: os argumentos de ins e upd diferem (${g.ins.join(",")} x ${g.upd.join(",")})`);
        const pares = new Map(g.ins.map((p) => [p.split(":")[0], p.split(":")[1]]));
        const proprias = PROPRIAS.filter((p) => p.tabela === tabela).map((p) => p.coluna);
        const delaFks = fks.filter((f) => f.tabela === tabela);
        for (const f of delaFks) {
          const nPares = pares.has(f.coluna);
          const nPropria = proprias.includes(f.coluna);
          if (nPares && nPropria) erros.push(`${tabela}.${f.coluna}: coberta pelo genérico E por gatilho próprio (o genérico trocaria o texto da trava antiga)`);
          if (!nPares && !nPropria) erros.push(`${tabela}.${f.coluna} -> ${f.alvo}: FK SEM checagem de loja (nem no genérico nem em gatilho próprio)`);
          if (nPares && pares.get(f.coluna) !== f.alvo) erros.push(`${tabela}.${f.coluna}: o par diz ${pares.get(f.coluna)} e a FK aponta para ${f.alvo}`);
        }
        for (const col of pares.keys()) {
          if (!delaFks.some((f) => f.coluna === col)) erros.push(`${tabela}.${col}: par no gatilho sem FK correspondente em pg_constraint`);
          if (!new RegExp(`\\b${col}\\b`).test(g.updDef.split(" WHEN ")[1] ?? "")) erros.push(`${tabela}.${col}: a coluna não aparece no WHEN do trg_aab_loja_fk_upd`);
        }
        if (!/\bOLD\.tenant_id IS DISTINCT FROM NEW\.tenant_id\b/i.test(g.updDef)) erros.push(`${tabela}: o WHEN do upd não confere a mudança de tenant_id`);
        if (!/BEFORE INSERT ON/.test(g.insDef) || !/BEFORE UPDATE ON/.test(g.updDef)) erros.push(`${tabela}: gatilhos não são BEFORE INSERT / BEFORE UPDATE`);
      }
      for (const p of PROPRIAS) {
        const r = await c.query(
          `SELECT pg_get_triggerdef(t.oid) AS def FROM pg_trigger t
            WHERE t.tgrelid = $1::regclass AND t.tgname = $2 AND NOT t.tgisinternal AND t.tgenabled = 'O'`, [`public.${p.tabela}`, p.gatilho]);
        if (r.rows.length !== 1) { erros.push(`${p.tabela}.${p.coluna}: o gatilho próprio ${p.gatilho} NÃO está vivo`); continue; }
        const def = String(r.rows[0].def);
        const lista = (/UPDATE OF ([a-z0-9_, ]+) ON/.exec(def)?.[1] ?? "").split(",").map((x) => x.trim());
        if (!/BEFORE INSERT OR UPDATE OF/.test(def)) erros.push(`${p.tabela}.${p.coluna}: ${p.gatilho} não é BEFORE INSERT OR UPDATE OF`);
        if (!lista.includes(p.coluna)) erros.push(`${p.tabela}.${p.coluna}: ${p.gatilho} não cobre a coluna em UPDATE OF (cobre: ${lista.join(", ")})`);
      }
      erros.push(...(await corposProprios(c)));
      expect(erros, `cobertura de loja nas 7 tabelas furada:\n${erros.join("\n")}`).toEqual([]);
      let nGen = 0;
      for (const t of COBERTAS) nGen += (await gatilhosGenericos(c, t)).ins.length; // sequencial: 1 client pg nao aceita consultas simultaneas (DeprecationWarning, quebra no pg@9)
      expect(nGen, "41 pares genéricos").toBe(41);
      expect(fks.length, "47 FKs de coluna única com loja nas 7 tabelas = 41 + 6").toBe(47);
      expect(PROPRIAS.length).toBe(6);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 anti-drift — o corpo dos 6 gatilhos próprios", () => {
  it("o corpo vivo confere a loja; a versão NEUTRA (RETURN NEW, como o _down da I3a deixa) é ACUSADA pela coluna, com o gatilho ainda de pé", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await corposProprios(c), "corpos vivos").toEqual([]);
      // neutra da checagem de categoria do tecido / material do aviamento (PA e PI): 4 colunas acusadas
      await c.query(`CREATE OR REPLACE FUNCTION public.fn_produto_cat_material_tenant() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  -- NEUTRA: gatilho inerte
  RETURN NEW;
END
$f$`);
      expect(await corposProprios(c)).toEqual([
        expect.stringContaining("produtos_acabados.categoria_tecido_id"),
        expect.stringContaining("produtos_acabados.material_aviamento_id"),
        expect.stringContaining("produtos_importados.categoria_tecido_id"),
        expect.stringContaining("produtos_importados.material_aviamento_id"),
      ]);
      // neutra tambem da checagem do modelo (PA e PI): +2
      await c.query(`CREATE OR REPLACE FUNCTION public.enforce_produto_acabado_modelo_tenant() RETURNS trigger LANGUAGE plpgsql AS $f$
begin
  return NEW;
end
$f$`);
      const todas = await corposProprios(c);
      expect(todas).toHaveLength(6);
      expect(todas.filter((e) => e.includes(".modelo_id"))).toHaveLength(2);
      // um corpo que so CITA a coluna em comentario continua neutro
      await c.query(`CREATE OR REPLACE FUNCTION public.enforce_produto_acabado_modelo_tenant() RETURNS trigger LANGUAGE plpgsql AS $f$
begin
  /* NEW.modelo_id tenant_id RAISE */ -- NEW.modelo_id tenant_id RAISE
  return NEW;
end
$f$`);
      expect((await corposProprios(c)).filter((e) => e.includes(".modelo_id"))).toHaveLength(2);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 anti-drift — catraca: FK nova fora das 7 tabelas e fora da lista congelada reprova", () => {
  it("toda FK com loja fora das 7 tabelas está na lista congelada SEG_B_LOJA_FK_PENDENTES (a mensagem traz o nome)", async () => {
    await withTx(async (c) => {
      const fora = (await fksComLoja(c)).filter((f) => !(COBERTAS as readonly string[]).includes(f.tabela)).map(chave);
      const lista = new Set(SEG_B_LOJA_FK_PENDENTES);
      const novas = fora.filter((k) => !lista.has(k));
      expect(novas, `FK NOVA entre tabelas com tenant_id, sem checagem de loja e fora da lista de pendentes:\n${novas.join("\n")}\n` +
        "→ cubra com checagem de loja (gatilho) ou, com motivo escrito, acrescente em seg-b-loja-fk-pendentes.ts").toEqual([]);
    });
  });

  it("a lista só pode ENCOLHER: entrada que não é mais FK (tabela apagada, FK removida) ou que virou uma das 7 tabelas sai da lista", async () => {
    await withTx(async (c) => {
      const todas = new Set((await fksComLoja(c)).map(chave));
      const velhas = SEG_B_LOJA_FK_PENDENTES.filter((k) => !todas.has(k));
      expect(velhas, `entradas da lista congelada que não existem mais como FK (tire da lista):\n${velhas.join("\n")}`).toEqual([]);
      const dasCobertas = SEG_B_LOJA_FK_PENDENTES.filter((k) => (COBERTAS as readonly string[]).includes(k.split(".")[0]));
      expect(dasCobertas, "as 7 tabelas cobertas pelo gatilho não ficam na lista de pendentes").toEqual([]);
      expect(new Set(SEG_B_LOJA_FK_PENDENTES).size, "sem linha repetida na lista").toBe(SEG_B_LOJA_FK_PENDENTES.length);
      expect([...SEG_B_LOJA_FK_PENDENTES], "lista em ordem (facilita ver o que muda)").toEqual([...SEG_B_LOJA_FK_PENDENTES].sort());
    });
  });
});
