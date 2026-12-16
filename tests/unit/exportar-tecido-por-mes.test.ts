// Exportar dados › Tecido POR MÊS / POR PEDIDO — o LADO DO ARQUIVO (T7). O banco (20261231110000 / 20261231111000) já devolve as linhas de mês e de pedido, com a meta
// `_linha` (artigo | variante | mes | pedido) e `_tipo`; aqui ficam as funções PURAS que o front aplica só no ARQUIVO:
//   - `modoPorMes` / `modoPorPedido`: espelho dos gatilhos `v_mes` / `v_ped` do servidor;
//   - `comTotaisTecido`: subtotal por Tipo (só com 2+ Tipos) + Total geral, somando SÓ linhas de variante (nível 2) ou de artigo (nível 1) — nunca mês, pedido
//     (inclusive "Sem data" e "Ajuste de rolo", que são `_linha = 'mes'`) nem a linha-pai do nível 2;
//   - `estilosTecidoPorMes`: variante com linha de mês logo abaixo pintada de azul em TODAS as colunas; subtotal/total em CINZA CLARO + negrito (todas as colunas); o resto sem estilo;
//   - `linhasDaPreviaTecido` / `ehLinhaDeTotal`: a PRÉVIA mostra as mesmas linhas de total (a MESMA `comTotaisTecido`) e destaca-as.
// A segunda metade passa as linhas pelo `baixarExport` REAL (só o `writeFile` do fork é capturado): o que se confere é o workbook que iria para o disco.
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
import { COR_LINHA_TOTAL, COR_VARIANTE_COM_MESES, type EstiloAplicado } from "@/lib/integracao/export-estilo";
import {
  AVISO_ENTRADA_SO_PEDIDO, AVISO_MES_PREVIA_CABECALHO, AVISO_MES_SO_EXCEL, AVISO_PEDIDO_SEM_MEDIDA, AVISO_PEDIDO_SO_NIVEL_2,
  COLUNAS_ENTRADA_TECIDO, COLUNAS_SOMAVEIS_TECIDO, ROTULO_TOTAL_GERAL, avisoPreviaTecido, avisoTotaisParciaisPrevia, comTotaisTecido, ehLinhaDeTotal, estilosTecidoPorMes,
  linhasDaPreviaTecido, modoPorMes, modoPorPedido, rotuloSubtotal,
} from "@/lib/exportar/tecido-por-mes";

type Linha = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------------------------------
// Fixture no formato do servidor (modo por mês, nível 2): a linha-pai do ARTIGO traz o total do artigo (valores ALTOS de propósito: se algum total a
// contar, o número estoura), depois cada VARIANTE com as suas linhas de mês. "Sem data" e "Ajuste de rolo" também são `_linha = 'mes'` (valores altos).
// ---------------------------------------------------------------------------------------------------------------------
const COLUNAS = ["nome", "tipo", "mes", "ano", "rendimento", "preco", "largura", "oc_qtd", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "cq_ok_m"];

type Medidas = { rec?: number; ar?: number; est?: number; cq?: number };
const medidas = (m: Medidas): Linha => ({ oc_recebido_m: m.rec ?? null, oc_a_receber_m: m.ar ?? null, est_fisico_m: m.est ?? null, cq_ok_m: m.cq ?? null });
const artigo = (nome: string, tipo: string, m: Medidas): Linha =>
  ({ nome, tipo, mes: null, ano: null, rendimento: 1.5, preco: 20, largura: 1.4, oc_qtd: 3, ...medidas(m), _linha: "artigo", _tipo: tipo });
const variante = (nome: string, tipo: string, m: Medidas): Linha => ({ ...artigo(nome, tipo, m), _linha: "variante" });
/** Linha de mês: só Mês, Ano, Recebido e A receber têm valor; o resto é null (como o servidor). */
const mes = (tipo: string, rotulo: string, ano: string, rec: number, ar: number): Linha => {
  const l: Linha = {};
  for (const c of COLUNAS) l[c] = null;
  return { ...l, mes: rotulo, ano, oc_recebido_m: rec, oc_a_receber_m: ar, _linha: "mes", _tipo: tipo };
};
const pedido = (tipo: string, rec: number, ar: number): Linha => {
  const l: Linha = {};
  for (const c of COLUNAS) l[c] = null;
  return { ...l, oc_numero_pedido: "OC-1", oc_recebido_m: rec, oc_a_receber_m: ar, _linha: "pedido", _tipo: tipo };
};

const N2: Linha[] = [
  /* 0 */ artigo("Viscose", "Tecido", { rec: 999, ar: 999, est: 999, cq: 999 }),
  /* 1 */ variante("Viscose", "Tecido", { rec: 100, ar: 50, est: 10, cq: 1 }),
  /* 2 */ mes("Tecido", "Janeiro", "2026", 0, 100),
  /* 3 */ mes("Tecido", "Fevereiro", "2026", 100, 0),
  /* 4 */ variante("Viscose", "Tecido", { rec: 200.1, ar: 20.2, est: 30, cq: 2 }),
  /* 5 */ mes("Tecido", "Março", "2026", 0, 20.2),
  /* 6 */ mes("Tecido", "Sem data", "Sem data", 700, 700),
  /* 7 */ mes("Tecido", "Ajuste de rolo", "", 500, 0),
  /* 8 */ artigo("Forro X", "Forro", { rec: 888, ar: 888, est: 888, cq: 888 }),
  /* 9 */ variante("Forro X", "Forro", { rec: 40, ar: 0, est: 5, cq: 3 }),
  /* 10 */ mes("Forro", "Abril", "2026", 40, 0),
];
const copia = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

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

