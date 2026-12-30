// Exportar dados › nível 5 "SLA por etapa" — montagem PURA (pos-f, Task 5). Sem React, sem Supabase, sem banco.
// A conta é toda de `@/lib/leadtime-sla` (a mesma do Dashboard › Leadtime); `@/lib/exportar/sla-etapas` só junta: produtos do nível 1 × itens do SLA × colunas por etapa.
// Parte 1: catálogo e chaves. Parte 2: `lerDadosSlaEtapas`. Parte 3: `montarNivelSla` (fixture do brief, ordem/colunas, nulos explícitos, paridade com o Dashboard).
import { describe, it, expect } from "vitest";
import {
  NIVEL_SLA,
  CAMPOS_SLA_ETAPA,
  chaveSlaDinamica,
  ehColunaSlaDinamica,
  ehChaveSla,
  lerDadosSlaEtapas,
  montarNivelSla,
  type DadosSlaEtapas,
} from "@/lib/exportar/sla-etapas";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import {
  resolverColunasEtapasSla,
  calcularLinhasSla,
  montarAbasLeadtimeSla,
  type EtapaSlaConfig,
  type ItemLeadtimeRaw,
} from "@/lib/leadtime-sla";

type Linha = Record<string, unknown>;

const ETAPAS: EtapaSlaConfig[] = [
  { etapa: "planejamento", tipo: "macro", label: "Planejamento", idealDias: 7 },
  { etapa: "kanban:prova", tipo: "kanban", label: "prova", idealDias: 5 },
  { etapa: "servicos", tipo: "macro", label: "Tempo em produção", idealDias: 7 },
];
const ITEM_A: ItemLeadtimeRaw = {
  modelo_id: "mA",
  ref: "R-A",
  nome: "A",
  sub1_sla: 10,
  duracoes: { planejamento: 3.2, "kanban:prova": 9.04, servicos: 12 },
};
const ITEM_B: ItemLeadtimeRaw = { modelo_id: "mB", ref: "R-B", nome: "B", origem: "revenda", duracoes: { compra: 20, servicos: 4 } };

const dadosBase = (itens: ItemLeadtimeRaw[] = [ITEM_A, ITEM_B], etapas: EtapaSlaConfig[] = ETAPAS): DadosSlaEtapas => ({
  etapas,
  kanbanOrder: undefined,
  itens,
  slaServico: "servicos",
});

const SETE = CAMPOS_SLA_ETAPA.map((c) => c.key);
const CAMPOS = ["nome", ...SETE];
const N1: Linha[] = [
  { _modelo_id: "mA", nome: "A", servico_nome: "Costura" },
  { _modelo_id: "mA", nome: "A", servico_nome: "Bordado" },
  { _modelo_id: "mB", nome: "B" },
  { _modelo_id: "mC", nome: "C" },
];
const dinamica = (etapa: string, parte: "dias" | "ideal" | "desvio") => chaveSlaDinamica(etapa, parte);

