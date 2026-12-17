// @vitest-environment happy-dom
// C-056 / C-057 — o MECANISMO reutilizável de "somente leitura que navega" (`src/components/shared/leitura-navegavel.tsx`) e a fiação dele no Sheet do Planejamento.
// O render do Sheet INTEIRO (leitor / editor / só Peça Teste) está em `_fix_hidratacao/planejamento-leitor-navega.test.ts`; aqui:
//   · `BotaoNavegacao` dentro de um `fieldset disabled`: clica, Enter/Espaço — e um `<button>` ao lado, no mesmo fieldset, continua morto (é o que o torna necessário);
//   · `SheetContentNavegavel`: o fieldset do SheetContent fica livre, mas quem renderiza dentro continua lendo "somente leitura" (`useReadOnly`) — o `SheetContent` puro trava tudo;
//   · a seção "Peça Teste" para quem só VÊ: cabeçalho abre, e NADA de escrita habilitado sob a rede (`fieldset disabled`) que o Sheet repõe em volta dela;
//   · RODADA 2: `BotaoNavegacao` como `span` + composição com o Radix (o "i" do `InfoHover`/`CondicaoInfo`), `BotaoLeitura` (os "Tentar de novo"), o histórico da Peça Teste e o
//     zoom da miniatura, tudo DENTRO de `fieldset disabled`;
//   · asserções de FONTE na fiação (o ⋯ fora dos fieldsets das ações, o cabeçalho único, o cabeçalho sem <button>);
//   · RODADA 3 (revisão do Sonnet): I-1 (nenhum `div` dentro de `<p>`: `BotaoLeitura como="span"`), M-3 (teclado como o <button>: `e.repeat` ignorado, Espaço ativa no
//     keyup, Enter no keydown), M-4 (`BotaoLeitura` desabilitado não mostra cursor de clique nem hover).
//   · RODADA 4 (re-revisão da rodada 3): M-5 (a Ajuda não põe <div> no <h2>: fonte `como="span"`), m-4 (os 3 `span role=button` que eram feitos à mão — toggle da mini explosão,
//     "Tentar de novo" da mini e da seção Peça Teste — agora são `BotaoNavegacao`: mesmo teclado do <button>).
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { BotaoLeitura, BotaoNavegacao, SheetContentNavegavel } from "@/components/shared/leitura-navegavel";
import { InfoHover } from "@/components/shared/InfoHover";
import { CondicaoInfo } from "@/components/shared/CondicaoInfo";
import { FalhaVersaoAnterior } from "@/components/shared/FalhaVersaoAnterior";
import { PrecoRevendaBloco } from "@/components/planejamento/planejamento-detail/RevendaSetores";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { ReadOnlyScope, useReadOnly } from "@/components/RequirePermission";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { PecaTesteSecao } from "@/components/planejamento/planejamento-detail/PecaTesteSecao";
import { MiniExplosaoBloco } from "@/components/planejamento/planejamento-detail/MiniExplosaoBloco";
import type { MiniApi } from "@/components/planejamento/planejamento-detail/useMiniExplosao";
import { tentativaVirtual, type EstadoPT, type TentativaPT, type TrilhaPT } from "@/lib/peca-teste";

const ROOT = path.resolve(__dirname, "../..");
const ler = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const semComentarios = (fonte: string) => fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

let root: Root | null = null;
let el: HTMLElement | null = null;
async function montar(node: ReactNode) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root!.render(node); });
  return el;
}
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  el?.remove();
  root = null; el = null;
  document.body.textContent = "";
});

