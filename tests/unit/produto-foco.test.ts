// @vitest-environment happy-dom
// T11 — a parte PURA do foco de produto em Produto Acabado e Produto Importado (lupa dentro do Sheet + `?focoProduto=` da lista):
// itens da lupa a partir dos rascunhos, quais filtros de exibição esconderiam o card, texto do aviso, rolagem até o card
// (`#produto-card-<id>`) e resolução da subcoleção do produto. O estado e os efeitos moram nos Sheets (testes `*-lupa.test.ts`).
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  CLASSE_ANEL_FOCO,
  DURACAO_FOCO_MS,
  itensLupaDosDrafts,
  reprovadosCardDosDrafts,
  filtrosQueEscondemProduto,
  textoFiltroSolto,
  rolarAteCard,
  resolverSubDoProduto,
} from "@/lib/produto-foco";
import { produtoPassaFiltroStatus } from "@/lib/kanban-card-selo";

afterEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

const d = (over: Record<string, unknown> = {}) => ({
  id: "p1", nome: "Vestido Midi", ref: "VM10000001", subcolecao: "Verão A", statusProduto: null as string | null, modelo_id: null as string | null, ...over,
});

describe("constantes do foco", () => {
  it("o anel é o MESMO do Plan. Tecido e dura 10 s", () => {
    expect(CLASSE_ANEL_FOCO).toBe("ring-2 ring-orange-500 ring-offset-2");
    expect(DURACAO_FOCO_MS).toBe(10_000);
  });
});

describe("itensLupaDosDrafts", () => {
  it("vira ItemLupa: id, nome, REF e a subcoleção (texto); sub vazia/nula = null", () => {
    const itens = itensLupaDosDrafts([d(), d({ id: "p2", nome: "Blusa", ref: null, subcolecao: "" }), d({ id: "p3", subcolecao: null })], new Set());
    expect(itens).toEqual([
      { id: "p1", nome: "Vestido Midi", ref: "VM10000001", sub: "Verão A", reprovado: false },
      { id: "p2", nome: "Blusa", ref: null, sub: null, reprovado: false },
      { id: "p3", nome: "Vestido Midi", ref: "VM10000001", sub: null, reprovado: false },
    ]);
  });

  it("SEM card: reprovado = o `statusProduto` do próprio produto", () => {
    const itens = itensLupaDosDrafts([d({ id: "a", statusProduto: "reprovado" }), d({ id: "b", statusProduto: "pendente" }), d({ id: "c" })], new Set());
    expect(itens.map((i) => [i.id, i.reprovado])).toEqual([["a", true], ["b", false], ["c", false]]);
  });

  it("COM card: reprovado = o card está no conjunto dos reprovados (por modelo_id); o `statusProduto` velho é ignorado", () => {
    const itens = itensLupaDosDrafts(
      [
        d({ id: "a", modelo_id: "m-a" }), // card reprovado
        d({ id: "b", modelo_id: "m-b", statusProduto: "reprovado" }), // coluna velha diz reprovado, mas o card NÃO está
        d({ id: "c", modelo_id: "m-c" }),
      ],
      new Set(["m-a"]),
    );
    expect(itens.map((i) => [i.id, i.reprovado])).toEqual([["a", true], ["b", false], ["c", false]]);
  });

  it("rascunho sem id (PI local ainda sem id) não entra: não há card com âncora para focar", () => {
    const itens = itensLupaDosDrafts([d({ id: null }), d({ id: "ok" }), d({ id: undefined })], new Set());
    expect(itens.map((i) => i.id)).toEqual(["ok"]);
  });
});

describe("reprovadosCardDosDrafts", () => {
  it("só os modelo_id de produtos COM card cujo status do modelo (Dev ou Planejamento) é reprovado", () => {
    const set = reprovadosCardDosDrafts([
      d({ id: "a", modelo_id: "m-a", modeloStatusDev: "reprovado" }),
      d({ id: "b", modelo_id: "m-b", modeloStatusPlan: "reprovado" }),
      d({ id: "c", modelo_id: "m-c", modeloStatusDev: "aprovado" }),
      d({ id: "d", modelo_id: null, statusProduto: "reprovado" }), // sem card: o status é do produto, não entra neste conjunto
    ]);
    expect([...set].sort()).toEqual(["m-a", "m-b"]);
  });
});

