// O aviso que a lista PCP › CQ mostra quando a URL pede a ficha de um produto (`?modelo=<id>`) que NÃO está na lista já carregada (id errado, link velho, ou o produto não
// está mais liberado pela Expedição quando a pessoa abriu o link). Só informa e deixa sair: o `Voltar` tira `modelo` da URL. Nada grava; nenhum dado do produto aparece aqui.
import { BotaoLeitura, SheetContentNavegavel } from "@/components/shared/leitura-navegavel";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export function Indisponivel({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContentNavegavel somenteLeitura={false} side="right" size="editor" className="flex flex-col gap-0 p-0">
        <SheetHeader className="shrink-0 space-y-1 border-b p-4 pr-12 text-left">
          <SheetTitle>Produto indisponível</SheetTitle>
          <SheetDescription>
            Este produto não está na lista do CQ. Ele pode não ter sido recebido na Expedição, ou o tipo dele não está ligado no card “CQ do PCP” da Config da Loja.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1" />
        <div className="shrink-0 border-t bg-background p-3">
          <BotaoLeitura variant="outline" onAtivar={onClose}>Voltar</BotaoLeitura>
        </div>
      </SheetContentNavegavel>
    </Sheet>
  );
}
