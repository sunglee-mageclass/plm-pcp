/**
 * CORVO (Fase 1, T4) — o desenho: corvo A, "geométrico" (facetas de papel dobrado), aprovado pelo dono em 17/dez.
 *
 * É o `<g id="crowA">` do mockup, INLINE (sem `<use>`/`<defs>`: o desenho aparece no mascote, na janela e em qualquer lugar sem depender de
 * um `<svg>` escondido na página). Só tokens do tema (`--corvo`, `--corvo-sheen`, `--corvo-bico` em `styles.css`, claro E escuro); o olho é
 * `--warning` (a mesma cor dos avisos "falta") e o brilho do olho, `--card`. Nenhuma cor literal aqui (anti-drift de `ui-padroes`).
 * Decorativo: `aria-hidden` — quem fala é o botão (`aria-label` do `CorvoMascote`).
 */
import { cn } from "@/lib/utils";

export function CorvoSvg({ className, apagado }: { className?: string; apagado?: boolean }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
      className={cn(apagado && "opacity-60 grayscale", className)}
    >
      {/* cauda */}
      <polygon points="30,72 12,92 38,88" style={{ fill: "var(--corvo)" }} />
      {/* corpo + brilho do peito/asa */}
      <polygon points="30,72 58,44 92,56 86,90 46,96" style={{ fill: "var(--corvo)" }} />
      <polygon points="42,66 80,54 92,80 54,88" style={{ fill: "var(--corvo-sheen)" }} />
      {/* cabeça + brilho */}
      <polygon points="54,24 78,18 90,36 72,50 52,42" style={{ fill: "var(--corvo)" }} />
      <polygon points="54,24 66,20 60,34" style={{ fill: "var(--corvo-sheen)" }} />
      {/* bico */}
      <polygon points="88,28 110,35 89,40" style={{ fill: "var(--corvo-bico)" }} />
      {/* olho âmbar + brilho */}
      <circle cx="76" cy="30" r="3.6" style={{ fill: "var(--warning)" }} />
      <circle cx="77" cy="29" r="1.1" style={{ fill: "var(--card)" }} />
      {/* patas */}
      <path d="M60 95 L58 108 M72 93 L74 108" style={{ stroke: "var(--corvo-bico)" }} strokeWidth={3} strokeLinecap="round" fill="none" />
    </svg>
  );
}
