// Exportar dados › Tecido POR MÊS / POR PEDIDO — o LADO DO ARQUIVO e da PRÉVIA (pos-f, Task 3: "1 linha por variante × mês, sem buraco e sem linha de total"). O banco
// (20261231110000 / 111000 / 112000 / 900000) já devolve as linhas de mês e de pedido, com a meta `_linha` (artigo | variante | mes | pedido) e `_tipo`; aqui ficam as
// funções PURAS que o front aplica (o servidor não mudou):
//   - `modoPorMes` / `modoPorPedido`: espelho dos gatilhos `v_mes` / `v_ped` do servidor;
//   - `achatarTecidoPorMes`: cada linha de mês vira uma linha COMPLETA (o cadastro e o estoque/CQ/compras da variante + o mês); sem linha de artigo, de variante ou de
//     pedido, sem subtotal e sem total; variante/tecido sem mês sai como "Sem movimento"; Nº do pedido e Entrada ficam os DO MÊS;
//   - `linhasDaPreviaTecido`: a prévia da aba "Até variante" mostra o mesmo que o arquivo; as outras abas, as linhas como vieram;
//   - `avisoPreviaTecido`: no modo por mês só avisa que Estoque, CQ e Compras se repetem em cada linha (são o total da cor, não do mês).
// A última parte passa as linhas pelo `baixarExport` REAL (só o `writeFile` do fork é capturado): o que se confere é o workbook que iria para o disco.
// Sem banco, sem tela: dados fictícios.
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as XLSX from "xlsx";

const writeFile = vi.hoisted(() => vi.fn());
// `baixarExport` grava com o fork `xlsx-js-style` (CJS: o namespace só tem `default` = module.exports): só o `writeFile` é capturado, o resto do fork é o real.
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

