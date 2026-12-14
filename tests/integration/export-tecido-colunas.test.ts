// Exportar dados > Tecido: 12 colunas novas de OC / estoque / CQ / compras no _exportar_tecidos_core (nivel 1 = total do ARTIGO,
// nivel 2 = por VARIANTE). Migration 20261226110000_export_tecido_colunas (Task 2 do plano
// docs/superpowers/plans/2026-12-08-export-tecido-colunas.md). Roda SO na copia local (DDL/migration nunca em producao).
// O teste PRESSUPOE a migration ja aplicada na copia (psql -v ON_ERROR_STOP=1 -f ...): NAO aplica a ida dentro da txn
// (\i/COMMIT vazaria). Tudo que ele semeia (artigos/variantes/OCs/baixas/rolo da Loja Teste) fica dentro da txn revertida (withTx).
//
// Regra (inv. #4, nada de conta nova): a-receber/recebido/estoque/CQ vem do `_estoque_tecido_core` (a MESMA fonte da tela de Estoque);
// so pedido / cancelado / no de OCs / ultima entrega sao um sub-agregado de `ocs_tecido_itens` (mesma conversao kg->m do core).
// Rulings (ver o relatorio da Task): recebido = `recebido_m` do core (LIQUIDO da separacao de rolo = o "Recebido" da tela de Estoque);
// so o rolo DERIVADO de separacao fica de fora de pedido/cancelado/no de OCs/ultima entrega. Derivado = o core netra por baixa 'separacao_rolo' (rolo_id = a OC
// de rolo, de item de origem contado) OU a OC de rolo tem rolo_origem_item_id (a separacao desfeita pelo "Cancelar rolo" apaga a baixa e deixa so a origem; o item
// cancelado do rolo NAO e compra cancelada). O rolo AVULSO (sem origem e sem baixa; estoque inicial lancado direto) conta como compra, coerente com o Recebido;
// reposicao de troca conta no pedido (pela pedida) e vale 0 no recebido.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, TENANT_TESTE, ehBancoLocal } from "./db";

const SIG_CORE = "public._exportar_tecidos_core(uuid,text,text[],text[],integer)";
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const DELIGHT = "b15e377a-8d48-4a38-9609-ca92f39e9667";
const LOJAS_VARREDURA = [
  ["Ark Store", "e9f844d7-bb66-4a84-b019-c7837837d51f"],
  ["Ave Rara", AVE_RARA],
  ["Controle de Estoque", "0ae51f24-381b-428a-b7a0-2a3f285371ff"],
  ["Delight (a maior loja)", DELIGHT],
  ["French", "28926b15-0868-493e-8a51-cda36106d8ea"],
  ["Loja Teste", TENANT_TESTE],
] as const;

/** As 16 chaves do catalogo ANTES da migration (md5 c924f282...), na ordem do v_catalogo. */
const CATALOGO_ANTES = [
  "nome", "unidade", "composicao", "rendimento", "ncm", "preco", "preco_por_metro", "largura", "fornecedor", "mes", "ano",
  "categorias", "subcategoria_tecido", "cor_base", "cor_apelido", "codigo_variante",
];
/** As 12 chaves NOVAS, na ordem exata do v_catalogo (e dos rotulos que o lado TS espelha). */
const NOVAS = [
  "oc_pedido_m", "oc_recebido_m", "oc_a_receber_m",
  "est_fisico_m", "est_previsto_m", "est_reservado_m",
  "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
  "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega",
];
/** Colunas ADITIVAS (nivel 1 = soma das variantes); oc_qtd (count distinct) e oc_ultima_entrega (max) NAO sao. */
const ADITIVAS = NOVAS.filter((k) => k !== "oc_qtd" && k !== "oc_ultima_entrega");

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

async function exporta(c: Client, campos: string[], niveis: string[], limite: number | null = null): Promise<Ret> {
  await comoUsuario(c, USER_TESTE);
  const r = await um<{ j: Ret }>(c, "select public.exportar_tecidos(null, $1::text[], $2::text[], $3) as j", [campos, niveis, limite]);
  return r.j;
}

/** Roda `fn` e devolve a mensagem do erro (ou null); desfaz so o savepoint, a txn do teste segue usavel. */
async function mensagemDe(c: Client, fn: () => Promise<unknown>): Promise<string | null> {
  await c.query("SAVEPOINT msg_etc");
  try {
    await fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT msg_etc");
    await c.query("RELEASE SAVEPOINT msg_etc");
  }
}

// ---- fixtures (Loja Teste, dentro da txn) ----
const T = TENANT_TESTE;
async function artigo(c: Client, nome: string, unidade: "metro" | "kg" = "metro", rendimento: number | null = null): Promise<string> {
  return (await um<{ id: string }>(c, `insert into artigos (tenant_id, nome, unidade_medida, rendimento) values ($1,$2,$3,$4) returning id`,
    [T, nome, unidade, rendimento])).id;
}
async function variante(c: Client, art: string, codigo: string): Promise<string> {
  return (await um<{ id: string }>(c, `insert into variantes_tecido (tenant_id, artigo_id, nome_variante, codigo_variante) values ($1,$2,$3,$4) returning id`,
    [T, art, codigo, codigo])).id;
}
async function oc(c: Client, status: "recebido" | "encomendado", numero: string, dataEntrega: string | null): Promise<string> {
  return (await um<{ id: string }>(c, `insert into ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega) values ($1,$2,$3,current_date,$4) returning id`,
    [T, status, numero, dataEntrega])).id;
}
type OpItem = { pedida: number; recebida: number | null; cq_ok?: boolean; alerta?: string; cancelado?: boolean; substitui?: string | null };
async function item(c: Client, ocId: string, art: string, vari: string, o: OpItem): Promise<string> {
  return (await um<{ id: string }>(c,
    `insert into ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cq_ok, cq_alerta_status, cancelado, substitui_item_id)
     values ($1,$2,$3,$4,$5,$6,$7::cq_alerta_status,$8,$9) returning id`,
    [ocId, art, vari, o.pedida, o.recebida, o.cq_ok ?? false, o.alerta ?? "sem_alerta", o.cancelado ?? false, o.substitui ?? null])).id;
}
async function baixa(c: Client, itemId: string, vari: string, qtd: number, origem = "ajuste"): Promise<void> {
  await c.query(`insert into estoque_tecido_baixas (tenant_id, oc_tecido_item_id, variante_tecido_id, quantidade, origem) values ($1,$2,$3,$4,$5)`,
    [T, itemId, vari, qtd, origem]);
}

