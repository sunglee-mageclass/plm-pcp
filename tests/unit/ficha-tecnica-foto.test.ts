// @vitest-environment happy-dom
// Hierarquia de foto · T5 [RF-5] — a FICHA TÉCNICA impressa escolhe a foto pela fonte única (`src/lib/foto-principal.ts`):
//   (a) o modelo COM `fotos_modelo` imprime TODAS, lado a lado, na ordem (como sempre; nenhuma perda) — croqui/desenho/referência NÃO entram nesse caso;
//   (b) sem foto do modelo, imprime UMA: a 1ª de croqui > desenho técnico > referência (PDF = imagem-irmã, dentro do `ModeloPhotoPrint`);
//   (c) sem nada, "sem foto" (e nenhuma imagem).
// `useFichaData` é mockado com dados mínimos (a leitura do banco tem teste próprio); `ModeloPhotoPrint` vira um MARCADOR com o caminho — contar marcadores é mais robusto que contar
// assinaturas. O último bloco usa o `ModeloPhotoPrint` REAL com um Storage falso (a imagem sai de verdade, e o PDF pede a irmã).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ficha = vi.hoisted(() => ({ modelo: undefined as unknown, realPrint: false }));
const storage = vi.hoisted(() => ({ assinaveis: new Set<string>(), chamadas: [] as string[] }));

vi.mock("@/components/producao/cad/useFichaData", () => ({
  useFichaData: () => ({
    modelo: ficha.modelo, cadRow: null, semCad: false, tecidos: [], grades: [], tamanhosAll: [], aviamentos: [], etiquetas: [], gradeTotalGeral: 0,
    labelByNumero: {}, composicao: "", observacoes: [], ocLinksByKey: {}, tecido1LabelById: new Map(), isReady: true, leituraErro: false, atualizando: false,
    refazerLeitura: () => {}, tentandoDeNovo: false,
  }),
}));
vi.mock("@/hooks/useTenantLogo", () => ({ useTenantLogo: () => null }));
vi.mock("@/components/producao/FichaHeader", () => ({ FichaHeader: () => null }));
vi.mock("@/components/producao/cad/CadFichaCorte", () => ({ MaterialTable: () => null, Etiquetas: () => null, Assinatura: () => null }));
vi.mock("@/components/shared/PrintArea", () => ({ PrintArea: ({ children }: { children?: unknown }) => createElement("div", { "data-testid": "area" }, children as never) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => {
          storage.chamadas.push(path);
          return storage.assinaveis.has(path) ? { data: { signedUrl: `https://assinada.test/${path}` }, error: null } : { data: null, error: { message: "not found" } };
        },
      }),
    },
  },
}));
vi.mock("@/components/producao/cad/shared", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/producao/cad/shared")>();
  return {
    ...real,
    ModeloPhotoPrint: (p: { path: string }) =>
      ficha.realPrint ? createElement(real.ModeloPhotoPrint, p as never) : createElement("span", { "data-testid": "foto-print", "data-path": p.path }),
  };
});

import { FichaTecnica } from "@/components/producao/FichaTecnica";

let host: HTMLElement | null = null;
let root: Root | null = null;
async function montar(modelo: unknown, realPrint = false) {
  ficha.modelo = modelo;
  ficha.realPrint = realPrint;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(FichaTecnica, { modeloId: "m1" })); });
  for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const marcadores = () => Array.from(host!.querySelectorAll('[data-testid="foto-print"]')).map((e) => e.getAttribute("data-path"));
const semFoto = () => (host!.textContent ?? "").includes("sem foto");

beforeEach(() => { storage.assinaveis.clear(); storage.chamadas.length = 0; });
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
});

