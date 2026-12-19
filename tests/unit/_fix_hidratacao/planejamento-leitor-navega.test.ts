// @vitest-environment happy-dom
// C-056 / C-057 (Deploy A, 2ª rodada do debugger) — quem só VÊ o Planejamento abre o card no Sheet e NAVEGA, e continua sem gravar nada.
// Monta o `PlanejamentoDetail` REAL (mesmo harness do `ncm-sheet-travado`: Supabase falso em memória) com 3 perfis:
//   · LEITOR (nenhuma permissão de editar): abre/fecha as seções (15 + a Peça Teste; inclusive "9. Grade" com o "Confirmado por … · sobram 2"), usa Voltar, o ⋯
//     (Histórico, Ficha Técnica) e o "Tentar de novo" da distribuição — e NENHUM campo/Salvar/ação de escrita fica habilitado;
//   · EDITOR: tudo como antes (campos e Salvar habilitados, ⋯ com Duplicar);
//   · SÓ PEÇA TESTE: as seções abrem mesmo com os grupos A/B travados e com `pointer-events-none` (cabeçalho com `pointer-events-auto`).
// RODADA 2: o resto da navegação de quem só VÊ — Ajuda "?", o "i" (InfoHover/CondicaoInfo), o zoom da miniatura e os "Tentar de novo" de dentro dos grupos (versão anterior, keywords,
// lançamentos) — também abre/funciona, e a varredura segue exata (só Close/Mais ações/Voltar habilitados).
// RODADA 3 (revisão do Sonnet): (I-2) a seção Peça Teste agora é SEMEADA com uma trilha e portanto existe (16 seções) — a varredura passa por ela; (M-1) a varredura enxerga também `[role="button"]`
// habilitado que não seja navegação conhecida; (M-3) Espaço age ao soltar (keyup), Enter ao apertar; (M-7) o "Para enviar, falta…" navega para quem só vê; (I-1) nenhum <div> em <p>.
// O happy-dom NÃO propaga `fieldset[disabled]` para `.disabled` nem respeita `pointer-events`: os helpers abaixo aplicam as regras do navegador
// (controle de formulário dentro de `fieldset[disabled]` não recebe clique; `pointer-events-none` herdado bloqueia o mouse), senão o teste não enxerga o defeito.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
// Perfil MUTÁVEL lido pelo mock do `useAuth` (o `vi.mock` é içado: o perfil de cada teste entra por aqui, antes de montar).
const PERFIL = vi.hoisted(() => ({ editar: new Set<string>() }));
const navegar = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./fake-supabase")).FAKE.supabase }));
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: false, isSuperAdmin: false, isTenantAdmin: false, permissions: [],
    canView: () => true, canEdit: (p: string) => PERFIL.editar.has(p), loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/useTenantModules", () => {
  const modules = { cadastro: true, criacao: true, entrada_saida: true, producao: true, financeiro: true, dashboard: true, otb: false, produto_acabado: false, produto_importado: false, etapas_pl: false };
  return { useTenantModules: () => ({ modules, isModuleEnabled: (k: string) => !!(modules as any)[k], isStockOnly: false, firstActiveModulePath: "/", isLoading: false }) };
});
vi.mock("@tanstack/react-router", async (orig) => {
  const m: any = await orig();
  const { createElement } = await import("react");
  return {
    ...m,
    createFileRoute: () => (opts: any) => ({ options: opts }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => navegar,
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
// A miniatura do cabeçalho só aparece com a URL assinada: o Storage falso não assina — devolve uma URL fixa por caminho.
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path?: string | null) => (path ? `https://img.test/${path}` : null) }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, aguardar, esperar, clicar } from "./dom-helpers";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";

const PLANEJAMENTO = "criacao_planejamento";
const DESENVOLVIMENTO = "criacao_desenvolvimento";
const PECA_TESTE = "criacao_planejamento:peca_teste";

const TAMANHOS = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const GRADE_74 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 (§13.1): sobram 2
const QUANDO = "2026-12-17T15:00:00.000Z";

const linhaModelo = () => ({
  id: "m1", tenant_id: "t1", nome: "VESTIDO TESTE", ref: "", origem: "interno", status_planejamento: "planejado", versao: 1,
  titulo_pagina: null, ncm: "6104.4300", peso_kg: null, rev: 5, ordem_criacao_enviada: false, enviado_cad: false, lancado: false,
  tamanho_tipo: "letra", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], proporcoes: PROP,
});

/** O card com o Tecido 1 (cor Azul), a grade 74 (8/16/24/24) e a sobra CONFIRMADA por "Ana Lima" — o que o leitor tem de conseguir ler na seção "9. Grade". */
function semearCardComSobraConfirmada() {
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"], tamanhos_grade: TAMANHOS }];
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1", nome: "Leitor QA" }, { id: "11111111-1111-4111-8111-111111111111", tenant_id: "t1", nome: "Ana Lima" }];
  FAKE.linhas.artigos = [{ id: "a1", nome: "VISCOSE LISA", preco: 10, unidade_medida: "metro", categoria_tecido_id: null, largura_estimada: 1.5 }];
  FAKE.linhas.variantes_tecido = [{ id: "v1", artigo_id: "a1", nome_variante: "Azul", codigo_variante: "AZ", cor: { nome: "Azul", sigla_sku: "AZ" }, apelido: null }];
  FAKE.linhas.modelo_tecidos = [{ id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 0, custo_previsto: 12 }];
  FAKE.linhas.modelo_tecido_variantes = [{
    modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: [], variantes_tecido: { artigo_id: "a1" },
  }];
  FAKE.linhas.modelo_grades = [{
    modelo_id: "m1", variante_numero: 1, grades: GRADE_74, grade_total: 74,
    sobra_confirmada_por: "11111111-1111-4111-8111-111111111111", sobra_confirmada_em: QUANDO, grade_total_por: "11111111-1111-4111-8111-111111111111", grade_total_em: QUANDO,
  }];
}

// I-2 (revisão da rodada 2): a seção "Peça Teste" só existe no Sheet quando o card TEM trilha (`vis.peca_teste` exige trilhas, linhas novas ou erro). Sem semear uma, a varredura
// "exata" nunca passava por ela — justo a seção cuja proteção (a rede `sheet-peca-teste-leitor`) foi MOVIDA. A RPC `peca_teste_modelo` do fake devolve `null`: aqui ela devolve o
// que o servidor devolveria para um card com 1 serviço de peça teste (tentativa 1 reprovada, tentativa 2 em andamento) + 1 tipo a adicionar, e o teste devolve a RPC ao fake no afterEach.
const CAT_PT = "00000000-0000-4000-8000-00000000ca01";
const CAT_PT_OUTRO = "00000000-0000-4000-8000-00000000ca02";
const FORN_PT = "00000000-0000-4000-8000-0000000000f1";
const PT_SERVIDOR = {
  trilhas: [{
    categoria_id: CAT_PT, categoria_nome: "PL", tem_mo: true, mo_aprovado: true,
    fornecedores: [{ id: FORN_PT, nome_fantasia: "Oficina Um" }],
    tentativas: [
      { id: "00000000-0000-4000-8000-0000000000b1", numero: 1, empresa_id: FORN_PT, empresa_nome: "Oficina Um", data_saida: "2026-09-08", data_entrada: "2026-09-15", aprovacao: "reprovado", rev: 1 },
      { id: "00000000-0000-4000-8000-0000000000b2", numero: 2, empresa_id: FORN_PT, empresa_nome: "Oficina Um", data_saida: "2026-09-22", data_entrada: null, aprovacao: null, rev: 1 },
    ],
  }],
  outros: [],
  tipos_adicionar: [{ categoria_id: CAT_PT_OUTRO, categoria_nome: "Lavanderia", fornecedores: [{ id: FORN_PT, nome_fantasia: "Oficina Um" }] }],
};
const rpcOriginal = FAKE.supabase.rpc;
function semearPecaTeste() {
  FAKE.supabase.rpc = (nome: string, args?: unknown) => {
    const r = rpcOriginal(nome, args); // registra a chamada em FAKE.chamadas como o fake sempre fez
    return nome === "peca_teste_modelo" ? r.then(() => ({ data: JSON.parse(JSON.stringify(PT_SERVIDOR)), error: null })) : r;
  };
}

