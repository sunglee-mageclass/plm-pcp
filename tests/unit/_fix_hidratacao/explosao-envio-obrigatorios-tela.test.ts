// @vitest-environment happy-dom
// [Deploy E · Task 9 · item D] Campos obrigatórios do card no "Enviar para PCP" / "Reenviar para PCP" da Explosão (R1/R4/R5).
// O banco recusa o envio com `obrigatorios_faltando_envio` (porta `enviar_explosao_pcp`); a tela AVISA antes (pré-checagem em `handleEnviar`) com a MESMA conta do Sheet, relendo o card na hora do clique,
// e NUNCA bloqueia no escuro: config não pronta, "Exigir também ao enviar" desligado, leitura que falha/vem sem o card/passa do prazo = a janela de confirmação abre e o banco julga.
// O SALVAR da Explosão não confere nada (R5) — a prova dele está em `tests/unit/explosao-baixa-tela.test.ts` (`salvar_refaz_baixa_nao_avisa`).
// Explosão REAL em happy-dom, Supabase falso e RPC falso (explosao-fake.ts: `avaliar_condicoes_kanban` segurável e com falha; `ligarObrigatoriosNaLoja` monta a loja).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  const { rpcExplosao } = await import("./explosao-fake");
  return { supabase: { ...FAKE.supabase, rpc: (nome: string, args: unknown) => rpcExplosao(nome, args) } };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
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
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement, act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { CTL, resetCtl, segurarRpc, ligarObrigatoriosNaLoja } from "./explosao-fake";
import { montar, esperar, aguardar, digitar, clicar } from "./dom-helpers";
import { ExplosaoDetail } from "@/components/producao/explosao/ExplosaoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";
import { mensagemErro } from "@/lib/erro-mensagem";
import { chavesDaRecusaDoEnvio, faltasDoEnvioNoCard, lerParaPrevia, precisaChecarEnvio } from "@/components/producao/explosao/obrigatorios-envio-pcp";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";

const SRC = readFileSync("src/components/producao/explosao/ExplosaoDetail.tsx", "utf8");

let desmontar: (() => Promise<void>) | null = null;
const onEnviado = vi.fn();
beforeEach(() => {
  FAKE.reset();
  resetCtl();
  onEnviado.mockReset();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "BLUSA", ref: "R1", colecao: "C", origem: "interno", tenant_id: "t1", lancado: false }];
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1", rev: 1, enviado_corte: false }];
  FAKE.linhas.cad_tecidos = [{
    id: "t1", cad_id: "c1", numero: 1, tipo: "tecido", artigo_id: "a1", consumo_cad: 1, loss_percent_cad: 0, tamanho_folha: 1,
    artigos: { nome: "Linho", preco_por_metro: 5, unidade_medida: "m" },
    cad_tecido_variantes: [{ id: "v1", variante_tecido_id: "vt1", ordem: 1, multiplicador: 1, quantidade_folhas: 2, metragem_planejada: 10, metragem_enviada: 3 }],
  }];
  FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 100 }, grade_total_planejada: 100 }];
  FAKE.linhas.modelo_aviamentos = [
    { id: "ma1", modelo_id: "m1", numero: 1, consumo: 1, loss_percent: 5, aviamento_id: "av1", variante_aviamento_id: null, aviamentos: { codigo_nome: "Botao" } },
  ];
  // tudo CONFERIDO (nenhuma linha vazia): a janela de confirmação mostra o botão de enviar
  FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_separar: 105 }];
  FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 100, etiquetas: { nome: "Marca" } }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["P"] }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const rpcs = (nome: string) => FAKE.chamadas.filter((c) => c.tabela === `rpc:${nome}`);
