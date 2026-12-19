// Lacrado — I1 (19/dez): a parte da ficha que o lacre trava volta ao servidor; o resto do rascunho fica. Função PURA de `ficha/lacre-desfazer.ts`.
import { describe, it, expect } from "vitest";
import { desfazerMudancasTravadasPeloLacre, soDifereNaFatiaTravada } from "@/components/planejamento/planejamento-detail/ficha/lacre-desfazer";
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
  it("só a grade do servidor mudou em relação à referência: a diferença é da parte que o lacre trava (não é conflito)", () => {
    const referencia = ref(estado());
    expect(soDifereNaFatiaTravada(referencia, estado({ grades: [g(1, { "34|PPP": 15, "36|PP": 20 }, 35)] }))).toBe(true);
  });
  it("só as cores/o tecido do Tecido 1 do servidor mudaram: também é a parte travada", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { variantes: ["v9", "v2", ...vazio(8)] } }))).toBe(true);
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { artigo_id: "A9" } }))).toBe(true);
  });
  it("igual à referência: nada diferente, nada a conflitar", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado())).toBe(true);
  });
  it("a outra pessoa mexeu no CONSUMO do Tecido 1: conflito de verdade (continua aceso)", () => {
    expect(soDifereNaFatiaTravada(ref(estado()), estado({ b: { consumo: 9 } }))).toBe(false);
  });
  it("a outra pessoa mexeu em aviamento ou no consumo de outro tecido: conflito de verdade", () => {
    const av = estado();
    av.aviamentos = [{ aviamento_id: "av1", consumo: 99, loss_percent: 0, custo_previsto: 0 }] as unknown as EstadoBom["aviamentos"];
    expect(soDifereNaFatiaTravada(ref(estado()), av)).toBe(false);
    const forro2 = estado();
    (forro2.blocks[1] as unknown as { consumo: number }).consumo = 8;
    expect(soDifereNaFatiaTravada(ref(estado()), forro2)).toBe(false);
  });
  it("sem referência (nunca carregou): não dá para dizer que só a parte travada difere", () => {
    expect(soDifereNaFatiaTravada(null, estado())).toBe(false);
  });
});
