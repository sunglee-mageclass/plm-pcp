import { test, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  FONTES_BACKFILL,
  alvosDasFontes,
  pdfsSemIrma,
  coletarPdfs,
  dirDoPath,
  listarIrmasExistentes,
  resumirBackfill,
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

// Tarefa 6b (17/dez): croqui e desenho tecnico sao colunas de TEXTO unico (`modelos.croqui_url`/`desenho_tecnico_url`), nao lista.
test("coletarPdfs: coluna de TEXTO unico (croqui/desenho) tambem entra; vazio, nao-PDF e nao-string sao ignorados", () => {
  expect(coletarPdfs(["t/croqui/a.pdf"])).toEqual(["t/croqui/a.pdf"]);
  expect(coletarPdfs(["t/croqui/a.jpg", "", null, undefined, 7 as unknown as string, {} as unknown as string])).toEqual([]);
  // com query string (ehPdfPath tolera) — o path volta como veio, igual ao das listas
  expect(coletarPdfs(["t/desenho/x.pdf?v=1"])).toEqual(["t/desenho/x.pdf?v=1"]);
});

test("coletarPdfs: texto e lista misturados, na ordem de chegada e sem repetir", () => {
  expect(coletarPdfs([["t/a.pdf", "t/b.jpg"], "t/b.pdf", "t/a.pdf", null, ["t/c.PDF", "t/b.pdf"], "t/d.png"])).toEqual([
    "t/a.pdf",
    "t/b.pdf",
    "t/c.PDF",
  ]);
});

test("coletarPdfs: um TEXTO nunca e lido letra por letra (so lista e iterada)", () => {
  // o bug que a generalizacao evita: `for (const p of "t/a.pdf")` enxergaria 7 'paths' de 1 caractere
  expect(coletarPdfs(["t/a.pdf"])).toHaveLength(1);
  expect(coletarPdfs(["p"])).toEqual([]);
});

test("FONTES_BACKFILL: as 2 fontes antigas intactas + croqui, desenho tecnico e referencia (bucket modelos)", () => {
  expect(FONTES_BACKFILL.map((f) => [f.bucket, f.tabela, f.coluna])).toEqual([
    ["oc-tecido", "artigos", "etiqueta_lavagem_urls"],
    ["modelos", "modelos", "fotos_modelo"],
    ["modelos", "modelos", "croqui_url"],
    ["modelos", "modelos", "desenho_tecnico_url"],
    ["modelos", "modelos", "fotos_referencia"],
  ]);
  // rotulos distintos (a tela lista 1 linha por fonte) e os 2 antigos com o texto de sempre
  expect(new Set(FONTES_BACKFILL.map((f) => f.rotulo)).size).toBe(FONTES_BACKFILL.length);
  expect(FONTES_BACKFILL[0].rotulo).toBe("Etiqueta de lavagem (tecidos)");
  expect(FONTES_BACKFILL[1].rotulo).toBe("Fotos do modelo");
});

test("alvosDasFontes: 1 alvo por (bucket, path), sem repetir o mesmo PDF que aparece em 2 colunas", () => {
  expect(
    alvosDasFontes([
      { bucket: "modelos", rotulo: "Fotos do modelo", paths: ["t/x.pdf", "t/y.pdf"] },
      { bucket: "modelos", rotulo: "Croqui", paths: ["t/x.pdf"] },
      { bucket: "oc-tecido", rotulo: "Etiqueta", paths: ["t/x.pdf"] }, // mesmo path, OUTRO bucket: sao 2 arquivos
    ]),
  ).toEqual([
    { bucket: "modelos", path: "t/x.pdf" },
    { bucket: "modelos", path: "t/y.pdf" },
    { bucket: "oc-tecido", path: "t/x.pdf" },
  ]);
});

test("resumirBackfill: fontes de buckets DIFERENTES = a conta de antes (numeros por fonte e total)", async () => {
  const listar = vi.fn(async (_b: string, dir: string) => (dir === "t/etq" ? ["a.pdf", "a.pdf.jpg"] : []));
  const r = await resumirBackfill(
    [
      { bucket: "oc-tecido", rotulo: "Etiqueta", paths: ["t/etq/a.pdf", "t/etq/b.pdf"] },
      { bucket: "modelos", rotulo: "Fotos", paths: ["t/fotos/c.pdf"] },
    ],
    listar,
  );
  expect(r).toEqual({
    porFonte: [
      { rotulo: "Etiqueta", pdfs: 2, semIrma: 1, semListagem: 0 },
      { rotulo: "Fotos", pdfs: 1, semIrma: 1, semListagem: 0 },
    ],
    pdfs: 3,
    semIrma: 2,
  });
});

test("resumirBackfill: varias fontes no MESMO bucket nao se misturam e o total nao conta 2x o mesmo PDF", async () => {
  const listar = vi.fn(async (_b: string, dir: string) => (dir === "t/croqui" ? ["a.pdf", "a.pdf.jpg"] : []));
  const r = await resumirBackfill(
    [
      { bucket: "modelos", rotulo: "Fotos do modelo", paths: ["t/fotos_modelo/f.pdf"] },
      { bucket: "modelos", rotulo: "Croqui", paths: ["t/croqui/a.pdf", "t/divisa/x.pdf"] },
      { bucket: "modelos", rotulo: "Referencia", paths: ["t/divisa/x.pdf"] }, // o MESMO x.pdf do croqui
    ],
    listar,
  );
  expect(r.porFonte).toEqual([
    { rotulo: "Fotos do modelo", pdfs: 1, semIrma: 1, semListagem: 0 },
    { rotulo: "Croqui", pdfs: 2, semIrma: 1, semListagem: 0 }, // a.pdf ja tem irma; x.pdf nao
    { rotulo: "Referencia", pdfs: 1, semIrma: 1, semListagem: 0 },
  ]);
  // total = PDFs DISTINTOS (f, a, x) e a converter DISTINTOS (f, x) — o mesmo que o `rodarBackfill` vai fazer
  expect(r.pdfs).toBe(3);
  expect(r.semIrma).toBe(2);
  // 1 listagem por PASTA distinta do bucket (nao 1 por fonte)
  expect(listar).toHaveBeenCalledTimes(3);
});

test("resumirBackfill: pasta que nao lista vira 'semListagem' e fica FORA do 'a converter'", async () => {
  const listar = vi.fn(async (_b: string, dir: string) => {
    if (dir === "t/croqui") throw new Error("sem acesso");
    return [] as string[];
  });
  const r = await resumirBackfill(
    [
      { bucket: "modelos", rotulo: "Fotos do modelo", paths: ["t/fotos_modelo/f.pdf"] },
      { bucket: "modelos", rotulo: "Croqui", paths: ["t/croqui/a.pdf"] },
    ],
    listar,
  );
  expect(r.porFonte).toEqual([
    { rotulo: "Fotos do modelo", pdfs: 1, semIrma: 1, semListagem: 0 },
    { rotulo: "Croqui", pdfs: 1, semIrma: 0, semListagem: 1 },
  ]);
  expect(r).toMatchObject({ pdfs: 2, semIrma: 1 });
});

test("a pagina /admin/manutencao-pdf usa a lib (FONTES_BACKFILL + resumirBackfill) e nao conta por bucket", () => {
  const fonte = readFileSync(
    fileURLToPath(new URL("../../src/routes/_authenticated/admin/manutencao-pdf.tsx", import.meta.url)),
    "utf8",
  );
  expect(fonte).toContain("FONTES_BACKFILL");
  expect(fonte).toContain("resumirBackfill");
  // o filtro por bucket misturaria as 4 fontes que dividem o bucket `modelos`
  expect(fonte).not.toMatch(/a\.bucket === f\.bucket/);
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
