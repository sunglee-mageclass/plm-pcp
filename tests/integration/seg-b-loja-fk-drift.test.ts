// Segurança do Deploy E, parte (b) — Tarefa 2 (20261231999801): ANTI-DRIFT da checagem de loja por chave estrangeira.
// (1) COBERTURA EXATA nas 6 tabelas cobertas (as 5 de card e produto + `categorias_produto`, acrescentada na Rodada 1 da Tarefa 3, I-1): as FKs de pg_constraint (coluna única, alvo com `tenant_id`) = os pares `coluna:alvo` dos
//     gatilhos genéricos (`tgargs`) + a lista FIXA das 6 que já têm gatilho próprio de loja (cada uma com o gatilho vivo pelo nome e a coluna em
//     `UPDATE OF`). FK nova numa das 6 tabelas, sem checagem, reprova com o nome dela.
// (2) CATRACA no resto de `public`: toda FK de coluna única de tabela com `tenant_id` para alvo com `tenant_id`, FORA das 6 tabelas, tem de estar
//     na lista congelada `SEG_B_LOJA_FK_PENDENTES` (dívida visível). FK nova fora da lista reprova com o nome; a lista só pode encolher.
// SÓ leitura do catálogo da cópia local (BEGIN…ROLLBACK); aplica a 999801 dentro da transação se ainda não estiver viva.
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB } from "./seg-b-helpers";
import { aplicarArquivo } from "./mig-txn";
import { SEG_B_LOJA_FK_PENDENTES } from "./seg-b-loja-fk-pendentes";

const MIG = "supabase/migrations/20261231999801_seg_b_loja_fk.sql";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
/** As 5 de card e produto + `categorias_produto` (a origem do grupo de outra loja na REF, Rodada 1 da Tarefa 3). */
const COBERTAS = ["categorias_produto", "modelos", "produto_acabado_variantes", "produto_importado_variantes", "produtos_acabados", "produtos_importados"] as const;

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

describe.skipIf(!RODA_SEGB)("seg-b 999801 anti-drift — cobertura exata das 6 tabelas (card, produtos, variantes e categorias_produto)", () => {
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
      expect(erros, `cobertura de loja nas 6 tabelas furada:\n${erros.join("\n")}`).toEqual([]);
      const nGen = (await Promise.all(COBERTAS.map((t) => gatilhosGenericos(c, t)))).reduce((n, g) => n + g.ins.length, 0);
      expect(nGen, "40 pares genéricos").toBe(40);
      expect(fks.length, "46 FKs de coluna única com loja nas 6 tabelas = 40 + 6").toBe(46);
      expect(PROPRIAS.length).toBe(6);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 anti-drift — catraca: FK nova fora das 6 tabelas e fora da lista congelada reprova", () => {
  it("toda FK com loja fora das 6 tabelas está na lista congelada SEG_B_LOJA_FK_PENDENTES (a mensagem traz o nome)", async () => {
    await withTx(async (c) => {
      const fora = (await fksComLoja(c)).filter((f) => !(COBERTAS as readonly string[]).includes(f.tabela)).map(chave);
      const lista = new Set(SEG_B_LOJA_FK_PENDENTES);
      const novas = fora.filter((k) => !lista.has(k));
      expect(novas, `FK NOVA entre tabelas com tenant_id, sem checagem de loja e fora da lista de pendentes:\n${novas.join("\n")}\n` +
        "→ cubra com checagem de loja (gatilho) ou, com motivo escrito, acrescente em seg-b-loja-fk-pendentes.ts").toEqual([]);
    });
  });

  it("a lista só pode ENCOLHER: entrada que não é mais FK (tabela apagada, FK removida) ou que virou uma das 6 tabelas sai da lista", async () => {
    await withTx(async (c) => {
      const todas = new Set((await fksComLoja(c)).map(chave));
      const velhas = SEG_B_LOJA_FK_PENDENTES.filter((k) => !todas.has(k));
      expect(velhas, `entradas da lista congelada que não existem mais como FK (tire da lista):\n${velhas.join("\n")}`).toEqual([]);
      const dasCobertas = SEG_B_LOJA_FK_PENDENTES.filter((k) => (COBERTAS as readonly string[]).includes(k.split(".")[0]));
      expect(dasCobertas, "as 6 tabelas cobertas pelo gatilho não ficam na lista de pendentes").toEqual([]);
      expect(new Set(SEG_B_LOJA_FK_PENDENTES).size, "sem linha repetida na lista").toBe(SEG_B_LOJA_FK_PENDENTES.length);
      expect([...SEG_B_LOJA_FK_PENDENTES], "lista em ordem (facilita ver o que muda)").toEqual([...SEG_B_LOJA_FK_PENDENTES].sort());
    });
  });
});
