// E2 (grade do Produto Acabado/Importado <-> card em mão dupla) — a regra PURA das telas do produto (`src/lib/grade-comprado-produto.ts`).
import { describe, it, expect } from "vitest";
import {
  donoDoProduto, gradeTravadaPelaOc, textoGradeTravada, manterGradeDoProduto, planejadaXRealPorCor, ocDifereDoProduto, aplicarOcNoMerge, textoGradeDesfeitaPelaOc,
} from "@/lib/grade-comprado-produto";
import { validarDraft, emptyDraft } from "@/components/produto-importado/shared";
import { readFileSync } from "node:fs";
import { TEXTO_GRADE_REAL_EXISTE } from "@/lib/grade-comprado";

const celula = (pedida: number, recebida = 0, defeito = 0) => ({ pedida, recebida, defeito });

describe("donoDoProduto / textoGradeTravada", () => {
  it("sem OC = livre (nada travado, sem aviso); OC encomendada = oc (aviso com o número); item recebido = real", () => {
    expect(donoDoProduto(null).estado).toBe("livre");
    expect(gradeTravadaPelaOc(donoDoProduto(null))).toBe(false);
    expect(textoGradeTravada(donoDoProduto(null))).toBeNull();
    const oc = donoDoProduto({ status: "encomendado", numero: "BELDIV-1" });
    expect(oc.estado).toBe("oc");
    expect(gradeTravadaPelaOc(oc)).toBe(true);
    expect(textoGradeTravada(oc)).toBe("Ajuste pela OC nº BELDIV-1.");
    const real = donoDoProduto({ status: "recebido", numero: "BELDIV-1" });
    expect(real.estado).toBe("real");
    expect(gradeTravadaPelaOc(real)).toBe(true);
    expect(textoGradeTravada(real)).toBe(TEXTO_GRADE_REAL_EXISTE);
  });
  it("status estranho conta como encomendado (nunca 'livre' por engano) e OC sem número vira 'Ajuste pela OC.'", () => {
    expect(donoDoProduto({ status: "xyz", numero: null }).estado).toBe("oc");
    expect(textoGradeTravada(donoDoProduto({ status: null, numero: null }))).toBe("Ajuste pela OC.");
  });
});

describe("manterGradeDoProduto — a grade não muda com OC/recebimento", () => {
  const atual = {
    nome: "Blusa", grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10,
    variantes: [
      { ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 6, distribuicao: { a: 1 } },
      { ordem: 2, cor_id: "rosa", cor_apelido_id: null, peso: 2, qtd: 4 },
    ],
  };
  it("igual: devolve o MESMO objeto e mudou=false (nome/preço/foto mudando não conta)", () => {
    const r = manterGradeDoProduto({ ...atual, nome: "Outro nome" }, atual);
    expect(r.mudou).toBe(false);
  });
  it("quantidade total, proporção, qtd, peso, cor e apelido voltam ao que o produto tinha; o nome da pessoa fica", () => {
    const proposto = {
      ...atual, nome: "Novo", qtd_total: 12, grade_proporcao: { P: 2, M: 1, G: 1 },
      variantes: [
        { ...atual.variantes[0], qtd: 8, peso: 5, cor_id: "verde", cor_apelido_id: "claro" },
        atual.variantes[1],
      ],
    };
    const r = manterGradeDoProduto(proposto, atual);
    expect(r.mudou).toBe(true);
    expect(r.draft.nome).toBe("Novo");
    expect(r.draft.qtd_total).toBe(10);
    expect(r.draft.grade_proporcao).toEqual({ P: 1, M: 1, G: 1 });
    expect(r.draft.variantes.map((v) => [v.ordem, v.cor_id, v.cor_apelido_id, v.peso, v.qtd])).toEqual([[1, "azul", null, 1, 6], [2, "rosa", null, 2, 4]]);
  });
  it("cor nova sai; cor tirada volta; a distribuição por loja da pessoa fica (não é da grade)", () => {
    const comNova = { ...atual, variantes: [...atual.variantes, { ordem: 3, cor_id: "x", cor_apelido_id: null, peso: 1, qtd: 0 }] };
    expect(manterGradeDoProduto(comNova, atual).draft.variantes.map((v) => v.ordem)).toEqual([1, 2]);
    const semUma = { ...atual, variantes: [atual.variantes[0]] };
    expect(manterGradeDoProduto(semUma, atual).draft.variantes.map((v) => v.ordem)).toEqual([1, 2]);
    const soDist = { ...atual, variantes: [{ ...atual.variantes[0], distribuicao: { b: 9 } }, atual.variantes[1]] };
    const r = manterGradeDoProduto(soDist, atual);
    expect(r.mudou).toBe(false);
    expect(r.draft.variantes[0].distribuicao).toEqual({ b: 9 });
  });
});

