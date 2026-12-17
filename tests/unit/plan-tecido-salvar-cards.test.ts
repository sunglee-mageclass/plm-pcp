// E1 T9 — o Salvar ÚNICO do Plan. Tecido (plano + cards numa gravação só, RPC `salvar_plan_tecido_cards` da T4): o que a tela manda por card,
// quem é "travado" (só leitura com o motivo), os avisos que o banco devolve (R8) e o que o dono lê na tela. Funções PURAS (sem React, sem rede).
//  - payload por card: pç por cor + proporção, SEM tamanhos (o banco destrincha pela conta única) — exceto a cor distribuída por loja (Σ das lojas);
//  - só vaga COM card, TOCADA e NÃO travada; entretela nunca vai (P2 = A); cor oculta de forro/Tecido 2 não vai;
//  - cor "não usada" (0 pç / "x") do Tecido 1 NÃO entra no card (P3 = B): o payload a leva com pç 0 e SEM tamanhos — é o gesto que o banco lê como
//    "0 = x" (a cor sai do card, as seguintes são renumeradas) e que mantém a ligação do forro que só a atendia (`v_t1_ids`, T4);
//  - a confirmação "tiraria todas as cores" acontece ANTES do Salvar (`slotsParaConfirmar` → `confirmados`).
import { describe, it, expect } from "vitest";
import {
  arvoreComConfirmacoes, cardsParaSalvar, cardsSemCorComPecas, materiaisDoSlot, motivoTravado, rotuloTravado, semMarcasDeSobra, slotsParaConfirmar, textoAvisos, textoErroGradeNaoFecha, textoPulados,
  type AvisoSalvar, type MotivoTravado,
} from "@/lib/plan-tecido/salvar-cards";
import { clampLoss } from "@/lib/plan-tecido/calc";
import { definirBase, type Distribuicao } from "@/lib/distribuicao-produto";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";

const GRADE = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };

const v = (id: string | null, cor: string, pc: number, extra: Partial<PtVariante> = {}): PtVariante =>
  ({ variante_tecido_id: id, cor_id: cor, cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: pc, cor_nome: cor, label: cor, ...extra }) as PtVariante;
const mat = (tipo: "tecido" | "forro", numero: number, variantes: PtVariante[], extra: Partial<PtMaterial> = {}): PtMaterial =>
  ({ artigo_id: `art-${tipo}${numero}`, tipo, numero, consumo: 1.4, loss_percent: 5, ordem: 0, variantes, ...extra }) as PtMaterial;
const slot = (materiais: PtMaterial[], extra: Partial<PtSlot> = {}): PtSlot =>
  ({ id: "s1", modelo_id: "m1", nome: "VESTIDO X", proporcoes: PROP, tamanho_tipo: "letra", materiais, ...extra }) as PtSlot;
const arv = (...slots: PtSlot[]): PtArvore => ({ colecao_id: "c", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] });
const NADA = new Set<string>();
const LIVRE = () => null;

describe("motivoTravado / rotuloTravado (a precedência é a do servidor: lançado > Explosão > custo fechado)", () => {
  it("nenhum motivo ⇒ null (card editável)", () => {
    expect(motivoTravado({})).toBeNull();
    expect(motivoTravado({ lancado: false, enviado_cad: false, custo_fechado_em: null })).toBeNull();
    expect(motivoTravado(undefined)).toBeNull();
  });
  it("cada motivo sozinho", () => {
    expect(motivoTravado({ lancado: true })).toBe("lancado");
    expect(motivoTravado({ enviado_cad: true })).toBe("enviado_cad");
    expect(motivoTravado({ custo_fechado_em: "2026-12-10T10:00:00Z" })).toBe("custo_fechado");
  });
  it("precedência: lançado > enviado à Explosão > custo fechado", () => {
    expect(motivoTravado({ lancado: true, enviado_cad: true, custo_fechado_em: "2026-12-10" })).toBe("lancado");
    expect(motivoTravado({ lancado: false, enviado_cad: true, custo_fechado_em: "2026-12-10" })).toBe("enviado_cad");
    expect(motivoTravado({ lancado: null, enviado_cad: null, custo_fechado_em: "2026-12-10" })).toBe("custo_fechado");
  });
  it("rótulos que o dono lê", () => {
    expect(rotuloTravado("lancado")).toBe("lançado");
    expect(rotuloTravado("enviado_cad")).toBe("na Explosão");
    expect(rotuloTravado("custo_fechado")).toBe("custo fechado");
  });
});