describe("catálogo e chaves do nível 5", () => {
  it("NIVEL_SLA é '5' e são 7 campos, na ordem do brief, todos só do nível 5", () => {
    expect(NIVEL_SLA).toBe("5");
    expect(CAMPOS_SLA_ETAPA.map((c) => [c.key, c.rotulo])).toEqual([
      ["sla_etapa_dias", "Dias em cada etapa"],
      ["sla_etapa_ideal", "SLA ideal de cada etapa"],
      ["sla_etapa_desvio", "Desvio de cada etapa"],
      ["sla_total_dias", "Total (dias) — todas as etapas"],
      ["sla_total_dias_com_prazo", "Total nas etapas com prazo (dias)"],
      ["sla_total_ideal", "SLA total (dias)"],
      ["sla_total_desvio", "Desvio total (dias)"],
    ]);
    for (const c of CAMPOS_SLA_ETAPA) {
      expect(c.grupo).toBe("SLA por etapa");
      expect(c.niveis).toEqual(["5"]);
      expect(c.soVariante).toBe(false);
    }
  });

  it("nenhuma chave do nível 5 repete uma do catálogo do servidor (o catálogo não é tocado aqui)", () => {
    const doServidor = new Set(CAMPOS_EXPORT.map((c) => c.key));
    for (const k of SETE) expect(doServidor.has(k), k).toBe(false);
  });

  it("chaveSlaDinamica: sla__<etapa>__<parte>, e a etapa com ':' não quebra", () => {
    expect(chaveSlaDinamica("kanban:prova", "dias")).toBe("sla__kanban:prova__dias");
    expect(chaveSlaDinamica("servicos", "ideal")).toBe("sla__servicos__ideal");
    expect(chaveSlaDinamica("compra", "desvio")).toBe("sla__compra__desvio");
  });

  it("ehColunaSlaDinamica: só 'sla__…' (dois sublinhados); as 7 do catálogo não são dinâmicas", () => {
    expect(ehColunaSlaDinamica(chaveSlaDinamica("kanban:prova", "dias"))).toBe(true);
    for (const k of SETE) expect(ehColunaSlaDinamica(k), k).toBe(false);
    expect(ehColunaSlaDinamica("nome")).toBe(false);
    expect(ehColunaSlaDinamica("sla_")).toBe(false);
  });

  it("ehChaveSla: as 7 do catálogo e as dinâmicas; nada mais", () => {
    for (const k of SETE) expect(ehChaveSla(k), k).toBe(true);
    expect(ehChaveSla(chaveSlaDinamica("planejamento", "ideal"))).toBe(true);
    expect(ehChaveSla("nome")).toBe(false);
    expect(ehChaveSla("ref_sku")).toBe(false);
    expect(ehChaveSla("sla")).toBe(false);
  });
});

describe("lerDadosSlaEtapas", () => {
  it("sem lista de itens ou de etapas = null (e lixo também)", () => {
    expect(lerDadosSlaEtapas({})).toBeNull();
    expect(lerDadosSlaEtapas(null)).toBeNull();
    expect(lerDadosSlaEtapas(undefined)).toBeNull();
    expect(lerDadosSlaEtapas("x")).toBeNull();
    expect(lerDadosSlaEtapas([])).toBeNull();
    expect(lerDadosSlaEtapas({ etapas: [] })).toBeNull();
    expect(lerDadosSlaEtapas({ itens: [] })).toBeNull();
    expect(lerDadosSlaEtapas({ etapas: {}, itens: [] })).toBeNull();
    expect(lerDadosSlaEtapas({ etapas: [], itens: "x" })).toBeNull();
  });

  it("lista vazia é válida (loja sem item não é erro); o resto passa como veio", () => {
    expect(lerDadosSlaEtapas({ etapas: [], itens: [] })).toEqual({ etapas: [], kanbanOrder: undefined, itens: [], slaServico: null });
    const ko = [{ key: "prova", label: "Prova" }];
    const d = lerDadosSlaEtapas({ etapas: ETAPAS, kanbanOrder: ko, itens: [ITEM_A], slaServico: "servicos" });
    expect(d).toEqual({ etapas: ETAPAS, kanbanOrder: ko, itens: [ITEM_A], slaServico: "servicos" });
  });

  it("slaServico que não é texto (ou é vazio) vira null; elementos que não são objeto saem das listas", () => {
    expect(lerDadosSlaEtapas({ etapas: [], itens: [], slaServico: "" })?.slaServico).toBeNull();
    expect(lerDadosSlaEtapas({ etapas: [], itens: [], slaServico: 7 })?.slaServico).toBeNull();
    expect(lerDadosSlaEtapas({ etapas: [null, ETAPAS[0]], itens: [null, "x", ITEM_A] })).toMatchObject({ etapas: [ETAPAS[0]], itens: [ITEM_A] });
  });
});

