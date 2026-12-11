// @vitest-environment happy-dom
// Render/unit — card "Lançamentos" de Cadastro › Atributos (`LancamentosCard`) + o hook de leitura (`buscarLancamentoOpcoes`).
// Lista com nome + número interno discreto + "em uso (N ocorrências)"; adicionar / renomear / remover (lixeira desabilitada em uso); erro do servidor
// traduzido; banco SEM a tabela = padrão 1..5 sem quebrar. Sem JSX (o vitest do repo só pega `*.test.ts`): `createElement`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
const lerLista = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ order: () => lerLista() }) }) }),
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
const toastErro = vi.fn();
const toastOk = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastErro(...a), success: (...a: unknown[]) => toastOk(...a) } }));

import { LancamentosCard } from "@/components/cadastro/LancamentosCard";
import { buscarLancamentoOpcoes, useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let roots: Array<{ root: Root; el: HTMLElement }> = [];
let qc: QueryClient;

function montar(el: ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, el)); });
  roots.push({ root, el: container });
  return container;
}
async function esperar(cond: () => boolean, ms = 2000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timeout esperando a condição");
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}
const corpo = () => document.body.textContent ?? "";
const botao = (rotulo: string, escopo: ParentNode = document.body) =>
  Array.from(escopo.querySelectorAll("button")).find((b) => b.getAttribute("aria-label") === rotulo || (b.textContent ?? "").trim() === rotulo) as HTMLButtonElement | undefined;
const linhas = () => Array.from(document.body.querySelectorAll("table tbody tr")) as HTMLTableRowElement[];
function digitar(input: HTMLInputElement, v: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { set.call(input, v); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
const clicar = (el: HTMLElement) => act(() => { el.click(); });

const ROWS = [
  { id: "id-1", numero: 1, nome: "A" },
  { id: "id-2", numero: 2, nome: "Verão" },
  { id: "id-3", numero: 3, nome: "3" },
];
const USO = [{ numero: 1, qtd: 4 }, { numero: 2, qtd: 0 }];

function respostas({ lista = ROWS, uso = USO as unknown, salvar = { data: { id: "x" }, error: null } as any, excluir = { data: null, error: null } as any } = {}) {
  lerLista.mockResolvedValue({ data: lista, error: null });
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "lancamento_opcoes_uso") return { data: uso, error: null };
    if (nome === "lancamento_opcao_salvar") return salvar;
    if (nome === "lancamento_opcao_excluir") return excluir;
    return { data: null, error: null };
  });
}
const chamadas = (nome: string) => rpc.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  rpc.mockReset(); lerLista.mockReset(); toastErro.mockReset(); toastOk.mockReset();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
  roots = [];
  document.body.innerHTML = "";
});

async function abrir(props: Record<string, unknown> = {}) {
  montar(createElement(LancamentosCard, props as any));
  // enquanto a lista do banco não chega a tela mostra o padrão 1..5 (sem quebrar): espera o dado REAL e a contagem de uso.
  await esperar(() => corpo().includes("Verão") && !corpo().includes("…"));
}

describe("LancamentosCard — lista", () => {
  it("mostra nome, número interno e 'em uso (N ocorrências)'; a lixeira do que está em uso fica desabilitada com o motivo", async () => {
    respostas();
    await abrir();
    const [r1, r2, r3] = linhas();
    expect(r1.textContent).toContain("A");
    expect(r1.textContent).toContain("em uso (4 ocorrências)");
    expect(r2.textContent).toContain("Verão");
    expect(r2.textContent).toContain("sem uso");
    expect(r3.textContent).toContain("sem uso"); // número sem linha no uso = 0
    const lixo1 = botao("Remover", r1)!;
    expect(lixo1.disabled).toBe(true);
    expect(lixo1.title).toBe("Em uso (4 ocorrências) — não pode ser removido");
    expect(botao("Remover", r2)!.disabled).toBe(false);
  });

  it("sem a contagem de uso (RPC falhou) a lixeira fica travada: nunca se remove às cegas", async () => {
    respostas();
    rpc.mockImplementation(async (nome: string) => (nome === "lancamento_opcoes_uso" ? { data: null, error: { code: "42501", message: "x" } } : { data: null, error: null }));
    montar(createElement(LancamentosCard, {}));
    await esperar(() => corpo().includes("Verão") && corpo().includes("não verificado"));
    for (const r of linhas()) expect(botao("Remover", r)!.disabled).toBe(true);
  });

  it("somente leitura: sem 'Novo lançamento' e sem ações por linha", async () => {
    respostas();
    await abrir({ readOnly: true });
    expect(botao("Novo lançamento")).toBeUndefined();
    expect(botao("Renomear")).toBeUndefined();
    expect(botao("Remover")).toBeUndefined();
  });
});

