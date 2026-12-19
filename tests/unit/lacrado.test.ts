// Lacrado: botão Fechar/Reabrir que trava a grade (dez/2026) — libs PURAS do front (Task 5).
// Spec: docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md. Plano: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md.
//  - `@/lib/lacrado`: leitura do lacre na linha do card, textos, estado do botão, RPC e retrato em cache.
//  - `@/lib/erro-mensagem`: as 5 recusas do banco (`mensagemLacrado`) viram texto PT; a ordem na cadeia vence a do fechamento de custo/preço.
//  - `@/lib/preco-permissao`: a chave nova entra no regime das chaves que o admin NÃO fura e na trava de delegação do editor.
//  - `@/lib/audit-legivel`: "Lacrado em" (data e hora no fuso da loja) e "Lacrado por".
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  CHAVE_FECHAR_LACRADO, MOTIVO_LACRADO_REPROVADO, MOTIVO_LACRADO_SALVE_ANTES, MOTIVO_LACRADO_SEM_GRADE, MOTIVO_LACRADO_SEM_PERMISSAO,
  TEXTO_FECHAR_LACRADO, TEXTO_REABRIR_LACRADO,
  algumaCorTemGrade, aplicarRetornoLacre, corTemGrade, ehConflitoVersaoLacrado, estadoBotaoLacrado, gradeCompradaTemPeca, importarMexeNaGradeLacrada, lacreDaLinha, linhaTemPeca,
  TEXTO_COR_COM_GRADE, TEXTO_COR_MUDARIA_ORDEM, algumaCorComGradeDepois, motivoCorLacrada, textoMotivoCorLacrada,
  patchBlocoTravadoPeloLacre, rpcLacrado, substitutoTravadoPeloLacre, textoGradeLacrada, textoLacre, varianteTravadaPeloLacre, type BlocoTecidoLacre, type Lacre,
} from "@/lib/lacrado";
import { MENSAGENS_LACRADO, mensagemErro, mensagemLacrado } from "@/lib/erro-mensagem";
import { ehChaveFechamento, ehChavePreco, podeFecharLacrado, precoTravadoNoEditor, textoDelegacaoTravada } from "@/lib/preco-permissao";
import { ALL_PAGE_KEYS, PAGES_CATALOG } from "@/lib/permissions-catalog";
import { campoLabel, ehCampoOculto, valLegivel } from "@/lib/audit-legivel";

const ler = (p: string) => readFileSync(p, "utf8");
const EM = "2026-12-03T15:30:00.000Z"; // 12:30 em São Paulo (03/12)
const aberto: Lacre = { lacrado: false, em: null, porNome: null };
const lacradoAna: Lacre = { lacrado: true, em: EM, porNome: "Ana" };
const lacradoAntigo: Lacre = { lacrado: true, em: null, porNome: null };

describe("lacrado — leitura do lacre na linha do card", () => {
  it("lacrado só vale com o booleano true (NULL, ausente, texto = aberto); nome/data de card aberto são ignorados", () => {
    expect(lacreDaLinha({ lacrado: true, lacrado_em: EM, lacrado_por_nome: "Ana" })).toEqual(lacradoAna);
    expect(lacreDaLinha({ lacrado: false })).toEqual(aberto);
    expect(lacreDaLinha({ lacrado: null })).toEqual(aberto);
    expect(lacreDaLinha(null)).toEqual(aberto);
    expect(lacreDaLinha(undefined)).toEqual(aberto);
    expect(lacreDaLinha({ lacrado: "true" as unknown as boolean })).toEqual(aberto);
    expect(lacreDaLinha({ lacrado: false, lacrado_em: EM, lacrado_por_nome: "Ana" })).toEqual(aberto);
  });
  it("lacrado antigo (sem nome nem data) segue lacrado; texto vazio ou só espaços vira null", () => {
    expect(lacreDaLinha({ lacrado: true, lacrado_em: null, lacrado_por_nome: null })).toEqual(lacradoAntigo);
    expect(lacreDaLinha({ lacrado: true, lacrado_em: "  ", lacrado_por_nome: " " })).toEqual(lacradoAntigo);
    expect(lacreDaLinha({ lacrado: true, lacrado_por_nome: " Bia " })).toEqual({ lacrado: true, em: null, porNome: "Bia" });
  });
});

