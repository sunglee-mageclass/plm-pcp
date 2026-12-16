// Exportar dados › Tecido por Nº DO PEDIDO — opção A (lote do 61º, T3 — BANCO). Migration 20261231111000_exportar_tecido_por_pedido (+ inverso em
// supabase/rollback/): redefine `_exportar_tecidos_core` (mesma assinatura; só catálogo) SOBRE o texto da 20261231110000 (tecido por mês), que é o ANTES dela.
// Decisão do dono (14/dez, opção A): dentro de cada mês, UMA LINHA POR PEDIDO com o número numa coluna nova "Nº do pedido" (`oc_numero_pedido`); sem Mês/Ano
// marcados, uma linha por pedido sob a cor (o que chegou e o que falta chegar daquele pedido).
//   • chave de catálogo NOVA `oc_numero_pedido` (fim do v_catalogo; 30 chaves). Valor = `nullif(btrim(numero_pedido),'')` ou '(sem nº)'.
//   • GATILHO `v_ped` = nível 2 + `oc_numero_pedido` + (`oc_recebido_m` e/ou `oc_a_receber_m`). Só nele surgem as linhas `_linha = 'pedido'`:
//       (a) COM mês (`v_mes` também): logo depois de cada linha de mês, UMA por OC com movimento NAQUELE mês (pedido no mês → A receber = pedida;
//           entrega no mês → Recebido = recebido do item; a mesma OC nos dois = 1 linha com os dois); ordem data_pedido, numero_pedido, id;
//       (b) SEM mês: logo depois da linha da variante, UMA por OC da variante (fora rolo derivado e item cancelado): Recebido = recebido do item se a OC
//           é 'recebido' senão 0; A receber = pedida se a OC é 'encomendado' senão 0 (a mesma definição da linha da variante); ordem data_pedido NULLS LAST,
//           numero_pedido, id.
//   • INVARIANTES (arredondamento ACUMULADO, o mesmo da linha de mês): Σ linhas de pedido de um mês = a linha do mês (Recebido e A receber) EXATO; sem mês,
//     Σ linhas de pedido = a linha da variante. D4: onde a variante tem rolo derivado inconsistente, a linha `Ajuste de rolo` (mês, já da T2) NÃO recebe pedidos
//     (Σ pedidos de todos os meses + ajuste = variante) e, SEM mês, uma linha de pedido `Ajuste de rolo` (oc_numero_pedido) cobre a diferença: nada escondido.
//   • FORA do gatilho de pedido o resultado é IDÊNTICO ao do core da 20261231110000: a prova está em "sem o gatilho de pedido = idêntico" (6 lojas reais).
//   • AJUSTES DO POR MÊS (migration 20261231112000, R21, por cima desta; prova do arquivo em export-tecido-mes-ajustes.test.ts): a linha de pedido cujas colunas de valor
//     MARCADAS (Recebido e/ou A receber) valem todas 0 NÃO sai (a soma não muda) — COM mês e, desde o Ajuste 2, também SEM mês (o texto acima descreve a 111000). Os casos desta suíte que fixam o texto
//     da 111000 (md5, `111000_down`, ACL, trava) chamam `voltaAjustesSePreciso` logo depois de `aplicaTecmes`; os que provam o comportamento COM mês chamam `aplicaTecaj`.
//     AJUSTE 2 (mesma migration, regerada): a regra "sem linha 0 · 0" olha SÓ as colunas de valor MARCADAS (Recebido e/ou A receber) e vale também SEM mês (só por pedido):
//     nenhuma linha de pedido com todas as colunas marcadas em 0; só Recebido marcado → a OC só com pedido não aparece; Σ das linhas = a linha da cor segue valendo.
//     DECISÃO A DO DONO (14/dez; mesma migration, regerada): o "A receber" de cada pedido COM mês = o que AINDA FALTA CHEGAR daquele pedido (OC 'encomendado'), no mês do pedido — o mesmo
//     predicado do modo SEM mês e da cor (`prev_receb_m`); a OC já recebida não aparece como "a receber" no mês dela. Assim Σ pedidos = mês = cor vale também no A receber.
// Roda SÓ na cópia local. Os casos FUNCIONAIS pressupõem a migration já aplicada na cópia (psql -v ON_ERROR_STOP=1 -f ...; ou TECMES_TXN=1, que aplica a
// cadeia DENTRO de cada txn); os casos do ARQUIVO usam o harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Tudo que se semeia (Loja Teste) fica na txn revertida.
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, TENANT_TESTE, ehBancoLocal, dbUrl } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  TECMES_MIG, TECMES_DOWN, TECMES_MIG_PEDIDO, TECMES_DOWN_PEDIDO, TECMES_SIG_CORE, TECMES_MD5_ANTES, TECMES_MD5_DEPOIS, TECMES_MD5_DEPOIS_PEDIDO,
  TECMES_MD5_WRAPPER_PREFIXO, aplicaTecmes, aplicaTecaj, tecmesViva, voltaAjustesSePreciso, voltaTecmesSePreciso,
} from "./tecmes-helpers";
import { voltaEntradaExportSePreciso } from "./entrada-helpers"; // LIFO: com ENTRADA_TXN=1 a 260000 (Entrada da OC) fica por cima da 112000 — os casos que leem o catálogo/texto de antes a tiram

const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const LOJAS_VARREDURA = [
  ["Ark Store", "e9f844d7-bb66-4a84-b019-c7837837d51f"],
  ["Ave Rara", AVE_RARA],
  ["Controle de Estoque", "0ae51f24-381b-428a-b7a0-2a3f285371ff"],
  ["Delight (a maior loja)", "b15e377a-8d48-4a38-9609-ca92f39e9667"],
  ["French", "28926b15-0868-493e-8a51-cda36106d8ea"],
  ["Loja Teste", TENANT_TESTE],
] as const;
const SEM_NUM = "(sem nº)";
const AJUSTE = "Ajuste de rolo";

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

async function exporta(c: Client, campos: string[], niveis: string[], limite: number | null = null): Promise<Ret> {
  await comoUsuario(c, USER_TESTE);
  return (await um<{ j: Ret }>(c, "select public.exportar_tecidos(null, $1::text[], $2::text[], $3) as j", [campos, niveis, limite])).j;
}
/** O `_core` direto (como o servidor o chama): qualquer loja, sem JWT. */
async function core(c: Client, tenant: string, campos: string[], niveis: string[], limite: number | null = null): Promise<Ret> {
  return (await um<{ j: Ret }>(c, "select public._exportar_tecidos_core($1::uuid, null, $2::text[], $3::text[], $4) as j", [tenant, campos, niveis, limite])).j;
}

/** Os arquivos da migration fazem SET LOCAL de travas (valem para a txn inteira): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Aplica um arquivo dentro de um SAVEPOINT e devolve a mensagem do erro ("PASSOU" se não houve); desfaz o savepoint. */
async function tenta(c: Client, arquivo: string): Promise<string> {
  await c.query("SAVEPOINT tp_g");
  try {
    await aplicarArquivo(c, arquivo);
    return "PASSOU";
  } catch (e) {
    return String((e as Error).message);
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT tp_g");
    await c.query("RELEASE SAVEPOINT tp_g");
    await zeraTravas(c);
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// fixtures (Loja Teste, dentro da txn)
// ---------------------------------------------------------------------------------------------------------------------------------
async function artigo(c: Client, nome: string, unidade: "metro" | "kg" = "metro", rendimento: number | null = null): Promise<string> {
  return (await um<{ id: string }>(c, `insert into artigos (tenant_id, nome, unidade_medida, rendimento) values ($1,$2,$3,$4) returning id`,
    [T, nome, unidade, rendimento])).id;
}
async function variante(c: Client, art: string, codigo: string): Promise<string> {
  return (await um<{ id: string }>(c, `insert into variantes_tecido (tenant_id, artigo_id, nome_variante, codigo_variante) values ($1,$2,$3,$4) returning id`,
    [T, art, codigo, codigo])).id;
}
async function oc(c: Client, status: "recebido" | "encomendado", numero: string | null, dataPedido: string | null, dataEntrega: string | null): Promise<string> {
  return (await um<{ id: string }>(c,
    `insert into ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega) values ($1,$2,$3,$4,$5) returning id`,
    [T, status, numero, dataPedido, dataEntrega])).id;
}
type OpItem = { cancelado?: boolean; substitui?: string | null };
async function item(c: Client, ocId: string, art: string, vid: string, pedida: number, recebida: number | null = null, o: OpItem = {}): Promise<string> {
  return (await um<{ id: string }>(c,
    `insert into ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, substitui_item_id)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [ocId, art, vid, pedida, recebida, o.cancelado ?? false, o.substitui ?? null])).id;
}

/**
 * Cenário da T2 (tecido por mês), agora com NÚMEROS de pedido (metros; o kg tem rendimento 2):
 *  A  (metro)  V   = OC-A "OC-001" recebida (pedido 15/01/2025, entrega 10/02/2025): item pedida 1000 recebida 800 + item CANCELADO 300
 *                    OC-B "OC-002" encomendada (pedido 05/03/2025): item pedida 500
 *                    OC-C SEM número, recebida SEM data_pedido (entrega 01/04/2025): item 50/50
 *                    OC "OC-CANC" encomendada (pedido 20/03/2025) com SÓ um item cancelado (não pode gerar linha)
 *                    rolo DERIVADO (OC de rolo "ITEST-TP-R1" + baixa separacao_rolo de 100 do item da OC-A; a OC do rolo nasce com a data de hoje)
 *              VR  = OC-R "OC-003" recebida (pedido 01/02/2025, entrega 20/02/2025): item 200/200 + REPOSIÇÃO DE TROCA pedida 60 sem recebida
 *              V0  = sem nenhuma OC
 *  B  (kg x2)  VB  = OC-D "OC-004" encomendada (pedido 05/05/2025): 10 kg ; OC-E "OC-005" recebida (pedido 02/06/2025, entrega 10/06/2025): pedida 5 kg recebida 4 kg
 *  D  (D4)     VD  = OC-F "OC-006" recebida (pedido 01/07/2025, entrega 20/07/2025): 100/100; rolo derivado com item de 35 e baixa de separação de 30
 *                    (variante 100 − 30 + 35 = 105; meses 100 → `Ajuste de rolo` +5)
 *  X  (metro)  sem variante
 */
async function semeia(c: Client) {
  await comoUsuario(c, USER_TESTE);
  const A = await artigo(c, "ITEST-TP-A");
  const V = await variante(c, A, "TP-V");
  const VR = await variante(c, A, "TP-VR");
  const V0 = await variante(c, A, "TP-V0");
  const ocA = await oc(c, "recebido", "OC-001", "2025-01-15", "2025-02-10");
  const ocB = await oc(c, "encomendado", "OC-002", "2025-03-05", null);
  const ocC = await oc(c, "recebido", null, null, "2025-04-01");
  const itemA = await item(c, ocA, A, V, 1000, 800);
  await item(c, ocA, A, V, 300, 300, { cancelado: true });
  await item(c, ocB, A, V, 500);
  await item(c, ocC, A, V, 50, 50);
  const ocCanc = await oc(c, "encomendado", "OC-CANC", "2025-03-20", null);
  await item(c, ocCanc, A, V, 77, null, { cancelado: true });
  const rolo = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-TP-R1', $1::uuid, $2::jsonb, $3::uuid) as id`,
    [A, JSON.stringify([{ variante_tecido_id: V, metragem: 100 }]), itemA])).id;
  const ocR = await oc(c, "recebido", "OC-003", "2025-02-01", "2025-02-20");
  const r1 = await item(c, ocR, A, VR, 200, 200);
  await item(c, ocR, A, VR, 60, null, { substitui: r1 });

  const B = await artigo(c, "ITEST-TP-B", "kg", 2);
  const VB = await variante(c, B, "TP-VB");
  const ocD = await oc(c, "encomendado", "OC-004", "2025-05-05", null);
  const ocE = await oc(c, "recebido", "OC-005", "2025-06-02", "2025-06-10");
  await item(c, ocD, B, VB, 10);
  await item(c, ocE, B, VB, 5, 4);

  const D = await artigo(c, "ITEST-TP-D");
  const VD = await variante(c, D, "TP-VD");
  const ocF = await oc(c, "recebido", "OC-006", "2025-07-01", "2025-07-20");
  const itemF = await item(c, ocF, D, VD, 100, 100);
  const rolo2 = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-TP-R2', $1::uuid, $2::jsonb, $3::uuid) as id`,
    [D, JSON.stringify([{ variante_tecido_id: VD, metragem: 30 }]), itemF])).id;
  await c.query(`update public.ocs_tecido_itens set quantidade_pedida = 35, quantidade_recebida = 35 where oc_tecido_id = $1`, [rolo2]);

  const X = await artigo(c, "ITEST-TP-X");
  return { A, V, VR, V0, rolo, B, VB, D, VD, rolo2, X };
}

