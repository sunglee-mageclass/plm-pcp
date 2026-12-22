// Mural — Task 12: as 5 CORES do adesivo (`--mural-adesivo-*` em `styles.css`, lidas só por `MURAL_ADESIVO_COR` em `chart-colors.ts`). O texto do adesivo é SEMPRE escuro (`--mural-adesivo-texto`, igual nos dois
// temas): o papel é claro nos dois, como um post-it. Aqui se trava que (1) toda cor do banco (`CORES_ADESIVO`, o CHECK de `mural_adesivos.cor`) tem token nos DOIS temas, (2) o texto passa de 4,5:1 (WCAG 1.4.3)
// sobre cada uma, (3) as 5 cores são DIFERENTES entre si (a escolha nunca é só pelo nome) e (4) o componente não tem cor solta. A conta sai dos TOKENS (nada de número copiado): oklch → oklab → sRGB linear → luminância. Molde: `mural-pedido-contraste.test.ts`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { MURAL_ADESIVO_COR, MURAL_ADESIVO_TEXTO } from "@/lib/chart-colors";
import { CORES_ADESIVO } from "@/lib/mural/tipos";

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
const cor = (tema: string, nome: string): Lab => {
  const m = tema.match(new RegExp(`\\n\\s*--${nome}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*\\);`));
  expect(m, `--${nome} é oklch(L C h) no tema`).not.toBeNull();
  return oklch(Number(m![1]), Number(m![2]), Number(m![3]));
};
/** A distância entre duas cores em oklab (≈ quanto o olho as distingue; < 0,04 é "quase igual"). */
const distancia = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("Mural — as cores do adesivo", () => {
  it("o mapa da tela tem EXATAMENTE as cores do banco, cada uma com nome em português e um token `--mural-adesivo-<cor>`", () => {
    expect(Object.keys(MURAL_ADESIVO_COR).sort()).toEqual([...CORES_ADESIVO].sort());
    for (const c of CORES_ADESIVO) {
      expect(MURAL_ADESIVO_COR[c].fundo).toBe(`var(--mural-adesivo-${c})`);
      expect(MURAL_ADESIVO_COR[c].nome).toMatch(/^[A-ZÀ-Ú][a-zà-ú]+$/);
    }
    expect(MURAL_ADESIVO_TEXTO).toBe("var(--mural-adesivo-texto)");
  });

  for (const tema of ["claro", "escuro"] as const) {
    it(`${tema}: todos os tokens existem e o texto escuro passa de 4,5:1 sobre cada cor`, () => {
      const texto = cor(temas[tema], "mural-adesivo-texto");
      for (const c of CORES_ADESIVO) {
        const r = razao(texto, cor(temas[tema], `mural-adesivo-${c}`));
        expect(r, `${tema} × ${c}: ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${tema}: as 5 cores são distintas entre si (nunca duas quase iguais)`, () => {
      for (let i = 0; i < CORES_ADESIVO.length; i++) {
        for (let j = i + 1; j < CORES_ADESIVO.length; j++) {
          const d = distancia(cor(temas[tema], `mural-adesivo-${CORES_ADESIVO[i]}`), cor(temas[tema], `mural-adesivo-${CORES_ADESIVO[j]}`));
          expect(d, `${tema}: ${CORES_ADESIVO[i]} × ${CORES_ADESIVO[j]} = ${d.toFixed(3)}`).toBeGreaterThanOrEqual(0.04);
        }
      }
    });
  }

  it("o texto escuro é o MESMO nos dois temas (o papel é claro nos dois)", () => {
    expect(cor(temas.claro, "mural-adesivo-texto")).toEqual(cor(temas.escuro, "mural-adesivo-texto"));
  });

  it("a nota não tem cor solta: usa só `MURAL_ADESIVO_COR`/`MURAL_ADESIVO_TEXTO`", () => {
    const nota = ler("src/components/mural/MuralAdesivoNota.tsx");
    expect(nota).toMatch(/MURAL_ADESIVO_COR/);
    expect(nota).toMatch(/MURAL_ADESIVO_TEXTO/);
    expect(nota).not.toMatch(/#[0-9a-fA-F]{3,8}\b|oklch\(|hsl\(|rgb\(/);
  });
});