describe("montarNivelSla — fixture do brief", () => {
  it("1 linha por produto na ordem do nível 1; contas do Dashboard; compra entre o kanban e Serviços", () => {
    const r = montarNivelSla(N1, CAMPOS, dadosBase());
    expect(r.linhas.map((l) => l.nome)).toEqual(["A", "B", "C"]);

    const a = r.linhas[0];
    expect(a[chaveSlaDinamica("kanban:prova", "dias")]).toBe(9);
    expect(a[chaveSlaDinamica("kanban:prova", "ideal")]).toBe(5);
    expect(a[chaveSlaDinamica("kanban:prova", "desvio")]).toBe(4);
    expect(a[chaveSlaDinamica("servicos", "ideal")]).toBe(10); // SLA da Subcategoria 1
    expect(a[chaveSlaDinamica("servicos", "desvio")]).toBe(2);
    expect(a).toMatchObject({ sla_total_dias: 24.2, sla_total_dias_com_prazo: 24.2, sla_total_ideal: 22, sla_total_desvio: 2.2 });

    const b = r.linhas[1];
    expect(b[chaveSlaDinamica("compra", "dias")]).toBe(20);
    expect(b[chaveSlaDinamica("compra", "ideal")]).toBeNull();
    expect(b[chaveSlaDinamica("kanban:prova", "dias")]).toBeNull(); // comprado não tem kanban, como no Dashboard
    expect(b).toMatchObject({ sla_total_dias: 24, sla_total_dias_com_prazo: 4, sla_total_ideal: 7, sla_total_desvio: -3 }); // 4 − 7: a Compra (20) não tem SLA

    expect(r.linhas[2]).toMatchObject({ nome: "C", sla_total_dias: null });

    expect(r.colunasDinamicas.slice(0, 3)).toEqual(["dias", "ideal", "desvio"].map((p) => chaveSlaDinamica("planejamento", p as never)));
    expect(r.colunasDinamicas.indexOf(chaveSlaDinamica("compra", "dias"))).toBeGreaterThan(r.colunasDinamicas.indexOf(chaveSlaDinamica("kanban:prova", "desvio")));
    expect(r.colunasDinamicas.indexOf(chaveSlaDinamica("compra", "desvio"))).toBeLessThan(r.colunasDinamicas.indexOf(chaveSlaDinamica("servicos", "dias")));
    expect(r.rotulos[chaveSlaDinamica("planejamento", "ideal")]).toBe("Planejamento — SLA ideal");
  });

  it("colunas completas: etapa a etapa, 'dias, ideal, desvio' lado a lado; rótulo '<label> — dias|SLA ideal|desvio'", () => {
    const r = montarNivelSla(N1, CAMPOS, dadosBase());
    const etapas = ["planejamento", "kanban:prova", "compra", "servicos"];
    expect(r.colunasDinamicas).toEqual(etapas.flatMap((e) => (["dias", "ideal", "desvio"] as const).map((p) => dinamica(e, p))));
    expect(Object.keys(r.rotulos).sort()).toEqual([...r.colunasDinamicas].sort());
    expect(r.rotulos[dinamica("servicos", "dias")]).toBe("Tempo em produção — dias");
    expect(r.rotulos[dinamica("servicos", "desvio")]).toBe("Tempo em produção — desvio");
    expect(r.rotulos[dinamica("compra", "dias")]).toBe("Compra (OC → recebimento) — dias");
  });

  it("o nível 1 é só lido: as linhas dele não mudam e as chaves dele seguem na linha de saída", () => {
    const n1 = N1.map((l) => Object.freeze({ ...l }));
    const antes = JSON.stringify(n1);
    const r = montarNivelSla(n1, CAMPOS, dadosBase());
    expect(JSON.stringify(n1)).toBe(antes);
    expect(r.linhas[0]).toMatchObject({ _modelo_id: "mA", nome: "A", servico_nome: "Costura" }); // a 1ª linha de cada produto
    expect(r.linhas[0]).not.toBe(n1[0]);
  });

  it("a ordem das linhas é a do nível 1, não a do Dashboard (que ordena pelo maior total)", () => {
    const n1 = [{ _modelo_id: "mC", nome: "C" }, { _modelo_id: "mB", nome: "B" }, { _modelo_id: "mA", nome: "A" }];
    const r = montarNivelSla(n1, CAMPOS, dadosBase());
    expect(r.linhas.map((l) => l.nome)).toEqual(["C", "B", "A"]);
    expect(r.linhas[1]).toMatchObject({ sla_total_dias: 24 });
    expect(r.linhas[2]).toMatchObject({ sla_total_dias: 24.2 });
  });

  it("produto sem item de SLA: toda coluna dinâmica e todo total marcado existe e vale null (não undefined)", () => {
    const r = montarNivelSla(N1, CAMPOS, dadosBase());
    const c = r.linhas[2];
    expect(r.colunasDinamicas.length).toBeGreaterThan(0);
    for (const k of [...r.colunasDinamicas, "sla_total_dias", "sla_total_dias_com_prazo", "sla_total_ideal", "sla_total_desvio"]) {
      expect(Object.prototype.hasOwnProperty.call(c, k), k).toBe(true);
      expect(c[k], k).toBeNull();
    }
    expect(c.nome).toBe("C");
  });

  it("produto SEM nenhuma medição (card novo, item com duracoes vazias ou null): aparece, não quebra; dias, desvio e totais ficam null", () => {
    const itens = [ITEM_A, { modelo_id: "mD", nome: "D", duracoes: null }, { modelo_id: "mE", nome: "E", duracoes: {} }];
    const n1 = [{ _modelo_id: "mA", nome: "A" }, { _modelo_id: "mD", nome: "D" }, { _modelo_id: "mE", nome: "E" }];
    const r = montarNivelSla(n1, CAMPOS, dadosBase(itens));
    expect(r.linhas.map((l) => l.nome)).toEqual(["A", "D", "E"]);
    for (const l of r.linhas.slice(1)) {
      for (const e of ["planejamento", "kanban:prova", "servicos"]) {
        expect(l[dinamica(e, "dias")], e).toBeNull();
        expect(l[dinamica(e, "desvio")], e).toBeNull();
      }
      expect(l).toMatchObject({ sla_total_dias: null, sla_total_dias_com_prazo: null, sla_total_ideal: null, sla_total_desvio: null });
    }
    // Ruling T5-1: o "SLA ideal" CONTINUA aparecendo na etapa ainda não medida (é a meta da etapa, como no Dashboard); só dias, desvio e totais ficam vazios
    for (const l of r.linhas.slice(1)) {
      expect(l[dinamica("planejamento", "ideal")]).toBe(7);
      expect(l[dinamica("kanban:prova", "ideal")]).toBe(5);
      expect(l[dinamica("servicos", "ideal")]).toBe(7); // sem SLA da Subcategoria 1 no item: vale o ideal da etapa
    }
  });

  it("linha do nível 1 sem _modelo_id é ignorada; _modelo_id repetido conta 1 vez (mesmo com id número e item com id texto)", () => {
    const n1 = [{ nome: "sem id" }, { _modelo_id: null, nome: "nulo" }, { _modelo_id: "", nome: "vazio" }, { _modelo_id: "mA", nome: "A" }, { _modelo_id: "mA", nome: "A de novo" }];
    const r = montarNivelSla(n1, CAMPOS, dadosBase());
    expect(r.linhas.map((l) => l.nome)).toEqual(["A"]);

    const r2 = montarNivelSla([{ _modelo_id: 7, nome: "Sete" }], CAMPOS, dadosBase([{ modelo_id: "7", nome: "Sete", duracoes: { planejamento: 2 } }]));
    expect(r2.linhas[0][dinamica("planejamento", "dias")]).toBe(2);
  });

  it("nível 1 vazio: nada de linhas e nada de colunas", () => {
    const r = montarNivelSla([], CAMPOS, dadosBase());
    expect(r).toEqual({ linhas: [], colunasDinamicas: [], rotulos: {} });
  });

  it("sem `itensParaColunas` só entram os itens dos produtos do nível 1: etapa que só outro produto mediu não vira coluna", () => {
    const fora: ItemLeadtimeRaw = { modelo_id: "mZ", nome: "Z", duracoes: { cq: 3, planejamento: 1 } };
    const etapas = [...ETAPAS, { etapa: "cq", tipo: "macro", label: "CQ", idealDias: 3 }];
    const r = montarNivelSla(N1, CAMPOS, dadosBase([ITEM_A, ITEM_B, fora], etapas));
    expect(r.colunasDinamicas.some((k) => k.includes("__cq__"))).toBe(false);
  });

  it("com `itensParaColunas` (a loja inteira) as colunas são FIXAS: a mesma lista para qualquer página, e as linhas e os totais não mudam (Ruling T5-2)", () => {
    const fora: ItemLeadtimeRaw = { modelo_id: "mZ", nome: "Z", duracoes: { cq: 3, planejamento: 1 } };
    const etapas = [...ETAPAS, { etapa: "cq", tipo: "macro", label: "CQ", idealDias: 3 }];
    const dados = dadosBase([ITEM_A, ITEM_B, fora], etapas);
    const pagina1 = montarNivelSla(N1, CAMPOS, dados, dados.itens);
    const pagina2 = montarNivelSla([{ _modelo_id: "mZ", nome: "Z" }], CAMPOS, dados, dados.itens);
    expect(pagina1.colunasDinamicas).toEqual(pagina2.colunasDinamicas);
    expect(pagina1.rotulos).toEqual(pagina2.rotulos);
    // o CQ só foi medido por Z, que não está na página 1: a coluna existe, vazia, e o produto A não muda
    expect(pagina1.colunasDinamicas).toContain(dinamica("cq", "dias"));
    expect(pagina1.linhas[0][dinamica("cq", "dias")]).toBeNull();
    expect(pagina2.linhas[0][dinamica("cq", "dias")]).toBe(3);
    // os números de A são os de antes (a conta de cada produto não depende de quem está na página)
    const semParam = montarNivelSla(N1, CAMPOS, dadosBase());
    expect(pagina1.linhas[0]).toMatchObject({ sla_total_dias: 24.2, sla_total_dias_com_prazo: 24.2, sla_total_ideal: 22, sla_total_desvio: 2.2 });
    expect(pagina1.linhas[0][dinamica("kanban:prova", "desvio")]).toBe(semParam.linhas[0][dinamica("kanban:prova", "desvio")]);
  });

  it("`itensParaColunas` vazio (loja sem item) = nenhuma coluna por etapa, e o produto fica com os totais vazios", () => {
    const r = montarNivelSla(N1, CAMPOS, dadosBase(), []);
    expect(r.colunasDinamicas).toEqual([]);
    expect(r.linhas.map((l) => l.nome)).toEqual(["A", "B", "C"]);
    expect(r.linhas[0].sla_total_dias).toBeNull();
  });
});

