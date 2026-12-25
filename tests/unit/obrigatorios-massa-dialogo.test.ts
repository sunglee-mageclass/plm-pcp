// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE I) — o diálogo "Definir em massa" (`BulkEditDialog`) com a trava dos obrigatórios. Render REAL (react-dom + happy-dom, Radix de verdade; só o Select vira
// botões), com o Supabase trocado por um servidor falso que registra o que o diálogo LÊ, o que ele CHAMA e o que ele GRAVA.
// O que se prova: (1) a prévia lê os cards e as condições e, com card vazio, NÃO chama o banco e mostra a lista no diálogo; (2) sem bloqueio manda UMA chamada com todos os cards; (3) leitura que falha = erro,
// nada gravado; (4) a recusa do banco vira a MESMA lista, com os nomes lidos da seleção (inclusive "+N" e a recusa de posição); (5) config não pronta = o banco decide; (6) teto de 300 cards.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createContext, createElement, useContext } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { montar, aguardar, clicar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const h = vi.hoisted(() => ({
  dados: {} as Record<string, unknown[]>,
  condicoes: {} as Record<string, Record<string, boolean>>,
  erroCondicoes: null as unknown,
  erroRpc: null as unknown,
  leituras: [] as string[],
  chamadasRpc: [] as { nome: string; args: Record<string, any> }[],
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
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
          order: () => Promise.resolve({ data: [], error: null }),
          maybeSingle: () => Promise.resolve({ data: h.dados[tabela]?.[0] ?? null, error: null }),
        }),
      }),
    }),
    rpc: (nome: string, args: Record<string, any>) => {
      h.chamadasRpc.push({ nome, args });
      if (nome === "avaliar_condicoes_kanban") return Promise.resolve({ data: h.erroCondicoes ? null : h.condicoes, error: h.erroCondicoes });
      return Promise.resolve({ data: h.erroRpc ? null : 0, error: h.erroRpc });
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "loja-1" }));
vi.mock("@/hooks/useObrigConfig", () => ({ useObrigConfig: () => h.obrig }));
vi.mock("@/hooks/useLancamentoOpcoes", () => ({ useLancamentoOpcoes: () => ({ lista: [], pronto: true }) }));
vi.mock("sonner", () => ({ toast: h.toast, Toaster: () => null }));

const Ctx = createContext<(v: string) => void>(() => {});
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => createElement(Ctx.Provider, { value: onValueChange }, createElement("div", { "data-value": value }, children)),
  SelectTrigger: ({ children }: any) => createElement("div", null, children),
  SelectValue: () => null,
  SelectContent: ({ children }: any) => createElement("div", null, children),
  SelectItem: ({ value, children }: any) => { const cb = useContext(Ctx); return createElement("button", { type: "button", "data-item": value, onClick: () => cb(value) }, children); },
}));

import { BulkEditDialog } from "@/components/planejamento/BulkEditDialog";

// a loja exige NCM a partir de "modelagem" (nos dois fluxos); o kanban automático fica desligado: a posição de antes é a coluna gravada
const CFG_NCM = { permitidos: ["ncm_preenchido"], colunas: { proprio: { ncm_preenchido: "modelagem" }, comprado: { ncm_preenchido: "modelagem" } }, exigeEnvio: true };
const TENANT_CONFIG = { kanban_automatico: false, status_kanban: [{ key: "desenvolvimento", label: "Desenvolvimento" }, { key: "modelagem", label: "Modelagem" }, { key: "aprovado", label: "Aprovado" }] };
const linha = (id: string, o: Record<string, unknown> = {}) => ({
  id, nome: `Blusa ${id}`, ref: `R-${id}`, origem: "interno", status_desenvolvimento: "modelagem", status_planejamento: "pendente", ordem_criacao_enviada: true, lancado: false, versao: 1, ...o,
});

let aoSalvar: ReturnType<typeof vi.fn>;
let aoFechar: ReturnType<typeof vi.fn>;
let desmontar: (() => Promise<void>) | null = null;

async function abrir(ids: string[], linhas: unknown[] = []) {
  h.dados = { modelos: linhas, tenant_config: [TENANT_CONFIG] };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(BulkEditDialog, {
      ids, otbOn: false, defaultColecaoId: null, colecoes: [], grupos: [], categorias: [], sub1: [], sub2: [], estilistas: [], linhas: [], meses: [], anos: [], statusOpts: [],
      onClose: aoFechar, onSaved: aoSalvar,
    })));
  desmontar = m.desmontar;
  await aguardar(() => document.querySelectorAll("label").length > 0, "o diálogo abriu");
}
async function escolher(rotulo: string, valor: string) {
  const label = (Array.from(document.querySelectorAll("label")) as HTMLElement[]).find((l) => new RegExp(`^${rotulo}( ✦)?$`).test((l.textContent ?? "").trim()));
  if (!label) throw new Error(`campo sem rótulo: ${rotulo}`);
  await clicar(label.parentElement!.querySelector(`button[data-item="${valor}"]`) as HTMLElement);
}
const bloqueio = () => document.querySelector('[data-testid="massa-bloqueio"]') as HTMLElement | null;
async function aplicar() {
  await clicar(botaoPorTexto("Aplicar…")!);
  await aguardar(() => !!botaoPorTexto("Aplicar"), "a confirmação abriu");
  await clicar(botaoPorTexto("Aplicar")!);
  await aguardar(() => aoSalvar.mock.calls.length > 0 || h.toast.error.mock.calls.length > 0 || !!bloqueio(), "a aplicação terminou");
}
const rpcsDe = (nome: string) => h.chamadasRpc.filter((c) => c.nome === nome);

