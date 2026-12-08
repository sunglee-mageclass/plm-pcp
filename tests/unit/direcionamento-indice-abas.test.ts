// @vitest-environment happy-dom
// Direcionamento · índice (reforma, Task 4): abas Buscar | Lista + lupa por nome/REF + badge "confirmado" + desconfirmar.
//   Parte 1 — helper puro (`direcionamento-indice`): ehConfirmado / filtrarProdutos (semAcento, nome + REF) / aplicarFiltrosDir / podeDesconfirmar.
//   Parte 2 — render real (react-dom + happy-dom) da página com supabase/Sheet mockados: alterna abas, lupa, abrir, badge,
//             desconfirmar (AlertDialog → UPDATE em `cad` + invalidações), filtro valendo nas duas abas, leitor sem desconfirmar.
//   Parte 3 — asserções de FONTE (o que o render não alcança): a query e o `.or()` do índice seguem como estavam.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import {
  ehConfirmado, rotuloStatusDir, filtrarProdutos, aplicarFiltrosDir, podeDesconfirmar, FILTROS_DIR_VAZIOS,
} from "@/lib/direcionamento-indice";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix/cmdk usam ResizeObserver/scrollIntoView, que o happy-dom não traz.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

// ───────────────────────────── Parte 1 — helper puro ─────────────────────────────
const P = (o: Partial<any>) => ({
  modelo_id: "m", cad_id: "c", ref: "REF1", nome: "Produto", colecao: null, mes_id: null, ano_id: null, linha_id: null,
  origem: null, dir_status: "pendente", ...o,
});

describe("direcionamento-indice (puro)", () => {
  it("ehConfirmado: só 'separado' é confirmado", () => {
    expect(ehConfirmado("separado")).toBe(true);
    expect(ehConfirmado("pendente")).toBe(false);
    expect(ehConfirmado(null)).toBe(false);
    expect(ehConfirmado(undefined)).toBe(false);
    expect(rotuloStatusDir("separado")).toBe("Confirmado");
    expect(rotuloStatusDir("pendente")).toBe("Pendente");
  });

  it("filtrarProdutos: por nome E por REF, sem acento nem caixa; vazio devolve tudo", () => {
    const lista = [
      P({ modelo_id: "1", ref: "VM10000001", nome: "Vestido Mídi Algodão" }),
      P({ modelo_id: "2", ref: "BL10000002", nome: "Blusa Crepe" }),
      P({ modelo_id: "3", ref: null, nome: null }),
    ];
    expect(filtrarProdutos(lista, "").map((x) => x.modelo_id)).toEqual(["1", "2", "3"]);
    expect(filtrarProdutos(lista, "   ").length).toBe(3);
    expect(filtrarProdutos(lista, "midi").map((x) => x.modelo_id)).toEqual(["1"]); // sem acento
    expect(filtrarProdutos(lista, "ALGODAO").map((x) => x.modelo_id)).toEqual(["1"]); // sem caixa/acento
    expect(filtrarProdutos(lista, "bl100").map((x) => x.modelo_id)).toEqual(["2"]); // por REF
    expect(filtrarProdutos(lista, "vestido 0001").map((x) => x.modelo_id)).toEqual(["1"]); // nome + REF juntos
    expect(filtrarProdutos(lista, "inexistente")).toEqual([]);
  });

  it("aplicarFiltrosDir: cada filtro estreita (origem nula = interno)", () => {
    const rows = [
      P({ modelo_id: "1", colecao: "Verão", mes_id: "m1", ano_id: "a1", linha_id: "l1", origem: null, dir_status: "separado" }),
      P({ modelo_id: "2", colecao: "Inverno", mes_id: "m2", ano_id: "a1", linha_id: "l2", origem: "revenda", dir_status: "pendente" }),
    ];
    const ids = (f: Partial<typeof FILTROS_DIR_VAZIOS>) => aplicarFiltrosDir(rows, { ...FILTROS_DIR_VAZIOS, ...f }).map((r) => r.modelo_id);
    expect(ids({})).toEqual(["1", "2"]);
    expect(ids({ status: ["separado"] })).toEqual(["1"]);
    expect(ids({ colecao: ["Inverno"] })).toEqual(["2"]);
    expect(ids({ mes: ["m1"] })).toEqual(["1"]);
    expect(ids({ ano: ["a1"] })).toEqual(["1", "2"]);
    expect(ids({ linha: ["l2"] })).toEqual(["2"]);
    expect(ids({ origem: ["interno"] })).toEqual(["1"]);
    expect(ids({ origem: ["revenda"] })).toEqual(["2"]);
    expect(ids({ status: ["separado"], origem: ["revenda"] })).toEqual([]);
  });

  it("podeDesconfirmar: confirmado + tem cad + não é leitor", () => {
    expect(podeDesconfirmar(P({ dir_status: "separado" }), false)).toBe(true);
    expect(podeDesconfirmar(P({ dir_status: "pendente" }), false)).toBe(false);
    expect(podeDesconfirmar(P({ dir_status: "separado" }), true)).toBe(false);
    expect(podeDesconfirmar(P({ dir_status: "separado", cad_id: null }), false)).toBe(false);
  });
});

