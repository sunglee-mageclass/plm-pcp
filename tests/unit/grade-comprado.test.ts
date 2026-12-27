// E2 (grade do Produto Acabado/Importado <-> card em mão dupla), Tarefa 8: a REGRA PURA da tela (`@/lib/grade-comprado`) e a tradução das recusas
// do banco (`mensagemGradeComprado`, ligada em `mensagemErro`). Os valores são os da Tarefa 1 ({"P":1,"M":2,"G":1}, Acessórios, proporção vazia,
// oc/real/livre). A paridade com `_grade_comprado_confere` (200 casos contra o banco) está em tests/integration/e2-grade-ts-sql.test.ts.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  TEXTO_EXPLOSAO_DIFERE_CARD,
  TEXTO_GRADE_REAL_EXISTE,
  TEXTO_OC_DIFERE_CUSTO_FECHADO,
  TEXTO_SEM_PROPORCAO,
  TEXTO_VERIFIQUE_PROPORCAO,
  donoDaGrade,
  linhaNaProporcao,
  refazerLinhaPeloTotal,
  textoAvisoGradePelaOc,
} from "@/lib/grade-comprado";
import { lerGradeForaProporcao, mensagemErro, mensagemGradeComprado } from "@/lib/erro-mensagem";
import type { OcProdutoInfo } from "@/lib/oc-produto-vinculo";

const PROP = { P: 1, M: 2, G: 1 };

const oc = (over: Partial<OcProdutoInfo> = {}): OcProdutoInfo => ({
  id: "oc-1",
  numero: "BELDIV-00123",
  status: "encomendado",
  ocStatus: "encomendado",
  nProdutos: 1,
  qtd_total: 0,
  valor_unitario_real: 0,
  grade_detalhe: {},
  valor_unitario: 0,
  desconto_pct: 0,
  ...over,
});

describe("textos fixos (os do brief, letra por letra)", () => {
  it("cada constante é o texto aprovado", () => {
    expect(TEXTO_GRADE_REAL_EXISTE).toBe("Este produto já foi recebido: a grade planejada não muda mais.");
    expect(TEXTO_VERIFIQUE_PROPORCAO).toBe("Verifique a proporção.");
    expect(TEXTO_OC_DIFERE_CUSTO_FECHADO).toBe(
      "O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto.",
    );
    expect(TEXTO_SEM_PROPORCAO).toBe("Defina a proporção no produto antes de preencher a grade.");
    expect(TEXTO_EXPLOSAO_DIFERE_CARD).toBe("A grade planejada desta Explosão está diferente do card. Salve para atualizar.");
  });
  it("textoAvisoGradePelaOc: 'Ajuste pela OC nº <numero>.' (sem número legível: 'Ajuste pela OC.')", () => {
    expect(textoAvisoGradePelaOc("BELDIV-00123")).toBe("Ajuste pela OC nº BELDIV-00123.");
    expect(textoAvisoGradePelaOc("")).toBe("Ajuste pela OC.");
    expect(textoAvisoGradePelaOc(null)).toBe("Ajuste pela OC.");
    expect(textoAvisoGradePelaOc(undefined)).toBe("Ajuste pela OC.");
    // número que o banco mandou com '?' (acento perdido em ASCII): melhor sem número do que com um número truncado
    expect(textoAvisoGradePelaOc("OC-?123")).toBe("Ajuste pela OC.");
  });
});

