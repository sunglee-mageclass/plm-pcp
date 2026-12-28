import { AlertTriangle } from "lucide-react";
import { rotulosDasFaltas } from "@/lib/obrigatorios/erro";

/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 9) — o aviso fixo do Sheet ("Campos obrigatórios nesta etapa: NCM, Categoria.") e o da recusa do Salvar
 * ("Para salvar, preencha: …"). `faltam` são as CHAVES dos campos (as do catálogo); a tela mostra o nome de cada um, sem repetir. Sem faltas não desenha nada.
 * `dica` (só na recusa do Salvar): uma frase a mais dizendo o que fazer (ex.: escolher a Categoria para o cadastro do produto ser criado). Acessibilidade: o aviso FIXO muda a cada tecla (`role="status"`, anúncio educado — um alerta repetiria o anúncio a cada mudança da lista); só a RECUSA do Salvar (`recusa`) é `role="alert"`.
 */
export function AvisoObrigatorios({ faltam, titulo = "Campos obrigatórios nesta etapa", recusa = false, dica = null, className }: { faltam: readonly string[]; titulo?: string; recusa?: boolean; dica?: string | null; className?: string }) {
  const rotulos = rotulosDasFaltas([...faltam]);
  if (rotulos.length === 0) return null;
  return (
    <div
      role={recusa ? "alert" : "status"}
      data-testid="aviso-obrigatorios"
      className={`flex shrink-0 items-start gap-2 border-t bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100${className ? ` ${className}` : ""}`}
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{titulo}: {rotulos.join(", ")}.{dica ? ` ${dica}` : ""}</span>
    </div>
  );
}