describe("cardsParaSalvar — o que vai ao banco por card", () => {
  const T1_COMUM = mat("tecido", 1, [
    v("vt-azul", "azul", 40, { grades: { "34|PPP": 5, "36|PP": 10, "38|P": 12, "40|M": 13 } }),
    v("vt-verde", "verde", 60, { ordem: 2, grades: { "34|PPP": 7, "36|PP": 14, "38|P": 19, "40|M": 20 } }),
  ]);

  it("T1 comum vai SEM `grades` (pç por cor + proporção: o banco destrincha pela conta única); leva consumo/perda/ordem/multiplicador", () => {
    const [c] = cardsParaSalvar(arv(slot([T1_COMUM])), new Set(["s1"]), LIVRE, false, NADA);
    expect(c).toEqual({
      slot_id: "s1", modelo_id: "m1", proporcoes: PROP, confirmar: false,
      materiais: [{
        tipo: "tecido", numero: 1, artigo_id: "art-tecido1", consumo: 1.4, loss_percent: 5,
        variantes: [
          // E1 delta da sobra (§13.2): toda cor do Tecido 1 leva `confirma_sobra` — `false` quando a sobra não foi confirmada no diálogo (o servidor recusa se a cor terminar com sobra)
          { variante_tecido_id: "vt-azul", ordem: 1, multiplicador: 1, grade_total: 40, confirma_sobra: false },
          { variante_tecido_id: "vt-verde", ordem: 2, multiplicador: 1, grade_total: 60, confirma_sobra: false },
        ],
      }],
    });
    expect(JSON.stringify(c)).not.toContain("grades");
  });

  it("cor DISTRIBUÍDA por loja leva `grades` = Σ das lojas (quem manda nos tamanhos é a soma das lojas)", () => {
    const d: Distribuicao = definirBase({}, "loja-a", 20, PROP, GRADE);
    const dist = v("vt-azul", "azul", 20, { distribuicao: d, grades: { "34|PPP": 2, "36|PP": 4, "38|P": 7, "40|M": 7 } });
    const [c] = cardsParaSalvar(arv(slot([mat("tecido", 1, [dist, v("vt-verde", "verde", 60, { ordem: 2 })])])), new Set(["s1"]), LIVRE, false, NADA);
    const [azul, verde] = c.materiais[0].variantes;
    expect(azul.grades).toEqual({ "34|PPP": 2, "36|PP": 4, "38|P": 7, "40|M": 7 });
    expect(azul.grade_total).toBe(20);
    expect(verde).not.toHaveProperty("grades");
  });

  it("travado fora (lançado / Explosão / custo fechado): o card nem entra em `_cards`", () => {
    const a = arv(slot([T1_COMUM], { id: "s1", modelo_id: "m1" }), slot([T1_COMUM], { id: "s2", modelo_id: "m2" }), slot([T1_COMUM], { id: "s3", modelo_id: "m3" }), slot([T1_COMUM], { id: "s4", modelo_id: "m4" }));
    const trav = (mid: string): MotivoTravado | null => ({ m2: "lancado", m3: "enviado_cad", m4: "custo_fechado" } as Record<string, MotivoTravado>)[mid] ?? null;
    const out = cardsParaSalvar(a, new Set(["s1", "s2", "s3", "s4"]), trav, false, NADA);
    expect(out.map((x) => x.modelo_id)).toEqual(["m1"]);
  });

  it("não tocado fora; vaga SEM card fora (o plano grava a vaga, o card nasce pelo Criar card)", () => {
    const a = arv(slot([T1_COMUM], { id: "s1", modelo_id: "m1" }), slot([T1_COMUM], { id: "s2", modelo_id: "m2" }), slot([T1_COMUM], { id: "s3", modelo_id: null }));
    const out = cardsParaSalvar(a, new Set(["s2", "s3"]), LIVRE, false, NADA);
    expect(out.map((x) => x.slot_id)).toEqual(["s2"]);
    expect(cardsParaSalvar(a, NADA, LIVRE, false, NADA)).toEqual([]);
  });

  it("cor NÃO USADA (0 pç ou oculta pelo 'x') do Tecido 1 não entra no card: vai com pç 0 e SEM tamanhos (o banco a tira e renumera; o forro que só a atendia segue ligado)", () => {
    const t1 = mat("tecido", 1, [
      v("vt-azul", "azul", 40, { grades: { "34|PPP": 40 } }),
      v("vt-verde", "verde", 0, { ordem: 2, grades: {} }),
      v("vt-rosa", "rosa", 0, { ordem: 3, oculta: true, grades: { "34|PPP": 9 } }),
    ]);
    const [c] = cardsParaSalvar(arv(slot([t1])), new Set(["s1"]), LIVRE, false, NADA);
    expect(c.materiais[0].variantes).toEqual([
      { variante_tecido_id: "vt-azul", ordem: 1, multiplicador: 1, grade_total: 40, confirma_sobra: false },
      { variante_tecido_id: "vt-verde", ordem: 2, multiplicador: 1, grade_total: 0, confirma_sobra: false },
      { variante_tecido_id: "vt-rosa", ordem: 3, multiplicador: 1, grade_total: 0, confirma_sobra: false },
    ]);
  });

  it("cor planejada SEM variante real (variante_tecido_id null) não vai", () => {
    const t1 = mat("tecido", 1, [v("vt-azul", "azul", 40), v(null, "verde", 10, { ordem: 2 })]);
    const [c] = cardsParaSalvar(arv(slot([t1])), new Set(["s1"]), LIVRE, false, NADA);
    expect(c.materiais[0].variantes.map((x) => x.variante_tecido_id)).toEqual(["vt-azul"]);
  });

  it("forro: a cor OCULTA não vai (o banco a ressuscitaria); cor com 0 pç vai (a amarração é que a leva a 0)", () => {
    const t1 = mat("tecido", 1, [v("vt-azul", "azul", 40)]);
    const forro = mat("forro", 1, [v("fr-azul", "azul", 0), v("fr-x", "azul", 0, { ordem: 2, oculta: true })]);
    const [c] = cardsParaSalvar(arv(slot([t1, forro])), new Set(["s1"]), LIVRE, false, NADA);
    expect(c.materiais[1].variantes.map((x) => x.variante_tecido_id)).toEqual(["fr-azul"]);
  });

  it("entretela nunca vai (P2 = A: o Plan. Tecido só tem tecido e forro)", () => {
    const entretela = { ...mat("forro", 1, [v("en-1", "azul", 5)]), tipo: "entretela" } as unknown as PtMaterial;
    const [c] = cardsParaSalvar(arv(slot([mat("tecido", 1, [v("vt-azul", "azul", 40)]), entretela])), new Set(["s1"]), LIVRE, false, NADA);
    expect(c.materiais.map((m) => m.tipo)).toEqual(["tecido"]);
  });

  it("com o módulo ligado: forro/Tecido 2 levam `complementa_variante_ids` (só ids REAIS do T1; o T1 não leva a chave); sem o módulo NENHUMA cor leva (o servidor preserva)", () => {
    const t1 = mat("tecido", 1, [v("vt-azul", "azul", 40), v("vt-verde", "verde", 60, { ordem: 2 })]);
    const forro = mat("forro", 1, [v("fr-azul", "azul", 40), v("fr-rosa", "rosa", 0, { ordem: 2 })]);
    const [ligado] = cardsParaSalvar(arv(slot([t1, forro])), new Set(["s1"]), LIVRE, true, NADA);
    expect(ligado.materiais[0].variantes.some((x) => "complementa_variante_ids" in x)).toBe(false);
    expect(ligado.materiais[1].variantes.map((x) => x.complementa_variante_ids)).toEqual([["vt-azul"], []]);
    const [desligado] = cardsParaSalvar(arv(slot([t1, forro])), new Set(["s1"]), LIVRE, false, NADA);
    expect(desligado.materiais.flatMap((m) => m.variantes).some((x) => "complementa_variante_ids" in x)).toBe(false);
  });

  it("forro com cor OCULTA no meio: o casamento segue alinhado com as cores que vão", () => {
    const t1 = mat("tecido", 1, [v("vt-azul", "azul", 40), v("vt-verde", "verde", 60, { ordem: 2 })]);
    const forro = mat("forro", 1, [v("fr-azul", "azul", 40), v("fr-x", "azul", 0, { ordem: 2, oculta: true }), v("fr-verde", "verde", 60, { ordem: 3 })]);
    const [c] = cardsParaSalvar(arv(slot([t1, forro])), new Set(["s1"]), LIVRE, true, NADA);
    expect(c.materiais[1].variantes.map((x) => [x.variante_tecido_id, x.complementa_variante_ids])).toEqual([["fr-azul", ["vt-azul"]], ["fr-verde", ["vt-verde"]]]);
  });

  it("`confirmar` só para a vaga confirmada; `proporcoes` vazia/ausente vai null", () => {
    const a = arv(slot([T1_COMUM], { id: "s1", modelo_id: "m1" }), slot([T1_COMUM], { id: "s2", modelo_id: "m2", proporcoes: {} }), slot([T1_COMUM], { id: "s3", modelo_id: "m3", proporcoes: null }));
    const out = cardsParaSalvar(a, new Set(["s1", "s2", "s3"]), LIVRE, false, new Set(["s2"]));
    expect(out.map((x) => [x.slot_id, x.confirmar])).toEqual([["s1", false], ["s2", true], ["s3", false]]);
    expect(out.map((x) => x.proporcoes)).toEqual([PROP, null, null]);
  });
});

