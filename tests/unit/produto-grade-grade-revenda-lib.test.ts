// PR-GRADE-2 — regras PURAS da edição da grade da revenda na Lista (lib/produto-grade/grade-revenda.ts): trava, células, estado COMPLETO, CAS e conflito.
import { describe, it, expect, vi } from "vitest";
import {
  aplicarMudancas,
  celulasDaGrade,
  chaveCelula,
  coresForaDaProporcao,
  ehRecusaForaProporcao,
  gradeEditavelNaLista,
  linhaComEdicoes,
  motivoGradeRevendaSomenteLeitura,
  MOTIVO_ENVIADO_EXPLOSAO,
  MOTIVO_SEM_PERMISSAO_GRADE,
  qtdValida,
  salvarGradeRevenda,
  secaoGradeDaOrigem,
  separarChave,
  TEXTO_CONFLITO_GRADE,
  textoCorForaProporcao,
  textoRecusaForaProporcao,
} from "@/lib/produto-grade/grade-revenda";
import { TEXTO_GRADE_REAL_EXISTE, TEXTO_SEM_PROPORCAO, textoAvisoGradePelaOc, type DonoGrade } from "@/lib/grade-comprado";
import { ehConflitoRev } from "@/lib/produto-grade/salvar";
import { lacreDaLinha, textoGradeLacrada } from "@/lib/lacrado";

const pode =
  (...chaves: string[]) =>
  (c: string) =>
    chaves.includes(c);

describe("seção do Sheet por origem (o botão 'abrir no Sheet na seção da grade')", () => {
  it("interno = grade; revenda e importado = grade_revenda (a mesma regra do PlanejamentoDetail)", () => {
    expect(secaoGradeDaOrigem("interno")).toBe("grade");
    expect(secaoGradeDaOrigem(null)).toBe("grade");
    expect(secaoGradeDaOrigem(undefined)).toBe("grade");
    expect(secaoGradeDaOrigem("revenda")).toBe("grade_revenda");
    expect(secaoGradeDaOrigem("importado")).toBe("grade_revenda");
  });
  it("SÓ a revenda edita na lista (interno/importado gravam pelo BOM)", () => {
    expect(gradeEditavelNaLista("revenda")).toBe(true);
    expect(gradeEditavelNaLista("interno")).toBe(false);
    expect(gradeEditavelNaLista(null)).toBe(false);
    expect(gradeEditavelNaLista("importado")).toBe(false);
  });
});

describe("motivoGradeRevendaSomenteLeitura", () => {
  const base = { readOnly: false, enviadoCad: false };
  it("edita (null) com a permissão do Planejamento OU do Desenvolvimento (card não enviado)", () => {
    expect(
      motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode("criacao_planejamento") }),
    ).toBeNull();
    expect(
      motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode("criacao_desenvolvimento") }),
    ).toBeNull();
  });
  it("sem nenhuma das duas = sem permissão", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode() })).toBe(
      MOTIVO_SEM_PERMISSAO_GRADE,
    );
  });
  it("PR-3: enviada à Explosão a REVENDA segue editável para o Planejamento (igual ao Sheet), com ou sem a permissão do Dev", () => {
    expect(
      motivoGradeRevendaSomenteLeitura({
        readOnly: false,
        enviadoCad: true,
        canEdit: pode("criacao_planejamento"),
      }),
    ).toBeNull();
    expect(
      motivoGradeRevendaSomenteLeitura({
        readOnly: false,
        enviadoCad: true,
        canEdit: pode("criacao_planejamento", "criacao_desenvolvimento"),
      }),
    ).toBeNull();
  });
  it("PR-3: enviada à Explosão, quem edita SÓ o Desenvolvimento perde a vez (devBloqueado do Sheet) e é mandado ao botão Editar", () => {
    expect(
      motivoGradeRevendaSomenteLeitura({
        readOnly: false,
        enviadoCad: true,
        canEdit: pode("criacao_desenvolvimento"),
      }),
    ).toBe(MOTIVO_ENVIADO_EXPLOSAO);
    // sem nenhuma permissão: o motivo é a falta de permissão, não a Explosão
    expect(
      motivoGradeRevendaSomenteLeitura({ readOnly: false, enviadoCad: true, canEdit: pode() }),
    ).toBe(MOTIVO_SEM_PERMISSAO_GRADE);
  });
  it("tela só-leitura vence tudo", () => {
    expect(
      motivoGradeRevendaSomenteLeitura({
        readOnly: true,
        enviadoCad: true,
        canEdit: pode("criacao_planejamento"),
      }),
    ).toBe("Você não tem permissão para editar.");
  });
});