describe("lacrado — textos", () => {
  it("textoLacre: 'Fechado por Fulano, dd/mm hh:mm' no fuso da loja; lacrado antigo = só 'Fechado'", () => {
    expect(textoLacre(lacradoAna, "America/Sao_Paulo")).toBe("Fechado por Ana, 03/12 12:30");
    expect(textoLacre(lacradoAna, "UTC")).toBe("Fechado por Ana, 03/12 15:30");
    expect(textoLacre(lacradoAntigo, "America/Sao_Paulo")).toBe("Fechado");
  });
  it("textoLacre: parciais (nome sem data, data sem nome) e fuso inválido caem no fuso de São Paulo", () => {
    expect(textoLacre({ lacrado: true, em: null, porNome: "Ana" }, "UTC")).toBe("Fechado por Ana");
    expect(textoLacre({ lacrado: true, em: EM, porNome: null }, "UTC")).toBe("Fechado em 03/12 15:30");
    expect(textoLacre(lacradoAna, "Fuso/Que/Nao/Existe")).toBe("Fechado por Ana, 03/12 12:30");
    expect(textoLacre({ lacrado: true, em: "lixo", porNome: "Ana" }, "UTC")).toBe("Fechado por Ana");
  });
  it("textoLacre: card aberto = texto vazio", () => {
    expect(textoLacre(aberto, "UTC")).toBe("");
  });
  it("textoGradeLacrada: frase do plano, com e sem o nome de quem lacrou", () => {
    expect(textoGradeLacrada(lacradoAna)).toBe("Grade travada: produto lacrado por Ana. Para mudar a grade, reabra o lacrado.");
    expect(textoGradeLacrada(lacradoAntigo)).toBe("Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado.");
  });
  it("as frases dos motivos do botão", () => {
    expect(MOTIVO_LACRADO_SEM_PERMISSAO).toBe("Você não tem a permissão Fechar/reabrir lacrado.");
    expect(MOTIVO_LACRADO_SALVE_ANTES).toBe("Salve as alterações do card antes.");
  });
});

describe("lacrado — estado do botão Fechar/Reabrir", () => {
  const base = { lacre: aberto, podeFechar: true, sujo: false, ocupado: false, reprovado: false, temGrade: true };
  it("aberto, tudo certo: 'Fechar' habilitado; fechado: 'Reabrir' habilitado", () => {
    expect(estadoBotaoLacrado(base)).toEqual({ rotulo: "Fechar", desabilitado: false, motivo: null });
    expect(estadoBotaoLacrado({ ...base, lacre: lacradoAna })).toEqual({ rotulo: "Reabrir", desabilitado: false, motivo: null });
    expect(estadoBotaoLacrado({ ...base, lacre: lacradoAntigo })).toEqual({ rotulo: "Reabrir", desabilitado: false, motivo: null });
  });
  it("sem a permissão: o botão NÃO some, fica desabilitado com o motivo (fechar e reabrir)", () => {
    expect(estadoBotaoLacrado({ ...base, podeFechar: false })).toEqual({ rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_LACRADO_SEM_PERMISSAO });
    expect(estadoBotaoLacrado({ ...base, podeFechar: false, lacre: lacradoAna })).toEqual({ rotulo: "Reabrir", desabilitado: true, motivo: MOTIVO_LACRADO_SEM_PERMISSAO });
  });
  it("rascunho sujo bloqueia fechar E reabrir", () => {
    expect(estadoBotaoLacrado({ ...base, sujo: true })).toEqual({ rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_LACRADO_SALVE_ANTES });
    expect(estadoBotaoLacrado({ ...base, sujo: true, lacre: lacradoAna })).toEqual({ rotulo: "Reabrir", desabilitado: true, motivo: MOTIVO_LACRADO_SALVE_ANTES });
  });
  it("reprovado e sem grade bloqueiam só o FECHAR (reabrir de um lacrado reprovado segue livre)", () => {
    expect(estadoBotaoLacrado({ ...base, reprovado: true })).toEqual({ rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_LACRADO_REPROVADO });
    expect(estadoBotaoLacrado({ ...base, temGrade: false })).toEqual({ rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_LACRADO_SEM_GRADE });
    expect(estadoBotaoLacrado({ ...base, reprovado: true, temGrade: false }).motivo).toBe(MOTIVO_LACRADO_REPROVADO); // reprovado vence
    expect(estadoBotaoLacrado({ ...base, reprovado: true, temGrade: false, lacre: lacradoAna })).toEqual({ rotulo: "Reabrir", desabilitado: false, motivo: null });
  });
  it("ocupado desabilita sem motivo; a permissão e o rascunho sujo têm precedência sobre ele", () => {
    expect(estadoBotaoLacrado({ ...base, ocupado: true })).toEqual({ rotulo: "Fechar", desabilitado: true, motivo: null });
    expect(estadoBotaoLacrado({ ...base, ocupado: true, lacre: lacradoAna })).toEqual({ rotulo: "Reabrir", desabilitado: true, motivo: null });
    expect(estadoBotaoLacrado({ ...base, ocupado: true, sujo: true }).motivo).toBe(MOTIVO_LACRADO_SALVE_ANTES);
    expect(estadoBotaoLacrado({ ...base, ocupado: true, podeFechar: false }).motivo).toBe(MOTIVO_LACRADO_SEM_PERMISSAO);
  });
});

