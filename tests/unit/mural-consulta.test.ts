// Mural em Estilo & Engenharia — LEITURA dos dados (Task 3). Consultas diretas (sem RPC: D2), paginadas por `buscarTodas`; a montagem de
// `EntradaMural` é PURA (`montarEntradaMural`) e entrega o que `organizarMural` espera: card com `reprovado` já calculado, lançamentos
// (`semanas`/`datas`) já resolvidos (D20) e só as coleções do filtro.
// O "cliente falso" abaixo imita só o que a consulta usa do supabase-js (`from/select/in/is/order/range` + `await`), APLICANDO `in` e `is`
// sobre as linhas e fatiando por `range` — assim o teste vê o que a consulta realmente pediria ao banco.
import { describe, it, expect } from "vitest";
import {
  COLUNAS_APARENCIA, COLUNAS_ARRANJO_REFERENCIAS, COLUNAS_MURAL, COLUNAS_PEDIDO_TROCA, COLUNAS_REFERENCIA, COLUNAS_VAGA, buscarMural, montarEntradaMural, opcoesDeColecao,
  type BrutoMural, type ClienteMural, type LinhaModeloMural, type LinhaSubcolecaoMural,
} from "@/lib/mural/consulta";
import { EMBED_COLECAO } from "@/lib/colecao-rotulo";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import { pedidosPorModelo, resultadosPorModelo } from "@/lib/mural/troca";

// ───────────────────────────── cliente falso ─────────────────────────────
type Linha = Record<string, unknown>;
type Chamada = {
  tabela: string; select: string | null; filtros: Array<[string, string, unknown]>; ordens: string[]; range: [number, number] | null;
};
type Falha = { message: string; code?: string };

/** `falhaDaChamada` falha SÓ a consulta que casa (a tabela dos pedidos tem duas: pendentes e resultados; falhar a tabela inteira deixaria uma esconder a outra). */
function clienteFalso(dados: Record<string, Linha[]>, falhas: Record<string, Falha> = {}, falhaDaChamada?: (c: Chamada) => Falha | undefined) {
  const chamadas: Chamada[] = [];
  const from = (tabela: string) => {
    const c: Chamada = { tabela, select: null, filtros: [], ordens: [], range: null };
    chamadas.push(c);
    const b: any = {
      select(s: string) { c.select = s; return b; },
      in(col: string, v: unknown[]) { c.filtros.push(["in", col, v]); return b; },
      is(col: string, v: unknown) { c.filtros.push(["is", col, v]); return b; },
      eq(col: string, v: unknown) { c.filtros.push(["eq", col, v]); return b; },
      order(col: string) { c.ordens.push(col); return b; },
      range(de: number, ate: number) { c.range = [de, ate]; return b; },
      then(ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) {
        const falha = falhas[tabela] ?? falhaDaChamada?.(c);
        if (falha) return Promise.resolve({ data: null, error: falha }).then(ok, ko);
        let rows = dados[tabela] ?? [];
        for (const [op, col, v] of c.filtros) {
          rows = rows.filter((r) => (op === "in" ? (v as unknown[]).includes(r[col]) : op === "eq" ? r[col] === v : r[col] == null));
        }
        if (c.range) rows = rows.slice(c.range[0], c.range[1] + 1);
        return Promise.resolve({ data: rows, error: null }).then(ok, ko);
      },
    };
    return b;
  };
  return { cliente: { from } as ClienteMural, chamadas };
}

// ───────────────────────────── fábricas ─────────────────────────────
function modelo(o: Partial<LinhaModeloMural> & { id: string }): LinhaModeloMural {
  return {
    nome: `Peça ${o.id}`, ref: null, ref_auto: null, origem: "interno", colecao: null, colecao_id: "c1",
    colecoes: { nome: "FALL 27" }, subcolecao: "A", semana: "1", versao: 1,
    status_planejamento: "em_planejamento", status_desenvolvimento: null, status_etapa_pl: null,
    lacrado: false, lacrado_em: null, lancado: false,
    data_lancamento: null, data_lancamento_real: null, data_desenho_tecnico: null, data_aprovacao: null, data_piloto1: null,
    fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null, modelo_tecidos: [],
    ...o,
  };
}
function subcolecao(o: Partial<LinhaSubcolecaoMural> & { id: string }): LinhaSubcolecaoMural {
  return {
    colecao_id: "c1", nome: o.id, ordem: 1, semanas: [], datas_semanas: {}, data_lancamento: null, colecao_semanas: [], ...o,
  };
}
function bruto(o: Partial<BrutoMural> = {}): BrutoMural {
  return {
    colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], textos: [], subcolecoes: [], semanasSoltas: [],
    modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], vagas: [], ...o,
  };
}

// ───────────────────────────── COLUNAS_MURAL ─────────────────────────────
describe("COLUNAS_MURAL", () => {
  it("pede o embed da coleção (rótulo pelo id do OTB)", () => {
    expect(COLUNAS_MURAL).toContain("colecoes(nome)");
    expect(COLUNAS_MURAL).toContain(EMBED_COLECAO);
  });
  it("tem exatamente as colunas do desenho (e o Tecido 1 pelo embed de modelo_tecidos)", () => {
    expect(COLUNAS_MURAL).toBe(
      "id, nome, ref, ref_auto, origem, colecao, colecao_id, colecoes(nome), subcolecao, semana, versao, status_planejamento, status_desenvolvimento, " +
      "status_etapa_pl, lacrado, lacrado_em, lancado, data_lancamento, data_lancamento_real, data_desenho_tecnico, data_aprovacao, data_piloto1, " +
      "fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia, modelo_tecidos(artigo_id, numero, tipo)",
    );
  });
});

