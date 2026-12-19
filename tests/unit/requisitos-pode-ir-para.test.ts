// @vitest-environment happy-dom
// corvo Fase 2, T2 — `RequisitosStatusButton` ganha o bloco "Depois desta coluna, pode ir para:" (props OPCIONAIS `podeIrPara` e
// `requisitosIndisponiveis`). Duas metades:
//  (1) CARACTERIZAÇÃO — com as props ausentes o botão e o diálogo são, byte a byte, os de antes. Os `.html` em `__golden__/requisitos-dialog/`
//      foram gerados ANTES de qualquer edição do componente e cobrem os usos reais: Status do Kanban (catálogo do Dev, herdados, módulo
//      desligado), Etapas PL (catálogo de 1 grupo), editor de requisitos da Explosão, Fluxo de Revenda e o Reprovado travado.
//      Mudou o HTML sem querer = este arquivo quebra. (Mudou DE PROPÓSITO = regerar com `vitest -u` e justificar no commit.)
//  (2) o bloco novo: aparece só com a prop, marca/desmarca, modos "só pode ir para" (Reprovado e revenda sem colunas marcadas) e fonte
//      (Etapas PL e Explosão não passam as props novas).
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/components/shared/CondicaoInfo", () => ({ CondicaoInfo: () => null }));
import { RequisitosStatusButton, type CatalogoRequisitos } from "@/components/admin/RequisitosStatusDialog";
import { CONDICOES_PL } from "@/lib/etapas-pl-condicoes";
import { MOTIVO_REPROVADO_MANUAL } from "@/lib/kanban-auto-ui";
import { REVENDA_COND_NA, condicoesForaDoModulo } from "@/lib/kanban-condicoes";

type Props = Parameters<typeof RequisitosStatusButton>[0];
type PodeIrPara = NonNullable<Props["podeIrPara"]>;

let roots: { root: Root; el: HTMLElement }[] = [];
afterEach(() => {
  for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
  roots = [];
  document.body.replaceChildren();
});

async function montar(props: Partial<Props>) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  roots.push({ root, el });
  await act(async () => {
    root.render(createElement(RequisitosStatusButton, { label: "Etapa A", requisitos: [], onChange: () => {}, ...props } as Props));
  });
  return el;
}
const botao = (el: HTMLElement) => el.querySelector("button") as HTMLButtonElement;
async function abrir(el: HTMLElement) {
  await act(async () => { botao(el).click(); });
}
/** Expande os grupos do accordion que têm contador (próprios/herdados marcados). */
async function expandirComContador() {
  const gatilhos = Array.from(document.body.querySelectorAll('[role="dialog"] button[aria-expanded="false"]')) as HTMLButtonElement[];
  for (const g of gatilhos.filter((x) => /\d/.test(x.textContent ?? ""))) await act(async () => { g.click(); });
}
const dialogo = () => document.body.querySelector('[role="dialog"]') as HTMLElement;
const bloco = () => document.body.querySelector('[data-testid="pode-ir-para"]') as HTMLElement | null;
const caixas = (raiz: ParentNode) => Array.from(raiz.querySelectorAll('button[role="checkbox"]')) as HTMLButtonElement[];
const rotulosDe = (raiz: ParentNode) => Array.from(raiz.querySelectorAll("label")) as HTMLLabelElement[];

/** HTML legível e estável: ids do Radix viram 1, 2, 3… na ordem em que aparecem; uma tag por linha. */
function bonito(html: string): string {
  const vistos = new Map<string, string>();
  return html
    .replace(/radix-[A-Za-z0-9_:«»]+/g, (m) => {
      if (!vistos.has(m)) vistos.set(m, `radix-${vistos.size + 1}`);
      return vistos.get(m)!;
    })
    .replace(/></g, ">\n<") + "\n";
}
const golden = (nome: string) => `./__golden__/requisitos-dialog/${nome}.html`;

