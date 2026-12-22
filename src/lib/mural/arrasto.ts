/**
 * Mural em Estilo & Engenharia — ARRASTAR A PEÇA para pedir a troca de lançamento (Task 15B; plano D29–D32). Parte PURA: sem DOM, sem React, sem Supabase; o relógio é injetado.
 * Quem escuta os ponteiros é UM SÓ: o `useVistaQuadro` (D29). Ele pergunta a esta máquina "este aperto é meu?" e, se for, repassa os movimentos; a máquina responde com
 * as saídas visuais (`aoPegar`, `aoAndar`, `aoLargar`) e com o pedido (`aoSoltar`), que o hook liga ao DOM e à tela.
 *
 * Fases: `nada` → `espera` (apertou na peça, ainda não é arrasto nem clique) → `arrastando` (a peça está "na mão") ou `barrado` (a peça não sai do lugar: lançada ou com pedido; a lacrada sai, Task 16E).
 *  · MOUSE: depois de andar `LIMIAR_ARRASTO` px a peça livre é pega (e a barrada dá o aviso uma vez).
 *  · TOQUE: o dedo treme e arrastar o quadro é o gesto comum, então a peça só é pega SEGURANDO parado `SEGURAR_TOQUE_MS`; quem anda `LIMIAR_ARRASTO_TOQUE` px antes disso desiste
 *    do gesto da peça (`mover` devolve `false`) e o hook trata como arrastar o quadro.
 *  · Barrada: o quadro NÃO anda naquele gesto (era a queixa do dono: "fica movendo a tela toda").
 *  · Soltar com a peça na mão: pede a troca só se o ponto está sobre um destino VÁLIDO e diferente do de origem; em qualquer outro lugar não pede nada, mas o gesto é
 *    "de arrasto" (o hook engole o clique que o navegador manda em seguida).
 * O destino nunca é lido como texto: o lugar sob o ponteiro (bloco de lançamento, painel da subcoleção ou faixa da coleção; a zona mais interna decide) é uma CHAVE opaca (`blocoSob`),
 * e quem diz se serve — inclusive se já é o lugar de hoje da peça — é `destinoValido(chave, pecaId)`.
 */
import { ZOOM_MIN_FOTOS } from "./vista";
import type { Pega } from "./troca";

/** No toque, segurar parado este tempo pega a peça. */
export const SEGURAR_TOQUE_MS = 300;
/** Abaixo deste zoom a peça não é pega: o arrasto move o quadro (D30). */
export const ZOOM_MIN_ARRASTO = ZOOM_MIN_FOTOS;
/** Distância (px) da borda da janela em que o quadro começa a andar sozinho com a peça na mão. */
export const MARGEM_AUTO = 56;
/** Quanto o quadro anda (px) a cada `QUADRO_MS`, com o ponteiro encostado na borda (≈ 0,96 px/ms). É velocidade POR TEMPO, não por quadro: a 60 Hz e a 120 Hz o quadro percorre a mesma distância no mesmo tempo. */
export const VEL_AUTO = 16;
/** Duração (ms) de um quadro a 60 Hz: a unidade em que `VEL_AUTO` é dada. */
export const QUADRO_MS = 16.7;
/** Teto (ms) do tempo contado em UM quadro: um quadro muito atrasado (aba em segundo plano, travada) não dá salto. */
export const TETO_QUADRO_MS = 50;
/** Quanto o mouse precisa andar (px) para ser arrasto e não clique; o dedo treme mais, então precisa andar mais. (Moradia única: o hook do quadro importa daqui.) */
export const LIMIAR_ARRASTO = 5;
export const LIMIAR_ARRASTO_TOQUE = 10;

/** Coordenadas da JANELA do quadro (as mesmas de `local(e)` no hook). */
export type Ponto = { x: number; y: number };

const semMenosZero = (n: number): number => (n === 0 ? 0 : n);

