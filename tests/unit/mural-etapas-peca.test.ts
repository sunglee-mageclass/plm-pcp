// @vitest-environment happy-dom
// Mural — Task 16E: as 2 linhas de etapa NA PEÇA ("Dev: <coluna>" e "PL: <etapa>", logo ABAIXO da REF amarela e antes das datas). Molde: `mural-fotos.test.ts` (happy-dom, `createElement`, sem testing-library).
//  · as linhas vêm do CONTEXTO do quadro (`MuralEtapasContext`, posto por quem lê a config da loja UMA vez); sem contexto (peça solta, painel) não há linha nenhuma;
//  · aparecem com ou sem o interruptor "Mostrar datas nas peças" (não são data), somem abaixo de 35% de zoom (`MuralFotosLigadasContext`, o mesmo contexto que desliga as fotos);
//  · texto pequeno (11px, o piso), em até 2 linhas (`line-clamp-2`: "Corte de Piloto I/II/III" e "Prova de Roupa I…V" não podem sair todos iguais), com o nome inteiro no `title`; PL só quando há (módulo ligado + etapa);
//  · quem lê os contextos é um filho da peça: cruzar 35% de zoom ou chegar a config NÃO redesenha a peça (o `mural-fotos.test.ts` trava isso).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MuralFotosLigadasContext } from "@/components/mural/MuralFoto";
import { MuralQuadro } from "@/components/mural/MuralQuadro";
import { MuralEtapasContext } from "@/components/mural/mural-etapas-contexto";
import { MuralPeca } from "@/components/mural/MuralPeca";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { etapasDoQuadro, type EtapasDoQuadro } from "@/lib/mural/etapas";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
const pref = vi.hoisted(() => ({} as Record<string, string[]>));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: (_scope: string, _screen: string, key: string, initial: string[]) => [pref[key] ?? initial, () => {}] }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));

const LOJA = {
  status_kanban: ["Em Modelagem", "Corte de Piloto I", "Aprovado"],
  revenda_kanban_colunas: ["em_modelagem", "aprovado"],
  etapas_pl_kanban: ["Corte", "Costura", "Acabamento"],
};
const card = (over: Partial<MuralCard> = {}): MuralCard => ({
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: null,
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: {}, fotosReferencia: [],
  statusDesenvolvimento: "corte_piloto_1", statusEtapaPl: "costura", ...over,
});

let root: Root | null = null;
let container: HTMLElement | null = null;
function montar(c: MuralCard, { etapas = etapasDoQuadro(LOJA, true), fotosLigadas = true, mostrarDatas = true }: { etapas?: EtapasDoQuadro | null; fotosLigadas?: boolean; mostrarDatas?: boolean } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  let el: ReactElement = createElement(MuralPeca, { card: c, mostrarDatas });
  el = createElement(MuralFotosLigadasContext.Provider, { value: fotosLigadas }, el);
  el = createElement(MuralEtapasContext.Provider, { value: etapas }, el);
  act(() => { root!.render(el); });
}
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
});
beforeEach(() => { document.body.textContent = ""; });

const peca = () => container!.querySelector<HTMLElement>("button[data-mural-peca]")!;
const linha = (tipo: "dev" | "pl") => container!.querySelector<HTMLElement>(`[data-mural-etapa="${tipo}"]`);
/** O REF é o `span` amarelo (bg-warning) que vem logo depois da foto. */
const refSpan = () => Array.from(peca().querySelectorAll<HTMLElement>("span")).find((s) => s.className.includes("bg-warning"))!;