/** As DUAS portas de gravação: o Salvar (`salvar_explosao`) e o botão Enviar/Reenviar (`enviar_explosao_pcp`). As negativas contam as duas. */
const gravacoes = () => FAKE.chamadas.filter((c) => c.tabela === "rpc:salvar_explosao" || c.tabela === "rpc:enviar_explosao_pcp");
const botoes = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
const foraDoDialogo = (b: HTMLElement) => !b.closest('[role="alertdialog"]');
const enviarBtn = () => botoes().filter((b) => (b.textContent ?? "").includes("para PCP") && foraDoDialogo(b));
const salvarBtn = () => botoes().filter((b) => foraDoDialogo(b) && ["Salvar", "Salvar rascunho"].includes((b.textContent ?? "").trim()));
const editarBtn = () => botoes().filter((b) => foraDoDialogo(b) && (b.textContent ?? "").trim() === "Editar");
const dialogo = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const textoDialogo = () => (dialogo()?.textContent ?? "").replace(/\u00a0/g, " ");
const confirmarEnvio = () => botoes().find((b) => !!b.closest('[role="alertdialog"]') && (b.textContent ?? "").includes("para PCP")) ?? null;
const confirmarSalvar = () => botoes().find((b) => !!b.closest('[role="alertdialog"]') && (b.textContent ?? "").includes("Salvar e mudar a baixa")) ?? null;
const aviso = () => document.querySelector<HTMLElement>('[data-testid="aviso-envio-pcp"]');
const campoMetragem = () => document.querySelector<HTMLInputElement>('input[data-colab-path="expl-metragem:v1"]');
const leiturasDoCard = () => FAKE.chamadas.filter((c) => c.tabela === "modelos" && (c.colunas ?? "").includes("ordem_criacao_enviada"));

/** Abre a Explosão. `enviado` = o produto já foi enviado (abre travado; o lápis o libera e deixa o Salvar valer). */
async function abrir(o: { enviado?: boolean; editavel?: boolean } = {}) {
  const enviado = o.enviado ?? false;
  FAKE.linhas.cad[0].enviado_corte = enviado;
  const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(SidebarProvider, null,
    createElement(ExplosaoDetail, { modeloId: "m1", onEnviado, onClose: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => enviarBtn().some((b) => !b.disabled), "Explosão carregada (Enviar liberado)", 5000);
  if (enviado && o.editavel) {
    await aguardar(() => editarBtn().some((b) => !b.disabled), "lápis Editar", 5000);
    await esperar(50);
    await clicar(editarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!campoMetragem() && salvarBtn().some((b) => !b.disabled), "editável", 5000);
  }
  await esperar(80); // a leitura da config dos obrigatórios (useObrigConfig) chega depois da tela
}
const clicarEnviar = () => clicar(enviarBtn().find((b) => !b.disabled)!);

describe("pré-checagem: o card tem campo exigido no envio vazio", () => {
  it("1º ENVIO com NCM vazio: o aviso lista o campo, NÃO abre a janela e NÃO chama o servidor de gravação", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!aviso(), "aviso dos campos", 3000);
    expect(aviso()!.getAttribute("role")).toBe("alert");
    expect(aviso()!.textContent).toBe("Para enviar para PCP, preencha no card do produto: NCM.");
    expect(dialogo()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(1);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(onEnviado).not.toHaveBeenCalled();
  });

  it("REENVIO com o NCM apagado depois: 'Para reenviar…' e nada é enviado (a baixa não muda)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    await abrir({ enviado: true });
    await clicarEnviar();
    await aguardar(() => !!aviso(), "aviso dos campos", 3000);
    expect(aviso()!.textContent).toBe("Para reenviar para PCP, preencha no card do produto: NCM.");
    expect(dialogo()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
  });

  it("NCM preenchido: a janela abre e o envio vai pela porta do botão (e o aviso não aparece)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(aviso()).toBeNull();
    await clicar(confirmarEnvio()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 1, "enviar_explosao_pcp chamado", 3000);
    expect(rpcs("salvar_explosao")).toHaveLength(0);
  });

  it("a leitura é a de AGORA, a cada clique: o aviso some assim que o NCM é preenchido no card (sem recarregar a Explosão)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!aviso(), "aviso dos campos", 3000);
    CTL.cond = { m1: { ncm_preenchido: true } }; // a pessoa preencheu o NCM no Sheet e voltou
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(aviso()).toBeNull();
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(2);
  });

  it("card ANTES da coluna que exige o campo: nada exigido ainda, a janela abre", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false, colunaDoCard: "a", colunaExigida: "c" });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(aviso()).toBeNull();
  });

  it("card em REPROVADO (Desenvolvimento ou Planejamento): a tela não avisa; o banco recusa com `card_reprovado_pcp` e o toast é o de sempre", async () => {
    for (const campo of ["status_desenvolvimento", "status_planejamento"]) {
      ligarObrigatoriosNaLoja({ ncmPreenchido: false });
      FAKE.linhas.modelos[0][campo] = "reprovado";
      await abrir();
      await clicarEnviar();
      await aguardar(() => !!confirmarEnvio(), `janela de confirmação (${campo})`, 3000);
      expect(aviso()).toBeNull();
      CTL.falhas.enviar_explosao_pcp = { code: "P0001", message: "card_reprovado_pcp: card em Reprovado" };
      await clicar(confirmarEnvio()!);
      await aguardar(() => toastMock.error.mock.calls.length > 0, `toast do banco (${campo})`, 3000);
      expect(toastMock.error.mock.calls[0][0]).toBe(mensagemErro({ code: "P0001", message: "card_reprovado_pcp: card em Reprovado" }, "Erro ao enviar para PCP"));
      expect(aviso()).toBeNull();
      await desmontar?.(); desmontar = null; document.body.innerHTML = "";
      toastMock.error.mockClear();
      FAKE.chamadas.length = 0;
      FAKE.linhas.modelos[0].status_desenvolvimento = "c"; FAKE.linhas.modelos[0].status_planejamento = null;
    }
  });

  it("REVENDA: o nível 'comprado' não tem coluna escolhida, então nada é exigido e a janela abre", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    FAKE.linhas.modelos[0].origem = "revenda";
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(aviso()).toBeNull();
  });
});

