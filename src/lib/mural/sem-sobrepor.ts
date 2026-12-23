// Mural — os adesivos NUNCA se sobrepõem (Task 12R3; decisão do dono, 22/dez). Tudo PURO: sem DOM, sem React, sem Supabase. Quem desenha o quadro mede onde cada painel e faixa está (`ancora.ts`) e entrega os adesivos; aqui
// ficam as contas, todas em coordenadas do QUADRO (as do conteúdo, SEM zoom):
//  · O RETÂNGULO de um adesivo é o CHEIO, do DADO gravado (nunca a medida da tela): o canto que a âncora resolve + `largura`/`altura` guardadas. Sem tamanho guardado vale o tamanho PADRÃO FIXO (176 × 104, `tipos.ts`): a nota o desenha
//    com essa mesma medida e o texto que não couber rola; editar o texto nunca muda o retângulo. Um adesivo RECOLHIDO só para esta pessoa (Task 12R2) conta pelo tamanho cheio, porque para as outras pessoas ele está aberto: nada aqui
//    sabe o que está recolhido, de propósito.
//  · FOLGA: dois adesivos ficam a, no mínimo, `FOLGA_ADESIVOS` (8 px) um do outro; folga exata de 8 px conta como livre. O que já está GRAVADO é julgado com `FOLGA_GRAVADA_MIN` (7,5 px): o banco guarda x e y inteiros, então o arredondamento
//    pode tirar até 0,5 px da folga que a conta achou, e isso não é sobreposição (`jaSobrepoe`).
//  · MOVER e CRIAR (`acharLugarDoAdesivo`): se o canto pedido deixa o adesivo sobre outro, ele vai para o lugar livre MAIS PERTO do ponto pedido (`lugarLivreMaisPerto`), com o corpo inteiro dentro da faixa da MESMA coleção; sem lugar =
//    `null` (a tela avisa e não grava). A busca é EXATA, não em anéis: a melhor posição de um retângulo que desvia de outros encosta numa borda de vizinho (com a folga) ou fica onde o ponteiro pediu, então basta olhar essas coordenadas;
//    o resultado é o lugar livre mais perto de verdade e encosta a 8 px do vizinho, sem as sobras de uma grade de 8 px. O lugar que sai já vem em inteiros (o que o banco guarda).
//  · ESTICAR (`limitarTamanhoPelosVizinhos`): o canto de cima e à esquerda não sai do lugar; a largura e a altura pedidas são cortadas até não encostar no vizinho, e nunca abaixo do tamanho de partida (esticar não encolhe) nem por
//    causa de um vizinho que já encostava na partida. As duas regras valem JUNTAS: com o tamanho de partida, um eixo só é saída para um vizinho se o corte desse eixo não ficar abaixo da partida (senão o outro eixo é cortado), e o
//    vizinho que a nota não tocava na partida nunca é atravessado. É a ÚNICA função com este nome de assunto: `limitarTamanho` de `estica.ts` só prende nos limites de 128–480 × 96–480.
//  · O DESENHO (`posicoesDesenhadas`): o que NASCE sem gesto (um painel que cresce, uma nota presa ao painel e outra presa à faixa) também não se sobrepõe: depois de resolver a posição de todas as notas, a mais ANTIGA (`criadoEm`,
//    desempate por `id`) fica onde está e cada mais nova vai para o lugar livre mais perto, pela mesma conta; sem lugar, fica onde está. Nada é gravado: é só onde a nota é desenhada, igual para todas as pessoas. Mover e esticar partem
//    dessa posição DESENHADA, e os vizinhos também são os desenhados (`caixasDosAdesivos(…, posicoes)`).
//  · O que JÁ está sobreposto e não tem lugar (criado antes da regra, faixa cheia) fica como está: aqui um vizinho que se sobrepõe ao adesivo mesmo no tamanho mínimo não pode ser evitado esticando e não limita nada.
import { ancoraParaPonto, chaveDaAncoraDoAdesivo, lugarDoAdesivo, type LugarDoAdesivo, type Ponto, type Retangulo } from "./ancora";
import { chavePainel } from "./organizar";
import { limitarTamanho, type TamanhoAdesivo } from "./estica";
import { ADESIVO_ALTURA_MIN, ADESIVO_ALTURA_PADRAO, ADESIVO_LARGURA_MIN, ADESIVO_LARGURA_PADRAO, type FaixaMural, type MuralAdesivo } from "./tipos";

