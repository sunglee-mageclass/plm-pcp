// Placeholders claros — Tarefa 1: a cor ÚNICA do placeholder (`--placeholder`) e onde ela é aplicada.
// Vitest roda em `node`: o teste LÊ os arquivos (não renderiza). A conta de contraste sai dos tokens de `styles.css`
// (nada de número copiado): oklch → oklab → sRGB linear → luminância. Molde: `mural-pedido-contraste.test.ts`.
//
// Regras fixadas aqui (plano `2026-12-29-placeholders-claros`, R1/R2/R5):
//   - o token existe nos DOIS temas e vira a utilidade `text-placeholder` (@theme inline);
//   - o placeholder fica entre 3,0:1 e 4,5:1 contra card/background/muted nos dois temas, e SEMPRE abaixo do contraste do
//     `--muted-foreground` (o texto comum de apoio): "campo vazio" tem que parecer mais apagado que "texto de apoio";
//   - `--muted-foreground` NÃO muda (ele pinta ~2.400 textos);
//   - a regra `::placeholder` dos campos nativos mora DENTRO de `@layer base` (fora de camada ela venceria as utilidades
//     do Tailwind e apagaria o âmbar do Direcionamento: mesma armadilha de `.mural-*`, registrada em `styles.css`).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ler = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../..", rel), "utf8");

type Lab = [number, number, number];
const css = ler("src/styles.css");
const bloco = (inicio: string, fim: string | null) => css.slice(css.indexOf(inicio), fim ? css.indexOf(fim) : undefined);
const temas = { claro: bloco(":root {", "\n.dark {"), escuro: bloco("\n.dark {", "\n@layer base {") };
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

/** Conteúdo de todos os blocos `@layer <nome> { … }` (chaves casadas, ignorando chaves dentro de strings de CSS). */
function blocosDaCamada(fonte: string, nome: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`@layer\\s+${nome}\\s*\\{`, "g");
  for (let m = re.exec(fonte); m; m = re.exec(fonte)) {
    let prof = 1;
    let i = m.index + m[0].length;
    const ini = i;
    for (; i < fonte.length && prof > 0; i++) {
      if (fonte[i] === "{") prof++;
      else if (fonte[i] === "}") prof--;
    }
    out.push(fonte.slice(ini, i - 1));
  }
  return out;
}

/** `expect(fonte).toMatch(re)` imprime o arquivo INTEIRO quando falha; aqui a mensagem diz só o que faltou. */
const tem = (fonte: string, re: RegExp, msg: string) => expect(re.test(fonte), msg).toBe(true);
const nao = (fonte: string, re: RegExp, msg: string) => expect(re.test(fonte), msg).toBe(false);

const SUPERFICIES = ["card", "background", "muted"] as const;
const UI = ["input", "textarea", "command", "select"] as const;
const BOTOES = [
  "src/components/produto-acabado/ReplicarAcabadoDialog.tsx",
  "src/components/plan-tecido/ReplicarCardsDialog.tsx",
  "src/components/produto-importado/ReplicarImportadoDialog.tsx",
  "src/components/tecido/CategoriasTecidoMultiSelect.tsx",
  "src/routes/_authenticated/cadastro.servico.tsx",
  "src/components/importar/CelulaLookup.tsx",
  "src/components/cadastro/markup/MarkupMatrizPage.tsx",
  "src/components/plan-tecido/OcRoloCombobox.tsx",
];
const SELECTS_NATIVOS = [
  "src/components/plan-tecido/MaterialBlock.tsx",
  "src/components/plan-tecido/PaletaColecao.tsx",
  "src/components/plan-tecido/PlanTecidoSheet.tsx",
];

