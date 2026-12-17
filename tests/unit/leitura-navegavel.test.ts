// @vitest-environment happy-dom
// C-056 / C-057 — o MECANISMO reutilizável de "somente leitura que navega" (`src/components/shared/leitura-navegavel.tsx`) e a fiação dele no Sheet do Planejamento.
// O render do Sheet INTEIRO (leitor / editor / só Peça Teste) está em `_fix_hidratacao/planejamento-leitor-navega.test.ts`; aqui:
//   · `BotaoNavegacao` dentro de um `fieldset disabled`: clica, Enter/Espaço — e um `<button>` ao lado, no mesmo fieldset, continua morto (é o que o torna necessário);
//   · `SheetContentNavegavel`: o fieldset do SheetContent fica livre, mas quem renderiza dentro continua lendo "somente leitura" (`useReadOnly`) — o `SheetContent` puro trava tudo;
//   · a seção "Peça Teste" para quem só VÊ: cabeçalho abre, e NADA de escrita habilitado sob a rede (`fieldset disabled`) que o Sheet repõe em volta dela;
//   · RODADA 2: `BotaoNavegacao` como `span` + composição com o Radix (o "i" do `InfoHover`/`CondicaoInfo`), `BotaoLeitura` (os "Tentar de novo"), o histórico da Peça Teste e o
//     zoom da miniatura, tudo DENTRO de `fieldset disabled`;
//   · asserções de FONTE na fiação (o ⋯ fora dos fieldsets das ações, o cabeçalho único, o cabeçalho sem <button>).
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
import { ImagePreview } from "@/components/shared/ImagePreview";
import { ReadOnlyScope, useReadOnly } from "@/components/RequirePermission";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { PecaTesteSecao } from "@/components/planejamento/planejamento-detail/PecaTesteSecao";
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
    const tecla = (key: string) => { const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }); nav.dispatchEvent(ev); return ev; };
    await act(async () => { expect(tecla("Enter").defaultPrevented).toBe(true); });
    await act(async () => { expect(tecla(" ").defaultPrevented).toBe(true); }); // o Espaço não rola a página
    await act(async () => { tecla("a"); });
    expect(onAtivar).toHaveBeenCalledTimes(3);
  });

  it("tecla vinda de um controle FILHO não alterna (só a do próprio elemento); `desabilitado` ignora clique e teclas e sai da ordem de tabulação", async () => {
    const onAtivar = vi.fn();
    const c = await montar(createElement(BotaoNavegacao, { onAtivar, "data-t": "nav" } as any, createElement("input", { "data-t": "filho" })));
    const filho = c.querySelector<HTMLElement>('[data-t="filho"]')!;
    await act(async () => { filho.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(onAtivar).not.toHaveBeenCalled();
    await act(async () => root!.unmount());
    root = null; el!.remove(); el = null;
    const c2 = await montar(createElement(BotaoNavegacao, { onAtivar, desabilitado: true, "data-t": "nav" } as any, "Seção"));
    const nav = c2.querySelector<HTMLElement>('[data-t="nav"]')!;
    expect(nav.tabIndex).toBe(-1);
    expect(nav.getAttribute("aria-disabled")).toBe("true");
    await act(async () => { nav.click(); nav.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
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
const tecla = async (e: Element, key: string) => { await act(async () => { e.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); };

describe("BotaoNavegacao como span / compondo com onClick (Radix Slot) e BotaoLeitura", () => {
  it("`como=\"span\"` + só `onClick`: o clique e o Enter/Espaço chamam o onClick (o teclado dispara o clique, como o <button>); span não é form-control", async () => {
    const onClick = vi.fn();
    const c = await montar(dentroDeLeitura(createElement(BotaoNavegacao, { como: "span", onClick, "data-t": "x" } as any, "i")));
    const x = c.querySelector<HTMLElement>('[data-t="x"]')!;
    expect(x.tagName).toBe("SPAN");
    expect(travado(x)).toBe(false);
    await act(async () => { x.click(); });
    await tecla(x, "Enter");
    await tecla(x, " ");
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
    await tecla(b, "Enter");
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
    await tecla(i, "Enter");
    expect(document.body.textContent).toContain("Explicação do campo X");
    await tecla(i, "Enter");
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
    expect(b.tagName).toBe("DIV");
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
    expect(PD).toContain('import { SheetContentNavegavel } from "@/components/shared/leitura-navegavel";');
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

  it("RODADA 2: Ajuda, \"i\", \"Tentar de novo\" e histórico da PT usam BotaoNavegacao/BotaoLeitura (nenhum <button>); o fieldset no-op da Ajuda saiu; a mini explosão já era div role=button", () => {
    const sem = (rel: string) => semComentarios(ler(rel));
    expect(sem("src/components/shared/manual/AjudaContextual.tsx")).toContain("<BotaoLeitura");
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
    // a mini explosão (toggle só de VER) já nasceu como div role=button — não é <button>
    const mini = sem("src/components/planejamento/planejamento-detail/MiniExplosaoBloco.tsx");
    expect(mini).toMatch(/<CollapsibleTrigger asChild>\s*<div\s+role="button"/);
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
