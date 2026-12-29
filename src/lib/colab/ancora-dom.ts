// Setas ao vivo nas telas de trabalho conjunto (Deploy E, parte e) — a ÂNCORA DE DOM: transforma o ponteiro de quem envia em uma posição que a janela de quem recebe sabe achar, e de volta em ponto da janela.
// Não há React nem Supabase aqui: só o `scope` (o contêiner que rola da tela) e o DOM dele. A posição trafega como `Ancora` (`@/lib/mural/ancora`: `{ chave, dx, dy }`), do mesmo jeito do Mural.
//
// Dois tipos de chave:
//  · `c:<valor do data-colab-path>`: o ponteiro estava num CAMPO MARCADO. `dx` e `dy` são a FRAÇÃO (0 a 1) da caixa do campo. Quem recebe acha o campo e desenha no mesmo ponto DELE, não importa o tamanho da
//    janela nem onde o campo caiu. O campo é achado por IGUALDADE de atributo (`campoDoPath`) e tem de sobrar EXATAMENTE 1 no `scope`: o `path` NUNCA entra em seletor CSS, e não se usa o `elementoDoPath` do
//    anel de presença (os prefixos `name:`, `id:` e `lbl:` dele varrem a tela e podem apontar OUTRO campo; o `id` com `useId()` muda de uma máquina para outra).
//  · `tela:<W>:<H>`: o ponteiro estava fora de campo marcado (ou o campo marcado se repete, ou o texto é longo demais). `W = scope.clientWidth` e `H = scope.scrollHeight`, inteiros: a ASSINATURA da tela.
//    `dx` e `dy` são px dentro do conteúdo rolável (com `scrollLeft`/`scrollTop`). Só desenha quem está com a tela do MESMO tamanho (tolerância de 2 px em `W` e em `H`): seção aberta só de um lado, aviso que só
//    alguns veem, janela de outra largura ou subcoleção diferente mudam o layout, e uma fração da largura cairia em lugar errado. Tela diferente = não desenha (nunca desenha no lugar errado).
//
// REGRAS DE SEGURANÇA (a chave vem da rede: `lerAncora`, do hook, só garante texto de até 200 caracteres e números finitos; o `resolver` roda dentro do render das setas, então lançar derrubaria a tela de todo mundo):
//  1. `pontoDaAncora` NUNCA lança: tudo o que toca o DOM roda em `try/catch` e a falha vira `null`.
//  2. Chave malformada = `null`: `c:` com texto vazio, com mais de 200 caracteres ou com caractere de controle; `tela:` que não casa inteira com `^tela:(\d{1,5}):(\d{1,7})$` (o `tela` solto do formato antigo é recusado).
//  3. Número fora da faixa = `null`: campo com `dx` ou `dy` fora de 0 a 1; contêiner com `dx` fora de [0, scrollWidth] ou `dy` fora de [0, scrollHeight]. `NaN` e `Infinity` nunca passam.
//  4. Campo que quem recebe não acha (0 elementos), acha repetido (2 ou mais) ou acha fechado (caixa sem área) = `null`. Nunca cai em outro campo.
//  5. Quem ENVIA só usa `c:` se `campoDoPath(scope, path)` devolve o próprio elemento (exatamente 1) e a chave cabe em 200 caracteres; senão usa o contêiner.
//  6. O ponto tem de cair na caixa visível do `scope`; e o elemento que está POR CIMA dele (`document.elementFromPoint`) tem de ser do `scope`: modal, lista suspensa e rodapé fixo FORA do `scope` escondem a seta.
//     Na âncora de campo, esse elemento ainda tem de ser o próprio campo, algo dentro dele, ou um grupo DENTRO do `scope` que o envolva (os grupos `pointer-events-none` entregam o grupo, não o campo); uma barra fixa
//     do `scope` que NÃO envolve o campo esconde a seta. `elementFromPoint` ausente ou devolvendo `null` = não dá para saber = desenha.
//  7. Âncora de CONTÊINER só vale onde o ponto em px dentro do `scope` é o MESMO nos dois lados: só a rolagem do `scope` entra na conta, então barra `sticky`/`fixed` filha do `scope` e área com rolagem interna (fileira
//     `overflow-x-auto`) fariam a seta cair noutro lugar. ENVIO: se algum ancestral do alvo, do alvo até o `scope` (exclusive), está rolado (`scrollLeft`/`scrollTop` ≠ 0) ou é `sticky`/`fixed`, não envia (`null`).
//     RECEBIMENTO: o mesmo, a partir do elemento que está por cima do ponto, e também `null` se algum desses ancestrais tem rolagem própria (`overflow` auto/scroll com conteúdo maior que a caixa).
//  8. Âncora de CAMPO dentro de área que recorta: o campo pode estar cortado pela área. O ponto tem de cair na caixa de cada ancestral que RECORTA (`overflow-x`/`overflow-y` diferente de `visible`, com ou sem rolagem agora) entre o campo e o `scope`; fora de alguma = `null`.
//  9. Quem ENVIA: fração fora de 0 a 1 (filho que vaza da caixa do campo), `path` com caractere de controle e `path` de `PREFIXOS_PATH_SEM_ANCORA` caem no contêiner (com as regras do item 7).
// 10. ÍNDICE de quem ENVIA (opcional, 5º argumento de `ancoraDoPonteiro`): só a conferência de campo ÚNICO é guardada. UMA varredura do `scope` (`querySelectorAll` de todos os `[data-colab-path]`, seletor fixo; o `path` nunca entra nele)
//     monta um `Map` path → elemento (o 1º) ou AMBIGUO (o path aparece 2 ou mais vezes), válido por `RECHECA_UNICO_MS` e para QUALQUER campo do mesmo `scope`. O candidato só vale se o índice diz que o ÚNICO elemento daquele path é ELE
//     (outro elemento, ou um path que o índice não conhece = remonta na hora, uma vez, e consulta de novo; AMBIGUO = contêiner, sem remontar). Todo o resto do cálculo (fração, recorte, faixas, contêiner, `PREFIXOS_PATH_SEM_ANCORA`, regra 7)
//     roda a CADA chamada. O cache é um objeto de QUEM CHAMA (nunca estado de módulo). Garantia REAL: quem ENVIA só ancora em elemento ÚNICO no índice, e essa unicidade tem no máximo 250 ms de idade (um duplicado que
//     chega dentro da janela ainda não entrou no índice). Quem RECEBE confere a unicidade sozinho a cada seta que CALCULA (regras 4, 11 e 12) e barra o duplicado que ELE vê (2 elementos = `null`, a seta some). Se cada lado mostra seções
//     diferentes com o mesmo path, a seta cai no elemento de mesmo path que quem recebe tem: mesmo `data-colab-path` = mesmo campo de dado (a mesma regra do anel de presença), então ela aponta o mesmo dado, e isso é aceito.
// 11. ÍNDICE de quem RECEBE (opcional, 3º argumento de `pontoDaAncora`; `indiceDosCampos(scope)` o monta com a MESMA varredura do envio, ou `null` se o DOM falha). Quem chama (o `resolver` de `CursoresDoRegistro`) o monta UMA vez por render e o divide por todas
//     as setas do mesmo render; ele NUNCA é guardado entre renders (cada render que calcula alguma seta monta outro), então a unicidade é conferida de novo a cada cálculo. Sem o argumento (ou `null`) nada muda: `campoDoPath` varre o `scope` a cada seta.
//     Com ele, a busca do campo é uma consulta ao `Map`: ausente ou AMBIGUO = `null` (o mesmo que "0 ou 2+ elementos"), e o elemento achado ainda tem de estar DENTRO do `scope` (`scope.contains`) e ter ainda o mesmo valor de `data-colab-path`;
//     senão `null`. Todo o resto (faixas, caixa, recorte, `elementFromPoint`, contêiner, `RE_TELA`) roda como sem índice, e `pontoDaAncora` continua NUNCA lançando (índice hostil = `null`).
// 12. PONTO por âncora dentro de UM tique (quem RECEBE; o código fica no `resolver` de `CursoresDoRegistro`, não aqui): o resultado de `pontoDaAncora` (ponto ou `null`) é guardado por `chave|dx|dy` num `Map` que nasce e morre junto do `resolver`, ou seja, a cada
//     tique de reposição (relógio de 250 ms, `scroll`, `resize`, `ResizeObserver`), troca de scope, seta que (re)aparece ou troca de canal. `pontoDaAncora` em si NÃO sabe disso: a regra 6 (`elementFromPoint`) e todas as outras rodam a CADA cálculo, e o que se
//     guarda é o ponto já conferido, nunca só a resposta de `elementFromPoint`. Uma âncora que muda, ou um tique novo, calcula de novo. O `Map` tem teto (`MAX_PONTOS_DO_TIQUE`: as âncoras vêm da rede; ao passar dele, limpa) e entrada malformada (`chave` que não é
//     texto, `dx`/`dy` que não são número, `chave` com mais de `MAX_CHAVE` caracteres) não é guardada. Consequência assumida: a seta de C, que nada mudou, só é conferida de novo no próximo tique (até 250 ms), não mais a cada mensagem de B.
import type { Ancora, Ponto } from "@/lib/mural/ancora";