describe("materiaisDoSlot — o mesmo payload para o Criar card (P3 = B: cor sem peças não entra no card)", () => {
  it("é o `materiais` de cardsParaSalvar", () => {
    const s = slot([mat("tecido", 1, [v("vt-azul", "azul", 40), v("vt-verde", "verde", 0, { ordem: 2 })])]);
    const [c] = cardsParaSalvar(arv(s), new Set(["s1"]), LIVRE, true, NADA);
    expect(materiaisDoSlot(s, true)).toEqual(c.materiais);
  });
});

describe("slotsParaConfirmar — 'tiraria todas as cores' é perguntado ANTES do Salvar", () => {
  const COM_PC = mat("tecido", 1, [v("vt-azul", "azul", 40), v("vt-verde", "verde", 60, { ordem: 2 })]);
  const ZERADO = mat("tecido", 1, [v("vt-azul", "azul", 0), v("vt-verde", "verde", 0, { ordem: 2 })]);

  it("o card tinha cores com peças e o Salvar deixa o Tecido 1 sem nenhuma ⇒ pede confirmação (com o nome)", () => {
    const base = arv(slot([COM_PC]));
    const agora = arv(slot([ZERADO]));
    expect(slotsParaConfirmar(agora, base, new Set(["s1"]), LIVRE, NADA)).toEqual([{ slotId: "s1", nome: "VESTIDO X" }]);
  });
  it("já confirmado ⇒ não pergunta de novo", () => {
    const base = arv(slot([COM_PC]));
    expect(slotsParaConfirmar(arv(slot([ZERADO])), base, new Set(["s1"]), LIVRE, new Set(["s1"]))).toEqual([]);
  });
  it("sobrou ao menos uma cor com peças ⇒ não pergunta", () => {
    const base = arv(slot([COM_PC]));
    const um = mat("tecido", 1, [v("vt-azul", "azul", 40), v("vt-verde", "verde", 0, { ordem: 2 })]);
    expect(slotsParaConfirmar(arv(slot([um])), base, new Set(["s1"]), LIVRE, NADA)).toEqual([]);
  });
  it("o card já não tinha cor com peças (vaga nova, card vazio) ⇒ não pergunta", () => {
    const base = arv(slot([ZERADO]));
    expect(slotsParaConfirmar(arv(slot([ZERADO])), base, new Set(["s1"]), LIVRE, NADA)).toEqual([]);
    expect(slotsParaConfirmar(arv(slot([ZERADO])), null, new Set(["s1"]), LIVRE, NADA)).toEqual([]);
  });
  it("travado ou não tocado não vai ao banco ⇒ não pergunta", () => {
    const base = arv(slot([COM_PC]));
    const agora = arv(slot([ZERADO]));
    expect(slotsParaConfirmar(agora, base, new Set(["s1"]), () => "lancado", NADA)).toEqual([]);
    expect(slotsParaConfirmar(agora, base, NADA, LIVRE, NADA)).toEqual([]);
  });
});

