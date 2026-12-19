import { describe, it, expect } from "vitest";
import { alternarDestino, TRANSICOES_MAX, TRANSICOES_MAX_TEXTO, type Transicoes } from "@/lib/corvo/transicoes";
import {
  alternarDestinoSeguro,
  keyAceitaNoPodeIrPara,
  keysDoPodeIrPara,
  opcoesDoPodeIrPara,
  origensQueDiferem,
  outroItemTemAKey,
  prepararTransicoesParaGravar,
  resumoPodeIrPara,
  rotuloDaColuna,
} from "@/lib/corvo/transicoes-tela";
import { resolveStatusKey } from "@/lib/kanban-status";
import { destinosDoCorvo } from "@/lib/corvo/destinos";
import { BOARD_CORVO, cfgCorvo, modeloDoCaso } from "../fixtures/corvo-destinos-casos";

// Corvo (fase 2), Task 4 / achado M3 da revisão do banco: o servidor RECUSA o Salvar da página INTEIRA quando o mapa "pode ir para" tem chave vazia, chave ou
// destino com mais de 80 letras, `__proto__`, mais de 60 origens ou mais de 60 destinos numa coluna. A tela nunca pode montar um mapa assim.

/** A mesma conta do servidor (`salvar_config_loja`, ramo `kanban_transicoes`): true = o servidor aceitaria. */
function servidorAceita(mapa: Transicoes): boolean {
  const origens = Object.keys(mapa);
  if (origens.length > 60) return false;
  const texto = (t: unknown) => typeof t === "string" && t.trim() !== "" && [...t].length <= 80 && t !== "__proto__";
  return origens.every((o) => texto(o) && Array.isArray(mapa[o]) && mapa[o].length <= 60 && mapa[o].every(texto));
}
const colunas = (n: number, prefixo = "c") => Array.from({ length: n }, (_, i) => `${prefixo}${i}`);

describe("[M3] keyAceitaNoPodeIrPara — (a) coluna que o servidor não aceitaria não recebe o bloco nem vira destino", () => {
  it("key vazia, só espaços ou `__proto__` não vale (rótulo só com símbolos vira key vazia em slugify)", () => {
    for (const k of ["", " ", "\t\n", "__proto__"]) expect(keyAceitaNoPodeIrPara(k), JSON.stringify(k)).toBe(false);
  });
  it("80 letras vale; 81 não (conta letras, não bytes: 80 'ã' valem)", () => {
    expect(keyAceitaNoPodeIrPara("a".repeat(TRANSICOES_MAX_TEXTO))).toBe(true);
    expect(keyAceitaNoPodeIrPara("a".repeat(TRANSICOES_MAX_TEXTO + 1))).toBe(false);
    expect(keyAceitaNoPodeIrPara("ã".repeat(80))).toBe(true);
    expect(keyAceitaNoPodeIrPara("😀".repeat(80))).toBe(true); // 1 letra para o Postgres, 2 unidades para o JS
  });
  it("key comum vale; não-texto não vale", () => {
    for (const k of ["em_modelagem", "a", "proto", "constructor", "prova_de_roupa_i"]) expect(keyAceitaNoPodeIrPara(k), k).toBe(true);
    for (const k of [null, undefined, 5, {}, []]) expect(keyAceitaNoPodeIrPara(k as unknown), String(k)).toBe(false);
  });
  it("keysDoPodeIrPara: tira as que não valem e as repetidas, na ordem do board", () => {
    expect(keysDoPodeIrPara(["a", "", "b", "a", "x".repeat(81), "c", "__proto__"])).toEqual(["a", "b", "c"]);
  });
});