// ── (1) CARACTERIZAÇÃO: sem as props novas, nada mudou ─────────────────────────────────────────────────────────────
const CATALOGO_PL: CatalogoRequisitos = {
  modulos: [{ key: "pl", label: "Condições de produção" }],
  condicoes: CONDICOES_PL.map((c) => ({ ...c, modulo: "pl" })),
};
const nomeEtapa = (sk: string) => (sk === "b" ? "Etapa B" : sk);

describe("sem as props novas o botão e o diálogo são os de antes (golden gerado ANTES da edição do componente)", () => {
  it("Status do Kanban (catálogo do Dev): próprios + herdado + exceção + módulo desligado", async () => {
    const props: Partial<Props> = {
      label: "Prova de Roupa",
      requisitos: ["estilista_definido", "categoria_definida", "cq_liberado"],
      herdados: [{ key: "data_aprovacao", origem: "b" }],
      excecoes: [],
      onExcecoesChange: () => {},
      nomeEtapa,
      condsModuloOff: condicoesForaDoModulo({ criacao: true, entrada_saida: true, producao: false }),
      colabPath: "cfg:kanban_requisitos",
    };
    const el = await montar(props);
    await expect(bonito(el.innerHTML)).toMatchFileSnapshot(golden("kanban-fechado"));
    await abrir(el);
    await expandirComContador();
    await expect(bonito(document.body.innerHTML)).toMatchFileSnapshot(golden("kanban-aberto"));
    expect(bloco()).toBeNull();
  });

  it("Etapas PL (catálogo de 1 grupo, abre expandido, herdado travado sem editor de exceções)", async () => {
    const el = await montar({
      label: "Costura",
      requisitos: ["tem_peca_teste"],
      herdados: [{ key: "enviado_a_servicos", origem: "peca_teste" }],
      nomeEtapa: (sk) => sk,
      catalogo: CATALOGO_PL,
      colabPath: "cfg:etapas_pl_requisitos",
    });
    await expect(bonito(el.innerHTML)).toMatchFileSnapshot(golden("etapas-pl-fechado"));
    await abrir(el);
    await expect(bonito(document.body.innerHTML)).toMatchFileSnapshot(golden("etapas-pl-aberto"));
    expect(bloco()).toBeNull();
  });

  it("editor de requisitos da Explosão (sem herdados, sem cascata)", async () => {
    const el = await montar({
      label: "Enviar à Explosão",
      requisitos: ["enviado_cad"],
      condsModuloOff: condicoesForaDoModulo({ criacao: true, entrada_saida: true, producao: false }),
      colabPath: "cfg:explosao_requisitos",
    });
    await expect(bonito(el.innerHTML)).toMatchFileSnapshot(golden("explosao-fechado"));
    await abrir(el);
    await expandirComContador();
    await expect(bonito(document.body.innerHTML)).toMatchFileSnapshot(golden("explosao-aberto"));
    expect(bloco()).toBeNull();
  });

  it("Fluxo de Revenda (condições n/a esmaecidas)", async () => {
    const el = await montar({
      label: "Aprovado",
      requisitos: ["estilista_definido"],
      condsIndisponiveis: REVENDA_COND_NA,
      colabPath: "cfg:revenda_kanban_requisitos",
    });
    await expect(bonito(el.innerHTML)).toMatchFileSnapshot(golden("revenda-fechado"));
    await abrir(el);
    await expandirComContador();
    await expect(bonito(document.body.innerHTML)).toMatchFileSnapshot(golden("revenda-aberto"));
  });

  it("Reprovado com a chave ligada (sem `podeIrPara`): botão desabilitado, com o motivo, como hoje", async () => {
    const el = await montar({ label: "Reprovado", bloqueadoMotivo: MOTIVO_REPROVADO_MANUAL, colabPath: "cfg:kanban_requisitos" });
    await expect(bonito(el.innerHTML)).toMatchFileSnapshot(golden("reprovado-bloqueado"));
    expect(botao(el).disabled).toBe(true);
    expect(el.querySelector('[data-testid="requisitos-bloqueado"]')?.getAttribute("title")).toBe(MOTIVO_REPROVADO_MANUAL);
    await abrir(el);
    expect(dialogo()).toBeNull(); // desabilitado: clicar não abre nada
  });

  it("`requisitosIndisponiveis` SEM `podeIrPara` é ignorado: o HTML é idêntico ao de sem a prop", async () => {
    const base: Partial<Props> = { label: "Etapa A", requisitos: ["estilista_definido"], colabPath: "cfg:kanban_requisitos" };
    const a = await montar(base);
    await abrir(a);
    const htmlA = bonito(document.body.innerHTML);
    for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
    roots = [];
    document.body.replaceChildren();
    const b = await montar({ ...base, requisitosIndisponiveis: "qualquer texto" });
    await abrir(b);
    expect(bonito(document.body.innerHTML)).toBe(htmlA);
  });
});