// ── regras do navegador que o happy-dom não aplica ─────────────────────────────────────────────────────────────────
const ehControle = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
/** Controle de formulário desabilitado: pelo próprio `disabled` OU por um `fieldset[disabled]` ancestral (regra do HTML; aqui não há `<legend>`). */
const travado = (el: Element) => ehControle(el) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
/** `pointer-events` é herdado: vale a declaração do ancestral-ou-próprio MAIS PRÓXIMO (`none` bloqueia o mouse; `auto` o devolve). */
function ponteiroBloqueado(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.classList.contains("pointer-events-auto")) return false;
    if (e.classList.contains("pointer-events-none")) return true;
  }
  return false;
}
/** O que o navegador faz com um clique de MOUSE: controle travado ou bloqueado por `pointer-events-none` não recebe o clique. */
async function clicarComoMouse(el: Element) {
  if (travado(el) || ponteiroBloqueado(el)) return;
  await clicar(el as HTMLElement);
}
/** Tecla no elemento focado: controle travado não recebe teclado (o `pointer-events` não afeta o teclado).
 *  Como o navegador: Enter age ao APERTAR (keydown); Espaço age ao SOLTAR (keyup) — o `BotaoNavegacao` segue o `<button>` nativo (C-056, rodada 3, M-3). */
async function teclar(el: Element, key: string) {
  if (travado(el)) return;
  await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  await act(async () => { el.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true })); });
}

// ── consultas na tela ─────────────────────────────────────────────────────────────────────────────────────────────
const campo = (path: string) => document.querySelector<HTMLInputElement>(`[data-colab-path="${path}"]`);
/** O cabeçalho clicável (o acordeão) da seção `id`. */
const cabecalho = (id: string) => document.querySelector<HTMLElement>(`[data-secao="${id}"] [aria-expanded]`);
const secoes = () => Array.from(document.querySelectorAll<HTMLElement>("[data-secao]")).map((s) => s.getAttribute("data-secao") as string);
const porRotulo = (rotulo: string) => document.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const itemDoMenu = (texto: string) => Array.from(document.querySelectorAll<HTMLElement>("[data-radix-popper-content-wrapper] button")).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim();

// ── a varredura (M-1, revisão da rodada 2; m-2, re-revisão da rodada 3) ───────────────────────────────────────────────────────────────────────────────
// Um controle de escrita pode ser um form-control nativo OU, desde o C-056, um `[role="button"]` (BotaoNavegacao/BotaoLeitura: `div`/`span` que nenhum fieldset desabilita). A varredura
// enxerga os dois: (1) `button, input, select, textarea` não travados (`disabled`/`fieldset[disabled]`); (2) `[role="button"]:not([aria-disabled="true"])`. Os do tipo (2) que são
// NAVEGAÇÃO CONHECIDA ficam de fora de `habilitados()`; QUALQUER outro `[role="button"]` habilitado aparece nele e derruba as asserções exatas — é a propriedade que o M-1 quer proteger
// (um novo controle de escrita feito como BotaoNavegacao não passa calado).
// m-2: a lista casa por IDENTIDADE do controle esperado — `data-testid`, rótulo EXATO (`aria-label`/texto) e o lugar exato onde ele mora —, NUNCA por uma propriedade que um controle
// novo possa ter por acaso (antes: qualquer `aria-expanded` dentro de uma seção, `title="Abrir"`, `cursor-zoom-in`, qualquer `role=button` dentro do "Para enviar, falta" passava como
// "navegação": um `BotaoNavegacao` "Apagar tudo" com `aria-expanded` numa seção deixava os 55 testes verdes). Navegação nova entra aqui, com a justificativa de que só abre/fecha/explica/relê.
const rotuloDe = (el: Element) => (el.textContent ?? "").trim();
/** Rótulos EXATOS (`aria-label`) dos "i" (InfoHover/CondicaoInfo) que só EXPLICAM um campo/selo. Um "i" novo, com outro rótulo, cai como "desconhecido" (falha ruidosa: o lado seguro). */
const ROTULOS_DO_I = new Set([
  "Por que algumas origens estão travadas?", "Como funciona o Título para a página?", "Como funcionam as Keywords?", "Sobre o Tamanho em", "Preço e estoque — Tecido 1",
]);
/** Os itens EXATOS do "Para enviar, falta: …" (cada um só ABRE a seção onde se resolve) no card semeado da RODADA 3. */
const ITENS_PARA_ENVIAR_FALTA = new Set(["REF", "Estilista", "Categoria", "Data Desenho Técnico", "ao menos 1 piloteiro com data"]);
/** É navegação/leitura conhecida? (cada ramo = UM controle que o C-056/C-057 converteu e que só navega, relê ou explica; tudo o que o ramo exige tem de valer ao mesmo tempo.) */
function ehNavegacaoConhecida(el: HTMLElement): boolean {
  const texto = rotuloDe(el);
  const rotulo = el.getAttribute("aria-label");
  const aberturaFechamento = el.hasAttribute("aria-expanded");
  // cabeçalho do acordeão de uma seção (CabecalhoSecao): o `data-testid` dele, 1º FILHO da linha do cabeçalho, dentro de uma seção. O controle que um futuro
  // `BotaoNavegacao` pusesse DEPOIS dele na mesma linha (ou em qualquer lugar da seção) não tem o testid e não é o 1º filho.
  if (el.getAttribute("data-testid") === "cabecalho-secao") return aberturaFechamento && el.parentElement?.firstElementChild === el && el.closest("[data-secao]") !== null;
  // "Tentativas anteriores (N)": o colapsável do histórico, dentro da seção Peça Teste
  if (/^Tentativas anteriores \(\d+\)$/.test(texto)) return aberturaFechamento && el.closest(PECA_TESTE_SECAO) !== null;
  // toggle da mini explosão: filho direto do bloco `peca-teste-mini`
  if (texto.startsWith("Mini explosão (1 peça)")) return aberturaFechamento && el.parentElement?.getAttribute("data-testid") === "peca-teste-mini";
  // Ajuda "?" do título (só leva ao Manual): o rótulo exato, dentro do <h2> do título do Sheet
  if (rotulo === "Ajuda desta tela") return el.parentElement?.tagName === "H2";
  // "i" dos campos e dos selos (InfoHover/CondicaoInfo): rótulo da lista, `span`, SÓ o ícone `Info` dentro (sem texto) — abre/explica
  if (rotulo !== null && ROTULOS_DO_I.has(rotulo)) return el.tagName === "SPAN" && texto === "" && !aberturaFechamento && el.children.length === 1 && el.querySelector(":scope > svg.lucide-info") !== null;
  // "Tentar de novo"/"Tentando…" (BotaoLeitura/BotaoNavegacao): o texto EXATO; só relêem
  if (texto === "Tentar de novo" || texto === "Tentando…") return !aberturaFechamento;
  // zoom da miniatura/foto (ImagePreview, AnexoThumbZoom): o `data-testid` do zoom, num `div` — abre o lightbox (a classe `cursor-zoom-in`/o `title` NÃO bastam: um controle novo com o ícone de lixeira e essa classe aparece)
  if (el.getAttribute("data-testid") === "zoom-abrir") return el.tagName === "DIV" && !aberturaFechamento;
  // "Para enviar, falta: …": o item da lista exata, dentro do bloco do desktop (rodapé) ou do mobile (corpo) — só ABRE a seção onde se resolve
  if (ITENS_PARA_ENVIAR_FALTA.has(texto)) return el.tagName === "SPAN" && el.closest('[data-testid="para-enviar-falta"], [data-testid="para-enviar-falta-mobile"]') !== null;
  // O botão do CORVO (CorvoMascote, T5): `data-testid` EXATO, rótulo `Corvo: …` e o invólucro `[data-testid="corvo"]` — só ABRE a janela de ajuda (o Silenciar é preferência de tela; nenhum dado do card é gravado).
  // Um controle novo com outro testid/rótulo/lugar NÃO entra por aqui: continua aparecendo em `habilitados()`.
  if (el.getAttribute("data-testid") === "corvo-botao") return rotulo !== null && /^Corvo: /.test(rotulo) && el.closest('[data-testid="corvo"]') !== null;
  return false;
}
const roleButtonsHabilitados = (escopo: ParentNode = document) => Array.from(escopo.querySelectorAll<HTMLElement>('[role="button"]:not([aria-disabled="true"])'));
/** A navegação conhecida que está HABILITADA na tela agora (para provar que a varredura não é vazia). */
const navegacaoHabilitada = (escopo: ParentNode = document) => roleButtonsHabilitados(escopo).filter(ehNavegacaoConhecida);
/** Os controles HABILITADOS na tela agora: form-controls não travados + `[role="button"]` habilitados que NÃO são navegação conhecida. */
const elementosHabilitados = (escopo: ParentNode = document): Element[] => [
  ...Array.from(escopo.querySelectorAll("button, input, select, textarea")).filter((el) => !travado(el)),
  ...roleButtonsHabilitados(escopo).filter((el) => !ehNavegacaoConhecida(el)),
];
const habilitados = (escopo: ParentNode = document) => elementosHabilitados(escopo).map(nomeDe);
const PECA_TESTE_SECAO = '[data-secao="peca_teste"]';

