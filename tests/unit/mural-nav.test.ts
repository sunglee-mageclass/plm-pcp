import { describe, expect, it } from "vitest";
import { linksExtrasVisiveis, LINKS_EXTRAS, PAGE_URLS } from "@/lib/nav";

describe("Mural — item de menu sem permissão própria", () => {
  it("Mural aparece para quem vê o Planejamento e some para quem não vê", () => {
    expect(linksExtrasVisiveis("criacao", (k) => k === "criacao_planejamento").map((l) => l.url)).toEqual(["/criacao/mural"]);
    expect(linksExtrasVisiveis("criacao", () => false)).toEqual([]);
    expect(linksExtrasVisiveis("pcp", () => true)).toEqual([]);
  });
  it("o Mural não cria chave de página", () => {
    expect(Object.keys(PAGE_URLS)).not.toContain("criacao_mural");
    expect(LINKS_EXTRAS[0].pageKey).toBe("criacao_planejamento");
  });
});