// ───────────────────────────── Parte 2 — render da página ─────────────────────────────
const db = vi.hoisted(() => ({
  modelos: [] as any[],
  updates: [] as { tabela: string; payload: any; eq: [string, any][] }[],
  updateErro: null as null | { message: string },
}));
const perm = vi.hoisted(() => ({ readOnly: false }));
const filtros = vi.hoisted(() => ({ inicial: {} as Record<string, string[]> }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const aberto = vi.hoisted(() => ({ ids: [] as string[] }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (tabela: string) => {
    let op: "select" | "update" = "select";
    let payload: any = null;
    const eq: [string, any][] = [];
    const b: any = new Proxy({}, {
      get(_, prop: string) {
        if (prop === "then") {
          return (res: any, rej: any) => {
            if (op === "update") {
              db.updates.push({ tabela, payload, eq });
              return Promise.resolve({ data: null, error: db.updateErro }).then(res, rej);
            }
            const data = tabela === "modelos" ? db.modelos : [];
            return Promise.resolve({ data, error: null }).then(res, rej);
          };
        }
        if (prop === "update") return (p: any) => { op = "update"; payload = p; return b; };
        if (prop === "eq") return (c: string, v: any) => { eq.push([c, v]); return b; };
        return () => b;
      },
    });
    return b;
  };
  return { supabase: { from: builder, rpc: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => perm.readOnly }));
// useFilterState/FilterButton vão ao banco de prefs: aqui é estado local semeado por `filtros.inicial`.
vi.mock("@/hooks/useFilterState", () => ({
  useFilterState: (_screen: string, key: string, initial: string[]) => useState<string[]>(filtros.inicial[key] ?? initial),
}));
vi.mock("@/components/shared/filters", () => ({ FilterButton: () => createElement("div", { "data-testid": "filtro-botao" }) }));
vi.mock("@/hooks/useFieldLabels", () => ({ useFieldLabels: () => (k: string) => (k === "ref" ? "REF" : k) }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: (o: { onClose: () => void }) => ({ requestClose: o.onClose, confirm: null }),
  UnsavedChangesGuard: () => null,
}));
vi.mock("@/components/shared/ModeloResumoFoto", () => ({ ModeloResumoFoto: () => createElement("span", { "data-testid": "foto" }) }));
vi.mock("@/components/producao/RevisaoErro", () => ({ RevisaoErroBadge: () => null }));
// O detalhe é pesado (e tem teste próprio): stub que só prova QUAL modelo foi aberto.
vi.mock("@/routes/_authenticated/expedicao.direcionamento.$modeloId", () => ({
  DirecionamentoDetail: (p: { modeloId: string }) => { aberto.ids.push(p.modeloId); return createElement("div", { "data-testid": "detalhe", "data-id": p.modeloId }); },
}));

const { Route } = await import("@/routes/_authenticated/expedicao.direcionamento.index");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const CQ_OK = [{ status: "confirmado", status_pos: "confirmado" }];
const linha = (id: string, ref: string, nome: string, dir: string | null, extra: Record<string, any> = {}) => ({
  id, ref, versao: 1, nome, colecao: extra.colecao ?? "Verão", colecoes: null, mes_id: "me1", ano_id: "an1", linha_id: "li1",
  revisao_pendente: null, origem: extra.origem ?? null, fotos_modelo: [], desenho_tecnico_url: null, croqui_url: null,
  linha: { nome: "Casual" }, categorias_produto: { nome: "Vestido" },
  cad: [{ id: `cad-${id}`, ...(dir ? { direcionamento_status: dir } : {}), producao_terceirizados: [], controle_qualidade: extra.cq ?? CQ_OK }],
});

let root: Root | null = null;
let host: HTMLElement | null = null;
let qc: InstanceType<typeof QueryClient>;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const Page = (Route as any).options.component;
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Page))); });
  await tick(15);
}
const texto = () => document.body.textContent ?? "";
const abaBotao = (nome: string) => Array.from(document.querySelectorAll('[role="tab"]')).find((t) => t.textContent?.includes(nome)) as HTMLElement;
const trocarAba = async (nome: string) => {
  await act(async () => { abaBotao(nome).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); });
  await tick(5);
};
const clicar = async (el: Element | null | undefined) => {
  if (!el) throw new Error("elemento não encontrado");
  await act(async () => { (el as HTMLElement).click(); });
  await tick(5);
};
const digitarNaLupa = async (v: string) => {
  const input = document.querySelector("[cmdk-input]") as HTMLInputElement;
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await tick(5);
};
const resultados = () => Array.from(document.querySelectorAll('[data-testid="dir-resultado"]'));
const linhasLista = () => Array.from(document.querySelectorAll('[data-testid="dir-linha"]'));
const botoesDesconfirmar = () => Array.from(document.querySelectorAll('button[data-testid="dir-desconfirmar"]'));
// Na Lista o botão existe 2× por linha no DOM (célula do card mobile `md:hidden` + célula desktop, como o selo): conta MODELOS.
const modelosComDesconfirmar = () => Array.from(new Set(botoesDesconfirmar().map((b) => b.closest("[data-modelo]")?.getAttribute("data-modelo"))));