describe("pré-checagem: sem a regra na loja (ou sem poder decidir) a janela abre — o banco julga", () => {
  it("'Exigir também ao enviar' DESLIGADO: caminho rápido, a janela abre sem ler nada", async () => {
    ligarObrigatoriosNaLoja({ exigeEnvio: false, ncmPreenchido: false });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(aviso()).toBeNull();
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(0);
    expect(leiturasDoCard()).toHaveLength(0);
  });

  it("loja SEM a regra (nenhum campo permitido): caminho rápido, nenhuma leitura", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    FAKE.linhas.tenant_config_obrig_permitidos = [{ tenant_id: "t1", campos: [] }];
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(0);
    expect(leiturasDoCard()).toHaveLength(0);
  });

  it("a leitura da config dos obrigatórios FALHOU: não decide, a janela abre e nenhuma condição é lida", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    FAKE.falhar("tenant_config_obrig_permitidos", 4);
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    expect(aviso()).toBeNull();
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(0);
  });

  const FALHAS: Array<[string, () => void]> = [
    ["as condições deram erro", () => { CTL.falhas.avaliar_condicoes_kanban = { code: "42501", message: "permission denied" }; }],
    ["as condições vieram vazias ({data:null}: NÃO é 'tudo vazio')", () => { CTL.cond = null; }],
    ["o mapa das condições não traz este card", () => { CTL.cond = { outro: { ncm_preenchido: false } }; }],
    ["a leitura da linha do card falhou", () => { FAKE.falhar("modelos", 1); }],
    ["a leitura da config do kanban falhou", () => { FAKE.falhar("tenant_config", 1); }],
  ];
  for (const [rotulo, quebrar] of FALHAS) {
    it(`leitura que não veio (${rotulo}): sem aviso, sem toast, a janela abre`, async () => {
      ligarObrigatoriosNaLoja({ ncmPreenchido: false });
      await abrir();
      quebrar();
      await clicarEnviar();
      await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
      expect(aviso()).toBeNull();
      expect(toastMock.error).not.toHaveBeenCalled();
      expect(gravacoes()).toHaveLength(0);
    });
  }
});

