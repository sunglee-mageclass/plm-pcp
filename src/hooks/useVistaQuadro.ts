// Mural — zoom, arrastar e a vista guardada por pessoa (Task 5). O `alvoRef` é a CAIXA que recorta (e a raiz do `IntersectionObserver` das fotos); o `conteudoRef` é o
// quadro, que recebe `transform: translate() scale()` com `transform-origin: 0 0`. A conta é de `@/lib/mural/vista`; aqui ficam o gesto, o transform e a gravação.
//
// Por que o transform é escrito DIRETO no elemento (e não por `style={{…}}`): a roda e o arrasto disparam dezenas de eventos por segundo e o quadro tem ~300 peças. O
// elemento é atualizado na hora, sem passar pelo React; o estado `vista` só alimenta a barra (o "%"), que é pequena.
//
// Gestos (tudo em `pointer events` + `wheel` + os `gesture*` do Safari, SEM biblioteca):
//  · Ctrl/⌘ + roda = zoom no ponteiro: é assim que Chrome, Edge e Firefox entregam a PINÇA do trackpad (e o Ctrl + roda do mouse). Roda sem modificador = arrastar o quadro
//    (dois dedos no trackpad; Shift + roda comum = na horizontal). `passive: false`, senão não dá para impedir a página de rolar;
//  · Safari desktop: a pinça do trackpad chega como `gesturestart/gesturechange/gestureend` (não padrão): `preventDefault` em todos (senão o Safari amplia a PÁGINA) e zoom
//    pela razão entre o `scale` de agora e o anterior, com o ponto fixo em (clientX, clientY);
//  · 1 ponteiro = arrastar, mas só depois de andar `LIMIAR_ARRASTO` px: antes disso é um CLIQUE e chega à peça. O ponteiro só é capturado depois do limiar (capturar na
//    descida redireciona o clique para a caixa e a peça nunca abriria). Depois de um arrasto de verdade, o clique que o navegador manda é engolido na fase de captura;
//  · 2 ponteiros = pinça (razão das distâncias; o centro entre os dedos é o ponto fixo e também arrasta). Nunca vira clique;
//  · ARRASTAR A PEÇA (Task 15B; D29–D32): este hook é o ÚNICO árbitro dos ponteiros da janela. Um elemento marcado com `data-mural-pega` ("isto não é fundo do quadro") entrega o aperto
//    à máquina pura `criarGestoPeca` (`@/lib/mural/arrasto`): se ela pega o ponteiro, o quadro NÃO arrasta naquele gesto. Visual direto no DOM (nenhuma peça é redesenhada): uma SOMBRA
//    (clone da peça em `sombraRef`, irmã da janela) segue o ponteiro, a peça de origem ganha `data-mural-arrastando` e o bloco válido sob o ponteiro `data-mural-destino`. Perto da borda
//    o quadro anda sozinho (rAF, POR TEMPO: 16 px a cada 16,7 ms na borda, igual a 60 ou 120 Hz); Escape, `pointercancel`, 2º dedo e `blur` largam a peça sem pedir nada. Coisa nova que se arrasta entra por aqui, nunca com listener próprio.
//  · ARRASTAR O ADESIVO (Task 12): o adesivo que a pessoa pode mexer leva `data-mural-pega="adesivo"` (+ `data-mural-adesivo=<id>`); o aperto vai à MESMA máquina (`criarGestoPeca`, segunda instância: mesmo limiar do mouse, mesmo
//    segurar do toque, mesmo zoom mínimo de 35%, mesmo Escape/2º dedo/blur) e a MESMA sombra. Soltar dentro da janela entrega o canto do adesivo (coordenadas do quadro, `telaParaQuadro`) a `adesivos.aoSoltar`; soltar fora não grava. Com a ferramenta
//    "Adesivo" ligada (`adesivos.colando()`), o clique que NÃO foi arrasto cola em vez de abrir a peça: passa pelo `click` de captura que já engole o clique do fim do arrasto, antes de a peça ou a vaga de baixo o verem.
//  · ESTICAR O ADESIVO (Task 12R): a alça do canto de baixo e da direita da nota leva `data-mural-pega="adesivo-alca"` (testada ANTES da marca do adesivo, que a contém) e o aperto vai à 3ª máquina (`criarGestoEsticar`, `@/lib/mural/estica`):
//    mesmo limiar do mouse, mesmo segurar do toque, mesmo zoom mínimo de 35%, mesmo Escape/2º dedo/blur. Os adesivos não se sobrepõem (Task 12R3): ao pegar a alça o quadro entrega quem corta o tamanho nos vizinhos (`limitarEstica`), e o corte vale durante o gesto e ao soltar. Sem sombra e sem auto-scroll: o quadro fica parado e o tamanho novo é escrito DIRETO na nota (`style.width/height`) durante o gesto
//    (nenhuma peça é redesenhada); UMA gravação ao soltar (`adesivos.aoEsticar`) e o clique do fim do gesto é engolido. Se a gravação não vale (recusa, conflito de versão), a nota volta ao que o React tinha escrito nela.
//    A máquina é um item da lista `maquinas`: as três respondem juntas a mover/soltar/cancelar. O hook também mantém `--mural-zoom` no quadro (o tamanho do alvo de toque da alça, em CSS, é dividido por ele).
// A vista é guardada com atraso de 800 ms (`useUserPref("ui", "mural", chavePref)`), só quando a PESSOA mexe: o "caber" automático da abertura nunca é gravado.
// `chavePref` não muda sem remontar o componente (o `MuralQuadro` usa `key={chavePref}`): `mexeuRef`/`iniciouRef` nunca zeram e o `useUserPref` guarda a chave do 1º render.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useUserPref } from "@/hooks/useUiPrefs";
import { telaParaQuadro } from "@/lib/mural/ancora";
import { LIMIAR_ARRASTO, LIMIAR_ARRASTO_TOQUE, criarGestoPeca, passoAutoScroll, type AlvoDoGesto, type FaseGesto, type GestoPeca } from "@/lib/mural/arrasto";
import { criarGestoEsticar, type AlvoDaEstica, type FaseEstica, type TamanhoAdesivo } from "@/lib/mural/estica";
import type { Pega } from "@/lib/mural/troca";
import { caberNaTela, prefParaVista, transformDaVista, vistaParaPref, vistaVisivel, zoomNoPonto, type Vista } from "@/lib/mural/vista";

