import { test, expect } from "vitest";
import { ehPdfPath, caminhoImagemIrma, converterPdfEmJpg } from "@/lib/pdf-para-imagem";

test("ehPdfPath detecta .pdf e tolera query string", () => {
  expect(ehPdfPath("t/x/abc-nome.pdf")).toBe(true);
  expect(ehPdfPath("t/x/abc-nome.pdf?token=1")).toBe(true);
  expect(ehPdfPath("t/x/abc-nome.jpg")).toBe(false);
  expect(ehPdfPath("t/x/abc-nome.pdf.jpg")).toBe(false); // a irmã NÃO é PDF
});

test("caminhoImagemIrma anexa .jpg ao path base, sem query", () => {
  expect(caminhoImagemIrma("t/x/abc-nome.pdf")).toBe("t/x/abc-nome.pdf.jpg");
  expect(caminhoImagemIrma("t/x/abc-nome.pdf?token=1")).toBe("t/x/abc-nome.pdf.jpg");
});

test("converterPdfEmJpg retorna null sem DOM/canvas (Node)", async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "application/pdf" });
  await expect(converterPdfEmJpg(blob)).resolves.toBeNull();
});
