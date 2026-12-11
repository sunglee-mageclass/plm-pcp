// ANTI-DRIFT "Sheet = Serviços" (decisão do dono 10/12: "a ficha técnica de sheet deve ser da mesma maneira do serviços").
// As três telas que imprimem a Ficha Técnica — Sheet do Planejamento (PlanejamentoDetail), lista de PCP › Serviços e o detalhe de
// PCP › Serviços — têm de renderizar o MESMO documento (`FichaTecnica`, direto ou pelo `PrintFicha`) alimentado pelo MESMO
// `useFichaData`, e imprimir pela MESMA rotina (`printWithImages`, src/lib/print.ts). Se alguém trocar uma delas por outro
// componente/rotina, este teste falha. Teste de fonte (lê o texto dos arquivos), no padrão de dev-sheet-oculto.test.ts.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ler = (f: string) => readFileSync(ROOT + f, "utf8");

const MSG = "a Ficha Técnica do Sheet tem de ser o mesmo documento da de PCP › Serviços (decisão do dono 10/12)";

const SHEET = "src/components/planejamento/PlanejamentoDetail.tsx";
const LISTA = "src/routes/_authenticated/pcp.servicos.index.tsx";
const DETALHE = "src/routes/_authenticated/pcp.servicos.$modeloId.tsx";
const PRINT_FICHA = "src/components/producao/PrintFicha.tsx";
const FICHA_TECNICA = "src/components/producao/FichaTecnica.tsx";

/** Nomes importados de "@/components/producao/…" que têm 'Ficha' no nome (os documentos/botões de impressão da ficha). */
export function fichasImportadas(src: string): string[] {
  const out: string[] = [];
  const re = /import\s*\{([^}]*)\}\s*from\s*"@\/components\/producao\/[^"]*"/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    for (const n of m[1].split(",").map((s) => s.replace(/\btype\s+/, "").trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
      if (/ficha/i.test(n)) out.push(n);
    }
  }
  return out.sort();
}

// Qualquer outro caminho de impressão da ficha, de QUALQUER pasta: tags JSX com Ficha/Print/Imprim no nome (o ícone `Printer` do lucide é só botão)
// e identificadores importados com print/imprim no nome. Têm de ser EXATAMENTE a lista permitida de cada tela (fecha o furo de um documento/rotina
// novo importado de outra pasta, ex. `import { FichaNova } from "@/components/planejamento/x"` ou `@/lib/imprimir-ficha`).
const sem_icone = (n: string) => n !== "Printer";
export function tagsJsxDeFichaOuImpressao(src: string): string[] {
  const out = new Set<string>();
  for (const m of src.matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)) if (/Ficha|Print|Imprim/.test(m[1]) && sem_icone(m[1])) out.add(m[1]);
  return [...out].sort();
}
export function importadosDeImpressao(src: string): string[] {
  const out = new Set<string>();
  for (const m of src.matchAll(/import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*"[^"]+"/g)) {
    const nomes = [m[1], ...(m[2] ?? "").split(",").map((x) => x.replace(/\btype\s+/, "").trim().split(/\s+as\s+/).pop())].filter((x): x is string => !!x);
    for (const n of nomes) if (/print|imprim/i.test(n) && sem_icone(n)) out.add(n);
  }
  return [...out].sort();
}
const lista = (a: string[]) => JSON.stringify([...a].sort());