describe("pré-checagem: guarda de clique duplo e de resultado atrasado (3 partes)", () => {
  it("clique duplo DURANTE a pré-checagem: UMA leitura, UMA janela, UM envio", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir();
    const soltar = segurarRpc("avaliar_condicoes_kanban");
    const botao = enviarBtn().find((b) => !b.disabled)!;
    await act(async () => { botao.click(); botao.click(); });
    await esperar(60);
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(1);
    expect(dialogo()).toBeNull(); // ainda lendo
    soltar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    await esperar(80);
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(1);
    await act(async () => { const c = confirmarEnvio()!; c.click(); c.click(); });
    await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído", 3000);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it("um Salvar COM janela abriu enquanto a pré-checagem lia: a pré-checagem atrasada NÃO troca a janela por cima (o botão não muda debaixo do cursor)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir({ enviado: true, editavel: true });
    await digitar(campoMetragem()!, "5"); // muda a baixa de estoque: o Salvar abre a janela "Isto muda a baixa"
    const soltar = segurarRpc("avaliar_condicoes_kanban");
    await clicar(enviarBtn().find((b) => !b.disabled)!); // pré-checagem no ar
    await clicar(salvarBtn().find((b) => !b.disabled)!); // o Salvar abre a janela do Salvar
    await aguardar(() => textoDialogo().includes("Isto muda a baixa de estoque"), "janela do Salvar", 3000);
    soltar();
    await esperar(120);
    expect(textoDialogo()).toContain("Isto muda a baixa de estoque");
    expect(confirmarSalvar()).not.toBeNull();
    expect(confirmarEnvio()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(0);
  });

  it("um Salvar SEM janela está no ar quando a pré-checagem volta: nenhuma janela do Enviar abre por cima (o `_rev_base` já é velho)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir(); // não enviado: o Salvar rascunho grava direto
    const soltarLeitura = segurarRpc("avaliar_condicoes_kanban");
    const soltarSalvar = segurarRpc("salvar_explosao");
    await clicar(enviarBtn().find((b) => !b.disabled)!);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "Salvar no ar", 3000);
    soltarLeitura();
    await esperar(120);
    expect(dialogo()).toBeNull();
    soltarSalvar();
    await aguardar(() => toastMock.success.mock.calls.some((c) => c[0] === "Salvo"), "Salvo", 3000);
    expect(dialogo()).toBeNull();
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(0);
  });

  it("a tela foi fechada durante a leitura: nada abre, nada é enviado, nenhum erro", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    await abrir();
    const soltar = segurarRpc("avaliar_condicoes_kanban");
    await clicarEnviar();
    await esperar(30);
    await desmontar?.(); desmontar = null;
    soltar();
    await esperar(80);
    expect(gravacoes()).toHaveLength(0);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("um envio já CONFIRMADO e ainda no ar: outro clique em Enviar não lê nem reabre nada (a trava é por ref, não pelo estado)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    const lidasAntes = rpcs("avaliar_condicoes_kanban").length;
    const soltarEnvio = segurarRpc("enviar_explosao_pcp");
    const botaoRodape = enviarBtn().find((b) => !b.disabled && !b.closest('[role="alertdialog"]'))!;
    await act(async () => { confirmarEnvio()!.click(); botaoRodape.click(); }); // o clique no rodapé chega ANTES do React desabilitar o botão
    await esperar(60);
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(lidasAntes); // nenhuma leitura nova
    soltarEnvio();
    await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído", 3000);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
  });
});