/** Qual tela (vai no nome do canal: `colab-cursor:<tela>:<id do registro>`). */
export type TelaCursor = "modelo" | "plan-tecido" | "explosao" | "oc-tecido" | "oc-pa" | "oc-imp" | "cq-pcp";

export const PREFIXO_TELA = "tela:";
export const PREFIXO_CAMPO = "c:";

const ATRIBUTO = "data-colab-path";
/** Mesmo teto do `lerAncora` do hook (texto até 200 caracteres): chave de campo maior que isso nem é enviada. */
export const MAX_CHAVE = 200;
/**
 * Quantos pontos (âncora → ponto da janela, ou `null`) quem RECEBE guarda dentro de UM tique (regra 12). As âncoras vêm da rede: o `Map` do tique tem teto e, ao passar dele, LIMPA (nada de crescer). Uma sala tem poucas pessoas
 * e cada uma manda 8 mensagens por segundo no máximo, então num tique de 250 ms o normal são 2 a 3 âncoras por pessoa; o resto é folga.
 */
export const MAX_PONTOS_DO_TIQUE = 64;
/** A tela de quem recebe pode diferir da de quem envia em até 2 px (arredondamento, barra de rolagem) e ainda assim valer. */
const TOLERANCIA_PX = 2;
const RE_CONTROLE = /[\u0000-\u001f\u007f]/;
const RE_TELA = /^tela:(\d{1,5}):(\d{1,7})$/;
/** Id de registro aceito no nome do canal: sem `:` (não vira outro pedaço do tópico) e com no máximo 64 caracteres. */
const RE_ID_REGISTRO = /^[\w-]{1,64}$/;
const MAX_LARGURA = 99999;
const MAX_ALTURA = 9999999;
/**
 * Por quanto tempo (ms) quem ENVIA confia no índice dos campos do `scope` (`CacheEnvio`): a unicidade em que ele ancora tem no máximo esta idade, então um duplicado que chega dentro da janela ainda não foi visto por quem envia. Quem RECEBE confere a unicidade
 * sozinho a cada cálculo (regras 4, 11 e 12, `pontoDaAncora`: índice novo por render que calcula, nunca guardado) e barra o duplicado que ELE vê (2 elementos = `null`: a seta some). Se cada lado mostra seções diferentes com o mesmo path, a seta cai no elemento de
 * mesmo path de quem recebe, que aponta o mesmo dado (mesmo `data-colab-path` = mesmo campo; a regra do anel de presença): aceito. É o preço de não varrer o `scope` inteiro (`querySelectorAll` de todos os campos) a cada movimento do mouse.
 */