describe("motivoGradeRevendaSomenteLeitura — produto LACRADO trava a grade planejada na lista (spec lacrado, dez/2026)", () => {
  const base = { readOnly: false, enviadoCad: false, canEdit: pode("criacao_planejamento") };
  const ana = lacreDaLinha({ lacrado: true, lacrado_em: "2026-12-03T15:30:00.000Z", lacrado_por_nome: "Ana" });
  const antigo = lacreDaLinha({ lacrado: true });

  it("lacrado: devolve o texto da grade travada (com o nome de quem fechou; lacrado antigo, sem nome)", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: ana })).toBe(textoGradeLacrada(ana));
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: ana })).toBe("Grade travada: produto lacrado por Ana. Para mudar a grade, reabra o lacrado.");
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: antigo })).toBe("Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado.");
  });
  it("trava também quem edita só o Desenvolvimento (card não enviado) e quem edita os dois", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode("criacao_desenvolvimento"), lacre: ana })).toBe(textoGradeLacrada(ana));
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode("criacao_planejamento", "criacao_desenvolvimento"), enviadoCad: true, lacre: ana })).toBe(textoGradeLacrada(ana));
  });
  it("não lacrado (lacre ausente, null, aberto): nada muda — edita com permissão", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base })).toBeNull();
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: null })).toBeNull();
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: lacreDaLinha({ lacrado: false }) })).toBeNull();
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: lacreDaLinha(undefined) })).toBeNull();
  });
  it("precedência: tela só-leitura e falta de permissão vencem o lacre (o motivo de quem nem poderia editar)", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, readOnly: true, lacre: ana })).toBe("Você não tem permissão para editar.");
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode(), lacre: ana })).toBe(MOTIVO_SEM_PERMISSAO_GRADE);
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode("criacao_desenvolvimento"), enviadoCad: true, lacre: ana })).toBe(MOTIVO_ENVIADO_EXPLOSAO);
  });
});

describe("células do rascunho", () => {
  it("a chave sobrevive a tamanhos com '|' e a números", () => {
    const k = chaveCelula(3, "36|PP");
    expect(separarChave(k)).toEqual({ num: 3, tam: "36|PP" });
    expect(separarChave(chaveCelula(12, "M"))).toEqual({ num: 12, tam: "M" });
  });
  it("a base é cores × tamanhos com 0 explícito", () => {
    expect(celulasDaGrade({ 1: { PP: 4 } }, [1, 2], ["PP", "P"])).toEqual({
      "1::PP": 4,
      "1::P": 0,
      "2::PP": 0,
      "2::P": 0,
    });
  });
  it("quantidade → inteiro ≥ 0", () => {
    expect(qtdValida(-3)).toBe(0);
    expect(qtdValida("7")).toBe(7);
    expect(qtdValida(2.9)).toBe(2);
    expect(qtdValida("abc")).toBe(0);
    expect(qtdValida(null)).toBe(0);
  });
  it("estado COMPLETO = servidor + células editadas (linha órfã e células não editadas ficam)", () => {
    const servidor = [
      { variante_numero: 1, grades: { PP: 6 }, grade_total: 6 },
      { variante_numero: 9, grades: { PP: 3 }, grade_total: 3 },
    ];
    expect(aplicarMudancas(servidor, { "1::P": 4, "2::PP": 1 })).toEqual({
      1: { PP: 6, P: 4 },
      2: { PP: 1 },
      9: { PP: 3 },
    });
  });
});