/** O espaço mínimo (px do quadro) entre dois adesivos. */
export const FOLGA_ADESIVOS = 8;
/**
 * O espaço que um adesivo JÁ GRAVADO pode ter e ainda estar livre: a folga menos o arredondamento da gravação (`useMuralAcoes` grava `x` e `y` com `Math.round`, até 0,5 px por eixo; a âncora, medida na tela, é fracionária). Quem julga o que
 * está no banco ou no desenho (esticar, desenhar) usa este; quem ACHA um lugar novo procura a folga cheia de 8 px.
 */
export const FOLGA_GRAVADA_MIN = FOLGA_ADESIVOS - 0.5;
/** Tolerância das contas de ponto flutuante (as medidas da tela são fracionárias): "encostar" na folga exata não é sobrepor. */
const EPS = 1e-6;

/** Um retângulo em coordenadas do quadro: canto de cima e à esquerda e tamanho. */
export type Caixa = { x: number; y: number; w: number; h: number };
export type Medida = { w: number; h: number };

/**
 * O tamanho cheio do adesivo, do dado gravado: as duas medidas guardadas (o servidor só aceita as duas ou nenhuma) ou o tamanho padrão fixo. É a MESMA conta da nota (`MuralAdesivoNota`): o que se vê é o que a conta usa, e o texto,
 * que rola dentro da nota, nunca entra nela.
 */
export function medidaDoAdesivo(a: Pick<MuralAdesivo, "largura" | "altura">): Medida {
  const guardado = typeof a.largura === "number" && Number.isFinite(a.largura) && typeof a.altura === "number" && Number.isFinite(a.altura);
  return guardado ? { w: a.largura as number, h: a.altura as number } : { w: ADESIVO_LARGURA_PADRAO, h: ADESIVO_ALTURA_PADRAO };
}

/** O adesivo NOVO ocupa o tamanho padrão (o que a nota nova desenha): colar já acha o lugar de verdade, sem esperar o texto. */
export const MEDIDA_ADESIVO_NOVO: Medida = { w: ADESIVO_LARGURA_PADRAO, h: ADESIVO_ALTURA_PADRAO };

/** Os dois retângulos se sobrepõem, contando a folga? Encostar na folga exata é livre. */
export function sobrepoe(a: Caixa, b: Caixa, folga: number = FOLGA_ADESIVOS): boolean {
  return a.x < b.x + b.w + folga - EPS && a.x + a.w > b.x - folga + EPS && a.y < b.y + b.h + folga - EPS && a.y + a.h > b.y - folga + EPS;
}

/** Dois adesivos JÁ GRAVADOS (ou já desenhados) se sobrepõem? Como `sobrepoe`, mas a folga que o arredondamento da gravação pode ter comido (até 0,5 px) não conta: 7,5 px de vão é livre, 7,49 não. */
export function jaSobrepoe(a: Caixa, b: Caixa): boolean {
  return sobrepoe(a, b, FOLGA_GRAVADA_MIN);
}

