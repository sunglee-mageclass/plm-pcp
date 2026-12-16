// @vitest-environment happy-dom
// Pai por cor (T6) — Integração › Produtos: ao expandir um produto, as sublinhas (variante × tamanho) ficam AGRUPADAS sob um
// cabeçalho por cor (`<tr data-testid="pai-cor">`, célula de tipo "pai por cor"). Render de verdade de `ProdutosTabela`
// (`createRoot` + `act`, mesmo molde de integracao-produtos-ordenacao.test.ts / integracao-trava-tela.test.ts); Testing Library
// NÃO está instalada.
//
// Regras provadas aqui:
//  - 1 cabeçalho por cor, ANTES das suas sublinhas; as sublinhas de cada cor ficam entre o cabeçalho dela e o da próxima;
//  - o cabeçalho é só leitura (nenhum input/botão);
//  - produto SEM `pais` ([]) = como hoje (sem cabeçalho, sublinhas soltas); fechado = nada;
//  - A6 (ruling do coordenador): o cabeçalho lê a linha `pai` da MESMA fonte das sublinhas (`fonteExibida`: o RETRATO quando
//    integrável) e usa `pais` (o VIVO) só para o que essa linha não tem — um `null` gravado na linha NÃO é "o que a linha não tem".
//  - o índice (`celula(c, i)`) de cada sublinha continua sendo a posição na lista plana `linhasVariante(p)`, nunca a posição
//    dentro do grupo (senão a sublinha mostraria os valores de outra).
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { lerLista, type ProdutoLista } from "@/lib/integracao/produtos";
import { novoRascunho, type Rascunho } from "@/lib/integracao/rascunho";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// A célula do Título do PRODUTO lê o nome da loja (query do Supabase) e a de "abrir card" chama useAuth — fixos aqui
// (mesmos mocks de integracao-celula.test.ts).
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true }) }));
vi.mock("@/hooks/useTenantBranding", () => ({ useTenantBranding: () => ({ nome: "Loja Teste" }) }));
const { ProdutosTabela } = await import("@/components/integracao/ProdutosTabela");

const gate = (ok: boolean, motivo: string | null = null) => ({ ok, motivo });
const G = {
  modulo_bloqueado: false,
  compartilhado: gate(true), planejamento: gate(true), preco: gate(true), ref: gate(true), sku: gate(true), keywords: gate(true),
};

// Colunas exibidas, na ordem fixa de `campos.ts` (`ordenarCampos`); a coluna k da linha vive em `td[2 + posição]` (td0 = seta, td1 = tipo).
const CAMPOS = ["nome", "ref_sku", "cor_base", "cor_apelido", "tamanho", "titulo"];

type Cor = { chave: string; nome: string; apelido: string | null; sku: string; nomePai: string; tituloPai: string };
const PRETO: Cor = { chave: "kA", nome: "Preto", apelido: "Carvão", sku: "VESU0012PR", nomePai: "Vestido Suelen Preto", tituloPai: "Vestido Suelen Preto | Loja Teste" };
const OFF: Cor = { chave: "kB", nome: "Off White", apelido: null, sku: "VESU0012OW", nomePai: "Vestido Suelen Off White", tituloPai: "Vestido Suelen Off White | Loja Teste" };

const linhaProduto = { tipo: "produto", ordem: 0, valores: { nome: "Vestido Suelen", titulo: "Vestido Suelen | Loja Teste" }, fotos: [] };
/** `valores` troca/acrescenta chaves da linha pai; um valor `undefined` REMOVE a chave (retrato de quando o campo ainda não estava marcado). */
const linhaPai = (c: Cor, valores: Record<string, string | null | undefined> = {}) => {
  const v: Record<string, string | null | undefined> = {
    nome: c.nomePai, ref_sku: c.sku, titulo: c.tituloPai, cor_base: c.nome, cor_apelido: c.apelido, tamanho: null, ...valores,
  };
  for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k];
  return { tipo: "pai", ordem: 0, variante_key: c.chave, tamanho_key: null, fotos: [], valores: v };
};
const linhaVar = (c: Cor, t: string, sufixoNome = "") => ({
  tipo: "variante", ordem: 0, variante_key: c.chave, tamanho_key: t, fotos: [],
  valores: { nome: `${c.nomePai} ${t}${sufixoNome}`, ref_sku: `${c.sku}${t}`, titulo: c.tituloPai, cor_base: c.nome, cor_apelido: c.apelido, tamanho: t },
});
const paiDoBanco = (c: Cor, i: number, sku: string | null = c.sku) => ({
  variante_key: c.chave, variante_ordem: i + 1, cor_nome: c.nome, apelido_nome: c.apelido, sku_cor: sku, nome: c.nomePai, titulo: c.tituloPai,
});

