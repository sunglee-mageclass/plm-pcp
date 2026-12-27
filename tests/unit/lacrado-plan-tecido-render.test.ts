// @vitest-environment happy-dom
// Lacrado (dez/2026) × Plan. Tecido — RENDER real do `ModelCard` e conferência da fiação do `PlanTecidoSheet`. Produto lacrado trava SÓ a grade (pç por cor, proporção,
// X da cor com grade, tirar o tecido que tem grade, "Distribuir por loja" só leitura); tecido, forro, consumo, loss e "+ tecido/+ forro" seguem livres — por isso NÃO é a faixa
// "Só leitura" do card travado. Molde: plan-tecido-card-travado.test.ts.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { ModelCard } from "@/components/plan-tecido/ModelCard";
import { toast } from "sonner";
import type { PtSlot, PtVariante } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ctl = vi.hoisted(() => ({ erroDelete: null as null | { code: string; message: string; details?: string } }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: any = new Proxy(() => chain, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : chain),
    apply: () => chain,
  });
  // `from("modelos")` devolve uma cadeia cujo resultado é controlado pelo teste (o DELETE do "Limpar slot" de um card criado).
  const modelos: any = new Proxy(() => modelos, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: null, error: ctl.erroDelete }) : modelos),
    apply: () => modelos,
  });
  return { supabase: { from: (t: string) => (t === "modelos" ? modelos : chain), rpc: () => Promise.resolve({ data: null, error: null }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null, useIntegracaoEstados: () => ({}) }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
const SEM_OC_EM_DIA = { porId: new Map<string, string>(), pronto: true, erro: false, recarregando: false, recarregar: async () => undefined }; // a leitura dos pedidos de compra (Deploy E b) chega ao card por PROP; não é o assunto deste teste: sem OC e em dia

const cor = (n: number, pc: number): PtVariante => ({
  variante_tecido_id: `vt${n}`, cor_id: `c${n}`, cor_apelido_id: null, ordem: n, multiplicador: 1,
  grades: pc > 0 ? { "40|M": pc } : {}, grade_total: pc, label: `Cor ${n}`, cor_nome: `Cor ${n}`,
});
const slot = (pcs: number[]): PtSlot => ({
  id: "s1", slot_index: 0, modelo_id: "m1", nome: "VESTIDO X", ref: "VX1", proporcoes: { "40|M": 1 }, tamanho_tipo: "letra",
  materiais: [{ id: "mat1", tipo: "tecido", numero: 1, artigo_id: "art1", artigo_nome: "Crepe", consumo: 1.4, loss_percent: 0, ordem: 0, variantes: pcs.map((p, i) => cor(i + 1, p)) }],
});

let desmontar: Array<() => void> = [];
function montarCtl(props: Record<string, unknown>, pcs = [40]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const renderiza = (p: Record<string, unknown>) => {
    act(() => {
      root.render(createElement(QueryClientProvider, { client: qc }, createElement(ModelCard, { onChange: () => {}, cardsComOc: SEM_OC_EM_DIA, slot: slot(pcs), colecaoId: "c1", open: true, onToggleOpen: () => {}, tamanhos: ["38|P", "40|M"], ...p } as any)));
    });
  };
  renderiza(props);
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return { c: container, qc, rerender: renderiza };
}
function renderCard(props: Record<string, unknown>, pcs = [40]) { return montarCtl(props, pcs).c; }
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; ctl.erroDelete = null; vi.mocked(toast.error).mockClear(); });

