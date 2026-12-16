/**
 * Consumo CAD zerado - Etapa 1 (limpeza unica dos divergentes Plan/BOM/CAD, 4 regras).
 * Migration `20261220100000_consumo_limpeza_divergentes` aplicada DENTRO da txn (aplicarArquivo, so na copia local; NUNCA \i).
 * Regras (casadas por modelo+tipo+numero, SEMPRE dentro da mesma loja):
 *   R1 CAD = BOM > 0            -> Plan recebe o valor
 *   R2 CAD <> BOM, ambos > 0    -> Plan recebe o BOM E o CAD zera (consumo+perda+custo) - salvo CAD ja enviado ao corte
 *   R3 BOM = 0 e CAD = 0        -> NADA (so relata)
 *   R4 BOM = 0 e CAD > 0        -> CAD zera (salvo enviado ao corte)
 * Cada caso semeia um card proprio (slot + BOM + CAD) na Loja Teste; a migration roda sobre a copia inteira (as outras lojas/linhas
 * reais tambem sao tocadas, mas a txn e revertida) - o teste so confere as linhas semeadas.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261220100000_consumo_limpeza_divergentes.sql";
const DOWN = "supabase/rollback/20261220100000_consumo_limpeza_divergentes_down.sql";
const BKP = "public._bkp_consumo_limpeza_20261220";

/** Aplica a migration com a opt-out explicita da guarda (sem GUC nenhuma a migration ABORTA - ver testes da guarda). */
async function aplica(c: Client): Promise<void> {
  await c.query(`select set_config('app.consumo_limpeza_sem_guarda', 'sim', true)`);
  await aplicarArquivo(c, MIG);
}

/** Aplica esperando falha; devolve a mensagem do erro (a txn segue usavel: aplicarSql faz ROLLBACK TO SAVEPOINT). */
async function aplicaRecusa(c: Client, esperado: string | null, semGuarda = false): Promise<string> {
  await c.query(`select set_config('app.consumo_limpeza_esperado', $1, true), set_config('app.consumo_limpeza_sem_guarda', $2, true)`, [esperado ?? "", semGuarda ? "sim" : ""]);
  try {
    await aplicarArquivo(c, MIG);
  } catch (e: any) {
    return String(e?.message ?? e);
  }
  return "";
}

type Seed = { modelo: string; slot: string; pm: string; mt: string; cad: string; ct: string };

/** Cadeia colecao -> plan -> sub -> linha (1 por teste). */
async function linha(c: Client): Promise<string> {
  const col = (await um<{ id: string }>(c, `insert into colecoes (tenant_id, nome) values ($1, 'ITEST consumo-limpeza col') returning id`, [T])).id;
  const plan = (await um<{ id: string }>(c, `insert into plan_tecido (tenant_id, colecao_id) values ($1, $2) returning id`, [T, col])).id;
  const sub = (await um<{ id: string }>(c, `insert into plan_tecido_subcolecoes (tenant_id, plan_id, ordem) values ($1, $2, 1) returning id`, [T, plan])).id;
  return (await um<{ id: string }>(c, `insert into plan_tecido_linhas (tenant_id, sub_id, ordem) values ($1, $2, 1) returning id`, [T, sub])).id;
}

interface Cenario {
  nome: string;
  plan: number;
  bom: number;
  cad: number;
  corte?: boolean;
  /** tenant do SLOT (default T); o modelo e o CAD ficam sempre na Loja Teste. */
  slotTenant?: string;
  /** custo/perda do CAD (default 10 / 5), para provar que zerar leva os tres campos. */
  custo?: number;
  perda?: number;
  /** material do Plan/CAD SEM linha de BOM em modelo_tecidos (mt.id NULL). */
  semBom?: boolean;
  /** tenant do CAD (default T). */
  cadTenant?: string;
}

