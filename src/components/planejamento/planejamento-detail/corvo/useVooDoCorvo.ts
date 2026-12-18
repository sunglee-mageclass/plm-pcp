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
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { AlvoCorvo } from "@/lib/corvo/alvos";

/** Quanto tempo o anel âmbar fica no campo (desenho §5.4: ~3 s). */
export const ANEL_MS = 3000;
const CLASSE_ANEL = "corvo-anel";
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
    comAnel.current?.classList.remove(CLASSE_ANEL);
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
      const alvoEl = (chave != null ? achar(raizes, `[data-corvo-alvo="${chave}"]`) : null) ?? (secao != null ? achar(raizes, `[data-secao="${secao}"]`) : null);
      if (!alvoEl) return; // a seção não existe neste card, ou ainda não pintou: silêncio

      const reduzido = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      alvoEl.scrollIntoView?.({ block: "center", behavior: reduzido ? "auto" : "smooth" });
      alvoEl.classList.add(CLASSE_ANEL);
      comAnel.current = alvoEl;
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
