// @vitest-environment happy-dom
// Setas ao vivo nas telas de trabalho conjunto (Deploy E, parte e, Tarefa 1) — a âncora de DOM (`src/lib/colab/ancora-dom.ts`).
// O happy-dom não tem layout: o teste troca `getBoundingClientRect` e as cinco medidas de rolagem por valores fixos (molde de
// `colab-presence-overlay-zindex.test.ts`). TODO scope de teste define as cinco medidas; o padrão é 800 × 2000 (conteúdo 820 de largura,
// sem rolagem) e a caixa do scope na janela é {0, 0, 800, 600}: sem isso o caso cairia em `null` pelo motivo errado.
// Cada caso de `null` tem um CONTROLE no mesmo cenário que desenha: prova que o `null` vem da regra testada e não de um cenário quebrado.
import { describe, it, expect, afterEach } from "vitest";
import type { Ancora } from "@/lib/mural/ancora";
import {
  ancoraDoPonteiro, canalDoRegistro, pontoDaAncora, PREFIXO_CAMPO, PREFIXO_TELA,
} from "@/lib/colab/ancora-dom";

type Caixa = { left: number; top: number; width: number; height: number };
type Medidas = { clientWidth: number; scrollWidth: number; scrollHeight: number; scrollLeft: number; scrollTop: number };

const MEDIDAS_PADRAO: Medidas = { clientWidth: 800, scrollWidth: 820, scrollHeight: 2000, scrollLeft: 0, scrollTop: 0 };
const CAIXA_PADRAO: Caixa = { left: 0, top: 0, width: 800, height: 600 };

function pôrCaixa(el: Element, c: Caixa) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ left: c.left, top: c.top, width: c.width, height: c.height, right: c.left + c.width, bottom: c.top + c.height, x: c.left, y: c.top, toJSON: () => ({}) } as DOMRect);
}

function pôrMedidas(el: Element, m: Medidas) {
  for (const k of Object.keys(m) as (keyof Medidas)[]) Object.defineProperty(el, k, { value: m[k], configurable: true });
}

function criarScope(caixa: Partial<Caixa> = {}, medidas: Partial<Medidas> = {}): HTMLElement {
  const scope = document.createElement("div");
  document.body.appendChild(scope);
  pôrCaixa(scope, { ...CAIXA_PADRAO, ...caixa });
  pôrMedidas(scope, { ...MEDIDAS_PADRAO, ...medidas });
  return scope;
}

function criarCampo(scope: HTMLElement, path: string | null, caixa: Caixa | null, tag = "input"): HTMLElement {
  const el = document.createElement(tag);
  if (path !== null) el.setAttribute("data-colab-path", path);
  scope.appendChild(el);
  if (caixa) pôrCaixa(el, caixa);
  return el;
}

const CAIXA_CAMPO: Caixa = { left: 100, top: 200, width: 200, height: 40 };
const RE_CONTEINER = /^tela:\d+:\d+$/;

const elementFromPointOriginal = document.elementFromPoint;
afterEach(() => {
  document.elementFromPoint = elementFromPointOriginal;
  document.body.innerHTML = "";
});

describe("canalDoRegistro", () => {
  it("monta o canal lógico `colab-cursor:<tela>:<id>`", () => {
    const id = "6f1c2a3e-8b41-4d0a-9c55-0e7a2b1d3f90";
    expect(canalDoRegistro("oc-pa", id)).toBe(`colab-cursor:oc-pa:${id}`);
    expect(canalDoRegistro("modelo", "abc_DEF-123")).toBe("colab-cursor:modelo:abc_DEF-123");
    expect(canalDoRegistro("plan-tecido", "x".repeat(64))).toBe(`colab-cursor:plan-tecido:${"x".repeat(64)}`);
  });

  it("id ausente, vazio, com `:` ou longo demais = null", () => {
    expect(canalDoRegistro("oc-pa", null)).toBeNull();
    expect(canalDoRegistro("oc-pa", undefined)).toBeNull();
    expect(canalDoRegistro("oc-pa", "")).toBeNull();
    expect(canalDoRegistro("oc-pa", "a:b")).toBeNull();
    expect(canalDoRegistro("oc-pa", "x".repeat(65))).toBeNull();
  });

  it("id com espaço, quebra de linha ou acento = null (só `[A-Za-z0-9_-]`)", () => {
    expect(canalDoRegistro("explosao", "a b")).toBeNull();
    expect(canalDoRegistro("explosao", "a\nb")).toBeNull();
    expect(canalDoRegistro("explosao", "é")).toBeNull();
    expect(canalDoRegistro("explosao", "a\n")).toBeNull();
  });

  it("os prefixos exportados são os do formato da chave", () => {
    expect(PREFIXO_TELA).toBe("tela:");
    expect(PREFIXO_CAMPO).toBe("c:");
  });
});

