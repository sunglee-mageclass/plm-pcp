// Seleção de texto em cartões clicáveis ("Copiar nome/REF com o mouse").
//
// Um cartão que abre/recolhe no clique (cabeçalho do Plan. Tecido, Produto Acabado/Importado e a lista do Planejamento) engole
// a seleção de texto de duas formas: (1) o texto dentro de um <button> não é selecionável no navegador e (2) soltar o mouse
// depois de arrastar-selecionar dispara `click` no ancestral — o cartão abriria/recolheria e a seleção seria perdida.
// A correção é `div role="button"` + este par de guardas: o clique é ignorado quando há texto selecionado, e o teclado
// (Enter/Espaço) faz o papel do <button> nativo.

/** Há texto selecionado na página? (`window.getSelection()` vazio/ausente = não.) */
export function temTextoSelecionado(): boolean {
  return typeof window !== "undefined" && !!window.getSelection()?.toString();
}

/**
 * Handler de clique que ignora o clique quando há texto selecionado. A guarda é avaliada NO clique (não ao montar o handler) e o
 * handler é chamado SEM argumentos (o evento do React é descartado).
 * Observação: num duplo clique para selecionar uma palavra, o 1º clique (ainda sem seleção) é tratado normalmente e só o 2º,
 * com a palavra já selecionada, é ignorado.
 */
export function onClickSemSelecao(handler: () => void): () => void {
  return () => {
    if (temTextoSelecionado()) return;
    handler();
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
 * Teclado de um `div role="button"`: Enter e Espaço chamam o handler (com `preventDefault`, para o Espaço não rolar a página).
 * Só vale quando a tecla vem do PRÓPRIO elemento (`target === currentTarget`): Enter/Espaço num controle filho (menu "Mais ações",
 * miniatura que amplia…) segue com o controle, sem alternar o cartão por baixo.
 */
export function onKeyToggle(handler: () => void): (e: TeclaEvento) => void {
  return (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target != null && e.currentTarget != null && e.target !== e.currentTarget) return;
    e.preventDefault();
    handler();
  };
}