export const RECHECA_UNICO_MS = 250;

/** Marca, no índice, um path que aparece em 2 ou mais elementos do `scope`: nunca é campo único. */
const AMBIGUO = Symbol("data-colab-path repetido");
type IndiceDeCampos = Map<string, Element | typeof AMBIGUO>;
/** O índice dos campos do `scope` (path → elemento único, ou AMBIGUO se o path aparece 2 ou mais vezes): o mesmo `Map` que quem ENVIA guarda, agora também passado a `pontoDaAncora` por quem RECEBE (regra 11). */
export type IndiceCampos = IndiceDeCampos;

/**
 * O índice de quem ENVIA: `mapa` guarda, para cada valor de `data-colab-path` do `scope`, o elemento (se só há um) ou AMBIGUO (se há 2 ou mais), montado numa única varredura em `ate - RECHECA_UNICO_MS` (relógio: `performance.now()`).
 * Vazio = `scope` e `mapa` nulos. É um objeto de quem chama (um por efeito do ponteiro): nunca fica em estado de módulo.
 */
export type CacheEnvio = { scope: HTMLElement | null; mapa: IndiceDeCampos | null; ate: number };

export function criarCacheEnvio(): CacheEnvio {
  return { scope: null, mapa: null, ate: 0 };
}

/** Esvazia o cache NO PRÓPRIO objeto (quem chama segura a referência). */
export function zerarCacheEnvio(cache: CacheEnvio): void {
  cache.scope = null;
  cache.mapa = null;
  cache.ate = 0;
}

