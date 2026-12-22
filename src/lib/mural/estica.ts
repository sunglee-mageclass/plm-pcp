/**
 * Mural — ESTICAR o adesivo pela alça do canto de baixo e da direita (Task 12R). Parte PURA, a 3ª máquina do árbitro de ponteiros (`useVistaQuadro`; irmã de `criarGestoPeca`, que é a do arrasto): sem DOM, sem React, sem
 * Supabase; o relógio é injetado. O hook pergunta "este aperto é meu?" (a alça leva `data-mural-pega="adesivo-alca"`), repassa os movimentos e liga as saídas ao DOM e à gravação.
 *
 * Mesmas regras de gesto da peça e do adesivo (uma pessoa só aprende um jeito de pegar): MOUSE pega depois de andar `LIMIAR_ARRASTO` px; TOQUE pega SEGURANDO parado `SEGURAR_TOQUE_MS` (quem anda `LIMIAR_ARRASTO_TOQUE` px antes
 * cede e o hook arrasta o quadro); abaixo de `ZOOM_MIN_ARRASTO` (35%) não pega. Diferenças: não há sombra, nem destino, nem auto-scroll (o quadro fica parado), e o resultado é um TAMANHO.
 *  · O tamanho é o de partida (medido na tela e dividido pelo zoom: `alvo`) + quanto o ponteiro andeu desde o aperto, DIVIDIDO PELO ZOOM de quando apertou (50% de zoom: 40 px na tela são 80 px do quadro), arredondado e preso
 *    nos limites do adesivo (`limitarTamanho`) e, se o quadro entrega `alvo.limitar` (Task 12R3), cortado onde encosta num adesivo vizinho. Largura e altura mudam JUNTAS, cada uma pelo seu eixo.
 *  · Durante o gesto só o visual (`aoAndar`); UMA gravação ao soltar (`aoSoltar`), e só se o tamanho de agora é outro. Soltar no tamanho de partida, Escape, 2º dedo e `blur` DESISTEM (`aoDesistir`: o hook devolve o visual).
 *  · Soltar com a alça na mão devolve `true` (houve gesto: o hook engole o clique que abriria o diálogo); um toque ou clique simples devolve `false`.
 */
import { LIMIAR_ARRASTO, LIMIAR_ARRASTO_TOQUE, SEGURAR_TOQUE_MS, ZOOM_MIN_ARRASTO, type Ponto } from "./arrasto";
import { ADESIVO_ALTURA_MAX, ADESIVO_ALTURA_MIN, ADESIVO_LARGURA_MAX, ADESIVO_LARGURA_MIN } from "./tipos";

export type TamanhoAdesivo = { largura: number; altura: number };

const preso = (n: number, min: number, max: number): number => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min);

/** O tamanho como o servidor aceita: inteiros, largura de 128 a 480 e altura de 96 a 480. Valor sem sentido (NaN, infinito) vira o mínimo. */
export function limitarTamanho(t: TamanhoAdesivo): TamanhoAdesivo {
  return { largura: preso(t.largura, ADESIVO_LARGURA_MIN, ADESIVO_LARGURA_MAX), altura: preso(t.altura, ADESIVO_ALTURA_MIN, ADESIVO_ALTURA_MAX) };
}

export type FaseEstica = "nada" | "espera" | "esticando";
/**
 * O adesivo apertado e o tamanho de AGORA dele, em px do quadro sem zoom (a medida da tela já dividida pelo zoom). `limitar` (Task 12R3): quem conhece os vizinhos corta o tamanho pedido até o adesivo não encostar em outro
 * (`limitarTamanhoPelosVizinhos`); ela recebe o tamanho JÁ preso nos limites de 128–480 × 96–480 e devolve um tamanho que também está neles. Sem `limitar` só valem os limites.
 */
export type AlvoDaEstica = { adesivoId: string; largura: number; altura: number; limitar?: (pedido: TamanhoAdesivo) => TamanhoAdesivo };

export type GestoEsticar = {
  fase(): FaseEstica;
  /** `true` = este ponteiro é do gesto (o hook NÃO começa o arrasto do quadro nem o do adesivo). `false` com zoom < `ZOOM_MIN_ARRASTO`. */
  apertar(e: { id: number; mouse: boolean } & Ponto, alvo: AlvoDaEstica, zoom: number): boolean;
  /** `true` = consumiu (o quadro não anda). `false` = não é dele OU cedeu agora (toque que andou antes de 300 ms): o hook assume como arrasto do quadro. */
  mover(e: { id: number } & Ponto): boolean;
  /** `true` = houve esticada (o hook engole o clique). `false` = foi um clique/toque simples. */
  soltar(e: { id: number } & Ponto): boolean;
  /** 2º dedo, Escape, `pointercancel`, janela perdeu o foco: larga sem gravar. */
  cancelar(): void;
  /** O quadro andou com o ponteiro parado: esticar não depende do que está sob o ponteiro, não faz nada. (Existe para a máquina caber na lista do árbitro.) */
  reavaliar(): void;
};