describe("[M3] alternarDestinoSeguro — no uso normal é o mesmo `alternarDestino` (a página não fica suja à toa)", () => {
  const keys = ["a", "b", "c"];
  it("marcar/desmarcar devolve o MESMO que a lib da T1 (inclusive o `original` e as órfãs, que ficam)", () => {
    const salvo: Transicoes = { a: ["c", "b"], velha: ["zzz"] };
    const sem = alternarDestinoSeguro(salvo, "a", "b", false, keys, salvo);
    expect(sem).toEqual(alternarDestino(salvo, "a", "b", false, keys, salvo));
    expect(sem).toEqual({ a: ["c"], velha: ["zzz"] });
    expect(alternarDestinoSeguro(sem, "a", "b", true, keys, salvo)).toEqual(salvo);
  });
  it("já está como pedido (ou nada a fazer): devolve o MESMO objeto", () => {
    const m: Transicoes = { a: ["b"] };
    expect(alternarDestinoSeguro(m, "a", "b", true, keys)).toBe(m);
    expect(alternarDestinoSeguro(m, "a", "c", false, keys)).toBe(m);
  });
  it("origem ou destino que o servidor não aceitaria: nada muda (mesmo objeto) — a tela nem oferece, isto é a rede de segurança", () => {
    const m: Transicoes = { a: ["b"] };
    const k = ["a", "", "b", "x".repeat(81)];
    expect(alternarDestinoSeguro(m, "", "a", true, k)).toBe(m);
    expect(alternarDestinoSeguro(m, "a", "", true, k)).toBe(m);
    expect(alternarDestinoSeguro(m, "a", "x".repeat(81), true, k)).toBe(m);
    expect(alternarDestinoSeguro(m, "x".repeat(81), "a", true, k)).toBe(m);
  });
  it("até 60 origens (mesmo com órfãs): as órfãs FICAM — nenhuma limpeza no uso normal", () => {
    const orfas = Object.fromEntries(colunas(59, "velha").map((o) => [o, ["zzz"]])) as Transicoes;
    const out = alternarDestinoSeguro(orfas, "a", "b", true, keys);
    expect(Object.keys(out)).toHaveLength(60);
    expect(out.a).toEqual(["b"]);
    expect(out.velha0).toEqual(["zzz"]);
    expect(servidorAceita(out)).toBe(true);
  });
});

describe("[M3] (b) mais de 60 origens: sai primeiro quem não existe mais no quadro — só nesse caso", () => {
  const keys = ["a", "b", "c"];
  it("60 órfãs + a origem nova = 61: as órfãs saem, a marcação entra, o servidor aceita", () => {
    const orfas = Object.fromEntries(colunas(60, "velha").map((o) => [o, ["zzz"]])) as Transicoes;
    const out = alternarDestinoSeguro(orfas, "a", "b", true, keys);
    expect(out).toEqual({ a: ["b"] });
    expect(servidorAceita(out)).toBe(true);
  });
  it("só as órfãs saem: origem que ainda existe no quadro fica, na mesma ordem", () => {
    const m: Transicoes = { ...Object.fromEntries(colunas(59, "velha").map((o) => [o, ["zzz"]])), b: ["c"] };
    const out = alternarDestinoSeguro(m, "a", "c", true, keys);
    expect(out).toEqual({ b: ["c"], a: ["c"] });
  });
  it("o quadro já tem 60 origens de verdade e a 61ª não cabe: recusa sem mexer (mesmo objeto)", () => {
    const board = colunas(62);
    const cheio = Object.fromEntries(board.slice(0, 60).map((o) => [o, [board[61]]])) as Transicoes;
    expect(servidorAceita(cheio)).toBe(true);
    expect(alternarDestinoSeguro(cheio, "c60", "c61", true, board)).toBe(cheio);
    // desmarcar uma e marcar outra segue possível
    const menos = alternarDestinoSeguro(cheio, "c0", "c61", false, board);
    expect(Object.keys(menos)).toHaveLength(59);
    expect(servidorAceita(alternarDestinoSeguro(menos, "c60", "c61", true, board))).toBe(true);
  });
  it("coluna removida do quadro (órfã) com 60 outras: marcar desmarca a limpeza sem apagar quem ainda existe", () => {
    const m: Transicoes = { ...Object.fromEntries(colunas(60, "velha").map((o) => [o, ["zzz"]])), a: ["b"] };
    expect(Object.keys(m)).toHaveLength(61); // já passava (veio de um UPDATE cru); o primeiro clique conserta
    const out = alternarDestinoSeguro(m, "a", "c", true, keys);
    expect(out).toEqual({ a: ["b", "c"] });
  });
});

