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
import { act, createElement, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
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
import { ANEL_MS, useVooDoCorvo } from "@/components/planejamento/planejamento-detail/corvo/useVooDoCorvo";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { PedidoSecaoContext, proximoPedido, usePedidoAbertura, type PedidoSecao } from "@/components/planejamento/planejamento-detail/secoes-abertas";
import {
  TEXTO_ESCOLHER, TEXTO_PERGUNTA, TEXTO_PERGUNTA_SUB, TEXTO_SILENCIAR, TEXTO_TROCAR_DESTINO, TEXTO_VOLTAR_FALAR,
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
  key, label: `Coluna ${key}`, faltando: [], acao: "bloquear_faltando", pousa_em: key, estrela: false, ...o,
});
const destinos = (seguir: DestinoCorvo[], manuais: DestinoCorvo[] = [], atual: string | null = "em_modelagem"): DestinosCorvo => ({ seguir, manuais, atual });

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
  contador: 3, balao: null, silenciado: false, mobile: false, onAbrir: vi.fn(), onBalaoFechado: vi.fn(), ...o,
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

  it("canto inferior ESQUERDO, 64 px (desktop) / 48 px (mobile) e o balão usa a largura útil no celular", async () => {
    const d = await montar(mascote({ balao: "Oi" }));
    const raiz = d.c.querySelector('[data-testid="corvo"]')!.getAttribute("class")!;
    expect(raiz).toMatch(/\babsolute\b/);
    expect(raiz).toMatch(/\bleft-3\b/);
    expect(raiz).toMatch(/\bbottom-3\b/);
    expect(botaoCorvo(d.c).getAttribute("class")).toMatch(/\bsize-16\b/);
    expect(d.c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")).not.toMatch(/100vw/);
    await d.rerender(mascote({ balao: "Oi", mobile: true }));
    expect(botaoCorvo(d.c).getAttribute("class")).toMatch(/\bsize-12\b/);
    expect(botaoCorvo(d.c).getAttribute("class")).not.toMatch(/\bsize-16\b/);
    expect(d.c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")).toMatch(/max-w-\[calc\(100vw-2rem\)\]/);
  });

  it("não cobre a barra de ações nem o que está embaixo: o invólucro deixa o mouse passar (só o botão e o balão recebem clique) e fica abaixo do Dialog (z-50)", async () => {
    const { c } = await montar(mascote({ balao: "Oi" }));
    const raiz = c.querySelector('[data-testid="corvo"]')!.getAttribute("class")!;
    expect(raiz).toMatch(/pointer-events-none/);
    expect(raiz).toMatch(/\bz-10\b/);
    expect(botaoCorvo(c).getAttribute("class")).toMatch(/pointer-events-auto/);
    expect(c.querySelector('[data-testid="corvo-balao"]')!.getAttribute("class")).toMatch(/pointer-events-auto/);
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
    for (const t of ["--corvo:", "--corvo-sheen:", "--corvo-bico:"]) {
      expect(claro, `claro ${t}`).toContain(t);
      expect(escuro, `escuro ${t}`).toContain(t);
    }
    expect(css).toMatch(/@keyframes corvo-bob/);
    expect(css).toMatch(/@keyframes corvo-anel/);
    expect(css).toMatch(/\.corvo-anel\s*\{[^}]*outline:\s*2\.5px dashed var\(--warning\)/);
    expect(css).toMatch(/outline-offset:\s*6px/);
    const rm = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(rm).toMatch(/\.corvo-anel/);
    expect(rm).toMatch(/\.corvo-bob/);
    expect(rm).toMatch(/animation:\s*none/);
    expect(rm).not.toMatch(/outline:\s*none/); // só some o movimento, o destaque fica
  });
});
