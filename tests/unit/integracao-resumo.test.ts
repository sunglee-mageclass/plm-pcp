import { describe, it, expect } from "vitest";
import { brl } from "@/lib/format";
import { TEXTO_PRECISA_CUSTO } from "@/lib/integracao/produtos";
import { celulaResumo, itensMarcar, lerResumo, listaNomes, textoDesfazer, textoVoltar } from "@/lib/integracao/resumo";

const ASS = "a".repeat(64);
const prod = (o: Record<string, unknown>) => ({ modelo_id: "m1", nome: "Blusa Brisa", ref: "BLBR0087", origem: "interno",
  estado: "nao_integravel", reprovado: false, completo: true, faltas: [], assinatura: ASS,
  retrato: { v: 1, campos: ["nome", "preco_venda", "foto"], linhas: [
    { tipo: "produto", ordem: 0, valores: { nome: "Blusa Brisa", preco_venda: "159.90" }, fotos: ["t/f/a.jpg", "t/f/b.jpg", "t/f/c.jpg"] },
    { tipo: "variante", ordem: 1, valores: { nome: "Blusa Brisa P", preco_venda: "159.90" }, fotos: [] },
    { tipo: "variante", ordem: 2, valores: { nome: "Blusa Brisa M", preco_venda: "159.90" }, fotos: [] }] }, ...o });

