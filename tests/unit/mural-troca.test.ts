// Mural — Task 15: a parte PURA do pedido de troca de lançamento (`src/lib/mural/troca.ts`). Desenho § 5.3 e § 6.4; plano D31.
// O que se trava aqui: quem pode sair do lugar (`pegaDaPeca`, a mesma regra do formulário e do arrasto da Task 15B), quais blocos podem RECEBER a peça
// (`destinosDeTroca`: só o bloco `normal` de coleção cadastrada, em painel cadastrado ou "Sem subcoleção"), a comparação com o lugar de hoje (`mesmoLugar`, igual à
// do servidor: coleção pelo id, subcoleção e lançamento aparados) e a leitura da linha de `mural_pedidos_troca` (`pedidoDaLinha`).
import { describe, it, expect } from "vitest";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import { dataHoraBrLocal } from "@/lib/mural/formatar";
import {
  AVISO_PEGA, destinosDeTroca, mesmoLugar, pedidoDaLinha, pedidosPorModelo, pegaDaPeca, type DestinoTroca, type PedidoTroca,
} from "@/lib/mural/troca";
import type { BlocoMural, EntradaMural, FaixaMural, MuralCard, PainelMural } from "@/lib/mural/tipos";

// ───────────────────────── fábricas ─────────────────────────
const SEM_FILAS = { filas: [] };
const bloco = (chave: string, semana: string | null, tipo: BlocoMural["tipo"], data: string | null = null): BlocoMural => ({
  chave, semana, tipo, titulo: semana ? `Lançamento ${semana}` : "Sem lançamento", data, novidades: SEM_FILAS, repeticoes: SEM_FILAS,
});
const painel = (chave: string, tipo: PainelMural["tipo"], subcolecaoId: string | null, nome: string, blocos: BlocoMural[]): PainelMural => ({
  chave, subcolecaoId, nome, tipo, mes: null, blocos,
});

describe("pegaDaPeca", () => {
  it("lancada vence lacrada, que vence pendente", () => {
    expect(pegaDaPeca({ lacrado: true, lancado: true }, true)).toBe("lancada");
    expect(pegaDaPeca({ lacrado: true, lancado: false }, true)).toBe("lacrada");
    expect(pegaDaPeca({ lacrado: false, lancado: false }, true)).toBe("pendente");
    expect(pegaDaPeca({ lacrado: false, lancado: false }, false)).toBe("livre");
  });

  it("lançada sem lacre também é 'lancada'; só lacrada sem pedido é 'lacrada'", () => {
    expect(pegaDaPeca({ lacrado: false, lancado: true }, false)).toBe("lancada");
    expect(pegaDaPeca({ lacrado: true, lancado: false }, false)).toBe("lacrada");
  });

  it("os avisos fixos (um por motivo; 'livre' não tem aviso)", () => {
    expect(AVISO_PEGA.lancada).toBe("Peça já lançada: não dá para trocar de lançamento.");
    expect(AVISO_PEGA.lacrada).toBe("Peça lacrada: reabra o lacrado antes de pedir a troca de lançamento.");
    expect(AVISO_PEGA.pendente).toBe("Esta peça já tem um pedido de troca esperando as estilistas.");
    expect(Object.keys(AVISO_PEGA).sort()).toEqual(["lacrada", "lancada", "pendente"]);
  });
});

