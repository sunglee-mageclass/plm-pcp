import { describe, it, expect } from "vitest";
import {
  numeroPorTipo,
  temData,
  payloadColaboradores,
  primeiroDoTipo,
  colaboradoresDoServidor,
  equipeTemPessoa,
  normalizarColaboradores,
  reconciliarIdsEquipe,
  reindexarColaboradores,
  trocarTipoLinha,
  TIPOS_COLABORADOR_FIXOS,
  TIPO_MODELISTA,
  ehLinhaModelista,
  pilotosCompletos,
  equipeCompleta,
  opcoesColaboradorDoTipo,
  type LinhaColaborador,
} from "@/lib/equipe/colaboradores";

const L = (id: string, tipo: string, over: Partial<LinhaColaborador> = {}): LinhaColaborador => ({
  id, tipo, colaborador_id: null, data: null, ordem: 0, ...over,
});

describe("temData — só piloteiro tem data (decisão 7)", () => {
  it("piloteiro sim; modelista/estilista/custom/vazio não", () => {
    expect(temData("piloteiro")).toBe(true);
    expect(temData("modelista")).toBe(false);
    expect(temData("estilista")).toBe(false);
    expect(temData("Bordadeira")).toBe(false);
    expect(temData("")).toBe(false);
    expect(temData(null)).toBe(false);
  });
  it("os 3 tipos fixos", () => {
    expect([...TIPOS_COLABORADOR_FIXOS]).toEqual(["estilista", "modelista", "piloteiro"]);
  });
});

describe("numeroPorTipo — numeração DENSA por tipo, na ordem atual", () => {
  const lista = [L("a", "piloteiro"), L("b", "modelista"), L("c", "piloteiro"), L("d", "piloteiro"), L("e", "modelista")];
  it("conta por tipo, intercalado", () => {
    expect(numeroPorTipo(lista)).toEqual({
      a: "Piloteiro 1", b: "Modelista 1", c: "Piloteiro 2", d: "Piloteiro 3", e: "Modelista 2",
    });
  });
  it("remover do meio renumera 1..N (é exibição, não slot)", () => {
    const semC = lista.filter((l) => l.id !== "c");
    const m = numeroPorTipo(semC);
    expect(m.a).toBe("Piloteiro 1");
    expect(m.d).toBe("Piloteiro 2"); // era 3
    expect(m.c).toBeUndefined();
  });
  it("reordenar muda a numeração pela posição", () => {
    const m = numeroPorTipo([lista[3], lista[0]]);
    expect(m.d).toBe("Piloteiro 1");
    expect(m.a).toBe("Piloteiro 2");
  });
  it("linha sem tipo não entra; tipo custom e rótulo customizado", () => {
    const m = numeroPorTipo([L("x", ""), L("y", "Bordadeira"), L("z", "piloteiro")], (t) => (t === "piloteiro" ? "Piloto" : t));
    expect(m.x).toBeUndefined();
    expect(m.y).toBe("Bordadeira 1");
    expect(m.z).toBe("Piloto 1");
  });
});

describe("payloadColaboradores — estado completo na ordem; vazia descartada", () => {
  it("ordem = índice; mantém a ordem da lista (não reordena por tipo)", () => {
    const p = payloadColaboradores([
      L("1", "piloteiro", { colaborador_id: "c1", data: "2026-12-20", ordem: 7 }),
      L("2", "modelista", { colaborador_id: "c2", ordem: 3 }),
    ]);
    expect(p).toEqual([
      { tipo: "piloteiro", colaborador_id: "c1", data: "2026-12-20", ordem: 0 },
      { tipo: "modelista", colaborador_id: "c2", data: null, ordem: 1 },
    ]);
  });
  it("descarta a linha sem tipo (totalmente vazia) e reindexa", () => {
    const p = payloadColaboradores([L("1", ""), L("2", "  "), L("3", "modelista", { colaborador_id: "c" })]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ tipo: "modelista", ordem: 0 });
  });
  it("linha com tipo e SEM pessoa vai (rascunho conta pelo tipo); colaborador '' vira null", () => {
    const p = payloadColaboradores([L("1", "modelista", { colaborador_id: "" })]);
    expect(p).toEqual([{ tipo: "modelista", colaborador_id: null, data: null, ordem: 0 }]);
  });
  it("data só em piloteiro: em modelista/custom é descartada mesmo se o rascunho a carrega", () => {
    const p = payloadColaboradores([
      L("1", "modelista", { colaborador_id: "c", data: "2026-12-01" }),
      L("2", "Bordadeira", { colaborador_id: "d", data: "2026-12-02" }),
      L("3", "piloteiro", { colaborador_id: "e", data: "" }),
    ]);
    expect(p.map((x) => x.data)).toEqual([null, null, null]);
  });
  it("2+ do mesmo tipo (inclusive modelista) permitido", () => {
    const p = payloadColaboradores([L("1", "modelista", { colaborador_id: "a" }), L("2", "modelista", { colaborador_id: "b" })]);
    expect(p.map((x) => x.colaborador_id)).toEqual(["a", "b"]);
  });
  it("null/undefined = lista vazia; não muta a entrada", () => {
    expect(payloadColaboradores(null)).toEqual([]);
    expect(payloadColaboradores(undefined)).toEqual([]);
    const ent = [L("1", " piloteiro ", { colaborador_id: "c", data: "2026-12-20" })];
    const copia = JSON.parse(JSON.stringify(ent));
    const p = payloadColaboradores(ent);
    expect(ent).toEqual(copia);
    expect(p[0].tipo).toBe("piloteiro"); // aparado
  });
});

