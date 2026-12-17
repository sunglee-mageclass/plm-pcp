// @vitest-environment happy-dom
// OC Tecido › campo "Entrada" no Sheet (T4 do plano 2026-12-16-oc-tecido-campo-entrada).
//   (1) `EntradaField` com render real (react-dom + happy-dom, Radix Popover/Tooltip de verdade): rótulo/placeholder/InfoHover, lista de sugestões agrupada,
//       ↑/↓ + Enter/Tab escolhem, Esc fecha, Enter com a lista fechada não faz nada, chips com ×, somente leitura, opções com erro (R9), poda só quando o
//       TEXTO muda (nunca ao montar nem quando as opções chegam), limite 12.
//   (2) `OcTecidoForm` (filhos pesados em stub): "Entrada" logo ACIMA de "Observações de Entrega", `sm:col-span-2`; QUALQUER mudança do campo põe `entrada`
//       em `touched` (um só caminho de conflito) — pela MESMA função que o `setDraftTracked` da tela usa (`chavesTocadas`).
//   (3) Rascunho/payload/merge: OC aberta sem Entrada não acende "não salvo"; texto com espaço final × base do servidor (`draftComoSalvo`); payload com as
//       6 chaves; 2 pessoas na mesma Entrada = 1 conflito "Entrada" também no retry do P0409; `resumir` do ColabBanner.
// Nota (Ruling E9): o plano dizia `.test.tsx` + Testing Library; o vitest só coleta `tests/**/*.test.ts` e a lib não está instalada → este padrão (createElement + act).
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix (Popover/Tooltip/Popper) usa ResizeObserver/scrollIntoView, que o happy-dom não traz.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const hook = vi.hoisted(() => ({
  opcoes: undefined as any,
  carregando: false,
  erro: false,
  tentando: false,
  tentarDeNovo: vi.fn(),
}));
const perm = vi.hoisted(() => ({ readOnly: false }));

vi.mock("@/components/oc-tecido/useOpcoesEntradaOc", () => ({
  useOpcoesEntradaOc: () => ({ opcoes: hook.opcoes, carregando: hook.carregando, erro: hook.erro, tentando: hook.tentando, tentarDeNovo: hook.tentarDeNovo }),
}));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => perm.readOnly }));
// OcTecidoForm: filhos que fazem consulta/upload ficam em stub — o que se prova aqui é a ORDEM e o fio do campo Entrada.
vi.mock("@/components/shared/FornecedorSelect", () => ({ FornecedorSelect: () => createElement("div", { "data-stub": "fornecedor" }) }));
vi.mock("@/components/shared/ResponsavelSelect", () => ({ ResponsavelSelect: () => createElement("div", { "data-stub": "responsavel" }) }));
vi.mock("@/hooks/useNumeroPedidoAuto", () => ({ useNumeroPedidoAuto: () => ({ onNumeroChange: () => {}, placeholder: "" }) }));
vi.mock("@/components/oc-tecido/FileField", () => ({ FileField: () => createElement("div", { "data-stub": "file" }) }));
vi.mock("@/components/oc-tecido/NfList", () => ({ NfList: () => createElement("div", { "data-stub": "nf" }) }));
vi.mock("@/components/oc-tecido/TecidoGroup", () => ({ TecidoGroup: () => createElement("div", { "data-stub": "tecido" }) }));

const { EntradaField } = await import("@/components/oc-tecido/EntradaField");
const { OcTecidoForm } = await import("@/components/oc-tecido/OcTecidoForm");
const { emptyDraft, chavesTocadas, draftComoSalvo } = await import("@/components/oc-tecido/shared");
const { ColabBanner } = await import("@/components/shared/ColabBanner");
const { mesclarParaRetryP0409 } = await import("@/components/oc-tecido/retry-p0409");
const { mergeDraft } = await import("@/lib/colab/merge");
const { snapshotsEqual } = await import("@/hooks/useDirtySnapshot");
const { MESES_PT } = await import("@/lib/meses-pt");
const { ENTRADA_VAZIA, entradaDeOc, payloadEntrada, resumoEntrada } = await import("@/lib/entrada-sugestoes");
import type { EntradaDado, OpcoesEntrada } from "@/lib/entrada-sugestoes";

// ---------- fixtures ----------
const OPC: OpcoesEntrada = {
  colecoes: [
    { id: "c-resort", nome: "Resort 27", subcolecoes: ["R1", "R2", "R3"] },
    { id: "c-inverno", nome: "Inverno 27", subcolecoes: ["I1", "I2"] },
  ],
  meses: MESES_PT.map((rotulo, i) => ({ ordem: i + 1, rotulo })),
  anos: ["2026", "2027", "2028"],
};
const dado = (p: Partial<EntradaDado> = {}): EntradaDado => ({ ...ENTRADA_VAZIA, ...p });