const travado = (e: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && ((e as HTMLButtonElement).disabled === true || e.closest("fieldset[disabled]") !== null);

// Teclado (M-3): o <button> nativo age no keydown com Enter e no keyup com Espaço — os helpers apertam e soltam como o navegador.
const evTecla = (tipo: "keydown" | "keyup", key: string, init: KeyboardEventInit = {}) => new KeyboardEvent(tipo, { key, bubbles: true, cancelable: true, ...init });
const apertar = async (e: Element, key: string, init: KeyboardEventInit = {}) => { const ev = evTecla("keydown", key, init); await act(async () => { e.dispatchEvent(ev); }); return ev; };
const soltar = async (e: Element, key: string, init: KeyboardEventInit = {}) => { const ev = evTecla("keyup", key, init); await act(async () => { e.dispatchEvent(ev); }); return ev; };
/** Tecla "inteira": Enter age ao apertar; Espaço, ao soltar. */
const teclar = async (e: Element, key: string) => { await apertar(e, key); await soltar(e, key); };

describe("BotaoNavegacao — controle de navegação que NENHUM fieldset desabilita", () => {
  it("dentro de `fieldset disabled`: clique e Enter/Espaço chamam `onAtivar`; o <button> irmão e o <input> seguem travados", async () => {
    const onAtivar = vi.fn();
    const c = await montar(createElement("fieldset", { disabled: true },
      createElement(BotaoNavegacao, { onAtivar, "aria-expanded": false, "data-t": "nav" } as any, "Seção"),
      createElement("button", { type: "button", "data-t": "botao" }, "Salvar"),
      createElement("input", { "data-t": "campo" })));
    const nav = c.querySelector<HTMLElement>('[data-t="nav"]')!;
    expect(nav.tagName).toBe("DIV");
    expect(nav.getAttribute("role")).toBe("button");
    expect(nav.tabIndex).toBe(0);
    expect(nav.className).toContain("pointer-events-auto"); // volta a receber o mouse sob um ancestral `pointer-events-none` (perfil "só Peça Teste")
    expect(travado(nav)).toBe(false);
    expect(travado(c.querySelector('[data-t="botao"]')!)).toBe(true);
    expect(travado(c.querySelector('[data-t="campo"]')!)).toBe(true);
    await act(async () => { nav.click(); });
    expect(onAtivar).toHaveBeenCalledTimes(1);
    expect((await apertar(nav, "Enter")).defaultPrevented).toBe(true);
    expect(onAtivar).toHaveBeenCalledTimes(2); // Enter age no keydown
    await soltar(nav, "Enter");
    expect((await apertar(nav, " ")).defaultPrevented).toBe(true); // o Espaço não rola a página
    expect(onAtivar).toHaveBeenCalledTimes(2); // ...e só ativa ao SOLTAR
    await soltar(nav, " ");
    expect(onAtivar).toHaveBeenCalledTimes(3);
    await teclar(nav, "a");
    expect(onAtivar).toHaveBeenCalledTimes(3);
  });

  it("tecla vinda de um controle FILHO não alterna (só a do próprio elemento); `desabilitado` ignora clique e teclas e sai da ordem de tabulação", async () => {
    const onAtivar = vi.fn();
    const c = await montar(createElement(BotaoNavegacao, { onAtivar, "data-t": "nav" } as any, createElement("input", { "data-t": "filho" })));
    const filho = c.querySelector<HTMLElement>('[data-t="filho"]')!;
    await teclar(filho, "Enter");
    await teclar(filho, " ");
    expect(onAtivar).not.toHaveBeenCalled();
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null;
    const c2 = await montar(createElement(BotaoNavegacao, { onAtivar, desabilitado: true, "data-t": "nav" } as any, "Seção"));
    const nav = c2.querySelector<HTMLElement>('[data-t="nav"]')!;
    expect(nav.tabIndex).toBe(-1);
    expect(nav.getAttribute("aria-disabled")).toBe("true");
    await act(async () => { nav.click(); });
    await teclar(nav, "Enter");
    await teclar(nav, " ");
    expect(onAtivar).not.toHaveBeenCalled();
  });
});

describe("SheetContentNavegavel — o fieldset do SheetContent não cobre o Sheet inteiro, e o conteúdo segue lendo 'somente leitura'", () => {
  const Sonda = ({ id }: { id: string }) => createElement("span", { "data-sonda": id }, String(useReadOnly()));
  const cabecalho = [createElement(SheetTitle, { key: "t" }, "T"), createElement(SheetDescription, { key: "d" }, "D")];
  const fieldsetDoSheet = () => document.querySelector<HTMLFieldSetElement>('[role="dialog"] > fieldset')!;

  it("página em somente leitura + `SheetContent` PURO = fieldset desabilitado (o defeito); com `SheetContentNavegavel` = fieldset livre e o conteúdo lê o valor pedido", async () => {
    await montar(createElement(ReadOnlyScope, { value: true },
      createElement(Sheet, { open: true },
        createElement(SheetContent, null, ...cabecalho, createElement("button", { type: "button", "data-t": "voltar" }, "Voltar")))));
    expect(fieldsetDoSheet().disabled).toBe(true);
    expect(travado(document.querySelector('[data-t="voltar"]')!)).toBe(true);
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null; document.body.textContent = "";

    await montar(createElement(ReadOnlyScope, { value: true },
      createElement(Sheet, { open: true },
        createElement(SheetContentNavegavel, { somenteLeitura: true }, ...cabecalho,
          createElement("button", { type: "button", "data-t": "voltar" }, "Voltar"), createElement(Sonda, { id: "dentro" })))));
    expect(fieldsetDoSheet().disabled).toBe(false);
    expect(travado(document.querySelector('[data-t="voltar"]')!)).toBe(false);
    expect(document.querySelector('[data-sonda="dentro"]')!.textContent).toBe("true"); // AlertDialog/Dialog/Select de dentro continuam somente leitura
  });

  it("`somenteLeitura={false}`: o conteúdo lê false (editor) — nada muda para quem edita", async () => {
    await montar(createElement(Sheet, { open: true },
      createElement(SheetContentNavegavel, { somenteLeitura: false }, ...cabecalho, createElement(Sonda, { id: "dentro" }))));
    expect(fieldsetDoSheet().disabled).toBe(false);
    expect(document.querySelector('[data-sonda="dentro"]')!.textContent).toBe("false");
  });
});

// ── a seção "Peça Teste" para quem só VÊ ─────────────────────────────────────────────────────────────────────────
const CAT = "00000000-0000-4000-8000-00000000ca01";
const F1 = "00000000-0000-4000-8000-0000000000f1";
const T1 = "00000000-0000-4000-8000-0000000000b1";
const FORNS = [{ id: F1, nome_fantasia: "Oficina Um" }];
const tent = (numero: number, o: Partial<TentativaPT> = {}): TentativaPT => ({ ...tentativaVirtual(numero), id: T1.slice(0, -2) + "0" + numero, rev: 1, ...o });
const reprovada = tent(1, { aprovacao: "reprovado", data_saida: "2026-09-08", data_entrada: "2026-09-15", empresa_id: F1, empresa_nome: "Oficina Um" });
const trilha = (o: Partial<TrilhaPT> = {}): TrilhaPT => ({ categoria_id: CAT, categoria_nome: "PL", tem_mo: true, mo_aprovado: true, fornecedores: FORNS, tentativas: [reprovada, tent(2, { data_saida: "2026-09-22", empresa_id: F1, empresa_nome: "Oficina Um" })], excluidas: [], ...o });
const estado: EstadoPT = { trilhas: [trilha()], outros: [], tipos_adicionar: [] };
const noop = () => {};
const secaoPT = (somenteLeitura: boolean) => createElement(PecaTesteSecao, {
  numero: 12, estado, base: estado, somenteLeitura,
  onEditarAtual: noop, onAprovar: noop, onDesfazer: noop, onReprovar: noop, onTrocarFornecedor: noop, onAdicionarTrilha: noop,
  onCorrigir: noop, onExcluir: noop, onMudarDecisao: noop, onEditarMini: noop, onEditarMiniTentativa: noop,
} as any);

describe("seção Peça Teste sob a rede do Sheet (`fieldset disabled` só para quem só VÊ)", () => {
  it("leitor: o cabeçalho abre a seção (não é <button>) e NENHUM controle de escrita fica habilitado; quem edita a seção tem controles habilitados (controle)", async () => {
    const rede = (travada: boolean, filho: ReactNode) => createElement("fieldset", { disabled: travada, className: "contents" }, filho);
    // leitor: rede ligada + `somenteLeitura`
    let c = await montar(rede(true, secaoPT(true)));
    const cab = () => c.querySelector<HTMLElement>('[data-secao="peca_teste"] [aria-expanded]')!;
    expect(cab().tagName).toBe("DIV");
    expect(cab().getAttribute("aria-expanded")).toBe("false");
    expect(c.querySelector('[data-testid="peca-teste-historico"]')).toBeNull();
    await act(async () => { cab().click(); });
    expect(cab().getAttribute("aria-expanded")).toBe("true");
    expect(c.querySelector('[data-testid="peca-teste-historico"]')).not.toBeNull(); // o histórico já nasce aberto para quem só lê
    const habilitadosDoLeitor = Array.from(c.querySelectorAll("button, input, select, textarea")).filter((e) => !travado(e));
    expect(habilitadosDoLeitor.map((e) => (e.textContent ?? "").trim() || e.getAttribute("aria-label"))).toEqual([]);
    // RODADA 2: "Tentativas anteriores" também é navegação (BotaoNavegacao via CollapsibleTrigger asChild): o leitor FECHA e reabre o histórico
    const gatilhoHist = Array.from(c.querySelectorAll<HTMLElement>('[role="button"]')).find((e) => (e.textContent ?? "").includes("Tentativas anteriores"))!;
    expect(gatilhoHist.tagName).toBe("DIV");
    expect(gatilhoHist.getAttribute("aria-expanded")).toBe("true");
    await act(async () => { gatilhoHist.click(); });
    expect(c.querySelector('[data-testid="peca-teste-historico"]')).toBeNull();
    await act(async () => { gatilhoHist.click(); });
    expect(c.querySelector('[data-testid="peca-teste-historico"]')).not.toBeNull();
    // M-3 pelo Slot do Radix (CollapsibleTrigger asChild, sem `onAtivar`: o teclado dispara o clique): Espaço fecha e reabre o histórico ao soltar
    await teclar(gatilhoHist, " ");
    expect(c.querySelector('[data-testid="peca-teste-historico"]')).toBeNull();
    await teclar(gatilhoHist, " ");
    expect(c.querySelector('[data-testid="peca-teste-historico"]')).not.toBeNull();
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null;
    // editor da seção: sem rede, `somenteLeitura` falso — há controles habilitados (prova de que a varredura acima enxerga os controles)
    c = await montar(rede(false, secaoPT(false)));
    await act(async () => { c.querySelector<HTMLElement>('[data-secao="peca_teste"] [aria-expanded]')!.click(); });
    expect(Array.from(c.querySelectorAll("button, input, select, textarea")).filter((e) => !travado(e)).length).toBeGreaterThan(0);
  });
});

// ── RODADA 2: o resto da navegação de quem só VÊ (Ajuda, "i", "Tentar de novo", zoom) ──────────────────────────────────────────────────────────────────
const dentroDeLeitura = (...filhos: ReactNode[]) => createElement("fieldset", { disabled: true }, ...filhos);

describe("BotaoNavegacao como span / compondo com onClick (Radix Slot) e BotaoLeitura", () => {
  it("`como=\"span\"` + só `onClick`: o clique e o Enter/Espaço chamam o onClick (o teclado dispara o clique, como o <button>); span não é form-control", async () => {
    const onClick = vi.fn();
    const c = await montar(dentroDeLeitura(createElement(BotaoNavegacao, { como: "span", onClick, "data-t": "x" } as any, "i")));
    const x = c.querySelector<HTMLElement>('[data-t="x"]')!;
    expect(x.tagName).toBe("SPAN");
    expect(travado(x)).toBe(false);
    await act(async () => { x.click(); });
    await teclar(x, "Enter");
    await teclar(x, " ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("BotaoLeitura: tem a cara do Button (variant/size) e `desabilitado` = aria-disabled sem chamar nada (o 'Tentando…')", async () => {
    const onAtivar = vi.fn();
    const c = await montar(dentroDeLeitura(
      createElement(BotaoLeitura, { variant: "outline", size: "sm", onAtivar, "data-t": "a" } as any, "Tentar de novo"),
      createElement(BotaoLeitura, { variant: "outline", size: "sm", onAtivar, desabilitado: true, "data-t": "b" } as any, "Tentando…"),
    ));
    const a = c.querySelector<HTMLElement>('[data-t="a"]')!;
    const b = c.querySelector<HTMLElement>('[data-t="b"]')!;
    expect(a.className).toContain("border-input"); // variant outline do Button
    expect(a.className).toContain("pointer-events-auto");
    await act(async () => { a.click(); });
    expect(onAtivar).toHaveBeenCalledTimes(1);
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.className).not.toContain("pointer-events-auto");
    await act(async () => { b.click(); });
    await teclar(b, "Enter");
    await teclar(b, " ");
    expect(onAtivar).toHaveBeenCalledTimes(1);
  });
});

describe("o \"i\" (InfoHover / CondicaoInfo), o \"Tentar de novo\" e o zoom DENTRO de `fieldset disabled`", () => {
  it("InfoHover: não é <button>; Enter abre a explicação e Enter fecha (controlado); sob `pointer-events-none` o \"i\" volta a receber o mouse", async () => {
    const c = await montar(createElement("div", { className: "pointer-events-none" }, dentroDeLeitura(createElement(InfoHover, { ariaLabel: "Sobre o campo" }, createElement("p", null, "Explicação do campo X")))));
    const i = c.querySelector<HTMLElement>('[aria-label="Sobre o campo"]')!;
    expect(i.tagName).toBe("SPAN");
    expect(i.getAttribute("role")).toBe("button");
    expect(i.className).toContain("pointer-events-auto");
    expect(travado(i)).toBe(false);
    expect(document.body.textContent).not.toContain("Explicação do campo X");
    await teclar(i, "Enter");
    expect(document.body.textContent).toContain("Explicação do campo X");
    await teclar(i, "Enter");
    expect(document.body.textContent).not.toContain("Explicação do campo X");
    // M-3 pelo Slot do Radix (TooltipTrigger asChild): Espaço alterna ao SOLTAR, uma vez por aperto (mesmo com a repetição do teclado no meio)
    await apertar(i, " "); await apertar(i, " ", { repeat: true });
    expect(document.body.textContent).not.toContain("Explicação do campo X");
    await soltar(i, " ");
    expect(document.body.textContent).toContain("Explicação do campo X");
    await teclar(i, " ");
    expect(document.body.textContent).not.toContain("Explicação do campo X");
  });

  it("CondicaoInfo: o \"i\" do selo não é <button>; o clique é só preventDefault (não vira clique do pai) e o foco abre a explicação", async () => {
    const onPai = vi.fn();
    const c = await montar(createElement("label", { onClick: onPai }, dentroDeLeitura(createElement(CondicaoInfo, { descricao: "Falta o consumo do tecido" }))));
    const i = c.querySelector<HTMLElement>('[aria-label="O que é este requisito?"]')!;
    expect(i.tagName).toBe("SPAN");
    expect(travado(i)).toBe(false);
    await act(async () => { i.focus(); });
    expect(document.body.textContent).toContain("Falta o consumo do tecido");
  });

  it("FalhaVersaoAnterior ('Tentar de novo' de versão anterior/keywords): clica sem ser <button>; 'Tentando…' fica aria-disabled e não chama", async () => {
    const onTentar = vi.fn();
    const c = await montar(dentroDeLeitura(createElement(FalhaVersaoAnterior, { onTentar })));
    const b = c.querySelector<HTMLElement>('[role="button"]')!;
    expect(b.tagName).toBe("SPAN"); // `como="span"` (I-1): mora em <p>/span[role=alert]
    expect(b.textContent).toBe("Tentar de novo");
    await act(async () => { b.click(); });
    expect(onTentar).toHaveBeenCalledTimes(1);
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null;
    const c2 = await montar(dentroDeLeitura(createElement(FalhaVersaoAnterior, { onTentar, tentando: true })));
    const t = c2.querySelector<HTMLElement>('[role="button"]')!;
    expect(t.textContent).toBe("Tentando…");
    expect(t.getAttribute("aria-disabled")).toBe("true");
    await act(async () => { t.click(); });
    expect(onTentar).toHaveBeenCalledTimes(1);
  });

  it("ImagePreview (zoom da miniatura): abre dentro de fieldset disabled e traz `pointer-events-auto` (perfil 'só Peça Teste', com `pointer-events-none` acima)", async () => {
    const c = await montar(createElement("div", { className: "pointer-events-none" }, dentroDeLeitura(
      createElement(ImagePreview, { src: "https://img.test/a.jpg", alt: "Foto QA" }, createElement("img", { src: "https://img.test/a.jpg", alt: "Foto QA" })),
    )));
    const gatilho = c.querySelector<HTMLElement>('[role="button"]')!;
    expect(gatilho.className).toContain("pointer-events-auto");
    expect(travado(gatilho)).toBe(false);
    expect(document.querySelectorAll('img[alt="Foto QA"]')).toHaveLength(1);
    await act(async () => { gatilho.click(); });
    expect(document.querySelectorAll('img[alt="Foto QA"]').length).toBeGreaterThan(1); // o lightbox abriu
  });
});

// ── RODADA 3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("M-3 — teclado do BotaoNavegacao como o <button> nativo: sem repetição, Enter no keydown, Espaço no keyup", () => {
  const montarNav = async (props: Record<string, unknown> = {}) => {
    const onAtivar = vi.fn();
    const c = await montar(dentroDeLeitura(createElement(BotaoNavegacao, { onAtivar, "data-t": "nav", ...props } as any, "Seção")));
    return { onAtivar, nav: c.querySelector<HTMLElement>('[data-t="nav"]')! };
  };

  it("segurar Enter (keydown com `repeat`) NÃO alterna em rajada: só o primeiro keydown ativa", async () => {
    const { onAtivar, nav } = await montarNav();
    await apertar(nav, "Enter");
    expect(onAtivar).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 5; i += 1) {
      const rep = await apertar(nav, "Enter", { repeat: true });
      expect(rep.defaultPrevented).toBe(true); // a repetição também não faz nada no navegador (nem rola)
    }
    expect(onAtivar).toHaveBeenCalledTimes(1);
    await soltar(nav, "Enter");
    expect(onAtivar).toHaveBeenCalledTimes(1);
  });

  it("Espaço: o keydown só segura (e impede a rolagem); ativa UMA vez ao soltar, mesmo com a repetição do teclado no meio", async () => {
    const { onAtivar, nav } = await montarNav();
    expect((await apertar(nav, " ")).defaultPrevented).toBe(true);
    for (let i = 0; i < 4; i += 1) await apertar(nav, " ", { repeat: true });
    expect(onAtivar).not.toHaveBeenCalled();
    await soltar(nav, " ");
    expect(onAtivar).toHaveBeenCalledTimes(1);
    await soltar(nav, " "); // um 2º keyup solto (sem keydown antes) não ativa de novo
    expect(onAtivar).toHaveBeenCalledTimes(1);
  });

  it("Espaço solto sem ter sido apertado AQUI (ex.: apertou noutro lugar e o foco chegou) não ativa; perder o foco entre o aperto e o soltar cancela", async () => {
    const { onAtivar, nav } = await montarNav();
    await soltar(nav, " ");
    expect(onAtivar).not.toHaveBeenCalled();
    await apertar(nav, " ");
    await act(async () => { nav.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); nav.dispatchEvent(new FocusEvent("blur")); });
    await soltar(nav, " ");
    expect(onAtivar).not.toHaveBeenCalled();
    await teclar(nav, " "); // e uma tecla inteira depois disso funciona normalmente
    expect(onAtivar).toHaveBeenCalledTimes(1);
  });

  it("composição: o `onKeyUp`/`onKeyDown` do chamador (Slot do Radix) rodam antes; quem já tratou (`preventDefault`) segura a ativação; sem `onAtivar` o teclado dispara o clique", async () => {
    const onKeyUp = vi.fn(); const onKeyDown = vi.fn((e: any) => { if (e.key === "Enter") e.preventDefault(); });
    const { onAtivar, nav } = await montarNav({ onKeyUp, onKeyDown });
    await teclar(nav, " ");
    expect(onKeyUp).toHaveBeenCalledTimes(1);
    expect(onAtivar).toHaveBeenCalledTimes(1);
    await teclar(nav, "Enter"); // o chamador deu preventDefault no Enter: não ativa
    expect(onAtivar).toHaveBeenCalledTimes(1);
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null;
    const onClick = vi.fn();
    const c = await montar(dentroDeLeitura(createElement(BotaoNavegacao, { onClick, "data-t": "x" } as any, "i")));
    const x = c.querySelector<HTMLElement>('[data-t="x"]')!;
    await apertar(x, " ");
    expect(onClick).not.toHaveBeenCalled();
    await soltar(x, " ");
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("M-4 — BotaoLeitura desabilitado não mostra cursor de clique nem hover (e o habilitado continua igual)", () => {
  const classes = (e: Element) => e.className.split(/\s+/).filter(Boolean);

  it("desabilitado: `cursor-not-allowed` ganha do `cursor-pointer` do Button e o mouse não 'passa por cima' (pointer-events-none, como o `disabled:` do Button); habilitado: o de sempre", async () => {
    const c = await montar(dentroDeLeitura(
      createElement(BotaoLeitura, { variant: "outline", size: "sm", onAtivar: vi.fn(), "data-t": "on" } as any, "Tentar de novo"),
      createElement(BotaoLeitura, { variant: "outline", size: "sm", onAtivar: vi.fn(), desabilitado: true, "data-t": "off" } as any, "Tentando…"),
      createElement(BotaoLeitura, { variant: "link", size: "sm", onAtivar: vi.fn(), desabilitado: true, "data-t": "off-link" } as any, "Tentando…"),
    ));
    const on = classes(c.querySelector('[data-t="on"]')!);
    expect(on).toContain("cursor-pointer");
    expect(on).toContain("pointer-events-auto");
    expect(on).not.toContain("cursor-not-allowed");
    expect(on).toContain("hover:bg-accent"); // o hover do variant outline segue valendo para quem pode clicar
    for (const t of ["off", "off-link"]) {
      const off = classes(c.querySelector(`[data-t="${t}"]`)!);
      expect(off, t).toContain("cursor-not-allowed");
      expect(off, t).not.toContain("cursor-pointer");
      expect(off, t).not.toContain("pointer-events-auto");
      expect(off, t).toContain("aria-disabled:pointer-events-none"); // o hover (de QUALQUER variant) só existe com o mouse em cima
    }
  });

  it("`BotaoNavegacao` desabilitado também deixa o `cursor-not-allowed` ganhar de um cursor vindo do className; habilitado, o className do chamador manda", async () => {
    const c = await montar(dentroDeLeitura(
      createElement(BotaoNavegacao, { className: "cursor-help", "data-t": "on" } as any, "a"),
      createElement(BotaoNavegacao, { className: "cursor-help", desabilitado: true, "data-t": "off" } as any, "b"),
    ));
    expect(classes(c.querySelector('[data-t="on"]')!)).toContain("cursor-help");
    const off = classes(c.querySelector('[data-t="off"]')!);
    expect(off).toContain("cursor-not-allowed");
    expect(off).not.toContain("cursor-help");
  });
});

describe("I-1 — nenhum <div> dentro de <p>: BotaoLeitura aceita `como=\"span\"` e os \"Tentar de novo\" que moram em parágrafo usam", () => {
  const avisosDeNesting = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => c.map(String).join(" ")).filter((m) => /cannot be a descendant of|cannot contain a nested|validateDOMNesting/i.test(m));

  it("controle do detector: um <div role=button> dentro de <p> (o jeito de ANTES) AINDA dispara o aviso de DOM nesting — é o que as asserções abaixo enxergam", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await montar(createElement("p", null, createElement(BotaoLeitura, { onAtivar: vi.fn() } as any, "Tentar de novo"))); // sem `como` = <div>
      expect(avisosDeNesting(spy).length).toBeGreaterThan(0);
    } finally { spy.mockRestore(); }
  });

  it("`BotaoLeitura como=\"span\"` renderiza <span role=button> com a cara do Button; sem `como` segue <div>", async () => {
    const c = await montar(dentroDeLeitura(
      createElement(BotaoLeitura, { como: "span", variant: "outline", onAtivar: vi.fn(), "data-t": "s" } as any, "x"),
      createElement(BotaoLeitura, { variant: "outline", onAtivar: vi.fn(), "data-t": "d" } as any, "y"),
    ));
    expect(c.querySelector('[data-t="s"]')!.tagName).toBe("SPAN");
    expect(c.querySelector('[data-t="s"]')!.getAttribute("role")).toBe("button");
    expect(c.querySelector('[data-t="s"]')!.className).toContain("border-input");
    expect(c.querySelector('[data-t="d"]')!.tagName).toBe("DIV");
  });

  it("FalhaVersaoAnterior dentro de um <p> (RevendaSetores:148 e o 'Preço anterior'): nenhum <div> no parágrafo e nenhum aviso de DOM nesting do React", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const c = await montar(createElement("p", { className: "text-xs" }, createElement(FalhaVersaoAnterior, { onTentar: vi.fn() })));
      expect(c.querySelector("p div")).toBeNull();
      const botao = c.querySelector<HTMLElement>('p [role="button"]')!;
      expect(botao.tagName).toBe("SPAN");
      expect(botao.textContent).toBe("Tentar de novo");
      expect(avisosDeNesting(spy)).toEqual([]);
    } finally { spy.mockRestore(); }
  });

  it("RevendaSetores (card de revenda, 'Preço anterior', versão anterior falhando): o 'Tentar de novo' dentro do <p> da dica é <span>, sem <div> no parágrafo e sem aviso", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const onTentar = vi.fn();
      const rv: any = {
        produtoRevenda: { id: "p1" }, produtoRevendaLoading: false,
        markupAtacadoInput: null, setMarkupAtacadoInput: noop, markupVarejoInput: null, setMarkupVarejoInput: noop,
        precoAtacadoDraft: "", setPrecoAtacadoDraft: noop, precoVarejoDraft: "", setPrecoVarejoDraft: noop,
      };
      const c = await montar(dentroDeLeitura(createElement(PrecoRevendaBloco, {
        rv, custoReal: false, piRevenda: { custo: 0, markupAplicado: 0, preco: 0, sugerido: 0 }, draft: { preco_venda: null },
        podeEditarPreco: true, podeEditarPrecoComprado: true, podeEditarAtacado: true, planBloqueado: false,
        precoAnterior: null, onPrecoAnterior: noop, versaoAnteriorErro: true, onTentarVersaoAnterior: onTentar,
      } as any)));
      const botao = c.querySelector<HTMLElement>('p [role="button"]')!;
      expect(botao, "o 'Tentar de novo' da versão anterior tem de estar dentro do <p> da dica").not.toBeNull();
      expect(botao.tagName).toBe("SPAN");
      expect(c.querySelector("p div")).toBeNull();
      await act(async () => { botao.click(); });
      expect(onTentar).toHaveBeenCalledTimes(1);
      expect(avisosDeNesting(spy)).toEqual([]);
    } finally { spy.mockRestore(); }
  });

  it("FalhaVersaoAnterior: o botão também não é <div> dentro do próprio `span[role=alert]` (conteúdo de frase)", async () => {
    const c = await montar(createElement(FalhaVersaoAnterior, { onTentar: vi.fn() }));
    expect(c.querySelector('span[role="alert"] div')).toBeNull();
  });
});

