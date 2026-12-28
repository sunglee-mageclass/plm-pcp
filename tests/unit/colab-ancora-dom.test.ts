// @vitest-environment happy-dom
// Setas ao vivo nas telas de trabalho conjunto (Deploy E, parte e, Tarefa 1) — a âncora de DOM (`src/lib/colab/ancora-dom.ts`).
// O happy-dom não tem layout: o teste troca `getBoundingClientRect` e as cinco medidas de rolagem por valores fixos (molde de
// `colab-presence-overlay-zindex.test.ts`). TODO scope de teste define as cinco medidas; o padrão é 800 × 2000 (conteúdo 820 de largura,
// sem rolagem) e a caixa do scope na janela é {0, 0, 800, 600}: sem isso o caso cairia em `null` pelo motivo errado.
// Cada caso de `null` tem um CONTROLE no mesmo cenário que desenha: prova que o `null` vem da regra testada e não de um cenário quebrado.
import { describe, it, expect, afterEach } from "vitest";
import type { Ancora } from "@/lib/mural/ancora";
import { vi } from "vitest";
import { criarCacheEnvio, RECHECA_UNICO_MS, zerarCacheEnvio } from "@/lib/colab/ancora-dom";
import {
  ancoraDoPonteiro, canalDoRegistro, pontoDaAncora, PREFIXO_CAMPO, PREFIXO_TELA, PREFIXOS_PATH_SEM_ANCORA,
} from "@/lib/colab/ancora-dom";

