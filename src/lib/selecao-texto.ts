// Seleção de texto em cartões clicáveis ("Copiar nome/REF com o mouse").
//
// Um cartão que abre/recolhe no clique (cabeçalho do Plan. Tecido, Produto Acabado/Importado e a lista do Planejamento) engole
// a seleção de texto de três formas: (1) o texto dentro de um <button> não é selecionável no navegador; (2) soltar o mouse
// depois de arrastar-selecionar dispara `click` no ancestral — o cartão abriria/recolheria e a seleção seria perdida; e (3) o
// DUPLO clique que seleciona uma palavra dispara o `click` do 1º clique ANTES de a seleção existir — o cartão alternaria uma vez.
// A correção é `div role="button"` + este conjunto de guardas: o clique simples é ATRASADO (~220 ms) e cancelado por 2º clique,
// `dblclick` ou texto selecionado; o teclado (Enter/Espaço) faz o papel do <button> nativo, sem atraso.

/** Atraso do clique simples: dá tempo de um 2º clique (duplo clique para selecionar uma palavra) chegar e cancelar. */
export const ATRASO_CLIQUE_MS = 220;

/** Há texto selecionado na página? (`window.getSelection()` vazio/ausente = não.) */
export function temTextoSelecionado(): boolean {
  return typeof window !== "undefined" && !!window.getSelection()?.toString();
}

/** O mínimo que o handler lê do evento de clique — serve ao `MouseEvent` do DOM e ao `React.MouseEvent`. */
export type CliqueEvento = { currentTarget?: EventTarget | null; detail?: number };

// Cancelador do clique agendado, por ELEMENTO (`currentTarget`): o cartão re-renderiza (e o handler é recriado) entre os 2 cliques
// de um duplo clique, então o estado não pode morar no closure do handler.
const agendados = new WeakMap<object, () => void>();

/**
 * Handler de clique de um cartão que abre/recolhe. Regras:
 *  - clique SIMPLES: agenda o `handler` para daqui a `ATRASO_CLIQUE_MS` (o toggle não é imediato);
 *  - 2º clique (`event.detail >= 2`, i.e. duplo/triplo clique) OU `dblclick` antes de disparar: cancela o agendado — o duplo clique
 *    (o gesto de selecionar uma palavra para copiar) nunca abre/recolhe o cartão, nem uma vez;
 *  - texto selecionado no clique (soltar o mouse depois de arrastar-selecionar) ou na hora de disparar: não alterna;
 *  - o `handler` é chamado SEM argumentos (o evento do React é descartado).
 * Limite: um duplo clique mais lento que o atraso (2º clique depois de ~220 ms) deixa o 1º já ter alternado.
 */
export function onClickSemSelecao(handler: () => void): (e?: CliqueEvento) => void {
  const semElemento = {}; // chave de reserva (chamada sem evento): vale por handler criado
  return (e) => {
    const alvo = e?.currentTarget ?? null;
    const chave: object = alvo ?? semElemento;
    agendados.get(chave)?.(); // qualquer clique novo cancela o agendado do mesmo elemento…
    if ((e?.detail ?? 1) >= 2) return; // …e o 2º clique de um duplo clique não agenda nada
    if (temTextoSelecionado()) return; // soltar o mouse depois de arrastar-selecionar
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelar = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      agendados.delete(chave);
      alvo?.removeEventListener("dblclick", cancelar);
    };
    timer = setTimeout(() => {
      cancelar();
      if (temTextoSelecionado()) return; // a palavra foi selecionada nesse meio-tempo
      handler();
    }, ATRASO_CLIQUE_MS);
    agendados.set(chave, cancelar);
    alvo?.addEventListener("dblclick", cancelar, { once: true });
  };
}

/** O mínimo que o handler lê do evento — serve ao `KeyboardEvent` do DOM e ao `React.KeyboardEvent`. */
export type TeclaEvento = {
  key: string;
  preventDefault(): void;
  target?: EventTarget | null;
  currentTarget?: EventTarget | null;
};

/**
 * Teclado de um `div role="button"`: Enter e Espaço chamam o handler IMEDIATAMENTE (sem o atraso do clique) com `preventDefault`
 * (para o Espaço não rolar a página). Só vale quando a tecla vem do PRÓPRIO elemento (`target === currentTarget`): Enter/Espaço
 * num controle filho (menu "Mais ações", miniatura que amplia…) segue com o controle, sem alternar o cartão por baixo.
 */
export function onKeyToggle(handler: () => void): (e: TeclaEvento) => void {
  return (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target != null && e.currentTarget != null && e.target !== e.currentTarget) return;
    e.preventDefault();
    handler();
  };
}
