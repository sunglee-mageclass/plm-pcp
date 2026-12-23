// Mural — Task 15: a parte PURA do pedido de troca de lançamento (`src/lib/mural/troca.ts`). Desenho § 5.3 e § 6.4; plano D31.
// O que se trava aqui: quem pode sair do lugar (`pegaDaPeca`, a mesma regra do formulário e do arrasto da Task 15B; Task 16E: a LACRADA sai do lugar, o LANÇAMENTO REAL — marca de lançada ou data real — não),
// quais lugares podem RECEBER a peça (`destinosDeTroca`: o bloco `normal` de coleção cadastrada, em painel cadastrado ou "Sem subcoleção" e, Task 16E, o "Sem lançamento" de cada subcoleção cadastrada
// e o "Sem subcoleção · Sem lançamento" de cada coleção cadastrada, mesmo sem peça lá), a comparação com o lugar de hoje (`mesmoLugar`, igual à do servidor: coleção pelo id, subcoleção e lançamento
// aparados) e a leitura da linha de `mural_pedidos_troca` (`pedidoDaLinha`).
import { describe, it, expect } from "vitest";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { AVISO_SEM_MOVER } from "@/lib/mural/permissoes";
import { chavePainel, chaveSemLancamento, organizarMural } from "@/lib/mural/organizar";
import { dataHoraBrLocal } from "@/lib/mural/formatar";
import {
  AVISO_PEGA, AVISO_SEM_DATA_NO_DESTINO, SEM_RESULTADOS, SEM_RESULTADOS_POR_MODELO, destinosDeTroca, lugarDoPedido, mensagemDecisao, mesmoLugar, mudaColecao, pedidoDaLinha, pedidosPorModelo, pegaDaPeca, resultadosDoQuadro,
  resultadosDoUsuarioPrimeiro, resultadosPorModelo,
  type DestinoTroca, type PedidoTroca,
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
  const pega = (over: { lancado?: boolean; dataLancamentoReal?: string | null }, pendente: boolean) => pegaDaPeca({ lancado: false, dataLancamentoReal: null, ...over }, pendente);

  it("a LACRADA não bloqueia mais (Task 16E, dono: 'lacrado não tem a ver'): só lançada e pedido pendente travam; lançada vence pendente", () => {
    expect(pegaDaPeca({ lacrado: true, lancado: false, dataLancamentoReal: null } as never, false)).toBe("livre");
    expect(pegaDaPeca({ lacrado: true, lancado: false, dataLancamentoReal: null } as never, true)).toBe("pendente");
    expect(pega({ lancado: true }, true)).toBe("lancada");
    expect(pega({}, true)).toBe("pendente");
    expect(pega({}, false)).toBe("livre");
  });

  it("o LANÇAMENTO REAL bloqueia: a marca de lançada OU a data real do lançamento preenchida (data só de espaços não conta)", () => {
    expect(pega({ lancado: true }, false)).toBe("lancada");
    expect(pega({ dataLancamentoReal: "2026-03-10" }, false)).toBe("lancada");
    expect(pega({ dataLancamentoReal: "2026-03-10" }, true)).toBe("lancada");   // vence o pedido pendente
    expect(pega({ dataLancamentoReal: "   " }, false)).toBe("livre");
    expect(pega({ dataLancamentoReal: "" }, false)).toBe("livre");
    expect(pega({ dataLancamentoReal: null }, false)).toBe("livre");
    expect(pegaDaPeca({ lancado: false } as never, false)).toBe("livre");       // card de antes (sem o campo): não decide como lançada
  });

  it("os avisos fixos (um por motivo; 'livre' não tem aviso; lacrada não tem mais)", () => {
    expect(AVISO_PEGA.lancada).toBe("Peça já lançada: não dá para trocar de lançamento.");
    expect(AVISO_PEGA.pendente).toBe("Esta peça já tem um pedido de troca esperando aprovação.");
    expect(AVISO_PEGA.sem_permissao).toBe(AVISO_SEM_MOVER);
    expect(Object.keys(AVISO_PEGA).sort()).toEqual(["lancada", "pendente", "sem_permissao"]);
  });

  it("SEM a opção Mover (`podeMover` falso) nenhuma peça sai do lugar e a falta da opção vence os motivos da peça; sem o 3º argumento vale `true` (o painel só monta a área para quem tem a opção)", () => {
    const livre = { lancado: false, dataLancamentoReal: null };
    expect(pegaDaPeca(livre, false, false)).toBe("sem_permissao");
    expect(pegaDaPeca(livre, true, false)).toBe("sem_permissao");
    expect(pegaDaPeca({ lancado: true, dataLancamentoReal: null }, true, false)).toBe("sem_permissao");
    expect(pegaDaPeca({ lancado: false, dataLancamentoReal: "2026-03-10" }, false, false)).toBe("sem_permissao");
    expect(pegaDaPeca(livre, false, true)).toBe("livre");
    expect(pegaDaPeca(livre, false)).toBe("livre");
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

  it("os lançamentos numerados: só o bloco normal de coleção cadastrada, em painel cadastrado ou 'Sem subcoleção' (nunca texto, não cadastrada nem fora da lista) — e, DEPOIS deles, o 'Sem lançamento' de cada painel (Task 16E)", () => {
    const mapa = destinosDeTroca(faixas);
    expect([...mapa.keys()]).toEqual(["sub:sA:lanc:1", "sub:sA:sem-lancamento", "faixa:id:c1:lanc:1", "faixa:id:c1:sem-lancamento"]);
    expect(mapa.get("sub:sA:lanc:1")).toMatchObject({
      blocoChave: "sub:sA:lanc:1", colecaoId: "c1", colecao: "FALL 27", subcolecaoId: "sA", subcolecao: "A", semana: "1", titulo: "Lançamento 1", data: "2026-02-18",
    });
    expect(mapa.get("faixa:id:c1:lanc:1")).toMatchObject({ colecaoId: "c1", subcolecaoId: null, subcolecao: null, semana: "1", data: null });
  });

  it("'Sem lançamento' da subcoleção cadastrada: a peça fica NA subcoleção, sem lançamento (semana nula, título fixo, sem data); a chave é a do bloco 'sem lançamento' do painel", () => {
    expect(destinosDeTroca(faixas).get("sub:sA:sem-lancamento")).toEqual<DestinoTroca>({
      blocoChave: "sub:sA:sem-lancamento", colecaoId: "c1", colecao: "FALL 27", subcolecaoId: "sA", subcolecao: "A", semana: null, titulo: "Sem lançamento", data: null,
    });
  });

  it("'Sem subcoleção · Sem lançamento' da coleção: a peça fica na coleção, sem subcoleção e sem lançamento (a chave é a do bloco 'sem lançamento' do painel 'Sem subcoleção')", () => {
    expect(destinosDeTroca(faixas).get("faixa:id:c1:sem-lancamento")).toEqual<DestinoTroca>({
      blocoChave: "faixa:id:c1:sem-lancamento", colecaoId: "c1", colecao: "FALL 27", subcolecaoId: null, subcolecao: null, semana: null, titulo: "Sem lançamento", data: null,
    });
  });

  it("TODA coleção cadastrada e TODA subcoleção cadastrada têm destino sem lançamento, mesmo sem peça lá (acaba a limitação D31): painel vazio, faixa sem o painel 'Sem subcoleção'", () => {
    const mapa = destinosDeTroca([
      { chave: "id:c1", colecaoId: "c1", nome: "FALL 27", paineis: [painel("sub:sA", "cadastrada", "sA", "A", []), painel("sub:sB", "cadastrada", "sB", "B", [bloco("sub:sB:lanc:2", "2", "normal")])] },
      { chave: "id:c2", colecaoId: "c2", nome: "SPRING 27", paineis: [] },
    ]);
    expect([...mapa.keys()]).toEqual(["sub:sA:sem-lancamento", "sub:sB:lanc:2", "sub:sB:sem-lancamento", "faixa:id:c1:sem-lancamento", "faixa:id:c2:sem-lancamento"]);
    expect(mapa.get("faixa:id:c2:sem-lancamento")).toMatchObject({ colecaoId: "c2", colecao: "SPRING 27", subcolecaoId: null, subcolecao: null, semana: null });
    expect(mapa.get("sub:sA:sem-lancamento")).toMatchObject({ subcolecaoId: "sA", subcolecao: "A", semana: null });
  });

  it("o painel 'Sem subcoleção' existente NÃO duplica o destino da coleção (um só 'Sem subcoleção · Sem lançamento' por coleção); a chave é a da faixa", () => {
    const mapa = destinosDeTroca([
      { chave: "id:c1", colecaoId: "c1", nome: "FALL 27", paineis: [painel("faixa:id:c1", "sem_subcolecao", null, "Sem subcoleção", [bloco("faixa:id:c1:sem-lancamento", null, "sem_lancamento")])] },
    ]);
    expect([...mapa.keys()]).toEqual(["faixa:id:c1:sem-lancamento"]);
  });

  it("painel não cadastrado, coleção só em texto e bloco fora da lista NÃO ganham destino sem lançamento (soltar ali não faz nada)", () => {
    const mapa = destinosDeTroca([
      { chave: "id:c1", colecaoId: "c1", nome: "FALL 27", paineis: [painel("solta:id:c1:X", "nao_cadastrada", null, "X", [bloco("solta:id:c1:X:lanc:1", "1", "normal"), bloco("solta:id:c1:X:sem-lancamento", null, "sem_lancamento")])] },
      { chave: "txt:Verão", colecaoId: null, nome: "Verão", paineis: [painel("faixa:txt:Verão", "sem_subcolecao", null, "Sem subcoleção", [bloco("faixa:txt:Verão:sem-lancamento", null, "sem_lancamento")])] },
    ]);
    expect([...mapa.keys()]).toEqual(["faixa:id:c1:sem-lancamento"]);   // só o da coleção cadastrada
  });

  it("chaveSemLancamento: a MESMA chave que o `organizarMural` dá ao bloco 'Sem lançamento' do painel (a tela e o quadro falam a mesma língua)", () => {
    expect(chaveSemLancamento("sub:sA")).toBe("sub:sA:sem-lancamento");
    expect(chaveSemLancamento(chavePainel("id:c1", null))).toBe("faixa:id:c1:sem-lancamento");
    const col = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda" as const, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
    const card: MuralCard = {
      id: "k", nome: "k", ref: "k", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: null, semana: null, artigoTecido1: null,
      reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: null, dataLancamentoReal: null,
      dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [],
    };
    const faixasReais = organizarMural({ colecoes: [col], subcolecoes: [], cards: [card], vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false });
    const semLanc = faixasReais[0].paineis[0].blocos.find((b) => b.tipo === "sem_lancamento")!;
    expect(semLanc.chave).toBe(chaveSemLancamento(faixasReais[0].paineis[0].chave));
    expect(destinosDeTroca(faixasReais).has(semLanc.chave)).toBe(true);   // soltar sobre o bloco 'Sem lançamento' do quadro é destino válido
  });

  it("sem faixas, sem destino", () => {
    expect(destinosDeTroca([]).size).toBe(0);
  });

  it("lançamento legado fora de ^[1-9][0-9]{0,8}$ (\"A\", \"02\", \"1.5\", \"0\", 10 dígitos) NÃO é destino: o servidor o recusaria sempre", () => {
    const so = (semana: string) => [...destinosDeTroca([{
      chave: "id:c1", colecaoId: "c1", nome: "FALL 27",
      paineis: [painel("faixa:id:c1", "sem_subcolecao", null, "Sem subcoleção", [bloco("b", semana, "normal")])],
    }]).values()].filter((d) => d.semana !== null).length;   // só os numerados: o "Sem lançamento" da coleção existe sempre
    for (const ruim of ["A", "02", "1.5", "0", "1234567890", "-1", "1a", " 1"]) expect(so(ruim), `semana ${JSON.stringify(ruim)}`).toBe(0);
    for (const boa of ["1", "9", "10", "123456789"]) expect(so(boa), `semana ${JSON.stringify(boa)}`).toBe(1);
  });

  it("o bloco legado some dos destinos mas os vizinhos válidos ficam (mesmo painel)", () => {
    const mapa = destinosDeTroca([{
      chave: "id:c1", colecaoId: "c1", nome: "FALL 27",
      paineis: [painel("sub:sA", "cadastrada", "sA", "A", [bloco("sub:sA:lanc:A", "A", "normal"), bloco("sub:sA:lanc:2", "2", "normal"), bloco("sub:sA:lanc:02", "02", "normal")])],
    }]);
    expect([...mapa.keys()]).toEqual(["sub:sA:lanc:2", "sub:sA:sem-lancamento", "faixa:id:c1:sem-lancamento"]);   // os numerados válidos e os 2 "sem lançamento"
  });

  it("as chaves de bloco de um quadro montado por organizarMural nao se repetem entre faixas e paineis (2 coleções, mesma subcoleção 'A', mesmo lançamento '1')", () => {
    const col = (id: string, nome: string) => ({ chave: `id:${id}`, id, nome, tipo: "poder_venda" as const, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
    const sub = (id: string, colecaoId: string) => ({ id, colecaoId, nome: "A", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-18" }, dataPadrao: null });
    const card = (id: string, chave: string): MuralCard => ({
      id, nome: id, ref: id, origem: "interno", versao: 1, colecaoChave: chave, subcolecao: "A", semana: "1", artigoTecido1: null,
      reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: null, dataLancamentoReal: null,
      dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [],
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
    for (const b of normais) expect(mapa.has(b.chave), b.chave).toBe(true);
    // + 1 "Sem lançamento" por subcoleção cadastrada (2) + 1 "Sem subcoleção · Sem lançamento" por coleção (2)
    expect(mapa.size).toBe(normais.length + 4);
    expect(new Set([...mapa.values()].map((d) => `${d.colecaoId}|${d.subcolecaoId}|${d.semana}`)).size).toBe(mapa.size);   // nenhum destino repetido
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

  it("'Sem lançamento' (semana nula) é o lançamento vazio, nulo ou só de espaços do card; o card COM lançamento não está lá", () => {
    const semLanc: DestinoTroca = { ...d, semana: null, titulo: "Sem lançamento" };
    expect(mesmoLugar(lugar("id:c1", "A", null), semLanc)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "A", ""), semLanc)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "A", "  "), semLanc)).toBe(true);
    expect(mesmoLugar(lugar("id:c1", "A", "1"), semLanc)).toBe(false);
    expect(mesmoLugar(lugar("id:c1", "B", null), semLanc)).toBe(false);
    expect(mesmoLugar(lugar("id:c1", null, null), { ...semLanc, subcolecaoId: null, subcolecao: null })).toBe(true);   // coleção, sem subcoleção, sem lançamento = o mesmo lugar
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
      de: { colecaoId: null, colecao: "FALL 27", subcolecao: "A", semana: "1" },
      para: { colecaoId: "c2", colecao: "SPRING 27", subcolecaoId: "sB", subcolecao: "B", semana: "2" },
      motivo: "cliente pediu", status: "pendente", pedidoPor: "u1", pedidoPorNome: "Ana", pedidoEm: "2026-12-22T10:00:00+00:00",
      decididoPorNome: null, decididoEm: null, motivoDecisao: null, vistoEm: null, vistoPorNome: null,
    });
  });

  it("a confirmação do resultado (`visto_em`, `visto_por_nome`; Task 16C): lê as duas colunas; leitura sem elas (ou vazias) = nulos", () => {
    const visto = pedidoDaLinha({ ...linha, status: "recusado", visto_em: "2026-12-22T11:00:00+00:00", visto_por_nome: "Ana" });
    expect(visto.vistoEm).toBe("2026-12-22T11:00:00+00:00");
    expect(visto.vistoPorNome).toBe("Ana");
    const semColuna = pedidoDaLinha(linha);
    expect([semColuna.vistoEm, semColuna.vistoPorNome]).toEqual([null, null]);
    const vazio = pedidoDaLinha({ ...linha, visto_em: null, visto_por_nome: "  " });
    expect([vazio.vistoEm, vazio.vistoPorNome]).toEqual([null, null]);
  });

  it("o id da coleção de ORIGEM (`de_colecao_id`) entra no `de`: a aba Aprovações compara coleção pelo id; sem ele (coleção só em texto, select antigo) fica null", () => {
    expect(pedidoDaLinha({ ...linha, de_colecao_id: "c1" }).de.colecaoId).toBe("c1");
    expect(pedidoDaLinha({ ...linha, de_colecao_id: "  " }).de.colecaoId).toBeNull();
    expect(pedidoDaLinha(linha).de.colecaoId).toBeNull();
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

// ───────────────────────── aba Aprovações (Task 16) ─────────────────────────
describe("lugarDoPedido / mudaColecao — o 'de → para' do pedido", () => {
  const L = [...LANCAMENTOS_PADRAO];
  const lugar = { colecao: "FALL 27", subcolecao: "Fall 1", semana: "1" };

  it("escreve 'Coleção · Subcoleção · Lançamento N'; sem a coleção quando pedido; sem subcoleção/lançamento vira o texto fixo", () => {
    expect(lugarDoPedido(lugar, L)).toBe("FALL 27 · Fall 1 · Lançamento 1");
    expect(lugarDoPedido(lugar, L, false)).toBe("Fall 1 · Lançamento 1");
    expect(lugarDoPedido({ colecao: null, subcolecao: null, semana: null }, L)).toBe("Sem subcoleção · Sem lançamento");
    expect(lugarDoPedido({ colecao: "FALL 27", subcolecao: null, semana: "  " }, L)).toBe("FALL 27 · Sem subcoleção · Sem lançamento");
  });

  it("destino 'Sem lançamento' e/ou 'Sem subcoleção' (Task 16E): o cartão do pedido e a aba Aprovações escrevem os textos fixos, com e sem a coleção", () => {
    expect(lugarDoPedido({ colecao: "FALL 27", subcolecao: "Fall 1", semana: null }, L)).toBe("FALL 27 · Fall 1 · Sem lançamento");
    expect(lugarDoPedido({ colecao: "FALL 27", subcolecao: null, semana: null }, L)).toBe("FALL 27 · Sem subcoleção · Sem lançamento");
    expect(lugarDoPedido({ colecao: "FALL 27", subcolecao: null, semana: null }, L, false)).toBe("Sem subcoleção · Sem lançamento");
    expect(pedidoDaLinha({ id: "p", modelo_id: "k", status: "pendente", para_colecao_id: "c1", para_colecao_nome: "FALL 27", para_subcolecao_id: null, para_subcolecao_nome: null, para_semana: null }).para)
      .toEqual({ colecaoId: "c1", colecao: "FALL 27", subcolecaoId: null, subcolecao: null, semana: null });   // a linha do banco com o destino vazio lê sem erro
  });

  it("o nome do lançamento vem da lista da loja (órfão aparece pelo número)", () => {
    const nomes = [{ id: "1", numero: 1, nome: "Verão" }];
    expect(lugarDoPedido({ colecao: null, subcolecao: "A", semana: "1" }, nomes)).toBe("A · Lançamento Verão");
    expect(lugarDoPedido({ colecao: null, subcolecao: "A", semana: "7" }, nomes)).toBe("A · Lançamento 7");
  });

  const pedidoCom = (de: PedidoTroca["de"], para: PedidoTroca["para"]) => ({ de, para });
  const dePara = (colecaoId: string | null, colecao: string | null) => ({ colecaoId, colecao, subcolecao: "A", semana: "1" });
  const paraPara = (colecaoId: string | null, colecao: string | null) => ({ colecaoId, colecao, subcolecaoId: null, subcolecao: "A", semana: "2" });

  it("mudaColecao: com os dois ids vale o id (renomear a coleção não conta como troca)", () => {
    expect(mudaColecao(pedidoCom(dePara("c1", "FALL 27"), paraPara("c1", "FALL 27 (nova)")))).toBe(false);
    expect(mudaColecao(pedidoCom(dePara("c1", "FALL 27"), paraPara("c2", "FALL 27")))).toBe(true);
  });

  it("mudaColecao: sem o id de origem (coleção só em texto) compara o nome aparado, sem maiúsculas; nome que falta = mostra a coleção", () => {
    expect(mudaColecao(pedidoCom(dePara(null, " fall 27 "), paraPara("c1", "FALL 27")))).toBe(false);
    expect(mudaColecao(pedidoCom(dePara(null, "Verão"), paraPara("c1", "FALL 27")))).toBe(true);
    expect(mudaColecao(pedidoCom(dePara(null, null), paraPara("c1", "FALL 27")))).toBe(true);
    expect(mudaColecao(pedidoCom(dePara(null, "FALL 27"), paraPara("c1", null)))).toBe(true);
  });

  it("mudaColecao aceita o `de` antigo, sem `colecaoId` (fixtures e caches de antes)", () => {
    expect(mudaColecao(pedidoCom({ colecao: "FALL 27", subcolecao: "A", semana: "1" }, paraPara("c1", "FALL 27")))).toBe(false);
  });
});

describe("mensagemDecisao — o toast depois de decidir", () => {
  it("aprovar sem aviso: 'Troca aprovada.'", () => {
    expect(mensagemDecisao(true, null)).toBe("Troca aprovada.");
  });

  it("aprovar com aviso sem_data_no_destino: o texto do desenho (a peça ficou com a data que já tinha)", () => {
    expect(AVISO_SEM_DATA_NO_DESTINO).toBe("sem_data_no_destino");
    expect(mensagemDecisao(true, "sem_data_no_destino")).toBe("Troca aprovada. O lançamento de destino não tem data: a peça ficou com a data que já tinha.");
  });

  it("recusar: 'Pedido de troca recusado.' (o aviso é só da aprovação); aviso desconhecido na aprovação não vira texto solto", () => {
    expect(mensagemDecisao(false, null)).toBe("Pedido de troca recusado.");
    expect(mensagemDecisao(false, "sem_data_no_destino")).toBe("Pedido de troca recusado.");
    expect(mensagemDecisao(true, "outra_coisa")).toBe("Troca aprovada.");
  });
});

describe("resultados por card (Task 16C, rodada de correção 1): lista do mais recente ao mais antigo, cor da peça e a ordem do painel", () => {
  const base = {
    id: "p1", modelo_id: "k1", de_colecao_nome: "FALL 27", de_subcolecao_nome: "A", de_semana: "1",
    para_colecao_id: "c1", para_colecao_nome: "FALL 27", para_subcolecao_id: "sB", para_subcolecao_nome: "B", para_semana: "2",
    motivo: null, status: "aprovado", pedido_por: "u1", pedido_por_nome: "Ana", pedido_em: "2026-12-22T10:00:00+00:00",
    decidido_por_nome: "Bia", decidido_em: "2026-12-22T10:30:00+00:00", motivo_decisao: null,
  };
  const p = (over: Record<string, unknown>) => pedidoDaLinha({ ...base, ...over });

  it("resultadosPorModelo: uma LISTA por card, a lista da consulta (do mais antigo ao mais recente) vira do mais recente ao mais antigo; cards não se misturam", () => {
    const porModelo = resultadosPorModelo([
      p({ id: "p1", modelo_id: "k1", status: "recusado" }),
      p({ id: "p2", modelo_id: "k2", status: "aprovado" }),
      p({ id: "p3", modelo_id: "k1", status: "aprovado", pedido_por: "u2" }),
    ]);
    expect(Object.keys(porModelo).sort()).toEqual(["k1", "k2"]);
    expect(porModelo.k1.map((x) => x.id)).toEqual(["p3", "p1"]);
    expect(porModelo.k2.map((x) => x.id)).toEqual(["p2"]);
  });

  it("resultadosPorModelo: só aprovado e recusado entram (pendente e cancelado nunca são resultado); sem nenhum devolve SEMPRE o mesmo vazio", () => {
    const porModelo = resultadosPorModelo([p({ id: "p1", status: "pendente" }), p({ id: "p2", status: "cancelado" }), p({ id: "p3", modelo_id: "k3", status: "recusado" })]);
    expect(Object.keys(porModelo)).toEqual(["k3"]);
    expect(resultadosPorModelo([])).toBe(SEM_RESULTADOS_POR_MODELO);
    expect(resultadosPorModelo([p({ status: "pendente" })])).toBe(SEM_RESULTADOS_POR_MODELO);
    expect(Object.keys(SEM_RESULTADOS_POR_MODELO)).toEqual([]);
  });

  it("resultadosPorModelo: modelo_id com nome de propriedade do Object não vira lixo", () => {
    const porModelo = resultadosPorModelo([p({ modelo_id: "constructor" })]);
    expect(Object.keys(porModelo)).toEqual(["constructor"]);
    expect(porModelo.constructor).toHaveLength(1);
  });

  it("resultadosDoQuadro: a cor da peça é a do resultado MAIS RECENTE do card (o primeiro da lista); cada card tem a sua", () => {
    const porModelo = resultadosPorModelo([
      p({ id: "p1", modelo_id: "k1", status: "recusado" }),
      p({ id: "p2", modelo_id: "k2", status: "recusado" }),
      p({ id: "p3", modelo_id: "k1", status: "aprovado" }),
    ]);
    expect([...resultadosDoQuadro(porModelo)]).toEqual([["k1", "aprovado"], ["k2", "recusado"]]);
  });

  it("resultadosDoQuadro: sem resultado devolve SEMPRE o mesmo mapa vazio (o contexto do quadro não muda à toa)", () => {
    expect(resultadosDoQuadro({})).toBe(SEM_RESULTADOS);
    expect(resultadosDoQuadro(resultadosPorModelo([p({ status: "pendente" })]))).toBe(SEM_RESULTADOS);
    expect(SEM_RESULTADOS.size).toBe(0);
  });

  it("resultadosDoUsuarioPrimeiro: os de quem está logado vêm antes, os outros depois, e cada grupo mantém a ordem do mais recente ao mais antigo", () => {
    const lista = [
      p({ id: "p4", pedido_por: "u3" }), p({ id: "p3", pedido_por: "u1" }), p({ id: "p2", pedido_por: "u3" }), p({ id: "p1", pedido_por: "u1" }),
    ];
    expect(resultadosDoUsuarioPrimeiro(lista, "u1").map((x) => x.id)).toEqual(["p3", "p1", "p4", "p2"]);
    expect(resultadosDoUsuarioPrimeiro(lista, "u9").map((x) => x.id)).toEqual(["p4", "p3", "p2", "p1"]);   // ninguém é o usuário: a ordem de sempre
    expect(resultadosDoUsuarioPrimeiro(lista, null).map((x) => x.id)).toEqual(["p4", "p3", "p2", "p1"]);   // sem usuário logado
    expect(resultadosDoUsuarioPrimeiro([], "u1")).toEqual([]);
    expect(lista.map((x) => x.id)).toEqual(["p4", "p3", "p2", "p1"]);   // a lista de entrada não é mexida
  });
});