describe("[M3] mais de 60 destinos numa coluna", () => {
  it("a 61ª marcação é recusada (mesmo objeto); as órfãs da lista saem antes, só aí", () => {
    const board = colunas(63);
    const sessenta: Transicoes = { c0: board.slice(1, 61) };
    expect(servidorAceita(sessenta)).toBe(true);
    expect(alternarDestinoSeguro(sessenta, "c0", "c61", true, board)).toBe(sessenta);
    const comOrfa: Transicoes = { c0: [...board.slice(1, 60), "velha"] }; // 59 do quadro + 1 órfã = 60
    const out = alternarDestinoSeguro(comOrfa, "c0", "c60", true, board);
    expect(out.c0).toHaveLength(60);
    expect(out.c0).not.toContain("velha");
    expect(out.c0).toContain("c60");
    expect(servidorAceita(out)).toBe(true);
  });
});

describe("[M3] prepararTransicoesParaGravar — só corrige o que o servidor RECUSARIA", () => {
  const keys = ["a", "b", "c"];
  it("mapa que o servidor aceita volta como está (MESMO objeto, órfãs incluídas)", () => {
    const m: Transicoes = { a: ["b"], velha: ["zzz"] };
    expect(prepararTransicoesParaGravar(m, keys)).toBe(m);
  });
  it("tira origem vazia, longa e `__proto__` (esta só entra por UPDATE cru), e destino vazio/longo/`__proto__`", () => {
    const sujo = JSON.parse(
      `{"": ["a"], "  ": ["b"], "${"x".repeat(81)}": ["a"], "__proto__": ["a"], "a": ["", "b", "${"y".repeat(81)}", "__proto__", "c"], "b": ["", "__proto__"]}`,
    ) as Transicoes;
    expect(servidorAceita(sujo)).toBe(false);
    const out = prepararTransicoesParaGravar(sujo, keys)!;
    expect(out).toEqual({ a: ["b", "c"] });
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype); // `__proto__` não virou protótipo
    expect(servidorAceita(out)).toBe(true);
  });
  it("origem cujo valor não é lista sai (o servidor recusa)", () => {
    const m = { a: "b", b: ["c"] } as unknown as Transicoes;
    expect(prepararTransicoesParaGravar(m, keys)).toEqual({ b: ["c"] });
  });
  it("se nem assim cabe (60+ origens que existem no quadro), devolve null", () => {
    const board = colunas(62);
    const m = Object.fromEntries(board.map((o) => [o, [board[0] === o ? board[1] : board[0]]])) as Transicoes;
    expect(prepararTransicoesParaGravar(m, board)).toBeNull();
  });
});

describe("[M3] com lixo salvo, o 1º clique já grava um mapa que o servidor aceita", () => {
  it("marcar e desmarcar com lixo na base NÃO volta ao salvo (o salvo seria recusado): a página fica com a correção para gravar", () => {
    const keys = ["a", "b"];
    const salvo = JSON.parse('{"": ["a"], "__proto__": ["b"], "a": ["b"]}') as Transicoes;
    const com = alternarDestinoSeguro(salvo, "b", "a", true, keys, salvo);
    expect(com).toEqual({ a: ["b"], b: ["a"] });
    const volta = alternarDestinoSeguro(com, "b", "a", false, keys, salvo);
    expect(volta).toEqual({ a: ["b"] });
    expect(servidorAceita(volta)).toBe(true);
  });
});

it("os limites da lib são os do servidor (60 / 60 / 80)", () => {
  expect(TRANSICOES_MAX).toBe(60);
  expect(TRANSICOES_MAX_TEXTO).toBe(80);
});

