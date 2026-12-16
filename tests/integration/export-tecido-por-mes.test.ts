// Exportar dados › Tecido POR MÊS + `tipo` (lote do 61º, T2 — BANCO). Migration 20261231110000_exportar_tecido_por_mes (+ inverso em supabase/rollback/):
// redefine `_exportar_tecidos_core` (mesma assinatura; só catálogo). Desenho: docs/superpowers/specs/2026-12-10-exportar-tecido-por-mes-design.md.
//   • chave de catálogo NOVA `tipo` (logo depois de `subcategoria_tecido`): Tecido/Forro/Entretela = o papel MAIS USADO do artigo em `modelo_tecidos`
//     (desempate tecido > forro > entretela) ou "Sem uso nas fichas";
//   • `oc_pedido_m` continua ACEITO pelo servidor (o front é que o esconde);
//   • MODO POR MÊS (gatilho: nível 2 + `mes` + `ano` + (`oc_recebido_m` e/ou `oc_a_receber_m`)): ordem Tipo → Categoria → Subcategoria → nome → id (o
//     recorte `_limite` já sai dessa ordem), chaves de meta `_linha` ('artigo'|'variante'|'mes') e `_tipo` em TODA linha, e as linhas de mês logo depois
//     de cada variante (`mes` em português, `ano` em texto, Recebido no mês da `data_entrega`, A receber = pedida no mês da `data_pedido`; rolo derivado e
//     item cancelado ficam de fora; meses contínuos do primeiro ao último — SUPERADO pela 112000, ver abaixo: só os meses com movimento; `Sem data` só se existir).
//   • D4 (Σ meses × rolo): a soma dos meses (só a ORIGEM do rolo, bruta) fecha com o Recebido da variante (líquido da separação, com o item do rolo) quando, em todo
//     rolo derivado, a quantidade do item do rolo = a baixa de separação. Se NÃO fecha, a diferença vira a linha `Ajuste de rolo` (mes, ano vazio, Recebido = diferença,
//     A receber 0) depois dos meses — nunca escondida; a soma das linhas de mês (com ela) = o Recebido da variante. Os meses usam arredondamento ACUMULADO
//     (a soma mostrada = round(soma exata, 2)), então ruído de 0,01 de arredondamento não vira "ajuste": só rolo inconsistente vira.
//   • FORA do gatilho o resultado é IDÊNTICO ao do core de antes (a9b86fc2): a prova está em "sem o gatilho = idêntico" (6 lojas reais).
//   • AJUSTES DO POR MÊS (migration 20261231112000, R21 — o dono olhou a prévia 5190; a prova do arquivo está em export-tecido-mes-ajustes.test.ts): no modo por mês
//     (a) a linha do ARTIGO (nos 2 níveis) e a da COR saem com Mês e Ano em BRANCO (o do cadastro do tecido só vale FORA do modo por mês; o mês fica nas linhas de baixo);
//     (b) só entram os meses COM movimento (os buckets não nulos do pedido ∪ entrega da variante), em ordem cronológica, e NUNCA sai linha de mês cujas colunas de valor
//     MARCADAS (Recebido e/ou A receber) valem todas 0 ("Sem data" só com valor ≠ 0 nas marcadas); a trava de datas fora de 1900–2100 continua. Os casos marcados "(112000)" aplicam a 112000 DENTRO da txn
//     (`aplicaTecaj`: idempotente, no-op se já viva) — valem com a cópia no 111000 ou no 112000.
//     AJUSTE 2 (mesma migration, regerada): a regra "nunca 0 · 0" olha SÓ as colunas de valor que a pessoa MARCOU (oc_recebido_m e/ou oc_a_receber_m): a linha de mês (e a de
//     Nº do pedido dentro do mês) só sai se pelo menos uma coluna MARCADA tem valor ≠ 0 (só Recebido marcado → o mês só com pedido não aparece). Σ Recebido dos meses
//     (+ "Ajuste de rolo") = Recebido da cor segue valendo (o mês omitido tem Recebido 0).
//     DECISÃO A DO DONO (14/dez; mesma migration, regerada): o "A receber" do MÊS = o que AINDA FALTA CHEGAR dos pedidos feitos naquele mês (o mesmo predicado/conversão do
//     "A receber" da cor — `prev_receb_m` do `_estoque_tecido_core`: itens não cancelados de OC 'encomendado', kg→m, no balde do mês da `data_pedido`); o que já chegou deixa de
//     ser "a receber" no mês dele. NOVA invariante (6 lojas, como a do Recebido): Σ A receber das linhas de mês (+ "Sem data") = A receber da cor, EXATO. As expectativas de
//     "A receber" dos casos antigos abaixo mudaram de "pedida no mês" para "falta chegar".
// Roda SÓ na cópia local. Os casos FUNCIONAIS pressupõem a migration já aplicada na cópia (psql -v ON_ERROR_STOP=1 -f ...; ou TECMES_TXN=1, que a aplica
// DENTRO de cada txn); os casos do ARQUIVO (idempotente, `_down`, ACL, trava, guardas) a aplicam/desfazem dentro da txn pelo harness (mig-txn: sem
// BEGIN/COMMIT, NUNCA \i). Tudo que se semeia (Loja Teste) fica dentro da txn revertida (withTx).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, TENANT_TESTE, ehBancoLocal, dbUrl } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  TECMES_MIG, TECMES_DOWN, TECMES_SIG_CORE, TECMES_MD5_ANTES, TECMES_MD5_DEPOIS, TECMES_MD5_WRAPPER_PREFIXO,
  aplicaTecmes, aplicaTecaj, tecmesViva, voltaTecmesSePreciso,
} from "./tecmes-helpers";
import { voltaEntradaExportSePreciso } from "./entrada-helpers"; // LIFO: com ENTRADA_TXN=1 a 260000 (Entrada da OC) fica por cima da 112000 — os casos que leem o catálogo/texto de antes a tiram

const T = TENANT_TESTE;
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

/** As 16 chaves de cadastro (a ordem do `v_catalogo`, com `tipo` logo depois de `subcategoria_tecido` na 17ª linha abaixo). */
const CADASTRO = [
  "nome", "unidade", "composicao", "rendimento", "ncm", "preco", "preco_por_metro", "largura", "fornecedor", "mes", "ano",
  "categorias", "subcategoria_tecido", "cor_base", "cor_apelido", "codigo_variante",
];
const NOVAS = [
  "oc_pedido_m", "oc_recebido_m", "oc_a_receber_m",
  "est_fisico_m", "est_previsto_m", "est_reservado_m",
  "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
  "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega",
];
const CATALOGO_DEPOIS = [...CADASTRO.slice(0, 13), "tipo", ...CADASTRO.slice(13), ...NOVAS];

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

/** Roda `fn` e devolve a mensagem do erro (ou null); desfaz so o savepoint, a txn do teste segue usavel. */
async function mensagemDe(c: Client, fn: () => Promise<unknown>): Promise<string | null> {
  await c.query("SAVEPOINT msg_tm");
  try {
    await fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT msg_tm");
    await c.query("RELEASE SAVEPOINT msg_tm");
  }
}

/** Os arquivos da migration fazem SET LOCAL de travas (valem para a txn inteira): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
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
async function oc(c: Client, status: "recebido" | "encomendado", numero: string, dataPedido: string | null, dataEntrega: string | null): Promise<string> {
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
/** 1 uso do artigo numa ficha (`modelo_tecidos`) com o papel dado; 1 modelo por uso (sem colidir `numero`). */
async function usoEmFicha(c: Client, art: string, tipo: "tecido" | "forro" | "entretela", vezes = 1): Promise<void> {
  for (let i = 0; i < vezes; i++) {
    const m = (await um<{ id: string }>(c, `insert into modelos (tenant_id, nome) values ($1, 'ITEST-TM-MODELO') returning id`, [T])).id;
    await c.query(`insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo) values ($1,$2,1,$3,1)`, [m, art, tipo]);
  }
}

/**
 * Cenário (metros; o kg tem rendimento 2):
 *  A  (metro)  V   = OC-A recebida (pedido 15/01/2025, entrega 10/02/2025): item pedida 1000 recebida 800 + item CANCELADO pedida 300
 *                    OC-B encomendada (pedido 05/03/2025): item pedida 500
 *                    OC-C recebida SEM data_pedido (entrega 01/04/2025): item 50/50
 *                    rolo DERIVADO (OC de rolo + baixa separacao_rolo de 100 do item da OC-A; a OC do rolo nasce com data de hoje)
 *              VR  = OC-R recebida (pedido 01/02/2025, entrega 20/02/2025): item 200/200 + REPOSIÇÃO DE TROCA pedida 60 sem recebida (substitui o 1º)
 *              V0  = sem nenhuma OC
 *  B  (kg x2)  VB  = OC-D encomendada (pedido 05/05/2025): 10 kg ; OC-E recebida (pedido 02/06/2025, entrega 10/06/2025): pedida 5 kg recebida 4 kg
 *  X  (metro)  sem variante
 */
async function semeia(c: Client) {
  await comoUsuario(c, USER_TESTE);
  const A = await artigo(c, "ITEST-TM-A");
  const V = await variante(c, A, "TM-V");
  const VR = await variante(c, A, "TM-VR");
  const V0 = await variante(c, A, "TM-V0");
  const ocA = await oc(c, "recebido", "ITEST-TM-OCA", "2025-01-15", "2025-02-10");
  const ocB = await oc(c, "encomendado", "ITEST-TM-OCB", "2025-03-05", null);
  const ocC = await oc(c, "recebido", "ITEST-TM-OCC", null, "2025-04-01");
  const itemA = await item(c, ocA, A, V, 1000, 800);
  await item(c, ocA, A, V, 300, 300, { cancelado: true });
  await item(c, ocB, A, V, 500);
  await item(c, ocC, A, V, 50, 50);
  const rolo = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-TM-R1', $1::uuid, $2::jsonb, $3::uuid) as id`,
    [A, JSON.stringify([{ variante_tecido_id: V, metragem: 100 }]), itemA])).id;
  const ocR = await oc(c, "recebido", "ITEST-TM-OCR", "2025-02-01", "2025-02-20");
  const r1 = await item(c, ocR, A, VR, 200, 200);
  await item(c, ocR, A, VR, 60, null, { substitui: r1 });

  const B = await artigo(c, "ITEST-TM-B", "kg", 2);
  const VB = await variante(c, B, "TM-VB");
  const ocD = await oc(c, "encomendado", "ITEST-TM-OCD", "2025-05-05", null);
  const ocE = await oc(c, "recebido", "ITEST-TM-OCE", "2025-06-02", "2025-06-10");
  await item(c, ocD, B, VB, 10);
  await item(c, ocE, B, VB, 5, 4);

  // D (D4): rolo derivado com a quantidade do item do rolo (35) DIFERENTE da baixa de separacao (30) -> Recebido da variante 100 - 30 + 35 = 105, meses = 100
  const D = await artigo(c, "ITEST-TM-D");
  const VD = await variante(c, D, "TM-VD");
  const ocF = await oc(c, "recebido", "ITEST-TM-OCF", "2025-07-01", "2025-07-20");
  const itemF = await item(c, ocF, D, VD, 100, 100);
  const rolo2 = (await um<{ id: string }>(c, `select public._criar_rolo_core('ITEST-TM-R2', $1::uuid, $2::jsonb, $3::uuid) as id`,
    [D, JSON.stringify([{ variante_tecido_id: VD, metragem: 30 }]), itemF])).id;
  await c.query(`update public.ocs_tecido_itens set quantidade_pedida = 35, quantidade_recebida = 35 where oc_tecido_id = $1`, [rolo2]);

  const X = await artigo(c, "ITEST-TM-X");
  return { A, V, VR, V0, rolo, B, VB, D, VD, rolo2, X };
}

