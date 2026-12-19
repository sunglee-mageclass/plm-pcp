import { createContext, useContext, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useReadOnly } from "@/components/RequirePermission";
import { BotaoLeitura } from "@/components/shared/leitura-navegavel";
import { UnsavedChangesGuard, useUnsavedGuard } from "./UnsavedChangesGuard";

/** O `requestClose` do guarda de "alterações não salvas" do shell, entregue aos filhos (o rodapé de cada OC mora neles). */
const FecharComGuardaCtx = createContext<(() => void) | null>(null);

/**
 * O botão "Voltar" do rodapé das OCs: passa pelo guarda de "alterações não salvas" do `OcModalShell` (com alteração pergunta "Descartar alterações?";
 * sem alteração fecha direto) — como o × e o Esc. Fora de um shell cai no `onClose`. NUNCA `onClick={onClose}` direto no Voltar de uma OC
 * (Debugger C-032: o Voltar fechava a OC e perdia a edição sem perguntar).
 */
export function OcVoltarButton({ onClose, navegaNaLeitura = false }: { onClose: () => void; navegaNaLeitura?: boolean }) {
  const requestClose = useContext(FecharComGuardaCtx);
  const somenteLeitura = useReadOnly();
  const conteudo = (
    <>
      <ArrowLeft className="h-4 w-4 md:mr-1" />
      <span className="max-md:sr-only">Voltar</span>
    </>
  );
  // `navegaNaLeitura` (OC de Produto Acabado e de Importado — Debugger 64º, NAV-C2 S1): quem só VÊ a página fica com o Voltar MORTO, porque o Sheet/Dialog da OC embrulha tudo num
  // `<fieldset disabled>` (e no celular o × também some). Para esse leitor o Voltar é `BotaoLeitura` (`div role="button"`; C-056, `shared/leitura-navegavel.tsx`): só fecha, passando pelo mesmo
  // guarda. Opt-in por tela: as OCs de Tecido/Aviamento/Insumo não passam a prop e seguem como estavam. Quem edita sempre tem o `<Button>` de sempre.
  if (navegaNaLeitura && somenteLeitura) {
    return <BotaoLeitura variant="outline" aria-label="Voltar" onAtivar={() => (requestClose ?? onClose)()}>{conteudo}</BotaoLeitura>;
  }
  return (
    <Button variant="outline" onClick={() => (requestClose ?? onClose)()} aria-label="Voltar">
      {conteudo}
    </Button>
  );
}

/**
 * Casca do modal de OC (Tecido/Aviamento): abrir uma OC EXISTENTE usa um Sheet
 * lateral a 70% (padrão dos cards do sistema); criar uma NOVA usa um Dialog
 * centralizado. Preserva o layout em grade — cabeçalho fixo · corpo rolável ·
 * rodapé fixo — em ambos, já que Sheet e Dialog são a mesma primitiva Radix.
 *
 * Passe `dirty` para ativar o guarda de "alterações não salvas": fechar (X, ESC,
 * clicar fora, Voltar do rodapé via `<OcVoltarButton>`) com alterações pendentes pede confirmação antes de descartar.
 */
export function OcModalShell({
  isEdit,
  onClose,
  children,
  dirty = false,
  discardMessage,
}: {
  isEdit: boolean;
  onClose: () => void;
  children: ReactNode;
  dirty?: boolean;
  discardMessage?: string;
}) {
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose });
  const grid = "grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] !overflow-hidden";
  const guard = <UnsavedChangesGuard confirm={confirm} message={discardMessage} />;
  if (isEdit) {
    return (
      <Sheet open onOpenChange={(o) => !o && requestClose()}>
        <SheetContent
          side="right"
          size="editor"
          className={`${grid} max-md:w-screen max-md:!p-4 max-md:[&>button]:hidden`}
        >
          <FecharComGuardaCtx.Provider value={requestClose}>
            {children}
            {guard}
          </FecharComGuardaCtx.Provider>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open onOpenChange={(o) => !o && requestClose()}>
      {/* fixedFooter+mobileFull vivem no primitivo agora (§G) — o grid header·corpo·rodapé
          e o full-screen mobile deixaram de ser injetados à mão aqui. */}
      <DialogContent fixedFooter mobileFull className="max-w-4xl">
        <FecharComGuardaCtx.Provider value={requestClose}>
          {children}
          {guard}
        </FecharComGuardaCtx.Provider>
      </DialogContent>
    </Dialog>
  );
}