describe("montarNivelSla — quais colunas saem (campos marcados)", () => {
  it("só 'Dias em cada etapa' marcado: só colunas __dias, e nenhum total na linha", () => {
    const r = montarNivelSla(N1, ["nome", "sla_etapa_dias"], dadosBase());
    expect(r.colunasDinamicas.length).toBe(4);
    expect(r.colunasDinamicas.every((k) => k.endsWith("__dias"))).toBe(true);
    expect(Object.keys(r.rotulos).some((k) => k.endsWith("__ideal") || k.endsWith("__desvio"))).toBe(false);
    for (const l of r.linhas) {
      expect(Object.keys(l).some((k) => k.endsWith("__ideal") || k.endsWith("__desvio"))).toBe(false);
      expect(Object.keys(l).some((k) => k.startsWith("sla_total_"))).toBe(false);
    }
    expect(r.linhas[0][dinamica("kanban:prova", "dias")]).toBe(9);
  });

  it("só 'SLA ideal' e 'Desvio' marcados: sem coluna __dias; a ordem das partes é sempre dias, ideal, desvio", () => {
    const r = montarNivelSla(N1, ["sla_etapa_desvio", "sla_etapa_ideal"], dadosBase());
    expect(r.colunasDinamicas.slice(0, 2)).toEqual([dinamica("planejamento", "ideal"), dinamica("planejamento", "desvio")]);
    expect(r.colunasDinamicas.some((k) => k.endsWith("__dias"))).toBe(false);
  });

  it("nenhum mestre marcado: sem colunas dinâmicas; só os totais marcados entram na linha", () => {
    const r = montarNivelSla(N1, ["nome", "sla_total_desvio", "sla_total_dias"], dadosBase());
    expect(r.colunasDinamicas).toEqual([]);
    expect(r.rotulos).toEqual({});
    expect(r.linhas[0]).toMatchObject({ sla_total_desvio: 2.2, sla_total_dias: 24.2 });
    expect(Object.keys(r.linhas[0]).some((k) => k === "sla_total_ideal" || k === "sla_total_dias_com_prazo" || ehColunaSlaDinamica(k))).toBe(false);
    expect(r.linhas[2]).toMatchObject({ sla_total_desvio: null, sla_total_dias: null });
  });
});

