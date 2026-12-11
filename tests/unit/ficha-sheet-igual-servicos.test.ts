// ANTI-DRIFT "Sheet = Serviços" (decisão do dono 10/12: "a ficha técnica de sheet deve ser da mesma maneira do serviços").
// As três telas que imprimem a Ficha Técnica — Sheet do Planejamento (PlanejamentoDetail), lista de PCP › Serviços e o detalhe de
// PCP › Serviços — têm de renderizar o MESMO documento (`FichaTecnica`, direto ou pelo `PrintFicha`) alimentado pelo MESMO
// `useFichaData`, e imprimir pela MESMA rotina (`printWithImages`, src/lib/print.ts). Se alguém trocar uma delas por outro
// documento/rotina de impressão da ficha (de QUALQUER pasta), este teste falha. Teste de fonte (lê o texto dos arquivos), no padrão
// de dev-sheet-oculto.test.ts.
//
// O que ele NÃO exige (refatoração legítima não pode quebrá-lo): ordem das props, o texto literal da chamada de impressão (arrow inline
// ou função nomeada, `await`/`void`), genéricos TS com nome parecido (`useState<FichaX>`), comentários. O que ele exige: os NOMES que
// as telas usam para imprimir a ficha são exatamente a lista permitida (abaixo) — documento/rotina novo, de qualquer pasta, falha.
// Impressão LEGÍTIMA e não relacionada à ficha (ex.: um botão de imprimir OC dentro do Sheet) entra em `NAO_RELACIONADAS`, com comentário.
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
const BOTAO = "src/components/producao/cad/BotaoFichaTecnica.tsx";

/**
 * Nomes de impressão que NÃO são a ficha e podem aparecer nas telas (ex.: `OcImprimirLinhaButton`). Vazio hoje. Acrescentar aqui, com um
 * comentário dizendo o que imprime, é a saída quando uma tela ganhar OUTRA impressão legítima — nunca para esconder uma 2ª ficha.
 */
const NAO_RELACIONADAS: readonly string[] = [];

type Papel = "sheet-ou-lista" | "detalhe";
/** O conjunto EXATO de nomes de ficha/impressão que cada papel de tela pode usar. */
const PERMITIDOS: Record<Papel, readonly string[]> = {
  "sheet-ou-lista": ["PrintFicha"],
  detalhe: ["BotaoFichaTecnica", "FichaTecnica", "printWithImages"],
};

/** Tira comentários (bloco e linha) — `window.print()` comentado não conta, e comentário não vira "uso". */
export function semComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

/** Tags JSX abertas (`<Nome`), SEM os genéricos TS (`useState<FichaX>`: o `<` vem colado numa palavra). */
export function tagsJsx(src: string): string[] {
  const out = new Set<string>();
  for (const m of semComentarios(src).matchAll(/(?<![\w$])<([A-Z][A-Za-z0-9_]*)/g)) out.add(m[1]);
  return [...out];
}

type Importado = { nome: string; de: string };
/** Tudo que a tela importa: nomeado (com `as`), default e namespace, com o módulo de origem. */
export function importados(src: string): Importado[] {
  const out: Importado[] = [];
  for (const m of semComentarios(src).matchAll(/import\s+(?:type\s+)?([^;"']*?)\s*from\s*"([^"]+)"/g)) {
    const [, clausula, de] = m;
    const chaves = /\{([^}]*)\}/.exec(clausula);
    const resto = clausula.replace(/\{[^}]*\}/, "");
    for (const d of resto.split(",").map((x) => x.trim().replace(/^\*\s+as\s+/, "")).filter(Boolean)) out.push({ nome: d, de });
    for (const n of (chaves?.[1] ?? "").split(",").map((x) => x.replace(/\btype\s+/, "").trim()).filter(Boolean)) out.push({ nome: n.split(/\s+as\s+/).pop()!.trim(), de });
  }
  return out;
}

/** Texto do abre-tag de `<Nome …>` (até o `>`/`/>` fora de chaves) — para checar props sem depender da ORDEM nem do formato. */
export function abreTag(src: string, nome: string): string | null {
  const s = semComentarios(src);
  const i = s.search(new RegExp(`(?<![\\w$])<${nome}(?![\\w$])`));
  if (i < 0) return null;
  let prof = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === "{") prof++;
    else if (c === "}") prof--;
    else if (c === ">" && prof === 0 && s[k - 1] !== "=") return s.slice(i, k + 1);
  }
  return null;
}

