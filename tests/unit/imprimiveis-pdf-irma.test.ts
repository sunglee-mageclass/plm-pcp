// @vitest-environment happy-dom
// Render — Frente A, Task 4: os 2 componentes de IMPRESSÃO que antes ignoravam PDF passam a mostrar a
// IMAGEM-IRMÃ (`<pdf>.jpg`, gerada no upload). Irmã assinável → <img> com a URL da irmã (nunca a do PDF);
// irmã ausente → placeholder honesto em PT-BR (nunca o <img> do PDF). Tela (não-print) não muda.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Storage fake: só assina o que estiver em `ASSINAVEL`; o resto devolve erro (objeto inexistente).
const ASSINAVEL = new Set<string>();
const chamadas: Array<{ bucket: string; path: string }> = [];
let etiquetaUrls: string[] = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string) => {
          chamadas.push({ bucket, path });
          return ASSINAVEL.has(path)
            ? { data: { signedUrl: `https://assinada.test/${bucket}/${path}` }, error: null }
            : { data: null, error: { message: "Object not found" } };
        },
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { etiqueta_lavagem_urls: etiquetaUrls }, error: null }) }),
      }),
    }),
  },
}));

import { EtiquetaLavagemArtigoPrint } from "@/components/shared/EtiquetaLavagemArtigo";
import { ModeloPhotoPrint } from "@/components/producao/cad/shared";

async function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, el));
  });
  // deixa as promises (query + createSignedUrl) assentarem
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

beforeEach(() => {
  ASSINAVEL.clear();
  chamadas.length = 0;
  etiquetaUrls = [];
});

describe("EtiquetaLavagemArtigoPrint — PDF usa a imagem-irmã", () => {
  it("irmã assinável → <img> da IRMÃ, sem o texto 'Etiqueta (PDF)'", async () => {
    etiquetaUrls = ["t1/etiqueta_lavagem/a-lav.pdf"];
    ASSINAVEL.add("t1/etiqueta_lavagem/a-lav.pdf.jpg");
    const { container, unmount } = await montar(createElement(EtiquetaLavagemArtigoPrint, { artigoId: "art-1" }));
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("https://assinada.test/oc-tecido/t1/etiqueta_lavagem/a-lav.pdf.jpg");
    expect(container.textContent).not.toContain("Etiqueta (PDF)");
    expect(container.textContent).not.toContain("ver no sistema");
    unmount();
  });

  it("irmã NÃO assinável → placeholder exato, nunca <img> do PDF", async () => {
    etiquetaUrls = ["t1/etiqueta_lavagem/b-lav.pdf"];
    const { container, unmount } = await montar(createElement(EtiquetaLavagemArtigoPrint, { artigoId: "art-2" }));
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.textContent).toContain("Etiqueta em PDF — ver no sistema");
    expect(container.textContent).not.toContain("Etiqueta (PDF)");
    // nem tentou assinar o PDF para imprimir
    expect(chamadas.some((c) => c.path.endsWith(".pdf"))).toBe(false);
    unmount();
  });

  it("imagem comum segue como antes (<img> do próprio path)", async () => {
    etiquetaUrls = ["t1/etiqueta_lavagem/c-lav.jpg"];
    ASSINAVEL.add("t1/etiqueta_lavagem/c-lav.jpg");
    const { container, unmount } = await montar(createElement(EtiquetaLavagemArtigoPrint, { artigoId: "art-3" }));
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("https://assinada.test/oc-tecido/t1/etiqueta_lavagem/c-lav.jpg");
    unmount();
  });
});

describe("ModeloPhotoPrint — PDF usa a imagem-irmã", () => {
  it("irmã assinável → <img> da IRMÃ (bucket modelos)", async () => {
    ASSINAVEL.add("t1/foto/x.pdf.jpg");
    const { container, unmount } = await montar(createElement(ModeloPhotoPrint, { path: "t1/foto/x.pdf" }));
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("https://assinada.test/modelos/t1/foto/x.pdf.jpg");
    expect(container.textContent).not.toContain("ver no sistema");
    unmount();
  });

  it("irmã NÃO assinável → placeholder exato, nunca <img> do PDF", async () => {
    const { container, unmount } = await montar(createElement(ModeloPhotoPrint, { path: "t1/foto/y.pdf" }));
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.textContent).toContain("Foto em PDF — ver no sistema");
    expect(chamadas.some((c) => c.path === "t1/foto/y.pdf")).toBe(false);
    unmount();
  });

  it("foto comum (não-PDF) = <img> como hoje; sem URL = nada (sem placeholder)", async () => {
    ASSINAVEL.add("t1/foto/z.jpg");
    const ok = await montar(createElement(ModeloPhotoPrint, { path: "t1/foto/z.jpg" }));
    expect(ok.container.querySelector("img")?.getAttribute("src")).toBe("https://assinada.test/modelos/t1/foto/z.jpg");
    ok.unmount();
    const vazio = await montar(createElement(ModeloPhotoPrint, { path: "t1/foto/w.jpg" }));
    expect(vazio.container.querySelectorAll("img")).toHaveLength(0);
    expect(vazio.container.textContent).toBe("");
    vazio.unmount();
  });
});
