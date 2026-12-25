// @vitest-environment happy-dom
// Task 21 (rodada 3) — Definir em massa: a data de lançamento (planejada) segue o DESTINO inteiro, igual ao Sheet. Render REAL do `BulkEditDialog` (react-dom + happy-dom,
// Radix do Dialog/AlertDialog/Checkbox de verdade; só o Select é trocado por botões) com o Supabase trocado por um servidor falso que registra o que o diálogo LÊ e o que ele GRAVA.
// O que se prova: trocar SÓ a Subcoleção, SÓ a Coleção ou SÓ o Lançamento recalcula a data de cada card pelo destino final dele; card sem lançamento no destino não tem a
// data mexida (o grupo dele nem leva a coluna); "Aplicar data de lançamento (planejada)" marcado vale sobre tudo (grupo único, nada é lido); o aviso continua.
// Deploy E, Task 10 parte I: a gravação virou UMA chamada `editar_cards_em_massa` (tudo ou nada, um GRUPO por data) — o falso registra cada grupo em `gravacoes` com o mesmo desenho de antes
// (tabela, patch, ids); não há mais "gravação parcial". A prévia dos obrigatórios e a lista de bloqueios têm o arquivo `obrigatorios-massa-dialogo.test.ts`.
// (O arquivo é `.test.ts`: o `vitest.config.ts` só inclui `tests/**/*.test.ts`; sem JSX, com `createElement`.)
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createContext, createElement, useContext } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { montar, aguardar, clicar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const h = vi.hoisted(() => ({
  dados: {} as Record<string, unknown[]>,
  subcolecoesDoDialogo: [] as unknown[],
  leituras: [] as string[],
  gravacoes: [] as { tabela: string; patch: Record<string, unknown>; ids: string[] }[],
  chamadasRpc: [] as { nome: string; args: Record<string, unknown> }[],
  erroRpc: null as unknown, // o erro que `editar_cards_em_massa` devolve (a chamada é tudo ou nada)
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  // campos obrigatórios: a config da loja que o diálogo lê (`useObrigConfig`); o padrão é "ainda não pronta" (a prévia não decide e o banco julga)
  obrig: { cfg: { permitidos: [] as string[], colunas: { proprio: {}, comprado: {} }, exigeEnvio: true }, pronto: false, erro: false } as { cfg: any; pronto: boolean; erro: boolean },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => ({
      select: (_cols: string) => ({
        in: (coluna: string, valores: readonly string[]) => {
          h.leituras.push(`${tabela}:${coluna}:${valores.join(",")}`);
          return Promise.resolve({ data: h.dados[tabela] ?? [], error: null });
        },
        eq: () => ({
          // a lista de subcoleções que o próprio diálogo lê para o Select da Subcoleção
          order: () => Promise.resolve({ data: h.subcolecoesDoDialogo, error: null }),
          maybeSingle: () => Promise.resolve({ data: h.dados[tabela]?.[0] ?? null, error: null }),
        }),
      }),
    }),
    rpc: (nome: string, args: Record<string, any>) => {
      h.chamadasRpc.push({ nome, args });
      if (nome === "avaliar_condicoes_kanban") return Promise.resolve({ data: (h.dados as any).condicoes ?? {}, error: null });
      // editar_cards_em_massa: cada grupo da chamada vira uma "gravação" (tudo ou nada: com erro, nenhuma)
      if (!h.erroRpc) for (const g of args._grupos as { ids: string[]; patch: Record<string, unknown> }[]) h.gravacoes.push({ tabela: "modelos", patch: g.patch, ids: g.ids });
      return Promise.resolve({ data: h.erroRpc ? null : 0, error: h.erroRpc });
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "loja-1" }));
vi.mock("@/hooks/useObrigConfig", () => ({ useObrigConfig: () => h.obrig }));
vi.mock("@/hooks/useLancamentoOpcoes", () => ({
  useLancamentoOpcoes: () => ({
    lista: [{ id: "l1", numero: 1, nome: "Lan 1" }, { id: "l2", numero: 2, nome: "Lan 2" }, { id: "l3", numero: 3, nome: "Lan 3" }],
    pronto: true,
  }),
}));
vi.mock("sonner", () => ({ toast: h.toast, Toaster: () => null }));

// o Select vira botões (um por opção) e o teste acha o Select pelo rótulo do campo
const Ctx = createContext<(v: string) => void>(() => {});
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => createElement(Ctx.Provider, { value: onValueChange }, createElement("div", { "data-value": value }, children)),
  SelectTrigger: ({ children }: any) => createElement("div", null, children),
  SelectValue: () => null,
  SelectContent: ({ children }: any) => createElement("div", null, children),
  SelectItem: ({ value, children }: any) => { const cb = useContext(Ctx); return createElement("button", { type: "button", "data-item": value, onClick: () => cb(value) }, children); },
}));