describe("LancamentosCard — última opção e nome-número (I1a, M5)", () => {
  it("só 1 linha na loja: a lixeira fica desabilitada, com o motivo (o servidor recusaria lancamento_ultima_opcao); renomear segue livre", async () => {
    respostas({ lista: [{ id: "id-9", numero: 9, nome: "Única" }], uso: [] });
    montar(createElement(LancamentosCard, {}));
    await esperar(() => corpo().includes("Única") && corpo().includes("sem uso"));
    const lixo = botao("Remover", linhas()[0])!;
    expect(lixo.disabled).toBe(true);
    expect(lixo.title).toMatch(/pelo menos um lançamento/);
    expect(botao("Renomear", linhas()[0])!.disabled).toBe(false);
    expect(botao("Novo lançamento")).toBeDefined();
  });

  it("2 ou mais linhas: a lixeira da que está sem uso volta a funcionar", async () => {
    respostas();
    await abrir();
    expect(botao("Remover", linhas()[1])!.disabled).toBe(false);
  });

  it("nome só de dígitos e diferente do nº interno mostra o aviso âmbar; nome = número, letra ou palavra não", async () => {
    respostas({ lista: [{ id: "id-1", numero: 1, nome: "3" }, { id: "id-2", numero: 2, nome: "2" }, { id: "id-3", numero: 3, nome: "Verão" }], uso: [] });
    montar(createElement(LancamentosCard, {}));
    await esperar(() => corpo().includes("Verão") && corpo().includes("sem uso"));
    const [r1, r2, r3] = linhas();
    expect(r1.textContent).toMatch(/O nome “3” é um número diferente do nº interno \(1\)/);
    expect(r1.textContent).toMatch(/o nome vale antes do número/);
    expect(r2.textContent).not.toMatch(/é um número diferente/);
    expect(r3.textContent).not.toMatch(/é um número diferente/);
  });
});

describe("LancamentosCard — adicionar / renomear / remover chamam as RPCs", () => {
  it("renomear manda o _id da linha e o nome novo (sem espaços nas pontas)", async () => {
    respostas();
    await abrir();
    clicar(botao("Renomear", linhas()[1])!);
    const input = document.body.querySelector('input[aria-label="Nome do lançamento"]') as HTMLInputElement;
    expect(input.value).toBe("Verão");
    digitar(input, "  Outono ");
    clicar(botao("Salvar nome")!);
    await esperar(() => chamadas("lancamento_opcao_salvar").length === 1);
    expect(chamadas("lancamento_opcao_salvar")[0][1]).toEqual({ _id: "id-2", _nome: "Outono" });
  });

  it("adicionar manda _id null (o servidor dá o próximo número)", async () => {
    respostas();
    await abrir();
    clicar(botao("Novo lançamento")!);
    await esperar(() => !!document.getElementById("lancamento-novo-nome"));
    expect(botao("Adicionar")!.disabled).toBe(true); // nome vazio
    digitar(document.getElementById("lancamento-novo-nome") as HTMLInputElement, "B");
    clicar(botao("Adicionar")!);
    await esperar(() => chamadas("lancamento_opcao_salvar").length === 1);
    expect(chamadas("lancamento_opcao_salvar")[0][1]).toEqual({ _id: null, _nome: "B" });
  });

  it("remover (sem uso) confirma e chama a RPC com o _id", async () => {
    respostas();
    await abrir();
    clicar(botao("Remover", linhas()[1])!);
    await esperar(() => document.body.textContent!.includes("Remover “Verão”?"));
    const confirmar = Array.from(document.body.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === "Remover") as HTMLButtonElement;
    clicar(confirmar);
    await esperar(() => chamadas("lancamento_opcao_excluir").length === 1);
    expect(chamadas("lancamento_opcao_excluir")[0][1]).toEqual({ _id: "id-2" });
  });

  it("erro do servidor sai em PT (nome repetido)", async () => {
    respostas({ salvar: { data: null, error: { code: "P0001", message: "lancamento_nome_repetido" } } });
    await abrir();
    clicar(botao("Renomear", linhas()[1])!);
    digitar(document.body.querySelector('input[aria-label="Nome do lançamento"]') as HTMLInputElement, "A");
    clicar(botao("Salvar nome")!);
    await esperar(() => toastErro.mock.calls.length === 1);
    expect(String(toastErro.mock.calls[0][0])).toMatch(/Já existe um lançamento com este nome/);
  });
});