type Caixa = { left: number; top: number; width: number; height: number };
type Medidas = { clientWidth: number; scrollWidth: number; scrollHeight: number; scrollLeft: number; scrollTop: number; clientHeight?: number };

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

  it("outro elemento do scope que NÃO envolve o campo (barra NÃO sticky) → âncora de campo = null; âncora de contêiner desenha", () => {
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

// ───────── Rodada 1 (revisão Opus): contêiner com barra sticky/fixed ou rolagem interna, campo cortado, M1, M2 e os paths de custo ─────────

const porTopo = (el: Element | null) => { document.elementFromPoint = (() => el) as typeof document.elementFromPoint; };
/** Uma área (fileira) com rolagem horizontal possível (conteúdo 900 numa caixa de 400) ou que ainda cabe (400 em 400). */
const AREA_ESTOURA: Medidas = { clientWidth: 400, scrollWidth: 900, clientHeight: 40, scrollHeight: 40, scrollLeft: 0, scrollTop: 0 };
const AREA_CABE: Medidas = { ...AREA_ESTOURA, scrollWidth: 400 };

function criarArea(scope: HTMLElement, medidas: Medidas, estilo: Partial<CSSStyleDeclaration> = { overflowX: "auto" }): { area: HTMLElement; celula: HTMLElement } {
  const area = document.createElement("div");
  Object.assign(area.style, estilo);
  scope.appendChild(area);
  pôrMedidas(area, medidas);
  const celula = document.createElement("span");
  area.appendChild(celula);
  return { area, celula };
}

function criarBarra(scope: HTMLElement, posicao: string | null): { barra: HTMLElement; botao: HTMLElement } {
  const barra = document.createElement("div");
  if (posicao) barra.style.position = posicao;
  scope.appendChild(barra);
  const botao = document.createElement("button");
  barra.appendChild(botao);
  return { barra, botao };
}

describe("ancoraDoPonteiro: contêiner com barra sticky/fixed ou rolagem interna (item 1, envio)", () => {
  it("barra sticky ou fixed (ela ou um filho dela) → null; barra comum ou relative desenha (controle)", () => {
    for (const posicao of [null, "relative", "absolute"]) {
      const { scope, barra, botao } = (() => { const sc = criarScope(); return { scope: sc, ...criarBarra(sc, posicao) }; })();
      expect(ancoraDoPonteiro(scope, botao, 50, 20)).toEqual({ chave: "tela:800:2000", dx: 50, dy: 20 });
      expect(ancoraDoPonteiro(scope, barra, 50, 20)).toEqual({ chave: "tela:800:2000", dx: 50, dy: 20 });
    }
    for (const posicao of ["sticky", "-webkit-sticky", "fixed"]) {
      const sc = criarScope();
      const { barra, botao } = criarBarra(sc, posicao);
      expect(ancoraDoPonteiro(sc, botao, 50, 20)).toBeNull();
      expect(ancoraDoPonteiro(sc, barra, 50, 20)).toBeNull();
    }
  });

  it("a barra sticky só pesa quando o alvo está nela: o resto do scope no mesmo cenário desenha", () => {
    const scope = criarScope();
    const { botao } = criarBarra(scope, "sticky");
    const livre = document.createElement("p");
    scope.appendChild(livre);
    expect(ancoraDoPonteiro(scope, botao, 50, 20)).toBeNull();
    expect(ancoraDoPonteiro(scope, livre, 50, 320)).toEqual({ chave: "tela:800:2000", dx: 50, dy: 320 });
    expect(ancoraDoPonteiro(scope, scope, 50, 320)).toEqual({ chave: "tela:800:2000", dx: 50, dy: 320 });
  });

  it("fileira com scrollLeft ≠ 0 (ou scrollTop ≠ 0) → null; com scrollLeft = 0 desenha (controle)", () => {
    const scope = criarScope();
    const { area, celula } = criarArea(scope, AREA_ESTOURA);
    expect(ancoraDoPonteiro(scope, celula, 50, 20)).toEqual({ chave: "tela:800:2000", dx: 50, dy: 20 });   // controle: pode rolar, mas está em 0
    pôrMedidas(area, { ...AREA_ESTOURA, scrollLeft: 30 });
    expect(ancoraDoPonteiro(scope, celula, 50, 20)).toBeNull();
    expect(ancoraDoPonteiro(scope, area, 50, 20)).toBeNull();
    pôrMedidas(area, { ...AREA_ESTOURA, scrollTop: 5 });
    expect(ancoraDoPonteiro(scope, celula, 50, 20)).toBeNull();
    pôrMedidas(area, AREA_ESTOURA);
    expect(ancoraDoPonteiro(scope, celula, 50, 20)).not.toBeNull();
  });

  it("ancestral rolado mais acima (neto da fileira) também vale; o scope rolado NÃO (a rolagem dele já entra na conta)", () => {
    const scope = criarScope({}, { scrollTop: 300, scrollLeft: 20 });
    const { area, celula } = criarArea(scope, AREA_ESTOURA);
    const neto = document.createElement("i");
    celula.appendChild(neto);
    expect(ancoraDoPonteiro(scope, neto, 50, 20)).toEqual({ chave: "tela:800:2000", dx: 70, dy: 320 });   // scope rolado, nada mais: desenha
    pôrMedidas(area, { ...AREA_ESTOURA, scrollLeft: 1 });
    expect(ancoraDoPonteiro(scope, neto, 50, 20)).toBeNull();
  });

  it("alvo nulo ou fora do scope não tem ancestral a conferir: segue como antes", () => {
    const scope = criarScope();
    expect(ancoraDoPonteiro(scope, null, 10, 20)).toEqual({ chave: "tela:800:2000", dx: 10, dy: 20 });
    const fora = document.createElement("div");
    fora.style.position = "sticky";
    document.body.appendChild(fora);
    expect(ancoraDoPonteiro(scope, fora, 10, 20)).toEqual({ chave: "tela:800:2000", dx: 10, dy: 20 });
  });

  it("getComputedStyle que lança = null, sem lançar", () => {
    const scope = criarScope();
    const { botao } = criarBarra(scope, null);
    const original = window.getComputedStyle;
    window.getComputedStyle = (() => { throw new Error("boom"); }) as typeof window.getComputedStyle;
    try {
      expect(() => ancoraDoPonteiro(scope, botao, 50, 20)).not.toThrow();
      expect(ancoraDoPonteiro(scope, botao, 50, 20)).toBeNull();
    } finally {
      window.getComputedStyle = original;
    }
    expect(ancoraDoPonteiro(scope, botao, 50, 20)).not.toBeNull();   // controle
  });
});

describe("pontoDaAncora: contêiner sobre barra sticky/fixed ou área com rolagem interna (item 1, recebimento)", () => {
  const aTela: Ancora = { chave: "tela:800:2000", dx: 200, dy: 220 };
  const esperado = { x: 200, y: 220 };

  it("barra sticky ou fixed por cima (ela ou um filho dela) → null; barra comum desenha (controle)", () => {
    for (const posicao of [null, "relative"]) {
      const scope = criarScope();
      const { barra, botao } = criarBarra(scope, posicao);
      porTopo(botao);
      expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
      porTopo(barra);
      expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
    }
    for (const posicao of ["sticky", "-webkit-sticky", "fixed"]) {
      const scope = criarScope();
      const { barra, botao } = criarBarra(scope, posicao);
      porTopo(botao);
      expect(pontoDaAncora(scope, aTela)).toBeNull();
      porTopo(barra);
      expect(pontoDaAncora(scope, aTela)).toBeNull();
    }
  });

  it("a barra sticky no scope não pesa quando o que está por cima é outra coisa (ou o próprio scope)", () => {
    const scope = criarScope();
    criarBarra(scope, "sticky");
    const livre = document.createElement("p");
    scope.appendChild(livre);
    porTopo(livre);
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
    porTopo(scope);
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
  });

  it("área com rolagem própria por cima → null: rolada, ou com conteúdo maior que a caixa e overflow auto/scroll", () => {
    const scope = criarScope();
    const { area, celula } = criarArea(scope, AREA_CABE);
    porTopo(celula);
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);   // controle: overflow auto, mas o conteúdo cabe
    pôrMedidas(area, AREA_ESTOURA);
    expect(pontoDaAncora(scope, aTela)).toBeNull();           // pode rolar
    area.style.overflowX = "scroll";
    expect(pontoDaAncora(scope, aTela)).toBeNull();
    pôrMedidas(area, { ...AREA_CABE, scrollLeft: 30 });
    expect(pontoDaAncora(scope, aTela)).toBeNull();           // está rolada
    pôrMedidas(area, { ...AREA_CABE, scrollTop: 8 });
    expect(pontoDaAncora(scope, aTela)).toBeNull();
    pôrMedidas(area, AREA_CABE);
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
  });

  it("overflow vertical: conteúdo mais alto que a caixa com overflow-y auto → null", () => {
    const scope = criarScope();
    const { area, celula } = criarArea(scope, { ...AREA_CABE, scrollHeight: 300 }, { overflowY: "auto" });
    porTopo(celula);
    expect(pontoDaAncora(scope, aTela)).toBeNull();
    pôrMedidas(area, { ...AREA_CABE, scrollHeight: 40 });
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);   // controle: cabe
  });

  it("conteúdo maior que a caixa mas com overflow visível/hidden e sem rolagem: não é rolagem própria → desenha", () => {
    const scope = criarScope();
    const { celula } = criarArea(scope, AREA_ESTOURA, { overflowX: "visible" });
    porTopo(celula);
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
    const { celula: c2 } = criarArea(scope, AREA_ESTOURA, { overflowX: "hidden" });
    porTopo(c2);
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
  });

  it("o mesmo na vertical: conteúdo mais alto que a caixa com overflow-y visible/hidden e sem rolagem → desenha (só auto/scroll conta)", () => {
    const scope = criarScope();
    const alta: Medidas = { ...AREA_CABE, scrollHeight: 300 };
    for (const overflowY of ["visible", "hidden", "clip"]) {
      const { celula } = criarArea(scope, alta, { overflowY });
      porTopo(celula);
      expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
    }
    const { celula: c2 } = criarArea(scope, alta, { overflowY: "auto" });   // controle: o mesmo conteúdo com auto não desenha
    porTopo(c2);
    expect(pontoDaAncora(scope, aTela)).toBeNull();
  });

  it("a área com rolagem pode ser um avô do que está por cima", () => {
    const scope = criarScope();
    const { celula } = criarArea(scope, AREA_ESTOURA);
    const neto = document.createElement("i");
    celula.appendChild(neto);
    porTopo(neto);
    expect(pontoDaAncora(scope, aTela)).toBeNull();
  });

  it("o scope com rolagem própria NÃO conta (a rolagem dele já entra na conta)", () => {
    const scope = criarScope({}, { scrollTop: 100, scrollWidth: 900 });
    scope.style.overflowX = "auto";
    const filho = document.createElement("p");
    scope.appendChild(filho);
    porTopo(filho);
    expect(pontoDaAncora(scope, { chave: "tela:800:2000", dx: 200, dy: 320 })).toEqual(esperado);
  });

  it("getComputedStyle que lança = null, sem lançar", () => {
    const scope = criarScope();
    const { botao } = criarBarra(scope, null);
    porTopo(botao);
    const original = window.getComputedStyle;
    window.getComputedStyle = (() => { throw new Error("boom"); }) as typeof window.getComputedStyle;
    try {
      expect(() => pontoDaAncora(scope, aTela)).not.toThrow();
      expect(pontoDaAncora(scope, aTela)).toBeNull();
    } finally {
      window.getComputedStyle = original;
    }
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);   // controle
  });

  it("barra NÃO sticky de outro ramo por cima do ponto (a âncora de campo cai, a de contêiner desenha); a sticky derruba as duas", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO, "div");
    const { barra } = criarBarra(scope, null);
    porTopo(barra);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toBeNull();
    expect(pontoDaAncora(scope, aTela)).toEqual(esperado);
    barra.style.position = "sticky";
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toBeNull();
    expect(pontoDaAncora(scope, aTela)).toBeNull();
    expect(campo.isConnected).toBe(true);
  });
});