const LACRE = { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Bia" };
const botoes = (c: HTMLElement) => [...c.querySelectorAll("button")] as HTMLButtonElement[];
const textoBotoes = (c: HTMLElement) => botoes(c).map((b) => b.textContent ?? "");
const faixaLacre = (c: HTMLElement) => c.querySelector('[data-testid="aviso-grade-lacrada"]')?.textContent ?? null;
const faixaSoLeitura = (c: HTMLElement) => [...c.querySelectorAll("div")].find((d) => d.textContent?.startsWith("Só leitura"))?.textContent ?? null;
const pcInputs = (c: HTMLElement) => [...c.querySelectorAll("input")].filter((i) => (i.getAttribute("data-colab-path") ?? "").startsWith("pt-grade:")) as HTMLInputElement[];
const propInputs = (c: HTMLElement) => [...c.querySelectorAll("input")].filter((i) => (i.getAttribute("data-colab-path") ?? "").startsWith("pt-prop:")) as HTMLInputElement[];
const consumoInput = (c: HTMLElement) => [...c.querySelectorAll("input")].find((i) => (i.getAttribute("data-colab-path") ?? "").startsWith("pt-consumo:")) as HTMLInputElement;
const lossInput = (c: HTMLElement) => [...c.querySelectorAll("input")].find((i) => (i.getAttribute("data-colab-path") ?? "").startsWith("pt-loss:")) as HTMLInputElement;
const botaoOcultar = (c: HTMLElement) => botoes(c).filter((b) => b.getAttribute("aria-label") === "Ocultar cor neste produto");

describe("ModelCard — produto LACRADO trava SÓ a grade", () => {
  it("aberto: sem faixa, pç e proporção editáveis, X da cor liberado", () => {
    const c = renderCard({});
    expect(faixaLacre(c)).toBeNull();
    expect(pcInputs(c).length).toBeGreaterThan(0);
    expect(pcInputs(c).every((i) => !i.disabled)).toBe(true);
    expect(propInputs(c).length).toBeGreaterThan(0);
    expect(propInputs(c).every((i) => !i.disabled)).toBe(true);
    expect(botaoOcultar(c).every((b) => !b.disabled)).toBe(true);
  });

  it("lacre explícito aberto (lacrado:false) também é aberto", () => {
    const c = renderCard({ lacre: { lacrado: false, em: null, porNome: null } });
    expect(faixaLacre(c)).toBeNull();
    expect(pcInputs(c).every((i) => !i.disabled)).toBe(true);
  });

  it("lacrado: faixa com o texto e o nome de quem fechou; pç e proporção desabilitados", () => {
    const c = renderCard({ lacre: LACRE });
    expect(faixaLacre(c)).toBe("Grade travada: produto lacrado por Bia. Para mudar a grade, reabra o lacrado.");
    expect(pcInputs(c).length).toBeGreaterThan(0);
    expect(pcInputs(c).every((i) => i.disabled)).toBe(true);
    expect(propInputs(c).length).toBeGreaterThan(0);
    expect(propInputs(c).every((i) => i.disabled)).toBe(true);
  });

  it("lacrado: NÃO é a faixa 'Só leitura' — consumo, % loss, + tecido e + forro seguem livres", () => {
    const c = renderCard({ lacre: LACRE });
    expect(faixaSoLeitura(c)).toBeNull();
    expect(consumoInput(c).disabled).toBe(false);
    expect(lossInput(c).disabled).toBe(false);
    expect(textoBotoes(c).some((t) => t.includes("+ tecido"))).toBe(true);
    expect(textoBotoes(c).some((t) => t.includes("+ forro"))).toBe(true);
    const selectArtigo = c.querySelector("select") as HTMLSelectElement; // o tecido continua trocável
    expect(selectArtigo.disabled).toBe(false);
    expect(textoBotoes(c).some((t) => t.includes("adicionar cor"))).toBe(true); // cor nova (sem peças) entra
  });

  it("lacrado antigo (sem nome de quem fechou): texto sem 'por'", () => {
    const c = renderCard({ lacre: { lacrado: true, em: null, porNome: null } });
    expect(faixaLacre(c)).toBe("Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado.");
  });

  it("lacrado + enviado à Explosão: as duas faixas (cada uma com o seu texto)", () => {
    const c = renderCard({ lacre: LACRE, travado: true });
    expect(faixaSoLeitura(c)).toBe("Só leitura — na Explosão");
    expect(faixaLacre(c)).toContain("Grade travada");
  });

  it("X da cor: a que tem grade fica desabilitada com o motivo; a sem peça depois da última com peça sai", () => {
    const c = renderCard({ lacre: LACRE }, [40, 0]);
    const xs = botaoOcultar(c); // a lista é ordenada pelo nome da cor: Cor 1 (40 pç), Cor 2 (0 pç)
    expect(xs).toHaveLength(2);
    expect(xs[0].disabled).toBe(true);
    expect(xs[0].title).toContain("Esta cor tem grade lacrada");
    expect(xs[1].disabled).toBe(false);
  });

  it("X da cor sem peça que vem ANTES de uma com peça: desabilitado pelo motivo 'ordem'", () => {
    const c = renderCard({ lacre: LACRE }, [0, 40]);
    const xs = botaoOcultar(c);
    expect(xs[0].disabled).toBe(true);
    expect(xs[0].title).toContain("mudariam de posição");
    expect(xs[1].disabled).toBe(true);
  });

  it("o bloco do Tecido 1 com grade não sai (X do cabeçalho do material desabilitado)", () => {
    const c = renderCard({ lacre: LACRE });
    const xMaterial = botoes(c).find((b) => b.title?.startsWith("Grade travada"));
    expect(xMaterial).toBeTruthy();
    expect(xMaterial!.disabled).toBe(true);
  });
});

const DICA = "Produto fechado: reabra o lacrado para excluir";
const abrirMenu = (c: HTMLElement) => { act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); }); };
const limparSlot = () => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Limpar slot")) as HTMLButtonElement | undefined;
const botaoApagar = () => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Apagar e voltar para vaga")) as HTMLButtonElement | undefined;
const espera = () => new Promise((r) => setTimeout(r, 0));

