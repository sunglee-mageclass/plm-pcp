// Lacrado — I1 (19/dez): a parte da ficha que o lacre trava volta ao servidor; o resto do rascunho fica. Função PURA de `ficha/lacre-desfazer.ts`.
import { describe, it, expect } from "vitest";
import { corAcrescentadaPerdeuGrade, desfazerMudancasTravadasPeloLacre, oQueVoltouPeloLacre, pessoaMexeuNasCoresDoTecido1, podeSoltarTocadoDepoisDoLacre, soDifereNaFatiaTravada } from "@/components/planejamento/planejamento-detail/ficha/lacre-desfazer";
import { assinaturaBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import type { EstadoBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";

const vazio = (n = 10) => Array.from({ length: n }, () => null);
const bloco = (o: Record<string, unknown> = {}) => ({
  tipo: "tecido", numero: 1, artigo_id: "A1", artigoIdsExtra: [] as string[], consumo: 1.2, loss_percent: 0, custo_previsto: 12,
  variantes: ["v1", "v2", ...vazio(8)], multiplicadores: Array(10).fill(1), oc_links: Array.from({ length: 10 }, () => []), complementas: vazio(), ...o,
});
const forro = () => bloco({ tipo: "forro", consumo: 0.5 });
const g = (n: number, grades: Record<string, number>, total: number) => ({ variante_numero: n, grades, grade_total: total });
const estado = (o: Partial<EstadoBom> & { b?: Record<string, unknown> } = {}): EstadoBom => ({
  blocks: [bloco(o.b), forro()] as unknown as EstadoBom["blocks"],
  aviamentos: [{ aviamento_id: "av1", consumo: 2, loss_percent: 0, custo_previsto: 0 }] as unknown as EstadoBom["aviamentos"],
  etiquetas: [],
  grades: [g(1, { "34|PPP": 10, "36|PP": 20 }, 30)],
  ...o,
}) as EstadoBom;
const mapa = { v1: "A1", v2: "A1" };

describe("desfazerMudancasTravadasPeloLacre", () => {
  it("nada diferente: devolve o mesmo estado, nada desfeito", () => {
    const e = estado();
    const r = desfazerMudancasTravadasPeloLacre({ local: e, servidor: estado(), varianteArtigoMap: mapa });
    expect(r).toMatchObject({ grade: false, cores: false, artigoMudou: false, consumoIgualAoServidor: true });
    expect(r.proximo.grades).toBe(e.grades);
    expect(r.proximo.blocks).toBe(e.blocks);
  });

  it("célula digitada + consumo + aviamento: só a GRADE volta ao servidor; consumo e aviamento ficam", () => {
    const local = estado({ grades: [g(1, { "34|PPP": 99, "36|PP": 20 }, 119)], b: { consumo: 3.5 } });
    local.aviamentos = [{ aviamento_id: "av1", consumo: 7, loss_percent: 0, custo_previsto: 0 }] as unknown as EstadoBom["aviamentos"];
    const r = desfazerMudancasTravadasPeloLacre({ local, servidor: estado(), varianteArtigoMap: mapa });
    expect(r).toMatchObject({ grade: true, cores: false, consumoIgualAoServidor: false });
    expect(r.proximo.grades).toEqual([g(1, { "34|PPP": 10, "36|PP": 20 }, 30)]);
    expect(r.proximo.blocks[0].consumo).toBe(3.5);
    expect(r.proximo.aviamentos).toBe(local.aviamentos);
  });

  it("a grade devolvida é uma CÓPIA (o estado do servidor não é compartilhado com o da tela)", () => {
    const servidor = estado();
    const r = desfazerMudancasTravadasPeloLacre({ local: estado({ grades: [g(1, { "34|PPP": 1 }, 1)] }), servidor, varianteArtigoMap: mapa });
    r.proximo.grades[0].grades["34|PPP"] = 555;
    expect(servidor.grades[0].grades["34|PPP"]).toBe(10);
  });

  it("cor com grade trocada: as cores voltam; o consumo digitado fica; avisa que o tecido principal NÃO mudou", () => {
    const local = estado({ b: { variantes: ["v9", "v2", ...vazio(8)], consumo: 4 } });
    const r = desfazerMudancasTravadasPeloLacre({ local, servidor: estado(), varianteArtigoMap: mapa });
    expect(r).toMatchObject({ grade: false, cores: true, artigoMudou: false, consumoIgualAoServidor: false });
    expect(r.proximo.blocks[0]).toMatchObject({ variantes: ["v1", "v2", ...vazio(8)], consumo: 4 });
    expect(r.proximo.blocks[1]).toBe(local.blocks[1]); // o forro não é tocado
  });

  it("trocou o tecido principal do Tecido 1: volta o tecido E as cores; `artigoMudou` avisa o CAD", () => {
    const local = estado({ b: { artigo_id: "A9", variantes: vazio() } });
    const r = desfazerMudancasTravadasPeloLacre({ local, servidor: estado(), varianteArtigoMap: mapa });
    expect(r).toMatchObject({ cores: true, artigoMudou: true });
    expect(r.proximo.blocks[0]).toMatchObject({ artigo_id: "A1", variantes: ["v1", "v2", ...vazio(8)] });
  });

  it("cor posta num espaço vazio (o lacre deixa) fica; a marca de consumo segue igual ao servidor", () => {
    const local = estado({ b: { variantes: ["v1", "v2", "v3", ...vazio(7)] } });
    const r = desfazerMudancasTravadasPeloLacre({ local, servidor: estado(), varianteArtigoMap: mapa });
    expect(r).toMatchObject({ grade: false, cores: false, consumoIgualAoServidor: true });
    expect(r.proximo.blocks).toBe(local.blocks);
  });

  it("grade e cores juntas voltam juntas", () => {
    const local = estado({ grades: [g(1, { "34|PPP": 1 }, 1)], b: { variantes: [null, "v2", ...vazio(8)] } });
    const r = desfazerMudancasTravadasPeloLacre({ local, servidor: estado(), varianteArtigoMap: mapa });
    expect(r).toMatchObject({ grade: true, cores: true });
    expect(r.proximo.grades).toEqual(estado().grades);
    expect((r.proximo.blocks[0] as { variantes: unknown[] }).variantes.slice(0, 2)).toEqual(["v1", "v2"]);
  });
});

describe("soDifereNaFatiaTravada — o aviso de 'Tecidos & BOM' que a mudança da outra pessoa acendeu ainda vale?", () => {
  const ref = (e: EstadoBom) => assinaturaBom(e);
  // 3º argumento = `r.cores` da devolução: a tela ADOTOU as cores/OC do Tecido 1 do servidor? Só então a diferença nelas deixa de ser conflito.
  it("só a grade do servidor mudou em relação à referência: a diferença é da parte que o lacre trava (não é conflito), com ou sem cores adotadas", () => {
    const referencia = ref(estado());
    const servidor = estado({ grades: [g(1, { "34|PPP": 15, "36|PP": 20 }, 35)] });
    expect(soDifereNaFatiaTravada(referencia, servidor, false)).toBe(true);
    expect(soDifereNaFatiaTravada(referencia, servidor, true)).toBe(true);
  });
  it("só as cores/o tecido do Tecido 1 do servidor mudaram E a tela adotou as cores: é a parte travada", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { variantes: ["v9", "v2", ...vazio(8)] } }), true)).toBe(true);
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { artigo_id: "A9" } }), true)).toBe(true);
  });
  it("as cores/o tecido do Tecido 1 do servidor mudaram mas a tela NÃO as adotou: conflito de verdade (I-1)", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { variantes: ["v9", "v2", ...vazio(8)] } }), false)).toBe(false);
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { artigo_id: "A9" } }), false)).toBe(false);
  });
  it("igual à referência: nada diferente, nada a conflitar", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado(), false)).toBe(true);
    expect(soDifereNaFatiaTravada(ref(estado()), estado(), true)).toBe(true);
  });
  it("a outra pessoa mexeu no CONSUMO do Tecido 1: conflito de verdade (continua aceso), com ou sem cores adotadas", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { consumo: 9 } }), true)).toBe(false);
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { consumo: 9 } }), false)).toBe(false);
  });
  it("a outra pessoa mexeu em aviamento ou no consumo de outro tecido: conflito de verdade", () => {
    const av = estado();
    av.aviamentos = [{ aviamento_id: "av1", consumo: 99, loss_percent: 0, custo_previsto: 0 }] as unknown as EstadoBom["aviamentos"];
    expect(soDifereNaFatiaTravada(ref(estado()), av, true)).toBe(false);
    const forro2 = estado();
    (forro2.blocks[1] as unknown as { consumo: number }).consumo = 8;
    expect(soDifereNaFatiaTravada(ref(estado()), forro2, true)).toBe(false);
  });
  it("sem referência (nunca carregou): não dá para dizer que só a parte travada difere", () => {
    expect(soDifereNaFatiaTravada(null, estado(), true)).toBe(false);
    expect(soDifereNaFatiaTravada(null, estado(), false)).toBe(false);
  });
});