describe("m-4 — os `span role=button` que eram feitos à mão agora são BotaoNavegacao: mesmo teclado do <button> (Enter no keydown, Espaço no keyup, sem repetição)", () => {
  // só NAVEGAÇÃO/leitura: o toggle da mini explosão só abre/fecha; os dois "Tentar de novo" só relêem (refetch). Nenhum grava nada.
  const apiMini = (over: Record<string, unknown> = {}) => ({
    ativo: true, carregando: false, erro: false, tentando: false, tentarDeNovo: vi.fn(), fichaIndisponivel: false, pronta: false, semTecido1: false,
    tamanhos: [], cores: [], calcular: () => null, fontesTecido: () => ({ vinculadas: [], todas: [] }), variantesAviamento: () => [], emEstoque: () => null, ...over,
  }) as unknown as MiniApi;
  const miniBloco = (api: MiniApi, extra: Record<string, unknown> = {}) => createElement(MiniExplosaoBloco, {
    categoriaId: CAT, pathNumero: null, tentativa: tent(2), base: null, historico: false, podeEditar: true, api, onChange: noop, ...extra,
  } as any);
  const botaoComTexto = (c: HTMLElement, texto: string) => Array.from(c.querySelectorAll<HTMLElement>('[role="button"]')).find((e) => (e.textContent ?? "").trim() === texto)!;

  it("toggle da mini explosão: <div role=button> vivo sob `fieldset disabled`; o clique alterna UMA vez; Enter alterna; Espaço só ao SOLTAR; Enter segurado (repeat) não repete", async () => {
    const c = await montar(dentroDeLeitura(miniBloco(apiMini())));
    const cab = () => c.querySelector<HTMLElement>('[data-testid="peca-teste-mini"] > [role="button"]')!;
    expect(cab().tagName).toBe("DIV");
    expect(travado(cab())).toBe(false);
    expect(cab().closest("fieldset[disabled]")).not.toBeNull();
    const aberto = () => cab().getAttribute("aria-expanded");
    expect(aberto()).toBe("false");
    await act(async () => { cab().click(); });
    expect(aberto(), "o clique abre").toBe("true");
    await act(async () => { cab().click(); });
    expect(aberto(), "o clique de novo fecha (UMA alternância por clique)").toBe("false");
    await teclar(cab(), "Enter");
    expect(aberto()).toBe("true");
    await apertar(cab(), " ");
    expect(aberto(), "Espaço apertado ainda não age").toBe("true");
    await soltar(cab(), " ");
    expect(aberto(), "Espaço age ao soltar").toBe("false");
    await apertar(cab(), "Enter", { repeat: true });
    expect(aberto(), "repetição do Enter segurado não faz nada").toBe("false");
    await apertar(cab(), "Enter");
    await apertar(cab(), "Enter", { repeat: true });
    await apertar(cab(), "Enter", { repeat: true });
    expect(aberto(), "segurar o Enter alterna UMA vez").toBe("true");
  });

  it("'Tentar de novo' da mini explosão: span role=button; clique, Enter e Espaço-ao-soltar relêem UMA vez cada; repetição não; `onTentarDeNovo` do pai tem precedência", async () => {
    const tentarDeNovo = vi.fn();
    let c = await montar(dentroDeLeitura(miniBloco(apiMini({ erro: true, tentarDeNovo }), { abertoInicial: true })));
    const b = () => botaoComTexto(c, "Tentar de novo");
    expect(b().tagName).toBe("SPAN");
    expect(travado(b())).toBe(false);
    expect(b().getAttribute("aria-disabled")).toBeNull();
    await act(async () => { b().click(); });
    expect(tentarDeNovo).toHaveBeenCalledTimes(1);
    await teclar(b(), "Enter");
    expect(tentarDeNovo).toHaveBeenCalledTimes(2);
    await apertar(b(), " ");
    expect(tentarDeNovo, "Espaço apertado ainda não age").toHaveBeenCalledTimes(2);
    await soltar(b(), " ");
    expect(tentarDeNovo, "Espaço age ao soltar").toHaveBeenCalledTimes(3);
    await apertar(b(), "Enter", { repeat: true });
    expect(tentarDeNovo, "repetição não relê").toHaveBeenCalledTimes(3);
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null;
    // o pai (Peça Teste) passa o próprio `onTentarDeNovo`: é ele que roda, não o do `api`
    const doPai = vi.fn();
    const outro = vi.fn();
    c = await montar(dentroDeLeitura(miniBloco(apiMini({ erro: true, tentarDeNovo: outro }), { abertoInicial: true, onTentarDeNovo: doPai })));
    await teclar(b(), "Enter");
    expect(doPai).toHaveBeenCalledTimes(1);
    expect(outro).not.toHaveBeenCalled();
  });

  it("'Tentando…' da mini explosão (releitura em andamento): aria-disabled, fora da tabulação, e nem o clique nem as teclas chamam nada", async () => {
    const tentarDeNovo = vi.fn();
    const c = await montar(dentroDeLeitura(miniBloco(apiMini({ erro: true, tentando: true, tentarDeNovo }), { abertoInicial: true })));
    const b = botaoComTexto(c, "Tentando…");
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.tabIndex).toBe(-1);
    expect(b.className).toContain("pointer-events-none");
    await act(async () => { b.click(); });
    await teclar(b, "Enter");
    await teclar(b, " ");
    expect(tentarDeNovo).not.toHaveBeenCalled();
  });

  it("'Tentar de novo' da seção Peça Teste (1ª carga falhou): span role=button vivo sob `fieldset disabled`; clique, Enter e Espaço-ao-soltar relêem UMA vez cada; repetição não", async () => {
    const onTentarDeNovo = vi.fn();
    const c = await montar(dentroDeLeitura(createElement(PecaTesteSecao, {
      numero: 12, estado: null, base: null, somenteLeitura: true, erro: true, onTentarDeNovo,
      onEditarAtual: noop, onAprovar: noop, onDesfazer: noop, onReprovar: noop, onTrocarFornecedor: noop, onAdicionarTrilha: noop,
      onCorrigir: noop, onExcluir: noop, onMudarDecisao: noop, onEditarMini: noop, onEditarMiniTentativa: noop,
    } as any)));
    await act(async () => { c.querySelector<HTMLElement>('[data-secao="peca_teste"] [aria-expanded]')!.click(); });
    const b = () => botaoComTexto(c, "Tentar de novo");
    expect(b().tagName).toBe("SPAN");
    expect(travado(b())).toBe(false);
    expect(b().closest("fieldset[disabled]")).not.toBeNull();
    await act(async () => { b().click(); });
    expect(onTentarDeNovo).toHaveBeenCalledTimes(1);
    await teclar(b(), "Enter");
    expect(onTentarDeNovo).toHaveBeenCalledTimes(2);
    await apertar(b(), " ");
    expect(onTentarDeNovo, "Espaço apertado ainda não age").toHaveBeenCalledTimes(2);
    await soltar(b(), " ");
    expect(onTentarDeNovo, "Espaço age ao soltar").toHaveBeenCalledTimes(3);
    await apertar(b(), "Enter", { repeat: true });
    expect(onTentarDeNovo, "repetição não relê").toHaveBeenCalledTimes(3);
  });

  it("fonte: nenhum `role=\"button\"` artesanal sobrou na mini explosão nem na seção Peça Teste (todos passam por BotaoNavegacao)", () => {
    for (const rel of ["src/components/planejamento/planejamento-detail/MiniExplosaoBloco.tsx", "src/components/planejamento/planejamento-detail/PecaTesteSecao.tsx"]) {
      expect(semComentarios(ler(rel)), rel).not.toMatch(/role="button"/);
    }
    expect(semComentarios(ler("src/components/planejamento/planejamento-detail/MiniExplosaoBloco.tsx"))).toMatch(/import \{ BotaoNavegacao \} from "@\/components\/shared\/leitura-navegavel";/);
  });
});