// C10 (a): tirar UMA de duas linhas com a mesma key do quadro NÃO pode apagar a lista da coluna que continua lá (Menor 1 da revisão da Task 4).
describe("[C10a] outroItemTemAKey — a coluna só sai dos mapas se nenhuma OUTRA linha tem a mesma key", () => {
  const key = resolveStatusKey;
  it("duas linhas com a mesma key (\"Prova\" e \"prova\", ou com símbolo): tirar uma NÃO é tirar a coluna", () => {
    expect(outroItemTemAKey(["Prova", "prova"], 1, "prova", key)).toBe(true);
    expect(outroItemTemAKey(["Prova", "prova"], 0, "prova", key)).toBe(true);
    expect(outroItemTemAKey(["Corte", "Prova", "Prova!"], 2, "prova", key)).toBe(true);
  });
  it("linha única com a key: tirar a única É tirar a coluna (false = pode limpar os mapas)", () => {
    expect(outroItemTemAKey(["Corte", "Prova", "Aprovado"], 1, "prova", key)).toBe(false);
    expect(outroItemTemAKey(["Prova"], 0, "prova", key)).toBe(false);
  });
  it("a própria linha tirada nunca conta (índice), e a key dela é a que se compara", () => {
    expect(outroItemTemAKey(["Prova", "Corte"], 0, "prova", key)).toBe(false);
    expect(outroItemTemAKey(["Prova", "Corte"], 1, "corte", key)).toBe(false);
  });
  it("usa o resolvedor recebido: rótulo de fábrica resolve para a key canônica (Stand By = stand_by) e rótulo livre vira slug", () => {
    expect(outroItemTemAKey(["Stand By", "stand_by"], 0, "stand_by", key)).toBe(true);
    expect(outroItemTemAKey(["Em Ajuste", "Stand By"], 0, "em_ajuste", key)).toBe(false);
    expect(outroItemTemAKey(["Pré-prova", "Pre prova"], 0, "pre_prova", key)).toBe(true);
  });
  it("lista vazia ou índice que não existe: nada a comparar = false; índice fora com a key presente conta a linha que existe", () => {
    expect(outroItemTemAKey([], 0, "prova", key)).toBe(false);
    expect(outroItemTemAKey(["Prova"], 7, "prova", key)).toBe(true);
  });
});

