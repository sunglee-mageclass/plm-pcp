// @vitest-environment happy-dom
// Hierarquia de foto — T1: `useFotoUrl` + os componentes compartilhados (`ModeloResumoFoto`, `ModeloThumb`, `ModeloResumoLinhaMobile`).
//  • objeto `FontesFoto` = o componente aplica a hierarquia (modelo > croqui > desenho técnico > referência); string = caminho já escolhido;
//  • PDF = a IMAGEM-IRMÃ `<pdf>.jpg` (nunca o PDF no <img>, nunca o ícone fixo de antes);
//  • irmã ausente = placeholder — NUNCA cai para a próxima fonte [RF-2] e NUNCA mostra a foto ANTERIOR da mesma instância [F8].
// Storage fake + `useSignedUrl` REAL (sem `vi.mock("@/hooks/useSignedUrl")`): é o que prova o F8. O `cache` do hook é de módulo e sobrevive entre os `it`s → caminhos DISTINTOS por teste.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Só assina o que estiver em `ASSINAVEL`; o resto devolve erro (objeto inexistente — a irmã que o backfill ainda não gerou).
const ASSINAVEL = new Set<string>();
const chamadas: Array<{ bucket: string; path: string }> = [];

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
  },
}));

import { ModeloResumoFoto } from "@/components/shared/ModeloResumoFoto";
import { ModeloResumoLinhaMobile } from "@/components/shared/ModeloFotoHover";
import { ModeloThumb } from "@/components/plan-tecido/ModeloThumb";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import type { FonteFoto } from "@/lib/foto-principal";

let root: Root | null = null;
let host: HTMLElement;

beforeEach(() => {
  ASSINAVEL.clear();
  chamadas.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => { root!.unmount(); });
  root = null;
  host.remove();
});