describe("lacrado — chamada da RPC e retrato em cache", () => {
  it("rpcLacrado: fechar leva o `rev` do card (_rev_base); reabrir só o id", () => {
    expect(rpcLacrado("fechar", "m1", 7)).toEqual({ nome: "fechar_lacrado", args: { _modelo_id: "m1", _rev_base: 7 } });
    expect(rpcLacrado("reabrir", "m1", 7)).toEqual({ nome: "reabrir_lacrado", args: { _modelo_id: "m1" } });
  });
  it("aplicarRetornoLacre: grava lacrado, lacrado_em, lacrado_por_nome e rev; o resto da linha fica; sem retorno = a mesma linha", () => {
    const linha = { id: "m1", nome: "X", rev: 3, lacrado: false, lacrado_em: null, lacrado_por_nome: null };
    expect(aplicarRetornoLacre(linha, { lacrado: true, em: EM, por_nome: "Ana", rev: 4 }))
      .toEqual({ id: "m1", nome: "X", rev: 4, lacrado: true, lacrado_em: EM, lacrado_por_nome: "Ana" });
    const fechada = { ...linha, rev: 4, lacrado: true, lacrado_em: EM, lacrado_por_nome: "Ana" };
    expect(aplicarRetornoLacre(fechada, { lacrado: false, em: null, por_nome: null, rev: 5 }))
      .toEqual({ id: "m1", nome: "X", rev: 5, lacrado: false, lacrado_em: null, lacrado_por_nome: null });
    expect(aplicarRetornoLacre(linha, null)).toBe(linha);
    expect(aplicarRetornoLacre(linha, undefined)).toBe(linha);
    // `rev` ausente ou fora do formato não apaga o da linha
    expect(aplicarRetornoLacre(linha, { lacrado: true, em: EM, por_nome: "Ana" }).rev).toBe(3);
    expect(aplicarRetornoLacre(linha, { lacrado: true, em: EM, por_nome: "Ana", rev: "x" as unknown as number }).rev).toBe(3);
  });
});