import { baixarExport } from "@/lib/integracao/export";
import { CAMPOS_TECIDO, keysValidasDoTipo, rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";
import {
  AVISO_ENTRADA_SO_PEDIDO, AVISO_MES_VALORES_REPETIDOS, AVISO_PEDIDO_SEM_MEDIDA, AVISO_PEDIDO_SO_NIVEL_2, COLUNAS_ENTRADA_TECIDO, COLUNAS_REPETIDAS_TECIDO,
  ROTULO_SEM_MOVIMENTO, achatarTecidoPorMes, avisoPreviaTecido, linhasDaPreviaTecido, modoPorMes, modoPorPedido,
} from "@/lib/exportar/tecido-por-mes";

type Linha = Record<string, unknown>;
const copia = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// ---------------------------------------------------------------------------------------------------------------------
// Fixture no formato do servidor (modo por mês + Nº do pedido, nível 2), NA ORDEM do servidor. As linhas de mês e de pedido vêm com TODAS as colunas `null` (`v_nulos`)
// menos as que valem para elas — se o achatamento copiasse a linha de mês por cima da variante, apagaria o cadastro (é o que o teste vigia).
// ---------------------------------------------------------------------------------------------------------------------
const COLUNAS_FIX = [
  "nome", "fornecedor", "tipo", "cor_base", "cor_apelido", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "cq_ok_m", "oc_pedido_m",
  "oc_numero_pedido", "oc_entrada",
] as const;
const nulas = (): Linha => Object.fromEntries(COLUNAS_FIX.map((c) => [c, null]));
const artigo = (nome: string, fornecedor: string, extra: Linha = {}): Linha =>
  ({ ...nulas(), nome, fornecedor, tipo: "Tecido", ...extra, _linha: "artigo", _tipo: "Tecido" });
const variante = (nome: string, fornecedor: string, cor: string, apelido: string | null, extra: Linha): Linha =>
  ({ ...nulas(), nome, fornecedor, tipo: "Tecido", cor_base: cor, cor_apelido: apelido, ...extra, _linha: "variante", _tipo: "Tecido" });
const mes = (rotulo: string, ano: string, rec: number, ar: number): Linha =>
  ({ ...nulas(), mes: rotulo, ano, oc_recebido_m: rec, oc_a_receber_m: ar, _linha: "mes", _tipo: "Tecido" });
const pedido = (numero: string, entrada: string | null, rec: number, ar: number, extra: Linha = {}): Linha =>
  ({ ...nulas(), oc_numero_pedido: numero, oc_entrada: entrada, oc_recebido_m: rec, oc_a_receber_m: ar, ...extra, _linha: "pedido", _tipo: "Tecido" });

const LINHAS: Linha[] = [
  /* 0 */ artigo("Linho", "ACME", { oc_recebido_m: 999, oc_a_receber_m: 999, est_fisico_m: 999, cq_ok_m: 999, oc_pedido_m: 999 }), // o pai: valores ALTOS de propósito (nunca podem vazar)
  /* 1 */ variante("Linho", "ACME", "Azul", "Marinho", { oc_recebido_m: 150, oc_a_receber_m: 20, est_fisico_m: 40, cq_ok_m: 35, oc_pedido_m: 170 }),
  /* 2 */ mes("Março", "2026", 100, 0),
  /* 3 */ pedido("P-10", "Verão 27", 60, 0),
  /* 4 */ pedido("P-11", "Verão 27", 40, 0),
  /* 5 */ mes("Sem data", "Sem data", 30, 20),
  /* 6 */ pedido("P-12", null, 30, 20),
  /* 7 */ mes("Ajuste de rolo", "", 20, 0),
  /* 8 */ variante("Linho", "ACME", "Branco", null, { oc_recebido_m: 0, oc_a_receber_m: 0, est_fisico_m: 12, cq_ok_m: 0, oc_pedido_m: 0 }),
  /* 9 */ artigo("Sarja", "BETA", { oc_recebido_m: 5, est_fisico_m: 7 }),
];
const SEM_PEDIDO = LINHAS.filter((l) => l._linha !== "pedido");
/** Fixture de quando o Nº do pedido NÃO está marcado: nem as chaves `oc_numero_pedido`/`oc_entrada` existem (o servidor só manda as colunas marcadas). */
const SEM_COLUNAS_DE_PEDIDO: Linha[] = SEM_PEDIDO.map((l) => { const { oc_numero_pedido: _n, oc_entrada: _e, ...resto } = l; void _n; void _e; return resto; });

describe("modoPorMes / modoPorPedido (espelho dos gatilhos do servidor)", () => {
  it("modoPorMes: nível 2 + Mês + Ano + (Recebido e/ou A receber)", () => {
    expect(modoPorMes(["mes", "ano", "oc_recebido_m"], ["2"])).toBe(true);
    expect(modoPorMes(["mes", "ano", "oc_a_receber_m"], ["2"])).toBe(true);
    expect(modoPorMes(["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m"], ["1", "2"])).toBe(true);
  });

  it("modoPorMes é falso: só nível 1; sem Mês; sem Ano; sem Recebido nem A receber; nada marcado", () => {
    expect(modoPorMes(["mes", "ano", "oc_recebido_m"], ["1"])).toBe(false);
    expect(modoPorMes(["ano", "oc_recebido_m"], ["2"])).toBe(false);
    expect(modoPorMes(["mes", "oc_recebido_m"], ["2"])).toBe(false);
    expect(modoPorMes(["mes", "ano", "oc_qtd", "est_fisico_m", "oc_pedido_m"], ["2"])).toBe(false); // Pedido NÃO conta: o gatilho é Recebido/A receber
    expect(modoPorMes([], ["2"])).toBe(false);
    expect(modoPorMes(["mes", "ano", "oc_recebido_m"], [])).toBe(false);
  });

  it("modoPorPedido: nível 2 + Nº do pedido + (Recebido e/ou A receber); Mês e Ano são indiferentes", () => {
    expect(modoPorPedido(["oc_numero_pedido", "oc_recebido_m"], ["2"])).toBe(true);
    expect(modoPorPedido(["oc_numero_pedido", "oc_a_receber_m"], ["1", "2"])).toBe(true);
    expect(modoPorPedido(["mes", "ano", "oc_numero_pedido", "oc_recebido_m"], ["2"])).toBe(true);
  });

  it("modoPorPedido é falso: sem nível 2; sem o Nº do pedido; sem Recebido nem A receber", () => {
    expect(modoPorPedido(["oc_numero_pedido", "oc_recebido_m"], ["1"])).toBe(false);
    expect(modoPorPedido(["oc_recebido_m", "oc_a_receber_m"], ["2"])).toBe(false);
    expect(modoPorPedido(["oc_numero_pedido", "est_fisico_m"], ["2"])).toBe(false);
  });
});

describe("constantes", () => {
  it("as colunas que REPETEM o valor da variante em toda linha dela são as 10 de Estoque, CQ e Compras (o total da cor, não do mês) — todas no catálogo; nunca Recebido/A receber nem a Entrada", () => {
    expect([...COLUNAS_REPETIDAS_TECIDO]).toEqual([
      "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m", "oc_pedido_m", "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega",
    ]);
    // cada uma existe no catálogo (se uma chave for renomeada lá, o aviso some em silêncio: este teste pega)
    const catalogo = new Set(CAMPOS_TECIDO.map((c) => c.key));
    for (const k of COLUNAS_REPETIDAS_TECIDO) expect(catalogo.has(k), k).toBe(true);
    // Recebido e A receber são por mês (podem ser somados); o Nº do pedido e a Entrada são os do mês
    for (const k of ["oc_recebido_m", "oc_a_receber_m", "oc_numero_pedido", ...COLUNAS_ENTRADA_TECIDO]) expect((COLUNAS_REPETIDAS_TECIDO as readonly string[]).includes(k), k).toBe(false);
  });

  it("as colunas da Entrada são as 5 do catálogo (a lista não pode derivar do catálogo: se uma chave for renomeada lá, este teste pega)", () => {
    expect([...COLUNAS_ENTRADA_TECIDO]).toEqual(["oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano"]);
    const catalogo = new Set(CAMPOS_TECIDO.map((c) => c.key));
    for (const k of COLUNAS_ENTRADA_TECIDO) expect(catalogo.has(k), k).toBe(true);
    // e são TODAS as que começam com `oc_entrada`: coluna nova da Entrada no catálogo sem entrar na lista = Entrada do mês calada
    expect(CAMPOS_TECIDO.map((c) => c.key).filter((k) => k.startsWith("oc_entrada"))).toEqual([...COLUNAS_ENTRADA_TECIDO]);
  });

  it("o rótulo de quem não teve movimento", () => {
    expect(ROTULO_SEM_MOVIMENTO).toBe("Sem movimento");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// achatarTecidoPorMes
// ---------------------------------------------------------------------------------------------------------------------
describe("achatarTecidoPorMes — 1 linha por variante × mês", () => {
  const out = achatarTecidoPorMes(LINHAS);

  it("sai 1 linha por variante e mês (3 da Azul + Branco sem movimento + Sarja sem variante), todas `_linha = mes`, sem artigo, variante nem pedido", () => {
    expect(out).toHaveLength(5);
    expect(out.every((l) => l._linha === "mes")).toBe(true);
    expect(out.some((l) => l.nome === "Total geral" || String(l.nome ?? "").startsWith("Total"))).toBe(false); // sem subtotal nem total
    expect(out.map((l) => l.mes)).toEqual(["Março", "Sem data", "Ajuste de rolo", "Sem movimento", "Sem movimento"]);
  });

  it("a linha de cada mês leva TODO o cadastro da variante (a linha de mês do servidor vem com tudo null: não pode apagá-lo) e só troca Mês, Ano, Recebido e A receber", () => {
    expect(out[0]).toMatchObject({
      nome: "Linho", fornecedor: "ACME", tipo: "Tecido", cor_base: "Azul", cor_apelido: "Marinho", mes: "Março", ano: "2026", oc_recebido_m: 100, oc_a_receber_m: 0,
      est_fisico_m: 40, cq_ok_m: 35, oc_pedido_m: 170, oc_numero_pedido: "P-10, P-11", oc_entrada: "Verão 27",
    });
    expect(out[1]).toMatchObject({
      nome: "Linho", cor_base: "Azul", mes: "Sem data", ano: "Sem data", oc_recebido_m: 30, oc_a_receber_m: 20, est_fisico_m: 40, cq_ok_m: 35, oc_pedido_m: 170,
      oc_numero_pedido: "P-12", oc_entrada: null,
    });
    expect(out[2]).toMatchObject({
      nome: "Linho", cor_base: "Azul", mes: "Ajuste de rolo", ano: "Ajuste de rolo", oc_recebido_m: 20, oc_a_receber_m: 0, est_fisico_m: 40,
      oc_numero_pedido: "Ajuste de rolo", oc_entrada: null,
    });
  });

  it("variante sem nenhum mês NÃO some: 1 linha com as chaves dela (Recebido e A receber inclusive) e Mês = Ano = “Sem movimento”; tecido sem nenhuma variante também", () => {
    expect(out[3]).toMatchObject({
      nome: "Linho", fornecedor: "ACME", cor_base: "Branco", cor_apelido: null, mes: "Sem movimento", ano: "Sem movimento",
      oc_recebido_m: 0, oc_a_receber_m: 0, est_fisico_m: 12, cq_ok_m: 0, oc_pedido_m: 0,
    });
    expect(out[4]).toMatchObject({ nome: "Sarja", fornecedor: "BETA", cor_base: null, mes: "Sem movimento", ano: "Sem movimento", oc_recebido_m: 5, est_fisico_m: 7 });
  });

  it("Recebido e A receber dos meses FECHAM com os da variante; Estoque, CQ e Compras REPETEM o valor da variante (não somar)", () => {
    const azul = out.filter((l) => l.cor_base === "Azul");
    expect(azul).toHaveLength(3);
    expect(azul.reduce((s, l) => s + (l.oc_recebido_m as number), 0)).toBe(150); // fecha com o Recebido da variante
    expect(azul.reduce((s, l) => s + (l.oc_a_receber_m as number), 0)).toBe(20); // fecha com o A receber da variante
    expect(azul.map((l) => l.est_fisico_m)).toEqual([40, 40, 40]);
    expect(azul.map((l) => l.cq_ok_m)).toEqual([35, 35, 35]);
    expect(azul.map((l) => l.oc_pedido_m)).toEqual([170, 170, 170]);
  });

  it("o valor da linha-pai (artigo) nunca vaza para as linhas de cor", () => {
    for (const l of out.filter((x) => x.nome === "Linho")) {
      for (const k of ["est_fisico_m", "cq_ok_m", "oc_pedido_m"]) expect(l[k], k).not.toBe(999);
    }
    expect(out.some((l) => l.oc_recebido_m === 999 || l.oc_a_receber_m === 999)).toBe(false);
  });

  it("mantém a ordem do servidor e a meta `_tipo` (o agrupamento por Tipo do servidor não muda)", () => {
    expect(out.map((l) => l.cor_base)).toEqual(["Azul", "Azul", "Azul", "Branco", null]);
    expect(out.every((l) => l._tipo === "Tecido")).toBe(true);
  });

  it("Nº do pedido e Entrada do MÊS: valores distintos, não vazios, na ordem, juntos por vírgula; a Entrada repetida sai uma vez; sem valor nenhum = null", () => {
    const l = copia(LINHAS);
    // 2 pedidos no mesmo mês com Entradas diferentes + um repetido + um vazio; o texto "(sem nº)" do servidor entra como qualquer valor
    l.splice(5, 0,
      pedido("(sem nº)", "Inverno 27", 0, 0),
      pedido("P-10", "Verão 27", 0, 0),
      pedido("P-13", "", 0, 0),
      pedido("P-14", "   ", 0, 0),
    );
    const r = achatarTecidoPorMes(l);
    expect(r[0].oc_numero_pedido).toBe("P-10, P-11, (sem nº), P-13, P-14");
    expect(r[0].oc_entrada).toBe("Verão 27, Inverno 27");
    expect(r[0].oc_entrada_colecao).toBeUndefined(); // coluna que o servidor não mandou não nasce
    // pedidos com a Entrada toda vazia: null (não "" nem "undefined")
    const so = achatarTecidoPorMes([l[1], l[2], pedido("P-1", null, 1, 0), pedido("P-2", "", 1, 0)]);
    expect(so).toHaveLength(1);
    expect(so[0].oc_numero_pedido).toBe("P-1, P-2");
    expect(so[0].oc_entrada).toBeNull();
  });

  it("as 5 colunas da Entrada seguem o mesmo critério do Nº do pedido, cada uma com os seus valores distintos (só as que o servidor mandou)", () => {
    const comEnt = (ent: Linha): Linha => ({ ...pedido("P-1", null, 1, 0), oc_entrada_colecao: null, oc_entrada_subcolecao: null, oc_entrada_mes: null, oc_entrada_ano: null, ...ent });
    const v = { ...variante("Linho", "ACME", "Azul", "Marinho", {}), oc_entrada_colecao: null, oc_entrada_subcolecao: null, oc_entrada_mes: null, oc_entrada_ano: null };
    const r = achatarTecidoPorMes([
      v, { ...mes("Março", "2026", 2, 0), oc_entrada_colecao: null, oc_entrada_subcolecao: null, oc_entrada_mes: null, oc_entrada_ano: null },
      comEnt({ oc_entrada: "Verão 27 R1", oc_entrada_colecao: "Verão 27", oc_entrada_subcolecao: "R1", oc_entrada_mes: "Janeiro", oc_entrada_ano: "2027" }),
      comEnt({ oc_numero_pedido: "P-2", oc_entrada: "Verão 27 R2", oc_entrada_colecao: "Verão 27", oc_entrada_subcolecao: "R2", oc_entrada_mes: "Janeiro", oc_entrada_ano: "2027" }),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      oc_numero_pedido: "P-1, P-2", oc_entrada: "Verão 27 R1, Verão 27 R2", oc_entrada_colecao: "Verão 27", oc_entrada_subcolecao: "R1, R2", oc_entrada_mes: "Janeiro", oc_entrada_ano: "2027",
    });
  });

  it("os pedidos vão para o mês certo (cada linha `pedido` é do mês logo acima dela), mesmo com vários meses e variantes", () => {
    const l: Linha[] = [
      variante("Linho", "ACME", "Azul", null, { oc_recebido_m: 3 }), mes("Janeiro", "2026", 1, 0), pedido("A-1", "E1", 1, 0), mes("Fevereiro", "2026", 2, 0), pedido("A-2", "E2", 2, 0),
      variante("Linho", "ACME", "Preto", null, { oc_recebido_m: 4 }), mes("Janeiro", "2026", 4, 0), pedido("B-1", "E1", 4, 0),
    ];
    const r = achatarTecidoPorMes(l);
    expect(r.map((x) => [x.cor_base, x.mes, x.oc_numero_pedido, x.oc_entrada])).toEqual([
      ["Azul", "Janeiro", "A-1", "E1"], ["Azul", "Fevereiro", "A-2", "E2"], ["Preto", "Janeiro", "B-1", "E1"],
    ]);
  });

  it("mês SEM linha de pedido: o Nº do pedido e a Entrada são os da variante (hoje o servidor não os manda na variante: vazios)", () => {
    const r = achatarTecidoPorMes(SEM_PEDIDO);
    expect(r).toHaveLength(5);
    expect(r[0].oc_numero_pedido ?? null).toBeNull();
    expect(r[0].oc_entrada ?? null).toBeNull();
    expect(r[1].oc_numero_pedido ?? null).toBeNull();
    // o resto não muda
    expect(r[0]).toMatchObject({ mes: "Março", oc_recebido_m: 100, oc_a_receber_m: 0, est_fisico_m: 40, cq_ok_m: 35, oc_pedido_m: 170 });
    expect(r[1]).toMatchObject({ mes: "Sem data", ano: "Sem data", oc_recebido_m: 30, oc_a_receber_m: 20 });
    expect(r[2]).toMatchObject({ mes: "Ajuste de rolo", ano: "Ajuste de rolo", oc_recebido_m: 20, oc_a_receber_m: 0 });
  });

  it("Nº do pedido NÃO marcado (a chave nem existe): nenhuma chave de pedido/Entrada é inventada, nem na linha de “Ajuste de rolo”", () => {
    const r = achatarTecidoPorMes(SEM_COLUNAS_DE_PEDIDO);
    expect(r).toHaveLength(5);
    for (const l of r) {
      expect(Object.keys(l), String(l.mes)).not.toContain("oc_numero_pedido");
      expect(Object.keys(l), String(l.mes)).not.toContain("oc_entrada");
    }
    expect(r[2]).toMatchObject({ mes: "Ajuste de rolo", oc_recebido_m: 20 });
  });

  it("só uma das duas medidas marcada (a outra chave não existe na linha de mês): a que não existe NÃO nasce; a que existe vem do mês", () => {
    const so = (l: Linha): Linha => { const { oc_recebido_m: _r, ...resto } = l; void _r; return resto; };
    const r = achatarTecidoPorMes([so(variante("Linho", "ACME", "Azul", null, { oc_a_receber_m: 9 })), so(mes("Março", "2026", 5, 4))]);
    expect(r).toHaveLength(1);
    expect(r[0].oc_a_receber_m).toBe(4);
    expect(Object.keys(r[0])).not.toContain("oc_recebido_m");
  });

  it("não muta as linhas do servidor (vêm do cache do React Query) e devolve objetos novos; lista vazia = lista vazia", () => {
    const antes = JSON.stringify(LINHAS);
    const a = achatarTecidoPorMes(LINHAS);
    const b = achatarTecidoPorMes(LINHAS);
    expect(JSON.stringify(LINHAS)).toBe(antes);
    expect(a).toEqual(b);
    for (const l of a) expect(LINHAS.includes(l)).toBe(false);
    expect(achatarTecidoPorMes([])).toEqual([]);
  });

  it("banco velho (nenhuma linha com `_linha` texto): as linhas voltam como vieram, em cópia", () => {
    const semMeta: Linha[] = LINHAS.map((l) => { const { _linha, _tipo, ...resto } = l; void _linha; void _tipo; return resto; });
    expect(achatarTecidoPorMes(semMeta)).toEqual(semMeta);
    expect(achatarTecidoPorMes(semMeta)).not.toBe(semMeta);
    // `_linha` que não é texto (null, número) também não conta como meta
    const falsas: Linha[] = [{ nome: "X", _linha: null }, { nome: "Y", _linha: 3 }];
    expect(achatarTecidoPorMes(falsas)).toEqual(falsas);
  });

  it("2 tecidos seguidos: o do meio sem variante não some e não herda a variante do anterior", () => {
    const r = achatarTecidoPorMes([
      artigo("A", "F1"), variante("A", "F1", "Azul", null, { oc_recebido_m: 1 }), mes("Março", "2026", 1, 0),
      artigo("B", "F2"),
      artigo("C", "F3"), variante("C", "F3", "Preto", null, { oc_recebido_m: 2 }),
    ]);
    expect(r.map((l) => [l.nome, l.cor_base, l.mes])).toEqual([["A", "Azul", "Março"], ["B", null, "Sem movimento"], ["C", "Preto", "Sem movimento"]]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A PRÉVIA
// ---------------------------------------------------------------------------------------------------------------------
describe("linhasDaPreviaTecido — a aba “Até variante” mostra o mesmo que o arquivo", () => {
  const COLS = ["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m"];

  it("modo por mês + aba do nível 2 = as linhas achatadas (fonte única com o arquivo)", () => {
    const p = linhasDaPreviaTecido({ nivel: "2", linhas: LINHAS, colunas: COLS, niveis: ["2"] });
    expect(p).toEqual(achatarTecidoPorMes(LINHAS));
    expect(p).toHaveLength(5);
    expect(linhasDaPreviaTecido({ nivel: "2", linhas: LINHAS, colunas: COLS, niveis: ["1", "2"] })).toEqual(achatarTecidoPorMes(LINHAS));
  });

  it("as outras abas (Cabeçalho = nível 1; Base plana = nível 3) mostram as linhas como o servidor mandou — sem total", () => {
    expect(linhasDaPreviaTecido({ nivel: "1", linhas: LINHAS, colunas: COLS, niveis: ["1", "2"] })).toEqual(LINHAS);
    expect(linhasDaPreviaTecido({ nivel: "3", linhas: LINHAS, colunas: COLS, niveis: ["3"] })).toEqual(LINHAS);
    expect(linhasDaPreviaTecido({ nivel: "3", linhas: LINHAS, colunas: COLS, niveis: ["2", "3"] })).toEqual(LINHAS);
  });

  it("FORA do modo por mês nada muda (as mesmas linhas): sem Mês, sem Ano, sem Recebido/A receber, só o nível 1; modo por pedido (sem Mês/Ano) também não", () => {
    for (const [colunas, niveis] of [
      [["nome", "ano", "oc_recebido_m"], ["2"]], [["nome", "mes", "oc_recebido_m"], ["2"]], [["nome", "mes", "ano"], ["2"]], [COLS, ["1"]], [[], []],
      [["nome", "oc_numero_pedido", "oc_recebido_m"], ["2"]],
    ] as const) {
      const p = linhasDaPreviaTecido({ nivel: "2", linhas: LINHAS, colunas: [...colunas], niveis: [...niveis] });
      expect(p, `${colunas}|${niveis}`).toEqual(LINHAS);
    }
  });

  it("não muta as linhas do servidor (a prévia vem do cache do React Query); banco velho e lista vazia voltam como vieram", () => {
    const antes = JSON.stringify(LINHAS);
    linhasDaPreviaTecido({ nivel: "2", linhas: LINHAS, colunas: COLS, niveis: ["2"] });
    expect(JSON.stringify(LINHAS)).toBe(antes);
    const velho = LINHAS.map(({ _linha: _l, _tipo: _t, ...resto }) => resto);
    expect(linhasDaPreviaTecido({ nivel: "2", linhas: velho, colunas: COLS, niveis: ["2"] })).toEqual(velho);
    expect(linhasDaPreviaTecido({ nivel: "2", linhas: [], colunas: COLS, niveis: ["2"] })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Aviso da PRÉVIA
// ---------------------------------------------------------------------------------------------------------------------
describe("avisoPreviaTecido — o que a prévia diz em cada montagem", () => {
  const MES = ["nome", "mes", "ano", "oc_recebido_m"];
  const juntar = (...partes: string[]) => partes.join(" ");

  it("os textos (PT-BR, nomes de nível entre aspas “ ”)", () => {
    expect(AVISO_MES_VALORES_REPETIDOS).toBe(
      "No formato por mês, Estoque, CQ e Compras se repetem em cada linha: são o total da cor, não do mês. Na Tabela Dinâmica, não some essas colunas (use Máximo ou Média).",
    );
    expect(AVISO_PEDIDO_SO_NIVEL_2).toBe("O Nº do pedido aparece só no nível “Até variante”.");
    expect(AVISO_PEDIDO_SEM_MEDIDA).toBe("O Nº do pedido só aparece com Recebido e/ou A receber marcados.");
    expect(AVISO_ENTRADA_SO_PEDIDO).toBe("As colunas de Entrada só têm valor nas linhas de pedido: marque também o Nº do pedido, Recebido e/ou A receber, no nível “Até variante”.");
  });

  it("modo por mês com uma coluna que se repete marcada (qualquer das 10): avisa que ela é o total da cor, não do mês — com 1 nível ou 2", () => {
    for (const k of COLUNAS_REPETIDAS_TECIDO) {
      expect(avisoPreviaTecido([...MES, k], ["2"]), k).toBe(AVISO_MES_VALORES_REPETIDOS);
      expect(avisoPreviaTecido([...MES, k], ["1", "2"]), `${k} (2 níveis)`).toBe(AVISO_MES_VALORES_REPETIDOS);
    }
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "est_fisico_m"], ["2"])).toContain(AVISO_MES_VALORES_REPETIDOS);
    // o aviso fala do formato por mês e do que NÃO somar; não fala mais de cor, de CSV, de totais nem de “Cabeçalho”
    expect(AVISO_MES_VALORES_REPETIDOS).not.toMatch(/CSV|Excel|total geral|Cabeçalho|cinza|azul/i);
  });

  it("modo por mês SEM coluna que se repita (só Recebido/A receber): nenhum aviso — não há mais cor, CSV, totais nem “prévia no Cabeçalho” a explicar", () => {
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m"], ["2"])).toBeNull();
    expect(avisoPreviaTecido(MES, ["1", "2"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "oc_numero_pedido"], ["2"])).toBeNull();
  });

  it("a prévia cortada (mais tecidos no recorte que a prévia mostra) não muda mais o aviso: não há total para ficar parcial", () => {
    // o 3º argumento (recorte da prévia) ainda chega do driver, e é ignorado
    expect((avisoPreviaTecido as (...a: unknown[]) => string | null)(MES, ["2"], { total: 80, limite: 50 })).toBeNull();
    expect((avisoPreviaTecido as (...a: unknown[]) => string | null)([...MES, "est_fisico_m"], ["2"], { total: 80, limite: 50 })).toBe(AVISO_MES_VALORES_REPETIDOS);
  });

  it("modo por mês + Nº do pedido: em “Até variante” ele vale (é o do mês) e NÃO tem aviso; com o “Cabeçalho” marcado junto avisa que só existe em “Até variante” (a aba do Cabeçalho sai em branco)", () => {
    const MES_PED = [...MES, "oc_numero_pedido"];
    expect(avisoPreviaTecido(MES_PED, ["2"])).toBeNull();
    expect(avisoPreviaTecido(MES_PED, ["1", "2"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
    // junto do aviso dos valores repetidos (na ordem: repetidos, depois o do pedido)
    expect(avisoPreviaTecido([...MES_PED, "est_fisico_m"], ["1", "2"])).toBe(`${AVISO_MES_VALORES_REPETIDOS} ${AVISO_PEDIDO_SO_NIVEL_2}`);
    // sem o Nº do pedido marcado, os 2 níveis não avisam nada do pedido
    expect(avisoPreviaTecido(MES, ["1", "2"])).toBeNull();
  });

  it("(c) Nº do pedido no modo por pedido (sem Mês/Ano): só “Até variante” = sem aviso; com o “Cabeçalho” marcado também = avisa que só vale em “Até variante”", () => {
    const PED = ["nome", "oc_numero_pedido", "oc_recebido_m"];
    expect(avisoPreviaTecido(PED, ["2"])).toBeNull();
    expect(avisoPreviaTecido(PED, ["1", "2"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
  });

  it("Nº do pedido FORA do modo por pedido: o aviso de sempre (sem o nível 2 → só “Até variante”; com o nível 2 mas sem Recebido/A receber → precisa da medida)", () => {
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido", "oc_recebido_m"], ["1"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido"], ["2"])).toBe(AVISO_PEDIDO_SEM_MEDIDA);
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido"], ["1", "2"])).toBe(AVISO_PEDIDO_SEM_MEDIDA);
  });

  // As 5 colunas da Entrada da OC só têm valor com o Nº do pedido (linhas de pedido): marcadas sem ele, a prévia mostraria a coluna vazia.
  it("Entrada (qualquer das 5) FORA do modo por pedido: avisa que só tem valor nas linhas de pedido — em qualquer nível marcado, com ou sem Recebido", () => {
    for (const k of COLUNAS_ENTRADA_TECIDO) {
      for (const niveis of [["1"], ["2"], ["1", "2"]]) {
        expect(avisoPreviaTecido(["nome", k], niveis), `${k} @ ${niveis.join("+")}`).toBe(AVISO_ENTRADA_SO_PEDIDO);
      }
      expect(avisoPreviaTecido(["nome", k, "oc_recebido_m"], ["2"]), `${k} + Recebido (sem Nº do pedido)`).toBe(AVISO_ENTRADA_SO_PEDIDO);
      expect(avisoPreviaTecido(["nome", k, "oc_numero_pedido"], ["2"]), `${k} + Nº do pedido (sem medida)`).toBe(juntar(AVISO_PEDIDO_SEM_MEDIDA, AVISO_ENTRADA_SO_PEDIDO));
    }
    // sem o nível 2 não há modo por pedido, mesmo com o Nº do pedido e a medida marcados
    expect(avisoPreviaTecido(["nome", "oc_entrada", "oc_numero_pedido", "oc_recebido_m"], ["1"])).toBe(juntar(AVISO_PEDIDO_SO_NIVEL_2, AVISO_ENTRADA_SO_PEDIDO));
  });

  it("Entrada DENTRO do modo por pedido (nível 2 + Nº do pedido + Recebido e/ou A receber): sem o aviso da Entrada", () => {
    for (const k of COLUNAS_ENTRADA_TECIDO) {
      expect(avisoPreviaTecido(["nome", k, "oc_numero_pedido", "oc_recebido_m"], ["2"]), `${k} + Recebido`).toBeNull();
      expect(avisoPreviaTecido(["nome", k, "oc_numero_pedido", "oc_a_receber_m"], ["2"]), `${k} + A receber`).toBeNull();
    }
    // com o “Cabeçalho” também marcado (e fora do modo por mês) só sobra o aviso do pedido de sempre (a Entrada não repete)
    expect(avisoPreviaTecido(["nome", "oc_entrada_mes", "oc_numero_pedido", "oc_recebido_m"], ["1", "2"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
  });

  it("modo por mês + Entrada: com o Nº do pedido a Entrada vale (é a do mês) e não avisa; SEM o Nº do pedido avisa (as colunas viriam vazias)", () => {
    expect(avisoPreviaTecido([...MES, "oc_numero_pedido", "oc_entrada_colecao"], ["2"])).toBeNull();
    // com o “Cabeçalho” marcado junto, a aba dele sai em branco no Nº do pedido: avisa (a Entrada só tem valor onde o Nº do pedido tem)
    expect(avisoPreviaTecido([...MES, "oc_numero_pedido", "oc_entrada_colecao"], ["1", "2"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
    expect(avisoPreviaTecido([...MES, "oc_entrada_ano"], ["2"])).toBe(AVISO_ENTRADA_SO_PEDIDO);
    expect(avisoPreviaTecido([...MES, "oc_entrada_ano"], ["1", "2"])).toBe(AVISO_ENTRADA_SO_PEDIDO);
    // a ordem: o aviso dos valores repetidos abre o texto e o da Entrada fecha
    expect(avisoPreviaTecido([...MES, "oc_entrada", "est_fisico_m"], ["2"])).toBe(juntar(AVISO_MES_VALORES_REPETIDOS, AVISO_ENTRADA_SO_PEDIDO));
    // só o “Cabeçalho” marcado (sem o nível 2): o mês nem dispara, o pedido avisa que só vale em “Até variante” e a Entrada fecha o texto
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "oc_numero_pedido", "oc_entrada"], ["1"])).toBe(juntar(AVISO_PEDIDO_SO_NIVEL_2, AVISO_ENTRADA_SO_PEDIDO));
  });

  it("Base plana (nível 3): sozinha é tabela 100% plana (nenhum aviso); marcada junto de outros, o Nº do pedido e a Entrada têm valor nela e não avisam", () => {
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido", "oc_entrada", "est_fisico_m"], ["3"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "oc_numero_pedido", "oc_entrada", "est_fisico_m"], ["3"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido", "oc_entrada"], ["2", "3"])).toBeNull();
  });

  it("sem nenhum dos gatilhos: nenhum aviso (sem Recebido/A receber, só o nível 1, sem Mês ou sem Ano, nada marcado)", () => {
    expect(avisoPreviaTecido(["nome", "mes", "ano"], ["2"])).toBeNull();
    expect(avisoPreviaTecido(MES, ["1"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "ano", "oc_recebido_m", "est_fisico_m"], ["2"])).toBeNull(); // Estoque sem o gatilho do mês: nada se repete
    expect(avisoPreviaTecido(["nome", "mes", "oc_recebido_m"], ["1", "2"])).toBeNull();
    expect(avisoPreviaTecido([], [])).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pelo `baixarExport` REAL: o workbook que iria para o disco
// ---------------------------------------------------------------------------------------------------------------------
describe("no arquivo (baixarExport real, depois do achatamento que o `prepararArquivo` do driver faz)", () => {
  // A..I
  const COLS = ["nome", "cor_base", "cor_apelido", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "oc_numero_pedido"];
  const NOME_ABA = { "1": "Cabeçalho", "2": "Até variante" };
  const opts = () => ({ rotulos: rotulosDoTipo("tecido"), nomeAba: NOME_ABA, keysValidas: keysValidasDoTipo("tecido"), catalogo: CAMPOS_TECIDO });
  const N1: Linha[] = [artigo("Linho", "ACME", { oc_recebido_m: 150, oc_a_receber_m: 20, est_fisico_m: 40 }), artigo("Sarja", "BETA", { oc_recebido_m: 5, est_fisico_m: 7 })];
  type Cel = { v?: unknown; t?: string; s?: unknown };
  const cel = (wb: XLSX.WorkBook, aba: string, endereco: string) => wb.Sheets[aba][endereco] as Cel | undefined;

  beforeEach(() => { writeFile.mockReset(); });

  it("1 nível (CSV): 1 linha por variante e mês, TODAS as colunas preenchidas, sem linha de total e sem estilo nenhum", async () => {
    await baixarExport({ colunas: COLS, niveis: { "2": achatarTecidoPorMes(LINHAS) } }, ["2"], "export-tecido-todas", opts());
    const [wb, nome] = writeFile.mock.calls[0] as [XLSX.WorkBook, string];
    expect(nome).toBe("export-tecido-todas.csv"); // sem `forcarXlsx`: o CSV de 1 aba continua CSV (não há mais cor a perder)
    expect(wb.SheetNames).toEqual(["Até variante"]);
    const aba = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(aba).toHaveLength(1 + 5);
    expect(aba[0]).toEqual(["Nome", "Cor base", "Cor apelido", "Mês", "Ano", "Recebido (m)", "A receber (m)", "Estoque físico (m)", "Nº do pedido"]);
    expect(aba[1]).toEqual(["Linho", "Azul", "Marinho", "Março", "2026", 100, 0, 40, "P-10, P-11"]);
    expect(aba[2]).toEqual(["Linho", "Azul", "Marinho", "Sem data", "Sem data", 30, 20, 40, "P-12"]);
    expect(aba[3]).toEqual(["Linho", "Azul", "Marinho", "Ajuste de rolo", "Ajuste de rolo", 20, 0, 40, "Ajuste de rolo"]);
    expect(aba[4].slice(0, 5)).toEqual(["Linho", "Branco", "", "Sem movimento", "Sem movimento"]); // sem apelido: célula vazia (o CSV grava "")
    expect(aba.slice(1).every((r) => typeof r[0] === "string" && r[0] !== "" && !r[0].startsWith("Total"))).toBe(true); // nome em TODA linha: sem buraco
    expect(Object.entries(wb.Sheets["Até variante"]).some(([k, v]) => !k.startsWith("!") && (v as Cel).s !== undefined)).toBe(false);
  });

  it("2 níveis (.xlsx): a aba “Até variante” é a achatada; a aba “Cabeçalho” sai como o servidor manda, SEM total; os números são células numéricas (o SOMA do Excel enxerga)", async () => {
    await baixarExport({ colunas: COLS, niveis: { "1": N1, "2": achatarTecidoPorMes(LINHAS) } }, ["1", "2"], "export-tecido-todas", opts());
    const [wb, nome] = writeFile.mock.calls[0] as [XLSX.WorkBook, string];
    expect(nome).toBe("export-tecido-todas.xlsx");
    expect(wb.SheetNames).toEqual(["Cabeçalho", "Até variante"]);
    const cab = XLSX.utils.sheet_to_json(wb.Sheets["Cabeçalho"], { header: 1, raw: true }) as unknown[][];
    expect(cab.map((r) => r[0])).toEqual(["Nome", "Linho", "Sarja"]); // sem "Total ..."
    const aba = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(aba).toHaveLength(6);
    expect(cel(wb, "Até variante", "F2")?.t).toBe("n"); // Recebido (coluna F) do 1º mês
    expect(cel(wb, "Até variante", "H2")?.v).toBe(40); // Estoque físico repetido (o total da cor)
    // nenhuma célula estilizada em nenhuma das abas (sem azul, sem cinza, sem negrito)
    for (const a of ["Cabeçalho", "Até variante"]) {
      expect(Object.entries(wb.Sheets[a]).some(([k, v]) => !k.startsWith("!") && (v as Cel).s !== undefined), a).toBe(false);
    }
  });
});