/** O adesivo `a` é mais antigo que `b`? Ordem total e igual em qualquer ordem de entrada: `criadoEm` (sem ele, o mais antigo), depois o texto cru do `criadoEm` (microssegundos), depois o `id`. */
export function maisAntigoPrimeiro(a: Pick<MuralAdesivo, "id" | "criadoEm">, b: Pick<MuralAdesivo, "id" | "criadoEm">): number {
  const tempo = (x: Pick<MuralAdesivo, "criadoEm">): number => { const t = x.criadoEm ? Date.parse(x.criadoEm) : Number.NaN; return Number.isFinite(t) ? t : -Infinity; };
  const ta = tempo(a), tb = tempo(b);
  if (ta !== tb) return ta < tb ? -1 : 1;
  const ca = a.criadoEm ?? "", cb = b.criadoEm ?? "";
  if (ca !== cb) return ca < cb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Os retângulos cheios dos adesivos que estão DESENHADOS no quadro agora (a âncora existe na tela), em coordenadas do quadro; `ignorarId` é o adesivo que está sendo mexido (ele não é vizinho de si mesmo).
 * `retangulos` = os painéis de subcoleção e as faixas, medidos (`medirRetangulos`). `posicoes` (Task 12R3, rodada 1) = onde cada nota é DESENHADA (`posicoesDesenhadas`): vale no lugar do canto da âncora, para os vizinhos serem os que a pessoa vê.
 */
export function caixasDosAdesivos(adesivos: readonly MuralAdesivo[], retangulos: readonly Retangulo[], ignorarId?: string | null, posicoes?: ReadonlyMap<string, Ponto>): Caixa[] {
  const saida: Caixa[] = [];
  for (const a of adesivos) {
    if (a.id === ignorarId) continue;
    const p = posicoes?.get(a.id) ?? ancoraParaPonto({ chave: chaveDaAncoraDoAdesivo(a), dx: a.x, dy: a.y }, retangulos);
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
 * O lugar livre MAIS PERTO de `alvo` (o canto de cima e à esquerda que a pessoa pediu) para um adesivo de `tamanho`. Devolve o próprio `alvo` quando ele está livre (o canto preso dentro de `limites`, a faixa da coleção; o corpo de um
 * adesivo que a pessoa pôs na borda pode passar dela, como já podia). Quando precisa PROCURAR, o corpo INTEIRO do adesivo fica dentro de `limites` (a nota nunca nasce pendurada na faixa do vizinho); `null` quando não há lugar, inclusive
 * quando a faixa é menor que o adesivo em algum eixo.
 * A conta é exata: o ótimo fica numa coordenada que o ponteiro pediu, numa borda de `limites` ou encostada (com a folga) numa borda de vizinho; testa-se cada par dessas coordenadas, do mais perto para o mais longe.
 */
export function lugarLivreMaisPerto(alvo: Ponto, tamanho: Medida, outros: readonly Caixa[], limites: Caixa, folga: number = FOLGA_ADESIVOS): Ponto | null {
  if (![alvo.x, alvo.y, tamanho.w, tamanho.h, limites.x, limites.y, limites.w, limites.h].every(Number.isFinite) || limites.w <= 0 || limites.h <= 0) return null;
  const minX = limites.x, minY = limites.y;
  const cantoMaxX = limites.x + limites.w - 1, cantoMaxY = limites.y + limites.h - 1;   // o canto PEDIDO fica dentro (meio-aberto, como `lugarDoAdesivo`)
  const maxX = limites.x + limites.w - tamanho.w, maxY = limites.y + limites.h - tamanho.h;   // o lugar ACHADO leva o corpo todo para dentro
  const dentro = (n: number, min: number, max: number) => n >= min - EPS && n <= max + EPS;
  const prender = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const livre = (x: number, y: number): boolean => {
    const eu: Caixa = { x, y, w: tamanho.w, h: tamanho.h };
    return !outros.some((o) => sobrepoe(eu, o, folga));
  };

  const pedido: Ponto = { x: prender(alvo.x, minX, cantoMaxX), y: prender(alvo.y, minY, cantoMaxY) };
  if (livre(pedido.x, pedido.y)) return alvo.x === pedido.x && alvo.y === pedido.y ? alvo : pedido;
  if (maxX < minX - EPS || maxY < minY - EPS) return null; // a faixa não comporta o adesivo inteiro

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

/** O lugar como o servidor o guarda: `x` e `y` inteiros (o `-0` do arredondamento vira 0). */
const emInteiros = (l: LugarDoAdesivo): LugarDoAdesivo => ({ ...l, x: Math.round(l.x) || 0, y: Math.round(l.y) || 0 });

/**
 * Onde o adesivo de `tamanho` fica quando a pessoa o solta (ou cola) com o canto em `ponto`: o lugar que a âncora grava (`LugarDoAdesivo`, `x` e `y` JÁ em inteiros: o que se confere é o que se grava), já deslocado para o lugar livre mais perto
 * se o pedido sobrepõe outro adesivo. `{ motivo: "fora" | "sem_cadastro" }` = o mesmo de `lugarDoAdesivo`; `{ motivo: "sem_espaco" }` = não há lugar livre na faixa da coleção. `ignorarId` = o adesivo que está sendo movido. `posicoes` =
 * onde as notas são DESENHADAS (`posicoesDesenhadas`): os vizinhos são os que a pessoa vê.
 */
export function acharLugarDoAdesivo(
  ponto: Ponto, tamanho: Medida, adesivos: readonly MuralAdesivo[], medidas: { paineis: readonly Retangulo[]; faixas: readonly Retangulo[] }, faixasDoQuadro: readonly FaixaMural[], ignorarId?: string | null,
  posicoes?: ReadonlyMap<string, Ponto>,
): { lugar: LugarDoAdesivo } | { motivo: "fora" | "sem_cadastro" | "sem_espaco" } {
  const pedido = lugarDoAdesivo(ponto, medidas.paineis, medidas.faixas, faixasDoQuadro);
  if ("motivo" in pedido) return pedido;
  const todos = [...medidas.paineis, ...medidas.faixas];
  const limites = areaDaColecao(pedido.lugar.colecaoId, faixasDoQuadro, todos);
  if (!limites) return { motivo: "sem_espaco" };
  const livre = lugarLivreMaisPerto(ponto, tamanho, caixasDosAdesivos(adesivos, todos, ignorarId, posicoes), limites);
  if (!livre) return { motivo: "sem_espaco" };
  if (livre.x === ponto.x && livre.y === ponto.y) return { lugar: emInteiros(pedido.lugar) };
  // o lugar livre pode estar em outro painel da mesma coleção (ou na faixa): a âncora é a do lugar novo
  const novo = lugarDoAdesivo(livre, medidas.paineis, medidas.faixas, faixasDoQuadro);
  if ("motivo" in novo || novo.lugar.colecaoId !== pedido.lugar.colecaoId) return { motivo: "sem_espaco" };
  return { lugar: emInteiros(novo.lugar) };
}

/**
 * ONDE cada nota é DESENHADA (id → canto no quadro). Parte do canto que a âncora resolve e, se duas notas se sobrepõem (um painel que cresceu e uma nota presa ao painel passou a bater numa presa à faixa, por exemplo: o desenho
 * mexe sem ninguém mexer no adesivo), a mais ANTIGA (`maisAntigoPrimeiro`: `criadoEm`, depois `id`) fica onde está e cada mais nova vai para o lugar livre mais perto (`lugarLivreMaisPerto`, dentro da faixa da própria coleção); sem
 * lugar, fica onde está e vira obstáculo para as mais novas. Determinístico: a mesma lista, em qualquer ordem, dá as mesmas posições, e todas as pessoas veem igual. Nada é gravado. Nota cuja âncora não está na tela não entra.
 * Quem usa a calcula em `useMemo` sobre os dados e as medidas (o zoom e o arrasto da vista não a refazem).
 */
export function posicoesDesenhadas(adesivos: readonly MuralAdesivo[], retangulos: readonly Retangulo[], faixasDoQuadro: readonly FaixaMural[]): Map<string, Ponto> {
  const saida = new Map<string, Ponto>();
  const postas: Caixa[] = [];
  for (const a of [...adesivos].sort(maisAntigoPrimeiro)) {
    const canto = ancoraParaPonto({ chave: chaveDaAncoraDoAdesivo(a), dx: a.x, dy: a.y }, retangulos);
    if (!canto) continue;
    const m = medidaDoAdesivo(a);
    let onde = canto;
    if (postas.some((o) => jaSobrepoe({ x: canto.x, y: canto.y, ...m }, o))) {
      const limites = areaDaColecao(a.colecaoId, faixasDoQuadro, retangulos);
      const livre = limites ? lugarLivreMaisPerto(canto, m, postas, limites) : null;
      if (livre) onde = livre;
    }
    saida.set(a.id, onde);
    postas.push({ x: onde.x, y: onde.y, ...m });
  }
  return saida;
}

/**
 * O tamanho que o adesivo pode ter ao ser ESTICADO sem encostar nos vizinhos (`outros`): o canto de cima e à esquerda (`canto`) fica parado, e a largura e a altura pedidas (já dentro de 128–480 × 96–480) são cortadas.
 * Cada vizinho que ainda atrapalha deixa duas saídas: parar a largura antes dele, ou parar a altura antes dele; fica a que tira MENOS do que se pediu (empate: a largura). Nunca abaixo dos mínimos: um vizinho que não dá para
 * evitar nem no tamanho mínimo (já sobreposto, ou perto demais) não limita. Devolve inteiros (o servidor só aceita inteiros).
 * `inicial` = o tamanho com que o gesto COMEÇOU. Duas regras valem juntas:
 *  · o vizinho que já encostava nele (dado antigo, sobreposto; `jaSobrepoe`) não limita, e esticar nunca encolhe a nota por causa de um vizinho: o corte de um eixo nunca fica abaixo do MENOR entre o pedido e a partida;
 *  · o vizinho que a nota NÃO encostava na partida nunca é atravessado: um eixo cujo corte ficaria abaixo da partida simplesmente não é saída para ele (corta-se o outro eixo, que sempre existe: a partida estava livre do vizinho
 *    por pelo menos um eixo). O vão gravado de 7,5 a 8 px (`FOLGA_GRAVADA_MIN`, o arredondamento do banco) conta como livre, então o eixo em que a partida estava a 7,5–8 px do vizinho pode parar EXATAMENTE na partida.
 * Sem `inicial` valem só as regras de cima.
 */
export function limitarTamanhoPelosVizinhos(canto: Ponto, pedido: TamanhoAdesivo, outros: readonly Caixa[], folga: number = FOLGA_ADESIVOS, inicial?: TamanhoAdesivo): TamanhoAdesivo {
  let largura = pedido.largura, altura = pedido.altura;
  const partida: Caixa | null = inicial ? { x: canto.x, y: canto.y, w: inicial.largura, h: inicial.altura } : null;
  // o menor tamanho a que um vizinho pode levar cada eixo: o mínimo da tela e, com partida, nunca menos que o menor entre o pedido e a partida (esticar não encolhe)
  const pisoL = Math.max(ADESIVO_LARGURA_MIN, inicial ? Math.min(pedido.largura, inicial.largura) : 0);
  const pisoA = Math.max(ADESIVO_ALTURA_MIN, inicial ? Math.min(pedido.altura, inicial.altura) : 0);
  const folgaGravada = Math.min(folga, FOLGA_GRAVADA_MIN);
  // O corte de UM eixo: `distancia` = de onde o adesivo começa até onde o vizinho começa nesse eixo. Devolve o maior tamanho que deixa o adesivo todo antes do vizinho (com a folga), ou `null` se esse tamanho fica abaixo
  // de `piso` (não é saída). Com partida, o vão gravado (7,5 px) também vale, para o eixo em que a partida estava a 7,5–8 px do vizinho parar na partida em vez de encolher.
  const cortar = (distancia: number, piso: number): number | null => {
    const cheio = Math.floor(distancia - folga + EPS);
    if (cheio >= piso) return cheio;
    const gravado = partida ? Math.floor(distancia - folgaGravada + EPS) : -Infinity;
    return gravado >= piso ? gravado : null;
  };
  for (const o of outros) {
    if (partida && jaSobrepoe(partida, o)) continue; // já encostava na partida: a pessoa está aumentando, não criando a sobreposição
    if (!sobrepoe({ x: canto.x, y: canto.y, w: largura, h: altura }, o, folga)) continue;
    const cortL = cortar(o.x - canto.x, pisoL); // a largura que deixa o adesivo todo à esquerda do vizinho
    const cortA = cortar(o.y - canto.y, pisoA); // a altura que o deixa todo acima dele
    if (cortL === null && cortA === null) continue; // não dá para evitar este vizinho (nem no mínimo, nem sem encolher abaixo da partida): fica como está
    const tiraL = cortL === null ? Infinity : largura - cortL, tiraA = cortA === null ? Infinity : altura - cortA;
    if (tiraL <= tiraA) largura = Math.min(largura, cortL as number); else altura = Math.min(altura, cortA as number);
  }
  return limitarTamanho({ largura, altura });
}
