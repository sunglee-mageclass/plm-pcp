// Lacrado (dez/2026) × produto COMPRADO (Produto Acabado / Importado) — a parte PURA. Produto lacrado trava SÓ a grade: a quantidade total, a proporção por tamanho, a
// quantidade de cada cor (e a distribuição por loja dela) e tirar/trocar a cor que tem quantidade. Se outra pessoa lacra o produto enquanto a grade dele está em edição,
// a grade volta ao valor salvo (achado I1) e o resto do que foi digitado fica.
import { describe, it, expect } from "vitest";
import { desfazerGradeCompradaLacrada, variantePodeSairNoLacrado, textoGradeDesfeitaPeloLacre, aplicarLacreNoMerge } from "@/lib/lacrado-telas";
import { mergeDraft } from "@/lib/colab/merge";
import type { Lacre } from "@/lib/lacrado";

type V = { ordem: number; cor_id: string | null; cor_apelido_id: string | null; peso: number; qtd: number; distribuicao?: unknown; _touched?: boolean };
type P = { id: string; nome: string; grade_proporcao: Record<string, number>; qtd_total: number; composicao: string; variantes: V[] };

const v = (ordem: number, qtd: number, over: Partial<V> = {}): V => ({ ordem, cor_id: `cor${ordem}`, cor_apelido_id: null, peso: 1, qtd, ...over });
const produto = (variantes: V[], over: Partial<P> = {}): P => ({ id: "p1", nome: "Camisa", grade_proporcao: { "38|P": 1, "40|M": 2 }, qtd_total: 30, composicao: "algodão", variantes, ...over });
const servidor = () => produto([v(1, 10), v(2, 20)]);