describe("primeiroDoTipo — mesmo critério do banco (ordem, created_at, id; só com pessoa)", () => {
  const C = (id: string, tipo: string, ordem: number, colab: string | null, created_at?: string) => ({
    id, tipo, ordem, colaborador_id: colab, created_at,
  });
  it("menor ordem vence, mesmo vindo depois", () => {
    expect(primeiroDoTipo([C("b", "modelista", 5, "B"), C("a", "modelista", 2, "A")], "modelista")?.id).toBe("a");
  });
  it("ignora rascunho sem pessoa", () => {
    expect(primeiroDoTipo([C("r", "modelista", 0, null), C("a", "modelista", 3, "A")], "modelista")?.id).toBe("a");
  });
  it("empate de ordem: created_at, depois id", () => {
    expect(primeiroDoTipo([C("z", "modelista", 1, "Z", "2026-12-02T11:00"), C("y", "modelista", 1, "Y", "2026-12-02T10:00")], "modelista")?.id).toBe("y");
    expect(primeiroDoTipo([C("b", "modelista", 1, "B"), C("a", "modelista", 1, "A")], "modelista")?.id).toBe("a");
  });
  it("sem candidato = null; separa por tipo", () => {
    expect(primeiroDoTipo([C("p", "piloteiro", 0, "P")], "modelista")).toBeNull();
    expect(primeiroDoTipo(null, "modelista")).toBeNull();
    expect(equipeTemPessoa([L("1", "modelista", { colaborador_id: "x" })], "modelista")).toBe(true);
    expect(equipeTemPessoa([L("1", "modelista")], "modelista")).toBe(false);
  });
});

describe("colaboradoresDoServidor — embed → rascunho ordenado por `ordem`", () => {
  it("ordena, normaliza data e nulos; `ordem` vira a POSIÇÃO (o legado migrado tem buracos 0,2,3)", () => {
    const l = colaboradoresDoServidor([
      { id: "b", tipo: "piloteiro", colaborador_id: "c2", data: "2026-12-20", ordem: 2 },
      { id: "a", tipo: "modelista", colaborador_id: null, data: null, ordem: 0 },
    ]);
    expect(l.map((x) => x.id)).toEqual(["a", "b"]);
    expect(l[1]).toEqual({ id: "b", tipo: "piloteiro", colaborador_id: "c2", data: "2026-12-20", ordem: 1 });
    expect(l[0].data).toBeNull();
  });
  it("data com hora vira só a data", () => {
    expect(colaboradoresDoServidor([{ id: "a", tipo: "piloteiro", data: "2026-12-20T00:00:00" , ordem: 0 }])[0].data).toBe("2026-12-20");
  });
  it("ausente/inválido = []", () => {
    expect(colaboradoresDoServidor(undefined)).toEqual([]);
    expect(colaboradoresDoServidor(null)).toEqual([]);
    expect(colaboradoresDoServidor({})).toEqual([]);
  });
});

describe("normalizarColaboradores — a lista como o servidor a guarda (base do merge após o próprio Salvar)", () => {
  it("tira a linha sem tipo, apara, zera a data fora de piloteiro e reindexa; mantém os ids", () => {
    const n = normalizarColaboradores([
      L("a", "", { ordem: 0 }),
      L("b", " modelista ", { colaborador_id: "c", data: "2026-12-01", ordem: 5 }),
      L("c", "piloteiro", { colaborador_id: "", data: "", ordem: 9 }),
    ]);
    expect(n).toEqual([
      { id: "b", tipo: "modelista", colaborador_id: "c", data: null, ordem: 0 },
      { id: "c", tipo: "piloteiro", colaborador_id: null, data: null, ordem: 1 },
    ]);
  });
  it("payload = normalizada sem id", () => {
    const l = [L("x", "piloteiro", { colaborador_id: "c", data: "2026-12-20" })];
    expect(payloadColaboradores(l)).toEqual(normalizarColaboradores(l).map(({ id: _id, ...r }) => r));
  });
});