/**
 * Paths de TEXTO LIVRE do custo (`custo-descricao:<descrição da linha>` e `custo-valor:<descrição da linha>`: `PrecoTabela.tsx`, `ModeloCustosSection.tsx`): a chave `c:<path>` carregaria a descrição digitada
 * pela rede. Por decisão do coordenador estes paths NUNCA viram âncora de campo no ENVIO: caem no contêiner (que só leva números). O anel de presença já publica esse path ao focar o campo (exposição que já
 * existia, coberta pela decisão D1 do dono); a seta não amplia isso.
 */
export const PREFIXOS_PATH_SEM_ANCORA: readonly string[] = ["custo-descricao:", "custo-valor:"];

/** O canal lógico (`colab-cursor:<tela>:<id>`) do registro, ou `null` se não há registro ou o id é esquisito: ninguém monta canal com id estranho. */
export function canalDoRegistro(tela: TelaCursor, id: string | null | undefined): string | null {
  if (typeof id !== "string" || !RE_ID_REGISTRO.test(id)) return null;
  return `colab-cursor:${tela}:${id}`;
}

/** O campo marcado com este `path` dentro do `scope`: por IGUALDADE de atributo, e só se sobrar EXATAMENTE 1. 0, 2 ou mais, ou qualquer falha do DOM = `null`. */
function campoDoPath(scope: HTMLElement, path: string): HTMLElement | null {
  try {
    let achado: HTMLElement | null = null;
    for (const el of Array.from(scope.querySelectorAll<HTMLElement>(`[${ATRIBUTO}]`))) {
      if (el.getAttribute(ATRIBUTO) !== path) continue;
      if (achado) return null;   // repetido: não dá para saber qual é
      achado = el;
    }
    return achado;
  } catch {
    return null;
  }
}

/**
 * Monta o índice do `scope` numa ÚNICA varredura (seletor fixo; o `path` nunca entra nele; a busca é por igualdade de atributo): o 1º elemento de cada path fica no `Map`, o 2º o troca por AMBIGUO. Sempre um `Map` NOVO (nunca remenda o
 * velho) e `ate` é renovado a cada montagem. Falha do DOM = esvazia o cache e devolve `null` ("não único": quem chama cai no contêiner, como o `campoDoPath` faz hoje).
 */
function montarIndice(scope: HTMLElement, cache: CacheEnvio, agora: number): IndiceDeCampos | null {
  try {
    const mapa: IndiceDeCampos = new Map();
    const lista = scope.querySelectorAll(`[${ATRIBUTO}]`);
    for (let i = 0; i < lista.length; i++) {
      const el = lista[i];
      const valor = el.getAttribute(ATRIBUTO);
      if (valor !== null) mapa.set(valor, mapa.has(valor) ? AMBIGUO : el);
    }
    cache.scope = scope;
    cache.mapa = mapa;
    cache.ate = agora + RECHECA_UNICO_MS;
    return mapa;
  } catch {
    zerarCacheEnvio(cache);
    return null;
  }
}

/**
 * O índice de quem RECEBE (regra 11): UMA varredura do `scope` com a MESMA montagem do envio (`montarIndice`: seletor fixo, o `path` nunca entra nele, 1º elemento de cada path ou AMBIGUO). Sempre um `Map` NOVO. `null` se o DOM falha (quem chama
 * então usa `pontoDaAncora` sem índice, como hoje). Quem chama monta UM por render e o descarta no fim dele: nada aqui o guarda.
 */