describe("donoDaGrade — quem manda na grade (espelha `_grade_comprado_dono`)", () => {
  it("sem OC → livre, sem número", () => {
    expect(donoDaGrade(null, false)).toEqual({ estado: "livre", ocNumero: null, custoFechado: false });
    expect(donoDaGrade(null, true)).toEqual({ estado: "livre", ocNumero: null, custoFechado: true });
  });
  it("item encomendado → oc, com o número da OC", () => {
    expect(donoDaGrade(oc(), false)).toEqual({ estado: "oc", ocNumero: "BELDIV-00123", custoFechado: false });
  });
  it("item recebido → real (vale o status do ITEM, não o da OC inteira)", () => {
    expect(donoDaGrade(oc({ status: "recebido", ocStatus: "recebido" }), false).estado).toBe("real");
    // OC de 2 produtos: só o item deste produto foi recebido
    expect(donoDaGrade(oc({ status: "recebido", ocStatus: "encomendado", nProdutos: 2 }), false).estado).toBe("real");
    // o contrário: a OC está recebida, mas o item deste produto não — o servidor olha o item
    expect(donoDaGrade(oc({ status: "encomendado", ocStatus: "recebido", nProdutos: 2 }), false).estado).toBe("oc");
  });
  it("custoFechado só passa adiante (nunca muda o estado)", () => {
    expect(donoDaGrade(oc(), true)).toEqual({ estado: "oc", ocNumero: "BELDIV-00123", custoFechado: true });
    expect(donoDaGrade(oc({ status: "recebido" }), true).custoFechado).toBe(true);
  });
  it("OC sem número legível → ocNumero null (a tela mostra 'Ajuste pela OC.')", () => {
    expect(donoDaGrade(oc({ numero: null }), false)).toEqual({ estado: "oc", ocNumero: null, custoFechado: false });
  });
});

describe("refazerLinhaPeloTotal — a linha da proporção para um total", () => {
  it("total 4 em {P:1,M:2,G:1} → 1/2/1", () => {
    expect(refazerLinhaPeloTotal(false, PROP, 4)).toEqual({ P: 1, M: 2, G: 1 });
  });
  it("total 8 → 2/4/2", () => {
    expect(refazerLinhaPeloTotal(false, PROP, 8)).toEqual({ P: 2, M: 4, G: 2 });
  });
  it("sobra pelo maior resto, empate pela chave (G antes de P): total 10 → G3 M5 P2", () => {
    expect(refazerLinhaPeloTotal(false, PROP, 10)).toEqual({ G: 3, M: 5, P: 2 });
  });
  it("total 7 → G2 M3 P2 (soma sempre fecha no total)", () => {
    const l = refazerLinhaPeloTotal(false, PROP, 7);
    expect(l).toEqual({ G: 2, M: 3, P: 2 });
    expect(Object.values(l).reduce((a, b) => a + b, 0)).toBe(7);
  });
  it("Acessórios: grade única UN, a proporção nem entra", () => {
    expect(refazerLinhaPeloTotal(true, PROP, 5)).toEqual({ UN: 5 });
    expect(refazerLinhaPeloTotal(true, {}, 5)).toEqual({ UN: 5 });
  });
  it("proporção vazia (não acessório) → {} (a tela avisa TEXTO_SEM_PROPORCAO)", () => {
    expect(refazerLinhaPeloTotal(false, {}, 5)).toEqual({});
  });
  it("proporção só de zeros/negativos vale como vazia (o banco tira esses pesos antes de repartir, não reparte igual)", () => {
    expect(refazerLinhaPeloTotal(false, { P: 0, M: 0 }, 5)).toEqual({});
    expect(refazerLinhaPeloTotal(false, { P: -1, M: 0 }, 5)).toEqual({});
  });
  it("peso 0 ao lado de peso positivo: a chave de peso 0 não aparece", () => {
    expect(refazerLinhaPeloTotal(false, { P: 1, M: 0, G: 1 }, 4)).toEqual({ P: 2, G: 2 });
  });
  it("total 0, negativo, NaN ou acima do limite do banco → {}", () => {
    expect(refazerLinhaPeloTotal(false, PROP, 0)).toEqual({});
    expect(refazerLinhaPeloTotal(true, PROP, 0)).toEqual({});
    expect(refazerLinhaPeloTotal(false, PROP, -3)).toEqual({});
    expect(refazerLinhaPeloTotal(false, PROP, Number.NaN)).toEqual({});
    expect(refazerLinhaPeloTotal(false, PROP, 2147483648)).toEqual({});
  });
  it("total fracionário arredonda como o banco (round): 3,6 → 4", () => {
    expect(refazerLinhaPeloTotal(false, PROP, 3.6)).toEqual({ P: 1, M: 2, G: 1 });
  });
  it("proporção com peso em texto numérico (jsonb solto) vale como número", () => {
    expect(refazerLinhaPeloTotal(false, { P: "1", M: " 2 ", G: "1" } as unknown as Record<string, number>, 4)).toEqual({ P: 1, M: 2, G: 1 });
  });
});