// ── fiação (fonte) ───────────────────────────────────────────────────────────────────────────────────────────────
describe("fiação no Sheet do Planejamento (fonte)", () => {
  const PD = ler("src/components/planejamento/PlanejamentoDetail.tsx");

  it("os dois acordeões do Sheet (`Secao` e `SecaoBom`) usam o MESMO cabeçalho `CabecalhoSecao`, que é `BotaoNavegacao` — nenhum <button> de cabeçalho", () => {
    const campos = ler("src/components/planejamento/planejamento-detail/campos.tsx");
    const bom = ler("src/components/planejamento/planejamento-detail/ficha/secoes/SecaoBom.tsx");
    const cab = ler("src/components/planejamento/planejamento-detail/CabecalhoSecao.tsx");
    expect(campos).toContain("<CabecalhoSecao aberto={open}");
    expect(bom).toContain("<CabecalhoSecao aberto={open}");
    for (const fonte of [campos, bom]) expect(semComentarios(fonte)).not.toMatch(/<button[^>]*\baria-expanded/);
    expect(cab).toContain("<BotaoNavegacao");
    expect(semComentarios(cab)).not.toMatch(/<button[\s>]/);
    expect(ler("src/components/shared/leitura-navegavel.tsx")).toMatch(/role="button"[\s\S]*pointer-events-auto/);
  });

  it("o Sheet usa `SheetContentNavegavel` (o fieldset do SheetContent não cobre o Sheet inteiro) e nenhum `SheetContent` puro sobrou no detalhe", () => {
    expect(PD).toMatch(/import \{[^}]*\bSheetContentNavegavel\b[^}]*\} from "@\/components\/shared\/leitura-navegavel";/); // (+ `BotaoNavegacao`, desde o M-7)
    expect(PD).toMatch(/<SheetContentNavegavel\s+somenteLeitura=\{perm\.sheetSomenteLeitura && !podeEditarPT\}/);
    expect(PD).not.toMatch(/<SheetContent[\s>]/);
  });

  it("o ⋯ (MenuMaisAcoes) fica ENTRE os dois fieldsets do rodapé — fora de ambos; Voltar antes e Salvar depois; Importar exige `!sheetSomenteLeitura`", () => {
    const iAcoes = PD.indexOf('data-testid="sheet-rodape-acoes"');
    const iFimAcoes = PD.indexOf("</fieldset>", iAcoes);
    const iMenu = PD.indexOf("<MenuMaisAcoes");
    const iEnviar = PD.indexOf('data-testid="sheet-rodape-acoes-enviar"');
    const iFimEnviar = PD.indexOf("</fieldset>", iEnviar);
    expect(PD.split("<MenuMaisAcoes").length - 1).toBe(1);
    expect(iAcoes).toBeGreaterThan(PD.indexOf('aria-label="Voltar"'));
    expect(iMenu).toBeGreaterThan(iFimAcoes);
    expect(iMenu).toBeLessThan(iEnviar);
    expect(PD.indexOf('aria-label="Salvar"')).toBeGreaterThan(iFimEnviar);
    expect(PD).toContain("onImportar={!perm.sheetSomenteLeitura && ficha.podeEditar && !isComprado ?");
    expect(PD).toContain("onDuplicar={perm.podeAcoesPlanejamento ? handleDuplicate : undefined}");
    expect(PD).toContain("onCancelarOrdem={perm.podeAcoesPlanejamento && enviada && !enviadoCad ?");
    // as duas metades seguem a MESMA trava (e o `pointer-events-none` do perfil "só Peça Teste") das ações de sempre
    expect(PD).toMatch(/<fieldset disabled=\{perm\.sheetSomenteLeitura\} className=\{cn\("contents", barraPonteiroFora\)\} data-testid="sheet-rodape-acoes-enviar">/);
  });

  it("RODADA 2: Ajuda, \"i\", \"Tentar de novo\" e histórico da PT usam BotaoNavegacao/BotaoLeitura (nenhum <button>); o fieldset no-op da Ajuda saiu; a mini explosão também (m-4)", () => {
    const sem = (rel: string) => semComentarios(ler(rel));
    expect(sem("src/components/shared/manual/AjudaContextual.tsx")).toContain("<BotaoLeitura");
    expect(sem("src/components/shared/manual/AjudaContextual.tsx")).toMatch(/<BotaoLeitura\s+como="span"/); // M-5: mora no <h2> do DialogTitle — `div` ali é bloco em título
    expect(sem("src/components/shared/manual/AjudaContextual.tsx")).not.toMatch(/<Button[\s>]/);
    for (const rel of ["src/components/shared/InfoHover.tsx", "src/components/shared/CondicaoInfo.tsx"]) {
      expect(sem(rel), rel).toContain("<BotaoNavegacao");
      expect(sem(rel), rel).not.toMatch(/<button[\s>]/);
    }
    expect(sem("src/components/shared/FalhaVersaoAnterior.tsx")).toContain("<BotaoLeitura");
    expect(sem("src/components/planejamento/planejamento-detail/ColecaoCampos.tsx")).toMatch(/<BotaoNavegacao[\s\S]{0,120}Tentar de novo<\/BotaoNavegacao>/);
    for (const rel of ["src/components/planejamento/planejamento-detail/ShootingPorCorSecao.tsx", "src/components/planejamento/planejamento-detail/FotoPorCorSecao.tsx",
      "src/components/planejamento/planejamento-detail/ficha/GradeComparativoBloco.tsx"]) {
      expect(sem(rel), rel).toMatch(/<BotaoLeitura[\s\S]{0,200}Tentar de novo/);
      expect(sem(rel), rel).not.toMatch(/<Button[\s\S]{0,200}Tentar de novo/);
    }
    expect(sem("src/components/planejamento/ProdutoRelacionadoSetor.tsx")).toContain("<BotaoNavegacao");
    expect(sem("src/components/planejamento/planejamento-detail/PecaTesteSecao.tsx")).toMatch(/<CollapsibleTrigger asChild>\s*<BotaoNavegacao/);
    expect(sem("src/components/shared/ImagePreview.tsx")).toContain("pointer-events-auto");
    // o wrapper no-op `<fieldset disabled={false}>` em volta da Ajuda saiu do cabeçalho do Sheet
    expect(PD).not.toMatch(/<fieldset disabled=\{false\}[^>]*>\s*<AjudaContextual/);
    expect(PD).toContain('<AjudaContextual pageKey="criacao_planejamento" />');
    // a mini explosão (toggle só de VER): BotaoNavegacao desde o m-4 (antes um div role=button feito à mão, com o Espaço no keydown) — e sem `onAtivar` (o Slot já alterna no clique)
    const mini = sem("src/components/planejamento/planejamento-detail/MiniExplosaoBloco.tsx");
    expect(mini).toMatch(/<CollapsibleTrigger asChild>\s*<BotaoNavegacao\s+className=/);
    expect(mini).not.toMatch(/<CollapsibleTrigger asChild>\s*<BotaoNavegacao[^>]*onAtivar/);
  });

  it("RODADA 3 — M-7: os links do 'Para enviar, falta…' (mobile no corpo e desktop no rodapé) são `BotaoNavegacao como=\"span\"` — nenhum <button> morto para quem só VÊ; o bloco do mobile ganhou o data-testid da varredura", () => {
    const sem = semComentarios(PD);
    expect(sem).not.toMatch(/<button[^>]*onClick=\{\(\) => abrirSecao/);
    expect(sem.match(/<BotaoNavegacao como="span" className="[^"]*" onAtivar=\{\(\) => abrirSecao\(p\.secao as string\)\}>\{p\.label\}<\/BotaoNavegacao>/g) ?? []).toHaveLength(2);
    expect(PD).toContain('data-testid="para-enviar-falta"');
    expect(PD).toContain('data-testid="para-enviar-falta-mobile"');
    expect(PD).toContain('import { BotaoNavegacao, SheetContentNavegavel } from "@/components/shared/leitura-navegavel";');
  });

  it("RODADA 3 — I-1: os 'Tentar de novo' que moram em <p>/<span> (FalhaVersaoAnterior e o comparativo da grade) usam `como=\"span\"`", () => {
    expect(semComentarios(ler("src/components/shared/FalhaVersaoAnterior.tsx"))).toMatch(/<BotaoLeitura\s+como="span"/);
    expect(semComentarios(ler("src/components/planejamento/planejamento-detail/ficha/GradeComparativoBloco.tsx"))).toMatch(/<BotaoLeitura como="span"[\s\S]{0,160}"Tentar de novo"\}/);
  });

  it("a seção Peça Teste ganha a rede `fieldset disabled={sheetSomenteLeitura && !podeEditarPT}` (a MESMA condição do fieldset que o SheetContent tinha), e o 'Tentar de novo' do card/da distribuição ficam FORA de qualquer fieldset de leitura", () => {
    expect(PD).toMatch(/<fieldset disabled=\{perm\.sheetSomenteLeitura && !podeEditarPT\} className="contents" data-testid="sheet-peca-teste-leitor">\s*<PecaTesteSecao/);
    const iCorpo = PD.indexOf("<fieldset disabled={salvandoNovo}");
    const iGrupoA = PD.indexOf('data-testid="sheet-grupo-antes-peca-teste"');
    for (const marca of ["refetchModelo()", "<AvisoDistribuicao d={ficha.distribuicao} />"]) {
      const i = PD.indexOf(marca);
      expect(i, marca).toBeGreaterThan(-1);
      // nenhum `<fieldset disabled={perm.sheetSomenteLeitura}…` ABERTO entre o início do corpo e o botão
      expect(PD.slice(iCorpo, i), marca).not.toContain("<fieldset disabled={perm.sheetSomenteLeitura}");
      expect(i, marca).toBeLessThan(iGrupoA);
    }
  });
});