export function indiceDosCampos(scope: HTMLElement): IndiceCampos | null {
  try {
    return montarIndice(scope, criarCacheEnvio(), 0);
  } catch {
    return null;
  }
}

/** O campo do `path` segundo o índice: ausente, AMBIGUO, fora do `scope` (saiu do DOM ou foi para outro `scope`) ou com outro valor de `data-colab-path` agora = `null`. Sem varrer o `scope`. */
function campoDoIndice(scope: HTMLElement, indice: IndiceCampos, path: string): Element | null {
  const el = indice.get(path);
  if (!el || el === AMBIGUO) return null;
  if (el === scope || !scope.contains(el) || el.getAttribute(ATRIBUTO) !== path) return null;
  return el;
}

/**
 * O `candidato` (que já está dentro do `scope` e tem o valor `path`, lido dele agora mesmo: quem chama confere as duas coisas antes) é o ÚNICO campo com esse valor? Sem `cache`: confere sempre (`campoDoPath`). Com `cache`:
 * o índice do mesmo `scope` com menos de `RECHECA_UNICO_MS` responde para QUALQUER campo. Só vale se o índice diz que o único elemento do path é o próprio candidato. AMBIGUO = não é único, sem remontar (um duplicado fixo não
 * pode varrer a cada quadro). Outro elemento, ou um path que o índice não conhece (campo novo, path renomeado, nó trocado por um re-render) = remonta o índice na hora, uma vez, e consulta de novo: nunca aceita um candidato
 * que o índice não conhece. Índice recém-montado nesta chamada não remonta de novo. Relógio que não é número = sem índice (confere como sem cache).
 */
function ehCampoUnico(scope: HTMLElement, candidato: HTMLElement, path: string, cache: CacheEnvio | undefined): boolean {
  if (!cache) return campoDoPath(scope, path) === candidato;
  const agora = performance.now();
  if (!finito(agora)) {
    zerarCacheEnvio(cache);
    return campoDoPath(scope, path) === candidato;
  }
  let mapa = cache.mapa;
  let recemMontado = false;
  if (!mapa || cache.scope !== scope || !(agora < cache.ate)) {
    mapa = montarIndice(scope, cache, agora);
    if (!mapa) return false;
    recemMontado = true;
  }
  let achado = mapa.get(path);
  if (achado === AMBIGUO) return false;
  if (achado !== candidato) {
    if (recemMontado) return false;
    mapa = montarIndice(scope, cache, agora);
    if (!mapa) return false;
    achado = mapa.get(path);
  }
  return achado === candidato && scope.contains(candidato) && candidato.getAttribute(ATRIBUTO) === path;
}

const finito = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const comArea = (r: { width: number; height: number }): boolean => finito(r.width) && finito(r.height) && r.width > 0 && r.height > 0;

/** O estilo calculado do elemento. Sem janela (`defaultView` nulo) lança de propósito: quem chama roda em `try/catch` e a falha vira `null` (na dúvida, não desenha). */
const estiloDe = (el: Element): CSSStyleDeclaration => (el.ownerDocument.defaultView as Window).getComputedStyle(el);

const ehFixaOuSticky = (e: CSSStyleDeclaration): boolean => /^(-webkit-)?sticky$|^fixed$/.test(e.position);
const rolaPeloUsuario = (v: string): boolean => v === "auto" || v === "scroll" || v === "overlay";
const rolado = (el: Element): boolean => (el.scrollLeft || 0) !== 0 || (el.scrollTop || 0) !== 0;

/** O elemento tem rolagem PRÓPRIA: está rolado, ou o conteúdo é maior que a caixa e o `overflow` deixa rolar (um `overflow-x-auto` que ainda cabe não conta). */
function temRolagemPropria(el: Element, e: CSSStyleDeclaration): boolean {
  if (rolado(el)) return true;
  return (rolaPeloUsuario(e.overflowX) && el.scrollWidth > el.clientWidth) || (rolaPeloUsuario(e.overflowY) && el.scrollHeight > el.clientHeight);
}

/**
 * ENVIO da âncora de contêiner: sobe de `alvo` (inclusive) até o `scope` (exclusive). `true` = há ancestral rolado (`scrollLeft`/`scrollTop` ≠ 0) ou `sticky`/`fixed`: o ponto em px dentro do `scope` não
 * vale (só a rolagem do `scope` entra na conta). Alvo fora do `scope` ou nulo não tem ancestral a conferir.
 */
