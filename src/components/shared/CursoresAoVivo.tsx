// A seta e o nome de quem está na mesma tela (presença ao vivo; nasceu no Mural, Task 13). Componente BURRO e reutilizável: recebe os cursores (`useCursoresAoVivo`) e um `resolver` que diz ONDE cada âncora está agora
// (no Mural: `(a) => ancoraParaPonto(a, retangulos)`); desenha só os que resolvem (âncora que não está na tela, ex.: coleção filtrada fora, não desenha nada).
//  · Monte DENTRO do conteúdo do quadro (o que recebe o `transform` do zoom/arrasto): as coordenadas são as do QUADRO, sem zoom, e a camada (`absolute inset-0`) parte do canto de cima e à esquerda do conteúdo. Assim o
//    arrasto da vista não redesenha nada: a seta anda junto com o quadro. Para a seta NÃO crescer/encolher com o zoom, passe `escala={zoom}` (a seta é desenhada com 1/zoom).
//  · Só desenho: `pointer-events-none` (nunca pega clique, arrasto nem roda do mouse) e `aria-hidden` (é decoração de quem está junto, não conteúdo para leitor de tela).
//  · Cor: uma categórica do tema (`corDoCursor`, pelo userId; a mesma pessoa tem a mesma cor). O NOME fica num rótulo de fundo do cartão com borda na cor — texto direto sobre a cor não tem contraste garantido nos dois temas.
//  · É `memo`: quem o usa deve passar um `resolver` de identidade estável (`useCallback`), senão cada redesenho do pai redesenha as setas.
//  · A seta desliza entre as posições (as posições chegam 8 vezes por segundo); quem prefere menos movimento não vê o deslize.
import { memo, type ReactElement } from "react";
import type { Ancora, Ponto } from "@/lib/mural/ancora";
import { corDoCursor, type CursorRemoto } from "@/lib/mural/cursor";
import { cn } from "@/lib/utils";

export type CursoresAoVivoProps = {
  cursores: readonly CursorRemoto[];
  /** Onde a âncora está agora, em coordenadas do conteúdo onde este componente foi montado; `null` = não está na tela (não desenha). */
  resolver: (a: Ancora) => Ponto | null;
  /** O zoom do quadro em que este componente está (padrão 1 = sem zoom). Sem sentido (zero, negativo, NaN) vale 1. */
  escala?: number;
  className?: string;
};

/** Arredonda para 2 casas: o `transform` não carrega 14 casas decimais de uma conta de medida. */
const arredondar = (n: number): number => Math.round(n * 100) / 100;

export const CursoresAoVivo = memo(function CursoresAoVivo({ cursores, resolver, escala = 1, className }: CursoresAoVivoProps): ReactElement | null {
  const e = Number.isFinite(escala) && escala > 0 ? escala : 1;
  const inverso = Math.round((1 / e) * 1000) / 1000;
  const itens: ReactElement[] = [];
  for (const c of cursores) {
    const p = resolver(c.ancora);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const cor = corDoCursor(c.userId);
    itens.push(
      <div
        key={c.chave}
        data-cursor-ao-vivo={c.chave}
        data-cor={cor}
        className="absolute left-0 top-0 will-change-transform motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-linear"
        style={{ transform: `translate(${arredondar(p.x)}px, ${arredondar(p.y)}px) scale(${inverso})`, transformOrigin: "0 0" }}
      >
        {/* a ponta da seta está no canto de cima e à esquerda: é o ponto exato do ponteiro */}
        <svg width="16" height="22" viewBox="0 0 16 22" className="block drop-shadow-sm" focusable="false">
          <path d="M1 1 L1 17 L5.2 13.2 L8.3 20.4 L11 19.2 L7.9 12.2 L13.5 12.2 Z" fill={cor} stroke="var(--background)" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
        <span
          data-cursor-nome
          className="absolute left-3 top-4 max-w-40 truncate whitespace-nowrap rounded-md border-2 bg-card px-1.5 py-0.5 text-xs font-medium text-card-foreground shadow-sm"
          style={{ borderColor: cor }}
        >
          {c.nome}
        </span>
      </div>,
    );
  }
  if (itens.length === 0) return null;
  return (
    <div aria-hidden="true" data-cursores-ao-vivo className={cn("pointer-events-none absolute inset-0 z-30", className)}>
      {itens}
    </div>
  );
});