export type OpcoesGestoEsticar = {
  /** Visual: o gesto começou (`p` = onde o ponteiro está agora): o hook captura o ponteiro e liga o cursor. */
  aoPegar(adesivoId: string, p: Ponto): void;
  /** Visual: o tamanho de agora (já arredondado e preso nos limites). */
  aoAndar(adesivoId: string, tam: TamanhoAdesivo): void;
  /** Soltou com um tamanho diferente do de partida: grava (uma vez). */
  aoSoltar(adesivoId: string, tam: TamanhoAdesivo): void;
  /** Desistiu (cancelou, ou soltou no tamanho de partida): o hook devolve o visual ao que estava. */
  aoDesistir(adesivoId: string): void;
  /** Visual: acabou o gesto (sempre, com ou sem gravação): sai a captura e o cursor. */
  aoLargar(): void;
  /** Padrão `setTimeout`/`clearTimeout`; devolve o cancelamento. */
  agendar?(fn: () => void, ms: number): () => void;
};

const agendarPadrao = (fn: () => void, ms: number): (() => void) => {
  const t = setTimeout(fn, ms); // `setTimeout` lido na hora da chamada: o relógio falso dos testes vale
  return () => clearTimeout(t);
};

export function criarGestoEsticar(o: OpcoesGestoEsticar): GestoEsticar {
  const agendar = o.agendar ?? agendarPadrao;
  let fase: FaseEstica = "nada";
  let id = -1;
  let mouse = true;
  let alvo: AlvoDaEstica | null = null;
  let zoom = 1;
  let inicio: Ponto = { x: 0, y: 0 };
  let ultimo: Ponto = { x: 0, y: 0 };
  let parar: (() => void) | null = null;

  const limparTimer = () => { parar?.(); parar = null; };
  const zerar = () => { limparTimer(); fase = "nada"; alvo = null; };

  /** O tamanho com o ponteiro em `p`: partida + o que andou, no zoom do aperto, preso nos limites e cortado nos vizinhos (`alvo.limitar`). É o MESMO valor que se vê durante o gesto e que se grava ao soltar. */
  const tamanhoEm = (p: Ponto): TamanhoAdesivo => {
    const pedido = limitarTamanho({ largura: (alvo?.largura ?? 0) + (p.x - inicio.x) / zoom, altura: (alvo?.altura ?? 0) + (p.y - inicio.y) / zoom });
    return alvo?.limitar ? limitarTamanho(alvo.limitar(pedido)) : pedido;
  };
  /**
   * Mudou o que já está na tela? O que se vê ao soltar é o que se grava (a partida arredondada), MENOS quando o ponteiro voltou ao ponto onde apertou: aí a pessoa desistiu, mesmo que a medida de partida
   * esteja fora dos limites e eles a movessem (a nota sempre tem tamanho, o guardado ou o padrão de 176 × 104; isto só protege uma partida fracionária ou sem sentido).
   */
  const mudou = (t: TamanhoAdesivo, p: Ponto): boolean =>
    alvo !== null
    && (Math.round((p.x - inicio.x) / zoom) !== 0 || Math.round((p.y - inicio.y) / zoom) !== 0)
    && (t.largura !== Math.round(alvo.largura) || t.altura !== Math.round(alvo.altura));

  const agir = (p: Ponto): void => {
    if (!alvo) return;
    limparTimer();
    fase = "esticando";
    o.aoPegar(alvo.adesivoId, p);
    o.aoAndar(alvo.adesivoId, tamanhoEm(p));
  };

  const cancelar = (): void => {
    const estava = fase, a = alvo;
    zerar();
    if (estava === "esticando" && a) {
      try { o.aoDesistir(a.adesivoId); } finally { o.aoLargar(); }
    }
  };

  return {
    fase: () => fase,

    apertar(e, a, z) {
      if (fase !== "nada") cancelar(); // sobra de um gesto cujo "soltar" se perdeu: larga sem gravar
      if (!(z >= ZOOM_MIN_ARRASTO)) return false; // inclui zoom sem sentido (NaN)
      fase = "espera";
      id = e.id;
      mouse = e.mouse;
      alvo = a;
      zoom = z;
      inicio = { x: e.x, y: e.y };
      ultimo = inicio;
      if (!mouse) parar = agendar(() => { parar = null; if (fase === "espera") agir(ultimo); }, SEGURAR_TOQUE_MS);
      return true;
    },

    mover(e) {
      if (fase === "nada" || e.id !== id) return false;
      const p = { x: e.x, y: e.y };
      ultimo = p;
      if (fase === "esticando") {
        if (alvo) o.aoAndar(alvo.adesivoId, tamanhoEm(p));
        return true;
      }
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
      const estava = fase, a = alvo;
      if (estava === "esticando" && a) {
        const tam = tamanhoEm({ x: e.x, y: e.y });
        const gravar = mudou(tam, { x: e.x, y: e.y });
        zerar();
        try {
          if (gravar) o.aoSoltar(a.adesivoId, tam);
          else o.aoDesistir(a.adesivoId);
        } finally { o.aoLargar(); }
        return true;
      }
      zerar();
      return false; // espera = clique ou toque simples
    },

    cancelar,

    reavaliar() {},
  };
}
