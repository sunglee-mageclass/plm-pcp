// @vitest-environment happy-dom
// LOSS do tecido no Plan. Tecido — telas:
//   T4: o hover "já cortado (baixado) X m" do Modo Plano (render real da `TabelaVariantes`, Radix Tooltip de verdade) e a presença da mesma linha no Resumo e no Drawer
//       (a conta pura está em plan-tecido-loss.test.ts: `linhaResumoAoVivo`/`estoqueDoArtigo`).
//   T5: o campo "perda %" da vaga no `MaterialBlock` (2ª linha própria; editável com e sem card, trava só com `readOnly`, clamp 0..100, caminho colab), o chip "CORTADO · X m" e os metros por cor com perda / pela
//       enviada, e O1 — a cadeia inteira do OPVC1596 até o Modo Plano (sem o fantasma de 88,2 m).
// Padrão do projeto (createElement + act, sem Testing Library): ver oc-tecido-entrada-campo.test.ts.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { modelosReaisDe } from "@/lib/plan-tecido/modelos-reais";
import { semearComModelos } from "@/lib/plan-tecido/engine";
import { necVivoPorVariante } from "@/lib/plan-tecido/calc";
import { materiaisDoSlot, cardsParaSalvar } from "@/lib/plan-tecido/salvar-cards";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";
import { OPVC1596_CORES, OPVC1596_ENVIADA_TOTAL, OPVC1596_PLANO_COM_PERDA_TOTAL, cadOpvc, linhaModeloOpvc1596 } from "../fixtures/loss-opvc1596";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix (Tooltip/Popper) usa ResizeObserver/scrollIntoView, que o happy-dom não traz.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

// O módulo da tela importa o cliente do Supabase e filhos pesados. O `MaterialBlock` lê o cadastro por react-query (artigos, cores): o mock devolve sempre "nada" (data: []), sem rede
// (mesmo mock de plan-tecido-sobra.test.ts); a tabela do resumo (`TabelaVariantes`) não consulta nada.
vi.mock("@/integrations/supabase/client", () => {
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : () => cadeia),
    apply: () => cadeia,
  });
  return { supabase: { from: () => cadeia, rpc: () => cadeia } };
});

const { TabelaVariantes, agruparPorFornecedor } = await import("@/components/plan-tecido/ModoPlanoView");
const { MaterialBlock } = await import("@/components/plan-tecido/MaterialBlock");
import type { PreviaCoberturaRpc } from "@/components/plan-tecido/FazerPedidoWizard";

const lerFonte = (rel: string) => readFileSync(resolve(__dirname, "../../", rel), "utf8");

