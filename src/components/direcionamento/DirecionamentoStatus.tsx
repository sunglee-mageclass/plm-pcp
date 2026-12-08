import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ehConfirmado, podeDesconfirmar, rotuloStatusDir, type DirProduto } from "@/lib/direcionamento-indice";

/** Selo do índice: "Confirmado" (verde, status 'separado') ou "Pendente" (âmbar). */
export function DirStatusSelo({ status }: { status: string | null | undefined }) {
  return (
    <StatusBadge tone={ehConfirmado(status) ? "success" : "warning"}>{rotuloStatusDir(status)}</StatusBadge>
  );
}

/**
 * Botão "Desconfirmar" — só aparece para produto confirmado, com CAD, e para quem pode editar.
 * O clique NÃO sobe (a linha/resultado abre o detalhe no clique): pede a confirmação (`onDesconfirmar`).
 */
export function DesconfirmarBotao({
  produto, readOnly, pendente, onDesconfirmar,
}: {
  produto: DirProduto;
  readOnly: boolean;
  pendente: boolean;
  onDesconfirmar: (p: DirProduto) => void;
}) {
  if (!podeDesconfirmar(produto, readOnly)) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-testid="dir-desconfirmar"
      aria-label={`Desconfirmar o Direcionamento de ${produto.nome ?? produto.ref ?? "este modelo"}`}
      disabled={pendente}
      className="text-muted-foreground hover:text-destructive"
      onClick={(e) => { e.stopPropagation(); onDesconfirmar(produto); }}
      // cmdk trata Enter no ROOT (dispara o onSelect do item SELECIONADO, que pode ser outro): o teclado não pode subir daqui.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Undo2 className="h-3.5 w-3.5" /> Desconfirmar
    </Button>
  );
}
