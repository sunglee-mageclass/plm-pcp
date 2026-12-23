import { describe, expect, it } from "vitest";
import { linksExtrasVisiveis, LINKS_EXTRAS, PAGE_URLS } from "@/lib/nav";

describe("Mural — item de menu na chave própria (criacao_mural)", () => {
  it("Mural aparece para quem vê o Mural e some para quem só vê o Planejamento ou não vê nada", () => {
    expect(linksExtrasVisiveis("criacao", (k) => k === "criacao_mural").map((l) => l.url)).toEqual(["/criacao/mural"]);
    expect(linksExtrasVisiveis("criacao", (k) => k === "criacao_planejamento")).toEqual([]);
    expect(linksExtrasVisiveis("criacao", () => false)).toEqual([]);
    expect(linksExtrasVisiveis("pcp", () => true)).toEqual([]);
  });
  it("o Mural é página do catálogo (criacao_mural), mas não tem URL em PAGE_URLS: o link vem só de LINKS_EXTRAS", () => {
    expect(Object.keys(PAGE_URLS)).not.toContain("criacao_mural");
    expect(LINKS_EXTRAS[0].pageKey).toBe("criacao_mural");
  });
});
