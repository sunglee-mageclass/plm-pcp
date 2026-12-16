// OC Tecido › campo "Entrada" — lógica PURA das sugestões (T3 do plano 2026-12-16-oc-tecido-campo-entrada).
// Sem React/Supabase: sugestões enquanto se digita, aplicar a escolha, "apagar a palavra tira o dado", chips, payload das 6 chaves,
// rascunho a partir da OC e o resumo do banner de conflito. A comparação sem acento/caixa é a do `normNomeImport` (espelho do SQL
// `_import_nome_norm`, o mesmo que o servidor usa para casar coleção/subcoleção por nome).
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { igual } from "@/lib/colab/merge";
import { MESES_PT, nomeMesPt } from "@/lib/meses-pt";
import {
  ENTRADA_VAZIA,
  aplicarSugestao,
  chipsEntrada,
  entradaDeOc,
  payloadEntrada,
  podarDado,
  resumoEntrada,
  sugestoes,
  tirarDado,
  trechoAtual,
  type EntradaDado,
  type OpcoesEntrada,
} from "@/lib/entrada-sugestoes";

// ---------- fixtures ----------
const OPC: OpcoesEntrada = {
  colecoes: [
    { id: "c-resort", nome: "Resort 27", subcolecoes: ["R1", "R2", "R3"] },
    { id: "c-inverno", nome: "Inverno 27", subcolecoes: ["I1", "I2"] },
    { id: null, nome: "Verão Livre", subcolecoes: ["V1"] },
  ],
  meses: MESES_PT.map((rotulo, i) => ({ ordem: i + 1, rotulo })),
  anos: ["2026", "2027", "2028"],
};
/** Loja que nomeia os meses "01".."12" (a French usa isso). */
const OPC_NUM: OpcoesEntrada = {
  ...OPC,
  meses: Array.from({ length: 12 }, (_, i) => ({ ordem: i + 1, rotulo: String(i + 1).padStart(2, "0") })),
};
const dado = (p: Partial<EntradaDado> = {}): EntradaDado => ({ ...ENTRADA_VAZIA, ...p });
const fim = (s: string) => s.length;

describe("meses-pt", () => {
  it("MESES_PT tem os 12 nomes em português e nomeMesPt(ordem) responde pela ordem (1..12), senão null", () => {
    expect(MESES_PT).toHaveLength(12);
    expect(MESES_PT[0]).toBe("Janeiro");
    expect(MESES_PT[2]).toBe("Março");
    expect(MESES_PT[11]).toBe("Dezembro");
    expect(nomeMesPt(1)).toBe("Janeiro");
    expect(nomeMesPt(11)).toBe("Novembro");
    expect(nomeMesPt(12)).toBe("Dezembro");
    for (const ruim of [0, 13, -1, 1.5, NaN, null, undefined]) expect(nomeMesPt(ruim as number)).toBeNull();
  });

  it("MESES_PT = v_meses_pt da migration mais nova que define _exportar_tecidos_core", () => {
    const dir = resolve(__dirname, "../../supabase/migrations");
    const re = /CREATE OR REPLACE FUNCTION public\._exportar_tecidos_core\b/;
    // o `_core` do tecido nasceu em 20261212100000: nada anterior o define (poupa ler as ~900 migrations). Mesmo critério do anti-drift do catálogo.
    const candidatas = readdirSync(dir)
      .filter((f) => f.endsWith(".sql") && f >= "20261212100000")
      .sort()
      .map((f) => ({ arquivo: f, sql: readFileSync(resolve(dir, f), "utf8") }))
      .filter(({ sql }) => re.test(sql));
    expect(candidatas.length, "nenhuma migration define _exportar_tecidos_core").toBeGreaterThan(0);
    const { arquivo, sql } = candidatas[candidatas.length - 1];
    const i = sql.search(re);
    const resto = sql.slice(i + 1);
    const prox = resto.search(/CREATE OR REPLACE FUNCTION/);
    const corpo = sql.slice(i, prox < 0 ? sql.length : i + 1 + prox);
    const m = corpo.match(/v_meses_pt\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/);
    if (!m) throw new Error(`v_meses_pt nao encontrado no corpo de _exportar_tecidos_core em ${arquivo}`);
    const meses = Array.from(m[1].matchAll(/'([^']+)'/g)).map((x) => x[1]);
    expect(meses, `v_meses_pt em ${arquivo}`).toEqual([...MESES_PT]);
  });
});