/**
 * Cenario semeado (todos os numeros em metros; kg com rendimento 2,5):
 *  M  (metro, 3 variantes V1/V2/V3)  OC-A recebida 10/03 | OC-B recebida 20/05 | OC-C ENCOMENDADA | OC-D recebida 09/09 so com item cancelado | rolo de 30 m separado de A.V1
 *  K  (kg x 2,5, 1 variante)         OC-E recebida 01/04 (+1 cancelado) | OC-F encomendada
 *  Z  (kg SEM rendimento)            OC-G recebida 02/04 | OC-H encomendada -> tudo 0 m, sem erro
 *  X  (metro, SEM variante)          nada
 */
async function semeia(c: Client) {
  await comoUsuario(c, USER_TESTE);
  const M = await artigo(c, "ITEST-ETC-M");
  const v1 = await variante(c, M, "ETC-M1");
  const v2 = await variante(c, M, "ETC-M2");
  const v3 = await variante(c, M, "ETC-M3");
  const ocA = await oc(c, "recebido", "ITEST-ETC-A", "2026-03-10");
  const ocB = await oc(c, "recebido", "ITEST-ETC-B", "2026-05-20");
  const ocC = await oc(c, "encomendado", "ITEST-ETC-C", "2026-07-01");
  const ocD = await oc(c, "recebido", "ITEST-ETC-D", "2026-09-09");
  const a1 = await item(c, ocA, M, v1, { pedida: 100, recebida: 100, cq_ok: true });           // recebida cheia, CQ ok
  const a2 = await item(c, ocA, M, v2, { pedida: 50, recebida: 30, alerta: "alertado" });      // recebimento PARCIAL (30 de 50), CQ em alerta
  await item(c, ocB, M, v1, { pedida: 40, recebida: null });                                    // sem recebida: conta a pedida (40), CQ pendente
  await item(c, ocB, M, v1, { pedida: 25, recebida: 25, cancelado: true });                     // cancelado
  await item(c, ocB, M, v2, { pedida: 10, recebida: null, substitui: a2 });                     // reposicao de troca sem recebida: recebido 0, pedido 10
  await item(c, ocC, M, v1, { pedida: 70, recebida: null });                                    // encomendada: a receber 70
  await item(c, ocC, M, v2, { pedida: 20, recebida: 99 });                                      // encomendada com recebida digitada: AINDA a receber 20, recebido 0
  await item(c, ocD, M, v1, { pedida: 5, recebida: 5, cancelado: true });                       // OC so com item cancelado: nao conta no no de OCs nem na ultima entrega
  await baixa(c, a1, v1, 15, "ajuste");                                                         // baixa de ajuste: so reduz o fisico
  // rolo: 30 m separados de A.V1 (transferencia: sai da origem, entra no item do rolo); OC de rolo fica fora de pedido/qtd/ultima
  await um(c, `select public._criar_rolo_core('ITEST-ETC-R1', $1::uuid, $2::jsonb, $3::uuid) as id`,
    [M, JSON.stringify([{ variante_tecido_id: v1, metragem: 30 }]), a1]);

  const K = await artigo(c, "ITEST-ETC-KG", "kg", 2.5);
  const k1 = await variante(c, K, "ETC-K1");
  const ocE = await oc(c, "recebido", "ITEST-ETC-E", "2026-04-01");
  const ocF = await oc(c, "encomendado", "ITEST-ETC-F", null);
  await item(c, ocE, K, k1, { pedida: 10, recebida: 10, cq_ok: true });                         // 25 m
  await item(c, ocE, K, k1, { pedida: 2, recebida: 2, cancelado: true });                       // 5 m cancelados
  await item(c, ocF, K, k1, { pedida: 4, recebida: null });                                     // 10 m a receber

  const Z = await artigo(c, "ITEST-ETC-KG0", "kg", null);
  const z1 = await variante(c, Z, "ETC-Z1");
  const ocG = await oc(c, "recebido", "ITEST-ETC-G", "2026-04-02");
  const ocH = await oc(c, "encomendado", "ITEST-ETC-H", null);
  await item(c, ocG, Z, z1, { pedida: 10, recebida: 10 });
  await item(c, ocH, Z, z1, { pedida: 6, recebida: null });

  const X = await artigo(c, "ITEST-ETC-VAZIO");
  return { M, v1, v2, v3, K, k1, Z, z1, X };
}

/** Esperado do cenario (calculado a mao a partir dos itens acima). */
const ESP = {
  V1: { oc_pedido_m: 210, oc_recebido_m: 140, oc_a_receber_m: 70, est_fisico_m: 125, est_previsto_m: 195, est_reservado_m: 0,
        cq_ok_m: 70, cq_pendente_m: 70, cq_alerta_m: 0, oc_qtd: 3, oc_cancelado_m: 30, oc_ultima_entrega: "20/05/2026" },
  V2: { oc_pedido_m: 80, oc_recebido_m: 30, oc_a_receber_m: 20, est_fisico_m: 30, est_previsto_m: 50, est_reservado_m: 0,
        cq_ok_m: 0, cq_pendente_m: 0, cq_alerta_m: 30, oc_qtd: 3, oc_cancelado_m: 0, oc_ultima_entrega: "20/05/2026" },
  V3: { oc_pedido_m: 0, oc_recebido_m: 0, oc_a_receber_m: 0, est_fisico_m: 0, est_previsto_m: 0, est_reservado_m: 0,
        cq_ok_m: 0, cq_pendente_m: 0, cq_alerta_m: 0, oc_qtd: 0, oc_cancelado_m: 0, oc_ultima_entrega: null },
  M: { oc_pedido_m: 290, oc_recebido_m: 170, oc_a_receber_m: 90, est_fisico_m: 155, est_previsto_m: 245, est_reservado_m: 0,
       cq_ok_m: 70, cq_pendente_m: 70, cq_alerta_m: 30, oc_qtd: 3, oc_cancelado_m: 30, oc_ultima_entrega: "20/05/2026" },
  K: { oc_pedido_m: 35, oc_recebido_m: 25, oc_a_receber_m: 10, est_fisico_m: 25, est_previsto_m: 35, est_reservado_m: 0,
       cq_ok_m: 25, cq_pendente_m: 0, cq_alerta_m: 0, oc_qtd: 2, oc_cancelado_m: 5, oc_ultima_entrega: "01/04/2026" },
  Z: { oc_pedido_m: 0, oc_recebido_m: 0, oc_a_receber_m: 0, est_fisico_m: 0, est_previsto_m: 0, est_reservado_m: 0,
       cq_ok_m: 0, cq_pendente_m: 0, cq_alerta_m: 0, oc_qtd: 2, oc_cancelado_m: 0, oc_ultima_entrega: "02/04/2026" },
  X: { oc_pedido_m: 0, oc_recebido_m: 0, oc_a_receber_m: 0, est_fisico_m: 0, est_previsto_m: 0, est_reservado_m: 0,
       cq_ok_m: 0, cq_pendente_m: 0, cq_alerta_m: 0, oc_qtd: 0, oc_cancelado_m: 0, oc_ultima_entrega: null },
} as const;

