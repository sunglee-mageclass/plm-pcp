// Mural — Task 16E: a etapa do kanban e do PL em CADA peça ("Dev: <coluna>" e "PL: <etapa>", logo abaixo da REF). Parte PURA (`src/lib/mural/etapas.ts`):
// o nome da coluna é o que a LOJA dá (`tenant_config.status_kanban`, `normalizeKanbanStatuses`); peça comprada (PA/PI) olha o quadro de revenda/importado
// (`revenda_kanban_colunas`, `fluxoDoModelo`); status sem coluna conhecida mostra a chave crua; sem status, "Dev: —". O PL só vale com o módulo `etapas_pl` LIGADO e a peça com etapa
// (a coluna é a EFETIVA do board PL, `colunaEfetivaPl`: etapa órfã cai na 1ª coluna, como no quadro; produto lançado = "Finalizado").
import { describe, it, expect } from "vitest";
import { colunaEfetivaPl } from "@/lib/etapas-pl-config";
import { colunaEfetivaPl as colunaEfetivaPlDoQuadro } from "@/components/producao/etapas/EtapasPlKanban";
import { etapasDoQuadro, linhaDev, linhaPl, type EtapasDoQuadro } from "@/lib/mural/etapas";
import type { MuralCard } from "@/lib/mural/tipos";

const carta = (over: Partial<Pick<MuralCard, "origem" | "lancado" | "statusDesenvolvimento" | "statusEtapaPl">> = {}) => ({
  origem: "interno" as MuralCard["origem"], lancado: false, statusDesenvolvimento: null as string | null, statusEtapaPl: null as string | null, ...over,
});

// a loja da prova: o kanban do Desenvolvimento com NOMES dela (labels), o quadro de revenda só com 3 colunas e o PL com 3 etapas
const LOJA = {
  status_kanban: ["Em Modelagem", "Corte de Piloto I", "Prova Final", "Aprovado"],
  revenda_kanban_colunas: ["em_modelagem", "aprovado"],
  etapas_pl_kanban: ["Corte", "Costura", "Acabamento"],
};

describe("etapasDoQuadro + linhaDev (o kanban do Desenvolvimento)", () => {
  const e = etapasDoQuadro(LOJA, true);

  it("o NOME da coluna é o que a loja usa (status_kanban), não a chave", () => {
    expect(linhaDev(carta({ statusDesenvolvimento: "corte_piloto_1" }), e)).toBe("Dev: Corte de Piloto I");
    expect(linhaDev(carta({ statusDesenvolvimento: "em_modelagem" }), e)).toBe("Dev: Em Modelagem");
    expect(linhaDev(carta({ statusDesenvolvimento: "prova_final" }), e)).toBe("Dev: Prova Final");   // label da loja sem chave padrão: a chave vem do slug
  });

  it("sem status: 'Dev: —'", () => {
    expect(linhaDev(carta({ statusDesenvolvimento: null }), e)).toBe("Dev: —");
    expect(linhaDev(carta({ statusDesenvolvimento: "   " }), e)).toBe("Dev: —");
  });

  it("status sem coluna conhecida: mostra a chave crua (nunca esconde nem inventa)", () => {
    expect(linhaDev(carta({ statusDesenvolvimento: "coluna_que_sumiu" }), e)).toBe("Dev: coluna_que_sumiu");
  });

  it("a chave casa sem diferenciar maiúsculas e espaços (status antigo gravado com outra caixa)", () => {
    expect(linhaDev(carta({ statusDesenvolvimento: " Aprovado " }), e)).toBe("Dev: Aprovado");
    expect(linhaDev(carta({ statusDesenvolvimento: "EM_MODELAGEM" }), e)).toBe("Dev: Em Modelagem");
  });

  it("peça COMPRADA (revenda ou importado) usa as colunas do quadro de revenda/importado (revenda_kanban_colunas); peça interna, o quadro todo", () => {
    for (const origem of ["revenda", "importado"] as const) {
      expect(linhaDev(carta({ origem, statusDesenvolvimento: "aprovado" }), e), origem).toBe("Dev: Aprovado");
      expect(linhaDev(carta({ origem, statusDesenvolvimento: "em_modelagem" }), e), origem).toBe("Dev: Em Modelagem");
    }
    // a coluna que o quadro de revenda não tem: a chave está no quadro da loja, então o nome dela aparece (a chave crua é só para o que nenhum quadro conhece)
    expect(linhaDev(carta({ origem: "revenda", statusDesenvolvimento: "corte_piloto_1" }), e)).toBe("Dev: Corte de Piloto I");
    expect(linhaDev(carta({ origem: "importado", statusDesenvolvimento: "coluna_que_sumiu" }), e)).toBe("Dev: coluna_que_sumiu");
  });

  it("o nome da coluna do quadro de revenda vem do quadro da loja, na ORDEM do quadro (não na ordem de revenda_kanban_colunas)", () => {
    const so = etapasDoQuadro({ status_kanban: ["Um", "Dois"], revenda_kanban_colunas: ["dois"] }, false);
    expect([...so.devComprado.values()]).toEqual(["Dois"]);
    expect([...so.dev.values()]).toEqual(["Um", "Dois"]);
  });

  it("revenda_kanban_colunas vazio = o quadro todo (como o fluxoDoModelo)", () => {
    const todas = etapasDoQuadro({ status_kanban: ["Um", "Dois"], revenda_kanban_colunas: [] }, false);
    expect([...todas.devComprado.values()]).toEqual(["Um", "Dois"]);
  });

  it("loja SEM configuração (linha ausente ou vazia) cai no quadro padrão do Desenvolvimento, como a tela do Desenvolvimento", () => {
    for (const linha of [null, undefined, {}]) {
      const padrao = etapasDoQuadro(linha, false);
      expect(linhaDev(carta({ statusDesenvolvimento: "em_modelagem" }), padrao)).toBe("Dev: Em Modelagem");
      expect(linhaDev(carta({ statusDesenvolvimento: "corte_piloto_2" }), padrao)).toBe("Dev: Corte de Piloto II");
    }
  });
});

