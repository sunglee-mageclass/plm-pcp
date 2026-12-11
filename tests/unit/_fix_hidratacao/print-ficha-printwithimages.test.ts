// @vitest-environment happy-dom
// Decisão do dono 10/12 ("a ficha técnica do Sheet deve ser da mesma maneira do Serviços"): o `PrintFicha` (Sheet do Planejamento
// e lista de PCP › Serviços) dispara a impressão pela MESMA rotina do detalhe de Serviços — `printWithImages` (src/lib/print.ts):
// espera as imagens DENTRO da `.print-area` (a ficha é portal no <body>: o `imgsLoaded` antigo olhava o wrapper e nunca via foto
// nenhuma, só valia o piso de 400 ms), teto 4 s, e esconde (data-print-skip) as OUTRAS `.print-area` durante a impressão.
// O que o print-ficha-tamanho-vinculado.test.ts fixa (1 window.print por clique, piso de 400 ms, nada automático depois de
// erro/recuperação) segue valendo — ver aquele arquivo.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  return { supabase: FAKE.supabase };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, esperar, aguardar } from "./dom-helpers";
import { PrintFicha } from "@/components/producao/PrintFicha";

let desmontar: (() => Promise<void>) | null = null;
const imprimir = vi.fn();
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const areas = () => Array.from(document.querySelectorAll<HTMLElement>(".print-area"));
const el = (qc: QueryClient, itens: { id: string; token: number }[]) =>
  createElement(QueryClientProvider, { client: qc }, ...itens.map((i) => createElement(PrintFicha, { key: i.id, modeloId: i.id, kind: "tecnica" as const, token: i.token })));

beforeEach(() => {
  FAKE.reset();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [
    { id: "m1", nome: "LISTA-ANTIGA", ref: "R1", tenant_id: "t1", origem: "interno" },
    { id: "m2", nome: "SHEET-ATUAL", ref: "R2", tenant_id: "t1", origem: "interno" },
  ];
  FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
  imprimir.mockReset();
  (window as any).print = imprimir;
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("PrintFicha usa printWithImages — espera as fotos da .print-area (portal no body)", () => {
  it("foto ainda carregando dentro da ficha: NÃO imprime passado o piso de 400 ms; carregou => imprime 1×", async () => {
    const qc = novoQc();
    const m = await montar(el(qc, [{ id: "m2", token: 0 }]));
    desmontar = m.desmontar;
    await aguardar(() => areas().length === 1, "print-area da ficha", 3000);
    const img = document.createElement("img");
    let pronta = false;
    Object.defineProperty(img, "complete", { get: () => pronta, configurable: true });
    Object.defineProperty(img, "naturalWidth", { get: () => (pronta ? 120 : 0), configurable: true });
    areas()[0].appendChild(img);

    await act(async () => { m.root.render(el(qc, [{ id: "m2", token: 1 }])); }); // o clique
    await esperar(1300); // dado pronto + piso (400 ms) vencidos; falta só a foto
    expect(imprimir).not.toHaveBeenCalled();

    pronta = true;
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão depois da foto", 3000);
    await esperar(400);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });

  it("sem foto nenhuma: imprime logo depois do piso de 400 ms (nunca antes)", async () => {
    const qc = novoQc();
    const m = await montar(el(qc, [{ id: "m2", token: 0 }]));
    desmontar = m.desmontar;
    await aguardar(() => areas().length === 1, "print-area da ficha", 3000);
    await esperar(600); // tudo carregado, ainda sem clique
    const t0 = Date.now();
    await act(async () => { m.root.render(el(qc, [{ id: "m2", token: 1 }])); });
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 3000);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(380);
  });
});

describe("PrintFicha usa printWithImages — com outras .print-area no DOM só a ficha do clique sai no papel", () => {
  it("outras áreas (ex.: outro documento da tela) ficam data-print-skip NA HORA de imprimir e são restauradas depois", async () => {
    for (const nome of ["LISTA-A", "LISTA-B"]) {
      const o = document.createElement("div");
      o.className = "print-area"; o.textContent = nome;
      document.body.appendChild(o);
    }
    let foto: { ficha: boolean; skip: boolean }[] = [];
    imprimir.mockImplementation(() => {
      foto = areas().map((a) => ({ ficha: (a.textContent ?? "").includes("FICHA TÉCNICA"), skip: a.hasAttribute("data-print-skip") }));
    });
    const qc = novoQc();
    const m = await montar(el(qc, [{ id: "m2", token: 0 }]));
    desmontar = m.desmontar;
    await aguardar(() => areas().length === 3, "as 3 print-areas", 3000);
    await act(async () => { m.root.render(el(qc, [{ id: "m2", token: 1 }])); });
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 4000);

    expect(foto).toHaveLength(3);
    expect(foto.filter((a) => a.ficha)).toEqual([{ ficha: true, skip: false }]); // a ficha NÃO é escondida
    expect(foto.filter((a) => !a.ficha).every((a) => a.skip)).toBe(true);        // as outras são
    expect(areas().some((a) => a.hasAttribute("data-print-skip"))).toBe(false);   // depois: tudo restaurado
  });

  it("Sheet aberto sobre uma lista com PrintFicha montado (2 fichas no DOM): imprime a do Sheet (a mais nova) e esconde a da lista", async () => {
    let foto: { nome: string; skip: boolean }[] = [];
    imprimir.mockImplementation(() => {
      foto = areas().map((a) => ({ nome: (a.textContent ?? "").includes("SHEET-ATUAL") ? "sheet" : "lista", skip: a.hasAttribute("data-print-skip") }));
    });
    const qc = novoQc();
    const m = await montar(el(qc, [{ id: "m1", token: 0 }])); // a lista (PrintFicha da linha, já montado)
    desmontar = m.desmontar;
    await aguardar(() => areas().length === 1, "ficha da lista", 3000);
    await act(async () => { m.root.render(el(qc, [{ id: "m1", token: 0 }, { id: "m2", token: 0 }])); }); // o Sheet monta depois
    await aguardar(() => areas().length === 2, "ficha do Sheet", 3000);
    await esperar(600);
    await act(async () => { m.root.render(el(qc, [{ id: "m1", token: 0 }, { id: "m2", token: 1 }])); }); // clique no Sheet
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 4000);
    expect(foto).toEqual([{ nome: "lista", skip: true }, { nome: "sheet", skip: false }]);
    expect(areas().some((a) => a.hasAttribute("data-print-skip"))).toBe(false);
  });
});

describe("PrintFicha usa printWithImages — desmontar antes do disparo cancela (sem folha em branco)", () => {
  it("fechar o Sheet dentro da janela de 'settle' NÃO chama window.print (e não deixa data-print-skip)", async () => {
    const o = document.createElement("div");
    o.className = "print-area"; o.textContent = "OUTRA";
    document.body.appendChild(o);
    const qc = novoQc();
    const m = await montar(el(qc, [{ id: "m2", token: 1 }]));
    await esperar(150); // dado pronto, dentro do piso de 400 ms
    expect(imprimir).not.toHaveBeenCalled();
    await m.desmontar(); // fecha o Sheet
    await esperar(900);
    expect(imprimir).not.toHaveBeenCalled();
    expect(areas().some((a) => a.hasAttribute("data-print-skip"))).toBe(false);
    desmontar = null;
  });
});