describe("linhaNaProporcao — a linha de UMA cor está na proporção? (espelha `_grade_comprado_confere`)", () => {
  it("linha certa → ok, esperado = a própria linha", () => {
    expect(linhaNaProporcao(false, PROP, { P: 1, M: 2, G: 1 })).toEqual({ ok: true, esperado: { P: 1, M: 2, G: 1 } });
    expect(linhaNaProporcao(false, PROP, { P: 2, M: 4, G: 2 })).toEqual({ ok: true, esperado: { P: 2, M: 4, G: 2 } });
  });
  it("linha errada → fora, devolve a linha esperada para a MESMA soma", () => {
    expect(linhaNaProporcao(false, PROP, { P: 2, M: 2, G: 0 })).toEqual({ ok: false, esperado: { P: 1, M: 2, G: 1 } });
    expect(linhaNaProporcao(false, PROP, { P: 3, M: 3, G: 2 })).toEqual({ ok: false, esperado: { G: 2, M: 4, P: 2 } });
  });
  it("a ordem das chaves e o zero explícito não importam", () => {
    expect(linhaNaProporcao(false, PROP, { G: 1, M: 2, P: 1 }).ok).toBe(true);
    expect(linhaNaProporcao(false, PROP, { P: 1, M: 2, G: 1, GG: 0 }).ok).toBe(true);
  });
  it("tamanho que a proporção não tem → fora", () => {
    expect(linhaNaProporcao(false, PROP, { P: 1, M: 2, GG: 1 })).toEqual({ ok: false, esperado: { P: 1, M: 2, G: 1 } });
  });
  it("linha toda zerada (ou vazia) não confere: ok, esperado {}", () => {
    expect(linhaNaProporcao(false, PROP, {})).toEqual({ ok: true, esperado: {} });
    expect(linhaNaProporcao(false, PROP, { P: 0, M: 0 })).toEqual({ ok: true, esperado: {} });
    expect(linhaNaProporcao(true, {}, {})).toEqual({ ok: true, esperado: {} });
  });
  it("quantidade fracionária arredonda e valor negativo vale 0 (como o `canon` do banco)", () => {
    expect(linhaNaProporcao(false, PROP, { P: 1.4, M: 2.2, G: 0.6 })).toEqual({ ok: true, esperado: { P: 1, M: 2, G: 1 } });
    expect(linhaNaProporcao(false, PROP, { P: 1, M: 2, G: 1, GG: -5 }).ok).toBe(true);
  });
  it("Acessórios: só UN conta, e UN = a soma", () => {
    expect(linhaNaProporcao(true, PROP, { UN: 5 })).toEqual({ ok: true, esperado: { UN: 5 } });
    expect(linhaNaProporcao(true, {}, { UN: 5 })).toEqual({ ok: true, esperado: { UN: 5 } });
    expect(linhaNaProporcao(true, PROP, { UN: 3, P: 2 })).toEqual({ ok: false, esperado: { UN: 5 } });
    expect(linhaNaProporcao(true, PROP, { P: 5 })).toEqual({ ok: false, esperado: { UN: 5 } });
  });
  it("proporção vazia (não acessório) com linha preenchida → fora, esperado {} (o banco NÃO levanta grade_sem_proporcao aqui)", () => {
    expect(linhaNaProporcao(false, {}, { P: 2 })).toEqual({ ok: false, esperado: {} });
    expect(linhaNaProporcao(false, { P: 0, M: 0 }, { P: 2 })).toEqual({ ok: false, esperado: {} });
  });
  it("soma acima do limite do banco (inteiro de 32 bits) → fora, esperado {}", () => {
    expect(linhaNaProporcao(false, PROP, { P: 2147483648 })).toEqual({ ok: false, esperado: {} });
  });
});

