// Mural — Task 12C: a APARÊNCIA (cor de fundo, cor, fonte e tamanho do título) das faixas e dos painéis. Parte PURA: contraste (WCAG 2.x), limiar por tamanho e peso (D42), a regra das cores em par (D35), a paleta e o `<style>` (`cssDaAparencia`, D38).
// ⚠️ `.test.ts` (não `.tsx`): o `vitest.config.ts` só coleta `tests/**/*.test.ts`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  APARENCIA_PADRAO, FONTES_TITULO, PESO_PADRAO_TITULO, TAMANHOS_TITULO, aparenciaMudou, aparenciaVazia, chaveAparencia, contraste, contrasteBaixo,
  cssDaAparencia, escolherCor, limiarContraste, normalizarCor, tintaPara, tintaSuavePara, valoresDaAparencia, type AparenciaDoAlvo,
} from "@/lib/mural/aparencia";
import { PALETA_FUNDO, PALETA_TITULO, TINTA_CLARA, TINTA_ESCURA } from "@/lib/mural/aparencia-paleta";
import type { FonteTitulo, TamanhoTitulo, ValoresAparencia } from "@/lib/mural/tipos";

const COL = "11111111-2222-4333-8444-555555555555";
const SUB = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const v = (over: Partial<ValoresAparencia> = {}): ValoresAparencia => ({ ...APARENCIA_PADRAO, ...over });
const alvo = (over: Partial<AparenciaDoAlvo> = {}): AparenciaDoAlvo => ({ alvo: "painel", colecaoId: COL, subcolecaoId: SUB, ...APARENCIA_PADRAO, ...over });