function ancestralInstavelNoEnvio(scope: HTMLElement, alvo: Element | null): boolean {
  if (!alvo || !scope.contains(alvo)) return false;
  for (let el: Element | null = alvo; el && el !== scope; el = el.parentElement) {
    if (rolado(el) || ehFixaOuSticky(estiloDe(el))) return true;
  }
  return false;
}

/** RECEBIMENTO da âncora de contêiner: sobe de `topo` (inclusive) até o `scope` (exclusive). `true` = ancestral `sticky`/`fixed` ou com rolagem própria: o mesmo ponto em px cairia noutro lugar. */
function ancestralInstavelNoRecebimento(scope: HTMLElement, topo: Element): boolean {
  for (let el: Element | null = topo; el && el !== scope; el = el.parentElement) {
    const e = estiloDe(el);
    if (ehFixaOuSticky(e) || temRolagemPropria(el, e)) return true;
  }
  return false;
}

/** O elemento RECORTA o que passa da caixa dele: `overflow-x` ou `overflow-y` diferente de `visible` (`hidden`, `clip`, `auto`, `scroll`: tenha ou não rolagem agora), ou está rolado. `""` (sem valor calculado) vale `visible`. */
function recortaOConteudo(el: Element, e: CSSStyleDeclaration): boolean {
  const recorta = (v: string): boolean => v !== "" && v !== "visible";
  return rolado(el) || recorta(e.overflowX) || recorta(e.overflowY);
}

/** Recebimento da âncora de CAMPO: o ponto tem de cair na caixa de cada ancestral que RECORTA (`recortaOConteudo`) entre o campo (exclusive) e o `scope` (exclusive); fora de alguma, o campo está cortado por ela. */
function cortadoPorAreaComRolagem(scope: HTMLElement, campo: Element, p: Ponto): boolean {
  for (let el: Element | null = campo.parentElement; el && el !== scope; el = el.parentElement) {
    if (!recortaOConteudo(el, estiloDe(el))) continue;
    const r = el.getBoundingClientRect();
    if (!comArea(r) || p.x < r.left || p.x > r.right || p.y < r.top || p.y > r.bottom) return true;
  }
  return false;
}

/**
 * O ponteiro (`clientX`, `clientY`) e o elemento sob ele viram âncora. `null` = ponto sem sentido ou tela sem tamanho (nada é enviado). O 5º argumento é o cache de quem ENVIA (regra 10): sem ele, nada muda; com ele,
 * a conferência de campo único sai de um índice dos campos do `scope`, refeito a cada `RECHECA_UNICO_MS`.
 */
export function ancoraDoPonteiro(scope: HTMLElement, alvo: Element | null, x: number, y: number, cache?: CacheEnvio): Ancora | null {
  try {
    if (!finito(x) || !finito(y)) return null;
    const caixa = scope.getBoundingClientRect();
    const largura = Math.round(scope.clientWidth);
    const altura = Math.round(scope.scrollHeight);
    if (!comArea(caixa) || !(largura > 0) || !(altura > 0) || largura > MAX_LARGURA || altura > MAX_ALTURA) return null;

    // 1) campo marcado: o mais próximo do alvo, DENTRO do scope, que seja o único com aquele valor, sem caractere de controle, fora dos paths de texto livre, e com o ponteiro dentro da caixa dele
    const candidato = typeof alvo?.closest === "function" ? alvo.closest<HTMLElement>(`[${ATRIBUTO}]`) : null;
    if (candidato && candidato !== scope && scope.contains(candidato)) {
      const path = candidato.getAttribute(ATRIBUTO);
      if (
        path !== null && PREFIXO_CAMPO.length + path.length <= MAX_CHAVE && !RE_CONTROLE.test(path)
        && !PREFIXOS_PATH_SEM_ANCORA.some((prefixo) => path.startsWith(prefixo))
        && ehCampoUnico(scope, candidato, path, cache)
      ) {
        const r = candidato.getBoundingClientRect();
        if (comArea(r)) {
          const dx = (x - r.left) / r.width;
          const dy = (y - r.top) / r.height;
          // fração fora de 0 a 1 = ponteiro num filho que vaza da caixa do campo: quem recebe a descartaria, então cai no contêiner
          if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) return { chave: PREFIXO_CAMPO + path, dx, dy };
        }
      }
    }

    // 2) fora de campo: a assinatura da tela e o ponto em px dentro do conteúdo rolável. Ancestral rolado ou sticky/fixed entre o alvo e o scope: o ponto em px não vale nos dois lados, não envia (regra 7)
    if (ancestralInstavelNoEnvio(scope, alvo)) return null;
    return {
      chave: `${PREFIXO_TELA}${largura}:${altura}`,
      dx: x - caixa.left + scope.scrollLeft,
      dy: y - caixa.top + scope.scrollTop,
    };
  } catch {
    return null;
  }
}