// ───────────────────────────── montarEntradaMural: cards ─────────────────────────────
describe("montarEntradaMural: cards", () => {
  it("REF = ref, senão ref_auto; texto vazio/espaços = sem REF", () => {
    const e = montarEntradaMural(bruto({
      modelos: [
        modelo({ id: "a", ref: " R-1 ", ref_auto: "AUTO-1" }),
        modelo({ id: "b", ref: null, ref_auto: " AUTO-2 " }),
        modelo({ id: "c", ref: "   ", ref_auto: "AUTO-3" }),
        modelo({ id: "d", ref: null, ref_auto: "" }),
      ],
    }), false);
    const ref = Object.fromEntries(e.cards.map((c) => [c.id, c.ref]));
    expect(ref).toEqual({ a: "R-1", b: "AUTO-2", c: "AUTO-3", d: null });
  });

  it("coleção do card: pelo id do OTB ('id:<uuid>'); sem id, pelo texto aparado ('txt:<rótulo>')", () => {
    const e = montarEntradaMural(bruto({
      textos: ["Verão 26"],
      modelos: [
        // texto antigo diferente do nome do OTB: vale o id
        modelo({ id: "a", colecao_id: "c1", colecao: "Texto velho", colecoes: { nome: "FALL 27" } }),
        modelo({ id: "b", colecao_id: null, colecao: "  Verão 26 ", colecoes: null }),
      ],
    }), false);
    expect(e.cards.map((c) => [c.id, c.colecaoChave])).toEqual([["a", "id:c1"], ["b", "txt:Verão 26"]]);
  });

  it("Tecido 1 pelo embed (tipo tecido + número 1); sem ele, null", () => {
    const e = montarEntradaMural(bruto({
      modelos: [
        modelo({ id: "a", modelo_tecidos: [{ artigo_id: "art-2", numero: 2, tipo: "tecido" }, { artigo_id: "art-1", numero: 1, tipo: "tecido" }] }),
        modelo({ id: "b", modelo_tecidos: [{ artigo_id: "art-9", numero: 1, tipo: "aviamento" }] }),
        modelo({ id: "c", modelo_tecidos: null }),
      ],
    }), false);
    expect(Object.fromEntries(e.cards.map((c) => [c.id, c.artigoTecido1]))).toEqual({ a: "art-1", b: null, c: null });
  });

  it("reprovado é calculado (dev OU planejamento, sem diferenciar maiúscula) e o card NÃO é removido aqui", () => {
    const e = montarEntradaMural(bruto({
      modelos: [
        modelo({ id: "a", status_desenvolvimento: "Reprovado" }),
        modelo({ id: "b", status_planejamento: "reprovado" }),
        modelo({ id: "c", status_desenvolvimento: "em_andamento" }),
      ],
    }), false);
    expect(e.cards.map((c) => [c.id, c.reprovado])).toEqual([["a", true], ["b", true], ["c", false]]);
    expect(e.mostrarReprovados).toBe(false);
    expect(montarEntradaMural(bruto({ modelos: [modelo({ id: "a" })] }), true).mostrarReprovados).toBe(true);
  });

  it("origem desconhecida vira interno; versão, lacre, datas e semana seguem o dado", () => {
    const e = montarEntradaMural(bruto({
      modelos: [
        modelo({ id: "a", origem: "revenda" }),
        modelo({ id: "b", origem: "importado" }),
        modelo({ id: "c", origem: "outra" }),
        modelo({
          id: "d", versao: 2, semana: " 3 ", lacrado: true, lacrado_em: "2026-12-19T08:25:27.641838+00:00", lancado: true,
          data_lancamento: "2027-02-01", data_lancamento_real: "2027-02-03",
          data_desenho_tecnico: "2026-10-01", data_aprovacao: "2026-10-05", data_piloto1: "2026-10-09",
        }),
        modelo({ id: "e", semana: "  " }),
      ],
    }), false);
    const por = Object.fromEntries(e.cards.map((c) => [c.id, c]));
    expect([por.a.origem, por.b.origem, por.c.origem]).toEqual(["revenda", "importado", "interno"]);
    expect(por.d).toMatchObject({
      versao: 2, semana: "3", lacrado: true, lancado: true,
      // `lacrado_em` é timestamptz: passa CRU (a tela formata no fuso da loja; cortar em 10 caracteres daria o dia em UTC)
      lacradoEm: "2026-12-19T08:25:27.641838+00:00",
      dataLancamento: "2027-02-01", dataLancamentoReal: "2027-02-03",
      dataDesenhoTecnico: "2026-10-01", dataAprovacao: "2026-10-05", dataPiloto1: "2026-10-09",
    });
    expect(por.e.semana).toBeNull();
  });

  it("a etapa do card (Task 16E): o kanban do Desenvolvimento e o das Etapas PL vão CRUS (a tela dá o nome da loja); vazio = null", () => {
    const e = montarEntradaMural(bruto({
      modelos: [
        modelo({ id: "a", status_desenvolvimento: " corte_piloto_1 ", status_etapa_pl: "costura" }),
        modelo({ id: "b", status_desenvolvimento: "   ", status_etapa_pl: "" }),
        modelo({ id: "c" }),
      ],
    }), false);
    const por = Object.fromEntries(e.cards.map((c) => [c.id, c]));
    expect([por.a.statusDesenvolvimento, por.a.statusEtapaPl]).toEqual(["corte_piloto_1", "costura"]);
    expect([por.b.statusDesenvolvimento, por.b.statusEtapaPl]).toEqual([null, null]);
    expect([por.c.statusDesenvolvimento, por.c.statusEtapaPl]).toEqual([null, null]);
  });

  it("fotos: as 4 fontes do card (hierarquia fica com fotoPrincipal) + as de referência em lista limpa", () => {
    const e = montarEntradaMural(bruto({
      modelos: [
        modelo({ id: "a", fotos_modelo: ["m1.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r1.jpg", " ", "r2.jpg"] }),
        modelo({ id: "b" }),
      ],
    }), false);
    expect(e.cards[0].fontesFoto).toEqual({
      fotos_modelo: ["m1.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r1.jpg", " ", "r2.jpg"],
    });
    expect(e.cards[0].fotosReferencia).toEqual(["r1.jpg", "r2.jpg"]);
    expect(e.cards[1].fotosReferencia).toEqual([]);
  });

  it("só entram cards das coleções do FILTRO (id cadastrado ou texto escolhido); outra coleção não inventa faixa", () => {
    const e = montarEntradaMural(bruto({
      textos: ["Verão 26"],
      modelos: [
        modelo({ id: "ok-id", colecao_id: "c1" }),
        modelo({ id: "fora-id", colecao_id: "c9", colecoes: { nome: "Outra" } }),
        modelo({ id: "ok-txt", colecao_id: null, colecao: "Verão 26", colecoes: null }),
        modelo({ id: "fora-txt", colecao_id: null, colecao: "Inverno 20", colecoes: null }),
        modelo({ id: "sem-colecao", colecao_id: null, colecao: null, colecoes: null }),
      ],
    }), false);
    expect(e.cards.map((c) => c.id)).toEqual(["ok-id", "ok-txt"]);
    expect(organizarMural(e).map((f) => f.nome)).toEqual(["FALL 27", "Verão 26"]);
  });

  it("não altera o bruto (ele pode ser dado de cache do TanStack Query)", () => {
    const b = bruto({ modelos: [modelo({ id: "a", fotos_referencia: ["r.jpg"] })], subcolecoes: [subcolecao({ id: "s1", semanas: [2, 1] })] });
    const antes = JSON.stringify(b);
    montarEntradaMural(b, false);
    expect(JSON.stringify(b)).toBe(antes);
  });
});