describe("lacrado — recusas do banco viram texto PT", () => {
  const casos: [string, string, string | undefined, string][] = [
    ["42501", "lacrado_so_por_rpc", undefined, MENSAGENS_LACRADO.lacrado_so_por_rpc],
    ["42501", "fechar_sem_permissao: lacrado", undefined, MOTIVO_LACRADO_SEM_PERMISSAO],
    ["42501", "lacrado_grade_travada", "Ana", "Grade travada: produto lacrado por Ana. Para mudar a grade, reabra o lacrado."],
    ["42501", "lacrado_grade_travada", "", "Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado."],
    ["42501", "lacrado_grade_travada", undefined, "Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado."],
    ["P0001", "lacrado_reprovado", undefined, MENSAGENS_LACRADO.lacrado_reprovado],
    ["P0001", "lacrado_sem_grade", undefined, MENSAGENS_LACRADO.lacrado_sem_grade],
  ];
  it.each(casos)("%s %s (detalhe %j) → texto PT, nunca o código cru", (code, message, details, esperado) => {
    const e = { code, message, details };
    expect(mensagemLacrado(e)).toBe(esperado);
    const final = mensagemErro(e);
    expect(final).toBe(esperado);
    expect(final).not.toMatch(/^[a-z_]+(:|$)/);
  });
  it("`fechar_sem_permissao: lacrado` NÃO cai no texto do fechamento de custo/preço (a ordem na cadeia importa)", () => {
    const t = mensagemErro({ code: "42501", message: "fechar_sem_permissao: lacrado" });
    expect(t).not.toMatch(/custo|preço/i);
    // e o do custo/preço segue o de sempre
    expect(mensagemErro({ code: "42501", message: "fechar_sem_permissao: custo" })).toMatch(/custo/);
  });
  it("não captura outra família: código trocado, prefixo parecido ou erro sem texto", () => {
    expect(mensagemLacrado({ code: "P0001", message: "lacrado_grade_travada" })).toBeNull(); // é 42501
    expect(mensagemLacrado({ code: "42501", message: "lacrado_reprovado" })).toBeNull(); // é P0001
    expect(mensagemLacrado({ code: "42501", message: "lacrado_grade_travada_x" })).toBeNull();
    expect(mensagemLacrado({ code: "P0001", message: "lacrado_invalido: esperado true ou false" })).toBeNull(); // o do cabeçalho tem texto próprio
    expect(mensagemLacrado({ code: "42501", message: "custo_fechado" })).toBeNull();
    expect(mensagemLacrado(null)).toBeNull();
    expect(mensagemLacrado(new Error("boom"))).toBeNull();
  });
});

describe("lacrado — permissão própria (o admin não fura)", () => {
  const tem = (...ks: string[]) => (k: string) => ks.includes(k);
  it("a chave e o rótulo", () => {
    expect(CHAVE_FECHAR_LACRADO).toBe("criacao_planejamento:fechar_lacrado");
  });
  it("entra no regime das chaves de preço/fechamento: célula travada no editor para quem não tem EDITAR dela", () => {
    expect(ehChaveFechamento(CHAVE_FECHAR_LACRADO)).toBe(true);
    expect(ehChavePreco(CHAVE_FECHAR_LACRADO)).toBe(true);
    expect(precoTravadoNoEditor(CHAVE_FECHAR_LACRADO, tem())).toBe(true);
    expect(precoTravadoNoEditor(CHAVE_FECHAR_LACRADO, tem("criacao_planejamento:fechar_custo"))).toBe(true); // editar OUTRA chave não libera esta
    expect(precoTravadoNoEditor(CHAVE_FECHAR_LACRADO, tem(CHAVE_FECHAR_LACRADO))).toBe(false);
    expect(precoTravadoNoEditor(CHAVE_FECHAR_LACRADO, () => true)).toBe(false); // super admin
    expect(textoDelegacaoTravada(CHAVE_FECHAR_LACRADO)).toContain("desta permissão");
  });
  it("podeFecharLacrado lê SÓ a chave nova", () => {
    expect(podeFecharLacrado(tem(CHAVE_FECHAR_LACRADO))).toBe(true);
    expect(podeFecharLacrado(tem("criacao_planejamento:fechar_custo", "criacao_planejamento:fechar_preco", "criacao_planejamento"))).toBe(false);
  });
  it("catálogo: seção nova 'Fechar/reabrir lacrado' logo depois de 'Fechar preço'", () => {
    expect(ALL_PAGE_KEYS).toContain(CHAVE_FECHAR_LACRADO);
    const plan = PAGES_CATALOG.flatMap((m) => m.pages).find((p) => p.key === "criacao_planejamento")!;
    const keys = plan.sections!.map((s) => s.key);
    expect(keys.indexOf(CHAVE_FECHAR_LACRADO)).toBe(keys.indexOf("criacao_planejamento:fechar_preco") + 1);
    expect(plan.sections!.find((s) => s.key === CHAVE_FECHAR_LACRADO)!.label).toBe("Fechar/reabrir lacrado");
  });
  it("useAuth: ehPaginaSemBypassAdmin inclui a chave nova (admin da loja não fura)", () => {
    const src = ler("src/hooks/useAuth.tsx");
    const bloco = src.slice(src.indexOf("const ehPaginaSemBypassAdmin"), src.indexOf("const AuthContext"));
    expect(bloco).toContain(`"${CHAVE_FECHAR_LACRADO}"`);
  });
});

