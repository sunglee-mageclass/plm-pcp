/**
 * CORVO — para onde vai o foco do teclado (revisão do visual, itens 2 e 4).
 *
 * Duas regras, as duas para quem usa teclado ou leitor de tela (o foco nunca pode cair no BODY):
 *   • ao FECHAR a janela, o foco volta ao botão do corvo — ou fica onde o voo o deixou (o campo-alvo);
 *   • depois de um VOO, o foco vai para o campo-alvo, SEM rolar (`preventScroll`: a rolagem suave do voo não pode ser cortada).
 * O botão do corvo é achado pelo `data-testid` que o `CorvoMascote` já carrega (há 1 corvo por Sheet; o mesmo seletor é o contrato da T5 com o
 * teste do leitor).
 */

export const SELETOR_BOTAO_DO_CORVO = '[data-testid="corvo-botao"]';

/**
 * O que recebe foco de verdade, em CAMADAS (a 1ª camada que tiver algo vence — o campo vem antes do que o enfeita):
 *   1. o controle do campo (`input`/`select`/`textarea`);  2. `button` (o gatilho de um Select/data);  3. link e `role=button`/`tabindex` (o "i" de ajuda).
 * Um seletor só, em ordem de DOM, deixava o "i" de ajuda (que vem ANTES do campo no rótulo) ganhar do campo.
 * Fora de todas: `:disabled` (vale também para quem está dentro de um `<fieldset disabled>` — quem só VÊ o card), `aria-hidden` e `tabindex="-1"`
 * (o `<select>` espelho que o Radix põe ao lado de um Select) — nada disso é o campo que a pessoa vê.
 */
const VISIVEL = ':not(:disabled):not([aria-hidden="true"]):not([tabindex="-1"])';
const CAMADAS_FOCAVEIS = [
  `input:not([type="hidden"])${VISIVEL},select${VISIVEL},textarea${VISIVEL}`,
  `button${VISIVEL}`,
  `a[href]:not([aria-hidden="true"]):not([tabindex="-1"]),[tabindex]${VISIVEL}:not([aria-disabled="true"])`,
];

/** O próprio elemento, se ele recebe foco, senão o melhor descendente (camadas acima; o alvo costuma ser o `div` que embrulha rótulo + campo). */
export function focavelDe(el: HTMLElement): HTMLElement | null {
  for (const camada of CAMADAS_FOCAVEIS) { // camada por camada: um `div[tabindex]` que embrulha o campo não ganha do `input` de dentro
    if (el.matches(camada)) return el;
    const achado = el.querySelector<HTMLElement>(camada);
    if (achado) return achado;
  }
  return null;
}

/** Foco SEM rolar. Devolve `true` se o foco de fato foi para o elemento (campo desabilitado, escondido ou fora da tela não aceita). */
export function focarSemRolar(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  el.focus({ preventScroll: true });
  return el.ownerDocument.activeElement === el;
}

/** Foco no campo-alvo de um voo (ou no que há de focável dentro dele). `false` = nada para focar (ex.: leitor, campos desabilitados). */
export function focarNoAlvo(alvo: HTMLElement): boolean {
  return focarSemRolar(focavelDe(alvo));
}

/** Devolve o foco ao botão do corvo (a janela fechou e o voo não levou o foco a lugar nenhum). */
export function focarBotaoDoCorvo(raiz: ParentNode = document): boolean {
  return focarSemRolar(raiz.querySelector<HTMLElement>(SELETOR_BOTAO_DO_CORVO));
}