describe("ancoraDoPonteiro: campo marcado", () => {
  it("campo marcado vira âncora em fração", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, campo, 150, 210)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
  });

  it("o alvo pode ser um filho do campo marcado (closest)", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO, "div");
    const filho = document.createElement("span");
    campo.appendChild(filho);
    expect(ancoraDoPonteiro(scope, filho, 150, 210)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
  });

  it("campo sem marcação cai no contêiner", () => {
    const scope = criarScope();
    const rotulo = document.createElement("label");
    rotulo.textContent = "Preço";
    scope.appendChild(rotulo);
    const input = criarCampo(scope, null, CAIXA_CAMPO);
    input.setAttribute("id", ":r1:");
    const a = ancoraDoPonteiro(scope, input, 150, 210);
    expect(a?.chave).toMatch(RE_CONTEINER);
  });

  it("marcação de um elemento FORA do scope não vale: cai no contêiner", () => {
    const scope = criarScope();
    const fora = document.createElement("input");
    fora.setAttribute("data-colab-path", "grade:P");
    document.body.appendChild(fora);
    pôrCaixa(fora, CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, fora, 150, 210)?.chave).toMatch(RE_CONTEINER);
  });

  it("path repetido cai no contêiner, e quem recebe `c:<esse path>` com dois elementos = null (Review Focus 2)", () => {
    const scope = criarScope();
    const um = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const dois = criarCampo(scope, "grade:P", { left: 100, top: 300, width: 200, height: 40 });
    expect(ancoraDoPonteiro(scope, um, 150, 210)?.chave).toMatch(RE_CONTEINER);
    expect(ancoraDoPonteiro(scope, dois, 150, 310)?.chave).toMatch(RE_CONTEINER);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toBeNull();
    // controle: com UM só elemento com esse path o mesmo pedido desenha
    dois.remove();
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toEqual({ x: 200, y: 220 });
  });

  it("chave longa demais cai no contêiner (até 200 caracteres com o `c:` vale como campo)", () => {
    const scope = criarScope();
    const longo = criarCampo(scope, "p".repeat(250), CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, longo, 150, 210)?.chave).toMatch(RE_CONTEINER);
    const noLimite = criarCampo(scope, "q".repeat(198), { left: 100, top: 300, width: 200, height: 40 });
    expect(ancoraDoPonteiro(scope, noLimite, 150, 310)?.chave).toBe(`c:${"q".repeat(198)}`);
    const passou = criarCampo(scope, "r".repeat(199), { left: 100, top: 400, width: 200, height: 40 });
    expect(ancoraDoPonteiro(scope, passou, 150, 410)?.chave).toMatch(RE_CONTEINER);
  });

  it("campo com caixa sem área (fechado) cai no contêiner", () => {
    const scope = criarScope();
    const fechado = criarCampo(scope, "grade:P", { left: 100, top: 200, width: 0, height: 0 });
    expect(ancoraDoPonteiro(scope, fechado, 150, 210)?.chave).toMatch(RE_CONTEINER);
  });

  it("scope.querySelectorAll que lança: quem envia cai no contêiner, sem lançar", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    scope.querySelectorAll = (() => { throw new Error("boom"); }) as typeof scope.querySelectorAll;
    expect(() => ancoraDoPonteiro(scope, campo, 150, 210)).not.toThrow();
    expect(ancoraDoPonteiro(scope, campo, 150, 210)?.chave).toMatch(RE_CONTEINER);
  });
});