const P1 = (message: string) => ({ code: "P0001", message });

describe("mensagemGradeComprado — cada recusa do banco vira texto da tela", () => {
  it("grade_pela_oc: com o número da OC; sem número (ou com '?') cai em 'Ajuste pela OC.'", () => {
    expect(mensagemGradeComprado("P0001", "grade_pela_oc: BELDIV-00123")).toBe(
      "Este produto está numa OC encomendada e é a OC que manda na grade. Ajuste pela OC nº BELDIV-00123.",
    );
    expect(mensagemGradeComprado("P0001", "grade_pela_oc: ")).toBe("Este produto está numa OC encomendada e é a OC que manda na grade. Ajuste pela OC.");
    expect(mensagemGradeComprado("P0001", "grade_pela_oc:")).toBe("Este produto está numa OC encomendada e é a OC que manda na grade. Ajuste pela OC.");
    expect(mensagemGradeComprado("P0001", "grade_pela_oc: OC-?9")).toBe("Este produto está numa OC encomendada e é a OC que manda na grade. Ajuste pela OC.");
  });
  it("grade_real_existe (sem dois-pontos) → TEXTO_GRADE_REAL_EXISTE", () => {
    expect(mensagemGradeComprado("P0001", "grade_real_existe")).toBe(TEXTO_GRADE_REAL_EXISTE);
  });
  it("grade_fora_proporcao: devolve a cor e a linha esperada", () => {
    expect(mensagemGradeComprado("P0001", 'grade_fora_proporcao: v3 esperado {"G": 1, "M": 2, "P": 1}')).toBe(
      "A grade de uma das cores não segue a proporção do produto. Para o total dela, a linha certa é: G 1 · M 2 · P 1. Verifique a proporção.",
    );
    expect(mensagemGradeComprado("P0001", 'grade_fora_proporcao: v0 esperado {"UN": 5}')).toBe(
      "A grade de uma das cores não segue a proporção do produto. Para o total dela, a linha certa é: UN 5. Verifique a proporção.",
    );
  });
  it("grade_fora_proporcao com esperado {} = o produto não tem proporção → TEXTO_SEM_PROPORCAO", () => {
    expect(mensagemGradeComprado("P0001", "grade_fora_proporcao: v1 esperado {}")).toBe(TEXTO_SEM_PROPORCAO);
  });
  it("grade_fora_proporcao com detalhe ilegível não quebra nem mostra o texto técnico", () => {
    const t = mensagemGradeComprado("P0001", "grade_fora_proporcao: ???");
    expect(t).toBe("Uma cor da grade não segue a proporção do produto. Verifique a proporção.");
    expect(mensagemGradeComprado("P0001", "grade_fora_proporcao: v2 esperado {nao e json}")).toBe(t);
  });
  it("lerGradeForaProporcao: o mesmo detalhe, em dados (para a tela marcar a cor)", () => {
    expect(lerGradeForaProporcao('grade_fora_proporcao: v3 esperado {"G": 1, "M": 2, "P": 1}')).toEqual({ varianteNumero: 3, esperado: { G: 1, M: 2, P: 1 } });
    expect(lerGradeForaProporcao("grade_fora_proporcao: v0 esperado {}")).toEqual({ varianteNumero: 0, esperado: {} });
    expect(lerGradeForaProporcao("grade_fora_proporcao: v1 esperado ?")).toBeNull();
    expect(lerGradeForaProporcao("outra_coisa: v1 esperado {}")).toBeNull();
    expect(lerGradeForaProporcao('grade_fora_proporcao: v1 esperado {"P": "x"}')).toBeNull(); // valor que não é número
    expect(lerGradeForaProporcao('grade_fora_proporcao: v1 esperado ["P"]')).toBeNull(); // lista não é linha
  });
  it("grade_cor_sem_variante: v<n> → sem número de cor (a `ordem` crua erraria a cor; Ruling T12-c)", () => {
    expect(mensagemGradeComprado("P0001", "grade_cor_sem_variante: v2")).toBe(
      "A grade tem uma cor que não existe nas cores do produto. Confira as cores e salve de novo.",
    );
    for (const m of ["grade_cor_sem_variante: v0", "grade_fora_proporcao: v0 esperado {\"UN\": 5}", "grade_total_invalido: v4"]) expect(mensagemGradeComprado("P0001", m), m).not.toMatch(/Cor \d/);
  });
  it("grade_sem_proporcao → TEXTO_SEM_PROPORCAO", () => {
    expect(mensagemGradeComprado("P0001", "grade_sem_proporcao")).toBe(TEXTO_SEM_PROPORCAO);
  });
  it("aplicar_ao_modelo_aposentado e sim_so_card_interno", () => {
    expect(mensagemGradeComprado("P0001", "aplicar_ao_modelo_aposentado")).toBe(
      "O \"Aplicar ao modelo\" não existe mais: a grade do produto e a do card agora acompanham uma à outra a cada Salvar.",
    );
    expect(mensagemGradeComprado("P0001", "sim_so_card_interno")).toBe(
      "A simulação de tecido só vale para card interno. Card de produto comprado (Acabado ou Importado) não recebe a simulação.",
    );
  });
  it("grade_comprado_sem_posse (42501) e grade_comprado_familia / grade_grupo_diferente", () => {
    expect(mensagemGradeComprado("42501", "grade_comprado_sem_posse: card ou produto fora da loja")).toBe(
      "Este item é de outra loja e não pode ser usado aqui.",
    );
    const FAMILIA = "O item da OC é de outra família de tamanhos que o produto. Ajuste a família antes de salvar.";
    expect(mensagemGradeComprado("P0001", "grade_comprado_familia: use pa ou pi")).toBe(FAMILIA);
    expect(mensagemGradeComprado("P0001", "grade_grupo_diferente: o grupo do pedido difere do grupo do produto")).toBe(FAMILIA);
  });
  it("grade_linhas_invalidas (qualquer detalhe) e a variante de 'quantidade acima do limite'", () => {
    const SEM_COR = "A grade tem uma linha sem cor válida. Confira as cores da grade e salve de novo.";
    expect(mensagemGradeComprado("P0001", "grade_linhas_invalidas: esperado uma lista de linhas")).toBe(SEM_COR);
    expect(mensagemGradeComprado("P0001", "grade_linhas_invalidas: cada linha precisa de variante_numero inteiro")).toBe(SEM_COR);
    expect(mensagemGradeComprado("P0001", "grade_linhas_invalidas: cor repetida no pedido")).toBe(SEM_COR);
    expect(mensagemGradeComprado("P0001", "grade_linhas_invalidas: cor do pedido invalida ou quantidade pedida acima do limite")).toBe(
      "A grade tem uma cor inválida ou uma quantidade acima do limite. Confira as cores e os números e salve de novo.",
    );
    expect(mensagemGradeComprado("P0001", "grade_linhas_invalidas: quantidade pedida fora do limite")).toBe(
      "A grade tem uma cor inválida ou uma quantidade acima do limite. Confira as cores e os números e salve de novo.",
    );
  });
  it("grade_total_invalido: a soma não bate (frase) × a soma de uma cor passou do limite (v<n>)", () => {
    expect(mensagemGradeComprado("P0001", "grade_total_invalido: o total do pedido difere da soma da pedida")).toBe(
      "A soma das cores não bate com a quantidade total. Confira os números e salve de novo.",
    );
    expect(mensagemGradeComprado("P0001", "grade_total_invalido: v4")).toBe("A quantidade de uma das cores é grande demais. Confira os números e salve de novo.");
  });
  it("origem_com_oc, origem_e_grade_juntas, vinculo_com_oc, card_ja_tem_produto (sem dois-pontos)", () => {
    expect(mensagemGradeComprado("P0001", "origem_com_oc")).toBe("Este card já tem OC ou grade recebida: a origem não pode mais ser trocada.");
    expect(mensagemGradeComprado("P0001", "origem_e_grade_juntas")).toBe("Troque a origem e a grade em dois passos: primeiro salve a origem, depois a grade.");
    expect(mensagemGradeComprado("P0001", "vinculo_com_oc")).toBe(
      "Este produto já tem OC ou grade recebida: ele não pode ser desligado nem trocado de card.",
    );
    expect(mensagemGradeComprado("P0001", "card_ja_tem_produto")).toBe(
      "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.",
    );
  });
  it("o que não é da grade passa (null) e o code errado não casa", () => {
    expect(mensagemGradeComprado("P0001", "")).toBeNull();
    expect(mensagemGradeComprado("P0001", "oc_sem_produtos: exclua a OC")).toBeNull();
    expect(mensagemGradeComprado("P0001", "grade_real_existente")).toBeNull(); // prefixo parecido não é o código
    expect(mensagemGradeComprado("P0409", "grade_real_existe")).toBeNull();
    expect(mensagemGradeComprado("42501", "grade_real_existe")).toBeNull();
    expect(mensagemGradeComprado("P0001", "grade_comprado_sem_posse: x")).toBeNull(); // sem posse é 42501, não P0001
    expect(mensagemGradeComprado("42501", "origem_com_oc")).toBeNull();
  });
});

