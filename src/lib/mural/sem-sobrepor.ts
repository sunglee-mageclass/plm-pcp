// Mural — os adesivos NUNCA se sobrepõem (Task 12R3; decisão do dono, 22/dez). Tudo PURO: sem DOM, sem React, sem Supabase. Quem desenha o quadro mede onde cada painel e faixa está (`ancora.ts`) e entrega os adesivos; aqui
// ficam as contas, todas em coordenadas do QUADRO (as do conteúdo, SEM zoom):
//  · O RETÂNGULO de um adesivo é o CHEIO, do DADO gravado (nunca a medida da tela): o canto que a âncora resolve + `largura`/`altura` guardadas. Sem tamanho guardado vale a largura padrão (176) e uma altura ESTIMADA PELO TEXTO
//    (a nota sem altura tem a altura do conteúdo, e o conteúdo é o texto: `alturaDoAdesivo`). Um adesivo RECOLHIDO só para esta pessoa (Task 12R2) conta pelo tamanho cheio, porque para as outras pessoas ele está aberto: nada aqui
//    sabe o que está recolhido, de propósito.
//  · FOLGA: dois adesivos ficam a, no mínimo, `FOLGA_ADESIVOS` (8 px) um do outro; folga exata de 8 px conta como livre.
//  · MOVER e CRIAR (`acharLugarDoAdesivo`): se o canto pedido deixa o adesivo sobre outro, ele vai para o lugar livre MAIS PERTO do ponto pedido (`lugarLivreMaisPerto`), dentro da faixa da MESMA coleção; sem lugar = `null` (a tela avisa
//    e não grava). A busca é EXATA, não em anéis: a melhor posição de um retângulo que desvia de outros encosta numa borda de vizinho (com a folga) ou fica onde o ponteiro pediu, então basta olhar essas coordenadas; o resultado é o
//    lugar livre mais perto de verdade e encosta a 8 px do vizinho, sem as sobras de uma grade de 8 px.
//  · ESTICAR (`limitarTamanhoPelosVizinhos`): o canto de cima e à esquerda não sai do lugar; a largura e a altura pedidas são cortadas até não encostar no vizinho. É a ÚNICA função com este nome de assunto: `limitarTamanho` de
//    `estica.ts` só prende nos limites de 128–480 × 96–480.
//  · O que JÁ está sobreposto (criado antes da regra) fica como está até alguém mover: aqui um vizinho que se sobrepõe ao adesivo mesmo no tamanho mínimo não pode ser evitado esticando e não limita nada.
import { ancoraParaPonto, chaveDaAncoraDoAdesivo, lugarDoAdesivo, type LugarDoAdesivo, type Ponto, type Retangulo } from "./ancora";
import { chavePainel } from "./organizar";
import { limitarTamanho, type TamanhoAdesivo } from "./estica";
import { ADESIVO_ALTURA_MIN, ADESIVO_LARGURA_MIN, ADESIVO_LARGURA_PADRAO, type FaixaMural, type MuralAdesivo } from "./tipos";

/** O espaço mínimo (px do quadro) entre dois adesivos. */
export const FOLGA_ADESIVOS = 8;
/** Tolerância das contas de ponto flutuante (as medidas da tela são fracionárias): "encostar" na folga exata não é sobrepor. */
const EPS = 1e-6;

/** Um retângulo em coordenadas do quadro: canto de cima e à esquerda e tamanho. */
export type Caixa = { x: number; y: number; w: number; h: number };
export type Medida = { w: number; h: number };

/**
 * O que a nota ocupa na altura quando NÃO tem altura guardada: o cabeçalho (o respiro do papel, o nome de quem criou e a margem do texto) mais as linhas do texto. É uma ESTIMATIVA do dado (nunca a medida da tela) e
 * AINDA NÃO FOI CALIBRADA contra uma nota desenhada: o papel tem 156 px de texto a 14 px de letra (uns 22 letras por linha; contamos 20 por causa da quebra de palavras) e 20 px por linha. Errar para menos deixa a nota passar
 * por cima do vizinho; errar para mais deixa um vão. Se a medida real for outra, é aqui (as 3 constantes) que se ajusta.
 */
const ALTURA_CABECALHO = 40;
const ALTURA_LINHA = 20;
const LETRAS_POR_LINHA = 20;

/** A altura (px do quadro) que o adesivo ocupa: a guardada; sem ela, a estimada pelo texto (cada linha do texto, quebrada a cada ~20 letras). */
export function alturaDoAdesivo(a: Pick<MuralAdesivo, "altura" | "texto">): number {
  if (a.altura !== null && Number.isFinite(a.altura)) return a.altura;
  const linhas = a.texto.split("\n").reduce((soma, linha) => soma + Math.max(1, Math.ceil(linha.length / LETRAS_POR_LINHA)), 0);
  return ALTURA_CABECALHO + linhas * ALTURA_LINHA;
}

