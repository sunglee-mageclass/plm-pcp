// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis — Config da Loja (Deploy E, Task 8): render dos 2 cards e do gate de fonte da página.
//  • NÍVEL 1 (`CamposObrigatoriosSuperAdminCard`): só o super admin; os 43 campos por grupo; nada grava antes do "Salvar lista" (RPC `obrig_definir_permitidos`); carregando/erro nunca viram "lista vazia";
//  • NÍVEL 2 (`CamposObrigatoriosCard`): só os campos liberados; lista vazia; "não se aplica" no comprado; aviso âmbar de coluna que sumiu e de Reprovado gravado por fora; o seletor nunca oferece "Reprovado"; o interruptor.
// O Radix Select abre num portal: as opções são conferidas pela função pura (`opcoesColunaObrig`, no outro arquivo) e, aqui, pelo que o seletor mostra aberto.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};
(Element.prototype as any).hasPointerCapture ??= () => false;
(Element.prototype as any).releasePointerCapture ??= () => {};

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { toast } from "sonner";
import { CamposObrigatoriosSuperAdminCard } from "@/components/admin/CamposObrigatoriosSuperAdminCard";
import { CamposObrigatoriosCard } from "@/components/admin/CamposObrigatoriosCard";
import { TEXTO_OBRIG_SO_SUPER_ADMIN } from "@/lib/erro-mensagem";
import { OBRIG_CAMPOS } from "@/lib/obrigatorios/catalogo";
import { TEXTO_COLUNA_ORFA, TEXTO_COLUNA_REPROVADO, TEXTO_DICA_GRADE, type ColunaBoard } from "@/lib/obrigatorios/config-tela";

const ROOT = process.cwd() + "/"; // (em happy-dom `import.meta.url` não é file:)
let raiz: Root | null = null;
let el: HTMLDivElement;
beforeEach(() => {
  rpc.mockReset();
  vi.mocked(toast.error).mockReset(); // sem isto uma chamada de um teste anterior faria a asserção do toast passar sem prova
  vi.mocked(toast.success).mockReset();
  act(() => { raiz?.unmount(); });
  raiz = null;
  document.body.replaceChildren();
});

function montar(node: (qc: QueryClient) => any) {
  el = document.createElement("div");
  document.body.appendChild(el);
  raiz = createRoot(el);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { raiz!.render(h(QueryClientProvider, { client: qc }, node(qc))); });
  return qc;
}
const texto = () => el.textContent ?? "";
const botao = (rotulo: string) => Array.from(el.querySelectorAll("button")).find((b) => (b.textContent ?? "").trim() === rotulo) as HTMLButtonElement | undefined;
const clicar = (e: Element) => act(() => { (e as HTMLElement).click(); });
const esperar = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

// ── NÍVEL 1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const nivel1 = (over: Record<string, unknown> = {}) => (qc: QueryClient) =>
  h(CamposObrigatoriosSuperAdminCard as any, { isSuperAdmin: true, tenantId: "loja-1", permitidos: ["ncm_preenchido"], erro: false, tentando: false, onTentarDeNovo: vi.fn(), onDirtyChange: vi.fn(), ...over });