/** Quanto cada clique em "+" / "−" aproxima / afasta. */
const PASSO = 1.25;
const ATRASO_GRAVAR_MS = 800;
/** Depois de um arrasto, o clique que o navegador manda em seguida é engolido; passado este tempo, o próximo clique (ex.: Enter no teclado) vale. */
const ENGOLIR_CLIQUE_MS = 300;
/** Folga (px) que o foco por teclado deixa entre a peça e a borda da caixa. */
const MARGEM_FOCO = 16;
/** Teto do expoente do zoom de UM evento de roda: Ctrl + roda de mouse (deltaY ≈ 100) daria ×2,7 por giro; com o teto dá no máximo ×1,28 (≈ o passo do "+"). A pinça do trackpad manda deltas pequenos e passa livre. */
const MAX_EXPOENTE_RODA = 0.25;

type Ponto = { x: number; y: number };
/** O que o árbitro pede a cada máquina de gesto (a da peça, a do adesivo e, depois, a de esticar): quem está com o ponteiro responde, as outras estão em "nada". */
type Maquina = Pick<GestoPeca, "mover" | "soltar" | "cancelar" | "reavaliar"> & { fase(): FaseGesto | FaseEstica };
/** `x`/`y` = onde o ponteiro estava no último movimento (antes de passar o limiar, onde apertou): o arrasto soma só o que andou desde lá, sobre a vista de AGORA. */
type Arrasto = { id: number; x: number; y: number; passou: boolean };
/** O `GestureEvent` do Safari (não padrão; o TS não o conhece). */
type EventoGesto = Event & { scale: number; clientX: number; clientY: number };
type Pinca = { dist: number; cx: number; cy: number };

/** O que o quadro pede a quem o usa para a peça poder ser arrastada. O objeto tem de ser ESTÁVEL (`useMemo`): o hook guarda numa ref e nunca refaz os ouvintes por ele. */
export type PecasDoQuadro = {
  /** Esta chave de destino (bloco de lançamento, painel ou faixa) pode receber ESTA peça? Quem responde também recusa o lugar onde ela já está. */
  destinoValido(blocoChave: string, pecaId: string): boolean;
  /** Soltou a peça sobre um destino válido (≠ o de origem): abre o pedido de troca. */
  aoSoltar(pecaId: string, blocoChave: string): void;
  /** Tentou pegar uma peça que não sai do lugar (lançada, com pedido, ou a pessoa não tem a opção Mover). */
  aoAvisar(pega: Exclude<Pega, "livre">): void;
};

/** O que o quadro pede a quem o usa para os ADESIVOS (Task 12). OBJETO ESTÁVEL (`useMemo`), como `PecasDoQuadro`. Sem ele o hook ignora `data-mural-pega="adesivo"` e a ferramenta. */
export type AdesivosDoQuadro = {
  /** A ferramenta "Adesivo" está ligada agora? Lido na hora do clique. */
  colando(): boolean;
  /** Clicou no quadro com a ferramenta ligada: `p` = o ponto, em coordenadas do quadro (sem zoom). */
  aoColar(p: { x: number; y: number }): void;
  /** Soltou o adesivo dentro da janela: `p` = o canto de cima e à esquerda dele, em coordenadas do quadro (sem zoom). */
  aoSoltar(adesivoId: string, p: { x: number; y: number }): void;
  /** Soltou a alça de tamanho com um tamanho diferente (Task 12R): `tamanho` em px do quadro, já arredondado e dentro dos limites. Devolve `true` (ou uma promessa de `true`) quando a gravação valeu; `false` devolve a nota ao tamanho de antes. */
  aoEsticar(adesivoId: string, tamanho: TamanhoAdesivo): boolean | Promise<boolean>;
  /**
   * Os adesivos não se sobrepõem (Task 12R3): chamado UMA vez ao pegar a alça, devolve quem corta o tamanho pedido até o adesivo não encostar num vizinho (com os vizinhos já resolvidos, sem medir a cada movimento do ponteiro),
   * ou `undefined` quando não há o que cortar. Sem este membro só valem os limites de 128–480 × 96–480.
   */
  limitarEstica?(adesivoId: string): ((pedido: TamanhoAdesivo) => TamanhoAdesivo) | undefined;
};

const PEGAS: readonly Pega[] = ["livre", "lancada", "pendente", "sem_permissao"];
/** O que se tira do clone da peça: nada da sombra pode ser "a peça" (para o quadro, a marca da peça aberta, o foco, o leitor de tela). */
const ATRIBUTOS_FORA_DO_CLONE = ["data-mural-peca", "data-mural-pega", "data-mural-adesivo", "data-mural-arrastando", "data-selecionada", "title", "aria-label", "role"];
const noIntervalo = (n: number, min: number, max: number): number => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min);

export type VistaQuadro = {
  vista: Vista;
  alvoRef: RefObject<HTMLDivElement | null>;
  conteudoRef: RefObject<HTMLDivElement | null>;
  aproximar: () => void;
  afastar: () => void;
  caber: () => void;
  arrastando: boolean;
  /** A vista de AGORA (a do transform no DOM), sem esperar um render: quem mede o quadro para os adesivos precisa dela na hora. */
  vistaAtual: () => Vista;
};

