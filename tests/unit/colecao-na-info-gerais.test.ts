// @vitest-environment happy-dom
// 11/dez/2026 (dono) — "A seção 2 do sheet de desenvolvimento entrará toda embaixo depois de Subcategoria 2, ficando antes do Título para a
// página; então reordenando toda a ordenação do sheet": a seção "Coleção" SAIU e os 6 campos dela (Coleção · Subcoleção · Linha · Lançamento ·
// Mês de Planejamento · Ano) moram dentro de "Informações Gerais do Produto" (`ColecaoCampos`, por um slot de `InfoGeraisSecao`), valendo no
// Sheet e no Dialog "Novo Modelo". Aqui: RENDER de verdade (react-dom/client + happy-dom) da ordem e do comportamento idêntico ao de antes, a
// numeração sem a seção, o selo da seção 1 e as fontes (orquestrador, Manual, pedido de abertura de seção).
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import { InfoGeraisSecao } from "@/components/planejamento/planejamento-detail/InfoGeraisSecao";
import { ColecaoCampos } from "@/components/planejamento/planejamento-detail/ColecaoCampos";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { ORDEM_SECOES_SHEET, numerarSecoes, type SecaoSheetKey } from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";
import { pedidoInicial, proximoPedido } from "@/components/planejamento/planejamento-detail/secoes-abertas";
import { CRIACAO_CONTEUDO } from "@/lib/manual/conteudo/criacao";
import type { LancamentoOpcao } from "@/lib/lancamentos-opcoes";

const ler = (rel: string) => readFileSync(process.cwd() + "/" + rel, "utf8");