describe("destinosDeTroca", () => {
  const faixas: FaixaMural[] = [
    {
      chave: "id:c1", colecaoId: "c1", nome: "FALL 27",
      paineis: [
        painel("sub:sA", "cadastrada", "sA", "A", [
          bloco("sub:sA:lanc:1", "1", "normal", "2026-02-18"),
          bloco("sub:sA:lanc:9", "9", "fora_da_lista"),
          bloco("sub:sA:sem-lancamento", null, "sem_lancamento"),
        ]),
        painel("faixa:id:c1", "sem_subcolecao", null, "Sem subcoleção", [bloco("faixa:id:c1:lanc:1", "1", "normal")]),
        painel("solta:id:c1:X", "nao_cadastrada", null, "X", [bloco("solta:id:c1:X:lanc:1", "1", "normal")]),
      ],
    },
    { chave: "txt:Verão", colecaoId: null, nome: "Verão", paineis: [painel("faixa:txt:Verão", "sem_subcolecao", null, "Sem subcoleção", [bloco("faixa:txt:Verão:lanc:1", "1", "normal")])] },
  ];

  it("só bloco normal de coleção cadastrada, em painel cadastrado ou 'Sem subcoleção' (nunca texto, não cadastrada, sem lançamento nem fora da lista)", () => {
    const mapa = destinosDeTroca(faixas);
    expect([...mapa.keys()]).toEqual(["sub:sA:lanc:1", "faixa:id:c1:lanc:1"]);
    expect(mapa.get("sub:sA:lanc:1")).toMatchObject({
      blocoChave: "sub:sA:lanc:1", colecaoId: "c1", colecao: "FALL 27", subcolecaoId: "sA", subcolecao: "A", semana: "1", titulo: "Lançamento 1", data: "2026-02-18",
    });
    expect(mapa.get("faixa:id:c1:lanc:1")).toMatchObject({ colecaoId: "c1", subcolecaoId: null, subcolecao: null, semana: "1", data: null });
  });

  it("sem faixas, sem destino", () => {
    expect(destinosDeTroca([]).size).toBe(0);
  });

  it("lançamento legado fora de ^[1-9][0-9]{0,8}$ (\"A\", \"02\", \"1.5\", \"0\", 10 dígitos) NÃO é destino: o servidor o recusaria sempre", () => {
    const so = (semana: string) => destinosDeTroca([{
      chave: "id:c1", colecaoId: "c1", nome: "FALL 27",
      paineis: [painel("faixa:id:c1", "sem_subcolecao", null, "Sem subcoleção", [bloco("b", semana, "normal")])],
    }]).size;
    for (const ruim of ["A", "02", "1.5", "0", "1234567890", "-1", "1a", " 1"]) expect(so(ruim), `semana ${JSON.stringify(ruim)}`).toBe(0);
    for (const boa of ["1", "9", "10", "123456789"]) expect(so(boa), `semana ${JSON.stringify(boa)}`).toBe(1);
  });

  it("o bloco legado some dos destinos mas os vizinhos válidos ficam (mesmo painel)", () => {
    const mapa = destinosDeTroca([{
      chave: "id:c1", colecaoId: "c1", nome: "FALL 27",
      paineis: [painel("sub:sA", "cadastrada", "sA", "A", [bloco("sub:sA:lanc:A", "A", "normal"), bloco("sub:sA:lanc:2", "2", "normal"), bloco("sub:sA:lanc:02", "02", "normal")])],
    }]);
    expect([...mapa.keys()]).toEqual(["sub:sA:lanc:2"]);
  });

  it("as chaves de bloco de um quadro montado por organizarMural nao se repetem entre faixas e paineis (2 coleções, mesma subcoleção 'A', mesmo lançamento '1')", () => {
    const col = (id: string, nome: string) => ({ chave: `id:${id}`, id, nome, tipo: "poder_venda" as const, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
    const sub = (id: string, colecaoId: string) => ({ id, colecaoId, nome: "A", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-18" }, dataPadrao: null });
    const card = (id: string, chave: string): MuralCard => ({
      id, nome: id, ref: id, origem: "interno", versao: 1, colecaoChave: chave, subcolecao: "A", semana: "1", artigoTecido1: null,
      reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: null, dataLancamentoReal: null,
      dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: {}, fotosReferencia: [],
    });
    const e: EntradaMural = {
      colecoes: [col("c1", "FALL 27"), col("c2", "SPRING 27")], subcolecoes: [sub("s1", "c1"), sub("s2", "c2")],
      cards: [card("k1", "id:c1"), card("k2", "id:c2")], vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false,
    };
    const montadas = organizarMural(e);
    const todas = montadas.flatMap((f) => f.paineis.flatMap((p) => p.blocos.map((b) => b.chave)));
    expect(todas.length).toBe(4);   // 2 coleções × a subcoleção 'A' × os lançamentos 1 e 2
    expect(new Set(todas).size).toBe(todas.length);

    const mapa = destinosDeTroca(montadas);
    const normais = montadas.flatMap((f) => f.paineis.filter((p) => p.tipo !== "nao_cadastrada").flatMap((p) => p.blocos.filter((b) => b.tipo === "normal")));
    expect(mapa.size).toBe(normais.length);
    // cada destino aponta para a coleção da faixa onde o bloco está (nunca a de outra faixa com a mesma subcoleção/lançamento)
    for (const f of montadas) for (const p of f.paineis) for (const b of p.blocos) {
      const d = mapa.get(b.chave);
      if (d) expect(d.colecaoId).toBe(f.colecaoId);
    }
  });
});

describe("mesmoLugar", () => {
  const d: DestinoTroca = { blocoChave: "b", colecaoId: "c1", colecao: "FALL 27", subcolecaoId: "sA", subcolecao: "A", semana: "1", titulo: "Lançamento 1", data: null };
  const sem: DestinoTroca = { ...d, subcolecaoId: null, subcolecao: null };
  const lugar = (colecaoChave: string, subcolecao: string | null, semana: string | null) => ({ colecaoChave, subcolecao, semana });

  it("compara a coleção (pelo id), o nome da subcoleção e o lançamento", () => {
    expect(mesmoLugar(lugar("id:c1", "A", "1"), d)).toBe(true);
    expect(mesmoLugar(lugar("id:c2", "A", "1"), d)).toBe(false);
    expect(mesmoLugar(lugar("txt:FALL 27", "A", "1"), d)).toBe(false);   // coleção só em texto nunca é a cadastrada
    expect(mesmoLugar(lugar("id:c1", "B", "1"), d)).toBe(false);
    expect(mesmoLugar(lugar("id:c1", "A", "2"), d)).toBe(false);
    expect(mesmoLugar(lugar("id:c1", "A", null), d)).toBe(false);
  });

  it("apara os dois lados (o servidor usa btrim) e é sensível a maiúsculas, como o servidor", () => {
    expect(mesmoLugar(lugar("id:c1", "  A ", " 1 "), d)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "a", "1"), d)).toBe(false);
  });

  it("'Sem subcoleção' é a subcoleção vazia, nula ou só de espaços do card", () => {
    expect(mesmoLugar(lugar("id:c1", null, "1"), sem)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "", "1"), sem)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "   ", "1"), sem)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "A", "1"), sem)).toBe(false);
    expect(mesmoLugar(lugar("id:c1", null, "1"), d)).toBe(false);
  });
});

