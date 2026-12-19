// Lacrado × produto COMPRADO — achado I2 da revisão da 8A: o caminho do P0409 (revisão: outra pessoa salvou o produto no meio do meu Salvar) refazia o merge por conta própria e NÃO passava pelo
// gancho do lacre. Se essa mesma pessoa tinha FECHADO o produto, a reconciliação gravava o `fresh` (já lacrado) como base e a grade que eu tinha digitado ficava suja; dali em diante `aplicarLacreNoMerge`
// via "base já lacrada" e nunca mais restaurava: campos travados (não dá nem para desfazer) e todo Salvar recusado com `lacrado_grade_travada` — a tela presa.
// Aqui: (a) a sequência do P0409 com `mergeDraft` real; (b) o que acontece sem o gancho (o defeito); (c) a fiação nos DOIS Sheets (a função de reconciliação passa pelo gancho).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { aplicarLacreNoMerge, desfazerGradeCompradaLacrada } from "@/lib/lacrado-telas";
import { mergeDraft } from "@/lib/colab/merge";
import type { Lacre } from "@/lib/lacrado";

type V = { ordem: number; cor_id: string | null; cor_apelido_id: string | null; peso: number; qtd: number };
type P = { id: string; nome: string; grade_proporcao: Record<string, number>; qtd_total: number; composicao: string; variantes: V[]; modeloLacre?: Lacre };
const v = (ordem: number, qtd: number): V => ({ ordem, cor_id: `cor${ordem}`, cor_apelido_id: null, peso: 1, qtd });
const produto = (lacre: Lacre, variantes: V[], over: Partial<P> = {}): P => ({ id: "p1", nome: "Camisa", grade_proporcao: { "38|P": 1, "40|M": 2 }, qtd_total: 30, composicao: "algodão", variantes, modeloLacre: lacre, ...over });
const ABERTO: Lacre = { lacrado: false, em: null, porNome: null };
const LACRADO: Lacre = { lacrado: true, em: "2026-12-19T01:00:00Z", porNome: "Bia" };

/** O trecho de `reconciliarProdutoP0409`: `touched` = campos que a pessoa mexeu vs a base; merge 3-vias; depois o lacre. */
function reconciliar(base: P, meu: P, fresh: P) {
  const touched = new Set((Object.keys(meu) as (keyof P)[]).filter((k) => k !== "modeloLacre" && JSON.stringify(meu[k]) !== JSON.stringify(base[k])) as string[]);
  const m = mergeDraft({ base: base as any, draft: meu as any, fresh: fresh as any, touched });
  return { m, lac: aplicarLacreNoMerge(m as any as { valor: P; conflitos: typeof m.conflitos }, base, fresh) };
}