// C10 (b): o banner de conflito dizia só "[N campos]"; agora diz QUAIS colunas mudaram e para onde cada lado manda.
describe("[C10b] origensQueDiferem / resumoPodeIrPara — o conflito do 'pode ir para' diz quais colunas mudaram", () => {
  const rotulos = new Map([["prova", "Prova"], ["aprovado", "Aprovado"], ["corte", "Corte"], ["stand_by", "Stand By"], ["lote", "Lote"], ["envio", "Envio"]]);
  const ordem = ["corte", "prova", "lote", "envio", "aprovado", "stand_by"];

  it("origensQueDiferem: só as colunas cuja lista mudou, na ordem do quadro (as de fora vão depois)", () => {
    const meu = { prova: ["aprovado", "corte"], corte: ["prova"], zzz: ["a"] };
    const dele = { prova: ["aprovado"], corte: ["prova"], outra: ["b"] };
    expect(origensQueDiferem(meu, dele, ordem)).toEqual(["prova", "zzz", "outra"]);
  });
  it("mesma lista em OUTRA ordem, lista vazia e coluna ausente valem o mesmo: não é diferença", () => {
    expect(origensQueDiferem({ prova: ["corte", "aprovado"] }, { prova: ["aprovado", "corte"] }, ordem)).toEqual([]);
    expect(origensQueDiferem({ prova: [] }, {}, ordem)).toEqual([]);
    expect(origensQueDiferem({}, {}, ordem)).toEqual([]);
  });
  it("valor que não é mapa (null, texto, lista) é lido como vazio, sem quebrar", () => {
    expect(origensQueDiferem(null, { prova: ["corte"] }, ordem)).toEqual(["prova"]);
    expect(origensQueDiferem("lixo", [1, 2], ordem)).toEqual([]);
  });
  it("coluna chamada `__proto__`/`constructor` não herda do protótipo", () => {
    const dele = JSON.parse('{"__proto__": ["corte"]}');
    expect(origensQueDiferem({}, dele, ordem)).toEqual(["__proto__"]);
    expect(origensQueDiferem({}, { constructor: ["corte"] }, ordem)).toEqual(["constructor"]);
    expect(origensQueDiferem({}, {}, ordem)).toEqual([]);
  });

  it("resumoPodeIrPara: cada lado só nas colunas que diferem, com os rótulos do quadro; sem destino = 'nenhuma'", () => {
    const meu = { prova: ["aprovado", "corte"], corte: ["prova"] };
    const dele = { corte: ["prova"] };
    expect(resumoPodeIrPara(meu, dele, rotulos, ordem)).toBe("Prova: Aprovado, Corte");
    expect(resumoPodeIrPara(dele, meu, rotulos, ordem)).toBe("Prova: nenhuma");
  });
  it("destino na ordem da lista do lado; rótulo que o quadro não tem cai na key com `_` virando espaço", () => {
    expect(resumoPodeIrPara({ em_ajuste: ["stand_by", "sumiu_do_quadro"] }, {}, rotulos, ordem)).toBe("em ajuste: Stand By, sumiu do quadro");
    expect(rotuloDaColuna("stand_by", rotulos)).toBe("Stand By");
    expect(rotuloDaColuna("em_ajuste", rotulos)).toBe("em ajuste");
    expect(rotuloDaColuna("constructor", rotulos)).toBe("constructor");
  });
  it("mais de 3 destinos numa coluna: mostra 3 e '+N'; mais de 3 colunas: mostra 3 e '+N colunas'", () => {
    const meu = { prova: ["corte", "lote", "envio", "aprovado", "stand_by"] };
    expect(resumoPodeIrPara(meu, {}, rotulos, ordem)).toBe("Prova: Corte, Lote, Envio +2");
    const muitas = { corte: ["prova"], prova: ["corte"], lote: ["corte"], envio: ["corte"], aprovado: ["corte"] };
    expect(resumoPodeIrPara(muitas, {}, rotulos, ordem)).toBe("Corte: Prova; Prova: Corte; Lote: Corte; +2 colunas");
    expect(resumoPodeIrPara({ corte: ["prova"], prova: ["corte"] }, {}, rotulos, ordem)).toBe("Corte: Prova; Prova: Corte");
  });
  it("sem nenhuma coluna diferente (só a ordem mudou, ou os dois vazios): `undefined` = o banner usa o resumo genérico", () => {
    expect(resumoPodeIrPara({ prova: ["corte", "aprovado"] }, { prova: ["aprovado", "corte"] }, rotulos, ordem)).toBeUndefined();
    expect(resumoPodeIrPara({}, {}, rotulos, ordem)).toBeUndefined();
    expect(resumoPodeIrPara(undefined, null, rotulos, ordem)).toBeUndefined();
  });
});