describe("resumo do Integrar (integracao_previa — sempre o dado SALVO)", () => {
  it("entram os completos não integráveis; sublinhas contadas; itens = assinaturas do resumo", () => {
    const r = lerResumo({ campos: ["foto", "nome", "preco_venda"], precisa_ver_custos: false, pode_ver_custos: true,
      produtos: [prod({}), prod({ modelo_id: "m2", nome: "Macacão", completo: false, faltas: [{ campo: "peso", texto: "Peso" }] })] });
    expect(r.campos).toEqual(["nome", "preco_venda", "foto"]);
    expect(r.entram.map((p) => p.modeloId)).toEqual(["m1"]);
    expect(r.sublinhas).toBe(2);
    // Fix round 1 T13 (revisão T13 #7, code-review m7): `fora` ganhou `modeloId`/`ref` (a UI usa `modeloId` como key
    // do React — nunca `nome`, que colide entre 2 produtos de mesmo nome — e mostra a REF ao lado do nome).
    expect(r.fora).toEqual([{ modeloId: "m2", nome: "Macacão", ref: "BLBR0087", motivo: "Faltam: Peso" }]);
    expect(r.bloqueio).toBeNull();
    expect(itensMarcar(r)).toEqual([{ modelo_id: "m1", assinatura: ASS }]);
  });
  // Pai por cor (T5) — o retrato v=6 traz uma linha `pai` por cor ANTES das filhas: produto · pai A · A×P · A×M · pai B · B×P.
  const retratoComPais = (extra: Record<string, unknown> = {}) => ({ v: 6, campos: ["nome", "preco_venda", "foto"], linhas: [
    { tipo: "produto", ordem: 0, valores: { nome: "Blusa Brisa", preco_venda: "159.90" }, fotos: ["t/f/a.jpg"] },
    { tipo: "pai", ordem: 1, variante_key: "kA", tamanho_key: null, valores: { nome: "Blusa Brisa Branco", preco_venda: "159.90" }, fotos: [] },
    { tipo: "variante", ordem: 2, variante_key: "kA", tamanho_key: "P", valores: { nome: "Blusa Brisa Branco P", preco_venda: "159.90" }, fotos: [] },
    { tipo: "variante", ordem: 3, variante_key: "kA", tamanho_key: "M", valores: { nome: "Blusa Brisa Branco M", preco_venda: "159.90" }, fotos: [] },
    { tipo: "pai", ordem: 4, variante_key: "kB", tamanho_key: null, valores: { nome: "Blusa Brisa Preto", preco_venda: "159.90" }, fotos: [] },
    { tipo: "variante", ordem: 5, variante_key: "kB", tamanho_key: "P", valores: { nome: "Blusa Brisa Preto P", preco_venda: "159.90" }, fotos: [] }], ...extra });
  it("pais conta as linhas pai; sublinhas só as variante (a linha pai NUNCA vira 'produto' nem 'variante')", () => {
    const r = lerResumo({ campos: ["nome", "preco_venda", "foto"], produtos: [prod({ retrato: retratoComPais() })] });
    expect(r.entram[0].linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante", "pai", "variante"]);
    expect(r.pais).toBe(2);
    expect(r.sublinhas).toBe(3);
    // célula da linha pai: sem foto ("—", como a sublinha), o resto como qualquer linha
    const pai = r.entram[0].linhas[1];
    expect(celulaResumo("foto", pai, false)).toBe("—");
    expect(celulaResumo("preco_venda", pai, false)).toBe(brl(159.9));
  });
  it("pais soma só os produtos que ENTRAM; retrato sem linha pai (v antigo) = 0 pais", () => {
    const r = lerResumo({ campos: ["nome"], produtos: [
      prod({ retrato: retratoComPais() }),
      prod({ modelo_id: "m2", completo: false, faltas: [{ campo: "ncm", texto: "NCM" }], retrato: retratoComPais() }),
      prod({ modelo_id: "m3", estado: "integravel", retrato: retratoComPais() }),
      prod({ modelo_id: "m4" })] });
    expect(r.entram.map((p) => p.modeloId)).toEqual(["m1", "m4"]);
    expect(r.pais).toBe(2); // m1 = 2 pais; m4 (retrato v=1 do `prod()`: produto + 2 variantes, sem pai) = 0
    expect(r.sublinhas).toBe(3 + 2);
    expect(lerResumo({ campos: ["nome"], produtos: [] }).pais).toBe(0);
  });
  // Ruling P11 (bug do 53º, tecav): `aviamentos` vem como ARRAY de objetos dentro de `valores` da linha do produto — `String(array)` mostrava "[object Object],[object Object]" no resumo
  // do Integrar. A célula passa pelo MESMO leitor tolerante da tabela (`aviamentosDe`) e pelo MESMO texto (`textoAviamentos`); a sublinha e o pai mostram "—".
  it("aviamentos (array de objetos na linha do produto) vira texto legível — nunca '[object Object]'; pai e sublinha = '—'", () => {
    const avi = [{ categoria: "Botão", subcategoria: "Madrepérola" }, { categoria: "Zíper", subcategoria: null }, { categoria: null, subcategoria: "Invisível" }];
    const retrato = { v: 6, campos: ["nome", "aviamentos"], linhas: [
      { tipo: "produto", ordem: 0, valores: { nome: "Blusa Brisa", aviamentos: avi }, fotos: [] },
      { tipo: "pai", ordem: 1, variante_key: "kA", tamanho_key: null, valores: { nome: "Blusa Brisa Branco" }, fotos: [] },
      { tipo: "variante", ordem: 2, variante_key: "kA", tamanho_key: "P", valores: { nome: "Blusa Brisa Branco P" }, fotos: [] }] };
    const r = lerResumo({ campos: ["nome", "aviamentos"], produtos: [prod({ retrato })] });
    const [produto, pai, variante] = r.entram[0].linhas;
    expect(celulaResumo("aviamentos", produto, true)).toBe("Botão/Madrepérola, Zíper, Invisível");
    expect(celulaResumo("aviamentos", pai, false)).toBe("—");
    expect(celulaResumo("aviamentos", variante, false)).toBe("—");
    // a linha do produto sem aviamentos (comprado) ou com lixo no lugar do array = "—"
    const vazio = lerResumo({ campos: ["aviamentos"], produtos: [prod({ retrato: { v: 6, campos: ["aviamentos"], linhas: [
      { tipo: "produto", ordem: 0, valores: { aviamentos: [] }, fotos: [] }] } }), prod({ modelo_id: "m2", retrato: { v: 6, campos: ["aviamentos"], linhas: [
      { tipo: "produto", ordem: 0, valores: { aviamentos: "x" }, fotos: [] }] } })] });
    expect(vazio.entram.map((p) => celulaResumo("aviamentos", p.linhas[0], true))).toEqual(["—", "—"]);
    // nenhum valor escalar da linha carrega o array (mesmo cuidado do `retratoDe` da tabela)
    for (const l of r.entram[0].linhas) for (const v of Object.values(l.valores)) expect(String(v)).not.toContain("[object Object]");
    expect(Object.keys(produto.valores)).toEqual(["nome"]);
  });
  it("Preço de custo marcado e sem ver custos = bloqueio (P-75 A); ninguém entra = bloqueio", () => {
    expect(lerResumo({ campos: ["preco_custo"], precisa_ver_custos: true, pode_ver_custos: false, produtos: [prod({})] }).bloqueio)
      .toBe(TEXTO_PRECISA_CUSTO);
    expect(lerResumo({ campos: ["nome"], produtos: [prod({ estado: "integravel" })] }).bloqueio).toBe("Nenhum produto selecionado pode ser integrado.");
    expect(lerResumo({ campos: ["nome"], produtos: [prod({ reprovado: true })] }).fora[0].motivo).toBe("Produto reprovado.");
  });
  it("células do resumo", () => {
    const r = lerResumo({ campos: ["nome", "preco_venda", "foto"], produtos: [prod({})] });
    const [pl, vl] = r.entram[0].linhas;
    expect(celulaResumo("preco_venda", pl, true)).toBe(brl(159.9));
    expect(celulaResumo("foto", pl, true)).toBe("3 fotos");
    expect(celulaResumo("foto", vl, false)).toBe("—");
  });
  it("textos de Voltar e Desfazer (mockup 3b e 5)", () => {
    expect(listaNomes(["A", "B", "C"])).toBe("A, B e C");
    expect(textoVoltar(["Calça Duna"])).toBe("Calça Duna volta para Não integrável e é destravado. Fica registrado no Log. Só é possível porque a API ainda não levou este produto.");
    expect(textoVoltar(["A", "B"])).toBe("A e B voltam para Não integrável e são destravados. Fica registrado no Log. Só é possível porque a API ainda não levou estes produtos.");
    expect(textoDesfazer("Saia Marola", "SAMA0019")).toBe("Saia Marola (SAMA0019) volta para Não integrável. Os campos travados são destravados. Esta ação é registrada no Log.");
  });
});
