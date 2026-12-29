// @vitest-environment happy-dom
// Deploy F / 71º — correção final A (I-1 da revisão final): o atalho "Abrir na Expedição" do aviso da trava abre a ficha da Expedição em ABA NOVA.
// Trocar a rota da tela atual perderia a edição não salva (Sheet sem `blockNav` em Etapas PL, Serviços e no painel do Dev), então o atalho:
//   • leva `target="_blank"` e `rel="noopener noreferrer"`, com o mesmo destino de `linkFichaExpedicao` (`/expedicao/cq/<id>`);
//   • NÃO muda a rota da tela atual ao ser clicado (o `<Link>` do TanStack deixa o clique seguir para o navegador quando há `target`);
//   • só aparece com o modelo conhecido E com a permissão `producao_cq`.
// Roda o `AvisoExpTrava` REAL dentro de um roteador de memória real (o `<Link>` verdadeiro, não um mock que apagaria `target`/`rel`).
// O controle sem `target` prova que o teste enxerga o defeito antigo (o clique trocava a rota).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { Link, Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { montar, aguardar, esperar } from "./_fix_hidratacao/dom-helpers";
import { linkFichaExpedicao } from "@/lib/exp-trava";

const PERFIL = vi.hoisted(() => ({ ver: new Set<string>() }));

// O happy-dom abriria a aba nova de verdade (GET em localhost) quando o clique segue para o navegador; aqui só importa o que o <Link> decide.
(window as any).happyDOM.settings.navigation.disableChildPageNavigation = true;

vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: false, isSuperAdmin: false, isTenantAdmin: false, permissions: [],
    canView: (p: string) => PERFIL.ver.has(p), canEdit: () => false, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});

import { AvisoExpTrava } from "@/components/shared/AvisoExpTrava";

/** Monta `conteudo` na rota `/origem` de um roteador de memória (com a rota de destino da Expedição registrada) e devolve o roteador. */
async function montarNaRota(conteudo: () => any) {
  const raiz = createRootRoute({ component: () => createElement(Outlet) });
  const origem = createRoute({ getParentRoute: () => raiz, path: "/origem", component: conteudo });
  const destino = createRoute({ getParentRoute: () => raiz, path: "/expedicao/cq/$modeloId", component: () => createElement("div", { "data-testid": "ficha-expedicao" }, "Ficha da Expedição") });
  const roteador = createRouter({
    routeTree: raiz.addChildren([origem, destino]),
    history: createMemoryHistory({ initialEntries: ["/origem"] }),
  } as any);
  const m = await montar(createElement(RouterProvider as any, { router: roteador }));
  return { ...m, roteador: roteador as any };
}

const atalho = () => document.querySelector<HTMLAnchorElement>('[data-testid="aviso-exp-trava-abrir"]');
const rota = (r: any) => r.state.location.pathname as string;
/** Clique de verdade (cancelável, botão principal): devolve se alguém chamou `preventDefault` (o `<Link>` faz isso quando vai trocar a rota). */
async function clicarEVerSeFoiBloqueado(el: HTMLElement): Promise<boolean> {
  const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  el.dispatchEvent(ev);
  await esperar(20);
  return ev.defaultPrevented;
}

describe("AvisoExpTrava › atalho 'Abrir na Expedição' (I-1: aba nova, sem trocar a rota da edição)", () => {
  let desmontar: (() => Promise<void>) | null = null;
  beforeEach(() => { PERFIL.ver = new Set(["producao_cq"]); });
  afterEach(async () => { await desmontar?.(); desmontar = null; });

  it("o atalho abre em aba nova: target=_blank e rel com noopener + noreferrer, para a ficha do produto", async () => {
    const { desmontar: d } = await montarNaRota(() => createElement(AvisoExpTrava, { modeloId: "m-1" }));
    desmontar = d;
    await aguardar(() => !!atalho(), "atalho 'Abrir na Expedição'");
    const a = atalho()!;
    expect(a.textContent?.trim()).toBe("Abrir na Expedição");
    expect(a.getAttribute("target")).toBe("_blank");
    const rel = (a.getAttribute("rel") ?? "").split(/\s+/);
    expect(rel).toContain("noopener");
    expect(rel).toContain("noreferrer");
    // mesmo destino de `linkFichaExpedicao`: a ficha da Expedição do produto
    expect(new URL(a.href, "http://x.test").pathname).toBe("/expedicao/cq/m-1");
    expect(linkFichaExpedicao("m-1").to).toBe("/expedicao/cq/$modeloId");
  });

  it("clicar no atalho NÃO troca a rota da tela atual (a edição não salva fica onde está)", async () => {
    const { desmontar: d, roteador } = await montarNaRota(() => createElement(AvisoExpTrava, { modeloId: "m-1" }));
    desmontar = d;
    await aguardar(() => !!atalho(), "atalho 'Abrir na Expedição'");
    expect(rota(roteador)).toBe("/origem");
    const bloqueado = await clicarEVerSeFoiBloqueado(atalho()!);
    expect(bloqueado).toBe(false); // o <Link> não assumiu o clique: quem abre a aba é o navegador
    expect(rota(roteador)).toBe("/origem");
    expect(document.querySelector('[data-testid="ficha-expedicao"]')).toBeNull();
  });

  it("controle: o mesmo <Link> SEM target trocaria a rota (prova que o teste enxerga o defeito antigo)", async () => {
    const { desmontar: d, roteador } = await montarNaRota(() =>
      createElement(Link as any, { ...linkFichaExpedicao("m-1"), "data-testid": "atalho-sem-target" }, "Abrir"));
    desmontar = d;
    await aguardar(() => !!document.querySelector('[data-testid="atalho-sem-target"]'), "link de controle");
    expect(rota(roteador)).toBe("/origem");
    const bloqueado = await clicarEVerSeFoiBloqueado(document.querySelector<HTMLElement>('[data-testid="atalho-sem-target"]')!);
    expect(bloqueado).toBe(true);
    await aguardar(() => rota(roteador) === "/expedicao/cq/m-1", "a rota trocou no controle");
  });

  it("sem permissão da Expedição ou sem modelo conhecido: o aviso aparece, o atalho não", async () => {
    PERFIL.ver = new Set();
    const a1 = await montarNaRota(() => createElement(AvisoExpTrava, { modeloId: "m-1" }));
    await aguardar(() => !!document.querySelector('[data-testid="aviso-exp-trava"]'), "aviso sem permissão");
    expect(atalho()).toBeNull();
    await a1.desmontar();

    PERFIL.ver = new Set(["producao_cq"]);
    const a2 = await montarNaRota(() => createElement(AvisoExpTrava, { modeloId: null }));
    desmontar = a2.desmontar;
    await aguardar(() => !!document.querySelector('[data-testid="aviso-exp-trava"]'), "aviso sem modelo");
    expect(atalho()).toBeNull();
  });
});