// Aviso da PRÉVIA (I3 da revisão final do lote 61): 3 montagens que o dono faz e que a prévia deixava calada.
describe("avisoPreviaTecido — o que a prévia diz em cada montagem", () => {
  const MES = ["nome", "mes", "ano", "oc_recebido_m"];
  const juntar = (...partes: string[]) => partes.join(" ");

  it("os textos (PT-BR, nomes de nível entre aspas “ ”)", () => {
    // Os totais agora APARECEM na prévia (cinza + negrito): não existe mais o aviso "só no arquivo". O que só existe no Excel é a COR do arquivo (azul nas cores com meses, cinza nos totais).
    expect(AVISO_MES_SO_EXCEL).toBe("No arquivo, a cor (azul nas cores com meses, cinza nos totais) e o negrito só existem no Excel: com um nível só o arquivo sai em CSV, sem cor.");
    expect(avisoTotaisParciaisPrevia(50, 80)).toBe("Os totais da prévia somam só os 50 primeiros tecidos de 80 — e, com a prévia cortada, os subtotais por Tipo podem não aparecer; o arquivo traz o total e os subtotais de todos.");
    expect(AVISO_MES_PREVIA_CABECALHO).toBe("A prévia mostra o nível “Cabeçalho”; as linhas de mês estão no nível “Até variante”.");
    expect(AVISO_PEDIDO_SO_NIVEL_2).toBe("O Nº do pedido aparece só no nível “Até variante”.");
    expect(AVISO_PEDIDO_SEM_MEDIDA).toBe("O Nº do pedido só aparece com Recebido e/ou A receber marcados.");
    expect(AVISO_ENTRADA_SO_PEDIDO).toBe("As colunas de Entrada só têm valor nas linhas de pedido: marque também o Nº do pedido, Recebido e/ou A receber, no nível “Até variante”.");
  });

  it("(a) por mês com SÓ “Até variante”: só o aviso de que a cor do arquivo (e o negrito) só existe no Excel (1 nível = CSV, sem cor) — e NADA de “totais só no arquivo”", () => {
    const t = avisoPreviaTecido(MES, ["2"]);
    expect(t).toBe(AVISO_MES_SO_EXCEL);
    expect(t).toMatch(/CSV/);
    expect(t).toMatch(/sem cor/);
    expect(t).toMatch(/cinza nos totais/);
    expect(t).not.toMatch(/só no arquivo/);
    expect(t).not.toMatch(/Cabeçalho/);
  });

  it("(b) por mês com os 2 níveis: a prévia mostra o “Cabeçalho” (o menor nível) e as linhas de mês estão em “Até variante” — sem falar de CSV (2 níveis = Excel)", () => {
    const t = avisoPreviaTecido(MES, ["1", "2"]);
    expect(t).toBe(AVISO_MES_PREVIA_CABECALHO);
    expect(t).not.toMatch(/CSV/);
  });

  it("prévia CORTADA (mais tecidos no recorte que a prévia mostra): no modo por mês o aviso ganha a frase dos totais parciais — com o recorte inteiro na prévia, não", () => {
    expect(avisoPreviaTecido(MES, ["2"], { total: 80, limite: 50 })).toBe(juntar(avisoTotaisParciaisPrevia(50, 80), AVISO_MES_SO_EXCEL));
    expect(avisoPreviaTecido(MES, ["1", "2"], { total: 80, limite: 50 })).toBe(juntar(avisoTotaisParciaisPrevia(50, 80), AVISO_MES_PREVIA_CABECALHO));
    expect(avisoPreviaTecido(MES, ["2"], { total: 50, limite: 50 })).toBe(AVISO_MES_SO_EXCEL); // cabe tudo: o total da prévia É o do arquivo
    expect(avisoPreviaTecido(MES, ["2"], { total: 3, limite: 50 })).toBe(AVISO_MES_SO_EXCEL);
    // fora do modo por mês não há total na prévia: nada a avisar, mesmo cortada
    expect(avisoPreviaTecido(["nome", "oc_recebido_m"], ["2"], { total: 80, limite: 50 })).toBeNull();
  });

  it("(c) Nº do pedido no modo por pedido: só “Até variante” = sem aviso; com o “Cabeçalho” marcado também (a prévia mostra o nível 1, onde a coluna é sempre vazia) = avisa", () => {
    const PED = ["nome", "oc_numero_pedido", "oc_recebido_m"];
    expect(avisoPreviaTecido(PED, ["2"])).toBeNull();
    expect(avisoPreviaTecido(PED, ["1", "2"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
  });

  it("Nº do pedido FORA do modo por pedido: o aviso de sempre (sem o nível 2 → só “Até variante”; com o nível 2 mas sem Recebido/A receber → precisa da medida)", () => {
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido", "oc_recebido_m"], ["1"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido"], ["2"])).toBe(AVISO_PEDIDO_SEM_MEDIDA);
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido"], ["1", "2"])).toBe(AVISO_PEDIDO_SEM_MEDIDA);
  });

  it("por mês + Nº do pedido: com só “Até variante” sai só o aviso do mês (a coluna vale); com os 2 níveis saem os 3 (mês, prévia no Cabeçalho, pedido só em “Até variante”)", () => {
    const MES_PED = [...MES, "oc_numero_pedido"];
    expect(avisoPreviaTecido(MES_PED, ["2"])).toBe(AVISO_MES_SO_EXCEL);
    expect(avisoPreviaTecido(MES_PED, ["1", "2"])).toBe(juntar(AVISO_MES_PREVIA_CABECALHO, AVISO_PEDIDO_SO_NIVEL_2));
  });

  // As 5 colunas da Entrada da OC só têm valor nas linhas de pedido (20261231260000): marcadas fora do modo por pedido, a prévia avisaria de coluna vazia.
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
    expect(avisoPreviaTecido(["nome", "oc_entrada_mes", "oc_numero_pedido", "oc_recebido_m"], ["2"])).toBeNull();
    // com o “Cabeçalho” também marcado só sobra o aviso do pedido de sempre (a Entrada não repete)
    expect(avisoPreviaTecido(["nome", "oc_entrada_mes", "oc_numero_pedido", "oc_recebido_m"], ["1", "2"])).toBe(AVISO_PEDIDO_SO_NIVEL_2);
  });

  it("a Entrada entra por ÚLTIMO e os avisos de antes seguem iguais e na mesma ordem (mês → pedido → Entrada)", () => {
    // mês sem pedido
    expect(avisoPreviaTecido([...MES, "oc_entrada_ano"], ["2"])).toBe(juntar(AVISO_MES_SO_EXCEL, AVISO_ENTRADA_SO_PEDIDO));
    expect(avisoPreviaTecido([...MES, "oc_entrada_ano"], ["1", "2"])).toBe(juntar(AVISO_MES_PREVIA_CABECALHO, AVISO_ENTRADA_SO_PEDIDO));
    // prévia cortada: os totais parciais continuam abrindo o texto
    expect(avisoPreviaTecido([...MES, "oc_entrada"], ["2"], { total: 80, limite: 50 }))
      .toBe(juntar(avisoTotaisParciaisPrevia(50, 80), AVISO_MES_SO_EXCEL, AVISO_ENTRADA_SO_PEDIDO));
    // só o “Cabeçalho” marcado (sem o nível 2): o mês nem dispara, o pedido avisa que só vale em “Até variante” e a Entrada fecha o texto
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "oc_numero_pedido", "oc_entrada"], ["1"])).toBe(juntar(AVISO_PEDIDO_SO_NIVEL_2, AVISO_ENTRADA_SO_PEDIDO));
    // mês + pedido DENTRO do modo por pedido com os 2 níveis: mês + pedido de sempre, sem a Entrada
    expect(avisoPreviaTecido([...MES, "oc_numero_pedido", "oc_entrada_colecao"], ["1", "2"])).toBe(juntar(AVISO_MES_PREVIA_CABECALHO, AVISO_PEDIDO_SO_NIVEL_2));
    expect(avisoPreviaTecido([...MES, "oc_numero_pedido", "oc_entrada_colecao"], ["2"])).toBe(AVISO_MES_SO_EXCEL);
  });

  it("sem nenhum dos gatilhos: nenhum aviso (sem Recebido/A receber, só o nível 1, sem Mês ou sem Ano, nada marcado)", () => {
    expect(avisoPreviaTecido(["nome", "mes", "ano"], ["2"])).toBeNull();
    expect(avisoPreviaTecido(MES, ["1"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "ano", "oc_recebido_m"], ["2"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "mes", "oc_recebido_m"], ["1", "2"])).toBeNull();
    expect(avisoPreviaTecido([], [])).toBeNull();
  });
});

