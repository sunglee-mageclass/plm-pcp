/**
 * CORVO (Fase 1, T4) — "o voo": levar a pessoa até o campo que falta (desenho §5.4; D5).
 *
 * `voarAte(alvo)`: abre a seção → espera o DOM pintar (2 quadros) → acha o alvo → rola até o centro → põe o anel âmbar tracejado
 * (`.corvo-anel`, `styles.css`) por `ANEL_MS` (3 s). Sem Claude, sem animação de bicho voando: o "voo" é rolar + circular.
 *
 * Regras (cada uma tem teste em `corvo-mascote-render.test.ts`):
 *   • quem decide se ABRE uma seção é `alvo.secao != null`, NÃO o `tipo`: `servico_aprovado`/`lancado` são `botao` COM seção (o botão mora
 *     numa seção fechada) e precisam abri-la; só os 2 botões do rodapé (`enviar_ordem`/`enviar_explosao`) têm `secao: null`.
 *   • o alvo é `[data-corvo-alvo="<alvo>"]`; sem a marca, cai no cabeçalho da seção (`[data-secao="<secao>"]`); sem nenhum dos dois, NADA
 *     acontece (silencioso: a seção pode não existir para este card — `vis` do Sheet).
 *   • o RODAPÉ é irmão do container rolável (`scopeRef`), não filho: se o alvo não está dentro de `scopeRef`, procura no Sheet que o
 *     contém (o `[role="dialog"]` mais próximo). Os 2 botões do rodapé só são achados por aí.
 *   • `outra_tela`/`texto` não têm onde voar: no-op (a janela mostra o link "abrir <tela>").
 *   • UM anel por vez: um novo voo tira o anel anterior; sair da tela (unmount) limpa a classe e todos os relógios.
 *   • `prefers-reduced-motion`: rola sem animar (`behavior: "auto"`); o anel continua (só destaca, parado — o CSS zera a animação).
 *   • ALVO MAIS ALTO QUE O ROLADOR (uma seção aberta inteira): centralizar cortaria o título e o anel nas duas pontas. Então o CABEÇALHO da seção
 *     (`[data-corvo-cabecalho]`) vai ao topo, com um respiro, e é ele quem leva o anel. Sem cabeçalho, o próprio alvo vai ao topo.
 *   • ANEL CORTADO: o anel é um outline para FORA do alvo; se o alvo está rente à borda de um ancestral com overflow hidden/auto, o hook troca para
 *     o anel POR DENTRO (`.corvo-anel-dentro`, styles.css) — a mesma cor e o mesmo tracejado, só que dentro da caixa do alvo.
 *   • FOCO (`foco.ts`; `preventScroll`: não interrompe a rolagem suave): só quando o alvo tem a PRÓPRIA marca `[data-corvo-alvo]` o foco vai ao campo. Quando o
 *     alvo é a SEÇÃO (sem marca própria, ou `tipo: "secao"`), vai ao TÍTULO dela (`[data-corvo-cabecalho]`, `tabindex=-1`) — nunca ao 1º campo da seção, que ninguém
 *     escolheu e que a coedição travaria para os outros editores. Campo/botão com marca própria que NÃO aceita foco (leitor: tudo desabilitado; botão desabilitado) NÃO
 *     leva o foco a lugar nenhum (T5, N5): o voo rola e circula, e o foco não vai ao título (que pode estar fora da tela) nem ao "i" de ajuda.
 *     Se a pessoa já foi para outro campo durante os 2 quadros de espera, o voo não toma o foco dela. Sem onde pôr o foco, ele fica onde está e a janela, ao
 *     fechar, o devolve ao botão do corvo (`CorvoJanela`).
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { AlvoCorvo } from "@/lib/corvo/alvos";
import { focarNoAlvo, focarNoTitulo, focoEstaLivre } from "./foco";

/** Quanto tempo o anel âmbar fica no campo (desenho §5.4: ~3 s). */
export const ANEL_MS = 3000;
const CLASSE_ANEL = "corvo-anel";
const CLASSE_ANEL_DENTRO = "corvo-anel-dentro";
/** Folga que o anel de FORA pede em volta do alvo: o maior offset do pulso (9 px) + o traço (2,5 px). Menos que isso até a borda do ancestral = cortaria. */
export const FOLGA_ANEL_PX = 12;
/** Respiro entre o topo do rolador e o cabeçalho levado ao topo: cabe o anel de fora (FOLGA_ANEL_PX) e sobra um pouco. */
export const RESPIRO_TOPO_PX = 16;
/** O cabeçalho (linha com o título) do acordeão de uma seção — marcado em `CabecalhoSecao` (as 2 famílias de seção usam o mesmo). */
const SELETOR_CABECALHO = "[data-corvo-cabecalho]";
/** Chaves de alvo/seção são `[a-z0-9_]`: qualquer outra coisa não vira seletor (nada de injeção em `querySelector`); cada chave é validada SOZINHA. */
const CHAVE_SEGURA = /^[A-Za-z0-9_-]+$/;