let host: HTMLElement | null = null;
let root: Root | null = null;
afterEach(() => {
  if (root) act(() => { root!.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

/** Uma linha da cobertura da prévia (RESORT 27): cor Azul, estoque real 100 m, nada a chegar. */
const linhaCob = (extra: Partial<PreviaCoberturaRpc> = {}): PreviaCoberturaRpc & { fornecedor: string } => ({
  artigo_id: "a1", artigo_nome: "Jersey", variante_tecido_id: "v1", label: "Azul - Royal", nec_m: 432, estoque_m: 100, deficit_m: 44,
  recebido_m: 100, prev_receb_m: 0, fisico_m: 100, reserva_outras_m: 0, fornecedor: "Malharia X", ...extra,
});

async function montar(cob: PreviaCoberturaRpc & { fornecedor: string }) {
  // PLAN ao vivo = 432 (a enviada do card cortado, bruta); cobertura completa (`rascunhoCompleto`)
  const grupos = agruparPorFornecedor([cob], new Map([["v1", 432]]), true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(TabelaVariantes, { grupos })); });
  return { grupos };
}
const infoEstoque = () => document.querySelector('[role="button"][aria-label="Detalhe do estoque da variante"]') as HTMLElement | null;
const abrirHover = async () => {
  await act(async () => { infoEstoque()!.click(); }); // sem pointerdown = clique do teclado: alterna o `open` do InfoHover
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
};
const celulaCompr = () => Array.from(document.querySelectorAll("span")).find((s) => s.className.includes("tabular-nums") && s.getAttribute("title")?.includes("já cortado"));

describe("Modo Plano — hover 'já cortado (baixado)' (LOSS T4)", () => {
  it("faixa com cortado_baixado_m 288: Plan 432 (bruto), Compr 44 (432 − 288 = 144 em aberto − 100 de estoque) e o hover mostra 'já cortado (baixado) 288 m'", async () => {
    const { grupos } = await montar(linhaCob({ cortado_baixado_m: 288, cortado_credito_m: 0 }));
    const item = grupos[0].itens[0];
    expect([item.plan, item.est, item.sob, item.compr, item.cortado]).toEqual([432, 100, 0, 44, 288]);
    expect(infoEstoque()).not.toBeNull();
    await abrirHover();
    expect(document.body.textContent).toContain("já cortado (baixado) 288 m");
    // o hover do Compr (title) diz o mesmo e a coluna mostra 44
    expect(celulaCompr()?.getAttribute("title")).toContain("já cortado (baixado) 288 m");
    expect(celulaCompr()?.textContent).toBe("44");
  });

  it("sem a chave (prévia de servidor antigo): a conta de hoje (Compr 332) e NENHUM texto 'já cortado'", async () => {
    const { grupos } = await montar(linhaCob());
    const item = grupos[0].itens[0];
    expect([item.plan, item.compr, item.cortado]).toEqual([432, 332, 0]);
    await abrirHover();
    expect(document.body.textContent).toContain("Disponível (real)"); // o hover abriu...
    expect(document.body.textContent).not.toContain("já cortado");     // ...e não tem a linha nova
    expect(celulaCompr()).toBeUndefined();
  });

  it("cortado_baixado_m 0 também não mostra a linha", async () => {
    await montar(linhaCob({ cortado_baixado_m: 0 }));
    await abrirHover();
    expect(document.body.textContent).not.toContain("já cortado");
  });
});

describe("Resumo e Drawer — a mesma linha no hover (fonte)", () => {
  it("ResumoPanel soma `cortadoBaixado` do estoqueDoArtigo e mostra 'já cortado (baixado)' no hover do estoque, só quando > 0", () => {
    const f = lerFonte("src/components/plan-tecido/ResumoPanel.tsx");
    expect(f).toContain("cortadoBaixado: a.cortadoBaixado + e.cortadoBaixado");
    expect(f).toMatch(/est\.cortadoBaixado > 0 && <div>\{`já cortado \(baixado\) \$\{nMet\(est\.cortadoBaixado\)\} m`\}/);
  });
  it("PlanTecidoDrawer lê `cortado_baixado_m` da cobertura e põe 'já cortado (baixado)' no hover do 'A comprar', só quando > 0", () => {
    const f = lerFonte("src/components/plan-tecido/PlanTecidoDrawer.tsx");
    expect(f).toContain("cortadoBaixado: Number(r.cortado_baixado_m) || 0");
    expect(f).toMatch(/\(v\.cortadoBaixado \?\? 0\) > 0 \? `já cortado \(baixado\) \$\{nMet\(v\.cortadoBaixado \?\? 0\)\} m/);
  });
});


// ─────────────────────────────────────────── T5: o campo "perda %", o chip CORTADO e os metros por cor (MaterialBlock) ───────────────────────────────────────────
const cor = (id: string, nome: string, grade: number, o: Partial<PtVariante> = {}): PtVariante => ({
  variante_tecido_id: id, cor_id: `c-${id}`, cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: grade, label: nome, cor_nome: nome, ...o,
});
const material = (variantes: PtVariante[], o: Partial<PtMaterial> = {}): PtMaterial =>
  ({ id: "mat-1", artigo_id: "art1", tipo: "tecido", numero: 1, consumo: 2.5, loss_percent: 5, ordem: 0, variantes, ...o }) as PtMaterial;

let bloco: { root: Root; host: HTMLElement } | null = null;
afterEach(() => {
  if (bloco) { act(() => { bloco!.root.unmount(); }); bloco.host.remove(); bloco = null; }
});
async function montarBloco(m: PtMaterial, extra: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  bloco = { root, host };
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(MaterialBlock, { material: m, onChange, onRemove: () => {}, comCard: false, ...extra } as any)));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { host, onChange };
}
const campoPerda = (host: HTMLElement) => host.querySelector('input[data-colab-path^="pt-loss:"]') as HTMLInputElement | null;
const digitar = async (el: HTMLInputElement, v: string) => {
  await act(async () => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const linhaDaCor = (host: HTMLElement, nome: string) => Array.from(host.querySelectorAll("div.border-t")).find((d) => d.querySelector("span.block.truncate")?.textContent === nome) as HTMLElement | undefined;
const metrosDa = (linha: HTMLElement | undefined) => linha?.querySelector("span.tabular-nums span.w-12.text-right")?.textContent;
const chipDa = (linha: HTMLElement | undefined) => Array.from(linha?.querySelectorAll("span") ?? []).find((s) => s.textContent?.startsWith("CORTADO"))?.textContent ?? null;

describe("MaterialBlock — campo 'perda %' da vaga (LOSS T5) [RF-4]", () => {
  it("vaga SEM card: campo editável, caminho colab `pt-loss:<id>` (o do material), valor da perda; sem `title` de bloqueio", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)]), { comCard: false });
    const el = campoPerda(host)!;
    expect(el).not.toBeNull();
    expect(el.disabled).toBe(false);
    expect(el.getAttribute("data-colab-path")).toBe("pt-loss:mat-1");
    expect(el.value).toBe("5,00");
    expect(el.getAttribute("title")).toBeNull();
    // dono 18/dez: rótulo "% Loss" como no resto do sistema, em linha PRÓPRIA (basis-full) que não quebra — nada de "%" solto depois do campo
    const linha = el.closest("div")!;
    expect(linha.textContent).toContain("% Loss");
    expect(linha.textContent).not.toContain("consumo");
    expect(linha.className).toContain("basis-full");
    expect(linha.className).toContain("whitespace-nowrap");
    expect(host.textContent).not.toContain("perda");
  });

  it("o caminho cai em `tipo#numero` quando o material ainda não tem id (vaga recém-criada)", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)], { id: undefined, tipo: "forro", numero: 2 }), { comCard: false });
    expect(campoPerda(host)!.getAttribute("data-colab-path")).toBe("pt-loss:forro#2");
  });

  it("[RF-4] digitar 150 → o material sai com 100; -3 → 0; vazio → 0; texto inválido é ignorado; 5,5 → 5.5 — sempre `clampLoss`, o resto do material intacto", async () => {
    const { host, onChange } = await montarBloco(material([cor("v1", "Azul", 80)]), { comCard: false });
    const el = campoPerda(host)!;
    const ultimo = () => onChange.mock.calls.at(-1)![0] as PtMaterial;
    await digitar(el, "150");
    expect(ultimo().loss_percent).toBe(100);
    await digitar(el, "-3");
    expect(ultimo().loss_percent).toBe(0);
    await digitar(el, "");
    expect(ultimo().loss_percent).toBe(0);
    await digitar(el, "5,5");
    expect(ultimo().loss_percent).toBe(5.5);
    const antes = onChange.mock.calls.length;
    await digitar(el, "abc");
    expect(onChange.mock.calls.length).toBe(antes); // o NumberInput nem repassa texto que não é número
    expect(ultimo()).toMatchObject({ id: "mat-1", consumo: 2.5, artigo_id: "art1" });
  });

  it("[RF-4] 2 casas como o `numeric(5,2)` do banco: digitar 5,555 → o material sai com 5.56 (e 5,554 → 5.55)", async () => {
    const { host, onChange } = await montarBloco(material([cor("v1", "Azul", 80)]), { comCard: false });
    const el = campoPerda(host)!;
    await digitar(el, "5,555");
    expect((onChange.mock.calls.at(-1)![0] as PtMaterial).loss_percent).toBe(5.56);
    await digitar(el, "5,554");
    expect((onChange.mock.calls.at(-1)![0] as PtMaterial).loss_percent).toBe(5.55);
  });

  it("[RF-4] do campo ao payload do Salvar: o que o campo entrega ao estado é o que `materiaisDoSlot`/`cardsParaSalvar` mandam (150 → 100; -3 → 0; 5,555 → 5.56) — se o clamp sair do campo, este teste cai", async () => {
    let atual: PtMaterial = material([cor("v1", "Azul", 80)], { loss_percent: 5 });
    const onChange = (n: PtMaterial) => { atual = n; };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    bloco = { root, host };
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client: qc }, createElement(MaterialBlock, { material: atual, onChange, onRemove: () => {}, comCard: false } as any)));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const el = campoPerda(host)!;
    const slotCom = (m: PtMaterial): PtSlot => ({ id: "s1", modelo_id: "m1", materiais: [m] }) as PtSlot;
    const arvoreDe1 = (sl: PtSlot): PtArvore => ({ colecao_id: "c", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots: [sl] }] }] });
    for (const [digitado, esperado] of [["150", 100], ["-3", 0], ["5,555", 5.56]] as const) {
      await digitar(el, digitado);
      expect(materiaisDoSlot(slotCom(atual), false)[0].loss_percent, `materiaisDoSlot ← ${digitado}`).toBe(esperado);
      const [c] = cardsParaSalvar(arvoreDe1(slotCom(atual)), new Set(["s1"]), () => null, false, new Set());
      expect(c.materiais[0].loss_percent, `_cards ← ${digitado}`).toBe(esperado);
    }
  });

  it("vaga COM card: EDITÁVEL como o consumo (dono 18/dez) e o valor digitado sai no material", async () => {
    const { host, onChange } = await montarBloco(material([cor("v1", "Azul", 80)]), { comCard: true });
    const el = campoPerda(host)!;
    expect(el.disabled).toBe(false);
    expect(el.getAttribute("title")).toBeNull();
    expect(el.getAttribute("data-colab-path")).toBe("pt-loss:mat-1");
    await digitar(el, "8");
    expect((onChange.mock.calls.at(-1)![0] as PtMaterial).loss_percent).toBe(8);
  });

  it("card com CAD preenchido: continua editável, e o hover avisa que o % Loss CAD vale ao salvar o CAD", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)], { consumo_cad: 2.5 }), { comCard: true });
    expect(campoPerda(host)!.disabled).toBe(false);
    expect(campoPerda(host)!.getAttribute("title")).toBe("Este produto tem CAD: ao salvar o CAD, vale o % Loss CAD");
  });

  it("card travado (readOnly: lançado / na Explosão / custo fechado): o % Loss trava junto com o consumo", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)]), { comCard: true, readOnly: true });
    expect(campoPerda(host)!.disabled).toBe(true);
    expect((host.querySelector('input[data-colab-path^="pt-consumo:"]') as HTMLInputElement).disabled).toBe(true);
  });

  it("vaga SEM card mas só leitura (permissão): travado, sem o aviso do card", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)]), { comCard: false, readOnly: true });
    const el = campoPerda(host)!;
    expect(el.disabled).toBe(true);
    expect(el.getAttribute("title")).toBeNull();
  });

  it("mobile e tema: o campo leva `max-md:h-11 max-md:text-base` (alvo de toque, como o consumo) e só tokens do tema (nada de cor fixa)", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)]));
    const el = campoPerda(host)!;
    expect(el.className).toContain("max-md:h-11");
    expect(el.className).toContain("max-md:text-base");
    expect(el.className).toMatch(/h-7 w-16 text-right/);
  });
});