/** Violações da regra "mesmo documento, mesma rotina" para UM arquivo-tela. Vazio = ok. */
export function violacoes(src: string, papel: "sheet-ou-lista" | "detalhe"): string[] {
  const v: string[] = [];
  const sem = (cond: boolean, motivo: string) => { if (!cond) v.push(motivo); };
  // nenhuma das telas chama window.print direto: a impressão da ficha passa por PrintFicha / printWithImages
  sem(!/window\.print\s*\(/.test(src), "chama window.print() direto");
  if (papel === "sheet-ou-lista") {
    sem(/import\s*\{\s*PrintFicha\s*\}\s*from\s*"@\/components\/producao\/PrintFicha"/.test(src), "não importa o PrintFicha");
    sem(/<PrintFicha\s+modeloId=\{[^}]+\}\s+kind="tecnica"\s+token=\{/.test(src), 'não renderiza <PrintFicha modeloId=… kind="tecnica" token=…>');
    sem(JSON.stringify(fichasImportadas(src)) === JSON.stringify(["PrintFicha"]), `importa outro componente de ficha: ${fichasImportadas(src).join(", ")}`);
    sem(!/printWithImages/.test(src), "imprime a ficha por conta própria (printWithImages) em vez do PrintFicha");
    sem(lista(tagsJsxDeFichaOuImpressao(src)) === lista(["PrintFicha"]), `renderiza outro componente de ficha/impressão: ${tagsJsxDeFichaOuImpressao(src).join(", ")}`);
    sem(lista(importadosDeImpressao(src)) === lista(["PrintFicha"]), `importa outra rotina/componente de impressão: ${importadosDeImpressao(src).join(", ")}`);
  } else {
    sem(/import\s*\{\s*FichaTecnica\s*\}\s*from\s*"@\/components\/producao\/FichaTecnica"/.test(src), "não importa o FichaTecnica");
    sem(/<FichaTecnica\s+modeloId=\{modeloId\}\s*\/>/.test(src), "não renderiza <FichaTecnica modeloId={modeloId} />");
    sem(/import\s*\{\s*printWithImages\s*\}\s*from\s*"@\/lib\/print"/.test(src), "não importa printWithImages");
    sem(/<BotaoFichaTecnica\s+onImprimir=\{\(\)\s*=>\s*\{\s*setPrintTarget\("ficha"\);\s*printWithImages\(\);\s*\}\}/.test(src), "o botão da ficha não imprime por printWithImages()");
    sem(JSON.stringify(fichasImportadas(src)) === JSON.stringify(["BotaoFichaTecnica", "FichaTecnica"]), `importa outro componente de ficha: ${fichasImportadas(src).join(", ")}`);
    sem(lista(tagsJsxDeFichaOuImpressao(src)) === lista(["BotaoFichaTecnica", "FichaTecnica"]), `renderiza outro componente de ficha/impressão: ${tagsJsxDeFichaOuImpressao(src).join(", ")}`);
    sem(lista(importadosDeImpressao(src)) === lista(["printWithImages"]), `importa outra rotina/componente de impressão: ${importadosDeImpressao(src).join(", ")}`);
  }
  return v;
}

describe("Ficha Técnica: Sheet do Planejamento = lista de PCP › Serviços = detalhe de PCP › Serviços", () => {
  it(`Sheet do Planejamento: só o PrintFicha — ${MSG}`, () => {
    expect(violacoes(ler(SHEET), "sheet-ou-lista"), MSG).toEqual([]);
  });
  it(`lista de PCP › Serviços: só o PrintFicha — ${MSG}`, () => {
    expect(violacoes(ler(LISTA), "sheet-ou-lista"), MSG).toEqual([]);
  });
  it(`detalhe de PCP › Serviços: FichaTecnica + printWithImages — ${MSG}`, () => {
    expect(violacoes(ler(DETALHE), "detalhe"), MSG).toEqual([]);
  });

  it(`o PrintFicha monta o MESMO FichaTecnica e imprime por printWithImages (sem window.print próprio) — ${MSG}`, () => {
    const s = ler(PRINT_FICHA);
    expect(s, MSG).toMatch(/import\s*\{\s*FichaTecnica\s*\}\s*from\s*"@\/components\/producao\/FichaTecnica"/);
    expect(s, MSG).toMatch(/<FichaTecnica\s+modeloId=\{modeloId\}\s*\/>/);
    expect(s, MSG).toMatch(/import\s*\{\s*printWithImages\s*\}\s*from\s*"@\/lib\/print"/);
    expect(s, MSG).toMatch(/printWithImages\(/);
    expect(s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, ""), MSG).not.toMatch(/window\.print\s*\(/);
  });

  it(`FichaTecnica e PrintFicha leem do MESMO useFichaData — ${MSG}`, () => {
    expect(ler(FICHA_TECNICA), MSG).toMatch(/import\s*\{\s*useFichaData\s*\}\s*from\s*"@\/components\/producao\/cad\/useFichaData"/);
    expect(ler(FICHA_TECNICA), MSG).toMatch(/useFichaData\(modeloId\)/);
    expect(ler(PRINT_FICHA), MSG).toMatch(/import\s*\{\s*useFichaData\s*\}\s*from\s*"@\/components\/producao\/cad\/useFichaData"/);
    expect(ler(PRINT_FICHA), MSG).toMatch(/useFichaData\(modeloId\)/);
  });

  describe("o detector pega o desvio (meta-teste)", () => {
    it("trocar o PrintFicha por outro componente / imprimir direto / render de outra ficha => violação", () => {
      const ok = ler(SHEET);
      expect(violacoes(ok, "sheet-ou-lista")).toEqual([]);
      expect(violacoes(ok.replace('<PrintFicha modeloId={modeloId} kind="tecnica"', '<OutraFicha modeloId={modeloId} kind="tecnica"'), "sheet-ou-lista")).not.toEqual([]);
      expect(violacoes(ok + "\nwindow.print();\n", "sheet-ou-lista")).not.toEqual([]);
      expect(violacoes(ok.replace('import { PrintFicha } from "@/components/producao/PrintFicha";', 'import { PrintFicha } from "@/components/producao/PrintFicha";\nimport { FichaTecnica } from "@/components/producao/FichaTecnica";'), "sheet-ou-lista")).not.toEqual([]);
      expect(violacoes(ok + "\nprintWithImages();\n", "sheet-ou-lista")).not.toEqual([]);
    });
    it("documento/rotina de impressão NOVO vindo de OUTRA pasta (jsx ou import) => violação", () => {
      for (const [arq, papel] of [[SHEET, "sheet-ou-lista"], [LISTA, "sheet-ou-lista"], [DETALHE, "detalhe"]] as const) {
        const ok = ler(arq);
        expect(violacoes(ok, papel), arq).toEqual([]);
        const comDoc = 'import { FichaNova } from "@/components/planejamento/x";\n' + ok + "\nconst _x = <FichaNova modeloId={modeloId} />;\n";
        expect(violacoes(comDoc, papel), `${arq} + FichaNova`).not.toEqual([]);
        const comRotina = 'import { imprimirFicha } from "@/lib/imprimir-ficha";\n' + ok;
        expect(violacoes(comRotina, papel), `${arq} + imprimirFicha`).not.toEqual([]);
        const comTag = ok + "\nconst _y = <ImprimirFichaTecnica modeloId={modeloId} />;\n";
        expect(violacoes(comTag, papel), `${arq} + <ImprimirFichaTecnica>`).not.toEqual([]);
      }
    });
    it("os extratores enxergam o que as telas usam hoje (e ignoram o ícone Printer e os hooks da ficha do BOM)", () => {
      expect(tagsJsxDeFichaOuImpressao(ler(SHEET))).toEqual(["PrintFicha"]);
      expect(importadosDeImpressao(ler(SHEET))).toEqual(["PrintFicha"]);
      expect(tagsJsxDeFichaOuImpressao(ler(LISTA))).toEqual(["PrintFicha"]); // <Printer /> do lucide é só o botão
      expect(importadosDeImpressao(ler(LISTA))).toEqual(["PrintFicha"]);
      expect(tagsJsxDeFichaOuImpressao(ler(DETALHE))).toEqual(["BotaoFichaTecnica", "FichaTecnica"]);
      expect(importadosDeImpressao(ler(DETALHE))).toEqual(["printWithImages"]); // os componentes de ficha são cobertos por `fichasImportadas`/tags JSX
    });
    it("o detalhe de Serviços deixar de usar FichaTecnica/printWithImages => violação", () => {
      const ok = ler(DETALHE);
      expect(violacoes(ok, "detalhe")).toEqual([]);
      expect(violacoes(ok.replace("<FichaTecnica modeloId={modeloId} />", "<OutraFicha modeloId={modeloId} />"), "detalhe")).not.toEqual([]);
      expect(violacoes(ok.replace('setPrintTarget("ficha"); printWithImages();', 'setPrintTarget("ficha"); window.print();'), "detalhe")).not.toEqual([]);
      expect(violacoes(ok.replace('import { printWithImages } from "@/lib/print";', ""), "detalhe")).not.toEqual([]);
    });
  });
});