describe("constantes", () => {
  it("as colunas que somam são as 9 de metros (nunca rendimento, preço, largura, nº de OCs, datas)", () => {
    expect([...COLUNAS_SOMAVEIS_TECIDO]).toEqual([
      "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m", "oc_cancelado_m",
    ]);
    // cada uma existe no catálogo (se uma chave for renomeada lá, o total some em silêncio: este teste pega)
    const catalogo = new Set(CAMPOS_TECIDO.map((c) => c.key));
    for (const k of COLUNAS_SOMAVEIS_TECIDO) expect(catalogo.has(k), k).toBe(true);
  });

  it("as colunas da Entrada são as 5 do catálogo (a lista do aviso não pode derivar do catálogo: se uma chave for renomeada lá, este teste pega)", () => {
    expect([...COLUNAS_ENTRADA_TECIDO]).toEqual(["oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano"]);
    const catalogo = new Set(CAMPOS_TECIDO.map((c) => c.key));
    for (const k of COLUNAS_ENTRADA_TECIDO) expect(catalogo.has(k), k).toBe(true);
    // e são TODAS as que começam com `oc_entrada`: coluna nova da Entrada no catálogo sem entrar na lista do aviso = aviso calado
    expect(CAMPOS_TECIDO.map((c) => c.key).filter((k) => k.startsWith("oc_entrada"))).toEqual([...COLUNAS_ENTRADA_TECIDO]);
    // fora das somáveis (texto/data não soma) e fora do modo por mês/pedido como gatilho
    for (const k of COLUNAS_ENTRADA_TECIDO) expect((COLUNAS_SOMAVEIS_TECIDO as readonly string[]).includes(k), k).toBe(false);
  });

  it("a cor das linhas de total: RGB de 6 dígitos hexadecimais SEM `#` (string do arquivo), cinza (R = G = B) e diferente do azul da variante", () => {
    expect(COR_LINHA_TOTAL).toMatch(/^[0-9A-F]{6}$/);
    expect(COR_LINHA_TOTAL).not.toBe(COR_VARIANTE_COM_MESES);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(COR_LINHA_TOTAL.slice(i, i + 2), 16));
    expect(r === g || Math.abs(r - g) <= 2).toBe(true); // cinza: os 3 canais (quase) iguais
    expect(Math.abs(g - b) <= 2).toBe(true);
    expect(r).toBeGreaterThan(0xc8); // "claro"
  });

  it("os rótulos das linhas de total", () => {
    expect(ROTULO_TOTAL_GERAL).toBe("Total geral");
    expect(rotuloSubtotal("Forro")).toBe("Total Forro");
    expect(rotuloSubtotal("Sem uso nas fichas")).toBe("Total Sem uso nas fichas");
  });
});