describe("desfazerGradeCompradaLacrada", () => {
  it("sem diferença: devolve o MESMO objeto e mudou=false", () => {
    const rascunho = servidor();
    const r = desfazerGradeCompradaLacrada(rascunho, servidor());
    expect(r.mudou).toBe(false);
    expect(r.draft).toBe(rascunho);
  });

  it("quantidade total e proporção voltam ao valor salvo; o resto (composição, nome) fica", () => {
    const rascunho = produto([v(1, 10), v(2, 20)], { qtd_total: 99, grade_proporcao: { "38|P": 5 }, composicao: "linho", nome: "Camisa Y" });
    const r = desfazerGradeCompradaLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    expect(r.draft.qtd_total).toBe(30);
    expect(r.draft.grade_proporcao).toEqual({ "38|P": 1, "40|M": 2 });
    expect(r.draft.composicao).toBe("linho");
    expect(r.draft.nome).toBe("Camisa Y");
  });

  it("proporção: tamanho ausente conta como 0 (não é diferença)", () => {
    const rascunho = produto([v(1, 10), v(2, 20)], { grade_proporcao: { "38|P": 1, "40|M": 2, "42|G": 0 } });
    expect(desfazerGradeCompradaLacrada(rascunho, servidor()).mudou).toBe(false);
  });

  it("qtd de cada cor volta; peso fica o do rascunho (o peso não é grade)", () => {
    const rascunho = produto([v(1, 99, { peso: 7 }), v(2, 20)]);
    const r = desfazerGradeCompradaLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    expect(r.draft.variantes[0].qtd).toBe(10);
    expect(r.draft.variantes[0].peso).toBe(7);
  });

  it("a marca de 'quantidade digitada à mão' (Importado) volta junto com a quantidade", () => {
    const sv = produto([v(1, 10, { _touched: true }), v(2, 20, { _touched: false })]);
    const rascunho = produto([v(1, 11, { _touched: false }), v(2, 20, { _touched: false })]);
    const r = desfazerGradeCompradaLacrada(rascunho, sv);
    expect(r.draft.variantes[0]).toMatchObject({ qtd: 10, _touched: true });
  });

  it("distribuição por loja digitada some; a do servidor volta", () => {
    const d = { l1: { base: "plano", grades: { "38|P": 10 }, manuais: [] } };
    const sv = produto([v(1, 10, { distribuicao: d }), v(2, 20)]);
    const rascunho = produto([v(1, 10, { distribuicao: { l2: { base: "plano", grades: {}, manuais: [] } } }), v(2, 20)]);
    const r = desfazerGradeCompradaLacrada(rascunho, sv);
    expect(r.mudou).toBe(true);
    expect(r.draft.variantes[0].distribuicao).toEqual(d);
    // distribuição ausente e {} são a mesma coisa
    const semDist = produto([v(1, 10, { distribuicao: {} }), v(2, 20)]);
    expect(desfazerGradeCompradaLacrada(semDist, produto([v(1, 10), v(2, 20)])).mudou).toBe(false);
  });

  it("cor com quantidade que saiu do rascunho volta; cor sem quantidade que saiu continua fora", () => {
    const sv = produto([v(1, 10), v(2, 20), v(3, 0)]);
    const rascunho = produto([v(1, 10), v(3, 0)]); // tirou a 2 (tem qtd) — a 3 (sem qtd) fica como está
    const r = desfazerGradeCompradaLacrada(rascunho, sv);
    expect(r.mudou).toBe(true);
    expect(r.draft.variantes.map((x) => [x.ordem, x.qtd])).toEqual([[1, 10], [2, 20], [3, 0]]);
    const tiraSemQtd = desfazerGradeCompradaLacrada(produto([v(1, 10), v(2, 20)]), sv);
    expect(tiraSemQtd.mudou).toBe(false);
    expect(tiraSemQtd.draft.variantes.map((x) => x.ordem)).toEqual([1, 2]);
  });

  it("cor com quantidade trocada de cor volta à cor salva; cor sem quantidade pode ser trocada", () => {
    const sv = produto([v(1, 10), v(2, 0)]);
    const rascunho = produto([v(1, 10, { cor_id: "outra", cor_apelido_id: "ap" }), v(2, 0, { cor_id: "outra2" })]);
    const r = desfazerGradeCompradaLacrada(rascunho, sv);
    expect(r.mudou).toBe(true);
    expect(r.draft.variantes[0]).toMatchObject({ cor_id: "cor1", cor_apelido_id: null });
    expect(r.draft.variantes[1].cor_id).toBe("outra2");
  });

  it("cor NOVA não leva quantidade: fica com 0; cor nova sem quantidade continua", () => {
    const rascunho = produto([v(1, 10), v(2, 20), v(3, 50, { distribuicao: { l1: { base: "plano", grades: {}, manuais: [] } }, _touched: true })]);
    const r = desfazerGradeCompradaLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    expect(r.draft.variantes[2]).toMatchObject({ ordem: 3, qtd: 0 });
    expect(r.draft.variantes[2].distribuicao).toBeUndefined();
    expect(r.draft.variantes[2]._touched).toBeFalsy();
    expect(desfazerGradeCompradaLacrada(produto([v(1, 10), v(2, 20), v(3, 0)]), servidor()).mudou).toBe(false);
  });
});

describe("variantePodeSairNoLacrado (tirar cor / trocar cor na tela)", () => {
  it("só a cor SEM quantidade pode sair ou ser trocada", () => {
    expect(variantePodeSairNoLacrado({ qtd: 0 })).toBe(true);
    expect(variantePodeSairNoLacrado({ qtd: 10 })).toBe(false);
    expect(variantePodeSairNoLacrado({ qtd: null as unknown as number })).toBe(true);
  });
});

describe("texto do aviso (o mesmo do Plan. Tecido)", () => {
  it("diz de quem é o lacre", () => {
    expect(textoGradeDesfeitaPeloLacre({ produto: "Camisa", porNome: "Ana" })).toContain("Camisa foi lacrado por Ana");
  });
});

