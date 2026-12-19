// @vitest-environment happy-dom
// Lacrado × Exportar dados — achado I4 da revisão da 8A. (1) A célula `gplan__*` trava por `_lacrado` que o servidor manda no meta da linha, COM OU SEM a coluna "Lacrado". (2) Quando o banco recusa a grade por lacre
// (o produto foi fechado depois que a prévia abriu), o Salvar mostra o produto e o motivo em português (não só "N com erro"), e a célula volta ao valor salvo — para a mesma recusa não se repetir a cada Salvar.
// Recusa de outro motivo continua como antes (a célula fica marcada), só que agora o motivo aparece.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { salvarGrades } from "@/lib/exportar/salvar-grades";
import { idsRecusadosPorLacre, lembrarRotulo, restamMarcados, rotuloDoProduto, textoRecusas, tirarGradeRecusadaPorLacre, type RotulosProdutos } from "@/lib/exportar/recusas";
import { TEXTO_PAYLOAD_INVALIDO } from "@/lib/erro-mensagem";
import type { ResultadoExport } from "@/lib/exportar/salvar-produtos";
import { textoGradeLacrada } from "@/lib/lacrado";
import { PreviaTabela } from "@/components/exportar/PreviaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => rpc.mockReset());

const TEXTO = textoGradeLacrada({ porNome: null });
const res = (itens: Record<string, { status: string; motivo?: string; lacrado?: boolean }>): ResultadoExport => {
  const porLinha = new Map(Object.entries(itens));
  let salvos = 0, conflito = 0, erro = 0;
  for (const r of porLinha.values()) { if (r.status === "salvo") salvos++; else if (r.status === "conflito") conflito++; else erro++; }
  return { salvos, conflito, erro, porLinha };
};
const vazio = res({});

describe("salvarGrades marca o item recusado por lacre", () => {
  it("`lacrado_grade_travada` → motivo em PT + lacrado:true; outro motivo não ganha a marca", async () => {
    rpc.mockResolvedValue({ data: [
      { modelo_id: "m1", status: "erro", motivo: "lacrado_grade_travada" },
      { modelo_id: "m2", status: "erro", motivo: "rev_desatualizada" },
      { modelo_id: "m3", status: "salvo", rev_novo: 4 },
    ], error: null });
    const itens = ["m1", "m2", "m3"].map((id) => ({ modelo_id: id, rev: 1, grades: [] }));
    const r = await salvarGrades(itens);
    expect(r.porLinha.get("m1")).toMatchObject({ status: "erro", motivo: TEXTO, lacrado: true });
    expect(r.porLinha.get("m2")?.lacrado).toBeUndefined();
    expect(r.porLinha.get("m3")?.lacrado).toBeUndefined();
  });
});

describe("idsRecusadosPorLacre / restamMarcados", () => {
  const rg = res({ m1: { status: "erro", motivo: TEXTO, lacrado: true }, m2: { status: "erro", motivo: "x" }, m3: { status: "salvo" } });
  it("só o erro MARCADO como lacre", () => {
    expect([...idsRecusadosPorLacre(rg)]).toEqual(["m1"]);
  });
  it("só recusa por lacre: nada fica marcado (a célula voltou); erro de outro motivo ou conflito: fica", () => {
    expect(restamMarcados(vazio, res({ m1: { status: "erro", motivo: TEXTO, lacrado: true } }), vazio)).toBe(false);
    expect(restamMarcados(vazio, rg, vazio)).toBe(true);
    expect(restamMarcados(res({ m1: { status: "conflito" } }), res({ m1: { status: "erro", motivo: TEXTO, lacrado: true } }), vazio)).toBe(true);
    expect(restamMarcados(vazio, vazio, vazio)).toBe(false);
  });
});

describe("tirarGradeRecusadaPorLacre: a célula de grade volta ao valor salvo", () => {
  const rgLacre = res({ m1: { status: "erro", motivo: TEXTO, lacrado: true } });
  it("tira só as células gplan__ mandadas e não reeditadas; o resto do produto e os outros produtos ficam", () => {
    const enviados = new Map<string, Record<string, unknown>>([["m1", { "gplan__1__40|M": "9", "gplan__1__42|G": "5", nome: "Camisa" }], ["m2", { "gplan__1__40|M": "1" }]]);
    const sujas = new Map<string, Record<string, unknown>>([["m1", { "gplan__1__40|M": "9", "gplan__1__42|G": "7", nome: "Camisa" }], ["m2", { "gplan__1__40|M": "1" }]]); // 42|G reeditada durante o envio
    const r = tirarGradeRecusadaPorLacre(sujas, enviados, rgLacre);
    expect(r.sujas.get("m1")).toEqual({ "gplan__1__42|G": "7", nome: "Camisa" });
    expect(r.sujas.get("m2")).toEqual({ "gplan__1__40|M": "1" });
    expect(r.produtosLimpos).toEqual([]);
  });
  it("produto que fica sem nenhuma célula sai do Map (e é dito, para soltar a base de rev)", () => {
    const m = new Map<string, Record<string, unknown>>([["m1", { "gplan__1__40|M": "9" }]]);
    const r = tirarGradeRecusadaPorLacre(m, m, rgLacre);
    expect(r.sujas.has("m1")).toBe(false);
    expect(r.produtosLimpos).toEqual(["m1"]);
  });
  it("recusa de OUTRO motivo não tira nada (a célula continua marcada, como hoje)", () => {
    const m = new Map<string, Record<string, unknown>>([["m1", { "gplan__1__40|M": "9" }]]);
    const r = tirarGradeRecusadaPorLacre(m, m, res({ m1: { status: "erro", motivo: "x" } }));
    expect(r.sujas.get("m1")).toEqual({ "gplan__1__40|M": "9" });
  });
  it("não muta o Map de entrada", () => {
    const m = new Map<string, Record<string, unknown>>([["m1", { "gplan__1__40|M": "9", nome: "A" }]]);
    tirarGradeRecusadaPorLacre(m, m, rgLacre);
    expect(m.get("m1")).toEqual({ "gplan__1__40|M": "9", nome: "A" });
  });
});

