// Importar fotos por cor — quem vê a aba "Fotos por cor" no Importar Dados (`podeImportarFotosCor`, puro).
// A gravação chama `modelo_variante_foto_salvar`: o servidor exige Criação ligada e editar o Planejamento OU o
// Desenvolvimento; a tela só mostra a aba a quem passa também pela página Importar (editar).
import { describe, it, expect } from "vitest";
import { podeImportarFotosCor } from "@/lib/import/oferta";

type Entrada = Parameters<typeof podeImportarFotosCor>[0];

const base: Entrada = {
  criacao: true,
  editarImportar: true,
  editarPlanejamento: true,
  editarDesenvolvimento: false,
};

describe("podeImportarFotosCor", () => {
  it("tabela-verdade: as 16 combinações das 4 permissões", () => {
    const esperado = (e: Entrada) =>
      e.criacao && e.editarImportar && (e.editarPlanejamento || e.editarDesenvolvimento);
    let verdadeiras = 0;
    for (let mascara = 0; mascara < 16; mascara++) {
      const e: Entrada = {
        criacao: (mascara & 1) !== 0,
        editarImportar: (mascara & 2) !== 0,
        editarPlanejamento: (mascara & 4) !== 0,
        editarDesenvolvimento: (mascara & 8) !== 0,
      };
      expect(podeImportarFotosCor(e), JSON.stringify(e)).toBe(esperado(e));
      if (podeImportarFotosCor(e)) verdadeiras++;
    }
    // criacao e editarImportar ligados (4 combinações das outras duas) menos a que não edita nenhum card = 3 verdadeiras.
    expect(verdadeiras).toBe(3);
  });

  it("só o Planejamento OU só o Desenvolvimento bastam (o OU do servidor)", () => {
    expect(
      podeImportarFotosCor({ ...base, editarPlanejamento: true, editarDesenvolvimento: false }),
    ).toBe(true);
    expect(
      podeImportarFotosCor({ ...base, editarPlanejamento: false, editarDesenvolvimento: true }),
    ).toBe(true);
    expect(
      podeImportarFotosCor({ ...base, editarPlanejamento: true, editarDesenvolvimento: true }),
    ).toBe(true);
  });

  it("sem editar nenhum dos dois cards, não oferece", () => {
    expect(
      podeImportarFotosCor({ ...base, editarPlanejamento: false, editarDesenvolvimento: false }),
    ).toBe(false);
  });

  it("sem o módulo Criação, não oferece (mesmo com todas as permissões)", () => {
    expect(
      podeImportarFotosCor({
        criacao: false,
        editarImportar: true,
        editarPlanejamento: true,
        editarDesenvolvimento: true,
      }),
    ).toBe(false);
  });

  it("sem editar a página Importar, não oferece (mesmo com Criação e os dois cards)", () => {
    expect(
      podeImportarFotosCor({
        criacao: true,
        editarImportar: false,
        editarPlanejamento: true,
        editarDesenvolvimento: true,
      }),
    ).toBe(false);
  });
});
