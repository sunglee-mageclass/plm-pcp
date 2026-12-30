// Célula "Lacrado" da linha L1 do Sheet do Planejamento (dez/2026, Task 6): o botão Fechar / Reabrir + "Fechado por Fulano, dd/mm hh:mm" + o MOTIVO quando o botão está desabilitado.
// Só props: o estado do botão vem de `estadoBotaoLacrado` (`@/lib/lacrado`, puro e testado), a chamada à RPC e o pedido de confirmação são do orquestrador.
// O botão NUNCA some (spec): sem permissão / com alteração não salva / reprovado / sem grade ele aparece desabilitado e o motivo fica VISÍVEL (no celular não há hover; o `title` do <span> serve o desktop).
import { Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { textoLacre, type EstadoBotaoLacrado, type Lacre } from "@/lib/lacrado";

export function LacradoBotao({ lacre, tz, estado, onClick }: {
  lacre: Lacre;
  /** Fuso da loja (a data do "Fechado por…" é dd/mm hh:mm NESTE fuso). */
  tz: string;
  estado: EstadoBotaoLacrado;
  onClick: () => void;
}) {
  return (
    <div className="grid gap-1" data-testid="lacrado-celula" data-lacrado={lacre.lacrado ? "sim" : "nao"}>
      {/* O `title` mora no <span>: botão desabilitado não recebe hover/ponteiro, o texto do porquê precisa de um irmão que receba. */}
      {/* `h-9` (+ `max-md:h-11` do `size="sm"`): mesma altura dos Selects vizinhos da linha (Status/Estilista/Origem), só neste uso — com os 30px do `sm` o botão ficava mais baixo que a caixa ao lado. */}
      <span title={estado.motivo ?? undefined} className="inline-flex">
        <Button
          type="button"
          size="sm"
          variant={lacre.lacrado ? "outline" : "default"}
          disabled={estado.desabilitado}
          className="h-9 w-full gap-1.5 max-sm:h-11"
          data-testid="lacrado-botao"
          onClick={onClick}
        >
          {lacre.lacrado ? <LockOpen className="h-3.5 w-3.5 shrink-0" /> : <Lock className="h-3.5 w-3.5 shrink-0" />}
          {estado.rotulo}
        </Button>
      </span>
      {lacre.lacrado && <p data-testid="lacrado-texto" className="text-[11px] leading-4 text-muted-foreground">{textoLacre(lacre, tz)}</p>}
      {estado.motivo && <p data-testid="lacrado-motivo" className="text-[11px] leading-4 text-muted-foreground">{estado.motivo}</p>}
    </div>
  );
}