describe("trechoAtual", () => {
  const CANDS = ["Resort 27", "Novembro"];
  it("o MAIOR final (até 3 palavras) que é começo do candidato ou de qualquer palavra dele", () => {
    expect(trechoAtual("Resort 2", 8, CANDS)).toEqual({ inicio: 0, fim: 8, termo: "Resort 2" });
    // "27" acha "Resort 27" pela 2ª palavra do candidato
    expect(trechoAtual("coleção 27", 10, CANDS)).toEqual({ inicio: 8, fim: 10, termo: "27" });
    // palavras antes do trecho não entram
    expect(trechoAtual("a b c d Resort 2", 16, CANDS)).toEqual({ inicio: 8, fim: 16, termo: "Resort 2" });
    // o cursor no meio do texto olha só até ele
    expect(trechoAtual("mês de Nov e depois", 10, CANDS)).toEqual({ inicio: 7, fim: 10, termo: "Nov" });
  });
  it("até 3 palavras: trecho de 4 palavras não é considerado inteiro, mas o final de 3 sim", () => {
    const c = ["um dois tres quatro"];
    expect(trechoAtual("um dois tres quatro", 19, c)).toEqual({ inicio: 3, fim: 19, termo: "dois tres quatro" });
  });
  it("vazio, cursor depois de espaço/pontuação, ou nenhum casamento = null", () => {
    expect(trechoAtual("", 0, CANDS)).toBeNull();
    expect(trechoAtual("Resort ", 7, CANDS)).toBeNull(); // acabou de digitar o espaço: a palavra terminou
    expect(trechoAtual("Novembro,", 9, CANDS)).toBeNull();
    expect(trechoAtual("zzz", 3, CANDS)).toBeNull();
    expect(trechoAtual("Resort 27", 0, CANDS)).toBeNull(); // cursor no começo: nada antes dele
  });
  it("sem acento e sem caixa, nos dois lados", () => {
    expect(trechoAtual("MARCO", 5, ["Março"])).toEqual({ inicio: 0, fim: 5, termo: "MARCO" });
    expect(trechoAtual("verao", 5, ["Verão Livre"])?.termo).toBe("verao");
    expect(trechoAtual("março", 5, ["MARCO"])?.termo).toBe("março");
  });
  it("cursor fora do texto é limitado ao tamanho do texto", () => {
    expect(trechoAtual("Nov", 99, CANDS)).toEqual({ inicio: 0, fim: 3, termo: "Nov" });
    expect(trechoAtual("Nov", -5, CANDS)).toBeNull();
  });
});

