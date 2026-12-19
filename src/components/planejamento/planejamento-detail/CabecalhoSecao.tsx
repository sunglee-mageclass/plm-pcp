// Cabeçalho do acordeão de uma seção do Sheet do Planejamento — UM só para as duas famílias (`Secao`, em `campos.tsx`, e `SecaoBom`, em `ficha/secoes/SecaoBom.tsx`).
// É `BotaoNavegacao` (div role="button"), NÃO `<button>`: as seções moram dentro dos fieldsets de somente leitura dos grupos A/B (e, para quem só edita a Peça Teste,
// sob `pointer-events-none`), e um `<button>` ali fica desabilitado — quem só VÊ o card não abria nem a "9. Grade" (C-056). Ver `leitura-navegavel.tsx`.
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { BotaoNavegacao } from "@/components/shared/leitura-navegavel";

export function CabecalhoSecao({ aberto, onAlternar, titulo, numero, selo }: {
  aberto: boolean;
  onAlternar: () => void;
  titulo: string;
  /** F3.3 — numeração dinâmica "N." (selos-secoes.ts `numerarSecoes`). */
  numero?: number;
  /** F3.3 — selo de completude à direita (IRMÃO do botão: o "i" do selo é um <button>, e botão dentro de botão é HTML inválido). */
  selo?: ReactNode;
}) {
  return (
    // `data-corvo-cabecalho`: o corvo leva ESTA linha ao topo e a circula quando o alvo é a seção inteira e ela não cabe na tela, e põe o foco do teclado nela
    // quando o alvo é a seção (`useVooDoCorvo`). `tabIndex={-1}`: recebe foco POR PROGRAMA, mas fica fora da ordem do Tab (o botão de dentro é quem o Tab alcança)
    // e não é campo — a coedição (`pathDoElemento`) não anuncia travamento nenhum por causa dela.
    <div className="flex items-center gap-2 border-b pb-1.5" data-corvo-cabecalho tabIndex={-1}>
      <BotaoNavegacao
        onAtivar={onAlternar}
        aria-expanded={aberto}
        data-testid="cabecalho-secao" // identidade do cabeçalho para a varredura de somente-leitura (tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts, m-2)
        className="flex min-w-0 flex-1 select-none items-center gap-1.5 text-left text-sm font-semibold text-foreground"
      >
        {aberto ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
        <span className="truncate">{numero ? `${numero}. ` : ""}{titulo}</span>
      </BotaoNavegacao>
      {/* Lote B (revisão do commit 6fac668, minor) — `min-w-0` + `truncate` (não `shrink-0`, que IMPEDE encolher):
          selos com texto longo (ex.: "Preço de venda R$ 1.234,56 · markup 2,5×") estouravam a
          largura em telas estreitas (360px); o `title` do StatusBadge (dentro de `selo`) já traz o texto completo.
          Fix pós-T9 (item 3) — o `truncate` saiu deste wrapper (o corte de verdade agora é NO TEXTO, dentro do
          `SeloBadge`); aqui fica só `max-w-[60%]` — teto que garante que o TÍTULO da seção (`flex-1` à esquerda)
          nunca vai a 0px de largura mesmo com o selo pedindo mais espaço do que cabe. */}
      {selo && <span className="ml-auto inline-flex min-w-0 max-w-[60%] items-center gap-1">{selo}</span>}
    </div>
  );
}