describe("montarNivelSla — onde a Compra e as etapas do comprado entram", () => {
  const etapas: EtapaSlaConfig[] = [...ETAPAS, { etapa: "cq", tipo: "macro", label: "CQ", idealDias: 3 }];
  const n1 = [
    { _modelo_id: "mI", nome: "I" },
    { _modelo_id: "mR", nome: "R" },
    { _modelo_id: "mM", nome: "M" },
  ];
  const dias = (r: { colunasDinamicas: string[] }) => r.colunasDinamicas.filter((k) => k.endsWith("__dias")).map((k) => k.slice("sla__".length, -"__dias".length));

  it("interno + revenda + importado: compra antes de Serviços; o que só o importado tem (CQ) vem depois, sem repetir a compra", () => {
    const itens: ItemLeadtimeRaw[] = [
      { modelo_id: "mI", nome: "I", duracoes: { planejamento: 1, servicos: 2 } },
      { modelo_id: "mR", nome: "R", origem: "revenda", duracoes: { compra: 5, servicos: 3 } },
      { modelo_id: "mM", nome: "M", origem: "importado", duracoes: { compra: 30, cq: 4 } },
    ];
    const r = montarNivelSla(n1, CAMPOS, dadosBase(itens, etapas));
    expect(dias(r)).toEqual(["planejamento", "compra", "servicos", "cq"]);
    expect(r.linhas[1][dinamica("compra", "dias")]).toBe(5);
    expect(r.linhas[2][dinamica("compra", "dias")]).toBe(30);
    expect(r.linhas[2][dinamica("cq", "dias")]).toBe(4);
    expect(r.linhas[2][dinamica("servicos", "dias")]).toBeNull(); // o importado não mediu Serviços: fora das colunas da origem dele
    expect(r.linhas[0][dinamica("compra", "dias")]).toBeNull(); // o interno não tem compra
  });

  it("interno só com planejamento e kanban (nenhuma coluna de produção): compra vai ao fim das do interno, e as do comprado vêm depois", () => {
    const itens: ItemLeadtimeRaw[] = [
      { modelo_id: "mI", nome: "I", duracoes: { planejamento: 1, "kanban:prova": 2 } },
      { modelo_id: "mR", nome: "R", origem: "revenda", duracoes: { compra: 5, servicos: 3 } },
    ];
    const r = montarNivelSla(n1.slice(0, 2), CAMPOS, dadosBase(itens, etapas));
    expect(dias(r)).toEqual(["planejamento", "kanban:prova", "compra", "servicos"]);
  });

  it("sem item interno nenhum: as colunas são só as do comprado, na ordem em que vieram", () => {
    const itens: ItemLeadtimeRaw[] = [{ modelo_id: "mR", nome: "R", origem: "revenda", duracoes: { servicos: 3, compra: 5 } }];
    const r = montarNivelSla([n1[1]], CAMPOS, dadosBase(itens, etapas));
    expect(dias(r)).toEqual(["compra", "servicos"]);
  });

  it("origem nula conta como interno (o mesmo filtro do Dashboard: (origem ?? 'interno') === origem)", () => {
    const itens: ItemLeadtimeRaw[] = [{ modelo_id: "mI", nome: "I", origem: null, duracoes: { planejamento: 1 } }];
    const r = montarNivelSla([n1[0]], CAMPOS, dadosBase(itens, etapas));
    expect(r.linhas[0][dinamica("planejamento", "dias")]).toBe(1);
  });
});

describe("montarNivelSla — paridade com o Dashboard (mesma fixture, origem interna)", () => {
  it("a célula '<Etapa> (dias)' e o 'Total (dias) — todas as etapas' da planilha do Dashboard são os do nível 5", () => {
    const itensInternos = [ITEM_A];
    const colunas = resolverColunasEtapasSla(ETAPAS, itensInternos, { slaServico: "servicos", kanbanOrder: undefined, origem: "interno" });
    const aba = montarAbasLeadtimeSla(colunas, calcularLinhasSla(itensInternos, colunas), []).abaProdutos.linhas;
    const cab = aba[0];
    const linhaA = aba.find((l) => l[1] === "A");
    expect(linhaA).toBeDefined();

    const r = montarNivelSla(N1, CAMPOS, dadosBase());
    const a = r.linhas[0];
    expect(colunas.length).toBe(3);
    for (const col of colunas) {
      const i = cab.indexOf(`${col.label} (dias)`);
      expect(i, col.label).toBeGreaterThan(-1);
      expect(a[chaveSlaDinamica(col.etapa, "dias")], col.etapa).toBe(linhaA![i]);
    }
    expect(a.sla_total_dias).toBe(linhaA![cab.indexOf("Total (dias) — todas as etapas")]);
  });
});