type Opcoes = {
  /** O container rolável do Sheet (a T5 passa `colabScopeRef`). O rodapé NÃO está dentro dele: ver "RODAPÉ" acima. */
  scopeRef: RefObject<HTMLElement | null>;
  /** Abre a seção do Sheet por chave (`abrirSecao` do `PlanejamentoDetail`). */
  abrirSecao: (chave: string) => void;
};

function achar(raizes: ParentNode[], seletor: string): HTMLElement | null {
  for (const r of raizes) {
    const e = r.querySelector<HTMLElement>(seletor);
    if (e) return e;
  }
  return null;
}

/** `overflow` que corta o que passa da caixa (hidden/clip/auto/scroll). Vazio = estilo não calculado (sem layout): não corta. */
const corta = (overflow: string) => overflow !== "" && overflow !== "visible";

/**
 * O anel de fora seria cortado? Sobe do alvo até o rolador (ou até o Sheet, para quem mora fora dele — o rodapé) e olha cada ancestral que corta
 * (`overflow` ≠ visible): se a distância da caixa do alvo à borda interna dele é menor que `FOLGA_ANEL_PX`, sim. No ROLADOR o eixo Y não olha a borda da tela
 * (a rolagem do voo é quem dá o espaço: alvo ao centro / cabeçalho com respiro) e sim as PONTAS DO CONTEÚDO: um alvo a menos de `FOLGA_ANEL_PX` do começo (ou do
 * fim) do que rola — ex.: o título da 1ª seção, colado no topo — não tem de onde ganhar folga, por mais que se role; a distância é medida somando o `scrollTop`,
 * então não depende de onde a rolagem está (nem de ela já ter acabado).
 */
export function anelSeriaCortado(alvo: HTMLElement, rolador: HTMLElement | null): boolean {
  const a = alvo.getBoundingClientRect();
  for (let anc = alvo.parentElement; anc; anc = anc.parentElement) {
    const eRolador = anc === rolador;
    const cs = getComputedStyle(anc);
    const cortaX = corta(cs.overflowX);
    const cortaY = corta(cs.overflowY);
    if ((cortaX || cortaY) && anc.clientWidth > 0 && anc.clientHeight > 0) { // sem caixa medida (ainda não pintou / sem layout): nada a comparar
      const r = anc.getBoundingClientRect();
      const esq = r.left + anc.clientLeft;
      const topo = r.top + anc.clientTop;
      const dir = esq + anc.clientWidth;
      const base = topo + anc.clientHeight;
      if (cortaX && (a.left - esq < FOLGA_ANEL_PX || dir - a.right < FOLGA_ANEL_PX)) return true;
      if (cortaY && !eRolador && (a.top - topo < FOLGA_ANEL_PX || base - a.bottom < FOLGA_ANEL_PX)) return true;
      if (cortaY && eRolador) { // pontas do conteúdo que rola (a `scrollHeight` inclui o padding de baixo; sem layout ela é 0 e a ponta de baixo não conta)
        if (a.top - topo + anc.scrollTop < FOLGA_ANEL_PX) return true;
        if (anc.scrollHeight > 0 && anc.scrollHeight - (a.bottom - topo + anc.scrollTop) < FOLGA_ANEL_PX) return true;
      }
    }
    if (eRolador || anc.getAttribute("role") === "dialog") break; // acima disso é o Sheet: não corta o anel
  }
  return false;
}

/** O alvo não cabe no rolador (com a folga do anel dos dois lados): centralizar cortaria as duas pontas. */
export function ehMaisAltoQueORolador(alvo: HTMLElement, rolador: HTMLElement): boolean {
  if (rolador.clientHeight <= 0) return false; // rolador sem altura medida (sem layout): não há como dizer que o alvo não cabe
  return alvo.getBoundingClientRect().height + 2 * FOLGA_ANEL_PX > rolador.clientHeight;
}