describe("a recusa do banco (`obrigatorios_faltando_envio`) mostra o MESMO aviso, sem toast genérico", () => {
  const recusa = (corpo: string) => ({ code: "P0001", message: `obrigatorios_faltando_envio: ${corpo}` });

  it("prévia passou (card mudou depois) e o banco recusa: aviso com os campos DESTE card; nada de toast, de conflito ou de releitura da Explosão", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    CTL.falhas.enviar_explosao_pcp = recusa("m1=ncm_preenchido,categoria_definida;outro=cor_definida");
    const antes = FAKE.chamadas.filter((c) => c.tabela === "cad").length;
    await clicar(confirmarEnvio()!);
    await aguardar(() => !!aviso(), "aviso da recusa", 3000);
    expect(aviso()!.textContent).toBe("Para enviar para PCP, preencha no card do produto: NCM, Categoria.");
    expect(aviso()!.getAttribute("role")).toBe("alert");
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled(); // nem o "Alguém salvou esta Explosão agora" (P0409)
    expect(onEnviado).not.toHaveBeenCalled();
    await esperar(80);
    expect(FAKE.chamadas.filter((c) => c.tabela === "cad").length).toBe(antes); // não refez as leituras do CAD
    // o botão volta: corrigido o NCM, o clique seguinte limpa o aviso e abre a janela
    CTL.falhas.enviar_explosao_pcp = null;
    await aguardar(() => enviarBtn().some((b) => !b.disabled), "Enviar liberado", 3000);
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de novo", 3000);
    expect(aviso()).toBeNull();
    await clicar(confirmarEnvio()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 2, "reenviou", 3000);
  });

  it("REENVIO recusado pelo banco: o texto é o de 'reenviar'", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir({ enviado: true });
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    CTL.falhas.enviar_explosao_pcp = recusa("m1=ncm_preenchido");
    await clicar(confirmarEnvio()!);
    await aguardar(() => !!aviso(), "aviso da recusa", 3000);
    expect(aviso()!.textContent).toBe("Para reenviar para PCP, preencha no card do produto: NCM.");
  });

  it("loja com a regra DESLIGADA na tela mas ligada no banco (config ainda não lida): a recusa do banco também vira o aviso", async () => {
    ligarObrigatoriosNaLoja({ exigeEnvio: false, ncmPreenchido: false });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    CTL.falhas.enviar_explosao_pcp = recusa("m1=ncm_preenchido");
    await clicar(confirmarEnvio()!);
    await aguardar(() => !!aviso(), "aviso da recusa", 3000);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("outro erro do banco no envio segue o tratamento de sempre (toast; sem aviso)", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: true });
    await abrir();
    await clicarEnviar();
    await aguardar(() => !!confirmarEnvio(), "janela de confirmação", 3000);
    CTL.falhas.enviar_explosao_pcp = { message: "falha de rede qualquer" };
    await clicar(confirmarEnvio()!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast", 3000);
    expect(aviso()).toBeNull();
  });
});

