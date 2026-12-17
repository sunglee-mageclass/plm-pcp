// @vitest-environment happy-dom
// Hierarquia de foto — T5-M2 (fechado na T6): a "Foto por cor" (`FotoPorCorSecao`, seção Anexos do Sheet do Planejamento) assina a foto da cor — ou, sem ela, a CAPA do
// modelo (`fotoPrincipal`: modelo > croqui > desenho técnico > referência) — por `useFotoUrl`: capa em PDF = a imagem-irmã `<pdf>.jpg`; irmã ausente = placeholder (nunca o PDF cru no <img>
// e nunca a próxima fonte). Antes (`useSignedUrlBucket`) o PDF era assinado cru e a miniatura/lightbox quebravam.
// Render REAL (react-dom + happy-dom), Storage falso e `useSignedUrl` REAL (sem mock do hook); o `cache` do hook é de módulo → caminhos DISTINTOS por teste.
// Molde: `foto-url-pdf-irma.test.ts`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Só assina o que estiver em `ASSINAVEL`; o resto devolve erro (objeto inexistente — a irmã que o backfill ainda não gerou).
const ASSINAVEL = new Set<string>();
const chamadas: Array<{ bucket: string; path: string }> = [];
let VARIANTES: Array<Record<string, unknown>> = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string) => ({ data: nome === "modelo_variante_fotos_listar" ? VARIANTES : null, error: null }),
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

import { FotoPorCorSecao } from "@/components/planejamento/planejamento-detail/FotoPorCorSecao";

const cor = (foto_path: string | null) => ({
  variante_tecido_id: "vt1", produto_variante_id: null, cor_id: "c1", cor_apelido_id: null,
  cor_nome: "AZUL", cor_apelido_nome: null, ordem: 1, foto_path,
});

let root: Root | null = null;
let host: HTMLElement;

beforeEach(() => {
  ASSINAVEL.clear();
  chamadas.length = 0;
  VARIANTES = [];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => { root!.unmount(); });
  root = null;
  host.remove();
});

/** Deixa as promises (RPC das cores + `createSignedUrl` + setState) assentarem. */
async function assentar() {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function montar(capaModelo: string | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(h(QueryClientProvider, { client: qc }, h(FotoPorCorSecao, { modeloId: "m-1", capaModelo, somenteLeitura: true })));
  });
  await assentar();
}
const imgs = () => [...host.querySelectorAll("img")];
const pathsPedidos = () => chamadas.map((c) => c.path);

describe("FotoPorCorSecao — a capa de reserva por cor passa por useFotoUrl (PDF = imagem-irmã)", () => {
  it("cor SEM foto + capa em PDF com irmã: assina a irmã (<pdf>.jpg) no bucket modelos e NUNCA o PDF cru", async () => {
    VARIANTES = [cor(null)];
    ASSINAVEL.add("t/fc1-croqui.pdf.jpg");
    await montar("t/fc1-croqui.pdf");
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/t/fc1-croqui.pdf.jpg"]);
    expect(pathsPedidos()).toContain("t/fc1-croqui.pdf.jpg");
    expect(pathsPedidos()).not.toContain("t/fc1-croqui.pdf");
    expect(host.textContent).toContain("Usando a capa do modelo");
  });

  it("cor SEM foto + capa em PDF SEM irmã: placeholder (nenhuma <img>, o PDF cru não é pedido) — não cai para outra foto", async () => {
    VARIANTES = [cor(null)];
    await montar("t/fc2-desenho.pdf"); // a irmã não existe no Storage
    expect(imgs()).toHaveLength(0);
    expect(host.querySelector("svg")).not.toBeNull(); // o ícone de sem foto
    expect(pathsPedidos()).toEqual(["t/fc2-desenho.pdf.jpg"]);
  });

  it("cor SEM foto + capa em imagem comum: assina a capa como sempre", async () => {
    VARIANTES = [cor(null)];
    ASSINAVEL.add("t/fc3-capa.jpg");
    await montar("t/fc3-capa.jpg");
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/t/fc3-capa.jpg"]);
  });

  it("cor COM foto própria: a da cor vence a capa (a capa nem é assinada) — a exceção (i) do desenho", async () => {
    VARIANTES = [cor("variante-fotos/m-1/fc4-cor.jpg")];
    ASSINAVEL.add("variante-fotos/m-1/fc4-cor.jpg");
    ASSINAVEL.add("t/fc4-capa.jpg");
    await montar("t/fc4-capa.jpg");
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["https://assinada.test/modelos/variante-fotos/m-1/fc4-cor.jpg"]);
    expect(pathsPedidos()).not.toContain("t/fc4-capa.jpg");
    expect(host.textContent).toContain("Foto da cor");
  });

  it("sem capa e sem foto da cor: placeholder, nada é pedido ao Storage", async () => {
    VARIANTES = [cor(null)];
    await montar(null);
    expect(imgs()).toHaveLength(0);
    expect(pathsPedidos()).toEqual([]);
  });

  it("[fonte] a miniatura usa `useFotoUrl(fotoPath ?? capaPath)`; o hook antigo (`useSignedUrlBucket`) saiu do arquivo", () => {
    const src = readFileSync(join(process.cwd(), "src/components/planejamento/planejamento-detail/FotoPorCorSecao.tsx"), "utf8");
    expect(src).toContain("useFotoUrl(fotoPath ?? capaPath)");
    expect(src).not.toContain("useSignedUrlBucket");
    expect(src).toContain('import { uploadFile } from "@/components/planejamento/modelo-shared"');
  });
});
