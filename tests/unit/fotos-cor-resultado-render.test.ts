// @vitest-environment happy-dom
// Resultado do Importar fotos por cor (`ResultadoFotosPorCor`): contagens em StatusBadge (success/neutral/danger/warning),
// a lista foto a foto (erros primeiro, com o motivo), os que ficaram de fora e o botão que baixa o relatório em XLSX.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";

const h = vi.hoisted(() => ({ baixar: vi.fn() }));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/lib/import/template", () => ({
  baixarAbasXlsx: (...a: unknown[]) => h.baixar(...a),
}));

import { ResultadoFotosPorCor } from "@/components/importar/fotos-cor/ResultadoFotosPorCor";
import { TEXTO_NAO_CONFIRMOU_GRAVACAO, textoMotivo } from "@/lib/import/fotos-cor/textos";
import type { ItemCatalogo, PlanoFotos, ResultadoFoto } from "@/lib/import/fotos-cor/tipos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const item = (o: Partial<ItemCatalogo> = {}): ItemCatalogo => ({
  skuCor: "OP1497AZ",
  modeloId: "m1",
  familiaId: "m1",
  versao: 1,
  nome: "Vestido Suelen",
  ref: "OP1497",
  origem: "interno",
  corId: "c-az",
  corApelidoId: null,
  corNome: "Azul",
  apelidoNome: null,
  reprovado: false,
  ...o,
});

const resultados = (): ResultadoFoto[] => [
  { arquivoId: "1", nome: "OP1497AZ.jpg", item: item(), status: "gravada" },
  {
    arquivoId: "2",
    nome: "OP1497PT.jpg",
    item: item({ skuCor: "OP1497PT", corNome: "Preto" }),
    status: "ja_tinha",
  },
  {
    arquivoId: "3",
    nome: "OP1497VM.jpg",
    item: item({ skuCor: "OP1497VM", corNome: "Vermelho" }),
    status: "erro",
    mensagem: "A cor não pertence mais a este produto.",
  },
  {
    arquivoId: "4",
    nome: "OP1497BR.jpg",
    item: item({ skuCor: "OP1497BR", corNome: "Branco" }),
    status: "gravada",
  },
];
const plano = (): PlanoFotos => ({
  aGravar: [],
  deFora: [
    { arquivoId: "8", nome: "IMG_9.jpg", motivo: { codigo: "sem_sku" } },
    {
      arquivoId: "9",
      nome: "OP1497AZ-P.jpg",
      motivo: { codigo: "outra_foto_no_lote", item: item(), vencedor: "OP1497AZ.jpg" },
    },
  ],
});

function montar(p: PlanoFotos = plano(), r: ResultadoFoto[] = resultados()) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(ResultadoFotosPorCor, { plano: p, resultados: r })));
}