describe("reindexarColaboradores", () => {
  it("ordem = posição; devolve a MESMA linha quando já está certa", () => {
    const a = L("a", "modelista", { ordem: 0 });
    const r = reindexarColaboradores([a, L("b", "piloteiro", { ordem: 9 })]);
    expect(r[0]).toBe(a);
    expect(r[1].ordem).toBe(1);
  });
});

describe("reconciliarIdsEquipe — o servidor recria as linhas a cada Salvar; o eco do próprio Salvar não pode parecer mudança alheia", () => {
  const base = [L("tmp1", "piloteiro", { colaborador_id: "c1", data: "2026-12-20", ordem: 0 }), L("tmp2", "modelista", { colaborador_id: "c2", ordem: 1 })];
  it("mesmo conteúdo na mesma posição herda o id da base", () => {
    const fresh = [L("S1", "piloteiro", { colaborador_id: "c1", data: "2026-12-20", ordem: 0 }), L("S2", "modelista", { colaborador_id: "c2", ordem: 1 })];
    expect(reconciliarIdsEquipe(fresh, base).map((x) => x.id)).toEqual(["tmp1", "tmp2"]);
    expect(reconciliarIdsEquipe(fresh, base)).toEqual(base);
  });
  it("conteúdo diferente (outra pessoa mudou) mantém o id do servidor", () => {
    const fresh = [L("S1", "piloteiro", { colaborador_id: "c1", data: "2026-12-21", ordem: 0 }), L("S2", "modelista", { colaborador_id: "c2", ordem: 1 })];
    expect(reconciliarIdsEquipe(fresh, base).map((x) => x.id)).toEqual(["S1", "tmp2"]);
  });
  it("linha a mais no servidor / base ausente: ids do servidor", () => {
    const fresh = [...base.map((b, i) => ({ ...b, id: `S${i}` })), L("S9", "estilista", { ordem: 2 })];
    expect(reconciliarIdsEquipe(fresh, base).map((x) => x.id)).toEqual(["tmp1", "tmp2", "S9"]);
    expect(reconciliarIdsEquipe(fresh, undefined).map((x) => x.id)).toEqual(["S0", "S1", "S9"]);
  });
});

describe("trocarTipoLinha — trocar o tipo limpa a pessoa (era do tipo anterior) e a data some fora de piloteiro", () => {
  it("modelista → piloteiro: pessoa limpa, sem data", () => {
    expect(trocarTipoLinha(L("a", "modelista", { colaborador_id: "c" }), "piloteiro")).toMatchObject({ tipo: "piloteiro", colaborador_id: null, data: null });
  });
  it("piloteiro → modelista: pessoa limpa e DATA zerada (só piloteiro tem data)", () => {
    expect(trocarTipoLinha(L("a", "piloteiro", { colaborador_id: "c", data: "2026-12-20" }), "modelista")).toMatchObject({ tipo: "modelista", colaborador_id: null, data: null });
  });
  it("piloteiro → piloteiro (mesmo tipo): é a MESMA linha, nada muda", () => {
    const l = L("a", "piloteiro", { colaborador_id: "c", data: "2026-12-20" });
    expect(trocarTipoLinha(l, "piloteiro")).toBe(l);
  });
  it("linha nova (sem tipo) → piloteiro: sem data até a pessoa informar", () => {
    expect(trocarTipoLinha(L("a", ""), "piloteiro")).toMatchObject({ tipo: "piloteiro", colaborador_id: null, data: null });
  });
});

// Seção "Modelista" (dez/2026): o modelista sai da Equipe para uma seção própria — as MESMAS linhas de `modelo_colaboradores`, só outra visão.
describe("ehLinhaModelista — a linha de tipo modelista (tipo aparado)", () => {
  it("TIPO_MODELISTA = 'modelista'; vale com espaços nas pontas; outros tipos não", () => {
    expect(TIPO_MODELISTA).toBe("modelista");
    expect(ehLinhaModelista({ tipo: "modelista" })).toBe(true);
    expect(ehLinhaModelista({ tipo: " modelista " })).toBe(true);
    expect(ehLinhaModelista({ tipo: "piloteiro" })).toBe(false);
    expect(ehLinhaModelista({ tipo: "estilista" })).toBe(false);
    expect(ehLinhaModelista({ tipo: "Modelista" })).toBe(false); // custom com outra grafia NÃO é o tipo fixo
    expect(ehLinhaModelista({ tipo: "" })).toBe(false);
  });
});

