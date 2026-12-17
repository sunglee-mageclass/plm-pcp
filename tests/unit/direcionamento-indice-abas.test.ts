// @vitest-environment happy-dom
// Direcionamento · índice (reforma, Task 4 + índice ÚNICO): UMA tela (sem abas) — barra de busca + lista de produtos sempre visível
// (foto, nome, REF, versão, coleção, selo confirmado/pendente, desconfirmar). Busca por nome/REF só REFINA.
//   Parte 1 — helper puro (`direcionamento-indice`): ehConfirmado / filtrarProdutos (semAcento, nome + REF) / aplicarFiltrosDir / podeDesconfirmar.
//   Parte 2 — render real (react-dom + happy-dom) da página com supabase/Sheet mockados: sem abas, lista ao abrir, busca refina, abrir,
//             badge, desconfirmar (AlertDialog → UPDATE em `cad` + invalidações), filtro, teto 30, leitor sem desconfirmar.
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
const mobile = vi.hoisted(() => ({ flag: false }));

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
// FilterButton real vai ao banco de prefs; o mock expõe um botão por filtro p/ o teste MUDAR o filtro no meio (ex.: "Status" → ["pendente"]).
vi.mock("@/components/shared/filters", () => ({
  FilterButton: (p: { filters: { label: string; onChange: (v: string[]) => void }[] }) =>
    createElement("div", { "data-testid": "filtro-botao" },
      createElement("button", { type: "button", "data-testid": "filtro-status-pendente", onClick: () => p.filters.find((f) => f.label === "Status")!.onChange(["pendente"]) }, "so pendentes")),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mobile.flag }));
vi.mock("@/hooks/useFieldLabels", () => ({ useFieldLabels: () => (k: string) => (k === "ref" ? "REF" : k) }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: (o: { onClose: () => void }) => ({ requestClose: o.onClose, confirm: null }),
  UnsavedChangesGuard: () => null,
}));
// [F9 · hierarquia de foto] o mock LÊ as props: expõe o caminho que o componente real assinaria (`fonteParaCaminho` = a fonte única) e acusa a prop LEGADA `fontes`.
vi.mock("@/components/shared/ModeloResumoFoto", async () => {
  const { fonteParaCaminho } = await import("@/lib/foto-principal");
  return {
    ModeloResumoFoto: (p: { fonte?: unknown; fontes?: unknown }) =>
      createElement("span", {
        "data-testid": "foto",
        "data-path": fonteParaCaminho(p.fonte as any) ?? "",
        "data-fonte": p.fonte === undefined ? "" : "sim",
        "data-legada": p.fontes === undefined ? "" : "sim",
      }),
  };
});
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
  revisao_pendente: null, origem: extra.origem ?? null, fotos_modelo: extra.fotos_modelo ?? [], desenho_tecnico_url: extra.desenho_tecnico_url ?? null,
  croqui_url: extra.croqui_url ?? null, fotos_referencia: extra.fotos_referencia ?? null,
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
const botoesDesconfirmar = () => Array.from(document.querySelectorAll('button[data-testid="dir-desconfirmar"]'));
const modelosComDesconfirmar = () => Array.from(new Set(botoesDesconfirmar().map((b) => b.closest("[data-modelo]")?.getAttribute("data-modelo"))));
const ids = () => resultados().map((r) => r.getAttribute("data-modelo"));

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
  mobile.flag = false;
  filtros.inicial = {};
  aberto.ids = [];
  Object.values(toastMock).forEach((f) => f.mockReset());
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

const confirmarNoDialogo = async () => {
  const confirmar = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Desmarcar");
  await clicar(confirmar);
  await tick(10);
};