import { BulkEditDialog } from "@/components/planejamento/BulkEditDialog";

// ── a cena: Poder de Venda (A, B) e Orçamento (X) — as mesmas contas de `data-do-lancamento.test.ts` ──
const COLECOES = [{ id: "col-pv", nome: "Verão PV" }, { id: "col-orc", nome: "Verão Orçamento" }];
const TABELAS = {
  colecoes: [{ id: "col-pv", tipo: "poder_venda" }, { id: "col-orc", tipo: "orcamento" }],
  colecao_subcolecoes: [
    { id: "sub-a", colecao_id: "col-pv", nome: "A", datas_semanas: { "1": "2027-02-18", "2": "2027-03-04" }, data_lancamento: "2027-02-01" },
    { id: "sub-b", colecao_id: "col-pv", nome: "B", datas_semanas: {}, data_lancamento: "2027-05-05" },
    { id: "sub-x", colecao_id: "col-orc", nome: "X", datas_semanas: {}, data_lancamento: null },
  ],
  colecao_semanas: [
    { id: "w1", colecao_id: "col-orc", subcolecao_id: null, semana: "1", data: "2027-04-01" },
    { id: "w2", colecao_id: "col-orc", subcolecao_id: null, semana: "2", data: "2027-05-01" },
    { id: "w3", colecao_id: "col-orc", subcolecao_id: "sub-x", semana: "1", data: "2027-04-15" },
  ],
};
// duas semanas por subcoleção: o Select da Subcoleção NÃO preenche o Lançamento sozinho (um único lançamento preencheria)
const SUBS_DO_DIALOGO = [{ nome: "A", semanas: [1, 2], colecao_semanas: [] }, { nome: "B", semanas: [1, 2], colecao_semanas: [] }];
type Cartao = { id: string; colecao_id: string | null; subcolecao: string | null; semana: string | null; data_lancamento: string | null };
const cartao = (id: string, o: Partial<Cartao> = {}): Cartao => ({ id, colecao_id: "col-pv", subcolecao: "A", semana: "1", data_lancamento: "2027-02-18", ...o });

let aoSalvar: ReturnType<typeof vi.fn>;
let aoFechar: ReturnType<typeof vi.fn>;
let desmontar: (() => Promise<void>) | null = null;

async function abrir(cards: Cartao[]) {
  h.dados = { ...TABELAS, modelos: cards };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(BulkEditDialog, {
      ids: cards.map((c) => c.id), otbOn: true, defaultColecaoId: "col-pv", colecoes: COLECOES,
      grupos: [], categorias: [], sub1: [], sub2: [], estilistas: [], linhas: [], meses: [], anos: [], statusOpts: [],
      onClose: aoFechar, onSaved: aoSalvar,
    })));
  desmontar = m.desmontar;
  await aguardar(() => document.querySelectorAll('label').length > 0, "o diálogo abriu");
}

/** Escolhe a opção `valor` no Select do campo `rotulo` (o rótulo ganha " ✦" quando sai de "Não alterar"). */
async function escolher(rotulo: string, valor: string) {
  const label = (Array.from(document.querySelectorAll("label")) as HTMLElement[]).find((l) => new RegExp(`^${rotulo}( ✦)?$`).test((l.textContent ?? "").trim()));
  if (!label) throw new Error(`campo sem rótulo: ${rotulo}`);
  const achar = () => label.parentElement!.querySelector(`button[data-item="${valor}"]`) as HTMLElement | null;
  await aguardar(() => !!achar(), `o campo ${rotulo} oferecer ${valor}`); // a lista de subcoleções chega por consulta
  await clicar(achar()!);
}
async function aplicar() {
  await clicar(botaoPorTexto("Aplicar…")!);
  await aguardar(() => !!botaoPorTexto("Aplicar"), "a confirmação abriu");
  await clicar(botaoPorTexto("Aplicar")!);
  await aguardar(() => aoSalvar.mock.calls.length > 0 || h.toast.error.mock.calls.length > 0, "a gravação terminou");
}
const textoDaTela = () => document.body.textContent ?? "";