describe("planejadaXRealPorCor — a conta do recebimento (real = max(0, recebida − defeito))", () => {
  it("soma por cor (pela ordem) e no total; defeito maior que a recebida conta 0; cor sem linha na OC fica 0 × 0", () => {
    const g = { "1": { P: celula(4, 3, 1), M: celula(3, 3, 0), G: celula(3, 1, 5) }, "2": { UN: celula(5, 5, 0) } };
    const r = planejadaXRealPorCor(g, [1, 2, 3]);
    expect(r.linhas).toEqual([{ ordem: 1, planejada: 10, real: 5 }, { ordem: 2, planejada: 5, real: 5 }, { ordem: 3, planejada: 0, real: 0 }]);
    expect(r.planejada).toBe(15);
    expect(r.real).toBe(10);
  });
  it("dado malformado conta 0, nunca estoura", () => {
    expect(planejadaXRealPorCor(null, [1]).linhas).toEqual([{ ordem: 1, planejada: 0, real: 0 }]);
    expect(planejadaXRealPorCor({ "1": "x" }, [1]).linhas[0]).toEqual({ ordem: 1, planejada: 0, real: 0 });
    expect(planejadaXRealPorCor({ "1": { P: null, M: { pedida: "a" } } }, [1]).linhas[0]).toEqual({ ordem: 1, planejada: 0, real: 0 });
  });
});

describe("ocDifereDoProduto — custo fechado: a OC mudou e o produto não (E-d3)", () => {
  const produto = { qtd_total: 10, variantes: [{ ordem: 1, qtd: 6 }, { ordem: 2, qtd: 4 }] };
  const gradeIgual = { "1": { P: celula(3), M: celula(3) }, "2": { P: celula(4) } };
  it("igual ao produto = não difere; total diferente = difere; cor diferente com o mesmo total = difere", () => {
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: gradeIgual }, produto)).toBe(false);
    expect(ocDifereDoProduto({ qtd_total: 12, grade_detalhe: gradeIgual }, produto)).toBe(true);
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: { "1": { P: celula(5), M: celula(3) }, "2": { P: celula(2) } } }, produto)).toBe(true);
  });
  it("sem OC = não difere; OC sem grade compara só o total; cor da OC que o produto não tem = difere", () => {
    expect(ocDifereDoProduto(null, produto)).toBe(false);
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: {} }, produto)).toBe(false);
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: { ...gradeIgual, "9": { P: celula(1) } } }, produto)).toBe(true);
  });
});