// ---------- harness ----------
let root: Root | null = null;
let host: HTMLElement | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };

const mudancas: EntradaDado[] = [];
let forcar: () => void = () => {}; // re-renderiza o campo (as opções do hook mudaram "por fora", como num refetch)
async function montarCampo(inicial: EntradaDado = ENTRADA_VAZIA) {
  mudancas.length = 0;
  function Harness() {
    const [v, setV] = useState<EntradaDado>({ ...inicial });
    const [, setN] = useState(0);
    forcar = () => setN((n) => n + 1);
    return createElement(EntradaField, { value: v, onChange: (n: EntradaDado) => { mudancas.push(n); setV(n); } });
  }
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Harness)); });
  await tick(5);
}
// o campo Entrada especificamente (no OcTecidoForm o 1º <input> da página é o "Número do Pedido")
const input = () => document.querySelector('[data-testid="entrada-input"]') as HTMLInputElement;
const lista = () => document.querySelector('[data-testid="entrada-lista"]') as HTMLElement | null;
const opcoesDaLista = () => Array.from(document.querySelectorAll('[data-testid="entrada-opcao"]')) as HTMLElement[];
const rotulosDaLista = () => opcoesDaLista().map((o) => o.textContent);
const grupos = () => Array.from(document.querySelectorAll('[data-testid^="entrada-grupo-"]')).map((g) => g.textContent);
const chips = () => Array.from(document.querySelectorAll('[data-testid^="entrada-chip-"]')).map((c) => c.textContent);
const botaoPorTexto = (t: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === t) as HTMLButtonElement | undefined;
const botaoPorAria = (a: string) => document.querySelector(`button[aria-label="${a}"]`) as HTMLButtonElement | null;