beforeEach(() => {
  h.baixar.mockReset();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

const texto = () => (host?.textContent ?? "").replace(/\s+/g, " ").trim();
const botao = (rotulo: string) =>
  Array.from(host!.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => (b.textContent ?? "").trim() === rotulo,
  );
const distintivos = () =>
  Array.from(host!.querySelectorAll<HTMLElement>("[data-contagem] > div")).map((e) => ({
    texto: (e.textContent ?? "").trim(),
    tom: /tone-(success|warning|danger|info|neutral)-bg/.exec(e.className)?.[1],
  }));

describe("ResultadoFotosPorCor", () => {
  it("contagens em StatusBadge: success = gravadas, neutral = já tinham, danger = erros, warning = de fora", () => {
    montar();
    expect(distintivos()).toEqual([
      { texto: "2 gravadas", tom: "success" },
      { texto: "1 já tinha foto", tom: "neutral" },
      { texto: "1 com erro", tom: "danger" },
      { texto: "2 de fora", tom: "warning" },
    ]);
  });

  it("só mostra os distintivos que têm foto (as gravadas sempre aparecem)", () => {
    montar({ aGravar: [], deFora: [] }, [resultados()[0]]);
    expect(distintivos()).toEqual([{ texto: "1 gravada", tom: "success" }]);
  });

  it("lista cada foto com o rótulo do resultado; erro e 'já tinha foto' trazem o motivo, a gravada não", () => {
    montar();
    const linha = (id: string) => host!.querySelector<HTMLElement>(`[data-resultado="${id}"]`)!;
    expect(linha("1").textContent).toContain("Gravada");
    expect(linha("1").textContent).toContain("OP1497AZ.jpg");
    expect(linha("1").textContent).toContain("REF OP1497 · Azul · OP1497AZ");
    expect(linha("1").textContent).not.toContain("já tem foto");
    expect(linha("2").textContent).toContain("Já tinha foto");
    expect(linha("2").textContent).toContain(
      textoMotivo({ codigo: "ja_tinha_foto", item: resultados()[1].item }),
    );
    expect(linha("3").textContent).toContain("Erro");
    expect(linha("3").textContent).toContain("A cor não pertence mais a este produto.");
  });

  it("falha ambígua da gravação (R21): o texto 'não foi possível confirmar' aparece na linha do erro", () => {
    montar({ aGravar: [], deFora: [] }, [
      { ...resultados()[2], mensagem: TEXTO_NAO_CONFIRMOU_GRAVACAO },
    ]);
    const linha = host!.querySelector<HTMLElement>('[data-resultado="3"]')!;
    expect(linha.getAttribute("data-status")).toBe("erro");
    expect(linha.textContent).toContain(
      "Não foi possível confirmar se a foto foi gravada. Confira a cor no produto antes de tentar de novo.",
    );
  });

  it("os erros vêm primeiro, depois 'já tinha foto', depois as gravadas (a ordem do lote vale dentro de cada grupo)", () => {
    montar();
    const ordem = Array.from(host!.querySelectorAll("[data-resultado]")).map((e) =>
      e.getAttribute("data-resultado"),
    );
    expect(ordem).toEqual(["3", "2", "1", "4"]);
  });

  it("os que ficaram de fora aparecem com o motivo da prévia e o rótulo 'Não importada'", () => {
    montar();
    const fora = host!.querySelector<HTMLElement>('[data-secao="de-fora"]')!;
    expect(fora.textContent).toContain("2 de fora");
    expect(fora.textContent).toContain("IMG_9.jpg");
    expect(fora.textContent).toContain(textoMotivo({ codigo: "sem_sku" }));
    expect(fora.textContent).toContain("Não importada");
    expect(fora.textContent).toContain(
      textoMotivo({ codigo: "outra_foto_no_lote", item: item(), vencedor: "OP1497AZ.jpg" }),
    );
  });

  it("sem nada de fora, a seção não existe", () => {
    montar({ aGravar: [], deFora: [] });
    expect(host!.querySelector('[data-secao="de-fora"]')).toBeNull();
  });

  it("Baixar relatório entrega a planilha montada e o nome do arquivo do relatório", () => {
    montar();
    act(() => botao("Baixar relatório")!.click());
    expect(h.baixar).toHaveBeenCalledTimes(1);
    const [abas, nome] = h.baixar.mock.calls[0] as [
      { nome: string; cabecalhos: string[]; linhas: unknown[][] }[],
      string,
    ];
    expect(abas).toHaveLength(1);
    expect(abas[0].nome).toBe("Fotos por cor");
    expect(abas[0].linhas).toHaveLength(6); // 4 resultados + 2 de fora
    expect(nome).toMatch(/^importacao-fotos-por-cor-\d{4}-\d{2}-\d{2}-\d{4}\.xlsx$/);
  });

  it("se o navegador não consegue gerar a planilha, avisa (toast de erro) e não quebra a tela", () => {
    h.baixar.mockImplementation(() => {
      throw new Error("sem download");
    });
    montar();
    act(() => botao("Baixar relatório")!.click());
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(texto()).toContain("Resultado da importação");
  });
});