describe("comTotaisTecido — nível 2 (variante)", () => {
  const saida = comTotaisTecido(N2, COLUNAS, "2");

  it("2 Tipos: Total Tecido logo depois da última linha do Tecido, Total Forro depois da última do Forro e o Total geral no fim", () => {
    expect(saida.map((l) => l._linha)).toEqual([
      "artigo", "variante", "mes", "mes", "variante", "mes", "mes", "mes", "subtotal",
      "artigo", "variante", "mes", "subtotal", "total",
    ]);
    expect(saida).toHaveLength(N2.length + 3);
    expect(saida[8].nome).toBe("Total Tecido");
    expect(saida[12].nome).toBe("Total Forro");
    expect(saida[13].nome).toBe("Total geral");
    // as linhas originais ficam como estão, na mesma ordem
    expect(saida.slice(0, 8)).toEqual(N2.slice(0, 8));
    expect(saida.slice(9, 12)).toEqual(N2.slice(8, 11));
  });

  it("soma SÓ as linhas de variante: nunca a linha-pai (artigo), nem mês, nem 'Sem data', nem 'Ajuste de rolo'", () => {
    const [tecido, forro, geral] = [saida[8], saida[12], saida[13]];
    expect(tecido.oc_recebido_m).toBe(300.1); // 100 + 200.1 (e não 999, 700 nem 500)
    expect(tecido.oc_a_receber_m).toBe(70.2); // 50 + 20.2
    expect(tecido.est_fisico_m).toBe(40);
    expect(tecido.cq_ok_m).toBe(3);
    expect(forro.oc_recebido_m).toBe(40);
    expect(forro.oc_a_receber_m).toBe(0); // 0 é valor real, não vazio
    expect(forro.est_fisico_m).toBe(5);
    expect(geral.oc_recebido_m).toBe(340.1);
    expect(geral.oc_a_receber_m).toBe(70.2);
    expect(geral.est_fisico_m).toBe(45);
    expect(geral.cq_ok_m).toBe(6);
  });

  it("a linha de total é só rótulo + somas: nome = rótulo, _linha = subtotal | total, e as colunas que NÃO somam (rendimento, preço, largura, nº de OCs, tipo, mês, ano) ficam null", () => {
    expect(saida[8]._linha).toBe("subtotal");
    expect(saida[12]._linha).toBe("subtotal");
    expect(saida[13]._linha).toBe("total");
    for (const t of [saida[8], saida[12], saida[13]]) {
      for (const k of ["rendimento", "preco", "largura", "oc_qtd", "tipo", "mes", "ano"]) expect(t[k], k).toBeNull();
    }
  });

  it("só soma as colunas que estão na lista de colunas; as demais somáveis ficam null", () => {
    const so = comTotaisTecido(N2, ["nome", "oc_recebido_m"], "2");
    const geral = so[so.length - 1];
    expect(geral.oc_recebido_m).toBe(340.1);
    expect(geral.oc_a_receber_m ?? null).toBeNull();
    expect(geral.est_fisico_m ?? null).toBeNull();
  });

  it("1 Tipo só: nenhum subtotal, só o Total geral", () => {
    const soTecido = N2.slice(0, 8);
    const s = comTotaisTecido(soTecido, COLUNAS, "2");
    expect(s.map((l) => l._linha)).toEqual(["artigo", "variante", "mes", "mes", "variante", "mes", "mes", "mes", "total"]);
    expect(s[8].nome).toBe("Total geral");
    expect(s[8].oc_recebido_m).toBe(300.1);
  });

  it("3 Tipos (incl. 'Sem uso nas fichas'): um subtotal por Tipo, na ordem em que aparecem, e o Total geral soma os três", () => {
    const tres = [
      ...N2,
      artigo("Tela", "Sem uso nas fichas", { rec: 7, ar: 7 }),
      variante("Tela", "Sem uso nas fichas", { rec: 5, ar: 2, est: 1, cq: 0 }),
    ];
    const s = comTotaisTecido(tres, COLUNAS, "2");
    expect(s.filter((l) => l._linha === "subtotal").map((l) => l.nome)).toEqual(["Total Tecido", "Total Forro", "Total Sem uso nas fichas"]);
    expect(s[s.length - 2].oc_recebido_m).toBe(5);
    expect(s[s.length - 1].nome).toBe("Total geral");
    expect(s[s.length - 1].oc_recebido_m).toBe(345.1);
  });

  it("linhas de PEDIDO (modo por pedido) também não somam", () => {
    const comPedido = [...N2.slice(0, 2), pedido("Tecido", 5000, 5000), ...N2.slice(2, 8)];
    const s = comTotaisTecido(comPedido, COLUNAS, "2");
    expect(s[s.length - 1].oc_recebido_m).toBe(300.1);
  });

  it("soma de decimais não vaza ruído de ponto flutuante (0,1 + 0,2 = 0,3)", () => {
    const ruido = [
      artigo("A", "Tecido", { rec: 0.1 }), variante("A", "Tecido", { rec: 0.1, est: -113.09 }),
      artigo("B", "Tecido", { rec: 0.2 }), variante("B", "Tecido", { rec: 0.2, est: 113.1 }),
    ];
    const s = comTotaisTecido(ruido, COLUNAS, "2");
    expect(s[s.length - 1].oc_recebido_m).toBe(0.3); // 0.1 + 0.2 = 0.30000000000000004 em JS
    expect(s[s.length - 1].est_fisico_m).toBe(0.01); // o previsto pode ser negativo: soma com sinal
  });

  it("coluna somável em que NENHUMA linha tem número fica null (não vira 0)", () => {
    const s = comTotaisTecido([artigo("A", "Tecido", {}), variante("A", "Tecido", { rec: 1 })], COLUNAS, "2");
    expect(s[s.length - 1].oc_recebido_m).toBe(1);
    expect(s[s.length - 1].est_fisico_m).toBeNull();
  });

  it("não muta a entrada e devolve o mesmo conteúdo ao repetir a chamada; lista vazia = lista vazia (sem total de nada)", () => {
    const antes = copia(N2);
    const a = comTotaisTecido(N2, COLUNAS, "2");
    const b = comTotaisTecido(N2, COLUNAS, "2");
    expect(N2).toEqual(antes);
    expect(a).toEqual(b);
    expect(comTotaisTecido([], COLUNAS, "2")).toEqual([]);
  });

  it("banco velho / espelho divergente: NENHUMA linha com `_linha` texto = as linhas voltam como estão, SEM 'Total geral' em branco (nível 2 e nível 1)", () => {
    // Sem a meta `_linha` (RPC antiga, ou o espelho TS do gatilho divergiu do SQL) não há como saber o que é variante/artigo: somar nada e
    // gravar um "Total geral" todo em branco só enganaria — o arquivo sai como o servidor mandou.
    const semMeta: Linha[] = N2.map((l) => { const { _linha, _tipo, ...resto } = l; void _linha; void _tipo; return resto; });
    for (const nivel of ["2", "1"]) {
      const s = comTotaisTecido(semMeta, COLUNAS, nivel);
      expect(s).toEqual(semMeta);
      expect(s.some((l) => l.nome === ROTULO_TOTAL_GERAL)).toBe(false);
      expect(s).not.toBe(semMeta); // cópia: o chamador pode mexer sem tocar a entrada
    }
    // `_linha` que não é texto (null, número) também não conta como meta.
    expect(comTotaisTecido([{ nome: "X", _linha: null }, { nome: "Y", _linha: 3 }], COLUNAS, "2")).toHaveLength(2);
    // Basta UMA linha com meta de texto para o modo valer (o total volta a existir).
    expect(comTotaisTecido([...semMeta, variante("Z", "Tecido", { rec: 1 })], COLUNAS, "2").at(-1)?.nome).toBe(ROTULO_TOTAL_GERAL);
  });
});

