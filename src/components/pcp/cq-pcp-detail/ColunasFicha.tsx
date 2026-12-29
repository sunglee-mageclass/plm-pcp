// As larguras de coluna das DUAS tabelas da ficha "Medidas da Peça" (Grade Real, em `Cabecalho`, e Medidas da Peça, em `TabelaMedidas`), numa fonte só: com layout FIXO e a mesma largura na 1ª coluna
// ("Cor" / "Medida") e em cada coluna de tamanho, o "PPP" da Grade Real fica exatamente em cima do "PPP" das Medidas (pedido do dono ao conferir a prévia: "estão todas desalinhadas").
//  • a tabela NÃO é `w-full`: com `table-layout: fixed` e largura maior que a soma das colunas, o navegador reparte a sobra entre as colunas e cada tabela repartiria de um jeito (a Grade Real tem a coluna "Total" no fim, as Medidas
//    têm a de remover, e só quem edita). A largura é a SOMA das colunas e a caixa com a borda abraça a tabela (`w-fit max-w-full`); no celular, onde a soma passa da tela, a caixa rola na horizontal e a 1ª coluna das Medidas segue fixa.
//  • o que pode diferir entre as duas é só o que vem DEPOIS dos tamanhos ("Total" × remover): as colunas de tamanho começam no mesmo ponto e têm a mesma largura.
//  • as colunas de tamanho que a Grade Real e as Medidas mostram vêm da mesma base (`visiveis`, na mesma ordem); um tamanho EXTRA (peça ou medida fora da grade da loja) entra no fim de cada tabela e, se os extras de uma e da outra
//    forem diferentes, só esses do fim ficam fora do alinhamento (caso raro, aceito: a coluna nunca some da tela).
export const LARGURA_PRIMEIRA_COLUNA_REM = 11;
export const LARGURA_COLUNA_TAMANHO_REM = 5.5;
/** A coluna "Total" da Grade Real. */
export const LARGURA_COLUNA_TOTAL_REM = 5.5;
/** A coluna de remover linha das Medidas (só aparece para quem edita). */
export const LARGURA_COLUNA_REMOVER_REM = 2.5;

/** A largura da tabela em `rem`: a 1ª coluna + uma por tamanho + a coluna final (0 quando não há). */
export const larguraDaTabelaRem = (tamanhos: number, finalRem: number): number =>
  LARGURA_PRIMEIRA_COLUNA_REM + tamanhos * LARGURA_COLUNA_TAMANHO_REM + finalRem;

/** O `<colgroup>`: 1ª coluna, uma por tamanho e (se `finalRem`) a coluna do fim. Vai logo depois da abertura do `<table class="table-fixed">`. */
export function ColunasFicha({ tamanhos, finalRem }: { tamanhos: number; finalRem: number | null }) {
  return (
    <colgroup>
      <col style={{ width: `${LARGURA_PRIMEIRA_COLUNA_REM}rem` }} />
      {Array.from({ length: tamanhos }, (_, i) => <col key={i} style={{ width: `${LARGURA_COLUNA_TAMANHO_REM}rem` }} />)}
      {finalRem !== null && <col style={{ width: `${finalRem}rem` }} />}
    </colgroup>
  );
}