describe("textoRecusas: o produto e o motivo, em português", () => {
  const nomes: Record<string, string> = { m1: "Camisa Linho", m2: "Saia Midi", m3: "Calça", m4: "Bermuda" };
  const nomeDe = (id: string) => nomes[id];
  it("lacre: nome + frase do lacre + a grade voltou ao valor salvo", () => {
    const t = textoRecusas([res({ m1: { status: "erro", motivo: TEXTO, lacrado: true } })], nomeDe);
    expect(t).toBe(`Camisa Linho: ${TEXTO} A grade que você digitou voltou ao valor salvo.`);
  });
  it("outro motivo: nome + motivo (sem a frase de voltar); sem_resposta vira texto legível", () => {
    const t = textoRecusas([res({ m2: { status: "erro", motivo: "Quantidade inválida" }, m3: { status: "erro", motivo: "sem_resposta" } })], nomeDe);
    expect(t).toBe("Saia Midi: Quantidade inválida. Calça: o servidor não respondeu.");
  });
  it("sem nome conhecido diz \"Um dos produtos\"; salvo e conflito não entram; sem recusa nenhuma = null", () => {
    expect(textoRecusas([res({ mx: { status: "erro", motivo: "Falhou" } })], () => null)).toBe("Um dos produtos: Falhou.");
    expect(textoRecusas([res({ mx: { status: "erro", motivo: "Falhou" } })], () => "   ")).toBe("Um dos produtos: Falhou.");
    expect(textoRecusas([res({ m1: { status: "salvo" }, m2: { status: "conflito" } })], nomeDe)).toBeNull();
    expect(textoRecusas([vazio], nomeDe)).toBeNull();
  });
  it("mais de 3: mostra 3 e diz quantas faltam; o mesmo produto/motivo em dois canais conta 1 vez", () => {
    const cinco = res({ m1: { status: "erro", motivo: "A" }, m2: { status: "erro", motivo: "B" }, m3: { status: "erro", motivo: "C" }, m4: { status: "erro", motivo: "D" } });
    expect(textoRecusas([cinco], nomeDe)).toBe("Camisa Linho: A. Saia Midi: B. Calça: C. E mais 1 recusa.");
    expect(textoRecusas([res({ m1: { status: "erro", motivo: "A" } }), res({ m1: { status: "erro", motivo: "A" } })], nomeDe)).toBe("Camisa Linho: A.");
  });
});

// ── motivos do banco em português simples (Menor 3 da re-revisão da 8A) ────────────────────────────────────────────────────────
describe("textoRecusas: o código do banco nunca aparece cru", () => {
  const nomeDe = (id: string) => ({ m1: "Camisa Linho" } as Record<string, string>)[id];
  const um = (motivo: string) => textoRecusas([res({ m1: { status: "erro", motivo } })], nomeDe)!;
  it("os 3 códigos fixos da grade viram frase curta", () => {
    expect(um("nao_encontrado_nesta_loja")).toBe("Camisa Linho: Este produto não foi encontrado nesta loja.");
    expect(um("grade_so_revenda")).toBe("Camisa Linho: A grade planejada só pode ser alterada aqui em produto de revenda.");
    expect(um("variante_inexistente")).toBe("Camisa Linho: Uma das cores da grade não existe mais neste produto.");
  });
  it("código desconhecido (com ou sem detalhe depois dos dois pontos) vira uma frase geral, sem o código", () => {
    for (const cru of ["codigo_que_ninguem_traduziu", "outro_codigo: detalhe 123", "integracao_travado: nome"]) {
      const t = um(cru);
      expect(t, cru).toBe("Camisa Linho: O sistema não aceitou a alteração deste produto.");
      expect(t).not.toContain("_");
    }
  });
  it("código que o front já sabe traduzir usa o texto dele, não a frase geral", () => {
    expect(um("payload_invalido: x")).toBe(`Camisa Linho: ${TEXTO_PAYLOAD_INVALIDO}.`);
  });
  it("texto já em português passa como está (inclusive minúsculo com espaço)", () => {
    expect(um("Quantidade inválida")).toBe("Camisa Linho: Quantidade inválida.");
    expect(um("sem_resposta")).toBe("Camisa Linho: o servidor não respondeu.");
  });
  it("o mesmo produto com dois códigos cru diferentes não repete a frase geral", () => {
    const t = textoRecusas([res({ m1: { status: "erro", motivo: "cod_a" } }), res({ m1: { status: "erro", motivo: "cod_b" } })], nomeDe)!;
    expect(t).toBe("Camisa Linho: O sistema não aceitou a alteração deste produto.");
  });
});

