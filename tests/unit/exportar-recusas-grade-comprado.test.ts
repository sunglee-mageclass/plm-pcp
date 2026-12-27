// E2 (grade da revenda × OC × recebimento) — o Exportar dados: o que a pessoa lê quando o banco recusa a grade de um produto por OC, por recebimento ou por proporção.
// O Exportar não tem a proporção do produto nem sabe a OC na prévia: quem decide é o banco, item a item, e a recusa de um produto NÃO derruba os outros do mesmo Salvar.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { montarItensGrade, nomesDasCores, salvarGrades } from "@/lib/exportar/salvar-grades";
import { motivoEmPortugues, textoRecusas } from "@/lib/exportar/recusas";
import { TEXTO_GRADE_REAL_EXISTE } from "@/lib/grade-comprado";

beforeEach(() => rpc.mockReset());

const PROPORCAO = 'grade_fora_proporcao: v1 esperado {"36|PP": 1, "38|P": 4}';

describe("motivoEmPortugues — recusas da grade da revenda (E2)", () => {
  it("OC encomendada: 'Ajuste pela OC nº …'; recebido: o texto do recebido", () => {
    expect(motivoEmPortugues("grade_pela_oc: BELDIV-00123")).toContain("Ajuste pela OC nº BELDIV-00123.");
    expect(motivoEmPortugues("grade_real_existe")).toBe(TEXTO_GRADE_REAL_EXISTE);
  });
  it("proporção com a cor: diz a cor, a linha certa em letras e 'Verifique a proporção.'", () => {
    expect(motivoEmPortugues(PROPORCAO, "Azul")).toBe(
      "A grade da cor Azul não segue a proporção do produto. Para o total dela, a linha certa é: PP 1 · P 4. Verifique a proporção.",
    );
  });
  it("proporção: tamanho que chegou com '?' tira a linha (melhor sem ela do que errada)", () => {
    const t = motivoEmPortugues('grade_fora_proporcao: v1 esperado {"3?|PP": 1, "38|P": 4}', "Azul");
    expect(t).toBe("A grade da cor Azul não segue a proporção do produto. Verifique a proporção.");
  });
  it("proporção sem o nome da cor: o texto geral do banco traduzido, que termina em 'Verifique a proporção.' (nunca o código)", () => {
    const t = motivoEmPortugues(PROPORCAO);
    expect(t).toContain("Verifique a proporção.");
    expect(t).not.toContain("grade_fora_proporcao");
  });
  it("o que já era traduzido segue igual (código desconhecido = frase geral; motivo fixo do banco)", () => {
    expect(motivoEmPortugues("codigo_que_nao_existe_mesmo")).toBe("O sistema não aceitou a alteração deste produto.");
    expect(motivoEmPortugues("grade_so_revenda")).toBe("A grade planejada só pode ser alterada aqui em produto de revenda.");
  });
});

describe("nomesDasCores", () => {
  const linhas = [
    { _modelo_id: "m1", _variante_ordem: 0, cor_base: "Branco", cor_apelido: "" },
    { _modelo_id: "m1", _variante_ordem: 1, cor_base: "Azul", cor_apelido: "Mar" },
    { _modelo_id: "m2", _variante_ordem: 3 },
    { _modelo_id: "m2", _variante_ordem: 5 },
    { _modelo_id: "m3" }, // linha do pai (sem variante): ignorada
  ];
  it("usa o nome da linha de cor; sem nome diz 'Cor <posição>' entre as cores do produto (de 1 em diante)", () => {
    const nome = nomesDasCores(linhas);
    expect(nome("m1", 0)).toBe("Branco");
    expect(nome("m1", 1)).toContain("Azul");
    expect(nome("m1", 1)).toContain("Mar");
    expect(nome("m2", 3)).toBe("Cor 1");
    expect(nome("m2", 5)).toBe("Cor 2");
    expect(nome("m2", 9)).toBe("Cor 10"); // ordem que a prévia não conhece: cai na ordem + 1
  });
});

describe("salvarGrades × recusas por produto", () => {
  const cor = (id: string, ordem: number, g: Record<string, number>, extra: Record<string, unknown> = {}) => ({
    _modelo_id: id,
    _variante_ordem: ordem,
    ...extra,
    ...Object.fromEntries(Object.entries(g).map(([t, q]) => [`gplan__${t}`, q])),
  });
  const linhas = [
    cor("a", 0, { "36|PP": 2 }, { cor_base: "Branco" }),
    cor("b", 0, { "36|PP": 2 }, { cor_base: "Preto" }),
    cor("c", 0, { "36|PP": 1 }, { cor_base: "Rosa" }),
    cor("c", 1, { "36|PP": 1 }, { cor_base: "Azul" }),
  ];
  const sujas = new Map<string, Record<string, unknown>>([
    ["a", { "gplan__0__36|PP": "4" }],
    ["b", { "gplan__0__36|PP": "9" }],
    ["c", { "gplan__1__36|PP": "3" }],
  ]);
  const REV = new Map([["a", { rev: 1 }], ["b", { rev: 1 }], ["c", { rev: 1 }]]);

  it("uma recusa por OC e outra por proporção NÃO derrubam o produto salvo; cada aviso diz o produto e o motivo; o payload continua sem a cor", async () => {
    rpc.mockResolvedValue({
      error: null,
      data: [
        { modelo_id: "a", status: "salvo", rev_novo: 2 },
        { modelo_id: "b", status: "erro", motivo: "grade_pela_oc: BELDIV-9" },
        { modelo_id: "c", status: "erro", motivo: PROPORCAO },
      ],
    });
    const itens = montarItensGrade(sujas, REV, linhas);
    const r = await salvarGrades(itens, nomesDasCores(linhas));
    expect(r.salvos).toBe(1);
    expect(r.erro).toBe(2);
    expect(r.porLinha.get("a")?.status).toBe("salvo");
    expect(r.porLinha.get("c")?.cor).toBe("Azul");
    expect(r.porLinha.get("b")?.cor).toBeUndefined();
    // o que vai ao banco é só modelo_id/rev/grades (a cor não viaja)
    const enviado = (rpc.mock.calls[0][1] as { _itens: Record<string, unknown>[] })._itens;
    expect(enviado.map((i) => Object.keys(i).sort())).toEqual([["grades", "modelo_id", "rev"], ["grades", "modelo_id", "rev"], ["grades", "modelo_id", "rev"]]);

    const nomes: Record<string, string> = { a: "Vestido A", b: "Vestido B" }; // o "c" não tem nome na prévia
    const texto = textoRecusas([r], (id) => nomes[id]);
    expect(texto).toContain("Vestido B: Este produto está numa OC encomendada");
    expect(texto).toContain("Ajuste pela OC nº BELDIV-9.");
    expect(texto).toContain("Um dos produtos: A grade da cor Azul não segue a proporção do produto.");
    expect(texto).toContain("Verifique a proporção.");
    expect(texto).not.toContain("Vestido A"); // o salvo não aparece nas recusas
  });

  it("sem `nomeDaCor` (outro chamador) a recusa por proporção sai em português do mesmo jeito", async () => {
    rpc.mockResolvedValue({ error: null, data: [{ modelo_id: "c", status: "erro", motivo: PROPORCAO }] });
    const itens = montarItensGrade(new Map([["c", sujas.get("c")!]]), REV, linhas);
    const r = await salvarGrades(itens);
    expect(textoRecusas([r], () => "Saia C")).toContain("Saia C: ");
    expect(textoRecusas([r], () => "Saia C")).toContain("Verifique a proporção.");
  });
});