describe("ModelCard — 'Limpar slot' de card (apaga o card em `modelos`) e o lacrado", () => {
  it("aberto: 'Limpar slot' habilitado, sem dica", () => {
    const c = renderCard({});
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(false);
    expect(limparSlot()!.title).toBe("");
  });

  it("lacrado: 'Limpar slot' desabilitado com a dica 'Produto fechado: reabra o lacrado para excluir'", () => {
    const c = renderCard({ lacre: LACRE });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe(DICA);
  });

  it("vaga (slot sem card) não tem lacre nem a trava: 'Limpar slot' só zera o rascunho", () => {
    const c = renderCard({ slot: { ...slot([40]), modelo_id: null } });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(false);
  });

  it("o lacre chega com o diálogo JÁ ABERTO: o botão de apagar desabilita e a frase aparece; o card e o que foi digitado ficam na tela", async () => {
    const onChange = vi.fn();
    const { c, rerender } = montarCtl({ onChange });
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    expect(botaoApagar()!.disabled).toBe(false);
    expect(document.body.querySelector('[data-testid="aviso-excluir-card-lacrado"]')).toBeNull();
    rerender({ onChange, lacre: LACRE }); // a releitura da lista trouxe o lacre
    expect(botaoApagar()!.disabled).toBe(true);
    expect(document.body.querySelector('[data-testid="aviso-excluir-card-lacrado"]')?.textContent).toBe(`${DICA}.`);
    await act(async () => { botaoApagar()!.click(); await espera(); });
    expect(onChange).not.toHaveBeenCalled(); // nada foi apagado nem esvaziado
    expect(c.textContent).toContain("VESTIDO X");
  });

  it("a recusa do banco (`lacrado_card_excluir`, aba que ainda não sabia do lacre): vira mensagem, relê a lista, o diálogo fecha e NADA some da tela", async () => {
    ctl.erroDelete = { code: "42501", message: "lacrado_card_excluir", details: "Bia" };
    const onChange = vi.fn();
    const { c, qc } = montarCtl({ onChange });
    const invalida = vi.spyOn(qc, "invalidateQueries");
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    await act(async () => { botaoApagar()!.click(); await espera(); await espera(); });
    expect(toast.error).toHaveBeenCalledWith("Este produto está fechado (Lacrado) por Bia. Reabra o lacrado para excluir.");   // o texto único de `erro-mensagem.ts`, não a frase local
    expect(invalida).toHaveBeenCalledWith({ queryKey: ["plan-tecido-modelos", "c1"] });
    expect(onChange).not.toHaveBeenCalled(); // o slot local NÃO foi esvaziado
    expect(c.textContent).toContain("VESTIDO X");
    expect(botaoApagar()).toBeUndefined(); // o diálogo fechou (a mensagem está no aviso)
  });

  it("outro erro do banco ao apagar segue com a mensagem de sempre (não vira a frase do lacre)", async () => {
    ctl.erroDelete = { code: "23503", message: "violates foreign key constraint" };
    const { c } = montarCtl({});
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    await act(async () => { botaoApagar()!.click(); await espera(); await espera(); });
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.error).mock.calls[0][0]).not.toBe(`${DICA}.`);
  });
});