describe("CamposObrigatoriosSuperAdminCard (nível 1)", () => {
  it("fora do super admin não desenha nada", () => {
    montar(nivel1({ isSuperAdmin: false }));
    expect(el.innerHTML).toBe("");
  });

  it("título, ajuda, os 43 campos por grupo, as marcadas e o botão Salvar lista (fechado até mexer)", () => {
    montar(nivel1());
    expect(texto()).toContain("Campos obrigatórios da loja");
    expect(texto()).not.toContain("liberados");
    expect(texto()).toContain("Marque os campos que esta loja vai exigir. Onde passam a valer: Config da Loja, nas colunas do kanban.");
    expect(texto()).not.toContain("Tirar um campo daqui");
    expect(texto()).toContain("Planejamento");
    expect(texto()).toContain("Desenvolvimento");
    const caixas = Array.from(el.querySelectorAll("button[role=checkbox]"));
    expect(caixas).toHaveLength(OBRIG_CAMPOS.length);
    expect(caixas.filter((c) => c.getAttribute("aria-checked") === "true")).toHaveLength(1);
    expect(texto()).toContain("1 de 43 marcados");
    expect(botao("Salvar lista")!.disabled).toBe(true);
    expect(el.querySelector('[data-colab-path="cfg:obrig_permitidos"]')).not.toBeNull();
  });

  it("o selo \"Integração\" está ao lado do nome de cada campo que a Integração exige (13 linhas) e a Cor apelido NÃO leva", () => {
    montar(nivel1());
    const selos = Array.from(el.querySelectorAll("div")).filter((d) => d.children.length === 0 && (d.textContent ?? "").trim() === "Integração");
    const doSelo = OBRIG_CAMPOS.filter((c) => c.integracao).map((c) => c.key).sort();
    expect(doSelo).toHaveLength(13);
    expect(selos).toHaveLength(13);
    // cada selo é irmão do rótulo do campo que o catálogo marcou
    const comSelo = selos.map((b) => (b.parentElement!.querySelector("button[role=checkbox]") as HTMLElement).id.replace("obrig-perm-", "")).sort();
    expect(comSelo).toEqual(doSelo);
    for (const k of ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida"]) expect(comSelo).toContain(k);
    expect(comSelo).not.toContain("cor_apelido_definida");
    expect(el.querySelector("#obrig-perm-cor_apelido_definida")!.parentElement!.textContent).not.toContain("Integração");
  });

  it("marcar mexe só no rascunho: o selo aparece, a página é avisada e NADA grava antes do Salvar lista", () => {
    const onDirtyChange = vi.fn();
    montar(nivel1({ onDirtyChange }));
    clicar(el.querySelector("#obrig-perm-peso_preenchido")!);
    expect(rpc).not.toHaveBeenCalled();
    expect(texto()).toContain("alterações não salvas");
    expect(texto()).toContain("2 de 43 marcados");
    expect(botao("Salvar lista")!.disabled).toBe(false);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it("voltar ao que estava gravado desfaz o selo (não é alteração)", () => {
    montar(nivel1());
    clicar(el.querySelector("#obrig-perm-peso_preenchido")!);
    clicar(el.querySelector("#obrig-perm-peso_preenchido")!);
    expect(texto()).not.toContain("alterações não salvas");
    expect(botao("Salvar lista")!.disabled).toBe(true);
  });

  it("Salvar lista chama a RPC do super admin com a loja e os campos marcados, e invalida a leitura", async () => {
    rpc.mockResolvedValue({ data: ["ncm_preenchido", "peso_preenchido"], error: null });
    const qc = montar(nivel1());
    const inval = vi.spyOn(qc, "invalidateQueries");
    clicar(el.querySelector("#obrig-perm-peso_preenchido")!);
    clicar(botao("Salvar lista")!);
    await esperar();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("obrig_definir_permitidos", { _tenant_id: "loja-1", _campos: expect.arrayContaining(["ncm_preenchido", "peso_preenchido"]) });
    expect(rpc.mock.calls[0][1]._campos).toHaveLength(2);
    expect(inval).toHaveBeenCalledWith({ queryKey: ["obrig-permitidos", "loja-1"] });
    expect(qc.getQueryData(["obrig-permitidos", "loja-1"])).toEqual(["ncm_preenchido", "peso_preenchido"]);
    expect(texto()).not.toContain("alterações não salvas"); // gravou: o rascunho acabou
  });

  it("a RPC recusou: o rascunho continua (nada se perde) e o aviso sai pela mensagem do sistema", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "obrigatorios_so_super_admin" } });
    montar(nivel1());
    clicar(el.querySelector("#obrig-perm-peso_preenchido")!);
    clicar(botao("Salvar lista")!);
    await esperar();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(TEXTO_OBRIG_SO_SUPER_ADMIN); // o TEXTO do sistema (não o código cru do banco)
    expect(toast.success).not.toHaveBeenCalled();
    expect(texto()).toContain("alterações não salvas");
  });

  it("carregando ou com erro NUNCA vira lista vazia: sem caixas; o erro oferece 'Tentar de novo'", () => {
    montar(nivel1({ permitidos: undefined }));
    expect(el.querySelectorAll("button[role=checkbox]")).toHaveLength(0);
    expect(texto()).toContain("Carregando…");
    act(() => { raiz!.unmount(); }); document.body.replaceChildren();
    const onTentarDeNovo = vi.fn();
    montar(nivel1({ permitidos: undefined, erro: true, onTentarDeNovo }));
    expect(el.querySelectorAll("button[role=checkbox]")).toHaveLength(0);
    expect(texto()).toContain("Não foi possível carregar a lista desta loja.");
    clicar(botao("Tentar de novo")!);
    expect(onTentarDeNovo).toHaveBeenCalledTimes(1);
  });

  it("refazendo a leitura: o aviso FICA e o botão diz 'Tentando…' (desabilitado)", () => {
    montar(nivel1({ permitidos: undefined, erro: true, tentando: true }));
    expect(texto()).toContain("Não foi possível carregar a lista desta loja.");
    expect(botao("Tentando…")!.disabled).toBe(true);
    expect(botao("Tentar de novo")).toBeUndefined();
  });

  it("trocar de loja com marcações não salvas NÃO leva o rascunho para a outra loja", () => {
    montar(nivel1());
    clicar(el.querySelector("#obrig-perm-peso_preenchido")!);
    expect(texto()).toContain("2 de 43 marcados");
    act(() => { raiz!.render(h(QueryClientProvider, { client: new QueryClient() }, nivel1({ tenantId: "loja-2", permitidos: ["ncm_preenchido"] })(new QueryClient()))); });
    expect(texto()).toContain("1 de 43 marcados");
    expect(texto()).not.toContain("alterações não salvas");
  });
});