// ───────────────────────────── montarEntradaMural: estrutura da coleção ─────────────────────────────
describe("montarEntradaMural: coleções, subcoleções e lançamentos", () => {
  it("datas do lançamento: PV usa datas_semanas; orçamento usa colecao_semanas.data (D20)", () => {
    const e = montarEntradaMural(bruto({
      colecoes: [
        { id: "c1", nome: "PV 27", tipo: "poder_venda" },
        { id: "c2", nome: "ORC 27", tipo: "orcamento" },
      ],
      subcolecoes: [
        subcolecao({ id: "pv", colecao_id: "c1", semanas: [1], datas_semanas: { "1": "2027-02-18" }, data_lancamento: "2027-02-01" }),
        subcolecao({ id: "orc", colecao_id: "c2", semanas: [], colecao_semanas: [{ semana: "2", data: "2027-03-04" }] }),
      ],
    }), false);
    const pv = e.subcolecoes.find((s) => s.id === "pv")!;
    expect(pv.semanas).toEqual(["1"]);
    expect(pv.datas).toEqual({ "1": "2027-02-18" });
    expect(pv.dataPadrao).toBe("2027-02-01");
    const orc = e.subcolecoes.find((s) => s.id === "orc")!;
    expect(orc.semanas).toEqual(["2"]);
    expect(orc.datas).toEqual({ "2": "2027-03-04" });
    expect(orc.dataPadrao).toBeNull();
  });

  it("orçamento: semanas[] ∪ colecao_semanas (sem repetir, número em texto); PV NÃO recebe colecao_semanas", () => {
    const e = montarEntradaMural(bruto({
      colecoes: [
        { id: "c1", nome: "PV 27", tipo: "poder_venda" },
        { id: "c2", nome: "ORC 27", tipo: "orcamento" },
      ],
      subcolecoes: [
        subcolecao({
          id: "orc", colecao_id: "c2", semanas: [1, 2],
          colecao_semanas: [{ semana: "2", data: "2027-03-04" }, { semana: "3", data: null }, { semana: " ", data: "2027-04-01" }],
        }),
        subcolecao({ id: "pv", colecao_id: "c1", semanas: [1], colecao_semanas: [{ semana: "9", data: "2027-09-09" }] }),
      ],
    }), false);
    const orc = e.subcolecoes.find((s) => s.id === "orc")!;
    expect([...orc.semanas].sort()).toEqual(["1", "2", "3"]);
    expect(orc.datas).toEqual({ "2": "2027-03-04" });
    const pv = e.subcolecoes.find((s) => s.id === "pv")!;
    expect(pv.semanas).toEqual(["1"]);
    expect(pv.datas).toEqual({});
  });

  it("sem esta união todo card de orçamento cairia em 'fora da lista': com ela, cai no lançamento certo", () => {
    const e = montarEntradaMural(bruto({
      colecoes: [{ id: "c2", nome: "ORC 27", tipo: "orcamento" }],
      subcolecoes: [subcolecao({ id: "orc", colecao_id: "c2", nome: "A", semanas: [], colecao_semanas: [{ semana: "2", data: "2027-03-04" }] })],
      modelos: [modelo({ id: "m", colecao_id: "c2", subcolecao: "A", semana: "2" })],
    }), false);
    const painel = organizarMural(e)[0].paineis[0];
    expect(painel.blocos.map((b) => [b.semana, b.tipo, b.data])).toEqual([["2", "normal", "2027-03-04"]]);
  });

  it("colecao_semanas sem subcoleção → semanasSoltas/datasSoltas da coleção dona", () => {
    const e = montarEntradaMural(bruto({
      colecoes: [{ id: "c1", nome: "PV 27", tipo: "poder_venda" }, { id: "c2", nome: "ORC 27", tipo: "orcamento" }],
      semanasSoltas: [
        { colecao_id: "c2", semana: "1", data: "2027-05-01" },
        { colecao_id: "c2", semana: "2", data: null },
        { colecao_id: "c2", semana: "1", data: "2027-05-01" },
        { colecao_id: "cX", semana: "7", data: "2027-07-07" }, // coleção fora do filtro: ignorada
      ],
    }), false);
    const c1 = e.colecoes.find((c) => c.id === "c1")!;
    const c2 = e.colecoes.find((c) => c.id === "c2")!;
    expect(c1).toMatchObject({ semanasSoltas: [], datasSoltas: {} });
    expect(c2.semanasSoltas).toEqual(["1", "2"]);
    expect(c2.datasSoltas).toEqual({ "1": "2027-05-01" });
  });

  it("coleções do filtro: as cadastradas (por nome) e depois as só-texto, explícitas (chave txt:, id null, tipo null); tipo desconhecido = null", () => {
    const e = montarEntradaMural(bruto({
      colecoes: [
        { id: "c2", nome: "Zebra", tipo: "orcamento" },
        { id: "c1", nome: "alfa", tipo: "poder_venda" },
        { id: "c3", nome: "Beta", tipo: "estranho" },
      ],
      textos: ["Verão 26", " Verão 26 ", "", "Antiga"],
    }), false);
    expect(e.colecoes.map((c) => [c.chave, c.id, c.nome, c.tipo])).toEqual([
      ["id:c1", "c1", "alfa", "poder_venda"],
      ["id:c3", "c3", "Beta", null],
      ["id:c2", "c2", "Zebra", "orcamento"],
      ["txt:Antiga", null, "Antiga", null],
      ["txt:Verão 26", null, "Verão 26", null],
    ]);
    for (const c of e.colecoes) expect(c).toMatchObject({ semanasSoltas: expect.any(Array), datasSoltas: expect.any(Object) });
  });

  it("anoMesCadastro = anos.ano + meses.ordem: 'AAAA-MM' (mês de 1 dígito com zero), 'AAAA-00' sem mês, null sem ano", () => {
    const e = montarEntradaMural(bruto({
      colecoes: [
        { id: "c1", nome: "A", tipo: "poder_venda", anos: { ano: "2027" }, meses: { ordem: 3 } },
        { id: "c2", nome: "B", tipo: "poder_venda", anos: { ano: "2027" }, meses: { ordem: 12 } },
        { id: "c3", nome: "C", tipo: "poder_venda", anos: { ano: "2027" }, meses: null },
        { id: "c4", nome: "D", tipo: "poder_venda", anos: null, meses: { ordem: 5 } },
        { id: "c5", nome: "E", tipo: "poder_venda" },                                          // sem embed nenhum
        { id: "c6", nome: "F", tipo: "poder_venda", anos: { ano: " 2026 " }, meses: [{ ordem: 7 }] },   // ano aparado; embed em lista
        { id: "c7", nome: "G", tipo: "poder_venda", anos: { ano: "FW27" }, meses: { ordem: 2 } },       // ano que não é AAAA → sem ano
        { id: "c8", nome: "H", tipo: "poder_venda", anos: { ano: "2027" }, meses: { ordem: 13 } },      // mês fora de 1..12 → sem mês
        { id: "c9", nome: "I", tipo: "poder_venda", anos: { ano: 2028 as unknown as string }, meses: { ordem: 1 } },   // ano numérico
      ],
      textos: ["Verão 26"],
    }), false);
    expect(Object.fromEntries(e.colecoes.map((c) => [c.nome, c.anoMesCadastro]))).toEqual({
      A: "2027-03", B: "2027-12", C: "2027-00", D: null, E: null, F: "2026-07", G: null, H: "2027-00", I: "2028-01", "Verão 26": null,
    });
  });

  it("subcoleção de coleção fora do filtro é ignorada; ordem e nome seguem o cadastro", () => {
    const e = montarEntradaMural(bruto({
      subcolecoes: [
        subcolecao({ id: "s1", colecao_id: "c1", nome: "Cápsula", ordem: 3 }),
        subcolecao({ id: "s2", colecao_id: "c9", nome: "Alheia" }),
        subcolecao({ id: "s3", colecao_id: "c1", nome: "Sem ordem", ordem: null }),
      ],
    }), false);
    expect(e.subcolecoes.map((s) => [s.id, s.colecaoId, s.nome, s.ordem])).toEqual([["s1", "c1", "Cápsula", 3], ["s3", "c1", "Sem ordem", 0]]);
  });

  it("artigos viram mapa id → nome (nome vazio não entra); lançamentos e vagas: vagas vazias nesta parte", () => {
    const lancamentos = [{ id: "l1", numero: 1, nome: "Verão" }];
    const e = montarEntradaMural(bruto({
      artigos: [{ id: "art-1", nome: "Algodão" }, { id: "art-2", nome: "  " }, { id: "art-3", nome: null }],
      lancamentos,
    }), false);
    expect(e.artigos).toEqual({ "art-1": "Algodão" });
    expect(e.lancamentos).toEqual(lancamentos);
    expect(e.vagas).toEqual([]);
  });
});

// ───────────────────────────── buscarMural ─────────────────────────────
const FILTRO = { colecaoIds: ["c1"], textos: [] as string[] };

