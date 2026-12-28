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
import { indiceDosCampos, type IndiceCampos } from "@/lib/colab/ancora-dom";   // tentativa 2 do peso das setas (índice de quem RECEBE)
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

// ── Tentativa 1b do peso das setas (Deploy E, parte e): quem ENVIA guarda um ÍNDICE dos campos do scope, refeito a cada 250 ms ──
// `ancoraDoPonteiro(scope, alvo, x, y, cache?)`: o 5º argumento é opcional; SEM ele nada muda (os casos acima são a prova). COM ele, a conferência de "campo ÚNICO" sai de UMA varredura do scope (`querySelectorAll` de todos os
// `[data-colab-path]`) que monta um `Map` path → elemento (ou AMBIGUO se o path se repete), válido por 250 ms e para QUALQUER campo do mesmo scope; a fração, o recorte, as faixas e o contêiner rodam a cada chamada.
// O relógio é o `performance.now()`, trocado por timers falsos só com `toFake: ["performance"]`. Nota: `pontoDaAncora` (quem recebe) também varre o scope (`campoDoPath`): quem conta varreduras faz as chamadas dele por último.
describe("ancoraDoPonteiro: índice de quem ENVIA (tentativa 1b do peso das setas)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const relogioFalso = () => vi.useFakeTimers({ toFake: ["performance"] });
  const SELETOR = "[data-colab-path]";
  /** `n` campos `grade:0`, `grade:1`…, um embaixo do outro (200 × 40, a cada 50 px de altura). */
  const camposEmColuna = (scope: HTMLElement, n: number): HTMLElement[] =>
    Array.from({ length: n }, (_, i) => criarCampo(scope, `grade:${i}`, { left: 100, top: 100 + i * 50, width: 200, height: 40 }));
  /** O ponto a 25% da largura e 25% da altura do campo `i` de `camposEmColuna`. */
  const pontoDoCampo = (i: number): [number, number] => [150, 110 + i * 50];

  it("a constante é de 250 ms", () => {
    expect(RECHECA_UNICO_MS).toBe(250);
  });

  it("caso 1: varrer 8 campos DIFERENTES dentro de 250 ms com o mesmo cache chama `querySelectorAll` UMA vez só, e cada campo ancora no próprio path e fração", () => {
    relogioFalso();
    const scope = criarScope();
    const campos = camposEmColuna(scope, 8);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    const ordem = [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0];   // indo e voltando, como a varredura de campos da medida
    for (const i of ordem) {
      const [x, y] = pontoDoCampo(i);
      expect(ancoraDoPonteiro(scope, campos[i], x, y, cache)).toEqual({ chave: `c:grade:${i}`, dx: 0.25, dy: 0.25 });
      vi.advanceTimersByTime(10);   // 15 visitas × 10 ms = 150 ms: tudo dentro da janela
    }
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(varredura).toHaveBeenCalledWith(SELETOR);
    expect(cache.scope).toBe(scope);
    expect(cache.mapa).toBeInstanceOf(Map);
    expect(cache.mapa?.size).toBe(8);   // 1 entrada por path
    expect(cache.mapa?.get("grade:3")).toBe(campos[3]);
  });

  it("caso 2: depois de 250 ms a próxima chamada varre de novo (o prazo conta da montagem; 249 ms ainda vale, 250 ms não), e o prazo renova a cada montagem", () => {
    relogioFalso();
    const scope = criarScope();
    const campos = camposEmColuna(scope, 3);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, campos[0], ...pontoDoCampo(0), cache);
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RECHECA_UNICO_MS - 1);
    ancoraDoPonteiro(scope, campos[1], ...pontoDoCampo(1), cache);   // OUTRO campo, 249 ms depois
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);   // 250 ms desde a montagem
    expect(ancoraDoPonteiro(scope, campos[2], ...pontoDoCampo(2), cache)).toEqual({ chave: "c:grade:2", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RECHECA_UNICO_MS - 1);
    ancoraDoPonteiro(scope, campos[0], ...pontoDoCampo(0), cache);
    expect(varredura).toHaveBeenCalledTimes(2);   // o novo prazo conta da 2ª montagem, não da 1ª
    vi.advanceTimersByTime(1);
    ancoraDoPonteiro(scope, campos[1], ...pontoDoCampo(1), cache);
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("caso 3: duplicado no DOM ANTES de montar: o path vira AMBIGUO (os dois lados caem no contêiner), o vizinho único ancora, e nada varre de novo dentro dos 250 ms", () => {
    relogioFalso();
    const scope = criarScope();
    const a = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const b = criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });
    const vizinho = criarCampo(scope, "grade:M", { left: 100, top: 300, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(typeof cache.mapa?.get("grade:P")).toBe("symbol");   // AMBIGUO: nunca um elemento
    vi.advanceTimersByTime(10);
    expect(ancoraDoPonteiro(scope, b, 150, 410, cache)?.chave).toMatch(RE_CONTEINER);
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(ancoraDoPonteiro(scope, vizinho, 150, 310, cache)).toEqual({ chave: "c:grade:M", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(1);   // AMBIGUO não remonta o índice a cada quadro
    expect(cache.mapa?.get("grade:M")).toBe(vizinho);
  });

  it("caso 4: duplicado ACRESCENTADO depois de montar, dentro dos 250 ms: quem envia ainda manda `c:path` do campo conhecido (aceito); quem RECEBE e VÊ o duplicado no DOM dele devolve null (se ele não visse o duplicado, a seta cairia no elemento de mesmo path); o próprio duplicado cai no contêiner", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const vizinho = criarCampo(scope, "grade:M", { left: 100, top: 300, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    const enviada = ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(enviada).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    const duplicado = criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });   // chega depois de o índice montar
    vi.advanceTimersByTime(100);
    const aindaEnviada = ancoraDoPonteiro(scope, campo, 150, 210, cache);
    expect(aindaEnviada).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });   // aceito: o índice vale por 250 ms
    expect(ancoraDoPonteiro(scope, vizinho, 150, 310, cache)?.chave).toBe("c:grade:M");
    expect(varredura).toHaveBeenCalledTimes(1);
    // o ponteiro no PRÓPRIO duplicado: o índice conhece outro elemento para esse path, então remonta, acha 2 e cai no contêiner (nunca aceita um candidato que o índice não conhece)
    expect(ancoraDoPonteiro(scope, duplicado, 150, 410, cache)?.chave).toMatch(RE_CONTEINER);
    expect(varredura).toHaveBeenCalledTimes(2);
    expect(typeof cache.mapa?.get("grade:P")).toBe("symbol");
    // quem recebe confere a unicidade sozinho (regra 6): com o duplicado no DOM dele, 2 elementos = não desenha. (Por último: o `pontoDaAncora` também varre o scope.)
    expect(pontoDaAncora(scope, aindaEnviada as Ancora)).toBeNull();
    duplicado.remove();
    expect(pontoDaAncora(scope, aindaEnviada as Ancora)).toEqual({ x: 150, y: 210 });   // controle: sem o duplicado, o mesmo ponto desenha
  });

  it("caso 5: campo NOVO (que não estava no índice) dentro dos 250 ms: remonta na hora, ancora nele, e o novo campo já está no índice", () => {
    relogioFalso();
    const scope = criarScope();
    const [a, b] = camposEmColuna(scope, 2);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache);
    ancoraDoPonteiro(scope, b, ...pontoDoCampo(1), cache);
    expect(varredura).toHaveBeenCalledTimes(1);
    const novo = criarCampo(scope, "grade:NOVO", { left: 100, top: 500, width: 200, height: 40 });
    vi.advanceTimersByTime(10);
    expect(ancoraDoPonteiro(scope, novo, 150, 510, cache)).toEqual({ chave: "c:grade:NOVO", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);   // remontou na hora
    expect(cache.mapa?.get("grade:NOVO")).toBe(novo);
    ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache);
    ancoraDoPonteiro(scope, novo, 160, 510, cache);
    expect(varredura).toHaveBeenCalledTimes(2);   // e o índice novo responde para os dois
  });

  it("caso 5b: remontar por campo novo RENOVA o prazo (a próxima varredura é 250 ms depois da remontagem, não da montagem)", () => {
    relogioFalso();
    const scope = criarScope();
    const [a] = camposEmColuna(scope, 1);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache);   // t = 0
    vi.advanceTimersByTime(100);
    const novo = criarCampo(scope, "grade:NOVO", { left: 100, top: 500, width: 200, height: 40 });
    ancoraDoPonteiro(scope, novo, 150, 510, cache);   // t = 100: remonta
    expect(varredura).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RECHECA_UNICO_MS - 1);   // t = 349
    ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache);
    expect(varredura).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);   // t = 350
    ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache);
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("caso 6: o path do candidato mudou (setAttribute) dentro dos 250 ms: nunca usa a entrada velha (livre: remonta e ancora no path novo; repetido: remonta e cai no contêiner)", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const outro = criarCampo(scope, "grade:M", { left: 100, top: 400, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toBe("c:grade:P");
    expect(ancoraDoPonteiro(scope, outro, 150, 410, cache)?.chave).toBe("c:grade:M");
    expect(varredura).toHaveBeenCalledTimes(1);
    campo.setAttribute("data-colab-path", "grade:G");   // renomeado para um path livre
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)).toEqual({ chave: "c:grade:G", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);
    campo.setAttribute("data-colab-path", "grade:M");   // agora repete o do outro
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(varredura).toHaveBeenCalledTimes(3);
    expect(typeof cache.mapa?.get("grade:M")).toBe("symbol");
    expect(ancoraDoPonteiro(scope, outro, 150, 410, cache)?.chave).toMatch(RE_CONTEINER);   // e o outro também deixou de ser único
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("caso 7: candidato REMOVIDO do scope dentro dos 250 ms: não usa o índice (o resultado é o de sem cache); se volta dentro do prazo, o índice (do mesmo elemento) vale de novo", () => {
    relogioFalso();
    const scope = criarScope();
    const [a, b] = camposEmColuna(scope, 2);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache)?.chave).toBe("c:grade:0");
    expect(ancoraDoPonteiro(scope, b, ...pontoDoCampo(1), cache)?.chave).toBe("c:grade:1");
    a.remove();
    const comCache = ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache);
    expect(varredura).toHaveBeenCalledTimes(1);   // nem consultou: o candidato não está no scope
    expect(comCache).toEqual(ancoraDoPonteiro(scope, a, ...pontoDoCampo(0)));
    expect(comCache?.chave ?? "tela:").toMatch(RE_CONTEINER);
    scope.appendChild(a);   // volta dentro do prazo: é o mesmo elemento que o índice conhece
    expect(ancoraDoPonteiro(scope, a, ...pontoDoCampo(0), cache)?.chave).toBe("c:grade:0");
  });

  it("caso 7b: o elemento foi SUBSTITUÍDO por outro com o mesmo path (re-render): o índice conhece o velho, então remonta e ancora no novo; o velho (fora do scope) não vale", () => {
    relogioFalso();
    const scope = criarScope();
    const velho = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, velho, 150, 210, cache)?.chave).toBe("c:grade:P");
    velho.remove();
    const novo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    vi.advanceTimersByTime(10);
    expect(ancoraDoPonteiro(scope, novo, 150, 210, cache)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(2);
    expect(cache.mapa?.get("grade:P")).toBe(novo);
    expect(ancoraDoPonteiro(scope, velho, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
  });

  it("caso 8: outro scope com o MESMO cache: remonta (o índice é do scope); o mesmo campo que é único no interno e tem repetido no externo cai no contêiner no externo", () => {
    relogioFalso();
    const externo = criarScope();
    const interno = criarScope();
    externo.appendChild(interno);
    const campo = criarCampo(interno, "grade:P", CAIXA_CAMPO);
    criarCampo(externo, "grade:P", { left: 100, top: 400, width: 200, height: 40 });   // repetido FORA do interno
    const cache = criarCacheEnvio();
    const varreduraInterno = vi.spyOn(interno, "querySelectorAll");
    const varreduraExterno = vi.spyOn(externo, "querySelectorAll");
    expect(ancoraDoPonteiro(interno, campo, 150, 210, cache)?.chave).toBe("c:grade:P");   // no interno é único
    expect(varreduraInterno).toHaveBeenCalledTimes(1);
    expect(cache.scope).toBe(interno);
    expect(ancoraDoPonteiro(externo, campo, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);   // no externo não: remontou
    expect(varreduraExterno).toHaveBeenCalledTimes(1);
    expect(cache.scope).toBe(externo);
    expect(ancoraDoPonteiro(interno, campo, 150, 210, cache)?.chave).toBe("c:grade:P");   // de volta ao interno: remonta de novo
    expect(varreduraInterno).toHaveBeenCalledTimes(2);
  });

  it("caso 9: sem o 5º argumento (ou com `undefined`) varre o scope em TODA chamada: o comportamento de hoje", () => {
    const scope = criarScope();
    const campos = camposEmColuna(scope, 2);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, campos[0], ...pontoDoCampo(0));
    ancoraDoPonteiro(scope, campos[1], ...pontoDoCampo(1));
    ancoraDoPonteiro(scope, campos[1], ...pontoDoCampo(1), undefined);
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("o cálculo todo roda a cada chamada: campo que mudou de lugar dentro dos 250 ms muda a fração; ponteiro fora da caixa ou campo fechado caem no contêiner, mesmo com o índice válido", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)).toEqual({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    pôrCaixa(campo, { left: 300, top: 300, width: 100, height: 50 });   // a caixa mudou (uma seção abriu acima)
    expect(ancoraDoPonteiro(scope, campo, 350, 325, cache)).toEqual({ chave: "c:grade:P", dx: 0.5, dy: 0.5 });
    expect(ancoraDoPonteiro(scope, campo, 500, 325, cache)?.chave).toMatch(RE_CONTEINER);   // filho que vaza da caixa (fração fora de 0 a 1)
    pôrCaixa(campo, { left: 0, top: 0, width: 0, height: 0 });   // campo fechado
    expect(ancoraDoPonteiro(scope, campo, 10, 10, cache)?.chave).toMatch(RE_CONTEINER);
  });

  it("o path NUNCA entra em seletor CSS: toda varredura usa o seletor fixo `[data-colab-path]`, e paths com aspas, colchetes, `__proto__` ou espaço ancoram por igualdade", () => {
    relogioFalso();
    const scope = criarScope();
    const paths = ['a"]b', "x'y", "__proto__", "constructor", "a b", "]", "[data-colab-path]"];
    const campos = paths.map((p, i) => criarCampo(scope, p, { left: 100, top: 100 + i * 50, width: 200, height: 40 }));
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    campos.forEach((c, i) => {
      expect(ancoraDoPonteiro(scope, c, ...pontoDoCampo(i), cache)).toEqual({ chave: `c:${paths[i]}`, dx: 0.25, dy: 0.25 });
    });
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(varredura.mock.calls.every(([seletor]) => seletor === SELETOR)).toBe(true);
    expect(cache.mapa?.size).toBe(paths.length);
  });

  it("a varredura que FALHA (querySelectorAll lança) não lança: cai no contêiner, o cache fica vazio e a chamada seguinte tenta de novo", () => {
    relogioFalso();
    const scope = criarScope();
    const campo = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll").mockImplementationOnce(() => { throw new Error("falha do DOM"); });
    let r: ReturnType<typeof ancoraDoPonteiro> | undefined;
    expect(() => { r = ancoraDoPonteiro(scope, campo, 150, 210, cache); }).not.toThrow();
    expect(r?.chave).toMatch(RE_CONTEINER);
    expect(cache.mapa).toBeNull();
    expect(cache.scope).toBeNull();
    expect(ancoraDoPonteiro(scope, campo, 150, 210, cache)?.chave).toBe("c:grade:P");   // a falha não ficou guardada
    expect(varredura).toHaveBeenCalledTimes(2);
  });

  it("relógio que não é número finito (performance.now = NaN): não usa índice, confere por varredura em toda chamada, e o cache fica vazio", () => {
    const scope = criarScope();
    const campos = camposEmColuna(scope, 2);
    const cache = criarCacheEnvio();
    vi.spyOn(performance, "now").mockReturnValue(Number.NaN);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, campos[0], ...pontoDoCampo(0), cache)?.chave).toBe("c:grade:0");
    expect(ancoraDoPonteiro(scope, campos[1], ...pontoDoCampo(1), cache)?.chave).toBe("c:grade:1");
    expect(varredura).toHaveBeenCalledTimes(2);
    expect(cache.mapa).toBeNull();
  });

  it("AMBIGUO dura até o fim do prazo: duplicado removido dentro dos 250 ms ainda cai no contêiner (sem remontar); depois do prazo volta a ancorar", () => {
    relogioFalso();
    const scope = criarScope();
    const a = criarCampo(scope, "grade:P", CAIXA_CAMPO);
    const b = criarCampo(scope, "grade:P", { left: 100, top: 400, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    b.remove();
    vi.advanceTimersByTime(100);
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);   // índice velho: na dúvida, contêiner
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RECHECA_UNICO_MS - 100);
    expect(ancoraDoPonteiro(scope, a, 150, 210, cache)?.chave).toBe("c:grade:P");
    expect(varredura).toHaveBeenCalledTimes(2);
  });

  it("cada `criarCacheEnvio()` é um objeto novo e vazio (nada em estado de módulo); o cache de um não ajuda o outro; `zerarCacheEnvio` esvazia no próprio objeto", () => {
    relogioFalso();
    const scope = criarScope();
    const [campo] = camposEmColuna(scope, 1);
    const um = criarCacheEnvio();
    const dois = criarCacheEnvio();
    expect(um).not.toBe(dois);
    expect(um).toEqual({ scope: null, mapa: null, ate: 0 });
    const varredura = vi.spyOn(scope, "querySelectorAll");
    ancoraDoPonteiro(scope, campo, ...pontoDoCampo(0), um);
    expect(varredura).toHaveBeenCalledTimes(1);
    ancoraDoPonteiro(scope, campo, ...pontoDoCampo(0), dois);
    expect(varredura).toHaveBeenCalledTimes(2);   // o índice do `um` não ajuda o `dois`
    expect(um.scope).toBe(scope);
    expect(um.mapa?.get("grade:0")).toBe(campo);
    expect(um.ate).toBeGreaterThan(0);
    const mesmoObjeto = um;
    zerarCacheEnvio(um);
    expect(um).toBe(mesmoObjeto);
    expect(um).toEqual({ scope: null, mapa: null, ate: 0 });
    ancoraDoPonteiro(scope, campo, ...pontoDoCampo(0), um);
    expect(varredura).toHaveBeenCalledTimes(3);   // zerado: monta de novo
  });

  it("os filtros que vêm ANTES da unicidade seguem valendo com cache: path de texto livre do custo e path com caractere de controle caem no contêiner, sem nem montar o índice", () => {
    relogioFalso();
    const scope = criarScope();
    const livre = criarCampo(scope, "custo-descricao:Linha 1", CAIXA_CAMPO);
    const controle = criarCampo(scope, "a\nb", { left: 100, top: 300, width: 200, height: 40 });
    const cache = criarCacheEnvio();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(ancoraDoPonteiro(scope, livre, 150, 210, cache)?.chave).toMatch(RE_CONTEINER);
    expect(ancoraDoPonteiro(scope, controle, 150, 310, cache)?.chave).toMatch(RE_CONTEINER);
    expect(cache.mapa).toBeNull();
    expect(varredura).not.toHaveBeenCalled();
  });
});

