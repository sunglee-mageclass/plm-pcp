// Aviso ÚNICO da trava da Expedição (Deploy F / 71º): o mesmo texto e o mesmo atalho em Serviços, Etapas PL, Explosão e no card.
// O atalho "Abrir na Expedição" só aparece para quem pode ver a Expedição (`producao_cq`); abre a ficha do produto (funciona mesmo
// para o produto que não aparece na lista da Expedição). Abre em ABA NOVA (`target="_blank" rel="noopener noreferrer"`): trocar a rota desta
// tela perderia a edição não salva (Sheet sem `blockNav`, rota com formulário), e o aviso aparece justamente em telas de edição.
import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { TEXTO_EXP_TRAVA, linkFichaExpedicao } from "@/lib/exp-trava";
import { cn } from "@/lib/utils";

export function AvisoExpTrava({ modeloId, className, texto }: { modeloId: string | null | undefined; className?: string; texto?: string }) {
  const { canView } = useAuth();
  const podeAbrir = !!modeloId && canView("producao_cq");
  return (
    <div
      role="status"
      data-testid="aviso-exp-trava"
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300", className)}
    >
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{texto ?? TEXTO_EXP_TRAVA}</span>
      {podeAbrir && (
        <Link
          {...linkFichaExpedicao(modeloId as string)}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="aviso-exp-trava-abrir"
          className="shrink-0 font-medium underline underline-offset-2"
        >
          Abrir na Expedição
        </Link>
      )}
    </div>
  );
}