describe("buscarMural", () => {
  it("mais de 1.000 cards: junta todas as páginas (1000 + 1000 + 250)", async () => {
    const modelos = Array.from({ length: 2250 }, (_, i) => modelo({ id: `m${i}`, colecao_id: "c1" }) as unknown as Linha);
    const { cliente, chamadas } = clienteFalso({ colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], modelos });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.modelos.length).toBe(2250);
    expect(new Set(r.modelos.map((m) => m.id)).size).toBe(2250);
    const paginas = chamadas.filter((c) => c.tabela === "modelos").map((c) => c.range);
    expect(paginas).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("coleções: o select pede o ano e o mês do cadastro (embed por FK) e devolve as linhas como vieram", async () => {
    const linha = { id: "c1", nome: "FALL 27", tipo: "poder_venda", anos: { ano: "2027" }, meses: { ordem: 3 } };
    const { cliente, chamadas } = clienteFalso({ colecoes: [linha] });
    const r = await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "colecoes")!;
    expect(q.select).toBe("id, nome, tipo, anos(ano), meses(ordem)");
    expect(q.filtros).toEqual([["in", "id", ["c1"]]]);
    expect(q.ordens.at(-1)).toBe("id");
    expect(r.colecoes).toEqual([linha]);
    expect(montarEntradaMural(r, false).colecoes[0].anoMesCadastro).toBe("2027-03");
  });

  it("modelos: select = COLUNAS_MURAL, filtro por colecao_id e ORDEM estável por id (paginação)", async () => {
    const { cliente, chamadas } = clienteFalso({ colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }] });
    await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "modelos")!;
    expect(q.select).toBe(COLUNAS_MURAL);
    expect(q.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    expect(q.ordens.at(-1)).toBe("id");
    // toda consulta paginada tem ordem estável terminando em id
    for (const c of chamadas.filter((x) => x.range)) expect(c.ordens.at(-1), c.tabela).toBe("id");
  });

  it("lê as coleções, as subcoleções (com o embed colecao_semanas), as semanas soltas, os tecidos usados e os lançamentos", async () => {
    const { cliente, chamadas } = clienteFalso({
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "orcamento" }],
      colecao_subcolecoes: [{ id: "s1", colecao_id: "c1", nome: "A", ordem: 1, semanas: [], datas_semanas: {}, data_lancamento: null, colecao_semanas: [{ semana: "1", data: "2027-01-01" }] }],
      colecao_semanas: [
        { id: "w1", colecao_id: "c1", subcolecao_id: null, semana: "1", data: "2027-05-01" },
        { id: "w2", colecao_id: "c1", subcolecao_id: "s1", semana: "1", data: "2027-01-01" },
      ],
      modelos: [
        modelo({ id: "m1", modelo_tecidos: [{ artigo_id: "art-1", numero: 1, tipo: "tecido" }] }),
        modelo({ id: "m2", modelo_tecidos: [{ artigo_id: "art-1", numero: 1, tipo: "tecido" }] }),
        modelo({ id: "m3", modelo_tecidos: [{ artigo_id: "art-2", numero: 1, tipo: "tecido" }] }),
      ] as unknown as Linha[],
      artigos: [{ id: "art-1", nome: "Algodão" }, { id: "art-2", nome: "Viscose" }, { id: "art-3", nome: "Não usado" }],
      lancamento_opcoes: [{ id: "l2", numero: 2, nome: "Outono" }, { id: "l1", numero: 1, nome: "Verão" }],
    });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.colecoes).toEqual([{ id: "c1", nome: "FALL 27", tipo: "orcamento" }]);
    expect(r.subcolecoes.map((s) => s.id)).toEqual(["s1"]);
    expect(r.semanasSoltas.map((w) => w.semana)).toEqual(["1"]);          // só subcolecao_id nulo
    expect(r.semanasSoltas[0]).toMatchObject({ colecao_id: "c1", data: "2027-05-01" });
    expect(r.artigos.map((a) => a.id).sort()).toEqual(["art-1", "art-2"]); // só os usados
    expect(r.lancamentos.map((l) => [l.numero, l.nome])).toEqual([[1, "Verão"], [2, "Outono"]]);
    expect(r.textos).toEqual([]);

    const sub = chamadas.find((c) => c.tabela === "colecao_subcolecoes")!;
    expect(sub.select).toContain("colecao_semanas(semana, data)");
    expect(sub.select).toContain("datas_semanas");
    expect(sub.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    const soltas = chamadas.find((c) => c.tabela === "colecao_semanas")!;
    expect(soltas.filtros).toEqual([["in", "colecao_id", ["c1"]], ["is", "subcolecao_id", null]]);
    const art = chamadas.find((c) => c.tabela === "artigos")!;
    expect(art.filtros).toEqual([["in", "id", ["art-1", "art-2"]]]);
  });

  it("não consulta artigos quando nenhum card usa tecido (nunca .in com lista vazia)", async () => {
    const { cliente, chamadas } = clienteFalso({ colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], modelos: [modelo({ id: "m1" }) as unknown as Linha] });
    const r = await buscarMural(cliente, FILTRO);
    expect(chamadas.some((c) => c.tabela === "artigos")).toBe(false);
    expect(r.artigos).toEqual([]);
    for (const c of chamadas) for (const [op, , v] of c.filtros) if (op === "in") expect((v as unknown[]).length).toBeGreaterThan(0);
  });

  it("muitos tecidos: pede os artigos em blocos (URL curta) e junta tudo", async () => {
    const modelos = Array.from({ length: 250 }, (_, i) =>
      modelo({ id: `m${i}`, modelo_tecidos: [{ artigo_id: `art-${i}`, numero: 1, tipo: "tecido" }] }) as unknown as Linha);
    const artigos = Array.from({ length: 250 }, (_, i) => ({ id: `art-${i}`, nome: `Tecido ${i}` }));
    const { cliente, chamadas } = clienteFalso({ colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], modelos, artigos });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.artigos.length).toBe(250);
    const blocos = chamadas.filter((c) => c.tabela === "artigos");
    expect(blocos.length).toBeGreaterThan(1);
    for (const b of blocos) expect((b.filtros[0][2] as unknown[]).length).toBeLessThanOrEqual(100);
  });

  it("coleção só em TEXTO: lê os cards sem colecao_id e filtra pelo RÓTULO no cliente (nunca .in na coluna colecao)", async () => {
    const { cliente, chamadas } = clienteFalso({
      colecoes: [],
      modelos: [
        modelo({ id: "t1", colecao_id: null, colecao: "  Verão 26 ", colecoes: null }),
        modelo({ id: "t2", colecao_id: null, colecao: "Inverno 20", colecoes: null }),
        modelo({ id: "t3", colecao_id: null, colecao: null, colecoes: null }),
        modelo({ id: "i1", colecao_id: "c1" }),
      ] as unknown as Linha[],
    });
    const r = await buscarMural(cliente, { colecaoIds: [], textos: ["Verão 26"] });
    expect(r.modelos.map((m) => m.id)).toEqual(["t1"]);
    expect(r.textos).toEqual(["Verão 26"]);
    const q = chamadas.filter((c) => c.tabela === "modelos");
    expect(q.length).toBe(1);
    expect(q[0].filtros).toEqual([["is", "colecao_id", null]]);
    expect(q[0].ordens.at(-1)).toBe("id");
    expect(chamadas.flatMap((c) => c.filtros).some(([, col]) => col === "colecao")).toBe(false);
  });

  it("ids + textos juntos: as duas leituras de modelos, sem repetir card", async () => {
    const { cliente } = clienteFalso({
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }],
      modelos: [
        modelo({ id: "i1", colecao_id: "c1" }),
        modelo({ id: "t1", colecao_id: null, colecao: "Verão 26", colecoes: null }),
      ] as unknown as Linha[],
    });
    const r = await buscarMural(cliente, { colecaoIds: ["c1"], textos: ["Verão 26"] });
    expect(r.modelos.map((m) => m.id).sort()).toEqual(["i1", "t1"]);
    const e = montarEntradaMural(r, false);
    expect(organizarMural(e).map((f) => f.nome)).toEqual(["FALL 27", "Verão 26"]);
  });

  it("filtro vazio: nada a ler (não manda .in com lista vazia)", async () => {
    const { cliente, chamadas } = clienteFalso({});
    const r = await buscarMural(cliente, { colecaoIds: [], textos: ["  "] });
    expect(chamadas).toEqual([]);
    expect(r).toMatchObject({ colecoes: [], modelos: [], subcolecoes: [], semanasSoltas: [], artigos: [], textos: [], pedidos: [], resultados: [] });
  });

  it("erro em qualquer consulta é lançado (não vira lista vazia)", async () => {
    const todas = clienteFalso({}, {
      colecoes: { message: "x" }, colecao_subcolecoes: { message: "x" }, colecao_semanas: { message: "x" },
      modelos: { message: "x" }, artigos: { message: "x" }, lancamento_opcoes: { message: "x" }, mural_pedidos_troca: { message: "x" },
    });
    await expect(buscarMural(todas.cliente, { colecaoIds: ["x"], textos: [] })).rejects.toBeTruthy();

    const dados = {
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }],
      modelos: [modelo({ id: "m1", modelo_tecidos: [{ artigo_id: "art-1", numero: 1, tipo: "tecido" }] }) as unknown as Linha],
      artigos: [{ id: "art-1", nome: "Algodão" }],
    };
    for (const tabela of ["colecoes", "colecao_subcolecoes", "colecao_semanas", "modelos", "artigos", "lancamento_opcoes", "mural_pedidos_troca"]) {
      const { cliente } = clienteFalso(dados, { [tabela]: { message: `falha em ${tabela}` } });
      await expect(buscarMural(cliente, FILTRO), tabela).rejects.toMatchObject({ message: `falha em ${tabela}` });
    }
    // idem na leitura dos cards só-texto
    const { cliente } = clienteFalso({}, { modelos: { message: "falha texto" } });
    await expect(buscarMural(cliente, { colecaoIds: [], textos: ["Verão 26"] })).rejects.toMatchObject({ message: "falha texto" });
  });

  it("pedidos de troca: lê só os PENDENTES da loja inteira (não só das coleções do filtro), ordem estável por id, e devolve por modelo_id", async () => {
    const linha = (id: string, modelo: string, status: string, over: Record<string, unknown> = {}) => ({
      id, modelo_id: modelo, de_colecao_nome: "FALL 27", de_subcolecao_nome: "A", de_semana: "1",
      para_colecao_id: "c1", para_colecao_nome: "FALL 27", para_subcolecao_id: "sB", para_subcolecao_nome: "B", para_semana: "2",
      motivo: null, status, pedido_por: "u1", pedido_por_nome: "Ana", pedido_em: "2026-12-22T10:00:00+00:00",
      decidido_por_nome: null, decidido_em: null, motivo_decisao: null, ...over,
    });
    const { cliente, chamadas } = clienteFalso({
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }],
      mural_pedidos_troca: [
        linha("p1", "k1", "pendente"),
        linha("p2", "k2", "aprovado"),
        linha("p3", "k3", "pendente", { de_colecao_nome: "OUTRA COLEÇÃO" }),   // card de coleção que o filtro não tem: o pedido vem do mesmo jeito
        linha("p4", "k4", "cancelado"), linha("p5", "k5", "recusado"),
      ],
    });
    const r = await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "mural_pedidos_troca")!;
    expect(q.select).toBe(COLUNAS_PEDIDO_TROCA);
    expect(q.filtros).toEqual([["eq", "status", "pendente"]]);   // sem filtro de coleção: "todas da loja"
    expect(q.ordens.at(-1)).toBe("id");
    expect(q.range).toEqual([0, 999]);
    expect(r.pedidos.map((p) => p.id)).toEqual(["p1", "p3"]);
    const porModelo = pedidosPorModelo(r.pedidos);
    expect(Object.keys(porModelo)).toEqual(["k1", "k3"]);
    expect(porModelo.k1).toMatchObject({ id: "p1", modeloId: "k1", status: "pendente", pedidoPorNome: "Ana", para: { colecaoId: "c1", subcolecaoId: "sB", semana: "2" } });
    expect(porModelo.k3.de.colecao).toBe("OUTRA COLEÇÃO");
  });

  it("pedidos de troca: o select traz os nomes das colunas do próprio pedido (sem embed), e sem pedido o quadro vem com lista vazia", async () => {
    expect(COLUNAS_PEDIDO_TROCA).toBe(
      "id, modelo_id, de_colecao_nome, de_subcolecao_nome, de_semana, para_colecao_id, para_colecao_nome, para_subcolecao_id, para_subcolecao_nome, para_semana, " +
      "motivo, status, pedido_por, pedido_por_nome, pedido_em, decidido_por_nome, decidido_em, motivo_decisao, visto_em, visto_por_nome",
    );
    const { cliente } = clienteFalso({ colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }] });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.pedidos).toEqual([]);
    expect(r.resultados).toEqual([]);
  });

  describe("resultados de troca ainda NÃO confirmados (Task 16C)", () => {
    const linha = (id: string, modelo: string, status: string, over: Record<string, unknown> = {}) => ({
      id, modelo_id: modelo, de_colecao_nome: "FALL 27", de_subcolecao_nome: "A", de_semana: "1",
      para_colecao_id: "c1", para_colecao_nome: "FALL 27", para_subcolecao_id: "sB", para_subcolecao_nome: "B", para_semana: "2",
      motivo: null, status, pedido_por: "u1", pedido_por_nome: "Ana", pedido_em: "2026-12-22T10:00:00+00:00",
      decidido_por_nome: "Bia", decidido_em: "2026-12-22T11:00:00+00:00", motivo_decisao: null, visto_em: null, visto_por_nome: null, ...over,
    });
    const COLECOES = [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }];

    it("lê os pendentes E os resultados não confirmados: aprovado e recusado com visto_em nulo; o já confirmado, o pendente e o cancelado ficam de fora dos resultados", async () => {
      const { cliente, chamadas } = clienteFalso({
        colecoes: COLECOES,
        mural_pedidos_troca: [
          linha("p1", "k1", "pendente"),
          linha("p2", "k2", "aprovado"),
          linha("p3", "k3", "recusado", { motivo_decisao: "fora do prazo", pedido_em: "2026-12-22T09:00:00+00:00" }),
          linha("p4", "k4", "aprovado", { visto_em: "2026-12-22T12:00:00+00:00", visto_por_nome: "Ana" }),   // já confirmado
          linha("p5", "k5", "cancelado"),
        ],
      });
      const r = await buscarMural(cliente, FILTRO);
      expect(r.pedidos.map((p) => p.id)).toEqual(["p1"]);
      expect(r.resultados.map((p) => [p.id, p.status])).toEqual([["p2", "aprovado"], ["p3", "recusado"]]);
      expect(r.resultados[1]).toMatchObject({ modeloId: "k3", motivoDecisao: "fora do prazo", decididoPorNome: "Bia", vistoEm: null, vistoPorNome: null });
      // duas consultas à tabela, a dos pendentes primeiro e a dos resultados com os filtros certos (loja inteira: nenhum filtro de coleção)
      const q = chamadas.filter((c) => c.tabela === "mural_pedidos_troca");
      expect(q).toHaveLength(2);
      expect(q[1].select).toBe(COLUNAS_PEDIDO_TROCA);
      expect(q[1].filtros).toEqual([["in", "status", ["aprovado", "recusado"]], ["is", "visto_em", null]]);
      expect(q[0].ordens).toEqual(["pedido_em", "id"]);   // a ordem das duas consultas: do mais antigo ao mais recente (o painel inverte para "mais recente primeiro")
      expect(q[1].ordens).toEqual(["pedido_em", "id"]);
      expect(q[1].range).toEqual([0, 999]);
    });

    it("os resultados por card (`resultadosPorModelo`): a lista inteira de cada card, do mais recente ao mais antigo (a consulta entrega do mais antigo ao mais recente)", async () => {
      const { cliente } = clienteFalso({
        colecoes: COLECOES,
        mural_pedidos_troca: [
          linha("p1", "k1", "recusado", { pedido_em: "2026-12-20T10:00:00+00:00" }),
          linha("p2", "k1", "aprovado", { pedido_em: "2026-12-22T10:00:00+00:00" }),
        ],
      });
      const r = await buscarMural(cliente, FILTRO);
      const porModelo = resultadosPorModelo(r.resultados);
      expect(Object.keys(porModelo)).toEqual(["k1"]);
      expect(porModelo.k1.map((x) => [x.id, x.status])).toEqual([["p2", "aprovado"], ["p1", "recusado"]]);
    });

    it("o erro da leitura dos RESULTADOS sobe (erro de carga; nunca o quadro sem as cores, calado), mesmo com a dos pendentes boa", async () => {
      const { cliente } = clienteFalso(
        { colecoes: COLECOES, mural_pedidos_troca: [linha("p1", "k1", "pendente")] }, {},
        (c) => (c.tabela === "mural_pedidos_troca" && c.filtros.some(([, col]) => col === "visto_em") ? { message: "falha nos resultados", code: "42703" } : undefined),
      );
      await expect(buscarMural(cliente, FILTRO)).rejects.toMatchObject({ message: "falha nos resultados" });
    });

    it("o erro da leitura dos PENDENTES continua subindo com a dos resultados boa", async () => {
      const { cliente } = clienteFalso(
        { colecoes: COLECOES }, {},
        (c) => (c.tabela === "mural_pedidos_troca" && c.filtros.some(([op, col]) => op === "eq" && col === "status") ? { message: "falha nos pendentes" } : undefined),
      );
      await expect(buscarMural(cliente, FILTRO)).rejects.toMatchObject({ message: "falha nos pendentes" });
    });

    it("linha de resultado sem id sobe como erro", async () => {
      const { cliente } = clienteFalso({ colecoes: COLECOES, mural_pedidos_troca: [linha("p1", "k1", "aprovado", { id: "" })] });
      await expect(buscarMural(cliente, FILTRO)).rejects.toThrow(/sem id/);
    });
  });

  it("lancamento_opcoes ausente no banco (42P01) = padrão 1..5; outro erro sobe", async () => {
    const dados = { colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }] };
    const ausente = clienteFalso(dados, { lancamento_opcoes: { message: "relation does not exist", code: "42P01" } });
    const r = await buscarMural(ausente.cliente, FILTRO);
    expect(r.lancamentos).toEqual([...LANCAMENTOS_PADRAO]);
    const outro = clienteFalso(dados, { lancamento_opcoes: { message: "permission denied", code: "42501" } });
    await expect(buscarMural(outro.cliente, FILTRO)).rejects.toMatchObject({ code: "42501" });
  });
});

