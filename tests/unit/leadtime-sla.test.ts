// @vitest-environment happy-dom
// Testes unitários + DOM (happy-dom) para Deploy D Item 5 (E2 — SLA por produto × etapa,
// resumo com médias/gargalos e Exportar Excel no padrão E6).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const writeFileMock = vi.fn();
vi.mock("xlsx", async () => {
  const actual = await vi.importActual<typeof import("xlsx")>("xlsx");
  return {
    ...actual,
    writeFile: (...args: unknown[]) => writeFileMock(...args),
  };
});

vi.mock("@/hooks/useStoreTimezone", () => ({
  useStoreTimezone: () => "America/Sao_Paulo",
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...a: unknown[]) => toastSuccess(...a),
    error: (...a: unknown[]) => toastError(...a),
  },
}));

import {
  resolverColunasEtapasSla,
  calcularLinhasSla,
  filtrarLinhasSla,
  calcularResumoEtapasSla,
  calcularTotaisRodapeSla,
  montarAbasLeadtimeSla,
  nomeArquivoLeadtimeSla,
  fmtDiasSla,
  fmtDesvioSla,
  type EtapaSlaConfig,
  type ItemLeadtimeRaw,
} from "@/lib/leadtime-sla";
import { LeadtimeSlaTabela } from "@/components/dashboard/LeadtimeSlaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ETAPAS_CFG: EtapaSlaConfig[] = [
  { etapa: "cq", label: "CQ", tipo: "macro", idealDias: 3 },
  { etapa: "kanban:piloto", label: "piloto", tipo: "kanban", idealDias: 5 },
  { etapa: "planejamento", label: "Planejamento", tipo: "macro", idealDias: 7 },
  { etapa: "kanban:modelagem", label: "modelagem", tipo: "kanban", idealDias: 4 },
  { etapa: "servico_cat:oficina", label: "Oficina", tipo: "servico", idealDias: 10, sub: 1 },
  { etapa: "lancamento", label: "Lançamento", tipo: "macro", idealDias: 5 },
];

const KANBAN_ORDER = [
  { key: "modelagem", label: "Modelagem" },
  { key: "piloto", label: "Corte de Piloto I" },
];

const ITENS_INTERNO: ItemLeadtimeRaw[] = [
  {
    modelo_id: "m1",
    ref: "REF-101",
    nome: "Vestido Linho Verão",
    versao: 1,
    origem: "interno",
    colecao: "Verão 27",
    subcolecao: "Alto Verão",
    sub1: "Vestido",
    sub1_sla: 12, // SLA específico da Sub1 na etapa servico_cat:oficina
    duracoes: {
      planejamento: 4.2,
      "kanban:modelagem": 6.5, // > 4 → atraso +2.5
      "kanban:piloto": 3.0, // <= 5 → ok
      "servico_cat:oficina": 11.0, // <= 12 (sub1_sla) → ok! (se usasse idealDias 10 seria atraso)
      cq: 2.0, // <= 3 → ok
    },
  },
  {
    modelo_id: "m2",
    ref: "REF-202",
    nome: "Calça Alfaiataria",
    versao: 2,
    origem: "interno",
    colecao: "Verão 27",
    subcolecao: "Resort",
    sub1: "Calça",
    sub1_sla: 8, // SLA específico menor que 10
    duracoes: {
      planejamento: 5.0, // <= 7 → ok
      "kanban:modelagem": 8.5, // > 4 → atraso +4.5
      // sem passagem em kanban:piloto (null)
      "servico_cat:oficina": 10.0, // > 8 (sub1_sla) → atraso +2.0
      cq: 4.0, // > 3 → atraso +1.0
    },
  },
  {
    modelo_id: "m3",
    ref: "REF-303",
    nome: "Blusa Tricô",
    versao: 1,
    origem: "interno",
    colecao: "Inverno 27",
    subcolecao: "Clássicos",
    sub1: "Blusa",
    sub1_sla: null, // cai no idealDias 10 da etapa servico_cat:oficina
    duracoes: {
      planejamento: 3.0, // <= 7 → ok
      "kanban:modelagem": 3.0, // <= 4 → ok
      "kanban:piloto": 2.0, // <= 5 → ok
      "servico_cat:oficina": 9.0, // <= 10 → ok
    },
  },
];