/**
 * (112000) Artigo "ITEST-AJ-A" COM Mês/Ano de cadastro ("CAD-MES"/"CAD-2099": `public.meses`/`public.anos` da Loja Teste + `artigos.mes_id/ano_id`) e uma cor "AJ-V"
 * com 1 OC recebida (pedido 15/01/2025, entrega 10/02/2025, 1000 pedidos / 800 recebidos) — o que distingue o Mês/Ano do cadastro do mês do movimento.
 */
async function semeiaCadastro(c: Client): Promise<{ cad: { mes: string; ano: string } }> {
  const A = await artigo(c, "ITEST-AJ-A");
  const ordem = (await um<{ o: number }>(c, `select coalesce(max(ordem), 0) + 1 as o from public.meses where tenant_id = $1`, [T])).o;
  const mesId = (await um<{ id: string }>(c, `insert into public.meses (tenant_id, mes, ordem) values ($1,'CAD-MES',$2) returning id`, [T, ordem])).id;
  const anoId = (await um<{ id: string }>(c, `insert into public.anos (tenant_id, ano) values ($1,'CAD-2099') returning id`, [T])).id;
  await c.query(`update public.artigos set mes_id = $2, ano_id = $3 where id = $1`, [A, mesId, anoId]);
  const V = await variante(c, A, "AJ-V");
  await item(c, await oc(c, "recebido", "ITEST-AJ-OC", "2025-01-15", "2025-02-10"), A, V, 1000, 800);
  const cad = await um<{ mes: string; ano: string }>(c,
    `select me.mes::text as mes, an.ano::text as ano from public.artigos a join public.meses me on me.id = a.mes_id join public.anos an on an.id = a.ano_id where a.id = $1`, [A]);
  return { cad };
}

const CAMPOS_MES = ["nome", "codigo_variante", "mes", "ano", "oc_recebido_m", "oc_a_receber_m"];

type BlocoVar = { linha: Linha; meses: Linha[] };
type Bloco = { pai: Linha; variantes: BlocoVar[] };
/** Agrupa as linhas do nível 2 em artigo → variantes → linhas de mês (pela meta `_linha`; falha alto se faltar). */
function agrupa(n2: Linha[]): Map<string, Bloco> {
  const m = new Map<string, Bloco>();
  let cur: Bloco | null = null;
  let curVar: BlocoVar | null = null;
  n2.forEach((l, i) => {
    if (l._linha === "artigo") {
      cur = { pai: l, variantes: [] };
      curVar = null;
      m.set(String(l.nome), cur);
    } else if (l._linha === "variante") {
      if (!cur) throw new Error(`linha ${i}: variante antes de qualquer artigo`);
      curVar = { linha: l, meses: [] };
      cur.variantes.push(curVar);
    } else if (l._linha === "mes") {
      if (!curVar) throw new Error(`linha ${i}: linha de mes fora de uma variante`);
      curVar.meses.push(l);
    } else {
      throw new Error(`linha ${i}: sem _linha valida (${String(l._linha)})`);
    }
  });
  return m;
}
const mm = (l: Linha) => ({ mes: l.mes, ano: l.ano, oc_recebido_m: l.oc_recebido_m, oc_a_receber_m: l.oc_a_receber_m });
const porCodigo = (b: Bloco, cod: string) => {
  const v = b.variantes.find((x) => x.linha.codigo_variante === cod);
  expect(v, `variante ${cod}`).toBeTruthy();
  return v!;
};