describe("comTotaisTecido — nível 1 (artigo)", () => {
  const N1: Linha[] = [
    artigo("Viscose", "Tecido", { rec: 10, ar: 1, est: 3 }),
    artigo("Linho", "Tecido", { rec: 20, ar: 2, est: 4 }),
    // uma linha de variante perdida no meio NÃO entra: no nível 1 só vale `artigo`
    variante("Linho", "Tecido", { rec: 5000, ar: 5000, est: 5000 }),
    artigo("Forro X", "Forro", { rec: 5, ar: 0, est: 1 }),
  ];

  it("soma só as linhas de artigo, com subtotal por Tipo e o Total geral", () => {
    const s = comTotaisTecido(N1, COLUNAS, "1");
    expect(s.map((l) => l._linha)).toEqual(["artigo", "artigo", "variante", "subtotal", "artigo", "subtotal", "total"]);
    expect(s[3].nome).toBe("Total Tecido");
    expect(s[3].oc_recebido_m).toBe(30);
    expect(s[3].est_fisico_m).toBe(7);
    expect(s[5].nome).toBe("Total Forro");
    expect(s[6].nome).toBe("Total geral");
    expect(s[6].oc_recebido_m).toBe(35);
    expect(s[6].oc_a_receber_m).toBe(3);
  });
});