let desmontar: (() => Promise<void>) | null = null;
let fechou = 0;
async function abrirSheet() {
  // retry 0: a distribuição do plano (`retry: 1` na própria query) falha e re-tenta sem esperar 1 s.
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(SidebarProvider, null,
      createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => { fechou += 1; }, onSaved: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => campo("ncm")?.value === "6104.4300", "seed do card");
  await aguardar(() => !!cabecalho("grade"), "seção 9. Grade na tela");
  await esperar(50);
}

beforeEach(() => {
  FAKE.reset();
  PERFIL.editar.clear();
  navegar.mockClear();
  fechou = 0;
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.tenants = [{ id: "t1", nome: "Loja Teste" }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"] }];
  FAKE.linhas.modelos = [linhaModelo()];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
const fromOriginal = FAKE.supabase.from;
afterEach(async () => { FAKE.supabase.from = fromOriginal; FAKE.supabase.rpc = rpcOriginal; await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const ESCRITAS = ["insert", "update", "upsert", "delete"];
const escritasFeitas = () => FAKE.chamadas.filter((c) => ESCRITAS.includes(c.op) || /^rpc:(salvar|gravar|enviar|duplicar|excluir|cancelar|mover|criar)/.test(c.tabela));

describe("LEITOR (nenhuma permissão de editar): navega no Sheet e não grava nada", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); semearPecaTeste(); });

  it("a seção '9. Grade' abre e mostra 'Confirmado por Ana Lima em 17/12/2026 · sobram 2'; fecha de novo", async () => {
    await abrirSheet();
    expect(cabecalho("grade")!.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.textContent).not.toContain("Confirmado por");
    await clicarComoMouse(cabecalho("grade")!);
    expect(cabecalho("grade")!.getAttribute("aria-expanded")).toBe("true");
    await aguardar(() => (document.body.textContent ?? "").includes("Confirmado por Ana Lima em 17/12/2026 · sobram 2"), "Confirmado por … · sobram 2");
    await clicarComoMouse(cabecalho("grade")!);
    expect(cabecalho("grade")!.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.textContent).not.toContain("Confirmado por");
  });

  it("as 16 seções (as 15 de sempre + a Peça Teste, agora semeada com uma trilha) abrem e fecham (mouse), e Enter/Espaço também", async () => {
    await abrirSheet();
    const ids = secoes();
    expect(ids).toHaveLength(16);
    expect(ids).toContain("peca_teste"); // I-2: sem a trilha semeada a seção nunca existia aqui e a varredura não passava por ela
    for (const id of ids) {
      const antes = cabecalho(id)!.getAttribute("aria-expanded");
      await clicarComoMouse(cabecalho(id)!);
      expect(cabecalho(id)!.getAttribute("aria-expanded"), `${id}: clique`).toBe(antes === "true" ? "false" : "true");
      await clicarComoMouse(cabecalho(id)!);
      expect(cabecalho(id)!.getAttribute("aria-expanded"), `${id}: clique de volta`).toBe(antes);
    }
    await teclar(cabecalho("cad")!, "Enter");
    expect(cabecalho("cad")!.getAttribute("aria-expanded")).toBe("true");
    await teclar(cabecalho("cad")!, " ");
    expect(cabecalho("cad")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("Voltar está habilitado e fecha o Sheet (no celular o × some: é o único jeito de sair)", async () => {
    await abrirSheet();
    const voltar = porRotulo("Voltar")!;
    expect(travado(voltar), "Voltar travado").toBe(false);
    await clicarComoMouse(voltar);
    expect(fechou).toBe(1);
  });

  it("o ⋯ abre com Histórico e Ficha Técnica habilitados — e SEM Duplicar, Importar dados nem Cancelar Ordem; o Histórico abre o Sheet do histórico", async () => {
    await abrirSheet();
    const mais = porRotulo("Mais ações")!;
    expect(travado(mais), "⋯ travado").toBe(false);
    expect(ponteiroBloqueado(mais), "⋯ sob pointer-events-none").toBe(false);
    await clicarComoMouse(mais);
    await aguardar(() => itemDoMenu("Histórico") !== null, "item Histórico do menu ⋯");
    expect(itemDoMenu("Ficha Técnica")).not.toBeNull();
    expect(travado(itemDoMenu("Histórico")!)).toBe(false);
    expect(travado(itemDoMenu("Ficha Técnica")!)).toBe(false);
    for (const escrita of ["Duplicar", "Importar dados", "Cancelar Ordem de Criação"]) expect(itemDoMenu(escrita), escrita).toBeNull();
    await clicarComoMouse(itemDoMenu("Histórico")!);
    await aguardar(() => (document.body.textContent ?? "").includes("Histórico do produto"), "Sheet do Histórico do produto");
  });

  it("o CORVO (T5): quem só VÊ o card tem o mascote fora de qualquer fieldset travado, clica nele e a janela abre com os botões vivos; 'Agora não' fecha; nada é gravado", async () => {
    await abrirSheet();
    const botao = document.querySelector<HTMLElement>('[data-testid="corvo-botao"]');
    expect(botao, "o mascote aparece no card aberto (semeado, ficha carregada)").not.toBeNull();
    expect(botao!.closest("fieldset[disabled]"), "o mascote não fica preso num fieldset TRAVADO (o `fieldset.contents` do SheetContent é do Radix e fica destravado para o leitor)").toBeNull();
    expect(ponteiroBloqueado(botao!), "o invólucro do corvo não herda o pointer-events-none do rodapé").toBe(false);
    await clicarComoMouse(botao!);
    await aguardar(() => document.querySelector("[data-corvo-janela]") !== null, "a janela do corvo abre");
    const janela = document.querySelector<HTMLElement>("[data-corvo-janela]")!;
    expect(janela.closest("fieldset[disabled]"), "a janela não fica presa no fieldset travado do Sheet").toBeNull();
    const botoes = Array.from(janela.querySelectorAll<HTMLElement>("button"));
    const sim = botoes.find((b) => (b.textContent ?? "").trim() === "Sim");
    const agoraNao = botoes.find((b) => (b.textContent ?? "").trim() === "Agora não");
    expect(sim && !travado(sim), "'Sim' vivo para o leitor").toBe(true);
    expect(agoraNao && !travado(agoraNao), "'Agora não' vivo para o leitor").toBe(true);
    await clicarComoMouse(agoraNao!);
    await aguardar(() => document.querySelector("[data-corvo-janela]") === null, "a janela do corvo fecha");
    expect(escritasFeitas()).toEqual([]);
  });

  // O corvo troca de lugar no corte do Sheet (`sm` = 40rem): em tela estreita (< 640 px, a ficha ocupa a tela toda e não há área escura) ele entra NO FLUXO do cabeçalho, abaixo da
  // foto — e o cabeçalho é um `fieldset disabled` para quem só VÊ. O botão é `BotaoNavegacao` (span role=button), que nenhum fieldset desabilita, com `pointer-events-auto`.
  it("o CORVO no CABEÇALHO (tela < 640 px): fica dentro do fieldset travado do cabeçalho, abaixo da foto, e o leitor ainda clica nele, abre a janela e fecha; só UM corvo na tela; nada é gravado", async () => {
    const matchOriginal = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: !q.includes("min-width: 40rem"), // estreita: o corte do Sheet NÃO casa
      media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      await abrirSheet();
      const raizes = document.querySelectorAll('[data-testid="corvo"]');
      expect(raizes, "só um corvo montado").toHaveLength(1);
      const raiz = raizes[0] as HTMLElement;
      expect(raiz.getAttribute("data-lugar")).toBe("cabecalho");
      const cab = document.querySelector('[data-testid="sheet-fora-peca-teste-cabecalho"]');
      expect(cab, "o fieldset do cabeçalho").not.toBeNull();
      expect(raiz.closest('[data-testid="sheet-fora-peca-teste-cabecalho"]'), "o corvo mora no cabeçalho do card").not.toBeNull();
      const botao = document.querySelector<HTMLElement>('[data-testid="corvo-botao"]')!;
      expect(botao.tagName, "span role=button, nunca <button>").toBe("SPAN");
      expect(botao.getAttribute("role")).toBe("button");
      expect(botao.closest("fieldset[disabled]"), "dentro do fieldset travado do leitor (o span não é controle de formulário: continua vivo)").not.toBeNull();
      expect(travado(botao), "um span role=button não é travado pelo fieldset").toBe(false);
      expect(ponteiroBloqueado(botao), "pointer-events-auto devolve o mouse").toBe(false);
      await clicarComoMouse(botao);
      await aguardar(() => document.querySelector("[data-corvo-janela]") !== null, "a janela do corvo abre");
      const janela = document.querySelector<HTMLElement>("[data-corvo-janela]")!;
      const agoraNao = Array.from(janela.querySelectorAll<HTMLElement>("button")).find((b) => (b.textContent ?? "").trim() === "Agora não");
      expect(agoraNao && !travado(agoraNao), "'Agora não' vivo para o leitor").toBe(true);
      await clicarComoMouse(agoraNao!);
      await aguardar(() => document.querySelector("[data-corvo-janela]") === null, "a janela do corvo fecha");
      // teclado também: Enter no botão abre de novo
      await teclar(botao, "Enter");
      await aguardar(() => document.querySelector("[data-corvo-janela]") !== null, "a janela abre por Enter");
      expect(escritasFeitas()).toEqual([]);
    } finally {
      window.matchMedia = matchOriginal;
    }
  });

  it("o CORVO FORA (tela ≥ 640 px, o padrão do teste): irmão do rolador, FORA do cabeçalho, também só UM", async () => {
    await abrirSheet();
    const raizes = document.querySelectorAll('[data-testid="corvo"]');
    expect(raizes).toHaveLength(1);
    const raiz = raizes[0] as HTMLElement;
    expect(raiz.getAttribute("data-lugar")).toBe("fora");
    expect(raiz.closest('[data-testid="sheet-fora-peca-teste-cabecalho"]'), "fora do cabeçalho").toBeNull();
    expect(raiz.closest("fieldset[disabled]")).toBeNull();
  });

  it("nada de escrita habilitado: com TODAS as seções abertas, os únicos controles habilitados são Close, Voltar e Mais ações; Salvar fica desabilitado", async () => {
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(100);
    expect(habilitados().sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    expect(travado(porRotulo("Salvar")!)).toBe(true);
    // digitar num campo travado não muda nada (o navegador não entrega o evento a um input dentro de fieldset[disabled])
    expect(travado(campo("ncm")!)).toBe(true);
    expect(escritasFeitas()).toEqual([]);
  });

  it("I-2: a seção Peça Teste é renderizada DE VERDADE (trilha do servidor) sob a rede `sheet-peca-teste-leitor`: o cabeçalho e o histórico navegam, e TODO controle de escrita dela fica travado", async () => {
    await abrirSheet();
    const secao = () => document.querySelector<HTMLElement>(PECA_TESTE_SECAO)!;
    expect(secao(), "a seção Peça Teste tem de existir (a trilha veio da RPC `peca_teste_modelo`)").not.toBeNull();
    const rede = secao().closest<HTMLFieldSetElement>('[data-testid="sheet-peca-teste-leitor"]');
    expect(rede, "a seção mora dentro da rede").not.toBeNull();
    expect(rede!.disabled).toBe(true); // `sheetSomenteLeitura && !podeEditarPT` = leitor puro
    await clicarComoMouse(cabecalho("peca_teste")!);
    expect(cabecalho("peca_teste")!.getAttribute("aria-expanded")).toBe("true");
    await aguardar(() => !!secao().querySelector('[data-testid="peca-teste-historico"]'), "histórico da Peça Teste aberto para quem só lê");
    expect(secao().textContent).toContain("Oficina Um"); // a trilha semeada está na tela (tentativa reprovada no histórico, fornecedor da atual)
    // há controles de escrita REAIS na seção (a varredura não é vazia): todos travados — pela rede E pelas props `somenteLeitura`
    const formControls = Array.from(secao().querySelectorAll("button, input, select, textarea"));
    expect(formControls.length, "controles de formulário dentro da Peça Teste").toBeGreaterThanOrEqual(4);
    expect(formControls.filter((e) => !travado(e)).map(nomeDe)).toEqual([]);
    expect(habilitados(secao())).toEqual([]);
    // a navegação conhecida dela segue viva: o cabeçalho e "Tentativas anteriores"
    expect(navegacaoHabilitada(secao()).length).toBeGreaterThanOrEqual(2);
    expect(escritasFeitas()).toEqual([]);
  });

  it("M-1: a varredura enxerga `[role=button]` habilitado que NÃO é navegação conhecida (um futuro controle de escrita feito como BotaoNavegacao); aria-disabled e a navegação conhecida não contam", async () => {
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(100);
    expect(habilitados().sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    // a navegação conhecida existe (os 16 cabeçalhos, a Ajuda, os "i"…) e está FORA da lista de habilitados por ser navegação
    expect(navegacaoHabilitada().length).toBeGreaterThanOrEqual(18);
    const intruso = document.createElement("div");
    intruso.setAttribute("role", "button"); intruso.setAttribute("aria-label", "Excluir tudo"); intruso.tabIndex = 0;
    const desligado = document.createElement("div");
    desligado.setAttribute("role", "button"); desligado.setAttribute("aria-label", "Gravar agora"); desligado.setAttribute("aria-disabled", "true");
    document.querySelector('[data-secao="info"]')!.append(intruso, desligado);
    expect(habilitados().sort()).toEqual(["Close", "Excluir tudo", "Mais ações", "Voltar"]);
    intruso.remove(); desligado.remove();
    expect(habilitados().sort()).toEqual(["Close", "Mais ações", "Voltar"]);
  });

  it("C-057: 'Tentar de novo' da distribuição por loja fica habilitado, dispara a releitura e o aviso some quando a leitura volta", async () => {
    FAKE.falhar("plan_tecido_slots", 1000); // a leitura do plano falha (e a releitura automática também)
    await abrirSheet();
    await aguardar(() => !!document.querySelector('[data-testid="aviso-distribuicao-erro"]'), "aviso de erro da distribuição");
    const tentar = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="aviso-distribuicao-erro"] button')).find((b) => /Tentar de novo|Tentando/.test(b.textContent ?? ""))!;
    expect(tentar().textContent).toBe("Tentar de novo");
    expect(travado(tentar()), "Tentar de novo travado").toBe(false);
    const leituras = () => FAKE.chamadas.filter((c) => c.tabela === "plan_tecido_slots" && c.op === "select").length;
    const antes = leituras();
    await clicarComoMouse(tentar());
    await aguardar(() => leituras() > antes, "nova leitura de plan_tecido_slots após o clique");
    FAKE.falhar("plan_tecido_slots", 0); // a rede volta
    await aguardar(() => !!document.querySelector('[data-testid="aviso-distribuicao-erro"]') && !travado(tentar()) && tentar().textContent === "Tentar de novo", "botão de volta");
    await clicarComoMouse(tentar());
    await aguardar(() => !document.querySelector('[data-testid="aviso-distribuicao-erro"]'), "aviso some com a leitura de volta");
    expect(escritasFeitas()).toEqual([]);
  });

  it("C-057 (carga do card): se o card não carrega, o 'Tentar de novo' do placeholder também funciona para o leitor", async () => {
    FAKE.falhar("modelos", 1000);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    const m = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(SidebarProvider, null, createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => {}, onSaved: () => {} }))));
    desmontar = m.desmontar;
    const botao = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Tentar de novo");
    await aguardar(() => !!botao(), "placeholder 'Não foi possível carregar o card.'");
    expect(travado(botao()!), "Tentar de novo travado").toBe(false);
    const leituras = () => FAKE.chamadas.filter((c) => c.tabela === "modelos" && c.op === "select").length;
    const antes = leituras();
    await clicarComoMouse(botao()!);
    await aguardar(() => leituras() > antes, "nova leitura de modelos após o clique");
  });
});