describe("ancoraDoPonteiro: fora de campo (a assinatura da tela)", () => {
  it("usa a assinatura da tela, em px e com a rolagem", () => {
    const scope = criarScope({ left: 10, top: 50, width: 800, height: 600 }, { scrollLeft: 20, scrollTop: 300 });
    // dx = 410 − 10 + 20 ; dy = 150 − 50 + 300
    expect(ancoraDoPonteiro(scope, scope, 410, 150)).toEqual({ chave: "tela:800:2000", dx: 420, dy: 400 });
  });

  it("arredonda a largura e a altura que entram na chave", () => {
    const scope = criarScope({}, { clientWidth: 799.6, scrollHeight: 1999.4 });
    expect(ancoraDoPonteiro(scope, scope, 10, 10)?.chave).toBe("tela:800:1999");
  });

  it("alvo nulo com ponto válido usa o contêiner", () => {
    const scope = criarScope();
    expect(ancoraDoPonteiro(scope, null, 10, 20)).toEqual({ chave: "tela:800:2000", dx: 10, dy: 20 });
  });

  it("ponteiro sem sentido = null", () => {
    const scope = criarScope();
    expect(ancoraDoPonteiro(scope, null, NaN, 0)).toBeNull();
    expect(ancoraDoPonteiro(scope, scope, 0, NaN)).toBeNull();
    expect(ancoraDoPonteiro(scope, scope, Infinity, 0)).toBeNull();
    expect(ancoraDoPonteiro(scope, scope, 0, -Infinity)).toBeNull();
    // controle: o mesmo scope com ponto bom devolve âncora
    expect(ancoraDoPonteiro(scope, scope, 5, 5)).not.toBeNull();
  });

  it("scope sem tamanho = null (largura 0, altura 0, caixa sem área)", () => {
    expect(ancoraDoPonteiro(criarScope({}, { clientWidth: 0 }), null, 5, 5)).toBeNull();
    expect(ancoraDoPonteiro(criarScope({}, { scrollHeight: 0 }), null, 5, 5)).toBeNull();
    expect(ancoraDoPonteiro(criarScope({ width: 0 }), null, 5, 5)).toBeNull();
    expect(ancoraDoPonteiro(criarScope({ height: 0 }), null, 5, 5)).toBeNull();
  });

  it("tela grande demais para a chave (largura > 99999 ou altura > 9999999) = null", () => {
    expect(ancoraDoPonteiro(criarScope({}, { clientWidth: 100000 }), null, 5, 5)).toBeNull();
    expect(ancoraDoPonteiro(criarScope({}, { scrollHeight: 10000000 }), null, 5, 5)).toBeNull();
    // controle: no limite ainda vale
    expect(ancoraDoPonteiro(criarScope({}, { clientWidth: 99999, scrollHeight: 9999999 }), null, 5, 5)?.chave).toBe("tela:99999:9999999");
  });
});

