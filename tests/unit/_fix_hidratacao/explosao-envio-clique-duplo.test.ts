// @vitest-environment happy-dom
// [Debugger 64º · NAV-A1 S2] Clique duplo em "Enviar para PCP" / "Reenviar" na janela de confirmação da Explosão: UM envio só por confirmação.
// (Deploy E, Task 9: o botão Enviar/Reenviar chama `enviar_explosao_pcp`, não mais `salvar_explosao`; o fake registra o nome real e as contagens abaixo são dela.)
// Antes: o `onClick` da confirmação chamava `enviarCorte.mutate()` sem trava; o 2º clique (o estado do React ainda não chegou) mandava a MESMA RPC de envio
// com o `_rev_base` já velho → P0409 → o aviso falso "Alguém salvou esta Explosão agora" (ninguém mais salvou). Agora há uma trava SÍNCRONA (ref) por confirmação,
// solta quando o envio termina (sucesso ou erro) — conflito de verdade com outra pessoa segue avisando, e dá para confirmar de novo depois.
// Explosão REAL em happy-dom, Supabase falso e RPC falso (explosao-fake.ts: P0409 quando o `_rev_base` não é o `rev` do cad).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
import { CTL, resetCtl } from "./explosao-fake";
import { montar, esperar, aguardar, clicar } from "./dom-helpers";
import { ExplosaoDetail } from "@/components/producao/explosao/ExplosaoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";

let desmontar: (() => Promise<void>) | null = null;
const onEnviado = vi.fn();
beforeEach(() => {
  FAKE.reset();
  resetCtl();
  onEnviado.mockReset();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "BLUSA", ref: "R1", colecao: "C", origem: "interno", tenant_id: "t1" }];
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
const enviarBtn = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => (b.textContent ?? "").includes("para PCP") && !b.closest('[role="alertdialog"]'));
const dialogo = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const confirmar = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => (b.textContent ?? "").includes("para PCP")) ?? null;
const avisosDeConflito = () => toastMock.warning.mock.calls.filter((c) => String(c[0]).includes("Alguém salvou esta Explosão"));