// ───────────────────────────── opcoesDeColecao ─────────────────────────────
// ───────────────────────────── vagas (Task 10; migration 20261231940000) ─────────────────────────────
describe("vagas do Mural: leitura (Task 10)", () => {
  const linhaVaga = (id: string, over: Record<string, unknown> = {}) => ({
    id, tenant_id: "t1", colecao_id: "c1", subcolecao_id: "s1", semana: "2", grupo: "novidade", artigo_id: "art-9", nome_provisorio: null,
    criado_por: "u1", criado_por_nome: "Ana", criado_em: "2026-12-22T10:00:00+00:00", ...over,
  });
  const COL = [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }];

  it("lê mural_vagas das coleções do filtro: colunas fixas, .in(colecao_id) e ordem estável (criado_em, id)", async () => {
    expect(COLUNAS_VAGA).toBe("id, colecao_id, subcolecao_id, semana, grupo, artigo_id, nome_provisorio, criado_por, criado_por_nome, criado_em");
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_vagas: [linhaVaga("v1"), linhaVaga("v2", { colecao_id: "c-outra" })] });
    const r = await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "mural_vagas")!;
    expect(q.select).toBe(COLUNAS_VAGA);
    expect(q.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    expect(q.ordens).toEqual(["criado_em", "id"]);
    expect(q.range).toEqual([0, 999]);
    expect(r.vagas).toEqual([
      { id: "v1", colecaoId: "c1", subcolecaoId: "s1", semana: "2", grupo: "novidade", artigoId: "art-9", nomeProvisorio: null, criadoPor: "u1", criadoPorNome: "Ana" },
    ]);
  });

  it("semana e nome aparados (vazio = null); subcoleção apagada (SET NULL) = null; repetição e nome provisório seguem o dado", async () => {
    const { cliente } = clienteFalso({
      colecoes: COL,
      mural_vagas: [linhaVaga("v1", { semana: "  3 ", subcolecao_id: null, grupo: "repeticao", nome_provisorio: "  Vestido longo  " }), linhaVaga("v2", { semana: "", nome_provisorio: "   " })],
    });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.vagas[0]).toMatchObject({ id: "v1", semana: "3", subcolecaoId: null, grupo: "repeticao", nomeProvisorio: "Vestido longo" });
    expect(r.vagas[1]).toMatchObject({ id: "v2", semana: null, nomeProvisorio: null });
  });

  it("o tecido da vaga entra na leitura dos artigos (a fila só com vaga mostra o nome, não 'Tecido sem nome')", async () => {
    const { cliente, chamadas } = clienteFalso({
      colecoes: COL,
      modelos: [modelo({ id: "m1", modelo_tecidos: [{ artigo_id: "art-1", numero: 1, tipo: "tecido" }] }) as unknown as Linha],
      mural_vagas: [linhaVaga("v1", { artigo_id: "art-9" }), linhaVaga("v2", { artigo_id: "art-1" })],
      artigos: [{ id: "art-1", nome: "Algodão" }, { id: "art-9", nome: "Linho" }],
    });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.artigos.map((a) => a.id).sort()).toEqual(["art-1", "art-9"]);
    expect(chamadas.find((c) => c.tabela === "artigos")!.filtros).toEqual([["in", "id", ["art-1", "art-9"]]]);
    const e = montarEntradaMural(r, false);
    expect(e.artigos).toEqual({ "art-1": "Algodão", "art-9": "Linho" });
  });

  it("só vagas, sem nenhum card: ainda pede os tecidos; sem vaga e sem card, nunca .in com lista vazia", async () => {
    const so = clienteFalso({ colecoes: COL, mural_vagas: [linhaVaga("v1")], artigos: [{ id: "art-9", nome: "Linho" }] });
    expect((await buscarMural(so.cliente, FILTRO)).artigos).toEqual([{ id: "art-9", nome: "Linho" }]);
    const nada = clienteFalso({ colecoes: COL });
    await buscarMural(nada.cliente, FILTRO);
    expect(nada.chamadas.some((c) => c.tabela === "artigos")).toBe(false);
  });

  it("coleção só em TEXTO não tem vaga (sem id para a FK): não lê mural_vagas; filtro vazio também não", async () => {
    const t = clienteFalso({ mural_vagas: [linhaVaga("v1")] });
    const r = await buscarMural(t.cliente, { colecaoIds: [], textos: ["Verão 26"] });
    expect(t.chamadas.some((c) => c.tabela === "mural_vagas")).toBe(false);
    expect(r.vagas).toEqual([]);
    const v = clienteFalso({});
    expect((await buscarMural(v.cliente, { colecaoIds: [], textos: [] })).vagas).toEqual([]);
  });

  it("mais de 1.000 vagas: junta todas as páginas", async () => {
    const vagas = Array.from({ length: 1250 }, (_, i) => linhaVaga(`v${i}`));
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_vagas: vagas, artigos: [{ id: "art-9", nome: "Linho" }] });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.vagas).toHaveLength(1250);
    expect(chamadas.filter((c) => c.tabela === "mural_vagas").map((c) => c.range)).toEqual([[0, 999], [1000, 1999]]);
  });

  it("erro na leitura das vagas SOBE (nunca vira 'sem vagas'), e linha torta também (grupo desconhecido ou sem id)", async () => {
    const f = clienteFalso({ colecoes: COL }, { mural_vagas: { message: "falha vagas" } });
    await expect(buscarMural(f.cliente, FILTRO)).rejects.toMatchObject({ message: "falha vagas" });
    for (const torta of [linhaVaga("v1", { grupo: "outro" }), linhaVaga("v1", { grupo: null }), linhaVaga("", {})]) {
      const { cliente } = clienteFalso({ colecoes: COL, mural_vagas: [torta] });
      await expect(buscarMural(cliente, FILTRO)).rejects.toThrow();
    }
  });

  it("montarEntradaMural: as vagas vão para a entrada, só as das coleções do filtro; bruto de cache antigo (sem `vagas`) = lista vazia", () => {
    const v = (id: string, colecaoId: string) => ({ id, colecaoId, subcolecaoId: null, semana: "1", grupo: "novidade" as const, artigoId: "art-9", nomeProvisorio: null, criadoPor: null, criadoPorNome: null });
    const e = montarEntradaMural(bruto({ vagas: [v("v1", "c1"), v("v2", "c-fora")] }), false);
    expect(e.vagas.map((x) => x.id)).toEqual(["v1"]);
    const antigo = { ...bruto() } as Partial<BrutoMural>;
    delete antigo.vagas;
    expect(montarEntradaMural(antigo as BrutoMural, false).vagas).toEqual([]);
  });

  it("a vaga chega à fila certa pelo organizarMural (subcoleção pelo id; sem tecido nenhum nunca: a vaga sempre tem tecido)", async () => {
    const { cliente } = clienteFalso({
      colecoes: COL,
      colecao_subcolecoes: [{ id: "s1", colecao_id: "c1", nome: "Cápsula", ordem: 1, semanas: [2], datas_semanas: {}, data_lancamento: null, colecao_semanas: [] }],
      mural_vagas: [linhaVaga("v1"), linhaVaga("v2", { grupo: "repeticao" })],
      artigos: [{ id: "art-9", nome: "Linho" }],
    });
    const faixas = organizarMural(montarEntradaMural(await buscarMural(cliente, FILTRO), false));
    const bloco = faixas[0].paineis[0].blocos[0];
    expect(bloco.novidades.filas.map((f) => [f.nome, f.vagas.map((x) => x.id)])).toEqual([["Linho", ["v1"]]]);
    expect(bloco.repeticoes.filas.map((f) => [f.nome, f.vagas.map((x) => x.id)])).toEqual([["Linho", ["v2"]]]);
  });
});