describe("contraste (WCAG 2.x)", () => {
  it("preto no branco = 21; a ordem dos argumentos nao importa; cores iguais = 1", () => {
    expect(contraste("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contraste("#ffffff", "#000000")).toBeCloseTo(21, 1);
    expect(contraste("#1c2742", "#1c2742")).toBeCloseTo(1, 5);
  });
  it("nos limiares: no branco, #767676 passa de 4,5 e #777777 nao; #949494 passa de 3 e #959595 nao", () => {
    expect(contraste("#767676", "#ffffff")).toBeGreaterThan(4.5);   // 4,542
    expect(contraste("#777777", "#ffffff")).toBeLessThan(4.5);      // 4,478
    expect(contraste("#949494", "#ffffff")).toBeGreaterThan(3);     // 3,033
    expect(contraste("#959595", "#ffffff")).toBeLessThan(3);        // 2,995
  });
});

describe("limiar e aviso de contraste (D42)", () => {
  const vf = (fonteTitulo: FonteTitulo | null, tamanhoTitulo: TamanhoTitulo | null): ValoresAparencia => ({ corFundo: "#ffffff", corTitulo: "#000000", fonteTitulo, tamanhoTitulo });
  it("limiarContraste: faixa em qualquer tamanho = 3; painel P e M = 4.5; painel G e GG = 3; painel M com Caveat (700, 20 px) = 3", () => {
    expect(limiarContraste("faixa", vf(null, "P"))).toBe(3);
    expect(limiarContraste("faixa", vf(null, null))).toBe(3);
    expect(limiarContraste("painel", vf(null, null))).toBe(4.5);
    expect(limiarContraste("painel", vf("bebas", "P"))).toBe(4.5);
    expect(limiarContraste("painel", vf(null, "G"))).toBe(3);
    expect(limiarContraste("painel", vf(null, "GG"))).toBe(3);
    expect(limiarContraste("painel", vf("caveat", "M"))).toBe(3);
  });
  it("o peso usado e o da fonte; Outfit (peso nulo) usa o peso de hoje do alvo (painel 500: nao e 'grande' em 20 px)", () => {
    expect(limiarContraste("painel", vf("outfit", "M"))).toBe(4.5);
    expect(limiarContraste("painel", vf("figtree", "M"))).toBe(4.5);   // 600 < 700
    expect(limiarContraste("painel", vf("caveat", "P"))).toBe(4.5);    // 16 px: abaixo de 18,66 mesmo em negrito
  });
  it("contrasteBaixo: #777777 no branco avisa no painel M (4,48 < 4,5) e nao avisa na faixa M; #959595 avisa na faixa; sem cores = null", () => {
    expect(contrasteBaixo("painel", { corFundo: "#ffffff", corTitulo: "#777777", fonteTitulo: null, tamanhoTitulo: null })).toEqual({ razao: expect.closeTo(4.478, 2), limiar: 4.5 });
    expect(contrasteBaixo("faixa", { corFundo: "#ffffff", corTitulo: "#777777", fonteTitulo: null, tamanhoTitulo: null })).toBeNull();
    expect(contrasteBaixo("faixa", { corFundo: "#ffffff", corTitulo: "#959595", fonteTitulo: null, tamanhoTitulo: null })).not.toBeNull();
    expect(contrasteBaixo("painel", APARENCIA_PADRAO)).toBeNull();
    expect(contrasteBaixo("painel", v({ fonteTitulo: "playfair", tamanhoTitulo: "G" }))).toBeNull();   // só letra: sem cores escolhidas, nada a medir
  });
});

describe("tintaPara", () => {
  it("fundo escuro pede tinta clara e fundo claro pede tinta escura", () => {
    expect(tintaPara("#1c2742")).toBe(TINTA_CLARA);
    expect(tintaPara("#f5efe6")).toBe(TINTA_ESCURA);
  });
  it("o meio-tom (Terracota) tambem escolhe a de maior contraste", () => {
    const fundo = "#b5533c";
    const escolhida = tintaPara(fundo);
    const outra = escolhida === TINTA_CLARA ? TINTA_ESCURA : TINTA_CLARA;
    expect(contraste(fundo, escolhida)).toBeGreaterThanOrEqual(contraste(fundo, outra));
  });
});

describe("tintaSuavePara (Task 12C, correcao 1: o texto suave do painel tem que ler em QUALQUER fundo da paleta)", () => {
  // o texto fica direto sobre o fundo (11–12 px, nao e "grande"): vale o minimo de 4,5:1 (WCAG 1.4.3). `color-mix(in srgb, T 70%, transparent)` sobre o fundo F = 0,7·T + 0,3·F por canal.
  const canais = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const sobreOFundo = (tinta: string, fundo: string, alfa: number) => `#${canais(tinta).map((c, i) => Math.round(alfa * c + (1 - alfa) * canais(fundo)[i]).toString(16).padStart(2, "0")).join("")}`;
  /** A cor que a pessoa ENXERGA: o valor emitido (`#rrggbb`, ou `color-mix(in srgb,T N%,transparent)`) composto sobre o fundo. */
  const enxergada = (valor: string, fundo: string): string => {
    const m = valor.match(/^color-mix\(in srgb,(#[0-9a-f]{6}) (\d+)%,transparent\)$/);
    if (m) return sobreOFundo(m[1], fundo, Number(m[2]) / 100);
    expect(valor, "valor emitido: #rrggbb ou color-mix(in srgb,T N%,transparent)").toMatch(/^#[0-9a-f]{6}$/);
    return valor;
  };

  it.each(PALETA_FUNDO.map((c) => [c.nome, c.hex] as const))("%s: a tinta suave tem >= 4,5:1 contra o fundo", (_n, fundo) => {
    const razao = contraste(enxergada(tintaSuavePara(fundo), fundo), fundo);
    expect(razao, `${fundo}: ${razao.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });

  it("o teste enxerga o problema de antes: a tinta a 70% SOZINHA ficava abaixo de 4,5:1 no Terracota (3,24:1)", () => {
    const fundo = "#b5533c";
    const antes = contraste(sobreOFundo(tintaPara(fundo), fundo, 0.7), fundo);
    expect(antes).toBeLessThan(4.5);
  });

  it("a tinta CHEIA tem >= 4,5:1 em todos os fundos (e por isso basta como saida quando os 70% nao chegam)", () => {
    for (const c of PALETA_FUNDO) expect(contraste(tintaPara(c.hex), c.hex), c.nome).toBeGreaterThanOrEqual(4.5);
  });

  it("onde os 70% bastam, fica como era (color-mix a 70%); onde nao bastam (Terracota), sai a tinta cheia", () => {
    expect(tintaSuavePara("#1c2742")).toBe("color-mix(in srgb,#ffffff 70%,transparent)");
    expect(tintaSuavePara("#f5efe6")).toBe("color-mix(in srgb,#1a1a1a 70%,transparent)");
    expect(tintaSuavePara("#b5533c")).toBe(TINTA_CLARA);
  });

  it("o painel Terracota emite a tinta suave cheia no `<style>`", () => {
    expect(cssDaAparencia([alvo({ corFundo: "#b5533c", corTitulo: "#ffffff" })]))
      .toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-fundo:#b5533c;--mural-painel-titulo-cor:#ffffff;--mural-painel-tinta:#ffffff;--mural-painel-tinta-suave:#ffffff}`);
  });
});

describe("normalizarCor", () => {
  it("' #AABBCC ' vira '#aabbcc'; '#abc', 'red', 'rgb(0,0,0)', '#12345g', '#11223344' e '' viram null", () => {
    expect(normalizarCor(" #AABBCC ")).toBe("#aabbcc");
    expect(normalizarCor("#1c2742")).toBe("#1c2742");
    for (const ruim of ["#abc", "red", "rgb(0,0,0)", "#12345g", "#11223344", "", "   ", "1c2742", "#fff;} body{display:none"]) expect(normalizarCor(ruim)).toBeNull();
  });
});

describe("escolherCor: as duas cores andam em par (D35)", () => {
  it("fundo com titulo nulo poe a tinta de maior contraste; titulo com fundo nulo poe o Branco; Padrao em um zera os dois; com os dois escolhidos, mudar um nao mexe no outro", () => {
    expect(escolherCor(APARENCIA_PADRAO, "corFundo", "#1c2742")).toMatchObject({ corFundo: "#1c2742", corTitulo: "#ffffff" });
    expect(escolherCor(APARENCIA_PADRAO, "corFundo", "#f5efe6")).toMatchObject({ corFundo: "#f5efe6", corTitulo: TINTA_ESCURA });
    expect(escolherCor(APARENCIA_PADRAO, "corTitulo", "#6b1f33")).toMatchObject({ corFundo: "#ffffff", corTitulo: "#6b1f33" });
    expect(escolherCor({ ...APARENCIA_PADRAO, corFundo: "#1c2742", corTitulo: "#ffffff" }, "corTitulo", null)).toMatchObject({ corFundo: null, corTitulo: null });
    expect(escolherCor({ ...APARENCIA_PADRAO, corFundo: "#1c2742", corTitulo: "#ffffff" }, "corFundo", null)).toMatchObject({ corFundo: null, corTitulo: null });
    const dois = { ...APARENCIA_PADRAO, corFundo: "#1c2742", corTitulo: "#ffffff" };
    expect(escolherCor(dois, "corFundo", "#f5efe6")).toMatchObject({ corFundo: "#f5efe6", corTitulo: "#ffffff" });
    expect(escolherCor(dois, "corTitulo", "#6b1f33")).toMatchObject({ corFundo: "#1c2742", corTitulo: "#6b1f33" });
  });
  it("nao mexe na fonte nem no tamanho, e nao altera o objeto recebido", () => {
    const antes = v({ fonteTitulo: "bebas", tamanhoTitulo: "GG" });
    const copia = { ...antes };
    expect(escolherCor(antes, "corFundo", "#1c2742")).toMatchObject({ fonteTitulo: "bebas", tamanhoTitulo: "GG" });
    expect(antes).toEqual(copia);
  });
});

describe("cssDaAparencia (D38)", () => {
  it("faixa completa sai com as 5 variaveis da faixa e o seletor do alvo", () => {
    const css = cssDaAparencia([{ alvo: "faixa", colecaoId: COL, subcolecaoId: null, corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G" }]);
    expect(css).toBe(`[data-mural-ap="faixa:${COL}"]{--mural-faixa-fundo:#1c2742;--mural-faixa-titulo-cor:#ffffff;--mural-faixa-titulo-fonte:"Playfair Display", Georgia, serif;--mural-faixa-titulo-peso:600;--mural-faixa-titulo-tam:2.5rem}`);
  });
  it("painel com fundo leva a tinta derivada (tinta e tinta suave a 70%)", () => {
    const css = cssDaAparencia([alvo({ corFundo: "#1c2742", corTitulo: "#ffffff" })]);
    expect(css).toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-fundo:#1c2742;--mural-painel-titulo-cor:#ffffff;--mural-painel-tinta:#ffffff;--mural-painel-tinta-suave:color-mix(in srgb,#ffffff 70%,transparent)}`);
    const claro = cssDaAparencia([alvo({ corFundo: "#f5efe6", corTitulo: "#1a1a1a" })]);
    expect(claro).toContain("--mural-painel-tinta:#1a1a1a;--mural-painel-tinta-suave:color-mix(in srgb,#1a1a1a 70%,transparent)");
  });
  it("so a fonte = so a variavel da fonte (e o peso, se a fonte tem); Outfit nao escreve peso; so o tamanho = so o tamanho", () => {
    expect(cssDaAparencia([alvo({ fonteTitulo: "bebas" })])).toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-titulo-fonte:"Bebas Neue", Impact, sans-serif;--mural-painel-titulo-peso:400}`);
    expect(cssDaAparencia([alvo({ fonteTitulo: "outfit" })])).toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-titulo-fonte:"Outfit", "Figtree", system-ui, sans-serif}`);
    expect(cssDaAparencia([alvo({ tamanhoTitulo: "GG" })])).toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-titulo-tam:2.125rem}`);
    expect(cssDaAparencia([{ alvo: "faixa", colecaoId: COL, subcolecaoId: null, ...APARENCIA_PADRAO, tamanhoTitulo: "P" }])).toBe(`[data-mural-ap="faixa:${COL}"]{--mural-faixa-titulo-tam:1.5rem}`);
  });
  it("o painel Sem subcolecao (painel:<col>:) e a faixa (faixa:<col>) da mesma colecao tem regras separadas", () => {
    const css = cssDaAparencia([
      { alvo: "faixa", colecaoId: COL, subcolecaoId: null, ...APARENCIA_PADRAO, tamanhoTitulo: "P" },
      alvo({ subcolecaoId: null, tamanhoTitulo: "G" }),
    ]);
    expect(css).toContain(`[data-mural-ap="faixa:${COL}"]{--mural-faixa-titulo-tam:1.5rem}`);
    expect(css).toContain(`[data-mural-ap="painel:${COL}:"]{--mural-painel-titulo-tam:1.625rem}`);
    expect(chaveAparencia("faixa", COL, null)).toBe(`faixa:${COL}`);
    expect(chaveAparencia("painel", COL, null)).toBe(`painel:${COL}:`);
    expect(chaveAparencia("painel", COL, SUB)).toBe(`painel:${COL}:${SUB}`);
  });
  it("sem nada (lista vazia ou so alvos sem campo) = texto vazio", () => {
    expect(cssDaAparencia([])).toBe("");
    expect(cssDaAparencia([alvo()])).toBe("");
    expect(cssDaAparencia([], null)).toBe("");
  });
  it("descarta o que nao e valido: cor '#fff;} body{display:none', fonte 'arial', tamanho 'XL' e id que nao e uuid nao aparecem no texto; o resultado nunca tem '<'", () => {
    const ruim = [
      alvo({ corFundo: "#fff;} body{display:none", corTitulo: "#000000", fonteTitulo: "arial" as FonteTitulo, tamanhoTitulo: "XL" as TamanhoTitulo }),
      alvo({ colecaoId: "col-1", tamanhoTitulo: "G" }),
      alvo({ subcolecaoId: "sub-</style><script>", tamanhoTitulo: "G" }),
      { alvo: "faixa", colecaoId: COL, subcolecaoId: SUB, ...APARENCIA_PADRAO, tamanhoTitulo: "G" } as AparenciaDoAlvo,   // faixa nao tem subcolecao
      { alvo: "tela" as never, colecaoId: COL, subcolecaoId: null, ...APARENCIA_PADRAO, tamanhoTitulo: "G" } as AparenciaDoAlvo,
    ];
    const css = cssDaAparencia(ruim);
    // do primeiro alvo so a cor do titulo valida entra (o campo invalido e pulado, nao o alvo); os outros 4 alvos sao pulados por inteiro
    expect(css).toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-titulo-cor:#000000}`);
    for (const proibido of ["body", "display", "arial", "XL", "col-1", "script", "<", "}{", ";}"]) expect(css).not.toContain(proibido);
  });
  it("aceita uuid em maiusculas (so hexadecimal e hifens entram no seletor)", () => {
    const css = cssDaAparencia([alvo({ colecaoId: COL.toUpperCase(), tamanhoTitulo: "P" })]);
    expect(css).toContain(`[data-mural-ap="painel:${COL.toUpperCase()}:${SUB}"]`);
  });
  it("com previa: troca a regra do mesmo alvo, acrescenta a de alvo sem linha, e previa toda nula TIRA a regra", () => {
    const salvas = [alvo({ tamanhoTitulo: "P" }), alvo({ subcolecaoId: null, tamanhoTitulo: "G" })];
    const troca = cssDaAparencia(salvas, alvo({ tamanhoTitulo: "GG" }));
    expect(troca).toContain(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-titulo-tam:2.125rem}`);
    expect(troca).not.toContain("1rem");
    expect(troca).toContain(`[data-mural-ap="painel:${COL}:"]{--mural-painel-titulo-tam:1.625rem}`);
    const nova = cssDaAparencia([], alvo({ fonteTitulo: "caveat" }));
    expect(nova).toBe(`[data-mural-ap="painel:${COL}:${SUB}"]{--mural-painel-titulo-fonte:"Caveat", cursive;--mural-painel-titulo-peso:700}`);
    const tira = cssDaAparencia(salvas, alvo());
    expect(tira).toBe(`[data-mural-ap="painel:${COL}:"]{--mural-painel-titulo-tam:1.625rem}`);
    expect(cssDaAparencia(salvas, null)).toBe(cssDaAparencia(salvas));
  });
  it("nao altera a lista nem a previa recebidas", () => {
    const salvas = [alvo({ tamanhoTitulo: "P" })];
    const previa = alvo({ tamanhoTitulo: "G" });
    const antes = JSON.stringify([salvas, previa]);
    cssDaAparencia(salvas, previa);
    expect(JSON.stringify([salvas, previa])).toBe(antes);
  });
});

describe("aparenciaVazia e aparenciaMudou", () => {
  it("vazia = os 4 nulos; mudou compara os 4 campos", () => {
    expect(aparenciaVazia(APARENCIA_PADRAO)).toBe(true);
    for (const campo of [{ corFundo: "#ffffff" }, { corTitulo: "#ffffff" }, { fonteTitulo: "bebas" }, { tamanhoTitulo: "G" }] as Partial<ValoresAparencia>[]) expect(aparenciaVazia(v(campo))).toBe(false);
    expect(aparenciaMudou(APARENCIA_PADRAO, v())).toBe(false);
    expect(aparenciaMudou(v({ fonteTitulo: "bebas" }), v({ fonteTitulo: "bebas" }))).toBe(false);
    expect(aparenciaMudou(v({ fonteTitulo: "bebas" }), v({ fonteTitulo: "caveat" }))).toBe(true);
    expect(aparenciaMudou(v(), v({ corFundo: "#ffffff", corTitulo: "#000000" }))).toBe(true);
    expect(aparenciaMudou(v({ tamanhoTitulo: "G" }), v())).toBe(true);
  });

  it("valoresDaAparencia: sem linha é o padrão; a linha vira os 4 valores; Outfit e M gravados por outro cliente valem como o padrão (nulo), para a tela não ver mudança onde não há", () => {
    expect(valoresDaAparencia(null)).toEqual(APARENCIA_PADRAO);
    expect(valoresDaAparencia(undefined)).toEqual(APARENCIA_PADRAO);
    expect(valoresDaAparencia({ corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G" })).toEqual({ corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G" });
    expect(valoresDaAparencia({ corFundo: null, corTitulo: null, fonteTitulo: "outfit", tamanhoTitulo: "M" })).toEqual(APARENCIA_PADRAO);
    expect(aparenciaVazia(valoresDaAparencia({ corFundo: null, corTitulo: null, fonteTitulo: "outfit", tamanhoTitulo: "M" }))).toBe(true);
    // só devolve os 4 campos (o `id`, o `rev` e o alvo da linha ficam de fora)
    const linha = { id: "x", rev: 4, alvo: "painel", colecaoId: "c", subcolecaoId: null, corFundo: null, corTitulo: null, fonteTitulo: "bebas", tamanhoTitulo: null } as const;
    expect(Object.keys(valoresDaAparencia(linha)).sort()).toEqual(["corFundo", "corTitulo", "fonteTitulo", "tamanhoTitulo"]);
  });
});

describe("as tabelas de fonte e de tamanho", () => {
  it("as chaves de FONTES_TITULO e de TAMANHOS_TITULO sao as mesmas dos CHECKs de mural_aparencia na migration 950000", () => {
    const sql = fs.readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261231950000_mural_adesivos_referencias.sql"), "utf8");
    const lista = (coluna: string): string[] => {
      const m = new RegExp(`${coluna}\\s+text\\s+CHECK\\s*\\(\\s*${coluna}\\s+IN\\s*\\(([^)]*)\\)`).exec(sql);
      expect(m, `CHECK de ${coluna}`).not.toBeNull();
      return Array.from(m![1].matchAll(/'([^']+)'/g)).map((x) => x[1]);
    };
    expect(FONTES_TITULO.map((f) => f.chave)).toEqual(lista("fonte_titulo"));
    expect(Object.keys(TAMANHOS_TITULO.faixa)).toEqual(lista("tamanho_titulo"));
    expect(Object.keys(TAMANHOS_TITULO.painel)).toEqual(lista("tamanho_titulo"));
  });
  it("os valores do plano: familias, pesos, grupos, tamanhos em rem e peso padrao do alvo", () => {
    expect(FONTES_TITULO.map((f) => [f.chave, f.nome, f.familia, f.peso, f.grupo])).toEqual([
      ["outfit", "Outfit", '"Outfit", "Figtree", system-ui, sans-serif', null, "sistema"],
      ["figtree", "Figtree", '"Figtree", system-ui, sans-serif', 600, "sistema"],
      ["playfair", "Playfair Display", '"Playfair Display", Georgia, serif', 600, "serifada"],
      ["cormorant", "Cormorant Garamond", '"Cormorant Garamond", Georgia, serif', 600, "serifada"],
      ["dm_serif", "DM Serif Display", '"DM Serif Display", Georgia, serif', 400, "serifada"],
      ["bodoni", "Bodoni Moda", '"Bodoni Moda", Georgia, serif', 600, "serifada"],
      ["bebas", "Bebas Neue", '"Bebas Neue", Impact, sans-serif', 400, "forte"],
      ["caveat", "Caveat", '"Caveat", cursive', 700, "manuscrita"],
    ]);
    expect(TAMANHOS_TITULO).toEqual({ faixa: { P: 1.5, M: 1.875, G: 2.5, GG: 3.25 }, painel: { P: 1, M: 1.25, G: 1.625, GG: 2.125 } });
    expect(PESO_PADRAO_TITULO).toEqual({ faixa: 600, painel: 500 });
    expect(APARENCIA_PADRAO).toEqual({ corFundo: null, corTitulo: null, fonteTitulo: null, tamanhoTitulo: null });
  });
});

describe("a paleta", () => {
  it("12 fundos e 8 cores de titulo, todas #rrggbb minusculas e sem repeticao, na ordem do plano", () => {
    expect(PALETA_FUNDO).toHaveLength(12);
    expect(PALETA_TITULO).toHaveLength(8);
    expect(PALETA_FUNDO.map((c) => [c.nome, c.hex])).toEqual([
      ["Branco", "#ffffff"], ["Areia", "#f5efe6"], ["Creme", "#fbf3d9"], ["Rosa", "#f8dfe3"], ["Pêssego", "#fbe3d0"], ["Lilás", "#e9e2f5"],
      ["Azul", "#dde9f7"], ["Menta", "#dcefe4"], ["Cinza", "#e8eaee"], ["Terracota", "#b5533c"], ["Navy", "#1c2742"], ["Preto", "#1a1a1a"],
    ]);
    expect(PALETA_TITULO.map((c) => [c.nome, c.hex])).toEqual([
      ["Preto", "#1a1a1a"], ["Branco", "#ffffff"], ["Navy", "#1c2742"], ["Vinho", "#6b1f33"], ["Terracota", "#b5533c"], ["Dourado", "#8a6a1f"], ["Verde", "#1f4033"], ["Cinza", "#5b6270"],
    ]);
    for (const lista of [PALETA_FUNDO, PALETA_TITULO]) {
      expect(new Set(lista.map((c) => c.hex)).size).toBe(lista.length);
      expect(new Set(lista.map((c) => c.chave)).size).toBe(lista.length);
      for (const c of lista) expect(c.hex).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(TINTA_ESCURA).toBe("#1a1a1a");
    expect(TINTA_CLARA).toBe("#ffffff");
  });
  it("cada cor de titulo tem contraste >= 4,5 com pelo menos um fundo da paleta", () => {
    for (const t of PALETA_TITULO) expect(PALETA_FUNDO.some((f) => contraste(t.hex, f.hex) >= 4.5), t.nome).toBe(true);
  });
  it("cada fundo tem pelo menos uma cor de titulo da paleta com contraste >= 4,5 (nenhum fundo sem saida legivel)", () => {
    for (const f of PALETA_FUNDO) expect(PALETA_TITULO.some((t) => contraste(t.hex, f.hex) >= 4.5), f.nome).toBe(true);
  });
});