describe("leadtime-sla · lógica pura (colunas, linhas, filtros, resumo e Excel)", () => {
  it("ordena colunas na ordem de fluxo, usa rótulo exato do kanban e ignora etapas sem medição", () => {
    const cols = resolverColunasEtapasSla(ETAPAS_CFG, ITENS_INTERNO, {
      slaServico: "servico_cat:oficina",
      kanbanOrder: KANBAN_ORDER,
      origem: "interno",
    });

    // lancamento não tem medição nos itens → fica de fora; modelagem antes de piloto (ordem do kanbanOrder)
    expect(cols.map((c) => c.etapa)).toEqual([
      "planejamento",
      "kanban:modelagem",
      "kanban:piloto",
      "servico_cat:oficina",
      "cq",
    ]);
    expect(cols.map((c) => c.label)).toEqual([
      "Planejamento",
      "Modelagem",
      "Corte de Piloto I",
      "Oficina",
      "CQ",
    ]);
    expect(cols.find((c) => c.etapa === "servico_cat:oficina")?.usaSlaSub1).toBe(true);
    expect(cols.find((c) => c.etapa === "planejamento")?.usaSlaSub1).toBe(false);
  });

  it("calcula dias corridos, aplica sub1_sla na etapa slaServico e preserva null sem passagem", () => {
    const cols = resolverColunasEtapasSla(ETAPAS_CFG, ITENS_INTERNO, {
      slaServico: "servico_cat:oficina",
      kanbanOrder: KANBAN_ORDER,
      origem: "interno",
    });
    const linhas = calcularLinhasSla(ITENS_INTERNO, cols);

    // Ordenação por maior totalDias primeiro: m2 (27.5) > m1 (26.7) > m3 (17.0)
    expect(linhas.map((l) => l.ref)).toEqual(["REF-202", "REF-101", "REF-303"]);

    const m1 = linhas.find((l) => l.modeloId === "m1")!;
    expect(m1.etapas["planejamento"]).toEqual({ dias: 4.2, sla: 7, desvio: -2.8, atrasado: false });
    expect(m1.etapas["kanban:modelagem"]).toEqual({ dias: 6.5, sla: 4, desvio: 2.5, atrasado: true });
    // sub1_sla = 12 → 11.0d está NO PRAZO (desvio -1.0)
    expect(m1.etapas["servico_cat:oficina"]).toEqual({ dias: 11, sla: 12, desvio: -1, atrasado: false });
    expect(m1.totalDias).toBe(26.7);
    expect(m1.temAtraso).toBe(true);
    expect(m1.qtdAtrasos).toBe(1);

    const m2 = linhas.find((l) => l.modeloId === "m2")!;
    // sem passagem em kanban:piloto → dias null
    expect(m2.etapas["kanban:piloto"]).toEqual({ dias: null, sla: 5, desvio: null, atrasado: false });
    // sub1_sla = 8 → 10.0d está ATRASADO (+2.0)
    expect(m2.etapas["servico_cat:oficina"]).toEqual({ dias: 10, sla: 8, desvio: 2, atrasado: true });
    expect(m2.totalDias).toBe(27.5);
    expect(m2.qtdAtrasos).toBe(3);

    const m3 = linhas.find((l) => l.modeloId === "m3")!;
    // sub1_sla = null → fallback no idealDias 10 da etapa
    expect(m3.etapas["servico_cat:oficina"]).toEqual({ dias: 9, sla: 10, desvio: -1, atrasado: false });
    expect(m3.etapas["cq"]).toEqual({ dias: null, sla: 3, desvio: null, atrasado: false });
    expect(m3.temAtraso).toBe(false);
    expect(m3.qtdAtrasos).toBe(0);
  });

  it("filtra por busca (REF/nome/coleção, sem acento/caixa) e toggle 'Só com atraso'", () => {
    const cols = resolverColunasEtapasSla(ETAPAS_CFG, ITENS_INTERNO, {
      slaServico: "servico_cat:oficina",
      kanbanOrder: KANBAN_ORDER,
      origem: "interno",
    });
    const linhas = calcularLinhasSla(ITENS_INTERNO, cols);

    expect(filtrarLinhasSla(linhas, { soComAtraso: true }).map((l) => l.ref)).toEqual(["REF-202", "REF-101"]);
    expect(filtrarLinhasSla(linhas, { busca: "trico" }).map((l) => l.ref)).toEqual(["REF-303"]);
    expect(filtrarLinhasSla(linhas, { busca: "ref-101" }).map((l) => l.ref)).toEqual(["REF-101"]);
    expect(filtrarLinhasSla(linhas, { busca: "inverno", soComAtraso: true })).toEqual([]);
    expect(filtrarLinhasSla(linhas, { busca: "verao", soComAtraso: true }).map((l) => l.ref)).toEqual([
      "REF-202",
      "REF-101",
    ]);
  });

  it("calcula resumo por etapa (média real, SLA ideal, desvio médio, % no prazo) e ordena gargalos", () => {
    const cols = resolverColunasEtapasSla(ETAPAS_CFG, ITENS_INTERNO, {
      slaServico: "servico_cat:oficina",
      kanbanOrder: KANBAN_ORDER,
      origem: "interno",
    });
    const linhas = calcularLinhasSla(ITENS_INTERNO, cols);
    const resumo = calcularResumoEtapasSla(cols, linhas);

    // Modelagem: dias [6.5, 8.5, 3.0] → média 6.0, SLA 4, desvio +2.0, 1/3 = 33% no prazo → GARGALO PRINCIPAL
    expect(resumo[0]).toMatchObject({
      etapa: "kanban:modelagem",
      produtos: 3,
      mediaReal: 6,
      slaIdeal: 4,
      desvioMedio: 2,
      pctNoPrazo: 33,
      gargalo: true,
      gargaloPrincipal: true,
    });

    // CQ: dias [2.0, 4.0] → média 3.0, SLA 3, desvio 0.0, 1/2 = 50% no prazo (não tem atraso médio > 0)
    const cq = resumo.find((r) => r.etapa === "cq")!;
    expect(cq).toMatchObject({
      produtos: 2,
      mediaReal: 3,
      slaIdeal: 3,
      desvioMedio: 0,
      pctNoPrazo: 50,
      gargalo: false,
      gargaloPrincipal: false,
    });

    // Oficina (usaSlaSub1): dias [11, 10, 9] média 10.0; SLAs [12, 8, 10] média 10.0; desvios [-1, +2, -1] média 0.0; 2/3 = 67%
    const ofi = resumo.find((r) => r.etapa === "servico_cat:oficina")!;
    expect(ofi).toMatchObject({
      produtos: 3,
      mediaReal: 10,
      slaIdeal: 10,
      desvioMedio: 0,
      pctNoPrazo: 67,
      gargalo: false,
    });
    // Desempate quando desvioMedio é igual (0.0): menor % no prazo (CQ 50%) vem antes de Oficina (67%)
    expect(resumo.indexOf(cq)).toBeLessThan(resumo.indexOf(ofi));

    // Planejamento: dias [4.2, 5.0, 3.0] → média 4.1, SLA 7, desvio -2.9, 100% no prazo
    const plan = resumo.find((r) => r.etapa === "planejamento")!;
    expect(plan).toMatchObject({
      produtos: 3,
      mediaReal: 4.1,
      slaIdeal: 7,
      desvioMedio: -2.9,
      pctNoPrazo: 100,
      gargalo: false,
    });
  });

  it("destaca etapa abaixo da meta quando nenhuma etapa tem desvio médio positivo, e marca tudo Não quando 100% no prazo", () => {
    const cols = resolverColunasEtapasSla(
      [{ etapa: "cq", label: "CQ", tipo: "macro", idealDias: 4 }],
      [
        { modelo_id: "a", duracoes: { cq: 1 } },
        { modelo_id: "b", duracoes: { cq: 5 } }, // atrasado, mas média = 3 <= 4
      ],
    );
    const linhas = calcularLinhasSla(
      [
        { modelo_id: "a", duracoes: { cq: 1 } },
        { modelo_id: "b", duracoes: { cq: 5 } },
      ],
      cols,
    );
    const resAbaixo = calcularResumoEtapasSla(cols, linhas);
    expect(resAbaixo[0]).toMatchObject({ desvioMedio: -1, pctNoPrazo: 50, gargalo: true, gargaloPrincipal: true });

    const linhasOk = calcularLinhasSla(
      [
        { modelo_id: "a", duracoes: { cq: 2 } },
        { modelo_id: "b", duracoes: { cq: 4 } },
      ],
      cols,
    );
    const resOk = calcularResumoEtapasSla(cols, linhasOk);
    expect(resOk[0]).toMatchObject({ desvioMedio: -1, pctNoPrazo: 100, gargalo: false, gargaloPrincipal: false });
  });

  it("trata produto comprado com etapa 'compra' sem SLA (sem gargalo falso e ordenação no fim)", () => {
    const itensComprado: ItemLeadtimeRaw[] = [
      {
        modelo_id: "c1",
        ref: "PA-01",
        nome: "Bolsa Couro",
        origem: "revenda",
        colecao: "Verão 27",
        duracoes: { compra: 14.5, cq: 5.0 },
      },
    ];
    const cols = resolverColunasEtapasSla(ETAPAS_CFG, itensComprado, { origem: "revenda" });
    expect(cols.map((c) => c.etapa)).toEqual(["compra", "cq"]);
    expect(cols[0].idealDias).toBeNull();

    const linhas = calcularLinhasSla(itensComprado, cols);
    expect(linhas[0].origemLabel).toBe("Acabado");
    expect(linhas[0].etapas["compra"]).toEqual({ dias: 14.5, sla: null, desvio: null, atrasado: false });
    expect(linhas[0].totalDias).toBe(19.5);

    const resumo = calcularResumoEtapasSla(cols, linhas);
    // CQ (+2.0) vem primeiro como gargalo; compra (sem SLA) vai para o fim com gargalo = false
    expect(resumo[0]).toMatchObject({ etapa: "cq", gargalo: true, gargaloPrincipal: true });
    expect(resumo[1]).toMatchObject({ etapa: "compra", slaIdeal: null, desvioMedio: null, pctNoPrazo: null, gargalo: false });
  });

  it("monta as 2 abas do Excel corretamente (SLA por produto com rodapé + Resumo por etapa) e gera nome padrão E6", () => {
    const cols = resolverColunasEtapasSla(ETAPAS_CFG, ITENS_INTERNO, {
      slaServico: "servico_cat:oficina",
      kanbanOrder: KANBAN_ORDER,
      origem: "interno",
    });
    const linhas = calcularLinhasSla(ITENS_INTERNO, cols);
    const resumo = calcularResumoEtapasSla(cols, linhas);
    const totais = calcularTotaisRodapeSla(linhas);
    const { abaProdutos, abaResumo } = montarAbasLeadtimeSla(cols, linhas, resumo);

    expect(abaProdutos.nome).toBe("SLA por produto");
    expect(abaProdutos.linhas[0]).toEqual([
      "REF",
      "Produto",
      "Coleção",
      "Subcoleção",
      "Origem",
      "Planejamento (dias)",
      "Modelagem (dias)",
      "Corte de Piloto I (dias)",
      "Oficina (dias)",
      "CQ (dias)",
      "Total (dias)",
    ]);
    // NUNCA existe coluna "Gargalo" na aba por produto
    expect(abaProdutos.linhas[0].join("|")).not.toMatch(/gargalo/i);

    // 1 cabeçalho + 3 produtos + 3 rodapés = 7 linhas
    expect(abaProdutos.linhas).toHaveLength(7);
    // Primeira linha de produto = REF-202 (sem passagem em piloto → "")
    expect(abaProdutos.linhas[1]).toEqual([
      "REF-202",
      "Calça Alfaiataria",
      "Verão 27",
      "Resort",
      "Interno",
      5,
      8.5,
      "",
      10,
      4,
      27.5,
    ]);
    // Rodapé: Média (dias), SLA ideal (dias), Desvio médio (dias)
    expect(abaProdutos.linhas[4]).toEqual(["Média (dias)", "", "", "", "", 4.1, 6, 2.5, 10, 3, totais.mediaTotalDias]);
    expect(abaProdutos.linhas[5]).toEqual(["SLA ideal (dias)", "", "", "", "", 7, 4, 5, 10, 3, totais.mediaSlaTotal]);
    expect(abaProdutos.linhas[6]).toEqual([
      "Desvio médio (dias)",
      "",
      "",
      "",
      "",
      -2.9,
      2,
      -2.5,
      0,
      0,
      totais.desvioTotalMedio,
    ]);

    expect(abaResumo.nome).toBe("Resumo por etapa");
    expect(abaResumo.linhas[0]).toEqual([
      "Etapa",
      "Produtos",
      "Média real (dias)",
      "SLA ideal (dias)",
      "Desvio médio (dias)",
      "% no prazo",
      "Gargalo",
    ]);
    expect(abaResumo.linhas[1]).toEqual(["Modelagem", 3, 6, 4, 2, 33, "Sim"]);
    const linhaPlan = abaResumo.linhas.find((r) => r[0] === "Planejamento")!;
    expect(linhaPlan).toEqual(["Planejamento", 3, 4.1, 7, -2.9, 100, "Não"]);

    // Nome padrão E6 no fuso da loja
    const agora = new Date("2026-12-21T13:45:00Z"); // 10:45 em America/Sao_Paulo
    expect(nomeArquivoLeadtimeSla(agora, "America/Sao_Paulo")).toBe("leadtime-sla-20261221-1045.xlsx");
    expect(fmtDiasSla(4.2)).toBe("4,2 d");
    expect(fmtDiasSla(null)).toBe("—");
    expect(fmtDesvioSla(1.5)).toBe("+1,5 d");
    expect(fmtDesvioSla(-0.8)).toBe("−0,8 d");
    expect(fmtDesvioSla(0)).toBe("0,0 d");
  });
});

