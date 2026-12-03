/**
 * Consumo CAD zerado - Task 3: back-sync CAD->BOM->Plan CONDICIONAL ao preenchido + gravar_bom/salvar_modelo_bom PRESERVAM.
 * Migration `20261220120000_backsync_condicional_e_preserva_bom` aplicada DENTRO da txn (aplicarArquivo, so na copia local; NUNCA \i).
 *
 * O risco central: hoje `_salvar_cad_completo_core` faz UPDATE modelo_tecidos SET consumo=consumo_cad INCONDICIONAL. Com o CAD
 * nascendo 0 (Task 2), salvar um CAD vazio ZERARIA o BOM e, pelo reflexo BOM->Plan, o Plan. Tecido em cascata. A migration:
 *   1) `_salvar_cad_completo_core`: o UPDATE back-sync roda SO para `ct.consumo_cad > 0` + reflexo desce ao Plan (plan_tecido_materiais).
 *   2) `_plan_tecido_gravar_bom_core` e `_salvar_modelo_bom_core`: payload SEM consumo (>0) PRESERVA o consumo/loss anteriores por tipo|numero.
 *
 * Os 4 casos do plano (a=risco central, b=reflexo desce, c=gravar_bom preserva, d=Plan nao cascateia 0).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semJwt, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261220120000_backsync_condicional_e_preserva_bom.sql";
const DOWN = "supabase/rollback/20261220120000_backsync_condicional_e_preserva_bom_down.sql";

const SIG_CAD = "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)";
const SIG_GRAVAR = "public._plan_tecido_gravar_bom_core(uuid,jsonb)";
const SIG_BOM = "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)";

const MD5 = {
  cad: { antes: "151880aa3872ea549cbadc4f870c42ff", depois: "" },
  gravar: { antes: "e13300caf9241a4ad9e0f36e5e26528b", depois: "" },
  bom: { antes: "e1851aa77e3f61dcb7d2e06868ae1b87", depois: "" },
};

const md5Vivo = async (c: Client, sig: string) =>
  (await um<{ m: string }>(c, `select md5(pg_get_functiondef($1::regprocedure)) as m`, [sig])).m;

type Fx = { modelo: string; art1: string; v1: string; cad: string; slot: string };

/**
 * Modelo interno da Loja Teste com:
 *  - BOM: 1 tecido#1 (consumo bomConsumo, loss 5), 1 variante v1, grade total 10;
 *  - CAD ja materializado: 1 cad_tecidos#1 com consumo_cad = cadConsumo, loss_percent_cad = cadLoss;
 *  - 1 plan_tecido_slots ligado ao modelo + 1 plan_tecido_materiais (tipo tecido, numero 1, consumo planConsumo).
 */