describe("pontoDaAncora: campo cortado por área com rolagem (M3)", () => {
  const caixaArea: Caixa = { left: 100, top: 100, width: 300, height: 100 };
  const caixaCampo: Caixa = { left: 350, top: 120, width: 200, height: 40 };   // passa do lado direito da área (que termina em x = 400)

  function cena(medidasDaArea: Medidas, estilo?: Partial<CSSStyleDeclaration>) {
    const scope = criarScope();
    const { area } = criarArea(scope, medidasDaArea, estilo);
    pôrCaixa(area, caixaArea);
    const campo = criarCampo(area, "grade:P", caixaCampo);
    return { scope, area, campo };
  }

  it("ponto na parte do campo que a área corta → null; na parte visível desenha", () => {
    const { scope } = cena(AREA_ESTOURA);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.1, dy: 0.5 })).toEqual({ x: 370, y: 140 });   // visível: dentro da caixa da área
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.9, dy: 0.5 })).toBeNull();                    // x = 530 > 400: cortado
  });

  it("os quatro lados da área cortam", () => {
    const { scope, campo } = cena(AREA_ESTOURA);
    const a: Ancora = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };
    pôrCaixa(campo, { left: 120, top: 120, width: 100, height: 40 });
    expect(pontoDaAncora(scope, a)).toEqual({ x: 170, y: 140 });   // controle: dentro
    pôrCaixa(campo, { left: -50, top: 120, width: 100, height: 40 });
    expect(pontoDaAncora(scope, a)).toBeNull();   // à esquerda da área (x = 0 < 100)
    pôrCaixa(campo, { left: 120, top: 10, width: 100, height: 40 });
    expect(pontoDaAncora(scope, a)).toBeNull();   // acima (y = 30 < 100)
    pôrCaixa(campo, { left: 120, top: 250, width: 100, height: 40 });
    expect(pontoDaAncora(scope, a)).toBeNull();   // abaixo (y = 270 > 200)
  });

  it("área que está rolada (scrollLeft ≠ 0, mesmo com overflow hidden) também corta", () => {
    const { scope } = cena({ ...AREA_CABE, scrollLeft: 30 }, { overflowX: "hidden" });
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.1, dy: 0.5 })).toEqual({ x: 370, y: 140 });
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.9, dy: 0.5 })).toBeNull();
  });

  it("controle: quem não recorta (overflow visível) não corta, mesmo com o conteúdo maior que a caixa; sem valor calculado também é visível", () => {
    const { scope: scope0 } = cena(AREA_CABE, {});   // sem `overflow` nenhum (o happy-dom devolve ""): vale visível
    expect(pontoDaAncora(scope0, { chave: "c:grade:P", dx: 0.9, dy: 0.5 })).toEqual({ x: 530, y: 140 });
    const { scope: scope2, area } = cena(AREA_ESTOURA, { overflowX: "visible" });
    expect(pontoDaAncora(scope2, { chave: "c:grade:P", dx: 0.9, dy: 0.5 })).toEqual({ x: 530, y: 140 });
    area.style.overflowX = "auto";
    expect(pontoDaAncora(scope2, { chave: "c:grade:P", dx: 0.9, dy: 0.5 })).toBeNull();
  });

  it("só os ancestrais com rolagem própria cortam: um invólucro comum de caixa pequena no meio do caminho não", () => {
    const scope = criarScope();
    const { area } = criarArea(scope, AREA_ESTOURA);
    pôrCaixa(area, { left: 0, top: 0, width: 700, height: 300 });
    const invólucro = document.createElement("div");
    area.appendChild(invólucro);
    pôrCaixa(invólucro, { left: 0, top: 0, width: 50, height: 50 });   // pequeno, sem rolagem: não é recorte
    criarCampo(invólucro, "grade:P", CAIXA_CAMPO);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toEqual({ x: 200, y: 220 });
  });

  it("área sem caixa (fechada) corta tudo; getBoundingClientRect da área que lança = null, sem lançar", () => {
    const { scope, area } = cena(AREA_ESTOURA);
    const a: Ancora = { chave: "c:grade:P", dx: 0.1, dy: 0.5 };
    expect(pontoDaAncora(scope, a)).toEqual({ x: 370, y: 140 });   // controle
    pôrCaixa(area, { left: 100, top: 100, width: 0, height: 0 });
    expect(pontoDaAncora(scope, a)).toBeNull();
    pôrCaixa(area, { left: 370, top: 140, width: 0, height: 0 });   // sem área, e exatamente no ponto: só a regra "sem caixa" barra
    expect(pontoDaAncora(scope, a)).toBeNull();
    area.getBoundingClientRect = () => { throw new Error("boom"); };
    expect(() => pontoDaAncora(scope, a)).not.toThrow();
    expect(pontoDaAncora(scope, a)).toBeNull();
  });

  it("o scope com rolagem própria não corta (a caixa dele já recorta o ponto)", () => {
    const scope = criarScope({}, { scrollWidth: 900 });
    scope.style.overflowX = "auto";
    criarCampo(scope, "grade:P", CAIXA_CAMPO);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 0.5, dy: 0.5 })).toEqual({ x: 200, y: 220 });
  });
});