describe("sugestoes", () => {
  it("'…mês de N' sugere Novembro", () => {
    const t = "Esta entrada equivale ao mês de N";
    expect(sugestoes(t, fim(t), OPC, ENTRADA_VAZIA)).toEqual([
      { grupo: "mes", rotulo: "Novembro", escrever: "Novembro", valor: { ordem: 11 } },
    ]);
  });

  it("'…coleção R' sugere Resort 27; '…Resort 2' também; '27' também", () => {
    const resort = { grupo: "colecao", rotulo: "Resort 27", escrever: "Resort 27", valor: { id: "c-resort", nome: "Resort 27" } };
    const t1 = "Esta entrada é da coleção R";
    expect(sugestoes(t1, fim(t1), OPC, ENTRADA_VAZIA)).toEqual([resort]);
    const t2 = "coleção Resort 2";
    expect(sugestoes(t2, fim(t2), OPC, ENTRADA_VAZIA)).toEqual([resort]);
    const t3 = "coleção 27";
    const r3 = sugestoes(t3, fim(t3), OPC, ENTRADA_VAZIA);
    expect(r3).toContainEqual(resort);
    expect(r3.map((s) => s.rotulo)).toEqual(["Resort 27", "Inverno 27"]); // as duas "…27"; ano "2027" não casa com "27" (não começa assim)
    // coleção de texto livre (id null) também é sugerida
    const t4 = "coleção Verao";
    expect(sugestoes(t4, fim(t4), OPC, ENTRADA_VAZIA)).toEqual([
      { grupo: "colecao", rotulo: "Verão Livre", escrever: "Verão Livre", valor: { id: null, nome: "Verão Livre" } },
    ]);
  });

  it("subcoleção só depois da coleção e só as dela (Resort 27 → R1,R2,R3)", () => {
    const t = "subcoleção R";
    // sem coleção escolhida: nenhuma subcoleção na lista
    expect(sugestoes(t, fim(t), OPC, ENTRADA_VAZIA).filter((s) => s.grupo === "subcolecao")).toEqual([]);
    // com a coleção escolhida (casada pelo id): só as dela, na ordem; a coleção também continua sugerida (a última escolha vale)
    const dr = dado({ texto: "coleção Resort 27 subcoleção R", colecao_id: "c-resort", colecao: "Resort 27" });
    const r = sugestoes(dr.texto, fim(dr.texto), OPC, dr);
    expect(r.filter((s) => s.grupo === "subcolecao").map((s) => s.escrever)).toEqual(["R1", "R2", "R3"]);
    expect(r.map((s) => s.grupo)).toEqual(["colecao", "subcolecao", "subcolecao", "subcolecao"]);
    // outra coleção, outras subcoleções — nunca as do Resort
    const di = dado({ texto: "Inverno 27 I", colecao_id: "c-inverno", colecao: "Inverno 27" });
    expect(sugestoes(di.texto, fim(di.texto), OPC, di).filter((s) => s.grupo === "subcolecao").map((s) => s.escrever)).toEqual(["I1", "I2"]);
    // coleção de texto livre: casada pelo NOME normalizado (sem id)
    const dv = dado({ texto: "Verao Livre V", colecao: "verao livre" });
    expect(sugestoes(dv.texto, fim(dv.texto), OPC, dv).filter((s) => s.grupo === "subcolecao").map((s) => s.escrever)).toEqual(["V1"]);
    // coleção renomeada no OTB: o id manda (o nome guardado ficou velho)
    const dren = dado({ texto: "Resort Antigo R", colecao_id: "c-resort", colecao: "Resort Antigo" });
    expect(sugestoes(dren.texto, fim(dren.texto), OPC, dren).filter((s) => s.grupo === "subcolecao").map((s) => s.escrever)).toEqual(["R1", "R2", "R3"]);
    // coleção que nem está nas opções: nada de subcoleção
    const dsem = dado({ texto: "Sumida R", colecao_id: "c-nao-existe", colecao: "Sumida" });
    expect(sugestoes(dsem.texto, fim(dsem.texto), OPC, dsem).filter((s) => s.grupo === "subcolecao")).toEqual([]);
  });

  it("loja '01'..'12': 'N' sugere '11 (Novembro)' e escreve '11', grava mes=11", () => {
    const t = "Esta entrada equivale ao mês de N";
    const r = sugestoes(t, fim(t), OPC_NUM, ENTRADA_VAZIA);
    expect(r).toEqual([{ grupo: "mes", rotulo: "11 (Novembro)", escrever: "11", valor: { ordem: 11 } }]);
    const ap = aplicarSugestao(t, fim(t), r[0], dado({ texto: t }));
    expect(ap.texto).toBe("Esta entrada equivale ao mês de 11 ");
    expect(ap.cursor).toBe(ap.texto.length);
    expect(ap.dado.mes).toBe(11);
    expect(ap.dado.texto).toBe(ap.texto);
    // digitando o número da loja também acha ("1" → 10, 11, 12), com o PT entre parênteses só quando difere do rótulo
    const u = "mês 1";
    expect(sugestoes(u, fim(u), OPC_NUM, ENTRADA_VAZIA).filter((s) => s.grupo === "mes").map((s) => s.rotulo)).toEqual([
      "10 (Outubro)",
      "11 (Novembro)",
      "12 (Dezembro)",
    ]);
    // loja que usa o nome em português: o rótulo é só o nome
    expect(sugestoes("Nov", 3, OPC, ENTRADA_VAZIA)[0].rotulo).toBe("Novembro");
  });

  it("acento/caixa: 'marco' acha Março", () => {
    for (const digitado of ["marco", "MARCO", "Março", "março", "mar"]) {
      const r = sugestoes(`mês de ${digitado}`, 7 + digitado.length, OPC, ENTRADA_VAZIA);
      expect(r.map((s) => s.rotulo), digitado).toContain("Março");
    }
    expect(sugestoes("verao", 5, OPC, ENTRADA_VAZIA).map((s) => s.rotulo)).toEqual(["Verão Livre"]);
  });

  it("trecho vazio = nenhuma sugestão; limite 8; ordem dos grupos", () => {
    expect(sugestoes("", 0, OPC, ENTRADA_VAZIA)).toEqual([]);
    expect(sugestoes("mês de ", 7, OPC, ENTRADA_VAZIA)).toEqual([]); // cursor depois do espaço
    expect(sugestoes("zzzz", 4, OPC, ENTRADA_VAZIA)).toEqual([]);
    expect(sugestoes("N", 1, undefined, ENTRADA_VAZIA)).toEqual([]); // opções ainda não chegaram
    // opções em que o termo "1" casa com 3 coleções, as 2 subcoleções da escolhida, 3 meses ("10","11","12") e 1 ano = 9
    const G: OpcoesEntrada = {
      colecoes: [
        { id: "g1", nome: "1o Lote", subcolecoes: ["1a", "1b"] },
        { id: "g2", nome: "1o Lote B", subcolecoes: [] },
        { id: null, nome: "Lote 1", subcolecoes: [] },
      ],
      meses: OPC_NUM.meses,
      anos: ["1999", "2001"],
    };
    const d = dado({ colecao_id: "g1", colecao: "1o Lote" });
    const todas = sugestoes("1", 1, G, d, 99);
    expect(todas).toHaveLength(9);
    expect(todas.map((s) => s.grupo)).toEqual(["colecao", "colecao", "colecao", "subcolecao", "subcolecao", "mes", "mes", "mes", "ano"]);
    const padrao = sugestoes("1", 1, G, d); // limite padrão = 8: corta a cauda (o ano), mantendo a ordem
    expect(padrao).toHaveLength(8);
    expect(padrao).toEqual(todas.slice(0, 8));
    expect(sugestoes("1", 1, G, d, 3).map((s) => s.grupo)).toEqual(["colecao", "colecao", "colecao"]);
    expect(sugestoes("1", 1, G, d, 0)).toEqual([]);
  });
});