// ── NÍVEL 2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const BOARD: ColunaBoard[] = [
  { key: "em_modelagem", label: "Em Modelagem" }, { key: "stand_by", label: "Stand By" }, { key: "reprovado", label: "Reprovado" }, { key: "aprovado", label: "Aprovado" },
];
const BOARD_COMPRADO: ColunaBoard[] = [{ key: "em_modelagem", label: "Em Modelagem" }, { key: "reprovado", label: "Reprovado" }, { key: "aprovado", label: "Aprovado" }];
const VAZIO = { proprio: {}, comprado: {} };

function nivel2(over: Record<string, unknown> = {}) {
  const props = {
    permitidos: ["ncm_preenchido", "molde_preenchido", "grade_preenchida"], erro: false, tentando: false, onTentarDeNovo: vi.fn(),
    colunas: VAZIO, onEscolherColuna: vi.fn(), exigeEnvio: true, onExigeEnvioChange: vi.fn(),
    fluxoProprio: BOARD, fluxoComprado: BOARD_COMPRADO, revendaCampos: {}, anelColunas: "", anelEnvio: "", disabled: false, ...over,
  };
  montar(() => h(CamposObrigatoriosCard as any, props));
  return props;
}
const gatilhos = () => Array.from(el.querySelectorAll('button[role="combobox"]')) as HTMLButtonElement[];
const gatilho = (aria: string) => gatilhos().find((g) => g.getAttribute("aria-label") === aria)!;

