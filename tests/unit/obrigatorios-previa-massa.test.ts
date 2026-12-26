// Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE I) — a PRÉVIA do "Editar em massa" (`previaMassa`, módulo puro `src/lib/obrigatorios/previa-massa.ts`).
// A prévia é a conta do banco (`_obrig_depois` + `_obrig_veredito` da RPC `editar_cards_em_massa`) feita no cliente para poupar a ida ao servidor; NUNCA pode ser mais apertada que ele.
// Cenário: a loja exige Estilista, NCM e Categoria a partir de "modelagem" (só o fluxo próprio; no comprado vale a coluna do 1º card). Cada caso é um card + o patch do diálogo.
import { describe, it, expect } from "vitest";
import { lerObrigConfig, type ObrigConfig } from "@/lib/obrigatorios/regra";
import {
  LIMITE_CARDS_MASSA, TEXTO_LIMITE_MASSA, bloqueiosDaRecusa, cardsParaMassa, cfgPodeExigir, gruposParaServidor, previaMassa, tituloBloqueioMassa,
  type CardMassa,
} from "@/lib/obrigatorios/previa-massa";
import { faltasDaMensagem } from "@/lib/obrigatorios/erro";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";

const FLUXO = ["desenvolvimento", "modelagem", "aprovado"];
const ordem = (_origem: string | null) => FLUXO;
const cfg = (permitidos: string[], coluna: Record<string, string>): ObrigConfig =>
  lerObrigConfig({ obrig_colunas: { proprio: coluna, comprado: coluna } }, permitidos);
const CFG: ObrigConfig = cfg(["estilista_definido", "ncm_preenchido", "categoria_definida", "subcategoria1_definida", "data_lancamento_preenchida"],
  { estilista_definido: "modelagem", ncm_preenchido: "modelagem", categoria_definida: "modelagem", subcategoria1_definida: "modelagem", data_lancamento_preenchida: "modelagem" });

const card = (id: string, o: Partial<CardMassa> = {}): CardMassa => ({
  id, nome: `Card ${id}`, ref: `REF-${id}`, origem: "interno", statusGate: "modelagem", cond: {}, atual: {}, ...o,
});
const prever = (cards: CardMassa[], patch: Record<string, unknown> | ((id: string) => Record<string, unknown>), c: ObrigConfig = CFG) =>
  previaMassa({ cards, patchPorCard: typeof patch === "function" ? patch : () => patch, cfg: c, ordem });