describe("aplicarSugestao", () => {
  it("aplicar troca o trecho pelo nome + espaço e devolve o cursor", () => {
    const t = "Entrada da coleção Resort 2";
    const [s] = sugestoes(t, fim(t), OPC, dado({ texto: t }));
    const ap = aplicarSugestao(t, fim(t), s, dado({ texto: t }));
    expect(ap.texto).toBe("Entrada da coleção Resort 27 ");
    expect(ap.cursor).toBe(ap.texto.length);
    expect(ap.dado).toEqual({ ...ENTRADA_VAZIA, texto: ap.texto, colecao_id: "c-resort", colecao: "Resort 27" });
    // "27" sozinho: troca só a palavra digitada pelo nome completo
    const t2 = "coleção 27";
    const s2 = sugestoes(t2, fim(t2), OPC, dado({ texto: t2 })).find((x) => x.escrever === "Resort 27")!;
    expect(aplicarSugestao(t2, fim(t2), s2, dado({ texto: t2 })).texto).toBe("coleção Resort 27 ");
    // com o cursor no meio do texto: troca o trecho antes do cursor e preserva o resto; o cursor fica depois do nome + espaço
    const meio = "coleção Resort 2 e mais";
    const c = "coleção Resort 2".length;
    const s3 = sugestoes(meio, c, OPC, dado({ texto: meio }))[0];
    const ap3 = aplicarSugestao(meio, c, s3, dado({ texto: meio }));
    expect(ap3.texto.startsWith("coleção Resort 27 ")).toBe(true);
    expect(ap3.texto.endsWith(" e mais")).toBe(true);
    expect(ap3.cursor).toBe("coleção Resort 27 ".length);
    // subcoleção, mês e ano escrevem o rótulo e gravam só o seu tipo
    const dr = dado({ texto: "Resort 27 R", colecao_id: "c-resort", colecao: "Resort 27" });
    const sr1 = sugestoes(dr.texto, fim(dr.texto), OPC, dr).find((x) => x.escrever === "R1")!;
    expect(aplicarSugestao(dr.texto, fim(dr.texto), sr1, dr)).toMatchObject({ texto: "Resort 27 R1 ", dado: { subcolecao: "R1", colecao: "Resort 27" } });
    const sa = sugestoes("ano 2027", 8, OPC, ENTRADA_VAZIA).find((x) => x.grupo === "ano")!;
    expect(aplicarSugestao("ano 2027", 8, sa, dado({ texto: "ano 2027" }))).toMatchObject({ texto: "ano 2027 ", dado: { ano: "2027" } });
  });

  it("o trecho trocado é o MESMO que a lista usou para sugerir (união dos candidatos × só os da sugestão)", () => {
    const casos: [string, OpcoesEntrada, EntradaDado][] = [
      ["a coleção Resort 2", OPC, ENTRADA_VAZIA],
      ["mês de N", OPC_NUM, ENTRADA_VAZIA],
      ["mês de Nov", OPC, ENTRADA_VAZIA],
      ["coleção 27", OPC, ENTRADA_VAZIA],
      ["Resort 27 R", OPC, dado({ colecao_id: "c-resort", colecao: "Resort 27" })],
    ];
    for (const [t, op, d] of casos) {
      const todas = sugestoes(t, fim(t), op, d, 99);
      expect(todas.length, t).toBeGreaterThan(0);
      const esperado = trechoAtual(t, fim(t), [
        ...op.colecoes.map((c) => c.nome),
        ...op.meses.flatMap((m) => [m.rotulo, nomeMesPt(m.ordem)!]),
        ...op.anos,
        ...(op.colecoes.find((c) => c.id === d.colecao_id)?.subcolecoes ?? []),
      ])!;
      for (const s of todas) {
        const ap = aplicarSugestao(t, fim(t), s, { ...d, texto: t });
        expect(ap.texto, `${t} → ${s.rotulo}`).toBe(t.slice(0, esperado.inicio) + s.escrever + " ");
      }
    }
  });

  it("trocar de coleção limpa a subcoleção", () => {
    const t = "coleção Resort 27 R1 e Inverno 2";
    const d = dado({ texto: t, colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1" });
    const inv = sugestoes(t, fim(t), OPC, d).find((s) => s.grupo === "colecao" && s.escrever === "Inverno 27")!;
    const ap = aplicarSugestao(t, fim(t), inv, d);
    expect(ap.dado).toMatchObject({ colecao_id: "c-inverno", colecao: "Inverno 27", subcolecao: null });
    // escolher DE NOVO a mesma coleção não é "coleção nova": a subcoleção fica
    const t2 = "coleção Resort 27 R1 e de novo Resort 2";
    const d2 = dado({ texto: t2, colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1" });
    const res = sugestoes(t2, fim(t2), OPC, d2).find((s) => s.grupo === "colecao" && s.escrever === "Resort 27")!;
    expect(aplicarSugestao(t2, fim(t2), res, d2).dado).toMatchObject({ colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1" });
    // coleção de texto livre trocada por uma do OTB também limpa
    const t3 = "Verao Livre V1 Resort 2";
    const d3 = dado({ texto: t3, colecao: "Verão Livre", subcolecao: "V1" });
    const r3 = sugestoes(t3, fim(t3), OPC, d3).find((s) => s.escrever === "Resort 27")!;
    expect(aplicarSugestao(t3, fim(t3), r3, d3).dado).toMatchObject({ colecao_id: "c-resort", subcolecao: null });
  });

  it("a última escolha de cada tipo vale", () => {
    let d = dado({ texto: "Novembro" });
    let t = "mês de Nov";
    d = aplicarSugestao(t, fim(t), sugestoes(t, fim(t), OPC, d)[0], { ...d, texto: t }).dado;
    expect(d.mes).toBe(11);
    t = d.texto + "dez";
    const dez = sugestoes(t, fim(t), OPC, { ...d, texto: t })[0];
    d = aplicarSugestao(t, fim(t), dez, { ...d, texto: t }).dado;
    expect(d.mes).toBe(12);
    expect(chipsEntrada(d, OPC).filter((c) => c.grupo === "mes")).toHaveLength(1);
  });
});

describe("podarDado / tirarDado", () => {
  const cheio = dado({
    texto: "coleção Resort 27 subcoleção R1 mês 11 ano 2027",
    colecao_id: "c-resort",
    colecao: "Resort 27",
    subcolecao: "R1",
    mes: 11,
    ano: "2027",
  });

  it("apagar a palavra tira o dado; tirar a coleção tira a subcoleção", () => {
    // tudo escrito: nada some (o objeto volta como veio)
    expect(podarDado(cheio, OPC_NUM)).toEqual(cheio);
    // apagou "R1": só a subcoleção sai
    expect(podarDado({ ...cheio, texto: "coleção Resort 27 mês 11 ano 2027" }, OPC_NUM)).toEqual({ ...cheio, texto: "coleção Resort 27 mês 11 ano 2027", subcolecao: null });
    // apagou "Resort 27": a coleção sai e a subcoleção vai JUNTO, mesmo com "R1" ainda no texto
    expect(podarDado({ ...cheio, texto: "subcoleção R1 mês 11 ano 2027" }, OPC_NUM)).toEqual({
      ...cheio,
      texto: "subcoleção R1 mês 11 ano 2027",
      colecao_id: null,
      colecao: null,
      subcolecao: null,
    });
    // apagou o mês (loja "01".."12": o escrito é "11") e o ano
    expect(podarDado({ ...cheio, texto: "coleção Resort 27 subcoleção R1 ano 2027" }, OPC_NUM).mes).toBeNull();
    expect(podarDado({ ...cheio, texto: "coleção Resort 27 subcoleção R1 mês 11" }, OPC_NUM).ano).toBeNull();
    // apagou tudo
    expect(podarDado({ ...cheio, texto: "" }, OPC_NUM)).toEqual(ENTRADA_VAZIA);
    // × do chip da coleção leva a subcoleção junto e deixa o texto
    expect(tirarDado(cheio, "colecao")).toEqual({ ...cheio, colecao_id: null, colecao: null, subcolecao: null });
  });

  it("palavra INTEIRA, sem acento/caixa; multi-palavra por inteiro; pelo valor ESCRITO (nome guardado), não pelo atual do OTB", () => {
    const base = dado({ colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
    expect(podarDado({ ...base, texto: "RESORT 27 r1 11 2027" }, OPC_NUM)).toMatchObject({ colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
    // "R10" não é "R1"; "20270" não é "2027"; "Resort 270" não é "Resort 27"
    expect(podarDado({ ...base, texto: "Resort 27 R10 11 20270" }, OPC_NUM)).toMatchObject({ colecao: "Resort 27", subcolecao: null, ano: null });
    expect(podarDado({ ...base, texto: "Resort 270 R1 11 2027" }, OPC_NUM).colecao).toBeNull();
    // colado ANTES numa palavra maior também não vale ("aR1", "12027"); achado inteiro em outro ponto do texto salva o dado
    expect(podarDado({ ...base, texto: "Resort 27 aR1 11 12027" }, OPC_NUM)).toMatchObject({ colecao: "Resort 27", subcolecao: null, ano: null });
    expect(podarDado({ ...base, texto: "Resort 27 R10 e depois R1 11 2027" }, OPC_NUM).subcolecao).toBe("R1");
    // espaços e pontuação em volta contam como fronteira; espaços repetidos entre palavras do nome não atrapalham
    expect(podarDado({ ...base, texto: "(Resort   27), R1; 11/2027" }, OPC_NUM)).toMatchObject({ colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
    // coleção renomeada no OTB depois da escolha: vale o que foi ESCRITO (o nome guardado)
    expect(podarDado({ ...base, texto: "Resort 27 R1 11 2027" }, { ...OPC_NUM, colecoes: [{ id: "c-resort", nome: "Outro Nome", subcolecoes: [] }] }).colecao).toBe("Resort 27");
  });

  it("o mês confere o rótulo da loja daquela ordem; sem opções (ou ordem sem rótulo) o mês NÃO é podado, o resto sim", () => {
    const d = dado({ texto: "mês de Novembro", mes: 11, ano: "2027", colecao: "Resort 27", colecao_id: "c-resort" });
    // loja "01".."12": o escrito foi "11"; "Novembro" digitado à mão NÃO sustenta o dado
    expect(podarDado(d, OPC_NUM).mes).toBeNull();
    // loja em português: o escrito é "Novembro"
    expect(podarDado(d, OPC).mes).toBe(11);
    // sem opções ainda: não dá para conferir o mês — fica; coleção/subcoleção/ano sim
    const semOpc = podarDado(d, undefined);
    expect(semOpc.mes).toBe(11);
    expect(semOpc.ano).toBeNull();
    expect(semOpc.colecao).toBeNull();
    // opções sem o rótulo daquela ordem: mesmo critério (não dá para conferir)
    expect(podarDado(d, { ...OPC, meses: OPC.meses.filter((m) => m.ordem !== 11) }).mes).toBe(11);
    // mês fora de 1..12 nunca passa
    expect(podarDado({ ...d, mes: 13 }, OPC).mes).toBeNull();
  });

  it("tirarDado: × do chip tira só o dado e deixa o texto", () => {
    expect(tirarDado(cheio, "subcolecao")).toEqual({ ...cheio, subcolecao: null });
    expect(tirarDado(cheio, "mes")).toEqual({ ...cheio, mes: null });
    expect(tirarDado(cheio, "ano")).toEqual({ ...cheio, ano: null });
    for (const g of ["colecao", "subcolecao", "mes", "ano"] as const) expect(tirarDado(cheio, g).texto).toBe(cheio.texto);
  });
});

describe("só vira dado o que foi ESCOLHIDO", () => {
  it("digitar 'Novembro' inteiro sem escolher NÃO vira dado", () => {
    // digitar nunca cria dado: a poda só tira, e a lista só SUGERE
    let d = dado();
    let t = "";
    for (const ch of "mês de Novembro Resort 27 R1 2027") {
      t += ch;
      d = podarDado({ ...d, texto: t }, OPC);
      sugestoes(t, t.length, OPC, d); // a lista abre e fecha, mas não grava nada
    }
    expect(d).toEqual({ ...ENTRADA_VAZIA, texto: "mês de Novembro Resort 27 R1 2027" });
    expect(payloadEntrada(d)).toEqual({
      entrada: "mês de Novembro Resort 27 R1 2027",
      entrada_colecao_id: null,
      entrada_colecao: null,
      entrada_subcolecao: null,
      entrada_mes: null,
      entrada_ano: null,
    });
    expect(chipsEntrada(d, OPC)).toEqual([]);
    // escolher na lista é o único caminho
    const [novembro] = sugestoes("mês de Novembro", 15, OPC, d);
    expect(aplicarSugestao("mês de Novembro", 15, novembro, d).dado.mes).toBe(11);
  });
});

describe("chipsEntrada", () => {
  const cheio = dado({ texto: "x", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
  it("chips na ordem Coleção · Subcoleção · Mês · Ano; × tira só o dado e deixa o texto", () => {
    expect(chipsEntrada(cheio, OPC)).toEqual([
      { grupo: "colecao", rotulo: "Coleção: Resort 27" },
      { grupo: "subcolecao", rotulo: "Subcoleção: R1" },
      { grupo: "mes", rotulo: "Mês: Novembro" },
      { grupo: "ano", rotulo: "Ano: 2027" },
    ]);
    expect(chipsEntrada(ENTRADA_VAZIA, OPC)).toEqual([]);
    // só o que existe, sempre na mesma ordem
    expect(chipsEntrada(dado({ ano: "2027", mes: 3 }), OPC).map((c) => c.rotulo)).toEqual(["Mês: Março", "Ano: 2027"]);
    // × tira só aquele dado e o texto fica
    const sem = tirarDado(cheio, "mes");
    expect(sem.texto).toBe("x");
    expect(chipsEntrada(sem, OPC).map((c) => c.grupo)).toEqual(["colecao", "subcolecao", "ano"]);
    expect(chipsEntrada(tirarDado(cheio, "colecao"), OPC).map((c) => c.grupo)).toEqual(["mes", "ano"]);
  });
  it("coleção: nome ATUAL do OTB pelo id; sem id (ou sumida das opções) o texto guardado", () => {
    const renomeada = { ...OPC, colecoes: [{ id: "c-resort", nome: "Resort 27 (novo nome)", subcolecoes: ["R1"] }] };
    expect(chipsEntrada(cheio, renomeada)[0].rotulo).toBe("Coleção: Resort 27 (novo nome)");
    expect(chipsEntrada(cheio, { ...OPC, colecoes: [] })[0].rotulo).toBe("Coleção: Resort 27");
    expect(chipsEntrada(dado({ colecao: "Verão Livre" }), renomeada)[0].rotulo).toBe("Coleção: Verão Livre");
    expect(chipsEntrada(cheio, undefined)[0].rotulo).toBe("Coleção: Resort 27");
  });
  it("mês: rótulo da loja daquela ordem; sem opções (ou sem a ordem) o nome em português", () => {
    expect(chipsEntrada(cheio, OPC_NUM).find((c) => c.grupo === "mes")!.rotulo).toBe("Mês: 11");
    expect(chipsEntrada(cheio, undefined).find((c) => c.grupo === "mes")!.rotulo).toBe("Mês: Novembro");
    expect(chipsEntrada(cheio, { ...OPC, meses: [] }).find((c) => c.grupo === "mes")!.rotulo).toBe("Mês: Novembro");
  });
});

describe("payload e rascunho da OC", () => {
  it("payload: 6 chaves sempre, '' → null, texto aparado", () => {
    const CHAVES = ["entrada", "entrada_colecao_id", "entrada_colecao", "entrada_subcolecao", "entrada_mes", "entrada_ano"];
    expect(Object.keys(payloadEntrada(ENTRADA_VAZIA))).toEqual(CHAVES);
    expect(payloadEntrada(ENTRADA_VAZIA)).toEqual({
      entrada: null, entrada_colecao_id: null, entrada_colecao: null, entrada_subcolecao: null, entrada_mes: null, entrada_ano: null,
    });
    const p = payloadEntrada(
      dado({ texto: "  mês de 11  ", colecao_id: "c-resort", colecao: "  Resort 27 ", subcolecao: "R1", mes: 11, ano: " 2027 " }),
    );
    expect(Object.keys(p)).toEqual(CHAVES);
    expect(p).toEqual({
      entrada: "mês de 11",
      entrada_colecao_id: "c-resort",
      entrada_colecao: "Resort 27",
      entrada_subcolecao: "R1",
      entrada_mes: 11,
      entrada_ano: "2027",
    });
    // só espaços e "" viram null (o servidor também apara, mas a tela já manda limpo)
    const v = payloadEntrada(dado({ texto: "   ", colecao: "", subcolecao: " ", ano: "" }));
    expect(v).toEqual({ entrada: null, entrada_colecao_id: null, entrada_colecao: null, entrada_subcolecao: null, entrada_mes: null, entrada_ano: null });
  });

  it("entradaDeOc(OC sem Entrada) igual a ENTRADA_VAZIA (igual() do merge)", () => {
    const semChaves = entradaDeOc({});
    expect(semChaves).toEqual(ENTRADA_VAZIA);
    expect(igual(semChaves, ENTRADA_VAZIA)).toBe(true);
    expect(semChaves.texto).toBe(""); // "" e não null: senão o "há mudanças" acende sozinho
    // NULL do banco (as 6 colunas nulas) idem
    const nulos = entradaDeOc({ id: "x", entrada: null, entrada_colecao_id: null, entrada_colecao: null, entrada_subcolecao: null, entrada_mes: null, entrada_ano: null });
    expect(nulos).toEqual(ENTRADA_VAZIA);
    expect(igual(nulos, ENTRADA_VAZIA)).toBe(true);
    // objeto novo a cada chamada (o rascunho nunca divide a referência com a constante)
    expect(semChaves).not.toBe(ENTRADA_VAZIA);
    expect(entradaDeOc({})).not.toBe(semChaves);
  });

  it("entradaDeOc lê as 6 colunas e ida-e-volta com o payload não muda nada", () => {
    const oc = {
      entrada: "mês de 11", entrada_colecao_id: "c-resort", entrada_colecao: "Resort 27", entrada_subcolecao: "R1", entrada_mes: 11, entrada_ano: "2027",
    };
    const d = entradaDeOc(oc);
    expect(d).toEqual({ texto: "mês de 11", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
    expect(payloadEntrada(d)).toEqual(oc);
    // smallint pode chegar como texto em algum cliente; fora de 1..12 ou lixo = null
    expect(entradaDeOc({ entrada_mes: "11" }).mes).toBe(11);
    expect(entradaDeOc({ entrada_mes: 13 }).mes).toBeNull();
    expect(entradaDeOc({ entrada_mes: "abc" }).mes).toBeNull();
    expect(entradaDeOc({ entrada_ano: 2027 }).ano).toBe("2027");
  });

  it("2 pessoas na mesma Entrada: o objeto é UM campo para o igual() do merge", () => {
    const a = dado({ texto: "x", colecao: "Resort 27" });
    expect(igual(a, { ...a })).toBe(true);
    expect(igual(a, { ...a, mes: 11 })).toBe(false);
    expect(igual(a, { ...a, texto: "y" })).toBe(false);
  });
});

describe("resumoEntrada (o `resumir` do banner de conflito)", () => {
  it("texto da Entrada truncado em 48; vazio = '—'", () => {
    expect(resumoEntrada(dado({ texto: "mês de Novembro" }))).toBe("mês de Novembro");
    expect(resumoEntrada(dado({ texto: "  mês de Novembro  " }))).toBe("mês de Novembro");
    const longo = "a".repeat(60);
    expect(resumoEntrada(dado({ texto: longo }))).toBe("a".repeat(48) + "…");
    expect(resumoEntrada(dado({ texto: "b".repeat(48) }))).toBe("b".repeat(48));
    expect(resumoEntrada(ENTRADA_VAZIA)).toBe("—");
    expect(resumoEntrada(dado({ texto: "   " }))).toBe("—");
    expect(resumoEntrada(null)).toBe("—");
    expect(resumoEntrada(undefined)).toBe("—");
    expect(resumoEntrada({})).toBe("—");
    expect(resumoEntrada("texto solto")).toBe("texto solto");
  });
});

// ---------- T4: pequenos ajustes pedidos pela revisão da T3 (src/lib/entrada-sugestoes.ts) ----------
describe("ajustes da revisão da T3", () => {
  it("ENTRADA_VAZIA é Readonly<EntradaDado> (erro de COMPILAÇÃO ao mexer) e está congelada em execução", () => {
    // tests/ não passa pelo tsc: a tipagem só se prova pelo texto da fonte (como as outras guardas de fonte do repo)
    const fonte = readFileSync(resolve(__dirname, "../../src/lib/entrada-sugestoes.ts"), "utf8");
    expect(fonte).toMatch(/export const ENTRADA_VAZIA: Readonly<EntradaDado>/);
    expect(Object.isFrozen(ENTRADA_VAZIA)).toBe(true);
    expect(() => {
      (ENTRADA_VAZIA as EntradaDado).texto = "x";
    }).toThrow(TypeError);
    // espalhar continua dando um EntradaDado MUTÁVEL (o rascunho não herda o congelamento)
    const copia: EntradaDado = { ...ENTRADA_VAZIA };
    copia.texto = "ok";
    expect(copia.texto).toBe("ok");
    expect(ENTRADA_VAZIA.texto).toBe("");
  });

  it("opções incompletas (cache velho / any) NÃO derrubam podarDado nem chipsEntrada: cai para 'sem opções'", () => {
    const cheio = dado({ texto: "Resort 27 R1 mês de Novembro 2027", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
    const semMeses = { colecoes: OPC.colecoes, anos: OPC.anos } as unknown as OpcoesEntrada;
    const semColecoes = { meses: OPC.meses, anos: OPC.anos } as unknown as OpcoesEntrada;
    const vazias = {} as unknown as OpcoesEntrada;
    // poda: sem a lista de meses não há como conferir o rótulo → o mês FICA (como sem opções); o resto é conferido pelo texto
    expect(() => podarDado(cheio, semMeses)).not.toThrow();
    expect(podarDado(cheio, semMeses)).toBe(cheio);
    expect(() => podarDado(cheio, semColecoes)).not.toThrow();
    expect(() => podarDado(cheio, vazias)).not.toThrow();
    expect(podarDado({ ...cheio, texto: "Resort 27 R1 2027" }, semMeses).mes).toBe(11); // texto sem o mês, mas sem rótulos para conferir: fica
    expect(podarDado({ ...cheio, texto: "R1 2027" }, semMeses).colecao).toBeNull(); // a coleção sumiu do TEXTO: sai
    // chips: sem a lista de coleções vale o texto guardado; sem a de meses, o nome em português
    expect(() => chipsEntrada(cheio, semColecoes)).not.toThrow();
    expect(chipsEntrada(cheio, semColecoes)[0].rotulo).toBe("Coleção: Resort 27");
    expect(chipsEntrada(cheio, semMeses).find((c) => c.grupo === "mes")!.rotulo).toBe("Mês: Novembro");
    expect(chipsEntrada(cheio, vazias).map((c) => c.rotulo)).toEqual(["Coleção: Resort 27", "Subcoleção: R1", "Mês: Novembro", "Ano: 2027"]);
    // sugestões e escolha também não lançam (a coleção do dado não está nas opções incompletas: só não há subcoleções)
    expect(() => sugestoes("mês de N", 8, semColecoes, cheio)).not.toThrow();
    expect(sugestoes("mês de N", 8, semColecoes, cheio).map((s) => s.rotulo)).toEqual(["Novembro"]);
    expect(() => sugestoes("R", 1, vazias, cheio)).not.toThrow();
    expect(sugestoes("R", 1, vazias, cheio)).toEqual([]);
  });

  it("payloadEntrada: entrada_colecao_id passa pelo aparado como as outras (''/espaços → null; uuid sem espaço nas pontas)", () => {
    expect(payloadEntrada(dado({ colecao_id: "" })).entrada_colecao_id).toBeNull();
    expect(payloadEntrada(dado({ colecao_id: "   " })).entrada_colecao_id).toBeNull();
    expect(payloadEntrada(dado({ colecao_id: " c-resort " })).entrada_colecao_id).toBe("c-resort");
    expect(payloadEntrada(dado({ colecao_id: null })).entrada_colecao_id).toBeNull();
    // as 6 chaves seguem sempre presentes, na ordem
    expect(Object.keys(payloadEntrada(dado({ colecao_id: "" })))).toEqual([
      "entrada", "entrada_colecao_id", "entrada_colecao", "entrada_subcolecao", "entrada_mes", "entrada_ano",
    ]);
  });
});