export function useVistaQuadro(chavePref: string, pecas?: PecasDoQuadro, adesivos?: AdesivosDoQuadro): VistaQuadro & { sombraRef: RefObject<HTMLDivElement | null> } {
  // `[]` literal de propósito: `initial` do `useUserPref` tem de ser estático
  const [guardada, guardar] = useUserPref("ui", "mural", chavePref, []);
  const alvoRef = useRef<HTMLDivElement>(null);
  const conteudoRef = useRef<HTMLDivElement>(null);
  /** Onde a sombra da peça arrastada nasce: um <div> vazio, irmão da janela, FORA do quadro que recebe o zoom (quem usa o hook o desenha). */
  const sombraRef = useRef<HTMLDivElement>(null);
  /** O que o quadro pede para arrastar a peça, sempre o de agora: os ouvintes são feitos uma vez só (dependem só de `mudar`). */
  const pecasRef = useRef(pecas);
  useEffect(() => { pecasRef.current = pecas; });
  /** O mesmo para os adesivos (Task 12). */
  const adesivosRef = useRef(adesivos);
  useEffect(() => { adesivosRef.current = adesivos; });
  const vistaRef = useRef<Vista>({ zoom: 1, x: 0, y: 0 });
  const [vista, setVista] = useState<Vista>(vistaRef.current);
  const [arrastando, setArrastando] = useState(false);
  /** A pessoa já mexeu na vista: daqui em diante uma vista guardada que chegue (ou o eco da nossa própria gravação) não a troca mais. */
  const mexeuRef = useRef(false);
  const iniciouRef = useRef(false);
  /** O setter do `useUserPref` é uma função nova a cada render e carrega a CHAVE daquele render: o timer usa sempre o último. */
  const guardarRef = useRef(guardar);
  useEffect(() => { guardarRef.current = guardar; });
  const pendenteRef = useRef<{ vista: Vista; timer: ReturnType<typeof setTimeout> } | null>(null);

  /** Tamanho da caixa (tela) e do quadro (conteúdo). `offsetWidth/Height` é o tamanho SEM o transform; `getBoundingClientRect` já vem escalado. */
  const medir = useCallback(() => {
    const a = alvoRef.current, c = conteudoRef.current;
    if (!a || !c) return null;
    return { tela: { w: a.clientWidth, h: a.clientHeight }, conteudo: { w: c.offsetWidth, h: c.offsetHeight } };
  }, []);

  const aplicar = useCallback((v: Vista) => {
    vistaRef.current = v;
    const c = conteudoRef.current;
    if (c) {
      c.style.transform = transformDaVista(v);
      c.style.setProperty("--mural-zoom", String(v.zoom)); // o alvo de toque da alça de tamanho do adesivo é dividido por ele (CSS)
    }
    setVista(v);
  }, []);

  const gravarJa = useCallback(() => {
    const p = pendenteRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendenteRef.current = null;
    guardarRef.current(vistaParaPref(p.vista));
  }, []);

  /** Toda mudança que vem da PESSOA passa por aqui: aplica e agenda a gravação (cada gesto adia a anterior). */
  const mudar = useCallback((v: Vista) => {
    const a = vistaRef.current;
    if (v.zoom === a.zoom && v.x === a.x && v.y === a.y) return; // nada mudou (ex.: roda já no limite): não conta como "mexeu", não redesenha, não reagenda a gravação
    mexeuRef.current = true;
    aplicar(v);
    if (pendenteRef.current) clearTimeout(pendenteRef.current.timer);
    pendenteRef.current = { vista: v, timer: setTimeout(gravarJa, ATRASO_GRAVAR_MS) };
  }, [aplicar, gravarJa]);

  // Fechar o quadro (trocar de aba, trocar a coleção) com gravação pendente: grava agora, senão a vista se perde.
  useEffect(() => gravarJa, [gravarJa]);

  useLayoutEffect(() => {
    if (conteudoRef.current) conteudoRef.current.style.transformOrigin = "0 0";
  }, []);

  // Abre na vista guardada (se ainda deixa o quadro na tela); senão, com o quadro inteiro. A guardada pode chegar DEPOIS (o espelho local vem primeiro, o banco depois):
  // vale enquanto a pessoa não mexeu. O "caber" automático só acontece na abertura e nunca é gravado.
  const textoGuardado = guardada.join("\u0001");
  useLayoutEffect(() => {
    if (mexeuRef.current) return;
    const m = medir();
    const salva = prefParaVista(guardada);
    if (salva && (!m || vistaVisivel(salva, m.conteudo, m.tela))) aplicar(salva);
    else if (!iniciouRef.current) aplicar(m ? caberNaTela(m.conteudo, m.tela) : { zoom: 1, x: 0, y: 0 });
    iniciouRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textoGuardado]);

  useEffect(() => {
    const alvo = alvoRef.current;
    if (!alvo) return;
    const ponteiros = new Map<number, Ponto>();
    let arrasto: Arrasto | null = null;
    let pinca: Pinca | null = null;
    let moveu = false;
    let engolir = false;
    let timerEngolir: ReturnType<typeof setTimeout> | undefined;

    const local = (e: { clientX: number; clientY: number }): Ponto => {
      const r = alvo.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const capturar = (id: number) => { try { alvo.setPointerCapture?.(id); } catch { /* o ponteiro já se foi */ } };
    const soltar = (id: number) => { try { if (alvo.hasPointerCapture?.(id)) alvo.releasePointerCapture?.(id); } catch { /* idem */ } };

    // ── a peça na mão (Task 15B) ──
    /** O ponteiro e o ponto em que a peça foi apertada; a peça (botão) e o bloco de destino destacado agora. */
    let idDaPeca = -1;
    let apertouEm: Ponto = { x: 0, y: 0 };
    let elPeca: HTMLElement | null = null;
    let destaque: { chave: string; el: Element } | null = null;
    /** O clone que segue o ponteiro e o ponto da peça (em px SEM zoom) que está sob o ponteiro. */
    let clone: HTMLElement | null = null;
    let pega: Ponto = { x: 0, y: 0 };
    let ultimoPonto: Ponto = { x: 0, y: 0 };
    let raf = 0;
    /** O `timestamp` do quadro anterior do auto-scroll (`null` = o laço acabou de nascer: o 1º quadro só marca o relógio, não anda). */
    let ultimoQuadro: number | null = null;
    let teclaEscutada = false;

    /**
     * Chave do destino sob o ponto (coordenadas da janela); só vale se o elemento está dentro do quadro (soltar fora dele = nada). A zona MAIS INTERNA decide: o bloco de lançamento
     * (`data-mural-bloco`), senão o painel da subcoleção ou a faixa da coleção (`data-mural-zona`; Task 16E). O mesmo lugar pode ter a mesma chave em mais de um elemento (o painel e o bloco
     * "Sem lançamento" dele): por isso o ELEMENTO achado fica guardado (`zonaSob`) e é ele que ganha a moldura, nunca "o primeiro com esta chave".
     */
    let zonaSob: { chave: string; el: Element } | null = null;
    const blocoSob = (p: Ponto): string | null => {
      zonaSob = null;
      const r = alvo.getBoundingClientRect();
      let el = document.elementFromPoint?.(p.x + r.left, p.y + r.top);
      // um ADESIVO por cima do ponto (Task 12) nunca esconde o destino da troca: vale o que está por baixo dele (a nota, a etiqueta recolhida e o botão de recolher, `data-mural-adesivo-ctl`, Task 12R2)
      const doAdesivo = "[data-mural-adesivo], [data-mural-adesivo-ctl]";
      if (el?.closest?.(doAdesivo)) el = document.elementsFromPoint?.(p.x + r.left, p.y + r.top)?.find((o) => !o.closest(doAdesivo)) ?? null;
      if (!el || !alvo.contains(el)) return null;
      const zona = el.closest("[data-mural-bloco], [data-mural-zona]");
      const chave = zona?.getAttribute("data-mural-bloco") ?? zona?.getAttribute("data-mural-zona") ?? null;
      if (zona && chave !== null) zonaSob = { chave, el: zona };
      return chave;
    };
    const marcarDestino = (chave: string | null) => {
      if (chave !== null && chave === destaque?.chave && destaque.el.isConnected && destaque.el === zonaSob?.el) return;
      destaque?.el.removeAttribute("data-mural-destino");
      destaque = null;
      if (chave === null) return;
      // o elemento é o que `blocoSob` acabou de achar (a máquina do gesto o chama logo antes de cada `aoAndar`); sem ele, o 1º bloco com a chave
      const el = zonaSob?.chave === chave ? zonaSob.el : Array.from(alvo.querySelectorAll("[data-mural-bloco]")).find((b) => b.getAttribute("data-mural-bloco") === chave);
      if (!el) return;
      el.setAttribute("data-mural-destino", "true");
      destaque = { chave, el };
    };
    /** A sombra: o ponto da peça que foi pego fica sob o ponteiro, na escala de agora (a roda no meio do arrasto muda o zoom). */
    const posicionarSombra = (p: Ponto) => {
      if (!clone) return;
      const z = vistaRef.current.zoom;
      clone.style.transform = `translate(${p.x - pega.x * z}px, ${p.y - pega.y * z}px) scale(${z})`;
    };
    const aoTecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (fase() !== "arrastando" && fase() !== "esticando")) return;
      e.preventDefault(); // é do arrasto: não sai também da tela cheia
      cancelarGestos();
    };
    /** Auto-scroll POR TEMPO (D32): a distância depende do tempo decorrido entre os quadros (o `timestamp` do rAF), não de quantos quadros a tela desenha por segundo (60 Hz = 120 Hz). */
    const laco = (agora: number) => {
      raf = 0;
      if (fase() !== "arrastando") return;
      const t = Number.isFinite(agora) ? agora : performance.now();
      const dt = ultimoQuadro === null ? 0 : t - ultimoQuadro;
      ultimoQuadro = t;
      const d = passoAutoScroll(ultimoPonto, { w: alvo.clientWidth, h: alvo.clientHeight }, dt);
      if (d.x !== 0 || d.y !== 0) {
        const v = vistaRef.current;
        mudar({ ...v, x: v.x + d.x, y: v.y + d.y });
        reavaliarGestos(); // o quadro andou por baixo do ponteiro parado: o bloco sob ele pode ser outro
      }
      raf = requestAnimationFrame(laco);
    };

    /** O visual de uma peça (ou adesivo) na mão: a sombra nasce no ponteiro, a de origem fica apagada, o quadro anda sozinho perto da borda e o Escape larga. É o MESMO para a peça e para o adesivo. */
    const pegarVisual = (p: Ponto) => {
      moveu = true; // houve arrasto de verdade: o clique que o navegador manda em seguida é engolido
      ultimoPonto = p;
      capturar(idDaPeca);
      setArrastando(true);
      const el = elPeca, sombra = sombraRef.current;
      if (el) el.setAttribute("data-mural-arrastando", "true");
      if (el && sombra) {
        const a = alvo.getBoundingClientRect(), r = el.getBoundingClientRect(), z = vistaRef.current.zoom;
        pega = { x: noIntervalo((p.x - (r.left - a.left)) / z, 0, r.width / z), y: noIntervalo((p.y - (r.top - a.top)) / z, 0, r.height / z) };
        clone = el.cloneNode(true) as HTMLElement;
        for (const atributo of ATRIBUTOS_FORA_DO_CLONE) clone.removeAttribute(atributo);
        for (const alca of Array.from(clone.querySelectorAll("[data-mural-pega]"))) alca.remove(); // a alça de tamanho do adesivo (Task 12R) não vai na sombra: a sombra não é "um adesivo que se estica"
        clone.setAttribute("aria-hidden", "true");
        clone.tabIndex = -1;
        clone.style.transformOrigin = "0 0";
        clone.style.opacity = "0.85";
        clone.classList.add("shadow-xl");
        sombra.textContent = "";
        sombra.appendChild(clone);
        posicionarSombra(p);
      }
      window.addEventListener("keydown", aoTecla, true); // na captura: antes do Esc da tela cheia
      teclaEscutada = true;
      ultimoQuadro = null;
      if (!raf) raf = requestAnimationFrame(laco);
    };
    const largarVisual = () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      ultimoQuadro = null;
      if (teclaEscutada) { window.removeEventListener("keydown", aoTecla, true); teclaEscutada = false; }
      elPeca?.removeAttribute("data-mural-arrastando");
      for (const marcada of Array.from(alvo.querySelectorAll("[data-mural-arrastando]"))) marcada.removeAttribute("data-mural-arrastando"); // a peça pode ter sido refeita por uma releitura
      marcarDestino(null);
      for (const marcado of Array.from(alvo.querySelectorAll("[data-mural-destino]"))) marcado.removeAttribute("data-mural-destino");
      if (sombraRef.current) sombraRef.current.textContent = "";
      clone = null;
      elPeca = null;
      setArrastando(false); // no cancelamento o ponteiro segue apertado: o 2º dedo (pinça) liga de novo logo em seguida
    };

    const gesto = criarGestoPeca({
      blocoSob,
      destinoValido: (k, pecaId) => pecasRef.current?.destinoValido(k, pecaId) ?? false,
      aoPegar: (_pecaId, p) => pegarVisual(p),
      aoAndar: (p, destino) => {
        ultimoPonto = p;
        posicionarSombra(p);
        marcarDestino(destino);
      },
      aoLargar: largarVisual,
      aoSoltar: (pecaId, blocoChave) => pecasRef.current?.aoSoltar(pecaId, blocoChave),
      aoAvisar: (pegaDaPeca) => pecasRef.current?.aoAvisar(pegaDaPeca),
    });

    // ── o adesivo na mão (Task 12): a MESMA máquina, com um "destino" só (a janela inteira) ──
    /** Onde o ponteiro foi solto (coordenadas da janela): o canto do adesivo sai daqui. */
    let soltouEm: Ponto = { x: 0, y: 0 };
    /** O canto de cima e à esquerda do adesivo solto, em coordenadas do QUADRO: onde a sombra está, pela vista de agora (o ponto pego fica sob o ponteiro). */
    const cantoDoAdesivo = (): Ponto => {
      const v = vistaRef.current;
      return telaParaQuadro({ x: soltouEm.x - pega.x * v.zoom - (alvo.clientLeft || 0), y: soltouEm.y - pega.y * v.zoom - (alvo.clientTop || 0) }, v);
    };
    const gestoAd = criarGestoPeca({
      blocoSob: (p) => (p.x >= 0 && p.y >= 0 && p.x <= alvo.clientWidth && p.y <= alvo.clientHeight ? "quadro" : null), // soltar fora da janela não grava
      destinoValido: () => true,
      aoPegar: (_id, p) => pegarVisual(p),
      aoAndar: (p) => { ultimoPonto = p; posicionarSombra(p); },
      aoLargar: largarVisual,
      aoSoltar: (adesivoId) => adesivosRef.current?.aoSoltar(adesivoId, cantoDoAdesivo()),
      aoAvisar: () => {},
    });
    // ── a alça de tamanho do adesivo na mão (Task 12R): a 3ª máquina; sem sombra, sem destino, sem auto-scroll ──
    /** A nota (`data-mural-adesivo`) que está sendo esticada e o que o React tinha escrito nela (`style.width/height`) quando o gesto começou: é o que volta se o gesto não vale. */
    let elEstica: HTMLElement | null = null;
    let escritoPeloReact: { largura: string; altura: string } | null = null;
    const devolverTamanho = (el: HTMLElement, antes: { largura: string; altura: string }, aindaMeu?: TamanhoAdesivo) => {
      // só devolve o que o gesto escreveu: se o React já pôs um tamanho novo (a releitura do quadro chegou), esse vale
      if (aindaMeu && (el.style.width !== `${aindaMeu.largura}px` || el.style.height !== `${aindaMeu.altura}px`)) return;
      el.style.width = antes.largura;
      el.style.height = antes.altura;
    };
    const gestoEs = criarGestoEsticar({
      aoPegar: () => {
        moveu = true; // houve gesto de verdade: o clique que o navegador manda em seguida é engolido
        capturar(idDaPeca);
        if (elEstica) escritoPeloReact = { largura: elEstica.style.width, altura: elEstica.style.height };
        alvo.style.cursor = "nwse-resize"; // a captura do ponteiro faz valer o cursor da janela, não o da alça
        window.addEventListener("keydown", aoTecla, true);
        teclaEscutada = true;
      },
      aoAndar: (_id, tam) => {
        if (!elEstica) return;
        elEstica.style.width = `${tam.largura}px`;
        elEstica.style.height = `${tam.altura}px`;
      },
      aoSoltar: (id, tam) => {
        const el = elEstica, antes = escritoPeloReact;
        // o tamanho novo fica na nota enquanto o servidor responde (nada pisca de volta); se a gravação não vale, a nota volta
        void Promise.resolve(adesivosRef.current?.aoEsticar(id, tam) ?? false)
          .catch(() => false)
          .then((valeu) => { if (!valeu && el && antes) devolverTamanho(el, antes, tam); });
      },
      aoDesistir: () => { if (elEstica && escritoPeloReact) devolverTamanho(elEstica, escritoPeloReact); },
      aoLargar: () => {
        alvo.style.cursor = "";
        if (teclaEscutada) { window.removeEventListener("keydown", aoTecla, true); teclaEscutada = false; }
        elEstica = null;
        escritoPeloReact = null;
      },
    });

    // A cola das máquinas é uma LISTA (Task 12R): quem está com o ponteiro é UMA delas; as outras estão em "nada" e devolvem `false`/não fazem nada. Ferramenta nova = uma máquina a mais aqui
    // (e o `apertar` dela em `aoApertar`), nunca um `||` a mais em cada função.
    const maquinas: readonly Maquina[] = [gesto, gestoAd, gestoEs];
    const fase = (): FaseGesto | FaseEstica => maquinas.find((mq) => mq.fase() !== "nada")?.fase() ?? "nada";
    const cancelarGestos = () => { for (const mq of maquinas) mq.cancelar(); };
    const moverGesto = (e: { id: number } & Ponto): boolean => { for (const mq of maquinas) if (mq.mover(e)) return true; return false; };
    const soltarGesto = (e: { id: number } & Ponto): boolean => { for (const mq of maquinas) if (mq.soltar(e)) return true; return false; };
    const reavaliarGestos = () => { for (const mq of maquinas) mq.reavaliar(); };

    /** O elemento marcado `data-mural-pega` sob o aperto (a peça), com o que a máquina precisa saber dele; `null` = é o fundo do quadro. */
    const pecaDoAperto = (e: PointerEvent): { el: HTMLElement; alvo: AlvoDoGesto } | null => {
      if (!pecasRef.current) return null;
      const el = (e.target as Element | null)?.closest?.("[data-mural-pega]") as HTMLElement | null | undefined;
      if (!el || !alvo.contains(el)) return null;
      const pegaDaPeca = el.getAttribute("data-mural-pega") as Pega | null;
      const pecaId = el.getAttribute("data-mural-peca");
      if (!pecaId || !pegaDaPeca || !PEGAS.includes(pegaDaPeca)) return null;
      return { el, alvo: { pecaId, pega: pegaDaPeca, blocoChave: el.closest("[data-mural-bloco]")?.getAttribute("data-mural-bloco") ?? null } };
    };

    /** A ALÇA de tamanho sob o aperto (marcada `data-mural-pega="adesivo-alca"`: só nos adesivos que a pessoa pode mexer), com a nota dela e o tamanho de AGORA em px do quadro (a medida da tela dividida pelo zoom); `null` = não é a alça. */
    const alcaDoAperto = (e: PointerEvent): { el: HTMLElement; alvo: AlvoDaEstica } | null => {
      if (!adesivosRef.current) return null;
      const alca = (e.target as Element | null)?.closest?.('[data-mural-pega="adesivo-alca"]');
      if (!alca || !alvo.contains(alca)) return null;
      const el = alca.closest("[data-mural-adesivo]") as HTMLElement | null;
      const id = el?.getAttribute("data-mural-adesivo");
      if (!el || !id) return null;
      const r = el.getBoundingClientRect(), z = vistaRef.current.zoom;
      return { el, alvo: { adesivoId: id, largura: r.width / z, altura: r.height / z, limitar: adesivosRef.current.limitarEstica?.(id) } };
    };

    /** O adesivo sob o aperto (marcado `data-mural-pega="adesivo"`: só os que a pessoa pode mexer), com o que a máquina precisa saber dele; `null` = não é adesivo (ou o quadro não recebeu `adesivos`). */
    const adesivoDoAperto = (e: PointerEvent): { el: HTMLElement; alvo: AlvoDoGesto } | null => {
      if (!adesivosRef.current) return null;
      const el = (e.target as Element | null)?.closest?.('[data-mural-pega="adesivo"]') as HTMLElement | null | undefined;
      if (!el || !alvo.contains(el)) return null;
      const id = el.getAttribute("data-mural-adesivo");
      return id ? { el, alvo: { pecaId: id, pega: "livre", blocoChave: null } } : null;
    };

    const aoApertar = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        if (e.button !== 0) return;
        ponteiros.clear(); // mouse é um só: sobra de um "soltar" fora da janela não vira pinça
        cancelarGestos(); // …nem sobra de uma peça (ou adesivo) que ficou na mão
      }
      engolir = false;
      clearTimeout(timerEngolir);
      if (ponteiros.size >= 2) return; // 3º dedo: ignora
      const p = local(e);
      ponteiros.set(e.pointerId, p);
      if (ponteiros.size === 1) {
        pinca = null;
        moveu = false;
        // a ALÇA do adesivo é testada antes do adesivo (que a contém): puxá-la estica, nunca move a nota. Se a máquina não a pega (zoom abaixo de 35%), quem arrasta é o quadro
        const daAlca = alcaDoAperto(e);
        if (daAlca) {
          if (gestoEs.apertar({ id: e.pointerId, mouse: e.pointerType === "mouse", x: p.x, y: p.y }, daAlca.alvo, vistaRef.current.zoom)) {
            idDaPeca = e.pointerId;
            apertouEm = p;
            elEstica = daAlca.el;
            arrasto = null;
            return;
          }
          arrasto = { id: e.pointerId, x: p.x, y: p.y, passou: false };
          return;
        }
        // o ADESIVO fica por cima das peças: se o aperto é nele, é dele
        const doAdesivo = adesivoDoAperto(e);
        if (doAdesivo && gestoAd.apertar({ id: e.pointerId, mouse: e.pointerType === "mouse", x: p.x, y: p.y }, doAdesivo.alvo, vistaRef.current.zoom)) {
          idDaPeca = e.pointerId;
          apertouEm = p;
          elPeca = doAdesivo.el;
          arrasto = null;
          return;
        }
        const daPeca = pecaDoAperto(e);
        if (daPeca && gesto.apertar({ id: e.pointerId, mouse: e.pointerType === "mouse", x: p.x, y: p.y }, daPeca.alvo, vistaRef.current.zoom)) {
          // a peça fica com este ponteiro: o quadro só arrasta se a máquina ceder (toque que andou antes de segurar)
          idDaPeca = e.pointerId;
          apertouEm = p;
          elPeca = daPeca.el;
          arrasto = null;
          return;
        }
        arrasto = { id: e.pointerId, x: p.x, y: p.y, passou: false };
        return;
      }
      // 2º ponteiro: vira pinça, que nunca é clique
      cancelarGestos();
      const [a, b] = Array.from(ponteiros.values());
      pinca = { dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      arrasto = null;
      moveu = true;
      for (const id of ponteiros.keys()) capturar(id);
      setArrastando(true);
    };

    const aoMover = (e: PointerEvent) => {
      if (!ponteiros.has(e.pointerId)) return;
      // Soltou o mouse FORA da janela antes de o arrasto começar (sem captura ainda): o `pointerup` não chegou aqui. Quando o mouse volta com o botão já solto, é um "soltar".
      // (a peça que estava na mão NÃO é largada em lugar nenhum: não se sabe onde o botão foi solto)
      if (e.pointerType === "mouse" && (e.buttons & 1) === 0) { cancelarGestos(); aoSoltar(e); return; }
      const p = local(e);
      ponteiros.set(e.pointerId, p);
      if (ponteiros.size === 2 && pinca) {
        const [a, b] = Array.from(ponteiros.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        const antes = pinca;
        let v = vistaRef.current;
        if (antes.dist > 0 && dist > 0) v = zoomNoPonto(v, dist / antes.dist, antes.cx, antes.cy); // o centro de antes fica parado…
        pinca = { dist, cx, cy };
        mudar({ zoom: v.zoom, x: v.x + (cx - antes.cx), y: v.y + (cy - antes.cy) }); // …e anda junto com os dedos
        return;
      }
      if (fase() !== "nada") {
        // a peça apertada é dona deste ponteiro; só devolve `false` quando cede (toque que andou antes de segurar): aí o QUADRO arrasta, desde o ponto em que se apertou (sem zona morta)
        if (moverGesto({ id: e.pointerId, x: p.x, y: p.y })) return;
        arrasto = { id: e.pointerId, x: apertouEm.x, y: apertouEm.y, passou: false };
      }
      if (arrasto && arrasto.id === e.pointerId) {
        const dx = p.x - arrasto.x, dy = p.y - arrasto.y;
        if (!arrasto.passou) {
          if (Math.hypot(dx, dy) < (e.pointerType === "mouse" ? LIMIAR_ARRASTO : LIMIAR_ARRASTO_TOQUE)) return;
          arrasto.passou = true;
          moveu = true;
          capturar(e.pointerId);
          setArrastando(true);
        }
        arrasto.x = p.x;
        arrasto.y = p.y;
        const v = vistaRef.current; // a vista de AGORA: um "+" ou uma roda no meio do arrasto não é desfeito
        mudar({ ...v, x: v.x + dx, y: v.y + dy });
      }
    };

    const aoSoltar = (e: PointerEvent) => {
      if (!ponteiros.has(e.pointerId)) return;
      ponteiros.delete(e.pointerId);
      soltar(e.pointerId);
      soltouEm = local(e);
      if (soltarGesto({ id: e.pointerId, ...soltouEm })) moveu = true; // peça (ou adesivo) arrastada ou barrada: o clique seguinte é engolido (soltar sobre um destino abre o pedido)
      if (ponteiros.size === 1) {
        // da pinça para um dedo: o dedo que ficou continua arrastando a partir de onde está, sem pulo
        const [id, p] = Array.from(ponteiros.entries())[0];
        pinca = null;
        arrasto = { id, x: p.x, y: p.y, passou: true };
        return;
      }
      if (ponteiros.size === 0) {
        if (moveu) {
          engolir = true;
          clearTimeout(timerEngolir);
          timerEngolir = setTimeout(() => { engolir = false; }, ENGOLIR_CLIQUE_MS);
        }
        arrasto = null;
        pinca = null;
        moveu = false;
        setArrastando(false);
      }
    };

    /** `pointercancel` (o navegador tomou o gesto, ex.: ligação, alerta): a peça na mão é largada SEM pedir nada. */
    const aoCancelarPonteiro = (e: PointerEvent) => { cancelarGestos(); aoSoltar(e); };
    const aoPerderFoco = () => cancelarGestos();
    /** Toque longo (Android, iPad) abriria o menu do navegador no meio do gesto da peça. */
    const semMenuNoGesto = (e: Event) => { if (fase() !== "nada") e.preventDefault(); };

    /** A roda sobre um texto de adesivo que ainda tem para onde rolar naquele sentido (`data-mural-rolavel`, Task 12R): rola o texto (o navegador faz), o quadro não anda. No começo ou no fim do texto, ou sem sobra, a roda volta a ser do quadro. */
    const rolaPorDentro = (e: WheelEvent): boolean => {
      const el = (e.target as Element | null)?.closest?.("[data-mural-rolavel]") as HTMLElement | null | undefined;
      if (!el || !alvo.contains(el) || e.ctrlKey || e.metaKey || e.shiftKey) return false;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      if (!Number.isFinite(dy) || dy === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return false;
      if (el.scrollHeight - el.clientHeight <= 1) return false;
      return dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    };
    const aoRolar = (e: WheelEvent) => {
      if (rolaPorDentro(e)) return;
      e.preventDefault();
      const unidade = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; // linhas / páginas → px
      if (e.ctrlKey || e.metaKey) {
        // Ctrl/⌘ + roda = zoom no ponteiro. Ctrl (e a pinça do trackpad, que chega assim) com passos pequenos; ⌘ só vem de roda de verdade, então passo maior.
        const p = local(e);
        const expoente = -e.deltaY * unidade * (e.ctrlKey ? 0.01 : 0.0015);
        mudar(zoomNoPonto(vistaRef.current, Math.exp(Math.max(-MAX_EXPOENTE_RODA, Math.min(MAX_EXPOENTE_RODA, expoente))), p.x, p.y));
        reavaliarGestos();
        return;
      }
      // sem modificador = arrastar o quadro (dois dedos no trackpad); Shift + roda comum (só deltaY) = na horizontal (o macOS já manda como deltaX)
      let dx = e.deltaX * unidade, dy = e.deltaY * unidade;
      if (e.shiftKey && e.deltaX === 0) { dx = dy; dy = 0; }
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      const v = vistaRef.current;
      mudar({ ...v, x: v.x - dx, y: v.y - dy });
      reavaliarGestos();
    };

    // Safari desktop: pinça do trackpad. `scale` é acumulado desde o `gesturestart` (começa em 1), então o zoom vai pela razão com o `scale` anterior.
    let escalaGesto = 1;
    const aoIniciarGesto = (e: Event) => {
      e.preventDefault(); // senão o Safari amplia a página inteira
      const s = (e as EventoGesto).scale;
      escalaGesto = Number.isFinite(s) && s > 0 ? s : 1;
    };
    const aoMudarGesto = (e: Event) => {
      e.preventDefault();
      const g = e as EventoGesto;
      if (!Number.isFinite(g.scale) || g.scale <= 0) return;
      const razao = g.scale / escalaGesto;
      escalaGesto = g.scale;
      if (pinca) return; // o iOS manda estes eventos JUNTO com a pinça por ponteiros: quem faz o zoom são os ponteiros (senão aplicaria duas vezes)
      const p = local(g);
      mudar(zoomNoPonto(vistaRef.current, razao, p.x, p.y));
      reavaliarGestos();
    };
    const aoTerminarGesto = (e: Event) => {
      e.preventDefault();
      escalaGesto = 1;
    };

    const aoClicar = (e: MouseEvent) => {
      if (engolir) {
        engolir = false;
        clearTimeout(timerEngolir);
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      // A ferramenta "Adesivo" (Task 12): o clique de verdade (não o do teclado, que não tem ponto) cola um adesivo NESTE ponto e a peça, a vaga ou o botão de baixo nem o veem
      const ad = adesivosRef.current;
      if (!ad || e.detail === 0 || !ad.colando()) return;
      e.stopPropagation();
      e.preventDefault();
      const aqui = local(e);
      ad.aoColar(telaParaQuadro({ x: aqui.x - (alvo.clientLeft || 0), y: aqui.y - (alvo.clientTop || 0) }, vistaRef.current));
    };

    // Teclado: a caixa não rola (é um recorte); quem navega com Tab até uma peça fora da tela precisa que a vista ande até ela. Só foco de TECLADO (`:focus-visible`):
    // clicar numa peça com o mouse também a foca, e o quadro não pode dar um pulo por causa de um clique.
    const porTeclado = (el: Element) => { try { return el.matches(":focus-visible"); } catch { return true; } };
    const aoFocar = (e: FocusEvent) => {
      const el = e.target as Element | null;
      if (!el || el === alvo || !alvo.contains(el) || !porTeclado(el)) return;
      const t = alvo.getBoundingClientRect(), r = el.getBoundingClientRect();
      const ajuste = (ini: number, fim: number, tIni: number, tFim: number) =>
        ini < tIni + MARGEM_FOCO ? tIni + MARGEM_FOCO - ini : fim > tFim - MARGEM_FOCO ? tFim - MARGEM_FOCO - fim : 0;
      const dx = ajuste(r.left, r.right, t.left, t.right), dy = ajuste(r.top, r.bottom, t.top, t.bottom);
      if (dx === 0 && dy === 0) return;
      const v = vistaRef.current;
      mudar({ ...v, x: v.x + dx, y: v.y + dy });
    };

    const semArrastoNativo = (e: Event) => e.preventDefault();

    alvo.addEventListener("pointerdown", aoApertar);
    alvo.addEventListener("pointermove", aoMover);
    alvo.addEventListener("pointerup", aoSoltar);
    alvo.addEventListener("pointercancel", aoCancelarPonteiro);
    alvo.addEventListener("wheel", aoRolar, { passive: false });
    alvo.addEventListener("gesturestart", aoIniciarGesto);
    alvo.addEventListener("gesturechange", aoMudarGesto);
    alvo.addEventListener("gestureend", aoTerminarGesto);
    alvo.addEventListener("click", aoClicar, true);
    alvo.addEventListener("focusin", aoFocar);
    alvo.addEventListener("dragstart", semArrastoNativo);
    alvo.addEventListener("contextmenu", semMenuNoGesto);
    window.addEventListener("blur", aoPerderFoco);
    return () => {
      alvo.removeEventListener("pointerdown", aoApertar);
      alvo.removeEventListener("pointermove", aoMover);
      alvo.removeEventListener("pointerup", aoSoltar);
      alvo.removeEventListener("pointercancel", aoCancelarPonteiro);
      alvo.removeEventListener("wheel", aoRolar);
      alvo.removeEventListener("gesturestart", aoIniciarGesto);
      alvo.removeEventListener("gesturechange", aoMudarGesto);
      alvo.removeEventListener("gestureend", aoTerminarGesto);
      alvo.removeEventListener("click", aoClicar, true);
      alvo.removeEventListener("focusin", aoFocar);
      alvo.removeEventListener("dragstart", semArrastoNativo);
      alvo.removeEventListener("contextmenu", semMenuNoGesto);
      window.removeEventListener("blur", aoPerderFoco);
      cancelarGestos(); // fechou o quadro com a peça (ou o adesivo) na mão (ou esperando o toque): larga, e some o laço e o ouvinte do Escape
      clearTimeout(timerEngolir);
    };
  }, [mudar]);

  const passo = useCallback((fator: number) => {
    const m = medir();
    mudar(zoomNoPonto(vistaRef.current, fator, (m?.tela.w ?? 0) / 2, (m?.tela.h ?? 0) / 2)); // o centro da tela fica parado
  }, [medir, mudar]);
  const aproximar = useCallback(() => passo(PASSO), [passo]);
  const afastar = useCallback(() => passo(1 / PASSO), [passo]);
  const caber = useCallback(() => {
    const m = medir();
    if (m) mudar(caberNaTela(m.conteudo, m.tela));
  }, [medir, mudar]);

  const vistaAtual = useCallback(() => vistaRef.current, []);
  return { vista, alvoRef, conteudoRef, sombraRef, aproximar, afastar, caber, arrastando, vistaAtual };
}