describe("cardsSemCorComPecas — rede de segurança quando o BANCO recusa 'tiraria todas as cores' (a recusa não diz de que card é)", () => {
  const com = slot([mat("tecido", 1, [v("vt-azul", "azul", 40)])], { id: "s1", modelo_id: "m1" });
  const sem = slot([mat("tecido", 1, [v("vt-azul", "azul", 0)])], { id: "s2", modelo_id: "m2", nome: "SAIA Y" });
  const a = arv(com, sem);
  it("os suspeitos são os cards que foram sem nenhuma cor com peças no Tecido 1 e sem confirmação", () => {
    const cards = cardsParaSalvar(a, new Set(["s1", "s2"]), LIVRE, false, NADA);
    expect(cardsSemCorComPecas(cards, a)).toEqual([{ slotId: "s2", nome: "SAIA Y" }]);
  });
  it("já confirmado ⇒ não é suspeito", () => {
    const cards = cardsParaSalvar(a, new Set(["s2"]), LIVRE, false, new Set(["s2"]));
    expect(cardsSemCorComPecas(cards, a)).toEqual([]);
  });
});

describe("textoAvisos — o que o Salvar conta ao dono (R8)", () => {
  const grade = (a: number, b: number, c: number, d: number) => ({ "34|PPP": a, "36|PP": b, "38|P": c, "40|M": d, "42|G": 0, "44|GG": 0 });
  const g1: AvisoSalvar = {
    tipo: "grade_refeita", modelo_id: "m1", nome: "VESTIDO X", variante_numero: 1, cor: "AZUL",
    antes: { grades: grade(10, 20, 30, 31), total: 91 }, depois: { grades: grade(10, 20, 30, 30), total: 90 },
  };
  const g2: AvisoSalvar = {
    tipo: "grade_refeita", modelo_id: "m2", nome: "SAIA Y", variante_numero: 2, cor: "ROSA",
    antes: { grades: grade(1, 2, 3, 4), total: 10 }, depois: { grades: grade(1, 2, 3, 3), total: 9 },
  };
  const d1: AvisoSalvar = { tipo: "distribuicao_refeita", modelo_id: "m1", nome: "VESTIDO X", cor: "AZUL" };

  it("nada a avisar ⇒ null", () => {
    expect(textoAvisos([])).toBeNull();
  });
  it("§13 (delta da sobra): o aviso vale também para as linhas que o sistema repartiu antes — 'Grade refeita pela proporção', SEM 'feita à mão' (o D8 usa o mesmo texto)", () => {
    const t = textoAvisos([g1], GRADE)!;
    expect(t).toMatch(/^Grade refeita pela proporção: VESTIDO X · AZUL \(era /);
    expect(t).not.toMatch(/feita à mão/);
  });
  it("1 aviso de grade: card · cor (era …, agora …) — só os tamanhos com peças, na ordem da grade da loja", () => {
    expect(textoAvisos([g1], GRADE)).toBe("Grade refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30)");
  });
  it("sem a grade da loja ordena pelo número do tamanho (jsonb devolve as chaves fora de ordem)", () => {
    const fora = { ...g1, antes: { ...g1.antes, grades: { "40|M": 31, "34|PPP": 10, "38|P": 30, "36|PP": 20 } } } as AvisoSalvar;
    expect(textoAvisos([fora])).toBe("Grade refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30)");
  });
  it("2 avisos da mesma natureza: lista separada por ponto e vírgula", () => {
    expect(textoAvisos([g1, g2], GRADE)).toBe(
      "Grade refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30); SAIA Y · ROSA (era 1/2/3/4, agora 1/2/3/3)",
    );
  });
  it("aviso de distribuição por loja refeita", () => {
    expect(textoAvisos([d1])).toBe("Distribuição por loja refeita: VESTIDO X · AZUL");
  });
  it("2 avisos de naturezas diferentes: grade primeiro, depois a distribuição", () => {
    expect(textoAvisos([d1, g1], GRADE)).toBe(
      "Grade refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30). Distribuição por loja refeita: VESTIDO X · AZUL",
    );
  });
  it("cor sem nome não quebra o texto", () => {
    expect(textoAvisos([{ ...d1, cor: null }])).toBe("Distribuição por loja refeita: VESTIDO X");
  });
});

describe("textoPulados — card que o banco não gravou é aviso NEUTRO (não erro)", () => {
  const nome = (id: string) => ({ m1: "VESTIDO X", m2: "SAIA Y" } as Record<string, string>)[id] ?? "Modelo";
  it("nada pulado ⇒ null", () => {
    expect(textoPulados([], nome)).toBeNull();
  });
  it("lista o card e o motivo (rotuloTravado)", () => {
    expect(textoPulados([{ modelo_id: "m1", motivo: "custo_fechado" }, { modelo_id: "m2", motivo: "enviado_cad" }], nome))
      .toBe("Só leitura, não gravado no card: VESTIDO X (custo fechado), SAIA Y (na Explosão). O plano deles volta a ser o do card.");
  });
  it("motivo desconhecido não quebra", () => {
    expect(textoPulados([{ modelo_id: "m1", motivo: "outro" }], nome)).toBe("Só leitura, não gravado no card: VESTIDO X. O plano dele volta a ser o do card.");
  });
});

describe("textoErroGradeNaoFecha — o chamador resolve a cor pelo vN (a mensagem do banco não diz de que card)", () => {
  const t1 = mat("tecido", 1, [v("vt-azul", "azul", 40, { label: "Azul" }), v("vt-verde", "verde", 0, { ordem: 2, label: "Verde" }), v("vt-rosa", "rosa", 30, { ordem: 3, label: "Rosa" })]);
  const a = arv(slot([t1]));
  const cards = cardsParaSalvar(a, new Set(["s1"]), LIVRE, false, NADA);
  it("vN = a N-ésima cor COM peças do Tecido 1 que foi (a não usada não conta: o banco a tira antes de numerar)", () => {
    expect(textoErroGradeNaoFecha("grade_nao_fecha: v2 total 30 soma 29", cards, a)).toBe("A grade de Rosa não fecha: total 30, tamanhos somam 29");
  });
  it("a cor só PLANEJADA (sem variante real) antes não entra na conta: o banco nem a recebe", () => {
    const t1p = mat("tecido", 1, [v(null, "preta", 15, { label: "Preta" }), v("vt-azul", "azul", 40, { ordem: 2, label: "Azul" }), v("vt-rosa", "rosa", 30, { ordem: 3, label: "Rosa" })]);
    const ap = arv(slot([t1p]));
    const cs = cardsParaSalvar(ap, new Set(["s1"]), LIVRE, false, NADA);
    expect(textoErroGradeNaoFecha("grade_nao_fecha: v1 total 40 soma 39", cs, ap)).toBe("A grade de Azul não fecha: total 40, tamanhos somam 39");
    expect(textoErroGradeNaoFecha("grade_nao_fecha: v2 total 30 soma 29", cs, ap)).toBe("A grade de Rosa não fecha: total 30, tamanhos somam 29");
  });
  it("mais de um card no Salvar ⇒ não dá para saber de qual: null (cai no texto genérico do mensagemBackend)", () => {
    const dois = [...cards, { ...cards[0], slot_id: "s2", modelo_id: "m2" }];
    expect(textoErroGradeNaoFecha("grade_nao_fecha: v1 total 40 soma 39", dois, a)).toBeNull();
  });
  it("não é grade_nao_fecha ⇒ null", () => {
    expect(textoErroGradeNaoFecha("renumerar_bloqueado: cad_enviado_corte", cards, a)).toBeNull();
  });
});


// LOSS do tecido (T5): a perda % vai ao banco, a metragem ENVIADA (marcador de tela do card cortado) não.
describe("LOSS T5 — `_cards`: leva `loss_percent` (clampado) e NÃO leva `metragem_enviada`", () => {
  const CORTADO = mat("tecido", 1, [
    v("vt-azul", "azul", 40, { metragem_enviada: 127.8 }),
    v("vt-verde", "verde", 60, { ordem: 2, metragem_enviada: 0 }),
    v("vt-preto", "preto", 20, { ordem: 3, metragem_enviada: null }),
  ], { loss_percent: clampLoss(150) });

  it("o material do card vai com a perda já clampada (150 digitado → 100) e nenhuma variante leva `metragem_enviada` (VarianteSalvar é um objeto explícito)", () => {
    const [c] = cardsParaSalvar(arv(slot([CORTADO])), new Set(["s1"]), LIVRE, false, NADA);
    expect(c.materiais[0].loss_percent).toBe(100);
    expect(c.materiais[0].variantes).toHaveLength(3);
    for (const vr of c.materiais[0].variantes) expect(Object.keys(vr), vr.variante_tecido_id).not.toContain("metragem_enviada");
    expect(JSON.stringify(c)).not.toContain("metragem_enviada");
  });

  it("`materiaisDoSlot` (o mesmo payload do Criar card) idem; perda vazia/negativa digitada já chega 0 (clampLoss) — nunca NaN/negativo ao banco", () => {
    const [m] = materiaisDoSlot(slot([CORTADO]), false);
    expect(m.loss_percent).toBe(100);
    expect(JSON.stringify(m)).not.toContain("metragem_enviada");
    for (const digitado of ["", "-3", "abc", undefined, null]) {
      const [x] = materiaisDoSlot(slot([mat("tecido", 1, [v("vt-azul", "azul", 40)], { loss_percent: clampLoss(digitado) })]), false);
      expect(x.loss_percent, String(digitado)).toBe(0);
    }
  });

  it("vaga SEM card: a perda vai pelo `_arvore` (o plano a grava) — `semMarcasDeSobra`/`arvoreComConfirmacoes` não a mexem", () => {
    const sem = slot([mat("tecido", 1, [v("vt-azul", "azul", 40)], { loss_percent: 7.5 })], { modelo_id: null });
    const enviado = arvoreComConfirmacoes(semMarcasDeSobra(arv(sem)), new Set());
    expect(enviado.subcolecoes[0].linhas[0].slots[0].materiais[0].loss_percent).toBe(7.5);
  });
});
