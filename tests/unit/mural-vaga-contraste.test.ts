// Mural — Task 12C, correção 1 (revisão, I1): os botões tracejados "+ vaga" (`MuralFila`) e "+ vaga em outro tecido" (`MuralBloco`) ficam DIRETO sobre o fundo que a pessoa escolheu para o painel, e a cor escolhida é a mesma nos dois temas.
// Com `text-muted-foreground` e sem fundo próprio o texto sumia em Terracota, Navy e Preto (tema claro) e em qualquer fundo claro (tema escuro). O conserto é dar ao botão um FUNDO DE TOKEN (`bg-card`, como a vaga tracejada `MuralVagaCartao`):
// o par texto × fundo do botão passa a ser sempre `--muted-foreground` × `--card` (e × `--muted` no hover), igual para qualquer fundo do painel. Texto de 11 px não é "grande" (WCAG 1.4.3): vale 4,5:1.
// A conta sai dos TOKENS de `styles.css` (nada de número copiado): oklch → oklab → sRGB linear → luminância. Molde: `mural-pedido-contraste.test.ts`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PALETA_FUNDO } from "@/lib/mural/aparencia-paleta";

const ler = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../..", rel), "utf8");

type Lab = [number, number, number];
const css = ler("src/styles.css");
const bloco = (inicio: string, fim: string | null) => css.slice(css.indexOf(inicio), fim ? css.indexOf(fim) : undefined);
const temas = { claro: bloco(":root {", "\n.dark {"), escuro: bloco("\n.dark {", null) };
const oklch = (L: number, C: number, h: number): Lab => [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];
const linear = ([L, a, b]: Lab) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
};
const luzTema = (c: Lab) => { const [r, g, b] = linear(c).map((x) => Math.min(1, Math.max(0, x))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Luminância (WCAG) de um `#rrggbb` da paleta. */
const luzHex = (hex: string) => {
  const canal = (i: number) => { const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * canal(0) + 0.7152 * canal(1) + 0.0722 * canal(2);
};
const razaoDeLuz = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const cor = (tema: string, nome: string): Lab => {
  const m = tema.match(new RegExp(`\\n\\s*--${nome}:\\s*([^;]+);`));
  expect(m, `--${nome} existe no tema`).not.toBeNull();
  const o = m![1].trim().match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  expect(o, `--${nome} é oklch(L C h) opaco: ${m![1]}`).not.toBeNull();
  return oklch(Number(o![1]), Number(o![2]), Number(o![3]));
};
const NOMES = ["claro", "escuro"] as const;

describe('Mural — legibilidade do "+ vaga" sobre o fundo do painel (Task 12C, correção 1)', () => {
  for (const nome of NOMES) {
    it(`${nome}: o texto do botão (--muted-foreground) tem ≥ 4,5:1 contra o fundo próprio dele (--card) e contra o do hover (--muted)`, () => {
      const t = temas[nome];
      const normal = razaoDeLuz(luzTema(cor(t, "muted-foreground")), luzTema(cor(t, "card")));
      const hover = razaoDeLuz(luzTema(cor(t, "muted-foreground")), luzTema(cor(t, "muted")));
      expect(normal, `${nome}: texto × card = ${normal.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      expect(hover, `${nome}: texto × muted (hover) = ${hover.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    });

    it(`${nome}: o teste enxerga o problema de antes — o texto DIRETO sobre algum fundo da paleta ficava abaixo de 4,5:1`, () => {
      const texto = luzTema(cor(temas[nome], "muted-foreground"));
      const piores = PALETA_FUNDO.map((c) => [c.nome, razaoDeLuz(texto, luzHex(c.hex))] as const).filter(([, r]) => r < 4.5);
      expect(piores.length, `${nome}: ${piores.map(([n, r]) => `${n} ${r.toFixed(2)}`).join(", ")}`).toBeGreaterThan(0);
      // as faltas que a revisão mediu: no claro Terracota, Navy e Preto; no escuro os fundos claros
      const nomesRuins = piores.map(([n]) => n);
      if (nome === "claro") expect(nomesRuins).toEqual(expect.arrayContaining(["Terracota", "Navy", "Preto"]));
      else expect(nomesRuins).toEqual(expect.arrayContaining(["Branco", "Areia", "Cinza"]));
    });
  }

  // 23/dez (fix da revisão da Task 11): TODO controle do Mural que fica à vista mas desligado (aria-disabled, o clique precisa chegar para mostrar o aviso) usa o MESMO visual SÓLIDO de token da receita do `BotaoLeitura`
  // (`docs/design/ui-padroes.md` Q4/Q10: "disabled: bg muted + texto muted-foreground, nunca opacity"), sem `pointer-events-none`. O par do desligado (texto `--muted-foreground` × fundo `--muted`) é o mesmo par do hover conferido acima (≥ 4,5:1 nos dois temas).
  describe("o desligado é um bloco SÓLIDO de token, nunca `opacity` (6 pontos)", () => {
    const RECEITA = "aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground";
    const PONTOS: Array<[string, number]> = [
      ["src/components/mural/MuralFila.tsx", 1],
      ["src/components/mural/MuralBloco.tsx", 1],
      ["src/components/mural/MuralVagaCartao.tsx", 2],   // a vaga e o "×"
      ["src/components/mural/MuralPincel.tsx", 1],
      ["src/components/mural/MuralQuadro.tsx", 1],       // a ferramenta "Adesivo"
    ];
    for (const [arquivo, vezes] of PONTOS) {
      it(`${arquivo.split("/").pop()}: a receita do desligado aparece ${vezes}× e não sobra nenhum \`opacity\` de desligado nem \`pointer-events-none\` (o clique precisa chegar)`, () => {
        const fonte = ler(arquivo);
        expect(fonte.split(RECEITA).length - 1, `${arquivo}: receita`).toBe(vezes);
        // só `aria-disabled:opacity-100` é aceito (o pincel o usa para desfazer o `opacity-40` de repouso)
        expect(fonte, `${arquivo}: opacity de desligado`).not.toMatch(/aria-disabled:(?:hover:)?opacity-(?!100\b)\d+/);
        expect(fonte, `${arquivo}: pointer-events`).not.toMatch(/aria-disabled:pointer-events-none/);
      });
    }

    it("o pincel desligado perde o `style` inline com a cor do título (um `style` venceria o `text-muted-foreground`)", () => {
      expect(ler("src/components/mural/MuralPincel.tsx")).toMatch(/style=\{desligado \? undefined : \{ color: COR_DO_PINCEL\[alvo\.alvo\] \}\}/);
    });
  });

  it("os DOIS botões têm fundo próprio de token (bg-card), texto de token e a borda tracejada mantida — nada de depender do fundo do painel", () => {
    for (const arquivo of ["src/components/mural/MuralFila.tsx", "src/components/mural/MuralBloco.tsx"]) {
      const fonte = ler(arquivo);
      const m = fonte.match(/data-mural-nova-vaga[\s\S]*?className="([^"]+)"/);
      expect(m, `${arquivo}: botão com data-mural-nova-vaga e className literal`).not.toBeNull();
      const classes = m![1].split(/\s+/);
      for (const esperada of ["bg-card", "text-muted-foreground", "border-2", "border-dashed", "border-border", "hover:bg-muted"]) expect(classes, `${arquivo}: ${esperada}`).toContain(esperada);
      // nenhuma cor solta no botão (anti-drift): só tokens
      expect(m![1], arquivo).not.toMatch(/#[0-9a-f]{3,8}\b|\[(?:color|#)|\b(?:text|bg|border)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|green|blue)-/i);
    }
  });
});