describe("CamposObrigatoriosCard (nível 2)", () => {
  it("título, ajuda e SÓ os campos liberados no nível 1, cada um com o seletor 'A partir de' (e o dos Comprados)", () => {
    nivel2();
    expect(texto()).toContain("Campos obrigatórios");
    expect(texto()).toContain('Os campos marcados pelo super admin valem a partir da coluna em que você ligar "Exigir campos obrigatórios a partir daqui"');
    expect(el.querySelectorAll("[data-campo]")).toHaveLength(3);
    expect(texto()).toContain("NCM");
    expect(texto()).not.toContain("Peso");
    expect(texto()).toContain("A partir de");
    expect(texto()).toContain("Comprados: a partir de");
    expect(gatilho("NCM: a partir de").textContent).toContain("Seguir o kanban");
    expect(gatilho("NCM: a partir de").textContent).not.toContain("Não exigir");
    expect(gatilho("NCM: comprados, a partir de")).toBeDefined();
  });

  it("M-3: o seletor ocupa a largura da coluna do card (não 14rem fixos) e leva o texto inteiro no `title`, para o nome da coluna nunca ficar cortado sem saída", () => {
    nivel2({ colunas: { proprio: { ncm_preenchido: "em_modelagem" }, comprado: {}, inicio: { proprio: "stand_by" } } });
    const segue = gatilho("Molde: a partir de");
    expect(segue.className).toContain("w-full");
    expect(segue.className).not.toContain("sm:w-56");
    expect(segue.getAttribute("title")).toBe("Seguir o kanban (a partir de Stand By)");
    const propria = gatilho("NCM: a partir de");
    expect(propria.getAttribute("title")).toBe("Em Modelagem");
  });

  it("lista vazia: 'Nenhum campo obrigatório marcado para esta loja.'; carregando e erro NÃO dizem isso", () => {
    nivel2({ permitidos: [] });
    expect(texto()).toContain("Nenhum campo obrigatório marcado para esta loja.");
    expect(texto()).not.toContain("liberad");
    act(() => { raiz!.unmount(); }); document.body.replaceChildren();
    nivel2({ permitidos: undefined });
    expect(texto()).toContain("Carregando…");
    expect(texto()).not.toContain("Nenhum campo obrigatório marcado");
    act(() => { raiz!.unmount(); }); document.body.replaceChildren();
    const p = nivel2({ permitidos: undefined, erro: true });
    expect(texto()).not.toContain("Nenhum campo obrigatório marcado");
    clicar(botao("Tentar de novo")!);
    expect(p.onTentarDeNovo).toHaveBeenCalledTimes(1);
  });

  it("refazendo a leitura: o aviso FICA e o botão diz 'Tentando…' (desabilitado)", () => {
    nivel2({ permitidos: undefined, erro: true, tentando: true });
    expect(texto()).toContain("Não foi possível carregar os campos obrigatórios desta loja.");
    expect(texto()).not.toContain("liberad");
    expect(botao("Tentando…")!.disabled).toBe(true);
    expect(botao("Tentar de novo")).toBeUndefined();
    expect(texto()).not.toContain("Carregando…");
  });

  it("campo que não vale para o comprado (`OBRIG_NA_COMPRADO`) mostra 'não se aplica', sem seletor", () => {
    nivel2();
    const molde = el.querySelector('[data-campo="molde_preenchido"]')!;
    expect(molde.textContent).toContain("não se aplica");
    expect(molde.querySelectorAll('button[role="combobox"]')).toHaveLength(1); // só o do fluxo próprio
    expect(el.querySelector('[data-campo="ncm_preenchido"]')!.querySelectorAll('button[role="combobox"]')).toHaveLength(2);
  });

  it("loja sem Produto Acabado/Importado: nenhum seletor de Comprados", () => {
    nivel2({ fluxoComprado: null });
    expect(texto()).not.toContain("Comprados");
    expect(gatilhos()).toHaveLength(3);
  });

  it("coluna escolhida aparece no seletor, inclusive a MANUAL (R6); o outro seletor segue o kanban", () => {
    nivel2({ colunas: { proprio: { ncm_preenchido: "stand_by" }, comprado: {} } });
    expect(gatilho("NCM: a partir de").textContent).toContain("Stand By");
    expect(gatilho("NCM: comprados, a partir de").textContent).toContain("Seguir o kanban");
  });

  it("coluna que sumiu do quadro: aviso âmbar, e o seletor diz que ela não existe mais", () => {
    nivel2({ colunas: { proprio: { ncm_preenchido: "coluna_apagada" }, comprado: {} } });
    expect(texto()).toContain(TEXTO_COLUNA_ORFA);
    expect(gatilho("NCM: a partir de").textContent).toContain("Coluna que não existe mais");
    expect(Array.from(el.querySelectorAll('[role="status"]')).map((x) => x.textContent)).toContain(TEXTO_COLUNA_ORFA); // o leitor de tela anuncia o aviso
    expect(el.querySelector('[data-campo="ncm_preenchido"] [role="status"]')!.textContent).toBe(TEXTO_COLUNA_ORFA);
  });

  it("Reprovado gravado por fora: aviso próprio (e só ele), sem a opção disponível para escolher", () => {
    nivel2({ colunas: { proprio: { ncm_preenchido: "reprovado" }, comprado: {} } });
    expect(texto()).toContain(TEXTO_COLUNA_REPROVADO);
    expect(texto()).not.toContain(TEXTO_COLUNA_ORFA);
    expect(gatilho("NCM: a partir de").textContent).toContain("Reprovado (não permitido)");
    expect(Array.from(el.querySelectorAll('[data-campo="ncm_preenchido"] [role="status"]')).map((x) => x.textContent)).toEqual([TEXTO_COLUNA_REPROVADO]);
  });

  it("os 2 blocos levam o anel de presença/conflito da página (`cfg:obrig_colunas` e `cfg:obrig_exige_envio`) e as classes do anel", () => {
    nivel2({ anelColunas: "ANEL-A", anelEnvio: "ANEL-B" });
    expect(el.querySelector('[data-colab-path="cfg:obrig_colunas"]')!.className).toContain("ANEL-A");
    expect(el.querySelector('[data-colab-path="cfg:obrig_exige_envio"]')!.className).toContain("ANEL-B");
  });

  it("o interruptor dos envios: texto, estado e mudança; fechado com a página sem carregar", () => {
    const p = nivel2({ exigeEnvio: true });
    expect(texto()).toContain("Exigir também ao enviar à Explosão e ao enviar para PCP");
    const sw = el.querySelector("button[role=switch]") as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    clicar(sw);
    expect(p.onExigeEnvioChange).toHaveBeenCalledWith(false);
    act(() => { raiz!.unmount(); }); document.body.replaceChildren();
    nivel2({ disabled: true });
    expect((el.querySelector("button[role=switch]") as HTMLButtonElement).disabled).toBe(true);
    expect(gatilhos().every((g) => g.disabled)).toBe(true);
  });

  it("M-6: a dica da grade só no seletor dos Comprados da Grade, e só com a seção s4 desligada no Fluxo de Revenda", () => {
    nivel2({ revendaCampos: { s4: false } });
    expect(el.querySelector('[aria-label="Sobre a grade dos comprados"]')).not.toBeNull();
    expect(el.querySelectorAll('[aria-label="Sobre a grade dos comprados"]')).toHaveLength(1);
    expect(el.querySelector('[data-campo="grade_preenchida"]')!.querySelector('[aria-label="Sobre a grade dos comprados"]')).not.toBeNull();
    act(() => { raiz!.unmount(); }); document.body.replaceChildren();
    nivel2({ revendaCampos: {} });
    expect(el.querySelector('[aria-label="Sobre a grade dos comprados"]')).toBeNull();
    expect(TEXTO_DICA_GRADE).toContain("Lista tipo Excel");
  });

  it("o seletor aberto oferece 'Seguir o kanban' (e NÃO 'Não exigir') e as colunas do quadro, e NUNCA o Reprovado; escolher chama a página com o campo e a coluna", async () => {
    const p = nivel2();
    const g = gatilho("NCM: a partir de");
    await act(async () => {
      g.dispatchEvent(new (window as any).PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse", ctrlKey: false }));
    });
    const opcoes = Array.from(document.body.querySelectorAll('[role="option"]')) as HTMLElement[];
    expect(opcoes.map((o) => (o.textContent ?? "").trim())).toEqual(["Seguir o kanban (nenhuma coluna exige ainda)", "Em Modelagem", "Stand By", "Aprovado"]);
    expect(opcoes.some((o) => /reprovado/i.test(o.textContent ?? ""))).toBe(false);
    await act(async () => {
      const alvo = opcoes.find((o) => (o.textContent ?? "").includes("Stand By"))!;
      alvo.dispatchEvent(new (window as any).PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
      alvo.click();
    });
    expect(p.onEscolherColuna).toHaveBeenCalledWith("proprio", "ncm_preenchido", "stand_by");
  });

  it("sem ponto de partida e com campo seguindo o kanban: UM aviso por fluxo 'Nenhuma coluna exige ainda' (não um por campo); campo com coluna própria não conta", () => {
    nivel2();
    const avisos = Array.from(el.querySelectorAll('[role="status"]')).map((x) => x.textContent ?? "");
    expect(avisos).toHaveLength(2); // cards fabricados + produtos comprados
    expect(avisos[0]).toMatch(/^Cards fabricados: Nenhuma coluna exige ainda/);
    expect(avisos[1]).toMatch(/^Produtos comprados: Nenhuma coluna exige ainda/);
    act(() => { raiz!.unmount(); }); document.body.replaceChildren();
    nivel2({ permitidos: ["ncm_preenchido"], colunas: { proprio: { ncm_preenchido: "stand_by" }, comprado: { ncm_preenchido: "aprovado" } } });
    expect(el.querySelectorAll('[role="status"]')).toHaveLength(0);
  });

  it("com ponto de partida válido: o seletor diz 'Seguir o kanban (a partir de <coluna>)' e não há aviso; só vale no fluxo dele", () => {
    nivel2({ colunas: { proprio: {}, comprado: {}, inicio: { proprio: "stand_by" } } });
    expect(gatilho("NCM: a partir de").textContent).toContain("Seguir o kanban (a partir de Stand By)");
    expect(gatilho("NCM: comprados, a partir de").textContent).toContain("Seguir o kanban (nenhuma coluna exige ainda)");
    const avisos = Array.from(el.querySelectorAll('[role="status"]')).map((x) => x.textContent ?? "");
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/^Produtos comprados: Nenhuma coluna exige ainda/);
  });

  it("ponto de partida que sumiu do quadro: o aviso diz isso (e nada trava)", () => {
    nivel2({ colunas: { proprio: {}, comprado: {}, inicio: { proprio: "coluna_apagada" } }, fluxoComprado: null });
    const avisos = Array.from(el.querySelectorAll('[role="status"]')).map((x) => x.textContent ?? "");
    expect(avisos).toEqual(["Cards fabricados: A coluna de partida do kanban não existe mais: este campo não está sendo exigido. Ligue \"Exigir campos obrigatórios a partir daqui\" em outra coluna."]);
    expect(gatilho("NCM: a partir de").textContent).toContain("a coluna de partida não existe mais");
  });
});

// ── a página ────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("Config da Loja — ligação dos 2 cards (gate de fonte)", () => {
  const pagina = readFileSync(ROOT + "src/routes/_authenticated/admin/configuracoes.tsx", "utf8");
  it("o nível 1 só é desenhado para o super admin; o nível 2 para quem abre a Config; ambos só com o kanban (módulo Criação)", () => {
    expect(pagina).toMatch(/blocos\.statusKanban && \(\s*<>\s*\{isSuperAdmin && \(\s*<CamposObrigatoriosSuperAdminCard/);
    expect(pagina).toContain("<CamposObrigatoriosCard");
  });
  it("o nível 2 grava pelo rascunho `cfg` (Salvar da página) e o nível 1 NÃO passa pelo Salvar da página", () => {
    expect(pagina).toContain("definirColunaObrig(c.obrig_colunas, fluxo, campo, coluna)");
    expect(pagina).toContain("definirInicioObrig(c.obrig_colunas, fluxo, coluna)"); // o botão da coluna também só mexe no rascunho
    expect(pagina).not.toMatch(/obrig_definir_permitidos/);
  });
  it("o botão 'Exigir campos obrigatórios a partir daqui' está nas 2 listas (Status do Kanban e Fluxo de Revenda), sempre via ObrigInicioToggle e estadoInicioDaColuna", () => {
    expect(pagina).toMatch(/<ObrigInicioToggle\s+label=\{label\}\s+estado=\{estadoInicioDaColuna\(cfg\.obrig_colunas\.inicio\?\.proprio, key, boardKeysTela\)\}/);
    expect(pagina).toMatch(/<ObrigInicioToggle\s+label=\{label\}\s+estado=\{estadoInicioDaColuna\(inicioObrig, key, fluxoKeys\)\}/);
    expect(pagina).toContain('onToggle={(ligar) => ligarInicioObrig("proprio", ligar ? key : null)}');
    expect(pagina).toContain('onInicioObrigChange={(coluna) => ligarInicioObrig("comprado", coluna)}');
  });
  it("M-2: o botão do Fluxo de Revenda também fica desabilitado até a página carregar (`!hydrated`), como o do Status do Kanban", () => {
    expect(pagina).toContain("inicioObrigDesabilitado={!hydrated}");
    expect(pagina).toMatch(/<ObrigInicioToggle\s+label=\{label\}\s+estado=\{estadoInicioDaColuna\(inicioObrig, key, fluxoKeys\)\}\s+disabled=\{inicioObrigDesabilitado\}/);
    expect(pagina).toMatch(/<ObrigInicioToggle\s+label=\{label\}\s+estado=\{estadoInicioDaColuna\(cfg\.obrig_colunas\.inicio\?\.proprio, key, boardKeysTela\)\}\s+disabled=\{!hydrated\}/);
  });
  it("a guarda de 'alterações não salvas' enxerga o rascunho do nível 1", () => {
    expect(pagina).toContain("useUnsavedGuard({ dirty: dirty || listaObrigSuja, blockNav: true })");
  });
  it("os 2 blocos de presença e os 2 anéis de conflito existem", () => {
    expect(pagina).toContain('anelConflito("cfg:obrig_colunas")');
    expect(pagina).toContain('anelConflito("cfg:obrig_exige_envio")');
    expect(pagina).toContain('obrig_colunas: "cfg:obrig_colunas"');
    expect(pagina).toContain('obrig_exige_envio: "cfg:obrig_exige_envio"');
  });
  it("I-1: o banner de conflito do mapa resume SÓ as entradas que diferem (e acha o outro lado no conflito com o mesmo caminho)", () => {
    expect(pagina).toContain("resumirObrigColunasDiferenca(v, outro, rotuloObrig)");
    expect(pagina).toMatch(/const c = conflitosPendentes\.find\(\(x\) => x\.path === p\);\s*const outro = c \? \(v === c\.meu \? c\.dele : c\.meu\) : undefined;/);
  });
  it("a leitura do nível 1 é antes dos retornos antecipados da página (regra dos hooks)", () => {
    expect(pagina.indexOf("useObrigPermitidos(data?.tenantId")).toBeGreaterThan(0);
    expect(pagina.indexOf("useObrigPermitidos(data?.tenantId")).toBeLessThan(pagina.indexOf("if (loading) return"));
  });
});