function montar(el: ReturnType<typeof createElement>): { container: HTMLElement; unmount: () => void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(el); });
  return { container, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

const fl = ((k: string) => ({ colecao: "Coleção", linha: "Linha" } as Record<string, string>)[k] ?? k) as any;
const orcVazio = {
  isLoading: false, colecao: () => null, subcolecao: () => null, nivel3: () => null,
  temDivergencia: () => false, subcolecoesDe: () => [], niveis3De: () => [],
} as any;
const LISTA: LancamentoOpcao[] = [{ id: "i1", numero: 1, nome: "Primeiro" }, { id: "i2", numero: 2, nome: "Verão" }];

function colecaoProps(over: Record<string, unknown> = {}) {
  return {
    draft: { ...emptyDraft() } as Draft, setDraftTracked: vi.fn(), fl, otbOn: false, colecoes: [], orc: orcVazio, subcolecoesOpts: [],
    linhas: [{ id: "l1", nome: "Casual" }], meses: [{ id: "m3", nome: "Março" }], anos: [{ id: "a27", nome: "2027" }],
    lancamentos: LISTA, lancPronto: true, lancErro: false, lancRefetch: vi.fn(), compartilhadoBloqueado: false, planBloqueado: false,
    ...over,
  } as any;
}

function infoProps(colecaoCampos?: unknown) {
  return {
    draft: { ...emptyDraft(), nome: "Blusa Teste" } as Draft, setDraftTracked: () => {}, grupoSel: null, setGrupoSel: () => {},
    grupos: [], categorias: [], estilistas: [], sub1Opts: [], sub2Opts: [],
    fl, origemOpcoes: [{ value: "interno" as const, label: "Interno", disabled: false, motivo: null }],
    nomeLoja: "Minha Loja", planBloqueado: false, compartilhadoBloqueado: false, colecaoCampos,
  } as any;
}

const textosLabels = (c: HTMLElement) => Array.from(c.querySelectorAll("label")).map((l) => (l.textContent ?? "").trim());
const SEIS = ["Coleção", "Subcoleção", "Linha", "Lançamento", "Mês de Planejamento", "Ano"];

describe("a Coleção mora DENTRO da seção 1, entre Subcategoria 2 e o Título para a página", () => {
  it("slot: o bloco entra depois do fieldset das Subcategorias e antes do Título (e antes da Descrição/Peso)", () => {
    const view = montar(createElement(InfoGeraisSecao, infoProps(createElement("div", { "data-testid": "slot-colecao" }))));
    const slot = view.container.querySelector('[data-testid="slot-colecao"]')!;
    expect(slot).not.toBeNull();
    const sub2 = Array.from(view.container.querySelectorAll("label")).find((l) => l.textContent === "Subcategoria 2")!;
    const titulo = view.container.querySelector("#titulo-pagina")!;
    const SEGUINTE = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(sub2.compareDocumentPosition(slot) & SEGUINTE).toBeTruthy(); // slot depois de Subcategoria 2
    expect(slot.compareDocumentPosition(titulo) & SEGUINTE).toBeTruthy(); // título depois do slot
    // o slot é filho DIRETO da seção (irmão dos blocos), não vive dentro do fieldset das Subcategorias
    expect(slot.closest("fieldset")).toBeNull();
    view.unmount();
  });

  it("sem o slot a seção 1 não mostra nenhum dos 6 campos (a Coleção não é mais uma seção própria)", () => {
    const view = montar(createElement(InfoGeraisSecao, infoProps(undefined)));
    const labels = textosLabels(view.container);
    for (const l of ["Subcoleção", "Lançamento", "Mês de Planejamento", "Ano"]) expect(labels).not.toContain(l);
    view.unmount();
  });

  it("render real: Subcategoria 2 → os 6 campos NA ORDEM de hoje, colados → Título para a página → Descrição → medidas", () => {
    const view = montar(createElement(InfoGeraisSecao, infoProps(createElement(ColecaoCampos, colecaoProps()))));
    const labels = textosLabels(view.container);
    const iSub2 = labels.indexOf("Subcategoria 2");
    expect(iSub2).toBeGreaterThan(-1);
    expect(labels.slice(iSub2 + 1, iSub2 + 1 + SEIS.length)).toEqual(SEIS);
    const iTit = labels.indexOf("Título para a página");
    expect(iTit).toBe(iSub2 + 1 + SEIS.length); // nada entre o Ano e o Título
    expect(labels.indexOf("Descrição do produto")).toBeGreaterThan(iTit);
    expect(labels.indexOf("Peso (kg)")).toBeGreaterThan(labels.indexOf("Descrição do produto"));
    view.unmount();
  });
});

describe("ColecaoCampos — a mesma grade e o mesmo comportamento da antiga seção", () => {
  it("grade de 4 colunas (1 no celular, 2 no sm): Coleção · Subcoleção · Linha · Lançamento / Mês de Planejamento · Ano, tudo no MESMO grid", () => {
    const view = montar(createElement(ColecaoCampos, colecaoProps()));
    const grid = view.container.querySelector("div.grid")!;
    expect(grid.className).toContain("grid-cols-1 sm:grid-cols-2 lg:grid-cols-4");
    expect(grid.children).toHaveLength(6);
    expect(textosLabels(view.container)).toEqual(SEIS);
    view.unmount();
  });

  it("sem OTB: Coleção e Subcoleção são texto livre e gravam pelos mesmos campos do rascunho", () => {
    const props = colecaoProps();
    const view = montar(createElement(ColecaoCampos, props));
    const inputs = Array.from(view.container.querySelectorAll("input"));
    expect(inputs).toHaveLength(2);
    const digitar = (input: HTMLInputElement, valor: string) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      act(() => { set.call(input, valor); input.dispatchEvent(new Event("input", { bubbles: true })); });
    };
    digitar(inputs[0], "Verão 2027");
    digitar(inputs[1], "Praia");
    const aplicar = (call: number) => (props.setDraftTracked.mock.calls[call][0] as (d: Draft) => Draft)(emptyDraft());
    expect(aplicar(0).colecao).toBe("Verão 2027");
    expect(aplicar(1).subcolecao).toBe("Praia");
    view.unmount();
  });

  it("com OTB: Coleção e Subcoleção viram seleção (nenhum campo de texto); Linha, Lançamento, Mês e Ano seguem selects", () => {
    const view = montar(createElement(ColecaoCampos, colecaoProps({ otbOn: true, colecoes: [{ id: "c1", nome: "Verão", mes_id: "m3", ano_id: "a27" }] })));
    expect(view.container.querySelectorAll("input")).toHaveLength(0);
    expect(view.container.querySelectorAll('button[role="combobox"]')).toHaveLength(6);
    expect(textosLabels(view.container)).toEqual(SEIS);
    view.unmount();
  });

  it("trava: o fieldset do bloco segue `compartilhadoBloqueado`; o `planBloqueado` extra trava SÓ a Coleção em texto livre", () => {
    const so = (over: Record<string, unknown>) => {
      const v = montar(createElement(ColecaoCampos, colecaoProps(over)));
      const [col, sub] = Array.from(v.container.querySelectorAll("input"));
      const r = { colTravada: !!col.closest("fieldset[disabled]"), subTravada: !!sub.closest("fieldset[disabled]") };
      v.unmount();
      return r;
    };
    expect(so({})).toEqual({ colTravada: false, subTravada: false });
    expect(so({ planBloqueado: true })).toEqual({ colTravada: true, subTravada: false });
    expect(so({ compartilhadoBloqueado: true })).toEqual({ colTravada: true, subTravada: true });
  });

  it("M2: sem a lista da loja o Lançamento fica desabilitado ('Carregando…') e a falha mostra 'Tentar de novo'", () => {
    const refetch = vi.fn();
    const gatilho = (c: HTMLElement) => Array.from(c.querySelectorAll("label")).find((l) => l.textContent === "Lançamento")!.parentElement!.querySelector("button")!;
    const carregando = montar(createElement(ColecaoCampos, colecaoProps({ lancPronto: false })));
    expect(gatilho(carregando.container).disabled).toBe(true);
    expect(gatilho(carregando.container).textContent).toContain("Carregando…");
    carregando.unmount();

    const pronto = montar(createElement(ColecaoCampos, colecaoProps()));
    expect(gatilho(pronto.container).disabled).toBe(false);
    expect(gatilho(pronto.container).textContent).toContain("Selecione…");
    pronto.unmount();

    const comErro = montar(createElement(ColecaoCampos, colecaoProps({ lancPronto: false, lancErro: true, lancRefetch: refetch })));
    expect(comErro.container.textContent).toContain("Não foi possível carregar os lançamentos.");
    const tentar = Array.from(comErro.container.querySelectorAll('button, [role="button"]')).find((b) => b.textContent === "Tentar de novo")!;
    act(() => { tentar.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(refetch).toHaveBeenCalledTimes(1);
    comErro.unmount();
  });

  it("o Lançamento mostra o NOME configurado do número gravado (e o número órfão entra com o próprio número)", () => {
    const v = montar(createElement(ColecaoCampos, colecaoProps({ draft: { ...emptyDraft(), semana: "2" } })));
    const gatilho = Array.from(v.container.querySelectorAll("label")).find((l) => l.textContent === "Lançamento")!.parentElement!.querySelector("button")!;
    expect(gatilho.textContent).toContain("Verão");
    v.unmount();
  });
});

describe("numeração: a seção 'Coleção' não existe mais e nunca há buraco", () => {
  it("fora da ORDEM e do tipo; a numeração cobre 1..N contíguo em vários conjuntos visíveis", () => {
    expect((ORDEM_SECOES_SHEET as readonly string[]).includes("colecao")).toBe(false);
    const conjuntos: SecaoSheetKey[][] = [
      [...ORDEM_SECOES_SHEET],
      ["info", "desenvolvimento", "codigos", "preco", "anexos", "lancamento"],
      ["info", "tecidos", "preco", "relacionado"],
      ["info"],
    ];
    for (const c of conjuntos) {
      const n = Object.values(numerarSecoes(new Set(c))) as number[];
      expect(n.sort((a, b) => a - b)).toEqual(c.map((_, i) => i + 1));
    }
    expect(numerarSecoes(new Set<SecaoSheetKey>(["info", "desenvolvimento", "codigos"]))).toEqual({ info: 1, desenvolvimento: 2, codigos: 3 });
  });

  it("Dialog 'Novo Modelo': só a seção 1 é numerada", () => {
    const n = numerarSecoes(new Set<SecaoSheetKey>(["info", "tecidos_novo", "insumos_novo", "mao_obra_novo", "anexos"]), { dialogNovo: true });
    expect(n).toEqual({ info: 1 });
  });
});

describe("orquestrador (fonte): PlanejamentoDetail passa o bloco por slot, sem a seção antiga", () => {
  const src = ler("src/components/planejamento/PlanejamentoDetail.tsx");
  it("nenhuma seção/chave 'colecao' de seção, selo ou resumo sobrou", () => {
    expect(src).not.toContain('id="colecao"');
    expect(src).not.toContain("numeros.colecao");
    expect(src).not.toContain('seloDe("colecao")');
    expect(src).not.toMatch(/vis\.colecao|\bcolecao: true,/);
    expect(src).not.toContain("resumoColecao");
    expect(src).not.toContain("colecaoResumo");
    expect(src).not.toContain("SETOR 2");
  });
  it("UM só InfoGeraisSecao (Sheet e Dialog 'Novo Modelo' passam por ele) e o slot leva o ColecaoCampos com as 2 travas", () => {
    expect((src.match(/<InfoGeraisSecao\b/g) ?? []).length).toBe(1);
    expect(src).toMatch(/<InfoGeraisSecao[\s\S]*?colecaoCampos=\{\(\s*(?:\/\/[^\n]*\n\s*)*<ColecaoCampos[\s\S]*?compartilhadoBloqueado=\{perm\.compartilhadoBloqueado\} planBloqueado=\{perm\.planBloqueado\}\s*\/>\s*\)\}\s*\/>/);
    expect(src).toMatch(/numerarSecoes\([\s\S]*?\{ dialogNovo: !isEdit \}\)/);
  });
  it("o selo da seção 1 segue as regras de sempre (infoCompleta/infoVazia) e os requisitos de Linha/Coleção entram nele", () => {
    expect(src).toContain("infoCompleta: !!draft.nome.trim() && !!draft.estilista_id && !!draft.categoria_principal_id,");
    expect(src).toContain("infoVazia: !draft.nome.trim() && !draft.estilista_id && !draft.categoria_principal_id,");
  });
});

describe("pedido de abertura de seção: a chave antiga 'colecao' não vira clique morto", () => {
  it("pedido (inicial ou novo) com 'colecao' vai para a seção 1 ('info'); as demais chaves ficam como estão", () => {
    expect(proximoPedido(null, "colecao")).toEqual({ chave: "info", n: 1 });
    expect(pedidoInicial("colecao")).toMatchObject({ chave: "info", n: 0 });
    expect(proximoPedido(null, "grade")).toEqual({ chave: "grade", n: 1 });
    expect(pedidoInicial("grade")).toMatchObject({ chave: "grade", n: 0 });
    expect(pedidoInicial(null)).toBeNull();
  });
});

describe("Manual: os campos de Coleção estão em 'Informações Gerais', depois das Subcategorias e antes do Título", () => {
  const secoes = CRIACAO_CONTEUDO.criacao_planejamento;
  it("a seção 'Coleção' saiu e o campo 'colecao' entrou em 'info' entre a taxonomia e o título", () => {
    expect(secoes.some((s) => s.id === "colecao")).toBe(false);
    const info = secoes.find((s) => s.id === "info")!;
    const ordem = info.campos!.map((c) => c.campo);
    expect(ordem.indexOf("taxonomia")).toBeGreaterThan(-1);
    expect(ordem.indexOf("colecao")).toBe(ordem.indexOf("taxonomia") + 1);
    expect(ordem.indexOf("titulo_pagina")).toBe(ordem.indexOf("colecao") + 1);
    const campo = info.campos!.find((c) => c.campo === "colecao")!;
    for (const parte of ["Coleção", "Subcoleção", "Linha", "Lançamento", "Mês de Planejamento", "Ano"]) expect(campo.rotulo).toContain(parte);
  });
  it("o passo 'Como desenvolver' não lista mais a Coleção como seção à parte", () => {
    const json = JSON.stringify(secoes);
    expect(json).not.toContain("Informações Gerais, Coleção, equipe/datas");
    expect(json).toContain("Informações Gerais (que inclui a Coleção)");
  });
});
