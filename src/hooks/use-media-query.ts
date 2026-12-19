import * as React from "react";

// Diz se uma media query casa AGORA e avisa quando muda. Nasceu para o corvo do Sheet do Planejamento, que troca de lugar no MESMO corte do Sheet
// (`sm` do Tailwind = 40rem = 640 px), e não nos 768 px do `useIsMobile`.
//
// Valor inicial SÍNCRONO (como em `use-mobile.tsx`): o 1º render já sai do lado certo, sem um quadro do lado errado e depois um salto.
// Sem `matchMedia` (ambiente sem a API: testes, render fora do navegador) vale o `padrao`.
function casaAgora(query: string, padrao: boolean): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return padrao;
  return window.matchMedia(query).matches;
}

export function useMediaQuery(query: string, padrao = false): boolean {
  const [casa, setCasa] = React.useState<boolean>(() => casaAgora(query, padrao));

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const aoMudar = () => setCasa(mql.matches);
    mql.addEventListener("change", aoMudar);
    aoMudar(); // a query pode ter mudado entre o 1º render e o efeito (ou a query nova trocou)
    return () => mql.removeEventListener("change", aoMudar);
  }, [query]);

  return casa;
}