describe("EDITOR (planejamento + desenvolvimento): tudo como antes", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(PECA_TESTE); });

  it("campos e Salvar habilitados; seção 9 abre com o 'Confirmado por'; ⋯ traz Duplicar; Voltar fecha", async () => {
    await abrirSheet();
    expect(travado(campo("titulo_pagina")!)).toBe(false);
    expect(travado(campo("ncm")!)).toBe(false);
    await aguardar(() => !travado(porRotulo("Salvar")!), "Salvar habilitado após o seed");
    await clicarComoMouse(cabecalho("grade")!);
    await aguardar(() => (document.body.textContent ?? "").includes("Confirmado por Ana Lima em 17/12/2026 · sobram 2"), "Confirmado por");
    await clicarComoMouse(porRotulo("Mais ações")!);
    await aguardar(() => itemDoMenu("Histórico") !== null, "menu ⋯");
    expect(itemDoMenu("Duplicar")).not.toBeNull();
    expect(itemDoMenu("Ficha Técnica")).not.toBeNull();
    await clicarComoMouse(itemDoMenu("Histórico")!);
    await aguardar(() => (document.body.textContent ?? "").includes("Histórico do produto"), "Histórico");
    await clicarComoMouse(porRotulo("Voltar")!);
    expect(fechou).toBe(1);
  });
});