/** As sublinhas na ORDEM em que o servidor as manda (cada par = cor × tamanho). */
type Seq = [Cor, string][];
const SEQ_2X2: Seq = [[PRETO, "P"], [PRETO, "M"], [OFF, "P"], [OFF, "M"]];

/** `linhas` do retrato/vivo: produto · (pai da cor antes da 1ª filha dela, se `comPai`) · filhas — como o banco emite. */
function linhas(seq: Seq, comPai: boolean, valoresPai: Record<string, string | null | undefined> = {}, sufixoNomeVar = "") {
  const out: unknown[] = [linhaProduto];
  const vistas = new Set<string>();
  for (const [c, t] of seq) {
    if (comPai && !vistas.has(c.chave)) { vistas.add(c.chave); out.push(linhaPai(c, valoresPai)); }
    out.push(linhaVar(c, t, sufixoNomeVar));
  }
  return out;
}

function produtoCru(o: {
  seq?: Seq; comLinhasPai?: boolean; pais?: ReturnType<typeof paiDoBanco>[] | null; estado?: "nao_integravel" | "integravel";
  retratoPai?: Record<string, string | null | undefined>;
  /** acrescentado ao `nome` de cada VARIANTE do retrato (o vivo não leva) — prova de que as sublinhas vêm do retrato. */
  sufixoNomeRetrato?: string;
}) {
  const seq = o.seq ?? SEQ_2X2;
  const cores = [...new Map(seq.map(([c]) => [c.chave, c])).values()];
  const estado = o.estado ?? "nao_integravel";
  return {
    modelo_id: "m1", origem: "interno", colecao: null, etapa: null, estado, marcado_em: null, integrado_em: null, rev: 1,
    raw: {
      nome: "Vestido Suelen", ref: "VESU0012", preco_anterior: null, preco_venda: 199.9, peso_kg: 0.3, ncm: null, titulo_pagina: null,
      descricao_produto: null, comprimento_cm: null, largura_cm: null, altura_cm: null, fotos_modelo: [], tamanho_tipo: "letra",
    },
    vivo: { v: 6, campos: CAMPOS, linhas: linhas(seq, o.comLinhasPai ?? true) },
    // `integravel` mostra o RETRATO (fonte das sublinhas); o dele pode divergir do vivo (`retratoPai` troca valores do pai)
    retrato: estado === "integravel"
      ? { v: 6, campos: CAMPOS, linhas: linhas(seq, o.comLinhasPai ?? true, o.retratoPai, o.sufixoNomeRetrato) }
      : null,
    retrato_difere: [], faltas: [], completo: true,
    pais: o.pais === undefined ? cores.map((c, i) => paiDoBanco(c, i)) : o.pais,
    sublinhas: seq.map(([c, t], i) => ({
      variante_key: c.chave, tamanho_key: t, variante_ordem: cores.indexOf(c) + 1, tamanho_ordem: i + 1,
      cor_nome: c.nome, apelido_nome: c.apelido, tamanho: t, sku_id: null, sku: `${c.sku}${t}`, sku_rev: null, manual: false,
    })),
    gates: G,
  };
}

const montados: { unmount: () => void }[] = [];
afterEach(() => { while (montados.length) montados.pop()!.unmount(); document.body.replaceChildren(); });