describe("pontoDaAncora: todo ancestral que recorta corta o campo (decisão 4 do coordenador, Tarefa 2)", () => {
  const caixaArea: Caixa = { left: 100, top: 100, width: 300, height: 100 };
  const caixaCampo: Caixa = { left: 350, top: 120, width: 200, height: 40 };   // passa do lado direito da área (que termina em x = 400)
  const fora: Ancora = { chave: "c:grade:P", dx: 0.9, dy: 0.5 };      // x = 530: fora da caixa da área
  const dentro: Ancora = { chave: "c:grade:P", dx: 0.1, dy: 0.5 };    // x = 370: dentro

  function cena(estilo: Partial<CSSStyleDeclaration>, medidas: Medidas = AREA_CABE) {
    const scope = criarScope();
    const { area } = criarArea(scope, medidas, estilo);
    pôrCaixa(area, caixaArea);
    criarCampo(area, "grade:P", caixaCampo);
    return { scope, area };
  }

  it("overflow hidden, clip, auto ou scroll em x ou em y, SEM rolagem (o conteúdo cabe) → o pedaço fora da caixa não desenha; o de dentro desenha", () => {
    for (const estilo of [
      { overflowX: "hidden" }, { overflowY: "hidden" }, { overflowX: "clip" }, { overflowY: "clip" },
      { overflowX: "auto" }, { overflowY: "auto" }, { overflowX: "scroll" }, { overflowX: "overlay" },
    ] as Partial<CSSStyleDeclaration>[]) {
      const { scope } = cena(estilo);
      expect(pontoDaAncora(scope, fora), JSON.stringify(estilo)).toBeNull();
      expect(pontoDaAncora(scope, dentro), JSON.stringify(estilo)).toEqual({ x: 370, y: 140 });
    }
  });

  it("controle: overflow visível (ou sem valor) e o campo no mesmo lugar desenha", () => {
    for (const estilo of [{ overflowX: "visible" }, { overflowY: "visible" }, { overflowX: "visible", overflowY: "visible" }, {}] as Partial<CSSStyleDeclaration>[]) {
      const { scope } = cena(estilo);
      expect(pontoDaAncora(scope, fora), JSON.stringify(estilo)).toEqual({ x: 530, y: 140 });
    }
  });

  it("o recorte vale em qualquer nível entre o campo e o scope; o scope em si não conta", () => {
    const scope = criarScope();
    scope.style.overflowX = "hidden";
    scope.style.overflowY = "hidden";
    const { area } = criarArea(scope, AREA_CABE, { overflowX: "visible" });
    pôrCaixa(area, { left: 0, top: 0, width: 700, height: 300 });
    const meio = document.createElement("div");
    meio.style.overflowY = "hidden";
    area.appendChild(meio);
    pôrCaixa(meio, caixaArea);
    criarCampo(meio, "grade:P", caixaCampo);
    expect(pontoDaAncora(scope, fora)).toBeNull();   // o `meio` (hidden, caixa até x = 400) recorta
    expect(pontoDaAncora(scope, dentro)).toEqual({ x: 370, y: 140 });
    meio.style.overflowY = "visible";
    expect(pontoDaAncora(scope, fora)).toEqual({ x: 530, y: 140 });   // sem o recorte do meio sobra só o scope (hidden), que não corta
  });
});

