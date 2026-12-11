// NCM só com 8 números no Importar Dados (dono, 11/12): planilha de produto, tecido e aviamento.
//  - "6109.10.00" vira "61091000" (o ponto é só formatação);
//  - texto que não fecha 8 números ("abc", 7 números, 9+) = ERRO da linha (nada vai ao servidor e o NCM existente nunca é apagado);
//  - vazio continua permitido (e a decisão "complementar" não apaga o NCM do item — `decisao.ts`);
//  - a edição da célula na análise revalida (corrigir o NCM tira o erro).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { tecidoDescriptor } from "@/lib/import/entities/tecido.descriptor";
import { aviamentoDescriptor } from "@/lib/import/entities/aviamento.descriptor";
import { agregar } from "@/lib/import/aggregate";
import { MSG_NCM_INVALIDO } from "@/lib/ncm";
import type { EntidadeAgregada, EntityImportDescriptor, LookupMaps, RawRow } from "@/lib/import/types";

const gradeMap = new Map<string, string>();
for (const k of ["38|P", "40|M"]) {
  const [n, s] = k.split("|");
  gradeMap.set(k.toLowerCase(), k);
  gradeMap.set(n.toLowerCase(), k);
  gradeMap.set(s.toLowerCase(), k);
}
const maps: LookupMaps = {
  grupos: new Map([["roupas", "grp-roupas"]]),
  categorias: new Map([["camisa", "cat-camisa"], ["malha", "cat-malha"], ["ziper", "cat-ziper"]]),
  sub1: new Map(),
  sub2: new Map(),
  colecoes: new Map(),
  cores: new Map([["azul", "cor-azul"]]),
  apelidos: new Map(),
  fornecedores: new Map(),
  representantes: new Map(),
  tamanhos: gradeMap,
  linhas: new Map(),
  categorias_tecido: new Map(),
  materiais_aviamento: new Map(),
  subcategorias: new Map(),
  materiais: new Map(),
  intervalos: new Map(),
  meses: new Map(),
  anos: new Map(),
};
const row = (over: Record<string, string>): RawRow => ({ __linha: 2, nome: "Item", cor_base: "Azul", ...over }) as RawRow;

type Caso = { nome: string; desc: EntityImportDescriptor; base: Record<string, string> };
const CASOS: Caso[] = [
  { nome: "produto", desc: produtoDescriptor, base: { tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa" } },
  { nome: "tecido", desc: tecidoDescriptor, base: { nome: "Malha Fiore", unidade: "metro", categorias: "Malha" } },
  { nome: "aviamento", desc: aviamentoDescriptor, base: { nome: "Zíper", categoria: "Zíper" } },
];
const erroNcm = (r: { problemas: { nivel: string; campo?: string; mensagem: string }[] }) =>
  r.problemas.find((p) => p.nivel === "erro" && p.campo === "ncm");

describe.each(CASOS)("Importar $nome — NCM só com 8 números", ({ desc, base }) => {
  it("'6109.10.00' vira '61091000' (o ponto some) e a linha NÃO tem erro de NCM", () => {
    const r = desc.resolve(row({ ...base, ncm: "6109.10.00" }), maps);
    expect(r.cabecalho.ncm).toBe("61091000");
    expect(erroNcm(r)).toBeUndefined();
  });

  it("'61091000' limpo passa como está; vazio/espaço = null SEM erro (o NCM é opcional)", () => {
    expect(desc.resolve(row({ ...base, ncm: "61091000" }), maps).cabecalho.ncm).toBe("61091000");
    for (const vazio of ["", "   "]) {
      const r = desc.resolve(row({ ...base, ncm: vazio }), maps);
      expect(r.cabecalho.ncm).toBeNull();
      expect(erroNcm(r)).toBeUndefined();
    }
  });

  it("'abc' vira ERRO da linha com o texto do dono (e o valor fica como veio, para a tela mostrar)", () => {
    const r = desc.resolve(row({ ...base, ncm: "abc" }), maps);
    expect(erroNcm(r)?.mensagem).toBe(MSG_NCM_INVALIDO);
    expect(r.cabecalho.ncm).toBe("abc");
  });

  it("7 números e 9+ números = ERRO (nunca corta em silêncio)", () => {
    for (const ruim of ["6109100", "6109.10.0", "610910001", "6109100012"]) {
      const r = desc.resolve(row({ ...base, ncm: ruim }), maps);
      expect(erroNcm(r)?.mensagem).toBe(MSG_NCM_INVALIDO);
    }
  });

  it("a linha com NCM inválido não é importável (erro bloqueante), a corrigida é", () => {
    const ag = agregar(desc, [row({ ...base, ncm: "abc" })], maps);
    const e = ag.entidades[0] as EntidadeAgregada;
    expect(e.problemas.some((p) => p.nivel === "erro" && p.campo === "ncm")).toBe(true);
    // a pessoa corrige na grade da análise: `revalidar` recalcula e o erro some
    const corrigida = { ...e, cabecalho: { ...e.cabecalho, ncm: "61091000" } };
    expect(desc.revalidar!(corrigida).some((p) => p.campo === "ncm")).toBe(false);
    // e digitar de novo algo que não fecha 8 volta a acusar
    const curta = { ...e, cabecalho: { ...e.cabecalho, ncm: "6109" } };
    expect(desc.revalidar!(curta).find((p) => p.campo === "ncm")?.mensagem).toBe(MSG_NCM_INVALIDO);
  });
});

describe("modelo da planilha: exemplo e dica do NCM", () => {
  it.each([
    ["produto", produtoDescriptor, "61091000"],
    ["tecido", tecidoDescriptor, "60063200"],
    ["aviamento", aviamentoDescriptor, "96071100"],
  ] as const)("%s: exemplo com 8 números e dica 'sem ponto'", (_n, desc, exemplo) => {
    const col = desc.colunas.find((c) => c.key === "ncm")!;
    expect(col.exemplo).toBe(exemplo);
    expect(col.hint).toMatch(/8 números, sem ponto/);
  });
});

// Teste de FONTE: cada descritor lê o NCM por `ncmDaPlanilha` (resolve E revalidar — a edição da célula na análise revalida) e a grade da análise
// filtra o que a pessoa digita/cola no NCM pelo filtro único.
describe("fontes do Importar Dados usam @/lib/ncm", () => {
  const ler = (rel: string) => readFileSync(resolve(__dirname, "../../", rel), "utf8");
  it.each([
    ["produto", "src/lib/import/entities/produto.descriptor.ts"],
    ["tecido", "src/lib/import/entities/tecido.descriptor.ts"],
    ["aviamento", "src/lib/import/entities/aviamento.descriptor.ts"],
  ])("%s: ncmDaPlanilha no resolve e no revalidar", (_nome, arquivo) => {
    const s = ler(arquivo);
    expect(s).toMatch(/import \{ ncmDaPlanilha \} from "@\/lib\/ncm"/);
    expect(s.match(/ncmDaPlanilha\(/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it("grade da análise: o NCM digitado passa por filtrarNcm e o colar por aoColarNcm", () => {
    const s = ler("src/components/importar/TabelaAnalise.tsx");
    expect(s).toMatch(/import \{[^}]*\bfiltrarNcm\b[^}]*\} from "@\/lib\/ncm"/);
    expect(s).toContain('c.campoId === "ncm" ? filtrarNcm(x) : x');
    expect(s).toMatch(/onPaste=\{c\.campoId === "ncm" \? \(e\) => aoColarNcm\(e,/);
  });
});