describe("SÓ PEÇA TESTE (não edita nem o Planejamento nem o Desenvolvimento): as seções abrem, o resto continua travado", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); semearPecaTeste(); PERFIL.editar.add(PECA_TESTE); });

  it("os grupos A/B ficam `disabled` + `pointer-events-none`, mas o cabeçalho de cada seção abre e fecha com o mouse (e o ⋯ e o Voltar também)", async () => {
    await abrirSheet();
    // o travamento do corpo é o de sempre
    expect(document.querySelector('[data-testid="sheet-grupo-antes-peca-teste"]')!.className).toContain("pointer-events-none");
    expect(travado(campo("ncm")!)).toBe(true);
    for (const id of secoes()) {
      const antes = cabecalho(id)!.getAttribute("aria-expanded");
      await clicarComoMouse(cabecalho(id)!);
      expect(cabecalho(id)!.getAttribute("aria-expanded"), `${id}: clique`).toBe(antes === "true" ? "false" : "true");
    }
    await aguardar(() => (document.body.textContent ?? "").includes("Confirmado por Ana Lima em 17/12/2026 · sobram 2") || cabecalho("grade")!.getAttribute("aria-expanded") === "false", "grade");
    const mais = porRotulo("Mais ações")!;
    expect(travado(mais) || ponteiroBloqueado(mais), "⋯ travado/bloqueado").toBe(false);
    await clicarComoMouse(mais);
    await aguardar(() => itemDoMenu("Histórico") !== null, "menu ⋯");
    expect(itemDoMenu("Duplicar")).toBeNull();
    expect(travado(porRotulo("Voltar")!) || ponteiroBloqueado(porRotulo("Voltar")!)).toBe(false);
  });

  it("nada de escrita das seções A/B habilitado: só Close, Voltar e Mais ações (o Salvar da Peça Teste só liga com a seção suja)", async () => {
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(100);
    // I-2: a Peça Teste (semeada com uma trilha) existe e é a ÚNICA seção que este perfil edita — os controles dela ficam habilitados DE PROPÓSITO; fora dela continua a varredura exata.
    const pt = document.querySelector<HTMLElement>(PECA_TESTE_SECAO);
    expect(pt, "a seção Peça Teste tem de existir").not.toBeNull();
    const foraDaPT = elementosHabilitados().filter((e) => !e.closest(PECA_TESTE_SECAO)).map(nomeDe).filter((n) => n !== "Salvar");
    expect(foraDaPT.sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    const dentroDaPT = elementosHabilitados(pt!);
    expect(dentroDaPT.length, "quem edita a Peça Teste tem controles habilitados nela").toBeGreaterThan(0);
    expect((pt!.closest('[data-testid="sheet-peca-teste-leitor"]') as HTMLFieldSetElement).disabled, "a rede fica desligada para quem edita a seção").toBe(false);
    expect(escritasFeitas()).toEqual([]);
  });
});

// ── RODADA 2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const ehForm = (el: Element) => ehControle(el);
const porAria = (rotulo: string) => document.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const textoBotaoRole = (texto: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).filter((e) => (e.textContent ?? "").trim() === texto);
const consultas = (tabela: string, op = "select") => FAKE.chamadas.filter((c) => c.tabela === tabela && c.op === op).length;
async function teclarEnter(el: Element) { await teclar(el, "Enter"); }
const TEXTO_TITULO = "Na v2+, segue o Título da versão anterior enquanto ninguém editar";