describe("pilotosCompletos — ≥1 piloteiro COM pessoa e TODA linha de piloteiro com data (a modelista não conta)", () => {
  it("1 piloteiro com pessoa e data ⇒ true", () => {
    expect(pilotosCompletos([L("a", "piloteiro", { colaborador_id: "p", data: "2026-12-20" })])).toBe(true);
  });
  it("piloteiro sem data ⇒ false; 2º piloteiro sem data ⇒ false", () => {
    expect(pilotosCompletos([L("a", "piloteiro", { colaborador_id: "p" })])).toBe(false);
    expect(pilotosCompletos([L("a", "piloteiro", { colaborador_id: "p", data: "2026-12-20" }), L("b", "piloteiro", { colaborador_id: "q" })])).toBe(false);
  });
  it("só modelista (ou lista vazia/nula) ⇒ false; piloteiro SEM pessoa ⇒ false", () => {
    expect(pilotosCompletos([L("a", "modelista", { colaborador_id: "m" })])).toBe(false);
    expect(pilotosCompletos([])).toBe(false);
    expect(pilotosCompletos(null)).toBe(false);
    expect(pilotosCompletos([L("a", "piloteiro", { data: "2026-12-20" })])).toBe(false);
  });
  it("a modelista (com ou sem pessoa) não muda o resultado", () => {
    const p = L("p", "piloteiro", { colaborador_id: "p", data: "2026-12-20" });
    expect(pilotosCompletos([p, L("m", "modelista")])).toBe(true);
    expect(pilotosCompletos([L("m", "modelista", { colaborador_id: "m" }), p])).toBe(true);
  });
});

describe("equipeCompleta — igual a antes: modelista COM pessoa E pilotosCompletos", () => {
  const p = L("p", "piloteiro", { colaborador_id: "p", data: "2026-12-20" });
  const m = L("m", "modelista", { colaborador_id: "m" });
  it("os 2 presentes ⇒ true; falta a modelista ou os pilotos ⇒ false", () => {
    expect(equipeCompleta([m, p])).toBe(true);
    expect(equipeCompleta([p])).toBe(false);
    expect(equipeCompleta([m])).toBe(false);
    expect(equipeCompleta([L("m", "modelista"), p])).toBe(false); // modelista sem pessoa
    expect(equipeCompleta([m, p, L("q", "piloteiro", { colaborador_id: "q" })])).toBe(false); // 2º piloteiro sem data
    expect(equipeCompleta(null)).toBe(false);
  });
});

describe("opcoesColaboradorDoTipo — colaboradores do TIPO da linha (+ a pessoa já escolhida, se o cadastro dela mudou de tipo ou foi removido)", () => {
  const todos = [
    { id: "c-ana", nome: "Ana", tipo: "modelista" },
    { id: "c-bia", nome: "Bia", tipo: "piloteiro" },
    { id: "c-cris", nome: "Cris", tipo: "modelista" },
  ];
  it("só os do tipo, na ordem recebida", () => {
    expect(opcoesColaboradorDoTipo(todos, "modelista", null)).toEqual([{ id: "c-ana", nome: "Ana" }, { id: "c-cris", nome: "Cris" }]);
    expect(opcoesColaboradorDoTipo(todos, "piloteiro", null)).toEqual([{ id: "c-bia", nome: "Bia" }]);
    expect(opcoesColaboradorDoTipo(todos, "estilista", null)).toEqual([]);
  });
  it("a pessoa já escolhida entra no TOPO mesmo de outro tipo (senão o Select ficaria em branco); já estando na lista, não duplica", () => {
    expect(opcoesColaboradorDoTipo(todos, "modelista", "c-bia")[0]).toEqual({ id: "c-bia", nome: "Bia" });
    expect(opcoesColaboradorDoTipo(todos, "modelista", "c-bia")).toHaveLength(3);
    expect(opcoesColaboradorDoTipo(todos, "modelista", "c-ana")).toHaveLength(2);
  });
  it("pessoa que sumiu do cadastro: '(colaborador removido)'", () => {
    expect(opcoesColaboradorDoTipo(todos, "modelista", "c-x")[0]).toEqual({ id: "c-x", nome: "(colaborador removido)" });
  });
});
