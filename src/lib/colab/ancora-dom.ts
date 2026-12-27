// Setas ao vivo nas telas de trabalho conjunto (Deploy E, parte e) — a ÂNCORA DE DOM: transforma o ponteiro de quem envia em uma posição que a janela de quem recebe sabe achar, e de volta em ponto da janela.
// Não há React nem Supabase aqui: só o `scope` (o contêiner que rola da tela) e o DOM dele. A posição trafega como `Ancora` (`@/lib/mural/ancora`: `{ chave, dx, dy }`), do mesmo jeito do Mural.
//
// Dois tipos de chave:
//  · `c:<valor do data-colab-path>`: o ponteiro estava num CAMPO MARCADO. `dx` e `dy` são a FRAÇÃO (0 a 1) da caixa do campo. Quem recebe acha o campo e desenha no mesmo ponto DELE, não importa o tamanho da
//    janela nem onde o campo caiu. O campo é achado por IGUALDADE de atributo (`campoDoPath`) e tem de sobrar EXATAMENTE 1 no `scope`: o `path` NUNCA entra em seletor CSS, e não se usa o `elementoDoPath` do
//    anel de presença (os prefixos `name:`, `id:` e `lbl:` dele varrem a tela e podem apontar OUTRO campo; o `id` com `useId()` muda de uma máquina para outra).
//  · `tela:<W>:<H>`: o ponteiro estava fora de campo marcado (ou o campo marcado se repete, ou o texto é longo demais). `W = scope.clientWidth` e `H = scope.scrollHeight`, inteiros: a ASSINATURA da tela.
//    `dx` e `dy` são px dentro do conteúdo rolável (com `scrollLeft`/`scrollTop`). Só desenha quem está com a tela do MESMO tamanho (tolerância de 2 px em `W` e em `H`): seção aberta só de um lado, aviso que só
//    alguns veem, janela de outra largura ou subcoleção diferente mudam o layout, e uma fração da largura cairia em lugar errado. Tela diferente = não desenha (nunca desenha no lugar errado).
//
// REGRAS DE SEGURANÇA (a chave vem da rede: `lerAncora`, do hook, só garante texto de até 200 caracteres e números finitos; o `resolver` roda dentro do render das setas, então lançar derrubaria a tela de todo mundo):
//  1. `pontoDaAncora` NUNCA lança: tudo o que toca o DOM roda em `try/catch` e a falha vira `null`.
//  2. Chave malformada = `null`: `c:` com texto vazio, com mais de 200 caracteres ou com caractere de controle; `tela:` que não casa inteira com `^tela:(\d{1,5}):(\d{1,7})$` (o `tela` solto do formato antigo é recusado).
//  3. Número fora da faixa = `null`: campo com `dx` ou `dy` fora de 0 a 1; contêiner com `dx` fora de [0, scrollWidth] ou `dy` fora de [0, scrollHeight]. `NaN` e `Infinity` nunca passam.
//  4. Campo que quem recebe não acha (0 elementos), acha repetido (2 ou mais) ou acha fechado (caixa sem área) = `null`. Nunca cai em outro campo.
//  5. Quem ENVIA só usa `c:` se `campoDoPath(scope, path)` devolve o próprio elemento (exatamente 1) e a chave cabe em 200 caracteres; senão usa o contêiner.
//  6. O ponto tem de cair na caixa visível do `scope`; e o elemento que está POR CIMA dele (`document.elementFromPoint`) tem de ser do `scope`: modal, lista suspensa e rodapé fixo FORA do `scope` escondem a seta.
//     Na âncora de campo, esse elemento ainda tem de ser o próprio campo, algo dentro dele, ou um grupo DENTRO do `scope` que o envolva (os grupos `pointer-events-none` entregam o grupo, não o campo); uma barra fixa
//     do `scope` que NÃO envolve o campo esconde a seta. `elementFromPoint` ausente ou devolvendo `null` = não dá para saber = desenha.
import type { Ancora, Ponto } from "@/lib/mural/ancora";

/** Qual tela (vai no nome do canal: `colab-cursor:<tela>:<id do registro>`). */
export type TelaCursor = "modelo" | "plan-tecido" | "explosao" | "oc-tecido" | "oc-pa" | "oc-imp";

export const PREFIXO_TELA = "tela:";
export const PREFIXO_CAMPO = "c:";

const ATRIBUTO = "data-colab-path";
/** Mesmo teto do `lerAncora` do hook (texto até 200 caracteres): chave de campo maior que isso nem é enviada. */
const MAX_CHAVE = 200;
/** A tela de quem recebe pode diferir da de quem envia em até 2 px (arredondamento, barra de rolagem) e ainda assim valer. */
const TOLERANCIA_PX = 2;
const RE_CONTROLE = /[\u0000-\u001f\u007f]/;
const RE_TELA = /^tela:(\d{1,5}):(\d{1,7})$/;
/** Id de registro aceito no nome do canal: sem `:` (não vira outro pedaço do tópico) e com no máximo 64 caracteres. */
const RE_ID_REGISTRO = /^[\w-]{1,64}$/;
const MAX_LARGURA = 99999;
const MAX_ALTURA = 9999999;

/** O canal lógico (`colab-cursor:<tela>:<id>`) do registro, ou `null` se não há registro ou o id é esquisito: ninguém monta canal com id estranho. */
export function canalDoRegistro(tela: TelaCursor, id: string | null | undefined): string | null {
  if (typeof id !== "string" || !RE_ID_REGISTRO.test(id)) return null;
  return `colab-cursor:${tela}:${id}`;
}

