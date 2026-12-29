// @vitest-environment happy-dom
// O que chega PELA REDE nunca derruba a tela (Deploy F, Tarefa 15, rodada de correção 1 — defeito antigo de todas as telas com anel de presença):
//  • `elementoDoPath(path, scope)` recebe o `campoFocado` de OUTRA pessoa (broadcast). Com o valor interpolado no seletor CSS, uma quebra de linha ou um caractere de controle faz o `querySelector` LANÇAR
//    (SyntaxError) dentro do efeito de layout do `ColabPresenceOverlay` e a tela de quem recebe cai, com o que ele digitou e ainda não salvou. Agora o valor nunca entra num seletor (varredura por IGUALDADE) e
//    a função nunca lança.
//  • `labelDoCampo` usa `label[for="<id>"]` com o id DO PRÓPRIO DOM; id esquisito não pode derrubar a busca por rótulo (e `ordinalPorRotulo` chama isso para TODOS os campos).
//  • `campoFocadoRecebido(x)` é o que o recebimento da presença deixa passar: texto, até 200 caracteres, sem caractere de controle; o resto vira `null`.
// O happy-dom é mais frouxo que o navegador (aceita quebra de linha dentro da string do seletor): `navegadorEstrito` o faz recusar como o Chrome/Safari (`bad-string` = SyntaxError), para o teste ser vermelho com o código antigo.
// Quem LANÇA no navegador é a quebra de linha (`\n`, `\r`, `\f`). O NUL (U+0000) o Chrome NÃO recusa no seletor (troca por U+FFFD e não lança): ele é barrado pelo filtro de RECEBIMENTO (`campoFocadoRecebido`, caractere de controle).
import { describe, it, expect, afterEach } from "vitest";
import { campoFocadoRecebido, elementoDoPath, MAX_CAMPO_FOCADO, pathDoElemento } from "@/lib/colab/colab-field-path";

const limpezas: Array<() => void> = [];
afterEach(() => { for (const f of limpezas.splice(0)) f(); document.body.innerHTML = ""; });

/** Faz `scope` e o `document` recusarem, como o navegador, seletor com quebra de linha (`\n`, `\r`, `\f`) dentro de uma string. O NUL fica na regex só por rigor do teste: o Chrome não lança com ele, e quem o barra é o filtro de recebimento. */
function navegadorEstrito(scope: HTMLElement): void {
  const ruim = (sel: string) => /[\n\r\f\u0000]/.test(sel);
  const erro = (sel: string) => new DOMException(`'${sel}' is not a valid selector.`, "SyntaxError");
  const poe = (alvo: any, nome: "querySelector" | "querySelectorAll") => {
    const original = alvo[nome].bind(alvo);
    alvo[nome] = (sel: string) => { if (ruim(sel)) throw erro(sel); return original(sel); };
    limpezas.push(() => { delete alvo[nome]; });
  };
  for (const alvo of [scope, scope.ownerDocument]) { poe(alvo, "querySelector"); poe(alvo, "querySelectorAll"); }
}

const montar = (html: string): HTMLElement => {
  document.body.innerHTML = `<div id="escopo">${html}</div>`;
  return document.getElementById("escopo")!;
};

const ESQUISITOS = ["x\ny", "name:a\nb", "id:\u0000", "id:a\u0000b", "\\", "\"", "a\"b", "name:a\"]", "name:\\", "id:\\\"", "x\r\ny", "\f", "lbl:\n", "lbl:a#\n", "name:", "id:", "", "[data-colab-path]", "]\"[x=\""];