describe("salvarGradeRevenda", () => {
  const servidor = [{ variante_numero: 1, grades: { PP: 6 }, grade_total: 6 }];
  const conferida = { 1: { PP: 6 } };
  const monta = (o: Partial<Parameters<typeof salvarGradeRevenda>[0]> = {}) => ({
    modeloId: "M1",
    revBase: 5 as number | null,
    conferida,
    mudancas: { "1::P": 4 },
    lerServidor: vi.fn(async () => servidor),
    rpc: vi.fn(async () => ({ error: null })),
    ...o,
  });

  it("grava pela RPC da revenda com o estado completo e o rev de base", async () => {
    const i = monta();
    const r = await salvarGradeRevenda(i);
    expect(i.lerServidor).toHaveBeenCalledWith("M1", 5);
    expect(i.rpc).toHaveBeenCalledWith("salvar_grade_revenda", {
      _modelo_id: "M1",
      _grades: [{ variante_numero: 1, grades: { PP: 6, P: 4 }, grade_total: 10 }],
      _rev_base: 5,
    });
    expect(r).toEqual({ 1: { PP: 6, P: 4 } });
  });
  it("sem rev de base = conflito (nada lido, nada gravado)", async () => {
    const i = monta({ revBase: null });
    await expect(salvarGradeRevenda(i)).rejects.toSatisfy(ehConflitoRev);
    expect(i.lerServidor).not.toHaveBeenCalled();
    expect(i.rpc).not.toHaveBeenCalled();
  });
  it("o servidor já não é a grade que a pessoa viu = conflito P0409, NADA grava", async () => {
    const i = monta({
      lerServidor: vi.fn(async () => [{ variante_numero: 1, grades: { PP: 7 }, grade_total: 7 }]),
    });
    const e = await salvarGradeRevenda(i).catch((x) => x);
    expect(ehConflitoRev(e)).toBe(true);
    expect(e.message).toBe(TEXTO_CONFLITO_GRADE);
    expect(i.rpc).not.toHaveBeenCalled();
  });
  it("célula zerada no servidor não conta como mudança (a RPC não grava linha sem valor)", async () => {
    const i = monta({
      lerServidor: vi.fn(async () => [
        { variante_numero: 1, grades: { PP: 6, P: 0 }, grade_total: 6 },
      ]),
    });
    await expect(salvarGradeRevenda(i)).resolves.toBeTruthy();
  });
  it("rev lido ≠ rev de base (P0409 do `lerGradeServidorComprado`) propaga e NADA grava", async () => {
    const p0409 = Object.assign(new Error("conflito_versao"), { code: "P0409" });
    const i = monta({
      lerServidor: vi.fn(async () => {
        throw p0409;
      }),
    });
    await expect(salvarGradeRevenda(i)).rejects.toBe(p0409);
    expect(i.rpc).not.toHaveBeenCalled();
  });
  it("erro da RPC sobe como está (o chamador traduz)", async () => {
    const err = { code: "42501", message: "x" };
    const i = monta({ rpc: vi.fn(async () => ({ error: err })) });
    await expect(salvarGradeRevenda(i)).rejects.toBe(err);
  });
});

describe("motivoGradeRevendaSomenteLeitura — dono da grade (E2): tela só leitura > sem permissão > lacrado > real > oc", () => {
  const todas = pode("criacao_planejamento", "criacao_desenvolvimento");
  const base = { readOnly: false, enviadoCad: false, canEdit: todas };
  const oc: DonoGrade = { estado: "oc", ocNumero: "BELDIV-00123", custoFechado: false };
  const real: DonoGrade = { estado: "real", ocNumero: "BELDIV-00123", custoFechado: false };
  const livre: DonoGrade = { estado: "livre", ocNumero: null, custoFechado: false };
  const ana = lacreDaLinha({ lacrado: true, lacrado_por_nome: "Ana" });

  it("livre, null e ausente não travam", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: livre })).toBeNull();
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: null })).toBeNull();
    expect(motivoGradeRevendaSomenteLeitura({ ...base })).toBeNull();
  });
  it("oc → o aviso da OC; real → o texto do recebido", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: oc })).toBe("Ajuste pela OC nº BELDIV-00123.");
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: oc })).toBe(textoAvisoGradePelaOc("BELDIV-00123"));
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: real })).toBe(TEXTO_GRADE_REAL_EXISTE);
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: { ...oc, ocNumero: null } })).toBe("Ajuste pela OC.");
  });
  it("a tela só leitura vence tudo; depois a falta de permissão; depois o lacre; depois real; por último oc", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, readOnly: true, lacre: ana, dono: real })).toBe("Você não tem permissão para editar.");
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode(), lacre: ana, dono: real })).toBe(MOTIVO_SEM_PERMISSAO_GRADE);
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: ana, dono: real })).toBe(textoGradeLacrada(ana));
    expect(motivoGradeRevendaSomenteLeitura({ ...base, lacre: ana, dono: oc })).toBe(textoGradeLacrada(ana));
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: real })).toBe(TEXTO_GRADE_REAL_EXISTE);
    expect(motivoGradeRevendaSomenteLeitura({ ...base, canEdit: pode("criacao_desenvolvimento"), enviadoCad: true, dono: oc })).toBe(MOTIVO_ENVIADO_EXPLOSAO);
  });
  it("custo fechado só passa adiante: não trava sozinho", () => {
    expect(motivoGradeRevendaSomenteLeitura({ ...base, dono: { ...livre, custoFechado: true } })).toBeNull();
  });
});