describe("módulo `obrigatorios-envio-pcp` (a parte pura e a leitura)", () => {
  const cfg = (o: Record<string, unknown>, permitidos: string[]) => lerObrigConfig(o, permitidos);

  it("precisaChecarEnvio: só com a regra pronta, ligada, com campo permitido e coluna escolhida", () => {
    const base = cfg({ obrig_colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} }, obrig_exige_envio: true }, ["ncm_preenchido"]);
    expect(precisaChecarEnvio({ cfg: base, pronto: true, erro: false }, "t1")).toBe(true);
    expect(precisaChecarEnvio({ cfg: base, pronto: false, erro: false }, "t1")).toBe(false); // carregando
    expect(precisaChecarEnvio({ cfg: base, pronto: true, erro: true }, "t1")).toBe(false); // erro de leitura
    expect(precisaChecarEnvio({ cfg: base, pronto: true, erro: false }, null)).toBe(false); // sem loja
    expect(precisaChecarEnvio({ cfg: { ...base, exigeEnvio: false }, pronto: true, erro: false }, "t1")).toBe(false);
    expect(precisaChecarEnvio({ cfg: { ...base, permitidos: [] }, pronto: true, erro: false }, "t1")).toBe(false);
    expect(precisaChecarEnvio({ cfg: { ...base, colunas: { proprio: {}, comprado: {} } }, pronto: true, erro: false }, "t1")).toBe(false);
  });

  it("precisaChecarEnvio: SÓ o ponto de partida do kanban (botão 'Exigir campos obrigatórios a partir daqui', sem coluna própria) também precisa checar (≡ `_obrig_ativo` do banco)", () => {
    const soInicio = cfg({ obrig_colunas: { proprio: {}, comprado: {}, inicio: { proprio: "b" } }, obrig_exige_envio: true }, ["ncm_preenchido"]);
    expect(precisaChecarEnvio({ cfg: soInicio, pronto: true, erro: false }, "t1")).toBe(true);
    const soInicioComprado = cfg({ obrig_colunas: { proprio: {}, comprado: {}, inicio: { comprado: "b" } }, obrig_exige_envio: true }, ["ncm_preenchido"]);
    expect(precisaChecarEnvio({ cfg: soInicioComprado, pronto: true, erro: false }, "t1")).toBe(true);
    // as outras portas continuam valendo com o `inicio`
    expect(precisaChecarEnvio({ cfg: { ...soInicio, exigeEnvio: false }, pronto: true, erro: false }, "t1")).toBe(false);
    expect(precisaChecarEnvio({ cfg: { ...soInicio, permitidos: [] }, pronto: true, erro: false }, "t1")).toBe(false);
    expect(precisaChecarEnvio({ cfg: soInicio, pronto: false, erro: false }, "t1")).toBe(false);
    // `inicio` sem nenhum campo permitido que se aplique = nada a checar
    expect(precisaChecarEnvio({ cfg: cfg({ obrig_colunas: { proprio: {}, comprado: {}, inicio: {} } }, ["ncm_preenchido"]), pronto: true, erro: false }, "t1")).toBe(false);
  });

  it("faltasDoEnvioNoCard: sem leitura, config não pronta ou com erro = nenhuma falta (nunca bloqueia no escuro)", () => {
    const base = cfg({ obrig_colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} }, obrig_exige_envio: true }, ["ncm_preenchido"]);
    const leitura = {
      cond: { ncm_preenchido: false },
      modelo: { origem: "interno", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false },
      tenantConfig: { status_kanban: ["a", "b", "c"].map((k) => ({ key: k, label: k })) } as Record<string, unknown>,
    };
    expect(faltasDoEnvioNoCard({ cfg: base, pronto: true, erro: false }, leitura)).toEqual(["ncm_preenchido"]);
    expect(faltasDoEnvioNoCard({ cfg: base, pronto: true, erro: false }, null)).toEqual([]);
    expect(faltasDoEnvioNoCard({ cfg: base, pronto: false, erro: false }, leitura)).toEqual([]);
    expect(faltasDoEnvioNoCard({ cfg: base, pronto: true, erro: true }, leitura)).toEqual([]);
    expect(faltasDoEnvioNoCard({ cfg: { ...base, exigeEnvio: false }, pronto: true, erro: false }, leitura)).toEqual([]);
    // Reprovado no Planejamento: nenhuma posição, nada exigido
    expect(faltasDoEnvioNoCard({ cfg: base, pronto: true, erro: false }, { ...leitura, modelo: { ...leitura.modelo, status_planejamento: "reprovado" } })).toEqual([]);
  });

  it("chavesDaRecusaDoEnvio: as do PRÓPRIO card; sem ele, as de todos; só '+N' = lista vazia (o aviso aparece sem campos); outro erro = null", () => {
    const e = (msg: string, code = "P0001") => ({ code, message: msg });
    expect(chavesDaRecusaDoEnvio(e("obrigatorios_faltando_envio: m1=ncm_preenchido,categoria_definida;m2=cor_definida"), "m1")).toEqual(["ncm_preenchido", "categoria_definida"]);
    expect(chavesDaRecusaDoEnvio(e("obrigatorios_faltando_envio: m2=cor_definida;m3=cor_definida,ncm_preenchido"), "m1")).toEqual(["cor_definida", "ncm_preenchido"]);
    expect(chavesDaRecusaDoEnvio(e("obrigatorios_faltando_envio: +3"), "m1")).toEqual([]);
    expect(chavesDaRecusaDoEnvio(e("obrigatorios_faltando: m1=ncm_preenchido"), "m1")).toBeNull(); // é a do Salvar
    expect(chavesDaRecusaDoEnvio(e("obrigatorios_faltando_mover: m1=ncm_preenchido"), "m1")).toBeNull();
    expect(chavesDaRecusaDoEnvio(e("card_reprovado_pcp: x"), "m1")).toBeNull();
    expect(chavesDaRecusaDoEnvio(new Error("obrigatorios_faltando_envio: m1=ncm_preenchido"), "m1")).toBeNull(); // sem código P0001 não vira falta estruturada
    expect(chavesDaRecusaDoEnvio(e("obrigatorios_faltando_envio: __proto__=ncm_preenchido"), "m1")).toEqual(["ncm_preenchido"]);
  });

  it("lerParaPrevia: PRAZO — uma leitura pendurada devolve null (não decide) e não deixa o botão morto", async () => {
    CTL.cond = { m1: { ncm_preenchido: false } };
    const soltar = segurarRpc("avaliar_condicoes_kanban");
    const t0 = Date.now();
    const r = await lerParaPrevia("m1", "t1", 40);
    expect(r).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1500);
    soltar();
  });

  it("lerParaPrevia: lê as 3 coisas (condições, linha do card, config do kanban) e devolve só o mapa DO card", async () => {
    ligarObrigatoriosNaLoja({ ncmPreenchido: false });
    CTL.cond = { m1: { ncm_preenchido: false }, outro: { ncm_preenchido: true } };
    const r = await lerParaPrevia("m1", "t1");
    expect(r?.cond).toEqual({ ncm_preenchido: false });
    expect(r?.modelo).toMatchObject({ origem: "interno", status_desenvolvimento: "c", ordem_criacao_enviada: true, lancado: false });
    expect((r?.tenantConfig as any)?.obrig_exige_envio).toBe(true);
  });

  it("a tela: o Salvar não passa pela pré-checagem, e `handleEnviar` guarda por ref ANTES do 1º await (âncoras do código)", () => {
    const salvar = SRC.slice(SRC.indexOf("const handleSalvar = () =>"), SRC.indexOf("// Capa pela hierarquia do dono"));
    expect(salvar).not.toContain("lerParaPrevia");
    expect(salvar).not.toContain("avisoEnvioPcp");
    const enviar = SRC.slice(SRC.indexOf("const handleEnviar = () =>"), SRC.indexOf('// "Salvar" do rodapé'));
    expect(enviar.indexOf("if (checandoEnvioRef.current")).toBeGreaterThan(-1); // o 2º clique sai na hora
    expect(enviar.indexOf("checandoEnvioRef.current = true")).toBeGreaterThan(-1);
    expect(enviar.indexOf("checandoEnvioRef.current = true")).toBeLessThan(enviar.indexOf("await "));
    expect(enviar.indexOf("enviandoRef.current = false")).toBeLessThan(enviar.indexOf("await "));
    expect(enviar.slice(enviar.indexOf("await ")).includes("enviandoRef.current = false")).toBe(false); // a trava de envio só é zerada ANTES da leitura
    expect(enviar).toContain("finally");
    expect(enviar).toContain("vivoRef");
    expect(enviar).toContain("janelaAbertaRef");
    expect(enviar).toContain("salvandoRef");
    expect(enviar).toContain("envioNoArRef");
  });
});
