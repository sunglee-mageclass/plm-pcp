// Mural — o modo TELA CHEIA do quadro. O modo é da PÁGINA (a caixa do quadro passa a ocupar a janela, por CSS) e, quando o navegador entende, também pede a tela cheia do
// navegador para o DOCUMENTO inteiro (`document.documentElement`), nunca para o elemento do quadro: o painel lateral da peça (Sheet, portal no `body`) só abre por cima
// se estiver dentro do que está em tela cheia. No iPhone não existe `requestFullscreen`: o modo liga assim mesmo, só a caixa ocupa a janela.
// O estado acompanha o navegador: sair pelo Esc dele (`fullscreenchange` com `fullscreenElement` nulo) desliga o modo. Onde o navegador não está em tela cheia (iPhone, ou o
// pedido foi recusado), o Esc do teclado desliga — mas só se ninguém o tratou antes (o painel da peça, que é um Dialog do Radix, já dá `preventDefault` no Esc dele).
import { useCallback, useEffect, useRef, useState } from "react";

/** Pede a tela cheia do documento. Sem a função, ou com o pedido recusado, não faz nada (o modo por CSS segue). */
function pedirTelaCheiaDoNavegador() {
  const raiz = document.documentElement;
  if (typeof raiz.requestFullscreen !== "function") return;
  try {
    void Promise.resolve(raiz.requestFullscreen()).catch(() => { /* recusado: fica só a caixa ocupando a janela */ });
  } catch { /* idem */ }
}

/** Sai da tela cheia do navegador, se ele estiver nela. */
function sairDaTelaCheiaDoNavegador() {
  if (!document.fullscreenElement || typeof document.exitFullscreen !== "function") return;
  try {
    void Promise.resolve(document.exitFullscreen()).catch(() => { /* já saiu */ });
  } catch { /* idem */ }
}

export function useTelaCheia(): { cheia: boolean; alternar: () => void } {
  const [cheia, setCheia] = useState(false);
  const cheiaRef = useRef(false);

  const definir = useCallback((v: boolean) => {
    cheiaRef.current = v;
    setCheia(v);
  }, []);

  const alternar = useCallback(() => {
    if (cheiaRef.current) {
      definir(false);
      sairDaTelaCheiaDoNavegador();
      return;
    }
    definir(true);
    pedirTelaCheiaDoNavegador();
  }, [definir]);

  useEffect(() => {
    const aoMudarTelaCheia = () => { if (cheiaRef.current && !document.fullscreenElement) definir(false); };
    const aoApertarTecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !cheiaRef.current) return;
      if (document.fullscreenElement) return; // o navegador está em tela cheia: o Esc é dele e o `fullscreenchange` desliga o modo
      definir(false);
    };
    document.addEventListener("fullscreenchange", aoMudarTelaCheia);
    document.addEventListener("keydown", aoApertarTecla);
    return () => {
      document.removeEventListener("fullscreenchange", aoMudarTelaCheia);
      document.removeEventListener("keydown", aoApertarTecla);
      // o quadro some (outra aba, outra tela, "Abrir card no Planejamento") com a tela cheia ligada: não deixa o navegador preso nela
      if (cheiaRef.current) sairDaTelaCheiaDoNavegador();
    };
  }, [definir]);

  return { cheia, alternar };
}
