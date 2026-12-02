import { describe, it, expect } from "vitest";
import { primeiroNomeDoTipo, type LinhaEquipeFicha } from "@/components/producao/cad/ficha-equipe";

const L = (id: string, tipo: string, ordem: number, nome: string | null, over: Partial<LinhaEquipeFicha> = {}): LinhaEquipeFicha => ({
  id,
  tipo,
  ordem,
  created_at: "2026-12-02T10:00:00Z",
  colaborador_id: nome ? `c-${nome}` : null,
  colaboradores: nome ? { nome } : null,
  ...over,
});

describe("Ficha: 1º colaborador por tipo (filha modelo_colaboradores)", () => {
  it("2 modelistas: mostra o de MENOR ordem, mesmo vindo depois na lista", () => {
    const linhas = [L("b", "modelista", 5, "Bia"), L("a", "modelista", 2, "Ana")];
    expect(primeiroNomeDoTipo(linhas, "modelista")).toBe("Ana");
  });
  it("ignora rascunho sem pessoa (colaborador_id nulo), mesmo com a menor ordem", () => {
    const linhas = [L("r", "modelista", 0, null), L("a", "modelista", 3, "Ana")];
    expect(primeiroNomeDoTipo(linhas, "modelista")).toBe("Ana");
  });
  it("separa por tipo; piloteiro 1º por ordem", () => {
    const linhas = [L("m", "modelista", 0, "Ana"), L("p2", "piloteiro", 2, "Caio"), L("p1", "piloteiro", 1, "Duda")];
    expect(primeiroNomeDoTipo(linhas, "piloteiro")).toBe("Duda");
    expect(primeiroNomeDoTipo(linhas, "modelista")).toBe("Ana");
  });
  it("empate de ordem: created_at, depois id", () => {
    const linhas = [
      L("z", "modelista", 1, "Tarde", { created_at: "2026-12-02T11:00:00Z" }),
      L("y", "modelista", 1, "Cedo", { created_at: "2026-12-02T09:00:00Z" }),
    ];
    expect(primeiroNomeDoTipo(linhas, "modelista")).toBe("Cedo");
  });
  it("sem linha / sem tipo / null => null", () => {
    expect(primeiroNomeDoTipo([], "modelista")).toBeNull();
    expect(primeiroNomeDoTipo(undefined, "piloteiro")).toBeNull();
    expect(primeiroNomeDoTipo([L("a", "piloteiro", 1, "X")], "modelista")).toBeNull();
  });
});