// ── I1 de ponta a ponta no MERGE do Sheet (mergeDraft real + aplicarLacreNoMerge, a mesma sequência de ProdutoAcabadoSheet/ProdutoImportadoSheet) ──────────────────────────────────
type PL = P & { modeloLacre?: Lacre };
const ABERTO: Lacre = { lacrado: false, em: null, porNome: null };
const LACRADO: Lacre = { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Bia" };
const pl = (lacre: Lacre, variantes: V[], over: Partial<P> = {}): PL => ({ ...produto(variantes, over), modeloLacre: lacre });

/** Reproduz o trecho do Sheet: `touched` = campos que a pessoa mexeu (vs a base); merge 3-vias; depois o lacre. */
function mesclar(base: PL, draft: PL, fresh: PL) {
  const touched = new Set((Object.keys(draft) as (keyof PL)[]).filter((k) => k !== "modeloLacre" && JSON.stringify(draft[k]) !== JSON.stringify(base[k])) as string[]);
  const m = mergeDraft({ base: base as any, draft: draft as any, fresh: fresh as any, touched });
  return aplicarLacreNoMerge(m as any as { valor: PL; conflitos: typeof m.conflitos }, base, fresh);
}

describe("I1 — outra pessoa lacra o produto com a grade em edição (merge do Sheet)", () => {
  it("a grade que eu tinha mexido volta ao salvo; a composição que eu digitei fica; avisa quem fechou; sem conflito de grade", () => {
    const base = pl(ABERTO, [v(1, 10), v(2, 20)]);
    const draft = pl(ABERTO, [v(1, 99), v(2, 20)], { qtd_total: 119, grade_proporcao: { "38|P": 4 }, composicao: "linho" });
    const fresh = pl(LACRADO, [v(1, 10), v(2, 20)]);
    const r = mesclar(base, draft, fresh);
    expect(r.aviso).toEqual({ porNome: "Bia" });
    expect(r.valor.qtd_total).toBe(30);
    expect(r.valor.grade_proporcao).toEqual({ "38|P": 1, "40|M": 2 });
    expect(r.valor.variantes.map((x) => x.qtd)).toEqual([10, 20]);
    expect(r.valor.composicao).toBe("linho");
    expect(r.conflitos).toEqual([]);
  });

  it("a pessoa também mexeu o peso da cor: o peso fica (não é grade) e a qtd volta", () => {
    const base = pl(ABERTO, [v(1, 10), v(2, 20)]);
    const draft = pl(ABERTO, [v(1, 50, { peso: 9 }), v(2, 20)]);
    const r = mesclar(base, draft, pl(LACRADO, [v(1, 10), v(2, 20)]));
    expect(r.valor.variantes[0]).toMatchObject({ qtd: 10, peso: 9 });
  });

  it("conflito de grade que o lacre resolve some (a outra pessoa mexeu na grade e lacrou); o de campo livre continua", () => {
    const base = pl(ABERTO, [v(1, 10), v(2, 20)]);
    const draft = pl(ABERTO, [v(1, 10), v(2, 20)], { qtd_total: 77, composicao: "meu" });
    const fresh = pl(LACRADO, [v(1, 10), v(2, 20)], { qtd_total: 40, composicao: "dele" });
    const r = mesclar(base, draft, fresh);
    expect(r.valor.qtd_total).toBe(40); // a grade adota a do servidor
    expect(r.conflitos.map((c) => c.path)).toEqual(["composicao"]); // o texto livre segue com o conflito normal
  });

  it("sem nada de grade para desfazer: sem aviso e o merge fica como veio", () => {
    const base = pl(ABERTO, [v(1, 10), v(2, 20)]);
    const draft = pl(ABERTO, [v(1, 10), v(2, 20)], { composicao: "linho" });
    const r = mesclar(base, draft, pl(LACRADO, [v(1, 10), v(2, 20)]));
    expect(r.aviso).toBeNull();
    expect(r.valor.composicao).toBe("linho");
  });

  it("já estava lacrado na base (ou segue aberto no servidor): o merge não mexe em nada", () => {
    const base = pl(LACRADO, [v(1, 10), v(2, 20)]);
    const draft = pl(LACRADO, [v(1, 99), v(2, 20)], { qtd_total: 119 });
    expect(mesclar(base, draft, pl(LACRADO, [v(1, 10), v(2, 20)])).aviso).toBeNull();
    const base2 = pl(ABERTO, [v(1, 10), v(2, 20)]);
    const draft2 = pl(ABERTO, [v(1, 99), v(2, 20)], { qtd_total: 119 });
    const r2 = mesclar(base2, draft2, pl(ABERTO, [v(1, 10), v(2, 20)]));
    expect(r2.aviso).toBeNull();
    expect(r2.valor.qtd_total).toBe(119);
  });
});