describe("pedidoDaLinha", () => {
  const linha = {
    id: "p1", modelo_id: "k1",
    de_colecao_nome: "FALL 27", de_subcolecao_nome: "A", de_semana: "1",
    para_colecao_id: "c2", para_colecao_nome: "SPRING 27", para_subcolecao_id: "sB", para_subcolecao_nome: "B", para_semana: "2",
    motivo: "cliente pediu", status: "pendente", pedido_por: "u1", pedido_por_nome: "Ana", pedido_em: "2026-12-22T10:00:00+00:00",
    decidido_por_nome: null, decidido_em: null, motivo_decisao: null,
  };

  it("lê os nomes das colunas do próprio pedido (sem embed)", () => {
    const p = pedidoDaLinha(linha);
    expect(p).toEqual<PedidoTroca>({
      id: "p1", modeloId: "k1",
      de: { colecao: "FALL 27", subcolecao: "A", semana: "1" },
      para: { colecaoId: "c2", colecao: "SPRING 27", subcolecaoId: "sB", subcolecao: "B", semana: "2" },
      motivo: "cliente pediu", status: "pendente", pedidoPor: "u1", pedidoPorNome: "Ana", pedidoEm: "2026-12-22T10:00:00+00:00",
      decididoPorNome: null, decididoEm: null, motivoDecisao: null,
    });
  });

  it("texto vazio ou só de espaços vira null; destino 'Sem subcoleção' fica com id e nome nulos", () => {
    const p = pedidoDaLinha({ ...linha, motivo: "   ", de_subcolecao_nome: "", para_subcolecao_id: null, para_subcolecao_nome: null, pedido_por_nome: "" });
    expect(p.motivo).toBeNull();
    expect(p.de.subcolecao).toBeNull();
    expect(p.para.subcolecaoId).toBeNull();
    expect(p.para.subcolecao).toBeNull();
    expect(p.pedidoPorNome).toBeNull();
  });

  it("status que o banco não conhece é erro (nunca vira 'pendente' calado)", () => {
    expect(() => pedidoDaLinha({ ...linha, status: "outro" })).toThrow();
    expect(() => pedidoDaLinha({ ...linha, status: null })).toThrow();
  });

  it("linha sem id ou sem modelo_id (texto não vazio) é linha torta e SOBE como erro — nunca vira o texto \"undefined\"", () => {
    for (const ruim of [undefined, null, "", "   ", 42, {}]) {
      expect(() => pedidoDaLinha({ ...linha, modelo_id: ruim }), `modelo_id ${JSON.stringify(ruim)}`).toThrow(/modelo_id/);
      expect(() => pedidoDaLinha({ ...linha, id: ruim }), `id ${JSON.stringify(ruim)}`).toThrow(/\bid\b/);
    }
    const { modelo_id: _m, ...semModelo } = linha;
    expect(() => pedidoDaLinha(semModelo)).toThrow(/modelo_id/);
  });

  it("pedidosPorModelo indexa por modelo_id; havendo dois do mesmo card, vale o último da lista", () => {
    const a = pedidoDaLinha(linha);
    const b = pedidoDaLinha({ ...linha, id: "p2", modelo_id: "k2" });
    const c = pedidoDaLinha({ ...linha, id: "p3" });
    expect(pedidosPorModelo([a, b])).toEqual({ k1: a, k2: b });
    expect(pedidosPorModelo([a, c]).k1.id).toBe("p3");
    expect(pedidosPorModelo([])).toEqual({});
  });

  it("modelo_id com nome de propriedade do Object não vira lixo no índice", () => {
    const p = pedidoDaLinha({ ...linha, modelo_id: "constructor" });
    const mapa = pedidosPorModelo([p]);
    expect(Object.keys(mapa)).toEqual(["constructor"]);
    expect(mapa.constructor).toBe(p);
  });
});

describe("dataHoraBrLocal", () => {
  const dois = (n: number) => String(n).padStart(2, "0");
  const emHoraLocal = (iso: string) => { const d = new Date(iso); return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`; };

  it("o instante (timestamptz) em HORA LOCAL de quem olha, dd/mm/aaaa hh:mm (nunca .slice no texto do banco)", () => {
    for (const iso of ["2026-12-22T10:05:00-03:00", "2026-12-22T23:59:00+00:00", "2026-01-01T00:00:00+00:00"]) expect(dataHoraBrLocal(iso)).toBe(emHoraLocal(iso));
  });

  it("vazio, nulo ou torto → null", () => {
    expect(dataHoraBrLocal(null)).toBeNull();
    expect(dataHoraBrLocal(undefined)).toBeNull();
    expect(dataHoraBrLocal("")).toBeNull();
    expect(dataHoraBrLocal("ontem")).toBeNull();
  });
});