describe("pontoDaAncora: campo", () => {
  it("ida e volta fecha em janelas de tamanhos diferentes", () => {
    const origem = criarScope();
    const campoA = criarCampo(origem, "grade:P", CAIXA_CAMPO);
    const a = ancoraDoPonteiro(origem, campoA, 150, 210) as Ancora;
    expect(a).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });

    const destino = criarScope();
    criarCampo(destino, "grade:P", { left: 40, top: 500, width: 400, height: 80 });
    expect(pontoDaAncora(destino, a)).toEqual({ x: 140, y: 520 });
  });

  it("campo fechado (caixa 0×0) = null; campo que não existe no scope = null (Review Focus 1)", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const a: Ancora = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };
    expect(pontoDaAncora(scope, a)).toEqual({ x: 200, y: 220 });   // controle
    pôrCaixa(campo, { left: 100, top: 200, width: 0, height: 0 });
    expect(pontoDaAncora(scope, a)).toBeNull();
    pôrCaixa(campo, { left: 100, top: 200, width: 200, height: 0 });
    expect(pontoDaAncora(scope, a)).toBeNull();
    expect(pontoDaAncora(scope, { chave: "c:outro:campo", dx: 0.5, dy: 0.5 })).toBeNull();
  });

  it("não cai em outro campo: o `path` é o atributo inteiro, não um pedaço", () => {
    const scope = criarScope();
    criarCampo(scope, "grade:PP", CAIXA_CAMPO);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toBeNull();
    expect(pontoDaAncora(scope, { chave: "c:grade:PP", dx: 0.5, dy: 0.5 })).toEqual({ x: 200, y: 220 });
  });

  it("ponto fora da área visível não desenha (abaixo da caixa do scope)", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", { left: 100, top: 590, width: 200, height: 40 });
    const a: Ancora = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };   // y = 610 > bottom 600
    expect(pontoDaAncora(scope, a)).toBeNull();
    // controle: a mesma âncora, com o campo mais acima, desenha
    pôrCaixa(campo, { left: 100, top: 500, width: 200, height: 40 });
    expect(pontoDaAncora(scope, a)).toEqual({ x: 200, y: 520 });
    // acima, à esquerda e à direita também ficam de fora
    pôrCaixa(campo, { left: 100, top: -100, width: 200, height: 40 });
    expect(pontoDaAncora(scope, a)).toBeNull();
    pôrCaixa(campo, { left: -300, top: 100, width: 200, height: 40 });
    expect(pontoDaAncora(scope, a)).toBeNull();
    pôrCaixa(campo, { left: 790, top: 100, width: 200, height: 40 });
    expect(pontoDaAncora(scope, a)).toBeNull();
  });
});

describe("pontoDaAncora: fora de campo (a assinatura da tela)", () => {
  const ancoraDoOutro: Ancora = { chave: "tela:800:2000", dx: 420, dy: 400 };

  it("mesmo tamanho → ponto certo (Review Focus 6)", () => {
    const scope = criarScope({ left: 0, top: 0, width: 800, height: 600 }, { scrollTop: 350 });
    expect(pontoDaAncora(scope, ancoraDoOutro)).toEqual({ x: 420, y: 50 });
  });

  it("a caixa do scope na janela entra na conta (esquerda/topo)", () => {
    const scope = criarScope({ left: 10, top: 50, width: 800, height: 600 }, { scrollLeft: 20, scrollTop: 300 });
    expect(pontoDaAncora(scope, ancoraDoOutro)).toEqual({ x: 410, y: 150 });
  });

  it("altura diferente → null (uma seção aberta a mais)", () => {
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 2000, scrollTop: 350 }), ancoraDoOutro)).toEqual({ x: 420, y: 50 });   // controle
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 2300, scrollTop: 350 }), ancoraDoOutro)).toBeNull();
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 1700, scrollTop: 350 }), ancoraDoOutro)).toBeNull();
  });

  it("largura diferente → null", () => {
    expect(pontoDaAncora(criarScope({}, { clientWidth: 800, scrollTop: 350 }), ancoraDoOutro)).toEqual({ x: 420, y: 50 });   // controle
    expect(pontoDaAncora(criarScope({}, { clientWidth: 640, scrollTop: 350 }), ancoraDoOutro)).toBeNull();
    expect(pontoDaAncora(criarScope({}, { clientWidth: 1024, scrollTop: 350 }), ancoraDoOutro)).toBeNull();
  });

  it("tolerância de 2 px", () => {
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 2002, clientWidth: 798 }), { ...ancoraDoOutro, dy: 100 })).toEqual({ x: 420, y: 100 });
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 1998, clientWidth: 802 }), { ...ancoraDoOutro, dy: 100 })).toEqual({ x: 420, y: 100 });
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 2003 }), { ...ancoraDoOutro, dy: 100 })).toBeNull();
    expect(pontoDaAncora(criarScope({}, { scrollHeight: 1997 }), { ...ancoraDoOutro, dy: 100 })).toBeNull();
    expect(pontoDaAncora(criarScope({}, { clientWidth: 797 }), { ...ancoraDoOutro, dy: 100 })).toBeNull();
    expect(pontoDaAncora(criarScope({}, { clientWidth: 803 }), { ...ancoraDoOutro, dy: 100 })).toBeNull();
  });

  it("ponto fora da caixa visível do scope não desenha", () => {
    // dy 400 com scrollTop 0 cai em y = 400 (dentro); com scrollTop 1000 cai em y = −600 (acima); com scrollTop 0 e dy 700, y = 700 (abaixo de 600)
    expect(pontoDaAncora(criarScope(), { chave: "tela:800:2000", dx: 100, dy: 400 })).toEqual({ x: 100, y: 400 });
    expect(pontoDaAncora(criarScope({}, { scrollTop: 1000 }), { chave: "tela:800:2000", dx: 100, dy: 400 })).toBeNull();
    expect(pontoDaAncora(criarScope(), { chave: "tela:800:2000", dx: 100, dy: 700 })).toBeNull();
  });
});

