// Mural — Task 16E, item 5 (dono, 22/dez: "melhor escurecer um pouco o amarelo"): o contorno da peça com PEDIDO DE TROCA esperando.
// O âmbar dos avisos (`--warning`) tem só ~1,7–2:1 contra as superfícies do tema CLARO (WCAG 1.4.11 pede ≥ 3:1 para um componente gráfico) e é o MESMO amarelo da REF da peça: o contorno
// ficava fraco e se confundia com ela. O token novo `--mural-pedido` (o âmbar misturado com o par escuro dele, como o `--corvo-anel`) resolve os dois. No tema ESCURO o `--warning` cru já passa de 3:1, mas era o MESMO amarelo
// da REF (rodada de correção 1 da 16E): o token escuro também é o âmbar escurecido, diferente da REF.
// A conta sai dos TOKENS de `styles.css` (nada de número copiado): oklch → oklab → sRGB linear → luminância; `color-mix(in oklab, A p%, B)` = mistura em oklab. Molde: `corvo-mascote-render.test.ts`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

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
const luz = (c: Lab) => { const [r, g, b] = linear(c).map((x) => Math.min(1, Math.max(0, x))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const razao = (a: Lab, b: Lab) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const token = (tema: string, nome: string): string => {
  const m = tema.match(new RegExp(`\\n\\s*--${nome}:\\s*([^;]+);`));
  expect(m, `--${nome} existe no tema`).not.toBeNull();
  return m![1].trim();
};
const cor = (tema: string, nome: string): Lab => {
  const v = token(tema, nome);
  const o = v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  expect(o, `--${nome} é oklch(L C h): ${v}`).not.toBeNull();
  return oklch(Number(o![1]), Number(o![2]), Number(o![3]));
};
/** Resolve `--mural-pedido`: `var(--warning)` ou `color-mix(in oklab, var(--A) p%, var(--B))`. */
const pedido = (tema: string): Lab => {
  const v = token(tema, "mural-pedido");
  if (v === "var(--warning)") return cor(tema, "warning");
  const m = v.match(/^color-mix\(in oklab,\s*var\(--([\w-]+)\)\s+(\d+)%,\s*var\(--([\w-]+)\)\)$/);
  expect(m, `--mural-pedido só pode ser var(--warning) ou color-mix(in oklab, var(--x) N%, var(--y)): ${v}`).not.toBeNull();
  const [a, b, p] = [cor(tema, m![1]), cor(tema, m![3]), Number(m![2]) / 100];
  return a.map((x, i) => x * p + b[i] * (1 - p)) as Lab;
};
const SUPERFICIES = ["background", "card", "popover", "muted", "secondary", "accent"];

describe("Mural — o contorno do pedido de troca esperando (--mural-pedido)", () => {
  it("o token existe nos DOIS temas e vira a utilidade `border-mural-pedido` (@theme inline)", () => {
    for (const nome of ["claro", "escuro"] as const) expect(token(temas[nome], "mural-pedido"), nome).toBeTruthy();
    expect(css).toMatch(/--color-mural-pedido:\s*var\(--mural-pedido\);/);
  });

  for (const nome of ["claro", "escuro"] as const) {
    it(`${nome}: o contorno tem ≥ 3:1 contra ${SUPERFICIES.join(", ")} (WCAG 1.4.11)`, () => {
      const medidas = SUPERFICIES.map((s) => [s, razao(pedido(temas[nome]), cor(temas[nome], s))] as const);
      for (const [s, r] of medidas) expect(r, `${nome} × ${s}: ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
    });
  }

  it("o teste enxerga o problema de antes: o `--warning` cru NÃO chega a 3:1 no tema claro (senão o token novo seria à toa)", () => {
    const pior = Math.min(...SUPERFICIES.map((s) => razao(cor(temas.claro, "warning"), cor(temas.claro, s))));
    expect(pior).toBeLessThan(3);
  });

  for (const nome of ["claro", "escuro"] as const) {
    it(`${nome}: é MAIS ESCURO e diferente do amarelo da REF (\`--warning\`): não é o mesmo token nem a mesma luz`, () => {
      expect(token(temas[nome], "mural-pedido")).not.toBe("var(--warning)");
      expect(token(temas[nome], "mural-pedido")).not.toBe(token(temas[nome], "warning"));
      const [pedidoDoTema, ref] = [pedido(temas[nome]), cor(temas[nome], "warning")];
      expect(luz(pedidoDoTema)).toBeLessThan(luz(ref));
      expect(razao(pedidoDoTema, ref), `${nome}: contraste entre o contorno e a REF`).toBeGreaterThanOrEqual(1.4);
    });
  }

  it("a peça usa o token (nada de cor solta) e não o `border-warning` da REF; os outros estados seguem nos tokens deles", () => {
    const peca = ler("src/components/mural/MuralPeca.tsx");
    expect(peca).toMatch(/pendente:\s*\{\s*contorno:\s*"border-mural-pedido"/);
    expect(peca).not.toMatch(/contorno:\s*"border-warning"/);
    expect(peca).toMatch(/recusado:\s*\{\s*contorno:\s*"border-destructive"/);
    expect(peca).toMatch(/aprovado:\s*\{\s*contorno:\s*"border-success"/);
  });
});