/** Deixa as promises (`createSignedUrl` + setState) assentarem. */
async function assentar() {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function render(el: ReturnType<typeof h>) {
  await act(async () => { root!.render(el); });
  await assentar();
}
const imgs = () => [...host.querySelectorAll("img")];
const placeholder = () => host.querySelector("svg") !== null && imgs().length === 0;
const pathsPedidos = () => chamadas.map((c) => c.path);

describe("ModeloResumoFoto — fonte (objeto = hierarquia; string = caminho; PDF = irmã)", () => {
  it("objeto só-croqui mostra o croqui (bucket modelos)", async () => {
    ASSINAVEL.add("t/c1-croqui.jpg");
    await render(h(ModeloResumoFoto, { fonte: { croqui_url: "t/c1-croqui.jpg" }, nome: "X" }));
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/t/c1-croqui.jpg"]);
    expect(chamadas).toEqual([{ bucket: "modelos", path: "t/c1-croqui.jpg" }]);
  });

  it("objeto com croqui E desenho técnico pede o CROQUI (a ordem do dono) — o desenho técnico nem é assinado", async () => {
    ASSINAVEL.add("t/c2-croqui.jpg");
    await render(h(ModeloResumoFoto, { fonte: { croqui_url: "t/c2-croqui.jpg", desenho_tecnico_url: "t/c2-desenho.jpg" } }));
    expect(pathsPedidos()).toEqual(["t/c2-croqui.jpg"]);
  });

  it("a foto do modelo vence tudo; sem ela e sem croqui/desenho, a referência entra", async () => {
    ASSINAVEL.add("t/c3-mod.jpg");
    await render(h(ModeloResumoFoto, { fonte: { fotos_modelo: ["t/c3-mod.jpg"], croqui_url: "t/c3-c.jpg", fotos_referencia: ["t/c3-r.jpg"] } }));
    expect(pathsPedidos()).toEqual(["t/c3-mod.jpg"]);
    chamadas.length = 0;
    ASSINAVEL.add("t/c3-ref.jpg");
    await render(h(ModeloResumoFoto, { fonte: { fotos_referencia: ["t/c3-ref.jpg"] } }));
    expect(pathsPedidos()).toEqual(["t/c3-ref.jpg"]);
  });

  it("string = o caminho que o chamador já escolheu (sem reaplicar hierarquia)", async () => {
    ASSINAVEL.add("t/c4-pronto.jpg");
    await render(h(ModeloResumoFoto, { fonte: "t/c4-pronto.jpg" }));
    expect(pathsPedidos()).toEqual(["t/c4-pronto.jpg"]);
    expect(imgs()).toHaveLength(1);
  });

  it("sem fonte nenhuma (null, objeto vazio): placeholder e NENHUMA assinatura", async () => {
    await render(h(ModeloResumoFoto, { fonte: null }));
    expect(placeholder()).toBe(true);
    await render(h(ModeloResumoFoto, { fonte: {} }));
    expect(placeholder()).toBe(true);
    expect(chamadas).toEqual([]);
  });

  it("PDF: assina a IRMÃ `<pdf>.jpg` (nunca o PDF) e mostra a imagem [sem o ramo antigo `isPdf → ícone`]", async () => {
    ASSINAVEL.add("a/b-irma.pdf.jpg");
    await render(h(ModeloResumoFoto, { fonte: { desenho_tecnico_url: "a/b-irma.pdf" }, nome: "Doc" }));
    expect(chamadas).toEqual([{ bucket: "modelos", path: "a/b-irma.pdf.jpg" }]);
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/a/b-irma.pdf.jpg"]);
  });

  it("PDF com a irmã AUSENTE = placeholder e NÃO cai para a próxima fonte [RF-2] (a referência existe, mas não é pedida)", async () => {
    ASSINAVEL.add("a/sem-irma-ref.jpg"); // existiria, se alguém a pedisse
    await render(h(ModeloResumoFoto, { fonte: { desenho_tecnico_url: "a/sem-irma.pdf", fotos_referencia: ["a/sem-irma-ref.jpg"] } }));
    expect(placeholder()).toBe(true);
    expect(pathsPedidos()).toEqual(["a/sem-irma.pdf.jpg"]);
  });

  it("PDF por string também usa a irmã; PDF com query string tira a query antes de anexar `.jpg`", async () => {
    ASSINAVEL.add("a/str-irma.pdf.jpg");
    await render(h(ModeloResumoFoto, { fonte: "a/str-irma.pdf?v=2" }));
    expect(pathsPedidos()).toEqual(["a/str-irma.pdf.jpg"]);
    expect(imgs()).toHaveLength(1);
  });

  it("`zoom` vale também para a irmã do PDF (é um JPG): a miniatura vira o botão do lightbox", async () => {
    ASSINAVEL.add("a/zoom-irma.pdf.jpg");
    await render(h(ModeloResumoFoto, { fonte: { desenho_tecnico_url: "a/zoom-irma.pdf" }, zoom: true }));
    expect(host.querySelector('[role="button"] img')).not.toBeNull();
  });

  it("[LEGADO temporário até a T5] `fontes` (lista) segue valendo: 1ª não vazia; `fonte` tem precedência quando as duas vêm", async () => {
    ASSINAVEL.add("t/leg-a.jpg");
    ASSINAVEL.add("t/leg-b.jpg");
    await render(h(ModeloResumoFoto, { fontes: [null, "", "t/leg-a.jpg", "t/leg-b.jpg"] }));
    expect(pathsPedidos()).toEqual(["t/leg-a.jpg"]);
    chamadas.length = 0;
    await render(h(ModeloResumoFoto, { fonte: "t/leg-b.jpg", fontes: ["t/leg-a.jpg"] }));
    expect(pathsPedidos()).toEqual(["t/leg-b.jpg"]);
  });
});

describe("F8 — a MESMA instância que troca de foto: PDF sem irmã mostra placeholder, não a foto anterior (hook real)", () => {
  it("ModeloResumoFoto: foto A (assina) → rerender com PDF sem irmã → placeholder (zero <img>)", async () => {
    ASSINAVEL.add("a/f8-foto.jpg");
    await render(h(ModeloResumoFoto, { fonte: "a/f8-foto.jpg" }));
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/a/f8-foto.jpg"]);
    await render(h(ModeloResumoFoto, { fonte: { desenho_tecnico_url: "a/f8-doc.pdf" } }));
    expect(pathsPedidos()).toContain("a/f8-doc.pdf.jpg");
    expect(imgs()).toHaveLength(0);
    expect(placeholder()).toBe(true);
  });

  it("ModeloThumb: o mesmo cenário (path A → path PDF sem irmã)", async () => {
    ASSINAVEL.add("a/f8t-foto.jpg");
    await render(h(ModeloThumb, { path: "a/f8t-foto.jpg" }));
    expect(imgs()).toHaveLength(1);
    await render(h(ModeloThumb, { path: "a/f8t-doc.pdf" }));
    expect(imgs()).toHaveLength(0);
    expect(placeholder()).toBe(true);
  });

  it("controle: a URL NOVA que assina continua trocando a foto (o fix não atrapalha quem já funcionava)", async () => {
    ASSINAVEL.add("a/f8c-1.jpg");
    ASSINAVEL.add("a/f8c-2.jpg");
    await render(h(ModeloResumoFoto, { fonte: "a/f8c-1.jpg" }));
    await render(h(ModeloResumoFoto, { fonte: "a/f8c-2.jpg" }));
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/a/f8c-2.jpg"]);
  });
});

describe("ModeloThumb — `path` aceita FonteFoto (string = caminho; objeto = hierarquia); PDF pela irmã", () => {
  it("path string de imagem: como sempre (bucket modelos)", async () => {
    ASSINAVEL.add("t/th1.jpg");
    await render(h(ModeloThumb, { path: "t/th1.jpg", alt: "Blusa" }));
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/t/th1.jpg"]);
    expect(chamadas).toEqual([{ bucket: "modelos", path: "t/th1.jpg" }]);
  });

  it("path objeto {croqui, desenho} pede o croqui", async () => {
    ASSINAVEL.add("t/th2-c.jpg");
    await render(h(ModeloThumb, { path: { croqui_url: "t/th2-c.jpg", desenho_tecnico_url: "t/th2-d.jpg" } }));
    expect(pathsPedidos()).toEqual(["t/th2-c.jpg"]);
    expect(imgs()).toHaveLength(1);
  });

  it("path PDF: assina a irmã e mostra a imagem (antes o <img> quebrava com o PDF)", async () => {
    ASSINAVEL.add("x/th3.pdf.jpg");
    await render(h(ModeloThumb, { path: "x/th3.pdf" }));
    expect(pathsPedidos()).toEqual(["x/th3.pdf.jpg"]);
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/x/th3.pdf.jpg"]);
  });

  it("path PDF sem irmã = ícone; null/undefined = ícone sem assinar nada", async () => {
    await render(h(ModeloThumb, { path: "x/th4.pdf" }));
    expect(placeholder()).toBe(true);
    chamadas.length = 0;
    await render(h(ModeloThumb, { path: null }));
    expect(placeholder()).toBe(true);
    await render(h(ModeloThumb, {}));
    expect(placeholder()).toBe(true);
    expect(chamadas).toEqual([]);
  });
});

describe("ModeloResumoLinhaMobile — repassa `fonte` ao ModeloResumoFoto", () => {
  it("a linha só-croqui mostra o croqui; a legada `fontes` continua aceita", async () => {
    ASSINAVEL.add("t/lm-c.jpg");
    ASSINAVEL.add("t/lm-leg.jpg");
    const tabela = (props: object) => h("table", null, h("tbody", null, h("tr", null, h(ModeloResumoLinhaMobile, { nome: "Blusa", ...props } as any))));
    await render(tabela({ fonte: { croqui_url: "t/lm-c.jpg" } }));
    expect(pathsPedidos()).toEqual(["t/lm-c.jpg"]);
    expect(imgs()).toHaveLength(1);
    chamadas.length = 0;
    await render(tabela({ fontes: ["t/lm-leg.jpg"] }));
    expect(pathsPedidos()).toEqual(["t/lm-leg.jpg"]);
  });
});

describe("useFotoUrl — { url, path, pdf }", () => {
  function Sonda({ fonte, saida }: { fonte: FonteFoto; saida: { v?: ReturnType<typeof useFotoUrl> } }) {
    saida.v = useFotoUrl(fonte);
    return null;
  }
  async function ler(fonte: FonteFoto) {
    const saida: { v?: ReturnType<typeof useFotoUrl> } = {};
    await render(h(Sonda, { fonte, saida }));
    return saida.v!;
  }

  it("imagem: path = o escolhido, pdf = false, url assinada", async () => {
    ASSINAVEL.add("t/u1.jpg");
    expect(await ler({ croqui_url: "t/u1.jpg" })).toEqual({ url: "https://assinada.test/modelos/t/u1.jpg", path: "t/u1.jpg", pdf: false });
  });
  it("PDF: path = o PDF escolhido (não a irmã), pdf = true, url = a da irmã", async () => {
    ASSINAVEL.add("t/u2.pdf.jpg");
    expect(await ler("t/u2.pdf")).toEqual({ url: "https://assinada.test/modelos/t/u2.pdf.jpg", path: "t/u2.pdf", pdf: true });
  });
  it("sem fonte: tudo nulo/false e nada assinado", async () => {
    expect(await ler(null)).toEqual({ url: null, path: null, pdf: false });
    expect(await ler(undefined)).toEqual({ url: null, path: null, pdf: false });
    expect(chamadas).toEqual([]);
  });
  it("PDF sem irmã: url nula (pdf = true) — o chamador decide o ícone", async () => {
    expect(await ler("t/u4.pdf")).toEqual({ url: null, path: "t/u4.pdf", pdf: true });
  });
});