// M-b das cores (advisor): o aviso só diz "desfeitas" nas cores/OC quando a PESSOA mexeu nelas. O sinal = o Tecido 1 da tela (tecido, cores/substitutos, OC) difere do que a tela adotou do servidor (a referência).
describe("pessoaMexeuNasCoresDoTecido1 — a pessoa trocou o tecido/as cores/a OC do Tecido 1 desde que a tela adotou o servidor?", () => {
  const ref = (e: EstadoBom) => assinaturaBom(e);
  it("trocou uma cor do Tecido 1: sim", () => {
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), estado({ b: { variantes: ["v9", "v2", ...vazio(8)] } }))).toBe(true);
  });
  it("trocou o tecido principal do Tecido 1: sim", () => {
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), estado({ b: { artigo_id: "A9" } }))).toBe(true);
  });
  it("alocou uma OC no Tecido 1: sim", () => {
    const oc = Array.from({ length: 10 }, (_, i) => (i === 0 ? [{ oc_tecido_item_id: "i1", quantidade_m: 5, prioridade: 1 }] : []));
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), estado({ b: { oc_links: oc } }))).toBe(true);
  });
  it("só o consumo, o % loss, um aviamento ou outro tecido mudaram: NÃO", () => {
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), estado({ b: { consumo: 3.5, loss_percent: 4 } }))).toBe(false);
    const av = estado();
    av.aviamentos = [{ aviamento_id: "av1", consumo: 99, loss_percent: 0, custo_previsto: 0 }] as unknown as EstadoBom["aviamentos"];
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), av)).toBe(false);
    const forro2 = estado();
    (forro2.blocks[1] as unknown as { variantes: unknown[] }).variantes = ["v9", ...vazio(9)];
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), forro2)).toBe(false);
  });
  it("só a grade mudou: NÃO (a grade tem o sinal dela, a marca 'grade mexida')", () => {
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), estado({ grades: [g(1, { "34|PPP": 99, "36|PP": 20 }, 119)] }))).toBe(false);
  });
  it("igual à referência: NÃO", () => {
    expect(pessoaMexeuNasCoresDoTecido1(ref(estado()), estado())).toBe(false);
  });
  it("sem referência (nunca carregou) ou referência ilegível: na dúvida, SIM (o aviso fala em 'desfeitas', o lado seguro)", () => {
    expect(pessoaMexeuNasCoresDoTecido1(null, estado())).toBe(true);
    expect(pessoaMexeuNasCoresDoTecido1("não é json", estado())).toBe(true);
  });
});

