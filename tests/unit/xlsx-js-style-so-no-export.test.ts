// Anti-drift de SEGURANÇA da biblioteca de planilha (T0/T5 do lote Exportar).
// `xlsx` = SheetJS oficial 0.20.3 (lê o arquivo do usuário no Importar; sem os CVEs de leitura do 0.18.5). `xlsx-js-style` = fork 1.2.x, que
// herda o 0.18.5 (vulnerável na LEITURA: CVE-2023-30533 e CVE-2024-22363) e só serve para GRAVAR cor de célula no Exportar. Por isso ele só pode
// ser importado onde a planilha é ESCRITA a partir de dado nosso: `export.ts` (e `export-estilo.ts`, que só recebe a planilha já criada). Nenhum
// outro arquivo de `src/` o importa — em especial nada que LEIA arquivo de usuário (import/parse, relatório, etc.).
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const RAIZ = join(__dirname, "..", "..");
const SRC = join(RAIZ, "src");
const PERMITIDOS = new Set(["src/lib/integracao/export.ts", "src/lib/integracao/export-estilo.ts"]);

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(nome) ? [caminho] : [];
  });
}
/** Tira comentários (o texto explicativo pode citar o nome do pacote sem importá-lo). */
function semComentarios(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}
// import x from "…" · import "…" · import("…") · require("…") · export … from "…"
const IMPORTA = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']xlsx-js-style(?:\/[^"']*)?["']/;
const rel = (f: string) => relative(RAIZ, f).split(sep).join("/");

describe("xlsx-js-style só é importado pela ESCRITA do Exportar", () => {
  const todos = arquivos(SRC);
  const quemImporta = todos.filter((f) => IMPORTA.test(semComentarios(readFileSync(f, "utf8")))).map(rel).sort();

  it("varre o src/ inteiro (o teste não é vazio)", () => {
    expect(todos.length).toBeGreaterThan(300);
  });
  it("nenhum arquivo fora de export.ts / export-estilo.ts importa o fork", () => {
    const fora = quemImporta.filter((f) => !PERMITIDOS.has(f));
    expect(fora, `importam xlsx-js-style fora da escrita do Exportar: ${fora.join(", ")}`).toEqual([]);
  });
  it("o export.ts o importa de verdade (é a única porta de escrita com estilo)", () => {
    expect(quemImporta).toContain("src/lib/integracao/export.ts");
  });
  it("o parse/template do Importar e o relatório (leem ou gravam planilha) seguem no `xlsx` oficial", () => {
    for (const f of ["src/lib/import/parse.ts", "src/lib/import/template.ts", "src/lib/relatorio/exportar.ts"]) {
      expect(quemImporta, f).not.toContain(f);
      expect(semComentarios(readFileSync(join(RAIZ, f), "utf8")), f).toMatch(/["']xlsx["']/);
    }
  });
  it("o detector pega os 4 jeitos de importar (não é cego)", () => {
    for (const s of [
      'import XLSX from "xlsx-js-style";', "import * as X from 'xlsx-js-style'", 'const m = await import("xlsx-js-style");',
      'const m = require("xlsx-js-style");', 'export { utils } from "xlsx-js-style";',
    ]) expect(IMPORTA.test(s), s).toBe(true);
    for (const s of ['import XLSX from "xlsx";', '// import X from "xlsx-js-style"', 'const nome = "xlsx-js-style";']) {
      expect(IMPORTA.test(semComentarios(s)), s).toBe(false);
    }
  });
});