describe("mensagemErro — a recusa chega ao toast sem nenhum ramo anterior engolir", () => {
  it.each([
    [P1("grade_pela_oc: BELDIV-00123"), /Ajuste pela OC nº BELDIV-00123\./],
    [P1("grade_real_existe"), /já foi recebido/],
    [P1('grade_fora_proporcao: v2 esperado {"M": 2, "P": 1}'), /uma das cores.*M 2 · P 1/],
    [P1("grade_cor_sem_variante: v7"), /uma cor que não existe/],
    [P1("grade_sem_proporcao"), /Defina a proporção/],
    [P1("aplicar_ao_modelo_aposentado"), /não existe mais/],
    [P1("sim_so_card_interno"), /só vale para card interno/],
    [{ code: "42501", message: "grade_comprado_sem_posse: item fora da loja" }, /outra loja/],
    [P1("grade_comprado_familia: use pa ou pi"), /família de tamanhos/],
    [P1("grade_grupo_diferente: o grupo do pedido difere do grupo do produto"), /família de tamanhos/],
    [P1("grade_linhas_invalidas: cor repetida no pedido"), /sem cor válida/],
    [P1("grade_total_invalido: v1"), /uma das cores é grande demais/],
    [P1("grade_total_invalido: o total do pedido difere da soma da pedida"), /soma das cores/],
    [P1("origem_com_oc"), /origem não pode mais ser trocada/],
    [P1("origem_e_grade_juntas"), /dois passos/],
    [P1("vinculo_com_oc"), /não pode ser desligado/],
    [P1("card_ja_tem_produto"), /só pode ter um produto/],
  ])("%j → texto PT (sem o código técnico)", (erro, esperado) => {
    const t = mensagemErro(erro, "FALLBACK");
    expect(t).toMatch(esperado);
    expect(t).not.toBe("FALLBACK");
    expect(t).not.toMatch(/grade_|origem_|vinculo_|card_ja|sim_so|aplicar_ao_modelo_aposentado/); // nada de ASCII técnico na tela
  });

  it("loja_diferente: já tem tradução própria (mensagemSegS3) — não foi duplicada", () => {
    expect(mensagemErro(P1("loja_diferente: cor do pedido e de outra loja"), "fb")).toBe(
      "Esse item é de outra loja e não pode ser usado aqui. Recarregue a tela e escolha de novo.",
    );
    expect(mensagemGradeComprado("P0001", "loja_diferente: cor do pedido e de outra loja")).toBeNull();
  });

  it("m-3 (Task 4): o reabrir que cai em P0409 / P0002 passageiro já tem texto de 'tente de novo'", () => {
    expect(mensagemErro({ code: "P0409", message: "conflito_versao: oc" }, "fb")).toMatch(/Outra pessoa salvou[\s\S]*salve de novo/);
    expect(mensagemErro({ code: "P0409", message: "conflito_versao: produto" }, "fb")).toMatch(/Outra pessoa salvou/);
    expect(mensagemErro({ code: "P0002", message: "nao_encontrado: oc" }, "fb")).toMatch(/Recarregue a tela/);
    expect(mensagemErro({ code: "P0002", message: "nao_encontrado: produto" }, "fb")).toMatch(/Recarregue a tela/);
  });

  it("um texto do servidor que não é da grade segue o caminho de sempre", () => {
    expect(mensagemErro(P1("Texto próprio em PT do servidor"), "fb")).toBe("Texto próprio em PT do servidor");
    expect(mensagemErro(P1("oc_sem_produtos: exclua a OC"), "fb")).toMatch(/ao menos um produto/);
  });
});

