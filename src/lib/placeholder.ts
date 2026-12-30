// Cor única do placeholder (frente "placeholders claros", 29/dez). O token `--placeholder` mora em `styles.css` (claro e escuro); os 4 componentes de `ui/`
// (input, textarea, command, select) e a regra `::placeholder` dos campos nativos já o usam. Esta constante é para o que NÃO é um campo de verdade:
// o texto de um botão de escolha (Popover + Button, "— escolha —", "Selecione categorias…") e o <select> nativo, enquanto estão SEM valor escolhido.
// Nunca digite `text-placeholder italic` solto, e nunca aplique a classe quando há valor escolhido (valor escolhido tem a cor do texto comum).
export const CLASSE_PLACEHOLDER = "text-placeholder italic";

// <select> nativo vazio: as <option> da lista aberta herdam a cor e o itálico do <select>; isto devolve o texto normal a elas.
export const CLASSE_OPCOES_NORMAIS = "[&>option]:text-foreground [&>option]:not-italic";