async function semeia(c: Client, lin: string, k: Cenario): Promise<Seed> {
  const modelo = (await um<{ id: string }>(c, `insert into modelos (tenant_id, nome) values ($1, $2) returning id`, [T, `ITEST-CL ${k.nome}`])).id;
  const slot = (
    await um<{ id: string }>(c, `insert into plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) values ($1, $2, 0, $3, $4) returning id`, [
      k.slotTenant ?? T,
      lin,
      `slot ${k.nome}`,
      modelo,
    ])
  ).id;
  const pm = (await um<{ id: string }>(c, `insert into plan_tecido_materiais (tenant_id, slot_id, tipo, numero, consumo) values ($1, $2, 'tecido', 1, $3) returning id`, [k.slotTenant ?? T, slot, k.plan])).id;
  const mt = k.semBom
    ? (null as unknown as string)
    : (await um<{ id: string }>(c, `insert into modelo_tecidos (modelo_id, tipo, numero, consumo) values ($1, 'tecido', 1, $2) returning id`, [modelo, k.bom])).id;
  const cad = (await um<{ id: string }>(c, `insert into cad (tenant_id, modelo_id, enviado_corte) values ($1, $2, $3) returning id`, [k.cadTenant ?? T, modelo, !!k.corte])).id;
  const ct = (
    await um<{ id: string }>(
      c,
      `insert into cad_tecidos (cad_id, tipo, numero, consumo_cad, loss_percent_cad, custo_cad) values ($1, 'tecido', 1, $2, $3, $4) returning id`,
      [cad, k.cad, k.perda ?? 5, k.custo ?? 10],
    )
  ).id;
  return { modelo, slot, pm, mt, cad, ct };
}

interface Estado { plan: number; bom: number; cad: number; loss: number; custo: number }
async function estado(c: Client, s: Seed): Promise<Estado> {
  const r = await um<Record<string, string>>(
    c,
    `select (select consumo from plan_tecido_materiais where id = $1)::float8 plan,
            (select consumo from modelo_tecidos where id = $2)::float8 bom,
            (select consumo_cad from cad_tecidos where id = $3)::float8 cad,
            (select loss_percent_cad from cad_tecidos where id = $3)::float8 loss,
            (select custo_cad from cad_tecidos where id = $3)::float8 custo`,
    [s.pm, s.mt, s.ct],
  );
  return { plan: Number(r.plan), bom: Number(r.bom), cad: Number(r.cad), loss: Number(r.loss), custo: Number(r.custo) };
}

