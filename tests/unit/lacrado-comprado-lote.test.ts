// Lacrado × produto COMPRADO — achado M3 da revisão da 8A: no Salvar em LOTE, um produto pode ser recusado por lacre (`lacrado_grade_travada`) e outro ter um erro de verdade (regra do banco, rede…).
// O `onError` só mostra UM erro; se fosse o do lacre, o erro real do outro produto ficava escondido (e vice-versa). Agora os dois aparecem: o do lacre sai no Salvar (com a releitura da lista) e o outro segue
// pelo `onError`, como sempre. Erro já revertido na tela (`revertidoLocal`, que já avisou) não conta como "outro erro".
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { falhasMistasDoLote } from "@/lib/lacrado-telas";

const lacre = { code: "42501", message: "lacrado_grade_travada" };
const real = { code: "P0001", message: "A soma das variantes difere da quantidade total" };
const ehLacre = (e: unknown) => (e as { message?: string } | null)?.message === "lacrado_grade_travada";

describe("falhasMistasDoLote", () => {
  it("lacre + erro de verdade no mesmo lote: devolve os dois", () => {
    expect(falhasMistasDoLote([lacre, real], ehLacre)).toEqual({ lacre, outra: real });
    expect(falhasMistasDoLote([real, lacre], ehLacre)).toEqual({ lacre, outra: real }); // a ordem do rascunho não importa
  });
  it("só lacre, ou só erro comum: null (o fluxo de sempre)", () => {
    expect(falhasMistasDoLote([lacre, lacre], ehLacre)).toBeNull();
    expect(falhasMistasDoLote([real], ehLacre)).toBeNull();
    expect(falhasMistasDoLote([], ehLacre)).toBeNull();
  });
  it("o outro erro já foi revertido e avisado na tela (`revertidoLocal`): não é 'outro erro' — o lacre segue sozinho", () => {
    expect(falhasMistasDoLote([lacre, { ...real, revertidoLocal: true }], ehLacre)).toBeNull();
  });
  it("com vários erros comuns, pega o primeiro que NÃO foi revertido", () => {
    const r2 = { code: "P0001", message: "outro" };
    expect(falhasMistasDoLote([{ ...real, revertidoLocal: true }, r2, lacre], ehLacre)).toEqual({ lacre, outra: r2 });
  });
});

describe("fiação nos dois Sheets: o Salvar em lote mostra o lacre E o erro real", () => {
  const trecho = (arq: string) => {
    const f = readFileSync(arq, "utf8");
    const i = f.indexOf("const realFalha = outrasFalhas.find(");
    expect(i).toBeGreaterThan(0);
    return f.slice(i, f.indexOf("return { totalConflitos", i));
  };
  for (const [nome, arq, chave] of [
    ["Produto Acabado", "src/components/produto-acabado/ProdutoAcabadoSheet.tsx", "produtos-acabados"],
    ["Produto Importado", "src/components/produto-importado/ProdutoImportadoSheet.tsx", "produtos-importados"],
  ] as const) {
    it(`${nome}: lacre + outro erro → toast do lacre + releitura da lista; o outro erro é lançado ao onError`, () => {
      const t = trecho(arq);
      expect(t).toMatch(/const mista = falhasMistasDoLote\(outrasFalhas\.map\(\(r\) => r\.reason\), \(e\) => !!mensagemLacrado\(e\)\);/);
      expect(t).toMatch(/if \(mista\) \{\s*toast\.error\(mensagemErro\(mista\.lacre,/);
      expect(t).toContain(`queryKey: ["${chave}", colecaoId]`);
      expect(t).toMatch(/throw mista\.outra;/);
      // o fluxo de sempre continua depois
      expect(t.indexOf("throw mista.outra;")).toBeLessThan(t.indexOf("if (outrasFalhas.length > 0) throw realFalha.reason;"));
    });
  }
});

// ── M5: produto lacrado com a soma das variantes ≠ Qtd total não pode ficar com um aviso que manda fazer o que a tela não deixa ──────────────────────────────
import { textoSomaNaoBateLacrado } from "@/lib/lacrado-telas";

describe("textoSomaNaoBateLacrado (produto fechado: 'Redistribuir por peso' e a correção à mão estão travados)", () => {
  it("diz a soma, o total, o produto e a saída: reabrir o lacrado", () => {
    const t = textoSomaNaoBateLacrado({ nome: "Camisa", soma: 28, total: 30, porNome: "Bia" });
    expect(t).toContain("(28)");
    expect(t).toContain("(30)");
    expect(t).toContain('"Camisa"');
    expect(t).toContain("lacrado por Bia");
    expect(t).toContain("reabra o lacrado");
    expect(t).not.toMatch(/Redistribuir por peso/);
  });
  it("sem o nome de quem fechou, sem 'por'", () => {
    expect(textoSomaNaoBateLacrado({ nome: "Camisa", soma: 1, total: 2 })).toContain("O produto está lacrado e");
  });
});

describe("Produto Acabado: as 2 mensagens da regra da soma usam o texto do lacre quando o produto está fechado", () => {
  const f = readFileSync("src/components/produto-acabado/ProdutoAcabadoSheet.tsx", "utf8");
  it("no Salvar de UM produto (Fazer pedido / Criar card)", () => {
    const c = f.slice(f.indexOf("const salvarUmProduto = async"), f.indexOf("// Integração (F4) — Fix round 1 (I-1/M-3, ruling da revisão)"));
    expect(c).toMatch(/p0\.modeloLacre\?\.lacrado\s*\?\s*textoSomaNaoBateLacrado\(\{ nome: p0\.nome, soma: somaPecas\(p0\), total: p0\.qtd_total, porNome: p0\.modeloLacre\.porNome \}\)/);
    expect(c).toContain('use "Redistribuir por peso" ou corrija manualmente.'); // o texto de sempre para o produto aberto
  });
  it("no Salvar em lote: produto fechado primeiro, com o texto do lacre", () => {
    const c = f.slice(f.indexOf("const invalidas = lista.filter"), f.indexOf("// allSettled (não all)"));
    expect(c).toMatch(/invalidas\.filter\(\(p\) => p\.modeloLacre\?\.lacrado\)/);
    expect(c).toMatch(/textoSomaNaoBateLacrado\(/);
    expect(c).toContain('use "Redistribuir por peso" ou corrija manualmente em:');
  });
});