/** A largura (px do quadro) que o adesivo ocupa: a guardada ou a padrão (sem tamanho guardado). */
export function larguraDoAdesivo(a: Pick<MuralAdesivo, "largura">): number {
  return a.largura !== null && Number.isFinite(a.largura) ? a.largura : ADESIVO_LARGURA_PADRAO;
}

/** O tamanho cheio do adesivo, do dado gravado. */
export function medidaDoAdesivo(a: Pick<MuralAdesivo, "largura" | "altura" | "texto">): Medida {
  return { w: larguraDoAdesivo(a), h: alturaDoAdesivo(a) };
}

/**
 * O adesivo NOVO (ainda sem texto): a largura padrão e a altura mínima, que cabe o nome e umas 3 linhas. O texto só chega depois, no diálogo; uma nota que cresça além disso pode passar da folga (a regra é na tela, e a
 * posição de um adesivo existente só muda quando alguém o mexe).
 */
export const MEDIDA_ADESIVO_NOVO: Medida = { w: ADESIVO_LARGURA_PADRAO, h: ADESIVO_ALTURA_MIN };

/** Os dois retângulos se sobrepõem, contando a folga? Encostar na folga exata é livre. */
export function sobrepoe(a: Caixa, b: Caixa, folga: number = FOLGA_ADESIVOS): boolean {
  return a.x < b.x + b.w + folga - EPS && a.x + a.w > b.x - folga + EPS && a.y < b.y + b.h + folga - EPS && a.y + a.h > b.y - folga + EPS;
}

/**
 * Os retângulos cheios dos adesivos que estão DESENHADOS no quadro agora (a âncora existe na tela), em coordenadas do quadro; `ignorarId` é o adesivo que está sendo mexido (ele não é vizinho de si mesmo).
 * `retangulos` = os painéis de subcoleção e as faixas, medidos (`medirRetangulos`).
 */
export function caixasDosAdesivos(adesivos: readonly MuralAdesivo[], retangulos: readonly Retangulo[], ignorarId?: string | null): Caixa[] {
  const saida: Caixa[] = [];
  for (const a of adesivos) {
    if (a.id === ignorarId) continue;
    const p = ancoraParaPonto({ chave: chaveDaAncoraDoAdesivo(a), dx: a.x, dy: a.y }, retangulos);
    if (!p) continue; // a âncora não está na tela: o adesivo não é desenhado, não atrapalha
    const m = medidaDoAdesivo(a);
    saida.push({ x: p.x, y: p.y, w: m.w, h: m.h });
  }
  return saida;
}

/** A área da coleção no quadro: o retângulo da FAIXA dela. `null` = a coleção não está na tela (ou é só texto, sem id). */
export function areaDaColecao(colecaoId: string, faixasDoQuadro: readonly FaixaMural[], retangulos: readonly Retangulo[]): Caixa | null {
  const faixa = faixasDoQuadro.find((f) => f.colecaoId === colecaoId);
  if (!faixa) return null;
  const chave = chavePainel(faixa.chave, null);
  const r = retangulos.find((x) => x.chave === chave);
  return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null;
}

/**
 * O lugar livre MAIS PERTO de `alvo` (o canto de cima e à esquerda que a pessoa pediu) para um adesivo de `tamanho`. O canto tem de ficar dentro de `limites` (a faixa da coleção; o corpo do adesivo pode passar da borda
 * de baixo e da direita, como já podia). Devolve o próprio `alvo` quando ele está livre; `null` quando não há lugar.
 * A conta é exata: o ótimo fica numa coordenada que o ponteiro pediu, numa borda de `limites` ou encostada (com a folga) numa borda de vizinho; testa-se cada par dessas coordenadas, do mais perto para o mais longe.
 */
export function lugarLivreMaisPerto(alvo: Ponto, tamanho: Medida, outros: readonly Caixa[], limites: Caixa, folga: number = FOLGA_ADESIVOS): Ponto | null {
  if (![alvo.x, alvo.y, tamanho.w, tamanho.h, limites.x, limites.y, limites.w, limites.h].every(Number.isFinite) || limites.w <= 0 || limites.h <= 0) return null;
  const minX = limites.x, maxX = limites.x + limites.w - 1, minY = limites.y, maxY = limites.y + limites.h - 1; // o canto fica DENTRO (meio-aberto, como `lugarDoAdesivo`)
  const dentro = (n: number, min: number, max: number) => n >= min - EPS && n <= max + EPS;
  const prender = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const livre = (x: number, y: number): boolean => {
    const eu: Caixa = { x, y, w: tamanho.w, h: tamanho.h };
    return !outros.some((o) => sobrepoe(eu, o, folga));
  };

  const pedido: Ponto = { x: prender(alvo.x, minX, maxX), y: prender(alvo.y, minY, maxY) };
  if (livre(pedido.x, pedido.y)) return alvo.x === pedido.x && alvo.y === pedido.y ? alvo : pedido;

  // só os vizinhos que podem estar no caminho (dentro da área onde o canto pode ficar, com o tamanho do adesivo e a folga)
  const perto = outros.filter((o) => o.x < maxX + tamanho.w + folga && o.x + o.w > minX - folga && o.y < maxY + tamanho.h + folga && o.y + o.h > minY - folga);
  const xs = new Set<number>([pedido.x, minX, maxX]);
  const ys = new Set<number>([pedido.y, minY, maxY]);
  for (const o of perto) {
    xs.add(o.x + o.w + folga); xs.add(o.x - folga - tamanho.w);
    ys.add(o.y + o.h + folga); ys.add(o.y - folga - tamanho.h);
  }
  const candidatos: { x: number; y: number; d: number }[] = [];
  for (const x of xs) {
    if (!dentro(x, minX, maxX)) continue;
    for (const y of ys) {
      if (!dentro(y, minY, maxY)) continue;
      candidatos.push({ x: prender(x, minX, maxX), y: prender(y, minY, maxY), d: (x - pedido.x) ** 2 + (y - pedido.y) ** 2 });
    }
  }
  // o mais perto primeiro; empate = o de cima e, depois, o da esquerda (a escolha não depende da ordem dos adesivos)
  candidatos.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  const achado = candidatos.find((c) => livre(c.x, c.y));
  return achado ? { x: achado.x, y: achado.y } : null;
}

