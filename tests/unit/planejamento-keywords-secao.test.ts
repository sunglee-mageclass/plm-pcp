// @vitest-environment happy-dom
// Keywords (SEO) por produto — task 4: campo no Sheet do Planejamento (`KeywordsCampo`, renderizado por `InfoGeraisSecao`) + hook
// `useKeywordsLoja`. Harness: react-dom + happy-dom (sem testing-library), supabase mockado.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const sb = vi.hoisted(() => ({ resultado: { data: { keywords: "moda feminina" } as any, error: null as any } }));
vi.mock("@/integrations/supabase/client", () => {
  const b: any = new Proxy({}, {
    get(_, prop: string) {
      if (prop === "then") return undefined;
      if (prop === "maybeSingle") return () => Promise.resolve(sb.resultado);
      return () => b;
    },
  });
  return { supabase: { from: () => b } };
});

const { KeywordsCampo } = await import("@/components/planejamento/planejamento-detail/KeywordsCampo");
const { useKeywordsLoja, normalizarKeywordsLoja } = await import("@/hooks/useKeywordsLoja");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const fonte = (rel: string) => readFileSync(`${process.cwd()}/${rel}`, "utf8");

let root: Root | null = null;
let host: HTMLElement | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const campo = () => document.querySelector("textarea") as HTMLTextAreaElement;
const botaoVoltar = () => document.querySelector('button[aria-label="Keywords: voltar ao padrão da loja"]') as HTMLButtonElement;
const texto = () => document.body.textContent ?? "";
const fieldsetDisabled = () => (campo().closest("fieldset") as HTMLFieldSetElement).disabled;

// Digitar num <textarea> controlado do React: setter nativo + evento `input`.
async function digitar(v: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    set.call(campo(), v);
    campo().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function sair() {
  await act(async () => { campo().dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
}

type Props = Partial<{
  inicial: string | null; loja: string | null; pronto: boolean; erro: boolean; tentando: boolean; compartilhadoBloqueado: boolean; travado: boolean;
  onRecarregar: () => void;
}>;
const ultimo = { draft: null as any };
async function montar(p: Props = {}) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  function Harness() {
    const [draft, setDraft] = useState<any>({ keywords: p.inicial ?? null });
    ultimo.draft = draft;
    return createElement(KeywordsCampo, {
      draft, setDraftTracked: setDraft,
      keywordsLoja: p.loja === undefined ? "moda feminina, vestido" : p.loja,
      keywordsLojaPronto: p.pronto ?? true, keywordsLojaErro: p.erro ?? false, keywordsLojaTentando: p.tentando ?? false,
      onRecarregarKeywordsLoja: p.onRecarregar, compartilhadoBloqueado: p.compartilhadoBloqueado ?? false, travado: p.travado ?? false,
    } as any);
  }
  await act(async () => { root!.render(createElement(Harness)); });
}
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove(); root = null; host = null;
});