describe("linhaPl (as Etapas PL)", () => {
  it("módulo LIGADO + etapa: 'PL: <nome da etapa da loja>'", () => {
    const e = etapasDoQuadro(LOJA, true);
    expect(linhaPl(carta({ statusEtapaPl: "costura" }), e)).toBe("PL: Costura");
    expect(linhaPl(carta({ statusEtapaPl: "corte" }), e)).toBe("PL: Corte");
  });

  it("módulo DESLIGADO: nenhuma linha (mesmo com etapa gravada)", () => {
    const e = etapasDoQuadro(LOJA, false);
    expect(linhaPl(carta({ statusEtapaPl: "costura" }), e)).toBeNull();
  });

  it("módulo ligado e a peça SEM etapa (fora do PL): nenhuma linha", () => {
    const e = etapasDoQuadro(LOJA, true);
    expect(linhaPl(carta({ statusEtapaPl: null }), e)).toBeNull();
    expect(linhaPl(carta({ statusEtapaPl: "  " }), e)).toBeNull();
  });

  it("etapa órfã (coluna renomeada ou removida) cai na coluna EFETIVA = a 1ª do board PL, onde o card de fato aparece", () => {
    const e = etapasDoQuadro(LOJA, true);
    expect(linhaPl(carta({ statusEtapaPl: "etapa_que_sumiu" }), e)).toBe("PL: Corte");
  });

  it("board PL vazio (inércia): a chave crua, sem inventar coluna", () => {
    const e = etapasDoQuadro({ ...LOJA, etapas_pl_kanban: [] }, true);
    expect(linhaPl(carta({ statusEtapaPl: "costura" }), e)).toBe("PL: costura");
  });

  it("produto LANÇADO com etapa aparece em 'Finalizado' (a coluna terminal do quadro PL)", () => {
    const e = etapasDoQuadro(LOJA, true);
    expect(linhaPl(carta({ statusEtapaPl: "costura", lancado: true }), e)).toBe("PL: Finalizado");
    expect(linhaPl(carta({ statusEtapaPl: null, lancado: true }), e)).toBeNull();   // sem etapa = fora do PL, lançado ou não
  });

  it("a coluna efetiva é a MESMA função do quadro das Etapas PL (um só lugar; o quadro a reexporta)", () => {
    expect(colunaEfetivaPlDoQuadro).toBe(colunaEfetivaPl);
    expect(colunaEfetivaPl("costura", ["corte", "costura"])).toBe("costura");
    expect(colunaEfetivaPl("sumiu", ["corte", "costura"])).toBe("corte");
    expect(colunaEfetivaPl("x", [])).toBeNull();
  });
});

describe("EtapasDoQuadro", () => {
  it("é um valor só, estável para o contexto (mapas e fluxo prontos; nada a recalcular por peça)", () => {
    const e: EtapasDoQuadro = etapasDoQuadro(LOJA, true);
    expect(e.pl.ligado).toBe(true);
    expect(e.pl.fluxo).toEqual(["corte", "costura", "acabamento"]);
    expect(e.dev.get("corte_piloto_1")).toBe("Corte de Piloto I");
    expect(etapasDoQuadro(LOJA, false).pl.ligado).toBe(false);
  });
});