describe("LeadtimeSlaTabela · renderização DOM (happy-dom)", () => {
  let roots: Array<{ root: Root; el: HTMLElement }> = [];

  function montar(el: ReactElement) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(el);
    });
    roots.push({ root, el: container });
    return container;
  }

  beforeEach(() => {
    writeFileMock.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  afterEach(() => {
    for (const r of roots) {
      act(() => {
        r.root.unmount();
      });
      r.el.remove();
    }
    roots = [];
    document.body.innerHTML = "";
  });

  it("renderiza dias corridos, destaque de atraso, linha de média, resumo de gargalos, sem coluna Gargalo por produto e exporta Excel E6", async () => {
    const container = montar(
      createElement(LeadtimeSlaTabela, {
        itens: ITENS_INTERNO,
        etapas: ETAPAS_CFG,
        slaServico: "servico_cat:oficina",
        kanbanOrder: KANBAN_ORDER,
        origem: "interno",
      }),
    );

    const tabelaProdutos = container.querySelector('[data-testid="leadtime-sla-produtos-tabela"]') as HTMLTableElement;
    const tabelaResumo = container.querySelector('[data-testid="leadtime-sla-resumo-tabela"]') as HTMLTableElement;
    expect(tabelaProdutos).toBeTruthy();
    expect(tabelaResumo).toBeTruthy();

    // Cabeçalho da tabela por produto NÃO contém coluna "Gargalo"
    const cabProdTxt = Array.from(tabelaProdutos.querySelectorAll("thead th"))
      .map((th) => th.textContent ?? "")
      .join(" | ");
    expect(cabProdTxt).toContain("REF");
    expect(cabProdTxt).toContain("Produto");
    expect(cabProdTxt).toContain("Coleção");
    expect(cabProdTxt).toContain("Total (dias)");
    expect(cabProdTxt).not.toMatch(/gargalo/i);

    // Corpo da tabela por produto mostra dias corridos e NÃO exibe rótulo "Gargalo"
    const corpoProdTxt = tabelaProdutos.querySelector("tbody")?.textContent ?? "";
    expect(corpoProdTxt).toContain("4,2 d");
    expect(corpoProdTxt).toContain("6,5 d");
    expect(corpoProdTxt).toContain("26,7 d");
    expect(corpoProdTxt).not.toMatch(/gargalo/i);

    // Células em atraso ganham destaque visual + indicador ▲ + tooltip com SLA e desvio
    const atrasos = tabelaProdutos.querySelectorAll('tbody [data-atraso="true"]');
    expect(atrasos.length).toBe(4); // m1(modelagem) + m2(modelagem, oficina, cq)
    const tipPrimeiroAtraso = atrasos[0].getAttribute("title") ?? "";
    expect(tipPrimeiroAtraso).toContain("SLA");
    expect(tipPrimeiroAtraso).toContain("desvio +");
    expect(atrasos[0].textContent).toContain("▲");

    // Rodapé traz a linha de Média (dias)
    const rodapeMedia = container.querySelector('[data-testid="leadtime-sla-rodape-media"]')!;
    expect(rodapeMedia.textContent).toContain("Média (dias)");
    expect(rodapeMedia.textContent).toContain("6,0 d");

    // Resumo por etapa destaca "Gargalo principal" em Modelagem
    const resumoLinhas = Array.from(tabelaResumo.querySelectorAll("tbody tr"));
    expect(resumoLinhas[0].textContent).toContain("Modelagem");
    expect(resumoLinhas[0].textContent).toContain("Gargalo principal");
    expect(resumoLinhas[0].textContent).toContain("+2,0 d");
    expect(resumoLinhas[0].textContent).toContain("33%");

    // Toggle "Só com atraso" reduz de 3 para 2 produtos
    const btnAtraso = Array.from(container.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("Só com atraso"),
    )!;
    expect(tabelaProdutos.querySelectorAll("tbody tr")).toHaveLength(3);
    act(() => {
      btnAtraso.click();
    });
    expect(tabelaProdutos.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(tabelaProdutos.querySelector("tbody")?.textContent).not.toContain("Blusa Tricô");

    // Busca rápida filtra por REF
    const inputBusca = container.querySelector('input[aria-label="Buscar por REF ou produto"]') as HTMLInputElement;
    const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setVal.call(inputBusca, "REF-101");
      inputBusca.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(tabelaProdutos.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(tabelaProdutos.querySelector("tbody")?.textContent).toContain("Vestido Linho Verão");

    // Botão Exportar Excel dispara XLSX.writeFile com padrão leadtime-sla-AAAAMMDD-HHMM.xlsx e 2 abas
    const btnExport = Array.from(container.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("Exportar Excel"),
    ) as HTMLButtonElement;
    expect(btnExport).toBeTruthy();
    expect(btnExport.disabled).toBe(false);

    await act(async () => {
      btnExport.click();
    });
    await vi.waitFor(() => {
      expect(writeFileMock).toHaveBeenCalledTimes(1);
    }, { timeout: 2000 });
    const [wb, nomeArq] = writeFileMock.mock.calls[0] as [{ SheetNames: string[] }, string];
    expect(wb.SheetNames).toEqual(["SLA por produto", "Resumo por etapa"]);
    expect(nomeArq).toMatch(/^leadtime-sla-\d{8}-\d{4}\.xlsx$/);
    await vi.waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledTimes(1);
    }, { timeout: 2000 });
  });
});