describe.skipIf(!RODA)("consumo CAD zerado - Etapa 1: limpeza dos divergentes (4 regras)", () => {
  it("R1: Plan=0,80 / BOM=1,14 / CAD=1,14 -> Plan passa a 1,14; BOM e CAD intactos", async () => {
    await withTx(async (c) => {
      const s = await semeia(c, await linha(c), { nome: "R1", plan: 0.8, bom: 1.14, cad: 1.14 });
      await aplica(c);
      expect(await estado(c, s)).toEqual({ plan: 1.14, bom: 1.14, cad: 1.14, loss: 5, custo: 10 });
      // backup: o estado de ANTES do Plan
      const b = await um<{ antes: any }>(c, `select antes from ${BKP} where tabela = 'plan_tecido_materiais' and linha_id = $1`, [s.pm]);
      expect(Number(b.antes.consumo)).toBe(0.8);
    });
  });

  it("R2 (CAD nao cortado): Plan=3,00 / BOM=2,05 / CAD=3,00 -> Plan=2,05 E CAD zera (consumo, perda e custo)", async () => {
    await withTx(async (c) => {
      const s = await semeia(c, await linha(c), { nome: "R2", plan: 3, bom: 2.05, cad: 3 });
      await aplica(c);
      expect(await estado(c, s)).toEqual({ plan: 2.05, bom: 2.05, cad: 0, loss: 0, custo: 0 });
      const b = await um<{ antes: any }>(c, `select antes from ${BKP} where tabela = 'cad_tecidos' and linha_id = $1`, [s.ct]);
      expect(Number(b.antes.consumo_cad)).toBe(3);
      expect(Number(b.antes.loss_percent_cad)).toBe(5);
      expect(Number(b.antes.custo_cad)).toBe(10);
    });
  });

  it("R2 com CAD ja enviado ao corte: so o Plan recebe o BOM; o CAD NAO e zerado", async () => {
    await withTx(async (c) => {
      const s = await semeia(c, await linha(c), { nome: "R2corte", plan: 3, bom: 2.05, cad: 3, corte: true });
      await aplica(c);
      expect(await estado(c, s)).toEqual({ plan: 2.05, bom: 2.05, cad: 3, loss: 5, custo: 10 });
      const n = await um<{ n: string }>(c, `select count(*) n from ${BKP} where tabela = 'cad_tecidos' and linha_id = $1`, [s.ct]);
      expect(Number(n.n)).toBe(0);
    });
  });

  it("R3: Plan=1,10 / BOM=0 / CAD=0 -> tudo inalterado (nenhuma linha no backup)", async () => {
    await withTx(async (c) => {
      const s = await semeia(c, await linha(c), { nome: "R3", plan: 1.1, bom: 0, cad: 0, perda: 0, custo: 0 });
      await aplica(c);
      expect(await estado(c, s)).toEqual({ plan: 1.1, bom: 0, cad: 0, loss: 0, custo: 0 });
      const n = await um<{ n: string }>(c, `select count(*) n from ${BKP} where linha_id in ($1, $2)`, [s.pm, s.ct]);
      expect(Number(n.n)).toBe(0);
    });
  });

  it("R4: BOM=0 / CAD=2,0 (nao cortado) -> CAD zera; Plan inalterado. Cortado: CAD fica", async () => {
    await withTx(async (c) => {
      const lin = await linha(c);
      const a = await semeia(c, lin, { nome: "R4", plan: 1.5, bom: 0, cad: 2 });
      const b = await semeia(c, lin, { nome: "R4corte", plan: 1.5, bom: 0, cad: 2, corte: true });
      await aplica(c);
      expect(await estado(c, a)).toEqual({ plan: 1.5, bom: 0, cad: 0, loss: 0, custo: 0 });
      expect(await estado(c, b)).toEqual({ plan: 1.5, bom: 0, cad: 2, loss: 5, custo: 10 });
      const bk = await um<{ antes: any }>(c, `select antes from ${BKP} where tabela = 'cad_tecidos' and linha_id = $1`, [a.ct]);
      expect(Number(bk.antes.consumo_cad)).toBe(2);
      expect(Number(bk.antes.loss_percent_cad)).toBe(5);
      expect(Number(bk.antes.custo_cad)).toBe(10);
      const nb = await um<{ n: string }>(c, `select count(*) n from ${BKP} where linha_id = $1`, [b.ct]);
      expect(Number(nb.n)).toBe(0); // cortado: nada de backup
    });
  });

  it("idempotencia: rodar a migration 2x -> a 2a nao muda nada (estado das linhas nem o backup)", async () => {
    await withTx(async (c) => {
      const lin = await linha(c);
      const seeds = [
        await semeia(c, lin, { nome: "I-R1", plan: 0.8, bom: 1.14, cad: 1.14 }),
        await semeia(c, lin, { nome: "I-R2", plan: 3, bom: 2.05, cad: 3 }),
        await semeia(c, lin, { nome: "I-R2c", plan: 3, bom: 2.05, cad: 3, corte: true }),
        await semeia(c, lin, { nome: "I-R3", plan: 1.1, bom: 0, cad: 0 }),
        await semeia(c, lin, { nome: "I-R4", plan: 1.5, bom: 0, cad: 2 }),
      ];
      await aplica(c);
      const depois1 = await Promise.all(seeds.map((s) => estado(c, s)));
      const bkp1 = await um<{ n: string }>(c, `select count(*) n from ${BKP}`);
      const tot1 = await um<{ pm: string; ct: string }>(
        c,
        `select (select coalesce(sum(consumo),0) from plan_tecido_materiais) pm, (select coalesce(sum(consumo_cad),0) from cad_tecidos) ct`,
      );
      await aplica(c);
      const depois2 = await Promise.all(seeds.map((s) => estado(c, s)));
      const bkp2 = await um<{ n: string }>(c, `select count(*) n from ${BKP}`);
      const tot2 = await um<{ pm: string; ct: string }>(
        c,
        `select (select coalesce(sum(consumo),0) from plan_tecido_materiais) pm, (select coalesce(sum(consumo_cad),0) from cad_tecidos) ct`,
      );
      expect(depois2).toEqual(depois1);
      expect(Number(bkp2.n)).toBe(Number(bkp1.n));
      expect(tot2).toEqual(tot1); // nem as linhas reais da copia mudam na 2a rodada
      expect(Number(bkp1.n)).toBeGreaterThan(0);
    });
  });

  it("isolamento de loja: slot de OUTRA loja (mesmo modelo/numeros) nao e tocado", async () => {
    await withTx(async (c) => {
      const outra = (await um<{ id: string }>(c, `select id from tenants where id <> $1 order by id limit 1`, [T])).id;
      const lin = await linha(c);
      // Plan 0,80 / BOM = CAD = 1,14 seria R1 - mas o slot (e o Plan) e de outra loja; modelo e CAD sao da Loja Teste.
      const s = await semeia(c, lin, { nome: "ISO-R1", plan: 0.8, bom: 1.14, cad: 1.14, slotTenant: outra });
      // idem R2: nem o Plan recebe o BOM nem o CAD zera
      const s2 = await semeia(c, lin, { nome: "ISO-R2", plan: 3, bom: 2.05, cad: 3, slotTenant: outra });
      await aplica(c);
      expect(await estado(c, s)).toEqual({ plan: 0.8, bom: 1.14, cad: 1.14, loss: 5, custo: 10 });
      expect(await estado(c, s2)).toEqual({ plan: 3, bom: 2.05, cad: 3, loss: 5, custo: 10 });
    });
  });

  it("volta (_down): restaura Plan e CAD do backup; o que foi mexido depois da limpeza fica", async () => {
    await withTx(async (c) => {
      const lin = await linha(c);
      const r1 = await semeia(c, lin, { nome: "D-R1", plan: 0.8, bom: 1.14, cad: 1.14 });
      const r2 = await semeia(c, lin, { nome: "D-R2", plan: 3, bom: 2.05, cad: 3 });
      const r4 = await semeia(c, lin, { nome: "D-R4", plan: 1.5, bom: 0, cad: 2 });
      await aplica(c);
      expect(await estado(c, r2)).toEqual({ plan: 2.05, bom: 2.05, cad: 0, loss: 0, custo: 0 });
      // alguem preenche o CAD do R4 depois da limpeza: a volta NAO sobrescreve
      await c.query(`update cad_tecidos set consumo_cad = 9 where id = $1`, [r4.ct]);
      await aplicarArquivo(c, DOWN);
      expect(await estado(c, r1)).toEqual({ plan: 0.8, bom: 1.14, cad: 1.14, loss: 5, custo: 10 });
      expect(await estado(c, r2)).toEqual({ plan: 3, bom: 2.05, cad: 3, loss: 5, custo: 10 });
      expect(await estado(c, r4)).toEqual({ plan: 1.5, bom: 0, cad: 9, loss: 0, custo: 0 });
      // idempotente
      await aplicarArquivo(c, DOWN);
      expect(await estado(c, r1)).toEqual({ plan: 0.8, bom: 1.14, cad: 1.14, loss: 5, custo: 10 });
    });
  });

  it("isolamento de loja: CAD de OUTRA loja para o mesmo modelo nao e tocado (clausula c.tenant_id)", async () => {
    await withTx(async (c) => {
      const outra = (await um<{ id: string }>(c, `select id from tenants where id <> $1 order by id limit 1`, [T])).id;
      const lin = await linha(c);
      const r1 = await semeia(c, lin, { nome: "ISOC-R1", plan: 0.8, bom: 1.14, cad: 1.14, cadTenant: outra });
      const r2 = await semeia(c, lin, { nome: "ISOC-R2", plan: 3, bom: 2.05, cad: 3, cadTenant: outra });
      const r4 = await semeia(c, lin, { nome: "ISOC-R4", plan: 1.5, bom: 0, cad: 2, cadTenant: outra });
      await aplica(c);
      expect(await estado(c, r1)).toEqual({ plan: 0.8, bom: 1.14, cad: 1.14, loss: 5, custo: 10 });
      expect(await estado(c, r2)).toEqual({ plan: 3, bom: 2.05, cad: 3, loss: 5, custo: 10 });
      expect(await estado(c, r4)).toEqual({ plan: 1.5, bom: 0, cad: 2, loss: 5, custo: 10 });
    });
  });

  it("BOM AUSENTE (sem linha em modelo_tecidos) != BOM=0: bucket sem_bom so relatado, nunca zera o CAD nem mexe no Plan", async () => {
    await withTx(async (c) => {
      const avisos: string[] = [];
      c.on("notice", (n) => avisos.push(n.message));
      const lin = await linha(c);
      const a = await semeia(c, lin, { nome: "SB-cad", plan: 1.5, bom: 0, cad: 2, semBom: true }); // CAD>0, sem BOM (cairia no R4 antigo)
      const b = await semeia(c, lin, { nome: "SB-plan", plan: 1.1, bom: 0, cad: 0, perda: 0, custo: 0, semBom: true }); // Plan>0, nada mais (cairia no R3 antigo)
      await aplica(c);
      expect(await estado(c, a)).toMatchObject({ plan: 1.5, cad: 2, loss: 5, custo: 10 });
      expect(await estado(c, b)).toMatchObject({ plan: 1.1, cad: 0 });
      const n = await um<{ n: string }>(c, `select count(*) n from ${BKP} where linha_id in ($1, $2, $3, $4)`, [a.pm, a.ct, b.pm, b.ct]);
      expect(Number(n.n)).toBe(0);
      const rel = avisos.find((m) => m.includes("consumo_limpeza: encontrados")) ?? "";
      expect(rel).toMatch(/SEM_BOM=(\d+)/);
      expect(Number(/SEM_BOM=(\d+)/.exec(rel)![1])).toBeGreaterThanOrEqual(2);
    });
  });

  it("duplicata (2 linhas de BOM para o mesmo modelo+tipo+numero) ABORTA sem mudar nada", async () => {
    await withTx(async (c) => {
      const lin = await linha(c);
      const s = await semeia(c, lin, { nome: "DUP", plan: 0.8, bom: 1.14, cad: 1.14 });
      await c.query("DROP INDEX IF EXISTS public.modelo_tecidos_modelo_tipo_numero_uq"); // E1 T6: com a 180000 viva (E1_TRAVA_TXN=1) a duplicata é IMPOSSÍVEL por desenho; o caso simula o legado SEM o índice (no-op sem ele)
      await c.query(`insert into modelo_tecidos (modelo_id, tipo, numero, consumo) values ($1, 'tecido', 1, 7)`, [s.modelo]);
      const msg = await aplicaRecusa(c, null, true);
      expect(msg).toMatch(/consumo_limpeza_duplicata/);
      expect(Number((await estado(c, s)).plan)).toBe(0.8);
    });
  });

  it("guarda: sem GUC nenhuma ABORTA (e informa a contagem); GUC divergente aborta; formato invalido aborta; GUC correta passa", async () => {
    await withTx(async (c) => {
      const lin = await linha(c);
      const s = await semeia(c, lin, { nome: "G-R2", plan: 3, bom: 2.05, cad: 3 });
      // 1) nenhuma GUC: aborta, nada muda
      const m1 = await aplicaRecusa(c, null);
      expect(m1).toMatch(/consumo_limpeza_guarda_obrigatoria/);
      const enc = /encontrados? (\d+),(\d+),(\d+),(\d+)/.exec(m1);
      expect(enc, m1).not.toBeNull();
      expect(await estado(c, s)).toEqual({ plan: 3, bom: 2.05, cad: 3, loss: 5, custo: 10 });
      // 2) divergente
      const m2 = await aplicaRecusa(c, "0,0,0,0");
      expect(m2).toMatch(/consumo_limpeza_contagem_divergente/);
      expect(await estado(c, s)).toEqual({ plan: 3, bom: 2.05, cad: 3, loss: 5, custo: 10 });
      // 3) formato invalido
      const m3 = await aplicaRecusa(c, "R1=1;R2=2");
      expect(m3).toMatch(/consumo_limpeza_esperado_invalido/);
      expect(await estado(c, s)).toEqual({ plan: 3, bom: 2.05, cad: 3, loss: 5, custo: 10 });
      // 4) correta (a contagem que a propria migration informou): passa e grava
      const m4 = await aplicaRecusa(c, `${enc![1]},${enc![2]},${enc![3]},${enc![4]}`);
      expect(m4).toBe("");
      expect(await estado(c, s)).toEqual({ plan: 2.05, bom: 2.05, cad: 0, loss: 0, custo: 0 });
    });
  });

  it("volta (_down): CAD que virou ENVIADO AO CORTE depois da limpeza NAO e tocado (fica zerado) e entra em 'mantidos'", async () => {
    await withTx(async (c) => {
      const avisos: string[] = [];
      const lin = await linha(c);
      const r2 = await semeia(c, lin, { nome: "DC-R2", plan: 3, bom: 2.05, cad: 3 });
      await aplica(c);
      await c.query(`update cad set enviado_corte = true where id = $1`, [r2.cad]);
      c.on("notice", (n) => avisos.push(n.message));
      await aplicarArquivo(c, DOWN);
      expect(await estado(c, r2)).toEqual({ plan: 3, bom: 2.05, cad: 0, loss: 0, custo: 0 }); // Plan volta; CAD cortado fica
      const rel = avisos.find((m) => m.includes("consumo_limpeza_down")) ?? "";
      expect(rel).toMatch(/cad restaurados=\d+ \(.*?mantidos=(\d+)\)/);
      expect(Number(/cad restaurados=\d+ \(.*?mantidos=(\d+)\)/.exec(rel)![1])).toBe(1);
    });
  });
});