describe("ancoraDoPonteiro: fração fora de 0 a 1 cai no contêiner (M1)", () => {
  it("filho que vaza da caixa do campo: nos quatro lados vira contêiner; dentro (e nas bordas) vale como campo", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO, "div");
    const vazado = document.createElement("span");
    campo.appendChild(vazado);   // a caixa vai de x 100 a 300 e de y 200 a 240
    expect(ancoraDoPonteiro(scope, vazado, 150, 210)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });   // controle
    expect(ancoraDoPonteiro(scope, vazado, 100, 200)).toEqual({ chave: "c:grade:P", dx: 0, dy: 0 });
    expect(ancoraDoPonteiro(scope, vazado, 300, 240)).toEqual({ chave: "c:grade:P", dx: 1, dy: 1 });
    expect(ancoraDoPonteiro(scope, vazado, 350, 210)).toEqual({ chave: "tela:800:2000", dx: 350, dy: 210 });   // à direita
    expect(ancoraDoPonteiro(scope, vazado, 50, 210)).toEqual({ chave: "tela:800:2000", dx: 50, dy: 210 });     // à esquerda
    expect(ancoraDoPonteiro(scope, vazado, 150, 260)).toEqual({ chave: "tela:800:2000", dx: 150, dy: 260 });   // abaixo
    expect(ancoraDoPonteiro(scope, vazado, 150, 150)).toEqual({ chave: "tela:800:2000", dx: 150, dy: 150 });   // acima
  });

  it("o contêiner dessa queda segue as regras do item 1: sob ancestral sticky ou rolado, não envia", () => {
    const scope = criarScope();
    const { barra } = criarBarra(scope, "sticky");
    const campo = criarCampo(barra, "grade:P", CAIXA_CAMPO, "div");
    expect(ancoraDoPonteiro(scope, campo, 150, 210)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });   // dentro: a fração é da caixa do campo, a barra não pesa
    expect(ancoraDoPonteiro(scope, campo, 350, 210)).toBeNull();                                            // vaza: cai no contêiner, que sob barra sticky não vale
    barra.style.position = "";
    expect(ancoraDoPonteiro(scope, campo, 350, 210)?.chave).toMatch(RE_CONTEINER);                          // controle: sem sticky, desenha
  });
});

