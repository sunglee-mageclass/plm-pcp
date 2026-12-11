// @vitest-environment happy-dom
// Exportar dados › Produto editável (Task 4): célula editável / só-leitura / travada na PreviaTabela + função pura do motivo.
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { aplicarEdicaoSuja, produtosComNcmInvalido } from "@/lib/exportar/sujas";
import { MSG_NCM_INVALIDO } from "@/lib/ncm";
import { PreviaTabela, estadoCelula, keywordsVoltouAoOriginal, motivoTravado } from "@/components/exportar/PreviaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rotulos = new Map([
  ["ncm", "NCM"],
  ["preco_venda", "Preço de venda"],
  ["preco_atacado", "Preço de atacado"],
  ["cor_base", "Cor base"],
  ["categoria", "Categoria"],
]);

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function montar(extra: Record<string, unknown>, linhas: Record<string, unknown>[], colunas: string[]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      createElement(PreviaTabela, {
        colunas,
        linhas,
        rotulos,
        setOrdem: () => {},
        largura: [],
        setLargura: () => {},
        congeladas: [],
        setCongeladas: () => {},
        ...extra,
      } as any),
    );
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function digitar(input: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const base = { _modelo_id: "m1", _rev: 3, _origem: "interno", _integracao_estado: "nao_integravel" };

describe("motivoTravado / estadoCelula (puras)", () => {
  it("integravel e integrado → motivo da Integração, em qualquer coluna editável", () => {
    expect(motivoTravado("ncm", "interno", "integrado", true, true)).toBe("Produto na Integração (bloqueado)");
    expect(motivoTravado("preco_venda", "interno", "integravel", true, true)).toBe("Produto na Integração (bloqueado)");
  });
  it("preço de venda de comprado → derivado; vale também sem permissão (o motivo estrutural vem antes)", () => {
    expect(motivoTravado("preco_venda", "revenda", "nao_integravel", true, true)).toBe("Preço de compra (derivado)");
    expect(motivoTravado("preco_venda", "importado", "", false, false)).toBe("Preço de compra (derivado)");
  });
  it("preço sem permissão → motivo de permissão; atacado checa só a permissão de atacado", () => {
    expect(motivoTravado("preco_venda", "interno", "", false, true)).toBe("Sem permissão para editar preço");
    expect(motivoTravado("preco_atacado", "interno", "", true, false)).toBe("Sem permissão para editar preço");
    expect(motivoTravado("preco_atacado", "interno", "", false, true)).toBeNull();
  });
  it("editável liberado → null; coluna só-leitura nunca é 'travada'", () => {
    expect(motivoTravado("ncm", "interno", "nao_integravel", false, false)).toBeNull();
    expect(motivoTravado("cor_base", "interno", "integrado", true, true)).toBeNull();
    expect(estadoCelula("cor_base", "interno", "integrado", true, true)).toEqual({ tipo: "leitura" });
  });
  it("estadoCelula: texto/money/dropdown editáveis; taxonomia travada se a linha está travada", () => {
    expect(estadoCelula("ncm", "interno", "", false, false)).toEqual({ tipo: "editavel", entrada: "texto" });
    expect(estadoCelula("preco_venda", "interno", "", true, false)).toEqual({ tipo: "editavel", entrada: "money" });
    expect(estadoCelula("categoria", "interno", "", true, true)).toEqual({ tipo: "editavel", entrada: "dropdown" });
    expect(estadoCelula("categoria", "interno", "integrado", true, true)).toEqual({
      tipo: "travada",
      motivo: "Produto na Integração (bloqueado)",
    });
  });
});

describe("produtosComNcmInvalido — trava o Salvar da Visão Geral", () => {
  it("lista só quem EDITOU o NCM e ele não fecha 8 números (mudou em relação ao original)", () => {
    const sujas = new Map<string, Record<string, unknown>>([
      ["a", { ncm: "6109" }], // curto → acusa
      ["b", { ncm: "61091000" }], // 8 números → ok
      ["c", { ncm: "" }], // limpou → ok
      ["d", { nome: "Outro" }], // não tocou no NCM → ok
      ["e", { ncm: "111111" }], // igual ao antigo curto: nada mudou → ok
    ]);
    const originais = new Map<string, unknown>([["e", "111111"], ["a", "6204.43.00"]]);
    expect(produtosComNcmInvalido(sujas, originais)).toEqual(["a"]);
  });
  it("sem o original conhecido, o editado é comparado com vazio", () => {
    expect(produtosComNcmInvalido(new Map([["a", { ncm: "123" }]]))).toEqual(["a"]);
  });
});

describe("PreviaTabela — edição inline", () => {
  it("(a) célula editável (ncm) mostra input e digitar chama onEditarCelula(modeloId, key, valor)", () => {
    const onEditarCelula = vi.fn();
    const el = montar({ editavel: true, onEditarCelula }, [{ ...base, ncm: "6204" }], ["ncm"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe("6204");
    digitar(input, "123");
    expect(onEditarCelula).toHaveBeenCalledTimes(1);
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "ncm", "123");
  });

  // NCM só com 8 números (dono, 11/12): o campo só aceita números (8 no máximo); o valor ANTIGO da linha aparece como veio.
  it("NCM: digitar/colar com ponto e letra grava SÓ os números (8 no máximo); teclado numérico; valor antigo com ponto aparece como veio", () => {
    const onEditarCelula = vi.fn();
    const el = montar({ editavel: true, onEditarCelula }, [{ ...base, ncm: "6204.43.00" }], ["ncm"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input.value).toBe("6204.43.00"); // NÃO é reescrito ao exibir
    expect(input.getAttribute("inputmode")).toBe("numeric");
    digitar(input, "NCM: 6109,10-00 99");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "ncm", "61091000");
  });
  it("NCM editado que não fecha 8 números fica em vermelho com o aviso; o antigo, intocado, não acusa", () => {
    const antigo = montar({ editavel: true }, [{ ...base, ncm: "6204" }], ["ncm"]);
    expect((antigo.querySelector("td input") as HTMLInputElement).getAttribute("aria-invalid")).toBeNull();
    act(() => root?.unmount()); host?.remove();
    const sujas = new Map([["m1", { ncm: "6109" }]]);
    const el = montar({ editavel: true, sujas }, [{ ...base, ncm: "6204.43.00" }], ["ncm"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("title")).toBe(MSG_NCM_INVALIDO);
  });

  it("mostra o valor sujo (editado) no lugar do valor da linha", () => {
    const sujas = new Map([["m1", { ncm: "9999" }]]);
    const el = montar({ editavel: true, sujas }, [{ ...base, ncm: "6204" }], ["ncm"]);
    expect((el.querySelector("td input") as HTMLInputElement).value).toBe("9999");
  });

  it("preço editável usa o MoneyInput e emite o valor canônico", () => {
    const onEditarCelula = vi.fn();
    const el = montar(
      { editavel: true, onEditarCelula, podeEditarPrecoVarejo: true },
      [{ ...base, preco_venda: "10" }],
      ["preco_venda"],
    );
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input).not.toBeNull();
    digitar(input, "129,90");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "preco_venda", "129.90");
  });

  it("(b) preco_venda com _origem=revenda: esmaecida, sem input, title com o motivo", () => {
    const el = montar(
      { editavel: true, podeEditarPrecoVarejo: true },
      [{ ...base, _origem: "revenda", preco_venda: "50" }],
      ["preco_venda"],
    );
    const td = el.querySelector("td") as HTMLElement;
    expect(td.querySelector("input")).toBeNull();
    expect(td.textContent).toBe("50");
    expect(td.getAttribute("title")).toBe("Preço de compra (derivado)");
    expect(td.className).toContain("opacity-60");
    expect(td.className).toContain("text-muted-foreground");
  });

  it("preço sem permissão: esmaecido com motivo de permissão", () => {
    const el = montar({ editavel: true }, [{ ...base, preco_atacado: "30" }], ["preco_atacado"]);
    const td = el.querySelector("td") as HTMLElement;
    expect(td.querySelector("input")).toBeNull();
    expect(td.getAttribute("title")).toBe("Sem permissão para editar preço");
  });

  it("(c) _integracao_estado=integrado: esmaecida, sem input", () => {
    const el = montar({ editavel: true }, [{ ...base, _integracao_estado: "integrado", ncm: "6204" }], ["ncm"]);
    const td = el.querySelector("td") as HTMLElement;
    expect(td.querySelector("input")).toBeNull();
    expect(td.textContent).toBe("6204");
    expect(td.getAttribute("title")).toBe("Produto na Integração (bloqueado)");
    expect(td.className).toContain("opacity-60");
  });

  it("célula só-leitura por natureza (variante e derivada): texto normal, NÃO esmaecido, sem input", () => {
    const el = montar({ editavel: true }, [{ ...base, cor_base: "Azul", grupo: "Vestuário" }], ["cor_base", "grupo"]);
    const tds = Array.from(el.querySelectorAll("td")) as HTMLElement[];
    expect(el.querySelector("input")).toBeNull();
    expect(tds.map((t) => t.textContent)).toEqual(["Azul", "Vestuário"]);
    for (const t of tds) expect(t.className).not.toContain("opacity-60");
  });

  it("(d) editavel=false (tecido/aviamento/insumo): nenhuma célula vira input, nem esmaece", () => {
    const el = montar(
      { editavel: false, podeEditarPrecoVarejo: true },
      [{ ...base, _integracao_estado: "integrado", ncm: "6204", preco_venda: "10" }],
      ["ncm", "preco_venda"],
    );
    expect(el.querySelector("input")).toBeNull();
    const tds = Array.from(el.querySelectorAll("td")) as HTMLElement[];
    expect(tds.map((t) => t.textContent)).toEqual(["6204", "10"]);
    for (const t of tds) {
      expect(t.className).not.toContain("opacity-60");
      expect(t.getAttribute("title")).toBe(t.textContent);
    }
  });

  it("editavel=true mas linha sem _modelo_id (nível 2/3): texto puro, sem input", () => {
    const el = montar({ editavel: true }, [{ ncm: "6204" }], ["ncm"]);
    expect(el.querySelector("input")).toBeNull();
    expect(el.querySelector("td")!.textContent).toBe("6204");
  });
});

// Keywords por produto (task 5): a Visão Geral edita o PRÓPRIO do produto (`_keywords_proprio`) no nível 1; o efetivo (`keywords`)
// é o placeholder quando herdado; linhas de cor/SKU e o modo Exportar só mostram o efetivo.
describe("PreviaTabela — Keywords por produto", () => {
  it("catálogo: keywords é editável (texto) e vira 'travada' na Integração, como as demais", () => {
    expect(estadoCelula("keywords", "interno", "nao_integravel", true, true)).toEqual({ tipo: "editavel", entrada: "texto" });
    expect(estadoCelula("keywords", "interno", "integrado", true, true)).toMatchObject({ tipo: "travada" });
    expect(motivoTravado("keywords", "interno", "integravel", true, true)).toBe("Produto na Integração (bloqueado)");
  });

  it("herdado (_keywords_proprio null): input VAZIO e o efetivo (padrão da loja) como placeholder", () => {
    const el = montar({ editavel: true }, [{ ...base, keywords: "verao, linho", _keywords_proprio: null }], ["keywords"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input.value).toBe("");
    expect(input.placeholder).toBe("verao, linho");
  });

  it("próprio: input com o texto do produto e sem placeholder", () => {
    const el = montar({ editavel: true }, [{ ...base, keywords: "so deste", _keywords_proprio: "so deste" }], ["keywords"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input.value).toBe("so deste");
    expect(input.placeholder).toBe("");
  });

  it("editar chama onEditarCelula(modeloId, 'keywords', texto); o valor sujo vence o da linha", () => {
    const onEditarCelula = vi.fn();
    const el = montar({ editavel: true, onEditarCelula }, [{ ...base, keywords: "padrao", _keywords_proprio: null }], ["keywords"]);
    digitar(el.querySelector("td input") as HTMLInputElement, "novas, kw");
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "keywords", "novas, kw");
  });

  it("valor sujo (inclusive '' = esvaziar o próprio) aparece no input", () => {
    const sujas = new Map([["m1", { keywords: "" }]]);
    const el = montar({ editavel: true, sujas }, [{ ...base, keywords: "x", _keywords_proprio: "x" }], ["keywords"]);
    expect((el.querySelector("td input") as HTMLInputElement).value).toBe("");
  });

  it("voltar ao original não deixa sujo: digitar só espaços num herdado, ou repor o texto salvo, emite undefined", () => {
    const onEditarCelula = vi.fn();
    const el = montar({ editavel: true, onEditarCelula }, [{ ...base, keywords: "padrao", _keywords_proprio: null }], ["keywords"]);
    digitar(el.querySelector("td input") as HTMLInputElement, "   ");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "keywords", undefined);
    expect(keywordsVoltouAoOriginal("a, b", "a, b")).toBe(true);
    expect(keywordsVoltouAoOriginal("a, b ", "a, b")).toBe(false);
    expect(keywordsVoltouAoOriginal("", null)).toBe(true);
    expect(keywordsVoltouAoOriginal("x", null)).toBe(false);
    expect(keywordsVoltouAoOriginal("", "a")).toBe(false); // esvaziar um próprio = alteração (volta a herdar)
  });

  it("herdado: digitar exatamente o padrão da loja (aparado) = sem edição (undefined); digitar diferente = suja", () => {
    const onEditarCelula = vi.fn();
    const el = montar({ editavel: true, onEditarCelula }, [{ ...base, keywords: "verao, linho", _keywords_proprio: null }], ["keywords"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    digitar(input, " verao, linho ");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "keywords", undefined);
    digitar(input, "verao, linho, novo");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "keywords", "verao, linho, novo");
    expect(keywordsVoltouAoOriginal("padrao", null, "padrao")).toBe(true);
    expect(keywordsVoltouAoOriginal("outro", null, "padrao")).toBe(false);
    // produto COM próprio: igual ao padrão da loja é uma edição real (passa a ter próprio igual ao padrão)
    expect(keywordsVoltouAoOriginal("padrao", "meu", "padrao")).toBe(false);
  });

  it("nível 2 (linha de cor, tem _variante_ordem): só leitura mesmo com _keywords_proprio — mostra o efetivo", () => {
    const el = montar(
      { editavel: true },
      [{ ...base, _variante_ordem: 1, keywords: "efetivo", _keywords_proprio: "proprio" }],
      ["keywords"],
    );
    expect(el.querySelector("input")).toBeNull();
    expect(el.querySelector("td")!.textContent).toBe("efetivo");
  });

  it("modo Exportar (editavel=false): texto do efetivo, sem input", () => {
    const el = montar({ editavel: false }, [{ ...base, keywords: "efetivo", _keywords_proprio: null }], ["keywords"]);
    expect(el.querySelector("input")).toBeNull();
    expect(el.querySelector("td")!.textContent).toBe("efetivo");
  });

  it("produto integrado: esmaecida, sem input, mostra o efetivo", () => {
    const el = montar({ editavel: true }, [{ ...base, _integracao_estado: "integrado", keywords: "efetivo", _keywords_proprio: null }], ["keywords"]);
    expect(el.querySelector("input")).toBeNull();
    expect(el.querySelector("td")!.textContent).toBe("efetivo");
    expect(el.querySelector("td")!.getAttribute("title")).toBe("Produto na Integração (bloqueado)");
  });
});

describe("aplicarEdicaoSuja — voltar ao original (undefined) não deixa o produto sujo", () => {
  it("grava a chave; undefined tira só ela; produto sem mais nada sai do Map", () => {
    const a = aplicarEdicaoSuja(new Map(), "m1", "keywords", "x");
    expect(a.sujas.get("m1")).toEqual({ keywords: "x" });
    expect(a.produtoLimpo).toBe(false);
    const b = aplicarEdicaoSuja(new Map([["m1", { keywords: "x", ncm: "1" }]]), "m1", "keywords", undefined);
    expect(b.sujas.get("m1")).toEqual({ ncm: "1" });
    expect(b.produtoLimpo).toBe(false);
    const c = aplicarEdicaoSuja(a.sujas, "m1", "keywords", undefined);
    expect(c.sujas.has("m1")).toBe(false);
    expect(c.produtoLimpo).toBe(true);
    expect(a.sujas.has("m1")).toBe(true); // não muta o Map anterior
  });
  it("'' (esvaziar um próprio) NÃO é undefined: fica sujo", () => {
    expect(aplicarEdicaoSuja(new Map(), "m1", "keywords", "").sujas.get("m1")).toEqual({ keywords: "" });
  });
});
