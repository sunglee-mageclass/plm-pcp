// Hierarquia de foto · T2 — listas e detalhes de CQ / Serviços / Explosão / Direcionamento / Etapas PL passam as 4 colunas da foto à fonte única.
// O anti-drift (`foto-hierarquia-antidrift.test.ts`) pega a escolha à mão; ESTE arquivo pega o oposto: o select que PERDE `fotos_referencia` (a referência some em silêncio),
// a linha que não repassa a coluna, e a tela que volta a passar a lista legada `fontes`. Asserção de FONTE (as telas têm hidratação própria e testes de render próprios).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const ler = (p: string) => readFileSync(p, "utf8");
const R = "src/routes/_authenticated/";

/** Listas (linha da tabela): select → objeto da linha → `<ModeloFotoHoverRow fonte={r}>` + `<ModeloResumoLinhaMobile fonte={r}>`. */
const LISTAS = [
  `${R}expedicao.cq.index.tsx`,
  `${R}pcp.servicos.index.tsx`,
  `${R}entrada-saida.explosao.index.tsx`,
  `${R}expedicao.direcionamento.index.tsx`, // a lupa (DirecionamentoLupa) é quem desenha a foto — ver o teste dela abaixo
];
/** Detalhes (cabeçalho do Sheet): select → `<ModeloResumoFoto fonte={modelo}>`. */
const DETALHES = [`${R}expedicao.cq.$modeloId.tsx`, `${R}pcp.servicos.$modeloId.tsx`, `${R}expedicao.direcionamento.$modeloId.tsx`];

/**
 * O LITERAL do `.select()` do modelo (a 1ª string `"id, ref, …"` do arquivo). As colunas se conferem NELE — não no arquivo inteiro, onde `fotos_modelo: m.fotos_modelo` (a linha
 * montada) esconderia um select que perdeu a coluna.
 */
const selectDoModelo = (src: string): string => src.match(/"(id, ref,[^"\n]*)"/)?.[1] ?? "";

/** `croqui_url, fotos_referencia` = `fotos_referencia` logo DEPOIS de `croqui_url` (o brief); `desenho_tecnico_url` e `fotos_modelo` ficam no MESMO select (`select` = o literal). */
const temAs4ColunasNoSelect = (select: string) =>
  /\bfotos_modelo\b/.test(select) && /\bdesenho_tecnico_url\b/.test(select) && /\bcroqui_url, fotos_referencia(,|$)/.test(select);

describe("hierarquia de foto · T2 — listas de produção/expedição", () => {
  for (const arq of LISTAS) {
    const nome = arq.replace(R, "");
    const src = ler(arq);
    it(`${nome}: o select pede as 4 colunas (fotos_referencia após croqui_url), a linha as repassa e o rótulo da coleção segue pelo embed`, () => {
      expect(selectDoModelo(src), "o literal do select do modelo (`\"id, ref, …\"`) não foi achado").not.toBe("");
      expect(temAs4ColunasNoSelect(selectDoModelo(src)), "select sem as 4 colunas").toBe(true);
      expect(src).toContain("fotos_referencia: m.fotos_referencia");
      expect(src).toMatch(/fotos_modelo: m\.fotos_modelo/);
      expect(src).toMatch(/desenho_tecnico_url: m\.desenho_tecnico_url/);
      expect(src).toMatch(/croqui_url: m\.croqui_url/);
      expect(selectDoModelo(src)).toContain("colecoes(nome)"); // [RF-6]
      expect(src).not.toContain("fontes=");
    });
  }
  for (const arq of LISTAS.filter((a) => !a.includes("direcionamento"))) {
    const nome = arq.replace(R, "");
    it(`${nome}: <ModeloFotoHoverRow> e <ModeloResumoLinhaMobile> recebem \`fonte={r}\` (a linha inteira) — nunca array`, () => {
      const src = ler(arq);
      expect(src).toMatch(/<ModeloFotoHoverRow[\s\S]{0,200}?\bfonte=\{r\}/);
      expect(src).toMatch(/<ModeloResumoLinhaMobile[\s\S]{0,200}?\bfonte=\{r\}/);
    });
  }
  it("DirecionamentoLupa: <ModeloResumoFoto fonte={p}> (a linha do índice carrega as 4 colunas) — nunca array", () => {
    const lupa = ler("src/components/direcionamento/DirecionamentoLupa.tsx");
    expect(lupa).toMatch(/<ModeloResumoFoto\s+fonte=\{p\}/);
    expect(lupa).not.toContain("fontes=");
  });
});

describe("hierarquia de foto · T2 — detalhes (cabeçalho do Sheet)", () => {
  for (const arq of DETALHES) {
    const nome = arq.replace(R, "");
    it(`${nome}: o select pede as 4 colunas, <ModeloResumoFoto fonte={modelo}> e a coleção pelo embed`, () => {
      const src = ler(arq);
      expect(selectDoModelo(src), "o literal do select do modelo (`\"id, ref, …\"`) não foi achado").not.toBe("");
      expect(temAs4ColunasNoSelect(selectDoModelo(src)), "select sem as 4 colunas").toBe(true);
      expect(src).toMatch(/<ModeloResumoFoto\s+fonte=\{modelo\}/);
      expect(src).not.toContain("fontes=");
      expect(selectDoModelo(src)).toContain("colecoes(nome)"); // [RF-6]
    });
  }
});

describe("hierarquia de foto · T2 — Etapas PL", () => {
  it("useEtapasPlProdutos: SELECT_PL pede fotos_referencia (após croqui_url) — o board já monta `fonte` com as 4 colunas (pcp-etapas-pl-board)", () => {
    const src = ler("src/components/producao/etapas/useEtapasPlProdutos.ts");
    const select = src.match(/const SELECT_PL =\s*"([^"]+)"/)?.[1] ?? "";
    expect(select).toContain("fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia");
    expect(select).toContain("colecoes(nome)"); // [RF-6]
    const board = ler("src/lib/pcp-etapas-pl-board.ts");
    expect(board).toMatch(/fotos_referencia/);
  });
});
