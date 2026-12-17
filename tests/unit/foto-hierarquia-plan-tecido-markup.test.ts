// Hierarquia de foto · T3 — Plan. Tecido (vaga/mix/sobra) e Markup Avançado passam pela fonte única (`src/lib/foto-principal.ts`).
// O anti-drift (`foto-hierarquia-antidrift.test.ts`) pega a escolha à mão; aqui: o comportamento do Markup e a FIAÇÃO (asserção de fonte, como o resto do Plan. Tecido)
// do card, do Mix e do diálogo da sobra.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fotoDoModelo, type ModeloCombo } from "@/components/cadastro/markup/markup-data";

const ler = (p: string) => readFileSync(p, "utf8");
const combo = (c: Partial<ModeloCombo>): ModeloCombo => ({ id: "m1", nome: "Vestido", custo: null, preco: null, fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, ...c });

describe("Markup — fotoDoModelo (a RPC `_markup_matriz_core` devolve só 3 caminhos; sem `fotos_referencia` — residual do desenho §3.2)", () => {
  it("modelo > croqui > desenho técnico", () => {
    expect(fotoDoModelo(combo({ fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg" }))).toBe("m.jpg");
    expect(fotoDoModelo(combo({ croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg" }))).toBe("c.jpg");
    expect(fotoDoModelo(combo({ desenho_tecnico_url: "d.jpg" }))).toBe("d.jpg");
    expect(fotoDoModelo(combo({}))).toBeNull();
  });
  it("a 1ª foto NÃO vazia da lista do modelo e vazio/espaços pulam para a próxima (antes só o índice 0 contava)", () => {
    expect(fotoDoModelo(combo({ fotos_modelo: ["", "  ", "b.jpg"], croqui_url: "c.jpg" }))).toBe("b.jpg");
    expect(fotoDoModelo(combo({ fotos_modelo: [""], croqui_url: "  ", desenho_tecnico_url: "d.jpg" }))).toBe("d.jpg");
  });
  it("se a RPC passar a devolver `fotos_referencia`, a referência vira o último recurso (vem da mesma fonte única)", () => {
    expect(fotoDoModelo({ ...combo({}), fotos_referencia: ["r.jpg"] } as ModeloCombo)).toBe("r.jpg");
  });
});

describe("Plan. Tecido — a fiação da foto pela fonte única (asserções de fonte)", () => {
  it("ModelCard: a miniatura e a do diálogo de distribuição = `slot.thumb_path ?? fontesDaVaga(slot, null)` (a referência da vaga só sem card) — nenhuma `referencia_paths?.[0]` à mão", () => {
    const src = ler("src/components/plan-tecido/ModelCard.tsx");
    expect(src).toContain('from "@/lib/foto-principal"');
    expect(src.match(/slot\.thumb_path \?\? fontesDaVaga\(slot, null\)/g)?.length, "os 2 pontos (thumbPath do diálogo + ModeloThumb do header)").toBe(2);
    expect(src).not.toContain("referencia_paths?.[0]");
  });
  it("EditarMixDialog: `fotoFontes` some; as 2 miniaturas recebem `fonte={m}` (as 4 colunas que o select já pede)", () => {
    const src = ler("src/components/plan-tecido/EditarMixDialog.tsx");
    expect(src).not.toContain("fotoFontes");
    expect(src.match(/<ModeloResumoFoto fonte=\{m\}/g)?.length).toBe(2);
    expect(src).not.toContain("fontes=");
    const select = src.match(/\.select\("(id, nome, ref[^"]*)"\)/)?.[1] ?? "";
    for (const c of ["fotos_modelo", "desenho_tecnico_url", "croqui_url", "fotos_referencia"]) expect(select, `select do Mix sem ${c}`).toContain(c);
  });
  it("PlanTecidoSheet: `fotoDoSlotSobra` = `fontesDaVaga(slot, modelo do banco)` — com card a hierarquia do card, sem card a referência da vaga", () => {
    const src = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
    const i = src.indexOf("const fotoDoSlotSobra");
    expect(i).toBeGreaterThan(0);
    const bloco = src.slice(i, src.indexOf("};", i) + 2);
    expect(bloco).toContain("fontesDaVaga(slot,");
    expect(bloco).not.toContain("fotoPrincipal(");
  });
  it("modelos-reais: o `thumb_path` do card vem de `fotoPrincipal` com as 4 colunas CRUAS — nada de escolha à mão", () => {
    const src = ler("src/lib/plan-tecido/modelos-reais.ts");
    expect(src).toMatch(/thumb_path:\s*fotoPrincipal\(\{\s*fotos_modelo: m\.fotos_modelo, croqui_url: m\.croqui_url, desenho_tecnico_url: m\.desenho_tecnico_url, fotos_referencia: m\.fotos_referencia\s*\}\)/);
    expect(src).not.toMatch(/m\.fotos_modelo\[0\]|m\.fotos_referencia\[0\]/);
  });
  it("engine: o seed VIVO vence o thumb do SQL salvo (`slot.thumb_path ?? saved.thumb_path`)", () => {
    const src = ler("src/lib/plan-tecido/engine.ts");
    expect(src).toContain("thumb_path: slot.thumb_path ?? saved.thumb_path,");
    expect(src).not.toContain("thumb_path: saved.thumb_path ?? slot.thumb_path");
  });
  it("o `thumb_path` NUNCA é gravado pelo Salvar (é derivado em toda leitura — o SQL e o seed o recalculam)", () => {
    const src = ler("src/lib/plan-tecido/salvar-cards.ts");
    expect(src).not.toMatch(/thumb_path/);
  });
});