function confere(l: Linha | undefined, esp: Record<string, number | string | null>, rotulo: string) {
  expect(l, `${rotulo}: linha nao encontrada`).toBeTruthy();
  for (const k of NOVAS) {
    expect(Object.prototype.hasOwnProperty.call(l!, k), `${rotulo}: chave ${k} ausente`).toBe(true);
    const e = esp[k];
    if (typeof e === "number") {
      expect(typeof l![k], `${rotulo}.${k} tipo`).toBe("number");
      // o export arredonda a 2 casas (meio centavo de metro = limite): tolerancia de meio centesimo, inclusive na borda (-113.085 -> -113.09)
      expect(Math.abs(l![k] - e), `${rotulo}.${k}: export ${l![k]} vs esperado ${e}`).toBeLessThanOrEqual(0.005 + 1e-6);
    } else {
      expect(l![k], `${rotulo}.${k}`).toBe(e);
    }
  }
}

/** Linhas do nivel 2 de um artigo: a do PAI (codigo_variante nulo) e as das variantes por codigo. */
function porCodigo(n2: Linha[], nome: string): { pai: Linha; vars: Map<string, Linha> } {
  const ls = n2.filter((l) => l.nome === nome);
  const pai = ls.find((l) => l.codigo_variante == null);
  expect(pai, `nivel 2 de ${nome}: pai`).toBeTruthy();
  return { pai: pai!, vars: new Map(ls.filter((l) => l.codigo_variante != null).map((l) => [l.codigo_variante as string, l])) };
}

const CAMPOS_TUDO = ["nome", "codigo_variante", ...NOVAS];

type Compras = { pedido: number; cancelado: number; ocs: Set<string>; ultima: string | null };
const ddmmaaaa = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : null);

/**
 * ORACULO INDEPENDENTE das 4 colunas de compra (pedido / cancelado / no de OCs / ultima entrega), por variante e por artigo, calculado em JS a partir de
 * consultas CRUAS e separadas (nada do SQL da funcao e reaproveitado). Fica fora so a OC de rolo DERIVADA de separacao:
 *   (a) a que tem rolo_origem_item_id (inclusive a que o "Cancelar rolo" deixou sem baixa), OU
 *   (b) a ligada por baixa 'separacao_rolo' (rolo_id) a um item de origem que o core de estoque conta (nao cancelado, de OC recebida).
 * Rolo AVULSO (sem origem e sem baixa) entra como compra normal.
 */
async function oraculoCompras(c: Client, tenant: string) {
  const itens = (await c.query(
    `select it.id, it.oc_tecido_id as oc, o.status, o.data_entrega::text as entrega, coalesce(o.is_rolo, false) as rolo, o.rolo_origem_item_id as origem,
            it.variante_tecido_id as vid, vt.artigo_id as aid, coalesce(it.cancelado, false) as canc, coalesce(it.quantidade_pedida, 0)::float8 as pedida,
            a.unidade_medida as unidade, coalesce(a.rendimento, 0)::float8 as rend
       from public.ocs_tecido_itens it
       join public.ocs_tecido o on o.id = it.oc_tecido_id and o.tenant_id = $1
       join public.variantes_tecido vt on vt.id = it.variante_tecido_id and vt.tenant_id = $1
       left join public.artigos a on a.id = it.artigo_id`, [tenant])).rows;
  const porId = new Map<string, any>(itens.map((i: any) => [i.id, i]));
  const baixas = (await c.query(
    `select b.rolo_id, b.oc_tecido_item_id as item from public.estoque_tecido_baixas b where b.origem = 'separacao_rolo' and b.rolo_id is not null`)).rows;
  const derivado = new Set<string>();
  for (const i of itens) if (i.rolo && i.origem) derivado.add(i.oc);
  for (const b of baixas) {
    const o = porId.get(b.item);
    if (o && !o.canc && o.status === "recebido") derivado.add(b.rolo_id);
  }
  const porVar = new Map<string, Compras>();
  const porArt = new Map<string, Compras>();
  for (const i of itens) {
    if (derivado.has(i.oc)) continue;
    const m = i.unidade === "kg" ? i.pedida * i.rend : i.pedida;
    for (const [mapa, chave] of [[porVar, i.vid], [porArt, i.aid]] as const) {
      const x = mapa.get(chave) ?? { pedido: 0, cancelado: 0, ocs: new Set<string>(), ultima: null };
      if (i.canc) x.cancelado += m;
      else {
        x.pedido += m;
        x.ocs.add(i.oc);
        if (i.status === "recebido" && i.entrega && (!x.ultima || i.entrega > x.ultima)) x.ultima = i.entrega;
      }
      mapa.set(chave, x);
    }
  }
  const zero = (): Compras => ({ pedido: 0, cancelado: 0, ocs: new Set<string>(), ultima: null });
  return {
    derivado,
    variante: (id: string) => porVar.get(id) ?? zero(),
    artigo: (id: string) => porArt.get(id) ?? zero(),
  };
}