/**
 * Onde o adesivo de `tamanho` fica quando a pessoa o solta (ou cola) com o canto em `ponto`: o lugar que a âncora grava (`LugarDoAdesivo`), já deslocado para o lugar livre mais perto se o pedido sobrepõe outro adesivo.
 * `{ motivo: "fora" | "sem_cadastro" }` = o mesmo de `lugarDoAdesivo`; `{ motivo: "sem_espaco" }` = não há lugar livre na faixa da coleção. `ignorarId` = o adesivo que está sendo movido.
 */
export function acharLugarDoAdesivo(
  ponto: Ponto, tamanho: Medida, adesivos: readonly MuralAdesivo[], medidas: { paineis: readonly Retangulo[]; faixas: readonly Retangulo[] }, faixasDoQuadro: readonly FaixaMural[], ignorarId?: string | null,
): { lugar: LugarDoAdesivo } | { motivo: "fora" | "sem_cadastro" | "sem_espaco" } {
  const pedido = lugarDoAdesivo(ponto, medidas.paineis, medidas.faixas, faixasDoQuadro);
  if ("motivo" in pedido) return pedido;
  const todos = [...medidas.paineis, ...medidas.faixas];
  const limites = areaDaColecao(pedido.lugar.colecaoId, faixasDoQuadro, todos);
  if (!limites) return { motivo: "sem_espaco" };
  const livre = lugarLivreMaisPerto(ponto, tamanho, caixasDosAdesivos(adesivos, todos, ignorarId), limites);
  if (!livre) return { motivo: "sem_espaco" };
  if (livre.x === ponto.x && livre.y === ponto.y) return pedido;
  // o lugar livre pode estar em outro painel da mesma coleção (ou na faixa): a âncora é a do lugar novo
  const novo = lugarDoAdesivo(livre, medidas.paineis, medidas.faixas, faixasDoQuadro);
  if ("motivo" in novo || novo.lugar.colecaoId !== pedido.lugar.colecaoId) return { motivo: "sem_espaco" };
  return novo;
}

/**
 * O tamanho que o adesivo pode ter ao ser ESTICADO sem encostar nos vizinhos (`outros`): o canto de cima e à esquerda (`canto`) fica parado, e a largura e a altura pedidas (já dentro de 128–480 × 96–480) são cortadas.
 * Cada vizinho que ainda atrapalha deixa duas saídas: parar a largura antes dele, ou parar a altura antes dele; fica a que tira MENOS do que se pediu (empate: a largura). Nunca abaixo dos mínimos: um vizinho que não dá para
 * evitar nem no tamanho mínimo (já sobreposto, ou perto demais) não limita. Devolve inteiros (o servidor só aceita inteiros).
 */
export function limitarTamanhoPelosVizinhos(canto: Ponto, pedido: TamanhoAdesivo, outros: readonly Caixa[], folga: number = FOLGA_ADESIVOS): TamanhoAdesivo {
  let largura = pedido.largura, altura = pedido.altura;
  for (const o of outros) {
    if (!sobrepoe({ x: canto.x, y: canto.y, w: largura, h: altura }, o, folga)) continue;
    const maxL = Math.floor(o.x - folga - canto.x + EPS); // a largura que deixa o adesivo todo à esquerda do vizinho
    const maxA = Math.floor(o.y - folga - canto.y + EPS); // a altura que o deixa todo acima dele
    const podeL = maxL >= ADESIVO_LARGURA_MIN, podeA = maxA >= ADESIVO_ALTURA_MIN;
    if (!podeL && !podeA) continue; // não dá para evitar este vizinho nem no mínimo: fica como está
    const tiraL = podeL ? largura - maxL : Infinity, tiraA = podeA ? altura - maxA : Infinity;
    if (tiraL <= tiraA) largura = maxL; else altura = maxA;
  }
  return limitarTamanho({ largura, altura });
}