async function semeia(
  c: Client,
  nome: string,
  o: { bomConsumo: number; cadConsumo: number; cadLoss?: number; planConsumo: number },
): Promise<Fx> {
  const base = await semJwt(c, async () => {
    const id = async (sql: string, p: any[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art1 = await id(`insert into artigos (tenant_id, nome, unidade_medida) values ($1, $2, 'metro') returning id`, [T, `ITEST-BSC ${nome} tecido`]);
    const v1 = await id(`insert into variantes_tecido (tenant_id, artigo_id, nome_variante) values ($1, $2, 'BSC-A') returning id`, [T, art1]);
    const colecao = await id(`insert into colecoes (tenant_id, nome, status) values ($1, $2, 'rascunho') returning id`, [T, `C-BSC ${nome}`]);
    const modelo = await id(
      `insert into modelos (tenant_id, colecao_id, nome, origem, status_desenvolvimento, ordem_criacao_enviada) values ($1, $2, $3, 'interno', 'aprovado', true) returning id`,
      [T, colecao, `ITEST-BSC ${nome}`]);
    const mt1 = await id(
      `insert into modelo_tecidos (modelo_id, artigo_id, tipo, numero, consumo, loss_percent, custo_previsto) values ($1, $2, 'tecido', 1, $3, 5, 0) returning id`,
      [modelo, art1, o.bomConsumo]);
    await c.query(`insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) values ($1, $2, 1, 1)`, [mt1, v1]);
    await c.query(`insert into modelo_grades (modelo_id, variante_numero, grades, grade_total) values ($1, 1, '{"M": 10}'::jsonb, 10)`, [modelo]);

    // CAD ja materializado (nao chama o Enviar; monta direto para controlar consumo_cad)
    const cad = await id(`insert into public.cad (tenant_id, modelo_id, status_corte) values ($1, $2, 'pendente') returning id`, [T, modelo]);
    const ct = await id(
      `insert into public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
       values ($1, $2, 1, 'tecido', $3, $4, 0, 0) returning id`, [cad, art1, o.cadConsumo, o.cadLoss ?? 0]);
    await c.query(
      `insert into public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
       values ($1, $2, 1, 1, 0, 0, 0)`, [ct, v1]);
    await c.query(`insert into public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) values ($1, 1, '{"M":10}'::jsonb, '{"M":10}'::jsonb, 10, 10)`, [cad]);
    return { art1, v1, colecao, modelo, cad };
  });

  // slot do Plan. Tecido ligado ao modelo + material tecido#1: monta a arvore completa pela RPC (toda a cadeia
  // plan_tecido -> subcolecao -> linha -> slot -> materiais; slot.modelo_id so passa se o modelo e interno da loja/colecao).
  await comoUsuario(c);
  const arvore = {
    subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0,
      slots: [{ modelo_id: base.modelo, slot_index: 0, custos_adicionais: [],
        materiais: [{ artigo_id: base.art1, tipo: "tecido", numero: 1, consumo: o.planConsumo, loss_percent: 0, ordem: 0,
          variantes: [{ variante_tecido_id: base.v1, ordem: 1, multiplicador: 1, grades: { M: 10 }, grade_total: 10 }] }] }] }] }],
  };
  await um(c, `select public.salvar_plan_tecido($1, $2::jsonb)`, [base.colecao, JSON.stringify(arvore)]);
  const slot = (await um<{ id: string }>(c, `select id from public.plan_tecido_slots where modelo_id = $1`, [base.modelo])).id;
  return { modelo: base.modelo, art1: base.art1, v1: base.v1, cad: base.cad, slot };
}

/** Chama o CAD core com o estado atual de cad_tecidos como payload (consumo_cad do seed), via comoUsuario. */
async function salvarCadComoEsta(c: Client, fx: Fx) {
  await comoUsuario(c);
  const ct = await um<{ consumo: number; loss: number }>(
    c, `select consumo_cad::float8 as consumo, loss_percent_cad::float8 as loss from public.cad_tecidos where cad_id = $1 and numero = 1`, [fx.cad]);
  const tecidos = JSON.stringify([
    { artigo_id: fx.art1, numero: 1, tipo: "tecido", consumo_cad: ct.consumo, loss_percent_cad: ct.loss, custo_cad: 0, tamanho_folha: 0,
      variantes: [{ variante_tecido_id: fx.v1, ordem: 1, multiplicador: 1, quantidade_folhas: 0, metragem_planejada: 0, metragem_enviada: 0 }] },
  ]);
  const grades = JSON.stringify([{ variante_numero: 1, grades: { M: 10 }, grade_total: 10 }]);
  await um(c, `select public._salvar_cad_completo_core($1, $2::jsonb, $3::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, null, null)`,
    [fx.modelo, tecidos, grades]);
}

const bomConsumo = async (c: Client, modelo: string) =>
  (await um<{ consumo: number; loss: number }>(c, `select consumo::float8 as consumo, loss_percent::float8 as loss from public.modelo_tecidos where modelo_id = $1 and tipo = 'tecido' and numero = 1`, [modelo]));

const planConsumo = async (c: Client, slot: string) =>
  (await um<{ consumo: number }>(c, `select consumo::float8 as consumo from public.plan_tecido_materiais where slot_id = $1 and tipo = 'tecido' and numero = 1`, [slot])).consumo;