describe("Ficha Técnica — fotos pela hierarquia [RF-5]", () => {
  it("(a) com `fotos_modelo` imprime TODAS, na ordem — croqui/desenho/referência não entram", async () => {
    await montar({ fotos_modelo: ["t/m/1.jpg", "t/m/2.jpg"], croqui_url: "t/c.jpg", desenho_tecnico_url: "t/d.jpg", fotos_referencia: ["t/r.jpg"] });
    expect(marcadores()).toEqual(["t/m/1.jpg", "t/m/2.jpg"]);
    expect(semFoto()).toBe(false);
  });

  it("(a) foto vazia/só espaços na lista não vira imagem quebrada; as válidas saem todas", async () => {
    await montar({ fotos_modelo: ["", "t/m/1.jpg", "   ", "t/m/2.jpg"] });
    expect(marcadores()).toEqual(["t/m/1.jpg", "t/m/2.jpg"]);
  });

  it("(b) sem foto do modelo e com croqui: imprime UM — o croqui (antes: 'sem foto')", async () => {
    await montar({ fotos_modelo: [], croqui_url: "t/c.jpg", desenho_tecnico_url: "t/d.jpg", fotos_referencia: ["t/r.jpg"] });
    expect(marcadores()).toEqual(["t/c.jpg"]);
    expect(semFoto()).toBe(false);
  });

  it("(b) a ordem do dono: croqui > desenho técnico > referência", async () => {
    await montar({ fotos_modelo: null, croqui_url: "  ", desenho_tecnico_url: "t/d.jpg", fotos_referencia: ["t/r.jpg"] });
    expect(marcadores()).toEqual(["t/d.jpg"]);
    await act(async () => { root!.unmount(); }); host!.remove();
    await montar({ fotos_modelo: [], croqui_url: null, desenho_tecnico_url: "", fotos_referencia: ["", "t/r1.jpg", "t/r2.jpg"] });
    expect(marcadores()).toEqual(["t/r1.jpg"]); // UMA só (a 1ª da referência), não a lista
  });

  it("(c) sem nada: 'sem foto' e nenhuma imagem", async () => {
    await montar({ fotos_modelo: [], croqui_url: null, desenho_tecnico_url: null, fotos_referencia: [] });
    expect(marcadores()).toEqual([]);
    expect(semFoto()).toBe(true);
  });

  it("(c) o modelo ainda carregando (undefined) ou com colunas tortas não quebra: 'sem foto'", async () => {
    await montar(undefined);
    expect(marcadores()).toEqual([]);
    expect(semFoto()).toBe(true);
    await act(async () => { root!.unmount(); }); host!.remove();
    await montar({ fotos_modelo: "t/solta.jpg", croqui_url: 7, desenho_tecnico_url: {}, fotos_referencia: "x" });
    expect(marcadores()).toEqual([]);
    expect(semFoto()).toBe(true);
  });
});

describe("Ficha Técnica — com o ModeloPhotoPrint REAL (Storage falso)", () => {
  it("sem foto do modelo e com croqui em imagem: a <img> do croqui sai assinada", async () => {
    storage.assinaveis.add("t/c.jpg");
    await montar({ fotos_modelo: [], croqui_url: "t/c.jpg" }, true);
    const imgs = Array.from(host!.querySelectorAll("img")) as HTMLImageElement[];
    expect(imgs.map((i) => i.src)).toEqual(["https://assinada.test/t/c.jpg"]);
    expect(storage.chamadas).toEqual(["t/c.jpg"]);
  });

  it("o desenho técnico em PDF imprime pela imagem-irmã `<pdf>.jpg` (nunca o PDF cru, nunca a próxima fonte)", async () => {
    storage.assinaveis.add("t/d.pdf.jpg");
    storage.assinaveis.add("t/r.jpg"); // a referência existe, mas NÃO pode entrar no lugar do PDF
    await montar({ fotos_modelo: [], croqui_url: null, desenho_tecnico_url: "t/d.pdf", fotos_referencia: ["t/r.jpg"] }, true);
    const imgs = Array.from(host!.querySelectorAll("img")) as HTMLImageElement[];
    expect(imgs.map((i) => i.src)).toEqual(["https://assinada.test/t/d.pdf.jpg"]);
    expect(storage.chamadas).toEqual(["t/d.pdf.jpg"]);
  });

  it("PDF sem irmã: o aviso honesto do `ModeloPhotoPrint` (sem imagem e sem cair na referência)", async () => {
    storage.assinaveis.add("t/r.jpg");
    await montar({ fotos_modelo: [], croqui_url: "t/c.pdf", fotos_referencia: ["t/r.jpg"] }, true);
    expect(host!.querySelectorAll("img")).toHaveLength(0);
    expect(host!.textContent).toContain("Foto em PDF");
    expect(storage.chamadas).toEqual(["t/c.pdf.jpg"]);
  });
});

describe("Ficha Técnica — o select e a escolha vêm da fonte única", () => {
  const fonte = readFileSync("src/components/producao/FichaTecnica.tsx", "utf8");
  const dados = readFileSync("src/components/producao/cad/useFichaData.ts", "utf8");
  it("useFichaData: o select do `ft-modelo` pede as 4 colunas (fotos_referencia logo após croqui_url)", () => {
    const sel = dados.match(/\.select\("(id, ref, nome, origem[^"]*)"\)/)?.[1] ?? "";
    expect(sel, "select do ft-modelo não achado").not.toBe("");
    expect(sel).toMatch(/\bfotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia\b/);
  });
  it("FichaTecnica escolhe por `fotosDoModelo`/`fotoPrincipal` (nada de `as string[]` nem de lista à mão)", () => {
    expect(fonte).toContain('from "@/lib/foto-principal"');
    expect(fonte).toMatch(/fotosDoModelo\(m\)/);
    expect(fonte).toMatch(/fotoPrincipal\(m \?\? \{\}\)/);
    expect(fonte).not.toContain("as string[]");
  });
});