describe.skipIf(!ehBancoLocal())("exportar_tecidos — por mês + tipo (20261231110000)", () => {
  it("gatilho (decisão A): mes+ano+recebido|a_receber+nível 2 → só os meses com valor (Fev recebido, Mar a receber, Abr recebido), meta _linha/_tipo em toda linha, demais colunas null", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      const r = await exporta(c, CAMPOS_MES, ["2"]);
      expect(r.colunas).toEqual(CAMPOS_MES);
      const n2 = r.niveis["2"] ?? [];
      // meta em TODA linha: _linha ∈ {artigo, variante, mes} e _tipo presente (texto); nada além das colunas pedidas + as 2 metas
      for (const l of n2) {
        expect(["artigo", "variante", "mes"], `_linha ${String(l._linha)}`).toContain(l._linha);
        expect(typeof l._tipo, "_tipo presente").toBe("string");
        expect(Object.keys(l).sort(), `chaves da linha ${String(l._linha)}`).toEqual([...CAMPOS_MES, "_linha", "_tipo"].sort());
      }
      const a = agrupa(n2).get("ITEST-TM-A")!;
      expect(a.variantes.map((v) => v.linha.codigo_variante).sort()).toEqual(["TM-V", "TM-V0", "TM-VR"]);
      const v = porCodigo(a, "TM-V");
      expect(v.meses.map(mm)).toEqual([
        // OC-A (1000 pedidos em jan, 800 recebidos em fev) e OC-C (50, sem data_pedido, recebida em abr) JÁ CHEGARAM: não são "a receber" em jan nem em "Sem data"
        { mes: "Fevereiro", ano: "2025", oc_recebido_m: 800, oc_a_receber_m: 0 },
        { mes: "Março", ano: "2025", oc_recebido_m: 0, oc_a_receber_m: 500 },
        { mes: "Abril", ano: "2025", oc_recebido_m: 50, oc_a_receber_m: 0 },
      ]);
      // a NOVA invariante: Σ A receber dos meses = A receber da cor (exato)
      expect(v.meses.reduce((x, l) => x + Number(l.oc_a_receber_m), 0)).toBe(Number(v.linha.oc_a_receber_m));
      // linhas de mês: nome e demais colunas vazias; só Mês, Ano, Recebido e A receber têm valor
      for (const l of v.meses) {
        expect(l.nome, "nome em branco na linha de mês").toBeNull();
        expect(l.codigo_variante).toBeNull();
        expect(l._linha).toBe("mes");
        expect(l._tipo).toBe(v.linha._tipo);
      }
      // a linha da variante segue com os números DA VARIANTE (líquido do rolo: 800 − 100 + 100 + 50); mes/ano dela = cadastro do artigo (vazios aqui)
      expect(v.linha.oc_recebido_m).toBe(850);
      expect(v.linha.oc_a_receber_m).toBe(500);
      expect(v.linha.nome).toBe("ITEST-TM-A");
      expect(v.linha.mes).toBeNull();
    });
  });

  it("Σ oc_recebido_m das linhas de mês = oc_recebido_m da variante e do artigo (fixture)", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const n2 = (await exporta(c, CAMPOS_MES, ["1", "2"])).niveis["2"] ?? [];
      const blocos = agrupa(n2);
      for (const nome of ["ITEST-TM-A", "ITEST-TM-B", "ITEST-TM-D"]) {
        const b = blocos.get(nome)!;
        let somaArtigo = 0;
        for (const v of b.variantes) {
          const soma = v.meses.reduce((s, l) => s + Number(l.oc_recebido_m), 0);
          expect(soma, `${nome}/${v.linha.codigo_variante}: Σ meses = variante`).toBeCloseTo(Number(v.linha.oc_recebido_m), 2);
          somaArtigo += soma;
        }
        expect(somaArtigo, `${nome}: Σ meses de todas as variantes = linha do artigo`).toBeCloseTo(Number(b.pai.oc_recebido_m), 2);
      }
      expect(blocos.get("ITEST-TM-A")!.pai.oc_recebido_m).toBe(1050); // V 850 + VR 200
    });
  });

  it("variante sem OC: nenhuma linha de mês; artigo sem variante: só a linha-pai", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const blocos = agrupa((await exporta(c, CAMPOS_MES, ["2"])).niveis["2"] ?? []);
      const v0 = porCodigo(blocos.get("ITEST-TM-A")!, "TM-V0");
      expect(v0.meses).toEqual([]);
      expect(v0.linha.oc_recebido_m).toBe(0);
      const x = blocos.get("ITEST-TM-X")!;
      expect(x.variantes).toEqual([]); // só a linha-pai (nenhuma variante, logo nenhuma linha de mês)
      expect(x.pai._linha).toBe("artigo");
    });
  });

  it("kg→m (decisão A): a linha de mês do artigo B converte pelo rendimento (a receber 10 kg = 20 m em maio; recebido 4 kg = 8 m em junho, e a OC de junho já chegou: A receber 0)", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      const b = agrupa((await exporta(c, CAMPOS_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TM-B")!;
      const vb = porCodigo(b, "TM-VB");
      expect(vb.meses.map(mm)).toEqual([
        { mes: "Maio", ano: "2025", oc_recebido_m: 0, oc_a_receber_m: 20 },
        { mes: "Junho", ano: "2025", oc_recebido_m: 8, oc_a_receber_m: 0 },
      ]);
      expect(vb.linha.oc_recebido_m).toBe(8);
      expect(vb.linha.oc_a_receber_m).toBe(20); // a linha da variante = o que FALTA chegar (OC encomendada) = a soma exata dos meses
    });
  });

  it("cancelado e rolo derivado ficam fora dos meses; reposição de troca conta 0 no recebido e (OC já recebida) nada no a receber", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      const ids = await semeia(c);
      const a = agrupa((await exporta(c, CAMPOS_MES, ["2"])).niveis["2"] ?? []).get("ITEST-TM-A")!;
      const v = porCodigo(a, "TM-V");
      // cancelado (300) e rolo derivado (100, OC com data de HOJE: se entrasse apareceria um mês de 2026 e o recebido passaria de 850) ficam de fora
      expect(v.meses.some((l) => l.ano === "2026" || l.ano === String(new Date().getFullYear()))).toBe(false);
      expect(v.meses.reduce((s, l) => s + Number(l.oc_a_receber_m), 0)).toBe(500); // só a OC-B (encomendada); as OCs recebidas (1000, 50) e os 300 cancelados não são "a receber"
      const rolo = await um<{ d: boolean }>(c, `select (rolo_origem_item_id is not null) as d from public.ocs_tecido where id = $1`, [ids.rolo]);
      expect(rolo.d, "o rolo do cenário é DERIVADO (tem item de origem)").toBe(true);
      // reposição de troca (VR): recebido = só o item original (200); a OC está recebida, então a pedida da reposição (60) NÃO é "a receber" (a cor também mostra 0)
      const vr = porCodigo(a, "TM-VR");
      expect(vr.meses.map(mm)).toEqual([{ mes: "Fevereiro", ano: "2025", oc_recebido_m: 200, oc_a_receber_m: 0 }]);
      expect(vr.linha.oc_a_receber_m).toBe(0);
      expect(vr.linha.oc_recebido_m).toBe(200);
    });
  });

  it("D4: rolo derivado inconsistente vira a linha `Ajuste de rolo` (Recebido da variante − Σ meses) depois dos meses; sem divergência a linha nunca existe", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await semeia(c);
      const blocos = agrupa((await exporta(c, CAMPOS_MES, ["2"])).niveis["2"] ?? []);
      // D: origem 100 (jul/2025), rolo derivado de 30 separados MAS item do rolo = 35 -> variante 105, meses 100, ajuste +5 (A receber 0, depois dos meses)
      const vd = porCodigo(blocos.get("ITEST-TM-D")!, "TM-VD");
      expect(vd.linha.oc_recebido_m).toBe(105);
      expect(vd.meses.map(mm)).toEqual([
        { mes: "Julho", ano: "2025", oc_recebido_m: 100, oc_a_receber_m: 0 }, // OC recebida: o pedido já chegou, não é "a receber" em julho
        { mes: "Ajuste de rolo", ano: "", oc_recebido_m: 5, oc_a_receber_m: 0 },
      ]);
      expect(vd.meses.at(-1)!._linha).toBe("mes");
      expect(vd.meses.reduce((s, l) => s + Number(l.oc_recebido_m), 0)).toBe(105);
      // as variantes COERENTES (V com rolo de 100 = 100 separados; VR; VB; V0) nunca ganham a linha
      for (const [nome, cod] of [["ITEST-TM-A", "TM-V"], ["ITEST-TM-A", "TM-VR"], ["ITEST-TM-A", "TM-V0"], ["ITEST-TM-B", "TM-VB"]] as const) {
        expect(porCodigo(blocos.get(nome)!, cod).meses.some((l) => l.mes === "Ajuste de rolo"), `${nome}/${cod}`).toBe(false);
      }
      // sem oc_recebido_m pedido a linha nao existe (so ha A receber): o ajuste e do Recebido
      const soAReceber = agrupa((await exporta(c, ["nome", "codigo_variante", "mes", "ano", "oc_a_receber_m"], ["2"])).niveis["2"] ?? []);
      expect(porCodigo(soAReceber.get("ITEST-TM-D")!, "TM-VD").meses.map((l) => l.mes), "OC recebida: sem A receber em mês nenhum, e o ajuste é do Recebido").toEqual([]);
    });
  });

  it("segurança (112000): data fora de 1900-01-01..2100-12-31 vira 'Sem data' (nenhum mês fantasma e a soma continua = variante); os limites do intervalo valem", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      // W1: ano 0001 e ano 9999 (sem o limite o eixo teria ~120 mil meses) + uma OC normal; os dois extremos caem em 'Sem data'
      const w1 = await artigo(c, "ITEST-TM-W1");
      const v1 = await variante(c, w1, "TM-VW1");
      await item(c, await oc(c, "recebido", "ITEST-TM-OCW1", "0001-01-01", "9999-12-01"), w1, v1, 40, 40);
      await item(c, await oc(c, "recebido", "ITEST-TM-OCW2", "2025-02-10", "2025-03-05"), w1, v1, 10, 10);
      // W2: 1 dia fora de cada lado (1899-12-31 e 2101-01-01): so a linha 'Sem data'
      const w2 = await artigo(c, "ITEST-TM-W2");
      const v2 = await variante(c, w2, "TM-VW2");
      await item(c, await oc(c, "recebido", "ITEST-TM-OCW3", "1899-12-31", "2101-01-01"), w2, v2, 5, 5);
      // W3: os limites DENTRO (1900-01-01 e 2100-12-31): são DATAS VÁLIDAS (não viram 'Sem data'); desde a 112000 só os 2 meses COM movimento aparecem (antes eram os 2412
      // meses contínuos de jan/1900 a dez/2100, quase todos 0 · 0)
      const w3 = await artigo(c, "ITEST-TM-W3");
      const v3 = await variante(c, w3, "TM-VW3");
      await item(c, await oc(c, "recebido", "ITEST-TM-OCW4", "1900-01-01", "1900-01-31"), w3, v3, 7, 7);
      await item(c, await oc(c, "recebido", "ITEST-TM-OCW5", "2100-12-31", "2100-12-31"), w3, v3, 3, 3);
      const blocos = agrupa((await exporta(c, CAMPOS_MES, ["2"])).niveis["2"] ?? []);
      const b1 = porCodigo(blocos.get("ITEST-TM-W1")!, "TM-VW1");
      expect(b1.meses.map(mm)).toEqual([
        // as 2 OCs estão recebidas: nada "a receber" (fev/2025 some); recebimento de 2025-03 e o balde "Sem data" (entrega fora de 1900–2100)
        { mes: "Março", ano: "2025", oc_recebido_m: 10, oc_a_receber_m: 0 },
        { mes: "Sem data", ano: "Sem data", oc_recebido_m: 40, oc_a_receber_m: 0 },
      ]);
      expect(b1.meses.reduce((x, l) => x + Number(l.oc_recebido_m), 0)).toBe(b1.linha.oc_recebido_m); // 50 = 50: nada de Ajuste de rolo
      const b2 = porCodigo(blocos.get("ITEST-TM-W2")!, "TM-VW2");
      expect(b2.meses.map(mm)).toEqual([{ mes: "Sem data", ano: "Sem data", oc_recebido_m: 5, oc_a_receber_m: 0 }]);
      expect(b2.linha.oc_recebido_m).toBe(5);
      const b3 = porCodigo(blocos.get("ITEST-TM-W3")!, "TM-VW3");
      expect(b3.meses.map(mm), "só os meses com movimento: os limites 1900-01 e 2100-12 valem, e nada entre eles").toEqual([
        { mes: "Janeiro", ano: "1900", oc_recebido_m: 7, oc_a_receber_m: 0 },
        { mes: "Dezembro", ano: "2100", oc_recebido_m: 3, oc_a_receber_m: 0 },
      ]);
      expect(b3.meses.reduce((x, l) => x + Number(l.oc_recebido_m), 0)).toBe(b3.linha.oc_recebido_m); // 10 = 10
    });
  });

  it("(112000) defeito A: no modo por mês a linha do ARTIGO (nível 1 e 2) e a da COR saem com Mês/Ano em branco; as linhas de mês levam o mês do movimento", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const { cad } = await semeiaCadastro(c);
      const r = await exporta(c, CAMPOS_MES, ["1", "2"]);
      const n1 = (r.niveis["1"] ?? []).find((l) => l.nome === "ITEST-AJ-A")!;
      expect(n1, "linha do artigo no nível 1").toBeTruthy();
      expect([n1._linha, n1.mes, n1.ano], "nível 1 no modo por mês: artigo sem Mês/Ano").toEqual(["artigo", null, null]);
      const b = agrupa(r.niveis["2"] ?? []).get("ITEST-AJ-A")!;
      expect([b.pai._linha, b.pai.mes, b.pai.ano], "nível 2: a linha do artigo").toEqual(["artigo", null, null]);
      const v = porCodigo(b, "AJ-V");
      expect([v.linha._linha, v.linha.mes, v.linha.ano], "nível 2: a linha da cor").toEqual(["variante", null, null]);
      expect(v.meses.map(mm)).toEqual([{ mes: "Fevereiro", ano: "2025", oc_recebido_m: 800, oc_a_receber_m: 0 }]); // jan: o pedido já chegou (não é "a receber")
      // o cadastro do tecido existe de verdade (senão o teste seria vácuo): fora do modo por mês é ele que sai
      expect(cad).toEqual({ mes: "CAD-MES", ano: "CAD-2099" });
      const normal = await exporta(c, ["nome", "codigo_variante", "mes", "ano"], ["1", "2"]);
      expect((normal.niveis["1"] ?? []).find((l) => l.nome === "ITEST-AJ-A")).toMatchObject({ mes: "CAD-MES", ano: "CAD-2099" });
      expect((normal.niveis["2"] ?? []).filter((l) => l.nome === "ITEST-AJ-A" || l.codigo_variante === "AJ-V").every((l) => l.mes === "CAD-MES" && l.ano === "CAD-2099")).toBe(true);
    });
  });

  it("(112000) defeito A: FORA do modo por mês o Mês/Ano do cadastro continua (só nível 1; sem Ano; sem Recebido/A receber; só por pedido sem Mês+Ano)", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      await semeiaCadastro(c);
      const cadastro = { mes: "CAD-MES", ano: "CAD-2099" };
      const artigoE = (r: Ret, nivel: string) => (r.niveis[nivel] ?? []).filter((l) => l.nome === "ITEST-AJ-A");
      // (1) só o nível 1, mesmo com mes+ano+recebido marcados (o gatilho exige o nível 2)
      const so1 = await exporta(c, ["nome", "mes", "ano", "oc_recebido_m"], ["1"]);
      expect(artigoE(so1, "1")[0]).toMatchObject(cadastro);
      // (2) nível 2 com mes+ano mas sem Recebido/A receber: sem gatilho (só o Pedido)
      const semMedida = await exporta(c, ["nome", "codigo_variante", "mes", "ano", "oc_pedido_m"], ["2"]);
      const l2 = (semMedida.niveis["2"] ?? []).filter((l) => l.nome === "ITEST-AJ-A" || l.codigo_variante === "AJ-V");
      expect(l2).toHaveLength(2);
      for (const l of l2) expect(l, "pai e cor com o cadastro").toMatchObject(cadastro);
      // (3) nível 2 com Recebido mas SÓ o Mês (sem Ano): sem gatilho
      const soMes = await exporta(c, ["nome", "codigo_variante", "mes", "oc_recebido_m"], ["2"]);
      for (const l of (soMes.niveis["2"] ?? []).filter((x) => x.nome === "ITEST-AJ-A" || x.codigo_variante === "AJ-V")) expect(l.mes).toBe("CAD-MES");
      // (4) SÓ por pedido (Nº do pedido + Recebido, Mês marcado mas SEM Ano): v_ped sem v_mes — a linha do artigo e a da cor mantêm o cadastro; a de pedido, não
      const soPedido = await exporta(c, ["nome", "codigo_variante", "mes", "oc_numero_pedido", "oc_recebido_m"], ["2"]);
      const bp = (soPedido.niveis["2"] ?? []);
      expect(bp.some((l) => l._linha === "pedido")).toBe(true);
      for (const l of bp.filter((x) => x._linha === "artigo" || x._linha === "variante")) {
        if (l.nome === "ITEST-AJ-A" || l.codigo_variante === "AJ-V") expect(l.mes, `${String(l._linha)} no modo só por pedido`).toBe("CAD-MES");
      }
      for (const l of bp.filter((x) => x._linha === "pedido")) expect(l.mes).toBeNull();
    });
  });

  it("(112000) defeito A: por mês + Nº do pedido juntos — artigo e cor também saem sem Mês/Ano; as linhas de pedido seguem sem Mês/Ano", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      await semeiaCadastro(c);
      const r = await exporta(c, ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"], ["2"]);
      const doA = (r.niveis["2"] ?? []).filter((l) => l.nome === "ITEST-AJ-A"); // a linha do artigo e a da cor (a cor repete o nome do pai)
      expect(doA.map((l) => l._linha)).toEqual(["artigo", "variante"]);
      for (const l of doA) expect([l.mes, l.ano], String(l._linha)).toEqual([null, null]);
      expect((r.niveis["2"] ?? []).filter((x) => x._linha === "pedido").every((l) => l.mes === null && l.ano === null)).toBe(true);
    });
  });

  it("(112000) defeito B (decisão A): só meses COM movimento — sem mês-lacuna (dez/2024–fev/2025), nunca 0 · 0 (reposição de troca, item zerado, Sem data zerado), em ordem cronológica", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const A = await artigo(c, "ITEST-AJ-B");
      // VL: uma OC ENCOMENDADA em nov/2024 (100 a receber) e uma recebida em mar/2025 (pedido e entrega em março, 100/100) — o meio (dez..fev) é lacuna e não vira linha;
      // a OC recebida NÃO é "a receber" em março (já chegou): março só tem o Recebido
      const vl = await variante(c, A, "AJ-VL");
      await item(c, await oc(c, "encomendado", "ITEST-AJ-OCL1", "2024-11-15", null), A, vl, 100);
      await item(c, await oc(c, "recebido", "ITEST-AJ-OCL2", "2025-03-01", "2025-03-20"), A, vl, 100, 100);
      // VR: reposição de troca — o ORIGINAL (jan/2025: pedida 200, recebida 200) e a reposição numa OC RECEBIDA de fev/2025 que chega em mar/2025 com recebida vazia:
      // as duas OCs já chegaram (nada "a receber"); o recebido da reposição é 0 — os baldes de fev (pedido) e mar (entrega) existem MAS valem 0 · 0 (não podem virar linha)
      const vr = await variante(c, A, "AJ-VR");
      const orig = await item(c, await oc(c, "recebido", "ITEST-AJ-OCR1", "2025-01-10", "2025-01-20"), A, vr, 200, 200);
      await item(c, await oc(c, "recebido", "ITEST-AJ-OCR2", "2025-02-01", "2025-03-01"), A, vr, 60, null, { substitui: orig });
      // VZ: OC recebida SEM data_pedido e com entrega em mai/2025, item de 0 m: os 2 baldes (Sem data e Maio) valem 0 · 0 — nenhuma linha
      const vz = await variante(c, A, "AJ-VZ");
      await item(c, await oc(c, "recebido", "ITEST-AJ-OCZ", null, "2025-05-01"), A, vz, 0, 0);
      // VS: Sem data COM valor (≠ 0) continua aparecendo: OC ENCOMENDADA sem data_pedido (30 a receber); a RECEBIDA sem data_pedido (20/20, entrega em jun/2025) NÃO entra em "Sem data"
      const vs = await variante(c, A, "AJ-VS");
      await item(c, await oc(c, "encomendado", "ITEST-AJ-OCS", null, null), A, vs, 30);
      await item(c, await oc(c, "recebido", "ITEST-AJ-OCS2", null, "2025-06-10"), A, vs, 20, 20);
      const r = await exporta(c, CAMPOS_MES, ["2"]);
      const b = agrupa(r.niveis["2"] ?? []).get("ITEST-AJ-B")!;
      expect(porCodigo(b, "AJ-VL").meses.map(mm)).toEqual([
        { mes: "Novembro", ano: "2024", oc_recebido_m: 0, oc_a_receber_m: 100 },
        { mes: "Março", ano: "2025", oc_recebido_m: 100, oc_a_receber_m: 0 },
      ]);
      expect(porCodigo(b, "AJ-VR").meses.map(mm)).toEqual([{ mes: "Janeiro", ano: "2025", oc_recebido_m: 200, oc_a_receber_m: 0 }]);
      expect(porCodigo(b, "AJ-VZ").meses, "tudo zerado: nenhuma linha de mês (nem Sem data)").toEqual([]);
      expect(porCodigo(b, "AJ-VS").meses.map(mm)).toEqual([
        { mes: "Junho", ano: "2025", oc_recebido_m: 20, oc_a_receber_m: 0 },
        { mes: "Sem data", ano: "Sem data", oc_recebido_m: 0, oc_a_receber_m: 30 },
      ]);
      // a regra geral, na loja inteira: nenhuma linha de mês (fora o ajuste de rolo, que só nasce com Recebido ≠ 0) com Recebido = 0 E A receber = 0
      const zeradas = (r.niveis["2"] ?? []).filter((l) => l._linha === "mes" && Number(l.oc_recebido_m) === 0 && Number(l.oc_a_receber_m) === 0);
      expect(zeradas, "linhas de mês 0 · 0").toEqual([]);
      // as somas fecham com a cor: Σ Recebido dos meses = Recebido da cor E (decisão A) Σ A receber dos meses (+ "Sem data") = A receber da cor
      for (const v of b.variantes) {
        expect(v.meses.reduce((x, l) => x + Number(l.oc_recebido_m), 0), `${String(v.linha.codigo_variante)} Σ Recebido`).toBeCloseTo(Number(v.linha.oc_recebido_m), 2);
        expect(v.meses.reduce((x, l) => x + Number(l.oc_a_receber_m), 0), `${String(v.linha.codigo_variante)} Σ A receber`).toBeCloseTo(Number(v.linha.oc_a_receber_m), 2);
      }
      expect(porCodigo(b, "AJ-VL").linha.oc_a_receber_m).toBe(100);
      expect(porCodigo(b, "AJ-VS").linha.oc_a_receber_m).toBe(30);
    });
  });

  it("(112000, ajuste 2) só as colunas MARCADAS decidem se o mês aparece: só Recebido → o mês só com pedido some; só A receber → o mês só com recebimento some; as duas → como antes", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const A = await artigo(c, "ITEST-AJ2");
      const V = await variante(c, A, "AJ2-V");
      // OC-1: pedido jan, chega em mar (100/100: já chegou — nada "a receber"); OC-2 ENCOMENDADA em fev (40); OC-3: sem data_pedido, chega em abr (20/20);
      // OC-4 ENCOMENDADA em jan (60); OC-5 ENCOMENDADA sem data (15)
      await item(c, await oc(c, "recebido", "ITEST-AJ2-OC1", "2025-01-10", "2025-03-10"), A, V, 100, 100);
      await item(c, await oc(c, "encomendado", "ITEST-AJ2-OC2", "2025-02-05", null), A, V, 40);
      await item(c, await oc(c, "recebido", "ITEST-AJ2-OC3", null, "2025-04-01"), A, V, 20, 20);
      await item(c, await oc(c, "encomendado", "ITEST-AJ2-OC4", "2025-01-20", null), A, V, 60);
      await item(c, await oc(c, "encomendado", "ITEST-AJ2-OC5", null, null), A, V, 15);
      const meses = async (campos: string[]) => porCodigo(agrupa((await exporta(c, campos, ["2"])).niveis["2"] ?? []).get("ITEST-AJ2")!, "AJ2-V");
      const base = ["nome", "codigo_variante", "mes", "ano"];
      // as duas marcadas: todos os meses com valor (jan e fev só a receber, mar e abr só recebido, Sem data só a receber)
      const ambas = await meses([...base, "oc_recebido_m", "oc_a_receber_m"]);
      expect(ambas.meses.map(mm)).toEqual([
        { mes: "Janeiro", ano: "2025", oc_recebido_m: 0, oc_a_receber_m: 60 },
        { mes: "Fevereiro", ano: "2025", oc_recebido_m: 0, oc_a_receber_m: 40 },
        { mes: "Março", ano: "2025", oc_recebido_m: 100, oc_a_receber_m: 0 },
        { mes: "Abril", ano: "2025", oc_recebido_m: 20, oc_a_receber_m: 0 },
        { mes: "Sem data", ano: "Sem data", oc_recebido_m: 0, oc_a_receber_m: 15 },
      ]);
      // só Recebido: só os meses em que CHEGOU algo (a coluna oculta A receber não conta)
      const soRec = await meses([...base, "oc_recebido_m"]);
      expect(soRec.meses.map((l) => [l.mes, l.ano, l.oc_recebido_m, "oc_a_receber_m" in l])).toEqual([
        ["Março", "2025", 100, false],
        ["Abril", "2025", 20, false],
      ]);
      // Σ Recebido dos meses = Recebido da cor (os meses omitidos têm Recebido 0)
      expect(soRec.meses.reduce((x, l) => x + Number(l.oc_recebido_m), 0)).toBe(Number(soRec.linha.oc_recebido_m));
      expect(soRec.linha.oc_recebido_m).toBe(120);
      // só A receber: só os meses em que FALTA chegar algo; Σ = A receber da cor (60 + 40 + 15 = 115)
      const soAr = await meses([...base, "oc_a_receber_m"]);
      expect(soAr.meses.map((l) => [l.mes, l.ano, l.oc_a_receber_m, "oc_recebido_m" in l])).toEqual([
        ["Janeiro", "2025", 60, false],
        ["Fevereiro", "2025", 40, false],
        ["Sem data", "Sem data", 15, false],
      ]);
      expect(soAr.meses.reduce((x, l) => x + Number(l.oc_a_receber_m), 0)).toBe(Number(soAr.linha.oc_a_receber_m));
      expect(soAr.linha.oc_a_receber_m).toBe(115);
      // nenhuma linha de mês com TODAS as colunas marcadas em 0 (nos 3 casos)
      for (const [campos, marcadas] of [[[...base, "oc_recebido_m"], ["oc_recebido_m"]], [[...base, "oc_a_receber_m"], ["oc_a_receber_m"]]] as const) {
        const n2 = (await exporta(c, [...campos], ["2"])).niveis["2"] ?? [];
        expect(n2.filter((l) => l._linha === "mes" && marcadas.every((k) => Number(l[k]) === 0)), `linhas de mês com ${marcadas.join(",")} = 0`).toEqual([]);
      }
      // Nº do pedido dentro do mês: a mesma regra (só Recebido marcado: só as linhas de pedido de quem recebeu)
      const n2p = (await exporta(c, [...base, "oc_numero_pedido", "oc_recebido_m"], ["2"])).niveis["2"] ?? [];
      const i0 = n2p.findIndex((l) => l._linha === "artigo" && l.nome === "ITEST-AJ2");
      const bloco = n2p.slice(i0 + 2); // pula artigo e variante
      const porMes: [string, [string, number][]][] = [];
      for (const l of bloco) {
        if (l._linha === "artigo") break;
        if (l._linha === "mes") porMes.push([`${String(l.mes)}`, []]);
        else if (l._linha === "pedido") porMes.at(-1)![1].push([String(l.oc_numero_pedido), Number(l.oc_recebido_m)]);
      }
      expect(porMes).toEqual([
        ["Março", [["ITEST-AJ2-OC1", 100]]],
        ["Abril", [["ITEST-AJ2-OC3", 20]]],
      ]);
    });
  });

  it("segurança: o artigo do item só vale se for da PRÓPRIA loja (a.tenant_id = _tenant): artigo kg de outra loja não converte kg→m nos meses nem no Pedido", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      await comoUsuario(c, USER_TESTE);
      const meu = await artigo(c, "ITEST-TM-CRUZ");
      const v = await variante(c, meu, "TM-VCRUZ");
      // artigo de OUTRA loja (kg, rendimento 5) no item de uma OC DESTA loja: dado cruzado entre lojas
      const alheio = (await um<{ id: string }>(c, `insert into artigos (tenant_id, nome, unidade_medida, rendimento) values ($1,'ITEST-TM-ALHEIO','kg',5) returning id`, [AVE_RARA])).id;
      await item(c, await oc(c, "recebido", "ITEST-TM-OCX", "2025-01-10", "2025-01-20"), alheio, v, 10, 10);
      const r = await exporta(c, ["nome", "codigo_variante", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "oc_pedido_m"], ["2"]);
      const x = porCodigo(agrupa(r.niveis["2"] ?? []).get("ITEST-TM-CRUZ")!, "TM-VCRUZ");
      // o artigo alheio nao vale: a quantidade fica como esta (10), nao 10 x 5 = 50 - nos meses e no Pedido da linha da variante (CTE oc)
      expect(mm(x.meses[0])).toEqual({ mes: "Janeiro", ano: "2025", oc_recebido_m: 10, oc_a_receber_m: 0 }); // OC recebida: o pedido já chegou
      expect(x.linha.oc_pedido_m).toBe(10);
      // o core de estoque (fonte do Recebido da variante) nao e desta migration e segue lendo o artigo do item; a diferenca NAO e escondida: sai no ajuste
      expect(x.meses.reduce((s, l) => s + Number(l.oc_recebido_m), 0)).toBe(x.linha.oc_recebido_m);
    });
  });

  it("filtro de categoria no modo por mês: só o artigo da categoria (EXISTS, 1 linha por tecido), com as linhas de mês dele; o total é o do recorte", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      const ids = await semeia(c);
      const cat = (await um<{ id: string }>(c, `insert into categorias_tecido (tenant_id, nome) values ($1, 'ITEST-TM-CAT-F') returning id`, [T])).id;
      await c.query(`insert into artigo_categorias_tecido (tenant_id, artigo_id, categoria_tecido_id) values ($1,$2,$3)`, [T, ids.B, cat]);
      await comoUsuario(c, USER_TESTE);
      const r = (await um<{ j: Ret }>(c, `select public.exportar_tecidos($1, $2::text[], $3::text[], null) as j`, [cat, CAMPOS_MES, ["2"]])).j;
      expect(r.total).toBe(1);
      const blocos = agrupa(r.niveis["2"] ?? []);
      expect([...blocos.keys()]).toEqual(["ITEST-TM-B"]);
      expect(porCodigo(blocos.get("ITEST-TM-B")!, "TM-VB").meses.map(mm)).toEqual([
        { mes: "Maio", ano: "2025", oc_recebido_m: 0, oc_a_receber_m: 20 },
        { mes: "Junho", ano: "2025", oc_recebido_m: 8, oc_a_receber_m: 0 },
      ]);
    });
  });

  it("catálogo: `tipo` entra logo depois de `subcategoria_tecido` (29 chaves, sem comentário dentro do array)", async () => {
    await withTx(async (c) => {
      await voltaEntradaExportSePreciso(c); // sob ENTRADA_TXN=1 a 260000 (+5 chaves da Entrada, por cima da 111000/112000) sai antes: este caso lê o catálogo da 110000/111000
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure) as d`)).d;
      const m = def.match(/v_catalogo constant text\[\] := ARRAY\[([^\]]*)\];/);
      expect(m, "v_catalogo nao encontrado no corpo vivo").toBeTruthy();
      expect(m![1], "comentario dentro do v_catalogo quebraria o anti-drift do lado TS").not.toMatch(/--/);
      const chaves = [...m![1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
      // 20261231111000 (Nº do pedido, por cima desta): com ela viva `oc_numero_pedido` entra no FIM (30 chaves); sem ela o catálogo é o desta (29)
      expect(chaves.slice(0, CATALOGO_DEPOIS.length)).toEqual(CATALOGO_DEPOIS);
      expect(chaves.slice(CATALOGO_DEPOIS.length)).toEqual(chaves.length > CATALOGO_DEPOIS.length ? ["oc_numero_pedido"] : []);
      expect(CATALOGO_DEPOIS).toHaveLength(29);
    });
  });

  it("tipo: papel mais usado nas fichas, desempate tecido>forro>entretela, 'Sem uso nas fichas'; artigo com 2 papéis; vale nos 2 níveis, sem mês", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const nomes: Record<string, string> = {};
      const mk = async (nome: string, usos: ["tecido" | "forro" | "entretela", number][]) => {
        const id = await artigo(c, nome);
        await variante(c, id, `${nome}-V`);
        for (const [t, n] of usos) await usoEmFicha(c, id, t, n);
        nomes[nome] = id;
      };
      await mk("ITEST-TM-T1-SEMUSO", []);
      await mk("ITEST-TM-T2-ENTRE", [["entretela", 1]]);
      await mk("ITEST-TM-T3-FORRO", [["forro", 1]]);
      await mk("ITEST-TM-T4-TECIDO", [["tecido", 2]]);
      await mk("ITEST-TM-T5-DOIS", [["tecido", 1], ["forro", 2]]); // 2 papéis: forro é o mais usado
      await mk("ITEST-TM-T6-EMPATE", [["tecido", 1], ["forro", 1]]); // empate: tecido
      await mk("ITEST-TM-T7-EMPATE", [["forro", 1], ["entretela", 1]]); // empate: forro
      const esperado: Record<string, string> = {
        "ITEST-TM-T1-SEMUSO": "Sem uso nas fichas", "ITEST-TM-T2-ENTRE": "Entretela", "ITEST-TM-T3-FORRO": "Forro", "ITEST-TM-T4-TECIDO": "Tecido",
        "ITEST-TM-T5-DOIS": "Forro", "ITEST-TM-T6-EMPATE": "Tecido", "ITEST-TM-T7-EMPATE": "Forro",
      };
      const r = await exporta(c, ["nome", "codigo_variante", "tipo"], ["1", "2"]);
      expect(r.colunas).toEqual(["nome", "codigo_variante", "tipo"]);
      for (const nivel of ["1", "2"]) {
        for (const [nome, rotulo] of Object.entries(esperado)) {
          const ls = (r.niveis[nivel] ?? []).filter((l) => l.nome === nome);
          expect(ls.length, `${nome} no nivel ${nivel}`).toBe(nivel === "1" ? 1 : 2); // nivel 2: pai + 1 variante
          for (const l of ls) {
            expect(l.tipo, `${nome} (nivel ${nivel})`).toBe(rotulo);
            expect("_linha" in l || "_tipo" in l, "fora do modo por mes nao ha meta").toBe(false);
          }
        }
      }
      // a ORDEM fora do modo por mes segue sendo nome, id (nao muda por causa do tipo)
      const ordemNome = (r.niveis["1"] ?? []).map((l) => String(l.nome)).filter((n) => n in esperado);
      expect(ordemNome).toEqual([...ordemNome].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    });
  });

  it("ordem no modo por mês: Tipo (Tecido, Forro, Entretela, Sem uso) → Categoria → Subcategoria → nome → id; _limite corta DEPOIS dessa ordem; fora do modo, ORDER BY nome, id", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const catA = (await um<{ id: string }>(c, `insert into categorias_tecido (tenant_id, nome) values ($1,'ITEST-TM-CAT-A') returning id`, [T])).id;
      const catB = (await um<{ id: string }>(c, `insert into categorias_tecido (tenant_id, nome) values ($1,'ITEST-TM-CAT-B') returning id`, [T])).id;
      const sub1 = (await um<{ id: string }>(c, `insert into subcategorias_tecido (tenant_id, nome, categoria_tecido_id) values ($1,'S1',$2) returning id`, [T, catA])).id;
      const sub2 = (await um<{ id: string }>(c, `insert into subcategorias_tecido (tenant_id, nome, categoria_tecido_id) values ($1,'S2',$2) returning id`, [T, catA])).id;
      const cat = async (art: string, categoria: string, sub: string | null) =>
        c.query(`insert into artigo_categorias_tecido (tenant_id, artigo_id, categoria_tecido_id, subcategoria_tecido_id) values ($1,$2,$3,$4)`, [T, art, categoria, sub]);
      const mk = async (nome: string, tipo: "tecido" | "forro" | "entretela" | null) => {
        const id = await artigo(c, nome);
        await variante(c, id, `${nome}-V`);
        if (tipo) await usoEmFicha(c, id, tipo);
        return id;
      };
      // um artigo de cada Tipo, com NOMES que contradizem a ordem do Tipo (O1 sem uso vem primeiro por nome)
      await mk("ITEST-TM-O1-SEMUSO", null);
      await mk("ITEST-TM-O2-ENTRE", "entretela");
      await mk("ITEST-TM-O3-FORRO", "forro");
      await mk("ITEST-TM-O4-TECIDO", "tecido");
      // dentro do mesmo Tipo (Tecido): Categoria (texto agregado, sem categoria por último) → Subcategoria → nome
      const c1 = await mk("ITEST-TM-C1-A", "tecido"); await cat(c1, catB, null);
      const c2 = await mk("ITEST-TM-C2-B", "tecido"); await cat(c2, catA, sub2);
      const c3 = await mk("ITEST-TM-C3-C", "tecido"); await cat(c3, catA, sub1);
      await mk("ITEST-TM-C4-D", "tecido"); // sem categoria: por último dentro do Tipo
      const meus = (r: Ret) =>
        (r.niveis["2"] ?? []).filter((l) => l._linha === "artigo" && /^ITEST-TM-[OC]/.test(String(l.nome))).map((l) => String(l.nome));
      const r = await exporta(c, ["nome", "mes", "ano", "oc_recebido_m", "tipo", "categorias", "subcategoria_tecido"], ["2"]);
      const ordem = meus(r);
      // Tecido (O4 + os 4 com categoria: C3 (A,S1), C2 (A,S2), C1 (B), depois os sem categoria por nome: C4-D, O4-TECIDO), Forro, Entretela, Sem uso
      expect(ordem).toEqual([
        "ITEST-TM-C3-C", "ITEST-TM-C2-B", "ITEST-TM-C1-A", "ITEST-TM-C4-D", "ITEST-TM-O4-TECIDO",
        "ITEST-TM-O3-FORRO", "ITEST-TM-O2-ENTRE", "ITEST-TM-O1-SEMUSO",
      ]);
      // as linhas de cada artigo ficam juntas (pai, variante, linhas de mês) e a meta _tipo concorda com a ordem
      const rotuloPorNome = new Map((r.niveis["2"] ?? []).filter((l) => l._linha === "artigo").map((l) => [String(l.nome), String(l._tipo)]));
      expect(rotuloPorNome.get("ITEST-TM-O4-TECIDO")).toBe("Tecido");
      expect(rotuloPorNome.get("ITEST-TM-O3-FORRO")).toBe("Forro");
      expect(rotuloPorNome.get("ITEST-TM-O2-ENTRE")).toBe("Entretela");
      expect(rotuloPorNome.get("ITEST-TM-O1-SEMUSO")).toBe("Sem uso nas fichas");
      // rank (que ordena) e rótulo (que se exibe) concordam em TODOS os artigos da loja: _tipo nunca recua na sequência Tecido→Forro→Entretela→Sem uso
      const seq = ["Tecido", "Forro", "Entretela", "Sem uso nas fichas"];
      let ult = -1;
      for (const l of (r.niveis["2"] ?? []).filter((x) => x._linha === "artigo")) {
        const p = seq.indexOf(String(l._tipo));
        expect(p, `_tipo ${String(l._tipo)} desconhecido`).toBeGreaterThanOrEqual(0);
        expect(p, `${String(l.nome)}: _tipo fora de ordem`).toBeGreaterThanOrEqual(ult);
        ult = p;
      }
      // _limite: o recorte sai DEPOIS da ordem por Tipo (os N primeiros do modo por mês), e o total não muda
      const cheio = (await exporta(c, ["nome", "mes", "ano", "oc_recebido_m"], ["2"])).niveis["2"] ?? [];
      const lim = await exporta(c, ["nome", "mes", "ano", "oc_recebido_m"], ["2"], 3);
      const cheioArt = cheio.filter((l) => l._linha === "artigo").map((l) => String(l.nome));
      const limArt = (lim.niveis["2"] ?? []).filter((l) => l._linha === "artigo").map((l) => String(l.nome));
      expect(limArt).toEqual(cheioArt.slice(0, 3));
      expect(lim.total, "total = artigos do recorte antes do _limite").toBe(r.total);
      // fora do modo por mês (sem mes/ano): ordem por nome, id — como hoje
      const fora = (await exporta(c, ["nome", "tipo"], ["1"])).niveis["1"] ?? [];
      const nomes = fora.map((l) => String(l.nome));
      expect(nomes).toEqual([...nomes].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    });
  });

  it("oc_pedido_m continua aceito pelo servidor (nos 2 modos); nas linhas de mês ele sai vazio", async () => {
    await withTx(async (c) => {
      await semeia(c);
      const normal = await exporta(c, ["nome", "oc_pedido_m"], ["1"]);
      expect(normal.colunas).toEqual(["nome", "oc_pedido_m"]);
      const a = (normal.niveis["1"] ?? []).find((l) => l.nome === "ITEST-TM-A")!;
      expect(a.oc_pedido_m).toBe(1810); // V: 1000+500+50 = 1550 (cancelado e rolo derivado fora) + VR 200+60 = 260
      const mes = await exporta(c, ["nome", "codigo_variante", "mes", "ano", "oc_recebido_m", "oc_pedido_m"], ["2"]);
      const blocos = agrupa(mes.niveis["2"] ?? []);
      const v = porCodigo(blocos.get("ITEST-TM-A")!, "TM-V");
      expect(v.meses.length).toBeGreaterThan(0);
      for (const l of v.meses) expect(l.oc_pedido_m, "Pedido nas linhas de mês: vazio").toBeNull();
      expect(v.linha.oc_pedido_m).toBe(1550);
    });
  });

  it("wrapper exportar_tecidos intocado (md5 d7f4b182…): só repassa ao _core", async () => {
    await withTx(async (c) => {
      const w = await um<{ d: string; m: string }>(c,
        `select pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure) as d,
                md5(pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure)) as m`);
      expect(w.m.startsWith(TECMES_MD5_WRAPPER_PREFIXO), `wrapper md5 ${w.m}`).toBe(true);
      expect(w.d).toContain("public._exportar_tecidos_core(v_tenant, _categoria, _campos, _niveis, _limite)");
    });
  });

  it("ACL do _core: só service_role (REVOKE dos 3), DEFINER STABLE search_path=public; md5 no DEPOIS", async () => {
    await withTx(async (c) => {
      await aplicaTecmes(c);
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
      expect(await tecmesViva(c)).toBe(true);
      expect(r.m, "o core vivo nao e mais o ANTES").not.toBe(TECMES_MD5_ANTES);
    });
  });

  it("trava: só catálogo — a ida e o _down não tomam nenhuma trava de relação de public (diferença de pg_locks)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      // volta o core ao ANTES (LIFO) ANTES de medir: a medição é do _down e da ida DE VERDADE
      await voltaTecmesSePreciso(c);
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
          await aplicarArquivo(c, TECMES_DOWN); // no-op sobre o ANTES
          await aplicarArquivo(c, TECMES_MIG); // a ida DE VERDADE (ANTES -> DEPOIS)
          await aplicarArquivo(c, TECMES_DOWN); // e a volta DE VERDADE (DEPOIS -> ANTES)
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

  it("idempotente; _down devolve a9b86fc2 (texto de ANTES) e a mesma ACL; ida de novo volta ao mesmo md5", async () => {
    await withTx(async (c) => {
      const md5 = async () => (await um<{ m: string }>(c, `select md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m`)).m;
      const acl = async () => (await um<{ a: string }>(c, `select proacl::text as a from pg_proc where oid = '${TECMES_SIG_CORE}'::regprocedure`)).a;
      try {
        await voltaTecmesSePreciso(c); // LIFO: o que estiver por cima da 110000 sai primeiro
        expect(await md5(), "ANTES").toBe(TECMES_MD5_ANTES);
        const aclAntes = await acl();
        await aplicarArquivo(c, TECMES_MIG);
        const depois = await md5();
        expect(depois).not.toBe(TECMES_MD5_ANTES);
        expect(depois, "md5 DEPOIS do helper = o do arquivo").toBe(TECMES_MD5_DEPOIS);
        await aplicarArquivo(c, TECMES_MIG); // idempotente
        expect(await md5()).toBe(depois);
        expect(await acl(), "ACL preservada na ida").toBe(aclAntes);
        await aplicarArquivo(c, TECMES_DOWN);
        expect(await md5(), "_down devolve o ANTES").toBe(TECMES_MD5_ANTES);
        await aplicarArquivo(c, TECMES_DOWN); // idempotente (no-op)
        expect(await md5()).toBe(TECMES_MD5_ANTES);
        expect(await acl(), "ACL preservada na volta").toBe(aclAntes);
        await aplicarArquivo(c, TECMES_MIG);
        expect(await md5(), "ida de novo = mesmo texto").toBe(depois);
      } finally {
        await zeraTravas(c);
      }
    });
  });

  it("guardas: a ida e o _down recusam o core com outro texto (outra frente mexeu); a ida recusa dependência sem as colunas de CQ", async () => {
    await withTx(async (c) => {
      await voltaTecmesSePreciso(c);
      const tenta = async (arquivo: string): Promise<string> => {
        await c.query("SAVEPOINT tm_g");
        try {
          await aplicarArquivo(c, arquivo);
          return "PASSOU";
        } catch (e) {
          return String((e as Error).message);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tm_g");
          await c.query("RELEASE SAVEPOINT tm_g");
          await zeraTravas(c);
        }
      };
      const adulterado = `CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer)
        RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT '{}'::jsonb $$`;
      for (const arquivo of [TECMES_MIG, TECMES_DOWN]) {
        await c.query("SAVEPOINT tm_ext");
        try {
          await c.query(adulterado);
          expect(await tenta(arquivo), arquivo).toMatch(/tecmes_(dep|down): .*_exportar_tecidos_core.*texto inesperado/);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tm_ext");
          await c.query("RELEASE SAVEPOINT tm_ext");
        }
      }
      // a ida recusa se o core de estoque perdeu as colunas recebido_cq_*_m (dependencia da 20261226110000)
      await c.query("SAVEPOINT tm_ext2");
      try {
        await c.query(`DROP FUNCTION public._estoque_tecido_core(uuid)`);
        await c.query(`CREATE FUNCTION public._estoque_tecido_core(_tenant uuid) RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid) LANGUAGE sql AS $$ SELECT NULL::uuid, NULL::uuid WHERE false $$`);
        expect(await tenta(TECMES_MIG)).toMatch(/tecmes_dep: .*_estoque_tecido_core/);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tm_ext2");
        await c.query("RELEASE SAVEPOINT tm_ext2");
      }
    });
  });

  it("sem o gatilho = idêntico ao core de ANTES (6 lojas reais × nível 1/2 × só cadastro / cadastro+12 de movimento; _down aplicado em SAVEPOINT)", async () => {
    // 5 combinações, NENHUMA satisfaz o gatilho (nível 2 + mes + ano + recebido|a_receber): o gatilho existiria "por construção" só em n2+mes+ano+mov
    const SEM_MES_ANO = CADASTRO.filter((k) => k !== "mes" && k !== "ano");
    const COMBOS: { rotulo: string; campos: string[]; niveis: string[] }[] = [
      { rotulo: "n1 cadastro", campos: CADASTRO, niveis: ["1"] },
      { rotulo: "n2 cadastro", campos: CADASTRO, niveis: ["2"] },
      { rotulo: "n1+n2 cadastro", campos: CADASTRO, niveis: ["1", "2"] },
      { rotulo: "n1 cadastro+12 mov (mes/ano marcados, mas só o nível 1)", campos: [...CADASTRO, ...NOVAS], niveis: ["1"] },
      { rotulo: "n2 cadastro (sem mes/ano)+12 mov", campos: [...SEM_MES_ANO, ...NOVAS], niveis: ["2"] },
      { rotulo: "n2 mes+ano+oc_pedido_m (sem recebido/a receber)", campos: ["nome", "codigo_variante", "mes", "ano", "oc_pedido_m", "oc_qtd"], niveis: ["2"] },
    ];
    for (const [rotulo, tenant] of LOJAS_VARREDURA) {
      await withTx(async (c) => {
        await aplicaTecmes(c);
        expect(await tecmesViva(c), "a ida tem de estar viva para provar a igualdade (senão o teste seria vácuo)").toBe(true);
        const roda = async () => {
          const out: Ret[] = [];
          for (const cb of COMBOS) out.push(await core(c, tenant, cb.campos, cb.niveis));
          return out;
        };
        const GATILHO = ["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "cor_base"];
        const depois = await roda();
        const trigDepois = await core(c, tenant, GATILHO, ["2"]);
        await c.query("SAVEPOINT tm_antes");
        let antes: Ret[];
        let trigAntes: Ret;
        try {
          await voltaTecmesSePreciso(c); // o _down (LIFO): o core volta ao texto de ANTES
          expect(await tecmesViva(c)).toBe(false);
          antes = await roda();
          trigAntes = await core(c, tenant, GATILHO, ["2"]);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tm_antes"); // devolve o DEPOIS
          await c.query("RELEASE SAVEPOINT tm_antes");
          await zeraTravas(c);
        }
        expect(await tecmesViva(c), "depois do ROLLBACK TO SAVEPOINT o core volta ao DEPOIS").toBe(true);
        const nArtigos = Number((await um<{ n: string }>(c, `select count(*)::text as n from public.artigos where tenant_id = $1`, [tenant])).n);
        // sanidade do proprio teste: COM o gatilho (n2 + mes + ano + recebido) as duas versoes DIFEREM (o DEPOIS traz _linha/_tipo) — senao a comparacao seria vacua
        if (nArtigos > 0) {
          expect(JSON.stringify(trigDepois), `${rotulo}: com o gatilho o DEPOIS tem de diferir do ANTES`).not.toBe(JSON.stringify(trigAntes));
          expect((trigDepois.niveis["2"] ?? []).every((l) => "_linha" in l && "_tipo" in l)).toBe(true);
          expect((trigAntes.niveis["2"] ?? []).some((l) => "_linha" in l || "_tipo" in l)).toBe(false);
        }
        COMBOS.forEach((cb, i) => {
          expect(depois[i], `${rotulo} — ${cb.rotulo}`).toEqual(antes[i]);
          // a prova nao e vacua: loja com artigos devolve linhas em cada nivel pedido
          if (nArtigos > 0) for (const nivel of cb.niveis) expect((depois[i].niveis[nivel] ?? []).length, `${rotulo} — ${cb.rotulo}: nivel ${nivel} tem linhas`).toBeGreaterThan(0);
        });
      });
    }
  }, 600_000);

  // ---------------------------------------------------------------------------------------------------------------------------
  // D4: Σ recebido dos meses = recebido da variante, nas 6 lojas reais; e as linhas de mês contra um ORÁCULO independente (JS sobre consultas cruas)
  // ---------------------------------------------------------------------------------------------------------------------------
  const NOMES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  type Cel = { ped: number; rec: number };
  /**
   * ORÁCULO dos meses por variante (decisão A): "A receber" = pedida (kg→m) dos itens não cancelados de OC 'encomendado' no mês da data_pedido (= o `prev_receb_m` da cor);
   * Recebido = itens não cancelados de OC recebida que NÃO é rolo derivado (mesma definição de derivado do oráculo de compras do teste de
   * colunas: rolo com origem, OU ligado por baixa separacao_rolo a item de origem contado) —
   * COALESCE(recebida, 0 se reposição, pedida) (kg→m) no mês da data_entrega das OCs 'recebido'. Meses 'YYYY-MM' ou 'sem'.
   */
  async function oraculoMeses(c: Client, tenant: string): Promise<Map<string, Map<string, Cel>>> {
    const itens = (await c.query(
      `select it.id, it.oc_tecido_id as oc, o.status, o.data_pedido::text as dped, o.data_entrega::text as dent, coalesce(o.is_rolo, false) as rolo,
              o.rolo_origem_item_id as origem, it.variante_tecido_id as vid, coalesce(it.cancelado, false) as canc,
              coalesce(it.quantidade_pedida, 0)::float8 as pedida, it.quantidade_recebida::float8 as recebida, (it.substitui_item_id is not null) as repos,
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
    const out = new Map<string, Map<string, Cel>>();
    const mes = (d: string | null) => (d ? d.slice(0, 7) : "sem");
    const cel = (vid: string, k: string): Cel => {
      const m = out.get(vid) ?? new Map<string, Cel>();
      out.set(vid, m);
      const x = m.get(k) ?? { ped: 0, rec: 0 };
      m.set(k, x);
      return x;
    };
    const metros = (q: number, i: any) => (i.unidade === "kg" ? q * i.rend : q);
    for (const i of itens) {
      if (i.canc) continue;
      // A receber (decisão A do dono) = o que FALTA chegar dos pedidos do mês: item não cancelado de OC 'encomendado' — o MESMO predicado do `prev_receb_m` do
      // `_estoque_tecido_core` (a linha da cor), que NÃO tira o rolo derivado; no balde do mês da `data_pedido`.
      if (i.status === "encomendado") cel(i.vid, mes(i.dped)).ped += metros(i.pedida, i);
      // Recebido = chegada física: OC 'recebido', fora o rolo derivado (transferência interna), no balde do mês da `data_entrega`.
      if (i.status === "recebido" && !derivado.has(i.oc)) cel(i.vid, mes(i.dent)).rec += metros(i.recebida ?? (i.repos ? 0 : i.pedida), i);
    }
    return out;
  }
  /**
   * Meses esperados (112000): os buckets que existem nas OCs (pedido ∪ entrega), em ordem cronológica, + 'sem' se existir — SEM os meses-lacuna que a 111000 preenchia.
   * O oráculo é exato e o servidor mostra valores ARREDONDADOS (acumulado): um bucket que o oráculo lista mas o servidor omitiu só é aceito se vale ~0
   * (`confereMeses` abaixo), porque o servidor nunca mostra 0 · 0.
   */
  function esperadoMeses(m: Map<string, Cel> | undefined) {
    if (!m || m.size === 0) return [];
    const lista: { chave: string; mes: string; ano: string; cel: Cel }[] = [];
    for (const chave of [...m.keys()].filter((k) => k !== "sem").sort()) {
      const mo = Number(chave.split("-")[1]);
      lista.push({ chave, mes: NOMES_PT[mo - 1], ano: chave.split("-")[0].replace(/^0+/, ""), cel: m.get(chave)! });
    }
    if (m.has("sem")) lista.push({ chave: "sem", mes: "Sem data", ano: "Sem data", cel: m.get("sem")! });
    return lista;
  }
  const quase0 = (x: Cel) => Math.abs(x.rec) <= 0.0101 && Math.abs(x.ped) <= 0.0101;
  /** Confere as linhas obtidas contra as esperadas: as obtidas são uma SUBSEQUÊNCIA das esperadas (mesma ordem, mesmos valores ±0,0101) e toda esperada que faltou vale ~0. */
  function confereMeses(esp: ReturnType<typeof esperadoMeses>, got: { mes: string; ano: string; rec: number; ped: number }[]): boolean {
    const chaves = new Set(got.map((g) => `${g.mes}|${g.ano}`));
    const presentes = esp.filter((e) => chaves.has(`${e.mes}|${e.ano}`));
    const ausentes = esp.filter((e) => !chaves.has(`${e.mes}|${e.ano}`));
    return presentes.length === got.length
      && presentes.every((e, i) => e.mes === got[i].mes && e.ano === got[i].ano && Math.abs(e.cel.rec - got[i].rec) <= 0.0101 && Math.abs(e.cel.ped - got[i].ped) <= 0.0101)
      && ausentes.every((e) => quase0(e.cel));
  }

  for (const [rotulo, tenant] of LOJAS_VARREDURA) {
    it(`varredura (D4, 112000) ${rotulo}: Σ meses = recebido da variante, só meses com movimento (nenhum 0 · 0), Mês/Ano do artigo/cor em branco, e cada linha = oráculo independente`, async () => {
      await withTx(async (c) => {
        await aplicaTecaj(c);
        const campos = ["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "cor_base"];
        const r = await core(c, tenant, campos, ["2"]);
        const n2 = r.niveis["2"] ?? [];
        const orc = await oraculoMeses(c, tenant);
        // ORDEM esperada das linhas (oráculo independente, outra forma de escrever a mesma regra): artigos por Tipo (papel mais usado em modelo_tecidos da
        // loja, desempate tecido>forro>entretela, sem uso por último) → categorias → subcategorias (texto agregado, sem valor por último) → nome → id; variantes
        // por cor, apelido, created_at, id
        const arts = (await c.query<{ id: string; nome: string }>(
          `with uso as (
             select mt.artigo_id, mt.tipo, count(*) as n
               from public.modelo_tecidos mt join public.modelos mo on mo.id = mt.modelo_id and mo.tenant_id = $1
              group by mt.artigo_id, mt.tipo
           ), melhor as (
             select distinct on (artigo_id) artigo_id, tipo from uso
              order by artigo_id, n desc, case tipo when 'tecido' then 1 when 'forro' then 2 else 3 end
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
                     a.nome, a.id`, [tenant])).rows;
        const vars = (await c.query<{ id: string; artigo_id: string }>(
          `select vt.id, vt.artigo_id
             from public.variantes_tecido vt
             left join public.cores co on co.id = vt.cor_id and co.tenant_id = $1
             left join public.cores_apelido ap on ap.id = vt.cor_apelido_id and ap.tenant_id = $1
            where vt.tenant_id = $1 order by co.nome nulls last, ap.nome nulls last, vt.created_at, vt.id`, [tenant])).rows;
        const varsDoArtigo = new Map<string, string[]>();
        for (const v of vars) varsDoArtigo.set(v.artigo_id, [...(varsDoArtigo.get(v.artigo_id) ?? []), v.id]);

        const est = new Map<string, number>();
        for (const e of (await c.query(`select variante_tecido_id, recebido_m::float8 as r from public._estoque_tecido_core($1)`, [tenant])).rows) est.set(e.variante_tecido_id, Number(e.r));

        const divergenciasSoma: string[] = [];
        const divergenciasSomaAr: string[] = [];
        const divergenciasOraculo: string[] = [];
        const divergenciasAjuste: string[] = [];
        const divergenciasZero: string[] = [];
        const divergenciasMesAno: string[] = [];
        const ajustes: string[] = [];
        const ordem: string[] = [];
        let linhasMes = 0;
        let pos = 0;
        for (const a of arts) {
          const pai = n2[pos++];
          if (!pai || pai._linha !== "artigo" || pai.nome !== (a.nome.trim() || null)) {
            ordem.push(`pos ${pos - 1}: esperado artigo ${a.nome}, veio ${String(pai?._linha)} ${String(pai?.nome)}`);
            break;
          }
          for (const vid of varsDoArtigo.get(a.id) ?? []) {
            const linha = n2[pos++];
            if (!linha || linha._linha !== "variante") {
              ordem.push(`pos ${pos - 1}: esperada a variante ${vid} de ${a.nome}, veio ${String(linha?._linha)}`);
              break;
            }
            const todas: Linha[] = [];
            while (n2[pos] && n2[pos]._linha === "mes") todas.push(n2[pos++]);
            const ajuste = todas.filter((l) => l.mes === "Ajuste de rolo");
            const meses = todas.filter((l) => l.mes !== "Ajuste de rolo");
            const nome = `${a.nome.trim()} / ${String(linha.cor_base)} (${vid})`;
            // D4: a soma das linhas de mes (COM a de ajuste, se houver) = o Recebido da variante, EXATO (arredondamento acumulado)
            const soma = todas.reduce((s, l) => s + Number(l.oc_recebido_m), 0);
            if (Math.abs(soma - Number(linha.oc_recebido_m)) > 0.0001) divergenciasSoma.push(`${nome}: Σ linhas de mês ${soma} vs variante ${String(linha.oc_recebido_m)}`);
            // DECISÃO A: Σ A receber das linhas de mês (+ "Sem data") = A receber da cor, EXATO (a linha da cor é o `prev_receb_m` do `_estoque_tecido_core`; o ajuste de rolo não tem A receber)
            const somaAr = todas.reduce((x, l) => x + Number(l.oc_a_receber_m), 0);
            if (Math.abs(somaAr - Number(linha.oc_a_receber_m)) > 0.0001) divergenciasSomaAr.push(`${nome}: Σ A receber dos meses ${somaAr} vs cor ${String(linha.oc_a_receber_m)}`);
            // ... e a linha de ajuste existe SO quando o rolo derivado nao fecha (oraculo: Recebido do core − soma exata dos meses por consulta crua)
            const somaExata = [...(orc.get(vid)?.values() ?? [])].reduce((s, x) => s + x.rec, 0);
            const bruto = (est.get(vid) ?? 0) - somaExata;
            if (ajuste.length > 1) divergenciasAjuste.push(`${nome}: ${ajuste.length} linhas de ajuste`);
            else if (Math.abs(bruto) < 1e-6 && ajuste.length) divergenciasAjuste.push(`${nome}: ajuste ${String(ajuste[0].oc_recebido_m)} sem divergencia de rolo (bruto ${bruto})`);
            else if (Math.abs(bruto) > 0.02 && (!ajuste.length || Math.abs(Number(ajuste[0].oc_recebido_m) - bruto) > 0.0101)) {
              divergenciasAjuste.push(`${nome}: divergencia bruta ${bruto.toFixed(4)} e ajuste ${ajuste.length ? String(ajuste[0].oc_recebido_m) : "ausente"}`);
            }
            if (ajuste.length) {
              ajustes.push(`${nome}: +${String(ajuste[0].oc_recebido_m)}`);
              if (ajuste[0].ano !== "" || ajuste[0].oc_a_receber_m !== 0 || todas.at(-1) !== ajuste[0]) divergenciasAjuste.push(`${nome}: formato da linha de ajuste`);
            }
            const esp = esperadoMeses(orc.get(vid));
            const got = meses.map((l) => ({ mes: l.mes, ano: l.ano, rec: Number(l.oc_recebido_m), ped: Number(l.oc_a_receber_m) }));
            const ok = confereMeses(esp, got);
            // 112000: nenhuma linha de mês 0 · 0 e o Mês/Ano do artigo e da cor em branco (o do cadastro só vale fora do modo por mês)
            for (const g of got) if (g.rec === 0 && g.ped === 0) divergenciasZero.push(`${nome}: linha ${g.mes}/${g.ano} 0 · 0`);
            for (const x of [pai, linha]) if (x.mes !== null || x.ano !== null) divergenciasMesAno.push(`${nome}: linha ${String(x._linha)} com mes/ano ${String(x.mes)}/${String(x.ano)}`);
            if (!ok) {
              divergenciasOraculo.push(`${nome}: esperado ${JSON.stringify(esp.map((e) => [e.mes, e.ano, e.cel.rec, e.cel.ped]))} obtido ${JSON.stringify(got.map((g) => [g.mes, g.ano, g.rec, g.ped]))}`);
            }
            linhasMes += meses.length;
          }
          if (ordem.length) break;
        }
        // resumo do D4 por loja (aparece na saida do vitest; vai para o relatorio da tarefa)
        console.info(`D4 ${rotulo}: ${vars.length} variantes, ${linhasMes} linhas de mês, ${ajustes.length} ajuste(s) de rolo${ajustes.length ? ` [${ajustes.join("; ")}]` : ""}`);
        expect(ordem, `${rotulo}: ordem das linhas (artigo → variantes → meses) diferente da esperada`).toEqual([]);
        expect(pos, `${rotulo}: nenhuma linha sobrando`).toBe(n2.length);
        expect(divergenciasSoma, `D4 ${rotulo}: Σ das linhas de mês (com o ajuste) ≠ recebido da variante`).toEqual([]);
        expect(divergenciasSomaAr, `${rotulo}: Σ A receber das linhas de mês ≠ A receber da cor (${divergenciasSomaAr.length})`).toEqual([]);
        expect(divergenciasAjuste, `D4 ${rotulo}: a linha 'Ajuste de rolo' só pode existir quando o rolo derivado não fecha`).toEqual([]);
        expect(divergenciasOraculo.slice(0, 5), `${rotulo}: linhas de mês fora do oráculo (${divergenciasOraculo.length})`).toEqual([]);
        expect(divergenciasZero.slice(0, 5), `${rotulo}: linhas de mês 0 · 0 (${divergenciasZero.length})`).toEqual([]);
        expect(divergenciasMesAno.slice(0, 5), `${rotulo}: artigo/cor com Mês/Ano no modo por mês (${divergenciasMesAno.length})`).toEqual([]);
        // nível 1 junto (2 níveis): a linha do artigo do nível 1 também sai sem Mês/Ano no modo por mês
        const r12 = await core(c, tenant, campos, ["1", "2"]);
        expect((r12.niveis["1"] ?? []).filter((l) => l.mes !== null || l.ano !== null).length, `${rotulo}: nível 1 com Mês/Ano no modo por mês`).toBe(0);
        expect(r12.niveis["1"]?.length ?? 0, `${rotulo}: o nível 1 tem linhas`).toBe(arts.length);
        // AJUSTE 2: com UMA coluna de valor marcada, só os meses com valor NAQUELA coluna (o conjunto = o das duas marcadas filtrado por valor ≠ 0 na coluna);
        // nenhum mês com a coluna marcada em 0; só Recebido: Σ Recebido dos meses (+ "Ajuste de rolo") = Recebido da cor (os meses omitidos têm Recebido 0)
        const chaveMeses = (linhas: Linha[], col: string | null) => {
          const out: string[] = [];
          let vi = -1;
          for (const l of linhas) {
            if (l._linha === "variante") vi++;
            else if (l._linha === "mes" && (col === null || Number(l[col]) !== 0)) out.push(`${vi}|${String(l.mes)}|${String(l.ano)}`);
          }
          return out;
        };
        for (const col of ["oc_recebido_m", "oc_a_receber_m"] as const) {
          const n1c = (await core(c, tenant, ["nome", "mes", "ano", col, "cor_base"], ["2"])).niveis["2"] ?? [];
          expect(chaveMeses(n1c, null), `${rotulo} (só ${col}): meses = os das duas marcadas com ${col} ≠ 0`).toEqual(chaveMeses(n2, col));
          expect(n1c.filter((l) => l._linha === "mes" && Number(l[col]) === 0).length, `${rotulo} (só ${col}): mês com a coluna marcada em 0`).toBe(0);
          if (col === "oc_a_receber_m") {
            const difAr: string[] = [];
            let atualAr: Linha | null = null;
            let somaAr = 0;
            const fechaAr = () => { if (atualAr && Math.abs(somaAr - Number(atualAr.oc_a_receber_m)) > 0.0001) difAr.push(`${String(atualAr.cor_base)}: Σ ${somaAr} vs ${String(atualAr.oc_a_receber_m)}`); };
            for (const l of n1c) {
              if (l._linha === "variante") { fechaAr(); atualAr = l; somaAr = 0; } else if (l._linha === "mes") somaAr += Number(l.oc_a_receber_m);
            }
            fechaAr();
            expect(difAr.slice(0, 5), `${rotulo} (só A receber): Σ A receber dos meses ≠ A receber da cor (${difAr.length})`).toEqual([]);
          }
          if (col === "oc_recebido_m") {
            const dif: string[] = [];
            let atual: Linha | null = null;
            let soma = 0;
            const fecha = () => { if (atual && Math.abs(soma - Number(atual.oc_recebido_m)) > 0.0001) dif.push(`${String(atual.cor_base)}: Σ ${soma} vs ${String(atual.oc_recebido_m)}`); };
            for (const l of n1c) {
              if (l._linha === "variante") { fecha(); atual = l; soma = 0; } else if (l._linha === "mes") soma += Number(l.oc_recebido_m);
            }
            fecha();
            expect(dif.slice(0, 5), `${rotulo} (só Recebido): Σ Recebido dos meses (+ajuste) ≠ Recebido da cor (${dif.length})`).toEqual([]);
          }
        }
        // a prova nao e vacua: loja com OC (fora rolo derivado) gera linhas de mes
        if (orc.size > 0) expect(linhasMes, `${rotulo}: linhas de mês geradas`).toBeGreaterThan(0);
      });
    }, 240_000);
  }
});