async function abrir() {
  const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(SidebarProvider, null,
    createElement(ExplosaoDetail, { modeloId: "m1", onEnviado, onClose: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => enviarBtn().some((b) => !b.disabled), "Explosão carregada (Enviar liberado)", 5000);
}
async function abrirConfirmacao() {
  await clicar(enviarBtn().find((b) => !b.disabled)!);
  await aguardar(() => !!confirmar(), "janela de confirmação com o botão de enviar");
}
/** O clique duplo de verdade: os dois cliques chegam ANTES de o React/TanStack pintarem o estado do 1º (mesma tarefa). */
async function cliqueDuplo(el: HTMLElement) {
  await act(async () => { el.click(); el.click(); });
}

describe("[NAV-A1 S2] um envio só por confirmação", () => {
  it("Enviar: clique duplo na confirmação manda UMA enviar_explosao_pcp (e nenhuma salvar_explosao) e nenhum aviso falso de conflito", async () => {
    await abrir();
    await abrirConfirmacao();
    await cliqueDuplo(confirmar()!);
    await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído", 3000);
    await esperar(100); // dá tempo de uma 2ª chamada (se houvesse) voltar o P0409
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
    expect(rpcs("enviar_explosao_pcp")[0].payload).toMatchObject({ _cad_id: "c1", _rev_base: 1 });
    expect(rpcs("enviar_explosao_pcp")[0].payload).not.toHaveProperty("_enviar"); // a porta do botão tem 5 argumentos; o `_enviar` é do Salvar
    expect(rpcs("salvar_explosao")).toHaveLength(0);
    expect(avisosDeConflito()).toHaveLength(0);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(onEnviado).toHaveBeenCalledTimes(1);
  });

  it("Reenviar (card já enviado): clique duplo na confirmação também manda UMA só (a mesma porta do 1º envio)", async () => {
    FAKE.linhas.cad[0].enviado_corte = true;
    await abrir();
    await abrirConfirmacao();
    expect(dialogo()!.textContent).toContain("Reenviar para PCP");
    await cliqueDuplo(confirmar()!);
    await aguardar(() => onEnviado.mock.calls.length > 0, "reenvio concluído", 3000);
    await esperar(100);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
    expect(rpcs("salvar_explosao")).toHaveLength(0); // o reenvio também usa a porta do botão, nunca o Salvar
    expect(avisosDeConflito()).toHaveLength(0);
    expect(onEnviado).toHaveBeenCalledTimes(1);
  });

  it("um clique só continua enviando normalmente (1 chamada, 'Enviado para PCP')", async () => {
    await abrir();
    await abrirConfirmacao();
    await clicar(confirmar()!);
    await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído", 3000);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
    expect(toastMock.success).toHaveBeenCalledWith("Enviado para PCP");
    expect(avisosDeConflito()).toHaveLength(0);
  });

  it("conflito DE VERDADE (outra pessoa salvou antes): continua avisando UMA vez — e a trava solta, dá para confirmar de novo", async () => {
    await abrir();
    FAKE.linhas.cad[0].rev += 1; // outra pessoa gravou o CAD; esta tela ainda não sabe (sem eco do Realtime)
    await abrirConfirmacao();
    await clicar(confirmar()!);
    await aguardar(() => avisosDeConflito().length > 0, "aviso de conflito (P0409 de verdade)", 3000);
    expect(avisosDeConflito()).toHaveLength(1);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
    expect(onEnviado).not.toHaveBeenCalled();
    // solta a trava no fim do envio que falhou: o Enviar volta e uma nova confirmação manda de novo
    await aguardar(() => enviarBtn().some((b) => !b.disabled), "Enviar liberado depois do conflito", 3000);
    await esperar(50);
    await abrirConfirmacao();
    await clicar(confirmar()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 2, "2ª confirmação mandou de novo", 3000);
  });

  it("erro do servidor no 1º envio: a trava solta e a confirmação seguinte manda de novo (e o 2º clique duplo seguinte também vale 1)", async () => {
    await abrir();
    CTL.falhas.enviar_explosao_pcp = { message: "falha de rede qualquer" };
    await abrirConfirmacao();
    await clicar(confirmar()!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
    CTL.falhas.enviar_explosao_pcp = null;
    await aguardar(() => enviarBtn().some((b) => !b.disabled), "Enviar liberado depois do erro", 3000);
    await esperar(50);
    await abrirConfirmacao();
    await cliqueDuplo(confirmar()!);
    await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído na 2ª confirmação", 3000);
    await esperar(100);
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(2); // 1 que falhou + 1 do clique duplo (não 3)
  });

  it("erro RÁPIDO + 2º clique com a janela ainda na tela fechando (animação de saída): continua UM envio só e 1 aviso", async () => {
    // O happy-dom não tem CSS: sem isto o Radix desmonta a janela NA HORA. Esta regra faz o navegador de mentira se comportar como o de verdade — a janela fechada tem animação de saída
    // (`animation-name` ≠ none) e o Radix a mantém na tela até o `animationend` (que o teste dispara depois).
    const css = document.createElement("style");
    css.textContent = '[role="alertdialog"][data-state="closed"] { animation-name: sai; animation-duration: 150ms; }';
    document.head.appendChild(css);
    try {
      await abrir();
      CTL.falhas.enviar_explosao_pcp = { message: "falha de rede qualquer" };
      await abrirConfirmacao();
      const botao = confirmar()!;
      // Tudo na MESMA tarefa do React: o 1º clique manda, o erro volta (onError/onSettled rodam) e o 2º clique cai no MESMO botão, que ainda está na tela (animação de saída de ~150 ms
      // no navegador). A trava NÃO pode soltar no fim do envio; só uma NOVA confirmação (clicar em Enviar de novo) libera.
      await act(async () => {
        botao.click();
        await new Promise((r) => setTimeout(r, 60));
        expect(toastMock.error).toHaveBeenCalledTimes(1); // o erro JÁ voltou antes do 2º clique
        expect(botao.isConnected, "a janela ainda está na tela (é a janela estreita que o teste existe para provar)").toBe(true);
        botao.click();
      });
      await esperar(100);
      expect(rpcs("enviar_explosao_pcp")).toHaveLength(1);
      expect(toastMock.error).toHaveBeenCalledTimes(1);
      // termina a animação de saída (some a janela) e a confirmação SEGUINTE (clicar em Enviar de novo) manda de novo
      await act(async () => { dialogo()?.dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName: "sai" })); });
      await aguardar(() => !dialogo(), "janela fechada depois da animação", 3000);
      CTL.falhas.enviar_explosao_pcp = null;
      await aguardar(() => enviarBtn().some((b) => !b.disabled), "Enviar liberado depois do erro", 3000);
      await abrirConfirmacao();
      await clicar(confirmar()!);
      await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído na nova confirmação", 3000);
      expect(rpcs("enviar_explosao_pcp")).toHaveLength(2);
    } finally {
      css.remove();
    }
  });
});