describe("KeywordsCampo (render)", () => {
  it("herdado: mostra o padrão da loja + selo 'padrão da loja'; ↺ desabilitado", async () => {
    await montar({ inicial: null });
    expect(campo().value).toBe("moda feminina, vestido");
    expect(texto()).toContain("padrão da loja");
    expect(botaoVoltar().disabled).toBe(true);
    expect(campo().getAttribute("data-colab-path")).toBe("keywords");
    expect(campo().getAttribute("aria-label")).toBe("Keywords (SEO)");
    expect(campo().getAttribute("rows")).toBe("2");
    expect(fieldsetDisabled()).toBe(false);
  });

  it("digitar diferente do padrão vira próprio (selo some, ↺ habilita)", async () => {
    await montar({ inicial: null });
    await digitar("linho, verao");
    expect(ultimo.draft.keywords).toBe("linho, verao");
    expect(campo().value).toBe("linho, verao");
    expect(texto()).not.toContain("padrão da loja");
    expect(botaoVoltar().disabled).toBe(false);
  });

  it("digitar igual ao padrão mantém herdado (null)", async () => {
    await montar({ inicial: "outro" });
    await digitar("moda feminina, vestido");
    expect(ultimo.draft.keywords).toBeNull();
    expect(texto()).toContain("padrão da loja");
  });

  it("↺ volta a herdar (null) e mostra o padrão de novo", async () => {
    await montar({ inicial: "linho" });
    expect(campo().value).toBe("linho");
    await act(async () => { botaoVoltar().click(); });
    expect(ultimo.draft.keywords).toBeNull();
    expect(campo().value).toBe("moda feminina, vestido");
  });

  it("apagar tudo / só espaços e sair do campo volta a herdar (Review Focus 3)", async () => {
    await montar({ inicial: "linho" });
    await digitar("   ");
    await sair();
    expect(ultimo.draft.keywords).toBeNull();
    await digitar("abc");
    await digitar("");
    await sair();
    expect(ultimo.draft.keywords).toBeNull();
  });

  it("travado pela Integração (trava.has('keywords')): campo desabilitado + 'i' de travado", async () => {
    await montar({ inicial: "x", travado: true });
    expect(fieldsetDisabled()).toBe(true);
    expect(document.querySelector('[role="button"][aria-label="Keywords travadas pela Integração"]')).not.toBeNull();
  });

  it("sem permissão compartilhada: desabilitado (e sem o 'i' de travado)", async () => {
    await montar({ compartilhadoBloqueado: true });
    expect(fieldsetDisabled()).toBe(true);
    expect(document.querySelector('[role="button"][aria-label="Keywords travadas pela Integração"]')).toBeNull();
  });

  it("o 'i' de ajuda fica FORA do fieldset (abre mesmo com o campo travado)", async () => {
    await montar({ travado: true });
    const info = document.querySelector('[role="button"][aria-label="Como funcionam as Keywords?"]')!;
    expect(info).not.toBeNull();
    expect(info.closest("fieldset")).toBeNull();
  });

  it("carregando o padrão: desabilitado + 'Carregando o padrão da loja…' e sem selo (Review Focus 2)", async () => {
    await montar({ pronto: false, loja: null });
    expect(fieldsetDisabled()).toBe(true);
    expect(texto()).toContain("Carregando o padrão da loja…");
    expect(document.querySelector('[role="alert"]')).toBeNull();
    // Cosmético (task 6): enquanto carrega o campo mostra "…" (como o Título), sem mexer no valor do Draft.
    expect((document.querySelector("#keywords-seo") as HTMLTextAreaElement).value).toBe("…");
    expect(ultimo.draft.keywords).toBeNull();
  });

  it("erro na 1ª carga: aviso + 'Tentar de novo' chama recarregar; campo segue travado", async () => {
    const onRecarregar = vi.fn();
    await montar({ pronto: false, erro: true, loja: null, onRecarregar });
    expect(fieldsetDisabled()).toBe(true);
    expect(texto()).toContain("Não foi possível carregar as keywords da loja.");
    expect(texto()).not.toContain("Carregando o padrão");
    const b = Array.from(document.querySelectorAll('button, [role="button"]')).find((x) => x.textContent?.includes("Tentar de novo")) as HTMLElement;
    await act(async () => { b.click(); });
    expect(onRecarregar).toHaveBeenCalledTimes(1);
  });

  it("erro + releitura em andamento: botão vira 'Tentando…' e fica desabilitado (task 6)", async () => {
    const onRecarregar = vi.fn();
    await montar({ pronto: false, erro: true, tentando: true, loja: null, onRecarregar });
    const b = Array.from(document.querySelectorAll('button, [role="button"]')).find((x) => x.textContent?.includes("Tentando…")) as HTMLElement;
    expect(b).toBeTruthy();
    expect(b.getAttribute("aria-disabled")).toBe("true"); // BotaoLeitura (div role=button): o "desabilitado" é aria-disabled, não `disabled` (C-056)
    expect(texto()).toContain("Não foi possível carregar as keywords da loja.");
    expect(texto()).not.toContain("Tentar de novo");
  });

  it("loja SEM padrão + produto sem próprias: campo vazio, SEM selo 'padrão da loja' (não mente) e dica explícita", async () => {
    await montar({ inicial: null, loja: null });
    expect(campo().value).toBe("");
    expect(texto()).toContain("A loja não tem keywords padrão");
    expect(Array.from(document.querySelectorAll("*")).some((e) => e.children.length === 0 && e.textContent === "padrão da loja")).toBe(false);
    await digitar("novas, keywords");
    expect(ultimo.draft.keywords).toBe("novas, keywords");
  });
});