describe("Mural — as linhas de etapa da peça (Task 16E)", () => {
  it("Dev e PL com o NOME da loja, logo abaixo da REF (nessa ordem) e antes das datas", () => {
    montar(card());
    expect(linha("dev")!.textContent).toBe("Dev: Corte de Piloto I");
    expect(linha("pl")!.textContent).toBe("PL: Costura");
    expect(refSpan().nextElementSibling).toBe(linha("dev"));
    expect(linha("dev")!.nextElementSibling).toBe(linha("pl"));
    expect(linha("pl")!.nextElementSibling?.textContent).toContain("Lanç. 18/02");   // as datas vêm depois
  });

  it("aparecem também com 'Mostrar datas nas peças' DESLIGADO (não são data)", () => {
    montar(card(), { mostrarDatas: false });
    expect(linha("dev")).not.toBeNull();
    expect(linha("pl")).not.toBeNull();
    expect(peca().textContent).not.toContain("Lanç.");
  });

  it("peça SEM status de desenvolvimento: 'Dev: —'", () => {
    montar(card({ statusDesenvolvimento: null }));
    expect(linha("dev")!.textContent).toBe("Dev: —");
  });

  it("Dev com a chave que nenhum quadro conhece: a chave crua", () => {
    montar(card({ statusDesenvolvimento: "coluna_que_sumiu" }));
    expect(linha("dev")!.textContent).toBe("Dev: coluna_que_sumiu");
  });

  it("peça comprada (PA/PI) escreve o MESMO rótulo do quadro da loja (como a tela do card), esteja a coluna em revenda_kanban_colunas ou não", () => {
    montar(card({ origem: "revenda", statusDesenvolvimento: "aprovado" }));
    expect(linha("dev")!.textContent).toBe("Dev: Aprovado");
    act(() => { root!.unmount(); }); container!.remove();
    montar(card({ origem: "importado", statusDesenvolvimento: "corte_piloto_1" }));   // coluna que o quadro de revenda não tem: o nome da loja
    expect(linha("dev")!.textContent).toBe("Dev: Corte de Piloto I");
  });

  it("PL: só com o módulo ligado E a peça com etapa", () => {
    montar(card({ statusEtapaPl: null }));
    expect(linha("pl")).toBeNull();
    expect(linha("dev")).not.toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    montar(card(), { etapas: etapasDoQuadro(LOJA, false) });   // módulo desligado
    expect(linha("pl")).toBeNull();
    expect(linha("dev")!.textContent).toBe("Dev: Corte de Piloto I");
  });

  it("sem o contexto (config ainda não lida, peça fora do quadro): NENHUMA linha", () => {
    montar(card(), { etapas: null });
    expect(linha("dev")).toBeNull();
    expect(linha("pl")).toBeNull();
  });

  it("abaixo de 35% de zoom (fotos desligadas) as linhas SOMEM; ao voltar, voltam", () => {
    montar(card(), { fotosLigadas: false });
    expect(linha("dev")).toBeNull();
    expect(linha("pl")).toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    montar(card(), { fotosLigadas: true });
    expect(linha("dev")).not.toBeNull();
  });

  it("texto pequeno (11px, o piso) em até 2 LINHAS (não corta em 1), com o nome inteiro no title; só tokens do tema", () => {
    montar(card({ statusDesenvolvimento: "corte_piloto_1" }));
    for (const tipo of ["dev", "pl"] as const) {
      const el = linha(tipo)!;
      expect(el.className, tipo).toContain("line-clamp-2");
      expect(el.className, tipo).not.toMatch(/\btruncate\b/);
      expect(el.className, tipo).not.toMatch(/(^|\s)(block|inline|inline-block|flex|inline-flex)(\s|$)/);   // `line-clamp` é `display: -webkit-box`: outra utilidade de `display` na mesma classe pode vencer e desligar o corte (o happy-dom não aplica CSS: só a classe prova)
      expect(el.className, tipo).toContain("break-words");   // palavra comprida sem espaço quebra em vez de estourar a peça
      expect(el.className, tipo).toContain("text-[11px]");
      expect(el.className, tipo).toContain("text-muted-foreground");
      expect(el.className, tipo).not.toMatch(/text-\[(8|9|10)px\]|#[0-9a-f]{3,6}|oklch|rgb\(|hsl\(/i);
      expect(el.getAttribute("title"), tipo).toBe(el.textContent);
    }
    expect(linha("dev")!.getAttribute("title")).toBe("Dev: Corte de Piloto I");
  });

  it("a linha não muda o nome acessível da peça nem o resto (aria-label e title do botão como antes)", () => {
    montar(card());
    expect(peca().getAttribute("aria-label")).toBe("Blusa Lis (REF 1234), INT");
    expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234)");
  });
});

// ───────────────────────── no quadro de verdade: o zoom liga e desliga as linhas ─────────────────────────
describe("Mural — as linhas de etapa seguem o zoom do quadro (somem abaixo de 35%)", () => {
  const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
  const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-02-18" }, dataPadrao: null };
  const CHAVE = "vista:id:c1";
  const quadro = (zoom: number) => {
    pref[CHAVE] = [String(zoom), "0", "0"];
    const e: EntradaMural = { colecoes: [COLECAO], subcolecoes: [SUB], cards: [card()], vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
    return createElement(MuralEtapasContext.Provider, { value: etapasDoQuadro(LOJA, true) },
      createElement(MuralQuadro as any, { estado: "pronto", faixas: organizarMural(e), mostrarDatas: true, chavePref: CHAVE, onAbrirPeca: () => {}, onTentarDeNovo: () => {} }));
  };
  const montarQuadro = (zoom: number) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, quadro(zoom))); });
  };
  const clicar = (rotulo: string) => act(() => { container!.querySelector<HTMLButtonElement>(`[aria-label="${rotulo}"]`)!.click(); });

  it("com zoom 1 as linhas aparecem; com 0,2 não; cruzar 35% liga e desliga sem refazer o quadro", () => {
    class IOFalso { cb: (e: unknown[]) => void; constructor(cb: (e: unknown[]) => void) { this.cb = cb; } observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); } unobserve() {} disconnect() {} takeRecords() { return []; } }
    (globalThis as any).IntersectionObserver = IOFalso;
    montarQuadro(0.4);
    expect(linha("dev")!.textContent).toBe("Dev: Corte de Piloto I");
    expect(linha("pl")!.textContent).toBe("PL: Costura");
    clicar("Afastar");   // 0,32: abaixo de 35%
    expect(container!.querySelector('[data-testid="mural-zoom-pct"]')!.textContent).toBe("32%");
    expect(linha("dev")).toBeNull();
    expect(linha("pl")).toBeNull();
    expect(container!.querySelector("button[data-mural-peca]")).not.toBeNull();   // a peça segue lá
    clicar("Aproximar");   // 0,4 de novo
    expect(linha("dev")).not.toBeNull();
  });
});