// Revisão da correção das telas (19/dez), I-1: com SÓ a grade devolvida (`cores=false`), a tela ficou com as cores/OC dela; o conflito "Tecidos & BOM" que a mudança da outra
// pessoa nelas acendeu tem de continuar — senão a referência anda, o `_rev_base` fica novo e o próximo Salvar apaga a troca/alocação dela sem aviso.
describe("I-1 — devolveu só a grade: o conflito das cores/OC do Tecido 1 que a tela NÃO adotou segue aceso", () => {
  const mapaI1 = { v1: "A1", v2: "A1", v7: "A1" };
  const gradeBia = [g(1, { "34|PPP": 50, "36|PP": 20 }, 70)];
  const gradeAna = [g(1, { "34|PPP": 99, "36|PP": 20 }, 119)];

  it("A — a Bia TROCOU uma cor SEM grade (v2 → v7) e mudou a grade; a Ana digitou outra grade: devolve só a grade e o conflito fica", () => {
    const referencia = assinaturaBom(estado());
    const servidor = estado({ b: { variantes: ["v1", "v7", ...vazio(8)] }, grades: gradeBia });
    const r = desfazerMudancasTravadasPeloLacre({ local: estado({ grades: gradeAna }), servidor, varianteArtigoMap: mapaI1 });
    expect(r).toMatchObject({ grade: true, cores: false });
    expect((r.proximo.blocks[0] as { variantes: unknown[] }).variantes[1]).toBe("v2"); // a tela segue com a cor dela
    expect(soDifereNaFatiaTravada(referencia, servidor, r.cores)).toBe(false);
  });

  it("B — a Bia ALOCOU uma OC a uma cor e mudou a grade; a Ana digitou outra grade: devolve só a grade e o conflito fica", () => {
    const referencia = assinaturaBom(estado());
    const oc = Array.from({ length: 10 }, () => [] as unknown[]);
    oc[0] = [{ oc_tecido_item_id: "oc1", quantidade_m: 10, prioridade: 1 }];
    const servidor = estado({ b: { oc_links: oc }, grades: gradeBia });
    const r = desfazerMudancasTravadasPeloLacre({ local: estado({ grades: gradeAna }), servidor, varianteArtigoMap: mapaI1 });
    expect(r).toMatchObject({ grade: true, cores: false });
    expect((r.proximo.blocks[0] as { oc_links: unknown[][] }).oc_links[0]).toEqual([]); // a tela segue sem a OC da Bia
    expect(soDifereNaFatiaTravada(referencia, servidor, r.cores)).toBe(false);
  });

  it("controle — a tela ADOTOU as cores (cor com grade trocada): a diferença nelas é da fatia travada e o aviso pode sair", () => {
    const referencia = assinaturaBom(estado());
    const servidorBia = estado({ b: { variantes: ["v8", "v2", ...vazio(8)] }, grades: gradeBia }); // a Bia trocou a cor 1 (com grade), mudou a grade e fechou
    const local = estado({ b: { variantes: ["v7", "v2", ...vazio(8)] }, grades: gradeAna }); // a Ana também trocou a cor 1 antes do lacre chegar
    const r = desfazerMudancasTravadasPeloLacre({ local, servidor: servidorBia, varianteArtigoMap: { ...mapaI1, v8: "A1" } });
    expect(r).toMatchObject({ grade: true, cores: true });
    expect(soDifereNaFatiaTravada(referencia, servidorBia, r.cores)).toBe(true);
  });
});