describe("previaMassa — o que o banco recusaria na edição em massa", () => {
  it("sem_bloqueio_lista_vazia: card que cumpre tudo, card antes da coluna exigida e loja sem exigência", () => {
    const completo = card("a", { cond: { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true }, atual: { linha_id: null } });
    const cedo = card("b", { statusGate: "desenvolvimento", atual: { linha_id: null } }); // ainda não chegou na coluna que exige: nada exigido
    expect(prever([completo, cedo], { linha_id: "L1" })).toEqual([]);
    expect(prever([card("c", { atual: { linha_id: null } })], { linha_id: "L1" }, cfg([], {}))).toEqual([]);
    expect(prever([], { linha_id: "L1" })).toEqual([]);
  });

  it("lista_todos_os_bloqueados: 3 de 5 cards ficam com exigido vazio e voltam na ordem da seleção, com o nome, a REF e os campos na ordem do catálogo", () => {
    const ok = { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true };
    const cards = [
      card("1", { cond: ok, atual: { linha_id: null } }),
      card("2", { cond: { ...ok, ncm_preenchido: false }, atual: { linha_id: null } }),
      card("3", { cond: ok, atual: { linha_id: null } }),
      card("4", { cond: { ...ok, categoria_definida: false, estilista_definido: false }, atual: { linha_id: null } }),
      card("5", { cond: { ...ok, data_lancamento_preenchida: false }, ref: null, atual: { linha_id: null } }),
    ];
    expect(prever(cards, { linha_id: "L1" })).toEqual([
      { id: "2", nome: "Card 2", ref: "REF-2", faltam: ["ncm_preenchido"] },
      { id: "4", nome: "Card 4", ref: "REF-4", faltam: ["categoria_definida", "estilista_definido"] },
      { id: "5", nome: "Card 5", ref: null, faltam: ["data_lancamento_preenchida"] },
    ]);
  });

  it("patch_que_preenche_o_exigido_libera (regra 3): preencher um exigido grava mesmo com outro ainda vazio", () => {
    const c = card("a", { cond: { estilista_definido: false, ncm_preenchido: false, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true }, atual: { estilista_id: null } });
    expect(prever([c], { estilista_id: "E1" })).toEqual([]); // só o Estilista muda e ele passa a cumprir; o NCM vazio fica para depois
    // o mesmo patch junto de outra mudança (Linha) já não cabe na regra 3
    expect(prever([{ ...c, atual: { estilista_id: null, linha_id: null } }], { estilista_id: "E1", linha_id: "L1" })).toEqual([
      { id: "a", nome: "Card a", ref: "REF-a", faltam: ["ncm_preenchido"] },
    ]);
  });

  it("patch_que_corrige_o_exigido_libera (R3): trocar um exigido já cumprido por outro valor também grava", () => {
    const c = card("a", { cond: { estilista_definido: true, ncm_preenchido: false, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true }, atual: { estilista_id: "E0" } });
    expect(prever([c], { estilista_id: "E2" })).toEqual([]);
  });

  it("limpar um exigido cumprido bloqueia (o campo some e passa a faltar)", () => {
    const c = card("a", { cond: { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true }, atual: { estilista_id: "E0" } });
    expect(prever([c], { estilista_id: null }).map((b) => b.faltam)).toEqual([["estilista_definido"]]);
  });

  it("categoria_zera_subcategoria_bloqueia: trocar a Categoria leva subcategoria1_id a null e o card que a exigia fica vazio", () => {
    const c = card("a", {
      cond: { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true },
      atual: { categoria_principal_id: "C0", subcategoria1_id: "S0", subcategoria2_id: null },
    });
    expect(prever([c], { categoria_principal_id: "C1", subcategoria1_id: null, subcategoria2_id: null })).toEqual([
      { id: "a", nome: "Card a", ref: "REF-a", faltam: ["subcategoria1_definida"] },
    ]);
    // escolhendo a Subcategoria 1 junto, ela volta a cumprir e a troca grava
    expect(prever([c], { categoria_principal_id: "C1", subcategoria1_id: "S1", subcategoria2_id: null })).toEqual([]);
  });

  it("categoria_zera_subcategoria_card_sem_sub_nao_bloqueia: o null que já estava lá não é mudança para o banco (a regra 3 do banco não conta essa unidade)", () => {
    // card sem Subcategoria 1 (exigida e vazia, cond false) e sem Subcategoria 2; a troca de Categoria manda os dois campos a null, mas eles já eram null
    const c = card("a", {
      cond: { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: false, data_lancamento_preenchida: true },
      atual: { categoria_principal_id: "C0", subcategoria1_id: null, subcategoria2_id: null },
    });
    expect(prever([c], { categoria_principal_id: "C1", subcategoria1_id: null, subcategoria2_id: null })).toEqual([]); // só a Categoria muda, e ela é exigida e cumprida
  });

  it("data_por_grupo: a data de cada grupo entra no patch DAQUELE card (quem recebe data cumpre a Data planejada exigida; quem não recebe e muda outra coisa fica vazio)", () => {
    const base = { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: true };
    const a = card("a", { cond: { ...base, data_lancamento_preenchida: false }, atual: { subcolecao: "A", data_lancamento: null } });
    const b = card("b", { cond: { ...base, data_lancamento_preenchida: false }, atual: { subcolecao: "A", data_lancamento: null } });
    const patchPorCard = (id: string) => ({ subcolecao: "B", ...(id === "a" ? { data_lancamento: "2027-05-05" } : {}) });
    // `a` troca a Subcoleção E recebe a data: a Subcoleção não é exigida, então a troca é "outra mudança" e a regra 3 não vale; mas o veredito olha o estado final: a data foi preenchida → nada vazio
    expect(prever([a, b], patchPorCard)).toEqual([{ id: "b", nome: "Card b", ref: "REF-b", faltam: ["data_lancamento_preenchida"] }]);
  });

  it("a data limpa (null) do grupo desfaz a Data planejada exigida", () => {
    const c = card("a", {
      cond: { estilista_definido: true, ncm_preenchido: true, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true },
      atual: { data_lancamento: "2027-02-18" },
    });
    expect(prever([c], { data_lancamento: null }).map((b) => b.faltam)).toEqual([["data_lancamento_preenchida"]]);
  });

  it("valor igual ao que o card já tem não é mudança: sem unidade mudada o banco passa (regra 2)", () => {
    const c = card("a", { cond: { estilista_definido: false, ncm_preenchido: false }, atual: { linha_id: "L1", versao: 2, semana: " 3 " } });
    expect(prever([c], { linha_id: "L1", versao: 2, semana: "3" })).toEqual([]);
    // '' e espaço valem como vazio, como na foto do banco
    expect(prever([card("b", { cond: { ncm_preenchido: false }, atual: { subcolecao: "" } })], { subcolecao: "  " })).toEqual([]);
  });

  it("status_planejamento (Status) não é unidade: o banco não o fotografa, então a troca sozinha nunca bloqueia", () => {
    const c = card("a", { cond: { estilista_definido: false, ncm_preenchido: false }, atual: { status_planejamento: "pendente" } });
    expect(prever([c], { status_planejamento: "aprovado" })).toEqual([]);
  });

  it("outra mudança (Versão, Linha) com exigido vazio bloqueia, e a regra 3 não a perdoa", () => {
    const c = card("a", { cond: { estilista_definido: true, ncm_preenchido: false, categoria_definida: true, subcategoria1_definida: true, data_lancamento_preenchida: true }, atual: { versao: 1 } });
    expect(prever([c], { versao: 2 }).map((b) => b.faltam)).toEqual([["ncm_preenchido"]]);
  });

  it("card que troca de ORIGEM fica fora da prévia (o banco julga a posição e a foto nova no COMMIT) e o que não tem condições lidas também", () => {
    const vazio = { cond: { estilista_definido: false, ncm_preenchido: false }, atual: { origem: "interno", linha_id: null } };
    expect(prever([card("a", vazio)], { origem: "revenda", linha_id: "L1" })).toEqual([]);
    expect(prever([card("b", { ...vazio, cond: null })], { linha_id: "L1" })).toEqual([]);
    // sem `atual` não dá para dizer o que mudou: não decide (o banco decide)
    expect(prever([card("c", { ...vazio, atual: undefined })], { linha_id: "L1" })).toEqual([]);
    // trocar a origem para a MESMA origem (interno → interno) é um patch qualquer
    expect(prever([card("d", vazio)], { origem: "interno", linha_id: "L1" }).length).toBe(1);
  });

  it("a posição e o fluxo são os de ANTES: o card comprado usa a coluna do comprado e não exige o que não se aplica a ele", () => {
    const c = cfg(["molde_preenchido", "ncm_preenchido"], { molde_preenchido: "modelagem", ncm_preenchido: "modelagem" });
    const comprado = card("a", { origem: "revenda", cond: { molde_preenchido: false, ncm_preenchido: true }, atual: { linha_id: null } });
    expect(prever([comprado], { linha_id: "L1" }, c)).toEqual([]); // Molde não se aplica ao comprado
    const proprio = card("b", { origem: "interno", cond: { molde_preenchido: false, ncm_preenchido: true }, atual: { linha_id: null } });
    expect(prever([proprio], { linha_id: "L1" }, c).map((b) => b.faltam)).toEqual([["molde_preenchido"]]);
  });

  it("não lança com patch ou card malformado", () => {
    expect(() => prever([card("a", { cond: { estilista_definido: false }, atual: { x: 1 } })], {})).not.toThrow();
    expect(prever([card("a", { cond: { estilista_definido: false }, atual: {} })], {})).toEqual([]); // patch vazio = nada mudou
  });
});