describe("RODADA 2 — LEITOR: Ajuda, \"i\", zoom e \"Tentar de novo\" dos grupos funcionam e nenhum deles é <button>", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); semearPecaTeste(); FAKE.linhas.modelos[0].fotos_modelo = ["m1/capa.jpg"]; });

  it("Ajuda \"?\": não é form-control, é clicável e leva ao Manual do Planejamento (antes: desabilitada pelo fieldset do cabeçalho)", async () => {
    await abrirSheet();
    const ajuda = porAria("Ajuda desta tela")!;
    expect(ehForm(ajuda)).toBe(false);
    expect(ajuda.closest("fieldset[disabled]"), "continua DENTRO do fieldset do cabeçalho").not.toBeNull();
    await clicarComoMouse(ajuda);
    expect(navegar).toHaveBeenCalledWith({ to: "/manual", hash: "manual-criacao_planejamento" });
    await teclarEnter(ajuda);
    expect(navegar).toHaveBeenCalledTimes(2);
  });

  it("\"i\" dos campos (InfoHover): span role=button, abre a explicação com o mouse e com o teclado, e fecha", async () => {
    await abrirSheet();
    const i = porAria("Como funciona o Título para a página?")!;
    expect(ehForm(i)).toBe(false);
    expect(i.closest("fieldset[disabled]")).not.toBeNull();
    expect(document.body.textContent).not.toContain(TEXTO_TITULO);
    await teclarEnter(i);
    expect(document.body.textContent).toContain(TEXTO_TITULO);
    await teclarEnter(i);
    expect(document.body.textContent).not.toContain(TEXTO_TITULO);
    await clicarComoMouse(i);
    expect(document.body.textContent).toContain(TEXTO_TITULO);
  });

  it("zoom da miniatura do cabeçalho: abre o lightbox com a foto (não depende de fieldset)", async () => {
    await abrirSheet();
    const cab = document.querySelector('[data-testid="sheet-fora-peca-teste-cabecalho"]')!;
    const zoom = cab.querySelector<HTMLElement>('[role="button"] img[alt="VESTIDO TESTE"]')!.closest<HTMLElement>('[role="button"]')!;
    expect(ehForm(zoom)).toBe(false);
    expect(document.querySelectorAll('img[alt="VESTIDO TESTE"]')).toHaveLength(1);
    await clicarComoMouse(zoom);
    expect(document.querySelectorAll('img[alt="VESTIDO TESTE"]').length).toBeGreaterThan(1);
  });

  it("EtapaHeader: para quem só VÊ é só o selo da etapa — nenhum controle habilitado (mover etapa é escrita, não navegação)", async () => {
    await abrirSheet();
    const etapa = document.querySelector('[data-testid="etapa-header"]')!;
    expect(etapa).not.toBeNull();
    expect(Array.from(etapa.querySelectorAll("button, input, select, textarea")).filter((e) => !travado(e))).toEqual([]);
  });

  it("\"Tentar de novo\" dos Lançamentos (Informações Gerais): clica, relê `lancamento_opcoes` e some quando a leitura volta", async () => {
    FAKE.falhar("lancamento_opcoes", 1000);
    await abrirSheet();
    await aguardar(() => textoBotaoRole("Tentar de novo").length > 0, "Tentar de novo dos lançamentos");
    const botoes = textoBotaoRole("Tentar de novo");
    expect(botoes).toHaveLength(1);
    expect(ehForm(botoes[0])).toBe(false);
    expect(botoes[0].closest("fieldset[disabled]")).not.toBeNull();
    expect(document.body.textContent).toContain("Não foi possível carregar os lançamentos.");
    const antes = consultas("lancamento_opcoes");
    await clicarComoMouse(botoes[0]);
    // m-1 (re-revisão da rodada 3): UMA releitura = DUAS leituras da tabela — a tentativa e a re-tentativa do próprio hook (`retry: 1` de `useLancamentoOpcoes`, que vale mais que o
    // `retry: false` do QueryClient do teste; `retryDelay: 0` = um `setTimeout(0)`). Antes, o teste soltava as falhas (`falhar(…, 0)`) assim que a 1ª leitura aparecia: se a re-tentativa ainda
    // não tinha rodado, ELA dava certo, o aviso sumia sozinho e o 2º clique não achava o botão (TypeError, ~4 em 20). Agora espera as duas falharem e o aviso VOLTAR antes de soltar as falhas.
    await aguardar(() => consultas("lancamento_opcoes") >= antes + 2, "a releitura e a re-tentativa (retry: 1) de lancamento_opcoes");
    await aguardar(() => textoBotaoRole("Tentar de novo").length > 0, "o aviso dos lançamentos de volta (a releitura falhou de verdade)");
    FAKE.falhar("lancamento_opcoes", 0);
    const lidasAntesDoSegundoClique = consultas("lancamento_opcoes");
    await clicarComoMouse(textoBotaoRole("Tentar de novo")[0]);
    await aguardar(() => !document.body.textContent!.includes("Não foi possível carregar os lançamentos."), "aviso dos lançamentos some");
    expect(consultas("lancamento_opcoes"), "o 2º clique releu de verdade (o aviso não sumiu sozinho)").toBeGreaterThan(lidasAntesDoSegundoClique);
    expect(escritasFeitas()).toEqual([]);
  });

  it("\"Tentar de novo\" da Versão anterior (Título da v2+): clica e relê `modelos_versao_anterior`", async () => {
    FAKE.linhas.modelos[0].versao = 2;
    FAKE.falharProximaRpc("modelos_versao_anterior", 1000);
    await abrirSheet();
    await aguardar(() => document.body.textContent!.includes("Não foi possível carregar a versão anterior."), "falha da versão anterior");
    const botao = textoBotaoRole("Tentar de novo")[0];
    expect(botao).toBeTruthy();
    expect(ehForm(botao)).toBe(false);
    expect(botao.closest("fieldset[disabled]")).not.toBeNull();
    const rpc = () => FAKE.chamadas.filter((c) => c.tabela === "rpc:modelos_versao_anterior").length;
    const antes = rpc();
    await clicarComoMouse(botao);
    await aguardar(() => rpc() > antes, "nova chamada de modelos_versao_anterior");
    expect(escritasFeitas()).toEqual([]);
  });

  it("\"Tentar de novo\" das Keywords da loja: clica e relê `tenant_config.keywords`", async () => {
    let leituras = 0;
    FAKE.supabase.from = (t: string) => {
      const b = fromOriginal(t);
      if (t !== "tenant_config") return b;
      const select = b.select;
      b.select = (cols?: string) => {
        const r = select(cols);
        if (cols === "keywords") {
          leituras += 1;
          b.then = (ok: any, err: any) => Promise.resolve({ data: null, error: { message: "erro simulado", code: "FAKE_ERR" } }).then(ok, err);
        }
        return r;
      };
      return b;
    };
    await abrirSheet();
    await aguardar(() => document.body.textContent!.includes("Não foi possível carregar as keywords da loja."), "falha das keywords");
    const botao = textoBotaoRole("Tentar de novo")[0];
    expect(botao).toBeTruthy();
    expect(ehForm(botao)).toBe(false);
    const antes = leituras;
    await clicarComoMouse(botao);
    await aguardar(() => leituras > antes, "nova leitura de tenant_config.keywords");
    expect(escritasFeitas()).toEqual([]);
  });

  it("varredura com TUDO acima na tela (todas as seções abertas): o leitor segue só com Close, Mais ações e Voltar habilitados", async () => {
    FAKE.linhas.modelos[0].versao = 2;
    FAKE.falharProximaRpc("modelos_versao_anterior", 1000);
    FAKE.falhar("lancamento_opcoes", 1000);
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(150);
    expect(habilitados().sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    expect(escritasFeitas()).toEqual([]);
  });
});