describe("P0409 + lacre novo: a reconciliação devolve a grade ao valor salvo", () => {
  // Eu digitei a grade (qtd da cor 1 = 99, total 119, proporção nova) E a composição; a outra pessoa salvou o produto (mudou o nome) e o FECHOU.
  const base = produto(ABERTO, [v(1, 10), v(2, 20)]);
  const meu = produto(ABERTO, [v(1, 99), v(2, 20)], { qtd_total: 119, grade_proporcao: { "38|P": 4 }, composicao: "linho" });
  const fresh = produto(LACRADO, [v(1, 10), v(2, 20)], { nome: "Camisa Nova" });

  it("a grade volta ao servidor, o resto da minha edição fica, a edição dela entra, sem conflito de grade", () => {
    const { lac } = reconciliar(base, meu, fresh);
    expect(lac.aviso).toEqual({ porNome: "Bia" });
    expect(lac.valor.qtd_total).toBe(30);
    expect(lac.valor.grade_proporcao).toEqual({ "38|P": 1, "40|M": 2 });
    expect(lac.valor.variantes.map((x) => x.qtd)).toEqual([10, 20]);
    expect(lac.valor.composicao).toBe("linho"); // o que eu digitei fora da grade fica
    expect(lac.valor.nome).toBe("Camisa Nova"); // o que ela salvou entra
    expect(lac.conflitos.map((c) => c.path)).not.toContain("qtd_total");
    expect(lac.conflitos.map((c) => c.path)).not.toContain("grade_proporcao");
    expect(lac.conflitos.map((c) => c.path)).not.toContain("variantes");
  });

  it("o Salvar seguinte passa: o que ele manda tem a MESMA grade do servidor (o gatilho não recusa)", () => {
    const { lac } = reconciliar(base, meu, fresh);
    expect(desfazerGradeCompradaLacrada(lac.valor, fresh).mudou).toBe(false);
  });

  it("sem o gancho (o defeito): o merge cru deixa a grade suja e a rodada seguinte NUNCA restaura, porque a base já é lacrada", () => {
    const { m } = reconciliar(base, meu, fresh);
    expect(m.valor.qtd_total).toBe(119); // grade digitada ficou
    // a reconciliação gravou `fresh` (lacrado) como base; o merge periódico seguinte:
    const proxima = aplicarLacreNoMerge({ valor: m.valor as P, conflitos: m.conflitos }, fresh, fresh);
    expect(proxima.aviso).toBeNull(); // "já era lacrado": não restaura
    expect(proxima.valor.qtd_total).toBe(119); // tela presa
  });

  it("com o gancho já na reconciliação, a rodada seguinte não tem mais nada a fazer", () => {
    const { lac } = reconciliar(base, meu, fresh);
    const proxima = aplicarLacreNoMerge({ valor: lac.valor, conflitos: lac.conflitos }, fresh, fresh);
    expect(proxima.aviso).toBeNull();
    expect(proxima.valor.qtd_total).toBe(30);
  });

  it("P0409 sem lacre novo (produto segue aberto): o merge fica como veio", () => {
    const { m, lac } = reconciliar(base, meu, produto(ABERTO, [v(1, 10), v(2, 20)], { nome: "Camisa Nova" }));
    expect(lac.aviso).toBeNull();
    expect(lac.valor).toBe(m.valor);
  });
});

describe("fiação: a reconciliação do P0409 passa pelo gancho do lacre nos dois Sheets", () => {
  const corpo = (arq: string, de: string, ate: string) => {
    const f = readFileSync(arq, "utf8");
    const i = f.indexOf(de);
    expect(i, `${arq}: início de ${de}`).toBeGreaterThan(0);
    const j = f.indexOf(ate, i);
    expect(j, `${arq}: fim de ${ate}`).toBeGreaterThan(i);
    return f.slice(i, j);
  };

  it("Produto Acabado: depois do mergeDraft e antes de gravar o fundido, usa aplicarLacreNoMerge e avisa", () => {
    const c = corpo("src/components/produto-acabado/ProdutoAcabadoSheet.tsx", "const reconciliarProdutoP0409 = async", "const salvarUmProduto = async");
    const iMerge = c.indexOf("mergeDraft(");
    const iLacre = c.indexOf("aplicarLacreNoMerge(");
    const iFundido = c.indexOf("const fundido");
    expect(iMerge).toBeGreaterThan(0);
    expect(iLacre).toBeGreaterThan(iMerge);
    expect(iFundido).toBeGreaterThan(iLacre);
    expect(c).toMatch(/base as ProdutoDraft, fresh as ProdutoDraft/);
    expect(c).toMatch(/textoGradeDesfeitaPeloLacre\(\{ produto: p\.nome, porNome: lac\.aviso\.porNome \}\)/);
    expect(c).toMatch(/m\.conflitos = lac\.conflitos/);
  });

  it("Produto Importado: depois do acoplamento do par de preço e antes de gravar o fundido, usa aplicarLacreNoMerge e avisa", () => {
    const c = corpo("src/components/produto-importado/ProdutoImportadoSheet.tsx", "const reconciliarProdutoP0409 = async", "const salvarUmProduto = async");
    const iAtacado = c.indexOf("acoplarParAtacado(");
    const iLacre = c.indexOf("aplicarLacreNoMerge(");
    const iFundido = c.indexOf("const fundido");
    expect(iAtacado).toBeGreaterThan(0);
    expect(iLacre).toBeGreaterThan(iAtacado);
    expect(iFundido).toBeGreaterThan(iLacre);
    expect(c).toMatch(/base as ProdutoImportadoDraft, fresh as ProdutoImportadoDraft/);
    expect(c).toMatch(/textoGradeDesfeitaPeloLacre\(\{ produto: d\.nome, porNome: lac\.aviso\.porNome \}\)/);
    expect(c).toMatch(/m\.conflitos = lac\.conflitos/);
  });
});