// M-b da revisão das telas: o aviso do Sheet junta 3 fontes (proporção do rascunho, ficha, grade do comprado) e só diz "desfiz o que você digitou" se algo digitado voltou.
describe("oQueVoltouPeloLacre — o que o aviso do Sheet conta", () => {
  // N-1: `digitado` é POR PARTE (grade e cores) — o aviso só diz "desfeitas" da parte que a pessoa mexeu.
  const nada = { grade: false, cores: false, dialogoCancelado: false, digitadoGrade: false, digitadoCores: false };
  it("nada voltou e nada foi cancelado: sem aviso (null)", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: false, ficha: nada, compradoDesfeito: false })).toBeNull();
  });
  it("proporção digitada voltou: grade, digitada", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: true, ficha: nada, compradoDesfeito: false })).toEqual({ grade: true, cores: false, digitadoGrade: true, digitadoCores: false });
  });
  it("grade do comprado digitada voltou: grade, digitada", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: false, ficha: nada, compradoDesfeito: true })).toEqual({ grade: true, cores: false, digitadoGrade: true, digitadoCores: false });
  });
  it("a ficha só ATUALIZOU a grade (a pessoa não a tocou): grade, NÃO digitada", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: false, ficha: { ...nada, grade: true }, compradoDesfeito: false })).toEqual({ grade: true, cores: false, digitadoGrade: false, digitadoCores: false });
  });
  it("a ficha só atualizou a grade, mas a proporção digitada também voltou: a grade digitada vence", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: true, ficha: { ...nada, grade: true }, compradoDesfeito: false })).toEqual({ grade: true, cores: false, digitadoGrade: true, digitadoCores: false });
  });
  it("as cores do Tecido 1 voltaram (a pessoa mexeu nelas): cores entram no aviso como digitadas", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: false, ficha: { ...nada, cores: true, digitadoCores: true }, compradoDesfeito: false })).toEqual({ grade: false, cores: true, digitadoGrade: false, digitadoCores: true });
  });
  it("N-1: a grade era da pessoa e as cores só foram atualizadas (a outra pessoa as trocou): cada parte com o seu 'digitado'", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: false, ficha: { ...nada, grade: true, cores: true, digitadoGrade: true, digitadoCores: false }, compradoDesfeito: false }))
      .toEqual({ grade: true, cores: true, digitadoGrade: true, digitadoCores: false });
  });
  it("N-1: a proporção digitada voltou e as cores só foram atualizadas: a grade é 'digitada', as cores não", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: true, ficha: { ...nada, cores: true, digitadoCores: false }, compradoDesfeito: false }))
      .toEqual({ grade: true, cores: true, digitadoGrade: true, digitadoCores: false });
  });
  it("só o pedido de confirmação foi cancelado: nem grade nem cores", () => {
    expect(oQueVoltouPeloLacre({ proporcaoDesfeita: false, ficha: { ...nada, dialogoCancelado: true }, compradoDesfeito: false })).toEqual({ grade: false, cores: false, digitadoGrade: false, digitadoCores: false });
  });
});

