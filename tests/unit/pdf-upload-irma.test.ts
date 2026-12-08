import { test, expect, vi } from "vitest";
import { subirComIrmaSePdf } from "@/lib/pdf-para-imagem";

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

test("falha do storage na irma nunca propaga", async () => {
  const fake = { storage: { from: () => { throw new Error("boom"); } } } as any;
  await expect(
    subirComIrmaSePdf("oc-tecido", "t/x/abc-nome.pdf", new File([], "n.pdf"), fake),
  ).resolves.toBeUndefined();
});