describe("cardsParaMassa — o card como a prévia o lê (posição de ANTES pelo kanban)", () => {
  const kanbanLigado = lerKanbanAutoConfig({
    kanban_automatico: true,
    status_kanban: [{ key: "desenvolvimento", label: "Desenvolvimento" }, { key: "modelagem", label: "Modelagem" }, { key: "aprovado", label: "Aprovado" }],
    kanban_requisitos: {},
  });
  const linha = (id: string, o: Record<string, unknown> = {}) => ({
    id, nome: `N${id}`, ref: null, origem: "interno", status_desenvolvimento: "modelagem", status_planejamento: "pendente", ordem_criacao_enviada: true, lancado: false, estilista_id: null, ...o,
  });

  it("a posição vem de posicaoParaObrig; card sem Ordem de Criação ou em Reprovado fica sem posição (nada exigido)", () => {
    const cards = cardsParaMassa({
      linhas: [linha("a"), linha("b", { ordem_criacao_enviada: false }), linha("c", { status_desenvolvimento: "reprovado" }), linha("d", { status_planejamento: "reprovado" })],
      condPorId: { a: { x: true }, b: {}, c: {}, d: {} },
      kanbanCfg: kanbanLigado, obrigCfg: CFG,
    });
    expect(cards.map((c) => [c.id, c.statusGate])).toEqual([["a", "modelagem"], ["b", null], ["c", null], ["d", null]]);
    expect(cards[0]).toMatchObject({ nome: "Na", ref: null, origem: "interno", cond: { x: true } });
    expect(cards[0].atual).toMatchObject({ estilista_id: null });
  });

  it("card que o avaliador não devolveu (sem condições) fica de fora: o banco o julga", () => {
    const cards = cardsParaMassa({ linhas: [linha("a"), linha("z")], condPorId: { a: {} }, kanbanCfg: kanbanLigado, obrigCfg: CFG });
    expect(cards.map((c) => c.id)).toEqual(["a"]);
  });
});