describe("banco × tela — toda recusa de usuário das migrations 999710..999755 tem texto (ou está na lista dos internos)", () => {
  const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
  const PASTA = join(RAIZ, "supabase/migrations");
  // Só a ida da E2 (999710..999755): a 999760 é o acerto único da ida (script), não tela.
  const ARQUIVOS = readdirSync(PASTA).filter((f) => /^2026123199(9710|9720|9730|9740|9750|9755)_.*\.sql$/.test(f));
  const SQL = ARQUIVOS.map((f) => readFileSync(join(PASTA, f), "utf8")).join("\n");
  // Códigos da E2 que a tela traduz. `loja_diferente` já é do mensagemSegS3 (conferido acima).
  const TRADUZIDOS = [
    "grade_pela_oc", "grade_real_existe", "grade_fora_proporcao", "grade_cor_sem_variante", "grade_sem_proporcao", "aplicar_ao_modelo_aposentado",
    "sim_so_card_interno", "grade_comprado_sem_posse", "grade_comprado_familia", "grade_linhas_invalidas", "grade_total_invalido", "origem_com_oc",
    "origem_e_grade_juntas", "loja_diferente", "grade_grupo_diferente", "vinculo_com_oc", "card_ja_tem_produto",
  ];
  // Proteções de argumento errado que a tela nunca chega a acionar (funções internas chamadas só pelo próprio banco) e o que já é de outra frente.
  const INTERNOS = ["vinculo_familia", "card_um_produto_familia", "grade_inicial_ja_existe", "grade_invalida"];
  const EXEMPLO: Record<string, [string, string]> = {
    grade_comprado_sem_posse: ["42501", "grade_comprado_sem_posse: item fora da loja"],
    grade_fora_proporcao: ["P0001", 'grade_fora_proporcao: v1 esperado {"P": 1}'],
  };

  it("achou as 6 migrations da E2", () => {
    expect(ARQUIVOS).toHaveLength(6);
  });

  it("cada código de recusa da família da grade nas migrations está em TRADUZIDOS ou INTERNOS (código novo sem texto = falha)", () => {
    const achados = new Set<string>();
    for (const m of SQL.matchAll(/RAISE\s+EXCEPTION\s+'((?:grade_|origem_|vinculo_|card_ja_|card_um_|sim_so_|aplicar_ao_|loja_diferente)[a-z_]*)/gi)) achados.add(m[1]);
    const desconhecidos = [...achados].filter((c) => !TRADUZIDOS.includes(c) && !INTERNOS.includes(c));
    expect(desconhecidos, "recusa nova no banco sem texto na tela").toEqual([]);
  });

  it.each(TRADUZIDOS)("%s existe no banco e a tela o traduz", (cod) => {
    expect(SQL.includes(`'${cod}`), `${cod} no banco`).toBe(true);
    const [code, msg] = EXEMPLO[cod] ?? ["P0001", cod === "grade_cor_sem_variante" || cod === "grade_total_invalido" ? `${cod}: v1` : `${cod}: detalhe`];
    const t = mensagemErro({ code, message: msg }, "FALLBACK");
    expect(t, `${cod} na tela`).not.toBe("FALLBACK");
    expect(t).not.toContain(cod);
  });
});
