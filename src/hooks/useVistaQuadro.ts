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
//  · 2 ponteiros = pinça (razão das distâncias; o centro entre os dedos é o ponto fixo e também arrasta). Nunca vira clique.
// A vista é guardada com atraso de 800 ms (`useUserPref("ui", "mural", chavePref)`), só quando a PESSOA mexe: o "caber" automático da abertura nunca é gravado.
// `chavePref` não muda sem remontar o componente (o `MuralQuadro` usa `key={chavePref}`): `mexeuRef`/`iniciouRef` nunca zeram e o `useUserPref` guarda a chave do 1º render.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useUserPref } from "@/hooks/useUiPrefs";
import { caberNaTela, prefParaVista, transformDaVista, vistaParaPref, vistaVisivel, zoomNoPonto, type Vista } from "@/lib/mural/vista";

/** Quanto cada clique em "+" / "−" aproxima / afasta. */
const PASSO = 1.25;
const ATRASO_GRAVAR_MS = 800;
/** Quanto o mouse precisa andar (px) para ser arrasto e não clique; o dedo treme mais, então precisa andar mais. */
const LIMIAR_ARRASTO = 5;
const LIMIAR_ARRASTO_TOQUE = 10;
/** Depois de um arrasto, o clique que o navegador manda em seguida é engolido; passado este tempo, o próximo clique (ex.: Enter no teclado) vale. */
const ENGOLIR_CLIQUE_MS = 300;
/** Folga (px) que o foco por teclado deixa entre a peça e a borda da caixa. */
const MARGEM_FOCO = 16;
/** Teto do expoente do zoom de UM evento de roda: Ctrl + roda de mouse (deltaY ≈ 100) daria ×2,7 por giro; com o teto dá no máximo ×1,28 (≈ o passo do "+"). A pinça do trackpad manda deltas pequenos e passa livre. */
const MAX_EXPOENTE_RODA = 0.25;

type Ponto = { x: number; y: number };
/** `x`/`y` = onde o ponteiro estava no último movimento (antes de passar o limiar, onde apertou): o arrasto soma só o que andou desde lá, sobre a vista de AGORA. */
type Arrasto = { id: number; x: number; y: number; passou: boolean };
/** O `GestureEvent` do Safari (não padrão; o TS não o conhece). */
type EventoGesto = Event & { scale: number; clientX: number; clientY: number };
type Pinca = { dist: number; cx: number; cy: number };

export type VistaQuadro = {
  vista: Vista;
  alvoRef: RefObject<HTMLDivElement | null>;
  conteudoRef: RefObject<HTMLDivElement | null>;
  aproximar: () => void;
  afastar: () => void;
  caber: () => void;
  arrastando: boolean;
};

export function useVistaQuadro(chavePref: string): VistaQuadro {
  // `[]` literal de propósito: `initial` do `useUserPref` tem de ser estático
  const [guardada, guardar] = useUserPref("ui", "mural", chavePref, []);
  const alvoRef = useRef<HTMLDivElement>(null);
  const conteudoRef = useRef<HTMLDivElement>(null);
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
    if (c) c.style.transform = transformDaVista(v);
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

    const aoApertar = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        if (e.button !== 0) return;
        ponteiros.clear(); // mouse é um só: sobra de um "soltar" fora da janela não vira pinça
      }
      engolir = false;
      clearTimeout(timerEngolir);
      if (ponteiros.size >= 2) return; // 3º dedo: ignora
      const p = local(e);
      ponteiros.set(e.pointerId, p);
      if (ponteiros.size === 1) {
        arrasto = { id: e.pointerId, x: p.x, y: p.y, passou: false };
        pinca = null;
        moveu = false;
        return;
      }
      // 2º ponteiro: vira pinça, que nunca é clique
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
      if (e.pointerType === "mouse" && (e.buttons & 1) === 0) { aoSoltar(e); return; }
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

    const aoRolar = (e: WheelEvent) => {
      e.preventDefault();
      const unidade = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; // linhas / páginas → px
      if (e.ctrlKey || e.metaKey) {
        // Ctrl/⌘ + roda = zoom no ponteiro. Ctrl (e a pinça do trackpad, que chega assim) com passos pequenos; ⌘ só vem de roda de verdade, então passo maior.
        const p = local(e);
        const expoente = -e.deltaY * unidade * (e.ctrlKey ? 0.01 : 0.0015);
        mudar(zoomNoPonto(vistaRef.current, Math.exp(Math.max(-MAX_EXPOENTE_RODA, Math.min(MAX_EXPOENTE_RODA, expoente))), p.x, p.y));
        return;
      }
      // sem modificador = arrastar o quadro (dois dedos no trackpad); Shift + roda comum (só deltaY) = na horizontal (o macOS já manda como deltaX)
      let dx = e.deltaX * unidade, dy = e.deltaY * unidade;
      if (e.shiftKey && e.deltaX === 0) { dx = dy; dy = 0; }
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      const v = vistaRef.current;
      mudar({ ...v, x: v.x - dx, y: v.y - dy });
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
    };
    const aoTerminarGesto = (e: Event) => {
      e.preventDefault();
      escalaGesto = 1;
    };

    const aoClicar = (e: MouseEvent) => {
      if (!engolir) return;
      engolir = false;
      clearTimeout(timerEngolir);
      e.stopPropagation();
      e.preventDefault();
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
    alvo.addEventListener("pointercancel", aoSoltar);
    alvo.addEventListener("wheel", aoRolar, { passive: false });
    alvo.addEventListener("gesturestart", aoIniciarGesto);
    alvo.addEventListener("gesturechange", aoMudarGesto);
    alvo.addEventListener("gestureend", aoTerminarGesto);
    alvo.addEventListener("click", aoClicar, true);
    alvo.addEventListener("focusin", aoFocar);
    alvo.addEventListener("dragstart", semArrastoNativo);
    return () => {
      alvo.removeEventListener("pointerdown", aoApertar);
      alvo.removeEventListener("pointermove", aoMover);
      alvo.removeEventListener("pointerup", aoSoltar);
      alvo.removeEventListener("pointercancel", aoSoltar);
      alvo.removeEventListener("wheel", aoRolar);
      alvo.removeEventListener("gesturestart", aoIniciarGesto);
      alvo.removeEventListener("gesturechange", aoMudarGesto);
      alvo.removeEventListener("gestureend", aoTerminarGesto);
      alvo.removeEventListener("click", aoClicar, true);
      alvo.removeEventListener("focusin", aoFocar);
      alvo.removeEventListener("dragstart", semArrastoNativo);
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

  return { vista, alvoRef, conteudoRef, aproximar, afastar, caber, arrastando };
}