describe("gruposParaServidor — o que a RPC editar_cards_em_massa recebe", () => {
  it("cada grupo leva SÓ { ids, patch }, com a data do grupo dentro do patch (e a chave só quando o grupo a tem)", () => {
    const g = gruposParaServidor(
      { grupos: [{ ids: ["c"] }, { ids: ["a", "b"], data_lancamento: "2027-05-05" }, { ids: ["x"], data_lancamento: null }], acompanharam: 2, semDataNoDestino: 0 },
      { subcolecao: "B" },
    );
    expect(g).toEqual([
      { ids: ["c"], patch: { subcolecao: "B" } },
      { ids: ["a", "b"], patch: { subcolecao: "B", data_lancamento: "2027-05-05" } },
      { ids: ["x"], patch: { subcolecao: "B", data_lancamento: null } },
    ]);
    expect(Object.keys(g[0]).sort()).toEqual(["ids", "patch"]);
  });
});

describe("a recusa do banco vira a mesma lista, com os nomes da seleção", () => {
  const nomes = new Map([["id-b", { nome: "Blusa", ref: "B-1" }], ["id-a", { nome: "Anágua", ref: null }]]);

  it("bloqueiosDaRecusa: nome/REF/campos, em ordem de nome; id desconhecido ainda aparece (com o id curto) e `aMais` não some", () => {
    const f = faltasDaMensagem("obrigatorios_faltando: id-b=ncm_preenchido,estilista_definido;id-a=categoria_definida;id-z=ncm_preenchido;+3")!;
    expect(bloqueiosDaRecusa(f, nomes)).toEqual([
      { id: "id-a", nome: "Anágua", ref: null, faltam: ["categoria_definida"] },
      { id: "id-b", nome: "Blusa", ref: "B-1", faltam: ["ncm_preenchido", "estilista_definido"] },
      { id: "id-z", nome: "Card sem nome", ref: null, faltam: ["ncm_preenchido"] },
    ]);
    expect(f.aMais).toBe(3);
  });

  it("os títulos: gravar x mover (o `mover` é a recusa do julgamento de posição do banco); o total já soma os que o banco não listou", () => {
    expect(tituloBloqueioMassa("salvar", 3)).toBe("3 card(s) ficariam com campo obrigatório vazio. Nada foi alterado.");
    expect(tituloBloqueioMassa("mover", 2)).toBe("2 card(s) não podem mudar de etapa com esta alteração: há campo obrigatório vazio. Nada foi alterado.");
  });
});

describe("cfgPodeExigir — a loja pode exigir algo? (≡ `_obrig_ativo`, inclusive só com o ponto de partida do kanban)", () => {
  const com = (obrigColunas: unknown, permitidos: string[]) => lerObrigConfig({ obrig_colunas: obrigColunas }, permitidos);
  it("coluna própria = pode; sem nada = não pode", () => {
    expect(cfgPodeExigir(com({ proprio: { ncm_preenchido: "modelagem" }, comprado: {} }, ["ncm_preenchido"]))).toBe(true);
    expect(cfgPodeExigir(com({ proprio: {}, comprado: {} }, ["ncm_preenchido"]))).toBe(false);
  });
  it("SÓ o `inicio` (botão 'a partir daqui', sem coluna própria) = pode, e a prévia da edição em massa roda", () => {
    const soInicio = com({ proprio: {}, comprado: {}, inicio: { proprio: "modelagem" } }, ["ncm_preenchido"]);
    expect(cfgPodeExigir(soInicio)).toBe(true);
    expect(cfgPodeExigir(com({ proprio: {}, comprado: {}, inicio: { comprado: "modelagem" } }, ["ncm_preenchido"]))).toBe(true);
    // e a prévia, com o card cru, bloqueia pela coluna do `inicio` (a mesma conta que o banco faz)
    const vazio = card("x", { cond: {}, atual: { linha_id: null } });
    const sem = previaMassa({ cards: [vazio], patchPorCard: () => ({ linha_id: "L1" }), cfg: soInicio, ordem });
    expect(sem.length).toBe(1);
  });
  it("lista de campos vazia = não pode, mesmo com `inicio`", () => {
    expect(cfgPodeExigir(com({ proprio: {}, comprado: {}, inicio: { proprio: "modelagem" } }, []))).toBe(false);
  });
});

describe("o teto de cards por operação", () => {
  it("300 (o statement_timeout de 8 s do banco estoura perto de 650 a 900) e o texto do aviso", () => {
    expect(LIMITE_CARDS_MASSA).toBe(300);
    expect(TEXTO_LIMITE_MASSA).toBe("Selecione no máximo 300 cards por vez.");
  });
});
