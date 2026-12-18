import { test, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { subirComIrmaSePdf } from "@/lib/pdf-para-imagem";

// Stubs do pdf.js e da recompressão: permitem que a conversão "dê certo" em Node (com DOM/canvas
// falsos stubados dentro do teste), para a irmã REALMENTE chegar ao upload.
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      getPage: async () => ({
        getViewport: () => ({ width: 100, height: 100 }),
        render: () => ({ promise: Promise.resolve() }),
      }),
    }),
    destroy: async () => undefined,
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker.mjs" }));
vi.mock("@/lib/comprimir-imagem", () => ({ comprimirImagem: async (f: File) => f }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("nao gera irma para arquivo que nao e PDF", async () => {
  const up = vi.fn();
  const fake = { storage: { from: () => ({ upload: up }) } } as any;
  await subirComIrmaSePdf("modelos", "t/x/abc-foto.jpg", new File([], "foto.jpg"), fake);
  expect(up).not.toHaveBeenCalled(); // em Node converterPdfEmJpg=null de qualquer forma
});

test("para PDF em Node (sem DOM) nao sobe irma e nao lanca", async () => {
  const up = vi.fn();
  const fake = { storage: { from: () => ({ upload: up }) } } as any;
  await expect(
    subirComIrmaSePdf("oc-tecido", "t/x/abc-nome.pdf", new File([], "n.pdf"), fake),
  ).resolves.toBeUndefined();
  expect(up).not.toHaveBeenCalled();
});

test("falha do storage na irma nunca propaga (storage e REALMENTE atingido)", async () => {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({}),
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })),
  };
  // O vitest roda em modo SSR (import.meta.env.SSR=true) e o guard de build de pdf-para-imagem.ts encerra antes do
  // pdf.js: aqui simulamos o NAVEGADOR (SSR=false) para a conversão REALMENTE rodar.
  vi.stubEnv("SSR", false);
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("createImageBitmap", () => undefined);

  const from = vi.fn(() => {
    throw new Error("boom");
  });
  const fake = { storage: { from } } as any;
  await expect(
    subirComIrmaSePdf("oc-tecido", "t/x/abc-nome.pdf", new File([new Uint8Array([1])], "n.pdf"), fake),
  ).resolves.toBeUndefined();
  expect(from).toHaveBeenCalledWith("oc-tecido"); // provou: a conversão passou e o storage lançou
});

// Tarefa 6b (17/dez): croqui, desenho tecnico e foto de referencia do card sobem pelo MESMO `uploadFile` do Sheet do Planejamento (unico editor
// do card), que chama `subirComIrmaSePdf` logo depois do upload — a irma `<pdf>.jpg` nasce NA HORA, como a de `fotos_modelo`. So o backfill
// (`/admin/manutencao-pdf`) cobre os PDFs antigos. Guarda de FONTE: se alguem trocar um dos 3 uploads por upload cru, a irma deixa de nascer.
test("upload de croqui, desenho tecnico e referencia no Sheet passa por uploadFile, que gera a irma na hora", () => {
  const ler = (rel: string) => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");
  const sheet = ler("src/components/planejamento/PlanejamentoDetail.tsx");
  expect(sheet).toMatch(/const path = await uploadFile\(file, key\)/); // key = "fotos_modelo" | "fotos_referencia"
  expect(sheet).toContain('uploadFile(file, "desenho_tecnico")');
  expect(sheet).toContain('uploadFile(file, "croqui")');
  expect(sheet).toMatch(/uploadFile,[\s\S]*?from "@\/components\/planejamento\/modelo-shared"/);
  const shared = ler("src/components/planejamento/modelo-shared.ts");
  const corpo = shared.slice(shared.indexOf("export async function uploadFile"), shared.indexOf("export function useOpts"));
  expect(corpo).toContain("upload(path, file");
  expect(corpo).toContain("await subirComIrmaSePdf(BUCKET, path, file)");
});
