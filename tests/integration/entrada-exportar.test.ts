// Frente "OC Tecido › campo Entrada" — T2 (BANCO): Exportar dados › Tecido com as 5 colunas da Entrada da OC (`oc_entrada`, `oc_entrada_colecao`, `oc_entrada_subcolecao`,
// `oc_entrada_mes`, `oc_entrada_ano`) nas LINHAS DE PEDIDO. Migration `20261231260000_exportar_tecido_entrada` (redefine `_exportar_tecidos_core` por cima da 112000 do 61º deploy; SÓ catálogo;
// `_down` NEUTRO em supabase/rollback/). Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md (§3.7; resposta B do dono: só as 5 colunas, SEM filtro por Entrada no Exportar).
// Plano: docs/superpowers/plans/2026-12-16-oc-tecido-campo-entrada.md (T2). Cada caso em transação revertida (withTx) e SÓ na cópia local: a 250000 e a 260000 são aplicadas DENTRO da txn
// (entrada-helpers: mig-txn, nunca \i) — NADA é aplicado na cópia compartilhada. Fixtures = INSERT dentro da txn como postgres (tudo volta no ROLLBACK).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  aplicaEntrada,
  entradaViva,
  entradaExpViva,
  voltaEntradaExportSePreciso,
  voltaEntradaSePreciso,
  voltaAuditoriaSeGancho,
  ENTRADA_EXP_MIG,
  ENTRADA_EXP_DOWN,
  ENTRADA_DOWN,
  ENTRADA_DOWN_DROP,
  ENTRADA_MD5,
  ENTRADA_SIG_EXP,
  ENTRADA_SIG_CORE,
} from "./entrada-helpers";
import { TECAJ_DOWN, TECAJ_MD5_DEPOIS, TECMES_MD5_DEPOIS_PEDIDO, TECMES_MD5_WRAPPER_PREFIXO, aplicaTecaj, tecmesViva, voltaTecmesSePreciso } from "./tecmes-helpers";
import { chaveExportarCampoInvalido, ehExportarCampoInvalido } from "../../src/lib/erro-mensagem";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const FRENCH = "28926b15-0868-493e-8a51-cda36106d8ea"; // meses "01".."12" (o rótulo da loja é o NÚMERO)
const SEM_MESES = "0ae51f24-381b-428a-b7a0-2a3f285371ff"; // "Controle de Estoque": 0 linhas em `meses` (cai nos 12 nomes em português)
const ACL_CORE = "{postgres=X/postgres,service_role=X/postgres}";
const SEM_NUM = "(sem nº)";
const AJUSTE = "Ajuste de rolo";
const ENTRADA5 = ["oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano"];
const NOME_COL = "ZZ Entrada Resort";

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

// ---------------------------------------------------------------- chamadas
/** O `_core` direto (como o servidor o chama): qualquer loja, sem JWT. Devolve o jsonb como TEXTO canônico (comparação byte a byte). */
async function coreTxt(c: Client, tenant: string, campos: string[], niveis: string[]): Promise<string> {
  return (await um<{ j: string }>(c, "select public._exportar_tecidos_core($1::uuid, null, $2::text[], $3::text[], null)::text as j", [tenant, campos, niveis])).j;
}
async function core(c: Client, tenant: string, campos: string[], niveis: string[]): Promise<Ret> {
  return JSON.parse(await coreTxt(c, tenant, campos, niveis)) as Ret;
}
/** Pelo wrapper (o que o front chama), como a pessoa da Loja Teste. */
async function exporta(c: Client, campos: string[], niveis: string[]): Promise<Ret> {
  await comoUsuario(c, USER_TESTE);
  return (await um<{ j: Ret }>(c, "select public.exportar_tecidos(null, $1::text[], $2::text[], null) as j", [campos, niveis])).j;
}
/** Roda `sql` num SAVEPOINT; erro volta ao savepoint e vira "<code> <message>". */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("SAVEPOINT entexp_t");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT entexp_t");
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    await c.query("ROLLBACK TO SAVEPOINT entexp_t");
    await c.query("RELEASE SAVEPOINT entexp_t");
    return `${er.code} ${er.message}`;
  }
}
/** aplicarArquivo que devolve "PASSOU" ou "<code> <message>" e zera as travas que o arquivo deixa na txn. */
async function aplica(c: Client, rel: string): Promise<string> {
  try {
    await aplicarArquivo(c, rel);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
}
async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}
/** A 250000 E a 260000 vivas NESTA txn (aplica dentro da txn o que a cópia ainda não tem). */
async function viva(c: Client): Promise<void> {
  await aplicaEntrada(c, "260000");
  expect(await entradaViva(c), "250000 viva").toBe(true);
  expect(await entradaExpViva(c), "260000 viva").toBe(true);
  expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.depois);
}