describe("useLancamentoOpcoes — estados que as telas leem (pronto / erro / tabelaAusente / ehPadrao)", () => {
  type Foto = ReturnType<typeof useLancamentoOpcoes>;
  function sonda() {
    const ref: { v: Foto | null } = { v: null };
    function Sonda() { ref.v = useLancamentoOpcoes(); return null; }
    montar(createElement(Sonda));
    return ref;
  }
  it("lista da loja chegou: pronto, sem erro, não é padrão", async () => {
    lerLista.mockResolvedValue({ data: ROWS, error: null });
    const r = sonda();
    await esperar(() => r.v!.pronto);
    expect(r.v).toMatchObject({ pronto: true, erro: false, ehPadrao: false, tabelaAusente: false });
    expect(r.v!.lista.map((o) => o.nome)).toEqual(["A", "Verão", "3"]);
  });
  it("carregando: NÃO pronto (quem grava por esta lista espera), lista = padrão só para a tela não quebrar", async () => {
    lerLista.mockReturnValue(new Promise(() => {}));
    const r = sonda();
    await act(async () => { await new Promise((x) => setTimeout(x, 20)); });
    expect(r.v).toMatchObject({ pronto: false, erro: false, ehPadrao: true, tabelaAusente: false });
    expect(r.v!.lista).toHaveLength(5);
  });
  it("1ª carga com erro: NÃO pronto, erro = true (as telas desabilitam e oferecem 'Tentar de novo'); não é 'tabela ausente'", async () => {
    lerLista.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied" } });
    const r = sonda();
    await esperar(() => r.v!.erro);
    expect(r.v).toMatchObject({ pronto: false, erro: true, tabelaAusente: false });
  });
  it("tabela AUSENTE: pronto + padrão + tabelaAusente (só-leitura); tabela VAZIA: pronto, lista [] e NÃO é tabelaAusente (editável)", async () => {
    lerLista.mockResolvedValue({ data: null, error: { code: "42P01", message: "relation does not exist" } });
    const a = sonda();
    await esperar(() => a.v!.pronto);
    expect(a.v).toMatchObject({ ehPadrao: true, tabelaAusente: true, erro: false });
    expect(a.v!.lista).toHaveLength(5);
    for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
    roots = [];
    qc.clear();
    lerLista.mockResolvedValue({ data: [], error: null });
    const v = sonda();
    await esperar(() => v.v!.pronto);
    expect(v.v).toMatchObject({ ehPadrao: false, tabelaAusente: false, erro: false });
    expect(v.v!.lista).toEqual([]);
  });
});

describe("banco SEM a tabela = padrão 1..5 só-leitura; tabela que existe e está vazia = lista vazia EDITÁVEL (I1b)", () => {
  it("buscarLancamentoOpcoes: tabela ausente (42P01/PGRST205) → padrão; tabela vazia → []; outro erro SOBE", async () => {
    lerLista.mockResolvedValueOnce({ data: [], error: null });
    expect(await buscarLancamentoOpcoes("t1")).toEqual([]);
    lerLista.mockResolvedValueOnce({ data: null, error: { code: "42P01", message: "relation does not exist" } });
    expect(await buscarLancamentoOpcoes("t1")).toEqual([...LANCAMENTOS_PADRAO]);
    lerLista.mockResolvedValueOnce({ data: null, error: { code: "PGRST205", message: "schema cache" } });
    expect(await buscarLancamentoOpcoes("t1")).toEqual([...LANCAMENTOS_PADRAO]);
    lerLista.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "permission denied" } });
    await expect(buscarLancamentoOpcoes("t1")).rejects.toMatchObject({ code: "42501" });
  });

  it("TABELA VAZIA (existe, 0 linhas): o card é editável — 'Novo lançamento' visível, aviso de 'nenhum lançamento', sem o aviso do banco desatualizado", async () => {
    lerLista.mockResolvedValue({ data: [], error: null });
    rpc.mockImplementation(async (nome: string) => (nome === "lancamento_opcoes_uso" ? { data: [], error: null } : { data: null, error: null }));
    montar(createElement(LancamentosCard, {}));
    await esperar(() => corpo().includes("Nenhum lançamento cadastrado"));
    expect(linhas()).toHaveLength(0);
    expect(botao("Novo lançamento")).toBeDefined();
    expect(corpo()).not.toContain("o banco precisa ser atualizado");
    expect(corpo()).not.toContain("lançamentos padrão");
    clicar(botao("Novo lançamento")!);
    await esperar(() => !!document.getElementById("lancamento-novo-nome"));
    digitar(document.getElementById("lancamento-novo-nome") as HTMLInputElement, "A");
    clicar(botao("Adicionar")!);
    await esperar(() => chamadas("lancamento_opcao_salvar").length === 1);
    expect(chamadas("lancamento_opcao_salvar")[0][1]).toEqual({ _id: null, _nome: "A" });
  });

  it("o card mostra o padrão como só-leitura, com o aviso, sem 'Novo lançamento' e sem consultar o uso (tabela AUSENTE)", async () => {
    lerLista.mockResolvedValue({ data: null, error: { code: "PGRST205", message: "schema cache" } });
    rpc.mockResolvedValue({ data: [], error: null });
    montar(createElement(LancamentosCard, {}));
    await esperar(() => linhas().length === 5 && corpo().includes("lançamentos padrão"));
    expect(linhas().map((r) => r.querySelector("td")!.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    expect(botao("Novo lançamento")).toBeUndefined();
    expect(botao("Renomear")).toBeUndefined();
    expect(chamadas("lancamento_opcoes_uso")).toHaveLength(0);
  });
});
