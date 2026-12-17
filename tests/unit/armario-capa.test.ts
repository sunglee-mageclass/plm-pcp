// Hierarquia de foto · T3 — a CAPA de um item do Armário é a foto principal do modelo pela hierarquia do dono (modelo > croqui > desenho técnico > referência);
// a foto da COR (`modelo_variante_fotos`) continua vencendo (exceção (i) do desenho). Helper PURO em `src/lib/armario/capa.ts`; arquivo próprio porque o
// `armario-montagem.test.ts` tem 13 vermelhos pré-existentes (useAuth) e não é lugar de caso novo (Ruling F5).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { capaDoModelo, fotoDoItemArmario } from "@/lib/armario/capa";

describe("capaDoModelo — a capa do produto no Armário", () => {
  it("modelo só com croqui: a capa é o croqui (antes ficava sem foto ou com o desenho técnico)", () => {
    expect(capaDoModelo({ croqui_url: "croqui.jpg" })).toBe("croqui.jpg");
    expect(capaDoModelo({ croqui_url: "croqui.jpg", desenho_tecnico_url: "desenho.jpg" })).toBe("croqui.jpg");
  });
  it("a ordem inteira: foto do modelo > croqui > desenho técnico > referência", () => {
    const tudo = { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] };
    expect(capaDoModelo(tudo)).toBe("m.jpg");
    expect(capaDoModelo({ ...tudo, fotos_modelo: [] })).toBe("c.jpg");
    expect(capaDoModelo({ ...tudo, fotos_modelo: [], croqui_url: null })).toBe("d.jpg");
    expect(capaDoModelo({ ...tudo, fotos_modelo: [], croqui_url: null, desenho_tecnico_url: "" })).toBe("r.jpg");
  });
  it("vazio, espaços ou modelo ausente (produto removido) = sem capa (null), sem quebrar", () => {
    expect(capaDoModelo({ fotos_modelo: ["", "  "], croqui_url: "  ", desenho_tecnico_url: null, fotos_referencia: [] })).toBeNull();
    expect(capaDoModelo({ fotos_modelo: ["", "b.jpg"] })).toBe("b.jpg"); // a 1ª NÃO vazia, não só o índice 0
    expect(capaDoModelo(null)).toBeNull();
    expect(capaDoModelo(undefined)).toBeNull();
    expect(capaDoModelo({})).toBeNull();
  });
});

describe("fotoDoItemArmario — coalesce(foto da cor, capa do modelo)", () => {
  const modelo = { croqui_url: "croqui.jpg", desenho_tecnico_url: "desenho.jpg" };
  it("cor SEM foto própria: a capa do modelo pela hierarquia (modelo só com croqui → o croqui)", () => {
    expect(fotoDoItemArmario(undefined, modelo)).toBe("croqui.jpg");
    expect(fotoDoItemArmario(null, modelo)).toBe("croqui.jpg");
    expect(fotoDoItemArmario("", modelo)).toBe("croqui.jpg");
    expect(fotoDoItemArmario("   ", modelo)).toBe("croqui.jpg");
  });
  it("cor COM foto própria: a foto da cor vence a capa (exceção do dono — a foto por cor não muda)", () => {
    expect(fotoDoItemArmario("cor-azul.jpg", { fotos_modelo: ["m.jpg"], ...modelo })).toBe("cor-azul.jpg");
  });
  it("sem foto da cor e sem capa: null", () => {
    expect(fotoDoItemArmario(undefined, {})).toBeNull();
    expect(fotoDoItemArmario(undefined, null)).toBeNull();
  });
});

describe("ArmarioMontagem — a fiação (asserções de fonte)", () => {
  const src = readFileSync("src/components/armario/ArmarioMontagem.tsx", "utf8");
  it("o select do modelo pede as 4 colunas (fotos_referencia após croqui_url) e a foto do item sai do helper — a foto da cor segue por `fotosVariante.get(...)`", () => {
    const select = src.match(/modelos\(([^)]*)\)/)?.[1] ?? "";
    expect(select, "select do embed `modelos(...)`").toContain("fotos_modelo");
    expect(select).toContain("desenho_tecnico_url");
    expect(select).toContain("croqui_url, fotos_referencia");
    expect(src).toMatch(/fotoDoItemArmario\(\s*fotosVariante\.get\(chaveVariante\(r\)\)\s*,\s*mo\s*\)/);
    expect(src).not.toMatch(/mo\.fotos_modelo/);
    expect(src).not.toMatch(/mo\.(desenho_tecnico_url|croqui_url)/);
  });
});
