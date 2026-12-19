import { describe, it, expect } from "vitest";
import {
  agruparAviamentosExplosao,
  chaveVarianteAviamento,
  separarPorGrupoDoCad,
  type ModeloAviamentoEmbedRow,
} from "@/lib/explosao-aviamentos";

let seq = 0;
const zíper = (variante: ModeloAviamentoEmbedRow["variantes_aviamento"] | null, consumo: number, vid: string | null, numero?: number, loss?: number | string | null): ModeloAviamentoEmbedRow => ({
  aviamento_id: "avi-ziper",
  variante_aviamento_id: vid,
  numero: numero ?? ++seq,
  consumo,
  ...(loss === undefined ? {} : { loss_percent: loss }),
  aviamentos: { codigo_nome: "Zíper 55cm" },
  variantes_aviamento: variante,
});

describe("agruparAviamentosExplosao — bloco de aviamentos da Explosão", () => {
  it("agrega por aviamento × variante e deriva qtd = Σ consumo × grade", () => {
    const rows: ModeloAviamentoEmbedRow[] = [
      zíper({ nome_variante: null, cor: { nome: "Off White" }, apelido: { nome: "Branco" } }, 0.05, "v-branco"),
      // mesma (aviamento, variante) numa 2ª linha do BOM → soma o consumo
      zíper({ nome_variante: null, cor: { nome: "Off White" }, apelido: { nome: "Branco" } }, 0.05, "v-branco"),
    ];
    const [g] = agruparAviamentosExplosao(rows, 192);
    expect(g.aviamento_nome).toBe("Zíper 55cm");
    expect(g.linhas).toHaveLength(1);
    expect(g.linhas[0].label).toBe("Off White - Branco");
    expect(g.linhas[0].consumo).toBeCloseTo(0.1, 6);
    // 0.1 × 192 = 19.2
    expect(g.linhas[0].quantidade).toBeCloseTo(19.2, 6);
    expect(g.totalQtd).toBeCloseTo(19.2, 6);
  });

  it("mantém o aviamento legado SEM variante como linha 'Sem variante'", () => {
    const rows: ModeloAviamentoEmbedRow[] = [
      { aviamento_id: "avi-patch", variante_aviamento_id: null, consumo: 1, aviamentos: { codigo_nome: "Patch" }, variantes_aviamento: null },
      { aviamento_id: "avi-patch", variante_aviamento_id: null, consumo: 0, aviamentos: { codigo_nome: "Patch" }, variantes_aviamento: null },
    ];
    const [g] = agruparAviamentosExplosao(rows, 120);
    expect(g.linhas).toHaveLength(1);
    expect(g.linhas[0].variante_aviamento_id).toBeNull();
    expect(g.linhas[0].label).toBe("Sem variante");
    expect(g.linhas[0].consumo).toBe(1);
    expect(g.linhas[0].quantidade).toBe(120);
  });

  it("separa variantes distintas do MESMO aviamento e ordena 'Sem variante' por último", () => {
    const rows: ModeloAviamentoEmbedRow[] = [
      zíper(null, 0.2, null),
      zíper({ nome_variante: null, cor: { nome: "Preto" }, apelido: null }, 0.1, "v-preto"),
      zíper({ nome_variante: null, cor: { nome: "Azul" }, apelido: null }, 0.1, "v-azul"),
    ];
    const [g] = agruparAviamentosExplosao(rows, 10);
    expect(g.linhas.map((l) => l.label)).toEqual(["Azul", "Preto", "Sem variante"]);
    expect(g.totalQtd).toBeCloseTo(4, 6); // (0.1+0.1+0.2) × 10
  });

  it("ordena os grupos pelo nome do aviamento e ignora linhas sem aviamento_id", () => {
    const rows: ModeloAviamentoEmbedRow[] = [
      { aviamento_id: "b", variante_aviamento_id: null, consumo: 1, aviamentos: { codigo_nome: "Zíper" }, variantes_aviamento: null },
      { aviamento_id: "a", variante_aviamento_id: null, consumo: 1, aviamentos: { codigo_nome: "Botão" }, variantes_aviamento: null },
      { aviamento_id: null, variante_aviamento_id: null, consumo: 9, aviamentos: null, variantes_aviamento: null },
    ];
    const grupos = agruparAviamentosExplosao(rows, 5);
    expect(grupos.map((x) => x.aviamento_nome)).toEqual(["Botão", "Zíper"]);
  });

  it("grade zero → qtd zero (bloco aparece, sem esconder aviamento)", () => {
    const rows: ModeloAviamentoEmbedRow[] = [zíper({ nome_variante: null, cor: { nome: "Preto" }, apelido: null }, 0.5, "v-preto")];
    const [g] = agruparAviamentosExplosao(rows, 0);
    expect(g.linhas[0].quantidade).toBe(0);
    expect(g.linhas[0].consumo).toBe(0.5);
  });

  describe("a separar/enviar (espelho editável do metragem_enviada do tecido) — vazio é vazio, 0 é 0 (T5)", () => {
    it("grupo SEM linha no CAD (chave ausente): a separar vazio (null), semLinhaCad, e a necessária fica à parte", () => {
      const rows: ModeloAviamentoEmbedRow[] = [zíper({ nome_variante: null, cor: { nome: "Branco" }, apelido: null }, 0.05, "v-branco", 1)];
      const [g] = agruparAviamentosExplosao(rows, 192);
      // sem mapa → nada foi conferido: o campo NÃO vem com a necessária (0.05 × 192 = 9.6)
      expect(g.linhas[0].quantidade).toBeCloseTo(9.6, 6);
      expect(g.linhas[0].aSeparar).toBeNull();
      expect(g.linhas[0].semLinhaCad).toBe(true);
      expect(g.totalSeparar).toBe(0);
    });

    it("chave PRESENTE com null (a linha do CAD existe e ninguém conferiu): vazio, mas COM linha no CAD", () => {
      const rows: ModeloAviamentoEmbedRow[] = [zíper({ nome_variante: null, cor: { nome: "Branco" }, apelido: null }, 0.05, "v-branco", 1)];
      const mapa = new Map<string, number | null>([[chaveVarianteAviamento("avi-ziper", "v-branco"), null]]);
      const [g] = agruparAviamentosExplosao(rows, 192, mapa);
      expect(g.linhas[0].aSeparar).toBeNull();
      expect(g.linhas[0].semLinhaCad).toBe(false);
      expect(g.linhas[0].quantidade).toBeCloseTo(9.6, 6);
    });

    it("usa a Σ quantidade_separar do grupo (aviamento_id, variante) quando a chave está presente", () => {
      const rows: ModeloAviamentoEmbedRow[] = [zíper({ nome_variante: null, cor: { nome: "Branco" }, apelido: null }, 0.05, "v-branco", 3)];
      const mapa = new Map<string, number | null>([[chaveVarianteAviamento("avi-ziper", "v-branco"), 4]]);
      const [g] = agruparAviamentosExplosao(rows, 192, mapa);
      // necessária inalterada; a separar = valor salvo p/ o grupo (4), não o default 9.6
      expect(g.linhas[0].quantidade).toBeCloseTo(9.6, 6);
      expect(g.linhas[0].aSeparar).toBe(4);
    });

    it("chave presente com valor 0 vence o default (não recai na necessária)", () => {
      const rows: ModeloAviamentoEmbedRow[] = [zíper({ nome_variante: null, cor: { nome: "Branco" }, apelido: null }, 0.05, "v-branco", 1)];
      const mapa = new Map<string, number | null>([[chaveVarianteAviamento("avi-ziper", "v-branco"), 0]]);
      const [g] = agruparAviamentosExplosao(rows, 192, mapa);
      expect(g.linhas[0].aSeparar).toBe(0);
    });

    it("agrega 'a separar' por (aviamento, variante) — duas entradas do BOM, um valor de grupo", () => {
      const rows: ModeloAviamentoEmbedRow[] = [
        zíper({ nome_variante: null, cor: { nome: "Branco" }, apelido: null }, 0.05, "v-branco", 1),
        zíper({ nome_variante: null, cor: { nome: "Branco" }, apelido: null }, 0.05, "v-branco", 2),
      ];
      // O mapa já traz a Σ do grupo (o CAD é somado por aviamento×variante no servidor).
      const mapa = new Map<string, number | null>([[chaveVarianteAviamento("avi-ziper", "v-branco"), 8]]);
      const [g] = agruparAviamentosExplosao(rows, 100, mapa);
      expect(g.linhas).toHaveLength(1);
      expect(g.linhas[0].aSeparar).toBe(8);
      expect(g.linhas[0].quantidade).toBeCloseTo(10, 6); // (0.05+0.05) × 100
    });

    it("legado sem variante: usa a chave '__sem__' do grupo", () => {
      const rows: ModeloAviamentoEmbedRow[] = [
        { aviamento_id: "avi-patch", variante_aviamento_id: null, consumo: 1, aviamentos: { codigo_nome: "Patch" }, variantes_aviamento: null },
      ];
      const mapa = new Map<string, number | null>([[chaveVarianteAviamento("avi-patch", null), 42]]);
      const [g] = agruparAviamentosExplosao(rows, 120, mapa);
      expect(g.linhas[0].variante_aviamento_id).toBeNull();
      expect(g.linhas[0].aSeparar).toBe(42);
    });
  });

  // LOSS (frente loss-geral, T2): a "Qtd necessária" = Σ consumo_i × (1 + perda_i/100) × grade. O "a separar/enviar" NÃO muda: nem o valor
  // salvo, nem o valor inicial (decisão do dono 18/dez: não vem preenchido com perda; a necessária fica à parte, p/ o botão "usar a necessária").
  describe("necessária com perda (loss_percent do BOM)", () => {
    const branco = { nome_variante: null, cor: { nome: "Branco" }, apelido: null };

    it("(a) 1 linha: consumo 1,58, perda 5, grade 104 → necessária 172,536; o consumo/peça continua o puro", () => {
      const [g] = agruparAviamentosExplosao([zíper(branco, 1.58, "v-branco", 1, 5)], 104);
      expect(g.linhas[0].quantidade).toBeCloseTo(172.536, 9);
      expect(g.linhas[0].consumo).toBeCloseTo(1.58, 9);
      expect(g.totalQtd).toBeCloseTo(172.536, 9);
    });

    it("(b) [RF-1] par repetido com perda diferente (2,5 @5 + 0,98 @0, grade 10) = 26,25 + 9,8 = 36,05, exato", () => {
      const rows = [zíper(branco, 2.5, "v-branco", 1, 5), zíper(branco, 0.98, "v-branco", 2, 0)];
      const [g] = agruparAviamentosExplosao(rows, 10);
      expect(g.linhas).toHaveLength(1);
      expect(g.linhas[0].quantidade).toBeCloseTo(36.05, 9);
      expect(g.linhas[0].consumo).toBeCloseTo(3.48, 9);
    });

    it("(c) perda ausente, null, vazia ou 0 = a conta de antes (consumo × grade), bit a bit", () => {
      for (const loss of [undefined, null, "", 0, "0.00"] as const) {
        const [g] = agruparAviamentosExplosao([zíper(branco, 0.05, "v-branco", 1, loss), zíper(branco, 0.05, "v-branco", 2, loss)], 192);
        expect(g.linhas[0].quantidade).toBe(g.linhas[0].consumo * 192);
        expect(g.linhas[0].quantidade).toBeCloseTo(19.2, 9);
      }
    });

    it("a perda pode chegar em texto (numeric do banco)", () => {
      const [g] = agruparAviamentosExplosao([zíper(branco, 1.58, "v-branco", 1, "5.00")], 104);
      expect(g.linhas[0].quantidade).toBeCloseTo(172.536, 9);
    });

    it("cada variante do mesmo aviamento usa a SUA perda", () => {
      const preto = { nome_variante: null, cor: { nome: "Preto" }, apelido: null };
      const [g] = agruparAviamentosExplosao([zíper(branco, 1, "v-branco", 1, 10), zíper(preto, 1, "v-preto", 2, 0)], 100);
      const porLabel = Object.fromEntries(g.linhas.map((l) => [l.label, l.quantidade]));
      expect(porLabel["Branco"]).toBeCloseTo(110, 9);
      expect(porLabel["Preto"]).toBeCloseTo(100, 9);
      expect(g.totalQtd).toBeCloseTo(210, 9);
    });

    it("(d) [RF-3] valor SALVO intocado: 164,32 (e 0) saem como estão, com a necessária de 172,536 ao lado", () => {
      const chave = chaveVarianteAviamento("avi-ziper", "v-branco");
      const [g] = agruparAviamentosExplosao([zíper(branco, 1.58, "v-branco", 1, 5)], 104, new Map([[chave, 164.32]]));
      expect(g.linhas[0].aSeparar).toBe(164.32);
      expect(g.linhas[0].quantidade).toBeCloseTo(172.536, 9);
      expect(g.totalSeparar).toBe(164.32);
      const [g0] = agruparAviamentosExplosao([zíper(branco, 1.58, "v-branco", 1, 5)], 104, new Map([[chave, 0]]));
      expect(g0.linhas[0].aSeparar).toBe(0);
      expect(g0.linhas[0].quantidade).toBeCloseTo(172.536, 9);
    });

    it("(e) [T5, inverte o caso (e) da T2] grupo sem linha no CAD NÃO vem preenchido: vazio, nem a base (164,32) nem a necessária (172,536)", () => {
      const [g] = agruparAviamentosExplosao([zíper(branco, 1.58, "v-branco", 1, 5)], 104);
      expect(g.linhas[0].aSeparar).toBeNull();
      expect(g.linhas[0].semLinhaCad).toBe(true);
      expect(g.linhas[0].quantidade).toBeCloseTo(172.536, 9); // a necessária fica à parte do campo (o botão "Usar planejada" lê daqui)
      expect(g.linhas[0].quantidadeBase).toBeCloseTo(164.32, 9);
      expect(g.totalSeparar).toBe(0);
    });

    it("(e2) sem perda em nenhuma linha o campo TAMBÉM nasce vazio (a regra vale com ou sem loss)", () => {
      const [g] = agruparAviamentosExplosao([zíper(branco, 0.05, "v-branco", 1, 0)], 192);
      expect(g.linhas[0].aSeparar).toBeNull();
      expect(g.linhas[0].quantidade).toBeCloseTo(9.6, 9);
    });

    it("(f) totalQtd soma as necessárias COM perda; totalSeparar soma o campo (vazio conta 0)", () => {
      const preto = { nome_variante: null, cor: { nome: "Preto" }, apelido: null };
      const mapa = new Map<string, number | null>([[chaveVarianteAviamento("avi-ziper", "v-preto"), 7]]);
      const [g] = agruparAviamentosExplosao([zíper(branco, 1, "v-branco", 1, 10), zíper(preto, 1, "v-preto", 2, 0)], 100, mapa);
      expect(g.totalQtd).toBeCloseTo(110 + 100, 9);
      expect(g.totalSeparar).toBe(7); // Branco: vazio (0 na soma); Preto: o salvo (7)
    });
  });
});