// ── a caixa da 1ª coluna do fluxo (a entrada, o piso) só aparece quando o corvo pode mesmo sugeri-la ─────────────────────────────────────────────────────────
describe("opcoesDoPodeIrPara — a entrada sem requisito próprio não é oferecida (o corvo nunca a sugere)", () => {
  const opcoes = BOARD_CORVO.filter((c) => c.key !== "c"); // as colunas do diálogo da coluna "c": o board sem a própria
  const FLUXO = BOARD_CORVO.map((c) => c.key);
  const keys = (l: readonly { key: string }[]) => l.map((o) => o.key);

  it("1ª coluna sem requisito próprio e sem marca: sai das opções; as outras ficam, na mesma ordem", () => {
    const r = opcoesDoPodeIrPara(opcoes, { fluxo: FLUXO, reqs: { a: ["x"] }, marcadas: [] });
    expect(keys(r)).toEqual(["a", "b", "stand_by", "reprovado", "d"]);
    expect(keys(opcoes)).toContain("entrada"); // não muta a lista de entrada
  });

  it("com requisito próprio ela continua aparecendo", () => {
    expect(keys(opcoesDoPodeIrPara(opcoes, { fluxo: FLUXO, reqs: { entrada: ["x"] }, marcadas: [] }))).toEqual(keys(opcoes));
  });

  it("já MARCADA ela continua à vista (a marca antiga não some calada, entra no contador e dá para desmarcar)", () => {
    expect(keys(opcoesDoPodeIrPara(opcoes, { fluxo: FLUXO, reqs: {}, marcadas: ["entrada", "d"] }))).toEqual(keys(opcoes));
  });

  it("'Reprovado' é sempre manual: se fosse a 1ª coluna, mesmo com requisito gravado, ela não é oferecida (a mesma regra do quadro)", () => {
    const r = opcoesDoPodeIrPara([{ key: "reprovado" }, { key: "a" }], { fluxo: ["reprovado", "a"], reqs: { reprovado: ["q"] }, marcadas: [] });
    expect(keys(r)).toEqual(["a"]);
  });

  it("fluxo vazio, ou a 1ª coluna não está nas opções (é a própria coluna do diálogo): nada muda", () => {
    expect(keys(opcoesDoPodeIrPara(opcoes, { fluxo: [], reqs: {}, marcadas: [] }))).toEqual(keys(opcoes));
    const doDialogoDaEntrada = BOARD_CORVO.filter((c) => c.key !== "entrada");
    expect(keys(opcoesDoPodeIrPara(doDialogoDaEntrada, { fluxo: FLUXO, reqs: {}, marcadas: [] }))).toEqual(keys(doDialogoDaEntrada));
  });

  it("mesmo valor que o corvo usa: a caixa some exatamente quando `destinosDoCorvo` nunca a lista (sem e com requisito próprio; chave desligada, a de `podeEntrarHoje`)", () => {
    const sugerida = (reqs: Record<string, string[]>, status: string) => {
      const cfg = cfgCorvo({ kanban_automatico: false, kanban_requisitos: reqs });
      const d = destinosDoCorvo({ modelo: modeloDoCaso({ cfg: {}, status }), cfg, cond: {}, statusEfetivo: status });
      return [...d.seguir, ...d.manuais].some((x) => x.key === "entrada");
    };
    for (const [reqs, status] of [[{}, "stand_by"], [{ a: ["categoria_definida"] }, "c"], [{}, "d"]] as const) {
      const oferecida = keys(opcoesDoPodeIrPara(opcoes, { fluxo: FLUXO, reqs, marcadas: [] })).includes("entrada");
      expect(oferecida, JSON.stringify(reqs)).toBe(false);
      expect(sugerida(reqs, status), JSON.stringify(reqs)).toBe(false);
    }
    // com requisito próprio: oferecida E sugerida (card parado numa coluna manual, que sugere todas as outras)
    const comReq = { entrada: ["categoria_definida"] };
    expect(keys(opcoesDoPodeIrPara(opcoes, { fluxo: FLUXO, reqs: comReq, marcadas: [] })).includes("entrada")).toBe(true);
    expect(sugerida(comReq, "stand_by")).toBe(true);
  });

  it("uma marca antiga só na entrada: o corvo não sugere NADA daquela coluna (a lista dá zero destinos), por isso a marca precisa ficar à vista para ser desfeita", () => {
    const cfg = cfgCorvo({ kanban_automatico: false, kanban_requisitos: {} });
    const d = destinosDoCorvo({ modelo: modeloDoCaso({ cfg: {}, status: "c" }), cfg, cond: {}, statusEfetivo: "c", transicoes: { c: ["entrada"] } });
    expect([d.seguir.length, d.manuais.length]).toEqual([0, 0]);
  });
});