describe("filtrosQueEscondemProduto", () => {
  it("reprovado com 'Todos menos reprovado' → esconde pelo Status", () => {
    expect(filtrosQueEscondemProduto(d({ statusProduto: "reprovado" }), { filtroStatus: "sem_reprovado" })).toEqual(["status"]);
  });
  it("com o filtro em 'Todos', ou produto que não é reprovado → nada a soltar", () => {
    expect(filtrosQueEscondemProduto(d({ statusProduto: "reprovado" }), { filtroStatus: "todos" })).toEqual([]);
    expect(filtrosQueEscondemProduto(d(), { filtroStatus: "sem_reprovado" })).toEqual([]);
  });
  it("`reprovado` informado pelo chamador vale sobre o que o produto diz", () => {
    expect(filtrosQueEscondemProduto(d(), { filtroStatus: "sem_reprovado", reprovado: true })).toEqual(["status"]);
    expect(filtrosQueEscondemProduto(d({ statusProduto: "reprovado" }), { filtroStatus: "sem_reprovado", reprovado: false })).toEqual([]);
  });
  it("COM card, vale o status do MODELO — o `statusProduto` velho não esconde", () => {
    expect(filtrosQueEscondemProduto(d({ modelo_id: "m", statusProduto: "reprovado" }), { filtroStatus: "sem_reprovado" })).toEqual([]);
    expect(filtrosQueEscondemProduto(d({ modelo_id: "m", modeloStatusDev: "reprovado" }), { filtroStatus: "sem_reprovado" })).toEqual(["status"]);
  });
  it("MESMA fonte do canvas: esconde ⇔ `produtoPassaFiltroStatus` recusa (todas as combinações)", () => {
    for (const filtroStatus of ["todos", "sem_reprovado"] as const) {
      for (const modelo_id of [null, "m"]) {
        for (const statusProduto of [null, "pendente", "reprovado"]) {
          for (const modeloStatusDev of [null, "reprovado", "aprovado"]) {
            for (const modeloStatusPlan of [null, "reprovado"]) {
              const p = d({ modelo_id, statusProduto, modeloStatusDev, modeloStatusPlan });
              const esconde = filtrosQueEscondemProduto(p, { filtroStatus }).length > 0;
              expect(esconde).toBe(!produtoPassaFiltroStatus(p as any, filtroStatus));
            }
          }
        }
      }
    }
  });
});

describe("textoFiltroSolto", () => {
  it("nomeia o filtro solto; lista vazia = sem aviso", () => {
    expect(textoFiltroSolto(["status"])).toBe("Filtro de Status solto para mostrar o card");
    expect(textoFiltroSolto([])).toBe("");
  });
});

describe("rolarAteCard", () => {
  it("acha #produto-card-<id>, rola até ele (suave, centralizado) e devolve true", () => {
    const el = document.createElement("div");
    el.id = "produto-card-abc";
    el.scrollIntoView = vi.fn();
    document.body.appendChild(el);
    expect(rolarAteCard("abc")).toBe(true);
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
  });
  it("sem elemento (card ainda não está na tela) devolve false e não quebra", () => {
    expect(rolarAteCard("nao-existe")).toBe(false);
  });
  it("chamar de novo para o mesmo card rola de novo", () => {
    const el = document.createElement("div");
    el.id = "produto-card-x";
    el.scrollIntoView = vi.fn();
    document.body.appendChild(el);
    rolarAteCard("x");
    rolarAteCard("x");
    expect(el.scrollIntoView).toHaveBeenCalledTimes(2);
  });
});

describe("resolverSubDoProduto", () => {
  const subs = [{ id: "s1", nome: "Verão A" }, { id: "s2", nome: "Verão B" }];
  it("acha o uuid da sub pelo NOME do produto", () => {
    expect(resolverSubDoProduto(subs, "Verão B")).toEqual({ id: "s2", nome: "Verão B" });
  });
  it("sem subcoleção (null/vazio) = a sub 'Sem subcoleção' (id e nome nulos)", () => {
    expect(resolverSubDoProduto(subs, null)).toEqual({ id: null, nome: null });
    expect(resolverSubDoProduto(subs, "")).toEqual({ id: null, nome: null });
  });
  it("nome que não está na lista: mantém o nome (o canvas filtra por nome) e id nulo", () => {
    expect(resolverSubDoProduto(subs, "Antiga")).toEqual({ id: null, nome: "Antiga" });
  });
});