// T5: o mapa grupo → valor do CAD (fonte única da tela e do 3-vias) segue a regra do grupo (fixture compartilhada com o SQL).
describe("separarPorGrupoDoCad — valor do grupo no CAD", () => {
  const linhaCad = (q: number | string | null, v: string | null = "v-branco") => ({ aviamento_id: "avi-ziper", variante_aviamento_id: v, quantidade_separar: q });
  const k = chaveVarianteAviamento("avi-ziper", "v-branco");

  it("linha NULL no CAD = chave presente com null (a linha existe, ninguém conferiu)", () => {
    const m = separarPorGrupoDoCad([linhaCad(null)]);
    expect(m.has(k)).toBe(true);
    expect(m.get(k)).toBeNull();
  });
  it("0 é conferido; 164,32 sai idêntico [RF-3]; texto numérico do banco vira número", () => {
    expect(separarPorGrupoDoCad([linhaCad(0)]).get(k)).toBe(0);
    expect(separarPorGrupoDoCad([linhaCad(164.32)]).get(k)).toBe(164.32);
    expect(separarPorGrupoDoCad([linhaCad("12.5")]).get(k)).toBe(12.5);
  });
  it("par repetido: [10, 0] = 10; [null, 5] = 5; [0, null] = 0; [null, null] = vazio", () => {
    expect(separarPorGrupoDoCad([linhaCad(10), linhaCad(0)]).get(k)).toBe(10);
    expect(separarPorGrupoDoCad([linhaCad(null), linhaCad(5)]).get(k)).toBe(5);
    expect(separarPorGrupoDoCad([linhaCad(0), linhaCad(null)]).get(k)).toBe(0);
    expect(separarPorGrupoDoCad([linhaCad(null), linhaCad(null)]).get(k)).toBeNull();
  });
  it("sem variante usa a chave '__sem__'; pares diferentes não se misturam; sem linha nenhuma = mapa vazio", () => {
    const m = separarPorGrupoDoCad([linhaCad(3, null), linhaCad(4, "v-preto")]);
    expect(m.get(chaveVarianteAviamento("avi-ziper", null))).toBe(3);
    expect(m.get(chaveVarianteAviamento("avi-ziper", "v-preto"))).toBe(4);
    expect(m.has(k)).toBe(false);
    expect(separarPorGrupoDoCad([]).size).toBe(0);
  });
  it("ligado ao agrupamento: grupo sem linha no CAD fica semLinhaCad; com linha NULL, não", () => {
    const branco = { nome_variante: null, cor: { nome: "Branco" }, apelido: null };
    const preto = { nome_variante: null, cor: { nome: "Preto" }, apelido: null };
    const rows = [zíper(branco, 1, "v-branco", 1), zíper(preto, 1, "v-preto", 2)];
    const [g] = agruparAviamentosExplosao(rows, 10, separarPorGrupoDoCad([linhaCad(null, "v-branco")]));
    const porLabel = Object.fromEntries(g.linhas.map((l) => [l.label, l]));
    expect(porLabel["Branco"].semLinhaCad).toBe(false);
    expect(porLabel["Branco"].aSeparar).toBeNull();
    expect(porLabel["Preto"].semLinhaCad).toBe(true);
    expect(porLabel["Preto"].aSeparar).toBeNull();
  });
});