describe("fotos de referência do Mural: leitura (Task 12B)", () => {
  const linhaRef = (id: string, over: Record<string, unknown> = {}) => ({
    id, tenant_id: "t1", colecao_id: "c1", subcolecao_id: "s1", path: `loja/mural/c1/${id}.webp`, enviado_por: "u1", enviado_por_nome: "Maria",
    criado_em: "2027-01-01T10:00:00+00:00", ...over,
  });
  const linhaArranjo = (over: Record<string, unknown> = {}) => ({ id: "a1", tenant_id: "t1", colecao_id: "c1", subcolecao_id: "s1", ordem: ["x.jpg", "y.webp"], escondidas: ["z.jpg"], rev: 3, ...over });
  const COL = [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }];

  it("lê as subidas e o arranjo das coleções do filtro: colunas fixas, .in(colecao_id), ordem estável e paginada; devolve em camelCase", async () => {
    expect(COLUNAS_REFERENCIA).toBe("id, colecao_id, subcolecao_id, path, enviado_por_nome, criado_em");
    expect(COLUNAS_ARRANJO_REFERENCIAS).toBe("colecao_id, subcolecao_id, ordem, escondidas, rev");
    const { cliente, chamadas } = clienteFalso({
      colecoes: COL,
      mural_referencias: [linhaRef("r1"), linhaRef("r2", { colecao_id: "c-outra" })],
      mural_referencias_arranjo: [linhaArranjo(), linhaArranjo({ colecao_id: "c-outra" })],
    });
    const r = await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "mural_referencias")!;
    expect(q.select).toBe(COLUNAS_REFERENCIA);
    expect(q.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    expect(q.ordens).toEqual(["criado_em", "id"]);
    expect(q.range).toEqual([0, 999]);
    const a = chamadas.find((c) => c.tabela === "mural_referencias_arranjo")!;
    expect(a.select).toBe(COLUNAS_ARRANJO_REFERENCIAS);
    expect(a.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    expect(a.ordens).toEqual(["colecao_id", "id"]);
    expect(a.range).toEqual([0, 999]);
    expect(r.referencias).toEqual([{ id: "r1", colecaoId: "c1", subcolecaoId: "s1", path: "loja/mural/c1/r1.webp", enviadoPorNome: "Maria", criadoEm: "2027-01-01T10:00:00+00:00" }]);
    expect(r.arranjos).toEqual([{ colecaoId: "c1", subcolecaoId: "s1", ordem: ["x.jpg", "y.webp"], escondidas: ["z.jpg"], rev: 3 }]);
  });

  it("subcoleção nula (painel Sem subcoleção) e nome vazio = null; caminhos aparados e sem vazios; lista nula = vazia; rev em texto numérico vale", async () => {
    const { cliente } = clienteFalso({
      colecoes: COL,
      mural_referencias: [linhaRef("r1", { subcolecao_id: null, enviado_por_nome: "   " })],
      mural_referencias_arranjo: [linhaArranjo({ subcolecao_id: null, ordem: [" a.jpg ", "", "b.jpg"], escondidas: null, rev: "7" })],
    });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.referencias[0]).toMatchObject({ subcolecaoId: null, enviadoPorNome: null });
    expect(r.arranjos[0]).toEqual({ colecaoId: "c1", subcolecaoId: null, ordem: ["a.jpg", "b.jpg"], escondidas: [], rev: 7 });
  });

  it("coleção só em TEXTO não tem foto subida (sem id para a FK): não lê as duas tabelas; filtro vazio também não", async () => {
    const t = clienteFalso({ mural_referencias: [linhaRef("r1")], mural_referencias_arranjo: [linhaArranjo()] });
    const r = await buscarMural(t.cliente, { colecaoIds: [], textos: ["Verão 26"] });
    expect(t.chamadas.some((c) => c.tabela === "mural_referencias" || c.tabela === "mural_referencias_arranjo")).toBe(false);
    expect([r.referencias, r.arranjos]).toEqual([[], []]);
    const v = await buscarMural(clienteFalso({}).cliente, { colecaoIds: [], textos: [] });
    expect([v.referencias, v.arranjos]).toEqual([[], []]);
  });

  it("mais de 1.000 fotos: junta todas as páginas", async () => {
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_referencias: Array.from({ length: 1250 }, (_, i) => linhaRef(`r${i}`)) });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.referencias).toHaveLength(1250);
    expect(chamadas.filter((c) => c.tabela === "mural_referencias").map((c) => c.range)).toEqual([[0, 999], [1000, 1999]]);
  });

  it("erro em QUALQUER das duas tabelas SOBE (nunca vira 'sem fotos'); linha torta também (sem id, caminho ou data; rev sem sentido; lista torta)", async () => {
    for (const tabela of ["mural_referencias", "mural_referencias_arranjo"]) {
      const f = clienteFalso({ colecoes: COL }, { [tabela]: { message: `falha ${tabela}` } });
      await expect(buscarMural(f.cliente, FILTRO)).rejects.toMatchObject({ message: `falha ${tabela}` });
    }
    for (const torta of [linhaRef("", {}), linhaRef("r1", { path: "  " }), linhaRef("r1", { criado_em: null })]) {
      await expect(buscarMural(clienteFalso({ colecoes: COL, mural_referencias: [torta] }).cliente, FILTRO)).rejects.toThrow();
    }
    for (const torto of [linhaArranjo({ rev: 0 }), linhaArranjo({ rev: 1.5 }), linhaArranjo({ rev: null }), linhaArranjo({ rev: "x" }), linhaArranjo({ ordem: "a.jpg" }), linhaArranjo({ escondidas: [1] })]) {
      await expect(buscarMural(clienteFalso({ colecoes: COL, mural_referencias_arranjo: [torto] }).cliente, FILTRO)).rejects.toThrow();
    }
  });

  it("montarEntradaMural: colecoesComFotoSolta = só as coleções do filtro com foto subida SEM subcoleção (sem repetir, em ordem); cache antigo (sem `referencias`) = vazia", () => {
    const ref = (id: string, colecaoId: string, subcolecaoId: string | null) => ({ id, colecaoId, subcolecaoId, path: `p/${id}`, enviadoPorNome: null, criadoEm: "2027-01-01T10:00:00+00:00" });
    const b = bruto({
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }, { id: "c2", nome: "SPRING 28", tipo: "poder_venda" }],
      referencias: [ref("r1", "c2", null), ref("r2", "c1", "s1"), ref("r3", "c2", null), ref("r4", "c-fora", null), ref("r5", "c1", null)],
    });
    expect(montarEntradaMural(b, false).colecoesComFotoSolta).toEqual(["c1", "c2"]);
    expect(montarEntradaMural(bruto({ referencias: [ref("r2", "c1", "s1")] }), false).colecoesComFotoSolta).toEqual([]);
    const antigo = { ...bruto() } as Partial<BrutoMural>;
    delete antigo.referencias;
    expect(montarEntradaMural(antigo as BrutoMural, false).colecoesComFotoSolta).toEqual([]);
  });

  it("a foto subida sem subcoleção faz o painel Sem subcoleção aparecer pelo organizarMural (coleção sem peça nenhuma)", async () => {
    const { cliente } = clienteFalso({ colecoes: COL, mural_referencias: [linhaRef("r1", { subcolecao_id: null })] });
    const faixas = organizarMural(montarEntradaMural(await buscarMural(cliente, FILTRO), false));
    expect(faixas[0].paineis.map((p) => [p.tipo, p.nome])).toEqual([["sem_subcolecao", "Sem subcoleção"]]);
  });
});