describe("lacrado — auditoria legível", () => {
  it("rótulos 'Lacrado em' e 'Lacrado por'; lacrado_em aparece (não é carimbo técnico) e sai como data e hora no fuso da loja", () => {
    expect(campoLabel("lacrado_em")).toBe("Lacrado em");
    expect(campoLabel("lacrado_por_nome")).toBe("Lacrado por");
    expect(ehCampoOculto("lacrado_em")).toBe(false);
    expect(ehCampoOculto("lacrado_por_nome")).toBe(false);
    expect(valLegivel("lacrado_em", EM, {}, "America/Sao_Paulo")).toBe("03/12/2026 12:30");
    expect(valLegivel("lacrado_em", EM, {}, "UTC")).toBe("03/12/2026 15:30");
    expect(valLegivel("lacrado_em", null, {})).toBe("—");
    expect(valLegivel("lacrado_por_nome", "Ana", {})).toBe("Ana");
  });
});

describe("lacrado — o que a trava da grade barra na ficha (puras)", () => {
  const grades = [
    { variante_numero: 1, grades: { "34|PPP": 4, "36|PP": 6 }, grade_total: 10 },
    { variante_numero: 2, grades: {}, grade_total: 0 },
    { variante_numero: 3, grades: { "36|PP": 0, "38|P": 2 }, grade_total: 0 },
  ];
  const t1 = (extra: Partial<BlocoTecidoLacre> = {}): BlocoTecidoLacre => ({
    tipo: "tecido", numero: 1, artigo_id: "A1", variantes: ["v1", "v2", "v3", null], artigoIdsExtra: ["A2"], ...extra,
  });
  const mapa = { v1: "A1", v2: "A1", v3: "A2" };

  it("linha/cor com peça: total OU célula maior que zero; linha vazia ou sem linha não tem", () => {
    expect(linhaTemPeca(grades[0])).toBe(true);
    expect(linhaTemPeca(grades[1])).toBe(false);
    expect(linhaTemPeca(grades[2])).toBe(true); // só a célula 38|P tem peça (total gravado 0): ainda é grade
    expect(linhaTemPeca(undefined)).toBe(false);
    expect(corTemGrade(grades, 1)).toBe(true);
    expect(corTemGrade(grades, 2)).toBe(false);
    expect(corTemGrade(grades, 9)).toBe(false);
    expect(algumaCorTemGrade(grades)).toBe(true);
    expect(algumaCorTemGrade([grades[1]])).toBe(false);
    expect(algumaCorTemGrade(null)).toBe(false);
  });
  it("grade do comprado: alguma célula > 0", () => {
    expect(gradeCompradaTemPeca({ 1: { "36|PP": 3 }, 2: {} })).toBe(true);
    expect(gradeCompradaTemPeca({ 1: { "36|PP": 0 } })).toBe(false);
    expect(gradeCompradaTemPeca({})).toBe(false);
    expect(gradeCompradaTemPeca(null)).toBe(false);
  });
  it("cor do Tecido 1 com grade não troca nem sai; cor SEM grade e espaço vazio passam; só o Tecido 1 conta", () => {
    expect(varianteTravadaPeloLacre({ bloco: t1(), vIdx: 0, value: "outra", grades })).toBe(true); // trocar
    expect(varianteTravadaPeloLacre({ bloco: t1(), vIdx: 0, value: null, grades })).toBe(true); // tirar
    expect(varianteTravadaPeloLacre({ bloco: t1(), vIdx: 0, value: "v1", grades })).toBe(false); // mesma cor
    expect(varianteTravadaPeloLacre({ bloco: t1(), vIdx: 1, value: null, grades })).toBe(false); // cor 2 sem grade
    expect(varianteTravadaPeloLacre({ bloco: t1(), vIdx: 3, value: "nova", grades })).toBe(false); // espaço vazio: acrescentar
    expect(varianteTravadaPeloLacre({ bloco: t1({ tipo: "forro" }), vIdx: 0, value: null, grades })).toBe(false);
    expect(varianteTravadaPeloLacre({ bloco: t1({ numero: 2 }), vIdx: 0, value: null, grades })).toBe(false);
  });
  describe("tirar a cor do Tecido 1 com o card lacrado: 3 casos (grade lacrada · muda a ordem · pode sair)", () => {
    // cores: 1 Azul (tem peça) · 2 Verde (sem peça, ANTES da 3) · 3 Rosa (tem peça) · 4 Preto (sem peça, DEPOIS de todas as que têm) · 5 vazio
    const g = [
      { variante_numero: 1, grades: { "34|PPP": 5 }, grade_total: 5 },
      { variante_numero: 2, grades: {}, grade_total: 0 },
      { variante_numero: 3, grades: { "36|PP": 2 }, grade_total: 2 },
    ];
    const b = t1({ variantes: ["azul", "verde", "rosa", "preto", null] });
    const tirar = (vIdx: number, grades = g) => motivoCorLacrada({ bloco: b, vIdx, value: null, grades });

    it("(1) a cor TEM peça → 'grade' (nem sai nem troca)", () => {
      expect(tirar(0)).toBe("grade");
      expect(tirar(2)).toBe("grade");
      expect(motivoCorLacrada({ bloco: b, vIdx: 0, value: "outra", grades: g })).toBe("grade"); // trocar também
    });
    it("(2) a cor NÃO tem peça mas vem ANTES de uma cor com peça → 'ordem' (tirar renumera a grade); trocar por outra cor passa", () => {
      expect(tirar(1)).toBe("ordem");
      expect(motivoCorLacrada({ bloco: b, vIdx: 1, value: "outra", grades: g })).toBeNull(); // trocar não muda a posição
      expect(algumaCorComGradeDepois(g, 2)).toBe(true);
      expect(algumaCorComGradeDepois(g, 3)).toBe(false);
    });
    it("(3) a cor sem peça DEPOIS de todas as que têm → null (pode sair); espaço vazio, mesma cor e fora do Tecido 1 também passam", () => {
      expect(tirar(3)).toBeNull();
      expect(tirar(4)).toBeNull(); // espaço vazio: não há cor para tirar
      expect(motivoCorLacrada({ bloco: b, vIdx: 0, value: "azul", grades: g })).toBeNull(); // mesma cor
      expect(motivoCorLacrada({ bloco: t1({ tipo: "forro", variantes: ["azul", "verde"] }), vIdx: 1, value: null, grades: g })).toBeNull();
      expect(motivoCorLacrada({ bloco: t1({ numero: 2, variantes: ["azul", "verde"] }), vIdx: 1, value: null, grades: g })).toBeNull();
      expect(tirar(1, [g[1]])).toBeNull(); // grade toda vazia: nada a proteger, nenhuma cor sai da ordem
    });
    it("os textos: cada motivo diz a sua razão em português simples e aponta reabrir o lacrado", () => {
      expect(textoMotivoCorLacrada("grade")).toBe(TEXTO_COR_COM_GRADE);
      expect(textoMotivoCorLacrada("ordem")).toBe(TEXTO_COR_MUDARIA_ORDEM);
      expect(TEXTO_COR_COM_GRADE).toMatch(/Esta cor tem grade lacrada/);
      expect(TEXTO_COR_MUDARIA_ORDEM).toMatch(/mudariam de posição/);
      for (const t of [TEXTO_COR_COM_GRADE, TEXTO_COR_MUDARIA_ORDEM]) { expect(t).toMatch(/reabra o lacrado/); expect(t).not.toMatch(/OC|pedido de compra/); }
    });
  });
  it("tirar o substituto trava só se uma cor dele tem grade", () => {
    expect(substitutoTravadoPeloLacre({ bloco: t1(), artigoId: "A2", grades, varianteArtigoMap: mapa })).toBe(true); // v3 é do A2 e tem grade
    expect(substitutoTravadoPeloLacre({ bloco: t1(), artigoId: "A2", grades: [grades[0]], varianteArtigoMap: mapa })).toBe(false); // v3 sem grade
    expect(substitutoTravadoPeloLacre({ bloco: t1(), artigoId: "A9", grades, varianteArtigoMap: mapa })).toBe(false); // nenhuma cor dele
    expect(substitutoTravadoPeloLacre({ bloco: t1({ tipo: "forro" }), artigoId: "A2", grades, varianteArtigoMap: mapa })).toBe(false);
  });
  it("patch do bloco: trocar o tecido principal com grade trava; consumo/%loss passam; remover substituto com cor graduada trava", () => {
    const ok = (patch: Parameters<typeof patchBlocoTravadoPeloLacre>[0]["patch"], g = grades) =>
      patchBlocoTravadoPeloLacre({ bloco: t1(), patch, grades: g, varianteArtigoMap: mapa });
    expect(ok({ artigo_id: "B1", variantes: [null, null] })).toBe(true);
    expect(ok({ artigo_id: "A1" })).toBe(false); // mesmo tecido
    expect(ok({ artigo_id: "B1" }, [grades[1]])).toBe(false); // sem nenhuma cor com grade: nada a proteger
    expect(ok({ consumo: 2 } as never)).toBe(false);
    expect(ok({ artigoIdsExtra: [] })).toBe(true); // tira o A2, cuja cor v3 tem peça
    expect(ok({ artigoIdsExtra: ["A2", "A3"] })).toBe(false); // acrescentar substituto passa
    expect(ok({ variantes: [null, null, null, null] })).toBe(true);
    expect(ok({ variantes: ["v1", "v2", "v3", "v9"] })).toBe(false); // só acrescenta cor num espaço vazio
    expect(patchBlocoTravadoPeloLacre({ bloco: t1({ tipo: "entretela" }), patch: { artigo_id: "B1" }, grades, varianteArtigoMap: mapa })).toBe(false);
  });
  describe("patch do bloco com as cores: barra também o motivo 'ordem' (a mesma regra do updateBlockVariante: motivoCorLacrada)", () => {
    // cores: 1 v1 (tem peça) · 2 v2 (SEM peça, antes da 3) · 3 v3 (tem peça) · 4 v4 (SEM peça, depois de todas as que têm)
    const b4 = t1({ variantes: ["v1", "v2", "v3", "v4"] });
    const vai = (variantes: (string | null)[], g = grades, bloco = b4) =>
      patchBlocoTravadoPeloLacre({ bloco, patch: { variantes }, grades: g, varianteArtigoMap: mapa });

    it("tirar a cor SEM peça que vem ANTES de uma cor COM peça → barra (o banco recusa essa renumeração)", () => {
      expect(vai(["v1", null, "v3", "v4"])).toBe(true);
      // e é a MESMA resposta do motivoCorLacrada (que o updateBlockVariante usa), cor por cor
      expect(motivoCorLacrada({ bloco: b4, vIdx: 1, value: null, grades })).toBe("ordem");
    });
    it("o motivo 'grade' segue barrando: trocar ou tirar a cor que tem peça", () => {
      expect(vai(["v1", "v2", null, "v4"])).toBe(true); // tira a cor 3 (tem peça)
      expect(vai(["outra", "v2", "v3", "v4"])).toBe(true); // troca a cor 1 (tem peça)
    });
    it("o que passa: trocar cor sem peça por outra, tirar a cor sem peça DEPOIS da última com peça, pôr cor em espaço vazio, não mudar nada", () => {
      expect(vai(["v1", "outra", "v3", "v4"])).toBe(false); // trocar não muda a posição
      expect(vai(["v1", "v2", "v3", null])).toBe(false); // cor 4: nenhuma cor com peça vem depois
      expect(vai(["v1", "v2", "v3", null, "nova"], grades, t1({ variantes: ["v1", "v2", "v3", null, null] }))).toBe(false);
      expect(vai(["v1", "v2", "v3", "v4"])).toBe(false);
    });
    it("grade toda vazia ou sem linha: nada a proteger, nem a ordem; fora do Tecido 1 nunca barra", () => {
      expect(vai(["v1", null, "v3", "v4"], [grades[1]])).toBe(false);
      expect(vai(["v1", null, "v3", "v4"], [])).toBe(false);
      expect(vai(["v1", null, "v3", "v4"], grades, t1({ tipo: "forro", variantes: ["v1", "v2", "v3", "v4"] }))).toBe(false);
      expect(vai(["v1", null, "v3", "v4"], grades, t1({ numero: 2, variantes: ["v1", "v2", "v3", "v4"] }))).toBe(false);
    });
    it("patch mais curto que o bloco conta as cores que faltam como tiradas", () => {
      expect(vai(["v1", "v2"])).toBe(true); // a cor 3 (tem peça) some
    });
  });
  it("Importar dados: a grade (com a proporção) e o Artigo/Variantes do tecido ficam de fora; consumo, aviamentos e o resto passam", () => {
    expect(importarMexeNaGradeLacrada({ grades: [] }, new Set())).toBe(true);
    expect(importarMexeNaGradeLacrada({ proporcoes: {} }, new Set())).toBe(true);
    expect(importarMexeNaGradeLacrada({}, new Set(["grade"]))).toBe(true);
    expect(importarMexeNaGradeLacrada({}, new Set(["tecido:tecido:1:artigo"]))).toBe(true);
    expect(importarMexeNaGradeLacrada({}, new Set(["tecido:tecido:2:variantes"]))).toBe(true);
    expect(importarMexeNaGradeLacrada({}, ["tecido:tecido:1:variantes"])).toBe(true);
    expect(importarMexeNaGradeLacrada({}, new Set(["tecido:tecido:1:consumo", "aviamentos", "etiquetas", "obs_tecnicas", "custos_adicionais"]))).toBe(false);
    expect(importarMexeNaGradeLacrada({}, new Set(["tecido:forro:1:artigo", "tecido:entretela:1:variantes"]))).toBe(false); // forro/entretela não levam grade
    expect(importarMexeNaGradeLacrada({}, new Set())).toBe(false);
  });
  it("P0409 do fechar: pelo código ou pelo prefixo da mensagem", () => {
    expect(ehConflitoVersaoLacrado({ code: "P0409", message: "conflito_versao: modelo" })).toBe(true);
    expect(ehConflitoVersaoLacrado({ message: "conflito_versao: modelo" })).toBe(true);
    expect(ehConflitoVersaoLacrado({ code: "42501", message: "lacrado_grade_travada" })).toBe(false);
    expect(ehConflitoVersaoLacrado(null)).toBe(false);
  });
  it("textos do pedido de confirmação: Fechar e Reabrir, neutros, sem prometer a OC livre", () => {
    expect(TEXTO_FECHAR_LACRADO.titulo).toBe("Fechar o produto?");
    expect(TEXTO_REABRIR_LACRADO.titulo).toBe("Reabrir o lacrado?");
    for (const t of [TEXTO_FECHAR_LACRADO, TEXTO_REABRIR_LACRADO]) {
      expect(t.destrutivo).toBe(false);
      expect(t.descricao).not.toMatch(/\bOC\b|pedido de compra|ordem de compra/i);
    }
  });
});
