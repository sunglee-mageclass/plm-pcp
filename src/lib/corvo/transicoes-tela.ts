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
 * Também daqui (C10 da Task 5, achados Menor 1 e 5b da revisão da Task 4):
 *  (d) `outroItemTemAKey`: tirar UMA de duas linhas do quadro com a mesma key não apaga as listas da coluna que continua lá;
 *  (e) `resumoPodeIrPara`: o banner de conflito diz QUAIS colunas mudaram e para onde cada lado manda (em vez de "[N campos]").
 *
 * PURA (sem React/Supabase). `transicoes.ts` (a lib da Task 1) não muda; as constantes de limite vêm de lá.
 */
import { colunaManual } from "@/lib/kanban-auto";
import { alternarDestino, lerTransicoesCru, TRANSICOES_MAX, TRANSICOES_MAX_TEXTO, type Transicoes } from "./transicoes";

/** A key serve de chave ou de destino no mapa? Mesma régua do servidor (`btrim <> ''`, `length <= 80`, `<> '__proto__'`); aqui o `trim` do JS tira mais tipos de espaço (mais estrito, sem risco) e conta LETRAS (pontos de código), não unidades UTF-16. */
export function keyAceitaNoPodeIrPara(key: unknown): key is string {
  return typeof key === "string" && key.trim() !== "" && key !== "__proto__" && [...key].length <= TRANSICOES_MAX_TEXTO;
}

/** As keys do quadro que podem entrar no mapa (ordem do quadro, sem repetir). */
export function keysDoPodeIrPara(keys: readonly string[]): string[] {
  return [...new Set(keys)].filter(keyAceitaNoPodeIrPara);
}

/**
 * As caixas do "pode ir para" de uma coluna: tira a 1ª coluna do fluxo (a entrada, o piso) quando ela NÃO tem requisito próprio, porque o corvo nunca a sugere
 * (`destinosDoCorvo`: "a entrada nunca é mover à mão" — voltar ao início não é saída lateral) e uma caixa que não muda nada só confunde. A conta é a MESMA do corvo
 * (`colunaManual` sobre os requisitos do fluxo: sem requisito próprio, ou Reprovado = manual). `fluxo` = as keys do fluxo na ordem (`fluxo[0]` é a entrada);
 * `reqs` = os requisitos desse fluxo (interno: `kanban_requisitos`; comprado: `revenda_kanban_requisitos`), como estão NA TELA.
 *
 * Uma marca JÁ gravada nela (de antes desta regra) NÃO some: a caixa fica à vista, entra no contador "Pode ir para (N)" e dá para desmarcar. Tirá-la calada deixaria
 * uma marca invisível mudando a lista do corvo (uma coluna que só tem a entrada marcada não sugere nenhum destino) — por isso quem decide é a marca, não o sumiço.
 * `marcadas` = as marcadas da coluna (`marcadasDaColuna`). Não muta `opcoes`.
 */
export function opcoesDoPodeIrPara<T extends { key: string }>(
  opcoes: readonly T[],
  o: { fluxo: readonly string[]; reqs: Record<string, string[]>; marcadas: readonly string[] },
): T[] {
  const entrada = o.fluxo[0];
  if (entrada === undefined || !colunaManual(entrada, o.reqs) || o.marcadas.includes(entrada)) return [...opcoes];
  return opcoes.filter((x) => x.key !== entrada);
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

/**
 * Alguma OUTRA linha da lista (índice diferente de `indice`) resolve para a mesma `key`? É o que impede apagar o "pode ir para" de uma coluna que continua no
 * quadro: duas linhas ("Prova" e "prova") têm a MESMA key e o quadro as junta numa só. O `remove` do `SortableListCard` chama `onItemRemoved` ANTES de tirar a
 * linha, então a lista ainda traz a linha tirada — o índice dela é o que não conta.
 */
export function outroItemTemAKey<T>(itens: readonly T[], indice: number, key: string, resolver: (item: T) => string): boolean {
  return itens.some((item, i) => i !== indice && resolver(item) === key);
}

/** O nome da coluna na tela: o rótulo do quadro; a coluna que o quadro não tem mais aparece pela key, com `_` virando espaço. */
export function rotuloDaColuna(key: string, rotulos: ReadonlyMap<string, string>): string {
  return rotulos.get(key) ?? key.replace(/_/g, " ");
}

const doMapa = (mapa: Transicoes, origem: string): string[] => (Object.hasOwn(mapa, origem) ? mapa[origem] : []);
const mesmoConjunto = (a: readonly string[], b: readonly string[]) => {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
};

/**
 * As colunas (origens) cuja lista de destinos é DIFERENTE entre os dois lados de um conflito. Lê cru (`lerTransicoesCru`: valor que não é mapa = vazio). Lista
 * vazia e coluna ausente valem o mesmo; a mesma lista em outra ordem também não é diferença. Na ordem de `ordem` (o quadro); as de fora do quadro vêm depois.
 */
export function origensQueDiferem(meu: unknown, dele: unknown, ordem: readonly string[] = []): string[] {
  const a = lerTransicoesCru(meu);
  const b = lerTransicoesCru(dele);
  const todas = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((o) => !mesmoConjunto(doMapa(a, o), doMapa(b, o)));
  const posicao = (o: string) => { const i = ordem.indexOf(o); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  return todas.map((o, i) => ({ o, i })).sort((x, y) => posicao(x.o) - posicao(y.o) || x.i - y.i).map((x) => x.o);
}

const MAX_COLUNAS_NO_RESUMO = 3;
const MAX_DESTINOS_NO_RESUMO = 3;

/**
 * Resume UM lado do conflito do "pode ir para", só nas colunas que diferem dos dois lados: `Prova: Aprovado, Corte`; coluna sem destino neste lado = `Prova:
 * nenhuma`. Até 3 colunas (`; +N colunas` no resto) e até 3 destinos por coluna (` +N`). `undefined` = nenhuma coluna diferente (o banner cai no resumo
 * genérico). `lado` e `outroLado` são os valores crus dos dois lados (qualquer um pode ser `meu` ou `dele`).
 */
export function resumoPodeIrPara(
  lado: unknown,
  outroLado: unknown,
  rotulos: ReadonlyMap<string, string>,
  ordem: readonly string[] = [],
): string | undefined {
  const origens = origensQueDiferem(lado, outroLado, ordem);
  if (origens.length === 0) return undefined;
  const mapa = lerTransicoesCru(lado);
  const partes = origens.slice(0, MAX_COLUNAS_NO_RESUMO).map((o) => {
    const destinos = doMapa(mapa, o).map((d) => rotuloDaColuna(d, rotulos));
    const quais = destinos.length === 0
      ? "nenhuma"
      : destinos.slice(0, MAX_DESTINOS_NO_RESUMO).join(", ") + (destinos.length > MAX_DESTINOS_NO_RESUMO ? ` +${destinos.length - MAX_DESTINOS_NO_RESUMO}` : "");
    return `${rotuloDaColuna(o, rotulos)}: ${quais}`;
  });
  if (origens.length > MAX_COLUNAS_NO_RESUMO) partes.push(`+${origens.length - MAX_COLUNAS_NO_RESUMO} colunas`);
  return partes.join("; ");
}