describe("pontoDaAncora: entrada hostil nunca lança e devolve null", () => {
  const chaves = [
    "c:a\nb", "c:\u0000", "c:", "c", "tela", "tela:x", "tela:1:", "tela:-1:2", "tela:99999999:1", "tela:800:2000:1",
    "outra", "c:lbl:x", "c:id:x", "c:name:x", "c:" + "x".repeat(300),
  ];

  function scopeHostil(): HTMLElement {
    const scope = criarScope();
    const caixa: Caixa = { left: 100, top: 100, width: 200, height: 40 };
    // elementos com EXATAMENTE o texto hostil no `data-colab-path`: o `null` tem de vir da validação, não da ausência do elemento
    criarCampo(scope, "a\nb", caixa);
    criarCampo(scope, "\u0000", caixa);
    criarCampo(scope, "x".repeat(300), caixa);
    criarCampo(scope, "", caixa);
    // as buscas por rótulo, id e name NÃO podem achar nada sem `data-colab-path`
    const rotulo = document.createElement("label");
    rotulo.textContent = "x";
    scope.appendChild(rotulo);
    pôrCaixa(rotulo, caixa);
    const porId = criarCampo(scope, null, caixa);
    porId.setAttribute("id", "x");
    const porNome = criarCampo(scope, null, caixa);
    porNome.setAttribute("name", "x");
    return scope;
  }

  it.each(chaves)("chave %j com dx = dy = 0.5", (chave) => {
    const scope = scopeHostil();
    expect(() => pontoDaAncora(scope, { chave, dx: 0.5, dy: 0.5 })).not.toThrow();
    expect(pontoDaAncora(scope, { chave, dx: 0.5, dy: 0.5 })).toBeNull();
  });

  it("a chave de contêiner não aceita `\\n` no fim nem espaço", () => {
    const scope = criarScope();
    expect(pontoDaAncora(scope, { chave: "tela:800:2000\n", dx: 100, dy: 10 })).toBeNull();
    expect(pontoDaAncora(scope, { chave: " tela:800:2000", dx: 100, dy: 10 })).toBeNull();
    expect(pontoDaAncora(scope, { chave: "tela:800:2000", dx: 100, dy: 10 })).toEqual({ x: 100, y: 10 });   // controle
  });

  it("frações fora de 0 a 1 do campo = null (com o campo na tela, visível, e um controle que desenha)", () => {
    const scope = criarScope();
    criarCampo(scope, "grade:P", CAIXA_CAMPO);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toEqual({ x: 200, y: 220 });   // controle
    for (const a of [
      { chave: "c:grade:P", dx: 1.5, dy: 0.5 },
      { chave: "c:grade:P", dx: -0.1, dy: 0.5 },
      { chave: "c:grade:P", dx: 0.5, dy: 1.5 },
      { chave: "c:grade:P", dx: 0.5, dy: -0.1 },
    ]) {
      expect(() => pontoDaAncora(scope, a)).not.toThrow();
      expect(pontoDaAncora(scope, a)).toBeNull();
    }
    // as bordas valem
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0, dy: 0 })).toEqual({ x: 100, y: 200 });
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 1, dy: 1 })).toEqual({ x: 300, y: 240 });
  });

  it("números que não são números (NaN, Infinity, texto) = null, sem lançar", () => {
    const scope = criarScope();
    criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const ruins: unknown[] = [NaN, Infinity, -Infinity, "0.5", null, undefined];
    for (const v of ruins) {
      for (const a of [
        { chave: "c:grade:P", dx: v, dy: 0.5 },
        { chave: "c:grade:P", dx: 0.5, dy: v },
        { chave: "tela:800:2000", dx: v, dy: 10 },
        { chave: "tela:800:2000", dx: 100, dy: v },
      ]) {
        expect(() => pontoDaAncora(scope, a as unknown as Ancora)).not.toThrow();
        expect(pontoDaAncora(scope, a as unknown as Ancora)).toBeNull();
      }
    }
    expect(() => pontoDaAncora(scope, { chave: 5, dx: 0.5, dy: 0.5 } as unknown as Ancora)).not.toThrow();
    expect(pontoDaAncora(scope, { chave: 5, dx: 0.5, dy: 0.5 } as unknown as Ancora)).toBeNull();
    expect(() => pontoDaAncora(scope, null as unknown as Ancora)).not.toThrow();
    expect(pontoDaAncora(scope, null as unknown as Ancora)).toBeNull();
  });

  it("contêiner: dx e dy fora de [0, scrollWidth] × [0, scrollHeight] = null (a faixa, não a assinatura)", () => {
    const scope = criarScope();   // 800 × 2000, conteúdo 820 de largura
    expect(pontoDaAncora(scope, { chave: "tela:800:2000", dx: 400, dy: 10 })).toEqual({ x: 400, y: 10 });   // controle: a assinatura é a mesma
    for (const a of [
      { chave: "tela:800:2000", dx: 400, dy: -1 },
      { chave: "tela:800:2000", dx: 400, dy: 2000 + 1 },
      { chave: "tela:800:2000", dx: 820 + 1, dy: 0 },
      { chave: "tela:800:2000", dx: -1, dy: 0 },
    ]) {
      expect(() => pontoDaAncora(scope, a)).not.toThrow();
      expect(pontoDaAncora(scope, a)).toBeNull();
    }
  });

  it("contêiner: a faixa segura mesmo quando a rolagem deixaria o ponto visível", () => {
    // dy = scrollHeight + 1 com scrollTop 1500: y = 2001 − 1500 = 501, DENTRO da caixa (600): só a faixa barra
    const rolado = criarScope({}, { scrollTop: 1500 });
    expect(pontoDaAncora(rolado, { chave: "tela:800:2000", dx: 400, dy: 2000 })).toEqual({ x: 400, y: 500 });   // controle: o limite vale
    expect(pontoDaAncora(rolado, { chave: "tela:800:2000", dx: 400, dy: 2001 })).toBeNull();
    // dx = scrollWidth + 1 com scrollLeft 20 e a caixa do scope mais larga: x = 821 − 20 = 801, DENTRO da caixa (900)
    const lado = criarScope({ width: 900 }, { scrollLeft: 20 });
    expect(pontoDaAncora(lado, { chave: "tela:800:2000", dx: 820, dy: 10 })).toEqual({ x: 800, y: 10 });   // controle: o limite vale
    expect(pontoDaAncora(lado, { chave: "tela:800:2000", dx: 821, dy: 10 })).toBeNull();
  });

  it("scope.querySelectorAll que lança = null, sem lançar (campo) e o contêiner não usa a busca", () => {
    const scope = criarScope();
    criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const original = scope.querySelectorAll;
    scope.querySelectorAll = (() => { throw new Error("boom"); }) as typeof scope.querySelectorAll;
    expect(() => pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).not.toThrow();
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toBeNull();
    scope.querySelectorAll = original;
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toEqual({ x: 200, y: 220 });   // controle
  });

  it("getBoundingClientRect que lança = null, sem lançar", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    campo.getBoundingClientRect = () => { throw new Error("boom"); };
    expect(() => pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).not.toThrow();
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toBeNull();
  });
});