beforeEach(() => {
  db.updates = [];
  db.updateErro = null;
  db.modelos = [
    linha("m1", "VM10000001", "Vestido Mídi Algodão", "separado"),
    linha("m2", "BL10000002", "Blusa Crepe", "pendente"),
    linha("m3", "SA10000003", "Saia Plissada", null, { colecao: "Inverno", origem: "revenda" }),
    linha("m4", "XX10000004", "Fora do CQ", "pendente", { cq: [{ status: "pendente", status_pos: "pendente" }] }),
  ];
  perm.readOnly = false;
  filtros.inicial = {};
  aberto.ids = [];
  Object.values(toastMock).forEach((f) => f.mockReset());
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe("índice do Direcionamento — abas Buscar | Lista", () => {
  it("nasce em Buscar (porta de entrada) e alterna para Lista e de volta", async () => {
    await montar();
    expect(abaBotao("Buscar").getAttribute("data-state")).toBe("active");
    expect(document.querySelector("[cmdk-input]")).not.toBeNull();
    expect(linhasLista().length).toBe(0);

    await trocarAba("Lista");
    expect(abaBotao("Lista").getAttribute("data-state")).toBe("active");
    expect(linhasLista().length).toBe(3); // m4 fica de fora (CQ não liberado) — a query/filtro de hoje não mudou
    expect(document.querySelector("[cmdk-input]")).toBeNull();

    await trocarAba("Buscar");
    expect(document.querySelector("[cmdk-input]")).not.toBeNull();
    expect(linhasLista().length).toBe(0);
  });

  it("ao abrir Buscar SEM digitar, lista os produtos do filtro atual (não a dica); digitar só REFINA", async () => {
    await montar();
    expect(resultados().map((r) => r.getAttribute("data-modelo")).sort()).toEqual(["m1", "m2", "m3"]); // m4 (CQ) fora, como na Lista
    expect(texto()).not.toContain("Digite o nome");
    await digitarNaLupa("crepe");
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m2"]);
    await digitarNaLupa("");
    expect(resultados().length).toBe(3); // apagar o texto volta à lista inteira
  });

  it("sem digitar, a lista já respeita o filtro (FilterButton) e mostra selo + desconfirmar; desconfirma sem ter digitado", async () => {
    filtros.inicial = { Status: ["separado"] };
    await montar();
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m1"]);
    expect(resultados()[0].textContent).toContain("Confirmado");
    await clicar(botoesDesconfirmar()[0]);
    const confirmar = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Desmarcar");
    await clicar(confirmar);
    await tick(10);
    expect(db.updates.map((u) => u.eq)).toEqual([[["id", "cad-m1"]]]);
  });

  it("sem produto nenhum no filtro, mostra 'Nenhum produto encontrado' mesmo sem texto", async () => {
    filtros.inicial = { Status: ["separado"], Origem: ["revenda"] };
    await montar();
    expect(resultados().length).toBe(0);
    expect(texto()).toContain("Nenhum produto encontrado");
  });

  it("o teto de resultados segue valendo ao abrir (30) com o rodapé 'refine a busca'", async () => {
    db.modelos = Array.from({ length: 35 }, (_, i) => linha(`x${i}`, `RF${String(i).padStart(4, "0")}`, `Peça ${i}`, "pendente"));
    await montar();
    expect(resultados().length).toBe(30);
    expect(texto()).toContain("Mostrando 30 de 35");
  });

  it("a lupa filtra por NOME (sem acento) e por REF", async () => {
    await montar();
    await digitarNaLupa("midi");
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m1"]);

    await digitarNaLupa("BL1000");
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m2"]);

    await digitarNaLupa("plissada");
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m3"]);

    await digitarNaLupa("zzzz");
    expect(resultados().length).toBe(0);
    expect(texto()).toContain("Nenhum produto encontrado");
  });

  it("o resultado mostra nome, REF, coleção e o selo confirmado/pendente", async () => {
    await montar();
    await digitarNaLupa("vestido");
    const r = resultados()[0];
    expect(r.textContent).toContain("Vestido Mídi Algodão");
    expect(r.textContent).toContain("VM10000001");
    expect(r.textContent).toContain("Verão");
    expect(r.textContent).toContain("Confirmado");

    await digitarNaLupa("blusa");
    expect(resultados()[0].textContent).toContain("Pendente");
    expect(resultados()[0].textContent).not.toContain("Confirmado");
  });

  it("clicar num resultado abre o detalhe daquele modelo (setSheetId)", async () => {
    await montar();
    await digitarNaLupa("crepe");
    await clicar(resultados()[0]);
    expect(document.querySelector('[data-testid="detalhe"]')?.getAttribute("data-id")).toBe("m2");
  });

  it("clicar numa linha da Lista abre o detalhe", async () => {
    await montar();
    await trocarAba("Lista");
    await clicar(linhasLista().find((l) => l.getAttribute("data-modelo") === "m3"));
    expect(document.querySelector('[data-testid="detalhe"]')?.getAttribute("data-id")).toBe("m3");
  });

  it("badge 'Confirmado' só para status 'separado' (Lista e Buscar); 'desconfirmar' só nos confirmados", async () => {
    await montar();
    await trocarAba("Lista");
    const por = (id: string) => linhasLista().find((l) => l.getAttribute("data-modelo") === id)!;
    expect(por("m1").textContent).toContain("Confirmado");
    expect(por("m2").textContent).not.toContain("Confirmado");
    expect(por("m2").textContent).toContain("Pendente");
    expect(por("m3").textContent).toContain("Pendente"); // cad sem direcionamento_status = pendente
    expect(modelosComDesconfirmar()).toEqual(["m1"]);
    expect(por("m1").querySelector('button[data-testid="dir-desconfirmar"]')).not.toBeNull();

    await trocarAba("Buscar");
    await digitarNaLupa("a"); // todos que casam "a"
    const doM1 = resultados().find((r) => r.getAttribute("data-modelo") === "m1")!;
    expect(doM1.querySelector('button[data-testid="dir-desconfirmar"]')).not.toBeNull();
    const doM2 = resultados().find((r) => r.getAttribute("data-modelo") === "m2")!;
    expect(doM2.querySelector('button[data-testid="dir-desconfirmar"]')).toBeNull();
  });

  it("desconfirmar (Lista): abre o AlertDialog, Cancelar não grava; Confirmar faz UPDATE em cad e invalida dir-list/sidebar-badges", async () => {
    await montar();
    await trocarAba("Lista");
    const inv = vi.spyOn(qc, "invalidateQueries");

    await clicar(botoesDesconfirmar()[0]);
    expect(texto()).toContain("Desmarcar o Direcionamento de");
    expect(texto()).toContain("Vestido Mídi Algodão");
    expect(aberto.ids).toEqual([]); // o clique do botão NÃO abre o detalhe da linha
    expect(db.updates.length).toBe(0);

    const cancelar = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Cancelar");
    await clicar(cancelar);
    expect(db.updates.length).toBe(0);

    await clicar(botoesDesconfirmar()[0]);
    const confirmar = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Desmarcar");
    await clicar(confirmar);
    await tick(10);

    expect(db.updates.length).toBe(1);
    expect(db.updates[0].tabela).toBe("cad");
    expect(db.updates[0].payload).toEqual({ direcionamento_status: "pendente", direcionamento_confirmado_at: null });
    expect(db.updates[0].eq).toEqual([["id", "cad-m1"]]);
    const chaves = inv.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey));
    expect(chaves).toContain(JSON.stringify(["dir-list"]));
    expect(chaves).toContain(JSON.stringify(["sidebar-badges"]));
    expect(toastMock.success).toHaveBeenCalled();
  });

  it("desconfirmar também funciona pela lupa", async () => {
    await montar();
    await digitarNaLupa("vestido");
    await clicar(botoesDesconfirmar()[0]);
    expect(aberto.ids).toEqual([]);
    const confirmar = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Desmarcar");
    await clicar(confirmar);
    await tick(10);
    expect(db.updates.map((u) => u.eq)).toEqual([[["id", "cad-m1"]]]);
  });

  it("I1: após desconfirmar, o cache do detalhe do modelo é REMOVIDO e dir-plano-modelo é invalidado (sem flash 'travado' ao reabrir)", async () => {
    await montar();
    await trocarAba("Lista");
    // o detalhe já foi aberto antes: cache com o status velho
    qc.setQueryData(["dir-cad", "m1"], { id: "cad-m1", direcionamento_status: "separado" });
    qc.setQueryData(["dir-cad", "m2"], { id: "cad-m2", direcionamento_status: "pendente" });
    const rem = vi.spyOn(qc, "removeQueries");
    const inv = vi.spyOn(qc, "invalidateQueries");
    await clicar(botoesDesconfirmar()[0]);
    const confirmar = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Desmarcar");
    await clicar(confirmar);
    await tick(10);
    expect(rem.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey))).toContain(JSON.stringify(["dir-cad", "m1"]));
    expect(qc.getQueryData(["dir-cad", "m1"])).toBeUndefined();
    expect(qc.getQueryData(["dir-cad", "m2"])).toBeDefined(); // só o modelo desconfirmado
    const chaves = inv.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey));
    expect(chaves).toContain(JSON.stringify(["dir-plano-modelo"]));
  });

  it("M1: Enter com foco no botão Desconfirmar da lupa NÃO dispara o onSelect do item (não abre o detalhe de outro modelo)", async () => {
    await montar();
    await digitarNaLupa("a"); // m1 (confirmado) + outros; o item selecionado do cmdk é o 1º
    const botao = botoesDesconfirmar()[0] as HTMLElement;
    await act(async () => {
      botao.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    await tick(5);
    expect(aberto.ids).toEqual([]);
    expect(document.querySelector('[data-testid="detalhe"]')).toBeNull();
  });

  it("erro do UPDATE: toast de erro, nada some da tela", async () => {
    db.updateErro = { message: "boom" };
    await montar();
    await trocarAba("Lista");
    await clicar(botoesDesconfirmar()[0]);
    const confirmar = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Desmarcar");
    await clicar(confirmar);
    await tick(10);
    expect(toastMock.error).toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("leitor (somente leitura) NÃO desconfirma: sem botão em nenhuma aba, mas ainda abre o detalhe", async () => {
    perm.readOnly = true;
    await montar();
    await trocarAba("Lista");
    expect(botoesDesconfirmar().length).toBe(0);
    expect(linhasLista().length).toBe(3);
    await trocarAba("Buscar");
    await digitarNaLupa("vestido");
    expect(botoesDesconfirmar().length).toBe(0);
    await clicar(resultados()[0]);
    expect(document.querySelector('[data-testid="detalhe"]')?.getAttribute("data-id")).toBe("m1");
  });

  it("o filtro (FilterButton) vale nas DUAS abas", async () => {
    filtros.inicial = { Status: ["separado"] };
    await montar();
    expect(document.querySelector('[data-testid="filtro-botao"]')).not.toBeNull();
    await digitarNaLupa("a");
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m1"]); // m2/m3 pendentes ficam de fora
    await trocarAba("Lista");
    expect(linhasLista().map((l) => l.getAttribute("data-modelo"))).toEqual(["m1"]);
  });

  it("o filtro por Origem também restringe a lupa e a Lista", async () => {
    filtros.inicial = { Origem: ["revenda"] };
    await montar();
    await digitarNaLupa("a");
    expect(resultados().map((r) => r.getAttribute("data-modelo"))).toEqual(["m3"]);
    await trocarAba("Lista");
    expect(linhasLista().map((l) => l.getAttribute("data-modelo"))).toEqual(["m3"]);
  });

  it("a busca de texto da Lista (ref|nome) continua valendo e agora ignora acento", async () => {
    await montar();
    await trocarAba("Lista");
    const input = document.querySelector('input[placeholder*="REF"]') as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "midi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await tick(5);
    expect(linhasLista().map((l) => l.getAttribute("data-modelo"))).toEqual(["m1"]);
  });

  it("ordenar por STATUS (Lista): 1º clique = pendentes primeiro; 2º = confirmados primeiro", async () => {
    await montar();
    await trocarAba("Lista");
    const th = Array.from(document.querySelectorAll("th")).find((t) => t.textContent?.includes("Status"))!;
    await clicar(th.querySelector("button") ?? th);
    const ordem1 = linhasLista().map((l) => l.getAttribute("data-modelo"));
    expect(ordem1[ordem1.length - 1]).toBe("m1"); // confirmado por último
    await clicar(th.querySelector("button") ?? th);
    const ordem2 = linhasLista().map((l) => l.getAttribute("data-modelo"));
    expect(ordem2[0]).toBe("m1"); // confirmado primeiro
  });
});

// ───────────────────────────── Parte 3 — asserções de fonte ─────────────────────────────
describe("índice do Direcionamento — fonte (query/filtro de hoje preservados)", () => {
  const src = readFileSync("src/routes/_authenticated/expedicao.direcionamento.index.tsx", "utf8");
  it("query ['dir-list'], .or() e cqLiberado seguem; o select passa a trazer cad(id, …)", () => {
    expect(src).toContain('queryKey: ["dir-list"]');
    expect(src).toContain('.or("enviado_cad.eq.true,origem.eq.revenda,origem.eq.importado")');
    expect(src).toContain("cqLiberado(m.cad?.[0])");
    expect(src).toMatch(/cad\(id, direcionamento_status,/);
    expect(src).toContain("cad_id: m.cad?.[0]?.id");
  });
  it("desmarcar = UPDATE direto em cad com o MESMO texto de confirmação do detalhe", () => {
    expect(src).toContain("textoDesmarcarDirecionamento");
    expect(src).toContain('direcionamento_status: "pendente", direcionamento_confirmado_at: null');
    expect(src).toContain('queryKey: ["sidebar-badges"]');
    expect(src).toContain('removeQueries({ queryKey: ["dir-cad", p.modelo_id] })');
    expect(src).toContain("useReadOnly");
  });
  it("M1: o botão Desconfirmar para a propagação do teclado (cmdk dispara onSelect no Enter do root)", () => {
    const st = readFileSync("src/components/direcionamento/DirecionamentoStatus.tsx", "utf8");
    expect(st).toContain("onKeyDown={(e) => e.stopPropagation()}");
  });
  it("o Sheet do detalhe segue aberto por setSheetId", () => {
    expect(src).toContain("<DirecionamentoDetail modeloId={sheetId}");
    expect(src).toContain("setSheetId");
  });
});