// ── I-3: a OC chegou por outra pessoa com a grade em edição aqui ──────────────────────────────────────────────────────────
describe("aplicarOcNoMerge (molde do lacre no merge dos Sheets)", () => {
  const prod = (over: Record<string, unknown> = {}) => ({
    nome: "Blusa", oc: null as null | { status: string; numero: string }, grade_proporcao: { P: 1, M: 1 }, qtd_total: 10,
    variantes: [
      { ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 6, distribuicao: {} },
      { ordem: 2, cor_id: "rosa", cor_apelido_id: null, peso: 1, qtd: 4, distribuicao: {} },
    ],
    ...over,
  });
  const comOc = { status: "encomendado", numero: "BELDIV-7" };

  it("OC chegou (base livre, fresh com OC) e a grade do rascunho estava editada: a grade volta ao salvo, o resto fica, os conflitos da grade somem, 1 aviso", () => {
    const base = prod(); const fresh = prod({ oc: comOc });
    const meu = prod({ qtd_total: 20, nome: "Blusa nova", variantes: [{ ...base.variantes[0], qtd: 12, peso: 3 }, base.variantes[1], { ordem: 3, cor_id: "preto", cor_apelido_id: null, peso: 1, qtd: 8, distribuicao: {} }] });
    const r = aplicarOcNoMerge({ valor: { ...meu, oc: comOc }, conflitos: [{ path: "qtd_total", meu: 20, dele: 10 }, { path: "nome", meu: "x", dele: "y" }] }, base, fresh);
    expect(r.aviso?.dono.estado).toBe("oc");
    expect(r.valor.qtd_total).toBe(10);
    expect(r.valor.variantes.map((v) => [v.ordem, v.qtd, v.peso])).toEqual([[1, 6, 1], [2, 4, 1]]);
    expect(r.valor.nome).toBe("Blusa nova"); // o resto da edição continua
    expect(r.conflitos.map((c) => c.path)).toEqual(["nome"]);
    expect(textoGradeDesfeitaPelaOc({ produto: "Blusa", dono: r.aviso!.dono })).toBe(
      "Blusa entrou na OC nº BELDIV-7: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.",
    );
  });
  it("a distribuição por loja (que a OC não trava) continua do rascunho", () => {
    const base = prod(); const fresh = prod({ oc: comOc });
    const dist = { lojaA: { base: 6, grades: { P: 3, M: 3 }, manuais: {} } };
    const meu = prod({ oc: comOc, qtd_total: 11, variantes: [{ ...base.variantes[0], distribuicao: dist }, base.variantes[1]] });
    const r = aplicarOcNoMerge({ valor: meu, conflitos: [] }, base, fresh);
    expect(r.aviso).not.toBeNull();
    expect(r.valor.qtd_total).toBe(10);
    expect(r.valor.variantes[0].distribuicao).toEqual(dist);
  });
  it("rascunho sem edição na grade → nada muda e nenhum aviso (o mesmo objeto volta)", () => {
    const base = prod(); const fresh = prod({ oc: comOc });
    const m = { valor: { ...prod(), oc: comOc }, conflitos: [] };
    const r = aplicarOcNoMerge(m, base, fresh);
    expect(r.aviso).toBeNull();
    expect(r.valor).toBe(m.valor);
  });
  it("só vale quando a OC CHEGA: base já com OC, ou fresh ainda livre → nada", () => {
    const editado = prod({ qtd_total: 20, oc: comOc });
    expect(aplicarOcNoMerge({ valor: editado, conflitos: [] }, prod({ oc: comOc }), prod({ oc: comOc })).aviso).toBeNull();
    expect(aplicarOcNoMerge({ valor: prod({ qtd_total: 20 }), conflitos: [] }, prod(), prod()).aviso).toBeNull();
  });
  it("item recebido chegando: o aviso diz que já foi recebido; sem nome o texto fala 'Este produto'", () => {
    const real = { status: "recebido", numero: "BELDIV-7" };
    const r = aplicarOcNoMerge({ valor: prod({ qtd_total: 20, oc: real }), conflitos: [] }, prod(), prod({ oc: real }));
    expect(r.aviso?.dono.estado).toBe("real");
    expect(textoGradeDesfeitaPelaOc({ dono: r.aviso!.dono })).toMatch(/^Este produto já foi recebido: as mudanças que você não tinha salvo na grade foram desfeitas\./);
  });
  it("os 2 Sheets usam o gancho nos 2 pontos de merge (periódico e P0409) e invalidam a grade do card depois do Salvar", () => {
    for (const f of ["src/components/produto-acabado/ProdutoAcabadoSheet.tsx", "src/components/produto-importado/ProdutoImportadoSheet.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src.match(/aplicarOcNoMerge\(/g)?.length, f).toBe(2);
      expect(src, f).toContain('qc.invalidateQueries({ queryKey: ["modelo-grades-revenda"] })');
    }
  });
});

// ── Importado: Σ cores ≠ Qtd total bloqueia no cliente (o servidor recusa igual) ───────────────────────────────────────────
describe("validarDraft (Produto Importado): Σ das cores = Qtd total", () => {
  const draft = (qtd: number[], total: number, over: Record<string, unknown> = {}) => ({
    ...emptyDraft("c1", "s1"), nome: "Blusa", qtd_total: total,
    variantes: qtd.map((q, i) => ({ ordem: i + 1, cor_id: `c${i}`, cor_apelido_id: null, peso: 1, qtd: q, _touched: false })),
    ...over,
  }) as unknown as Parameters<typeof validarDraft>[0];
  it("soma diferente do total → a frase do Acabado (sem 'Redistribuir por peso', que o Importado não tem); igual → null", () => {
    expect(validarDraft(draft([6, 4], 12))).toBe("A soma das variantes (10) precisa bater com a Qtd total (12) — ajuste a quantidade das cores ou a Qtd total.");
    expect(validarDraft(draft([6, 4], 10))).toBeNull();
    expect(validarDraft(draft([], 0))).toBeNull();
  });
  it("lacrado: o texto do lacre (reabrir o lacrado), o mesmo do Acabado", () => {
    const d = draft([6, 4], 12, { modeloLacre: { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Bia" } });
    expect(validarDraft(d)).toBe('A soma das variantes (10) não bate com a Qtd total (12) de "Blusa". O produto está lacrado por Bia e a grade não pode ser alterada: reabra o lacrado para acertar a grade.');
  });
  it("o assistente de 'Fazer pedido' tem motivo próprio da soma (`soma_nao_bate`): com `ignorarSoma` não duplica", () => {
    expect(validarDraft(draft([6, 4], 12), { ignorarSoma: true })).toBeNull();
  });
});