// ---------------------------------------------------------------- fixtures (dentro da txn)
async function artigo(c: Client, tenant: string, nome: string): Promise<string> {
  return (await um<{ id: string }>(c, `insert into artigos (tenant_id, nome, unidade_medida) values ($1,$2,'metro') returning id`, [tenant, nome])).id;
}
async function variante(c: Client, tenant: string, art: string, codigo: string): Promise<string> {
  return (await um<{ id: string }>(c, `insert into variantes_tecido (tenant_id, artigo_id, nome_variante, codigo_variante) values ($1,$2,$3,$3) returning id`, [tenant, art, codigo])).id;
}
type Ent = Partial<{ entrada: string; colId: string; col: string; sub: string; mes: number; ano: string }>;
async function oc(c: Client, tenant: string, status: "recebido" | "encomendado", numero: string | null, dp: string | null, de: string | null, e: Ent = {}): Promise<string> {
  return (await um<{ id: string }>(c,
    `insert into ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega, entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [tenant, status, numero, dp, de, e.entrada ?? null, e.colId ?? null, e.col ?? null, e.sub ?? null, e.mes ?? null, e.ano ?? null])).id;
}
async function item(c: Client, ocId: string, art: string, vid: string, pedida: number, recebida: number | null = null): Promise<string> {
  return (await um<{ id: string }>(c,
    `insert into ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado) values ($1,$2,$3,$4,$5,false) returning id`,
    [ocId, art, vid, pedida, recebida])).id;
}

/** Valores esperados por OC (o que o Exportar mostra: texto aparado; coleção = o nome do OTB; mês = o nome que a loja usa). */
const E_OC1 = { oc_entrada: "Entrada de Novembro, Resort 27, R1", oc_entrada_colecao: NOME_COL, oc_entrada_subcolecao: "R1", oc_entrada_mes: "Novembro", oc_entrada_ano: "2026" };
const E_OC2 = { oc_entrada: "texto livre aparado", oc_entrada_colecao: "Verão Livre", oc_entrada_subcolecao: "S2", oc_entrada_mes: "Março", oc_entrada_ano: "2027" };
const E_OC3 = { oc_entrada: "so o texto", oc_entrada_colecao: null, oc_entrada_subcolecao: null, oc_entrada_mes: null, oc_entrada_ano: null };
const E_NULA = { oc_entrada: null, oc_entrada_colecao: null, oc_entrada_subcolecao: null, oc_entrada_mes: null, oc_entrada_ano: null };

/**
 * Cenário (uma loja): artigo `ITEST-ENT-A` com a variante `ENT-V` e 4 OCs —
 *   OC1 "ENT-001" recebida (pedido 15/01/2026, entrega 10/02/2026) 100/100, Entrada com a coleção do OTB (id + texto), mês 11, ano 2026;
 *   OC2 "ENT-002" encomendada (pedido 05/03/2026) 50, Entrada de TEXTO LIVRE (sem id; com espaços nas pontas) mês 3;
 *   OC3 sem número, recebida (entrega 01/04/2026, sem data de pedido) 20/20, só `entrada` preenchida;
 *   OC4 "ENT-004" encomendada (pedido 20/03/2026) 10, SEM nenhuma Entrada.
 * Com `rolo`: artigo `ITEST-ENT-D`/`ENT-VD` com a OC "ENT-006" recebida 100/100 (Entrada = a da OC1) e um rolo DERIVADO inconsistente (baixa de 30, item do rolo de 35):
 * o Exportar mostra a linha "Ajuste de rolo". `mesOc1` troca o mês da OC1 (11) — usado nas lojas com outro rótulo de mês.
 */
async function semeia(c: Client, tenant: string, o: { rolo?: boolean } = {}) {
  const colId = (await um<{ id: string }>(c, `insert into colecoes (tenant_id, nome) values ($1,$2) returning id`, [tenant, NOME_COL])).id;
  const A = await artigo(c, tenant, "ITEST-ENT-A");
  const V = await variante(c, tenant, A, "ENT-V");
  const oc1 = await oc(c, tenant, "recebido", "ENT-001", "2026-01-15", "2026-02-10", { entrada: E_OC1.oc_entrada, colId, col: NOME_COL, sub: "R1", mes: 11, ano: "2026" });
  const oc2 = await oc(c, tenant, "encomendado", "ENT-002", "2026-03-05", null, { entrada: "  texto livre aparado  ", col: "  Verão Livre ", sub: " S2 ", mes: 3, ano: " 2027 " });
  const oc3 = await oc(c, tenant, "recebido", null, null, "2026-04-01", { entrada: "so o texto" });
  const oc4 = await oc(c, tenant, "encomendado", "ENT-004", "2026-03-20", null);
  await item(c, oc1, A, V, 100, 100);
  await item(c, oc2, A, V, 50);
  await item(c, oc3, A, V, 20, 20);
  await item(c, oc4, A, V, 10);
  let D: string | null = null;
  let VD: string | null = null;
  if (o.rolo) {
    await comoUsuario(c, USER_TESTE);
    D = await artigo(c, tenant, "ITEST-ENT-D");
    VD = await variante(c, tenant, D, "ENT-VD");
    const ocF = await oc(c, tenant, "recebido", "ENT-006", "2026-07-01", "2026-07-20", { entrada: E_OC1.oc_entrada, colId, col: NOME_COL, sub: "R1", mes: 11, ano: "2026" });
    const itemF = await item(c, ocF, D, VD, 100, 100);
    const rolo2 = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-ENT-R2', $1::uuid, $2::jsonb, $3::uuid) as id`,
      [D, JSON.stringify([{ variante_tecido_id: VD, metragem: 30 }]), itemF])).id;
    await c.query(`update ocs_tecido_itens set quantidade_pedida = 35, quantidade_recebida = 35 where oc_tecido_id = $1`, [rolo2]);
  }
  return { colId, A, V, D, VD, oc1, oc2, oc3, oc4 };
}