// ── (2) o bloco novo ───────────────────────────────────────────────────────────────────────────────────────────────
const TITULO = "Depois desta coluna, pode ir para:";
const AJUDA =
  "Nenhuma marcada = o corvo sugere as colunas à frente e as de mover à mão (Ajuste, Stand By, Cancelado…). " +
  "Se esta coluna não tem requisito, ele sugere todas as outras, até as de trás (menos a primeira coluna do quadro, quando ela não tem requisito). " +
  "Para limitar, marque só as colunas que valem: ele sugere só as marcadas (marque também as saídas à mão que valem aqui). " +
  "Isto só orienta o corvo; não trava o arraste.";
const OPCOES = [
  { key: "b", label: "Etapa B" },
  { key: "c", label: "Etapa C" },
  { key: "stand_by", label: "Stand By" },
];
function pode(over: Partial<PodeIrPara> = {}): PodeIrPara {
  return { opcoes: OPCOES, marcadas: [], onChange: vi.fn(), ...over };
}

describe("o bloco 'Depois desta coluna, pode ir para:'", () => {
  it("sem a prop não existe bloco; com a prop aparece DEPOIS da lista de requisitos, com título, ajuda e 1 caixa por coluna", async () => {
    const sem = await montar({ requisitos: ["estilista_definido"] });
    await abrir(sem);
    expect(bloco()).toBeNull();
    for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
    roots = [];
    document.body.replaceChildren();

    const el = await montar({ requisitos: ["estilista_definido"], podeIrPara: pode({ marcadas: ["c"] }) });
    await abrir(el);
    const b = bloco()!;
    expect(b).not.toBeNull();
    expect(dialogo().contains(b)).toBe(true);
    expect(b.textContent).toContain(TITULO);
    expect(b.textContent).toContain(AJUDA);
    // depois do accordion de requisitos (e antes do "Fechar")
    const accordion = dialogo().querySelector("[data-orientation]") as HTMLElement; // raiz do Accordion
    expect(accordion.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const fechar = Array.from(dialogo().querySelectorAll("button")).find((x) => x.textContent === "Fechar")!;
    expect(b.compareDocumentPosition(fechar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 1 caixa por opção, marcada conforme `marcadas`, rótulo = nome da coluna
    expect(caixas(b)).toHaveLength(3);
    expect(rotulosDe(b).map((l) => l.textContent)).toEqual(["Etapa B", "Etapa C", "Stand By"]);
    expect(caixas(b).map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
  });

  it("a ajuda diz o que acontece sem marca (inclusive as colunas de trás, quando esta não tem requisito) e que, para limitar, basta marcar as que valem", async () => {
    const el = await montar({ podeIrPara: pode() });
    await abrir(el);
    const t = bloco()!.textContent!;
    expect(t).toMatch(/Se esta coluna não tem requisito, ele sugere todas as outras, até as de trás \(menos a primeira coluna do quadro, quando ela não tem requisito\)\./);
    expect(t).toMatch(/Para limitar, marque só as colunas que valem/);
    expect(t).not.toMatch(/todas as colunas à frente/); // a frase de antes, que deixava de fora as de trás
  });

  it("a ajuda diz que só orienta e manda marcar também as saídas à mão (Ajuste, Stand By, Cancelado)", async () => {
    const el = await montar({ podeIrPara: pode() });
    await abrir(el);
    const t = bloco()!.textContent!;
    expect(t).toMatch(/Nenhuma marcada/);
    for (const nome of ["Ajuste", "Stand By", "Cancelado"]) expect(t).toContain(nome);
    expect(t).toMatch(/marque também as saídas à mão/);
    expect(t).toMatch(/só orienta o corvo; não trava o arraste/);
  });

  it("clicar chama onChange(key, true|false) e NÃO mexe nos requisitos", async () => {
    const onChange = vi.fn();
    const onReq = vi.fn();
    const el = await montar({ onChange: onReq, podeIrPara: pode({ onChange, marcadas: ["c"] }) });
    await abrir(el);
    const [b, c, sb] = caixas(bloco()!);
    await act(async () => { b.click(); });
    expect(onChange).toHaveBeenLastCalledWith("b", true);
    await act(async () => { c.click(); });
    expect(onChange).toHaveBeenLastCalledWith("c", false);
    await act(async () => { sb.click(); });
    expect(onChange).toHaveBeenLastCalledWith("stand_by", true);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onReq).not.toHaveBeenCalled();
  });

  it("controlado: o que está marcado vem de `marcadas` (re-render muda as caixas)", async () => {
    const el = await montar({ podeIrPara: pode({ marcadas: [] }) });
    await abrir(el);
    expect(caixas(bloco()!).map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
    await act(async () => {
      roots[0].root.render(createElement(RequisitosStatusButton, { label: "Etapa A", requisitos: [], onChange: () => {}, podeIrPara: pode({ marcadas: ["b", "stand_by"] }) }));
    });
    expect(caixas(bloco()!).map((c) => c.getAttribute("aria-checked"))).toEqual(["true", "false", "true"]);
  });

  it("sem outra coluna no fluxo: 'Não há outra coluna neste fluxo.' e nenhuma caixa", async () => {
    const el = await montar({ podeIrPara: pode({ opcoes: [] }) });
    await abrir(el);
    expect(bloco()!.textContent).toContain("Não há outra coluna neste fluxo.");
    expect(caixas(bloco()!)).toHaveLength(0);
  });

  it("o botão diz o que cada número conta — `Requisitos (N)` = condições para ENTRAR nesta coluna · `Pode ir para (M)` = colunas liberadas DEPOIS dela; só conta marcadas que são opção", async () => {
    const sem = await montar({ requisitos: ["estilista_definido", "categoria_definida"], podeIrPara: pode({ marcadas: [] }) });
    expect(botao(sem).textContent).toBe("Requisitos (2)");
    const com = await montar({ requisitos: ["estilista_definido", "categoria_definida"], podeIrPara: pode({ marcadas: ["b", "stand_by", "zzz"] }) });
    expect(botao(com).textContent).toBe("Requisitos (2) · Pode ir para (2)"); // era "Requisitos (2) → 2": a seta e o 2 solto não diziam o que contavam
    const span = botao(com).querySelector("span")!;
    expect(span.className).toContain("max-sm:sr-only");
    expect(span.textContent).toBe("Requisitos (2) · Pode ir para (2)");
    const semReq = await montar({ requisitos: [], podeIrPara: pode({ marcadas: ["c"] }) });
    expect(botao(semReq).textContent).toBe("Requisitos · Pode ir para (1)");
    // sem a prop o texto do botão é o de sempre
    const antigo = await montar({ requisitos: ["estilista_definido"] });
    expect(botao(antigo).textContent).toBe("Requisitos (1)");
    expect(botao(antigo).getAttribute("title")).toBeNull();
    expect(botao(com).textContent).not.toContain("→");
  });

  it("a dica do botão (title) escreve por extenso o que cada número conta, no singular e no plural", async () => {
    const dois = await montar({ requisitos: ["estilista_definido", "categoria_definida"], podeIrPara: pode({ marcadas: ["b", "stand_by"] }) });
    expect(botao(dois).getAttribute("title")).toBe("2 requisitos para entrar nesta coluna. Depois desta coluna o card pode ir para 2 colunas marcadas");
    const um = await montar({ requisitos: ["estilista_definido"], podeIrPara: pode({ marcadas: ["c"] }) });
    expect(botao(um).getAttribute("title")).toBe("1 requisito para entrar nesta coluna. Depois desta coluna o card pode ir para 1 coluna marcada");
    const semReq = await montar({ requisitos: [], podeIrPara: pode({ marcadas: ["c"] }) });
    expect(botao(semReq).getAttribute("title")).toBe("Depois desta coluna o card pode ir para 1 coluna marcada");
    const nenhuma = await montar({ requisitos: ["estilista_definido"], podeIrPara: pode({ marcadas: [] }) });
    expect(botao(nenhuma).getAttribute("title")).toBeNull();
    // "só pode ir para" (sem lista de requisitos): o número de requisitos não entra na dica
    const so = await montar({ label: "Aprovado", requisitosIndisponiveis: "texto", requisitos: ["estilista_definido"], podeIrPara: pode({ marcadas: ["b"] }) });
    expect(botao(so).getAttribute("title")).toBe("Depois desta coluna o card pode ir para 1 coluna marcada");
  });

  for (const [nome, extra] of [["com a prop nova", { podeIrPara: pode() }], ["sem a prop nova", {}]] as Array<[string, Partial<Props>]>) {
    it(`celular, ${nome}: o título do diálogo não passa por baixo do X (cabeçalho com pr-8: o X fica a 16 px da borda e tem 16 px de largura)`, async () => {
      const el = await montar({ label: "Aprovação do desenvolvimento com nome comprido", ...extra });
      await abrir(el);
      const titulo = dialogo().querySelector("h2")!;
      expect(titulo.parentElement!.className).toMatch(/\bpr-8\b/);
      expect(dialogo().querySelector(":scope > button")!.className).toMatch(/\bright-4\b/); // o X do DialogContent
    });
  }

  it("com o Reprovado travado (`bloqueadoMotivo`) + `podeIrPara`: o botão NÃO fica desabilitado; o diálogo mostra o motivo no lugar dos requisitos e o bloco funciona", async () => {
    const onChange = vi.fn();
    const el = await montar({ label: "Reprovado", bloqueadoMotivo: MOTIVO_REPROVADO_MANUAL, podeIrPara: pode({ onChange }), colabPath: "cfg:kanban_requisitos" });
    expect(botao(el).disabled).toBe(false);
    expect(el.querySelector('[data-testid="requisitos-bloqueado"]')).toBeNull();
    expect(botao(el).textContent).toBe("Pode ir para");
    await abrir(el);
    const d = dialogo();
    expect(d).not.toBeNull();
    expect(d.getAttribute("data-colab-path")).toBe("cfg:kanban_requisitos");
    expect(d.querySelector('[data-testid="requisitos-indisponiveis"]')?.textContent).toBe(MOTIVO_REPROVADO_MANUAL);
    // nenhum requisito, nenhum accordion, e o texto "Um card só entra…" (falso aqui) sumiu; o título também deixa de falar em requisitos de entrada
    expect(d.querySelector("[data-orientation]")).toBeNull();
    expect(caixas(d).length).toBe(3); // só as 3 do bloco
    expect(d.textContent).not.toContain("Um card só entra");
    expect(d.textContent).not.toContain("Requisitos para entrar");
    expect(d.querySelector('[role="heading"], h2')?.textContent).toContain("Reprovado");
    await act(async () => { caixas(bloco()!)[1].click(); });
    expect(onChange).toHaveBeenCalledWith("c", true);
  });

  it("`requisitosIndisponiveis` + `podeIrPara` (revenda sem colunas marcadas): botão 'Pode ir para', texto no lugar da lista, nenhum requisito no diálogo", async () => {
    const TEXTO = "Para definir requisitos, marque acima por quais colunas a revenda passa.";
    const el = await montar({ label: "Aprovado", requisitosIndisponiveis: TEXTO, podeIrPara: pode({ marcadas: ["b"] }) });
    expect(botao(el).disabled).toBe(false);
    expect(botao(el).textContent).toBe("Pode ir para (1)");
    await abrir(el);
    const d = dialogo();
    expect(d.querySelector('[data-testid="requisitos-indisponiveis"]')?.textContent).toBe(TEXTO);
    expect(d.querySelector("[data-orientation]")).toBeNull();
    expect(caixas(d)).toHaveLength(3);
    expect(d.textContent).not.toContain("Um card só entra");
    expect(bloco()).not.toBeNull();
  });

  it("os dois juntos (`bloqueadoMotivo` e `requisitosIndisponiveis`): vale o `requisitosIndisponiveis` (o texto mais específico)", async () => {
    const el = await montar({ label: "Reprovado", bloqueadoMotivo: MOTIVO_REPROVADO_MANUAL, requisitosIndisponiveis: "texto da revenda", podeIrPara: pode() });
    await abrir(el);
    expect(dialogo().querySelector('[data-testid="requisitos-indisponiveis"]')?.textContent).toBe("texto da revenda");
    expect(dialogo().textContent).not.toContain(MOTIVO_REPROVADO_MANUAL);
  });

  it("modo normal com `podeIrPara`: título e texto de requisitos seguem como hoje, e a exceção/herdado continuam funcionando", async () => {
    const el = await montar({ label: "Prova", requisitos: ["estilista_definido"], herdados: [{ key: "data_aprovacao", origem: "b" }], onExcecoesChange: vi.fn(), nomeEtapa, podeIrPara: pode() });
    await abrir(el);
    expect(dialogo().textContent).toContain("Requisitos para entrar em “Prova”");
    expect(dialogo().textContent).toContain("Um card só entra neste status quando");
    expect(dialogo().querySelector('[data-testid="requisitos-indisponiveis"]')).toBeNull();
  });
});

// ── (3) Etapas PL e o editor da Explosão NÃO ganham o bloco: prova na FONTE (sobrevive à T4, que liga o bloco só no kanban e na revenda) ──
describe("Etapas PL e o editor da Explosão não passam as props novas", () => {
  const raiz = process.cwd() + "/"; // (em happy-dom `import.meta.url` não é file:)
  const ler = (p: string) => readFileSync(raiz + p, "utf8");
  const elementoAteColabPath = (src: string, colabPath: string) => {
    const fim = src.indexOf(`colabPath="${colabPath}"`);
    expect(fim, `colabPath ${colabPath} existe`).toBeGreaterThan(0);
    const ini = src.lastIndexOf("<RequisitosStatusButton", fim);
    expect(ini).toBeGreaterThanOrEqual(0);
    return src.slice(ini, src.indexOf("/>", fim) + 2);
  };

  it("EtapasPlConfigCard.tsx: o arquivo inteiro não cita as props novas", () => {
    const src = ler("src/components/admin/EtapasPlConfigCard.tsx");
    expect(src).toContain("<RequisitosStatusButton");
    expect(src).not.toMatch(/podeIrPara|requisitosIndisponiveis/);
    expect(elementoAteColabPath(src, "cfg:etapas_pl_requisitos")).toContain("catalogo={CATALOGO_PL}");
  });

  it("configuracoes.tsx: o botão de `cfg:explosao_requisitos` não passa as props novas", () => {
    const el = elementoAteColabPath(ler("src/routes/_authenticated/admin/configuracoes.tsx"), "cfg:explosao_requisitos");
    expect(el).toContain('label="Enviar à Explosão"');
    expect(el).not.toMatch(/podeIrPara|requisitosIndisponiveis/);
  });

  it("o componente só lê as props novas como OPCIONAIS (a interface não as exige)", () => {
    const src = ler("src/components/admin/RequisitosStatusDialog.tsx");
    expect(src).toMatch(/podeIrPara\?:/);
    expect(src).toMatch(/requisitosIndisponiveis\?:/);
  });
});