/** O passo (em px) de UM eixo: perto do começo (`pos` pequeno) soma, perto do fim subtrai; linear de 0 (na margem) até `VEL_AUTO` × `fator` (na borda); fora da janela vale o máximo. Sem arredondar: arredondar por quadro faria a distância depender da taxa de quadros. */
function passoDoEixo(pos: number, tam: number, fator: number): number {
  if (!Number.isFinite(pos) || !Number.isFinite(tam) || tam <= 0) return 0;
  const noComeco = (MARGEM_AUTO - pos) / MARGEM_AUTO;
  if (noComeco > 0) return semMenosZero(Math.min(1, noComeco) * VEL_AUTO * fator);
  const noFim = (MARGEM_AUTO - (tam - pos)) / MARGEM_AUTO;
  if (noFim > 0) return semMenosZero(-Math.min(1, noFim) * VEL_AUTO * fator);
  return 0;
}

/**
 * Quanto SOMAR à vista num quadro de animação que durou `dtMs` (D32; por TEMPO, o relógio é o `timestamp` do `requestAnimationFrame`): perto da borda esquerda `x > 0`, da direita
 * `x < 0` (idem `y`); linear de 0 (a `MARGEM_AUTO` px) a `VEL_AUTO` px por `QUADRO_MS` (na borda), proporcional ao tempo decorrido, que conta no máximo `TETO_QUADRO_MS`.
 * Sem `dtMs` vale um quadro de 60 Hz (na borda, `VEL_AUTO`). Tempo ≤ 0 ou sem sentido (NaN), janela sem medida (largura ou altura 0) ou ponto sem sentido: não anda.
 */
export function passoAutoScroll(p: Ponto, tela: { w: number; h: number }, dtMs: number = QUADRO_MS): Ponto {
  const fator = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, TETO_QUADRO_MS) / QUADRO_MS : 0;
  return { x: passoDoEixo(p.x, tela.w, fator), y: passoDoEixo(p.y, tela.h, fator) };
}

export type FaseGesto = "nada" | "espera" | "arrastando" | "barrado";
export type AlvoDoGesto = { pecaId: string; pega: Pega; blocoChave: string | null };

export type GestoPeca = {
  fase(): FaseGesto;
  /** `true` = este ponteiro é do gesto da peça (o hook NÃO começa o arrasto do quadro). `false` com zoom < `ZOOM_MIN_ARRASTO`. */
  apertar(e: { id: number; mouse: boolean } & Ponto, alvo: AlvoDoGesto, zoom: number): boolean;
  /** `true` = consumiu (o quadro não anda). `false` = não é dele OU cedeu agora (toque que andou antes de 300 ms): o hook assume como arrasto do quadro. */
  mover(e: { id: number } & Ponto): boolean;
  /** `true` = houve arrasto ou aviso (o hook engole o clique). `false` = foi um clique/toque simples (o clique chega à peça e abre o painel). */
  soltar(e: { id: number } & Ponto): boolean;
  /** 2º dedo, Escape, `pointercancel`, janela perdeu o foco: larga sem soltar em lugar nenhum. */
  cancelar(): void;
  /** O quadro andou (auto-scroll, roda) com o ponteiro parado: recalcula o bloco sob o último ponto. */
  reavaliar(): void;
};

export type OpcoesGestoPeca = {
  /** Chave do destino sob o ponto: o bloco de lançamento, ou (Task 16E) o painel ou a faixa, quando o ponto está neles fora dos blocos (o hook resolve no DOM); `null` = fundo ou fora do quadro. */
  blocoSob(p: Ponto): string | null;
  /** Este destino serve para ESTA peça? (existe no quadro e não é o lugar onde ela já está). */
  destinoValido(blocoChave: string, pecaId: string): boolean;
  /** Visual: nasce a sombra (`p` = onde o ponteiro está agora). */
  aoPegar(pecaId: string, p: Ponto): void;
  /** Visual: a sombra segue; `destino` = destino VÁLIDO sob o ponteiro (≠ o de origem) ou `null`. */
  aoAndar(p: Ponto, destino: string | null): void;
  /** Visual: some a sombra e o destaque (sempre, com ou sem pedido). */
  aoLargar(): void;
  /** Soltou sobre um destino válido. */
  aoSoltar(pecaId: string, blocoChave: string): void;
  /** Tentou pegar uma peça que não sai do lugar. */
  aoAvisar(pega: Exclude<Pega, "livre">): void;
  /** Padrão `setTimeout`/`clearTimeout`; devolve o cancelamento. */
  agendar?(fn: () => void, ms: number): () => void;
};