/** O campo marcado com este `path` dentro do `scope`: por IGUALDADE de atributo, e só se sobrar EXATAMENTE 1. 0, 2 ou mais, ou qualquer falha do DOM = `null`. */
function campoDoPath(scope: HTMLElement, path: string): HTMLElement | null {
  try {
    let achado: HTMLElement | null = null;
    for (const el of Array.from(scope.querySelectorAll<HTMLElement>(`[${ATRIBUTO}]`))) {
      if (el.getAttribute(ATRIBUTO) !== path) continue;
      if (achado) return null;   // repetido: não dá para saber qual é
      achado = el;
    }
    return achado;
  } catch {
    return null;
  }
}

const finito = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const comArea = (r: { width: number; height: number }): boolean => finito(r.width) && finito(r.height) && r.width > 0 && r.height > 0;

/** O ponteiro (`clientX`, `clientY`) e o elemento sob ele viram âncora. `null` = ponto sem sentido ou tela sem tamanho (nada é enviado). */
export function ancoraDoPonteiro(scope: HTMLElement, alvo: Element | null, x: number, y: number): Ancora | null {
  try {
    if (!finito(x) || !finito(y)) return null;
    const caixa = scope.getBoundingClientRect();
    const largura = Math.round(scope.clientWidth);
    const altura = Math.round(scope.scrollHeight);
    if (!comArea(caixa) || !(largura > 0) || !(altura > 0) || largura > MAX_LARGURA || altura > MAX_ALTURA) return null;

    // 1) campo marcado: o mais próximo do alvo, DENTRO do scope, que seja o único com aquele valor
    const candidato = typeof alvo?.closest === "function" ? alvo.closest<HTMLElement>(`[${ATRIBUTO}]`) : null;
    if (candidato && candidato !== scope && scope.contains(candidato)) {
      const path = candidato.getAttribute(ATRIBUTO);
      if (path !== null && PREFIXO_CAMPO.length + path.length <= MAX_CHAVE && campoDoPath(scope, path) === candidato) {
        const r = candidato.getBoundingClientRect();
        if (comArea(r)) return { chave: PREFIXO_CAMPO + path, dx: (x - r.left) / r.width, dy: (y - r.top) / r.height };
      }
    }

    // 2) fora de campo: a assinatura da tela e o ponto em px dentro do conteúdo rolável
    return {
      chave: `${PREFIXO_TELA}${largura}:${altura}`,
      dx: x - caixa.left + scope.scrollLeft,
      dy: y - caixa.top + scope.scrollTop,
    };
  } catch {
    return null;
  }
}

/** A âncora volta a ser ponto da JANELA (`clientX`/`clientY`), com o `scope` como está AGORA. `null` = não dá para desenhar. Nunca lança. */
export function pontoDaAncora(scope: HTMLElement, a: Ancora): Ponto | null {
  try {
    if (!a || typeof a.chave !== "string" || !finito(a.dx) || !finito(a.dy)) return null;
    const caixa = scope.getBoundingClientRect();
    if (!comArea(caixa)) return null;

    let ponto: Ponto;
    let campo: HTMLElement | null = null;
    if (a.chave.startsWith(PREFIXO_CAMPO)) {
      const path = a.chave.slice(PREFIXO_CAMPO.length);
      if (a.chave.length > MAX_CHAVE || path === "" || RE_CONTROLE.test(path)) return null;
      if (!(a.dx >= 0 && a.dx <= 1 && a.dy >= 0 && a.dy <= 1)) return null;
      campo = campoDoPath(scope, path);
      if (!campo) return null;
      const r = campo.getBoundingClientRect();
      if (!comArea(r)) return null;   // campo fechado (acordeão, aba escondida)
      ponto = { x: r.left + a.dx * r.width, y: r.top + a.dy * r.height };
    } else {
      const m = RE_TELA.exec(a.chave);
      if (!m) return null;
      const largura = scope.clientWidth;
      const altura = scope.scrollHeight;
      if (!finito(largura) || !finito(altura)) return null;
      if (Math.abs(Number(m[1]) - largura) > TOLERANCIA_PX || Math.abs(Number(m[2]) - altura) > TOLERANCIA_PX) return null;   // tela diferente
      if (!(a.dx >= 0 && a.dx <= scope.scrollWidth && a.dy >= 0 && a.dy <= altura)) return null;
      ponto = { x: caixa.left + a.dx - scope.scrollLeft, y: caixa.top + a.dy - scope.scrollTop };
    }

    if (!finito(ponto.x) || !finito(ponto.y)) return null;
    if (ponto.x < caixa.left || ponto.x > caixa.right || ponto.y < caixa.top || ponto.y > caixa.bottom) return null;   // fora da área visível

    // o que está por cima do ponto (regra 6): chamado COMO MÉTODO do documento (solto, o navegador lança "Illegal invocation")
    const doc = scope.ownerDocument;
    const topo = typeof doc?.elementFromPoint === "function" ? doc.elementFromPoint(ponto.x, ponto.y) : null;
    if (topo) {
      if (!scope.contains(topo)) return null;   // modal, lista suspensa ou rodapé fora do scope
      if (campo && !(campo.contains(topo) || topo.contains(campo))) return null;   // outra coisa do scope, que não é o campo nem o envolve
    }
    return ponto;
  } catch {
    return null;
  }
}
