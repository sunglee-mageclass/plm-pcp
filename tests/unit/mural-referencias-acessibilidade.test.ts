// Mural — revisão final (12B M2): o que o leitor de tela diz ao ordenar as fotos de referência pelo teclado é PORTUGUÊS e fala da POSIÇÃO ("foto 2 de 7"), nunca do caminho do arquivo nem da chave interna ("nova:3"),
// que era o que o `dnd-kit` lia em inglês. Puro: `@/lib/mural/referencias-acessibilidade`.
import { describe, expect, it } from "vitest";
import { INSTRUCOES_DAS_FOTOS, anunciosDasFotos } from "@/lib/mural/referencias-acessibilidade";

const ORDEM = ["loja/mural/c1/a.webp", "nova:3", "loja/mural/c1/c.webp"];
const a = anunciosDasFotos(ORDEM);

describe("as instruções e os avisos das fotos, em português e pela posição", () => {
  it("as instruções dizem como pegar, mover, soltar e cancelar", () => {
    expect(INSTRUCOES_DAS_FOTOS).toContain("barra de espaço");
    expect(INSTRUCOES_DAS_FOTOS).toContain("setas");
    expect(INSTRUCOES_DAS_FOTOS).toContain("Esc");
    expect(INSTRUCOES_DAS_FOTOS).not.toMatch(/draggable|space bar|escape/i);
  });

  it("pegar, passar por cima, soltar e cancelar falam 'foto N de M' e a posição de destino", () => {
    expect(a.onDragStart({ active: { id: "nova:3" } })).toBe("Pegou a foto 2 de 3.");
    expect(a.onDragOver({ active: { id: "nova:3" }, over: { id: "loja/mural/c1/c.webp" } })).toBe("A foto 2 de 3 passou para a posição 3 de 3.");
    expect(a.onDragOver({ active: { id: "nova:3" }, over: null })).toBe("A foto 2 de 3 saiu da grade.");
    expect(a.onDragEnd({ active: { id: "nova:3" }, over: { id: "loja/mural/c1/a.webp" } })).toBe("Soltou a foto na posição 1 de 3.");
    expect(a.onDragEnd({ active: { id: "nova:3" }, over: null })).toBe("Soltou fora da grade: a foto 2 de 3 ficou onde estava.");
    expect(a.onDragCancel({ active: { id: "loja/mural/c1/a.webp" }, over: null })).toBe("Movimento cancelado: a foto 1 de 3 ficou onde estava.");
  });

  it("nenhum aviso deixa escapar o caminho do arquivo nem a chave interna", () => {
    const frases = [
      a.onDragStart({ active: { id: "nova:3" } }),
      a.onDragOver({ active: { id: "nova:3" }, over: { id: "loja/mural/c1/c.webp" } }),
      a.onDragEnd({ active: { id: "loja/mural/c1/a.webp" }, over: { id: "nova:3" } }),
      a.onDragCancel({ active: { id: "nova:3" }, over: null }),
    ];
    for (const f of frases) {
      expect(f).not.toMatch(/nova:|loja\/|\.webp|draggable|droppable/i);
    }
  });

  it("item que não está na ordem (a grade mudou no meio): fala só 'a foto', sem número inventado", () => {
    expect(a.onDragStart({ active: { id: "sumiu" } })).toBe("Pegou a foto.");
    expect(a.onDragCancel({ active: { id: "sumiu" }, over: null })).toBe("Movimento cancelado: a foto ficou onde estava.");
  });
});