describe("índice do Direcionamento — tela única (lista + busca)", () => {
  it("NÃO há abas nem tabela: uma barra de busca e a lista de produtos sempre visível", async () => {
    await montar();
    expect(document.querySelector('[role="tab"]')).toBeNull();
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    expect(document.querySelector("[cmdk-input]")).not.toBeNull();
    expect(texto()).not.toContain("Buscar produto |");
  });

  it("ao abrir, lista os produtos do filtro atual (sem digitar); o CQ não liberado fica de fora", async () => {
    await montar();
    expect(ids().sort()).toEqual(["m1", "m2", "m3"]); // m4 (CQ pendente) fora — a query/filtro de hoje não mudou
    expect(texto()).not.toContain("Digite o nome");
  });

  it("digitar só REFINA: por NOME (sem acento) e por REF; apagar volta à lista inteira", async () => {
    await montar();
    await digitarNaLupa("midi");
    expect(ids()).toEqual(["m1"]);
    await digitarNaLupa("BL1000");
    expect(ids()).toEqual(["m2"]);
    await digitarNaLupa("plissada");
    expect(ids()).toEqual(["m3"]);
    await digitarNaLupa("zzzz");
    expect(resultados().length).toBe(0);
    expect(texto()).toContain("Nenhum produto encontrado");
    await digitarNaLupa("");
    expect(resultados().length).toBe(3);
  });

  it("a linha mostra foto, nome, REF, coleção e o selo confirmado/pendente", async () => {
    await montar();
    const por = (id: string) => resultados().find((r) => r.getAttribute("data-modelo") === id)!;
    expect(por("m1").querySelector('[data-testid="foto"]')).not.toBeNull();
    expect(por("m1").textContent).toContain("Vestido Mídi Algodão");
    expect(por("m1").textContent).toContain("VM10000001");
    expect(por("m1").textContent).toContain("Verão");
    expect(por("m1").textContent).toContain("Confirmado");
    expect(por("m2").textContent).toContain("Pendente");
    expect(por("m2").textContent).not.toContain("Confirmado");
    expect(por("m3").textContent).toContain("Pendente"); // cad sem direcionamento_status = pendente
    expect(por("m3").textContent).toContain("Inverno");
  });

  it("[hierarquia de foto] a miniatura segue modelo > croqui > desenho técnico > referência (só croqui → croqui; só referência → referência)", async () => {
    db.modelos = [
      linha("f1", "FT10000001", "Só croqui", "pendente", { croqui_url: "t/croqui/c.png" }),
      linha("f2", "FT10000002", "Só referência", "pendente", { fotos_referencia: ["t/ref/r1.jpg", "t/ref/r2.jpg"] }),
      linha("f3", "FT10000003", "Modelo vence", "pendente", { fotos_modelo: ["t/m/a.jpg"], croqui_url: "t/croqui/c.png", desenho_tecnico_url: "t/dt/d.png", fotos_referencia: ["t/ref/r1.jpg"] }),
      linha("f4", "FT10000004", "Desenho vence a referência", "pendente", { desenho_tecnico_url: "t/dt/d.png", fotos_referencia: ["t/ref/r1.jpg"] }),
      linha("f5", "FT10000005", "Croqui vence o desenho", "pendente", { croqui_url: "t/croqui/c.png", desenho_tecnico_url: "t/dt/d.png" }),
      linha("f6", "FT10000006", "Sem foto nenhuma", "pendente"),
    ];
    await montar();
    const foto = (id: string) => resultados().find((r) => r.getAttribute("data-modelo") === id)!.querySelector('[data-testid="foto"]')!;
    expect(foto("f1").getAttribute("data-path")).toBe("t/croqui/c.png");
    expect(foto("f2").getAttribute("data-path")).toBe("t/ref/r1.jpg");
    expect(foto("f3").getAttribute("data-path")).toBe("t/m/a.jpg");
    expect(foto("f4").getAttribute("data-path")).toBe("t/dt/d.png");
    expect(foto("f5").getAttribute("data-path")).toBe("t/croqui/c.png");
    expect(foto("f6").getAttribute("data-path")).toBe("");
    // a lista passa `fonte` (a linha com as 4 colunas) — nunca a lista legada `fontes`
    for (const id of ["f1", "f2", "f3", "f4", "f5", "f6"]) {
      expect(foto(id).getAttribute("data-fonte"), id).toBe("sim");
      expect(foto(id).getAttribute("data-legada"), id).toBe("");
    }
  });

  it("'Desconfirmar' só nos confirmados", async () => {
    await montar();
    expect(modelosComDesconfirmar()).toEqual(["m1"]);
  });

  it("clicar numa linha abre o detalhe daquele modelo (setSheetId)", async () => {
    await montar();
    await clicar(resultados().find((r) => r.getAttribute("data-modelo") === "m3"));
    expect(document.querySelector('[data-testid="detalhe"]')?.getAttribute("data-id")).toBe("m3");
  });

  it("busca + clique abre o modelo certo", async () => {
    await montar();
    await digitarNaLupa("crepe");
    await clicar(resultados()[0]);
    expect(document.querySelector('[data-testid="detalhe"]')?.getAttribute("data-id")).toBe("m2");
  });

  it("desconfirmar: abre o AlertDialog, Cancelar não grava; Confirmar faz UPDATE em cad e invalida dir-list/sidebar-badges", async () => {
    await montar();
    const inv = vi.spyOn(qc, "invalidateQueries");
    await clicar(botoesDesconfirmar()[0]);
    expect(texto()).toContain("Desmarcar o Direcionamento de");
    expect(texto()).toContain("Vestido Mídi Algodão");
    expect(aberto.ids).toEqual([]); // o clique do botão NÃO abre o detalhe
    expect(db.updates.length).toBe(0);

    const cancelar = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Cancelar");
    await clicar(cancelar);
    expect(db.updates.length).toBe(0);

    await clicar(botoesDesconfirmar()[0]);
    await confirmarNoDialogo();
    expect(db.updates.length).toBe(1);
    expect(db.updates[0].tabela).toBe("cad");
    expect(db.updates[0].payload).toEqual({ direcionamento_status: "pendente", direcionamento_confirmado_at: null });
    expect(db.updates[0].eq).toEqual([["id", "cad-m1"]]);
    const chaves = inv.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey));
    expect(chaves).toContain(JSON.stringify(["dir-list"]));
    expect(chaves).toContain(JSON.stringify(["sidebar-badges"]));
    expect(toastMock.success).toHaveBeenCalled();
  });

  it("I1: após desconfirmar, o cache do detalhe do modelo é REMOVIDO e dir-plano-modelo é invalidado", async () => {
    await montar();
    qc.setQueryData(["dir-cad", "m1"], { id: "cad-m1", direcionamento_status: "separado" });
    qc.setQueryData(["dir-cad", "m2"], { id: "cad-m2", direcionamento_status: "pendente" });
    const rem = vi.spyOn(qc, "removeQueries");
    const inv = vi.spyOn(qc, "invalidateQueries");
    await clicar(botoesDesconfirmar()[0]);
    await confirmarNoDialogo();
    expect(rem.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey))).toContain(JSON.stringify(["dir-cad", "m1"]));
    expect(qc.getQueryData(["dir-cad", "m1"])).toBeUndefined();
    expect(qc.getQueryData(["dir-cad", "m2"])).toBeDefined(); // só o modelo desconfirmado
    expect(inv.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey))).toContain(JSON.stringify(["dir-plano-modelo"]));
  });

  it("M1: Enter com foco no botão Desconfirmar NÃO dispara o onSelect do item (não abre o detalhe de outro modelo)", async () => {
    await montar();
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
    await clicar(botoesDesconfirmar()[0]);
    await confirmarNoDialogo();
    expect(toastMock.error).toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(ids().length).toBe(3);
  });

  it("leitor (somente leitura) NÃO desconfirma: sem botão, mas ainda abre o detalhe", async () => {
    perm.readOnly = true;
    await montar();
    expect(botoesDesconfirmar().length).toBe(0);
    expect(ids().length).toBe(3);
    await clicar(resultados().find((r) => r.getAttribute("data-modelo") === "m1"));
    expect(document.querySelector('[data-testid="detalhe"]')?.getAttribute("data-id")).toBe("m1");
  });

  it("o filtro (FilterButton) alimenta a lista: Status e Origem restringem; sem produto = 'Nenhum produto encontrado'", async () => {
    filtros.inicial = { Status: ["separado"] };
    await montar();
    expect(document.querySelector('[data-testid="filtro-botao"]')).not.toBeNull();
    expect(ids()).toEqual(["m1"]);
    expect(resultados()[0].textContent).toContain("Confirmado");
    await clicar(botoesDesconfirmar()[0]);
    await confirmarNoDialogo();
    expect(db.updates.map((u) => u.eq)).toEqual([[["id", "cad-m1"]]]);
  });

  it("filtro por Origem restringe a lista; filtro que zera mostra o vazio mesmo sem texto", async () => {
    filtros.inicial = { Origem: ["revenda"] };
    await montar();
    expect(ids()).toEqual(["m3"]);
    await act(async () => { root?.unmount(); });
    root = null; host?.remove(); host = null;
    filtros.inicial = { Status: ["separado"], Origem: ["revenda"] };
    await montar();
    expect(resultados().length).toBe(0);
    expect(texto()).toContain("Nenhum produto encontrado");
  });

  const muitos = (n: number, status = "pendente", prefixo = "x") =>
    Array.from({ length: n }, (_, i) => linha(`${prefixo}${i}`, `RF${prefixo.toUpperCase()}${String(i).padStart(4, "0")}`, `Peça ${prefixo}${i}`, status));
  const botaoTexto = (t: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim().includes(t)) as HTMLButtonElement | undefined;

  it("paginação: 35 produtos = 30 na página 1 ('Página 1 de 2'); Próxima mostra os 5 restantes; Anterior volta", async () => {
    db.modelos = muitos(35);
    await montar();
    expect(resultados().length).toBe(30);
    expect(texto()).toContain("Página 1 de 2");
    expect(botaoTexto("Anterior")!.disabled).toBe(true);
    expect(botaoTexto("Próxima")!.disabled).toBe(false);
    expect(ids()[0]).toBe("x0");

    await clicar(botaoTexto("Próxima"));
    expect(resultados().length).toBe(5);
    expect(ids()[0]).toBe("x30");
    expect(texto()).toContain("Página 2 de 2");
    expect(botaoTexto("Próxima")!.disabled).toBe(true);
    expect(botaoTexto("Anterior")!.disabled).toBe(false);

    await clicar(botaoTexto("Anterior"));
    expect(resultados().length).toBe(30);
    expect(texto()).toContain("Página 1 de 2");
  });

  it("com 30 ou menos produtos não há controles de paginação", async () => {
    db.modelos = muitos(30);
    await montar();
    expect(resultados().length).toBe(30);
    expect(botaoTexto("Próxima")).toBeUndefined();
    expect(botaoTexto("Anterior")).toBeUndefined();
    expect(texto()).not.toContain("Página 1 de");
  });

  it("digitar na busca volta para a página 1 e a busca filtra ANTES de paginar", async () => {
    db.modelos = muitos(35);
    await montar();
    await clicar(botaoTexto("Próxima"));
    expect(texto()).toContain("Página 2 de 2");
    await digitarNaLupa("Peça x1"); // x1, x10..x19 = 11 itens → 1 página
    expect(resultados().length).toBe(11);
    expect(botaoTexto("Próxima")).toBeUndefined();
    await digitarNaLupa("");
    expect(texto()).toContain("Página 1 de 2"); // voltou à 1ª, não ficou na 2ª
    expect(resultados().length).toBe(30);
  });

  it("mudar o filtro (produtos) volta para a página 1", async () => {
    db.modelos = [...muitos(35, "pendente", "p"), ...muitos(5, "separado", "s")]; // 40 → 2 páginas
    await montar();
    await clicar(botaoTexto("Próxima"));
    expect(texto()).toContain("Página 2 de 2");
    expect(resultados().length).toBe(10);
    await clicar(document.querySelector('[data-testid="filtro-status-pendente"]')); // filtro → só os 35 pendentes
    expect(texto()).toContain("Página 1 de 2");
    expect(resultados().length).toBe(30);
  });

  it("desconfirmar na página 2 não joga para a página 1 (o refetch não é 'mudar o filtro')", async () => {
    db.modelos = [...muitos(33, "pendente", "p"), ...muitos(2, "separado", "s")];
    await montar();
    await clicar(botaoTexto("Próxima"));
    expect(texto()).toContain("Página 2 de 2");
    await clicar(botoesDesconfirmar()[0]);
    await confirmarNoDialogo();
    await tick(10);
    expect(texto()).toContain("Página 2 de 2");
  });

  it("B: autoFocus na busca só no desktop (no celular o teclado não sobe e cobre a lista)", async () => {
    mobile.flag = false;
    await montar();
    expect(document.activeElement).toBe(document.querySelector("[cmdk-input]"));
    await act(async () => { root?.unmount(); });
    root = null; host?.remove(); host = null;
    (document.activeElement as HTMLElement | null)?.blur?.();
    mobile.flag = true;
    await montar();
    expect(document.activeElement).not.toBe(document.querySelector("[cmdk-input]"));
  });

  it("não há busca duplicada: um único campo de texto de busca", async () => {
    await montar();
    expect(document.querySelectorAll("[cmdk-input]").length).toBe(1);
    expect(document.querySelector('input[placeholder*="ou nome"]')).toBeNull();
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
  it("[hierarquia de foto] o select pede as 4 colunas (fotos_referencia logo após croqui_url), a linha as repassa e a lupa passa `fonte` (nunca `fontes`)", () => {
    expect(src).toContain("fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, linha:linha_id(nome)");
    expect(src).toContain("fotos_referencia: m.fotos_referencia");
    expect(src).toContain("colecoes(nome)"); // [RF-6] o rótulo da coleção segue pelo embed
    const lupa = readFileSync("src/components/direcionamento/DirecionamentoLupa.tsx", "utf8");
    expect(lupa).toMatch(/<ModeloResumoFoto\s+fonte=\{p\}/);
    expect(lupa).not.toContain("fontes=");
  });
  it("desmarcar = UPDATE direto em cad com o MESMO texto de confirmação do detalhe", () => {
    expect(src).toContain("textoDesmarcarDirecionamento");
    expect(src).toContain('direcionamento_status: "pendente", direcionamento_confirmado_at: null');
    expect(src).toContain('queryKey: ["sidebar-badges"]');
    expect(src).toContain('removeQueries({ queryKey: ["dir-cad", p.modelo_id] })');
    expect(src).toContain("useReadOnly");
  });
  it("B: o autoFocus da busca é condicional ao mobile (hook useIsMobile do projeto)", () => {
    const lupa = readFileSync("src/components/direcionamento/DirecionamentoLupa.tsx", "utf8");
    expect(lupa).toContain('import { useIsMobile } from "@/hooks/use-mobile"');
    expect(lupa).toContain("autoFocus={!isMobile}");
    expect(lupa).not.toMatch(/\n\s+autoFocus\n/);
  });
  it("M1: o botão Desconfirmar para a propagação do teclado (cmdk dispara onSelect no Enter do root)", () => {
    const st = readFileSync("src/components/direcionamento/DirecionamentoStatus.tsx", "utf8");
    expect(st).toContain("onKeyDown={(e) => e.stopPropagation()}");
  });
  it("índice único: sem Tabs, sem DirecionamentoLista e sem ordenação de tabela no índice", () => {
    expect(src).not.toContain("Tabs");
    expect(src).not.toContain("DirecionamentoLista");
    expect(src).not.toContain("useSort");
    expect(src).toContain("<DirecionamentoLupa");
    expect(src).toContain("produtos={filtradosPorFiltro}");
    expect(src).toContain("onAbrir={setSheetId}");
  });
  it("o Sheet do detalhe segue aberto por setSheetId", () => {
    expect(src).toContain("<DirecionamentoDetail modeloId={sheetId}");
    expect(src).toContain("setSheetId");
  });
});