describe("ancoraDoPonteiro: path com caractere de controle cai no contêiner (M2)", () => {
  it.each(["a\nb", "a\tb", "a\u0000b", "a\u007fb", "a\rb", "\u001fa"])("path %j", (path) => {
    const scope = criarScope();
    const campo = criarCampo(scope, path, CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, campo, 150, 210)?.chave).toMatch(RE_CONTEINER);
  });

  it("controle: espaço e acento não são caractere de controle e valem como campo", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade P ção", CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, campo, 150, 210)).toEqual({ chave: "c:grade P ção", dx: 0.25, dy: 0.25 });
  });
});

describe("PREFIXOS_PATH_SEM_ANCORA: texto livre do custo nunca vira âncora de campo no envio", () => {
  it("a lista exportada tem os dois prefixos do custo", () => {
    expect([...PREFIXOS_PATH_SEM_ANCORA]).toEqual(["custo-descricao:", "custo-valor:"]);
  });

  it.each(["custo-descricao:Costura", "custo-valor:Costura", "custo-descricao:", "custo-valor:Linha 2 (R$)"])("path %j cai no contêiner", (path) => {
    const scope = criarScope();
    const campo = criarCampo(scope, path, CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, campo, 150, 210)).toEqual({ chave: "tela:800:2000", dx: 150, dy: 210 });
  });

  it("controle: outro prefixo parecido, ou o prefixo no meio do path, vale como campo", () => {
    const scope = criarScope();
    const a = criarCampo(scope, "custo-outra:Costura", CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, a, 150, 210)?.chave).toBe("c:custo-outra:Costura");
    const b = criarCampo(scope, "grade:custo-valor:x", { left: 100, top: 300, width: 200, height: 40 });
    expect(ancoraDoPonteiro(scope, b, 150, 310)?.chave).toBe("c:grade:custo-valor:x");
    const c = criarCampo(scope, "custo:descricao", { left: 100, top: 400, width: 200, height: 40 });
    expect(ancoraDoPonteiro(scope, c, 150, 410)?.chave).toBe("c:custo:descricao");
  });

  it("o contêiner dessa queda segue as regras do item 1: campo de custo sob barra sticky não envia nada", () => {
    const scope = criarScope();
    const { barra } = criarBarra(scope, "sticky");
    const campo = criarCampo(barra, "custo-valor:Costura", CAIXA_CAMPO);
    expect(ancoraDoPonteiro(scope, campo, 150, 210)).toBeNull();
    barra.style.position = "";
    expect(ancoraDoPonteiro(scope, campo, 150, 210)?.chave).toMatch(RE_CONTEINER);
  });
});