describe("rótulo do produto na prévia: Nome, senão REF/SKU, senão nada", () => {
  const novo = (): RotulosProdutos => new Map();
  it("usa o Nome; sem Nome (ou vazio), usa `ref_sku`; sem nenhum, null", () => {
    const m = novo();
    lembrarRotulo(m, "a", { nome: " Camisa Linho ", ref_sku: "CL123" });
    lembrarRotulo(m, "b", { nome: "", ref_sku: " SK99 " });
    lembrarRotulo(m, "c", { nome: null });
    lembrarRotulo(m, "d", {});
    expect(rotuloDoProduto(m, "a")).toBe("Camisa Linho");
    expect(rotuloDoProduto(m, "b")).toBe("SK99");
    expect(rotuloDoProduto(m, "c")).toBeNull();
    expect(rotuloDoProduto(m, "d")).toBeNull();
    expect(rotuloDoProduto(m, "nunca-visto")).toBeNull();
  });
  it("o Nome de outra linha/página vence a REF vista antes; o 1º de cada vale", () => {
    const m = novo();
    lembrarRotulo(m, "a", { ref_sku: "CL123" });
    expect(rotuloDoProduto(m, "a")).toBe("CL123");
    lembrarRotulo(m, "a", { nome: "Camisa Linho" });
    lembrarRotulo(m, "a", { nome: "Outro Nome", ref_sku: "OUTRA" });
    expect(rotuloDoProduto(m, "a")).toBe("Camisa Linho");
  });
});

// ── a célula trava por `_lacrado`, sem a coluna "Lacrado" ─────────────────────────────────────────────────────────────────────
let root: Root | null = null; let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
function montar(linhas: Record<string, unknown>[], colunas: string[]) {
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  act(() => {
    root!.render(createElement(PreviaTabela, {
      colunas, linhas, rotulos: new Map([["cor_base", "Cor base"]]), editavel: true, onEditarCelula: vi.fn(),
      setOrdem: () => {}, largura: [], setLargura: () => {}, congeladas: [], setCongeladas: () => {},
    } as any));
  });
  return host;
}
const linha = (extra: Record<string, unknown>) => ({ cor_base: "Preto", "gplan__40|M": 5, _modelo_id: "m1", _rev: 7, _origem: "revenda", _integracao_estado: "nao_integravel", _variante_ordem: 2, ...extra });

describe("PreviaTabela: `_lacrado` do meta trava a planejada sem a coluna Lacrado", () => {
  it("sem a coluna 'lacrado' e `_lacrado: true`: sem input, com o motivo e o valor", () => {
    const h = montar([linha({ _lacrado: true })], ["cor_base", "gplan__40|M"]);
    expect(h.querySelector('input[aria-label="M (plan) (editar)"]')).toBeNull();
    const td = Array.from(h.querySelectorAll("td")).find((t) => t.title === TEXTO);
    expect(td, "a célula da planejada tem de trazer o motivo do lacre").toBeDefined();
    expect(td!.textContent).toBe("5");
  });
  it("`_lacrado: false` ou ausente: a planejada segue editável", () => {
    expect(montar([linha({ _lacrado: false })], ["cor_base", "gplan__40|M"]).querySelector('input[aria-label="M (plan) (editar)"]')).not.toBeNull();
  });
});

// ── fiação no ExportarDados ────────────────────────────────────────────────────────────────────────────────────────────────────
describe("ExportarDados: o Salvar usa os helpers de recusa", () => {
  const fonte = readFileSync("src/components/exportar/ExportarDados.tsx", "utf8");
  it("o aviso mostra as recusas (produto + motivo) e só diz 'continuam marcados' quando ficou marcada alguma célula", () => {
    expect(fonte).toMatch(/textoRecusas\(\[rp, rg, rs\], \(id\) => rotuloDoProduto\(rotulosVistosRef\.current, id\)\)/);
    expect(fonte).toMatch(/restamMarcados\(rp, rg, rs\)/);
  });
  it("a célula de grade recusada por lacre sai de `sujas` (e a base de rev do produto limpo é solta)", () => {
    expect(fonte).toMatch(/tirarGradeRecusadaPorLacre\(/);
    expect(fonte).toMatch(/produtosLimpos/);
  });
  it("o nome do produto vem das linhas da prévia pelo helper (Nome, senão `ref_sku`), não por chaves soltas", () => {
    expect(fonte).toMatch(/rotulosVistosRef/);
    expect(fonte).toMatch(/lembrarRotulo\(rotulosVistosRef\.current, String\(l\._modelo_id\), l\)/);
    expect(fonte).not.toMatch(/l\.nome \?\? l\.ref \?\? l\.sku/);
  });
});