describe("a aparência das coleções e subcoleções: leitura (Task 12C)", () => {
  const linha = (id: string, over: Record<string, unknown> = {}) => ({
    id, tenant_id: "t1", colecao_id: "c1", subcolecao_id: "s1", alvo: "painel", cor_fundo: "#1c2742", cor_titulo: "#ffffff", fonte_titulo: "playfair", tamanho_titulo: "G", rev: 3,
    atualizado_por: "u1", atualizado_por_nome: "Maria", atualizado_em: "2027-01-01T10:00:00+00:00", ...over,
  });
  const COL = [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }];

  it("lê a aparência das coleções do filtro: colunas fixas, .in(colecao_id), ordem estável e paginada; devolve em camelCase", async () => {
    expect(COLUNAS_APARENCIA).toBe("id, colecao_id, subcolecao_id, alvo, cor_fundo, cor_titulo, fonte_titulo, tamanho_titulo, rev");
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_aparencia: [linha("a1"), linha("a2", { colecao_id: "c-outra" })] });
    const r = await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "mural_aparencia")!;
    expect(q.select).toBe(COLUNAS_APARENCIA);
    expect(q.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    expect(q.ordens).toEqual(["colecao_id", "id"]);
    expect(q.range).toEqual([0, 999]);
    expect(r.aparencias).toEqual([{ id: "a1", colecaoId: "c1", subcolecaoId: "s1", alvo: "painel", corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G", rev: 3 }]);
  });

  it("campos vazios viram null, a faixa não tem subcoleção, a cor em maiúsculas é normalizada e o rev em texto numérico vale", async () => {
    const { cliente } = clienteFalso({
      colecoes: COL,
      mural_aparencia: [
        linha("f1", { alvo: "faixa", subcolecao_id: null, cor_fundo: null, cor_titulo: null, fonte_titulo: "bebas", tamanho_titulo: null, rev: "7" }),
        linha("p1", { subcolecao_id: null, cor_fundo: " #F5EFE6 ", cor_titulo: "#1A1A1A", fonte_titulo: null, tamanho_titulo: null }),
      ],
    });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.aparencias[0]).toEqual({ id: "f1", colecaoId: "c1", subcolecaoId: null, alvo: "faixa", corFundo: null, corTitulo: null, fonteTitulo: "bebas", tamanhoTitulo: null, rev: 7 });
    expect(r.aparencias[1]).toMatchObject({ subcolecaoId: null, alvo: "painel", corFundo: "#f5efe6", corTitulo: "#1a1a1a" });
  });

  it("coleção só em TEXTO não tem aparência (sem id para a FK): não lê a tabela; filtro vazio também não", async () => {
    const t = clienteFalso({ mural_aparencia: [linha("a1")] });
    const r = await buscarMural(t.cliente, { colecaoIds: [], textos: ["Verão 26"] });
    expect(t.chamadas.some((c) => c.tabela === "mural_aparencia")).toBe(false);
    expect(r.aparencias).toEqual([]);
    const v = await buscarMural(clienteFalso({}).cliente, { colecaoIds: [], textos: [] });
    expect(v.aparencias).toEqual([]);
  });

  it("mais de 1.000 linhas: junta todas as páginas", async () => {
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_aparencia: Array.from({ length: 1250 }, (_, i) => linha(`a${i}`)) });
    const r = await buscarMural(cliente, FILTRO);
    expect(r.aparencias).toHaveLength(1250);
    expect(chamadas.filter((c) => c.tabela === "mural_aparencia").map((c) => c.range)).toEqual([[0, 999], [1000, 1999]]);
  });

  it("erro na leitura SOBE (nunca vira 'sem aparência'); linha torta também (sem id ou alvo; versão sem sentido; valor fora da lista)", async () => {
    const f = clienteFalso({ colecoes: COL }, { mural_aparencia: { message: "falha mural_aparencia" } });
    await expect(buscarMural(f.cliente, FILTRO)).rejects.toMatchObject({ message: "falha mural_aparencia" });
    const tortas = [
      linha("", {}), linha("a1", { alvo: null }), linha("a1", { alvo: "tela" }), linha("a1", { rev: 0 }), linha("a1", { rev: 1.5 }), linha("a1", { rev: null }), linha("a1", { rev: "x" }),
      linha("a1", { cor_fundo: "azul" }), linha("a1", { cor_titulo: "#12" }), linha("a1", { fonte_titulo: "arial" }), linha("a1", { tamanho_titulo: "XL" }),
    ];
    for (const torta of tortas) await expect(buscarMural(clienteFalso({ colecoes: COL, mural_aparencia: [torta] }).cliente, FILTRO), JSON.stringify(torta)).rejects.toThrow();
  });

  it("montarEntradaMural NÃO leva a aparência (a função pura de organização não a conhece)", async () => {
    const { cliente } = clienteFalso({ colecoes: COL, mural_aparencia: [linha("a1")] });
    const b = await buscarMural(cliente, FILTRO);
    expect(b.aparencias).toHaveLength(1);
    const e = montarEntradaMural(b, false);
    expect(Object.keys(e)).not.toContain("aparencias");
    // cache de antes da aparência (sem o campo) também monta a entrada
    const antigo = { ...b } as Partial<BrutoMural>;
    delete antigo.aparencias;
    expect(() => montarEntradaMural(antigo as BrutoMural, false)).not.toThrow();
  });
});

