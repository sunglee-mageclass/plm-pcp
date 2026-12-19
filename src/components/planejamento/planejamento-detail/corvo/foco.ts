/**
 * CORVO — para onde vai o foco do teclado (revisão do visual, itens 2 e 4).
 *
 * Regras, todas para quem usa teclado ou leitor de tela (o foco nunca pode cair no BODY):
 *   • ao FECHAR a janela, o foco volta ao botão do corvo — ou fica onde o voo o deixou (o campo-alvo);
 *   • depois de um VOO, o foco vai para o campo-alvo, SEM rolar (`preventScroll`: a rolagem suave do voo não pode ser cortada);
 *   • quando o alvo é a SEÇÃO, o foco vai para o TÍTULO dela — nunca para o 1º campo que aparecer (esse campo ninguém escolheu e, ao receber foco,
 *     ficaria travado para os outros editores do card pela coedição) e nunca para o "i" de ajuda;
 *   • quando o alvo é um CAMPO/BOTÃO que não aceita foco (quem só VÊ o card; botão desabilitado), o voo rola e circula e NÃO move o foco (T5, N5): o título
 *     da seção pode estar fora da tela (campo no fim de uma seção longa) e o foco o levaria para lá;
 *   • o voo NÃO toma o foco de quem já foi digitar noutro campo enquanto ele esperava o DOM pintar (`focoEstaLivre`).
 * O botão do corvo e a janela são achados pelos atributos PRÓPRIOS `data-corvo-botao` (botão do `CorvoMascote`) e `data-corvo-janela` (o `[role=dialog]`
 * do `CorvoJanela`, o `DialogContent` inteiro: o X do diálogo mora nele, fora do conteúdo) — nunca pelo `data-testid`, que é só de teste (T5, N2+N3).
 * Há 1 corvo por Sheet.
 */

export const SELETOR_BOTAO_DO_CORVO = "[data-corvo-botao]";
export const SELETOR_JANELA_DO_CORVO = "[data-corvo-janela]";

/**
 * O que recebe foco de verdade, em CAMADAS (a 1ª camada que tiver algo vence — o campo vem antes do que o enfeita):
 *   1. o controle do campo (`input`/`select`/`textarea`);  2. `button` (o gatilho de um Select/data);  3. link (`a[href]`).
 * Um seletor só, em ordem de DOM, deixava o "i" de ajuda (que vem ANTES do campo no rótulo) ganhar do campo. O "i" (`role=button` + `tabindex`) NÃO é
 * candidato nunca: com o campo desabilitado (quem só VÊ o card) o foco ia para ele e abria a dica sozinha — nesse caso o voo usa o título da seção.
 * Fora de todas: `:disabled` (vale também para quem está dentro de um `<fieldset disabled>`), `aria-hidden`, `tabindex="-1"` (o `<select>` espelho que o
 * Radix põe ao lado de um Select) e o que a pessoa não vê (`hidden`, `display:none` nele ou num ancestral, `visibility:hidden` — ex.: o `<input type=file>`
 * escondido do envio de foto).
 */
const VISIVEL = ':not(:disabled):not([aria-hidden="true"]):not([tabindex="-1"])';
const CAMADAS_FOCAVEIS = [
  `input:not([type="hidden"])${VISIVEL},select${VISIVEL},textarea${VISIVEL}`,
  `button${VISIVEL}`,
  'a[href]:not([aria-hidden="true"]):not([tabindex="-1"])',
];

/** A pessoa não vê este elemento (nem ele recebe foco)? `hidden`/`display:none` valem para ele e para qualquer ancestral; `visibility` já vem herdada. */
function escondido(el: HTMLElement): boolean {
  const vista = el.ownerDocument.defaultView;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    if (n.hidden) return true;
    const cs = vista?.getComputedStyle(n);
    if (!cs) continue;
    if (cs.display === "none") return true;
    if (n === el && (cs.visibility === "hidden" || cs.visibility === "collapse")) return true;
  }
  return false;
}

/** O próprio elemento, se ele recebe foco, senão o melhor descendente (camadas acima; o alvo costuma ser o `div` que embrulha rótulo + campo). */
export function focavelDe(el: HTMLElement): HTMLElement | null {
  for (const camada of CAMADAS_FOCAVEIS) { // camada por camada: um `div[tabindex]` que embrulha o campo não ganha do `input` de dentro
    if (el.matches(camada) && !escondido(el)) return el;
    for (const c of Array.from(el.querySelectorAll<HTMLElement>(camada))) if (!escondido(c)) return c; // o 1º que a pessoa VÊ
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

/**
 * Foco no TÍTULO de uma seção (`[data-corvo-cabecalho]`, a linha do `CabecalhoSecao`). Ele carrega `tabindex="-1"`: recebe foco por programa, fica FORA da ordem do
 * Tab e não é um campo (`pathDoElemento` devolve null → a coedição não anuncia travamento de campo nenhum). `false` = não há título (ou ele não aceita foco).
 */
export function focarNoTitulo(titulo: HTMLElement | null | undefined): boolean {
  return focarSemRolar(titulo);
}

/**
 * O voo pode levar o foco? Sim se ele está no BODY/sem ninguém, na janela do corvo (o item que a pessoa acabou de clicar — a janela ainda está fechando) ou no
 * botão do corvo. Qualquer outro lugar = a pessoa já foi para outro campo durante os 2 quadros que o voo espera o DOM pintar: o foco dela não se toma.
 */
export function focoEstaLivre(doc: Document = document): boolean {
  const a = doc.activeElement;
  if (!a || a === doc.body || a === doc.documentElement) return true;
  return a.closest(`${SELETOR_JANELA_DO_CORVO},${SELETOR_BOTAO_DO_CORVO}`) !== null;
}

/** Devolve o foco ao botão do corvo (a janela fechou e o voo não levou o foco a lugar nenhum). */
export function focarBotaoDoCorvo(raiz: ParentNode = document): boolean {
  return focarSemRolar(raiz.querySelector<HTMLElement>(SELETOR_BOTAO_DO_CORVO));
}