/** `selecao` liga a coluna do checkbox (`onMarcar`) e `integravel` a coluna "Integrável" (`integravelCelula`) — como a ProdutosAba real quando `pode.editar`. */
type Extras = { selecao?: boolean; integravel?: boolean };
async function montar(cru: ReturnType<typeof produtoCru>, abrir = true, colunas: string[] = CAMPOS, extras: Extras = {}) {
  const l = lerLista({
    pagina: 1, por_pagina: 50, total: 1, contagens: { nao_integrados: 1, integrados: 0, todos: 1 }, campos: colunas,
    opcoes: { colecoes: [], etapas: [] }, pode: { editar: true, ver_custos: true, super: false, keywords: true },
    keywords: null, produtos: [cru],
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const rascunhoDe = (p: ProdutoLista): Rascunho => novoRascunho(p);
  await act(async () => {
    root.render(createElement(ProdutosTabela, {
      lista: l, rascunhoDe, previas: {}, salvando: false, onAtualizar: () => {}, onKeywords: () => {}, onFotos: () => {},
      estadoCelula: () => createElement("span", null, "estado"),
      ...(extras.integravel ? { integravelCelula: () => createElement("span", null, "integravel") } : {}),
      ...(extras.selecao ? { selecao: { todos: false, alguns: false, onTodos: () => {}, marcado: () => false, onMarcar: () => {} } } : {}),
    }));
  });
  montados.push({ unmount: () => act(() => { root.unmount(); }) });
  if (abrir) {
    const seta = container.querySelector("tbody button[aria-expanded]") as HTMLButtonElement;
    await act(async () => { seta.click(); });
  }
  const trs = () => Array.from(container.querySelectorAll<HTMLTableRowElement>("tbody tr"));
  return {
    container, trs,
    cabecalhos: () => Array.from(container.querySelectorAll<HTMLTableRowElement>('[data-testid="pai-cor"]')),
    // sublinha = linha cuja célula de tipo (td1) diz "sublinha"
    sublinhas: () => trs().filter((tr) => tr.cells[1]?.textContent === "sublinha"),
    celula: (tr: HTMLTableRowElement, campo: string) => tr.cells[2 + CAMPOS.indexOf(campo)],
  };
}
const valorDe = (el: Element | undefined) => (el?.querySelector("input") as HTMLInputElement | null)?.value ?? el?.textContent ?? "";

describe("ProdutosTabela — cabeçalho por cor sobre as sublinhas", () => {
  it("2 cores × 2 tamanhos: 1 cabeçalho por cor, ANTES das suas 2 sublinhas e DEPOIS das da cor anterior", async () => {
    const v = await montar(produtoCru({}));
    const cab = v.cabecalhos();
    expect(cab).toHaveLength(2);
    expect(v.sublinhas()).toHaveLength(4);
    // o 1º cabeçalho é o da cor Preto: SKU, nome e título do PAI (sem tamanho)
    expect(cab[0].textContent).toContain("VESU0012PR");
    expect(cab[0].textContent).toContain("Vestido Suelen Preto");
    expect(cab[0].textContent).toContain("Vestido Suelen Preto | Loja Teste");
    expect(cab[1].textContent).toContain("VESU0012OW");
    // célula de tipo = "pai por cor" (a das sublinhas diz "sublinha")
    expect(cab[0].cells[1].textContent).toBe("pai por cor");
    // ordem das linhas: cabeçalho A < A·P < A·M < cabeçalho B < B·P < B·M
    const todas = v.trs();
    const idxCabA = todas.indexOf(cab[0]);
    const idxCabB = todas.indexOf(cab[1]);
    const sub = v.sublinhas().map((tr) => todas.indexOf(tr));
    expect(idxCabA).toBeLessThan(sub[0]);
    expect(sub[0]).toBeLessThan(sub[1]);
    expect(sub[1]).toBeLessThan(idxCabB);
    expect(idxCabB).toBeLessThan(sub[2]);
    expect(sub[2]).toBeLessThan(sub[3]);
    // colado: o cabeçalho vem logo antes da 1ª sublinha da cor dele
    expect(sub[0]).toBe(idxCabA + 1);
    expect(sub[2]).toBe(idxCabB + 1);
  });

  it("o cabeçalho é só leitura: nenhum input, botão ou select dentro do <tr> do pai", async () => {
    const v = await montar(produtoCru({}));
    expect(v.cabecalhos()).toHaveLength(2); // (sem isto o laço abaixo passaria vazio)
    for (const tr of v.cabecalhos()) {
      expect(tr.querySelector("input, button, select, textarea")).toBeNull();
      // e tem o MESMO nº de células que a linha do produto (a tabela não "entorta")
      expect(tr.cells.length).toBe(v.trs()[0].cells.length);
    }
  });

  // Ruling P19 (M5 da revisão T6): a tela real passa `selecao` (coluna do checkbox) e `integravelCelula` (coluna "Integrável") quando a pessoa pode editar; o cabeçalho
  // precisa ter EXATAMENTE as mesmas células que a linha do produto nos 4 casos, e cada texto cai na coluna certa (nome do pai sob "Nome", tipo sob "Estado").
  for (const [rotulo, extras] of [["sem as colunas extras", {}], ["com a coluna do checkbox (onMarcar)", { selecao: true }], ["com a coluna Integrável (integravelCelula)", { integravel: true }],
    ["com as duas", { selecao: true, integravel: true }]] as [string, Extras][]) {
    it(`o cabeçalho acompanha as colunas da linha do produto — ${rotulo}`, async () => {
      const v = await montar(produtoCru({}), true, CAMPOS, extras);
      const off = (extras.selecao ? 1 : 0) + (extras.integravel ? 1 : 0);
      const produto = v.trs()[0];
      expect(v.cabecalhos()).toHaveLength(2);
      for (const tr of v.cabecalhos()) {
        expect(tr.cells.length).toBe(produto.cells.length);
        expect(tr.querySelector("input, button, select, textarea")).toBeNull();
      }
      const [a, b] = v.cabecalhos();
      const sel = extras.selecao ? 1 : 0;
      expect(a.cells[1 + sel].textContent).toBe("pai por cor"); // o tipo fica logo depois da seta, sob "Estado"
      expect(a.cells[2 + off + CAMPOS.indexOf("nome")].textContent).toBe("Vestido Suelen Preto"); // sob "Nome"
      expect(a.cells[2 + off + CAMPOS.indexOf("ref_sku")].textContent).toBe("VESU0012PR"); // sob "REF/SKU"
      expect(b.cells[2 + off + CAMPOS.indexOf("ref_sku")].textContent).toBe("VESU0012OW");
      // as sublinhas seguem alinhadas: mesma largura que o produto e o tamanho sob "Tamanho"
      const subs = v.trs().filter((tr) => tr.cells[1 + sel]?.textContent === "sublinha");
      expect(subs).toHaveLength(4);
      for (const tr of subs) expect(tr.cells.length).toBe(produto.cells.length);
      expect(subs.map((tr) => valorDe(tr.cells[2 + off + CAMPOS.indexOf("tamanho")]))).toEqual(["P", "M", "P", "M"]);
    });
  }

  it("cada coluna mostra o do PAI: nome, REF/SKU, cor base, cor apelido, título; tamanho (e o resto) fica vazio", async () => {
    const v = await montar(produtoCru({}));
    const [a, b] = v.cabecalhos();
    expect(v.celula(a, "nome").textContent).toBe("Vestido Suelen Preto");
    expect(v.celula(a, "ref_sku").textContent).toBe("VESU0012PR");
    expect(v.celula(a, "cor_base").textContent).toBe("Preto");
    expect(v.celula(a, "cor_apelido").textContent).toBe("Carvão");
    expect(v.celula(a, "titulo").textContent).toBe("Vestido Suelen Preto | Loja Teste");
    expect(v.celula(a, "tamanho").textContent).toBe(""); // o pai não tem tamanho
    // cor sem apelido: "—" (mesmo traço das sublinhas)
    expect(v.celula(b, "cor_apelido").textContent).toBe("—");
  });

  it("a linha das sublinhas NÃO muda: o índice da sublinha é o da lista plana (valores certos em cada linha)", async () => {
    const v = await montar(produtoCru({}));
    const tamanhos = v.sublinhas().map((tr) => valorDe(v.celula(tr, "tamanho")));
    expect(tamanhos).toEqual(["P", "M", "P", "M"]);
    const nomes = v.sublinhas().map((tr) => valorDe(v.celula(tr, "nome")));
    expect(nomes).toEqual(["Vestido Suelen Preto P", "Vestido Suelen Preto M", "Vestido Suelen Off White P", "Vestido Suelen Off White M"]);
  });

  it("sublinhas de uma cor que chegam NÃO contíguas ficam juntas sob 1 só cabeçalho; os valores seguem certos", async () => {
    // servidor mandou Preto·P, Off·P, Preto·M (fora de ordem): 2 cabeçalhos (nunca 3), Preto = [P, M] e Off = [P]
    const v = await montar(produtoCru({ seq: [[PRETO, "P"], [OFF, "P"], [PRETO, "M"]] }));
    expect(v.cabecalhos()).toHaveLength(2);
    expect(v.sublinhas()).toHaveLength(3);
    const todas = v.trs();
    const [cabA, cabB] = v.cabecalhos();
    const dentro = (cab: HTMLTableRowElement, ate: HTMLTableRowElement | null) =>
      todas.slice(todas.indexOf(cab) + 1, ate ? todas.indexOf(ate) : undefined).filter((tr) => tr.cells[1]?.textContent === "sublinha");
    expect(dentro(cabA, cabB).map((tr) => valorDe(v.celula(tr, "tamanho")))).toEqual(["P", "M"]);
    expect(dentro(cabB, null).map((tr) => valorDe(v.celula(tr, "tamanho")))).toEqual(["P"]);
    expect(dentro(cabA, cabB).map((tr) => valorDe(v.celula(tr, "nome")))).toEqual(["Vestido Suelen Preto P", "Vestido Suelen Preto M"]);
  });

  // Ruling P19 (M4 da revisão T6): o teste antigo "chaves únicas" só comparava `className`. Chave React duplicada ou ausente não quebra o render: o React só
  // AVISA (`console.error`) — então o teste olha os avisos de verdade ao abrir o produto (2×2, cores não contíguas, integrável) e exige zero.
  it("chaves React únicas: abrir o produto não gera nenhum aviso de chave duplicada/ausente (2×2, cores não contíguas, integrável)", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await montar(produtoCru({}));
      await montar(produtoCru({ seq: [[PRETO, "P"], [OFF, "P"], [PRETO, "M"]] }));
      await montar(produtoCru({ estado: "integravel" }));
      const avisos = erro.mock.calls.map((c) => c.map(String).join(" ")).filter((m) => /same key|unique "key"|key prop/i.test(m));
      expect(avisos).toEqual([]);
    } finally {
      erro.mockRestore();
    }
  });

  it("fundo do cabeçalho DISTINTO do das sublinhas (só por token do tema)", async () => {
    const v = await montar(produtoCru({}));
    const [cab] = v.cabecalhos();
    const [sub] = v.sublinhas();
    expect(cab.className).not.toBe(sub.className);
    expect(cab.className).toMatch(/\bbg-/); // tem fundo próprio
    expect(cab.className).not.toMatch(/\bbg-muted\/20\b/); // o das sublinhas
    expect(cab.className).not.toMatch(/#[0-9a-f]{3,8}|hsl\(|rgb\(/i); // cor crua é proibida (anti-drift)
  });

  it("produto SEM `pais` ([]): como hoje — 0 cabeçalhos e as 4 sublinhas soltas", async () => {
    const v = await montar(produtoCru({ pais: [], comLinhasPai: false }));
    expect(v.cabecalhos()).toHaveLength(0);
    expect(v.sublinhas()).toHaveLength(4);
    // `pais` fora do JSON (banco antigo) = o mesmo
    const velho = produtoCru({ comLinhasPai: false });
    delete (velho as { pais?: unknown }).pais;
    const w = await montar(velho);
    expect(w.cabecalhos().length).toBe(0);
    expect(w.sublinhas().length).toBe(4);
  });

  it("sem `pais` não há cabeçalho NEM com linhas `pai` no vivo (o gatilho é `pais`, não a linha)", async () => {
    const v = await montar(produtoCru({ pais: [], comLinhasPai: true }));
    expect(v.cabecalhos()).toHaveLength(0);
    expect(v.sublinhas()).toHaveLength(4);
  });

  it("fechado (seta não clicada): nem cabeçalho nem sublinha", async () => {
    const v = await montar(produtoCru({}), false);
    expect(v.cabecalhos()).toHaveLength(0);
    expect(v.sublinhas()).toHaveLength(0);
    expect(v.trs()).toHaveLength(1); // só a linha do produto
  });

  it("a tabela continua com 1 linha por PRODUTO: a linha do produto não vira cabeçalho e segue editável", async () => {
    const v = await montar(produtoCru({}));
    const produto = v.trs()[0];
    expect(produto.querySelector('[data-testid="pai-cor"]')).toBeNull();
    expect(produto.getAttribute("data-testid")).toBeNull();
    expect(produto.querySelector("button[aria-expanded='true']")).not.toBeNull();
    expect(produto.querySelector("input")).not.toBeNull();
  });
});

describe("cabeçalho por cor — de onde vem cada valor (A6: a MESMA fonte das sublinhas)", () => {
  it("só `pais` (sem linha `pai` na fonte): o cabeçalho sai de `pais` — SKU, nome, título e cor", async () => {
    const v = await montar(produtoCru({ comLinhasPai: false }));
    const [a] = v.cabecalhos();
    expect(a.textContent).toContain("VESU0012PR");
    expect(v.celula(a, "nome").textContent).toBe("Vestido Suelen Preto");
    expect(v.celula(a, "titulo").textContent).toBe("Vestido Suelen Preto | Loja Teste");
    expect(v.celula(a, "cor_base").textContent).toBe("Preto");
    expect(v.celula(a, "cor_apelido").textContent).toBe("Carvão");
  });

  it("pai sem SKU em `pais` e sem linha: SKU = '—'", async () => {
    const v = await montar(produtoCru({ comLinhasPai: false, pais: [paiDoBanco(PRETO, 0, null), paiDoBanco(OFF, 1)] }));
    const [a, b] = v.cabecalhos();
    expect(v.celula(a, "ref_sku").textContent).toBe("—");
    expect(v.celula(b, "ref_sku").textContent).toBe("VESU0012OW");
  });

  it("integrável: vale a linha `pai` do RETRATO (o que o ERP recebe), não o `pais` de hoje", async () => {
    // o retrato gravou o SKU antigo; o vivo (`pais`) já está com o novo Formato do SKU
    const v = await montar(produtoCru({ estado: "integravel", retratoPai: { ref_sku: "ANTIGO0012PR" } }));
    const [a, b] = v.cabecalhos();
    expect(v.celula(a, "ref_sku").textContent).toBe("ANTIGO0012PR");
    expect(a.textContent).not.toContain("VESU0012PR");
    expect(v.celula(b, "ref_sku").textContent).toBe("ANTIGO0012PR"); // o mesmo valor foi gravado nas 2 linhas pai
  });

  it("integrável: SKU `null` GRAVADO na linha do retrato é '—' — não vaza o SKU do `pais` (nada de SKU que o ERP não recebeu)", async () => {
    const v = await montar(produtoCru({ estado: "integravel", retratoPai: { ref_sku: null } }));
    const [a] = v.cabecalhos();
    expect(v.celula(a, "ref_sku").textContent).toBe("—");
    expect(a.textContent).not.toContain("VESU0012PR");
  });

  it("integrável cujo retrato NÃO tem a chave (campo marcado depois): cai no `pais` só para o que a linha não tem", async () => {
    const v = await montar(produtoCru({ estado: "integravel", retratoPai: { ref_sku: undefined } }));
    const [a] = v.cabecalhos();
    expect(v.celula(a, "ref_sku").textContent).toBe("VESU0012PR"); // a linha não tem `ref_sku` → `pais`
    expect(v.celula(a, "nome").textContent).toBe("Vestido Suelen Preto"); // o resto segue da linha
  });

  it("integrável: as SUBLINHAS também vêm do retrato (o nome da variante só existe no retrato) e saem sob os 2 cabeçalhos", async () => {
    const v = await montar(produtoCru({ estado: "integravel", sufixoNomeRetrato: " (retrato)" }));
    expect(v.cabecalhos()).toHaveLength(2);
    expect(v.sublinhas()).toHaveLength(4);
    expect(v.sublinhas().map((tr) => valorDe(v.celula(tr, "nome")))).toEqual([
      "Vestido Suelen Preto P (retrato)", "Vestido Suelen Preto M (retrato)",
      "Vestido Suelen Off White P (retrato)", "Vestido Suelen Off White M (retrato)",
    ]);
  });

  it("sem coluna de cor exibida: a cor aparece na célula de tipo, com corApelidoLabel (cor - apelido; sem apelido só a cor)", async () => {
    // lista só com Nome/REF/Título — as linhas `pai` seguem trazendo cor_base/cor_apelido em `valores`
    const v = await montar(produtoCru({}), true, ["nome", "ref_sku", "titulo"]);
    const [a, b] = v.cabecalhos();
    expect(a.cells[1].textContent).toContain("pai por cor");
    expect(a.cells[1].textContent).toContain("Preto - Carvão");
    expect(b.cells[1].textContent).toContain("Off White");
    expect(b.cells[1].textContent).not.toContain(" - "); // sem apelido: só a cor
    // N1 (revisão T6): um espaço entre "pai por cor" e a cor — sem ele, leitor de tela/cópia que ignora o `display:block` cola "pai por corPreto"
    expect(a.cells[1].textContent).toBe("pai por cor Preto - Carvão");
    expect(b.cells[1].textContent).toBe("pai por cor Off White");
  });

  // Ruling P19 (M6 da revisão T6): o gatilho é "falta a coluna COR BASE", não "falta qualquer coluna de cor" — com só o Apelido na tela, a cor sem apelido saía "pai por cor … —"
  // sem dizer qual era a cor (o `corApelidoLabel` já junta cor + apelido).
  it("só a coluna Cor apelido exibida (sem Cor base): a cor vai na célula de tipo, inclusive a cor SEM apelido", async () => {
    const colunas = ["nome", "ref_sku", "cor_apelido", "titulo"];
    const v = await montar(produtoCru({}), true, colunas);
    const [a, b] = v.cabecalhos();
    expect(a.cells[1].textContent).toBe("pai por cor Preto - Carvão");
    expect(b.cells[1].textContent).toBe("pai por cor Off White");
    expect(b.cells[2 + colunas.indexOf("cor_apelido")].textContent).toBe("—"); // a coluna do apelido segue dizendo "—" (a cor está no tipo)
  });

  it("só a coluna Cor base exibida (sem Cor apelido): a cor já está na coluna — o tipo fica só 'pai por cor'", async () => {
    const v = await montar(produtoCru({}), true, ["nome", "ref_sku", "cor_base", "titulo"]);
    const [a] = v.cabecalhos();
    expect(a.cells[1].textContent).toBe("pai por cor");
    expect(a.cells[2 + 2].textContent).toBe("Preto");
  });

  it("com coluna de cor exibida: a célula de tipo é SÓ 'pai por cor' (a cor já está na coluna)", async () => {
    const v = await montar(produtoCru({}));
    const [a] = v.cabecalhos();
    expect(a.cells[1].textContent).toBe("pai por cor");
  });
});