describe("Placeholders claros — o token `--placeholder` (R1)", () => {
  it("(a) existe em `:root` e em `.dark`, e vira a utilidade `text-placeholder` no `@theme inline`", () => {
    for (const nome of ["claro", "escuro"] as const) expect(token(temas[nome], "placeholder"), nome).toBeTruthy();
    const tema = css.slice(css.indexOf("@theme inline {"), css.indexOf("\n}\n", css.indexOf("@theme inline {")));
    expect(tema).toMatch(/--color-placeholder:\s*var\(--placeholder\);/);
  });

  for (const nome of ["claro", "escuro"] as const) {
    it(`(b) ${nome}: contraste entre 3,0:1 e 4,5:1 contra ${SUPERFICIES.join(", ")}, e sempre menor que o do \`--muted-foreground\``, () => {
      for (const s of SUPERFICIES) {
        const ph = razao(cor(temas[nome], "placeholder"), cor(temas[nome], s));
        const mf = razao(cor(temas[nome], "muted-foreground"), cor(temas[nome], s));
        expect(ph, `${nome} × ${s}: ${ph.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
        expect(ph, `${nome} × ${s}: ${ph.toFixed(2)}:1`).toBeLessThanOrEqual(4.5);
        expect(ph, `${nome} × ${s}: placeholder ${ph.toFixed(2)} < muted-foreground ${mf.toFixed(2)}`).toBeLessThan(mf);
      }
    });
  }

  it("(f) `--muted-foreground` NÃO mudou (pinta ~2.400 textos): oklch(0.5 0.02 260) no claro, oklch(0.7 0.015 260) no escuro", () => {
    expect(token(temas.claro, "muted-foreground")).toBe("oklch(0.5 0.02 260)");
    expect(token(temas.escuro, "muted-foreground")).toBe("oklch(0.7 0.015 260)");
  });
});

describe("Placeholders claros — onde a cor é aplicada", () => {
  for (const nome of UI) {
    it(`(c) ui/${nome}.tsx usa \`text-placeholder\` + \`italic\` no seletor de placeholder e não a cor de texto de apoio`, () => {
      const fonte = ler(`src/components/ui/${nome}.tsx`);
      const sel = nome === "select" ? "data-\\[placeholder\\]" : "placeholder";
      tem(fonte, new RegExp(`${sel}:text-placeholder`), `${nome}.tsx: falta ${nome === "select" ? "data-[placeholder]" : "placeholder"}:text-placeholder`);
      tem(fonte, new RegExp(`${sel}:italic`), `${nome}.tsx: falta o itálico no seletor de placeholder`);
      nao(fonte, /placeholder:text-muted-foreground/, `${nome}.tsx ainda usa placeholder:text-muted-foreground`);
      nao(fonte, /data-\[placeholder\]:text-muted-foreground/, `${nome}.tsx ainda usa data-[placeholder]:text-muted-foreground`);
    });
  }

  it("(d) a regra `::placeholder` (cor do token + itálico) está DENTRO de `@layer base`, e em nenhum outro lugar do arquivo", () => {
    const base = blocosDaCamada(css, "base").join("\n");
    const regra = /::placeholder\s*\{([^}]*)\}/;
    const dentro = base.match(regra);
    expect(dentro, "regra ::placeholder dentro de @layer base").not.toBeNull();
    expect(dentro![1]).toMatch(/color:\s*var\(--placeholder\)/);
    expect(dentro![1]).toMatch(/font-style:\s*italic/);
    // fora de camada ela venceria as utilidades do Tailwind (`placeholder:text-amber-700` do Direcionamento, por exemplo)
    const foraDeCamada = blocosDaCamada(css, "base").reduce((resto, b) => resto.replace(b, ""), css);
    nao(foraDeCamada, /::placeholder/, "há ::placeholder FORA de @layer base em styles.css");
  });

  it("(d) R5: o âmbar da célula pendente do Direcionamento continua (é estado \"pendente\", não a cor de placeholder)", () => {
    const dir = ler("src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx");
    expect(dir.includes("placeholder:text-amber-700 dark:placeholder:text-amber-400"), "o âmbar da célula pendente sumiu do Direcionamento").toBe(true);
  });

  it("`CLASSE_PLACEHOLDER` é a constante única dos botões e dos <select> nativos", () => {
    const fonte = ler("src/lib/placeholder.ts");
    tem(fonte, /export const CLASSE_PLACEHOLDER = "text-placeholder italic";/, "src/lib/placeholder.ts: falta `export const CLASSE_PLACEHOLDER = \"text-placeholder italic\"`");
  });

  for (const arq of [...BOTOES, ...SELECTS_NATIVOS]) {
    it(`(e) ${arq.replace(/^src\//, "")} importa e USA \`CLASSE_PLACEHOLDER\``, () => {
      const fonte = ler(arq);
      tem(fonte, /import\s*\{[^}]*\bCLASSE_PLACEHOLDER\b[^}]*\}\s*from\s*"@\/lib\/placeholder";/, `${arq}: não importa CLASSE_PLACEHOLDER de "@/lib/placeholder"`);
      expect((fonte.match(/\bCLASSE_PLACEHOLDER\b/g) ?? []).length, `${arq}: importa mas não USA CLASSE_PLACEHOLDER`).toBeGreaterThanOrEqual(2);
    });
  }

  for (const arq of SELECTS_NATIVOS) {
    it(`${arq.replace(/^src\//, "")}: o <select> nativo só ganha a cor clara quando está VAZIO, e as <option> voltam ao normal`, () => {
      const fonte = ler(arq);
      tem(fonte, /\bCLASSE_OPCOES_NORMAIS\b/, `${arq}: falta CLASSE_OPCOES_NORMAIS (as <option> herdam cor e itálico do <select> vazio)`);
      // a classe entra por condição (`!valor && CLASSE_PLACEHOLDER`), nunca fixa no className do select
      tem(fonte, /&&\s*CLASSE_PLACEHOLDER\b/, `${arq}: CLASSE_PLACEHOLDER tem de entrar por condição (só com o <select> vazio)`);
    });
  }
});