describe("MaterialBlock — metros por cor com perda e chip 'CORTADO · X m' (LOSS T5, O1b)", () => {
  it("cor SEM enviada (card aberto): metros = consumo × (1 + perda) × grade × multiplicador (2,5 × 1,05 × 80 = 210), sem chip — não mais consumo × grade (200)", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80)]));
    expect(metrosDa(linhaDaCor(host, "Azul"))).toBe("210");
    expect(chipDa(linhaDaCor(host, "Azul"))).toBeNull();
  });

  it("o multiplicador da cor entra na conta (a metragem e o cabeçalho do card passam a ser a mesma conta — `metrosDaVariante`)", async () => {
    const { host } = await montarBloco(material([cor("v1", "Azul", 80, { multiplicador: 2 })], { loss_percent: 0 }));
    expect(metrosDa(linhaDaCor(host, "Azul"))).toBe("400");
  });

  it("cor com enviada 127,8: chip 'CORTADO · 127,8 m' e metros 127,8 (a enviada, não 210); com 0: 'CORTADO · 0 m' e 0; cor null: sem chip e a conta do plano", async () => {
    const { host } = await montarBloco(material([
      cor("v1", "Azul", 80, { metragem_enviada: 127.8, ordem: 1 }),
      cor("v2", "Preto", 80, { metragem_enviada: 0, ordem: 2 }),
      cor("v3", "Verde", 80, { metragem_enviada: null, ordem: 3 }),
    ]));
    expect(chipDa(linhaDaCor(host, "Azul"))).toBe("CORTADO · 127,8 m");
    expect(metrosDa(linhaDaCor(host, "Azul"))).toBe("127,8");
    expect(chipDa(linhaDaCor(host, "Preto"))).toBe("CORTADO · 0 m");
    expect(metrosDa(linhaDaCor(host, "Preto"))).toBe("0");
    expect(chipDa(linhaDaCor(host, "Verde"))).toBeNull();
    expect(metrosDa(linhaDaCor(host, "Verde"))).toBe("210");
  });

  it("a cor 'do grupo' (fantasma do Modo Plano, vinda de OUTRO card) não ganha o chip nem metros — mesmo carregando a enviada do outro card", async () => {
    const { host } = await montarBloco(
      material([cor("v1", "Azul", 80)]),
      { variantesGrupo: [cor("v1", "Azul", 80), cor("v9", "Dourado", 50, { metragem_enviada: 99 })] },
    );
    expect(linhaDaCor(host, "Dourado")).toBeDefined();
    expect(chipDa(linhaDaCor(host, "Dourado"))).toBeNull();
    expect(metrosDa(linhaDaCor(host, "Dourado"))).toBe("0");
  });

  it("consumo 0 num card cortado com enviada: o aviso 'consumo não preenchido — conta 0 m' NÃO aparece (a cor conta pela enviada); sem enviada, aparece como sempre", async () => {
    const cortado = await montarBloco(material([cor("v1", "Azul", 80, { metragem_enviada: 127.8 })], { consumo: 0 }));
    expect(cortado.host.textContent).not.toContain("consumo não preenchido");
    act(() => { bloco!.root.unmount(); }); bloco!.host.remove(); bloco = null;
    const aberto = await montarBloco(material([cor("v1", "Azul", 80)], { consumo: 0 }));
    expect(aberto.host.textContent).toContain("consumo não preenchido");
  });
});