describe.skipIf(!ehBancoLocal())("exportar_tecidos - colunas de OC / estoque / CQ / compras", () => {
  it("catalogo do _core: as 16 antigas intactas (+ tipo, 20261231110000) + as 12 novas logo depois, na ordem, sem comentario dentro do array; ACL preservada", async () => {
    await withTx(async (c) => {
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef('${SIG_CORE}'::regprocedure) as d`)).d;
      const m = def.match(/v_catalogo constant text\[\] := ARRAY\[([^\]]*)\];/);
      expect(m, "v_catalogo nao encontrado no corpo vivo").toBeTruthy();
      expect(m![1], "comentario dentro do v_catalogo quebraria o anti-drift do lado TS").not.toMatch(/--/);
      const chaves = [...m![1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
      // 20261231110000 (Tecido por mes): a chave `tipo` entra logo depois de `subcategoria_tecido`; as 16 de cadastro e as 12 de OC/estoque/CQ/compras seguem na ordem
      const esperado = [...CATALOGO_ANTES.slice(0, 13), "tipo", ...CATALOGO_ANTES.slice(13), ...NOVAS];
      // 20261231111000 (Nº do pedido): com ela viva, `oc_numero_pedido` entra no FIM (30 chaves); sem ela o catálogo é o da 110000 (29)
      expect(chaves.slice(0, esperado.length)).toEqual(esperado);
      expect(chaves.slice(esperado.length)).toEqual(chaves.length > esperado.length ? ["oc_numero_pedido"] : []);
      const r = await um<{ anon: boolean; auth: boolean; pub: boolean; svc: boolean }>(
        c,
        `select has_function_privilege('anon', '${SIG_CORE}', 'EXECUTE') as anon,
                has_function_privilege('authenticated', '${SIG_CORE}', 'EXECUTE') as auth,
                exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                         where p.oid = '${SIG_CORE}'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub,
                has_function_privilege('service_role', '${SIG_CORE}', 'EXECUTE') as svc`,
      );
      expect(r).toEqual({ anon: false, auth: false, pub: false, svc: true });
      // o wrapper nao mudou (so repassa)
      const w = (await um<{ d: string }>(c, `select pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure) as d`)).d;
      expect(w).toContain("public._exportar_tecidos_core(v_tenant, _categoria, _campos, _niveis, _limite)");
    });
  });

  it("chave invalida continua exportar_campo_invalido (inclusive typo de uma nova); as antigas nao mudam quando as novas sao pedidas junto", async () => {
    await withTx(async (c) => {
      await semeia(c);
      for (const ruim of ["oc_pedido", "est_fisico", "cq_ok", "oc_qtd_m", "OC_PEDIDO_M"]) {
        const msg = await mensagemDe(c, () => exporta(c, ["nome", ruim], ["1"]));
        expect(msg, ruim).toBe(`exportar_campo_invalido: ${ruim}`);
      }
      // Sem `mes`/`ano` nesta comparacao: nivel 2 + mes + ano + recebido/a receber e o MODO POR MES (20261231110000: outra ordem e linhas de mes), coberto em
      // export-tecido-por-mes.test.ts. Aqui vale o que o caso diz: pedir as 12 novas junto nao muda as colunas de cadastro nem as linhas (mesma ordem, mesmas linhas).
      const CAD_SEM_MES_ANO = CATALOGO_ANTES.filter((k) => k !== "mes" && k !== "ano");
      const antigas = await exporta(c, CAD_SEM_MES_ANO, ["1", "2"]);
      const todas = await exporta(c, [...CAD_SEM_MES_ANO, ...NOVAS], ["1", "2"]);
      expect(todas.total).toBe(antigas.total);
      expect(todas.colunas).toEqual([...CAD_SEM_MES_ANO, ...NOVAS]);
      for (const nivel of ["1", "2"]) {
        const a = antigas.niveis[nivel] ?? [];
        const b = todas.niveis[nivel] ?? [];
        expect(b.length, `nivel ${nivel}`).toBe(a.length);
        b.forEach((l, i) => {
          const proj: Linha = {};
          for (const k of CAD_SEM_MES_ANO) proj[k] = l[k];
          expect(proj, `nivel ${nivel} linha ${i}`).toEqual(a[i]);
        });
      }
      // mes/ano marcados so no nivel 1 (sem o gatilho): as 28 colunas pedidas, mesma ordem e mesmas linhas das 16 de cadastro
      const n1a = await exporta(c, CATALOGO_ANTES, ["1"]);
      const n1b = await exporta(c, [...CATALOGO_ANTES, ...NOVAS], ["1"]);
      expect(n1b.niveis["1"]!.map((l) => Object.fromEntries(CATALOGO_ANTES.map((k) => [k, l[k]])))).toEqual(n1a.niveis["1"]);
    });
  });

  it("cenario semeado: pedido/recebido/a receber/cancelado/no de OCs/ultima entrega + estoque + CQ por VARIANTE (nivel 2) e total no ARTIGO (nivel 1 e linha-pai do nivel 2)", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const r = await exporta(c, CAMPOS_TUDO, ["1", "2"]);
      expect(r.colunas).toEqual(CAMPOS_TUDO);
      const n1 = r.niveis["1"] ?? [];
      const n2 = r.niveis["2"] ?? [];
      const um1 = (nome: string) => {
        const ls = n1.filter((l) => l.nome === nome);
        expect(ls, `nivel 1: ${nome} uma vez`).toHaveLength(1);
        return ls[0];
      };
      // nivel 1 = total do artigo
      confere(um1("ITEST-ETC-M"), ESP.M, "N1 M");
      confere(um1("ITEST-ETC-KG"), ESP.K, "N1 K");
      confere(um1("ITEST-ETC-KG0"), ESP.Z, "N1 Z (kg sem rendimento)");
      confere(um1("ITEST-ETC-VAZIO"), ESP.X, "N1 X (sem variante)");
      // nivel 2: a linha-PAI e o total do artigo (igual ao nivel 1) e cada variante tem os SEUS numeros
      const m = porCodigo(n2, "ITEST-ETC-M");
      confere(m.pai, ESP.M, "N2 pai M");
      expect([...m.vars.keys()].sort()).toEqual(["ETC-M1", "ETC-M2", "ETC-M3"]);
      confere(m.vars.get("ETC-M1"), ESP.V1, "N2 V1");
      confere(m.vars.get("ETC-M2"), ESP.V2, "N2 V2");
      confere(m.vars.get("ETC-M3"), ESP.V3, "N2 V3 (sem nenhuma OC: zeros, nunca o total do pai)");
      const k = porCodigo(n2, "ITEST-ETC-KG");
      confere(k.pai, ESP.K, "N2 pai K");
      confere(k.vars.get("ETC-K1"), ESP.K, "N2 K1");
      const z = porCodigo(n2, "ITEST-ETC-KG0");
      confere(z.vars.get("ETC-Z1"), ESP.Z, "N2 Z1");
      const x = n2.filter((l) => l.nome === "ITEST-ETC-VAZIO");
      expect(x).toHaveLength(1); // artigo sem variante: so a linha-pai
      confere(x[0], ESP.X, "N2 pai X");
    });
  });

  it("Σ das variantes = artigo nas colunas aditivas; oc_qtd (distinct) e oc_ultima_entrega (max) NAO somam; pai do nivel 2 = linha do nivel 1", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const r = await exporta(c, CAMPOS_TUDO, ["1", "2"]);
      const n1 = r.niveis["1"] ?? [];
      const n2 = r.niveis["2"] ?? [];
      for (const nome of ["ITEST-ETC-M", "ITEST-ETC-KG", "ITEST-ETC-KG0"]) {
        const a = n1.find((l) => l.nome === nome)!;
        const { pai, vars } = porCodigo(n2, nome);
        expect(pai, `${nome}: pai do nivel 2 = linha do nivel 1`).toEqual(a);
        for (const kk of ADITIVAS) {
          const soma = [...vars.values()].reduce((s, l) => s + Number(l[kk]), 0);
          expect(soma, `${nome}.${kk}: Σ variantes = artigo`).toBeCloseTo(Number(a[kk]), 2);
        }
      }
      // oc_qtd: o artigo M tem 3 OCs distintas (A, B, C), mas Σ por variante = 3+3+0 = 6 (a mesma OC aparece em 2 variantes)
      const m = porCodigo(n2, "ITEST-ETC-M");
      expect([...m.vars.values()].reduce((s, l) => s + Number(l.oc_qtd), 0)).toBe(6);
      expect(m.pai.oc_qtd).toBe(3);
      expect(m.pai.oc_ultima_entrega).toBe("20/05/2026");
    });
  });

  it("PARIDADE com a regra canonica: recebido = Σ(saldo_oc_item_m + baixas nao-rolo do item); a receber/estoque/CQ == linha do _estoque_tecido_core; ok+pendente+alerta = recebido", async () => {
    await withTx(async (c) => {
      const ids = await semeia(c);
      const r = await exporta(c, CAMPOS_TUDO, ["2"]);
      const n2 = r.niveis["2"] ?? [];
      const { vars } = porCodigo(n2, "ITEST-ETC-M");
      const porVar: [string, string][] = [["ETC-M1", ids.v1], ["ETC-M2", ids.v2], ["ETC-M3", ids.v3]];
      for (const [cod, vid] of porVar) {
        const l = vars.get(cod)!;
        // (a) == linha do core por variante (mesma fonte da tela de Estoque)
        const e = await um<any>(c, `select * from public._estoque_tecido_core($1) where variante_tecido_id = $2`, [T, vid]);
        expect(Number(l.oc_recebido_m), `${cod} recebido`).toBeCloseTo(Number(e.recebido_m), 2);
        expect(Number(l.oc_a_receber_m), `${cod} a receber`).toBeCloseTo(Number(e.prev_receb_m), 2);
        expect(Number(l.est_fisico_m), `${cod} fisico`).toBeCloseTo(Number(e.fisico), 2);
        expect(Number(l.est_previsto_m), `${cod} previsto`).toBeCloseTo(Number(e.previsto), 2);
        expect(Number(l.est_reservado_m), `${cod} reservado`).toBeCloseTo(Number(e.reservado), 2);
        expect(Number(l.cq_ok_m), `${cod} cq ok`).toBeCloseTo(Number(e.recebido_cq_ok_m), 2);
        expect(Number(l.cq_pendente_m), `${cod} cq pendente`).toBeCloseTo(Number(e.recebido_cq_pendente_m), 2);
        expect(Number(l.cq_alerta_m), `${cod} cq alerta`).toBeCloseTo(Number(e.recebido_cq_alerta_m), 2);
        expect(Number(l.cq_ok_m) + Number(l.cq_pendente_m) + Number(l.cq_alerta_m), `${cod}: ok+pendente+alerta`).toBeCloseTo(Number(l.oc_recebido_m), 2);
        // (b) recebido = Σ por item de OC recebida e nao cancelada de (saldo_oc_item_m + baixas que NAO sao separacao de rolo)
        const p = await um<{ s: string }>(
          c,
          `select coalesce(sum( (select saldo_m from public.saldo_oc_item_m(i.id))
                              + (select coalesce(sum(b.quantidade), 0) from public.estoque_tecido_baixas b where b.oc_tecido_item_id = i.id and b.origem <> 'separacao_rolo') ), 0)::text as s
             from public.ocs_tecido_itens i join public.ocs_tecido o on o.id = i.oc_tecido_id
            where i.variante_tecido_id = $1 and o.status = 'recebido' and not coalesce(i.cancelado, false)`,
          [vid],
        );
        expect(Number(l.oc_recebido_m), `${cod}: recebido = Σ(saldo_oc_item_m + baixas nao-rolo)`).toBeCloseTo(Number(p.s), 2);
      }
      // (c) pedido das OCs ENCOMENDADAS (sem rolo) == a receber do core (mesma conversao kg->m)
      const enc = await um<{ s: string }>(
        c,
        `select coalesce(sum(case when a.unidade_medida = 'kg' then coalesce(i.quantidade_pedida,0) * coalesce(a.rendimento,0) else coalesce(i.quantidade_pedida,0) end), 0)::text as s
           from public.ocs_tecido_itens i join public.ocs_tecido o on o.id = i.oc_tecido_id left join public.artigos a on a.id = i.artigo_id
          where i.variante_tecido_id = $1 and o.status = 'encomendado' and not coalesce(i.cancelado, false)`,
        [ids.v1],
      );
      expect(Number(vars.get("ETC-M1")!.oc_a_receber_m)).toBeCloseTo(Number(enc.s), 2);
    });
  });

  it("separacao de rolo e transferencia: origem 100 m + rolo de 30 m na mesma variante => recebido 100, pedido 100, 1 OC (o rolo nao conta como compra)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const art = await artigo(c, "ITEST-ETC-ROLO");
      const v = await variante(c, art, "ETC-R1");
      const o = await oc(c, "recebido", "ITEST-ETC-RO", "2026-02-02");
      const origem = await item(c, o, art, v, { pedida: 100, recebida: 100, cq_ok: true });
      await um(c, `select public._criar_rolo_core('ITEST-ETC-R2', $1::uuid, $2::jsonb, $3::uuid) as id`,
        [art, JSON.stringify([{ variante_tecido_id: v, metragem: 30 }]), origem]);
      const r = await exporta(c, CAMPOS_TUDO, ["1", "2"]);
      const l = (r.niveis["1"] ?? []).find((x) => x.nome === "ITEST-ETC-ROLO")!;
      confere(l, { oc_pedido_m: 100, oc_recebido_m: 100, oc_a_receber_m: 0, est_fisico_m: 100, est_previsto_m: 100, est_reservado_m: 0,
        cq_ok_m: 70, cq_pendente_m: 30, cq_alerta_m: 0, oc_qtd: 1, oc_cancelado_m: 0, oc_ultima_entrega: "02/02/2026" }, "rolo N1");
      confere(porCodigo(r.niveis["2"] ?? [], "ITEST-ETC-ROLO").vars.get("ETC-R1"), l as any, "rolo N2 = N1 (1 variante)");
    });
  });

  it("rolo AVULSO (estoque inicial lancado direto, sem baixa de separacao) conta como compra; so o rolo DERIVADO de separacao fica fora (Recebido nunca > Pedido por causa de rolo)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const art = await artigo(c, "ITEST-ETC-AVULSO");
      const v = await variante(c, art, "ETC-AV1");
      const o = await oc(c, "recebido", "ITEST-ETC-AV-O", "2026-02-02");
      const origem = await item(c, o, art, v, { pedida: 100, recebida: 100, cq_ok: true });
      const rolo = async (cod: string, metragem: number, origemId: string | null, entrega: string) => {
        const id = (await um<{ id: string }>(c, `select public._criar_rolo_core($1, $2::uuid, $3::jsonb, $4::uuid) as id`,
          [cod, art, JSON.stringify([{ variante_tecido_id: v, metragem }]), origemId])).id;
        await c.query(`update public.ocs_tecido set data_entrega = $2 where id = $1`, [id, entrega]);
        return id;
      };
      await rolo("ITEST-ETC-AV-D", 30, origem, "2026-04-04");      // DERIVADO: separado da origem (transferencia) -> fora de pedido/qtd/ultima
      await rolo("ITEST-ETC-AV-A", 40, null, "2026-03-03");        // AVULSO: sem origem, sem baixa -> compra normal
      const b = await rolo("ITEST-ETC-AV-B", 7, null, "2026-09-09"); // AVULSO com o item cancelado -> so cancelado
      await c.query(`update public.ocs_tecido_itens set cancelado = true where oc_tecido_id = $1`, [b]);
      // rolo DERIVADO e depois CANCELADO pelo botao "Cancelar rolo" (estado real da Ave Rara): item cancelado, origem preenchida e a baixa de separacao APAGADA.
      // Nao e compra cancelada (e transferencia desfeita): continua fora de pedido/cancelado/no de OCs/ultima entrega, e nao entra no recebido.
      const cc = await rolo("ITEST-ETC-AV-C", 25, origem, "2026-01-01");
      await c.query(`select public._cancelar_rolo_core($1::uuid)`, [cc]);
      const estado = await um<{ cancelado: boolean; baixas: string; origem: string | null }>(c,
        `select (select bool_and(cancelado) from public.ocs_tecido_itens where oc_tecido_id = $1) as cancelado,
                (select count(*) from public.estoque_tecido_baixas where rolo_id = $1 and origem = 'separacao_rolo')::text as baixas,
                (select rolo_origem_item_id::text from public.ocs_tecido where id = $1) as origem`, [cc]);
      expect(estado, "estado real do rolo cancelado: item cancelado, sem baixa, com origem").toEqual({ cancelado: true, baixas: "0", origem });

      const r = await exporta(c, CAMPOS_TUDO, ["1", "2"]);
      const esp = {
        oc_pedido_m: 140, oc_recebido_m: 140, oc_a_receber_m: 0, est_fisico_m: 140, est_previsto_m: 140, est_reservado_m: 0,
        cq_ok_m: 70, cq_pendente_m: 70, cq_alerta_m: 0,
        oc_qtd: 2, // OC comum + rolo avulso A; o derivado D, o derivado-cancelado C e o avulso so com item cancelado B nao contam
        oc_cancelado_m: 7, // so o avulso B: os 25 m do rolo C cancelado NAO sao compra cancelada
        oc_ultima_entrega: "03/03/2026", // D (04/04), C (01/01) e B cancelado (09/09) nao entram
      };
      const l = (r.niveis["1"] ?? []).find((x) => x.nome === "ITEST-ETC-AVULSO")!;
      confere(l, esp, "avulso N1");
      confere(porCodigo(r.niveis["2"] ?? [], "ITEST-ETC-AVULSO").vars.get("ETC-AV1"), esp, "avulso N2");
      // coerencia: nada de Recebido > 0 com Pedido 0 / no de OCs 0 / ultima entrega vazia
      expect(Number(l.oc_recebido_m)).toBeLessThanOrEqual(Number(l.oc_pedido_m));
    });
  });

  it("rolo derivado SO por baixa de separacao (rolo_origem_item_id nulo, como um legado): o core o netra, entao continua fora de pedido/no de OCs (Recebido nao passa de Pedido)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const art = await artigo(c, "ITEST-ETC-SOBAIXA");
      const v = await variante(c, art, "ETC-SB1");
      const o = await oc(c, "recebido", "ITEST-ETC-SB-O", "2026-02-02");
      const origem = await item(c, o, art, v, { pedida: 100, recebida: 100 });
      const rolo = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-ETC-SB-R', $1::uuid, $2::jsonb, $3::uuid) as id`,
        [art, JSON.stringify([{ variante_tecido_id: v, metragem: 30 }]), origem])).id;
      await c.query(`update public.ocs_tecido set rolo_origem_item_id = null, data_entrega = '2026-12-12' where id = $1`, [rolo]);
      const r = await exporta(c, ["nome", "oc_pedido_m", "oc_recebido_m", "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega"], ["1"]);
      const l = (r.niveis["1"] ?? []).find((x) => x.nome === "ITEST-ETC-SOBAIXA")!;
      expect({ p: l.oc_pedido_m, r: l.oc_recebido_m, q: l.oc_qtd, c: l.oc_cancelado_m, u: l.oc_ultima_entrega })
        .toEqual({ p: 100, r: 100, q: 1, c: 0, u: "02/02/2026" });
    });
  });

  it("FLUXO REAL do rolo derivado: criar -> Cancelar rolo -> Reabrir: Pedido/Cancelado/no de OCs/ultima entrega da variante NAO mudam em nenhum passo", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const art = await artigo(c, "ITEST-ETC-FLUXO");
      const v = await variante(c, art, "ETC-FL1");
      const o = await oc(c, "recebido", "ITEST-ETC-FL-O", "2026-02-02");
      const origem = await item(c, o, art, v, { pedida: 100, recebida: 100, cq_ok: true });
      const campos = ["nome", "codigo_variante", "oc_pedido_m", "oc_cancelado_m", "oc_qtd", "oc_ultima_entrega", "oc_recebido_m"];
      const foto = async () => {
        const r = await exporta(c, campos, ["1", "2"]);
        return {
          n1: (r.niveis["1"] ?? []).find((x) => x.nome === "ITEST-ETC-FLUXO")!,
          var: porCodigo(r.niveis["2"] ?? [], "ITEST-ETC-FLUXO").vars.get("ETC-FL1")!,
        };
      };
      const s0 = await foto();
      expect({ p: s0.var.oc_pedido_m, c: s0.var.oc_cancelado_m, q: s0.var.oc_qtd, u: s0.var.oc_ultima_entrega, r: s0.var.oc_recebido_m })
        .toEqual({ p: 100, c: 0, q: 1, u: "02/02/2026", r: 100 });
      const rolo = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-ETC-FL-R', $1::uuid, $2::jsonb, $3::uuid) as id`,
        [art, JSON.stringify([{ variante_tecido_id: v, metragem: 30 }]), origem])).id;
      await c.query(`update public.ocs_tecido set data_entrega = '2026-12-12' where id = $1`, [rolo]);
      expect(await foto(), "rolo derivado criado").toEqual(s0);               // transferencia: nada muda (nem o recebido)
      await c.query(`select public._cancelar_rolo_core($1::uuid)`, [rolo]);
      expect(await foto(), "rolo cancelado (baixa apagada, item cancelado)").toEqual(s0); // o item cancelado do rolo NAO e compra cancelada
      await c.query(`select public._reabrir_rolo_core($1::uuid)`, [rolo]);
      expect(await foto(), "rolo reaberto (baixa de volta)").toEqual(s0);
    });
  });

  it("caso REAL da Ave Rara (cancelar rolo derivado): o rolo R0-2611120000000065 nao vira Cancelado na variante MARROM do artigo 00003141 - MALHA SCUBA SUEDE 1760", async () => {
    await withTx(async (c) => {
      const r = await c.query(
        `select o.id as rolo, it.variante_tecido_id as vid, vt.artigo_id as aid, a.nome as artigo, co.nome as cor, ap.nome as apelido
           from public.ocs_tecido o join public.ocs_tecido_itens it on it.oc_tecido_id = o.id
           join public.variantes_tecido vt on vt.id = it.variante_tecido_id join public.artigos a on a.id = vt.artigo_id
           left join public.cores co on co.id = vt.cor_id left join public.cores_apelido ap on ap.id = vt.cor_apelido_id
          where o.tenant_id = $1 and o.numero_pedido = 'R0-2611120000000065' and o.is_rolo`, [AVE_RARA]);
      if (r.rows.length === 0) return; // copia sem este rolo: nada a conferir
      const alvo = r.rows[0];
      const orc = await oraculoCompras(c, AVE_RARA);
      expect(orc.derivado.has(alvo.rolo), "o rolo cancelado e DERIVADO (origem preenchida)").toBe(true);
      const j = (await um<{ j: Ret }>(c, `select public._exportar_tecidos_core($1::uuid, null, $2::text[], $3::text[], null) as j`,
        [AVE_RARA, ["nome", "cor_base", "cor_apelido", "oc_pedido_m", "oc_cancelado_m", "oc_qtd"], ["1", "2"]])).j;
      const filhas = (j.niveis["2"] ?? []).filter((l) => l.nome === alvo.artigo && l.cor_base === alvo.cor && l.cor_apelido === alvo.apelido);
      expect(filhas.length, "variante do rolo no nivel 2").toBeGreaterThan(0);
      for (const l of filhas) expect(Number(l.oc_cancelado_m), `${alvo.artigo} ${l.cor_base}: Cancelado`).toBeCloseTo(orc.variante(alvo.vid).cancelado, 2);
      expect(orc.variante(alvo.vid).cancelado, "a variante nao tem nenhum cancelamento de compra (o rolo cancelado nao conta)").toBe(0);
      const pai = (j.niveis["1"] ?? []).filter((l) => l.nome === alvo.artigo);
      for (const l of pai) expect(Number(l.oc_cancelado_m), `${alvo.artigo}: Cancelado do artigo`).toBeCloseTo(orc.artigo(alvo.aid).cancelado, 2);
    });
  });

  it("montagem condicional: sem colunas novas NAO chama o _estoque_tecido_core nem le ocs_tecido_itens; so OC/compras NAO chama o core; qualquer est_/cq_/recebido/a receber chama o core UMA vez", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await comoUsuario(c, USER_TESTE);
      await c.query("SET LOCAL track_functions = 'all'");
      const chamadasCore = async () =>
        Number((await um<{ n: string }>(c, `select coalesce(sum(calls), 0)::text as n from pg_stat_xact_user_functions where funcname = '_estoque_tecido_core'`)).n);
      const scansItens = async () =>
        Number((await um<{ n: string }>(c, `select coalesce(sum(seq_scan + idx_scan), 0)::text as n from pg_stat_xact_user_tables where relname = 'ocs_tecido_itens'`)).n);
      const mede = async (campos: string[], niveis = ["1", "2"]) => {
        const c0 = await chamadasCore();
        const s0 = await scansItens();
        await exporta(c, campos, niveis);
        return { core: (await chamadasCore()) - c0, scans: (await scansItens()) - s0 };
      };
      const so_cadastro = await mede(CATALOGO_ANTES);
      expect(so_cadastro, "so colunas de cadastro: nada de OC/estoque").toEqual({ core: 0, scans: 0 });
      const so_oc = await mede(["nome", "oc_pedido_m", "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega"]);
      expect(so_oc.core, "so pedido/cancelado/qtd/ultima: sem o core de estoque").toBe(0);
      expect(so_oc.scans, "so pedido/cancelado/qtd/ultima: le os itens").toBeGreaterThan(0);
      for (const k of ["oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m"]) {
        const r1 = await mede(["nome", k]);
        expect(r1.core, `${k}: exatamente 1 chamada do core (nao 1 por artigo)`).toBe(1);
      }
      const tudo = await mede(CAMPOS_TUDO);
      expect(tudo.core, "as 12 juntas: 1 chamada do core").toBe(1);
      const so_n1 = await mede(["nome", "est_fisico_m"], ["1"]);
      expect(so_n1.core).toBe(1);
    });
  });

  it("limite: com _limite o recorte vem inteiro e os numeros dos artigos do recorte sao os mesmos do export completo", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const cheio = await exporta(c, ["nome", "codigo_variante", ...NOVAS], ["1", "2"]);
      const lim = await exporta(c, ["nome", "codigo_variante", ...NOVAS], ["1", "2"], 3);
      expect(lim.total).toBe(cheio.total);
      expect((lim.niveis["1"] ?? []).length).toBe(3);
      const nomes = new Set((lim.niveis["1"] ?? []).map((l) => l.nome));
      const cheio1 = (cheio.niveis["1"] ?? []).filter((l) => nomes.has(l.nome));
      expect(lim.niveis["1"]).toEqual(cheio1);
      const cheio2 = (cheio.niveis["2"] ?? []).filter((l) => nomes.has(l.nome));
      expect(lim.niveis["2"]).toEqual(cheio2);
    });
  });

  it("isolamento por loja: artigo/variante/OC de OUTRA loja nao entram nos numeros da Loja Teste (e aparecem so no export dela)", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const campos = ["nome", ...NOVAS];
      const antes = await exporta(c, campos, ["1", "2"]);
      const soma = (r: Ret) => (r.niveis["1"] ?? []).reduce((s, l) => s + Number(l.oc_pedido_m) + Number(l.oc_recebido_m) + Number(l.oc_a_receber_m) + Number(l.oc_qtd), 0);
      // semeia na AVE RARA (como postgres, sem passar pelo wrapper): artigo + variante + OC recebida + item de 999 m
      const art = (await um<{ id: string }>(c, `insert into artigos (tenant_id, nome, unidade_medida) values ($1, 'ITEST-ETC-OUTRA-LOJA', 'metro') returning id`, [AVE_RARA])).id;
      const v = (await um<{ id: string }>(c, `insert into variantes_tecido (tenant_id, artigo_id, nome_variante, codigo_variante) values ($1,$2,'ETC-OUT','ETC-OUT') returning id`, [AVE_RARA, art])).id;
      const o = (await um<{ id: string }>(c, `insert into ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega) values ($1,'recebido','ITEST-ETC-OUT',current_date,'2026-08-08') returning id`, [AVE_RARA])).id;
      await c.query(`insert into ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida) values ($1,$2,$3,999,999)`, [o, art, v]);
      const depois = await exporta(c, campos, ["1", "2"]);
      expect((depois.niveis["1"] ?? []).some((l) => l.nome === "ITEST-ETC-OUTRA-LOJA"), "artigo de outra loja nao aparece").toBe(false);
      expect(soma(depois)).toBeCloseTo(soma(antes), 6);
      // ... e no export DA outra loja (core direto) ele esta la, com os numeros dele
      const dela = (await um<{ j: Ret }>(c, `select public._exportar_tecidos_core($1::uuid, null, $2::text[], $3::text[], null) as j`, [AVE_RARA, campos, ["1"]])).j;
      const l = (dela.niveis["1"] ?? []).find((x) => x.nome === "ITEST-ETC-OUTRA-LOJA");
      confere(l, { oc_pedido_m: 999, oc_recebido_m: 999, oc_a_receber_m: 0, est_fisico_m: 999, est_previsto_m: 999, est_reservado_m: 0,
        cq_ok_m: 0, cq_pendente_m: 999, cq_alerta_m: 0, oc_qtd: 1, oc_cancelado_m: 0, oc_ultima_entrega: "08/08/2026" }, "outra loja");
    });
  });

  it("filtro por categoria: o recorte (EXISTS) vale tambem para as colunas novas (so o artigo da categoria, com os mesmos numeros)", async () => {
    await withTx(async (c) => {
      const ids = await semeia(c);
      const cat = (await um<{ id: string }>(c, `insert into categorias_tecido (tenant_id, nome) values ($1, 'ITEST-ETC-CAT') returning id`, [T])).id;
      await c.query(`insert into artigo_categorias_tecido (tenant_id, artigo_id, categoria_tecido_id) values ($1,$2,$3)`, [T, ids.K, cat]);
      await comoUsuario(c, USER_TESTE);
      const r = (await um<{ j: Ret }>(c, `select public.exportar_tecidos($1, $2::text[], $3::text[], null) as j`, [cat, ["nome", "codigo_variante", ...NOVAS], ["1", "2"]])).j;
      expect((r.niveis["1"] ?? []).map((l) => l.nome)).toEqual(["ITEST-ETC-KG"]);
      confere((r.niveis["1"] ?? [])[0], ESP.K, "categoria N1");
      confere(porCodigo(r.niveis["2"] ?? [], "ITEST-ETC-KG").vars.get("ETC-K1"), ESP.K, "categoria N2");
    });
  });

  for (const [rotulo, tenant] of LOJAS_VARREDURA) {
    it(`varredura numa loja real inteira (${rotulo}): cada linha do nivel 1 e 2 == _estoque_tecido_core (somado por artigo) e o pedido/cancelado/qtd/ultima == oraculo independente`, async () => {
      await withTx(async (c) => {
        const campos = ["nome", "codigo_variante", ...NOVAS];
        const r = (await um<{ j: Ret }>(c, `select ${SIG_CORE.replace(/\(.*$/, "")}($1::uuid, null, $2::text[], $3::text[], null) as j`, [tenant, campos, ["1", "2"]])).j;
        const n1 = r.niveis["1"] ?? [];
        const n2 = r.niveis["2"] ?? [];
        // fontes de comparacao (mesma ordem do core: artigos por nome,id; variantes por cor, apelido, created_at, id)
        const arts = (await c.query<{ id: string }>(`select id from public.artigos where tenant_id = $1 order by nome, id`, [tenant])).rows.map((x) => x.id);
        const vars = (await c.query<{ id: string; artigo_id: string }>(
          `select vt.id, vt.artigo_id from public.variantes_tecido vt
             left join public.cores co on co.id = vt.cor_id and co.tenant_id = $1
             left join public.cores_apelido ap on ap.id = vt.cor_apelido_id and ap.tenant_id = $1
            where vt.tenant_id = $1 order by co.nome nulls last, ap.nome nulls last, vt.created_at, vt.id`, [tenant])).rows;
        const varsDoArtigo = new Map<string, string[]>();
        for (const v of vars) varsDoArtigo.set(v.artigo_id, [...(varsDoArtigo.get(v.artigo_id) ?? []), v.id]);
        expect(n1.length).toBe(arts.length);
        expect(n2.length).toBe(arts.length + vars.length);

        const est = new Map<string, any>();
        for (const e of (await c.query(`select * from public._estoque_tecido_core($1)`, [tenant])).rows) est.set(e.variante_tecido_id, e);
        const orc = await oraculoCompras(c, tenant);

        const soma = (vids: string[], f: (e: any) => number) => vids.reduce((s, v) => s + (est.has(v) ? f(est.get(v)) : 0), 0);
        const esperado = async (por: "variante" | "artigo", id: string, vids: string[]) => {
          const q = por === "variante" ? orc.variante(id) : orc.artigo(id);
          return {
            oc_pedido_m: q.pedido,
            oc_recebido_m: soma(vids, (e) => Number(e.recebido_m)),
            oc_a_receber_m: soma(vids, (e) => Number(e.prev_receb_m)),
            est_fisico_m: soma(vids, (e) => Number(e.fisico)),
            est_previsto_m: soma(vids, (e) => Number(e.previsto)),
            est_reservado_m: soma(vids, (e) => Number(e.reservado)),
            cq_ok_m: soma(vids, (e) => Number(e.recebido_cq_ok_m)),
            cq_pendente_m: soma(vids, (e) => Number(e.recebido_cq_pendente_m)),
            cq_alerta_m: soma(vids, (e) => Number(e.recebido_cq_alerta_m)),
            oc_qtd: q.ocs.size,
            oc_cancelado_m: q.cancelado,
            oc_ultima_entrega: ddmmaaaa(q.ultima),
          };
        };

        // nivel 1: uma linha por artigo
        for (let i = 0; i < arts.length; i++) {
          confere(n1[i], await esperado("artigo", arts[i], varsDoArtigo.get(arts[i]) ?? []), `${rotulo} N1[${i}]`);
        }
        // nivel 2: pai (total do artigo) seguido das variantes, na mesma ordem
        let pos = 0;
        for (const a of arts) {
          confere(n2[pos++], await esperado("artigo", a, varsDoArtigo.get(a) ?? []), `${rotulo} N2 pai ${a}`);
          for (const v of varsDoArtigo.get(a) ?? []) {
            confere(n2[pos++], await esperado("variante", v, [v]), `${rotulo} N2 variante ${v}`);
          }
        }
        expect(pos).toBe(n2.length);
      });
    }, 120_000);
  }
});