describe("opcoesDeColecao", () => {
  it("cadastradas (por nome, com tipo) e depois as só-texto (rótulo aparado, sem repetir)", async () => {
    const { cliente, chamadas } = clienteFalso({
      colecoes: [
        { id: "c2", nome: "Zebra", tipo: "orcamento" },
        { id: "c1", nome: "alfa", tipo: "poder_venda" },
      ],
      modelos: [
        { id: "m1", colecao_id: null, colecao: " Verão 26 ", colecoes: null },
        { id: "m2", colecao_id: null, colecao: "Verão 26", colecoes: null },
        { id: "m3", colecao_id: null, colecao: "   ", colecoes: null },
        { id: "m4", colecao_id: null, colecao: null, colecoes: null },
        { id: "m5", colecao_id: "c1", colecao: "alfa", colecoes: { nome: "alfa" } },
      ],
    });
    const r = await opcoesDeColecao(cliente);
    expect(r.map((c) => [c.chave, c.id, c.nome, c.tipo])).toEqual([
      ["id:c1", "c1", "alfa", "poder_venda"],
      ["id:c2", "c2", "Zebra", "orcamento"],
      ["txt:Verão 26", null, "Verão 26", null],
    ]);
    for (const c of r) expect(c).toMatchObject({ semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });   // a lista do filtro não ordena por data
    const q = chamadas.find((c) => c.tabela === "modelos")!;
    expect(q.filtros).toEqual([["is", "colecao_id", null]]);
    expect(q.select).toContain("colecoes(nome)");
    expect(q.ordens.at(-1)).toBe("id");
  });

  it("erro em qualquer consulta é lançado", async () => {
    for (const tabela of ["colecoes", "modelos"]) {
      const { cliente } = clienteFalso({}, { [tabela]: { message: `falha em ${tabela}` } });
      await expect(opcoesDeColecao(cliente), tabela).rejects.toMatchObject({ message: `falha em ${tabela}` });
    }
  });
});