// ── Tentativa 1 do peso das setas (Deploy E, parte e): quem ENVIA guarda por 250 ms a conferência de "campo ÚNICO" ──
// `ancoraDoPonteiro(scope, alvo, x, y, cache?)`: o 5º argumento é opcional; SEM ele nada muda (os casos acima são a prova). COM ele, só a conferência de unicidade (`campoDoPath`, a varredura do scope inteiro) é
// guardada por (elemento, path, scope); a fração, o recorte, as faixas e o contêiner rodam a cada chamada. O relógio é o `performance.now()`, trocado por timers falsos só com `toFake: ["performance"]`.
describe("ancoraDoPonteiro: cache de quem ENVIA (tentativa 1 do peso das setas)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const relogioFalso = () => vi.useFakeTimers({ toFake: ["performance"] });

  it("a constante é de 250 ms", () => {
    expect(RECHECA_UNICO_MS).toBe(250);
  });

  it("2ª chamada no mesmo campo dentro de 250 ms NÃO varre o scope e devolve a mesma chave com a fração NOVA", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(ancoraDoPonteiro(scope, campo, 250, 230, cache)).toEqual({ chave: "c:grade:P", dx: 0.75, dy: 0.75 });
    expect(varredura).toHaveBeenCalledTimes(1);   // a conferência foi guardada
    vi.advanceTimersByTime(100);
    expect(ancoraDoPonteiro(scope, campo, 100, 200, cache)).toEqual({ chave: "c:grade:P", dx: 0, dy: 0 });
    expect(varredura).toHaveBeenCalledTimes(1);
  });

  it("o cálculo todo roda a cada chamada: campo que mudou de lugar dentro dos 250 ms muda a fração, e ponteiro fora da caixa cai no contêiner", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    pôrCaixa(campo, { left: 300, top: 300, width: 100, height: 50 });   // a caixa mudou (uma seção abriu acima)
    expect(ancoraDoPonteiro(scope, campo, 350, 325, cache)).toEqual({ chave: "c:grade:P", dx: 0.5, dy: 0.5 });
    // ponteiro num filho que vaza da caixa do campo (fração fora de 0 a 1): contêiner, mesmo com o cache válido
    expect(ancoraDoPonteiro(scope, campo, 500, 325, cache)?.chave).toMatch(RE_CONTEINER);
    // campo fechado (sem área): contêiner, mesmo com o cache válido
    pôrCaixa(campo, { left: 0, top: 0, width: 0, height: 0 });
    expect(ancoraDoPonteiro(scope, campo, 10, 10, cache)?.chave).toMatch(RE_CONTEINER);
  });

  it("com 249 ms ainda vale o cache; com 250 ms confere de novo (e o prazo renova a partir da nova conferência)", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RECHECA_UNICO_MS - 1);
    ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);   // 250 ms desde a conferência
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RECHECA_UNICO_MS - 1);
    ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(varredura).toHaveBeenCalledTimes(2);   // o novo prazo conta da 2ª conferência, não da 1ª
    vi.advanceTimersByTime(1);
    ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("trocar de candidato (outro campo) confere de novo na hora", () => {
    relogioFalso();
    const scope = criarScope();
    const a = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const b = criarCampo(scope, "grade:M", { left: 100, top: 300, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toBe("c:grade:P");
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(ancoraDoPonteiro(scope, b, 150, 310, cache)).toEqual({ chave: "c:grade:M", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);   // outro campo: conferiu
    expect(ancoraDoPonteiro(scope, b, 160, 310, cache)?.chave).toBe("c:grade:M");
    expect(varredura).toHaveBeenCalledTimes(2);   // o cache agora é do B
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toBe("c:grade:P");
    expect(varredura).toHaveBeenCalledTimes(3);   // voltar ao A não aproveita o cache do B
  });

  it("campo NÃO único (2 com o mesmo path): volta o contêiner e o cache fica vazio (a chamada seguinte confere de novo)", () => {
    relogioFalso();
    const scope = criarScope();
    const a = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(cache.el).toBeNull();
    expect(cache.path).toBeNull();
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(varredura).toHaveBeenCalledTimes(2);   // "não único" nunca é guardado
  });

  it("cache já gravado + duplicado que aparece e o prazo vence: a nova conferência acha o repetido, cai no contêiner e ZERA o cache", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toBe("c:grade:P");
    expect(cache.el).toBe(campo);
    criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });
    vi.advanceTimersByTime(RECHECA_UNICO_MS);
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(cache.el).toBeNull();
    expect(cache.path).toBeNull();
  });

  it("duplicado ACRESCENTADO dentro dos 250 ms: quem envia ainda manda `c:path`, e quem RECEBE (com o duplicado no DOM dele) devolve null: nunca cai em lugar errado", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    const enviada = ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(enviada).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    // controle: sem duplicado, quem recebe acha o ponto
    expect(pontoDaAncora(scope, enviada as Ancora)).toEqual({ x: 150, y: 210 });
    criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });   // o duplicado chega depois de o cache gravar
    vi.advanceTimersByTime(100);
    const aindaEnviada = ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(aindaEnviada).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });   // aceito: o cache vale por 250 ms
    expect(pontoDaAncora(scope, aindaEnviada as Ancora)).toBeNull();   // a regra 6 do lado de quem recebe: 2 elementos = não desenha
  });

  it("o path do candidato mudou (setAttribute) dentro dos 250 ms: confere de novo", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const outro = criarCampo(scope, "grade:M", { left: 100, top: 400, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toBe("c:grade:P");
    expect(varredura).toHaveBeenCalledTimes(1);
    campo.setAttribute("data-colab-path", "grade:G");   // renomeado para um path livre
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)).toEqual({ chave: "c:grade:G", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);
    campo.setAttribute("data-colab-path", outro.getAttribute("data-colab-path") as string);   // agora repete o do outro
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(varredura).toHaveBeenCalledTimes(3);
    expect(cache.el).toBeNull();
  });

  it("o cache é do ELEMENTO, não só do path: um 2º campo com o mesmo path (o outro lado do duplicado) confere de novo e cai no contêiner", () => {
    relogioFalso();
    const scope = criarScope();
    const a = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toBe("c:grade:P");
    const b = criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });   // o repetido chega depois
    vi.advanceTimersByTime(10);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, b, 150, 410, cache)?.chave).toMatch(RE_CONTEINER);   // o ponteiro está no B: não vale o "único" do A
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(cache.el).toBeNull();
  });

  it("candidato REMOVIDO do scope dentro dos 250 ms: não usa o cache (contains falso): o resultado é o mesmo de sem cache", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toBe("c:grade:P");
    campo.remove();
    const comCache = ancoraDoPonteiro(scope, campo, 150, 210, cache);
    const semCache = ancoraDoPonteiro(scope, campo, 150, 210);
    expect(comCache).toEqual(semCache);
    expect(comCache?.chave ?? "tela:").toMatch(RE_CONTEINER);
    // ainda no mesmo prazo, o campo volta ao scope: o cache (do mesmo elemento) vale de novo: é o prazo de 250 ms, aceito
    scope.appendChild(campo);
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toBe("c:grade:P");
  });

  it("o cache é do scope: o MESMO campo conferido num scope interno não vale para um scope externo que tem o repetido", () => {
    relogioFalso();
    const externo = criarScope();
    const interno = criarScope();
    externo.appendChild(interno);
    const campo = criarCampo(interno, "grade:P", CAIXA_CAMPO);
    criarCampo(externo, "grade:P", { left: 100, top: 400, width: 200, height: 40 });   // repetido FORA do interno
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(interno, campo, 150, 210, cache)?.chave).toBe("c:grade:P");   // no interno é único
    expect(ancoraDoPonteiro(externo, campo, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);   // no externo não: conferiu de novo
  });

  it("sem o 5º argumento (ou com `undefined`) varre o scope em TODA chamada: o comportamento de hoje", () => {
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, campo, 150, 210);
    ancoraDoPonteiro(scope, campo, 150, 210);
    ancoraDoPonteiro(scope, campo, 150, 210, undefined);
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("cada `criarCacheEnvio()` é um objeto novo e vazio: nada fica em estado de módulo; `zerarCacheEnvio` esvazia no próprio objeto", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const um = criarCacheEnvio();
    const dois = criarCacheEnvio();
    expect(um).not.toBe(dois);
    expect(um.el).toBeNull();
    expect(um.path).toBeNull();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, campo, 150, 210, um);
    expect(varredura).toHaveBeenCalledTimes(1);
    ancoraDoPonteiro(scope, campo, 150, 210, dois);
    expect(varredura).toHaveBeenCalledTimes(2);   // o cache do `um` não ajuda o `dois`
    expect(um.el).toBe(campo);
    zerarCacheEnvio(um);
    expect(um.el).toBeNull();
    expect(um.path).toBeNull();
    ancoraDoPonteiro(scope, campo, 150, 210, um);
    expect(varredura).toHaveBeenCalledTimes(3);   // zerado: confere de novo
  });

  it("os filtros que vêm ANTES da unicidade seguem valendo com cache: path de texto livre do custo e path com caractere de controle caem no contêiner", () => {
    relogioFalso();
    const scope = criarScope();
    const livre = criarCampo(scope, "custo-descricao:Linha 1", CAIXA_CAMPO);
    const controle = criarCampo(scope, "a\nb", { left: 100, top: 300, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(scope, livre, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(ancoraDoPonteiro(scope, controle, 150, 310, cache)?.chave).toMatch(RE_CONTEINER);
    expect(cache.el).toBeNull();   // nada disso entra no cache
  });
});