describe("estilosTecidoPorMes", () => {
  const e = estilosTecidoPorMes(COLUNAS);
  const final = e.linhasDaAba!("2", N2);
  const estilos = e.estilos!("2", final, COLUNAS);
  const porLinha = (xs: EstiloAplicado[]) => {
    const m = new Map<number, EstiloAplicado[]>();
    for (const x of xs) m.set(x.linha, [...(m.get(x.linha) ?? []), x]);
    return m;
  };

  it("linhasDaAba = comTotaisTecido (as linhas finais da aba)", () => {
    expect(final).toEqual(comTotaisTecido(N2, COLUNAS, "2"));
    expect(final).toHaveLength(N2.length + 3);
  });

  it("variante com linha de mês logo abaixo é pintada em TODAS as colunas (e só ela: nem mês, nem pai, nem total)", () => {
    const m = porLinha(estilos);
    // 1 = Viscose (tem mês logo abaixo), 4 = Viscose 2, 10 = Forro (mês logo abaixo); os totais (8, 12, 13) vêm no outro teste
    for (const i of [1, 4, 10]) {
      expect(m.get(i)!.map((x) => x.coluna).sort(), `linha ${i}`).toEqual([...COLUNAS].sort());
      for (const x of m.get(i)!) expect(x.estilo, `linha ${i} ${x.coluna}`).toEqual({ fill: COR_VARIANTE_COM_MESES });
    }
    for (const i of [0, 2, 3, 5, 6, 7, 9, 11]) expect(m.has(i), `linha ${i} (pai/mês) não tem estilo`).toBe(false);
  });

  it("subtotal e total saem em CINZA CLARO + negrito em todas as colunas; a variante com mês segue só azul (sem negrito)", () => {
    const m = porLinha(estilos);
    for (const i of [8, 12, 13]) {
      expect(m.get(i)!.map((x) => x.coluna).sort(), `linha ${i}`).toEqual([...COLUNAS].sort());
      for (const x of m.get(i)!) expect(x.estilo, `linha ${i} ${x.coluna}`).toEqual({ fill: COR_LINHA_TOTAL, bold: true });
    }
    for (const x of m.get(1)!) expect(x.estilo).toEqual({ fill: COR_VARIANTE_COM_MESES }); // o azul não mudou e não ganhou negrito
    expect([...m.keys()].sort((a, b) => a - b)).toEqual([1, 4, 8, 10, 12, 13]);
  });

  it("variante SEM linha de mês (vem outra variante, o artigo seguinte, o total ou o fim) não é pintada", () => {
    const sem: Linha[] = [
      artigo("A", "Tecido", { rec: 1 }), variante("A", "Tecido", { rec: 1 }), variante("A", "Tecido", { rec: 2 }), // 1 e 2: nada de mês depois
      artigo("B", "Tecido", { rec: 1 }), variante("B", "Tecido", { rec: 3 }),                                      // 4: última linha de dados (depois vem o total)
    ];
    const f = e.linhasDaAba!("2", sem);
    const m = porLinha(e.estilos!("2", f, COLUNAS));
    expect([...m.keys()]).toEqual([f.length - 1]); // só o Total geral (cinza + negrito); nenhuma variante
    expect(m.get(f.length - 1)!.every((x) => x.estilo.bold === true && x.estilo.fill === COR_LINHA_TOTAL)).toBe(true);
  });

  it("variante cuja única linha abaixo é 'Sem data' ou 'Ajuste de rolo' (são `_linha = 'mes'`) também é pintada; essas linhas nunca recebem estilo", () => {
    const so: Linha[] = [
      artigo("A", "Tecido", { rec: 1 }), variante("A", "Tecido", { rec: 1 }), mes("Tecido", "Sem data", "Sem data", 1, 1),
      variante("A", "Tecido", { rec: 2 }), mes("Tecido", "Ajuste de rolo", "", 2, 0),
    ];
    const f = e.linhasDaAba!("2", so);
    const m = porLinha(e.estilos!("2", f, COLUNAS));
    expect([...m.keys()].filter((i) => f[i]._linha === "variante").sort((a, b) => a - b)).toEqual([1, 3]);
    expect(m.has(2)).toBe(false);
    expect(m.has(4)).toBe(false);
  });

  it("nível 1: não há variante nem mês, então só os totais (cinza + negrito); artigo não é pintado", () => {
    const n1 = [artigo("A", "Tecido", { rec: 1 }), artigo("B", "Forro", { rec: 2 })];
    const f = e.linhasDaAba!("1", n1);
    const m = porLinha(e.estilos!("1", f, COLUNAS));
    expect(f.map((l) => l._linha)).toEqual(["artigo", "subtotal", "artigo", "subtotal", "total"]);
    expect([...m.keys()].sort((a, b) => a - b)).toEqual([1, 3, 4]);
    for (const x of [...m.values()].flat()) expect(x.estilo).toEqual({ fill: COR_LINHA_TOTAL, bold: true });
  });

  it("sem a lista de colunas, deduz as somáveis das próprias linhas (o `estilosTecidoPorMes()` do brief, sem argumentos)", () => {
    const sem = estilosTecidoPorMes();
    const f = sem.linhasDaAba!("2", N2);
    expect(f[f.length - 1].nome).toBe("Total geral");
    expect(f[f.length - 1].oc_recebido_m).toBe(340.1);
    expect(f[f.length - 1].rendimento ?? null).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A PRÉVIA: a mesma `comTotaisTecido`, só no modo por mês, no nível que a prévia mostra
// ---------------------------------------------------------------------------------------------------------------------
describe("a PRÉVIA mostra os totais (linhasDaPreviaTecido + ehLinhaDeTotal)", () => {
  const COLS_MES = ["nome", "tipo", "mes", "ano", "oc_recebido_m", "oc_a_receber_m"];
  const N1p: Linha[] = [artigo("Viscose", "Tecido", { rec: 10, ar: 1 }), artigo("Forro X", "Forro", { rec: 5, ar: 0 })];

  it("modo por mês, só “Até variante” (a prévia mostra o nível 2): as linhas do servidor + Total <Tipo> + Total geral — EXATAMENTE o que o arquivo leva (fonte única)", () => {
    const p = linhasDaPreviaTecido({ nivel: "2", linhas: N2, colunas: COLS_MES, niveis: ["2"] });
    expect(p).toEqual(comTotaisTecido(N2, COLS_MES, "2"));
    expect(p).toHaveLength(N2.length + 3);
    expect(p.filter(ehLinhaDeTotal).map((l) => l.nome)).toEqual(["Total Tecido", "Total Forro", "Total geral"]);
    expect(p[p.length - 1].oc_recebido_m).toBe(340.1); // só as variantes (100 + 200,1 + 40): nunca o pai (999), mês nem "Sem data"
  });

  it("modo por mês com os 2 níveis: a prévia mostra o nível 1 (o menor) e ele TAMBÉM leva os totais (a aba Cabeçalho do arquivo leva)", () => {
    const p = linhasDaPreviaTecido({ nivel: "1", linhas: N1p, colunas: COLS_MES, niveis: ["1", "2"] });
    expect(p.map((l) => l.nome)).toEqual(["Viscose", "Total Tecido", "Forro X", "Total Forro", "Total geral"]);
    expect(p[p.length - 1].oc_recebido_m).toBe(15);
  });

  it("FORA do modo por mês nada muda (as mesmas linhas, nenhuma de total): sem Mês, sem Ano, sem Recebido/A receber, só o nível 1", () => {
    for (const [colunas, niveis] of [
      [["nome", "ano", "oc_recebido_m"], ["2"]], [["nome", "mes", "oc_recebido_m"], ["2"]], [["nome", "mes", "ano"], ["2"]], [COLS_MES, ["1"]], [[], []],
    ] as const) {
      const p = linhasDaPreviaTecido({ nivel: niveis[0] ?? "2", linhas: N2, colunas: [...colunas], niveis: [...niveis] });
      expect(p, `${colunas}|${niveis}`).toEqual(N2);
      expect(p.some(ehLinhaDeTotal), `${colunas}|${niveis}`).toBe(false);
    }
  });

  it("no modo por pedido (sem Mês/Ano) também não há total na prévia", () => {
    const PED = ["nome", "oc_numero_pedido", "oc_recebido_m"];
    expect(linhasDaPreviaTecido({ nivel: "2", linhas: N2, colunas: PED, niveis: ["2"] })).toEqual(N2);
  });

  it("banco velho (nenhuma linha com `_linha`): as linhas voltam como vieram, SEM 'Total geral' em branco; lista vazia = lista vazia", () => {
    const velho = N2.map(({ _linha: _l, _tipo: _t, ...resto }) => resto);
    expect(linhasDaPreviaTecido({ nivel: "2", linhas: velho, colunas: COLS_MES, niveis: ["2"] })).toEqual(velho);
    expect(linhasDaPreviaTecido({ nivel: "2", linhas: [], colunas: COLS_MES, niveis: ["2"] })).toEqual([]);
  });

  it("não muta as linhas do servidor (a prévia vem do cache do React Query)", () => {
    const antes = JSON.stringify(N2);
    linhasDaPreviaTecido({ nivel: "2", linhas: N2, colunas: COLS_MES, niveis: ["2"] });
    expect(JSON.stringify(N2)).toBe(antes);
  });

  it("ehLinhaDeTotal: só subtotal e total (nunca artigo, variante, mês, pedido ou linha sem meta)", () => {
    expect(ehLinhaDeTotal({ _linha: "subtotal" })).toBe(true);
    expect(ehLinhaDeTotal({ _linha: "total" })).toBe(true);
    for (const m of ["artigo", "variante", "mes", "pedido", undefined, null, 1]) expect(ehLinhaDeTotal({ _linha: m }), String(m)).toBe(false);
    expect(ehLinhaDeTotal({})).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pelo `baixarExport` REAL: o workbook que iria para o disco
// ---------------------------------------------------------------------------------------------------------------------
describe("no arquivo (baixarExport real)", () => {
  const COLS = ["nome", "tipo", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m"]; // A..G
  const NOME_ABA = { "1": "Cabeçalho", "2": "Até variante" };
  const N1: Linha[] = [
    artigo("Viscose", "Tecido", { rec: 300.1, ar: 70.2, est: 40 }),
    artigo("Forro X", "Forro", { rec: 40, ar: 0, est: 5 }),
  ];
  const opts = (colunas: string[]) => ({
    rotulos: rotulosDoTipo("tecido"), nomeAba: NOME_ABA, keysValidas: keysValidasDoTipo("tecido"), catalogo: CAMPOS_TECIDO,
    estilos: estilosTecidoPorMes(colunas), forcarXlsx: false,
  });
  type Cel = { v?: unknown; t?: string; s?: { fill?: { patternType?: string; fgColor?: { rgb?: string } }; font?: { bold?: boolean } } };
  const cel = (wb: XLSX.WorkBook, aba: string, endereco: string) => wb.Sheets[aba][endereco] as Cel | undefined;
  const fundo = (c: Cel | undefined) => c?.s?.fill?.fgColor?.rgb;

  beforeEach(() => { writeFile.mockReset(); });

  it("2 níveis (.xlsx): cada aba leva as próprias linhas de total; a variante com mês sai azul em todas as colunas; os totais em negrito; mês/pai sem estilo", async () => {
    await baixarExport({ colunas: COLS, niveis: { "1": N1, "2": N2 } }, ["1", "2"], "export-tecido-todas", opts(COLS));
    expect(writeFile).toHaveBeenCalledTimes(1);
    const [wb, nome] = writeFile.mock.calls[0] as [XLSX.WorkBook, string];
    expect(nome).toBe("export-tecido-todas.xlsx");
    expect(wb.SheetNames).toEqual(["Cabeçalho", "Até variante"]);

    // aba "Até variante": linha da planilha = índice na lista + 2 (cabeçalho + base 1). 14 linhas finais → 15 na planilha.
    const aba = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(aba).toHaveLength(15);
    expect(aba[9][0]).toBe("Total Tecido");
    expect(aba[13][0]).toBe("Total Forro");
    expect(aba[14][0]).toBe("Total geral");
    expect(cel(wb, "Até variante", "E10")?.v).toBe(300.1); // Recebido (coluna E) do Total Tecido: só as 2 variantes
    expect(cel(wb, "Até variante", "E10")?.t).toBe("n"); // célula NUMÉRICA (o SOMA do Excel a enxerga)
    expect(cel(wb, "Até variante", "F15")?.v).toBe(70.2); // A receber do Total geral
    expect(cel(wb, "Até variante", "G15")?.v).toBe(45); // Estoque físico do Total geral

    // variantes com mês (linhas 1, 4 e 10 da lista → 3, 6 e 12 na planilha): azul em TODAS as colunas A..G
    for (const linha of [3, 6, 12]) {
      for (const col of "ABCDEFG") {
        expect(cel(wb, "Até variante", `${col}${linha}`)?.s?.fill?.patternType, `${col}${linha}`).toBe("solid");
        expect(fundo(cel(wb, "Até variante", `${col}${linha}`)), `${col}${linha}`).toBe(COR_VARIANTE_COM_MESES);
        expect(cel(wb, "Até variante", `${col}${linha}`)?.s?.font?.bold, `${col}${linha}`).toBeUndefined();
      }
    }
    // totais (linhas 9, 13 e 14 da lista → 10, 14, 15 na planilha): CINZA CLARO sólido + negrito em todas as colunas
    for (const linha of [10, 14, 15]) {
      for (const col of "ABCDEFG") {
        expect(cel(wb, "Até variante", `${col}${linha}`)?.s?.font?.bold, `${col}${linha}`).toBe(true);
        expect(cel(wb, "Até variante", `${col}${linha}`)?.s?.fill?.patternType, `${col}${linha}`).toBe("solid");
        expect(fundo(cel(wb, "Até variante", `${col}${linha}`)), `${col}${linha}`).toBe(COR_LINHA_TOTAL);
      }
    }
    // pai (2, 10) e linhas de mês/Sem data/Ajuste (4, 5, 7, 8, 9, 13 → eram 2, 3, 5, 6, 7, 11 na lista): sem estilo nenhum
    for (const linha of [2, 4, 5, 7, 8, 9, 11, 13]) {
      for (const col of "ABCDEFG") expect(cel(wb, "Até variante", `${col}${linha}`)?.s, `${col}${linha}`).toBeUndefined();
    }
    // cabeçalho sem estilo
    for (const col of "ABCDEFG") expect(cel(wb, "Até variante", `${col}1`)?.s).toBeUndefined();

    // aba "Cabeçalho" (nível 1): cada artigo é 1 linha; Total Tecido, Total Forro e Total geral em negrito; nada pintado
    const cab = XLSX.utils.sheet_to_json(wb.Sheets["Cabeçalho"], { header: 1, raw: true }) as unknown[][];
    expect(cab.map((r) => r[0])).toEqual(["Nome", "Viscose", "Total Tecido", "Forro X", "Total Forro", "Total geral"]);
    expect(cel(wb, "Cabeçalho", "E6")?.v).toBe(340.1);
    for (const linha of [3, 5, 6]) {
      expect(cel(wb, "Cabeçalho", `A${linha}`)?.s?.font?.bold, `A${linha}`).toBe(true);
      expect(fundo(cel(wb, "Cabeçalho", `A${linha}`)), `A${linha}`).toBe(COR_LINHA_TOTAL);
      expect(fundo(cel(wb, "Cabeçalho", `E${linha}`)), `E${linha}`).toBe(COR_LINHA_TOTAL);
    }
    for (const linha of [2, 4]) expect(cel(wb, "Cabeçalho", `A${linha}`)?.s, `A${linha}`).toBeUndefined();
  });

  it("a cor chega ao ARQUIVO: gravado pelo fork e lido de volta com cellStyles (o negrito não volta na leitura; ele é provado no objeto acima)", async () => {
    await baixarExport({ colunas: COLS, niveis: { "2": N2 } }, ["2"], "export-tecido-todas", { ...opts(COLS), forcarXlsx: true });
    const [wb] = writeFile.mock.calls[0] as [XLSX.WorkBook];
    const atual = await vi.importActual<{ default?: typeof XLSX }>("xlsx-js-style");
    const buf = (atual.default ?? (atual as unknown as typeof XLSX)).write(wb, { type: "buffer", bookType: "xlsx" });
    const lido = XLSX.read(buf, { type: "buffer", cellStyles: true });
    const ws = lido.Sheets["Até variante"] as Record<string, { s?: { fgColor?: { rgb?: string } } }>;
    expect(ws["A3"].s?.fgColor?.rgb).toMatch(/^(FF)?DDEBF7$/i); // variante com mês
    expect(ws["G3"].s?.fgColor?.rgb).toMatch(/^(FF)?DDEBF7$/i);
    expect(ws["A4"].s?.fgColor).toBeUndefined(); // linha de mês
    expect(ws["A2"].s?.fgColor).toBeUndefined(); // pai
    expect(ws["A10"].s?.fgColor?.rgb).toMatch(new RegExp(`^(FF)?${COR_LINHA_TOTAL}$`, "i")); // Total Tecido
    expect(ws["G15"].s?.fgColor?.rgb).toMatch(new RegExp(`^(FF)?${COR_LINHA_TOTAL}$`, "i")); // Total geral
  });

  it("1 nível só (CSV): sai .csv — sem cor, mas COM as mesmas linhas de mês e de total", async () => {
    await baixarExport({ colunas: COLS, niveis: { "2": N2 } }, ["2"], "export-tecido-todas", opts(COLS));
    const [wb, nome] = writeFile.mock.calls[0] as [XLSX.WorkBook, string];
    expect(nome).toBe("export-tecido-todas.csv"); // forcarXlsx: false → o CSV de 1 aba continua CSV
    expect(wb.SheetNames).toEqual(["Até variante"]);
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(linhas).toHaveLength(15);
    expect(linhas.filter((r) => String(r[2]) === "Janeiro" || String(r[2]) === "Sem data" || String(r[2]) === "Ajuste de rolo")).toHaveLength(3);
    expect(linhas.map((r) => r[0]).filter((x) => typeof x === "string" && x.startsWith("Total"))).toEqual(["Total Tecido", "Total Forro", "Total geral"]);
  });

  it("sem `estilos` o arquivo sai como sempre: as mesmas linhas, nenhum total e nenhuma célula estilizada", async () => {
    await baixarExport({ colunas: COLS, niveis: { "1": N1, "2": N2 } }, ["1", "2"], "export-tecido-todas", {
      rotulos: rotulosDoTipo("tecido"), nomeAba: NOME_ABA, keysValidas: keysValidasDoTipo("tecido"), catalogo: CAMPOS_TECIDO,
    });
    const [wb] = writeFile.mock.calls[0] as [XLSX.WorkBook];
    const aba = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(aba).toHaveLength(N2.length + 1);
    expect(Object.entries(wb.Sheets["Até variante"]).some(([k, v]) => !k.startsWith("!") && (v as Cel).s !== undefined)).toBe(false);
  });
});
