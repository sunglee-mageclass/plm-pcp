// Hierarquia de foto (17/dez, Deploy A) — a FONTE ÚNICA `src/lib/foto-principal.ts`: modelo > croqui > desenho técnico > referência (ordem do DONO, 16/dez).
// Nasceu no E1 (delta da sobra, D4) para o diálogo de confirmação; agora é a ordem de TODAS as telas/impressões — a ordem antiga do `EditarMixDialog`/`ModeloResumoFoto` (foto → desenho técnico → croqui) deixou de valer;
// `PENDENTES` de `foto-hierarquia-antidrift.test.ts` chegou VAZIA na T5 (todas as telas migraram). Integração/API/Exportar seguem só com a foto do modelo (decisão do dono, 17/dez; fora desta fonte).
import { describe, it, expect } from "vitest";
import { fotoPrincipal, fotosDoModelo, fonteParaCaminho, fontesDaVaga, fontesDeProduto, espelhoFotoDoModelo } from "@/lib/foto-principal";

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

describe("fonteParaCaminho — string = caminho já escolhido; objeto = aplica a hierarquia; nulo = null", () => {
  it("string vira o caminho aparado (vazio/espaços = null)", () => {
    expect(fonteParaCaminho("t/a.jpg")).toBe("t/a.jpg");
    expect(fonteParaCaminho("  t/a.jpg  ")).toBe("t/a.jpg");
    expect(fonteParaCaminho("")).toBeNull();
    expect(fonteParaCaminho("   ")).toBeNull();
  });
  it("objeto aplica fotoPrincipal (o croqui vence o desenho técnico)", () => {
    expect(fonteParaCaminho({ croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg" })).toBe("c.jpg");
    expect(fonteParaCaminho({ fotos_modelo: ["m.jpg"], croqui_url: "c.jpg" })).toBe("m.jpg");
    expect(fonteParaCaminho({})).toBeNull();
  });
  it("null/undefined = null (e tipo torto não quebra)", () => {
    expect(fonteParaCaminho(null)).toBeNull();
    expect(fonteParaCaminho(undefined)).toBeNull();
    expect(fonteParaCaminho(42 as unknown as string)).toBeNull();
  });
});

describe("fontesDeProduto — o PRÓPRIO produto (foto_url) vence; sem ele cai na hierarquia do espelho (PA/PI: card, picker e OC)", () => {
  it("foto_url do produto vence a do espelho", () => {
    expect(fontesDeProduto("p.jpg", { croqui_url: "c.jpg" })).toBe("p.jpg");
    expect(fontesDeProduto("p.jpg", { fotos_modelo: ["m.jpg"] })).toBe("p.jpg");
    expect(fontesDeProduto("  p.jpg  ", null)).toBe("p.jpg");
  });
  it("foto_url vazia/só espaços [RF-4] cai na hierarquia do espelho (não no placeholder)", () => {
    expect(fontesDeProduto("  ", { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto("", { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg" })).toBe("m.jpg");
    expect(fontesDeProduto(null, { desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("d.jpg");
    expect(fontesDeProduto(undefined, { fotos_referencia: ["r.jpg"] })).toBe("r.jpg");
  });
  it("sem foto_url e sem espelho = null (placeholder); espelho sem nenhuma foto = null", () => {
    expect(fontesDeProduto(null, null)).toBeNull();
    expect(fontesDeProduto(undefined, undefined)).toBeNull();
    expect(fontesDeProduto(null, {})).toBeNull();
  });
  it("tipo torto no foto_url (a coluna é `unknown` na borda) não quebra e cai no espelho", () => {
    expect(fontesDeProduto(42, { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto({}, { croqui_url: "c.jpg" })).toBe("c.jpg");
  });
  it("F4 — foto_url LEGADA no bucket antigo (`<loja>/produto-acabado/…`, oc-tecido) conta como AUSENTE: cai na hierarquia do espelho", () => {
    const legado = "11111111-2222-3333-4444-555555555555/produto-acabado/1700000000-foto.jpg";
    expect(fontesDeProduto(legado, { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto(legado, { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg" })).toBe("m.jpg");
    // sem espelho (os 14 PA da Ave Rara sem card) = placeholder: o objeto não existe em `modelos`, não adianta assinar
    expect(fontesDeProduto(legado, null)).toBeNull();
    expect(fontesDeProduto(`  ${legado}  `, { fotos_referencia: ["r.jpg"] })).toBe("r.jpg");
  });
  it("F4 — a foto NOVA do produto (`<loja>/fotos_modelo/…`, bucket modelos) segue valendo; a regra olha o segmento, não o nome do arquivo", () => {
    const nova = "11111111-2222-3333-4444-555555555555/fotos_modelo/1700000000-produto-acabado.jpg";
    expect(fontesDeProduto(nova, { croqui_url: "c.jpg" })).toBe(nova);
    expect(fontesDeProduto("t/produto-acabado.jpg", { croqui_url: "c.jpg" })).toBe("t/produto-acabado.jpg");
  });
  it("F10 — o card de Produto IMPORTADO também subiu no oc-tecido (`<loja>/produto-importado/…`, 4–15/set/2026, commit c28362fd → d826b54e): mesmo tratamento do F4", () => {
    const legado = "11111111-2222-3333-4444-555555555555/produto-importado/1700000000-foto.jpg";
    expect(fontesDeProduto(legado, { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto(legado, { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg" })).toBe("m.jpg");
    expect(fontesDeProduto(legado, null)).toBeNull();
    expect(fontesDeProduto(`  ${legado}  `, { fotos_referencia: ["r.jpg"] })).toBe("r.jpg");
  });
  it("F10 — a foto NOVA e o nome do arquivo `produto-importado.jpg` seguem valendo (a regra olha o SEGMENTO, não o nome)", () => {
    const nova = "11111111-2222-3333-4444-555555555555/fotos_modelo/1700000000-produto-importado.jpg";
    expect(fontesDeProduto(nova, { croqui_url: "c.jpg" })).toBe(nova);
    expect(fontesDeProduto("t/produto-importado.jpg", { croqui_url: "c.jpg" })).toBe("t/produto-importado.jpg");
    expect(fontesDeProduto("t/meu-produto-importado/x.jpg", { croqui_url: "c.jpg" })).toBe("t/meu-produto-importado/x.jpg");
  });
});

describe("espelhoFotoDoModelo — o espelho de foto do PA/PI (as 4 colunas do embed `modelo:modelo_id`); null = produto sem card", () => {
  it("sem card (embed nulo/ausente) = null", () => {
    expect(espelhoFotoDoModelo(null)).toBeNull();
    expect(espelhoFotoDoModelo(undefined)).toBeNull();
  });
  it("leva SÓ as 4 colunas de foto (o resto do embed — preço, kanban — não vai junto) e normaliza ausentes para null", () => {
    const embed = { preco_venda: 99, status_desenvolvimento: "x", fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] };
    expect(espelhoFotoDoModelo(embed)).toEqual({ fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] });
    expect(espelhoFotoDoModelo({})).toEqual({ fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null });
  });
  it("o espelho + fontesDeProduto = a mesma escolha da hierarquia (modelo > croqui > desenho técnico > referência) [RF-4]", () => {
    expect(fontesDeProduto(null, espelhoFotoDoModelo({ croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg" }))).toBe("c.jpg");
    expect(fontesDeProduto(null, espelhoFotoDoModelo({}))).toBeNull();
    expect(fontesDeProduto("  ", espelhoFotoDoModelo(null))).toBeNull();
  });
});

describe("fontesDaVaga — vaga do Plan. Tecido: COM card = hierarquia do card; SEM card = a referência da vaga", () => {
  it("sem card: a referência da vaga (1ª não vazia)", () => {
    expect(fontesDaVaga({ referencia_paths: ["r.jpg"] }, null)).toBe("r.jpg");
    expect(fontesDaVaga({ referencia_paths: ["", " r2.jpg "] }, undefined)).toBe("r2.jpg");
  });
  it("com card: a hierarquia do CARD; a referência da VAGA não entra", () => {
    expect(fontesDaVaga({ referencia_paths: ["r.jpg"] }, { desenho_tecnico_url: "d.jpg" })).toBe("d.jpg");
    expect(fontesDaVaga({ referencia_paths: ["r.jpg"] }, { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg" })).toBe("m.jpg");
    expect(fontesDaVaga({ referencia_paths: ["r.jpg"] }, { fotos_referencia: ["rc.jpg"] })).toBe("rc.jpg"); // a referência do CARD entra, a da vaga não
    expect(fontesDaVaga({ referencia_paths: ["r.jpg"] }, {})).toBeNull(); // card sem foto nenhuma = placeholder (não cai na referência da vaga)
  });
  it("sem nada = null", () => {
    expect(fontesDaVaga({}, null)).toBeNull();
    expect(fontesDaVaga({ referencia_paths: null }, null)).toBeNull();
    expect(fontesDaVaga({ referencia_paths: [] }, undefined)).toBeNull();
  });
});

describe("fotosDoModelo — TODAS as fotos do modelo (a Ficha Técnica imprime todas), sem as vazias", () => {
  it("devolve `fotos_modelo` na ordem, aparadas, sem vazio/só espaços/tipo torto", () => {
    expect(fotosDoModelo({ fotos_modelo: ["t/1.jpg", "t/2.jpg"] })).toEqual(["t/1.jpg", "t/2.jpg"]);
    expect(fotosDoModelo({ fotos_modelo: ["", " t/1.jpg ", "   ", "t/2.jpg", null as unknown as string, 7 as unknown as string] })).toEqual(["t/1.jpg", "t/2.jpg"]);
  });
  it("só olha `fotos_modelo`: croqui/desenho/referência não entram (quem quer UMA foto usa `fotoPrincipal`)", () => {
    expect(fotosDoModelo({ croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toEqual([]);
  });
  it("nulo, `undefined`, lista nula ou valor que não é lista = lista vazia (o modelo ainda carregando não quebra)", () => {
    expect(fotosDoModelo(null)).toEqual([]);
    expect(fotosDoModelo(undefined)).toEqual([]);
    expect(fotosDoModelo({ fotos_modelo: null })).toEqual([]);
    expect(fotosDoModelo({ fotos_modelo: "t/solta.jpg" as unknown as string[] })).toEqual([]);
  });
});