/**
 * A âncora volta a ser ponto da JANELA (`clientX`/`clientY`), com o `scope` como está AGORA. `null` = não dá para desenhar. Nunca lança. O 3º argumento é o índice de quem RECEBE (regra 11): sem ele (ou `null`) o campo é achado por `campoDoPath`
 * (1 varredura do `scope` por chamada); com ele, por consulta ao `Map` (o chamador monta 1 por render com `indiceDosCampos` e nunca o guarda entre renders).
 */
export function pontoDaAncora(scope: HTMLElement, a: Ancora, indice?: IndiceCampos | null): Ponto | null {
  try {
    if (!a || typeof a.chave !== "string" || !finito(a.dx) || !finito(a.dy)) return null;
    const caixa = scope.getBoundingClientRect();
    if (!comArea(caixa)) return null;

    let ponto: Ponto;
    let campo: Element | null = null;
    if (a.chave.startsWith(PREFIXO_CAMPO)) {
      const path = a.chave.slice(PREFIXO_CAMPO.length);
      if (a.chave.length > MAX_CHAVE || path === "" || RE_CONTROLE.test(path)) return null;
      if (!(a.dx >= 0 && a.dx <= 1 && a.dy >= 0 && a.dy <= 1)) return null;
      campo = indice ? campoDoIndice(scope, indice, path) : campoDoPath(scope, path);
      if (!campo) return null;
      const r = campo.getBoundingClientRect();
      if (!comArea(r)) return null;   // campo fechado (acordeão, aba escondida)
      ponto = { x: r.left + a.dx * r.width, y: r.top + a.dy * r.height };
      if (cortadoPorAreaComRolagem(scope, campo, ponto)) return null;   // campo cortado por uma área com rolagem própria (regra 8)
    } else {
      const m = RE_TELA.exec(a.chave);
      if (!m) return null;
      const largura = scope.clientWidth;
      const altura = scope.scrollHeight;
      if (!finito(largura) || !finito(altura)) return null;
      if (Math.abs(Number(m[1]) - largura) > TOLERANCIA_PX || Math.abs(Number(m[2]) - altura) > TOLERANCIA_PX) return null;   // tela diferente
      if (!(a.dx >= 0 && a.dx <= scope.scrollWidth && a.dy >= 0 && a.dy <= altura)) return null;
      ponto = { x: caixa.left + a.dx - scope.scrollLeft, y: caixa.top + a.dy - scope.scrollTop };
    }

    if (!finito(ponto.x) || !finito(ponto.y)) return null;
    if (ponto.x < caixa.left || ponto.x > caixa.right || ponto.y < caixa.top || ponto.y > caixa.bottom) return null;   // fora da área visível

    // o que está por cima do ponto (regra 6): chamado COMO MÉTODO do documento (solto, o navegador lança "Illegal invocation")
    const doc = scope.ownerDocument;
    const topo = typeof doc?.elementFromPoint === "function" ? doc.elementFromPoint(ponto.x, ponto.y) : null;
    if (topo) {
      if (!scope.contains(topo)) return null;   // modal, lista suspensa ou rodapé fora do scope
      if (campo && !(campo.contains(topo) || topo.contains(campo))) return null;   // outra coisa do scope, que não é o campo nem o envolve
      if (!campo && ancestralInstavelNoRecebimento(scope, topo)) return null;   // contêiner sobre barra sticky/fixed ou área com rolagem interna (regra 7)
    }
    return ponto;
  } catch {
    return null;
  }
}