export function useVooDoCorvo({ scopeRef, abrirSecao }: Opcoes): { voarAte: (alvo: AlvoCorvo) => void; voando: boolean } {
  const [voando, setVoando] = useState(false);
  // O Sheet re-renderiza a cada tecla e `abrirSecao` não é estável: o voo usa sempre o último, sem mudar a identidade de `voarAte`.
  const abrirRef = useRef(abrirSecao);
  useEffect(() => { abrirRef.current = abrirSecao; });

  const quadros = useRef<number[]>([]);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comAnel = useRef<HTMLElement | null>(null);
  const montado = useRef(true);

  const tirarAnel = useCallback(() => {
    if (relogio.current !== null) { clearTimeout(relogio.current); relogio.current = null; }
    if (comAnel.current) {
      comAnel.current.classList.remove(CLASSE_ANEL, CLASSE_ANEL_DENTRO);
      comAnel.current.style.removeProperty("scroll-margin-top");
    }
    comAnel.current = null;
  }, []);

  const cancelarQuadros = useCallback(() => {
    for (const q of quadros.current) cancelAnimationFrame(q);
    quadros.current = [];
  }, []);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      cancelarQuadros();
      tirarAnel();
    };
  }, [cancelarQuadros, tirarAnel]);

  const voarAte = useCallback((alvo: AlvoCorvo) => {
    if (alvo.tipo !== "campo" && alvo.tipo !== "secao" && alvo.tipo !== "botao") return; // outra_tela / texto: nada a circular
    // Cada chave vale sozinha: `alvo` vazio/estranho NÃO mata o voo (item de Explosão `{tipo:"secao", secao}` não tem marca própria — cai na
    // seção); `secao` estranha só tira a abertura e o fallback. As duas inválidas = nada a fazer.
    const secao = alvo.secao != null && CHAVE_SEGURA.test(alvo.secao) ? alvo.secao : null;
    const chave = CHAVE_SEGURA.test(alvo.alvo) ? alvo.alvo : null;
    if (secao == null && chave == null) return;
    const ehSecao = alvo.tipo === "secao"; // a seção inteira é o alvo (mesmo que alguém marque `data-corvo-alvo` nela): o foco vai ao título

    cancelarQuadros(); // um voo por vez: o anterior (ainda esperando o DOM) cai
    tirarAnel();
    setVoando(false);

    if (secao != null) abrirRef.current(secao);

    const procurar = () => {
      if (!montado.current) return;
      const escopo = scopeRef.current;
      // o rodapé fica FORA do container rolável: tenta dentro dele e depois no Sheet que o contém
      const raizes: ParentNode[] = [];
      if (escopo) {
        raizes.push(escopo);
        raizes.push(escopo.closest('[role="dialog"]') ?? escopo.ownerDocument); // sem Sheet em volta (tela em página): a página inteira
      }
      const porMarca = chave != null ? achar(raizes, `[data-corvo-alvo="${chave}"]`) : null; // o alvo tem marca PRÓPRIA (um campo, um botão)
      const daSecao = secao != null ? achar(raizes, `[data-secao="${secao}"]`) : null; // senão o alvo é a seção inteira
      const achado = porMarca ?? daSecao;
      if (!achado) return; // a seção não existe neste card, ou ainda não pintou: silêncio

      // alvo mais alto que o rolador (seção inteira aberta): o cabeçalho vai ao topo e leva o anel; senão o alvo vai ao centro
      let alvoEl = achado;
      let bloco: ScrollLogicalPosition = "center";
      if (escopo && escopo.contains(achado) && ehMaisAltoQueORolador(achado, escopo)) {
        bloco = "start";
        alvoEl = achado.querySelector<HTMLElement>(SELETOR_CABECALHO) ?? achado;
        alvoEl.style.scrollMarginTop = `${RESPIRO_TOPO_PX}px`;
      }

      const reduzido = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      alvoEl.scrollIntoView?.({ block: bloco, behavior: reduzido ? "auto" : "smooth" });
      alvoEl.classList.add(CLASSE_ANEL);
      if (anelSeriaCortado(alvoEl, escopo)) alvoEl.classList.add(CLASSE_ANEL_DENTRO);
      comAnel.current = alvoEl;
      // FOCO. Com marca própria (e não `tipo: "secao"`) o foco vai ao campo; se o campo NÃO aceita foco (leitor, botão desabilitado) o voo só rola e circula e NÃO move o
      // foco (N5: o título da seção pode estar fora da tela). Seção como alvo vai ao TÍTULO dela. Nunca ao 1º campo achado dentro de uma seção (ninguém o escolheu; a
      // coedição o travaria para os outros) e nunca por cima de quem já foi para outro campo.
      if (focoEstaLivre(achado.ownerDocument)) {
        if (porMarca && !ehSecao) {
          focarNoAlvo(porMarca);
        } else {
          const secaoEl = daSecao ?? porMarca?.closest<HTMLElement>("[data-secao]") ?? null;
          focarNoTitulo(secaoEl?.querySelector<HTMLElement>(SELETOR_CABECALHO));
        }
      }
      setVoando(true);
      relogio.current = setTimeout(() => {
        relogio.current = null;
        tirarAnel();
        if (montado.current) setVoando(false);
      }, ANEL_MS);
    };

    // 2 quadros: o 1º deixa o React aplicar a abertura da seção, o 2º deixa o navegador pintar o conteúdo
    const q1 = requestAnimationFrame(() => {
      const q2 = requestAnimationFrame(procurar);
      quadros.current.push(q2);
    });
    quadros.current.push(q1);
  }, [scopeRef, cancelarQuadros, tirarAnel]);

  return { voarAte, voando };
}
