/**
 * CORVO (Fase 2) — o que a TELA da Configuração da Loja faz por cima de `transicoes.ts` para nunca montar um mapa "pode ir para" que o servidor RECUSARIA
 * (achado M3 da revisão do banco; o `salvar_config_loja` recusa o Salvar da página INTEIRA, não só desta coluna).
 *
 * O servidor aceita: objeto com até 60 origens; cada origem com chave não vazia (sem só-espaços), de até 80 letras e diferente de `__proto__`; cada valor uma
 * lista de até 60 destinos, cada um texto não vazio, de até 80 letras e diferente de `__proto__`. Daqui saem 3 regras:
 *  (a) coluna cuja key sai vazia (rótulo só com símbolos) ou com mais de 80 letras NÃO recebe o bloco nem aparece como destino (`keyAceitaNoPodeIrPara`);
 *  (b) marcar/desmarcar nunca devolve mapa que o servidor recusaria (`alternarDestinoSeguro`): no uso NORMAL é só `alternarDestino` (as origens órfãs ficam — limpar
 *      sujaria a página sem ninguém ter pedido); SÓ quando o mapa passaria de 60 origens (ou uma lista de 60 destinos) saem primeiro as que já não existem no quadro;
 *  (c) o que o servidor nunca aceitaria (chave/destino vazio, longo ou `__proto__`, origem cujo valor não é lista — só entra por UPDATE cru) sai no 1º clique.
 * Se nem assim couber (60+ colunas de verdade), o clique é RECUSADO: o mapa volta como estava (mesmo objeto) — a página nunca fica com um Salvar que o servidor vai recusar.
 *
 * PURA (sem React/Supabase). `transicoes.ts` (a lib da Task 1) não muda; as constantes de limite vêm de lá.
 */
import { alternarDestino, TRANSICOES_MAX, TRANSICOES_MAX_TEXTO, type Transicoes } from "./transicoes";

/** A key serve de chave ou de destino no mapa? Mesma régua do servidor (`btrim <> ''`, `length <= 80`, `<> '__proto__'`); aqui o `trim` do JS tira mais tipos de espaço (mais estrito, sem risco) e conta LETRAS (pontos de código), não unidades UTF-16. */
export function keyAceitaNoPodeIrPara(key: unknown): key is string {
  return typeof key === "string" && key.trim() !== "" && key !== "__proto__" && [...key].length <= TRANSICOES_MAX_TEXTO;
}

/** As keys do quadro que podem entrar no mapa (ordem do quadro, sem repetir). */
export function keysDoPodeIrPara(keys: readonly string[]): string[] {
  return [...new Set(keys)].filter(keyAceitaNoPodeIrPara);
}

/** Grava `chave` como propriedade COMUM (`mapa["__proto__"] = x` trocaria o protótipo do mapa). */
function gravar(mapa: Transicoes, chave: string, lista: string[]): void {
  Object.defineProperty(mapa, chave, { value: lista, enumerable: true, writable: true, configurable: true });
}

const listaAceita = (l: unknown): l is string[] => Array.isArray(l) && l.length <= TRANSICOES_MAX && l.every(keyAceitaNoPodeIrPara);

/** O servidor recusaria este mapa? */
function recusavel(mapa: Transicoes): boolean {
  const origens = Object.keys(mapa);
  return origens.length > TRANSICOES_MAX || origens.some((o) => !keyAceitaNoPodeIrPara(o) || !listaAceita(mapa[o]));
}

/**
 * O mapa pronto para o servidor: se ele já o aceitaria, volta o MESMO objeto (nada mexe, órfãs incluídas). Senão, nesta ordem e só no que for preciso:
 * tira o que o servidor nunca aceita; passou de 60 origens → tira as que não estão em `keys`; lista com mais de 60 destinos → tira os destinos que não estão
 * em `keys`. `null` = nem assim cabe (o chamador mantém o mapa de antes).
 */
export function prepararTransicoesParaGravar(mapa: Transicoes, keys: readonly string[]): Transicoes | null {
  if (!recusavel(mapa)) return mapa;
  const doQuadro = new Set(keysDoPodeIrPara(keys));
  let out: Transicoes = {};
  for (const [origem, lista] of Object.entries(mapa)) {
    if (!keyAceitaNoPodeIrPara(origem) || !Array.isArray(lista)) continue;
    const destinos = lista.filter(keyAceitaNoPodeIrPara);
    if (destinos.length > 0) gravar(out, origem, destinos);
  }
  if (Object.keys(out).length > TRANSICOES_MAX) {
    const vivas: Transicoes = {};
    for (const [origem, lista] of Object.entries(out)) if (doQuadro.has(origem)) gravar(vivas, origem, lista);
    out = vivas;
  }
  const enxuto: Transicoes = {};
  for (const [origem, lista] of Object.entries(out)) {
    const destinos = lista.length > TRANSICOES_MAX ? lista.filter((d) => doQuadro.has(d)) : lista;
    if (destinos.length > 0) gravar(enxuto, origem, destinos);
  }
  return recusavel(enxuto) ? null : enxuto;
}

/**
 * Marca/desmarca `destino` em `origem` (`alternarDestino` da Task 1, com `original` = o mapa salvo) sem nunca devolver um mapa que o servidor recusaria.
 * Origem ou destino que não pode entrar (`keyAceitaNoPodeIrPara`) não marca nada. Já no estado pedido, ou sem como caber: devolve o MESMO objeto.
 */
export function alternarDestinoSeguro(
  mapa: Transicoes,
  origem: string,
  destino: string,
  ligado: boolean,
  keys: readonly string[],
  original?: Transicoes,
): Transicoes {
  const aceitas = keysDoPodeIrPara(keys);
  const proximo = alternarDestino(mapa, origem, destino, ligado, aceitas, original);
  if (proximo === mapa) return mapa;
  return prepararTransicoesParaGravar(proximo, aceitas) ?? mapa;
}