describe("pontoDaAncora: o que está por cima decide (regra 7)", () => {
  const aCampo: Ancora = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };
  const aTela: Ancora = { chave: "tela:800:2000", dx: 200, dy: 220 };
  const esperado = { x: 200, y: 220 };

  function cena() {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO, "div");
    const filho = document.createElement("span");
    campo.appendChild(filho);
    const grupo = document.createElement("div");   // um grupo DENTRO do scope que envolve o campo (a Peça Teste: pointer-events-none)
    scope.appendChild(grupo);
    grupo.appendChild(campo);
    const barra = document.createElement("div");   // uma barra fixa, irmã do campo, que NÃO o envolve
    scope.appendChild(barra);
    const fora = document.createElement("div");    // um modal: fora do scope
    document.body.appendChild(fora);
    return { scope, campo, filho, grupo, barra, fora };
  }
  const por = (el: Element | null) => { document.elementFromPoint = (() => el) as typeof document.elementFromPoint; };

  it("o próprio campo ou um filho dele → desenha", () => {
    const c = cena();
    por(c.campo);
    expect(pontoDaAncora(c.scope, aCampo)).toEqual(esperado);
    por(c.filho);
    expect(pontoDaAncora(c.scope, aCampo)).toEqual(esperado);
  });

  it("um grupo dentro do scope que envolve o campo → desenha", () => {
    const c = cena();
    por(c.grupo);
    expect(pontoDaAncora(c.scope, aCampo)).toEqual(esperado);
  });

  it("o próprio scope por cima (nada mais ali) → desenha (o scope envolve o campo e está dentro de si)", () => {
    const c = cena();
    por(c.scope);
    expect(pontoDaAncora(c.scope, aCampo)).toEqual(esperado);
    expect(pontoDaAncora(c.scope, aTela)).toEqual(esperado);
  });

  it("outro elemento do scope que NÃO envolve o campo (barra fixa) → âncora de campo = null; âncora de contêiner desenha", () => {
    const c = cena();
    por(c.barra);
    expect(pontoDaAncora(c.scope, aCampo)).toBeNull();
    expect(pontoDaAncora(c.scope, aTela)).toEqual(esperado);
  });

  it("elemento FORA do scope (modal), inclusive um que envolve o scope inteiro → as duas dão null", () => {
    const c = cena();
    por(c.fora);
    expect(pontoDaAncora(c.scope, aCampo)).toBeNull();
    expect(pontoDaAncora(c.scope, aTela)).toBeNull();
    por(document.body);
    expect(pontoDaAncora(c.scope, aCampo)).toBeNull();
    expect(pontoDaAncora(c.scope, aTela)).toBeNull();
    por(document.documentElement);
    expect(pontoDaAncora(c.scope, aCampo)).toBeNull();
    expect(pontoDaAncora(c.scope, aTela)).toBeNull();
  });

  it("elementFromPoint devolvendo null (não dá para saber) → desenha", () => {
    const c = cena();
    por(null);
    expect(pontoDaAncora(c.scope, aCampo)).toEqual(esperado);
    expect(pontoDaAncora(c.scope, aTela)).toEqual(esperado);
  });

  it("elementFromPoint ausente → desenha", () => {
    const c = cena();
    (document as unknown as { elementFromPoint?: unknown }).elementFromPoint = undefined;
    expect(pontoDaAncora(c.scope, aCampo)).toEqual(esperado);
    expect(pontoDaAncora(c.scope, aTela)).toEqual(esperado);
  });

  it("elementFromPoint que lança → null, sem lançar", () => {
    const c = cena();
    document.elementFromPoint = (() => { throw new Error("boom"); }) as typeof document.elementFromPoint;
    expect(() => pontoDaAncora(c.scope, aCampo)).not.toThrow();
    expect(pontoDaAncora(c.scope, aCampo)).toBeNull();
  });

  it("é chamado COMO MÉTODO do documento, com o ponto resolvido (no navegador, solto, daria 'Illegal invocation')", () => {
    const c = cena();
    const chamadas: { esse: unknown; x: number; y: number }[] = [];
    document.elementFromPoint = function (this: unknown, x: number, y: number) { chamadas.push({ esse: this, x, y }); return null; } as typeof document.elementFromPoint;
    pontoDaAncora(c.scope, aCampo);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].esse).toBe(document);
    expect({ x: chamadas[0].x, y: chamadas[0].y }).toEqual(esperado);
  });
});