describe.skipIf(!RODA)("Consumo CAD zerado — Task 3: back-sync CAD->BOM->Plan condicional + gravar_bom preserva", () => {
  // (a) RISCO CENTRAL
  it("(a) BOM 2,0; CAD consumo_cad 0 -> salvar CAD NAO zera o BOM (continua 2,0)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "a", { bomConsumo: 2.0, cadConsumo: 0, planConsumo: 2.0 });
      await salvarCadComoEsta(c, fx);
      expect((await bomConsumo(c, fx.modelo)).consumo).toBe(2.0);
      // o Plan tambem nao foi zerado
      expect(await planConsumo(c, fx.slot)).toBe(2.0);
    });
  });

  // (b) reflexo desce CAD->BOM->Plan (condicional ao >0)
  it("(b) BOM 2,0; CAD 2,05 -> salvar -> BOM vira 2,05 E plan_tecido_materiais.consumo vira 2,05", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "b", { bomConsumo: 2.0, cadConsumo: 2.05, cadLoss: 7, planConsumo: 2.0 });
      await salvarCadComoEsta(c, fx);
      const bom = await bomConsumo(c, fx.modelo);
      expect(bom.consumo).toBe(2.05);
      expect(bom.loss).toBe(7); // loss do CAD > 0 REFLETE (reflete quando preenchido)
      expect(await planConsumo(c, fx.slot)).toBe(2.05);
    });
  });

  // (b2) REGRESSAO %loss: consumo preenchido no CAD, mas loss_cad 0 -> o loss do BOM e PRESERVADO (nao zera)
  it("(b2) BOM consumo 2,0 + loss 5; CAD consumo_cad 2,05 + loss_cad 0 -> BOM consumo 2,05 E loss MANTEM 5", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "b2", { bomConsumo: 2.0, cadConsumo: 2.05, cadLoss: 0, planConsumo: 2.0 });
      await salvarCadComoEsta(c, fx);
      const bom = await bomConsumo(c, fx.modelo);
      expect(bom.consumo).toBe(2.05); // consumo reflete (consumo_cad > 0)
      expect(bom.loss).toBe(5); // loss_cad 0 NAO zera o loss 5 do BOM (decisao do dono: loss so reflete quando loss_cad > 0)
      expect(await planConsumo(c, fx.slot)).toBe(2.05);
    });
  });

  // (c) gravar_bom (via aplicar ao modelo) com payload SEM consumo -> BOM preserva 2,0
  it("(c) BOM 2,0; aplicar ao modelo com payload SEM consumo -> BOM mantem 2,0", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "c", { bomConsumo: 2.0, cadConsumo: 0, planConsumo: 2.0 });
      // payload do material SEM a chave consumo (simula Plan. Tecido que nao traz consumo)
      const materiais = JSON.stringify([
        { artigo_id: fx.art1, tipo: "tecido", numero: 1, loss_percent: 5, ordem: 0,
          variantes: [{ variante_tecido_id: fx.v1, ordem: 1, multiplicador: 1, grades: { M: 10 }, grade_total: 10 }] },
      ]);
      await um(c, `select public._plan_tecido_gravar_bom_core($1, $2::jsonb)`, [fx.modelo, materiais]);
      expect((await bomConsumo(c, fx.modelo)).consumo).toBe(2.0);
    });
  });

  it("(c2) gravar_bom com consumo EXPLICITO manda (sobrescreve, inclusive 0 explicito)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "c2", { bomConsumo: 2.0, cadConsumo: 0, planConsumo: 2.0 });
      // consumo explicito 3,3 manda
      const comConsumo = JSON.stringify([
        { artigo_id: fx.art1, tipo: "tecido", numero: 1, consumo: 3.3, loss_percent: 5, ordem: 0,
          variantes: [{ variante_tecido_id: fx.v1, ordem: 1, multiplicador: 1, grades: { M: 10 }, grade_total: 10 }] },
      ]);
      await um(c, `select public._plan_tecido_gravar_bom_core($1, $2::jsonb)`, [fx.modelo, comConsumo]);
      expect((await bomConsumo(c, fx.modelo)).consumo).toBe(3.3);
      // consumo 0 EXPLICITO manda 0 (decisao do dono: "payload com consumo explicito manda; payload SEM consumo preserva").
      // A preservacao (caso c) e so para a chave AUSENTE/nula - o Plan. Tecido que nao traz consumo. Explicito e intencional.
      const comZero = JSON.stringify([
        { artigo_id: fx.art1, tipo: "tecido", numero: 1, consumo: 0, loss_percent: 5, ordem: 0,
          variantes: [{ variante_tecido_id: fx.v1, ordem: 1, multiplicador: 1, grades: { M: 10 }, grade_total: 10 }] },
      ]);
      await um(c, `select public._plan_tecido_gravar_bom_core($1, $2::jsonb)`, [fx.modelo, comZero]);
      expect((await bomConsumo(c, fx.modelo)).consumo).toBe(0);
    });
  });

  it("(c3) salvar_modelo_bom_core com payload SEM consumo preserva o anterior; com consumo manda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "c3", { bomConsumo: 2.0, cadConsumo: 0, planConsumo: 2.0 });
      // payload sem consumo preserva 2,0
      const semConsumo = JSON.stringify([{ artigo_id: fx.art1, numero: 1, tipo: "tecido", loss_percent: 5, variantes: [fx.v1] }]);
      await um(c, `select public._salvar_modelo_bom_core($1, $2::jsonb, '[]'::jsonb, '[]'::jsonb, null)`, [fx.modelo, semConsumo]);
      expect((await bomConsumo(c, fx.modelo)).consumo).toBe(2.0);
      // payload com consumo 4,4 manda
      const comConsumo = JSON.stringify([{ artigo_id: fx.art1, numero: 1, tipo: "tecido", consumo: 4.4, loss_percent: 5, variantes: [fx.v1] }]);
      await um(c, `select public._salvar_modelo_bom_core($1, $2::jsonb, '[]'::jsonb, '[]'::jsonb, null)`, [fx.modelo, comConsumo]);
      expect((await bomConsumo(c, fx.modelo)).consumo).toBe(4.4);
    });
  });

  // (d) CAD 0 salvo -> Plan. Tecido inalterado (nao cascateia 0)
  it("(d) CAD 0 salvo -> Plan. Tecido inalterado (reflexo nao cascateia 0 para o Plan)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "d", { bomConsumo: 2.0, cadConsumo: 0, planConsumo: 2.0 });
      await salvarCadComoEsta(c, fx);
      expect(await planConsumo(c, fx.slot)).toBe(2.0);
    });
  });

  it("md5: ida = DEPOIS (3 funcoes); reaplicar idempotente; volta = ANTES", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplicarArquivo(c, MIG);
      const depCad = await md5Vivo(c, SIG_CAD);
      const depGravar = await md5Vivo(c, SIG_GRAVAR);
      const depBom = await md5Vivo(c, SIG_BOM);
      expect(depCad).not.toBe(MD5.cad.antes);
      expect(depGravar).not.toBe(MD5.gravar.antes);
      expect(depBom).not.toBe(MD5.bom.antes);

      await aplicarArquivo(c, MIG); // idempotente
      expect(await md5Vivo(c, SIG_CAD)).toBe(depCad);
      expect(await md5Vivo(c, SIG_GRAVAR)).toBe(depGravar);
      expect(await md5Vivo(c, SIG_BOM)).toBe(depBom);

      await aplicarArquivo(c, DOWN);
      expect(await md5Vivo(c, SIG_CAD)).toBe(MD5.cad.antes);
      expect(await md5Vivo(c, SIG_GRAVAR)).toBe(MD5.gravar.antes);
      expect(await md5Vivo(c, SIG_BOM)).toBe(MD5.bom.antes);
    });
  });
});