// ---------------------------------------------------------------- leitura das linhas
type MesB = { linha: Linha; pedidos: Linha[] };
type VarB = { linha: Linha; meses: MesB[]; pedidos: Linha[] }; // `pedidos` = os do modo SEM mês (direto sob a variante)
type Bloco = { pai: Linha; variantes: VarB[] };
/** Agrupa o nível 2 em artigo → variante → (mês → pedidos | pedidos); falha alto se a meta (`_linha`) faltar. */
function agrupa(n2: Linha[]): Map<string, Bloco> {
  const m = new Map<string, Bloco>();
  let cur: Bloco | null = null;
  let curVar: VarB | null = null;
  n2.forEach((l, i) => {
    if (l._linha === "artigo") {
      cur = { pai: l, variantes: [] };
      curVar = null;
      m.set(String(l.nome), cur);
    } else if (l._linha === "variante") {
      if (!cur) throw new Error(`linha ${i}: variante antes de qualquer artigo`);
      curVar = { linha: l, meses: [], pedidos: [] };
      cur.variantes.push(curVar);
    } else if (l._linha === "mes") {
      if (!curVar) throw new Error(`linha ${i}: linha de mês fora de uma variante`);
      curVar.meses.push({ linha: l, pedidos: [] });
    } else if (l._linha === "pedido") {
      if (!curVar) throw new Error(`linha ${i}: linha de pedido fora de uma variante`);
      if (curVar.meses.length > 0) curVar.meses[curVar.meses.length - 1].pedidos.push(l);
      else curVar.pedidos.push(l);
    } else throw new Error(`linha ${i}: sem _linha válida (${String(l._linha)})`);
  });
  return m;
}
const porCodigo = (b: Bloco, cod: string) => {
  const v = b.variantes.find((x) => x.linha.codigo_variante === cod);
  expect(v, `variante ${cod}`).toBeTruthy();
  return v!;
};
const soEntrada = (l: Linha) => Object.fromEntries(ENTRADA5.map((k) => [k, l[k]]));
const semEntrada = (l: Linha) => Object.fromEntries(Object.entries(l).filter(([k]) => !ENTRADA5.includes(k)));
const soma = (ls: Linha[], k: "oc_recebido_m" | "oc_a_receber_m") => ls.reduce((s, l) => s + Number(l[k]), 0);