const digitar = async (v: string, cursor = v.length) => {
  const el = input();
  await act(async () => {
    el.focus(); // quem digita está com o foco no campo (a lista abre SEM tirá-lo de lá)
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, v);
    el.setSelectionRange(cursor, cursor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await tick(5);
};
const tecla = async (key: string) => {
  const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  await act(async () => { input().dispatchEvent(ev); });
  await tick(5);
  return ev;
};

beforeEach(() => {
  hook.opcoes = OPC; hook.carregando = false; hook.erro = false; hook.tentando = false; hook.tentarDeNovo = vi.fn();
  perm.readOnly = false;
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// =====================================================================================================================================
describe("EntradaField — rótulo, placeholder e informação", () => {
  it("rótulo 'Entrada', placeholder do plano e o InfoHover com o texto exato", async () => {
    await montarCampo();
    const rotulo = Array.from(document.querySelectorAll("label")).find((l) => l.textContent?.trim() === "Entrada");
    expect(rotulo).toBeTruthy();
    expect(input().getAttribute("placeholder")).toBe("Ex.: entrada de Novembro, coleção Resort 27, R1");
    // o rótulo aponta para o campo (clicar no rótulo foca o campo)
    expect(rotulo!.getAttribute("for")).toBe(input().id);
    expect(input().id).not.toBe("");
    // InfoHover: abre com o clique do teclado (sem pointerdown) e mostra o texto exato
    const info = document.querySelector('[role="button"][aria-label="Sobre a Entrada"]') as HTMLElement | null; // o "i" (InfoHover) é span role=button, não <button> (C-056)
    expect(info).not.toBeNull();
    await act(async () => { info!.click(); });
    await tick(10);
    expect(document.body.textContent).toContain(
      "Digite livremente. Ao escrever o começo de um mês, coleção, subcoleção ou ano, o sistema sugere; o que você escolher na lista vira dado (aparece embaixo) e serve de filtro na lista de OCs; no Exportar › Tecido, aparece nas colunas de Entrada.",
    );
  });
});

describe("EntradaField — sugestões e escolha", () => {
  it("digitar 'mês de N' abre a lista com cabeçalho Mês e 'Novembro'; Enter escolhe, escreve e mostra o chip 'Mês: Novembro'", async () => {
    await montarCampo();
    await digitar("mês de N");
    expect(lista()).not.toBeNull();
    expect(grupos()).toEqual(["Mês"]);
    expect(rotulosDaLista()).toEqual(["Novembro"]);
    // a lista abre SEM roubar o foco: o campo segue como elemento ativo
    expect(document.activeElement).toBe(input());

    const ev = await tecla("Enter");
    expect(ev.defaultPrevented).toBe(true);
    const ultimo = mudancas[mudancas.length - 1];
    expect(ultimo.texto).toBe("mês de Novembro ");
    expect(ultimo.mes).toBe(11);
    expect(input().value).toBe("mês de Novembro ");
    expect(chips()).toEqual(["Mês: Novembro"]);
    expect(lista()).toBeNull(); // escolheu: a lista fecha e não reabre sozinha com o que acabou de entrar
  });

  it("lista agrupada com cabeçalhos Coleção · Mês · Ano; ↓/↑ movem a opção ativa e Tab escolhe a ativa", async () => {
    await montarCampo();
    await digitar("2");
    expect(grupos()).toEqual(["Coleção", "Ano"]);
    expect(rotulosDaLista()).toEqual(["Resort 27", "Inverno 27", "2026", "2027", "2028"]);
    const ativa = () => opcoesDaLista().findIndex((o) => o.getAttribute("aria-selected") === "true");
    expect(ativa()).toBe(0);
    await tecla("ArrowDown");
    expect(ativa()).toBe(1);
    await tecla("ArrowDown");
    expect(ativa()).toBe(2);
    await tecla("ArrowUp");
    await tecla("ArrowUp");
    expect(ativa()).toBe(0);
    await tecla("ArrowUp"); // dá a volta
    expect(ativa()).toBe(4);
    await tecla("ArrowDown"); // volta ao começo
    await tecla("ArrowDown"); // Inverno 27
    const ev = await tecla("Tab");
    expect(ev.defaultPrevented).toBe(true); // Tab escolhe e o foco fica no campo
    const ultimo = mudancas[mudancas.length - 1];
    expect(ultimo.texto).toBe("Inverno 27 ");
    expect(ultimo.colecao).toBe("Inverno 27");
    expect(ultimo.colecao_id).toBe("c-inverno");
    expect(chips()).toEqual(["Coleção: Inverno 27"]);
    expect(document.activeElement).toBe(input());
  });

  it("clicar numa opção escolhe (a seleção não tira o foco do campo)", async () => {
    await montarCampo();
    await digitar("Resort");
    expect(rotulosDaLista()).toEqual(["Resort 27"]);
    const opcao = opcoesDaLista()[0];
    const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    await act(async () => { opcao.dispatchEvent(md); });
    expect(md.defaultPrevented).toBe(true); // mousedown na lista não rouba o foco do input
    await act(async () => { opcao.click(); });
    await tick(5);
    expect(mudancas[mudancas.length - 1].colecao).toBe("Resort 27");
    expect(chips()).toEqual(["Coleção: Resort 27"]);
    // com a coleção escolhida, a lista passa a oferecer as subcoleções DELA
    await digitar("Resort 27 R", 11);
    expect(grupos()).toEqual(["Coleção", "Subcoleção"]); // o "R" também começa "Resort 27"
    expect(rotulosDaLista()).toEqual(["Resort 27", "R1", "R2", "R3"]);
    await digitar("Resort 27 R2", 12);
    expect(grupos()).toEqual(["Subcoleção"]);
    expect(rotulosDaLista()).toEqual(["R2"]);
  });

  it("Esc fecha a lista; Enter com a lista fechada não chama nada (nem muda o texto)", async () => {
    await montarCampo();
    await digitar("mês de N");
    expect(lista()).not.toBeNull();
    const antes = mudancas.length;
    const esc = await tecla("Escape");
    expect(esc.defaultPrevented).toBe(true);
    expect(lista()).toBeNull();
    expect(mudancas.length).toBe(antes); // Esc não mexe no texto nem no dado
    const enter = await tecla("Enter");
    expect(mudancas.length).toBe(antes);
    expect(enter.defaultPrevented).toBe(true); // não deixa o Enter virar "enviar" de nenhum <form> acima
    expect(chips()).toEqual([]);
    expect(input().value).toBe("mês de N");
    // voltar a digitar reabre
    await digitar("mês de No");
    expect(lista()).not.toBeNull();
  });

  it("digitar sem escolher NÃO cria dado (só o texto muda)", async () => {
    await montarCampo();
    await digitar("mês de Novembro");
    const u = mudancas[mudancas.length - 1];
    expect(u.texto).toBe("mês de Novembro");
    expect([u.colecao_id, u.colecao, u.subcolecao, u.mes, u.ano]).toEqual([null, null, null, null, null]);
    expect(chips()).toEqual([]);
  });

  it("o limite da lista é 12 (Ruling E8)", async () => {
    hook.opcoes = { ...OPC, anos: Array.from({ length: 15 }, (_, i) => String(2020 + i)) };
    await montarCampo();
    await digitar("20");
    expect(opcoesDaLista()).toHaveLength(12);
  });

  it("sem sugestão (nenhum casamento / cursor depois de espaço): sem lista", async () => {
    await montarCampo();
    await digitar("zzz");
    expect(lista()).toBeNull();
    await digitar("mês de ");
    expect(lista()).toBeNull();
  });
});

describe("EntradaField — chips, poda e quando ela roda", () => {
  it("× do chip tira o dado e deixa o texto (e o aria-label diz qual)", async () => {
    await montarCampo(dado({ texto: "mês de Novembro 2027 ", mes: 11, ano: "2027" }));
    expect(chips()).toEqual(["Mês: Novembro", "Ano: 2027"]);
    const x = botaoPorAria("Tirar Mês da Entrada");
    expect(x).not.toBeNull();
    expect(botaoPorAria("Tirar Ano da Entrada")).not.toBeNull();
    await act(async () => { x!.click(); });
    await tick(5);
    const u = mudancas[mudancas.length - 1];
    expect(u.mes).toBeNull();
    expect(u.ano).toBe("2027");
    expect(u.texto).toBe("mês de Novembro 2027 "); // o texto continua
    expect(input().value).toBe("mês de Novembro 2027 ");
    expect(chips()).toEqual(["Ano: 2027"]);
    expect(botaoPorAria("Tirar Mês da Entrada")).toBeNull();
  });

  it("tirar a Coleção leva a Subcoleção junto: os 4 aria-labels existem", async () => {
    await montarCampo(dado({ texto: "Resort 27 R1 mês de Novembro 2027", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" }));
    expect(chips()).toEqual(["Coleção: Resort 27", "Subcoleção: R1", "Mês: Novembro", "Ano: 2027"]);
    for (const q of ["Coleção", "Subcoleção", "Mês", "Ano"]) expect(botaoPorAria(`Tirar ${q} da Entrada`)).not.toBeNull();
    await act(async () => { botaoPorAria("Tirar Coleção da Entrada")!.click(); });
    await tick(5);
    expect(chips()).toEqual(["Mês: Novembro", "Ano: 2027"]);
  });

  it("apagar a palavra do texto tira o dado (a cada mudança do texto feita pela pessoa)", async () => {
    await montarCampo(dado({ texto: "Resort 27 R1 ", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1" }));
    expect(chips()).toEqual(["Coleção: Resort 27", "Subcoleção: R1"]);
    await digitar("Resort 27 "); // apagou o R1
    expect(chips()).toEqual(["Coleção: Resort 27"]);
    await digitar("Resort "); // apagou o 27: a coleção sai
    expect(chips()).toEqual([]);
  });

  it("NÃO poda ao montar nem quando as opções chegam/mudam: mês renomeado na loja não some em silêncio", async () => {
    const renomeada: OpcoesEntrada = { ...OPC, meses: OPC.meses.map((m) => (m.ordem === 11 ? { ordem: 11, rotulo: "Nov" } : m)) };
    hook.opcoes = renomeada;
    await montarCampo(dado({ texto: "mês de Novembro ", mes: 11 })); // o texto tem "Novembro"; a loja agora chama a ordem 11 de "Nov"
    expect(mudancas).toHaveLength(0); // montar não chama onChange
    expect(chips()).toEqual(["Mês: Nov"]);
    // as opções mudam de novo (refetch/Realtime): re-renderiza com outra versão
    hook.opcoes = { ...renomeada, meses: renomeada.meses.map((m) => (m.ordem === 11 ? { ordem: 11, rotulo: "Novemb." } : m)) };
    await act(async () => { forcar(); });
    await tick(5);
    expect(mudancas).toHaveLength(0);
    expect(chips()).toEqual(["Mês: Novemb."]);
    // e as opções que ainda NÃO tinham chegado: depois que chegam, também nada é podado
    hook.opcoes = undefined;
    await act(async () => { forcar(); });
    hook.opcoes = OPC;
    await act(async () => { forcar(); });
    await tick(5);
    expect(mudancas).toHaveLength(0);
    expect(chips()).toEqual(["Mês: Novembro"]);
  });
});

describe("EntradaField — somente leitura e opções com erro", () => {
  it("somente leitura: input desabilitado, chips sem ×, nenhuma lista", async () => {
    perm.readOnly = true;
    await montarCampo(dado({ texto: "mês de Novembro ", mes: 11, ano: "2027" }));
    expect(input().disabled).toBe(true);
    expect(chips()).toEqual(["Mês: Novembro", "Ano: 2027"]);
    expect(botaoPorAria("Tirar Mês da Entrada")).toBeNull();
    expect(botaoPorAria("Tirar Ano da Entrada")).toBeNull();
    expect(lista()).toBeNull();
  });

  it("opções com erro: 'Sugestões indisponíveis.' + Tentar de novo; o texto continua editável e o dado não nasce", async () => {
    hook.opcoes = undefined; hook.erro = true;
    await montarCampo();
    expect(document.body.textContent).toContain("Sugestões indisponíveis.");
    const tentar = botaoPorTexto("Tentar de novo");
    expect(tentar).toBeTruthy();
    await act(async () => { tentar!.click(); });
    expect(hook.tentarDeNovo).toHaveBeenCalledTimes(1);
    // segue como texto livre
    expect(input().disabled).toBe(false);
    await digitar("mês de N");
    const u = mudancas[mudancas.length - 1];
    expect(u.texto).toBe("mês de N");
    expect(u.mes).toBeNull();
    expect(lista()).toBeNull();
    expect(chips()).toEqual([]);
  });

  it("durante o 'Tentar de novo' o botão vira 'Tentando…' e fica desabilitado (o aviso não some)", async () => {
    hook.opcoes = undefined; hook.erro = true; hook.tentando = true;
    await montarCampo();
    expect(document.body.textContent).toContain("Sugestões indisponíveis.");
    const b = botaoPorTexto("Tentando…");
    expect(b).toBeTruthy();
    expect(b!.disabled).toBe(true);
  });

  it("sem erro (carregando ou com opções) não aparece o aviso", async () => {
    hook.carregando = true; hook.opcoes = undefined;
    await montarCampo();
    expect(document.body.textContent).not.toContain("Sugestões indisponíveis.");
    expect(botaoPorTexto("Tentar de novo")).toBeUndefined();
  });
});

describe("EntradaField — toda mudança entrega um objeto NOVO (é o que põe `entrada` em touched)", () => {
  it("digitar, escolher, tirar chip e apagar: cada onChange é uma referência diferente da anterior e do valor inicial", async () => {
    const inicial = dado({ texto: "x" });
    await montarCampo(inicial);
    await digitar("mês de N");
    await tecla("Enter"); // escolhe Novembro
    await act(async () => { botaoPorAria("Tirar Mês da Entrada")!.click(); });
    await tick(5);
    await digitar("");
    expect(mudancas.length).toBeGreaterThanOrEqual(4);
    expect(mudancas.every((m) => m !== inicial)).toBe(true);
    for (let i = 1; i < mudancas.length; i++) expect(mudancas[i]).not.toBe(mudancas[i - 1]);
  });
});

// =====================================================================================================================================
describe("OcTecidoForm — onde o campo mora e como entra em `touched`", () => {
  const colabMock = {
    emConflito: () => false,
    conflitoDe: () => undefined,
    pc: () => null,
    onResolverConflito: () => {},
    conflitoLinha: () => undefined,
  };
  async function montarForm(draftInicial = emptyDraft(), colab: any = colabMock) {
    const tocados = new Set<string>();
    let atual = draftInicial;
    function Wrapper() {
      const [d, setD] = useState(draftInicial);
      // MESMA regra do `setDraftTracked` da tela: o que mudou entre prev e next vai para `touched` (`chavesTocadas`)
      const setDraftTracked = (upd: any) =>
        setD((prev) => {
          const next = typeof upd === "function" ? upd(prev) : upd;
          for (const k of chavesTocadas(prev, next)) tocados.add(k);
          atual = next;
          return next;
        });
      return createElement(OcTecidoForm as any, {
        draft: d, setDraft: setDraftTracked, empresas: [], artigos: [], variantesByArtigo: {}, varianteMap: {},
        itemsBy: () => [], artigoIdFor: () => null, setArtigo: () => {}, toggleVariante: () => {}, setQtd: () => {}, setPreco: () => {},
        setPrecoAll: () => {}, setRendimento: () => {}, tecido2Aberto: false, setTecido2Aberto: () => {}, removeTecido2: () => {},
        handleSingleUpload: () => {}, colab, criacao: true, totalPrevisto: 0, metragemPrevista: 0, numVariantes: 0,
      });
    }
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(createElement(Wrapper)); });
    await tick(5);
    return { tocados, draft: () => atual };
  }

  it("rótulo 'Entrada' acima de 'Observações de Entrega', largura total (sm:col-span-2)", async () => {
    await montarForm();
    const labels = Array.from(document.querySelectorAll("label"));
    const entrada = labels.find((l) => l.textContent?.trim() === "Entrada")!;
    const obs = labels.find((l) => l.textContent?.trim() === "Observações de Entrega")!;
    expect(entrada).toBeTruthy();
    expect(obs).toBeTruthy();
    expect(entrada.compareDocumentPosition(obs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // Entrada vem antes
    // e logo antes: nenhum outro campo entre os dois
    const campos = Array.from(document.querySelectorAll("label")).map((l) => l.textContent?.trim());
    expect(campos.indexOf("Observações de Entrega") - campos.indexOf("Entrada")).toBe(1);
    expect(entrada.closest(".sm\\:col-span-2")).not.toBeNull();
  });

  it("digitar, escolher e tirar chip: `entrada` entra em touched (e nenhum outro campo do cabeçalho)", async () => {
    const { tocados, draft } = await montarForm();
    expect(tocados.size).toBe(0);
    await digitar("mês de N");
    expect(tocados.has("entrada")).toBe(true);
    expect([...tocados]).toEqual(["entrada"]);
    expect(draft().entrada.texto).toBe("mês de N");
    await tecla("Enter");
    expect(draft().entrada.mes).toBe(11);
    tocados.clear();
    await act(async () => { botaoPorAria("Tirar Mês da Entrada")!.click(); });
    await tick(5);
    expect([...tocados]).toEqual(["entrada"]);
    expect(draft().entrada.mes).toBeNull();
  });

  it("conflito na Entrada: a classe âmbar no campo, o data-colab-path 'entrada' e as 2 ações de resolução", async () => {
    const conflito = { path: "entrada", meu: dado({ texto: "a" }), dele: dado({ texto: "b" }) };
    const onResolverConflito = vi.fn();
    await montarForm(emptyDraft(), { ...colabMock, emConflito: (p: string) => p === "entrada", conflitoDe: (p: string) => (p === "entrada" ? conflito : undefined), onResolverConflito });
    expect(input().getAttribute("data-colab-path")).toBe("entrada");
    expect(input().className).toContain("ring-amber-500");
    const manter = botaoPorTexto("manter meu");
    const usar = botaoPorTexto("usar o novo");
    expect(manter && usar).toBeTruthy();
    await act(async () => { usar!.click(); });
    expect(onResolverConflito).toHaveBeenCalledWith(conflito, true);
  });
});

// =====================================================================================================================================
describe("rascunho, payload e merge da Entrada", () => {
  it("emptyDraft traz a Entrada vazia (cópia, nunca a constante congelada) e é igual à de uma OC sem Entrada", () => {
    const d = emptyDraft();
    expect(d.entrada).toEqual(ENTRADA_VAZIA);
    expect(d.entrada).not.toBe(ENTRADA_VAZIA);
    expect(Object.isFrozen(d.entrada)).toBe(false);
    expect(emptyDraft().entrada).not.toBe(d.entrada);
    d.entrada.texto = "ok"; // o rascunho é mutável por cópia; a constante não vira lixo
    expect(ENTRADA_VAZIA.texto).toBe("");
  });

  it("rascunho de OC aberta sem Entrada não acende 'não salvo' (mesma forma do emptyDraft, via serialização do useDirtySnapshot)", () => {
    const base = { ...emptyDraft(), entrada: entradaDeOc({ id: "x", entrada: null, entrada_colecao_id: null, entrada_colecao: null, entrada_subcolecao: null, entrada_mes: null, entrada_ano: null }) };
    expect(snapshotsEqual({ draft: emptyDraft() }, { draft: base })).toBe(true);
    // OC antiga: as colunas nem vêm no objeto
    expect(snapshotsEqual({ draft: emptyDraft() }, { draft: { ...emptyDraft(), entrada: entradaDeOc({}) } })).toBe(true);
    // e o merge também não vê diferença
    const md = mergeDraft({ base: base as any, draft: base as any, fresh: { ...emptyDraft(), entrada: entradaDeOc({}) } as any, touched: new Set() });
    expect(md.atualizados).toEqual([]);
    expect(md.conflitos).toEqual([]);
  });

  it("espaço no fim do texto (aplicarSugestao termina com ' '): o rascunho/base 'como salvo' vem aparado, igual ao que o servidor devolve", () => {
    const comEspaco = { ...emptyDraft(), entrada: dado({ texto: "mês de Novembro ", mes: 11 }) };
    const salvo = draftComoSalvo(comEspaco);
    expect(salvo.entrada.texto).toBe("mês de Novembro");
    expect(salvo.entrada.mes).toBe(11);
    // o servidor guarda `nullif(btrim(entrada),'')` e a tela lê de volta com entradaDeOc: mesma forma
    const doServidor = entradaDeOc({ entrada: payloadEntrada(comEspaco.entrada).entrada, entrada_mes: 11 });
    expect(snapshotsEqual(salvo.entrada, doServidor)).toBe(true);
    // sem nada para aparar: a MESMA referência (não cria churn de identidade)
    const limpo = { ...emptyDraft(), entrada: dado({ texto: "mês de Novembro" }) };
    expect(draftComoSalvo(limpo)).toBe(limpo);
    expect(draftComoSalvo(emptyDraft()).entrada).toEqual(ENTRADA_VAZIA);
    // só espaços = vazio (como o servidor: NULL → "")
    expect(draftComoSalvo({ ...emptyDraft(), entrada: dado({ texto: "   " }) }).entrada.texto).toBe("");
    // o dirty ignora o espaço final (digitar um espaço não é "alteração": o Salvar grava o mesmo texto)
    expect(snapshotsEqual({ draft: draftComoSalvo(comEspaco) }, { draft: draftComoSalvo({ ...comEspaco, entrada: { ...comEspaco.entrada, texto: "mês de Novembro" } }) })).toBe(true);
  });

  it("chavesTocadas: o que mudou entre prev e next (a regra do setDraftTracked), nada se nada mudou", () => {
    const a = emptyDraft();
    expect(chavesTocadas(a, a)).toEqual([]);
    expect(chavesTocadas(a, { ...a, entrada: { ...a.entrada } })).toEqual(["entrada"]); // objeto novo (mesmo conteúdo) conta: é o comportamento dos outros campos-objeto
    expect(chavesTocadas(a, { ...a, numero_pedido: "T-1", entrada: { ...a.entrada, texto: "x" } }).sort()).toEqual(["entrada", "numero_pedido"]);
  });

  it("payload do Salvar leva as 6 chaves (no MESMO objeto `payload` do mutationFn da tela)", () => {
    const d = dado({ texto: "mês de Novembro ", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1", mes: 11, ano: "2027" });
    expect(payloadEntrada(d)).toEqual({
      entrada: "mês de Novembro", entrada_colecao_id: "c-resort", entrada_colecao: "Resort 27", entrada_subcolecao: "R1", entrada_mes: 11, entrada_ano: "2027",
    });
    expect(Object.keys(payloadEntrada(ENTRADA_VAZIA))).toHaveLength(6);
    const rota = readFileSync(resolve(__dirname, "../../src/routes/_authenticated/entrada-saida.oc-tecido.tsx"), "utf8");
    const bloco = rota.slice(rota.indexOf("const payload: any = {"));
    const corpo = bloco.slice(0, bloco.indexOf("\n      };"));
    expect(corpo).toContain("...payloadEntrada(draft.entrada)");
    // o rascunho da tela nasce com a Entrada da OC e o rótulo do conflito é "Entrada"
    expect(rota).toMatch(/function draftFromOc[\s\S]*?entrada: entradaDeOc\(oc\)[\s\S]*?\n\}/);
    expect(rota).toMatch(/const ROTULO_CONFLITO[\s\S]*?entrada: "Entrada"[\s\S]*?\};/);
  });

  it("opções indisponíveis NUNCA travam o Salvar: nem a tela da OC nem os botões de salvar leem as opções (R9)", () => {
    const rota = readFileSync(resolve(__dirname, "../../src/routes/_authenticated/entrada-saida.oc-tecido.tsx"), "utf8");
    const acoes = readFileSync(resolve(__dirname, "../../src/components/oc-tecido/OcAcoesSalvar.tsx"), "utf8");
    const form = readFileSync(resolve(__dirname, "../../src/components/oc-tecido/OcTecidoForm.tsx"), "utf8");
    for (const fonte of [rota, acoes, form]) expect(fonte).not.toContain("useOpcoesEntradaOc");
    // só o campo consome o hook (e o payload do Salvar sai do objeto do rascunho, não das opções)
    expect(readFileSync(resolve(__dirname, "../../src/components/oc-tecido/EntradaField.tsx"), "utf8")).toContain("useOpcoesEntradaOc()");
  });

  it("entrada_colecao_invalida relê as sugestões (a coleção apagada não pode ser oferecida de novo pelo cache de 5 min)", () => {
    const rota = readFileSync(resolve(__dirname, "../../src/routes/_authenticated/entrada-saida.oc-tecido.tsx"), "utf8");
    expect(rota).toMatch(/startsWith\(PREFIXO_ENTRADA_COLECAO_INVALIDA\)\) qc\.invalidateQueries\(\{ queryKey: \["opcoes-entrada-oc-tecido"\] \}\)/);
    expect(readFileSync(resolve(__dirname, "../../src/components/oc-tecido/useOpcoesEntradaOc.ts"), "utf8")).toContain('queryKey: ["opcoes-entrada-oc-tecido", tenantId]');
  });

  it("o 'há mudanças' e o baseline da tela passam pelo draftComoSalvo (espaço final não acende o selo, nem depois do Salvar)", () => {
    const rota = readFileSync(resolve(__dirname, "../../src/routes/_authenticated/entrada-saida.oc-tecido.tsx"), "utf8");
    expect(rota).toContain("useDirtySnapshot({ draft: draftComoSalvo(draft), items, rolosCq: rolosCqDirty })");
    expect(rota).toContain("enviadoRef.current = { draft: draftComoSalvo(draft), items }");
    expect(rota).toContain("resetBaseline({ draft: draftComoSalvo(draft), items, rolosCq: [] })");
    expect(rota).toContain("resetBaseline({ draft: draftComoSalvo(draft), items: next, rolosCq: rolosCqDirty })");
    // o setDraftTracked usa a MESMA função que o teste acima exercita
    expect(rota).toMatch(/for \(const k of chavesTocadas\(prev, next\)\) touchedRef\.current\.add\(k\)/);
  });

  it("2 pessoas na mesma Entrada = 1 conflito 'Entrada' (merge normal e retry automático do P0409), nunca o texto de uma com a coleção da outra", () => {
    const base = { ...emptyDraft(), entrada: dado({ texto: "Resort 27 ", colecao_id: "c-resort", colecao: "Resort 27" }) };
    const meu = { ...base, entrada: dado({ texto: "Resort 27 R1 ", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: "R1" }) };
    const dele = { ...base, entrada: dado({ texto: "Inverno 27 ", colecao_id: "c-inverno", colecao: "Inverno 27" }) };
    const touched = new Set(chavesTocadas(base, meu));
    expect([...touched]).toEqual(["entrada"]);
    const md = mergeDraft({ base, draft: meu, fresh: dele, touched });
    expect(md.conflitos).toHaveLength(1);
    expect(md.conflitos[0]).toMatchObject({ path: "entrada", meu: meu.entrada, dele: dele.entrada });
    expect(md.valor.entrada).toEqual(meu.entrada); // o meu fica inteiro

    const r = mesclarParaRetryP0409({
      base: { draft: base, items: [] }, live: { draft: meu, items: [] }, fresh: { draft: dele, items: [], status: "encomendado" },
      touched, touchedIds: new Set(),
    });
    expect(r.conflitos.map((c) => c.path)).toEqual(["entrada"]);
    expect(r.estado.draft.entrada).toEqual(meu.entrada); // nenhuma mistura campo a campo

    // só o outro mexeu: a Entrada dele chega INTEIRA, sem conflito
    const r2 = mesclarParaRetryP0409({
      base: { draft: base, items: [] }, live: { draft: base, items: [] }, fresh: { draft: dele, items: [], status: "encomendado" },
      touched: new Set(), touchedIds: new Set(),
    });
    expect(r2.conflitos).toEqual([]);
    expect(r2.estado.draft.entrada).toEqual(dele.entrada);
  });

  it("banner de conflito: `resumir` mostra o TEXTO da Entrada (sem ele, o objeto vira '[6 campos]'); a tela passa o `resumir`", async () => {
    const meu = dado({ texto: "mês de Novembro", mes: 11 });
    const dele = dado({ texto: "Resort 27 R1", colecao: "Resort 27" });
    const montar = async (resumir?: (p: string, v: unknown) => string | undefined) => {
      host = document.createElement("div");
      document.body.appendChild(host);
      root = createRoot(host);
      await act(async () => {
        root!.render(createElement(ColabBanner as any, {
          presentes: [], ultimoMerge: null, conflitos: [{ path: "entrada", meu, dele }], onResolver: () => {}, rotulo: () => "Entrada", resumir,
        }));
      });
    };
    await montar();
    expect(host!.textContent).toContain("[6 campos]"); // o problema que o `resumir` resolve
    await act(async () => { root!.unmount(); });
    host!.remove();
    await montar((p, v) => (p === "entrada" ? resumoEntrada(v) : undefined));
    expect(host!.textContent).toContain("Entrada:");
    expect(host!.textContent).toContain("meu mês de Novembro");
    expect(host!.textContent).toContain("novo Resort 27 R1");
    expect(host!.textContent).not.toContain("[6 campos]");

    const rota = readFileSync(resolve(__dirname, "../../src/routes/_authenticated/entrada-saida.oc-tecido.tsx"), "utf8");
    expect(rota).toMatch(/<ColabBanner[\s\S]*?resumir=\{\(p, v\) => \(?p === "entrada" \? resumoEntrada\(v\) : undefined\)?\}[\s\S]*?\/>/);
  });
});
