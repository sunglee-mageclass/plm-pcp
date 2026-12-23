// @vitest-environment happy-dom
// Mural — revisão final B2: a troca de ABA (Quadro ↔ Aprovações) é um `navigate` na MESMA rota, só mudando `?aba=` (`src/routes/_authenticated/criacao.mural.tsx`, `replace: true`). O Manual promete que, com a Aparência suja,
// "as abas" perguntam "Descartar alterações?". A janela pede `blockNav: true` ao `useUnsavedGuard`; aqui, num roteador de verdade (memory history), prova-se que esse pedido segura uma troca que só muda a busca da URL — e que o
// "Descartar" a deixa passar. (O teste de página `mural-aparencia-guarda` mostra que a janela suja pede o bloqueio; este mostra o que o bloqueio faz com a aba.)
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let container: HTMLElement | null = null;

async function montar(dirty: boolean) {
  // a MESMA chamada da janela da Aparência: `blockNav: true`, sem `navPermitida`
  function Janela() {
    const { confirm } = useUnsavedGuard({ dirty, onClose: () => {}, blockNav: true });
    return createElement(UnsavedChangesGuard, { confirm, message: "As cores e a letra escolhidas para um título do quadro não foram salvas." });
  }
  const rootRoute = createRootRoute({ component: Janela });
  const mural = createRoute({
    getParentRoute: () => rootRoute,
    path: "/criacao/mural",
    validateSearch: (s: Record<string, unknown>): { aba?: "aprovacoes" } => ({ aba: s.aba === "aprovacoes" ? "aprovacoes" : undefined }),
    component: () => null,
  });
  const router = createRouter({ routeTree: rootRoute.addChildren([mural]), history: createMemoryHistory({ initialEntries: ["/criacao/mural"] }) });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(createElement(RouterProvider, { router })); });
  await act(async () => { await router.load(); });
  return router;
}
const alerta = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]');
const botao = (rotulo: string) => Array.from(alerta()!.querySelectorAll("button")).find((b) => b.textContent === rotulo)!;
/** O que `MuralRoute.onAba` faz. */
const trocarAba = (router: Awaited<ReturnType<typeof montar>>) => {
  void router.navigate({ to: "/criacao/mural", search: { aba: "aprovacoes" }, replace: true, resetScroll: false } as never);
};

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container?.remove(); root = null; container = null; document.body.innerHTML = "";
});

describe("Mural — trocar de aba com a Aparência suja", () => {
  it("com mudança não salva: a troca PERGUNTA, a aba não muda; 'Continuar editando' mantém tudo", async () => {
    const router = await montar(true);
    await act(async () => { trocarAba(router); await new Promise((r) => setTimeout(r, 50)); });
    expect(alerta()).not.toBeNull();
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    expect(alerta()!.textContent).toContain("As cores e a letra escolhidas");
    expect(router.state.location.search).toEqual({});   // ainda na aba do Quadro
    await act(async () => { botao("Continuar editando").click(); await new Promise((r) => setTimeout(r, 20)); });
    expect(alerta()).toBeNull();
    expect(router.state.location.search).toEqual({});
  });

  it("'Descartar' deixa a troca de aba passar", async () => {
    const router = await montar(true);
    await act(async () => { trocarAba(router); await new Promise((r) => setTimeout(r, 50)); });
    await act(async () => { botao("Descartar").click(); await new Promise((r) => setTimeout(r, 50)); });
    expect(router.state.location.search).toEqual({ aba: "aprovacoes" });
  });

  it("sem mudança: a aba troca direto, sem pergunta", async () => {
    const router = await montar(false);
    await act(async () => { trocarAba(router); await new Promise((r) => setTimeout(r, 50)); });
    expect(alerta()).toBeNull();
    expect(router.state.location.search).toEqual({ aba: "aprovacoes" });
  });
});
