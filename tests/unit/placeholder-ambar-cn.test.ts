// Placeholders claros, M8 (revisão da Tarefa 1): o âmbar da célula pendente do Direcionamento (R5) só sobrevive por causa do `cn()`.
// O `ui/input` traz `placeholder:text-placeholder placeholder:italic`; o Direcionamento acrescenta `placeholder:text-amber-700
// dark:placeholder:text-amber-400` pelo `className`. As duas utilidades chegam ao MESMO elemento e, no CSS gerado, `text-placeholder` vem DEPOIS de
// `text-amber-700` (ordem alfabética das cores), então venceria. Quem protege é o `tailwind-merge` dentro do `cn()` (`@/lib/utils`):
// ele derruba `placeholder:text-placeholder` quando há outra cor de placeholder depois. O teste antigo (`placeholder-token.test.ts`, "(d)") só
// confere que as duas classes âmbar existem como TEXTO no arquivo. Este passa as strings REAIS (lidas da fonte, nada copiado) pelo `cn()`.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { cn } from "../../src/lib/utils";

const ler = (arq: string) => fs.readFileSync(new URL(`../../${arq}`, import.meta.url), "utf8");

const INPUT = ler("src/components/ui/input.tsx");
const DIRECIONAMENTO = ler("src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx");

/** A string-base do `cn(...)` do `<input>` de `ui/input.tsx` (primeiro argumento literal). */
function classesDoInput(): string {
  const m = INPUT.match(/className=\{cn\(\s*(?:\/\/[^\n]*\n\s*)*"([^"]+)"/);
  expect(m, "ui/input.tsx: não achei a string-base do cn(...)").not.toBeNull();
  return m![1];
}

/** As classes da célula PENDENTE do Direcionamento (`classe: pendente ? "…" : …`). */
function classesPendente(): string {
  const m = DIRECIONAMENTO.match(/classe:\s*pendente\s*\?\s*"([^"]*placeholder:text-amber-700[^"]*)"/);
  expect(m, "Direcionamento: não achei `classe: pendente ? \"…placeholder:text-amber-700…\"`").not.toBeNull();
  return m![1];
}

/** O `className` REAL da célula (a que recebe `est.classe`): `className={`h-8 … text-center ${est.classe}`}` do `<NumberInput>`. */
function classeDaCelulaNoJsx(): string {
  const m = DIRECIONAMENTO.match(/<NumberInput[^>]*?className=\{`([^`]*)\$\{est\.classe\}`\}/);
  expect(m, "Direcionamento: não achei o <NumberInput className={`… ${est.classe}`}> da célula por tamanho").not.toBeNull();
  return m![1] + classesPendente();
}

describe("âmbar do Direcionamento × cor do placeholder (cn / tailwind-merge)", () => {
  it("as classes reais do ui/input trazem a cor e o itálico novos, e as do Direcionamento trazem o âmbar nos dois temas", () => {
    const input = classesDoInput();
    expect(input).toContain("placeholder:text-placeholder");
    expect(input).toContain("placeholder:italic");
    const pendente = classesPendente();
    expect(pendente).toContain("placeholder:text-amber-700");
    expect(pendente).toContain("dark:placeholder:text-amber-400");
  });

  it("cn(ui/input, Direcionamento): o âmbar (claro e escuro) SOBREVIVE e a cor padrão do placeholder cai; o itálico continua", () => {
    const final = cn(classesDoInput(), classeDaCelulaNoJsx()).split(/\s+/);
    expect(final, "âmbar do tema claro perdido").toContain("placeholder:text-amber-700");
    expect(final, "âmbar do tema escuro perdido").toContain("dark:placeholder:text-amber-400");
    expect(final, "a cor padrão do placeholder venceu o âmbar").not.toContain("placeholder:text-placeholder");
    expect(final, "o itálico do placeholder sumiu").toContain("placeholder:italic");
  });

  it("sem a classe do Direcionamento, o campo fica com a cor padrão do placeholder (o cn não a derruba sozinho)", () => {
    const final = cn(classesDoInput(), "h-8 text-center").split(/\s+/);
    expect(final).toContain("placeholder:text-placeholder");
    expect(final).not.toContain("placeholder:text-amber-700");
  });

  it("o `ui/input` entrega o `className` de fora ao `cn()` por ÚLTIMO (concatenar sem cn, ou pôr o className antes, devolveria o cinza)", () => {
    expect(INPUT).toMatch(/cn\(\s*(?:\/\/[^\n]*\n\s*)*"[^"]+",\s*className,?\s*\)/);
  });

  it("a célula do Direcionamento é um <NumberInput> cujo className leva `est.classe`, e o NumberInput repassa o className ao ui/input (…rest)", () => {
    const numberInput = ler("src/components/shared/NumberInput.tsx");
    expect(numberInput).toMatch(/<Input\s*\{\.\.\.rest\}/);
    expect(classeDaCelulaNoJsx()).toContain("text-center");
  });
});