describe("pontoDaAncora: índice de quem RECEBE (tentativa 2 do peso das setas)", () => {
  // O índice é montado FORA (por quem chama, 1 vez por render) e passado como 3º argumento OPCIONAL: sem ele nada muda (`campoDoPath`). Com ele a busca do campo é uma consulta ao `Map`, que ainda confere
  // `scope.contains(el)` e `el.getAttribute(data-colab-path) === path`. Cada caso de `null` tem um CONTROLE que desenha (no mesmo cenário, ou sem o índice), para provar que o `null` vem da regra testada.
  const CAIXA_M: Caixa = { left: 100, top: 300, width: 200, height: 40 };
  const CAIXA_G: Caixa = { left: 100, top: 400, width: 200, height: 40 };
  const aP: Ancora = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };   // meio de P: (200, 220)
  const aM: Ancora = { chave: "c:grade:M", dx: 0.25, dy: 0.5 };   // (150, 320)
  const aG: Ancora = { chave: "c:grade:G", dx: 1, dy: 0 };   // canto de cima e à direita de G: (300, 400)
  const aTela: Ancora = { chave: "tela:800:2000", dx: 300, dy: 400 };
  function trio(scope: HTMLElement) {
    return { p: criarCampo(scope, "grade:P", CAIXA_CAMPO), m: criarCampo(scope, "grade:M", CAIXA_M), g: criarCampo(scope, "grade:G", CAIXA_G) };
  }
  const indiceDe = (scope: HTMLElement): IndiceCampos => {
    const i = indiceDosCampos(scope);
    expect(i).not.toBeNull();
    return i as IndiceCampos;
  };

  it("caso 1: com o índice, `pontoDaAncora` NÃO varre o scope (nenhum `querySelectorAll`); sem o índice varre 1 vez por chamada", () => {
    const scope = criarScope();
    trio(scope);
    const indice = indiceDe(scope);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(pontoDaAncora(scope, aP, indice)).toEqual({ x: 200, y: 220 });
    expect(pontoDaAncora(scope, aM, indice)).toEqual({ x: 150, y: 320 });
    expect(pontoDaAncora(scope, aG, indice)).toEqual({ x: 300, y: 400 });
    expect(varredura).not.toHaveBeenCalled();
    expect(pontoDaAncora(scope, aP)).toEqual({ x: 200, y: 220 });   // controle: sem o índice, o mesmo ponto custa 1 varredura
    expect(varredura).toHaveBeenCalledTimes(1);
  });

  it("caso 2: path AMBIGUO no índice (aparece 2 vezes) = null, sem varrer de novo; o vizinho único desenha", () => {
    const scope = criarScope();
    const { p, m } = trio(scope);
    const duplicado = criarCampo(scope, "grade:P", { left: 100, top: 500, width: 200, height: 40 });
    const indice = indiceDe(scope);
    expect(typeof indice.get("grade:P")).toBe("symbol");   // AMBIGUO
    expect(indice.get("grade:M")).toBe(m);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(pontoDaAncora(scope, aP, indice)).toBeNull();
    expect(pontoDaAncora(scope, aM, indice)).toEqual({ x: 150, y: 320 });   // controle: o vizinho único ancora
    expect(varredura).not.toHaveBeenCalled();
    // o `null` vem do ÍNDICE: tirado o duplicado, SEM índice o mesmo ponto desenha (e o índice velho continua dizendo AMBIGUO: ele nunca é remendado)
    duplicado.remove();
    expect(pontoDaAncora(scope, aP)).toEqual({ x: 200, y: 220 });
    expect(pontoDaAncora(scope, aP, indice)).toBeNull();
    expect(p.isConnected).toBe(true);
  });

  it("caso 3: path que o índice não conhece (ausente) = null, sem varrer; um campo que apareceu depois do índice também não vale com o índice velho", () => {
    const scope = criarScope();
    trio(scope);
    const indice = indiceDe(scope);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(pontoDaAncora(scope, { chave: "c:grade:NAO-EXISTE", dx: 0.5, dy: 0.5 }, indice)).toBeNull();
    expect(pontoDaAncora(scope, { chave: "c:grade:NAO-EXISTE", dx: 0.5, dy: 0.5 })).toBeNull();   // o mesmo `null` sem índice (o path não existe de verdade)
    varredura.mockClear();
    criarCampo(scope, "grade:NOVO", { left: 100, top: 450, width: 200, height: 40 });
    const aNovo: Ancora = { chave: "c:grade:NOVO", dx: 0.5, dy: 0.5 };
    expect(pontoDaAncora(scope, aNovo, indice)).toBeNull();   // índice velho: não conhece o campo novo (na dúvida, não desenha; o índice do próximo render o conhece)
    expect(varredura).not.toHaveBeenCalled();
    expect(pontoDaAncora(scope, aNovo)).toEqual({ x: 200, y: 470 });   // controle: sem índice o campo novo desenha
    expect(pontoDaAncora(scope, aNovo, indiceDe(scope))).toEqual({ x: 200, y: 470 });   // e com o índice do render seguinte também
  });

  it("caso 4a: elemento do índice que SAIU do scope (removido ou levado a outro scope) = null; antes de sair, desenha", () => {
    const scope = criarScope();
    const outro = criarScope();
    const { p, m } = trio(scope);
    const indice = indiceDe(scope);
    expect(pontoDaAncora(scope, aP, indice)).toEqual({ x: 200, y: 220 });   // controle: ainda dentro
    expect(pontoDaAncora(scope, aM, indice)).toEqual({ x: 150, y: 320 });
    p.remove();   // a caixa falsa continua no objeto: sem a conferência `scope.contains`, desenharia
    expect(pontoDaAncora(scope, aP, indice)).toBeNull();
    outro.appendChild(m);   // foi parar noutro scope
    expect(pontoDaAncora(scope, aM, indice)).toBeNull();
    expect(pontoDaAncora(scope, aG, indice)).toEqual({ x: 300, y: 400 });   // o que ficou continua desenhando
  });

  it("caso 4b: elemento do índice que MUDOU de path (`setAttribute`) = null; o path novo também não vale com o índice velho", () => {
    const scope = criarScope();
    const { p } = trio(scope);
    const indice = indiceDe(scope);
    expect(pontoDaAncora(scope, aP, indice)).toEqual({ x: 200, y: 220 });   // controle
    p.setAttribute("data-colab-path", "grade:RENOMEADO");
    expect(pontoDaAncora(scope, aP, indice)).toBeNull();   // o índice diz que `grade:P` é `p`, mas `p` já não é `grade:P`
    const aRenomeado: Ancora = { chave: "c:grade:RENOMEADO", dx: 0.5, dy: 0.5 };
    expect(pontoDaAncora(scope, aRenomeado, indice)).toBeNull();   // o índice velho não conhece o path novo
    expect(pontoDaAncora(scope, aRenomeado)).toEqual({ x: 200, y: 220 });   // controle: sem índice (varrendo) desenha
    // nó trocado por outro com o MESMO path (re-render que recria o campo): o elemento do índice saiu do DOM = null
    const novo = criarCampo(scope, "grade:Q", CAIXA_CAMPO);
    const indice2 = indiceDe(scope);
    novo.remove();
    const novo2 = criarCampo(scope, "grade:Q", CAIXA_CAMPO);
    expect(pontoDaAncora(scope, { chave: "c:grade:Q", dx: 0.5, dy: 0.5 }, indice2)).toBeNull();
    expect(pontoDaAncora(scope, { chave: "c:grade:Q", dx: 0.5, dy: 0.5 }, indiceDe(scope))).toEqual({ x: 200, y: 220 });
    expect(novo2.isConnected).toBe(true);
  });

  it("caso 5: o MESMO ponto com e sem índice em 3 âncoras de campo válidas e 1 de contêiner (e `null` no lugar do índice vale como sem índice)", () => {
    const scope = criarScope();
    trio(scope);
    const indice = indiceDe(scope);
    for (const a of [aP, aM, aG, aTela]) {
      const sem = pontoDaAncora(scope, a);
      expect(sem, a.chave).not.toBeNull();
      expect(pontoDaAncora(scope, a, indice), a.chave).toEqual(sem);
      expect(pontoDaAncora(scope, a, null), a.chave).toEqual(sem);
    }
    expect(pontoDaAncora(scope, aTela, indice)).toEqual({ x: 300, y: 400 });
    // a âncora de contêiner nem consulta o índice nem varre o scope
    const varredura = vi.spyOn(scope, "querySelectorAll");
    expect(pontoDaAncora(scope, aTela, indice)).toEqual({ x: 300, y: 400 });
    expect(varredura).not.toHaveBeenCalled();
    // e `null` no lugar do índice = comportamento de hoje (1 varredura)
    expect(pontoDaAncora(scope, aP, null)).toEqual({ x: 200, y: 220 });
    expect(varredura).toHaveBeenCalledTimes(1);
  });

  it("caso 5b: todo o resto roda como hoje com o índice (faixa, chave malformada, caixa fechada, elemento do topo, recorte): mesmos `null`, e cada um com o seu controle", () => {
    const scope = criarScope();
    const { p } = trio(scope);
    const indice = indiceDe(scope);
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 1.01, dy: 0.5 }, indice)).toBeNull();   // fração fora de 0 a 1
    expect(pontoDaAncora(scope, { chave: "c:grade:P", dx: 1, dy: 0.5 }, indice)).toEqual({ x: 300, y: 220 });   // controle
    expect(pontoDaAncora(scope, { chave: "c:", dx: 0.5, dy: 0.5 }, indice)).toBeNull();   // path vazio
    expect(pontoDaAncora(scope, { chave: "c:grade:\nP", dx: 0.5, dy: 0.5 }, indice)).toBeNull();   // caractere de controle no path
    expect(pontoDaAncora(scope, { chave: `c:${"x".repeat(199)}`, dx: 0.5, dy: 0.5 }, indice)).toBeNull();   // chave de 201 caracteres
    // campo fechado (sem área)
    const caixaVelha = p.getBoundingClientRect;
    pôrCaixa(p, { left: 100, top: 200, width: 0, height: 0 });
    expect(pontoDaAncora(scope, aP, indice)).toBeNull();
    p.getBoundingClientRect = caixaVelha;
    expect(pontoDaAncora(scope, aP, indice)).toEqual({ x: 200, y: 220 });   // controle
    // elemento do topo fora do scope (modal): não desenha; dentro do scope e do campo: desenha
    const modal = document.createElement("div");
    document.body.appendChild(modal);
    document.elementFromPoint = () => modal;
    expect(pontoDaAncora(scope, aP, indice)).toBeNull();
    document.elementFromPoint = () => p;
    expect(pontoDaAncora(scope, aP, indice)).toEqual({ x: 200, y: 220 });
  });

  it("caso 6: `indiceDosCampos` monta o `Map` path → elemento (ou AMBIGUO) com a varredura de seletor FIXO, e com um scope que lança devolve null", () => {
    const scope = criarScope();
    const { p, m } = trio(scope);
    const esquisito = criarCampo(scope, 'a"]b', { left: 100, top: 500, width: 200, height: 40 });
    const varredura = vi.spyOn(scope, "querySelectorAll");
    const indice = indiceDosCampos(scope);
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(varredura).toHaveBeenCalledWith("[data-colab-path]");   // o path nunca entra no seletor
    expect(indice).toBeInstanceOf(Map);
    expect(indice?.get("grade:P")).toBe(p);
    expect(indice?.get("grade:M")).toBe(m);
    expect(indice?.get('a"]b')).toBe(esquisito);
    expect(indice?.get("grade:Z")).toBeUndefined();
    expect(indice?.size).toBe(4);
    // um scope cujo DOM lança: null, sem lançar
    const quebrado = { querySelectorAll: () => { throw new Error("DOM quebrado"); } } as unknown as HTMLElement;
    expect(() => indiceDosCampos(quebrado)).not.toThrow();
    expect(indiceDosCampos(quebrado)).toBeNull();
    // scope sem nenhum campo: índice vazio (não é null)
    expect(indiceDosCampos(criarScope())?.size).toBe(0);
  });

  it("caso 7: `pontoDaAncora` continua NUNCA lançando com índice hostil (o `Map` que lança, índice que não é `Map`)", () => {
    const scope = criarScope();
    trio(scope);
    const quebrado = new Map<string, unknown>() as unknown as IndiceCampos;
    quebrado.get = () => { throw new Error("índice quebrado"); };
    expect(() => pontoDaAncora(scope, aP, quebrado)).not.toThrow();
    expect(pontoDaAncora(scope, aP, quebrado)).toBeNull();
    const naoMapa = {} as unknown as IndiceCampos;
    expect(() => pontoDaAncora(scope, aP, naoMapa)).not.toThrow();
    expect(pontoDaAncora(scope, aP, naoMapa)).toBeNull();
    expect(pontoDaAncora(scope, aTela, naoMapa)).toEqual({ x: 300, y: 400 });   // contêiner não consulta o índice
  });
});