// ─────────────────────────────────────────── O1 (revisão da T4): a enviada chega ao Modo Plano — OPVC1596 sem o "em aberto" fantasma de 88,2 m ───────────────────────────────────────────
describe("O1 — a metragem enviada chega ao Modo Plano (OPVC1596)", () => {
  const linhasCobertura = (): (PreviaCoberturaRpc & { fornecedor: string })[] =>
    OPVC1596_CORES.map(([id, cor, , env]) => ({
      artigo_id: "art1", artigo_nome: "CREPE", variante_tecido_id: id, label: cor, nec_m: env, estoque_m: 0, deficit_m: 0, recebido_m: 0, prev_receb_m: 0, fisico_m: 0, reserva_outras_m: 0,
      cortado_baixado_m: env, cortado_credito_m: 0, fornecedor: "Malharia X",
    }));
  const necViva = (linha: unknown) => necVivoPorVariante(semearComModelos({ colecao_id: "c", tipo: "orcamento", buckets: [], modelos: modelosReaisDe([linha as any], []) }));
  const montarModoPlano = async (nec: ReadonlyMap<string, number>) => {
    const grupos = agruparPorFornecedor(linhasCobertura(), nec, true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(createElement(TabelaVariantes, { grupos })); });
    return grupos.flatMap((g) => g.itens);
  };

  it("Sheet (select com a Explosão) → modelosReaisDe → árvore → Modo Plano: PLAN 541,8 (a enviada), em aberto 0 — Compr 0 e Sob 0 nas 3 cores", async () => {
    const itens = await montarModoPlano(necViva(linhaModeloOpvc1596()));
    expect(itens.map((i) => [i.cor, i.plan, i.cortado, i.compr, i.sob])).toEqual([["Azul", 127.8, 127.8, 0, 0], ["Preto", 167, 167, 0, 0], ["Verde", 247, 247, 0, 0]]);
    expect(itens.reduce((a, i) => a + i.plan, 0)).toBeCloseTo(OPVC1596_ENVIADA_TOTAL, 9);
    expect(document.body.textContent).not.toContain("88,2");
  });

  it("controle: sem a Explosão na leitura do Sheet a mesma tela mostraria o fantasma — PLAN 630 e 88,2 m 'em aberto' a comprar (é isto que a T5 impede)", async () => {
    const semExplosao = linhaModeloOpvc1596({ cad: cadOpvc(true, []) });
    const itens = await montarModoPlano(necViva(semExplosao));
    expect(itens.reduce((a, i) => a + i.plan, 0)).toBeCloseTo(OPVC1596_PLANO_COM_PERDA_TOTAL, 9);
    expect(itens.reduce((a, i) => a + i.compr, 0)).toBeCloseTo(88.2, 9);
  });
});


