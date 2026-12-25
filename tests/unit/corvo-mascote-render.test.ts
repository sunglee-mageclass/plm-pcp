// @vitest-environment happy-dom
/**
 * corvo T4 — a parte VISUAL do corvo do Sheet: `CorvoSvg`, `CorvoMascote` (botão + contador + balão), `CorvoJanela` ("Posso ajudar?") e
 * `useVooDoCorvo` (abre a seção, rola, anel âmbar). Tudo chega por PROPS (a ligação ao Sheet é a T5), então aqui só se monta o componente
 * com um estado já pronto — nada de banco, nada de Supabase.
 *
 * O que cada bloco guarda:
 *   · mascote — contador/aria-label, balão que some sozinho (e NÃO reinicia o relógio a cada re-render do Sheet), [RF-5] `segurarBalao`,
 *     `role="button"` (não `<button>`: vive dentro de fieldset travado — C-056) e teclado como o botão nativo (Espaço no keyup);
 *   · janela — 2 passos, destinos DADOS (a Fase 2 traz lista por coluna: nada de "todas as colunas"), vazios honestos, e o leitor (somente
 *     leitura) CLICA tudo: o `DialogContent` embrulha o conteúdo num `fieldset disabled={useReadOnly()}`, então a janela se reabilita com
 *     `ReadOnlyScope value={false}`;
 *   · voo — decide por `secao != null` (não por `tipo`), acha o alvo mesmo no rodapé (fora do `scopeRef`), 1 anel por vez, limpa tudo ao sair;
 *   · fonte — nenhuma cor solta (anti-drift), nenhum `<button>` no mascote, janela com `ReadOnlyScope`.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createElement, Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// A janela leva ao "abrir <tela>" por <Link>: sem o roteador montado, o Link vira um <a href>.
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ to, children, ...resto }: any) => createElement("a", { href: String(to), ...resto }, children),
}));

import { CorvoSvg } from "@/components/planejamento/planejamento-detail/corvo/CorvoSvg";
import { BALAO_MS, CorvoMascote } from "@/components/planejamento/planejamento-detail/corvo/CorvoMascote";
import {
  CorvoJanela, TEXTO_AGORA_NAO, TEXTO_FECHAR, TEXTO_MOVER_A_MAO, TEXTO_NOTA_SILENCIADO, TEXTO_SEGUIR_PARA, TEXTO_SEM_DESTINO, TEXTO_SIM, TEXTO_VAZIO,
} from "@/components/planejamento/planejamento-detail/corvo/CorvoJanela";
import {
  ANEL_MS, FOLGA_ANEL_PX, RESPIRO_TOPO_PX, anelSeriaCortado, ehMaisAltoQueORolador, useVooDoCorvo,
} from "@/components/planejamento/planejamento-detail/corvo/useVooDoCorvo";
import * as TextosDaJanela from "@/components/planejamento/planejamento-detail/corvo/CorvoJanela";
import { focarBotaoDoCorvo, focavelDe, focoEstaLivre } from "@/components/planejamento/planejamento-detail/corvo/foco";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { CabecalhoSecao } from "@/components/planejamento/planejamento-detail/CabecalhoSecao";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { PedidoSecaoContext, proximoPedido, usePedidoAbertura, type PedidoSecao } from "@/components/planejamento/planejamento-detail/secoes-abertas";
import {
  TEXTO_CONFERINDO, TEXTO_ESCOLHER, TEXTO_NAO_CONSEGUI_CONFERIR, TEXTO_PERGUNTA, TEXTO_PERGUNTA_SUB, TEXTO_SEM_ACESSO_EXPLOSAO, TEXTO_SILENCIAR,
  TEXTO_TROCAR_DESTINO, TEXTO_VOLTAR_FALAR,
  fraseItem, type BlocoFala, type FalaCorvo, type ItemFala,
} from "@/lib/corvo/fala";
import type { AlvoCorvo } from "@/lib/corvo/alvos";
import type { DestinoCorvo, DestinosCorvo } from "@/lib/corvo/destinos";

const ROOT = path.resolve(__dirname, "../..");
const DIR_CORVO = "src/components/planejamento/planejamento-detail/corvo";
const ler = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const semComentarios = (fonte: string) => fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// ───────────────────────────────────────────── montagem ─────────────────────────────────────────────
let root: Root | null = null;
let el: HTMLElement | null = null;
async function montar(node: ReactNode) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root!.render(node); });
  return { c: el, rerender: async (n: ReactNode) => { await act(async () => { root!.render(n); }); } };
}
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  el?.remove();
  root = null; el = null;
  document.body.textContent = "";
  // ORDEM: primeiro os globais, depois o relógio. O `stubGlobal` guarda como "original" o que havia NA HORA — com o relógio falso ligado, o rAF falso; se o
  // relógio real voltasse antes, o `unstubAllGlobals` reinstalaria esse rAF falso e nenhum teste seguinte com rAF de verdade (foco do voo) andaria.
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const clicar = async (e: Element) => { await act(async () => { (e as HTMLElement).click(); }); };
const doc = () => document.body;
const botao = (texto: string, dentro: ParentNode = document.body) =>
  Array.from(dentro.querySelectorAll<HTMLElement>("button")).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const evTecla = (tipo: "keydown" | "keyup", key: string) => new KeyboardEvent(tipo, { key, bubbles: true, cancelable: true });
const tecla = async (e: Element, tipo: "keydown" | "keyup", key: string) => { await act(async () => { e.dispatchEvent(evTecla(tipo, key)); }); };
const avancar = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

// ───────────────────────────────────────────── fixtures ─────────────────────────────────────────────
const MODELO = "00000000-0000-4000-8000-0000000000a1";
const A_CAMPO: AlvoCorvo = { tipo: "campo", secao: "desenvolvimento", alvo: "data_desenho_tecnico" };
const A_SECAO: AlvoCorvo = { tipo: "secao", secao: "tecidos", alvo: "tecido_planejado" };
const A_OUTRA: AlvoCorvo = { tipo: "outra_tela", tela: "Expedição", rota: (id) => `/expedicao/cq/${id}` };
const A_TEXTO: AlvoCorvo = { tipo: "texto" };

const item = (key: string, o: Partial<ItemFala> = {}): ItemFala => ({
  key, label: `Item ${key}`, alvo: A_CAMPO, situacao: "pode", motivo: null, quemPode: [], ...o,
});
const bloco = (id: BlocoFala["id"], itens: ItemFala[], titulo = `Para ir para "Prova"`, subtitulo = `Pelos requisitos da Config da Loja · ${itens.length} itens`): BlocoFala => ({ id, titulo, subtitulo, itens });
const fala = (o: Partial<FalaCorvo> = {}): FalaCorvo => ({ contador: 0, balao: null, precisaEscolher: false, blocos: [], pronto: null, ...o });
const dest = (key: string, o: Partial<DestinoCorvo> = {}): DestinoCorvo => ({
  key, label: `Coluna ${key}`, faltando: [], acao: "bloquear_faltando", pousa_em: key, estrela: false, obrigFaltando: [], ...o,
});
const destinos = (seguir: DestinoCorvo[], manuais: DestinoCorvo[] = [], atual: string | null = "em_modelagem"): DestinosCorvo => ({ seguir, manuais, atual, obrigNoLimite: [] });

type PropsJanela = Parameters<typeof CorvoJanela>[0];
const propsJanela = (o: Partial<PropsJanela> = {}): PropsJanela => ({
  aberta: true, onFechar: vi.fn(), fala: fala(), destinos: null, destinoEscolhido: null, onEscolherDestino: vi.fn(),
  silenciado: false, onSilenciar: vi.fn(), onIrAte: vi.fn(), modeloId: MODELO, ...o,
});
const janela = (o: Partial<PropsJanela> = {}) => createElement(CorvoJanela, propsJanela(o));
const emPasso2 = async (o: Partial<PropsJanela> = {}) => {
  const p = propsJanela(o);
  const m = await montar(createElement(CorvoJanela, p));
  await clicar(botao(TEXTO_SIM)!);
  return { ...m, p };
};

type PropsMascote = Parameters<typeof CorvoMascote>[0];
const propsMascote = (o: Partial<PropsMascote> = {}): PropsMascote => ({
  contador: 3, balao: null, silenciado: false, lugar: "fora", onAbrir: vi.fn(), onBalaoFechado: vi.fn(), ...o,
});
const mascote = (o: Partial<PropsMascote> = {}) => createElement(CorvoMascote, propsMascote(o));
const botaoCorvo = (c: ParentNode) => c.querySelector<HTMLElement>('[data-testid="corvo-botao"]')!;

// ═════════════════════════════════════════════ CorvoSvg ═════════════════════════════════════════════
describe("CorvoSvg — o corvo A (geométrico) com os tokens do tema", () => {
  it("svg decorativo 120×120, só tokens (corvo, brilho, bico, olho âmbar, brilho do olho) — nenhuma cor solta", async () => {
    const { c } = await montar(createElement(CorvoSvg, { className: "size-13" }));
    const svg = c.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 120 120");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("class")).toContain("size-13");
    const html = svg.outerHTML;
    for (const v of ["var(--corvo)", "var(--corvo-sheen)", "var(--corvo-bico)", "var(--warning)", "var(--card)"]) expect(html).toContain(v);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,6}\b|oklch\(|hsl\(|rgb\(/);
  });

  it("apagado (silenciado) → opacity-60 grayscale; normal → sem as duas", async () => {
    const a = await montar(createElement(CorvoSvg, { apagado: true }));
    expect(a.c.querySelector("svg")!.getAttribute("class")).toMatch(/opacity-60/);
    expect(a.c.querySelector("svg")!.getAttribute("class")).toMatch(/grayscale/);
    await act(async () => root!.unmount()); el!.remove(); root = null;
    const n = await montar(createElement(CorvoSvg, {}));
    expect(n.c.querySelector("svg")!.getAttribute("class") ?? "").not.toMatch(/opacity-60|grayscale/);
  });
});

// ═════════════════════════════════════════════ CorvoMascote ═════════════════════════════════════════════
describe("CorvoMascote — botão, contador e balão", () => {
  it("contador 3 → badge '3' e aria-label 'faltam 3 itens'; 1 → 'falta 1 item'; 0 → sem badge e 'nada falta'", async () => {
    const m = await montar(mascote({ contador: 3 }));
    expect(m.c.querySelector('[data-testid="corvo"]')).not.toBeNull();
    expect(m.c.querySelector('[data-testid="corvo-contador"]')!.textContent).toBe("3");
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: faltam 3 itens");
    await m.rerender(mascote({ contador: 1 }));
    expect(m.c.querySelector('[data-testid="corvo-contador"]')!.textContent).toBe("1");
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: falta 1 item");
    await m.rerender(mascote({ contador: 0 }));
    expect(m.c.querySelector('[data-testid="corvo-contador"]')).toBeNull();
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: nada falta");
  });

  it("[Menor 3] ainda conferindo / não conseguiu conferir: o botão NÃO diz 'nada falta' (nem mostra número); só vendo parte do card diz 'no que consigo conferir'", async () => {
    const m = await montar(mascote({ contador: 0, conferencia: "conferindo" }));
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: conferindo o card");
    expect(m.c.querySelector('[data-testid="corvo-contador"]')).toBeNull();
    await m.rerender(mascote({ contador: 0, conferencia: "falhou" }));
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: não consegui conferir");
    await m.rerender(mascote({ contador: 0, conferencia: "parcial" }));
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: nada falta no que consigo conferir");
    await m.rerender(mascote({ contador: 2, conferencia: "parcial" }));
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: faltam 2 itens"); // com faltas conhecidas o número vale
    await m.rerender(mascote({ contador: 0, conferencia: "ok" }));
    expect(botaoCorvo(m.c).getAttribute("aria-label")).toBe("Corvo: nada falta");
    for (const t of ["Corvo: conferindo o card", "Corvo: não consegui conferir", "Corvo: nada falta no que consigo conferir"]) expect(t).not.toMatch(/—|–|Sheet/);
  });

  it("o badge é âmbar com texto do token de contraste (nada de cor literal) e tabular-nums", async () => {
    const { c } = await montar(mascote({ contador: 12 }));
    const cls = c.querySelector('[data-testid="corvo-contador"]')!.getAttribute("class")!;
    expect(cls).toMatch(/bg-warning/);
    expect(cls).toMatch(/text-warning-foreground/);
    expect(cls).toMatch(/tabular-nums/);
  });

  it("é role=button (não <button>) e abre por clique, Enter (keydown) e Espaço (keydown+keyup) — como o botão nativo", async () => {
    const onAbrir = vi.fn();
    const { c } = await montar(mascote({ onAbrir }));
    const b = botaoCorvo(c);
    expect(b.getAttribute("role")).toBe("button");
    expect(b.tagName).not.toBe("BUTTON");
    expect(b.getAttribute("tabindex")).toBe("0");
    await clicar(b);
    expect(onAbrir).toHaveBeenCalledTimes(1);
    await tecla(b, "keydown", "Enter");
    expect(onAbrir).toHaveBeenCalledTimes(2);
    await tecla(b, "keydown", " ");
    expect(onAbrir).toHaveBeenCalledTimes(2); // o Espaço só ativa ao SOLTAR
    await tecla(b, "keyup", " ");
    expect(onAbrir).toHaveBeenCalledTimes(3);
  });

  it("dentro de <fieldset disabled> (quem só VÊ o card — C-056) o corvo continua clicável; um <button> ao lado fica morto", async () => {
    const onAbrir = vi.fn();
    const { c } = await montar(createElement("fieldset", { disabled: true }, createElement("button", { type: "button", "data-testid": "morto" }, "x"), mascote({ onAbrir })));
    const b = botaoCorvo(c);
    expect(b.closest("fieldset[disabled]")).not.toBeNull();
    // o <button> do mesmo fieldset está morto pela regra do HTML (o happy-dom não calcula `:disabled` por ancestral: mesmo helper de leitura-navegavel.test.ts)
    const morto = c.querySelector('[data-testid="morto"]') as HTMLButtonElement;
    expect(morto.disabled === true || morto.closest("fieldset[disabled]") !== null).toBe(true);
    await clicar(b);
    expect(onAbrir).toHaveBeenCalledTimes(1);
  });

  it("silenciado: o svg fica apagado e o contador continua (D13)", async () => {
    const { c } = await montar(mascote({ silenciado: true, contador: 2 }));
    expect(c.querySelector("svg")!.getAttribute("class")).toMatch(/grayscale/);
    expect(c.querySelector('[data-testid="corvo-contador"]')!.textContent).toBe("2");
  });

  // ── ONDE o corvo fica (pedido do dono: "na área escura, para não poluir a ficha e cobrir dados") ─────────────────────────────────────────────
  // `lugar="fora"` (tela ≥ 640 px, onde o Sheet de 70vw deixa uma área escura à esquerda): FORA da borda esquerda da ficha, ainda DENTRO do DOM do Sheet
  // (o Sheet é modal: um corvo fora dele faria o clique FECHAR a ficha). `lugar="cabecalho"` (< 640 px, a ficha ocupa a tela toda): NO FLUXO do cabeçalho.
  // happy-dom não tem layout: aqui se prova o que o navegador usa para posicionar (as classes); as MEDIDAS reais (getBoundingClientRect) vão no relatório do navegador.
  it('lugar="fora": à ESQUERDA da ficha (right-full + folga), fora da ficha, botão de 64 px; o balão sobe alinhado à DIREITA do corvo e cabe nos 30vw da área escura', async () => {
    const d = await montar(mascote({ balao: "Oi", lugar: "fora" }));
    const raiz = d.c.querySelector('[data-testid="corvo"]')!;
    const cls = raiz.getAttribute("class")!;
    expect(raiz.getAttribute("data-lugar")).toBe("fora");
    for (const c of ["absolute", "right-full", "mr-4", "bottom-3"]) expect(cls, c).toMatch(new RegExp(`(^|\\s)${c}(\\s|$)`));
    expect(cls).not.toMatch(/\bleft-3\b/); // o canto de DENTRO da ficha (cobria dados) não existe mais
    expect(botaoCorvo(d.c).getAttribute("class")).toMatch(/\bsize-16\b/);
    expect(botaoCorvo(d.c).getAttribute("class")).not.toMatch(/\bsize-12\b/);
    const balao = d.c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")!;
    // sobe (bottom-full), alinhado à DIREITA do corvo (right-0 left-auto): ele cresce para a ESQUERDA, para dentro da área escura, nunca para cima da ficha
    for (const c of ["bottom-full", "right-0", "left-auto", "mb-3"]) expect(balao, c).toMatch(new RegExp(`(^|\\s)${c}(\\s|$)`));
    expect(balao).not.toMatch(/\bleft-0\b/);
    // largura: no máximo 236 px E no máximo o que sobra dos 30vw da área escura (a 640 px são 192 px: 30vw − 2rem de margem = 160 px)
    expect(balao).toContain("max-w-[min(236px,calc(30vw_-_2rem))]");
    expect(balao).not.toMatch(/100vw/);
    // a seta acompanha o corvo: no canto DIREITO do balão, apontando para baixo
    const seta = d.c.querySelector('[data-testid="corvo-balao"] > span[aria-hidden="true"]')!.getAttribute("class")!;
    expect(seta).toMatch(/\bright-6\b/);
    expect(seta).toMatch(/-bottom-1\.5/);
    expect(seta).not.toMatch(/\bleft-6\b/);
    expect(seta).toMatch(/border-r/);
    expect(seta).toMatch(/border-b/);
  });

  it('lugar="cabecalho": NO FLUXO (sem absolute, sem right-full/left-3/bottom-3), botão de 48 px; o balão abre para BAIXO, alinhado à esquerda, na largura da tela menos as margens, com a seta para cima', async () => {
    const d = await montar(mascote({ balao: "Oi", lugar: "cabecalho" }));
    const raiz = d.c.querySelector('[data-testid="corvo"]')!;
    const cls = raiz.getAttribute("class")!;
    expect(raiz.getAttribute("data-lugar")).toBe("cabecalho");
    expect(cls).not.toMatch(/\babsolute\b/); // ocupa o seu lugar no cabeçalho: não cobre dado nenhum
    expect(cls).toMatch(/\brelative\b/); // só serve de âncora do balão
    for (const c of ["right-full", "left-3", "bottom-3", "mr-4"]) expect(cls, c).not.toMatch(new RegExp(`(^|\\s)${c}(\\s|$)`));
    expect(botaoCorvo(d.c).getAttribute("class")).toMatch(/\bsize-12\b/);
    expect(botaoCorvo(d.c).getAttribute("class")).not.toMatch(/\bsize-16\b/);
    const balao = d.c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")!;
    for (const c of ["top-full", "left-0", "mt-3"]) expect(balao, c).toMatch(new RegExp(`(^|\\s)${c}(\\s|$)`));
    expect(balao).not.toMatch(/\bbottom-full\b/);
    expect(balao).not.toMatch(/\bright-0\b/);
    expect(balao).toContain("max-w-[calc(100vw-3rem)]"); // 24 px de cada lado (o px-6 do cabeçalho)
    const seta = d.c.querySelector('[data-testid="corvo-balao"] > span[aria-hidden="true"]')!.getAttribute("class")!;
    expect(seta).toMatch(/\bleft-6\b/);
    expect(seta).toMatch(/-top-1\.5/);
    expect(seta).not.toMatch(/-bottom-1\.5/);
    expect(seta).toMatch(/border-l/);
    expect(seta).toMatch(/border-t/);
  });

  it("é UM mascote só, que muda de lugar pela prop (nada de dois elementos: o `foco.ts` acha o botão por `querySelector` e conta com 1); o balão e o contador acompanham", async () => {
    const d = await montar(mascote({ balao: "Oi", lugar: "fora", contador: 4 }));
    for (const lugar of ["cabecalho", "fora", "cabecalho"] as const) {
      await d.rerender(mascote({ balao: "Oi", lugar, contador: 4 }));
      expect(d.c.querySelectorAll('[data-testid="corvo"]')).toHaveLength(1);
      expect(d.c.querySelectorAll("[data-corvo-botao]")).toHaveLength(1);
      expect(d.c.querySelectorAll('[data-testid="corvo-balao"]')).toHaveLength(1);
      expect(d.c.querySelector('[data-testid="corvo-contador"]')!.textContent).toBe("4");
    }
  });

  it("fica visível sobre o fundo escuro nos dois temas: o botão e o balão só usam tokens (nenhuma cor solta) e, no lugar 'fora', ganham contorno CLARO (sidebar-foreground) e foco claro", async () => {
    const d = await montar(mascote({ balao: "Oi", lugar: "fora" }));
    const botao = botaoCorvo(d.c).getAttribute("class")!;
    const balao = d.c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")!;
    expect(botao).toMatch(/\bborder-sidebar-foreground\b/);
    expect(botao).toMatch(/focus-visible:outline-sidebar-foreground/);
    expect(balao).toMatch(/\bborder-sidebar-foreground\b/);
    expect(d.c.querySelector('[data-testid="corvo-balao"] > span[aria-hidden="true"]')!.getAttribute("class")).toMatch(/\bborder-sidebar-foreground\b/);
    // no cabeçalho (sobre a própria ficha, que já contrasta) o contorno é o de sempre e o foco é o padrão do sistema (--ring)
    await d.rerender(mascote({ balao: "Oi", lugar: "cabecalho" }));
    expect(botaoCorvo(d.c).getAttribute("class")).not.toMatch(/sidebar-foreground/);
    expect(d.c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")).not.toMatch(/sidebar-foreground/);
  });

  it("não cobre a barra de ações nem o que está embaixo: invólucro sempre pointer-events-none e z-10; balão é pointer-events-none no cabeçalho (celular) e pointer-events-auto no lugar 'fora' (computador, para o clique não fechar o Sheet)", async () => {
    for (const lugar of ["fora", "cabecalho"] as const) {
      const { c } = await montar(mascote({ balao: "Oi", lugar }));
      const raiz = c.querySelector('[data-testid="corvo"]')!.getAttribute("class")!;
      expect(raiz, lugar).toMatch(/pointer-events-none/);
      expect(raiz, lugar).toMatch(/\bz-10\b/);
      expect(botaoCorvo(c).getAttribute("class"), lugar).toMatch(/pointer-events-auto/);
      const balao = c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")!;
      if (lugar === "fora") {
        expect(balao, lugar).toMatch(/\bpointer-events-auto\b/);
        expect(balao, lugar).toMatch(/\bcursor-default\b/);
        expect(balao, lugar).not.toMatch(/\bpointer-events-none\b/);
      } else {
        // celular: o balão cobre campos e cabeçalhos por 6 s — não pode engolir o toque no que está embaixo
        expect(balao, lugar).toMatch(/\bpointer-events-none\b/);
        expect(balao, lugar).not.toMatch(/pointer-events-auto/);
      }
      // sem botão, link ou campo dentro do balão
      expect(c.querySelector('[data-testid="corvo-balao"]')!.querySelector("button, a, input, select, textarea, [role=button], [tabindex]"), lugar).toBeNull();
      await act(async () => root!.unmount()); el!.remove(); root = null;
    }
  });

  it("className de fora é mesclado depois dos padrões (a T5 pode ajustar a posição)", async () => {
    const { c } = await montar(mascote({ className: "bottom-20" }));
    const raiz = c.querySelector('[data-testid="corvo"]')!.getAttribute("class")!;
    expect(raiz).toMatch(/\bbottom-20\b/);
    expect(raiz).not.toMatch(/\bbottom-3\b/);
  });
});

describe("CorvoMascote — o balão (D3: aparece, fala, some sozinho)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("aparece com o texto (role=status) e some após BALAO_MS chamando onBalaoFechado UMA vez", async () => {
    const onBalaoFechado = vi.fn();
    const { c } = await montar(mascote({ balao: "Faltam 3 para ir para Prova.", onBalaoFechado }));
    const b = c.querySelector('[data-testid="corvo-balao"]')!;
    expect(b.getAttribute("role")).toBe("status");
    expect(b.textContent).toContain("Faltam 3 para ir para Prova.");
    await avancar(BALAO_MS - 1);
    expect(c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
    expect(onBalaoFechado).not.toHaveBeenCalled();
    await avancar(1);
    expect(c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);
    await avancar(BALAO_MS * 3);
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);
  });

  it("BALAO_MS é 6000 (≈ 6 s, desenho §5.3)", () => { expect(BALAO_MS).toBe(6000); });

  it("[RF-5] segurarBalao (foco num campo): o balão NÃO aparece e o relógio só começa ao liberar", async () => {
    const onBalaoFechado = vi.fn();
    const m = await montar(mascote({ balao: "Oi", segurarBalao: true, onBalaoFechado }));
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    await avancar(BALAO_MS * 2); // o tempo passa e nada acontece: o balão esperou a pessoa parar de digitar
    expect(onBalaoFechado).not.toHaveBeenCalled();
    await m.rerender(mascote({ balao: "Oi", segurarBalao: false, onBalaoFechado }));
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
    await avancar(BALAO_MS - 1);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
    await avancar(1);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);
  });

  it("segurar no meio do balão: ele some e volta com o relógio ZERADO ao liberar", async () => {
    const m = await montar(mascote({ balao: "Oi" }));
    await avancar(4000);
    await m.rerender(mascote({ balao: "Oi", segurarBalao: true }));
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    await m.rerender(mascote({ balao: "Oi", segurarBalao: false }));
    await avancar(BALAO_MS - 1);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
  });

  it("o Sheet re-renderiza a cada tecla: um onBalaoFechado NOVO no meio do relógio NÃO o reinicia (e o último callback é o que roda)", async () => {
    const velho = vi.fn();
    const novo = vi.fn();
    const m = await montar(mascote({ balao: "Oi", onBalaoFechado: velho }));
    await avancar(4000);
    await m.rerender(mascote({ balao: "Oi", onBalaoFechado: novo }));
    await avancar(1999);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
    await avancar(1);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    expect(novo).toHaveBeenCalledTimes(1);
    expect(velho).not.toHaveBeenCalled();
  });

  it("fala NOVA (texto diferente) volta a aparecer e reinicia o relógio; o contador não mexe no balão", async () => {
    const onBalaoFechado = vi.fn();
    const m = await montar(mascote({ balao: "Primeira", onBalaoFechado }));
    await avancar(BALAO_MS);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    await m.rerender(mascote({ balao: "Segunda", onBalaoFechado }));
    expect(m.c.querySelector('[data-testid="corvo-balao"]')!.textContent).toContain("Segunda");
    await avancar(BALAO_MS - 1);
    expect(m.c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
    await avancar(1);
    expect(onBalaoFechado).toHaveBeenCalledTimes(2);
  });

  it("clicar no corvo com o balão aberto fecha o balão (a janela vai falar) e abre a janela", async () => {
    const onAbrir = vi.fn();
    const onBalaoFechado = vi.fn();
    const { c } = await montar(mascote({ balao: "Oi", onAbrir, onBalaoFechado }));
    await clicar(botaoCorvo(c));
    expect(c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);
    expect(onAbrir).toHaveBeenCalledTimes(1);
    await avancar(BALAO_MS * 2);
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);
  });

  it("clicar no balão no lugar 'fora' apenas dispensa o balão (chama onBalaoFechado 1 vez e NÃO chama onAbrir); no 'cabecalho' não dispensa por clique", async () => {
    const onAbrir = vi.fn();
    const onBalaoFechado = vi.fn();
    const { c } = await montar(mascote({ balao: "Oi", lugar: "fora", onAbrir, onBalaoFechado }));
    await clicar(c.querySelector('[data-testid="corvo-balao"]')!);
    expect(c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);
    expect(onAbrir).not.toHaveBeenCalled();
    await avancar(BALAO_MS * 2);
    expect(onBalaoFechado).toHaveBeenCalledTimes(1);

    await act(async () => root!.unmount()); el!.remove(); root = null;
    const onAbrirCab = vi.fn();
    const onFechadoCab = vi.fn();
    const m2 = await montar(mascote({ balao: "Oi", lugar: "cabecalho", onAbrir: onAbrirCab, onBalaoFechado: onFechadoCab }));
    await clicar(m2.c.querySelector('[data-testid="corvo-balao"]')!);
    expect(m2.c.querySelector('[data-testid="corvo-balao"]')).not.toBeNull();
    expect(onFechadoCab).not.toHaveBeenCalled();
    expect(onAbrirCab).not.toHaveBeenCalled();
  });

  it("sem balão (null): nada renderizado e nenhum relógio", async () => {
    const onBalaoFechado = vi.fn();
    const { c } = await montar(mascote({ balao: null, onBalaoFechado }));
    expect(c.querySelector('[data-testid="corvo-balao"]')).toBeNull();
    await avancar(BALAO_MS * 2);
    expect(onBalaoFechado).not.toHaveBeenCalled();
  });
});

// ═════════════════════════════════════════════ CorvoJanela ═════════════════════════════════════════════
describe("CorvoJanela — passo 1 (D4: 'Precisa de ajuda?')", () => {
  it("fechada não renderiza nada; aberta mostra a pergunta, o apoio e 'Agora não' / 'Sim' — e NUNCA abre sozinha", async () => {
    const m = await montar(janela({ aberta: false }));
    expect(doc().querySelector('[data-testid="corvo-janela"]')).toBeNull();
    await m.rerender(janela({ aberta: true }));
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.getAttribute("data-passo")).toBe("1");
    expect(j.textContent).toContain(TEXTO_PERGUNTA);
    expect(j.textContent).toContain(TEXTO_PERGUNTA_SUB);
    expect(botao(TEXTO_AGORA_NAO)).not.toBeNull();
    expect(botao(TEXTO_SIM)).not.toBeNull();
  });

  it("[T5/N2+N3] o `[role=dialog]` da janela carrega `data-corvo-janela` (o X do diálogo mora nele, fora do `div.contents`) e o botão do corvo, `data-corvo-botao`", async () => {
    const m = await montar(createElement("div", null, janela({ aberta: true }), mascote()));
    const dialogo = doc().querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialogo.hasAttribute("data-corvo-janela")).toBe(true);
    expect(doc().querySelectorAll("[data-corvo-janela]")).toHaveLength(1);
    // o `div.contents` do conteúdo (que tem o testid e o passo) continua dentro dele
    expect(dialogo.querySelector('[data-testid="corvo-janela"]')).not.toBeNull();
    const x = Array.from(dialogo.querySelectorAll("button")).find((b) => b.textContent === "Close")!;
    expect(x.closest('[data-testid="corvo-janela"]')).toBeNull(); // o X é irmão do conteúdo: só `[data-corvo-janela]` o cobre
    expect(x.closest("[data-corvo-janela]")).toBe(dialogo);
    expect(botaoCorvo(m.c).hasAttribute("data-corvo-botao")).toBe(true);
  });

  it("os textos do dono são literais", () => {
    expect(TEXTO_PERGUNTA).toBe("Precisa de ajuda?");
    expect(TEXTO_AGORA_NAO).toBe("Agora não");
    expect(TEXTO_SIM).toBe("Sim");
    expect(TEXTO_SILENCIAR).toBe("Silenciar");
    expect(TEXTO_VOLTAR_FALAR).toBe("Voltar a falar");
    expect(TEXTO_MOVER_A_MAO).toBe("Mover à mão");
  });

  it("'Agora não' fecha; 'Sim' vai ao passo 2 sem fechar", async () => {
    const p = propsJanela({ fala: fala({ blocos: [bloco("destino", [item("a")])], contador: 1 }) });
    await montar(createElement(CorvoJanela, p));
    await clicar(botao(TEXTO_AGORA_NAO)!);
    expect(p.onFechar).toHaveBeenCalledTimes(1);
    await clicar(botao(TEXTO_SIM)!);
    expect(p.onFechar).toHaveBeenCalledTimes(1);
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("2");
  });

  it("a opção Silenciar (D13) já está no passo 1; silenciado mostra 'Voltar a falar' e a nota", async () => {
    const p = propsJanela();
    const m = await montar(createElement(CorvoJanela, p));
    await clicar(botao(TEXTO_SILENCIAR)!);
    expect(p.onSilenciar).toHaveBeenCalledWith(true);
    expect(doc().textContent).not.toContain(TEXTO_NOTA_SILENCIADO);
    const p2 = { ...p, silenciado: true };
    await m.rerender(createElement(CorvoJanela, p2));
    expect(botao(TEXTO_SILENCIAR)).toBeNull();
    expect(doc().textContent).toContain(TEXTO_NOTA_SILENCIADO);
    await clicar(botao(TEXTO_VOLTAR_FALAR)!);
    expect(p.onSilenciar).toHaveBeenLastCalledWith(false);
  });
});

describe("CorvoJanela — passo 2: a lista do que falta", () => {
  const itens = [
    item("data_desenho_tecnico", { label: "Data Desenho Técnico" }),
    item("modelista_definido", { label: "Modelista", alvo: A_SECAO, situacao: "travado", motivo: "travado porque já foi enviado à Explosão" }),
    item("servico_aprovado", { label: "Aprovação de custo", situacao: "sem_permissao", quemPode: ["Gleice"] }),
  ];

  it("um bloco: título e subtítulo vêm do bloco e cada item mostra a frase certa (pode / travado / nome de quem pode)", async () => {
    await emPasso2({ fala: fala({ contador: 3, blocos: [bloco("destino", itens, 'Para ir para "Prova de Roupa I"', "Pelos requisitos da Config da Loja · 3 itens")] }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.textContent).toContain('Para ir para "Prova de Roupa I"');
    expect(j.textContent).toContain("Pelos requisitos da Config da Loja · 3 itens");
    const linhas = Array.from(j.querySelectorAll('[data-testid="corvo-item"]'));
    expect(linhas).toHaveLength(3);
    expect(linhas[0].textContent).toContain("Data Desenho Técnico");
    expect(linhas[0].textContent).toContain(fraseItem(itens[0]));
    expect(linhas[1].textContent).toContain("travado porque já foi enviado à Explosão");
    expect(linhas[2].textContent).toContain("Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!");
    expect(linhas.map((l) => l.getAttribute("data-situacao"))).toEqual(["pode", "travado", "sem_permissao"]);
  });

  it("vários blocos (Explosão + destino): cada um com o seu título, todos na ordem recebida", async () => {
    await emPasso2({ fala: fala({ contador: 1, blocos: [bloco("explosao", [item("a")], "Para enviar à Explosão", "1 item"), bloco("destino", [item("b")], 'Para ir para "X"', "1 item")] }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    const titulos = Array.from(j.querySelectorAll("h3")).map((h) => h.textContent);
    expect(titulos).toEqual(["Para enviar à Explosão", 'Para ir para "X"']);
    expect(j.querySelectorAll('[data-testid="corvo-item"]')).toHaveLength(2);
  });

  it("clicar no item FECHA a janela e então manda voar (D5): onFechar antes de onIrAte, com o item", async () => {
    const ordem: string[] = [];
    const p = propsJanela({ fala: fala({ blocos: [bloco("destino", [itens[0]])] }), onFechar: vi.fn(() => ordem.push("fechar")), onIrAte: vi.fn(() => ordem.push("ir")) });
    await montar(createElement(CorvoJanela, p));
    await clicar(botao(TEXTO_SIM)!);
    await clicar(botao("Data Desenho Técnico")!);
    expect(ordem).toEqual(["fechar", "ir"]);
    expect(p.onIrAte).toHaveBeenCalledWith(itens[0]);
  });

  it("item de OUTRA tela: o nome é texto e o link 'abrir <tela>' leva à rota do modelo (e fecha a janela); alvo 'texto' é texto puro", async () => {
    const outra = item("cq_liberado", { label: "CQ liberado", alvo: A_OUTRA });
    const txt = item("desconhecida", { label: "Coisa sem lugar", alvo: A_TEXTO });
    const p = propsJanela({ fala: fala({ blocos: [bloco("destino", [outra, txt])] }) });
    await montar(createElement(CorvoJanela, p));
    await clicar(botao(TEXTO_SIM)!);
    expect(botao("CQ liberado")).toBeNull();
    expect(botao("Coisa sem lugar")).toBeNull();
    const a = doc().querySelector<HTMLAnchorElement>('[data-testid="corvo-janela"] a')!;
    expect(a.textContent).toBe("abrir Expedição");
    expect(a.getAttribute("href")).toBe(`/expedicao/cq/${MODELO}`);
    expect(doc().querySelectorAll('[data-testid="corvo-janela"] a')).toHaveLength(1);
    await clicar(a);
    expect(p.onFechar).toHaveBeenCalledTimes(1);
    expect(p.onIrAte).not.toHaveBeenCalled();
  });

  it("'pronto' (nada falta) aparece como aviso de sucesso com a frase da fala; sem blocos e sem destinos a janela não fica vazia", async () => {
    await emPasso2({ fala: fala({ pronto: "Pronto! Pode arrastar o card para Prova de Roupa I." }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.querySelector('[data-testid="corvo-pronto"]')!.textContent).toContain("Pronto! Pode arrastar o card para Prova de Roupa I.");
    expect(j.querySelector('[data-testid="corvo-vazio"]')).toBeNull();
  });

  it("[Fase 2] nada a mostrar (sem blocos, sem pronto, sem destino algum): estado vazio honesto, sem 'faltam 0' e sem prometer coluna", async () => {
    for (const d of [null, destinos([], [])]) {
      await emPasso2({ destinos: d });
      const j = doc().querySelector('[data-testid="corvo-janela"]')!;
      expect(j.querySelector('[data-testid="corvo-vazio"]')!.textContent).toBe(TEXTO_VAZIO);
      expect(j.textContent).not.toMatch(/falta 0|faltam 0/);
      expect(j.querySelector('[data-testid="corvo-destino"]')).toBeNull();
      // a lista que a loja liberou veio VAZIA (≠ "fora do quadro"): diz isso, sem prometer coluna
      if (d === null) expect(j.querySelector('[data-testid="corvo-sem-destino"]')).toBeNull();
      else expect(j.querySelector('[data-testid="corvo-sem-destino"]')!.textContent).toBe(TEXTO_SEM_DESTINO);
      await act(async () => root!.unmount()); el!.remove(); root = null; document.body.textContent = "";
    }
    expect(`${TEXTO_VAZIO} ${TEXTO_SEM_DESTINO}`).not.toMatch(/todas|qualquer/i);
  });

  it("[Menor 3] conferindo: a janela diz que está conferindo — NUNCA 'Não há nada pendente'", async () => {
    await emPasso2({ fala: fala({ conferencia: "conferindo" }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.querySelector('[data-testid="corvo-conferencia"]')!.textContent).toBe(TEXTO_CONFERINDO);
    expect(j.querySelector('[data-testid="corvo-vazio"]')).toBeNull();
    expect(j.textContent).not.toContain(TEXTO_VAZIO);
  });

  it("[Menor 3] deu erro: a janela diz que não conseguiu conferir agora, e mantém o que já se sabe", async () => {
    await emPasso2({ fala: fala({ conferencia: "falhou", blocos: [bloco("lancar", [item("a")], "Para lançar", "1 item")] }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.querySelector('[data-testid="corvo-conferencia"]')!.textContent).toBe(TEXTO_NAO_CONSEGUI_CONFERIR);
    expect(j.querySelector('[data-testid="corvo-vazio"]')).toBeNull();
    expect(j.querySelectorAll('[data-testid="corvo-item"]').length).toBeGreaterThan(0);
  });

  it("[I-3] sem ver o Desenvolvimento: avisa que a Explosão não pôde ser conferida, em vez de 'nada pendente'", async () => {
    await emPasso2({ fala: fala({ conferencia: "parcial" }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.querySelector('[data-testid="corvo-conferencia"]')!.textContent).toBe(TEXTO_SEM_ACESSO_EXPLOSAO);
    expect(j.querySelector('[data-testid="corvo-vazio"]')).toBeNull();
  });

  it("[Menor 3] conferência 'ok' (ou sem a chave): nada do aviso e o vazio honesto de sempre", async () => {
    await emPasso2({ fala: fala({ conferencia: "ok" }) });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.querySelector('[data-testid="corvo-conferencia"]')).toBeNull();
    expect(j.querySelector('[data-testid="corvo-vazio"]')!.textContent).toBe(TEXTO_VAZIO);
  });

  it("Silenciar também no passo 2 (rodapé com 'Fechar'); 'Fechar' fecha", async () => {
    const { p } = await emPasso2({ fala: fala({ blocos: [bloco("destino", [item("a")])] }) });
    await clicar(botao(TEXTO_SILENCIAR)!);
    expect(p.onSilenciar).toHaveBeenCalledWith(true);
    await clicar(botao(TEXTO_FECHAR)!);
    expect(p.onFechar).toHaveBeenCalledTimes(1);
  });

  it("volta ao passo 1 toda vez que a janela reabre (false → true)", async () => {
    const m = await montar(janela({ fala: fala({ blocos: [bloco("destino", [item("a")])] }) }));
    await clicar(botao(TEXTO_SIM)!);
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("2");
    await m.rerender(janela({ aberta: false }));
    expect(doc().querySelector('[data-testid="corvo-janela"]')).toBeNull();
    await m.rerender(janela({ aberta: true, fala: fala({ blocos: [bloco("destino", [item("a")])] }) }));
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("1");
  });
});

describe("CorvoJanela — escolher o destino (D9) quando a lista é DADA (Fase 2: nada de 'todas as colunas')", () => {
  const trio = destinos(
    [dest("prova", { label: "Prova de Roupa I", faltando: ["a", "b", "c"], estrela: false }), dest("aprovado", { label: "Aprovado", faltando: ["a"], estrela: true })],
    [dest("stand_by", { label: "Stand by", acao: "fixar" })],
  );

  it("precisaEscolher: mostra a pergunta e os destinos EXATAMENTE como vieram — ★ só em quem tem `estrela` (não no 1º da lista), 'falta 1' / 'faltam 3', manuais sob 'Mover à mão'", async () => {
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: trio });
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.getAttribute("data-passo")).toBe("escolher");
    expect(j.textContent).toContain(TEXTO_ESCOLHER);
    const linhas = Array.from(j.querySelectorAll('[data-testid="corvo-destino"]'));
    expect(linhas.map((l) => l.getAttribute("data-key"))).toEqual(["prova", "aprovado", "stand_by"]);
    expect(linhas[0].querySelector('[data-testid="corvo-estrela"]')).toBeNull();
    expect(linhas[1].querySelector('[data-testid="corvo-estrela"]')).not.toBeNull();
    expect(j.querySelectorAll('[data-testid="corvo-estrela"]')).toHaveLength(1);
    expect(linhas[0].textContent).toContain("faltam 3");
    expect(linhas[1].textContent).toContain("falta 1");
    expect(linhas[2].textContent).not.toMatch(/falt/);
    expect(j.textContent).toContain(TEXTO_SEGUIR_PARA);
    expect(j.textContent).toContain(TEXTO_MOVER_A_MAO);
  });

  it("destino que o quadro já aceita (`faltando: []`) nunca vira 'falta 0': mostra 'pronto'", async () => {
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: destinos([dest("a", { acao: "soltar" }), dest("b", { faltando: ["x"] })]) });
    const [a] = Array.from(doc().querySelectorAll('[data-testid="corvo-destino"]'));
    expect(a.textContent).toContain("pronto");
    expect(doc().textContent).not.toMatch(/falta 0|faltam 0/);
  });

  it("Task 10C: destino além do teto (só `obrigFaltando`, `faltando: []`) mostra 'falta 1', nunca 'pronto'; o total conta a chave repetida uma vez", async () => {
    await emPasso2({
      fala: fala({ precisaEscolher: true }),
      destinos: destinos([
        dest("d", { acao: "bloquear_obrigatorio", obrigFaltando: ["ncm_preenchido"] }),
        dest("e", { acao: "bloquear_obrigatorio", obrigFaltando: ["ncm_preenchido"], faltando: ["ncm_preenchido", "x"] }),
        dest("f", { acao: "soltar" }),
      ]),
    });
    const [d, e, f] = Array.from(doc().querySelectorAll('[data-testid="corvo-destino"]'));
    expect(d.textContent).toContain("falta 1");
    expect(d.textContent).not.toContain("pronto");
    expect(e.textContent).toContain("faltam 2"); // o campo + o requisito `x`; a chave que é as duas coisas conta UMA vez
    expect(f.textContent).toContain("pronto");
    expect(doc().textContent).not.toMatch(/falta 0|faltam 0/);
  });

  it("Task 10C (revisão, menor 1): conferindo ou com erro, a escolha de coluna NÃO diz 'pronto' em linha nenhuma e mostra o mesmo aviso da lista; o 'falta N' do que já se sabe segue", async () => {
    // o desenho da prova: d e e são manuais (total 0 com a config vazia) e c ainda mostra o que se sabe
    const lista = () => destinos([dest("c", { faltando: ["x"] })], [dest("d", { acao: "fixar" }), dest("e", { acao: "fixar" })]);
    for (const [conferencia, texto] of [["conferindo", TEXTO_CONFERINDO], ["falhou", TEXTO_NAO_CONSEGUI_CONFERIR]] as const) {
      await emPasso2({ fala: fala({ precisaEscolher: true, conferencia }), destinos: lista() });
      const j = doc().querySelector('[data-testid="corvo-janela"]')!;
      expect(j.getAttribute("data-passo"), conferencia).toBe("escolher");
      const linhas = Array.from(j.querySelectorAll('[data-testid="corvo-destino"]'));
      expect(linhas.map((l) => l.getAttribute("data-key")), conferencia).toEqual(["c", "d", "e"]);
      expect(j.textContent, conferencia).not.toContain("pronto");
      expect(linhas[0].textContent, conferencia).toContain("falta 1");
      expect(j.querySelector('[data-testid="corvo-conferencia"]')!.textContent, conferencia).toBe(texto);
      expect(j.textContent, conferencia).not.toMatch(/falta 0|faltam 0/);
      // escolher continua possível (a janela só deixa de afirmar o que não sabe)
      expect(linhas).toHaveLength(3);
      await act(async () => root!.unmount()); el!.remove(); root = null; document.body.textContent = "";
    }
    // conferência completa (ok, ausente ou "parcial": só a Explosão sem acesso): o "pronto" volta e a escolha não ganha aviso
    for (const conferencia of ["ok", undefined] as const) {
      await emPasso2({ fala: fala({ precisaEscolher: true, conferencia }), destinos: lista() });
      const j = doc().querySelector('[data-testid="corvo-janela"]')!;
      expect(j.querySelectorAll('[data-testid="corvo-destino"]')[1].textContent, String(conferencia)).toContain("pronto");
      expect(j.querySelector('[data-testid="corvo-conferencia"]'), String(conferencia)).toBeNull();
      await act(async () => root!.unmount()); el!.remove(); root = null; document.body.textContent = "";
    }
  });

  it("Task 10C (revisão, menor 1): 'trocar destino' (a escolha aberta a partir da lista) também fica sem 'pronto' enquanto o corvo está conferindo", async () => {
    const f = fala({ contador: 1, blocos: [bloco("destino", [item("a")])], conferencia: "conferindo" });
    await emPasso2({ fala: f, destinos: destinos([dest("a", { estrela: true, acao: "soltar" }), dest("b", { acao: "soltar" })]), destinoEscolhido: "a" });
    await clicar(botao(TEXTO_TROCAR_DESTINO)!);
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.getAttribute("data-passo")).toBe("escolher");
    expect(j.textContent).not.toContain("pronto");
    expect(j.querySelector('[data-testid="corvo-conferencia"]')!.textContent).toBe(TEXTO_CONFERINDO);
  });

  it("sem 'Mover à mão' quando `manuais` está vazio e sem 'Seguir para' quando `seguir` está vazio (lista dada, não suposta)", async () => {
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: destinos([dest("a"), dest("b")], []) });
    expect(doc().textContent).toContain(TEXTO_SEGUIR_PARA);
    expect(doc().textContent).not.toContain(TEXTO_MOVER_A_MAO);
    await act(async () => root!.unmount()); el!.remove(); root = null; document.body.textContent = "";
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: destinos([], [dest("m1"), dest("m2")]) });
    expect(doc().textContent).not.toContain(TEXTO_SEGUIR_PARA);
    expect(doc().textContent).toContain(TEXTO_MOVER_A_MAO);
    expect(doc().querySelectorAll('[data-testid="corvo-destino"]')).toHaveLength(2);
  });

  it("escolher um destino chama onEscolherDestino(key) e a janela não fecha", async () => {
    const { p } = await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: trio });
    await clicar(doc().querySelector<HTMLElement>('[data-testid="corvo-destino"][data-key="aprovado"]')!);
    expect(p.onEscolherDestino).toHaveBeenCalledWith("aprovado");
    expect(p.onFechar).not.toHaveBeenCalled();
  });

  it("'trocar destino' só aparece com destino escolhido E 2+ possíveis (seguir + manuais, o que foi passado); abre a lista e a escolha volta para os blocos", async () => {
    const f = fala({ contador: 1, blocos: [bloco("destino", [item("a")])] });
    // 1 possível só → sem botão
    await emPasso2({ fala: f, destinos: destinos([dest("a", { estrela: true })]), destinoEscolhido: "a" });
    expect(botao(TEXTO_TROCAR_DESTINO)).toBeNull();
    await act(async () => root!.unmount()); el!.remove(); root = null; document.body.textContent = "";
    // 2+ possíveis mas sem escolha (nem 1 só): sem botão (a pergunta é outra)
    await emPasso2({ fala: f, destinos: trio, destinoEscolhido: null });
    expect(botao(TEXTO_TROCAR_DESTINO)).toBeNull();
    await act(async () => root!.unmount()); el!.remove(); root = null; document.body.textContent = "";
    // 2+ e escolhido → botão
    const { p } = await emPasso2({ fala: f, destinos: trio, destinoEscolhido: "aprovado" });
    await clicar(botao(TEXTO_TROCAR_DESTINO)!);
    const j = doc().querySelector('[data-testid="corvo-janela"]')!;
    expect(j.getAttribute("data-passo")).toBe("escolher");
    expect(j.textContent).toContain(TEXTO_ESCOLHER);
    expect(j.querySelector('[data-testid="corvo-destino"][data-key="aprovado"]')!.getAttribute("aria-current")).toBe("true");
    await clicar(j.querySelector<HTMLElement>('[data-testid="corvo-destino"][data-key="prova"]')!);
    expect(p.onEscolherDestino).toHaveBeenCalledWith("prova");
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("2");
  });

  it("destino escolhido que NÃO está na lista (a config da loja mudou, o card andou): não quebra, ninguém fica marcado como atual", async () => {
    await emPasso2({ fala: fala({ blocos: [bloco("destino", [item("a")])] }), destinos: trio, destinoEscolhido: "sumiu" });
    await clicar(botao(TEXTO_TROCAR_DESTINO)!);
    expect(doc().querySelector('[aria-current="true"]')).toBeNull();
    expect(doc().querySelectorAll('[data-testid="corvo-destino"]')).toHaveLength(3);
  });
});

describe("CorvoJanela — quem só VÊ o card (C-056) clica tudo", () => {
  it("dentro de ReadOnlyScope value=true os botões da janela ficam HABILITADOS (o DialogContent trava com fieldset disabled; a janela se reabilita) — Sim, Agora não, Silenciar, itens e destinos", async () => {
    const p = propsJanela({ fala: fala({ precisaEscolher: false, blocos: [bloco("destino", [item("a", { label: "Item A" })])] }), destinos: destinos([dest("x"), dest("y")]), destinoEscolhido: "x" });
    await montar(createElement(ReadOnlyScope, { value: true }, createElement(CorvoJanela, p)));
    const habilitado = (b: HTMLElement) => !(b as HTMLButtonElement).disabled && b.closest("fieldset[disabled]") === null;
    expect(habilitado(botao(TEXTO_SIM)!)).toBe(true);
    expect(habilitado(botao(TEXTO_AGORA_NAO)!)).toBe(true);
    expect(habilitado(botao(TEXTO_SILENCIAR)!)).toBe(true);
    await clicar(botao(TEXTO_SIM)!);
    expect(habilitado(botao("Item A")!)).toBe(true);
    expect(habilitado(botao(TEXTO_TROCAR_DESTINO)!)).toBe(true);
    await clicar(botao(TEXTO_TROCAR_DESTINO)!);
    for (const b of Array.from(doc().querySelectorAll<HTMLElement>('[data-testid="corvo-janela"] button'))) expect(habilitado(b), b.textContent ?? "").toBe(true);
    await clicar(doc().querySelector<HTMLElement>('[data-testid="corvo-destino"][data-key="y"]')!);
    expect(p.onEscolherDestino).toHaveBeenCalledWith("y");
  });
});

// ═════════════════════════════════════════════ useVooDoCorvo ═════════════════════════════════════════════
describe("useVooDoCorvo — abre a seção, rola e circula (D5)", () => {
  let scrollIntoView: ReturnType<typeof vi.fn>;
  let reduzido = false;
  beforeEach(() => {
    vi.useFakeTimers();
    reduzido = false;
    scrollIntoView = vi.fn();
    (Element.prototype as any).scrollIntoView = scrollIntoView;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduzido && q.includes("prefers-reduced-motion"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });

  type Api = ReturnType<typeof useVooDoCorvo>;
  /** Sheet de mentira: o `scopeRef` é o container rolável; o rodapé é IRMÃO dele (fora do scopeRef), os dois dentro de um role=dialog — como o Sheet de verdade. */
  function Palco({ abrirSecao, api, comRodape = true, comSecao = true, comCampo = true }: { abrirSecao: (s: string) => void; api: { atual: Api | null }; comRodape?: boolean; comSecao?: boolean; comCampo?: boolean }) {
    const scopeRef = useRef<HTMLDivElement>(null);
    const v = useVooDoCorvo({ scopeRef: scopeRef as RefObject<HTMLElement | null>, abrirSecao });
    useEffect(() => { api.atual = v; });
    return createElement("div", { role: "dialog" },
      createElement("div", { ref: scopeRef, "data-testid": "rolavel" },
        comSecao ? createElement("section", { "data-secao": "desenvolvimento", "data-testid": "sec-dev" },
          comCampo ? createElement("div", { "data-corvo-alvo": "data_desenho_tecnico", "data-testid": "campo" }, "campo") : null) : null,
        createElement("section", { "data-secao": "preco", "data-testid": "sec-preco" }, createElement("div", { "data-corvo-alvo": "servico_aprovado", "data-testid": "botao-preco" }, "aprovar"))),
      comRodape ? createElement("div", { "data-testid": "rodape" }, createElement("span", { "data-corvo-alvo": "enviar_explosao", "data-testid": "btn-explosao" }, "Enviar")) : null,
      createElement("output", { "data-testid": "voando" }, String(v.voando)));
  }
  const montarPalco = async (o: Partial<Parameters<typeof Palco>[0]> = {}) => {
    const api: { atual: Api | null } = { atual: null };
    const abrirSecao = vi.fn();
    const m = await montar(createElement(Palco, { abrirSecao, api, ...o }));
    const voar = async (alvo: AlvoCorvo) => { await act(async () => { api.atual!.voarAte(alvo); }); await avancar(40); };
    const q = (id: string) => m.c.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    return { ...m, api, abrirSecao, voar, q, voando: () => q("voando").textContent };
  };

  it("campo com marca: abre a seção, rola ao centro e põe o anel no alvo por ANEL_MS (3000), depois tira", async () => {
    const t = await montarPalco();
    await t.voar(A_CAMPO);
    expect(t.abrirSecao).toHaveBeenCalledWith("desenvolvimento");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    expect(t.q("campo").classList.contains("corvo-anel")).toBe(true);
    expect(t.voando()).toBe("true");
    expect(ANEL_MS).toBe(3000);
    await avancar(ANEL_MS - 100);
    expect(t.q("campo").classList.contains("corvo-anel")).toBe(true);
    await avancar(100);
    expect(t.q("campo").classList.contains("corvo-anel")).toBe(false);
    expect(t.voando()).toBe("false");
  });

  it("a seção só abre ANTES de procurar: o alvo é achado depois dos 2 quadros (rAF×2), não no mesmo instante", async () => {
    const t = await montarPalco();
    await act(async () => { t.api.atual!.voarAte(A_CAMPO); });
    expect(t.abrirSecao).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).not.toHaveBeenCalled();
    await avancar(16);
    expect(scrollIntoView).not.toHaveBeenCalled();
    await avancar(16);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("sem a marca do campo cai no cabeçalho da seção ([data-secao])", async () => {
    const t = await montarPalco({ comCampo: false });
    await t.voar(A_CAMPO);
    expect(t.q("sec-dev").classList.contains("corvo-anel")).toBe(true);
  });

  it("decide por `secao != null`, não por `tipo`: um BOTÃO com seção (Aprovação de custo, Lançar) também abre a seção", async () => {
    const t = await montarPalco();
    await t.voar({ tipo: "botao", secao: "preco", alvo: "servico_aprovado" });
    expect(t.abrirSecao).toHaveBeenCalledWith("preco");
    expect(t.q("botao-preco").classList.contains("corvo-anel")).toBe(true);
  });

  it("botão do RODAPÉ (`secao: null`): NÃO abre seção e é achado mesmo FORA do scopeRef (pelo Sheet que o contém)", async () => {
    const t = await montarPalco();
    await t.voar({ tipo: "botao", secao: null, alvo: "enviar_explosao" });
    expect(t.abrirSecao).not.toHaveBeenCalled();
    expect(t.q("btn-explosao").classList.contains("corvo-anel")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("seção como alvo (BOM/CAD/Peça Teste): vai ao [data-secao] da seção", async () => {
    const t = await montarPalco();
    await t.voar({ tipo: "secao", secao: "preco", alvo: "preco" });
    expect(t.abrirSecao).toHaveBeenCalledWith("preco");
    expect(t.q("sec-preco").classList.contains("corvo-anel")).toBe(true); // sem [data-corvo-alvo="preco"]: cai na seção
  });

  it("outra_tela e texto são no-op: nada abre, nada rola, nenhum anel, voando continua falso", async () => {
    const t = await montarPalco();
    await t.voar(A_OUTRA);
    await t.voar(A_TEXTO);
    expect(t.abrirSecao).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(t.q("rolavel").querySelector(".corvo-anel")).toBeNull();
    expect(t.voando()).toBe("false");
  });

  it("alvo que não existe (nem marca nem seção): no-op silencioso — sem erro, sem anel, sem rolar", async () => {
    const t = await montarPalco({ comSecao: false, comRodape: false });
    await t.voar(A_CAMPO);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.querySelector(".corvo-anel")).toBeNull();
    expect(t.voando()).toBe("false");
  });

  it("um 2º voo antes do fim do anel tira o anel do 1º (um anel por vez) e o relógio é o do 2º", async () => {
    const t = await montarPalco();
    await t.voar(A_CAMPO);
    await avancar(1500);
    await t.voar({ tipo: "botao", secao: "preco", alvo: "servico_aprovado" });
    expect(t.q("campo").classList.contains("corvo-anel")).toBe(false);
    expect(t.q("botao-preco").classList.contains("corvo-anel")).toBe(true);
    await avancar(ANEL_MS - 100 - 40); // o 1º voo (já passou 1500+40) teria acabado; o 2º ainda não
    expect(t.q("botao-preco").classList.contains("corvo-anel")).toBe(true);
    await avancar(200);
    expect(t.q("botao-preco").classList.contains("corvo-anel")).toBe(false);
    expect(t.voando()).toBe("false");
  });

  it("sair da tela no meio do anel limpa a classe e os relógios (nada vaza)", async () => {
    const t = await montarPalco();
    await t.voar(A_CAMPO);
    const campo = t.q("campo");
    expect(campo.classList.contains("corvo-anel")).toBe(true);
    await act(async () => root!.unmount()); root = null;
    expect(campo.classList.contains("corvo-anel")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sair da tela ANTES dos 2 quadros cancela o voo (não abre nem rola depois de desmontar)", async () => {
    const t = await montarPalco();
    await act(async () => { t.api.atual!.voarAte(A_CAMPO); });
    await act(async () => root!.unmount()); root = null;
    await avancar(100);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("prefers-reduced-motion: rola SEM animar (behavior auto) e o anel continua (só destaca)", async () => {
    reduzido = true;
    const t = await montarPalco();
    await t.voar(A_CAMPO);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "auto" });
    expect(t.q("campo").classList.contains("corvo-anel")).toBe(true);
  });

  it("`alvo` vazio NÃO mata o voo: a seção abre e o anel cai no cabeçalho (item de Explosão `{tipo:'secao', secao}` sem marca própria)", async () => {
    const t = await montarPalco({ comCampo: false });
    await t.voar({ tipo: "secao", secao: "desenvolvimento", alvo: "" });
    expect(t.abrirSecao).toHaveBeenCalledWith("desenvolvimento");
    expect(t.q("sec-dev").classList.contains("corvo-anel")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("chave estranha vale sozinha: `alvo` com aspas/seletor não vira consulta (cai na seção); `secao` estranha não abre nada (acha pela marca); as duas estranhas = no-op", async () => {
    const t1 = await montarPalco();
    await t1.voar({ tipo: "campo", secao: "desenvolvimento", alvo: 'x"], body, [a="' });
    expect(t1.abrirSecao).toHaveBeenCalledWith("desenvolvimento");
    expect(t1.q("sec-dev").classList.contains("corvo-anel")).toBe(true);
    expect(document.body.classList.contains("corvo-anel")).toBe(false);

    const t2 = await montarPalco();
    t2.abrirSecao.mockClear();
    await t2.voar({ tipo: "campo", secao: 'a"]', alvo: "data_desenho_tecnico" });
    expect(t2.abrirSecao).not.toHaveBeenCalled();
    expect(t2.q("campo").classList.contains("corvo-anel")).toBe(true);

    scrollIntoView.mockClear();
    const t3 = await montarPalco();
    await t3.voar({ tipo: "campo", secao: 'a"]', alvo: 'b"]' });
    expect(t3.abrirSecao).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("com o `abrirSecao` de VERDADE (usePedidoAbertura rola a SEÇÃO 1 quadro depois de abrir): o campo rola POR ÚLTIMO e é ele quem fica no centro", async () => {
    const ordem: string[] = [];
    scrollIntoView.mockImplementation(function (this: HTMLElement, o: ScrollIntoViewOptions) { ordem.push(`${this.getAttribute("data-testid")}:${o.block}`); });
    function SecaoReal() {
      const [aberta, setAberta] = useState(false);
      const ref = useRef<HTMLElement>(null);
      usePedidoAbertura("desenvolvimento", () => setAberta(true), ref);
      return createElement("section", { ref, "data-secao": "desenvolvimento", "data-testid": "sec-real" },
        aberta ? createElement("div", { "data-corvo-alvo": "data_desenho_tecnico", "data-testid": "campo-real" }, "campo") : null);
    }
    const api: { atual: Api | null } = { atual: null };
    function Sheet() {
      const scopeRef = useRef<HTMLDivElement>(null);
      const [pedido, setPedido] = useState<PedidoSecao>(null);
      const v = useVooDoCorvo({ scopeRef: scopeRef as RefObject<HTMLElement | null>, abrirSecao: (c) => setPedido((p) => proximoPedido(p, c)) });
      useEffect(() => { api.atual = v; });
      return createElement("div", { role: "dialog" },
        createElement(PedidoSecaoContext.Provider, { value: pedido }, createElement("div", { ref: scopeRef }, createElement(SecaoReal))));
    }
    const m = await montar(createElement(Sheet));
    expect(m.c.querySelector('[data-testid="campo-real"]')).toBeNull(); // seção recolhida
    await act(async () => { api.atual!.voarAte(A_CAMPO); }); // como o clique do item: dentro do evento, o React aplica a abertura no fim dele
    await avancar(60);
    expect(m.c.querySelector('[data-testid="campo-real"]')).not.toBeNull();
    expect(ordem).toEqual(["sec-real:start", "campo-real:center"]);
    expect(m.c.querySelector('[data-testid="campo-real"]')!.classList.contains("corvo-anel")).toBe(true);
  });

  // ── revisão do desenho, itens 1 e 3 ───────────────────────────────────────────────────────────────────────────────────
  // happy-dom não calcula layout: as medidas (caixa, clientHeight) entram por stub; o `overflow` vem do `style` inline (o `getComputedStyle` dele o devolve).
  const caixa = (e: Element, l: number, t: number, w: number, h: number) => {
    (e as HTMLElement).getBoundingClientRect = () => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h, x: l, y: t, toJSON() {} }) as DOMRect;
  };
  const medida = (e: Element, o: Partial<Record<"clientWidth" | "clientHeight" | "clientLeft" | "clientTop", number>>) => {
    for (const [k, v] of Object.entries(o)) Object.defineProperty(e, k, { configurable: true, value: v });
  };
  const cortar = (e: HTMLElement, v = "hidden") => { e.style.overflowX = v; e.style.overflowY = v; };
  const SECAO_INTEIRA: AlvoCorvo = { tipo: "secao", secao: "desenvolvimento", alvo: "" };
  const comCabecalho = (t: { q: (id: string) => HTMLElement }) => {
    const cab = document.createElement("div");
    cab.setAttribute("data-corvo-cabecalho", ""); cab.textContent = "2. Desenvolvimento";
    t.q("sec-dev").prepend(cab);
    return cab;
  };

  it("[1] alvo MAIS ALTO que o rolador (seção inteira aberta): o TÍTULO vai ao TOPO com respiro e é ele quem leva o anel — não o centro da seção, que cortaria as duas pontas", async () => {
    const t = await montarPalco();
    const cab = comCabecalho(t);
    medida(t.q("rolavel"), { clientHeight: 600 });
    caixa(t.q("sec-dev"), 0, 0, 400, 1500);
    await t.voar(SECAO_INTEIRA);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    expect(scrollIntoView.mock.contexts[0]).toBe(cab);
    expect(cab.classList.contains("corvo-anel")).toBe(true);
    expect(t.q("sec-dev").classList.contains("corvo-anel")).toBe(false);
    expect(cab.style.scrollMarginTop).toBe(`${RESPIRO_TOPO_PX}px`);
    expect(RESPIRO_TOPO_PX).toBeGreaterThan(FOLGA_ANEL_PX); // o respiro cabe o anel de fora (2,5 px de traço + o pulso de até 9 px)
    await avancar(ANEL_MS);
    expect(cab.classList.contains("corvo-anel")).toBe(false);
    expect(cab.style.scrollMarginTop).toBe(""); // o respiro some junto com o anel (nada fica no DOM do Sheet)
  });

  it("[1] alvo que CABE no rolador: continua indo ao CENTRO e o anel fica no próprio alvo (sem cabeçalho, sem respiro)", async () => {
    const t = await montarPalco();
    const cab = comCabecalho(t);
    medida(t.q("rolavel"), { clientHeight: 600 });
    caixa(t.q("sec-dev"), 0, 0, 400, 300);
    await t.voar(SECAO_INTEIRA);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    expect(scrollIntoView.mock.contexts[0]).toBe(t.q("sec-dev"));
    expect(t.q("sec-dev").classList.contains("corvo-anel")).toBe(true);
    expect(cab.classList.contains("corvo-anel")).toBe(false);
    expect(t.q("sec-dev").style.scrollMarginTop).toBe("");
  });

  it("[1] a fronteira é a folga do anel dos DOIS lados: altura + 2×FOLGA_ANEL_PX = rolador ainda cabe; 1 px a mais, não", async () => {
    for (const [extra, bloco] of [[0, "center"], [1, "start"]] as const) {
      scrollIntoView.mockClear();
      const t = await montarPalco();
      medida(t.q("rolavel"), { clientHeight: 600 });
      caixa(t.q("sec-dev"), 0, 0, 400, 600 - 2 * FOLGA_ANEL_PX + extra);
      await t.voar(SECAO_INTEIRA);
      expect(scrollIntoView, `+${extra} px`).toHaveBeenCalledWith({ block: bloco, behavior: "smooth" });
      await act(async () => root!.unmount()); el!.remove(); root = null;
    }
  });

  it("[1] seção alta SEM cabeçalho marcado: o próprio alvo vai ao topo (e leva o anel); rolador sem altura medida não decide nada (centro)", async () => {
    const t = await montarPalco();
    medida(t.q("rolavel"), { clientHeight: 600 });
    caixa(t.q("sec-dev"), 0, 0, 400, 1500);
    await t.voar(SECAO_INTEIRA);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    expect(scrollIntoView.mock.contexts[0]).toBe(t.q("sec-dev"));
    expect(t.q("sec-dev").classList.contains("corvo-anel")).toBe(true);
    await act(async () => root!.unmount()); el!.remove(); root = null;

    scrollIntoView.mockClear();
    const sem = await montarPalco();
    caixa(sem.q("sec-dev"), 0, 0, 400, 1500); // rolador com clientHeight 0 (sem layout)
    await sem.voar(SECAO_INTEIRA);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
  });

  it("[1] um 2º voo e o unmount tiram o anel E o respiro do cabeçalho do 1º voo", async () => {
    const t = await montarPalco();
    const cab = comCabecalho(t);
    medida(t.q("rolavel"), { clientHeight: 600 });
    caixa(t.q("sec-dev"), 0, 0, 400, 1500);
    await t.voar(SECAO_INTEIRA);
    expect(cab.style.scrollMarginTop).toBe(`${RESPIRO_TOPO_PX}px`);
    await t.voar({ tipo: "botao", secao: "preco", alvo: "servico_aprovado" });
    expect(cab.classList.contains("corvo-anel")).toBe(false);
    expect(cab.style.scrollMarginTop).toBe("");
    expect(t.q("botao-preco").classList.contains("corvo-anel")).toBe(true);

    await t.voar(SECAO_INTEIRA);
    expect(cab.style.scrollMarginTop).toBe(`${RESPIRO_TOPO_PX}px`);
    await act(async () => root!.unmount());
    expect(cab.classList.contains("corvo-anel")).toBe(false);
    expect(cab.style.scrollMarginTop).toBe("");
  });

  it("[3] alvo RENTE à borda de uma caixa que corta (overflow hidden: PecaTesteSecao `data-trilha`, MiniExplosaoBloco): o anel vai POR DENTRO e as duas classes saem no fim", async () => {
    const t = await montarPalco();
    const cortante = t.q("sec-dev"), campo = t.q("campo");
    cortar(cortante);
    medida(cortante, { clientWidth: 400, clientHeight: 200 });
    caixa(cortante, 100, 50, 400, 200);
    caixa(campo, 100, 60, 400, 40); // encosta nas bordas esquerda e direita
    await t.voar(A_CAMPO);
    expect(campo.classList.contains("corvo-anel")).toBe(true);
    expect(campo.classList.contains("corvo-anel-dentro")).toBe(true);
    await avancar(ANEL_MS);
    expect(campo.classList.contains("corvo-anel")).toBe(false);
    expect(campo.classList.contains("corvo-anel-dentro")).toBe(false);
  });

  it("[3] com folga suficiente (≥ FOLGA_ANEL_PX) o anel fica POR FORA; 1 px a menos e já troca — esquerda, direita, topo e base", async () => {
    // [esquerda, topo, largura, altura] do campo dentro da caixa (100,50,400×200)
    const casos: Array<[string, [number, number, number, number], boolean]> = [
      ["folga exata nos 4 lados", [100 + FOLGA_ANEL_PX, 50 + FOLGA_ANEL_PX, 400 - 2 * FOLGA_ANEL_PX, 200 - 2 * FOLGA_ANEL_PX], false],
      ["1 px a menos à esquerda", [100 + FOLGA_ANEL_PX - 1, 50 + FOLGA_ANEL_PX, 400 - 2 * FOLGA_ANEL_PX + 1, 200 - 2 * FOLGA_ANEL_PX], true],
      ["1 px a menos à direita", [100 + FOLGA_ANEL_PX, 50 + FOLGA_ANEL_PX, 400 - 2 * FOLGA_ANEL_PX + 1, 200 - 2 * FOLGA_ANEL_PX], true],
      ["1 px a menos no topo", [100 + FOLGA_ANEL_PX, 50 + FOLGA_ANEL_PX - 1, 400 - 2 * FOLGA_ANEL_PX, 200 - 2 * FOLGA_ANEL_PX + 1], true],
      ["1 px a menos na base", [100 + FOLGA_ANEL_PX, 50 + FOLGA_ANEL_PX, 400 - 2 * FOLGA_ANEL_PX, 200 - 2 * FOLGA_ANEL_PX + 1], true],
    ];
    for (const [nome, [l, tp, w, h], dentro] of casos) {
      const t = await montarPalco();
      cortar(t.q("sec-dev"));
      medida(t.q("sec-dev"), { clientWidth: 400, clientHeight: 200 });
      caixa(t.q("sec-dev"), 100, 50, 400, 200);
      caixa(t.q("campo"), l, tp, w, h);
      await t.voar(A_CAMPO);
      expect(t.q("campo").classList.contains("corvo-anel-dentro"), nome).toBe(dentro);
      await act(async () => root!.unmount()); el!.remove(); root = null;
    }
  });

  it("[3] só conta o que CORTA: ancestral com overflow visible, ou sem caixa medida, nunca troca o anel; a borda do próprio alvo não é a do ancestral", async () => {
    const t = await montarPalco();
    medida(t.q("sec-dev"), { clientWidth: 400, clientHeight: 200 });
    caixa(t.q("sec-dev"), 100, 50, 400, 200);
    caixa(t.q("campo"), 100, 60, 400, 40); // rente, mas o ancestral não corta
    await t.voar(A_CAMPO);
    expect(t.q("campo").classList.contains("corvo-anel-dentro")).toBe(false);
    await avancar(ANEL_MS);

    cortar(t.q("sec-dev")); // corta, mas sem caixa medida (clientWidth 0 = ainda não pintou)
    medida(t.q("sec-dev"), { clientWidth: 0, clientHeight: 0 });
    await t.voar(A_CAMPO);
    expect(t.q("campo").classList.contains("corvo-anel-dentro")).toBe(false);
  });

  it("[3] o ROLADOR olha as PONTAS DO CONTEÚDO no eixo Y (não a borda da tela: a rolagem do voo dá o espaço) e a lateral como sempre; acima do Sheet (role=dialog) nada conta", async () => {
    const t = await montarPalco();
    const rol = t.q("rolavel"), campo = t.q("campo");
    cortar(rol, "auto");
    medida(rol, { clientWidth: 400, clientHeight: 500, scrollTop: 300, scrollHeight: 2000 });
    caixa(rol, 100, 50, 400, 500);
    caixa(t.q("sec-dev"), 100, 50, 400, 500);
    caixa(campo, 150, 50, 100, 40); // colado no TOPO da janela de rolagem, mas já 300 px dentro do conteúdo: a rolagem dá a folga
    await t.voar(A_CAMPO);
    expect(campo.classList.contains("corvo-anel-dentro")).toBe(false);
    await avancar(ANEL_MS);

    caixa(campo, 100, 200, 100, 40); // colado na lateral ESQUERDA do rolador
    await t.voar(A_CAMPO);
    expect(campo.classList.contains("corvo-anel-dentro")).toBe(true);
    await avancar(ANEL_MS);

    // o que está ACIMA do role=dialog (o body, o container da página) não corta o anel de um campo do Sheet
    caixa(campo, 150, 200, 100, 40);
    cortar(t.c as HTMLElement);
    medida(t.c, { clientWidth: 400, clientHeight: 500 });
    caixa(t.c, 150, 200, 100, 40);
    await t.voar(A_CAMPO);
    expect(campo.classList.contains("corvo-anel-dentro")).toBe(false);
  });

  it("[3/f] alvo colado no COMEÇO do conteúdo do rolador (o título da 1ª seção, sem nada acima): o anel vai POR DENTRO mesmo antes de rolar — e a fronteira é a folga; o FIM do conteúdo também", async () => {
    // [topo do alvo na tela, scrollTop] — o rolador começa em y=50; distância ao começo do CONTEÚDO = topo − 50 + scrollTop
    const casos: Array<[string, number, number, boolean]> = [
      ["colado no começo do conteúdo (distância 0)", 50, 0, true],
      ["a 1 px da folga (11 px do começo)", 50 + FOLGA_ANEL_PX - 1, 0, true],
      ["folga exata (12 px do começo): por fora", 50 + FOLGA_ANEL_PX, 0, false],
      ["rolou: o mesmo alvo, agora 300 px dentro do conteúdo", 50, 300, false],
      ["a tela rolou 5 px e o alvo está no topo dela: ainda 5 px do começo do conteúdo", 50, 5, true],
    ];
    for (const [nome, topo, rolou, dentro] of casos) {
      const t = await montarPalco();
      cortar(t.q("rolavel"), "auto");
      medida(t.q("rolavel"), { clientWidth: 400, clientHeight: 500, scrollTop: rolou, scrollHeight: 2000 });
      caixa(t.q("rolavel"), 100, 50, 400, 500);
      caixa(t.q("sec-dev"), 100, 50, 400, 500);
      caixa(t.q("campo"), 150, topo, 100, 40);
      await t.voar(A_CAMPO);
      expect(t.q("campo").classList.contains("corvo-anel-dentro"), nome).toBe(dentro);
      await act(async () => root!.unmount()); el!.remove(); root = null;
    }
    // o FIM do conteúdo: alvo a < FOLGA do fim do que rola (scrollHeight 2000, rolou 1450, alvo termina na base visível 50+500 → 550−50+1450 = 1950 → 50 px do fim: por fora;
    // 1995 → 5 px do fim: por dentro). Sem `scrollHeight` medido (sem layout) a ponta de baixo não conta.
    const fim = [["50 px do fim do conteúdo", 1450, false], ["5 px do fim do conteúdo", 1495, true]] as const;
    for (const [nome, rolou, dentro] of fim) {
      const t = await montarPalco();
      cortar(t.q("rolavel"), "auto");
      medida(t.q("rolavel"), { clientWidth: 400, clientHeight: 500, scrollTop: rolou, scrollHeight: 2000 });
      caixa(t.q("rolavel"), 100, 50, 400, 500);
      caixa(t.q("sec-dev"), 100, 50, 400, 500);
      caixa(t.q("campo"), 150, 500, 100, 50); // base do alvo na base da janela de rolagem (550)
      await t.voar(A_CAMPO);
      expect(t.q("campo").classList.contains("corvo-anel-dentro"), nome).toBe(dentro);
      await act(async () => root!.unmount()); el!.remove(); root = null;
    }
    const t = await montarPalco(); // sem layout (scrollHeight 0): só vale o começo
    cortar(t.q("rolavel"), "auto");
    medida(t.q("rolavel"), { clientWidth: 400, clientHeight: 500, scrollTop: 300 });
    caixa(t.q("rolavel"), 100, 50, 400, 500);
    caixa(t.q("sec-dev"), 100, 50, 400, 500);
    caixa(t.q("campo"), 150, 500, 100, 50);
    await t.voar(A_CAMPO);
    expect(t.q("campo").classList.contains("corvo-anel-dentro")).toBe(false);
  });

  // ── revisão do desenho: ONDE vai o foco depois do voo ─────────────────────────────────────────────────────────────────
  // Palco com o cabeçalho de verdade (`CabecalhoSecao`), um "i" de ajuda ANTES do campo, a ligação de presença da coedição (`pathDoElemento`, a mesma do
  // `onFocusCapture` do Sheet) e um 2º campo "de outra pessoa" para o caso de o foco já estar noutro lugar.
  function PalcoFoco({ api, anunciar, desabilitado = false, marca = true }: { api: { atual: Api | null }; anunciar: (p: string | null) => void; desabilitado?: boolean; marca?: boolean }) {
    const scopeRef = useRef<HTMLDivElement>(null);
    const v = useVooDoCorvo({ scopeRef: scopeRef as RefObject<HTMLElement | null>, abrirSecao: () => {} });
    useEffect(() => { api.atual = v; });
    return createElement("div", { role: "dialog" },
      createElement("div", {
        ref: scopeRef,
        onFocusCapture: (e: { target: EventTarget }) => { const sc = scopeRef.current; anunciar(sc ? pathDoElemento(e.target as HTMLElement, sc) : null); },
      },
        createElement("section", { "data-secao": "desenvolvimento", "data-testid": "sec" },
          createElement(CabecalhoSecao, { aberto: true, onAlternar: () => {}, titulo: "Desenvolvimento", numero: 2 }),
          createElement("div", { className: "grid gap-1", ...(marca ? { "data-corvo-alvo": "data_desenho_tecnico" } : {}), "data-testid": "alvo" },
            createElement("label", { htmlFor: "f-desenho" }, "Data do desenho técnico"),
            createElement("span", { role: "button", tabIndex: 0, "aria-label": "Sobre este campo", "data-testid": "ajuda" }, "i"),
            createElement("input", { id: "f-desenho", "data-testid": "campo", disabled: desabilitado })),
          createElement("input", { id: "f-outro", "aria-label": "Outro campo", "data-testid": "outro" })),
        createElement("section", { "data-secao": "tecidos", "data-testid": "sec-tecidos" },
          createElement("button", { type: "button", "data-corvo-alvo": "enviar_ordem", "data-testid": "botao-marcado" }, "Enviar"))),
      // o que a janela do corvo deixa na tela enquanto fecha (o item clicado ainda tem o foco) e o botão do corvo
      // (T5/N3: o código acha a janela e o botão pelos atributos PRÓPRIOS `data-corvo-janela`/`data-corvo-botao`; o `data-testid` fica só para os testes)
      createElement("div", { "data-testid": "corvo-janela", "data-corvo-janela": "", role: "dialog" },
        createElement("button", { type: "button", "data-testid": "item-da-janela" }, "Data do desenho técnico"),
        createElement("button", { type: "button", "data-testid": "x-da-janela" }, "Close")),
      createElement("button", { type: "button", "data-testid": "corvo-botao", "data-corvo-botao": "" }, "corvo"));
  }
  const montarFoco = async (o: { desabilitado?: boolean; marca?: boolean } = {}) => {
    const api: { atual: Api | null } = { atual: null };
    const anunciados: Array<string | null> = [];
    const m = await montar(createElement(PalcoFoco, { api, anunciar: (p) => anunciados.push(p), ...o }));
    const q = (id: string) => m.c.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const titulo = () => m.c.querySelector<HTMLElement>("[data-corvo-cabecalho]")!;
    const voar = async (alvo: AlvoCorvo) => { await act(async () => { api.atual!.voarAte(alvo); }); await avancar(40); };
    return { ...m, api, anunciados, q, titulo, voar };
  };
  const SECAO_SEM_MARCA: AlvoCorvo = { tipo: "secao", secao: "desenvolvimento", alvo: "tecido_planejado" };

  it("[foco] SEÇÃO como alvo: o foco vai ao TÍTULO (tabindex -1, fora da ordem do Tab), nenhum campo recebe foco e a coedição não anuncia travamento de campo", async () => {
    const t = await montarFoco({ marca: false });
    await t.voar(SECAO_SEM_MARCA);
    expect(t.titulo().getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(t.titulo());
    for (const id of ["campo", "outro"]) expect(document.activeElement, id).not.toBe(t.q(id));
    expect(document.activeElement).not.toBe(t.q("ajuda"));
    // o `onFocusCapture` do Sheet: o foco no título dá path NULO (não é campo) — nada vira lock de campo para os outros editores
    expect(t.anunciados).toEqual([null]);
    expect(t.anunciados.every((p) => p === null)).toBe(true);
  });

  it("[foco] a seção como alvo vence até uma marca: `tipo: 'secao'` com `data-corvo-alvo` achado continua no TÍTULO (nunca no 1º input da seção)", async () => {
    const t = await montarFoco(); // este palco TEM a marca `data_desenho_tecnico` num wrapper com um input dentro
    await t.voar({ tipo: "secao", secao: "desenvolvimento", alvo: "data_desenho_tecnico" });
    expect(document.activeElement).toBe(t.titulo());
    expect(t.anunciados.every((p) => p === null)).toBe(true);
  });

  it("[foco] CAMPO com marca própria: o foco vai ao campo (não ao título, não ao 'i' que vem antes dele) e a coedição anuncia ESSE campo", async () => {
    const t = await montarFoco();
    await t.voar({ tipo: "campo", secao: "desenvolvimento", alvo: "data_desenho_tecnico" });
    expect(document.activeElement).toBe(t.q("campo"));
    expect(t.anunciados).toEqual(["id:f-desenho"]);
  });

  it("[foco] BOTÃO com marca própria (rodapé / Aprovação de custo): o foco vai ao botão", async () => {
    const t = await montarFoco();
    await t.voar({ tipo: "botao", secao: "tecidos", alvo: "enviar_ordem" });
    expect(document.activeElement).toBe(t.q("botao-marcado"));
  });

  it("[foco/N5] LEITOR (campo desabilitado): o voo rola e circula, mas NÃO move o foco — nem ao 'i' de ajuda (abriria a dica sozinha) nem ao TÍTULO (pode estar fora da tela)", async () => {
    const t = await montarFoco({ desabilitado: true });
    await act(async () => { t.q("item-da-janela").focus(); }); // o item que a pessoa acabou de clicar (a janela ainda está fechando)
    await t.voar({ tipo: "campo", secao: "desenvolvimento", alvo: "data_desenho_tecnico" });
    expect(document.activeElement).toBe(t.q("item-da-janela")); // ficou onde estava (a janela, ao fechar, o devolve ao corvo)
    expect(document.activeElement).not.toBe(t.titulo());
    expect(document.activeElement).not.toBe(t.q("ajuda"));
    expect(t.anunciados).toEqual([]); // e a coedição não viu campo nenhum
    // o anel e a rolagem seguem
    expect(t.c.querySelector('[data-testid="alvo"]')!.classList.contains("corvo-anel")).toBe(true);
  });

  it("[foco/N5] BOTÃO desabilitado (ex.: Enviar à Explosão travado) também só rola e circula: o foco não vai ao título", async () => {
    const t = await montarFoco();
    t.q("botao-marcado").setAttribute("disabled", "");
    await act(async () => { t.q("item-da-janela").focus(); });
    await t.voar({ tipo: "botao", secao: "tecidos", alvo: "enviar_ordem" });
    expect(document.activeElement).toBe(t.q("item-da-janela"));
    expect(t.q("botao-marcado").classList.contains("corvo-anel")).toBe(true);
  });

  it("[foco/N5] a SEÇÃO como alvo (sem marca própria) continua indo ao título: o título é o próprio alvo, está à vista", async () => {
    const t = await montarFoco({ marca: false, desabilitado: true });
    await t.voar(SECAO_SEM_MARCA);
    expect(document.activeElement).toBe(t.titulo());
  });

  it("[foco/a] se a pessoa foi para OUTRO campo durante os 2 quadros de espera, o voo não toma o foco dela (campo, seção e leitor)", async () => {
    for (const [nome, o, alvo] of [
      ["campo", {}, { tipo: "campo", secao: "desenvolvimento", alvo: "data_desenho_tecnico" }],
      ["seção", { marca: false }, SECAO_SEM_MARCA],
      ["leitor", { desabilitado: true }, { tipo: "campo", secao: "desenvolvimento", alvo: "data_desenho_tecnico" }],
    ] as Array<[string, { desabilitado?: boolean; marca?: boolean }, AlvoCorvo]>) {
      const t = await montarFoco(o);
      await act(async () => { t.api.atual!.voarAte(alvo); }); // clicou no item; o voo espera 2 quadros
      await act(async () => { t.q("outro").focus(); }); // …e a pessoa clicou noutro campo nesse intervalo
      await avancar(40);
      expect(document.activeElement, nome).toBe(t.q("outro"));
      expect(t.anunciados, nome).toEqual(["id:f-outro"]); // só o campo dela; o voo não anunciou nada
      // o anel e a rolagem do voo seguem (só o FOCO é respeitado)
      expect(t.c.querySelector(".corvo-anel"), nome).not.toBeNull();
      await act(async () => root!.unmount()); el!.remove(); root = null;
    }
  });

  it("[foco/a] o foco 'livre' que o voo pode tomar: BODY, o item da janela do corvo (ela ainda está fechando) e o botão do corvo — qualquer outro lugar não", async () => {
    const t = await montarFoco();
    expect(focoEstaLivre()).toBe(true); // BODY
    // N2: o X do diálogo mora no `[role=dialog]` da janela (o próprio `DialogContent` carrega `data-corvo-janela`), fora do `div.contents` do conteúdo
    for (const [id, livre] of [["item-da-janela", true], ["x-da-janela", true], ["corvo-botao", true], ["outro", false], ["ajuda", false], ["campo", false]] as const) {
      await act(async () => { t.q(id).focus(); });
      expect(focoEstaLivre(), id).toBe(livre);
    }
    // e com o item da janela em foco o voo leva o foco ao campo normalmente
    await act(async () => { t.q("item-da-janela").focus(); });
    await t.voar({ tipo: "campo", secao: "desenvolvimento", alvo: "data_desenho_tecnico" });
    expect(document.activeElement).toBe(t.q("campo"));
  });

  it("[foco/N2+N3] o código acha a janela e o botão do corvo pelos atributos PRÓPRIOS (`data-corvo-janela`, `data-corvo-botao`), nunca pelo `data-testid`", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = [
      '<div id="a" role="dialog" data-corvo-janela><button id="x-a">X</button></div>', // o `[role=dialog]` da própria janela, sem testid
      '<div id="b" data-testid="corvo-janela"><button id="x-b">item</button></div>', // só o testid: não é contrato
      '<button id="c" data-corvo-botao>corvo</button>',
      '<button id="d" data-testid="corvo-botao">corvo de teste</button>',
      '<button id="e">outro</button>',
    ].join("");
    document.body.appendChild(raiz);
    try {
      const q = (id: string) => raiz.querySelector<HTMLElement>(`#${id}`)!;
      for (const [id, livre] of [["x-a", true], ["c", true], ["x-b", false], ["d", false], ["e", false]] as const) {
        q(id).focus();
        expect(focoEstaLivre(), id).toBe(livre);
      }
      // e o foco volta ao botão achado pelo atributo próprio
      q("e").focus();
      expect(focarBotaoDoCorvo(raiz)).toBe(true);
      expect(document.activeElement).toBe(q("c"));
    } finally { raiz.remove(); }
  });

  it("voarAte tem identidade estável entre renders (o Sheet re-renderiza a cada tecla)", async () => {
    const t = await montarPalco();
    const a = t.api.atual!.voarAte;
    await t.rerender(createElement(Palco, { abrirSecao: t.abrirSecao, api: t.api }));
    expect(t.api.atual!.voarAte).toBe(a);
  });
});

// ═════════════════════════════════════════════ fonte / tema ═════════════════════════════════════════════
describe("fonte — tema, movimento reduzido e regras do repo", () => {
  const ARQUIVOS = ["CorvoSvg.tsx", "CorvoMascote.tsx", "CorvoJanela.tsx", "useVooDoCorvo.ts"].map((f) => `${DIR_CORVO}/${f}`);

  it("os 4 arquivos existem e NÃO trazem cor solta (hex, oklch, hsl, rgb), font-size fracionário nem ícone fora da escala", () => {
    for (const rel of ARQUIVOS) {
      const f = semComentarios(ler(rel));
      expect(f, rel).not.toMatch(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|oklch\(|hsl\(|rgb\(/);
      expect(f, rel).not.toMatch(/text-\[\d+\.\d+px\]|fontSize:\s*["']?\d+\.\d+/);
      for (const m of f.matchAll(/size=\{(\d+)\}/g)) expect([14, 16, 20, 24], `${rel}: ${m[0]}`).toContain(Number(m[1]));
      expect(f, rel).not.toMatch(/text-\[(\d|10)px\]/); // piso §Q5 = 11 px
    }
  });

  it("o mascote é BotaoNavegacao (role=button; nunca <button>) e a janela se reabilita com ReadOnlyScope value={false}", () => {
    const m = semComentarios(ler(`${DIR_CORVO}/CorvoMascote.tsx`));
    expect(m).toMatch(/BotaoNavegacao/);
    expect(m).not.toMatch(/<button\b/);
    const j = semComentarios(ler(`${DIR_CORVO}/CorvoJanela.tsx`));
    expect(j).toMatch(/<ReadOnlyScope value=\{false\}>/);
  });

  it("styles.css: tokens do corvo no claro E no escuro, keyframes e prefers-reduced-motion zerando a animação (o anel continua)", () => {
    const css = ler("src/styles.css");
    const claro = css.slice(css.indexOf(":root {"), css.indexOf("\n.dark {"));
    const escuro = css.slice(css.indexOf("\n.dark {"));
    // `--corvo-anel` (revisão do desenho, item 6): o anel NÃO usa mais o `--warning` cru — no claro ele tem só ~2:1 (o teste de contraste abaixo confere o ≥ 3:1)
    for (const t of ["--corvo:", "--corvo-sheen:", "--corvo-bico:", "--corvo-anel:"]) {
      expect(claro, `claro ${t}`).toContain(t);
      expect(escuro, `escuro ${t}`).toContain(t);
    }
    expect(css).toMatch(/@keyframes corvo-bob/);
    expect(css).toMatch(/@keyframes corvo-anel\b/);
    expect(css).toMatch(/@keyframes corvo-anel-dentro/);
    const anel = css.match(/\n\.corvo-anel\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(anel).toMatch(/outline:\s*2\.5px dashed var\(--corvo-anel\)/);
    expect(anel).not.toMatch(/var\(--warning\)/);
    expect(anel).toMatch(/outline-offset:\s*6px/);
    // anel POR DENTRO (item 3): mesmo traço e mesma cor, offset negativo, animação própria (o pulso de fora sairia da caixa)
    const dentro = css.match(/\.corvo-anel\.corvo-anel-dentro\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(dentro).toMatch(/outline-offset:\s*-\d+px/);
    expect(dentro).toMatch(/animation-name:\s*corvo-anel-dentro/);
    expect(css.match(/@keyframes corvo-anel-dentro\s*\{[\s\S]*?\n\}/)?.[0] ?? "").toMatch(/outline-offset:\s*-\d+px/);
    const rm = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(rm).toMatch(/\.corvo-anel\b/);
    expect(rm).toMatch(/\.corvo-anel\.corvo-anel-dentro/); // o anel por dentro também fica parado (a regra mais específica ganharia do `.corvo-anel`)
    expect(rm).toMatch(/\.corvo-bob/);
    expect(rm).toMatch(/animation:\s*none/);
    expect(rm).not.toMatch(/outline:\s*none/); // só some o movimento, o destaque fica
  });

  // ── revisão do desenho, item 6: contraste do anel (WCAG 1.4.11, componente gráfico: ≥ 3:1) nos dois temas ─────────────────────────
  // A conta sai dos TOKENS de `styles.css` (nada de número copiado): oklch → oklab → sRGB linear → luminância; `color-mix(in oklab, A p%, B)` = mistura em oklab.
  // Valores medidos em 18/dez (anotados no relatório): CLARO 3,28 (accent) · 3,48 (secondary) · 3,53 (muted) · 3,73 (background) · 3,90 (card/popover);
  // com o `--warning` cru eram 1,70–2,03. ESCURO (o `--warning` já passa) 6,74 (accent) … 9,57 (background).
  describe("contraste do anel contra as superfícies do tema", () => {
    type Lab = [number, number, number];
    const css = ler("src/styles.css");
    const bloco = (inicio: string, fim: string | null) => css.slice(css.indexOf(inicio), fim ? css.indexOf(fim) : undefined);
    const temas = { claro: bloco(":root {", "\n.dark {"), escuro: bloco("\n.dark {", null) };
    const oklch = (L: number, C: number, h: number): Lab => [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];
    const linear = ([L, a, b]: Lab) => {
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
      const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
      const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    };
    const luz = (c: Lab) => { const [r, g, b] = linear(c).map((x) => Math.min(1, Math.max(0, x))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const razao = (a: Lab, b: Lab) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const token = (tema: string, nome: string): string => {
      const m = tema.match(new RegExp(`\\n\\s*--${nome}:\\s*([^;]+);`));
      expect(m, `--${nome} existe no tema`).not.toBeNull();
      return m![1].trim();
    };
    const cor = (tema: string, nome: string): Lab => {
      const v = token(tema, nome);
      const o = v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
      expect(o, `--${nome} é oklch(L C h): ${v}`).not.toBeNull();
      return oklch(Number(o![1]), Number(o![2]), Number(o![3]));
    };
    /** Resolve `--corvo-anel`: `var(--warning)` ou `color-mix(in oklab, var(--A) p%, var(--B))`. */
    const anel = (tema: string): Lab => {
      const v = token(tema, "corvo-anel");
      if (v === "var(--warning)") return cor(tema, "warning");
      const m = v.match(/^color-mix\(in oklab,\s*var\(--([\w-]+)\)\s+(\d+)%,\s*var\(--([\w-]+)\)\)$/);
      expect(m, `--corvo-anel só pode ser var(--warning) ou color-mix(in oklab, var(--x) N%, var(--y)): ${v}`).not.toBeNull();
      const [a, b, p] = [cor(tema, m![1]), cor(tema, m![3]), Number(m![2]) / 100];
      return a.map((x, i) => x * p + b[i] * (1 - p)) as Lab;
    };
    const SUPERFICIES = ["background", "card", "popover", "muted", "secondary", "accent"];

    for (const nome of ["claro", "escuro"] as const) {
      it(`${nome}: o anel tem ≥ 3:1 contra ${SUPERFICIES.join(", ")}`, () => {
        const medidas = SUPERFICIES.map((s) => [s, razao(anel(temas[nome]), cor(temas[nome], s))] as const);
        for (const [s, r] of medidas) expect(r, `${nome} × ${s}: ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      });
    }

    it("o teste enxerga o problema de antes: o `--warning` cru NÃO chega a 3:1 no tema claro (senão o token novo seria à toa)", () => {
      const pior = Math.min(...SUPERFICIES.map((s) => razao(cor(temas.claro, "warning"), cor(temas.claro, s))));
      expect(pior).toBeLessThan(3);
    });

    // ── a ÁREA ESCURA onde o corvo mora (lugar="fora"): a cortina do Sheet, `bg-black/80`, sobre o que estiver atrás ───────────────────────────
    // O que está atrás pode ser de qualquer cor, então vale o PIOR caso para tinta CLARA: fundo branco sob a cortina → 20% de luz (sRGB, mistura na gama) = cinza #333.
    // Contra ele, o contorno do botão e do balão, o anel de foco (sidebar-foreground: clara nos dois temas, é a tinta da barra lateral escura) e o contador (warning) têm de dar ≥ 3:1.
    const cinzaDaCortina = (opacidadePreto: number): Lab => {
      const c = 1 - opacidadePreto; // sRGB do fundo branco depois da cortina
      const linearC = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      return [Math.cbrt(linearC), 0, 0]; // cinza: em oklab a luz linear é L³
    };
    it("a cortina do Sheet é bg-black/80 (a premissa da conta abaixo): se mudar, a conta e o contorno do corvo precisam ser revistos", () => {
      expect(ler("src/components/ui/sheet.tsx")).toMatch(/SheetOverlay[\s\S]*?fixed inset-0 z-50 bg-black\/80/);
    });
    for (const nome of ["claro", "escuro"] as const) {
      for (const tinta of ["sidebar-foreground", "warning"]) {
        it(`${nome}: ${tinta} tem ≥ 3:1 contra a cortina (pior caso: fundo branco sob bg-black/80)`, () => {
          const r = razao(cor(temas[nome], tinta), cinzaDaCortina(0.8));
          expect(r, `${nome} ${tinta} × cortina: ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
        });
      }
    }
    it("o teste enxerga o problema: o `--foreground` do tema CLARO (tinta escura) NÃO chega a 3:1 na cortina — por isso o corvo de fora usa sidebar-foreground", () => {
      expect(razao(cor(temas.claro, "foreground"), cinzaDaCortina(0.8))).toBeLessThan(3);
    });
  });
});

// ═══════════════════════════ revisão do desenho (18/dez): foco do teclado, lista longa, celular ═══════════════════════════
// happy-dom NÃO tem layout: o que depende de medida (rodapé fixo de verdade, 360 px) é provado pela ESTRUTURA/classes que o navegador usa para isso;
// o foco, ao contrário, é comportamento do DOM e é provado de verdade (Radix + happy-dom).
const esperar = async (ms = 60) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
/** Espera uma condição (a máquina é carregada: um tempo fixo curto vira falha à toa). */
const esperarAte = async (cond: () => boolean, limite = 2000) => {
  for (let t = 0; t < limite && !cond(); t += 20) await esperar(20);
};
const ativo = () => document.activeElement as HTMLElement | null;
const textoAtivo = () => (ativo()?.textContent ?? "").trim();
const botaoDoCorvo = () => document.querySelector<HTMLElement>('[data-testid="corvo-botao"]');
const esc = async () => { await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); }); await esperar(); };

describe("CorvoJanela — onde fica o foco (itens 2 e 4)", () => {
  const itensCampo = [item("a", { label: "Item A" }), item("b", { label: "Item B" })];

  it("[4] abre com o foco na AÇÃO PRINCIPAL (Sim), nunca em 'Silenciar' (um Enter sem querer silenciaria o corvo)", async () => {
    await montar(janela({ fala: fala({ blocos: [bloco("destino", itensCampo)] }) }));
    await esperar();
    expect(textoAtivo()).toBe(TEXTO_SIM);
    expect(textoAtivo()).not.toBe(TEXTO_SILENCIAR);
  });

  it("[4] 'Sim' → o foco vai ao 1º item que LEVA a algum lugar (pula o item só-texto); sem nenhum, ao link 'abrir <tela>'; sem nada clicável, a 'Fechar'", async () => {
    const m = await montar(janela({ fala: fala({ blocos: [bloco("destino", [item("t", { label: "Só texto", alvo: A_TEXTO }), ...itensCampo])] }) }));
    await clicar(botao(TEXTO_SIM)!); await esperar();
    expect(textoAtivo()).toBe("Item A");

    await m.rerender(janela({ aberta: false })); await esperar();
    await m.rerender(janela({ fala: fala({ blocos: [bloco("destino", [item("o", { label: "CQ liberado", alvo: A_OUTRA })])] }) }));
    await clicar(botao(TEXTO_SIM)!); await esperar();
    expect(textoAtivo()).toBe("abrir Expedição");

    await m.rerender(janela({ aberta: false })); await esperar();
    await m.rerender(janela({ fala: fala({ blocos: [bloco("destino", [item("t", { label: "Só texto", alvo: A_TEXTO })])] }) }));
    await clicar(botao(TEXTO_SIM)!); await esperar();
    expect(textoAtivo()).toBe(TEXTO_FECHAR);
  });

  it("[4] a cada troca de passo o foco acompanha (o botão em foco some junto): escolher → 1º destino; escolha feita → 1º item; 'trocar destino' → 1º destino", async () => {
    const d = destinos([dest("prova", { label: "Prova", faltando: ["a"] }), dest("aprovado", { label: "Aprovado", faltando: ["a", "b"] })]);
    const f = fala({ precisaEscolher: true, blocos: [bloco("destino", itensCampo)] });
    const base = { destinos: d, fala: f };
    const m = await montar(janela({ ...base }));
    await clicar(botao(TEXTO_SIM)!); await esperar();
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("escolher");
    expect(ativo()?.getAttribute("data-testid")).toBe("corvo-destino");
    expect(textoAtivo()).toContain("Prova");
    // o pai grava a escolha e devolve `destinoEscolhido` + uma fala que não precisa mais escolher
    await m.rerender(janela({ ...base, destinoEscolhido: "prova", fala: fala({ precisaEscolher: false, blocos: [bloco("destino", itensCampo)] }) })); await esperar();
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("2");
    expect(textoAtivo()).toBe("Item A");
    await clicar(botao(TEXTO_TROCAR_DESTINO)!); await esperar();
    expect(doc().querySelector('[data-testid="corvo-janela"]')!.getAttribute("data-passo")).toBe("escolher");
    expect(ativo()?.getAttribute("data-testid")).toBe("corvo-destino");
  });

  it("[4] por cima de um Dialog/Sheet já aberto (o foco do Sheet é PRENDIDO): o Sheet não puxa o foco de volta — 'Sim' fica com ele", async () => {
    const saida = vi.fn();
    await montar(createElement(Dialog, { open: true },
      createElement(DialogContent, null,
        createElement(DialogTitle, null, "Sheet"), createElement(DialogDescription, null, "x"),
        createElement("button", { type: "button", "data-testid": "do-sheet" }, "botão do Sheet"),
        createElement(CorvoJanela, propsJanela({ onFechar: saida })))));
    await esperar(120);
    expect(textoAtivo()).toBe(TEXTO_SIM);
    // e continua preso na janela do corvo, não no Sheet que está embaixo
    expect(ativo()!.closest('[data-testid="corvo-janela"]')).not.toBeNull();
  });

  // ── fechar: o foco não pode cair no BODY ──────────────────────────────────────────────────────────────────────────
  function Controlada({ desabilitado = false, comAjuda = true }: { desabilitado?: boolean; comAjuda?: boolean }) {
    const [aberta, setAberta] = useState(true);
    const scopeRef = useRef<HTMLDivElement>(null);
    const { voarAte } = useVooDoCorvo({ scopeRef: scopeRef as RefObject<HTMLElement | null>, abrirSecao: () => {} });
    return createElement(Fragment, null,
      createElement(CorvoMascote, propsMascote({ onAbrir: () => setAberta(true) })),
      createElement("div", { ref: scopeRef },
        createElement("div", { "data-corvo-alvo": "data_desenho_tecnico", "data-testid": "alvo" },
          // o "i" de ajuda (BotaoNavegacao: role=button + tabindex) vem ANTES do campo, como no rótulo dos campos do Sheet
          comAjuda ? createElement("span", { role: "button", tabIndex: 0, "data-testid": "ajuda" }, "i") : null,
          // `disabled` direto no input: o happy-dom não propaga o `<fieldset disabled>` para `:disabled` (o navegador propaga)
          createElement("input", { "data-testid": "campo", disabled: desabilitado }))),
      createElement(CorvoJanela, propsJanela({
        aberta, onFechar: () => setAberta(false), fala: fala({ blocos: [bloco("destino", [item("data_desenho_tecnico", { label: "Data Desenho Técnico" })])] }),
        onIrAte: (i: ItemFala) => voarAte(i.alvo),
      })));
  }

  it("[2] 'Agora não' → o foco volta ao botão do corvo (não ao BODY)", async () => {
    await montar(createElement(Controlada));
    await esperar();
    await clicar(botao(TEXTO_AGORA_NAO)!); await esperar();
    expect(doc().querySelector('[data-testid="corvo-janela"]')).toBeNull();
    expect(ativo()).toBe(botaoDoCorvo());
  });

  it("[2] Esc, 'Fechar' e o X do diálogo também devolvem o foco ao corvo", async () => {
    await montar(createElement(Controlada));
    await esperar();
    await esc();
    expect(doc().querySelector('[data-testid="corvo-janela"]')).toBeNull();
    expect(ativo()).toBe(botaoDoCorvo());

    await clicar(botaoDoCorvo()!); await esperar(); // reabre (passo 1) …
    await clicar(botao(TEXTO_SIM)!); await esperar();
    await clicar(botao(TEXTO_FECHAR)!); await esperar();
    expect(ativo()).toBe(botaoDoCorvo());

    await clicar(botaoDoCorvo()!); await esperar();
    await clicar(doc().querySelector<HTMLElement>('[role="dialog"] > button')!); await esperar(); // o X (DialogPrimitive.Close)
    expect(doc().querySelector('[data-testid="corvo-janela"]')).toBeNull();
    expect(ativo()).toBe(botaoDoCorvo());
  });

  it("[2] item clicado → o voo leva o foco ao CAMPO (o campo, não o 'i' de ajuda que vem antes dele no DOM) e o corvo não o rouba de volta", async () => {
    await montar(createElement(Controlada));
    await esperar();
    await clicar(botao(TEXTO_SIM)!); await esperar();
    await clicar(botao("Data Desenho Técnico")!);
    const campo = doc().querySelector('[data-testid="campo"]');
    await esperarAte(() => ativo() === campo); // 2 quadros do voo + o relógio do Radix
    expect(ativo()).toBe(campo);
    await esperar(100); // e nada depois o tira de lá (o relógio de fechar do Radix já passou)
    expect(ativo()).toBe(campo);
  });

  it("[2] campo que não aceita foco (quem só VÊ o card: tudo desabilitado) → o foco fica no corvo, não no BODY — e nunca vai ao 'i' de ajuda (a dica abriria sozinha)", async () => {
    await montar(createElement(Controlada, { desabilitado: true }));
    await esperar();
    await clicar(botao(TEXTO_SIM)!); await esperar();
    await clicar(botao("Data Desenho Técnico")!);
    await esperarAte(() => doc().querySelector('[data-testid="corvo-janela"]') === null);
    await esperar(200); // o voo já tentou (2 quadros) e não achou onde focar
    expect(ativo()).toBe(botaoDoCorvo());
  });

  it("[2] se o foco já está num campo quando o Radix termina de fechar (o voo foi mais rápido que a animação), a janela NÃO o rouba — e sem campo ela devolve ao corvo", async () => {
    vi.useFakeTimers();
    await montar(createElement(Controlada));
    await avancar(50);
    await act(async () => { botao(TEXTO_AGORA_NAO)!.click(); }); // fecha; o relógio do Radix (setTimeout 0) fica pendente
    expect(doc().querySelector('[data-testid="corvo-janela"]')).toBeNull();
    doc().querySelector<HTMLElement>('[data-testid="campo"]')!.focus(); // o voo chegou antes do fim da animação de saída
    await avancar(50);
    expect(ativo()).toBe(doc().querySelector('[data-testid="campo"]'));

    // contraprova: sem ninguém com o foco no fim do relógio, o foco volta ao corvo
    await act(async () => { botaoDoCorvo()!.click(); }); await avancar(50);
    await act(async () => { botao(TEXTO_AGORA_NAO)!.click(); });
    await avancar(50);
    expect(ativo()).toBe(botaoDoCorvo());
  });

  it("[2] sem o botão do corvo na tela (nada para onde voltar) não quebra", async () => {
    await montar(janela());
    await esperar();
    await clicar(botao(TEXTO_AGORA_NAO)!);
    await esperar();
  });
});

describe("CorvoJanela — lista longa e celular (itens 7 e 8)", () => {
  const muitos = Array.from({ length: 14 }, (_, n) => item(`campo_${n}`, { label: `Campo ${n}` }));
  const lista = fala({ blocos: [bloco("destino", muitos)] });
  const dialogo = () => doc().querySelector<HTMLElement>('[role="dialog"]')!;
  /** Sobe de `e` até o diálogo conferindo que NADA no caminho rola ou corta (só os `contents` que não têm caixa). */
  const caminhoParado = (e: HTMLElement) => {
    for (let a = e.parentElement; a && a !== dialogo(); a = a.parentElement) expect(a.className, `${a.tagName}.${a.className}`).toMatch(/\bcontents\b/);
  };

  it("[7] lista longa: SÓ o corpo rola — cabeçalho e rodapé (Silenciar, Fechar, a nota) são filhos diretos da grade do diálogo e ficam parados", async () => {
    await emPasso2({ fala: lista, silenciado: true });
    const d = dialogo();
    expect(d.className).toMatch(/grid-rows-\[auto_minmax\(0,1fr\)_auto\]/);
    expect(d.className).toMatch(/\boverflow-hidden\b/);
    expect(d.className).not.toMatch(/overflow-y-auto/); // o diálogo inteiro NÃO rola (o padrão do shadcn, que rolaria o rodapé junto)
    expect(d.className).toMatch(/max-h-\[90dvh\]/);

    const corpo = doc().querySelector<HTMLElement>('[data-testid="corvo-item"]')!.closest<HTMLElement>('[class*="overflow-y-auto"]')!;
    expect(corpo).not.toBeNull();
    expect(corpo.className).toMatch(/\bmin-h-0\b/); // sem isto a linha 1fr não encolhe e o corpo não rola
    expect(corpo.querySelectorAll('[data-testid="corvo-item"]')).toHaveLength(14);

    const rodape = botao(TEXTO_VOLTAR_FALAR)!.parentElement!;
    const cabecalho = d.querySelector<HTMLElement>("h2")!.closest<HTMLElement>("div.flex-col")!; // o DialogHeader
    for (const parado of [rodape, cabecalho]) {
      expect(parado.closest('[class*="overflow-y-auto"]'), "fora do corpo que rola").toBeNull();
      expect(corpo.contains(parado)).toBe(false);
      caminhoParado(parado);
    }
    expect(rodape.contains(botao(TEXTO_FECHAR))).toBe(true);
    const nota = doc().querySelector('[data-testid="corvo-nota-silencio"]')!;
    expect(rodape.contains(nota)).toBe(true); // quem acabou de clicar em Silenciar vê a confirmação sem rolar a lista
    expect(corpo.contains(nota)).toBe(false);
  });

  it("[7] o mesmo no passo de escolher o destino (lista longa de colunas)", async () => {
    const muitosDestinos = destinos(Array.from({ length: 12 }, (_, n) => dest(`c${n}`, { label: `Coluna ${n}`, faltando: ["a"] })));
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: muitosDestinos });
    const corpo = doc().querySelector<HTMLElement>('[data-testid="corvo-destino"]')!.closest<HTMLElement>('[class*="overflow-y-auto"]')!;
    expect(corpo).not.toBeNull();
    expect(corpo.querySelectorAll('[data-testid="corvo-destino"]')).toHaveLength(12);
    expect(botao(TEXTO_SILENCIAR)!.closest('[class*="overflow-y-auto"]')).toBeNull();
    caminhoParado(botao(TEXTO_SILENCIAR)!.parentElement!);
  });

  it("[7] o corpo tem folga (p-1 -m-1) para o `ring-2` do destino atual e o anel de foco não serem cortados pelo overflow", async () => {
    const d = destinos([dest("a", { label: "A", faltando: ["x"] }), dest("b", { label: "B", faltando: ["x"] })]);
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: d, destinoEscolhido: "a" });
    const corpo = doc().querySelector<HTMLElement>('[data-testid="corvo-destino"]')!.closest<HTMLElement>('[class*="overflow-y-auto"]')!;
    expect(corpo.className).toMatch(/(^|\s)p-1(\s|$)/);
    expect(corpo.className).toMatch(/(^|\s)-m-1(\s|$)/);
    expect(doc().querySelector('[data-testid="corvo-destino"]')!.className).toMatch(/ring-2/); // o que a folga protege
  });

  it("[7] passo 1 (sem corpo): o cabeçalho ocupa as 2 linhas de cima — o rodapé não cai na linha do meio e não sobra uma 3ª linha vazia; nos outros passos volta ao normal", async () => {
    const m = await montar(janela({ fala: lista }));
    const cabecalho = () => dialogo().querySelector<HTMLElement>("h2")!.closest<HTMLElement>("div.flex-col")!;
    expect(cabecalho().className).toMatch(/\brow-span-2\b/);
    expect(dialogo().querySelector('[class*="overflow-y-auto"]')).toBeNull(); // não há corpo
    await clicar(botao(TEXTO_SIM)!);
    expect(cabecalho().className).not.toMatch(/row-span-2/);
    expect(m.c).toBeTruthy();
  });

  it("[8] celular: o título não passa por baixo do X (cabeçalho com pr-8: o X fica a 16 px da borda e tem 16 px de largura)", async () => {
    await montar(janela());
    const linha = dialogo().querySelector("h2")!.closest<HTMLElement>("div.flex.items-center")!;
    expect(linha.className).toMatch(/\bpr-8\b/);
    const x = dialogo().querySelector<HTMLElement>(":scope > button")!; // DialogPrimitive.Close
    expect(x.className).toMatch(/\bright-4\b/);
  });

  it("[8] celular: alvo de toque de 44 px (min-h-11) no nome do item, no link 'abrir <tela>' e no destino", async () => {
    await emPasso2({ fala: fala({ blocos: [bloco("destino", [item("a", { label: "Item A" }), item("o", { label: "CQ", alvo: A_OUTRA })])] }) });
    expect(botao("Item A")!.className).toMatch(/max-md:min-h-11/);
    const link = dialogo().querySelector<HTMLElement>("a")!;
    expect(link.textContent).toBe("abrir Expedição");
    expect(link.className).toMatch(/max-md:min-h-11/);
    expect(link.className).toMatch(/\binline-flex\b/); // `min-h` num link em linha não vale: precisa de caixa
    // a bolinha acompanha a linha de 44 px (a 1ª linha do item cresce no celular)
    expect(doc().querySelector('[data-testid="corvo-item"] > span')!.className).toMatch(/max-md:h-11/);
  });

  it("[8] celular: o destino também tem 44 px", async () => {
    await emPasso2({ fala: fala({ precisaEscolher: true }), destinos: destinos([dest("p", { label: "Prova", faltando: ["a"] })]) });
    expect(doc().querySelector('[data-testid="corvo-destino"]')!.className).toMatch(/max-md:min-h-11/);
  });

  it("[8] UM texto só para computador e celular: nada na janela diz 'clique' nem 'toque'", async () => {
    for (const [nome, v] of Object.entries(TextosDaJanela)) if (typeof v === "string") expect(v, nome).not.toMatch(/\b(clique|cliquem|toque|toquem)\b/i);
    expect(TextosDaJanela.TEXTO_LISTA_SUB).toMatch(/^Escolha um item/);
    const dois = fala({ blocos: [bloco("explosao", [item("a")], "Para enviar à Explosão"), bloco("destino", [item("b")])] });
    await emPasso2({ fala: dois });
    expect(dialogo().textContent).toContain(TextosDaJanela.TEXTO_LISTA_SUB);
    expect(dialogo().textContent).not.toMatch(/\b(clique|toque)\b/i);
  });
});

describe("CabecalhoSecao — a marca que o voo usa para levar o TÍTULO ao topo (item 1)", () => {
  it("o cabeçalho carrega `data-corvo-cabecalho` (a linha inteira: título, número e selo)", async () => {
    const { c } = await montar(createElement(CabecalhoSecao, { aberto: true, onAlternar: () => {}, titulo: "Desenvolvimento", numero: 2 }));
    const marca = c.querySelector("[data-corvo-cabecalho]")!;
    expect(marca).not.toBeNull();
    expect(marca.textContent).toContain("Desenvolvimento");
    expect(c.querySelectorAll("[data-corvo-cabecalho]")).toHaveLength(1);
  });

  it("o cabeçalho aceita foco POR PROGRAMA e fica fora do Tab (tabindex -1); quem o Tab alcança é o botão de dentro — e ele não é campo para a coedição", async () => {
    const { c } = await montar(createElement(CabecalhoSecao, { aberto: true, onAlternar: () => {}, titulo: "Desenvolvimento", numero: 2 }));
    const marca = c.querySelector<HTMLElement>("[data-corvo-cabecalho]")!;
    expect(marca.getAttribute("tabindex")).toBe("-1");
    expect(c.querySelector('[data-testid="cabecalho-secao"]')!.getAttribute("tabindex")).toBe("0");
    marca.focus();
    expect(document.activeElement).toBe(marca);
    expect(pathDoElemento(marca, c)).toBeNull();
  });

  it("as 2 famílias de seção do Sheet (`Secao` e `SecaoBom`, as que têm `data-secao`) usam esse mesmo cabeçalho — e o voo procura exatamente essa marca", () => {
    for (const rel of ["src/components/planejamento/planejamento-detail/campos.tsx", "src/components/planejamento/planejamento-detail/ficha/secoes/SecaoBom.tsx"]) {
      const f = semComentarios(ler(rel));
      expect(f, rel).toMatch(/<CabecalhoSecao\b/);
      expect(f, rel).toMatch(/data-secao=\{id\}/);
    }
    expect(ler(`${DIR_CORVO}/useVooDoCorvo.ts`)).toContain('"[data-corvo-cabecalho]"');
  });
});

describe("focavelDe — quem recebe o foco dentro do alvo (item 2)", () => {
  const monta = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; document.body.appendChild(d); return d; };

  it("o campo (input/select/textarea) vence o 'i' de ajuda (role=button) que vem ANTES dele; sem campo, o botão; sem botão, o link; o 'i' sozinho nunca", () => {
    expect(focavelDe(monta('<span role="button" tabindex="0" id="aj">i</span><input id="in">'))!.id).toBe("in");
    expect(focavelDe(monta('<span role="button" tabindex="0" id="aj">i</span><textarea id="ta"></textarea>'))!.id).toBe("ta");
    expect(focavelDe(monta('<span role="button" tabindex="0" id="aj">i</span><button id="bt">Escolher</button>'))!.id).toBe("bt");
    expect(focavelDe(monta('<p>texto</p><span role="button" tabindex="0" id="aj">i</span>'))).toBeNull(); // o "i" de ajuda NUNCA recebe o foco do voo
    expect(focavelDe(monta('<a href="/x" id="lk">abrir</a>'))!.id).toBe("lk");
  });

  it("o próprio alvo vale se for o controle; um wrapper com tabindex não ganha do campo que está dentro dele", () => {
    const d = monta('<input id="in">');
    expect(focavelDe(d.querySelector<HTMLElement>("#in")!)!.id).toBe("in");
    expect(focavelDe(monta('<div tabindex="0" id="w"><input id="in"></div>').querySelector<HTMLElement>("#w")!)!.id).toBe("in");
  });

  it("não escolhe o que a pessoa não vê nem alcança: desabilitado, aria-hidden, tabindex=-1 (o <select> espelho do Radix), hidden", () => {
    expect(focavelDe(monta('<input id="x" disabled>'))).toBeNull();
    expect(focavelDe(monta('<select id="espelho" tabindex="-1" aria-hidden="true"></select><button id="gatilho">Escolher</button>'))!.id).toBe("gatilho");
    expect(focavelDe(monta('<input type="hidden" id="h"><span role="button" tabindex="0" aria-disabled="true">i</span>'))).toBeNull();
    expect(focavelDe(monta("<p>só texto</p>"))).toBeNull();
  });

  it("[b] não escolhe o que está ESCONDIDO: `hidden`, display:none nele ou num ancestral, visibility:hidden — vai ao próximo que a pessoa vê (ex.: o <input type=file> escondido do envio de foto)", () => {
    expect(focavelDe(monta('<input id="a" hidden><input id="b">'))!.id).toBe("b");
    expect(focavelDe(monta('<input id="a" style="display:none"><input id="b">'))!.id).toBe("b");
    expect(focavelDe(monta('<div style="display:none"><input id="a"></div><input id="b">'))!.id).toBe("b");
    expect(focavelDe(monta('<div hidden><input id="a"></div><input id="b">'))!.id).toBe("b");
    expect(focavelDe(monta('<input id="a" style="visibility:hidden"><input id="b">'))!.id).toBe("b");
    expect(focavelDe(monta('<input type="file" id="a" style="display:none"><button id="gatilho">Enviar foto</button>'))!.id).toBe("gatilho"); // a camada seguinte, se nenhum campo se vê
    expect(focavelDe(monta('<input id="a" style="display:none">'))).toBeNull();
    // o próprio alvo escondido não vale; o alvo visível com ancestral escondido (accordion fechado) também não
    expect(focavelDe(monta('<div style="display:none"><input id="a"></div>').querySelector<HTMLElement>("#a")!)).toBeNull();
    expect(focavelDe(monta('<input id="a" hidden>').querySelector<HTMLElement>("#a")!)).toBeNull();
    // controle: visível continua valendo
    expect(focavelDe(monta('<div style="display:block"><input id="a" style="visibility:visible"></div>'))!.id).toBe("a");
  });
});