describe("proporção por cor na lista (E2)", () => {
  const prop = { "36|PP": 1, "38|P": 1 };
  const servidor = { 1: { "36|PP": 5, "38|P": 5 }, 2: { "36|PP": 1, "38|P": 1 } };

  it("linhaComEdicoes põe as células editadas da cor por cima da linha do servidor (valor ≤ 0 tira o tamanho)", () => {
    expect(linhaComEdicoes(servidor[2], { [chaveCelula(2, "38|P")]: 4, [chaveCelula(1, "36|PP")]: 9 }, 2)).toEqual({ "36|PP": 1, "38|P": 4 });
    expect(linhaComEdicoes(undefined, { [chaveCelula(3, "36|PP")]: 2 }, 3)).toEqual({ "36|PP": 2 });
    expect(linhaComEdicoes({ "36|PP": 2 }, { [chaveCelula(3, "36|PP")]: 0 }, 3)).toEqual({ "36|PP": 0 });
  });
  it("só confere a cor TOCADA; cor dentro da proporção passa; fora volta com a linha certa para o mesmo total", () => {
    const linhaDe = (n: number) => linhaComEdicoes(servidor[n as 1 | 2], { [chaveCelula(2, "38|P")]: 4 }, n);
    // cor 1 (nem tocada) não entra; cor 2 {PP 1, P 4} (total 5) está fora: o banco daria {PP 2, P 3}? — a conta é a do maior resto
    const fora = coresForaDaProporcao({ acessorio: false, proporcao: prop, tocadas: [2], linhaDe });
    expect(fora).toHaveLength(1);
    expect(fora[0].num).toBe(2);
    expect(fora[0].semProporcao).toBe(false);
    expect(Object.values(fora[0].esperado).reduce((a, b) => a + b, 0)).toBe(5);
    // tocar a cor 1 sem mudar a linha dela = dentro
    expect(coresForaDaProporcao({ acessorio: false, proporcao: prop, tocadas: [1], linhaDe })).toEqual([]);
    // a sugestão, quando aplicada, passa na mesma conta
    const sug = fora[0].esperado;
    expect(coresForaDaProporcao({ acessorio: false, proporcao: prop, tocadas: [2], linhaDe: () => sug })).toEqual([]);
  });
  it("cor zerada passa; Acessórios é sempre {UN: total}; sem proporção com peça = fora e `semProporcao`", () => {
    expect(coresForaDaProporcao({ acessorio: false, proporcao: prop, tocadas: [1], linhaDe: () => ({ "36|PP": 0 }) })).toEqual([]);
    expect(coresForaDaProporcao({ acessorio: true, proporcao: {}, tocadas: [1], linhaDe: () => ({ UN: 7 }) })).toEqual([]);
    const sem = coresForaDaProporcao({ acessorio: false, proporcao: {}, tocadas: [1], linhaDe: () => ({ "36|PP": 3 }) });
    expect(sem).toHaveLength(1);
    expect(sem[0].semProporcao).toBe(true);
    expect(textoCorForaProporcao(sem[0], "Branco")).toBe(`Branco: ${TEXTO_SEM_PROPORCAO}`);
  });
  it("o texto diz a cor, o total, a linha certa e termina com 'Verifique a proporção.'", () => {
    const t = textoCorForaProporcao({ num: 2, atual: {}, esperado: { "36|PP": 3, "38|P": 2 }, semProporcao: false }, "Azul", (x) => x.split("|")[1] ?? x);
    expect(t).toBe("A grade da cor Azul não segue a proporção do produto. Para o total 5, a linha certa é: PP 3 · P 2. Verifique a proporção.");
  });
  it("a recusa do banco (aba velha) vira o MESMO texto, com o nome da cor e a linha certa da proporção atual — nunca a chave de tamanho do servidor", () => {
    const e = { code: "P0001", message: 'grade_fora_proporcao: v2 esperado {"3?|PP": 3, "38|P": 2}' };
    expect(ehRecusaForaProporcao(e)).toBe(true);
    const texto = textoRecusaForaProporcao(e, {
      corDe: (n) => (n === 2 ? "Azul" : null),
      sugestaoDe: () => ({ num: 2, atual: {}, esperado: { "36|PP": 3, "38|P": 2 }, semProporcao: false }),
    });
    expect(texto).toContain("A grade da cor Azul não segue a proporção do produto.");
    expect(texto).toContain("36|PP 3 · 38|P 2");
    expect(texto).not.toContain("?");
    expect(texto?.endsWith("Verifique a proporção.")).toBe(true);
    // sem sugestão local: ainda diz a cor
    expect(textoRecusaForaProporcao(e, { corDe: () => "Azul", sugestaoDe: () => null })).toBe("A grade da cor Azul não segue a proporção do produto. Verifique a proporção.");
    // texto cortado: ainda é a recusa da proporção
    expect(textoRecusaForaProporcao({ message: "grade_fora_proporcao: v2 esperado {" }, { corDe: () => "Azul", sugestaoDe: () => null })).toBe("Uma cor da grade não segue a proporção do produto. Verifique a proporção.");
    // outra recusa: não é com ela
    expect(textoRecusaForaProporcao({ message: "grade_pela_oc: X" }, { corDe: () => null, sugestaoDe: () => null })).toBeNull();
    expect(ehRecusaForaProporcao({ message: "grade_pela_oc: X" })).toBe(false);
    expect(ehRecusaForaProporcao(null)).toBe(false);
  });
});