const CAMPOS_PED_MES = ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"];
const CAMPOS_PED = ["nome", "codigo_variante", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"];

type MesB = { linha: Linha; pedidos: Linha[] };
type VarB = { linha: Linha; meses: MesB[]; pedidos: Linha[] }; // `pedidos` = os do modo SEM mês (direto sob a variante)
type Bloco = { pai: Linha; variantes: VarB[] };
const pp = (l: Linha) => ({ n: l.oc_numero_pedido, r: l.oc_recebido_m, p: l.oc_a_receber_m });

/** Agrupa as linhas do nível 2 em artigo → variante → (mês → pedidos | pedidos); falha alto se faltar a meta ou a ordem estiver errada. */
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
      if (!curVar) throw new Error(`linha ${i}: linha de mes fora de uma variante`);
      curVar.meses.push({ linha: l, pedidos: [] });
    } else if (l._linha === "pedido") {
      if (!curVar) throw new Error(`linha ${i}: linha de pedido fora de uma variante`);
      if (curVar.meses.length > 0) curVar.meses[curVar.meses.length - 1].pedidos.push(l);
      else curVar.pedidos.push(l);
    } else {
      throw new Error(`linha ${i}: sem _linha valida (${String(l._linha)})`);
    }
  });
  return m;
}
const porCodigo = (b: Bloco, cod: string) => {
  const v = b.variantes.find((x) => x.linha.codigo_variante === cod);
  expect(v, `variante ${cod}`).toBeTruthy();
  return v!;
};
const soma = (ls: Linha[], k: "oc_recebido_m" | "oc_a_receber_m") => ls.reduce((s, l) => s + Number(l[k]), 0);