describe("RODADA 2 — SÓ PEÇA TESTE: Ajuda, \"i\" e zoom funcionam sob o `pointer-events-none` do cabeçalho e dos grupos", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); PERFIL.editar.add(PECA_TESTE); FAKE.linhas.modelos[0].fotos_modelo = ["m1/capa.jpg"]; });

  it("Ajuda \"?\" (cabeçalho com pointer-events-none): não bloqueada e leva ao Manual", async () => {
    await abrirSheet();
    expect(document.querySelector('[data-testid="sheet-fora-peca-teste-cabecalho"]')!.className).toContain("pointer-events-none");
    const ajuda = porAria("Ajuda desta tela")!;
    expect(ponteiroBloqueado(ajuda)).toBe(false);
    await clicarComoMouse(ajuda);
    expect(navegar).toHaveBeenCalledWith({ to: "/manual", hash: "manual-criacao_planejamento" });
  });

  it("\"i\" do Título (grupo A com pointer-events-none): abre a explicação", async () => {
    await abrirSheet();
    const i = porAria("Como funciona o Título para a página?")!;
    expect(ponteiroBloqueado(i)).toBe(false);
    await clicarComoMouse(i);
    expect(document.body.textContent).toContain(TEXTO_TITULO);
  });

  it("zoom da miniatura (cabeçalho com pointer-events-none): não bloqueado e abre o lightbox", async () => {
    await abrirSheet();
    const cab = document.querySelector('[data-testid="sheet-fora-peca-teste-cabecalho"]')!;
    const zoom = cab.querySelector<HTMLElement>('[role="button"] img[alt="VESTIDO TESTE"]')!.closest<HTMLElement>('[role="button"]')!;
    expect(ponteiroBloqueado(zoom)).toBe(false);
    await clicarComoMouse(zoom);
    expect(document.querySelectorAll('img[alt="VESTIDO TESTE"]').length).toBeGreaterThan(1);
  });
});

// ── RODADA 3 (revisão do Sonnet: I-1, M-7) — card com a Ordem de Criação ENVIADA ────────────────────────────────────────────────────────────────────────
// Com a Ordem enviada e o card na etapa de envio à Explosão aparecem DUAS coisas que o seed de antes não tinha: o comparativo da grade (`GradeComparativoBloco`, dentro de um <p> quando falha)
// e o "Para enviar, falta: …" (desktop no rodapé, mobile no corpo) — links que só ABREM a seção onde se resolve e, antes, eram <button> mortos para quem só VÊ.
const semearOrdemEnviada = () => { Object.assign(FAKE.linhas.modelos[0], { ordem_criacao_enviada: true, status_desenvolvimento: "aprovado" }); };
const falta = (id: "para-enviar-falta" | "para-enviar-falta-mobile") => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const linkDa = (id: "para-enviar-falta" | "para-enviar-falta-mobile", rotulo: string) =>
  Array.from(falta(id)?.querySelectorAll<HTMLElement>('[role="button"]') ?? []).find((e) => (e.textContent ?? "").trim() === rotulo) ?? null;
const avisosDeNesting = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((c) => c.map(String).join(" ")).filter((m) => /cannot be a descendant of|cannot contain a nested|validateDOMNesting/i.test(m));

describe("RODADA 3 — LEITOR de um card com a Ordem enviada: \"Para enviar, falta…\" navega (M-7) e o comparativo da grade não põe <div> em <p> (I-1)", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); semearPecaTeste(); semearOrdemEnviada(); });

  it("M-7: os links do desktop (rodapé) e do mobile (corpo) são span role=button DENTRO de fieldset disabled, ficam vivos e só ABREM a seção onde se resolve (mouse e teclado); nada é gravado", async () => {
    await abrirSheet();
    await aguardar(() => !!falta("para-enviar-falta") && !!falta("para-enviar-falta-mobile"), "'Para enviar, falta' no desktop e no mobile");
    for (const id of ["para-enviar-falta", "para-enviar-falta-mobile"] as const) {
      expect(falta(id)!.querySelectorAll("button"), `${id}: nenhum <button>`).toHaveLength(0);
      const links = Array.from(falta(id)!.querySelectorAll<HTMLElement>('[role="button"]'));
      expect(links.map((l) => (l.textContent ?? "").trim()), id).toEqual(["REF", "Estilista", "Categoria", "Data Desenho Técnico", "ao menos 1 piloteiro com data"]);
      for (const l of links) {
        expect(l.tagName, `${id}: ${l.textContent}`).toBe("SPAN"); // o pai é <p>/<span>: um div seria HTML inválido
        expect(ehForm(l)).toBe(false);
        expect(l.closest("fieldset[disabled]"), `${id}: continua DENTRO do fieldset de leitura (o defeito)`).not.toBeNull();
        expect(l.getAttribute("aria-disabled")).toBeNull();
      }
    }
    // desktop, mouse: "REF" abre a seção "4. Códigos"
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("false");
    await clicarComoMouse(linkDa("para-enviar-falta", "REF")!);
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("true");
    // mobile, mouse: fecha a seção de novo e o link do corpo a reabre
    await clicarComoMouse(cabecalho("codigos")!);
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("false");
    await clicarComoMouse(linkDa("para-enviar-falta-mobile", "REF")!);
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("true");
    // teclado: Enter e Espaço (que age ao SOLTAR) no link "Data Desenho Técnico" abrem a seção "Desenvolvimento"
    const alvo = () => cabecalho("desenvolvimento")!;
    if (alvo().getAttribute("aria-expanded") === "true") await clicarComoMouse(alvo());
    expect(alvo().getAttribute("aria-expanded")).toBe("false");
    await teclar(linkDa("para-enviar-falta", "Data Desenho Técnico")!, "Enter");
    expect(alvo().getAttribute("aria-expanded")).toBe("true");
    await clicarComoMouse(alvo());
    expect(alvo().getAttribute("aria-expanded")).toBe("false");
    await teclar(linkDa("para-enviar-falta-mobile", "Data Desenho Técnico")!, " ");
    expect(alvo().getAttribute("aria-expanded")).toBe("true");
    expect(escritasFeitas()).toEqual([]);
    // a varredura continua exata: os links são navegação conhecida
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(100);
    expect(habilitados().sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    expect(navegacaoHabilitada(falta("para-enviar-falta")!)).toHaveLength(5);
    expect(navegacaoHabilitada(falta("para-enviar-falta-mobile")!)).toHaveLength(5);
  });

  it("I-1: o comparativo da grade falhando ('Não foi possível carregar…') mora num <p> e o 'Tentar de novo' é <span>: nenhum <div role=button> dentro de <p> na tela e nenhum aviso de DOM nesting do React", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      FAKE.falharProximaRpc("grade_comparativo", 1000);
      FAKE.linhas.modelos[0].versao = 2; // + a falha da versão anterior (Título/Preço anterior), que também usa FalhaVersaoAnterior
      FAKE.falharProximaRpc("modelos_versao_anterior", 1000);
      FAKE.falhar("lancamento_opcoes", 1000);
      await abrirSheet();
      for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
      await aguardar(() => (document.body.textContent ?? "").includes("Não foi possível carregar o comparativo da grade."), "falha do comparativo da grade");
      await aguardar(() => (document.body.textContent ?? "").includes("Não foi possível carregar a versão anterior."), "falha da versão anterior");
      const p = Array.from(document.querySelectorAll("p")).find((e) => (e.textContent ?? "").includes("Não foi possível carregar o comparativo da grade."))!;
      expect(p).toBeTruthy();
      const botao = p.querySelector<HTMLElement>('[role="button"]')!;
      expect(botao.tagName).toBe("SPAN");
      expect(botao.textContent).toBe("Tentar de novo");
      expect(p.querySelector("div")).toBeNull();
      expect(document.querySelectorAll('p div[role="button"]')).toHaveLength(0); // em NENHUM parágrafo do Sheet
      const antes = FAKE.chamadas.filter((c) => c.tabela === "rpc:grade_comparativo").length;
      await clicarComoMouse(botao); // e o botão continua funcionando para quem só vê
      await aguardar(() => FAKE.chamadas.filter((c) => c.tabela === "rpc:grade_comparativo").length > antes, "nova leitura do comparativo");
      expect(avisosDeNesting(spy)).toEqual([]);
      expect(escritasFeitas()).toEqual([]);
    } finally { spy.mockRestore(); }
  });
});

