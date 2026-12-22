// Mural em Estilo & Engenharia — LEITURA dos dados (Task 3). Consultas diretas (sem RPC: D2), paginadas por `buscarTodas`; a montagem de
// `EntradaMural` é PURA (`montarEntradaMural`) e entrega o que `organizarMural` espera: card com `reprovado` já calculado, lançamentos
// (`semanas`/`datas`) já resolvidos (D20) e só as coleções do filtro.
// O "cliente falso" abaixo imita só o que a consulta usa do supabase-js (`from/select/in/is/order/range` + `await`), APLICANDO `in` e `is`
// sobre as linhas e fatiando por `range` — assim o teste vê o que a consulta realmente pediria ao banco.
import { describe, it, expect } from "vitest";
import {
  COLUNAS_MURAL, COLUNAS_PEDIDO_TROCA, buscarMural, montarEntradaMural, opcoesDeColecao,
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
    modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], ...o,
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