// ─────────────────────────────────────────── I2: o select do Sheet que traz a enviada (a garantia do O1 mora nesta string) ───────────────────────────────────────────
describe("O1 — o select `plan-tecido-modelos` do Sheet traz a metragem enviada da Explosão (sem o embed, o 'em aberto' fantasma de 88,2 m volta calado)", () => {
  const sheet = lerFonte("src/components/plan-tecido/PlanTecidoSheet.tsx");
  // o corpo da query `plan-tecido-modelos`: da queryKey até o fim do `.select(...)` (a próxima query, `plan-tecido-tamanhos`, começa depois)
  const corpoDaQuery = sheet.slice(sheet.indexOf('queryKey: ["plan-tecido-modelos", colecaoId]'), sheet.indexOf('queryKey: ["plan-tecido-tamanhos"]'));

  it("a query de `modelos` pede `cad(enviado_corte, cad_tecidos(tipo, numero, consumo_cad, cad_tecido_variantes(variante_tecido_id, metragem_enviada)))`", () => {
    expect(corpoDaQuery.length).toBeGreaterThan(500);
    expect(corpoDaQuery).toContain('.from("modelos")');
    expect(corpoDaQuery).toContain("cad(enviado_corte, cad_tecidos(tipo, numero, consumo_cad, cad_tecido_variantes(variante_tecido_id, metragem_enviada)))");
  });
});