// ── RODADA 4 (acabamento da rodada 3): m-2 e M-5 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("RODADA 4 — LEITOR (Ordem enviada): a lista de navegação conhecida casa por IDENTIDADE (m-2) e a Ajuda não põe <div> no <h2> (M-5)", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); semearPecaTeste(); semearOrdemEnviada(); });

  it("M-5: a Ajuda \"?\" mora no <h2> do DialogTitle como <span> — nenhum <div> dentro de nenhum título (h1…h6) do Sheet — e continua navegando", async () => {
    await abrirSheet();
    const ajuda = porAria("Ajuda desta tela")!;
    const h2 = ajuda.closest("h2");
    expect(h2, "a Ajuda mora no <h2> do DialogTitle").not.toBeNull();
    expect(ajuda.tagName).toBe("SPAN");
    expect(ajuda.getAttribute("role")).toBe("button");
    expect(ehForm(ajuda)).toBe(false);
    expect(h2!.querySelector("div"), "nenhum <div> dentro do <h2> do título").toBeNull();
    for (const h of Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"))) expect(h.querySelector("div"), `<${h.tagName.toLowerCase()}> "${rotuloDe(h).slice(0, 30)}"`).toBeNull();
    await clicarComoMouse(ajuda);
    expect(navegar).toHaveBeenCalledWith({ to: "/manual", hash: "manual-criacao_planejamento" });
    await teclarEnter(ajuda);
    expect(navegar).toHaveBeenCalledTimes(2);
  });

  it("m-2: controle NOVO que IMITA a navegação conhecida (aria-expanded numa seção, zoom, rótulo de \"i\", item do \"Para enviar, falta\", \"Tentativas anteriores\", toggle da mini, Ajuda) continua APARECENDO em habilitados()", async () => {
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await aguardar(() => !!falta("para-enviar-falta") && !!falta("para-enviar-falta-mobile"), "'Para enviar, falta'");
    await esperar(100);
    const BASE = ["Close", "Mais ações", "Voltar"];
    expect(habilitados().sort()).toEqual(BASE); // a navegação REAL segue fora de habilitados() (a identidade confere)
    const secao = (id: string) => document.querySelector<HTMLElement>(`[data-secao="${id}"]`)!;
    // `html` = o conteúdo (um ícone, sem texto) e então o NOME vem do aria-label; `tag` = o elemento (padrão div)
    const imitadores: { nome: string; host: Element; attrs?: Record<string, string>; classe?: string; html?: string; tag?: string }[] = [
      // o caso do `intruso2` da re-revisão: aria-expanded numa seção
      { nome: "Apagar tudo (aria-expanded na seção)", host: secao("info"), attrs: { "aria-expanded": "false" } },
      // ... na própria linha do cabeçalho, DEPOIS do verdadeiro (sem o testid)
      { nome: "Apagar tudo (na linha do cabeçalho)", host: cabecalho("info")!.parentElement!, attrs: { "aria-expanded": "false" } },
      // ... com o testid COPIADO, mas não é o 1º filho da linha
      { nome: "Apagar tudo (testid copiado)", host: cabecalho("info")!.parentElement!, attrs: { "aria-expanded": "false", "data-testid": "cabecalho-secao" } },
      // zoom: classe/título do zoom (texto, sem mídia, ou SÓ um ícone de lixeira/mídia) — sem o `data-testid` do zoom não é o zoom
      { nome: "Apagar foto (title Abrir)", host: secao("info"), attrs: { title: "Abrir" }, classe: "cursor-zoom-in" },
      { nome: "Zoom vazio sem mídia", host: secao("info"), classe: "cursor-zoom-in" },
      { nome: "Apagar foto (só o ícone)", host: secao("info"), classe: "cursor-zoom-in", html: '<svg class="lucide lucide-trash-2"></svg>' },
      { nome: "Apagar foto (com <img>)", host: secao("info"), attrs: { title: "Abrir" }, classe: "cursor-zoom-in", html: '<img alt="" src="data:," />' },
      // ... e com o testid COPIADO mas aberto/fechado (`aria-expanded`) ou em elemento que não é o `div` do zoom
      { nome: "Apagar foto (testid copiado em span)", host: secao("info"), tag: "span", attrs: { "data-testid": "zoom-abrir" }, classe: "cursor-zoom-in", html: '<svg class="lucide lucide-trash-2"></svg>' },
      // "i": cara de "i" (ícone Info, sem texto), mas rótulo que não é de nenhum "i" conhecido
      { nome: "Apagar tudo (i)", host: secao("info"), tag: "span", html: '<svg class="lucide lucide-info"></svg>' },
      // "Para enviar, falta": QUALQUER role=button dentro do bloco, do desktop e do mobile
      { nome: "Apagar tudo (falta desktop)", host: falta("para-enviar-falta")! },
      { nome: "Apagar tudo (falta mobile)", host: falta("para-enviar-falta-mobile")! },
      // "Tentativas anteriores (N)" fora da Peça Teste; e na Peça Teste, mas com outro texto
      { nome: "Tentativas anteriores (9)", host: secao("info"), attrs: { "aria-expanded": "false" } },
      { nome: "Apagar tentativa", host: secao("peca_teste"), attrs: { "aria-expanded": "false" } },
      // toggle da mini explosão que não é filho direto do bloco `peca-teste-mini`
      { nome: "Mini explosão (1 peça) Apagar", host: secao("peca_teste"), attrs: { "aria-expanded": "false" } },
      // Ajuda "?" fora do <h2>
      { nome: "Ajuda desta tela", host: secao("info"), attrs: { "aria-label": "Ajuda desta tela" } },
    ];
    const criados: HTMLElement[] = [];
    for (const im of imitadores) {
      const el = document.createElement(im.tag ?? "div");
      el.setAttribute("role", "button"); el.tabIndex = 0;
      if (im.classe) el.className = im.classe;
      for (const [k, v] of Object.entries(im.attrs ?? {})) el.setAttribute(k, v);
      if (im.html) { el.setAttribute("aria-label", im.nome); el.innerHTML = im.html; } // só ícone/mídia (sem texto): o NOME vem do aria-label
      else if (!im.attrs?.["aria-label"]) el.textContent = im.nome;
      im.host.append(el);
      criados.push(el);
      expect(habilitados(), `imitador "${im.nome}" tem de aparecer em habilitados()`).toContain(im.nome);
    }
    expect(habilitados().sort()).toEqual([...BASE, ...imitadores.map((im) => im.nome)].sort());
    for (const el of criados) el.remove();
    expect(habilitados().sort()).toEqual(BASE);
    expect(navegacaoHabilitada().length).toBeGreaterThanOrEqual(18);
  });
});

describe("RODADA 3 — SÓ PEÇA TESTE com a Ordem enviada: \"Para enviar, falta…\" abre a seção mesmo sob o `pointer-events-none` do rodapé e dos grupos (M-7)", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); semearPecaTeste(); semearOrdemEnviada(); PERFIL.editar.add(PECA_TESTE); });

  it("o rodapé travado (`pointer-events-none`) não bloqueia o link; o do corpo também funciona", async () => {
    await abrirSheet();
    await aguardar(() => !!falta("para-enviar-falta") && !!falta("para-enviar-falta-mobile"), "'Para enviar, falta'");
    expect(document.querySelector('[data-testid="sheet-rodape-acoes"]')!.className).toContain("pointer-events-none");
    const desktop = linkDa("para-enviar-falta", "REF")!;
    const mobile = linkDa("para-enviar-falta-mobile", "REF")!;
    expect(ponteiroBloqueado(desktop)).toBe(false);
    expect(ponteiroBloqueado(mobile)).toBe(false);
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("false");
    await clicarComoMouse(desktop);
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("true");
    await clicarComoMouse(cabecalho("codigos")!);
    await clicarComoMouse(mobile);
    expect(cabecalho("codigos")!.getAttribute("aria-expanded")).toBe("true");
  });
});