// N-2: a cor que a pessoa ACRESCENTOU herda a grade da primeira (derivada, sem a marca "grade mexida"); com o lacre ela volta a ficar zerada — isso é mudança DELA na grade e o aviso tem de dizer.
describe("corAcrescentadaPerdeuGrade — a cor nova herdou grade e o servidor não a tem", () => {
  const servidor = [g(1, { "34|PPP": 10 }, 10)];
  const comHerdada = [g(1, { "34|PPP": 10 }, 10), g(3, { "34|PPP": 10 }, 10)];
  it("a cor 3 foi acrescentada, herdou a grade e o servidor não tem linha para ela: sim", () => {
    expect(corAcrescentadaPerdeuGrade({ local: comHerdada, servidor, acrescentadas: new Set([3]) })).toBe(true);
  });
  it("o servidor tem a linha da cor 3 com quantidade (a outra pessoa a preencheu): não — nada dela se perdeu", () => {
    expect(corAcrescentadaPerdeuGrade({ local: comHerdada, servidor: [...servidor, g(3, { "34|PPP": 7 }, 7)], acrescentadas: new Set([3]) })).toBe(false);
  });
  it("a linha da cor 3 existe na tela mas sem nenhuma peça: não há o que perder", () => {
    expect(corAcrescentadaPerdeuGrade({ local: [...servidor, g(3, { "34|PPP": 0 }, 0)], servidor, acrescentadas: new Set([3]) })).toBe(false);
  });
  it("a linha com peça é de uma cor que NÃO foi acrescentada nesta tela: não é a herança (a marca 'grade mexida' cobre a digitação)", () => {
    expect(corAcrescentadaPerdeuGrade({ local: comHerdada, servidor, acrescentadas: new Set([2]) })).toBe(false);
    expect(corAcrescentadaPerdeuGrade({ local: comHerdada, servidor, acrescentadas: new Set() })).toBe(false);
  });
});

// M-c: depois do desfazer limpo, o "tocado" só sai se NADA mais da ficha está sujo (o CAD usa o mesmo "tocado"; o pré-preenchimento pendente também mora nele).
describe("podeSoltarTocadoDepoisDoLacre", () => {
  const ok = { bomIgualAoServidor: true, cadSnapshot: "cad", cadBaseline: "cad", prefillPendente: false };
  it("BOM igual ao servidor, CAD igual ao que foi carregado e nada pendente: pode soltar", () => {
    expect(podeSoltarTocadoDepoisDoLacre(ok)).toBe(true);
  });
  it("o BOM ainda difere do servidor (consumo digitado etc.): não solta", () => {
    expect(podeSoltarTocadoDepoisDoLacre({ ...ok, bomIgualAoServidor: false })).toBe(false);
  });
  it("o CAD tem folha/metragem digitada (snapshot ≠ baseline): não solta — a próxima recarga sobrescreveria o CAD", () => {
    expect(podeSoltarTocadoDepoisDoLacre({ ...ok, cadSnapshot: "cad-editado" })).toBe(false);
  });
  it("CAD ainda sem baseline (não hidratou): não dá para afirmar que está limpo, não solta", () => {
    expect(podeSoltarTocadoDepoisDoLacre({ ...ok, cadBaseline: null })).toBe(false);
  });
  it("pré-preenchimento do BOM pendente de gravar: não solta", () => {
    expect(podeSoltarTocadoDepoisDoLacre({ ...ok, prefillPendente: true })).toBe(false);
  });
});