const BASE_PED = ["nome", "codigo_variante", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"];
const BASE_PED_MES = ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"];

describe.skipIf(!RODA)("Exportar › Tecido — as 5 colunas da Entrada nas linhas de pedido (20261231260000)", () => {
  it("sem nenhuma das 5 marcada: resultado = o de antes, jsonb igual, em 3 lojas reais da cópia (Loja Teste, Ave Rara e a de meses '01'..'12'), níveis 1 e 2, com e sem modo por mês/pedido", async () => {
    await withTx(async (c) => {
      await viva(c);
      // com Entrada GRAVADA nas 3 lojas (o "antes" ignora as colunas; o "depois" não pode vazar nada sem a coluna marcada)
      await semeia(c, T, { rolo: true });
      await semUsuario(c);
      await semeia(c, AVE_RARA);
      await semeia(c, FRENCH);
      const lojas = [T, AVE_RARA, FRENCH];
      const combos: [string[], string[]][] = [
        [["nome", "preco"], ["1"]],
        [["nome", "codigo_variante", "cor_base", "fornecedor"], ["1", "2"]],
        [["nome", "oc_pedido_m", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "cq_ok_m", "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega"], ["1", "2"]],
        [BASE_PED, ["2"]], // por pedido SEM mês
        [BASE_PED_MES, ["2"]], // por mês + pedido
        [["nome", "codigo_variante", "mes", "ano", "oc_recebido_m", "oc_a_receber_m"], ["2"]], // por mês, sem pedido
        [BASE_PED_MES, ["1", "2"]],
      ];
      // sanidade: marcadas, as 5 TÊM valor nas 3 lojas (senão a comparação abaixo seria vácua)
      for (const t of lojas) {
        const r = await core(c, t, [...BASE_PED, ...ENTRADA5], ["2"]);
        const peds = r.niveis["2"].filter((l) => l._linha === "pedido" && l.oc_entrada === E_OC1.oc_entrada);
        expect(peds.length, `loja ${t}: Entrada semeada aparece com a coluna marcada`).toBeGreaterThan(0);
      }
      const depois: string[] = [];
      for (const t of lojas) for (const [campos, niveis] of combos) depois.push(await coreTxt(c, t, campos, niveis));
      await voltaEntradaExportSePreciso(c); // o core de ANTES (dd8baaa5), com as colunas ainda existindo
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.antes);
      let i = 0;
      for (const t of lojas) for (const [campos, niveis] of combos) {
        const antes = await coreTxt(c, t, campos, niveis);
        expect(depois[i], `loja ${t} · ${campos.join(",")} · níveis ${niveis.join("+")}: byte a byte igual ao de antes`).toBe(antes);
        i += 1;
      }
    });
  });

  it("modo por pedido sem mês: a linha de cada OC traz as 5; '(sem nº)' também; 'Ajuste de rolo' null; artigo e variante null", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c, T, { rolo: true });
      const r = await exporta(c, [...BASE_PED, ...ENTRADA5], ["2"]);
      expect(r.colunas).toEqual([...BASE_PED, ...ENTRADA5]);
      const blocos = agrupa(r.niveis["2"]);
      const v = porCodigo(blocos.get("ITEST-ENT-A")!, "ENT-V");
      // ordem do modo sem mês: data_pedido (NULLS LAST), número, id
      expect(v.pedidos.map((l) => l.oc_numero_pedido)).toEqual(["ENT-001", "ENT-002", "ENT-004", SEM_NUM]);
      const porNum = (n: string) => v.pedidos.find((l) => l.oc_numero_pedido === n)!;
      expect(soEntrada(porNum("ENT-001"))).toEqual(E_OC1);
      expect(soEntrada(porNum("ENT-002")), "texto livre aparado; sem id = o texto da coleção; mês 3 = Março").toEqual(E_OC2);
      expect(soEntrada(porNum("ENT-004")), "OC sem Entrada = as 5 null").toEqual(E_NULA);
      expect(soEntrada(porNum(SEM_NUM)), "'(sem nº)' também traz a Entrada da OC").toEqual(E_OC3);
      // artigo e variante: as 5 saem null (a chave existe porque a coluna foi marcada)
      expect(soEntrada(blocos.get("ITEST-ENT-A")!.pai)).toEqual(E_NULA);
      expect(soEntrada(v.linha)).toEqual(E_NULA);
      // 'Ajuste de rolo' (a diferença do rolo derivado): as 5 null; a OC real da variante traz a Entrada
      const vd = porCodigo(blocos.get("ITEST-ENT-D")!, "ENT-VD");
      const aj = vd.pedidos.find((l) => l.oc_numero_pedido === AJUSTE);
      expect(aj, "o cenário do rolo derivado tem de gerar 'Ajuste de rolo'").toBeTruthy();
      expect(soEntrada(aj!)).toEqual(E_NULA);
      expect(soEntrada(vd.pedidos.find((l) => l.oc_numero_pedido === "ENT-006")!)).toEqual(E_OC1);
    });
  });

  it("modo por mês + pedido: as linhas de pedido dentro do mês trazem as 5; linhas de mês null", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c, T, { rolo: true });
      await aplicaTecaj(c); // no-op com a 260000 viva (não a desfaz)
      expect(await md5De(c, ENTRADA_SIG_EXP), "aplicaTecaj NÃO desfaz a 260000").toBe(ENTRADA_MD5.exp.depois);
      const r = await exporta(c, [...BASE_PED_MES, ...ENTRADA5], ["2"]);
      const blocos = agrupa(r.niveis["2"]);
      const v = porCodigo(blocos.get("ITEST-ENT-A")!, "ENT-V");
      expect(v.meses.map((m) => [m.linha.mes, m.pedidos.map((p) => p.oc_numero_pedido)])).toEqual([
        ["Fevereiro", ["ENT-001"]],
        ["Março", ["ENT-002", "ENT-004"]],
        ["Abril", [SEM_NUM]],
      ]);
      const ped = (mes: string, n: string) => v.meses.find((m) => m.linha.mes === mes)!.pedidos.find((p) => p.oc_numero_pedido === n)!;
      expect(soEntrada(ped("Fevereiro", "ENT-001"))).toEqual(E_OC1);
      expect(soEntrada(ped("Março", "ENT-002"))).toEqual(E_OC2);
      expect(soEntrada(ped("Março", "ENT-004"))).toEqual(E_NULA);
      expect(soEntrada(ped("Abril", SEM_NUM))).toEqual(E_OC3);
      // linhas de mês, de variante e de artigo (e a 'Ajuste de rolo' do mês): as 5 null
      for (const m of v.meses) expect(soEntrada(m.linha), `mês ${m.linha.mes}`).toEqual(E_NULA);
      expect(soEntrada(v.linha)).toEqual(E_NULA);
      expect(soEntrada(blocos.get("ITEST-ENT-A")!.pai)).toEqual(E_NULA);
      const vd = porCodigo(blocos.get("ITEST-ENT-D")!, "ENT-VD");
      const ajMes = vd.meses.find((m) => m.linha.mes === AJUSTE);
      expect(ajMes, "o rolo derivado gera a linha de mês 'Ajuste de rolo'").toBeTruthy();
      expect(soEntrada(ajMes!.linha)).toEqual(E_NULA);
      expect(ajMes!.pedidos, "'Ajuste de rolo' não tem pedidos").toHaveLength(0);
      expect(soEntrada(vd.meses.find((m) => m.linha.mes === "Julho")!.pedidos[0])).toEqual(E_OC1);
    });
  });

  it("só oc_entrada_mes marcada: só ela entra (as outras 4 nem aparecem nas chaves da linha)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c, T);
      for (const [campos, niveis, modo] of [
        [[...BASE_PED, "oc_entrada_mes"], ["2"], "sem mês"],
        [[...BASE_PED_MES, "oc_entrada_mes"], ["2"], "com mês"],
      ] as [string[], string[], string][]) {
        const r = await exporta(c, campos, niveis);
        expect(r.colunas).toEqual(campos);
        const todas = r.niveis["2"];
        for (const l of todas) {
          for (const k of ENTRADA5.filter((x) => x !== "oc_entrada_mes")) expect(Object.keys(l), `${modo}: ${k} não pode aparecer`).not.toContain(k);
          expect(Object.keys(l), `${modo}: a chave marcada existe em TODA linha (null onde não é pedido)`).toContain("oc_entrada_mes");
        }
        const meus = todas.filter((l) => l._linha === "pedido" && ["ENT-001", "ENT-002", "ENT-004", SEM_NUM].includes(l.oc_numero_pedido));
        expect(Object.fromEntries(meus.map((l) => [l.oc_numero_pedido, l.oc_entrada_mes])), modo).toEqual({ "ENT-001": "Novembro", "ENT-002": "Março", "ENT-004": null, [SEM_NUM]: null });
      }
    });
  });

  it("fora do modo por pedido (sem o Nº do pedido, ou só nível 1): as 5 marcadas saem null em toda linha, sem erro", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c, T);
      for (const [campos, niveis] of [
        [["nome", "codigo_variante", "oc_recebido_m", ...ENTRADA5], ["2"]],
        [["nome", "oc_numero_pedido", "oc_recebido_m", ...ENTRADA5], ["1"]],
        [["nome", "oc_numero_pedido", ...ENTRADA5], ["2"]], // sem Recebido nem A receber: não é o modo por pedido
      ] as [string[], string[]][]) {
        const r = await exporta(c, campos, niveis);
        for (const n of niveis) for (const l of r.niveis[n]) expect(soEntrada(l), `${campos.join(",")} · nível ${n}`).toEqual(E_NULA);
      }
    });
  });

  it("coleção renomeada no OTB → nome novo; coleção apagada → o texto guardado; coleção de OUTRA loja → o texto guardado", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semeia(c, T);
      const campos = [...BASE_PED, "oc_entrada_colecao"];
      const col = async () => {
        const v = porCodigo(agrupa((await exporta(c, campos, ["2"])).niveis["2"]).get("ITEST-ENT-A")!, "ENT-V");
        return v.pedidos.find((l) => l.oc_numero_pedido === "ENT-001")!.oc_entrada_colecao;
      };
      expect(await col()).toBe(NOME_COL);
      await c.query(`update colecoes set nome = 'ZZ Entrada Resort NOVO' where id = $1`, [s.colId]);
      expect(await col(), "renomear no OTB acompanha").toBe("ZZ Entrada Resort NOVO");
      await c.query(`delete from colecoes where id = $1`, [s.colId]); // FK ON DELETE SET NULL: o id some, o texto guardado fica
      expect((await um<{ id: string | null }>(c, `select entrada_colecao_id as id from ocs_tecido where id = $1`, [s.oc1])).id).toBeNull();
      expect(await col(), "coleção apagada = o texto guardado na OC").toBe(NOME_COL);
      // id de coleção de OUTRA loja (gravado direto, fora da validação do salvar): o helper do rótulo só vê a MESMA loja
      const outra = (await um<{ id: string }>(c, `insert into colecoes (tenant_id, nome) values ($1,'ZZ Entrada Outra Loja') returning id`, [AVE_RARA])).id;
      await c.query(`update ocs_tecido set entrada_colecao_id = $2 where id = $1`, [s.oc1, outra]);
      expect(await col(), "coleção de outra loja não vaza: cai no texto guardado").toBe(NOME_COL);
    });
  });

  it("mês: loja com 'Novembro' → 'Novembro'; loja '01'..'12' → '11'; loja sem meses cadastrados → 'Novembro' em português", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c, T);
      await semUsuario(c);
      await semeia(c, FRENCH);
      await semeia(c, SEM_MESES);
      expect((await um<{ n: string }>(c, `select count(*)::text as n from meses where tenant_id = $1`, [SEM_MESES])).n, "a loja do fallback tem 0 meses").toBe("0");
      const campos = [...BASE_PED, "oc_entrada_mes"];
      for (const [tenant, esperado] of [[T, "Novembro"], [FRENCH, "11"], [SEM_MESES, "Novembro"]] as const) {
        const v = porCodigo(agrupa((await core(c, tenant, campos, ["2"])).niveis["2"]).get("ITEST-ENT-A")!, "ENT-V");
        const mes = (n: string) => v.pedidos.find((l) => l.oc_numero_pedido === n)!.oc_entrada_mes;
        expect(mes("ENT-001"), `loja ${tenant}: mês 11`).toBe(esperado);
        expect(mes("ENT-004"), "sem mês = null").toBeNull();
      }
      // o rótulo acompanha o cadastro da loja: renomear o mês 3 da Loja Teste muda a linha da OC2
      await c.query(`update meses set mes = 'Mar-26' where tenant_id = $1 and ordem = 3`, [T]);
      const v = porCodigo(agrupa((await core(c, T, campos, ["2"])).niveis["2"]).get("ITEST-ENT-A")!, "ENT-V");
      expect(v.pedidos.find((l) => l.oc_numero_pedido === "ENT-002")!.oc_entrada_mes).toBe("Mar-26");
    });
  });

  it("Σ Recebido/A receber das linhas de pedido = linha da cor (igual a antes); as 5 marcadas não mudam nenhum número nem a ordem das linhas", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c, T, { rolo: true });
      for (const [base, niveis] of [[BASE_PED, ["2"]], [BASE_PED_MES, ["2"]], [BASE_PED_MES, ["1", "2"]]] as [string[], string[]][]) {
        const sem = await exporta(c, base, niveis);
        const com = await exporta(c, [...base, ...ENTRADA5], niveis);
        for (const n of niveis) {
          expect(com.niveis[n].map(semEntrada), `${base.length} colunas · nível ${n}: tirando as 5, igual ao resultado sem elas`).toEqual(sem.niveis[n]);
        }
        const blocos = agrupa(com.niveis["2"]);
        for (const [nome, cod] of [["ITEST-ENT-A", "ENT-V"], ["ITEST-ENT-D", "ENT-VD"]] as const) {
          const v = porCodigo(blocos.get(nome)!, cod);
          if (base === BASE_PED) {
            // sem mês: Σ das linhas de pedido (com o 'Ajuste de rolo') = a linha da variante
            expect(soma(v.pedidos, "oc_recebido_m"), `${cod} Σ Recebido`).toBeCloseTo(Number(v.linha.oc_recebido_m), 2);
            expect(soma(v.pedidos, "oc_a_receber_m"), `${cod} Σ A receber`).toBeCloseTo(Number(v.linha.oc_a_receber_m), 2);
          } else {
            // com mês: Σ dos pedidos do mês = a linha do mês
            for (const m of v.meses.filter((x) => x.linha.mes !== AJUSTE)) {
              expect(soma(m.pedidos, "oc_recebido_m"), `${cod} ${m.linha.mes} Σ Recebido`).toBeCloseTo(Number(m.linha.oc_recebido_m), 2);
              expect(soma(m.pedidos, "oc_a_receber_m"), `${cod} ${m.linha.mes} Σ A receber`).toBeCloseTo(Number(m.linha.oc_a_receber_m), 2);
            }
          }
        }
      }
    });
  });

  it("campo desconhecido segue recusado (ehExportarCampoInvalido); as 5 chaves novas só são aceitas com a 260000", async () => {
    await withTx(async (c) => {
      await viva(c);
      const erro = async () => {
        await c.query("SAVEPOINT entexp_e");
        try {
          await coreTxt(c, T, ["nome", "oc_entrada_xx"], ["1"]);
          return null;
        } catch (e) {
          return e;
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT entexp_e");
          await c.query("RELEASE SAVEPOINT entexp_e");
        }
      };
      const e1 = await erro();
      expect(e1, "oc_entrada_xx tem de ser recusada").not.toBeNull();
      expect(ehExportarCampoInvalido(e1)).toBe(true);
      expect(chaveExportarCampoInvalido(e1)).toBe("oc_entrada_xx");
      for (const k of ENTRADA5) await coreTxt(c, T, ["nome", k], ["1"]); // aceitas
      // sem a 260000 (core de ANTES) as 5 NÃO existem no catálogo: recusa com o nome da chave
      await voltaEntradaExportSePreciso(c);
      await c.query("SAVEPOINT entexp_f");
      let e2: unknown = null;
      try {
        await coreTxt(c, T, ["nome", "oc_entrada"], ["1"]);
      } catch (e) {
        e2 = e;
      }
      await c.query("ROLLBACK TO SAVEPOINT entexp_f");
      await c.query("RELEASE SAVEPOINT entexp_f");
      expect(ehExportarCampoInvalido(e2)).toBe(true);
      expect(chaveExportarCampoInvalido(e2)).toBe("oc_entrada");
    });
  });

  it("md5 wrapper intocado; ACL do core igual; só catálogo (nenhuma trava nova em tabela de public; o arquivo só tem CREATE OR REPLACE da função)", async () => {
    await withTx(async (c) => {
      await aplicaEntrada(c, "250000");
      await voltaEntradaExportSePreciso(c);
      const wrapperAntes = (await md5De(c, "public.exportar_tecidos(text,text[],text[],integer)"))!;
      expect(wrapperAntes.startsWith(TECMES_MD5_WRAPPER_PREFIXO)).toBe(true);
      const locks = async () => {
        const { rows } = await c.query<{ r: string; m: string }>(
          `SELECT l.relation::regclass::text AS r, l.mode AS m FROM pg_locks l JOIN pg_class k ON k.oid = l.relation
            WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND k.relnamespace = 'public'::regnamespace AND k.relkind IN ('r','p') ORDER BY 1, 2`);
        return new Set(rows.map((x) => `${x.r}|${x.m}`));
      };
      const antes = await locks();
      await aplicarArquivo(c, ENTRADA_EXP_MIG);
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
      const novas = [...(await locks())].filter((x) => !antes.has(x));
      expect(novas, "a 260000 não toma trava nenhuma em tabela de public (só catálogo)").toEqual([]);
      expect(await md5De(c, "public.exportar_tecidos(text,text[],text[],integer)"), "wrapper intocado").toBe(wrapperAntes);
      const r = await um<{ acl: string; sd: boolean; vol: string; cfg: string; anon: boolean; auth: boolean; svc: boolean; n: string }>(c,
        `SELECT p.proacl::text AS acl, p.prosecdef AS sd, p.provolatile::text AS vol, p.proconfig::text AS cfg,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                (SELECT count(*) FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = '_exportar_tecidos_core')::text AS n
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [ENTRADA_SIG_EXP]);
      expect(r.acl).toBe(ACL_CORE);
      expect([r.sd, r.vol, r.cfg, r.anon, r.auth, r.svc, r.n]).toEqual([true, "s", "{search_path=public}", false, false, true, "1"]);
      // o arquivo: fora dos corpos $…$ e dos comentários, só SET/BEGIN/COMMIT/CREATE OR REPLACE FUNCTION/NOTIFY
      const raiz = fileURLToPath(new URL("../../", import.meta.url));
      for (const rel of [ENTRADA_EXP_MIG, ENTRADA_EXP_DOWN]) {
        const sql = readFileSync(raiz + rel, "utf8")
          .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "")
          .split("\n")
          .map((l) => l.replace(/--.*$/, "").trim())
          .join(" ");
        const cmds = sql.split(";").map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s+/).slice(0, 4).join(" ").toUpperCase());
        for (const cmd of cmds) expect(cmd, `${rel}: comando fora do esperado`).toMatch(/^(SET |BEGIN$|COMMIT$|CREATE OR REPLACE FUNCTION$|CREATE OR REPLACE FUNCTION PUBLIC|DO$|NOTIFY )/);
        expect(sql).not.toMatch(/\b(ALTER TABLE|CREATE TABLE|CREATE INDEX|DROP |CREATE POLICY|CREATE TRIGGER|GRANT|REVOKE|INSERT INTO|UPDATE |DELETE FROM)\b/i);
      }
    });
  });

  it("idempotente; _down volta a dd8baaa5 (mesma ACL); 20261231112000_down só passa depois dele", async () => {
    await withTx(async (c) => {
      await viva(c);
      // ida de novo = no-op (mesmo md5)
      expect(await aplica(c, ENTRADA_EXP_MIG)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.depois);
      // o inverso ANTIGO (112000_down) RECUSA com a 260000 viva e nada muda
      expect(await aplica(c, TECAJ_DOWN)).toMatch(/tecaj_down: .*texto inesperado/);
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.depois);
      // o _down da 260000: volta a dd8baaa5 EXATO, com a ACL e os atributos
      expect(await aplica(c, ENTRADA_EXP_DOWN)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.antes);
      expect(ENTRADA_MD5.exp.antes).toBe(TECAJ_MD5_DEPOIS);
      expect(await entradaViva(c), "o _down da 260000 não mexe na 250000").toBe(true);
      const acl = await um<{ acl: string; vol: string }>(c, `SELECT proacl::text AS acl, provolatile::text AS vol FROM pg_proc WHERE oid = to_regprocedure($1)`, [ENTRADA_SIG_EXP]);
      expect([acl.acl, acl.vol]).toEqual([ACL_CORE, "s"]);
      // _down idempotente (2ª vez = no-op)
      expect(await aplica(c, ENTRADA_EXP_DOWN)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.antes);
      // agora o 112000_down passa (o core volta ao DEPOIS da 111000) …
      expect(await aplica(c, TECAJ_DOWN)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(TECMES_MD5_DEPOIS_PEDIDO);
      // … e, com o core em OUTRO texto, o _down da 260000 recusa (outra frente mexeu)
      expect(await aplica(c, ENTRADA_EXP_DOWN)).toMatch(/entrada_exp_down: .*texto inesperado/);
      // ida → _down → ida de novo (ciclo completo) e a cadeia volta a ser "viva"
      await aplicaTecaj(c);
      await aplicaEntrada(c, "260000");
      expect(await tecmesViva(c)).toBe(true);
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.depois);
      await voltaTecmesSePreciso(c); // LIFO pelo harness: 260000 → 112000 → 111000 → 110000
      expect(await entradaExpViva(c)).toBe(false);
      expect(await tecmesViva(c)).toBe(false);
    });
  });

  it("guarda da ida: recusa (entrada_exp_dep) com o core de outro texto, a 250000 desfeita, wrapper/helper do rótulo alterados ou coluna da Entrada faltando; nada muda", async () => {
    await withTx(async (c) => {
      await viva(c);
      await voltaEntradaExportSePreciso(c);
      const antes = await md5De(c, ENTRADA_SIG_EXP);
      // (a) core de outro texto (112000 desfeita)
      expect(await aplica(c, TECAJ_DOWN)).toBe("PASSOU");
      expect(await aplica(c, ENTRADA_EXP_MIG)).toMatch(/entrada_exp_dep: .*texto inesperado/);
      await aplicaTecaj(c);
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(antes);
      // (b) a 250000 não está viva (o core do salvar volta ao de antes; as colunas ficam)
      await voltaEntradaSePreciso(c);
      expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.antes);
      expect(await aplica(c, ENTRADA_EXP_MIG)).toMatch(/entrada_exp_dep: 20261231250000 nao esta viva/);
      await aplicaEntrada(c, "250000");
      // (c) o wrapper do Exportar mudou
      await c.query("SAVEPOINT entexp_w");
      await c.query(`CREATE OR REPLACE FUNCTION public.exportar_tecidos(_categoria text, _campos text[], _niveis text[], _limite integer DEFAULT NULL)
        RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`);
      expect(await aplica(c, ENTRADA_EXP_MIG)).toMatch(/entrada_exp_dep: public\.exportar_tecidos/);
      await c.query("ROLLBACK TO SAVEPOINT entexp_w");
      await c.query("RELEASE SAVEPOINT entexp_w");
      // (d) o helper do rótulo da coleção mudou
      await c.query("SAVEPOINT entexp_h");
      await c.query(`CREATE OR REPLACE FUNCTION public._modelo_colecao_rotulo(_tenant uuid, _colecao_id uuid, _colecao text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT _colecao $f$`);
      expect(await aplica(c, ENTRADA_EXP_MIG)).toMatch(/entrada_exp_dep: public\._modelo_colecao_rotulo/);
      await c.query("ROLLBACK TO SAVEPOINT entexp_h");
      await c.query("RELEASE SAVEPOINT entexp_h");
      // (e) uma das 6 colunas da Entrada faltando (o core do salvar segue no DEPOIS: só a checagem de colunas pega)
      await c.query("SAVEPOINT entexp_c");
      await c.query(`ALTER TABLE public.ocs_tecido DROP COLUMN entrada_ano`);
      expect(await aplica(c, ENTRADA_EXP_MIG)).toMatch(/entrada_exp_dep: public\.ocs_tecido\.entrada_ano ausente ou com tipo diferente/);
      await c.query("ROLLBACK TO SAVEPOINT entexp_c");
      await c.query("RELEASE SAVEPOINT entexp_c");
      expect(await md5De(c, ENTRADA_SIG_EXP), "nenhuma recusa mudou o core").toBe(antes);
      // sem nenhum defeito, ela passa
      expect(await aplica(c, ENTRADA_EXP_MIG)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_EXP)).toBe(ENTRADA_MD5.exp.depois);
    });
  });

  it("LIFO: com a 260000 viva, o _down_drop da 250000 e o 112000_down RECUSAM; o _down da 260000 libera o 112000_down e o _down_drop (sem Entrada gravada)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await voltaAuditoriaSeGancho(c); // sob AUDG_TXN=1 a leitura da Auditoria (650000) cita as colunas da Entrada no texto: sai ANTES do _down_drop da 250000 (LIFO, como em produção). No-op sem o gancho
      // a ordem inversa é recusada: os 2 antigos olham o texto (ou as colunas citadas) do core do Exportar
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU"); // o _down NEUTRO da 250000 não olha o Exportar: colunas e core do Exportar ficam
      expect(await entradaExpViva(c), "250000_down não desfaz a 260000").toBe(true);
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toMatch(/entrada_drop: funcoes ainda citam as colunas da Entrada: .*_exportar_tecidos_core/);
      expect(await aplica(c, ENTRADA_EXP_DOWN)).toBe("PASSOU");
      expect(await aplica(c, ENTRADA_DOWN_DROP), "sem a 260000 e sem Entrada gravada, o drop passa").toBe("PASSOU");
      expect((await um<{ n: string }>(c, `select count(*)::text as n from pg_attribute where attrelid = 'public.ocs_tecido'::regclass and attname like 'entrada%' and not attisdropped`)).n).toBe("0");
      // com as colunas fora, a 260000 NÃO volta (guarda)
      expect(await aplica(c, ENTRADA_EXP_MIG)).toMatch(/entrada_exp_dep:/);
    });
  });

  it("LIFO com a Mod T3: o _down_drop de 20261103120000 recusa enquanto o core do Exportar da 260000 cita o helper do rótulo; o _down da 260000 o libera; E6: voltaMod/voltaModSePreciso tiram a Entrada primeiro", async () => {
    await withTx(async (c) => {
      await viva(c);
      const dropMod3 = "supabase/rollback/20261103120000_mod_kanban_colecao_down_drop.sql";
      // a RPC de opções (250000) também cita o helper: tira-a (o _down NEUTRO da 250000) para provar que SÓ o core do Exportar já basta para o drop da T3 recusar
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");
      expect(await entradaExpViva(c)).toBe(true);
      const recusa = await aplica(c, dropMod3);
      expect(recusa).toMatch(/mod3_drop: .*_exportar_tecidos_core\(uuid,text,text\[\],text\[\],integer\)/);
      expect(recusa, "a RPC de opções já saiu").not.toContain("opcoes_entrada_oc_tecido");
      // sem a 260000 o core do Exportar deixa de ser citante (as outras funções que a cópia já tem seguem citando: o drop recusa por elas, não pela nossa)
      expect(await aplica(c, ENTRADA_EXP_DOWN)).toBe("PASSOU");
      expect(await aplica(c, dropMod3)).not.toContain("_exportar_tecidos_core");
      // E6 (ruling do T1): `voltaMod`/`voltaModSePreciso` chamam `voltaEntradaSePreciso` ANTES de qualquer outra volta — o `_down_drop` da T3 que os mod-1/mod-2 montam em código recusaria com a Entrada viva.
      // (o encadeamento inteiro da Mod não roda inteiro nesta cópia pós-61º: outros `_down` da cadeia — ex.: importar_alvo — recusam por texto de produção; por isso a prova aqui é do TEXTO do harness)
      const raiz = fileURLToPath(new URL("../../", import.meta.url));
      const fonte = readFileSync(raiz + "tests/integration/mod-helpers.ts", "utf8");
      expect(fonte).toMatch(/import \{ voltaEntradaSePreciso \} from "\.\/entrada-helpers"/);
      expect(fonte).toMatch(/export async function voltaMod\(c: Client\): Promise<void> \{\s*exigeBancoLocal\(\);\s*await voltaEntradaSePreciso\(c\);/);
      expect(fonte).toMatch(/export async function voltaModSePreciso\(c: Client\): Promise<void> \{\s*await voltaEntradaSePreciso\(c\);/);
    });
  });
});
