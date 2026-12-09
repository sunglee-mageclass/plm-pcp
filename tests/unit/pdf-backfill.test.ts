import { test, expect, vi } from "vitest";
import {
  pdfsSemIrma,
  coletarPdfs,
  dirDoPath,
  listarIrmasExistentes,
  rodarBackfill,
  type AlvoBackfill,
} from "@/lib/pdf-backfill";

test("retorna so os PDFs sem irma; ignora nao-PDF e ja convertidos", () => {
  const paths = ["t/a.pdf", "t/b.pdf", "t/c.jpg"];
  const irmas = new Set(["t/a.pdf.jpg"]);
  expect(pdfsSemIrma(paths, irmas)).toEqual(["t/b.pdf"]);
});

test("pdfsSemIrma: a propria irma (.pdf.jpg) nao e PDF e nunca entra", () => {
  expect(pdfsSemIrma(["t/a.pdf.jpg"], new Set())).toEqual([]);
});

test("coletarPdfs: junta listas, tira null/vazio/nao-PDF e duplicados", () => {
  expect(coletarPdfs([["t/a.pdf", "t/x.jpg", "t/a.pdf"], null, undefined, ["t/b.PDF", ""]])).toEqual([
    "t/a.pdf",
    "t/b.PDF",
  ]);
});

test("dirDoPath: pasta do arquivo (sem query)", () => {
  expect(dirDoPath("t/etq/uuid-a.pdf")).toBe("t/etq");
  expect(dirDoPath("t/etq/uuid-a.pdf?x=1")).toBe("t/etq");
  expect(dirDoPath("a.pdf")).toBe("");
});

test("listarIrmasExistentes: 1 list por pasta distinta, paginando; monta o Set com path completo", async () => {
  const listar = vi.fn(async (_b: string, dir: string, offset: number) => {
    if (dir === "t/etq") return offset === 0 ? ["a.pdf", "a.pdf.jpg"] : [];
    return [];
  });
  const set = await listarIrmasExistentes("oc-tecido", ["t/etq/a.pdf", "t/etq/b.pdf", "t/foto/c.pdf"], listar, 2);
  expect(set.has("t/etq/a.pdf.jpg")).toBe(true);
  expect(set.has("t/etq/b.pdf.jpg")).toBe(false);
  // t/etq: pagina cheia (2 itens, tamanho 2) -> pede a proxima; t/foto: 1 chamada
  expect(listar).toHaveBeenCalledTimes(3);
});

function deps(over: Partial<Parameters<typeof rodarBackfill>[1]> = {}) {
  return {
    listar: vi.fn(async () => [] as string[]),
    baixar: vi.fn(async () => new Blob(["pdf"])),
    converter: vi.fn(async () => new File(["jpg"], "x.jpg", { type: "image/jpeg" })),
    subir: vi.fn(async () => undefined),
    ...over,
  };
}
const alvos: AlvoBackfill[] = [
  { bucket: "oc-tecido", path: "t/etq/a.pdf" },
  { bucket: "modelos", path: "t/fotos/b.pdf" },
];

test("rodarBackfill: converte e sobe so o que falta, com upsert da irma", async () => {
  const d = deps();
  const r = await rodarBackfill(alvos, d);
  expect(r).toMatchObject({ total: 2, feitos: 2, jaTinham: 0, falhas: [] });
  expect(d.subir).toHaveBeenCalledWith("oc-tecido", "t/etq/a.pdf.jpg", expect.any(File));
  expect(d.subir).toHaveBeenCalledWith("modelos", "t/fotos/b.pdf.jpg", expect.any(File));
});

test("rodarBackfill idempotente: irma ja existe -> nada baixado, convertido nem subido", async () => {
  const d = deps({
    listar: vi.fn(async (_b: string, dir: string) => (dir === "t/etq" ? ["a.pdf", "a.pdf.jpg"] : ["b.pdf", "b.pdf.jpg"])),
  });
  const r = await rodarBackfill(alvos, d);
  expect(r).toMatchObject({ total: 2, feitos: 0, jaTinham: 2, falhas: [] });
  expect(d.baixar).not.toHaveBeenCalled();
  expect(d.converter).not.toHaveBeenCalled();
  expect(d.subir).not.toHaveBeenCalled();
});

test("rodarBackfill tolerante: um que falha (conversao null / throw) nao derruba os outros", async () => {
  const converter = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(new File(["j"], "x.jpg"));
  const d = deps({ converter });
  const r = await rodarBackfill(alvos, d);
  expect(r.feitos).toBe(1);
  expect(r.falhas).toHaveLength(1);
  expect(r.falhas[0]).toMatchObject({ path: "t/etq/a.pdf" });

  const d2 = deps({ baixar: vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(new Blob(["x"])) });
  const r2 = await rodarBackfill(alvos, d2);
  expect(r2.feitos).toBe(1);
  expect(r2.falhas[0].motivo).toMatch(/boom/);
});

test("rodarBackfill: falha ao listar a pasta marca os PDFs dela como falha (sem derrubar a outra pasta)", async () => {
  const listar = vi.fn(async (_b: string, dir: string) => {
    if (dir === "t/etq") throw new Error("sem acesso");
    return [] as string[];
  });
  const r = await rodarBackfill(alvos, deps({ listar }));
  expect(r.feitos).toBe(1);
  expect(r.falhas).toHaveLength(1);
  expect(r.falhas[0].path).toBe("t/etq/a.pdf");
});

test("rodarBackfill reporta progresso a cada item", async () => {
  const prog = vi.fn();
  await rodarBackfill(alvos, deps(), prog);
  expect(prog).toHaveBeenCalled();
  expect(prog.mock.calls.at(-1)![0]).toMatchObject({ processados: 2, total: 2 });
});