beforeEach(() => {
  h.dados = {}; h.leituras = []; h.gravacoes = []; h.chamadasRpc = []; h.erroRpc = null; h.subcolecoesDoDialogo = SUBS_DO_DIALOGO;
  h.obrig = { cfg: { permitidos: [], colunas: { proprio: {}, comprado: {} }, exigeEnvio: true }, pronto: false, erro: false };
  Object.values(h.toast).forEach((f) => f.mockClear());
  aoSalvar = vi.fn(); aoFechar = vi.fn();
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("BulkEditDialog — a data planejada segue o destino inteiro (igual ao Sheet)", () => {
  it("trocar SÓ a Subcoleção refaz a data de cada card pelo lançamento que ele já tem na subcoleção nova; quem não tem lançamento fica como está", async () => {
    await abrir([
      cartao("a", { semana: "1", data_lancamento: "2027-02-18" }),
      cartao("b", { semana: "2", data_lancamento: "2027-03-04" }),
      cartao("c", { semana: null, data_lancamento: "2027-12-12" }),
    ]);
    await escolher("Subcoleção", "B");
    expect(textoDaTela()).toContain("Ao trocar a Coleção, a Subcoleção ou o Lançamento, a data de lançamento (planejada)"); // o aviso da tela acompanha
    await aplicar();
    // a leitura dos cards e da coleção vem ANTES da gravação; a coleção lida é a do card (a do diálogo não foi trocada)
    expect(h.leituras[0]).toBe("modelos:id:a,b,c");
    expect(h.leituras).toContain("colecoes:id:col-pv");
    // c (sem lançamento): UPDATE SEM a coluna da data; a e b: a data de B (B não tem data própria por lançamento: vale a da subcoleção)
    expect(h.gravacoes).toEqual([
      { tabela: "modelos", patch: { subcolecao: "B" }, ids: ["c"] },
      { tabela: "modelos", patch: { subcolecao: "B", data_lancamento: "2027-05-05" }, ids: ["a", "b"] },
    ]);
    expect("data_lancamento" in h.gravacoes[0].patch).toBe(false);
    expect(h.toast.success).toHaveBeenCalledWith("3 card(s) atualizado(s)");
    expect(h.toast.info).toHaveBeenCalledWith("A data de lançamento (planejada) acompanhou o novo destino em 2 card(s).");
    expect(h.toast.warning).not.toHaveBeenCalled();
    expect(aoSalvar).toHaveBeenCalledTimes(1);
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("trocar SÓ a Coleção refaz a data pela subcoleção e pelo lançamento que o card já tem, lendo a coleção NOVA", async () => {
    await abrir([cartao("a", { semana: "2", data_lancamento: "2027-03-04" })]);
    await escolher("Coleção", "col-orc");
    await aplicar();
    expect(h.leituras).toContain("colecoes:id:col-orc"); // a coleção do destino, não a do card
    // a subcoleção "A" não existe no Orçamento: vale a linha do lançamento 2 SEM subcoleção (2027-05-01)
    expect(h.gravacoes).toEqual([
      { tabela: "modelos", patch: { colecao_id: "col-orc", colecao: "Verão Orçamento", data_lancamento: "2027-05-01" }, ids: ["a"] },
    ]);
    expect(h.toast.info).toHaveBeenCalledWith("A data de lançamento (planejada) acompanhou o novo destino em 1 card(s).");
  });

  it("peça SEM lançamento no destino não tem a data mexida: o UPDATE nem leva a coluna e não há aviso", async () => {
    await abrir([cartao("c", { semana: null, data_lancamento: "2027-12-12" })]);
    await escolher("Subcoleção", "B");
    await aplicar();
    expect(h.gravacoes).toEqual([{ tabela: "modelos", patch: { subcolecao: "B" }, ids: ["c"] }]);
    expect("data_lancamento" in h.gravacoes[0].patch).toBe(false);
    expect(h.toast.info).not.toHaveBeenCalled();
    expect(h.toast.warning).not.toHaveBeenCalled();
  });

  it("trocar SÓ o Lançamento continua refazendo a data (e quem já está nesse lançamento não muda)", async () => {
    await abrir([cartao("a", { semana: "1", data_lancamento: "2027-02-18" }), cartao("b", { semana: "2", data_lancamento: "2027-12-12" })]);
    await escolher("Lançamento", "2");
    await aplicar();
    expect(h.gravacoes).toEqual([
      { tabela: "modelos", patch: { semana: "2" }, ids: ["b"] },
      { tabela: "modelos", patch: { semana: "2", data_lancamento: "2027-03-04" }, ids: ["a"] },
    ]);
  });

  it("destino sem data cadastrada: o card fica com a data que tinha e a tela avisa (o texto vale para os 3 campos)", async () => {
    // o card (lançamento 3) vai para o Orçamento, que não tem linha de data para o lançamento 3: fica com a data que tinha
    await abrir([cartao("a", { semana: "3", data_lancamento: "2027-02-18" })]);
    await escolher("Coleção", "col-orc");
    await aplicar();
    expect(h.gravacoes).toEqual([{ tabela: "modelos", patch: { colecao_id: "col-orc", colecao: "Verão Orçamento" }, ids: ["a"] }]);
    expect(h.toast.warning).toHaveBeenCalledWith("1 card(s) ficaram com a data de lançamento (planejada) que já tinham: o lançamento deles não tem data cadastrada no destino escolhido.");
  });

  it("\"Aplicar data de lançamento (planejada)\" marcado vale sobre tudo: um UPDATE só, nada é lido e a data do diálogo (aqui vazia = limpar) vai para todos", async () => {
    await abrir([cartao("a"), cartao("c", { semana: null })]);
    await escolher("Subcoleção", "B");
    await clicar(document.querySelector('button[aria-label="Aplicar data de lançamento (planejada)"]') as HTMLElement);
    expect(textoDaTela()).not.toContain("Ao trocar a Coleção, a Subcoleção ou o Lançamento, a data de lançamento (planejada)");
    await aplicar();
    expect(h.leituras.filter((l) => l.startsWith("modelos:") || l.startsWith("colecoes:"))).toEqual([]);
    expect(h.gravacoes).toEqual([{ tabela: "modelos", patch: { subcolecao: "B", data_lancamento: null }, ids: ["a", "c"] }]);
    expect(h.toast.info).not.toHaveBeenCalled();
  });

  it("a gravação é UMA chamada com todos os grupos (um por data); se o banco recusa, nada foi gravado, a lista NÃO recarrega e o diálogo fica aberto", async () => {
    h.erroRpc = { code: "40P01", message: "deadlock detected" };
    await abrir([cartao("a", { semana: "1" }), cartao("c", { semana: null })]);
    await escolher("Subcoleção", "B");
    await aplicar();
    const chamadas = h.chamadasRpc.filter((c) => c.nome === "editar_cards_em_massa");
    expect(chamadas).toHaveLength(1);
    expect((chamadas[0].args._grupos as unknown[]).length).toBe(2); // o grupo de `c` (sem data) e o de `a` (com a data de B)
    expect(h.gravacoes).toEqual([]); // tudo ou nada
    expect(aoSalvar).not.toHaveBeenCalled(); // nada mudou: sem "gravação parcial"
    expect(aoFechar).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
    // o deadlock (40P01) tem texto próprio do Editar em massa (o geral fala em "salvar este produto")
    expect(h.toast.error).toHaveBeenCalledWith("Outra pessoa estava alterando os mesmos cards. Tente de novo.");
  });

  it("sem Coleção, Subcoleção nem Lançamento trocados, o diálogo não lê card nenhum e grava o UPDATE único de sempre", async () => {
    await abrir([cartao("a"), cartao("b")]);
    await escolher("Versão", "2");
    await aplicar();
    expect(h.leituras.filter((l) => l.startsWith("modelos:") || l.startsWith("colecoes:"))).toEqual([]);
    expect(h.gravacoes).toEqual([{ tabela: "modelos", patch: { versao: 2 }, ids: ["a", "b"] }]);
  });
});
