// E1 — delta da sobra (§13.3), D4: a FOTO do diálogo de confirmação pela hierarquia do dono (16/dez): modelo > croqui > desenho técnico > referência.
// ⚠️ A ordem é a do DONO — NÃO a do `EditarMixDialog`/`ModeloResumoFoto` (foto → desenho técnico → croqui → referência): aqui o CROQUI vem antes do desenho técnico.
import { describe, it, expect } from "vitest";
import { fotoPrincipal } from "@/lib/foto-principal";

describe("fotoPrincipal — modelo > croqui > desenho técnico > referência", () => {
  const todas = { fotos_modelo: ["t/mod1.jpg", "t/mod2.jpg"], croqui_url: "t/croqui.jpg", desenho_tecnico_url: "t/desenho.jpg", fotos_referencia: ["t/ref1.jpg"] };

  it("as 4 posições, uma por vez (tirando a de cima a cada passo)", () => {
    expect(fotoPrincipal(todas)).toBe("t/mod1.jpg");
    expect(fotoPrincipal({ ...todas, fotos_modelo: [] })).toBe("t/croqui.jpg");
    expect(fotoPrincipal({ ...todas, fotos_modelo: [], croqui_url: null })).toBe("t/desenho.jpg");
    expect(fotoPrincipal({ ...todas, fotos_modelo: [], croqui_url: null, desenho_tecnico_url: null })).toBe("t/ref1.jpg");
    expect(fotoPrincipal({ ...todas, fotos_modelo: [], croqui_url: null, desenho_tecnico_url: null, fotos_referencia: [] })).toBeNull();
  });

  it("o croqui vem ANTES do desenho técnico (a ordem do dono)", () => {
    expect(fotoPrincipal({ croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg" })).toBe("c.jpg");
    expect(fotoPrincipal({ desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("d.jpg");
  });

  it("vazio, só espaços, nulo e ausente pulam para a próxima posição", () => {
    expect(fotoPrincipal({ fotos_modelo: ["", "  "], croqui_url: "   ", desenho_tecnico_url: "", fotos_referencia: [" r.jpg "] })).toBe("r.jpg");
    expect(fotoPrincipal({ fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null })).toBeNull();
    expect(fotoPrincipal({})).toBeNull();
  });

  it("nas listas vale a 1ª foto NÃO vazia (um buraco no [0] não esconde a seguinte)", () => {
    expect(fotoPrincipal({ fotos_modelo: ["", "t/mod2.jpg"], croqui_url: "t/croqui.jpg" })).toBe("t/mod2.jpg");
    expect(fotoPrincipal({ fotos_referencia: [null as unknown as string, "t/ref2.jpg"] })).toBe("t/ref2.jpg");
  });

  it("devolve o caminho aparado e não quebra com tipo torto (texto onde se esperava lista)", () => {
    expect(fotoPrincipal({ croqui_url: "  t/croqui.jpg  " })).toBe("t/croqui.jpg");
    expect(fotoPrincipal({ fotos_modelo: "t/solta.jpg" as unknown as string[] })).toBeNull();
    expect(fotoPrincipal({ fotos_modelo: [42 as unknown as string], croqui_url: "c.jpg" })).toBe("c.jpg");
  });
});