const agendarPadrao = (fn: () => void, ms: number): (() => void) => {
  const t = setTimeout(fn, ms); // `setTimeout` lido na hora da chamada: o relógio falso dos testes vale
  return () => clearTimeout(t);
};

export function criarGestoPeca(o: OpcoesGestoPeca): GestoPeca {
  const agendar = o.agendar ?? agendarPadrao;
  let fase: FaseGesto = "nada";
  let id = -1;
  let mouse = true;
  let alvo: AlvoDoGesto | null = null;
  let inicio: Ponto = { x: 0, y: 0 };
  let ultimo: Ponto = { x: 0, y: 0 };
  let parar: (() => void) | null = null;

  const limparTimer = () => { parar?.(); parar = null; };
  const zerar = () => { limparTimer(); fase = "nada"; alvo = null; };
  /** Larga a peça sem soltar em lugar nenhum. */
  const cancelar = (): void => {
    const estava = fase;
    zerar();
    if (estava === "arrastando") o.aoLargar();
  };

  /** O que está sob o ponto vale como destino? (nunca o bloco de origem; só o que o quadro aceita para esta peça) */
  const destinoDe = (p: Ponto): string | null => {
    const k = o.blocoSob(p);
    return k !== null && alvo !== null && k !== alvo.blocoChave && o.destinoValido(k, alvo.pecaId) ? k : null;
  };

  /** A peça entra em `arrastando` (livre) ou em `barrado` (com o aviso, uma vez). */
  const agir = (p: Ponto): void => {
    if (!alvo) return;
    limparTimer();
    if (alvo.pega === "livre") {
      fase = "arrastando";
      o.aoPegar(alvo.pecaId, p);
      o.aoAndar(p, destinoDe(p));
      return;
    }
    fase = "barrado";
    o.aoAvisar(alvo.pega);
  };

  return {
    fase: () => fase,

    apertar(e, a, zoom) {
      if (fase !== "nada") cancelar(); // sobra de um gesto cujo "soltar" se perdeu: larga sem pedir nada
      if (!(zoom >= ZOOM_MIN_ARRASTO)) return false; // inclui zoom sem sentido (NaN)
      fase = "espera";
      id = e.id;
      mouse = e.mouse;
      alvo = a;
      inicio = { x: e.x, y: e.y };
      ultimo = inicio;
      if (!mouse) parar = agendar(() => { parar = null; if (fase === "espera") agir(ultimo); }, SEGURAR_TOQUE_MS);
      return true;
    },

    mover(e) {
      if (fase === "nada" || e.id !== id) return false;
      const p = { x: e.x, y: e.y };
      ultimo = p;
      if (fase === "arrastando") {
        o.aoAndar(p, destinoDe(p));
        return true;
      }
      if (fase === "barrado") return true;
      // espera
      const andou = Math.hypot(p.x - inicio.x, p.y - inicio.y);
      if (mouse) {
        if (andou >= LIMIAR_ARRASTO) agir(p);
        return true;
      }
      if (andou >= LIMIAR_ARRASTO_TOQUE) { zerar(); return false; } // andou antes de segurar: é o quadro que arrasta
      return true;
    },

    soltar(e) {
      if (fase === "nada" || e.id !== id) return false;
      const p = { x: e.x, y: e.y };
      const antes = fase;
      const a = alvo;
      if (antes === "arrastando" && a) {
        const destino = destinoDe(p);
        zerar();
        try { if (destino !== null) o.aoSoltar(a.pecaId, destino); } finally { o.aoLargar(); }
        return true;
      }
      zerar();
      return antes === "barrado"; // espera = clique normal
    },

    cancelar,

    reavaliar() {
      if (fase === "arrastando") o.aoAndar(ultimo, destinoDe(ultimo));
    },
  };
}