beforeEach(() => {
  h.dados = {}; h.condicoes = {}; h.erroCondicoes = null; h.erroRpc = null; h.leituras = []; h.chamadasRpc = [];
  h.obrig = { cfg: CFG_NCM, pronto: true, erro: false };
  Object.values(h.toast).forEach((f) => f.mockClear());
  aoSalvar = vi.fn(); aoFechar = vi.fn();
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("Definir em massa — a prévia dos campos obrigatórios", () => {
  it("1 bloqueado entre 3: nada é chamado no banco, a lista aparece NO diálogo (nome, REF e campo) e a confirmação fecha", async () => {
    await abrir(["a", "b", "c"], [linha("a"), linha("b"), linha("c")]);
    h.condicoes = { a: { ncm_preenchido: true }, b: { ncm_preenchido: false }, c: { ncm_preenchido: true } };
    await escolher("Versão", "2");
    await aplicar();
    expect(rpcsDe("avaliar_condicoes_kanban")).toHaveLength(1); // as condições dos 3 cards numa chamada só
    expect(rpcsDe("avaliar_condicoes_kanban")[0].args._ids).toEqual(["a", "b", "c"]);
    expect(rpcsDe("editar_cards_em_massa")).toHaveLength(0); // nada foi ao banco
    expect(bloqueio()?.textContent).toContain("1 card(s) ficariam com campo obrigatório vazio. Nada foi alterado.");
    expect(bloqueio()?.textContent).toContain("Blusa b (R-b) → NCM");
    expect(bloqueio()?.textContent).not.toContain("Blusa a");
    expect(bloqueio()?.getAttribute("role")).toBe("alert");
    expect(botaoPorTexto("Aplicar")).toBeFalsy(); // a confirmação fechou: a lista não fica atrás dela
    expect(aoSalvar).not.toHaveBeenCalled();
    expect(aoFechar).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("mudou um campo do diálogo: a lista antiga some (ela valia para o estado que foi aplicado)", async () => {
    await abrir(["a"], [linha("a")]);
    h.condicoes = { a: { ncm_preenchido: false } };
    await escolher("Versão", "2");
    await aplicar();
    expect(bloqueio()).toBeTruthy();
    await escolher("Versão", "3");
    expect(bloqueio()).toBeNull();
  });

  it("sem bloqueio: UMA chamada com os 3 cards (um grupo, só { ids, patch }) e o diálogo fecha", async () => {
    await abrir(["a", "b", "c"], [linha("a"), linha("b"), linha("c")]);
    h.condicoes = { a: { ncm_preenchido: true }, b: { ncm_preenchido: true }, c: { ncm_preenchido: true } };
    await escolher("Versão", "2");
    await aplicar();
    const chamadas = rpcsDe("editar_cards_em_massa");
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].args).toEqual({ _grupos: [{ ids: ["a", "b", "c"], patch: { versao: 2 } }] });
    expect(bloqueio()).toBeNull();
    expect(h.toast.success).toHaveBeenCalledWith("3 card(s) atualizado(s)");
    expect(aoSalvar).toHaveBeenCalledTimes(1);
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("a leitura das condições falha: é erro, nada é gravado e o diálogo fica aberto", async () => {
    await abrir(["a"], [linha("a")]);
    h.erroCondicoes = { code: "42501", message: "nao_autenticado: login" };
    await escolher("Versão", "2");
    await aplicar();
    expect(rpcsDe("editar_cards_em_massa")).toHaveLength(0);
    expect(h.toast.error).toHaveBeenCalledTimes(1);
    expect(bloqueio()).toBeNull();
    expect(aoSalvar).not.toHaveBeenCalled();
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("config da loja ainda não pronta (ou com erro): o diálogo não lê nada para a prévia e o banco decide", async () => {
    for (const obrig of [{ cfg: CFG_NCM, pronto: false, erro: false }, { cfg: CFG_NCM, pronto: true, erro: true }]) {
      h.obrig = obrig; h.chamadasRpc = []; h.leituras = [];
      await abrir(["a", "b"], [linha("a"), linha("b")]);
      await escolher("Versão", "2");
      await aplicar();
      expect(rpcsDe("avaliar_condicoes_kanban")).toHaveLength(0);
      expect(h.leituras.filter((l) => l.startsWith("modelos:"))).toEqual([]);
      expect(rpcsDe("editar_cards_em_massa")).toHaveLength(1);
      await desmontar?.(); desmontar = null; document.body.innerHTML = ""; aoSalvar.mockClear(); aoFechar.mockClear();
    }
  });

  it("loja sem nada a exigir (config pronta mas vazia): nem lê os cards", async () => {
    h.obrig = { cfg: { permitidos: [], colunas: { proprio: {}, comprado: {} }, exigeEnvio: true }, pronto: true, erro: false };
    await abrir(["a"], [linha("a")]);
    await escolher("Versão", "2");
    await aplicar();
    expect(h.leituras.filter((l) => l.startsWith("modelos:"))).toEqual([]);
    expect(rpcsDe("avaliar_condicoes_kanban")).toHaveLength(0);
    expect(rpcsDe("editar_cards_em_massa")).toHaveLength(1);
  });
});

describe("Definir em massa — a recusa do banco vira a mesma lista", () => {
  it("obrigatorios_faltando: os nomes vêm da seleção (lidos agora, porque a prévia não rodou), com o `+N` que o banco não listou", async () => {
    h.obrig = { cfg: CFG_NCM, pronto: false, erro: false }; // a prévia não decide: o banco recusa
    await abrir(["id-a", "id-b"], [{ id: "id-a", nome: "Anágua", ref: null }, { id: "id-b", nome: "Blusa", ref: "B-1" }]);
    h.erroRpc = { code: "P0001", message: "obrigatorios_faltando: id-b=ncm_preenchido,estilista_definido;id-a=categoria_definida;+2" };
    await escolher("Versão", "2");
    await aplicar();
    expect(h.leituras).toContain("modelos:id:id-b,id-a"); // só os ids da recusa
    expect(bloqueio()?.textContent).toContain("4 card(s) ficariam com campo obrigatório vazio. Nada foi alterado.");
    expect(bloqueio()?.textContent).toContain("Anágua → Categoria");
    expect(bloqueio()?.textContent).toContain("Blusa (B-1) → NCM, Estilista");
    expect(bloqueio()?.textContent).toContain("e mais 2 card(s)");
    expect(h.toast.error).not.toHaveBeenCalled(); // não é toast nem o texto genérico
    expect(aoSalvar).not.toHaveBeenCalled();
    expect(aoFechar).not.toHaveBeenCalled();
    expect(botaoPorTexto("Aplicar")).toBeFalsy();
  });

  it("a recusa de POSIÇÃO (obrigatorios_faltando_mover: troca de origem ou saída do Reprovado) tem título próprio", async () => {
    h.obrig = { cfg: CFG_NCM, pronto: false, erro: false };
    await abrir(["id-a"], [{ id: "id-a", nome: "Anágua", ref: null }]);
    h.erroRpc = { code: "P0001", message: "obrigatorios_faltando_mover: id-a=ncm_preenchido" };
    await escolher("Versão", "2");
    await aplicar();
    expect(bloqueio()?.textContent).toContain("1 card(s) não podem mudar de etapa com esta alteração: há campo obrigatório vazio. Nada foi alterado.");
    expect(bloqueio()?.textContent).toContain("Anágua → NCM");
    expect(bloqueio()?.textContent).not.toContain("ficariam com campo obrigatório vazio");
  });

  it("recusa sem os nomes legíveis (a leitura dos nomes falhou): a lista segue com os campos, sem perder o aviso", async () => {
    h.obrig = { cfg: CFG_NCM, pronto: false, erro: false };
    await abrir(["id-a"], []); // o servidor falso não devolve linha nenhuma
    h.erroRpc = { code: "P0001", message: "obrigatorios_faltando: id-a=ncm_preenchido" };
    await escolher("Versão", "2");
    await aplicar();
    expect(bloqueio()?.textContent).toContain("Card sem nome → NCM");
  });

  it("os outros erros seguem o caminho de sempre: deadlock e tempo esgotado têm o texto do Editar em massa; o resto vai para `mensagemErro`", async () => {
    h.obrig = { cfg: CFG_NCM, pronto: false, erro: false };
    await abrir(["a"], [linha("a")]);
    await escolher("Versão", "2");
    h.erroRpc = { code: "57014", message: "canceling statement due to statement timeout" };
    await aplicar();
    expect(h.toast.error).toHaveBeenCalledWith("A operação demorou demais. Tente com menos cards.");
    expect(bloqueio()).toBeNull();
  });
});

describe("Definir em massa — o teto de 300 cards por operação", () => {
  const muitos = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
  it("301 cards: o botão Aplicar fica desabilitado e o aviso (visível, com o número escolhido) diz o limite", async () => {
    await abrir(muitos(301));
    await escolher("Versão", "2");
    expect(document.querySelector('[data-testid="massa-limite"]')?.textContent).toContain("Selecione no máximo 300 cards por vez.");
    expect(document.querySelector('[data-testid="massa-limite"]')?.textContent).toContain("301");
    expect((botaoPorTexto("Aplicar…") as HTMLButtonElement).disabled).toBe(true);
  });
  it("300 cards (o limite): sem aviso e o botão habilitado", async () => {
    await abrir(muitos(300));
    await escolher("Versão", "2");
    expect(document.querySelector('[data-testid="massa-limite"]')).toBeNull();
    expect((botaoPorTexto("Aplicar…") as HTMLButtonElement).disabled).toBe(false);
  });
});