describe("InfoGeraisSecao / PlanejamentoDetail (fonte)", () => {
  const ig = fonte("src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx");
  const pd = fonte("src/components/planejamento/PlanejamentoDetail.tsx");
  it("Keywords vêm logo depois do Título e antes da Descrição; trava e permissão compartilhada ligadas", () => {
    const iTit = ig.indexOf('<Label htmlFor="titulo-pagina">');
    const iKw = ig.indexOf("<KeywordsCampo");
    const iDesc = ig.indexOf("<Label>Descrição do produto</Label>");
    expect(iKw).toBeGreaterThan(iTit);
    expect(iDesc).toBeGreaterThan(iKw);
    expect(ig).toContain('travado={trava.has("keywords")}');
    expect(ig).toContain("compartilhadoBloqueado={compartilhadoBloqueado}");
  });
  it("PlanejamentoDetail lê o padrão da loja e passa as 4 props", () => {
    expect(pd).toContain("const keywordsLoja = useKeywordsLoja(tenantIdAtivo);");
    expect(pd).toContain("keywordsLoja={keywordsLoja.valor}");
    expect(pd).toContain("keywordsLojaPronto={keywordsLoja.pronto}");
    expect(pd).toContain("keywordsLojaErro={keywordsLoja.erro}");
    expect(pd).toContain("keywordsLojaTentando={keywordsLoja.tentando}");
    expect(pd).toContain("onRecarregarKeywordsLoja={keywordsLoja.recarregar}");
  });
});

describe("useKeywordsLoja", () => {
  const colhido = { v: null as any };
  async function montarHook(tenantId: string | null, espera = 20) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function H() { colhido.v = useKeywordsLoja(tenantId); return null; }
    await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(H))); });
    await tick(espera);
  }
  beforeEach(() => { sb.resultado = { data: { keywords: "  moda  " }, error: null }; });

  it("normaliza (aparado) e fica pronto", async () => {
    await montarHook("t1");
    expect(colhido.v).toMatchObject({ valor: "moda", pronto: true, erro: false });
  });
  it("só-espaços / vazio / linha ausente = null, mas pronto (sucesso)", async () => {
    sb.resultado = { data: { keywords: "   " }, error: null };
    await montarHook("t1");
    expect(colhido.v).toMatchObject({ valor: null, pronto: true, erro: false });
    await act(async () => { root!.unmount(); }); host!.remove();
    sb.resultado = { data: null, error: null };
    await montarHook("t1");
    expect(colhido.v).toMatchObject({ valor: null, pronto: true });
  });
  it("erro de leitura LANÇA: pronto=false, erro=true (nunca vira 'sem padrão')", async () => {
    sb.resultado = { data: null, error: { message: "boom" } };
    await montarHook("t1", 1300); // o hook tem `retry: 1` (1 nova tentativa após ~1 s) antes de assumir o erro
    expect(colhido.v).toMatchObject({ valor: null, pronto: false, erro: true });
  });
  it("sem tenant: query desligada (não pronto, sem erro)", async () => {
    await montarHook(null);
    expect(colhido.v).toMatchObject({ pronto: false, erro: false });
  });
  it("normalizarKeywordsLoja", () => {
    expect(normalizarKeywordsLoja(null)).toBeNull();
    expect(normalizarKeywordsLoja(" a, b ")).toBe("a, b");
    expect(normalizarKeywordsLoja("")).toBeNull();
  });
});