describe.skipIf(!ehBancoLocal())("exportar_tecidos — por Nº do pedido, opção A (20261231111000)", () => {
  it("com mês (decisão A): Fev → [OC-001: 800·0]; Mar → [OC-002: 0·500]; Abr → [(sem nº): 50·0] — o pedido de jan e o 'Sem data' já chegaram: não são 'a receber'", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      const r = await exporta(c, CAMPOS_PED_MES, ["2"]);
      expect(r.colunas).toEqual(CAMPOS_PED_MES);
      const n2 = r.niveis["2"] ?? [];
      const blocos = agrupa(n2);
      const v = porCodigo(blocos.get("ITEST-TP-A")!, "TP-V");
      expect(v.meses.map((m) => ({ mes: m.linha.mes, ano: m.linha.ano, rec: m.linha.oc_recebido_m, pend: m.linha.oc_a_receber_m, ped: m.pedidos.map(pp) }))).toEqual([
        { mes: "Fevereiro", ano: "2025", rec: 800, pend: 0, ped: [{ n: "OC-001", r: 800, p: 0 }] },
        { mes: "Março", ano: "2025", rec: 0, pend: 500, ped: [{ n: "OC-002", r: 0, p: 500 }] },
        { mes: "Abril", ano: "2025", rec: 50, pend: 0, ped: [{ n: SEM_NUM, r: 50, p: 0 }] },
      ]);
      // Σ A receber dos meses = A receber da cor (a NOVA invariante), e Σ pedidos = mês = cor
      expect(v.meses.reduce((x, m) => x + Number(m.linha.oc_a_receber_m), 0)).toBe(Number(v.linha.oc_a_receber_m));
      expect(v.meses.reduce((x, m) => x + soma(m.pedidos, "oc_a_receber_m"), 0)).toBe(Number(v.linha.oc_a_receber_m));
      // VR: OC-003 recebida em fev/2025 (pedido e entrega no mesmo mês): UMA linha só, com o Recebido 200 e A receber 0 (a pedida 200+60 da reposição já chegou)
      const vr = porCodigo(blocos.get("ITEST-TP-A")!, "TP-VR");
      expect(vr.meses.map((m) => ({ mes: m.linha.mes, ped: m.pedidos.map(pp) }))).toEqual([{ mes: "Fevereiro", ped: [{ n: "OC-003", r: 200, p: 0 }] }]);
      // kg→m (rendimento 2): Mai [OC-004: 0·20 a receber], Jun [OC-005: recebido 4 kg = 8 m; a pedida 5 kg já chegou: A receber 0]
      const vb = porCodigo(blocos.get("ITEST-TP-B")!, "TP-VB");
      expect(vb.meses.map((m) => ({ mes: m.linha.mes, ped: m.pedidos.map(pp) }))).toEqual([
        { mes: "Maio", ped: [{ n: "OC-004", r: 0, p: 20 }] },
        { mes: "Junho", ped: [{ n: "OC-005", r: 8, p: 0 }] },
      ]);
      // variante sem OC: nenhuma linha; artigo sem variante: só a linha-pai
      expect(porCodigo(blocos.get("ITEST-TP-A")!, "TP-V0").meses).toEqual([]);
      expect(blocos.get("ITEST-TP-X")!.variantes).toEqual([]);
      // forma: linha de pedido = só oc_numero_pedido, Recebido e A receber + a meta; nome, mês, ano e demais colunas null; `_tipo` = o da variante
      for (const l of n2.filter((x) => x._linha === "pedido")) {
        expect(Object.keys(l).sort(), "chaves da linha de pedido").toEqual([...CAMPOS_PED_MES, "_linha", "_tipo"].sort());
        expect([l.nome, l.codigo_variante, l.mes, l.ano], "nome/código/mês/ano da linha de pedido").toEqual([null, null, null, null]);
        expect(typeof l._tipo).toBe("string");
      }
      // artigo, variante e mês NUNCA têm Nº do pedido; as de antes (artigo/variante/mês) mantêm exatamente as chaves pedidas + meta
      for (const l of n2.filter((x) => x._linha !== "pedido")) {
        expect(l.oc_numero_pedido, `${String(l._linha)} sem Nº do pedido`).toBeNull();
        expect(Object.keys(l).sort()).toEqual([...CAMPOS_PED_MES, "_linha", "_tipo"].sort());
      }
      expect(v.meses[0].pedidos[0]._tipo).toBe(v.linha._tipo);
      // D4: a linha `Ajuste de rolo` (mês) NÃO recebe linhas de pedido
      const vd = porCodigo(blocos.get("ITEST-TP-D")!, "TP-VD");
      expect(vd.meses.map((m) => ({ mes: m.linha.mes, ped: m.pedidos.map(pp) }))).toEqual([
        { mes: "Julho", ped: [{ n: "OC-006", r: 100, p: 0 }] },
        { mes: AJUSTE, ped: [] },
      ]);
    });
  });

  it("sem mês: sob a variante [OC-001: 800·0, OC-002: 0·500, (sem nº): 50·0] — ordem data_pedido NULLS LAST", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const r = await exporta(c, CAMPOS_PED, ["2"]);
      expect(r.colunas).toEqual(CAMPOS_PED);
      const n2 = r.niveis["2"] ?? [];
      const blocos = agrupa(n2);
      const v = porCodigo(blocos.get("ITEST-TP-A")!, "TP-V");
      expect(v.meses, "sem Mês/Ano não há linhas de mês").toEqual([]);
      expect(v.pedidos.map(pp)).toEqual([
        { n: "OC-001", r: 800, p: 0 },
        { n: "OC-002", r: 0, p: 500 },
        { n: SEM_NUM, r: 50, p: 0 },
      ]);
      // a linha da variante segue com os números da variante (líquido do rolo; A receber = o que falta chegar)
      expect([v.linha.oc_recebido_m, v.linha.oc_a_receber_m, v.linha.oc_numero_pedido]).toEqual([850, 500, null]);
      expect(porCodigo(blocos.get("ITEST-TP-A")!, "TP-VR").pedidos.map(pp)).toEqual([{ n: "OC-003", r: 200, p: 0 }]);
      expect(porCodigo(blocos.get("ITEST-TP-A")!, "TP-V0").pedidos).toEqual([]);
      expect(porCodigo(blocos.get("ITEST-TP-B")!, "TP-VB").pedidos.map(pp)).toEqual([{ n: "OC-004", r: 0, p: 20 }, { n: "OC-005", r: 8, p: 0 }]);
      // D4 sem mês: a variante é líquida do rolo (105) e as OCs são a origem bruta (100): a diferença vira a linha de pedido `Ajuste de rolo` (depois das OCs)
      const vd = porCodigo(blocos.get("ITEST-TP-D")!, "TP-VD");
      expect(vd.linha.oc_recebido_m).toBe(105);
      expect(vd.pedidos.map(pp)).toEqual([{ n: "OC-006", r: 100, p: 0 }, { n: AJUSTE, r: 5, p: 0 }]);
      // meta: `_linha` e `_tipo` em TODA linha (artigo, variante, pedido); nada além das colunas pedidas + as 2 metas; Nº do pedido só nas linhas de pedido
      for (const l of n2) {
        expect(["artigo", "variante", "pedido"], `_linha ${String(l._linha)}`).toContain(l._linha);
        expect(typeof l._tipo, "_tipo presente").toBe("string");
        expect(Object.keys(l).sort()).toEqual([...CAMPOS_PED, "_linha", "_tipo"].sort());
        if (l._linha !== "pedido") expect(l.oc_numero_pedido).toBeNull();
        else expect([l.nome, l.codigo_variante]).toEqual([null, null]);
      }
      // a ORDEM das linhas continua a de hoje (nome, id): só entra meta e linha de pedido
      const nomes = (r.niveis["2"] ?? []).filter((l) => l._linha === "artigo").map((l) => String(l.nome));
      expect(nomes).toEqual([...nomes].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    });
  });

  it("Σ pedidos = mês = variante (fixture): Σ pedidos do mês = a linha do mês; sem mês, Σ pedidos (com o ajuste) = a linha da variante, Recebido e A receber", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      const com = agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []);
      const sem = agrupa((await exporta(c, CAMPOS_PED, ["2"])).niveis["2"] ?? []);
      for (const nome of ["ITEST-TP-A", "ITEST-TP-B", "ITEST-TP-D"]) {
        for (const v of com.get(nome)!.variantes) {
          const cod = String(v.linha.codigo_variante);
          for (const m of v.meses.filter((x) => x.linha.mes !== AJUSTE)) { // a linha `Ajuste de rolo` não tem pedidos: entra só na conta da variante (abaixo)
            expect(soma(m.pedidos, "oc_recebido_m"), `${cod}/${String(m.linha.mes)}: Σ pedidos = mês (Recebido)`).toBeCloseTo(Number(m.linha.oc_recebido_m), 9);
            expect(soma(m.pedidos, "oc_a_receber_m"), `${cod}/${String(m.linha.mes)}: Σ pedidos = mês (A receber)`).toBeCloseTo(Number(m.linha.oc_a_receber_m), 9);
          }
          // contando o ajuste (que é uma linha de mês e não tem pedidos): Σ pedidos de todos os meses + ajuste = variante (Recebido)
          const ajuste = v.meses.filter((m) => m.linha.mes === AJUSTE).reduce((s, m) => s + Number(m.linha.oc_recebido_m), 0);
          const pedidosRec = v.meses.reduce((s, m) => s + soma(m.pedidos, "oc_recebido_m"), 0);
          expect(pedidosRec + ajuste, `${cod}: Σ pedidos + ajuste = variante`).toBeCloseTo(Number(v.linha.oc_recebido_m), 9);
          // decisão A: Σ A receber dos meses = A receber da cor (e os pedidos somam o mesmo)
          expect(v.meses.reduce((x, m) => x + Number(m.linha.oc_a_receber_m), 0), `${cod}: Σ A receber dos meses = cor`).toBeCloseTo(Number(v.linha.oc_a_receber_m), 9);
          expect(v.meses.reduce((x, m) => x + soma(m.pedidos, "oc_a_receber_m"), 0), `${cod}: Σ A receber dos pedidos = cor`).toBeCloseTo(Number(v.linha.oc_a_receber_m), 9);
        }
        for (const v of sem.get(nome)!.variantes) {
          const cod = String(v.linha.codigo_variante);
          expect(soma(v.pedidos, "oc_recebido_m"), `${cod}: Σ pedidos = variante (Recebido)`).toBeCloseTo(Number(v.linha.oc_recebido_m), 9);
          expect(soma(v.pedidos, "oc_a_receber_m"), `${cod}: Σ pedidos = variante (A receber)`).toBeCloseTo(Number(v.linha.oc_a_receber_m), 9);
        }
      }
    });
  });

  it("arredondamento acumulado (112000): frações que somadas arredondam para cima (3 × 0,004) fecham EXATO com o mês e com a variante; a linha 0 · 0 (R-1 e R-3) não sai, COM e SEM mês", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const A = await artigo(c, "ITEST-TP-ARR");
      const V = await variante(c, A, "TP-ARR");
      for (const n of ["R-1", "R-2", "R-3"]) {
        await item(c, await oc(c, "recebido", n, "2025-03-10", "2025-03-20"), A, V, 0.004, 0.004);
      }
      // e 3 OCs ENCOMENDADAS (A receber = 0,004 cada): o mesmo arredondamento acumulado vale para a coluna A receber
      for (const n of ["E-1", "E-2", "E-3"]) {
        await item(c, await oc(c, "encomendado", n, "2025-03-12", null), A, V, 0.004);
      }
      const com = porCodigo(agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TP-ARR")!, "TP-ARR");
      expect(com.meses).toHaveLength(1);
      const mes = com.meses[0];
      expect([mes.linha.oc_recebido_m, mes.linha.oc_a_receber_m]).toEqual([0.01, 0.01]); // round(0,012; 2)
      // arredondar cada linha sozinha daria 0 + 0 + 0; acumulado: 0, 0,01, 0 (a ordem é a do número do pedido, mesmas datas). COM mês as linhas 0 · 0 (R-1 e R-3) NÃO saem
      // (R21): sobra só a R-2, e a soma continua igual à linha do mês
      expect(mes.pedidos.map(pp)).toEqual([{ n: "R-2", r: 0.01, p: 0 }, { n: "E-2", r: 0, p: 0.01 }]);
      expect(soma(mes.pedidos, "oc_recebido_m")).toBeCloseTo(0.01, 12);
      expect(soma(mes.pedidos, "oc_a_receber_m")).toBeCloseTo(0.01, 12);
      const sem = porCodigo(agrupa((await exporta(c, CAMPOS_PED, ["2"])).niveis["2"] ?? []).get("ITEST-TP-ARR")!, "TP-ARR");
      expect(sem.linha.oc_recebido_m).toBe(0.01);
      expect(sem.linha.oc_a_receber_m).toBe(0.01);
      expect(soma(sem.pedidos, "oc_recebido_m")).toBeCloseTo(0.01, 12);
      expect(soma(sem.pedidos, "oc_a_receber_m")).toBeCloseTo(0.01, 12);
      expect(sem.pedidos.map(pp), "SEM mês (só por pedido) a mesma regra (ajuste 2): só R-2 (Recebido) e E-2 (A receber)").toEqual([{ n: "R-2", r: 0.01, p: 0 }, { n: "E-2", r: 0, p: 0.01 }]);
    });
  });

  it("(112000) sem linha 0 · 0 de pedido: OC com item zerado não gera linha (COM e SEM mês), a soma do mês e do pedido continua fechando, e o mês só com ela some", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const A = await artigo(c, "ITEST-TP-ZERO");
      const V = await variante(c, A, "TP-ZERO");
      // mar/2025: OC-Z1 (500) e OC-Z2 (item de 0 m) — só a Z1 vira linha; abr/2025: só a OC-Z3 (item de 0 m, encomendada) — o mês inteiro some
      await item(c, await oc(c, "encomendado", "OC-Z1", "2025-03-05", null), A, V, 500);
      await item(c, await oc(c, "encomendado", "OC-Z2", "2025-03-07", null), A, V, 0);
      await item(c, await oc(c, "encomendado", "OC-Z3", "2025-04-10", null), A, V, 0);
      const com = porCodigo(agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TP-ZERO")!, "TP-ZERO");
      expect(com.meses.map((m) => ({ mes: m.linha.mes, rec: m.linha.oc_recebido_m, pend: m.linha.oc_a_receber_m, ped: m.pedidos.map(pp) }))).toEqual([
        { mes: "Março", rec: 0, pend: 500, ped: [{ n: "OC-Z1", r: 0, p: 500 }] },
      ]);
      // nenhuma linha de pedido 0 · 0 na loja inteira (COM mês)
      const todas = (await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? [];
      expect(todas.filter((l) => l._linha === "pedido" && Number(l.oc_recebido_m) === 0 && Number(l.oc_a_receber_m) === 0)).toEqual([]);
      // SEM mês (só por pedido, ajuste 2): a mesma regra — só a OC-Z1 (as zeradas não saem)
      const sem = porCodigo(agrupa((await exporta(c, CAMPOS_PED, ["2"])).niveis["2"] ?? []).get("ITEST-TP-ZERO")!, "TP-ZERO");
      expect(sem.pedidos.map(pp)).toEqual([{ n: "OC-Z1", r: 0, p: 500 }]);
    });
  });

  it("rolo derivado e item cancelado não geram linha; OC recebida com pedido e entrega no mesmo mês = 1 linha", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      const ids = await semeia(c);
      const rolo = await um<{ d: boolean }>(c, `select (rolo_origem_item_id is not null) as d from public.ocs_tecido where id = $1`, [ids.rolo]);
      expect(rolo.d, "o rolo do cenário é DERIVADO (tem item de origem)").toBe(true);
      for (const [rotulo, campos] of [["com mês", CAMPOS_PED_MES], ["sem mês", CAMPOS_PED]] as const) {
        const todas = (await exporta(c, campos, ["2"])).niveis["2"] ?? [];
        const nums = todas.filter((l) => l._linha === "pedido").map((l) => String(l.oc_numero_pedido));
        expect(nums.filter((n) => n.startsWith("ITEST-TP-R")), `${rotulo}: rolo derivado (R1/R2) não gera linha`).toEqual([]);
        expect(nums.filter((n) => n === "OC-CANC"), `${rotulo}: OC só com item cancelado não gera linha`).toEqual([]);
        const v = porCodigo(agrupa(todas).get("ITEST-TP-A")!, "TP-V");
        // o item cancelado (300) da OC-001 não entra; a OC-001 está RECEBIDA: nada "a receber" dela, nem com mês (decisão A) nem sem mês
        const oc001 = [...v.pedidos, ...v.meses.flatMap((m) => m.pedidos)].filter((l) => l.oc_numero_pedido === "OC-001");
        expect(oc001.reduce((s, l) => s + Number(l.oc_a_receber_m), 0), `${rotulo}: a receber da OC-001`).toBe(0);
        expect(oc001.reduce((s, l) => s + Number(l.oc_recebido_m), 0), `${rotulo}: recebido da OC-001 (o rolo/cancelado não somam)`).toBe(800);
      }
      // 1 linha só para a OC recebida com pedido e entrega no MESMO mês (OC-003, fev/2025)
      const vr = porCodigo(agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TP-A")!, "TP-VR");
      expect(vr.meses.flatMap((m) => m.pedidos).filter((l) => l.oc_numero_pedido === "OC-003")).toHaveLength(1);
    });
  });

  it("número: aparado ('  OC-TRIM  ' → 'OC-TRIM'), vazio/espaços/null → '(sem nº)'; ordem data_pedido, número, id (NULLS LAST) nos 2 modos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const A = await artigo(c, "ITEST-TP-ORD");
      const V = await variante(c, A, "TP-ORD");
      const mk = async (numero: string | null, dp: string | null) => item(c, await oc(c, "encomendado", numero, dp, null), A, V, 10);
      await mk("ZZ-1", "2025-01-05");
      await mk("Z-9", "2025-02-01");
      await mk("A-1", "2025-02-01");
      await mk(null, "2025-02-01");
      await mk("  OC-TRIM  ", "2025-03-01");
      await mk("   ", null);
      const sem = porCodigo(agrupa((await exporta(c, CAMPOS_PED, ["2"])).niveis["2"] ?? []).get("ITEST-TP-ORD")!, "TP-ORD");
      // data_pedido asc (null por último); no mesmo dia: número asc com o vazio por último
      expect(sem.pedidos.map((l) => l.oc_numero_pedido)).toEqual(["ZZ-1", "A-1", "Z-9", SEM_NUM, "OC-TRIM", SEM_NUM]);
      const com = porCodigo(agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TP-ORD")!, "TP-ORD");
      expect(com.meses.map((m) => ({ mes: m.linha.mes, ped: m.pedidos.map((l) => l.oc_numero_pedido) }))).toEqual([
        { mes: "Janeiro", ped: ["ZZ-1"] },
        { mes: "Fevereiro", ped: ["A-1", "Z-9", SEM_NUM] },
        { mes: "Março", ped: ["OC-TRIM"] },
        { mes: "Sem data", ped: [SEM_NUM] },
      ]);
    });
  });

  it("só Recebido ou só A receber: as linhas de pedido só levam a coluna escolhida e as somas fecham do mesmo jeito (inclusive o ajuste de rolo, só se a coluna é a do Recebido)", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      for (const col of ["oc_recebido_m", "oc_a_receber_m"] as const) {
        const outra = col === "oc_recebido_m" ? "oc_a_receber_m" : "oc_recebido_m";
        const com = (await exporta(c, ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", col], ["2"])).niveis["2"] ?? [];
        const sem = (await exporta(c, ["nome", "codigo_variante", "oc_numero_pedido", col], ["2"])).niveis["2"] ?? [];
        for (const l of [...com, ...sem]) expect(outra in l, `${col}: a coluna ${outra} não foi pedida`).toBe(false);
        const bc = agrupa(com).get("ITEST-TP-A")!;
        const bs = agrupa(sem).get("ITEST-TP-A")!;
        for (const v of bc.variantes) for (const m of v.meses) expect(soma(m.pedidos, col), `${col} com mês: Σ pedidos = mês`).toBeCloseTo(Number(m.linha[col]), 9);
        for (const v of bs.variantes) expect(soma(v.pedidos, col), `${col} sem mês: Σ pedidos = variante`).toBeCloseTo(Number(v.linha[col]), 9);
        const vd = agrupa(sem).get("ITEST-TP-D")!.variantes[0];
        // o ajuste de rolo é do Recebido: só com a coluna Recebido a linha existe (com A receber sozinho nada difere)
        expect(vd.pedidos.some((l) => l.oc_numero_pedido === AJUSTE), `${col}: ajuste de rolo sem mês`).toBe(col === "oc_recebido_m");
        expect(soma(vd.pedidos, col), `${col}: Σ pedidos (com o ajuste) = variante`).toBeCloseTo(Number(vd.linha[col]), 9);
      }
    });
  });

  it("(112000, ajuste 2) só as colunas MARCADAS decidem a linha de pedido, COM e SEM mês: só Recebido → a OC só com pedido não aparece; só A receber → a OC só recebida não aparece", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      const base = ["nome", "codigo_variante", "oc_numero_pedido"];
      const bloco = async (campos: string[]) => porCodigo(agrupa((await exporta(c, campos, ["2"])).niveis["2"] ?? []).get("ITEST-TP-A")!, "TP-V");
      // SEM mês
      const semRec = await bloco([...base, "oc_recebido_m"]);
      expect(semRec.pedidos.map((l) => [l.oc_numero_pedido, l.oc_recebido_m, "oc_a_receber_m" in l])).toEqual([["OC-001", 800, false], [SEM_NUM, 50, false]]);
      const semAr = await bloco([...base, "oc_a_receber_m"]);
      expect(semAr.pedidos.map((l) => [l.oc_numero_pedido, l.oc_a_receber_m])).toEqual([["OC-002", 500]]);
      // Σ das linhas de pedido = a linha da cor (a omitida tem Recebido 0 / A receber 0)
      expect(soma(semRec.pedidos, "oc_recebido_m")).toBe(Number(semRec.linha.oc_recebido_m)); // 800 + 50 = 850
      expect(soma(semAr.pedidos, "oc_a_receber_m")).toBe(Number(semAr.linha.oc_a_receber_m)); // 500
      // COM mês
      const comRec = await bloco(["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m"]);
      expect(comRec.meses.map((m) => [m.linha.mes, m.pedidos.map((l) => [l.oc_numero_pedido, l.oc_recebido_m])])).toEqual([
        ["Fevereiro", [["OC-001", 800]]],
        ["Abril", [[SEM_NUM, 50]]],
      ]);
      const comAr = await bloco(["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_a_receber_m"]);
      expect(comAr.meses.map((m) => [m.linha.mes, m.pedidos.map((l) => [l.oc_numero_pedido, l.oc_a_receber_m])])).toEqual([
        ["Março", [["OC-002", 500]]], // a OC-001 (jan) e a sem nº (Sem data) estão recebidas: já chegaram, não são "a receber"
      ]);
      expect(comAr.meses.reduce((x, m) => x + Number(m.linha.oc_a_receber_m), 0)).toBe(Number(comAr.linha.oc_a_receber_m)); // Σ meses = cor (500)
      // nenhuma linha (mês ou pedido) com a coluna marcada em 0, nos 2 modos
      for (const [col, campos] of [
        ["oc_recebido_m", ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m"]],
        ["oc_a_receber_m", ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_a_receber_m"]],
        ["oc_recebido_m", [...base, "oc_recebido_m"]],
        ["oc_a_receber_m", [...base, "oc_a_receber_m"]],
      ] as const) {
        const n2 = (await exporta(c, [...campos], ["2"])).niveis["2"] ?? [];
        expect(n2.filter((l) => (l._linha === "mes" || l._linha === "pedido") && Number(l[col]) === 0), `${col}: linhas de mês/pedido com a coluna marcada em 0`).toEqual([]);
      }
    });
  });

  it("data fora de 1900..2100 (pedido ou entrega) cai em 'Sem data' também nas linhas de pedido, e a soma continua batendo", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const A = await artigo(c, "ITEST-TP-FORA");
      const V = await variante(c, A, "TP-FORA");
      await item(c, await oc(c, "recebido", "OC-FORA", "0001-01-01", "9999-12-01"), A, V, 40, 40);
      await item(c, await oc(c, "recebido", "OC-NORMAL", "2025-02-10", "2025-03-05"), A, V, 10, 10);
      const com = porCodigo(agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TP-FORA")!, "TP-FORA");
      expect(com.meses.map((m) => ({ mes: m.linha.mes, ped: m.pedidos.map(pp) }))).toEqual([
        // as 2 OCs estão recebidas: nada "a receber" (o pedido de fev/2025 já chegou em mar); a OC-FORA (pedido e entrega fora do intervalo) = 1 linha no "Sem data"
        { mes: "Março", ped: [{ n: "OC-NORMAL", r: 10, p: 0 }] },
        { mes: "Sem data", ped: [{ n: "OC-FORA", r: 40, p: 0 }] },
      ]);
      const sem = porCodigo(agrupa((await exporta(c, CAMPOS_PED, ["2"])).niveis["2"] ?? []).get("ITEST-TP-FORA")!, "TP-FORA");
      expect(sem.pedidos.map(pp)).toEqual([{ n: "OC-FORA", r: 40, p: 0 }, { n: "OC-NORMAL", r: 10, p: 0 }]); // data_pedido asc: 0001 antes de 2025
      expect(soma(sem.pedidos, "oc_recebido_m")).toBe(50);
      // e uma OC ENCOMENDADA com pedido fora do intervalo cai no "Sem data" como "a receber"
      await item(c, await oc(c, "encomendado", "OC-FORA-ENC", "2101-01-01", null), A, V, 7);
      const com2 = porCodigo(agrupa((await exporta(c, CAMPOS_PED_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TP-FORA")!, "TP-FORA");
      expect(com2.meses.at(-1)!.linha.mes).toBe("Sem data");
      expect(com2.meses.at(-1)!.pedidos.map(pp)).toEqual([{ n: "OC-FORA", r: 40, p: 0 }, { n: "OC-FORA-ENC", r: 0, p: 7 }]);
      expect(com2.meses.reduce((x, m) => x + Number(m.linha.oc_a_receber_m), 0)).toBe(Number(com2.linha.oc_a_receber_m)); // 7
    });
  });

  it("gatilho: só nível 1, ou Nº do pedido sem Recebido/A receber = a coluna sai null e NÃO há linhas de pedido nem meta; catálogo aceita a chave", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const n1 = await exporta(c, ["nome", "oc_numero_pedido", "oc_recebido_m"], ["1"]);
      expect(n1.colunas).toEqual(["nome", "oc_numero_pedido", "oc_recebido_m"]);
      for (const l of n1.niveis["1"] ?? []) {
        expect(l.oc_numero_pedido).toBeNull();
        expect("_linha" in l || "_tipo" in l, "nível 1 sem nível 2 não tem meta").toBe(false);
      }
      const semMov = await exporta(c, ["nome", "codigo_variante", "oc_numero_pedido", "oc_pedido_m"], ["2"]);
      for (const l of semMov.niveis["2"] ?? []) {
        expect(l.oc_numero_pedido).toBeNull();
        expect("_linha" in l || "_tipo" in l, "sem Recebido/A receber não há gatilho").toBe(false);
      }
      expect((semMov.niveis["2"] ?? []).length).toBeGreaterThan(0);
      // níveis 1+2 com o gatilho: o nível 1 também ganha a meta (`artigo`) e continua sem linhas de pedido nem Nº do pedido
      const ambos = await exporta(c, CAMPOS_PED, ["1", "2"]);
      for (const l of ambos.niveis["1"] ?? []) expect([l._linha, l.oc_numero_pedido]).toEqual(["artigo", null]);
      expect((ambos.niveis["2"] ?? []).some((l) => l._linha === "pedido")).toBe(true);
    });
  });

  it("catálogo: `oc_numero_pedido` é a ÚLTIMA das 30 chaves (sem comentário dentro do array); as 29 de antes na mesma ordem", async () => {
    await withTx(async (c) => {
      await aplicaTecmes(c);
      await voltaEntradaExportSePreciso(c); // sob ENTRADA_TXN=1 a 260000 (+5 chaves da Entrada, por cima) sai antes: este caso lê o catálogo da 111000
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure) as d`)).d;
      const m = def.match(/v_catalogo constant text\[\] := ARRAY\[([^\]]*)\];/);
      expect(m, "v_catalogo nao encontrado no corpo vivo").toBeTruthy();
      expect(m![1], "comentario dentro do v_catalogo quebraria o anti-drift do lado TS").not.toMatch(/--/);
      const chaves = [...m![1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
      expect(chaves).toHaveLength(30);
      expect(chaves.at(-1)).toBe("oc_numero_pedido");
      expect(chaves[28]).toBe("oc_ultima_entrega");
      expect(chaves.indexOf("tipo")).toBe(13);
      expect(new Set(chaves).size).toBe(30);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------------------
  // SEM o gatilho de pedido = idêntico ao core da 110000 (tecido por mês), nas 6 lojas reais
  // ---------------------------------------------------------------------------------------------------------------------------
  it("sem o gatilho de pedido = idêntico ao DEPOIS da 110000 (6 lojas reais × combinações, inclusive o modo por mês; 111000_down aplicado em SAVEPOINT)", async () => {
    const CAD = ["nome", "unidade", "composicao", "rendimento", "ncm", "preco", "preco_por_metro", "largura", "fornecedor", "mes", "ano", "categorias",
      "subcategoria_tecido", "tipo", "cor_base", "cor_apelido", "codigo_variante"];
    const MOV = ["oc_pedido_m", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
      "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega"];
    const COMBOS: { rotulo: string; campos: string[]; niveis: string[] }[] = [
      { rotulo: "n1 cadastro+12 mov", campos: [...CAD, ...MOV], niveis: ["1"] },
      { rotulo: "n2 cadastro+12 mov (modo por mês da 110000: mes+ano+recebido)", campos: [...CAD, ...MOV], niveis: ["2"] },
      { rotulo: "n1+n2 cadastro+12 mov (modo por mês)", campos: [...CAD, ...MOV], niveis: ["1", "2"] },
      { rotulo: "n2 modo por mês enxuto", campos: ["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "cor_base"], niveis: ["2"] },
      { rotulo: "n2 modo por mês só A receber", campos: ["nome", "codigo_variante", "mes", "ano", "oc_a_receber_m"], niveis: ["2"] },
      { rotulo: "n2 sem mes/ano + mov", campos: ["nome", "cor_base", "tipo", ...MOV], niveis: ["2"] },
      { rotulo: "n2 mes+ano+oc_pedido_m (sem recebido/a receber)", campos: ["nome", "codigo_variante", "mes", "ano", "oc_pedido_m", "oc_qtd"], niveis: ["2"] },
    ];
    const PEDIDO = [
      { rotulo: "(a) com mês", campos: ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"] },
      { rotulo: "(b) sem mês", campos: ["nome", "codigo_variante", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"] },
    ];
    for (const [rotulo, tenant] of LOJAS_VARREDURA) {
      await withTx(async (c) => {
        await aplicaTecmes(c);
        await voltaAjustesSePreciso(c); // a 112000 (por cima da 111000) muda o modo por mês: esta prova é 111000 × 110000, com o core no texto da 111000
        expect(TECMES_MD5_DEPOIS_PEDIDO, "o helper tem de conhecer o md5 DEPOIS da 111000").not.toBeNull();
        expect((await um<{ m: string }>(c, `select md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m`)).m, "a 111000 tem de estar viva").toBe(TECMES_MD5_DEPOIS_PEDIDO);
        const roda = async () => {
          const out: Ret[] = [];
          for (const cb of COMBOS) out.push(await core(c, tenant, cb.campos, cb.niveis));
          return out;
        };
        const depois = await roda();
        const comPedido = await Promise.all(PEDIDO.map((p) => core(c, tenant, p.campos, ["2"])));
        await c.query("SAVEPOINT tp_antes");
        let antes: Ret[];
        const rejeita: string[] = [];
        try {
          await aplicarArquivo(c, TECMES_DOWN_PEDIDO); // SÓ o inverso da 111000: o core volta ao DEPOIS da 110000 (não à a9b86fc2)
          await zeraTravas(c);
          expect((await um<{ m: string }>(c, `select md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m`)).m).toBe(TECMES_MD5_DEPOIS);
          antes = await roda();
          for (const p of PEDIDO) {
            await c.query("SAVEPOINT tp_rej");
            try {
              await core(c, tenant, p.campos, ["2"]);
              rejeita.push("PASSOU");
            } catch (e) {
              rejeita.push(String((e as Error).message));
            } finally {
              await c.query("ROLLBACK TO SAVEPOINT tp_rej");
              await c.query("RELEASE SAVEPOINT tp_rej");
            }
          }
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tp_antes"); // devolve o DEPOIS da 111000
          await c.query("RELEASE SAVEPOINT tp_antes");
          await zeraTravas(c);
        }
        expect(await tecmesViva(c)).toBe(true);
        const nArtigos = Number((await um<{ n: string }>(c, `select count(*)::text as n from public.artigos where tenant_id = $1`, [tenant])).n);
        COMBOS.forEach((cb, i) => {
          expect(depois[i], `${rotulo} — ${cb.rotulo}`).toEqual(antes[i]);
          if (nArtigos > 0) for (const nivel of cb.niveis) expect((depois[i].niveis[nivel] ?? []).length, `${rotulo} — ${cb.rotulo}: nível ${nivel} tem linhas`).toBeGreaterThan(0);
        });
        // contraprova (a comparação não é vácua): a chave `oc_numero_pedido` NÃO existia na 110000 e com o gatilho o DEPOIS tem linhas de pedido
        for (const e of rejeita) expect(e).toMatch(/exportar_campo_invalido: oc_numero_pedido/);
        const temOc = Number((await um<{ n: string }>(c,
          `select count(*)::text as n from public.ocs_tecido o join public.ocs_tecido_itens it on it.oc_tecido_id = o.id where o.tenant_id = $1 and it.variante_tecido_id is not null`, [tenant])).n) > 0;
        if (temOc) {
          for (const [i, p] of PEDIDO.entries()) {
            expect((comPedido[i].niveis["2"] ?? []).some((l) => l._linha === "pedido"), `${rotulo} — ${p.rotulo}: a loja tem OC e tem de gerar linhas de pedido`).toBe(true);
          }
        }
      });
    }
  }, 600_000);

  // ---------------------------------------------------------------------------------------------------------------------------
  // Varredura nas 6 lojas reais: invariantes + ORÁCULO independente (JS sobre consultas cruas das OCs)
  // ---------------------------------------------------------------------------------------------------------------------------
  const NOMES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  type OcO = { vid: string; oc: string; status: string; dp: string | null; de: string | null; num: string | null; pedida: number; rec: number };
  const noIntervalo = (d: string | null) => d !== null && d >= "1900-01-01" && d <= "2100-12-31";
  const baldeDe = (d: string | null) => (noIntervalo(d) ? d!.slice(0, 7) : "sem");

  /** ORÁCULO: por (variante, OC) — itens não cancelados de OC que NÃO é rolo derivado; pedida (kg→m); recebido (COALESCE(recebida, 0 se reposição, pedida), kg→m) só de OC 'recebido'. */
  async function oraculoOcs(c: Client, tenant: string): Promise<Map<string, OcO[]>> {
    const itens = (await c.query(
      `select it.id, it.oc_tecido_id as oc, o.status, o.data_pedido::text as dp, o.data_entrega::text as de, nullif(btrim(o.numero_pedido), '') as num,
              coalesce(o.is_rolo, false) as rolo, o.rolo_origem_item_id as origem, it.variante_tecido_id as vid, coalesce(it.cancelado, false) as canc,
              coalesce(it.quantidade_pedida, 0)::float8 as pedida, it.quantidade_recebida::float8 as recebida, (it.substitui_item_id is not null) as repos,
              a.unidade_medida as unidade, coalesce(a.rendimento, 0)::float8 as rend
         from public.ocs_tecido_itens it
         join public.ocs_tecido o on o.id = it.oc_tecido_id and o.tenant_id = $1
         join public.variantes_tecido vt on vt.id = it.variante_tecido_id and vt.tenant_id = $1
         left join public.artigos a on a.id = it.artigo_id and a.tenant_id = $1`, [tenant])).rows;
    const porId = new Map<string, any>(itens.map((i: any) => [i.id, i]));
    const baixas = (await c.query(
      `select b.rolo_id, b.oc_tecido_item_id as item from public.estoque_tecido_baixas b where b.origem = 'separacao_rolo' and b.rolo_id is not null`)).rows;
    const derivado = new Set<string>();
    for (const i of itens) if (i.rolo && i.origem) derivado.add(i.oc);
    for (const b of baixas) {
      const o = porId.get(b.item);
      if (o && !o.canc && o.status === "recebido") derivado.add(b.rolo_id);
    }
    const metros = (q: number, i: any) => (i.unidade === "kg" ? q * i.rend : q);
    const mapa = new Map<string, Map<string, OcO>>();
    for (const i of itens) {
      if (i.canc) continue;
      // decisão A: o "A receber" (OC 'encomendado') NÃO tira o rolo derivado (o `prev_receb_m` da cor também não); o Recebido (OC 'recebido') tira
      const der = derivado.has(i.oc);
      if (der && i.status !== "encomendado") continue;
      const porOc = mapa.get(i.vid) ?? new Map<string, OcO>();
      mapa.set(i.vid, porOc);
      const o = porOc.get(i.oc) ?? { vid: i.vid, oc: i.oc, status: i.status, dp: i.dp, de: i.de, num: i.num, pedida: 0, rec: 0 };
      porOc.set(i.oc, o);
      o.pedida += metros(i.pedida, i);
      if (i.status === "recebido" && !der) o.rec += metros(i.recebida ?? (i.repos ? 0 : i.pedida), i);
    }
    const out = new Map<string, OcO[]>();
    for (const [vid, m] of mapa) out.set(vid, [...m.values()]);
    return out;
  }
  const cmp = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1); // NULLS LAST
  /** (b) esperado por variante: uma linha por OC; Recebido se 'recebido', A receber se 'encomendado'; ordem data_pedido, número, id (NULLS LAST). */
  function esperadoSemMes(ocs: OcO[] | undefined) {
    return [...(ocs ?? [])].sort((x, y) => cmp(x.dp, y.dp) || cmp(x.num, y.num) || cmp(x.oc, y.oc))
      .map((o) => ({ n: o.num ?? SEM_NUM, r: o.status === "recebido" ? o.rec : 0, p: o.status === "encomendado" ? o.pedida : 0 }));
  }
  /** (a) esperado por variante: linhas (balde do mês, OC) — A receber = pedida no balde do data_pedido; Recebido = recebido no balde da data_entrega (OC recebida). */
  function esperadoComMes(ocs: OcO[] | undefined) {
    const linhas = new Map<string, { b: string; o: OcO; r: number; p: number }>();
    const cel = (b: string, o: OcO) => {
      const k = `${b}|${o.oc}`;
      const x = linhas.get(k) ?? { b, o, r: 0, p: 0 };
      linhas.set(k, x);
      return x;
    };
    for (const o of ocs ?? []) {
      if (o.status === "encomendado") cel(baldeDe(o.dp), o).p += o.pedida; // decisão A: só o que FALTA chegar entra no A receber do mês do pedido
      if (o.status === "recebido") cel(baldeDe(o.de), o).r += o.rec;
    }
    const rank = (b: string) => (b === "sem" ? "9999-99" : b);
    return [...linhas.values()].sort((x, y) => cmp(rank(x.b), rank(y.b)) || cmp(x.o.dp, y.o.dp) || cmp(x.o.num, y.o.num) || cmp(x.o.oc, y.o.oc))
      .map((x) => ({ b: x.b, n: x.o.num ?? SEM_NUM, r: x.r, p: x.p }));
  }
  /**
   * (112000) O servidor NUNCA mostra a linha de pedido COM mês 0 · 0 (valores arredondados). O oráculo é exato e lista as células zeradas: as obtidas têm de ser uma
   * SUBSEQUÊNCIA das esperadas (mesma ordem e valores ±0,0101) e toda esperada que faltou vale ~0. Devolve a 1ª divergência (ou null).
   */
  function confereComMes(esp: ReturnType<typeof esperadoComMes>, got: { b: string; n: string; r: number; p: number }[]): string | null {
    let i = 0;
    for (const e of esp) {
      const g = got[i];
      if (g && g.b === e.b && g.n === e.n && Math.abs(e.r - g.r) <= 0.0101 && Math.abs(e.p - g.p) <= 0.0101) { i++; continue; }
      if (Math.abs(e.r) > 0.0101 || Math.abs(e.p) > 0.0101) return `esperada ${JSON.stringify(e)} faltou/divergiu (obtida ${JSON.stringify(g)})`;
    }
    return i === got.length ? null : `${got.length - i} linha(s) obtida(s) a mais: ${JSON.stringify(got.slice(i))}`;
  }
  /** (ajuste 2) Igual a `confereComMes`, para o modo SEM mês (a chave é só o número): o servidor também omite a OC 0 · 0 aqui. */
  function confereSemMes(esp: ReturnType<typeof esperadoSemMes>, got: { n: string; r: number; p: number }[]): string | null {
    let i = 0;
    for (const e of esp) {
      const g = got[i];
      if (g && g.n === e.n && Math.abs(e.r - g.r) <= 0.0101 && Math.abs(e.p - g.p) <= 0.0101) { i++; continue; }
      if (Math.abs(e.r) > 0.0101 || Math.abs(e.p) > 0.0101) return `esperada ${JSON.stringify(e)} faltou/divergiu (obtida ${JSON.stringify(g)})`;
    }
    return i === got.length ? null : `${got.length - i} linha(s) obtida(s) a mais: ${JSON.stringify(got.slice(i))}`;
  }
  const baldeDoMes = (m: Linha) => (m.mes === "Sem data" ? "sem" : `${m.ano}-${String(NOMES_PT.indexOf(String(m.mes)) + 1).padStart(2, "0")}`);

  for (const [rotulo, tenant] of LOJAS_VARREDURA) {
    it(`varredura (112000) ${rotulo}: Σ pedidos = mês = variante (os 2 modos, com o ajuste), sem linha 0 · 0 COM mês, e cada linha de pedido = oráculo independente (JS sobre as OCs)`, async () => {
      await withTx(async (c) => {
        await aplicaTecaj(c);
        const orc = await oraculoOcs(c, tenant);
        const arts = (modo: "com" | "sem") => c.query<{ id: string; nome: string }>(
          modo === "sem"
            ? `select a.id, a.nome::text as nome from public.artigos a where a.tenant_id = $1 order by a.nome, a.id`
            : `with uso as (
                 select mt.artigo_id, mt.tipo, count(*) as n from public.modelo_tecidos mt join public.modelos mo on mo.id = mt.modelo_id and mo.tenant_id = $1
                  group by mt.artigo_id, mt.tipo
               ), melhor as (
                 select distinct on (artigo_id) artigo_id, tipo from uso order by artigo_id, n desc, case tipo when 'tecido' then 1 when 'forro' then 2 else 3 end
               )
               select a.id, a.nome::text as nome
                 from public.artigos a left join melhor m on m.artigo_id = a.id
                where a.tenant_id = $1
                order by case m.tipo when 'tecido' then 1 when 'forro' then 2 when 'entretela' then 3 else 4 end,
                         (select string_agg(distinct ct.nome::text, ' | ' order by ct.nome::text)
                            from public.artigo_categorias_tecido act join public.categorias_tecido ct on ct.id = act.categoria_tecido_id and ct.tenant_id = a.tenant_id
                           where act.artigo_id = a.id) nulls last,
                         (select string_agg(distinct st.nome::text, ' | ' order by st.nome::text)
                            from public.artigo_categorias_tecido act join public.subcategorias_tecido st on st.id = act.subcategoria_tecido_id and st.tenant_id = a.tenant_id
                           where act.artigo_id = a.id) nulls last,
                         a.nome, a.id`, [tenant]).then((r) => r.rows);
        const vars = (await c.query<{ id: string; artigo_id: string }>(
          `select vt.id, vt.artigo_id
             from public.variantes_tecido vt
             left join public.cores co on co.id = vt.cor_id and co.tenant_id = $1
             left join public.cores_apelido ap on ap.id = vt.cor_apelido_id and ap.tenant_id = $1
            where vt.tenant_id = $1 order by co.nome nulls last, ap.nome nulls last, vt.created_at, vt.id`, [tenant])).rows;
        const varsDoArtigo = new Map<string, string[]>();
        for (const v of vars) varsDoArtigo.set(v.artigo_id, [...(varsDoArtigo.get(v.artigo_id) ?? []), v.id]);

        /** Percorre o nível 2 na ordem esperada (artigo → variantes → linhas de mês/pedido) e devolve o bloco de cada variante por id. */
        const percorre = (n2: Linha[], ordem: { id: string; nome: string }[], falhas: string[]): Map<string, VarB> => {
          const out = new Map<string, VarB>();
          let pos = 0;
          for (const a of ordem) {
            const pai = n2[pos++];
            if (!pai || pai._linha !== "artigo") { falhas.push(`pos ${pos - 1}: esperado artigo ${a.nome}, veio ${String(pai?._linha)}`); return out; }
            for (const vid of varsDoArtigo.get(a.id) ?? []) {
              const linha = n2[pos++];
              if (!linha || linha._linha !== "variante") { falhas.push(`pos ${pos - 1}: esperada a variante ${vid}, veio ${String(linha?._linha)}`); return out; }
              const v: VarB = { linha, meses: [], pedidos: [] };
              while (n2[pos] && (n2[pos]._linha === "mes" || n2[pos]._linha === "pedido")) {
                const l = n2[pos++];
                if (l._linha === "mes") v.meses.push({ linha: l, pedidos: [] });
                else if (v.meses.length > 0) v.meses[v.meses.length - 1].pedidos.push(l);
                else v.pedidos.push(l);
              }
              out.set(vid, v);
            }
          }
          if (pos !== n2.length) falhas.push(`${n2.length - pos} linha(s) sobrando depois do último artigo`);
          return out;
        };
        const falhasOrdem: string[] = [];
        const falhasSoma: string[] = [];
        const falhasOraculo: string[] = [];
        let linhasCom = 0;
        let linhasSem = 0;
        let ajustesSem = 0;
        const ajustesCom: string[] = [];

        // ---- (b) SEM mês ----
        const rSem = await core(c, tenant, CAMPOS_PED, ["2"]);
        const varsSem = percorre(rSem.niveis["2"] ?? [], await arts("sem"), falhasOrdem);
        for (const [vid, v] of varsSem) {
          const nome = `${String(v.linha.nome)}/${String(v.linha.codigo_variante)} (${vid})`;
          // invariante: Σ pedidos (com o ajuste) = a linha da variante, Recebido e A receber
          if (Math.abs(soma(v.pedidos, "oc_recebido_m") - Number(v.linha.oc_recebido_m)) > 1e-6) falhasSoma.push(`(b) ${nome}: Σ Recebido ${soma(v.pedidos, "oc_recebido_m")} ≠ variante ${String(v.linha.oc_recebido_m)}`);
          if (Math.abs(soma(v.pedidos, "oc_a_receber_m") - Number(v.linha.oc_a_receber_m)) > 1e-6) falhasSoma.push(`(b) ${nome}: Σ A receber ${soma(v.pedidos, "oc_a_receber_m")} ≠ variante ${String(v.linha.oc_a_receber_m)}`);
          // oráculo: as linhas de OC (sem o ajuste, que é a última e só existe com rolo inconsistente) conferem 1 a 1
          const ajuste = v.pedidos.filter((l) => l.oc_numero_pedido === AJUSTE);
          if (ajuste.length > 1 || (ajuste.length === 1 && v.pedidos.at(-1) !== ajuste[0])) falhasOraculo.push(`(b) ${nome}: ajuste fora de lugar`);
          ajustesSem += ajuste.length;
          const got = v.pedidos.filter((l) => l.oc_numero_pedido !== AJUSTE).map(pp);
          const esp = esperadoSemMes(orc.get(vid));
          const dif = confereSemMes(esp, got.map((g) => ({ n: String(g.n), r: Number(g.r), p: Number(g.p) })));
          if (dif) falhasOraculo.push(`(b) ${nome}: ${dif}`);
          for (const g of got) if (Number(g.r) === 0 && Number(g.p) === 0) falhasOraculo.push(`(b) ${nome}: linha de pedido 0 · 0 (${String(g.n)})`);
          linhasSem += got.length;
        }

        // ---- (a) COM mês ----
        const rCom = await core(c, tenant, CAMPOS_PED_MES, ["2"]);
        const varsCom = percorre(rCom.niveis["2"] ?? [], await arts("com"), falhasOrdem);
        for (const [vid, v] of varsCom) {
          const nome = `${String(v.linha.nome)}/${String(v.linha.codigo_variante)} (${vid})`;
          for (const m of v.meses) {
            if (m.linha.mes === AJUSTE) {
              ajustesCom.push(`${nome}: +${String(m.linha.oc_recebido_m)}`);
              if (m.pedidos.length) falhasSoma.push(`(a) ${nome}: a linha 'Ajuste de rolo' não pode ter pedidos`);
              continue;
            }
            // invariante: Σ pedidos do mês = a linha do mês, EXATO (arredondamento acumulado)
            if (Math.abs(soma(m.pedidos, "oc_recebido_m") - Number(m.linha.oc_recebido_m)) > 1e-6) falhasSoma.push(`(a) ${nome} ${String(m.linha.mes)}/${String(m.linha.ano)}: Σ Recebido ${soma(m.pedidos, "oc_recebido_m")} ≠ mês ${String(m.linha.oc_recebido_m)}`);
            if (Math.abs(soma(m.pedidos, "oc_a_receber_m") - Number(m.linha.oc_a_receber_m)) > 1e-6) falhasSoma.push(`(a) ${nome} ${String(m.linha.mes)}/${String(m.linha.ano)}: Σ A receber ${soma(m.pedidos, "oc_a_receber_m")} ≠ mês ${String(m.linha.oc_a_receber_m)}`);
          }
          // Σ pedidos de todos os meses + ajuste = a linha da variante (Recebido)
          // decisão A: Σ A receber dos meses (+ "Sem data") = A receber da cor, e Σ A receber dos pedidos = o mesmo
          const arMeses = v.meses.reduce((x, m) => x + Number(m.linha.oc_a_receber_m), 0);
          const arPedidos = v.meses.reduce((x, m) => x + soma(m.pedidos, "oc_a_receber_m"), 0);
          if (Math.abs(arMeses - Number(v.linha.oc_a_receber_m)) > 1e-6) falhasSoma.push(`(a) ${nome}: Σ A receber dos meses ${arMeses} ≠ cor ${String(v.linha.oc_a_receber_m)}`);
          if (Math.abs(arPedidos - Number(v.linha.oc_a_receber_m)) > 1e-6) falhasSoma.push(`(a) ${nome}: Σ A receber dos pedidos ${arPedidos} ≠ cor ${String(v.linha.oc_a_receber_m)}`);
          const aj = v.meses.filter((m) => m.linha.mes === AJUSTE).reduce((s, m) => s + Number(m.linha.oc_recebido_m), 0);
          const ped = v.meses.reduce((s, m) => s + soma(m.pedidos, "oc_recebido_m"), 0);
          if (Math.abs(ped + aj - Number(v.linha.oc_recebido_m)) > 1e-6) falhasSoma.push(`(a) ${nome}: Σ pedidos ${ped} + ajuste ${aj} ≠ variante ${String(v.linha.oc_recebido_m)}`);
          // oráculo: (balde do mês, número, Recebido, A receber) na ordem
          const got = v.meses.filter((m) => m.linha.mes !== AJUSTE).flatMap((m) => m.pedidos.map((l) => ({ b: baldeDoMes(m.linha), n: l.oc_numero_pedido, r: Number(l.oc_recebido_m), p: Number(l.oc_a_receber_m) })));
          const esp = esperadoComMes(orc.get(vid));
          const dif = confereComMes(esp, got);
          if (dif) falhasOraculo.push(`(a) ${nome}: ${dif}`);
          for (const g of got) if (g.r === 0 && g.p === 0) falhasOraculo.push(`(a) ${nome}: linha de pedido 0 · 0 (${g.n} em ${g.b})`);
          linhasCom += got.length;
        }
        // resumo por loja (aparece na saída do vitest; vai para o relatório)
        console.info(`PEDIDO ${rotulo}: ${vars.length} variantes; linhas de pedido: ${linhasCom} com mês, ${linhasSem} sem mês; ajuste(s) de rolo: ${ajustesCom.length} com mês${ajustesCom.length ? ` [${ajustesCom.join("; ")}]` : ""}, ${ajustesSem} sem mês`);
        expect(falhasOrdem, `${rotulo}: ordem das linhas`).toEqual([]);
        expect(falhasSoma.slice(0, 5), `${rotulo}: Σ pedidos ≠ mês/variante (${falhasSoma.length})`).toEqual([]);
        expect(falhasOraculo.slice(0, 3), `${rotulo}: linhas de pedido fora do oráculo (${falhasOraculo.length})`).toEqual([]);
        // coerência entre os 2 modos: o ajuste só nasce quando o rolo derivado não fecha, e nas mesmas variantes nos dois
        expect(ajustesSem, `${rotulo}: nº de ajustes sem mês = com mês`).toBe(ajustesCom.length);
        // a prova não é vácua: loja com OC (fora rolo derivado) gera linhas de pedido
        if (orc.size > 0) {
          expect(linhasCom, `${rotulo}: linhas de pedido com mês`).toBeGreaterThan(0);
          expect(linhasSem, `${rotulo}: linhas de pedido sem mês`).toBeGreaterThan(0);
        }
      });
    }, 240_000);
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  // O ARQUIVO: md5, ACL, idempotência, _down, guardas, só catálogo
  // ---------------------------------------------------------------------------------------------------------------------------
  it("md5: o ANTES da 111000 = o DEPOIS da 110000; a ida leva ao DEPOIS da 111000, o `_down` devolve o texto da 110000 e a ACL é a mesma; idempotente", async () => {
    await withTx(async (c) => {
      const md5 = async () => (await um<{ m: string }>(c, `select md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m`)).m;
      const acl = async () => (await um<{ a: string }>(c, `select proacl::text as a from pg_proc where oid = '${TECMES_SIG_CORE}'::regprocedure`)).a;
      try {
        expect(TECMES_MD5_DEPOIS_PEDIDO, "md5 DEPOIS da 111000 no helper").toMatch(/^[0-9a-f]{32}$/);
        await voltaTecmesSePreciso(c);
        expect(await md5(), "ANTES de tudo (a9b86fc2)").toBe(TECMES_MD5_ANTES);
        await aplicarArquivo(c, TECMES_MIG);
        expect(await md5(), "DEPOIS da 110000 = ANTES da 111000").toBe(TECMES_MD5_DEPOIS);
        const aclAntes = await acl();
        await aplicarArquivo(c, TECMES_MIG_PEDIDO);
        expect(await md5(), "DEPOIS da 111000").toBe(TECMES_MD5_DEPOIS_PEDIDO);
        expect(await md5()).not.toBe(TECMES_MD5_DEPOIS);
        expect(await acl(), "ACL preservada na ida").toBe(aclAntes);
        await aplicarArquivo(c, TECMES_MIG_PEDIDO); // idempotente
        expect(await md5()).toBe(TECMES_MD5_DEPOIS_PEDIDO);
        await aplicarArquivo(c, TECMES_DOWN_PEDIDO);
        expect(await md5(), "_down da 111000 devolve o DEPOIS da 110000 (2790ed75)").toBe(TECMES_MD5_DEPOIS);
        expect(await acl(), "ACL preservada na volta").toBe(aclAntes);
        await aplicarArquivo(c, TECMES_DOWN_PEDIDO); // idempotente (no-op)
        expect(await md5()).toBe(TECMES_MD5_DEPOIS);
        await aplicarArquivo(c, TECMES_MIG_PEDIDO);
        expect(await md5(), "ida de novo = mesmo texto").toBe(TECMES_MD5_DEPOIS_PEDIDO);
        // LIFO completo: 111000_down → 110000_down → a9b86fc2
        await aplicarArquivo(c, TECMES_DOWN_PEDIDO);
        await aplicarArquivo(c, TECMES_DOWN);
        expect(await md5(), "110000_down depois da 111000_down = a9b86fc2").toBe(TECMES_MD5_ANTES);
      } finally {
        await zeraTravas(c);
      }
    });
  });

  it("LIFO: com a 111000 viva, o `110000_down` e a ida da 110000 RECUSAM (nada muda); a ida da 111000 recusa o core de antes da 110000 e texto adulterado", async () => {
    await withTx(async (c) => {
      await aplicaTecmes(c);
      await voltaAjustesSePreciso(c); // com a 112000 viva o core NÃO é o da 111000 (e as 2 recusas abaixo seriam as da 112000)
      const md5 = async () => (await um<{ m: string }>(c, `select md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m`)).m;
      expect(await md5()).toBe(TECMES_MD5_DEPOIS_PEDIDO);
      expect(await tenta(c, TECMES_DOWN), "110000_down com a 111000 viva").toMatch(/tecmes_down: .*texto inesperado/);
      expect(await tenta(c, TECMES_MIG), "110000 (ida) com a 111000 viva").toMatch(/tecmes_dep: .*texto inesperado/);
      expect(await md5(), "nada mudou").toBe(TECMES_MD5_DEPOIS_PEDIDO);
      // texto adulterado: a ida e o _down da 111000 recusam
      const adulterado = `CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer)
        RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT '{}'::jsonb $$`;
      for (const [arquivo, re] of [[TECMES_MIG_PEDIDO, /tecped_dep: .*texto inesperado/], [TECMES_DOWN_PEDIDO, /tecped_down: .*texto inesperado/]] as const) {
        await c.query("SAVEPOINT tp_ext");
        try {
          await c.query(adulterado);
          expect(await tenta(c, arquivo), arquivo).toMatch(re);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tp_ext");
          await c.query("RELEASE SAVEPOINT tp_ext");
        }
      }
      // a 111000 NÃO roda sobre o core de antes da 110000 (a9b86fc2)
      await voltaTecmesSePreciso(c);
      expect(await md5()).toBe(TECMES_MD5_ANTES);
      expect(await tenta(c, TECMES_MIG_PEDIDO), "111000 (ida) sobre a9b86fc2").toMatch(/tecped_dep: .*texto inesperado/);
    });
  });

  it("ACL do _core: só service_role (REVOKE dos 3), DEFINER STABLE search_path=public, 1 só assinatura; wrapper exportar_tecidos intocado (d7f4b182…)", async () => {
    await withTx(async (c) => {
      await aplicaTecmes(c);
      await voltaAjustesSePreciso(c); // o md5 abaixo é o da 111000 (o da 112000 é conferido em export-tecido-mes-ajustes.test.ts)
      const r = await um<{ anon: boolean; auth: boolean; pub: boolean; svc: boolean; acl: string; sd: boolean; vol: string; cfg: string; m: string; n: string }>(c,
        `select has_function_privilege('anon', '${TECMES_SIG_CORE}', 'EXECUTE') as anon,
                has_function_privilege('authenticated', '${TECMES_SIG_CORE}', 'EXECUTE') as auth,
                exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                         where p.oid = '${TECMES_SIG_CORE}'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub,
                has_function_privilege('service_role', '${TECMES_SIG_CORE}', 'EXECUTE') as svc,
                (select p.proacl::text from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as acl,
                (select p.prosecdef from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as sd,
                (select p.provolatile::text from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as vol,
                (select p.proconfig::text from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as cfg,
                md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m,
                (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = '_exportar_tecidos_core')::text as n`);
      expect({ anon: r.anon, auth: r.auth, pub: r.pub, svc: r.svc }).toEqual({ anon: false, auth: false, pub: false, svc: true });
      expect(r.acl).toBe("{postgres=X/postgres,service_role=X/postgres}");
      expect(r.sd).toBe(true);
      expect(r.vol).toBe("s");
      expect(r.cfg).toBe("{search_path=public}");
      expect(r.n, "uma só assinatura do core").toBe("1");
      expect(r.m).toBe(TECMES_MD5_DEPOIS_PEDIDO);
      const w = await um<{ d: string; m: string }>(c,
        `select pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure) as d,
                md5(pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure)) as m`);
      expect(w.m.startsWith(TECMES_MD5_WRAPPER_PREFIXO), `wrapper md5 ${w.m}`).toBe(true);
      expect(w.d).toContain("public._exportar_tecidos_core(v_tenant, _categoria, _campos, _niveis, _limite)");
      // quem executa de verdade: o authenticated NÃO chama o core direto (só pelo wrapper)
      await comoUsuario(c, USER_TESTE);
      await c.query("SAVEPOINT tp_acl");
      let msg = "PASSOU";
      try {
        await c.query("SET LOCAL ROLE authenticated");
        await c.query(`select public._exportar_tecidos_core($1::uuid, null, array['nome'], array['1'], null)`, [T]);
      } catch (e) {
        msg = String((e as Error).message);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tp_acl");
        await c.query("RELEASE SAVEPOINT tp_acl");
      }
      expect(msg).toMatch(/permission denied/);
    });
  });

  it("trava: só catálogo — a ida e o _down da 111000 não tomam nenhuma trava de relação de public (diferença de pg_locks)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await aplicaTecmes(c); // a 110000 e a 111000 vivas: a medição é do _down e da ida DA 111000, de verdade
      await voltaAjustesSePreciso(c); // (com a 112000 por cima o 111000_down recusa)
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode
               FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      try {
        const antes = new Set((await travas()).map(chave));
        try {
          await aplicarArquivo(c, TECMES_DOWN_PEDIDO); // DEPOIS da 111000 -> DEPOIS da 110000
          await aplicarArquivo(c, TECMES_MIG_PEDIDO); // e a ida DE VERDADE
          await aplicarArquivo(c, TECMES_DOWN_PEDIDO);
          await aplicarArquivo(c, TECMES_MIG_PEDIDO);
        } finally {
          await zeraTravas(c);
        }
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
      }
      expect(novas.filter((t) => t.nsp !== "pg_catalog" && t.nsp !== "pg_toast")).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock" && t.nsp !== "pg_catalog")).toEqual([]);
    }, 120_000);
  });

  it("a ida recusa a dependência `_estoque_tecido_core` sem as colunas de CQ (herdada da 110000)", async () => {
    await withTx(async (c) => {
      await voltaTecmesSePreciso(c);
      await aplicarArquivo(c, TECMES_MIG); // só a 110000: o ANTES da 111000
      await zeraTravas(c);
      await c.query(`DROP FUNCTION public._estoque_tecido_core(uuid)`);
      await c.query(`CREATE FUNCTION public._estoque_tecido_core(_tenant uuid) RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid) LANGUAGE sql AS $$ SELECT NULL::uuid, NULL::uuid WHERE false $$`);
      expect(await tenta(c, TECMES_MIG_PEDIDO)).toMatch(/tecped_dep: .*_estoque_tecido_core/);
    });
  });
});