/** O que a tela usa para imprimir/mostrar a ficha: tags JSX com Ficha/Print/Imprim, importados com print/imprim (e, da pasta producao, com Ficha) e `printWithImages`. */
export function nomesDeFichaEImpressao(src: string): string[] {
  const out = new Set<string>();
  const nao = (n: string) => n !== "Printer" && !NAO_RELACIONADAS.includes(n); // `Printer` = ícone do lucide, só o desenho do botão
  for (const t of tagsJsx(src)) if (/Ficha|Print|Imprim/.test(t) && nao(t)) out.add(t);
  for (const { nome, de } of importados(src)) {
    if (/print|imprim/i.test(nome) && nao(nome)) out.add(nome);
    if (/ficha/i.test(nome) && /^@\/components\/producao\//.test(de) && nao(nome)) out.add(nome);
  }
  if (/(?<![\w$])printWithImages(?![\w$])/.test(semComentarios(src))) out.add("printWithImages");
  return [...out].sort();
}

const importa = (src: string, nome: string, de: string) => importados(src).some((i) => i.nome === nome && i.de === de);
const temProps = (tag: string | null, ...props: string[]) => !!tag && props.every((p) => new RegExp(`(?<![\\w$-])${p}\\s*=`).test(tag));

/** Violações da regra "mesmo documento, mesma rotina" para UM arquivo-tela. Vazio = ok. */
export function violacoes(src: string, papel: Papel): string[] {
  const v: string[] = [];
  const sem = (cond: boolean, motivo: string) => { if (!cond) v.push(motivo); };
  const limpo = semComentarios(src);
  sem(!/window\.print\s*\(/.test(limpo), "chama window.print() direto");
  const achados = nomesDeFichaEImpressao(src);
  const esperados = [...PERMITIDOS[papel]].sort();
  sem(JSON.stringify(achados) === JSON.stringify(esperados),
    `usa ${achados.join(", ") || "nada"} para a ficha, mas só ${esperados.join(", ")} é permitido (impressão legítima de OUTRA coisa entra em NAO_RELACIONADAS)`);
  if (papel === "sheet-ou-lista") {
    sem(importa(src, "PrintFicha", "@/components/producao/PrintFicha"), "não importa o PrintFicha");
    const tag = abreTag(src, "PrintFicha");
    sem(temProps(tag, "modeloId", "token") && /kind\s*=\s*"tecnica"/.test(tag ?? ""), 'não renderiza <PrintFicha modeloId=… kind="tecnica" token=…>');
  } else {
    sem(importa(src, "FichaTecnica", "@/components/producao/FichaTecnica"), "não importa o FichaTecnica");
    sem(temProps(abreTag(src, "FichaTecnica"), "modeloId"), "não renderiza <FichaTecnica modeloId=…>");
    sem(importa(src, "printWithImages", "@/lib/print"), "não importa printWithImages");
    const botao = abreTag(src, "BotaoFichaTecnica");
    sem(temProps(botao, "onImprimir", "modeloId"), "o botão da ficha não recebe onImprimir/modeloId (a prontidão dele é a da ficha)");
    // o onImprimir chama printWithImages: inline no próprio abre-tag OU numa função nomeada definida no arquivo
    const handler = /onImprimir\s*=\s*\{\s*([A-Za-z_$][\w$]*)\s*\}/.exec(botao ?? "")?.[1];
    const inline = /printWithImages\s*\(/.test(botao ?? "");
    const nomeada = !!handler && new RegExp(`(?:const|let|function)\\s+${handler}\\b[\\s\\S]{0,800}?printWithImages\\s*\\(`).test(limpo);
    sem(inline || nomeada, "o botão da ficha não imprime por printWithImages()");
  }
  return v;
}

const doc = (arq: string, papel: Papel) => it(`${arq.split("/").pop()}: só ${PERMITIDOS[papel].join(" + ")} — ${MSG}`, () => {
  expect(violacoes(ler(arq), papel), MSG).toEqual([]);
});

describe("Ficha Técnica: Sheet do Planejamento = lista de PCP › Serviços = detalhe de PCP › Serviços", () => {
  doc(SHEET, "sheet-ou-lista");
  doc(LISTA, "sheet-ou-lista");
  doc(DETALHE, "detalhe");

  it(`o PrintFicha monta o MESMO FichaTecnica e imprime por printWithImages (sem window.print próprio) — ${MSG}`, () => {
    const s = ler(PRINT_FICHA);
    expect(importa(s, "FichaTecnica", "@/components/producao/FichaTecnica"), MSG).toBe(true);
    expect(temProps(abreTag(s, "FichaTecnica"), "modeloId"), MSG).toBe(true);
    expect(importa(s, "printWithImages", "@/lib/print"), MSG).toBe(true);
    expect(semComentarios(s), MSG).toMatch(/printWithImages\s*\(/);
    expect(semComentarios(s), MSG).not.toMatch(/window\.print\s*\(/);
  });

  it(`FichaTecnica, PrintFicha e o botão do detalhe de Serviços leem do MESMO useFichaData — ${MSG}`, () => {
    for (const f of [FICHA_TECNICA, PRINT_FICHA, BOTAO]) {
      const s = ler(f);
      expect(importa(s, "useFichaData", "@/components/producao/cad/useFichaData"), `${f}: ${MSG}`).toBe(true);
      expect(semComentarios(s), `${f}: ${MSG}`).toMatch(/useFichaData\s*\(/);
    }
  });

  describe("o detector pega o desvio (meta-teste)", () => {
    const TELAS = [[SHEET, "sheet-ou-lista"], [LISTA, "sheet-ou-lista"], [DETALHE, "detalhe"]] as const;

    it("documento/rotina de impressão NOVO ou trocado, de QUALQUER pasta (jsx ou import), nas 3 telas => violação", () => {
      for (const [arq, papel] of TELAS) {
        const ok = ler(arq);
        expect(violacoes(ok, papel), arq).toEqual([]);
        const comDoc = 'import { FichaNova } from "@/components/planejamento/x";\n' + ok + "\nconst _x = <FichaNova modeloId={modeloId} />;\n";
        expect(violacoes(comDoc, papel), `${arq} + FichaNova`).not.toEqual([]);
        expect(violacoes('import { imprimirFicha } from "@/lib/imprimir-ficha";\n' + ok, papel), `${arq} + imprimirFicha`).not.toEqual([]);
        expect(violacoes(ok + "\nconst _y = <ImprimirFichaTecnica modeloId={modeloId} />;\n", papel), `${arq} + <ImprimirFichaTecnica>`).not.toEqual([]);
        expect(violacoes(ok + "\nwindow.print();\n", papel), `${arq} + window.print`).not.toEqual([]);
      }
    });

    it("trocar o PrintFicha do Sheet/lista por outro componente, ou 2º documento de ficha da pasta producao => violação", () => {
      for (const arq of [SHEET, LISTA]) {
        const ok = ler(arq);
        expect(violacoes(ok.replace("<PrintFicha", "<OutraFicha"), "sheet-ou-lista"), arq).not.toEqual([]);
        expect(violacoes('import { FichaTecnica } from "@/components/producao/FichaTecnica";\n' + ok, "sheet-ou-lista"), arq).not.toEqual([]);
        expect(violacoes(ok + "\nprintWithImages();\n", "sheet-ou-lista"), `${arq} + printWithImages por conta própria`).not.toEqual([]);
      }
    });

    it("o detalhe de Serviços deixar de usar FichaTecnica/printWithImages, ou o botão sair da prontidão da ficha => violação", () => {
      const ok = ler(DETALHE);
      expect(violacoes(ok.replace("<FichaTecnica ", "<OutraFicha "), "detalhe")).not.toEqual([]);
      expect(violacoes(ok.replace(/setPrintTarget\("ficha"\);\s*printWithImages\(\);/, 'setPrintTarget("ficha"); window.print();'), "detalhe")).not.toEqual([]);
      expect(violacoes(ok.replace('import { printWithImages } from "@/lib/print";', ""), "detalhe")).not.toEqual([]);
      const semModeloId = ok.replace("modeloId={modeloId} disabled={!cad?.id}", "disabled={!cad?.id}");
      expect(semModeloId, "o replace precisa ter mudado algo").not.toBe(ok);
      expect(violacoes(semModeloId, "detalhe")).not.toEqual([]);
    });

    it("o PrintFicha/FichaTecnica/botão deixarem de usar o useFichaData é pego pelo teste de fonte (sanidade do extrator)", () => {
      expect(importa(ler(BOTAO), "useFichaData", "@/components/producao/cad/useFichaData")).toBe(true);
      expect(importa(ler(BOTAO).replace("useFichaData", "useOutroHook"), "useFichaData", "@/components/producao/cad/useFichaData")).toBe(false);
    });
  });

  describe("refatoração LEGÍTIMA não derruba o anti-drift (M1)", () => {
    it("genérico TS com nome parecido (useState<FichaX>, useRef<PrintY>) não é componente", () => {
      for (const [arq, papel] of [[SHEET, "sheet-ou-lista"], [DETALHE, "detalhe"]] as const) {
        const ok = ler(arq) + "\nconst [_a, _b] = useState<FichaX | null>(null);\nconst _r = useRef<PrintY>(null);\ntype _T = Array<ImprimirFichaRow>;\n";
        expect(violacoes(ok, papel), arq).toEqual([]);
      }
    });

    it("ordem das props e quebra de linha no <PrintFicha> são livres", () => {
      for (const arq of [SHEET, LISTA]) {
        const ok = ler(arq);
        const reordenado = ok.replace(/<PrintFicha\s+([^>]*?)\s*\/>/, (_m, props: string) => {
          const partes = props.match(/\w+=(?:\{[^}]*\}|"[^"]*")/g) ?? [];
          return `<PrintFicha\n  ${partes.reverse().join("\n  ")}\n/>`;
        });
        expect(reordenado, `${arq}: o replace precisa ter mudado algo`).not.toBe(ok);
        expect(violacoes(reordenado, "sheet-ou-lista"), arq).toEqual([]);
      }
    });

    it("o handler do botão pode ser função nomeada (com await/void), não só a arrow inline", () => {
      const ok = ler(DETALHE);
      const nomeado = ok
        .replace(/onImprimir=\{\(\) => \{ setPrintTarget\("ficha"\); printWithImages\(\); \}\}/, "onImprimir={imprimirFicha}")
        .replace(/(\n\s*)return \(/, '$1const imprimirFicha = async () => { setPrintTarget("ficha"); await printWithImages(); };$1return (');
      expect(nomeado, "o replace precisa ter mudado algo").not.toBe(ok);
      expect(violacoes(nomeado, "detalhe")).toEqual([]);
      // e uma função nomeada que NÃO imprime por printWithImages continua sendo violação
      expect(violacoes(nomeado.replace("await printWithImages();", "window.print();"), "detalhe")).not.toEqual([]);
    });

    it("window.print() só em comentário não conta; props extras no PrintFicha/botão não quebram", () => {
      const ok = ler(SHEET) + "\n// antes: window.print(); (trocado pelo PrintFicha)\n/* window.print() */\n";
      expect(violacoes(ok, "sheet-ou-lista")).toEqual([]);
    });

    it("impressão LEGÍTIMA e não relacionada à ficha: falha até entrar em NAO_RELACIONADAS (mensagem diz como)", () => {
      const comOutra = ler(SHEET) + "\nconst _o = <OcImprimirLinhaButton oc={oc} />;\n";
      const [msg] = violacoes(comOutra, "sheet-ou-lista");
      expect(msg).toMatch(/NAO_RELACIONADAS/);
      expect(NAO_RELACIONADAS, "vazio hoje: nenhuma impressão alheia nas 3 telas").toEqual([]);
    });
  });

  describe("os extratores enxergam o que as telas usam hoje", () => {
    it("só os nomes permitidos (ícone Printer e hooks da ficha do BOM ficam de fora)", () => {
      expect(nomesDeFichaEImpressao(ler(SHEET))).toEqual(["PrintFicha"]);
      expect(nomesDeFichaEImpressao(ler(LISTA))).toEqual(["PrintFicha"]); // <Printer /> do lucide é só o botão
      expect(nomesDeFichaEImpressao(ler(DETALHE))).toEqual(["BotaoFichaTecnica", "FichaTecnica", "printWithImages"]);
    });
    it("genérico não é tag; JSX depois de `>` e `(` é", () => {
      expect(tagsJsx("const a = useState<FichaX>(null); const b = <div><PrintZ/></div>; const c = (<Foo/>);").sort()).toEqual(["Foo", "PrintZ"]);
    });
  });
});
