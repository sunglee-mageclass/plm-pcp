import { describe, it, expect } from "vitest";
import { sugerirParecidos } from "@/lib/conjunto/sugestao";

const c = (id: string, nome: string) => ({ id, nome });

describe("sugerirParecidos", () => {
  it("'Conjunto Guipir Saia' sugere a Blusa acima do Vestido (mais tokens em comum primeiro)", () => {
    const r = sugerirParecidos("Conjunto Guipir Saia", [
      c("v", "Vestido Saia Guipir"),
      c("b", "Conjunto Guipir Blusa"),
    ]);
    expect(r.map((x) => x.id)).toEqual(["b", "v"]);
  });

  it("nome sem nenhum token em comum não entra", () => {
    const r = sugerirParecidos("Conjunto Guipir Saia", [c("x", "Calça Jeans Azul"), c("b", "Conjunto Guipir Blusa")]);
    expect(r.map((x) => x.id)).toEqual(["b"]);
  });

  it("ignora acento e caixa", () => {
    const r = sugerirParecidos("CONJUNTO GUIPIR", [c("a", "conjunto guípir blusa")]);
    expect(r.map((x) => x.id)).toEqual(["a"]);
  });

  it("tokens triviais (1 caractere, número puro) são ignorados", () => {
    const r = sugerirParecidos("Saia 2 e", [c("a", "Blusa 2 e"), c("b", "Saia Lisa")]);
    expect(r.map((x) => x.id)).toEqual(["b"]);
  });

  it("empate em tokens em comum: menor união (Jaccard maior) vem primeiro", () => {
    const r = sugerirParecidos("Conjunto Guipir", [c("longo", "Conjunto Guipir Blusa Manga Longa"), c("curto", "Conjunto Guipir Blusa")]);
    expect(r.map((x) => x.id)).toEqual(["curto", "longo"]);
  });

  it("lista vazia -> []; nome de referência vazio/trivial -> []", () => {
    expect(sugerirParecidos("Conjunto", [])).toEqual([]);
    expect(sugerirParecidos("  ", [c("a", "Conjunto")])).toEqual([]);
    expect(sugerirParecidos("1 a", [c("a", "1 a")])).toEqual([]);
  });

  it("não muta a lista de entrada", () => {
    const entrada = [c("v", "Vestido Saia Guipir"), c("b", "Conjunto Guipir Blusa")];
    const copia = [...entrada];
    sugerirParecidos("Conjunto Guipir Saia", entrada);
    expect(entrada).toEqual(copia);
  });
});