describe("elementoDoPath — o valor da rede nunca derruba a busca", () => {
  it("campoFocado esquisito (quebra de linha, controle, barra, aspas, colchete): devolve null e NUNCA lança, no navegador estrito", () => {
    const scope = montar(`<input data-colab-path="a" /><input name="n" /><input id="i" /><input aria-label="Rótulo" />`);
    navegadorEstrito(scope);
    for (const p of ESQUISITOS) {
      expect(() => elementoDoPath(p, scope), JSON.stringify(p)).not.toThrow();
      expect(elementoDoPath(p, scope), JSON.stringify(p)).toBeNull();
    }
  });

  it("valor que não é texto (lixo da rede) também não lança", () => {
    const scope = montar(`<input data-colab-path="a" />`);
    navegadorEstrito(scope);
    for (const p of [undefined, null, 7, {}, []] as unknown[]) {
      expect(() => elementoDoPath(p as string, scope)).not.toThrow();
      expect(elementoDoPath(p as string, scope)).toBeNull();
    }
  });

  it("o campo CERTO é achado por IGUALDADE, mesmo com quebra de linha, controle, barra e aspas no valor (data-colab-path, name e id)", () => {
    const scope = montar("");
    const mk = (attr: string, valor: string) => { const el = document.createElement("input"); el.setAttribute(attr, valor); scope.appendChild(el); return el; };
    const a = mk("data-colab-path", "x\ny");
    const b = mk("name", "a\nb");
    const c = mk("id", "q\u0001z");
    const d = mk("data-colab-path", "a\"b\\c");
    navegadorEstrito(scope);
    expect(elementoDoPath("x\ny", scope)).toBe(a);
    expect(elementoDoPath("name:a\nb", scope)).toBe(b);
    expect(elementoDoPath("id:q\u0001z", scope)).toBe(c);
    expect(elementoDoPath("a\"b\\c", scope)).toBe(d);
    expect(elementoDoPath("x", scope)).toBeNull();   // igualdade, não prefixo nem "contém"
  });

  it("2 elementos com o mesmo path: o 1º do DOM (como sempre foi), nunca o de fora do scope", () => {
    document.body.innerHTML = `<input data-colab-path="p" id="fora" /><div id="escopo"><input data-colab-path="p" id="dentro1" /><input data-colab-path="p" id="dentro2" /></div>`;
    const scope = document.getElementById("escopo")!;
    expect(elementoDoPath("p", scope)?.id).toBe("dentro1");
  });

  it("o caminho por rótulo (`lbl:`) segue igual: acha o campo pelo rótulo e pelo número entre os repetidos", () => {
    const scope = montar(`<input aria-label="Qtd" id="q0" /><input aria-label="Qtd" id="q1" /><input aria-label="Outro" />`);
    navegadorEstrito(scope);
    expect(elementoDoPath("id:q1", scope)?.id).toBe("q1");
    const sem = montar(`<input aria-label="Qtd" data-k="0" /><input aria-label="Qtd" data-k="1" />`);
    navegadorEstrito(sem);
    expect(elementoDoPath("lbl:qtd", sem)?.getAttribute("data-k")).toBe("0");
    expect(elementoDoPath("lbl:qtd#1", sem)?.getAttribute("data-k")).toBe("1");
    expect(elementoDoPath("lbl:qtd#9", sem)).toBeNull();
    expect(elementoDoPath("lbl:qtd#x", sem)).toBeNull();
  });

  it("id esquisito de OUTRO campo do DOM (sem rótulo) não derruba a busca por rótulo nem o `pathDoElemento` (`label[for]` com try/catch)", () => {
    const scope = montar(`<input id="a\nb" /><input aria-label="Alvo" data-k="1" />`);
    navegadorEstrito(scope);
    expect(() => elementoDoPath("lbl:alvo", scope)).not.toThrow();
    expect(elementoDoPath("lbl:alvo", scope)?.getAttribute("data-k")).toBe("1");
    const alvo = scope.querySelector<HTMLElement>("[data-k]")!;
    expect(() => pathDoElemento(alvo, scope)).not.toThrow();
    expect(pathDoElemento(alvo, scope)).toBe("lbl:alvo");
  });
});

describe("campoFocadoRecebido — o que o recebimento da presença deixa passar", () => {
  it("texto comum e path do projeto passam intactos", () => {
    for (const ok of ["cq:busto:38|P", "name:x", "id:abc", "lbl:nome da linha manual 1", "grade:v1:P:qtd", "dist:slot-1:aberto", "a".repeat(MAX_CAMPO_FOCADO)]) {
      expect(campoFocadoRecebido(ok), ok).toBe(ok);
    }
  });

  it("mais de 200 caracteres, caractere de controle, vazio e o que não é texto viram null", () => {
    for (const ruim of ["a".repeat(MAX_CAMPO_FOCADO + 1), "x\ny", "x\u0000", "\u007f", "\t", "a\rb", "", null, undefined, 7, true, {}, [], ["a"]] as unknown[]) {
      expect(campoFocadoRecebido(ruim), JSON.stringify(ruim)).toBeNull();
    }
    expect(MAX_CAMPO_FOCADO).toBe(200);
  });
});