describe("fiação do PlanTecidoSheet (conferência de fonte)", () => {
  const fonte = readFileSync("src/components/plan-tecido/PlanTecidoSheet.tsx", "utf8");

  it("a lista de cards (`plan-tecido-modelos`) já traz o lacre (lacrado, lacrado_em, lacrado_por_nome)", () => {
    expect(fonte).toMatch(/custo_fechado_em, lacrado, lacrado_em, lacrado_por_nome,/);
  });
  it("cada card recebe o lacre pela prop `lacre` (e NÃO entra no `motivoTravado`, que liga o só leitura)", () => {
    expect(fonte).toMatch(/lacre=\{slot\.modelo_id \? lacreMap\.get\(slot\.modelo_id\) : undefined\}/);
    const motivoTravadoDe = fonte.match(/const motivoTravadoDe[\s\S]{0,300}/)?.[0] ?? "";
    expect(motivoTravadoDe).not.toMatch(/lacre|lacrado/);
  });
  it("o funil único `patch` devolve a grade do card lacrado ao que a tela tinha", () => {
    expect(fonte).toMatch(/restaurarGradeLacradaNaArvore\(next, arvore, lacradoSet\)/);
  });
  it("I1: a virada do lacre (outra pessoa fechou) volta SÓ a grade ao valor salvo, acerta a base e avisa por card (no gancho, ligado ao Sheet)", () => {
    const gancho = readFileSync("src/components/plan-tecido/useGradeLacradaQueChega.ts", "utf8");
    expect(gancho).toMatch(/lacradosNovos\(antesRef\.current, p\.lacradoSet\)/);
    expect(gancho).toMatch(/p\.baseRef\.current = restaurarGradeLacradaNaArvore\(p\.baseRef\.current, fresh, ids\)\.arvore/);
    expect(gancho).toMatch(/textoGradeDesfeitaPeloLacre\(/);
    expect(fonte).toMatch(/useGradeLacradaQueChega\(\{/);
    expect(fonte).toMatch(/computeFreshArvore\(seed, modelosReais, salvo, modelosDb as any\[\], distOpts, listaDeCardsEmDia\(modelosEm, salvoEm\)\)/);
  });
  it("a recusa do banco (`lacrado_grade_travada`) no Salvar mostra o texto e relê a lista de cards", () => {
    const onError = fonte.slice(fonte.indexOf("onError: async (e: any) => {"));
    const trecho = onError.slice(0, onError.indexOf("Fix round pós-QA (F3)"));
    expect(trecho).toMatch(/const textoLacre = mensagemLacrado\(e\);\s*if \(textoLacre\) \{\s*toast\.error\(textoLacre\);/);
    expect(trecho).toMatch(/invalidateQueries\(\{ queryKey: \["plan-tecido-modelos", colecaoId\] \}\)/);
  });
});
