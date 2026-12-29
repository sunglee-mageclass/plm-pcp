// O rodapé sticky do Sheet "Medidas da Peça" (CQ do PCP, Deploy F, Tarefa 14), no padrão de `ui-padroes.md` §G (corpo rola, rodapé cola embaixo).
//  • Pendente, quem edita: `Cancelar` (esquerda, pelo `requestClose` do guarda de alterações) · `Salvar` (rascunho) · `Confirmar`.
//  • Confirmado: `Voltar` · selo "Confirmado por <nome> em <data/hora no fuso da loja>" · `Reabrir` (só quem edita).
//  • Produto fora da lista (`TEXTO_SAIU_DA_LISTA`): o motivo aparece também no confirmado (o `Reabrir` parado o aponta).
//  • Quem só vê: `Voltar` e nada mais. O botão da esquerda é `BotaoLeitura` (um `div role="button"`): navegar não pode morrer sob uma trava de leitura.
// Botão que não pode ser usado mostra o PORQUÊ ao lado (texto curto, sempre visível, ligado ao botão por `aria-describedby`).
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BotaoLeitura } from "@/components/shared/leitura-navegavel";

export const TEXTO_CONFIRMAR_SEM_MEDIDA = "Preencha pelo menos uma medida antes de confirmar.";
/** O produto deixou a lista do CQ com a ficha aberta (a Expedição foi desfeita, ou o CQ do tipo foi desligado na Config da Loja): o aviso do topo e o motivo do rodapé são este MESMO texto. */
export const TEXTO_SAIU_DA_LISTA = "Este produto saiu da lista do CQ: a Expedição foi desfeita ou o CQ deste tipo de produto foi desligado na Config da Loja. Feche a ficha.";
/** Nomeia o problema e como achá-lo (cor + aviso embaixo da tabela): quem não distingue o vermelho também entende. */
export const TEXTO_CORRIJA_MEDIDAS = "Há medida inválida: corrija as células marcadas em vermelho e com aviso.";

export type GravandoCq = "salvar" | "confirmar" | "reabrir" | null;

export function Rodape({
  confirmado, podeEditar, gravando, onVoltar, onSalvar, onConfirmar, onReabrir, salvarDesabilitado, confirmarDesabilitado, reabrirDesabilitado, motivo, selo,
}: {
  confirmado: boolean;
  podeEditar: boolean;
  gravando: GravandoCq;
  /** O `requestClose` do guarda: com alteração não salva abre "Descartar alterações?", sem ela fecha. */
  onVoltar: () => void;
  onSalvar: () => void;
  onConfirmar: () => void;
  onReabrir: () => void;
  salvarDesabilitado: boolean;
  confirmarDesabilitado: boolean;
  reabrirDesabilitado: boolean;
  /** Por que o botão principal está parado (ou `null`). */
  motivo: string | null;
  /** "Confirmado por Ana em 28/12/2026 10:00" (só confirmado). */
  selo: string | null;
}) {
  const idMotivo = motivo ? "cq-pcp-motivo" : undefined;
  const cancelar = !confirmado && podeEditar;
  return (
    <div className="shrink-0 border-t bg-background p-3">
      {motivo && podeEditar && (
        <p id="cq-pcp-motivo" role="note" className="mb-2 text-xs text-muted-foreground">{motivo}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <BotaoLeitura variant="outline" onAtivar={onVoltar}>
          {!cancelar && <ArrowLeft className="mr-1 h-4 w-4" />}
          {cancelar ? "Cancelar" : "Voltar"}
        </BotaoLeitura>
        {confirmado && selo && <span data-selo="" className="min-w-0 text-sm font-medium text-[var(--tone-success-fg)]">{selo}</span>}
        {!podeEditar && <span className="text-xs text-muted-foreground">Somente leitura.</span>}
        {podeEditar && (
          <div className="ml-auto flex items-center gap-2">
            {confirmado ? (
              <Button type="button" variant="outline" onClick={onReabrir} disabled={reabrirDesabilitado} aria-describedby={idMotivo}>
                {gravando === "reabrir" ? "Reabrindo…" : "Reabrir"}
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={onSalvar} disabled={salvarDesabilitado}>
                  {gravando === "salvar" ? "Salvando…" : "Salvar"}
                </Button>
                <Button type="button" onClick={onConfirmar} disabled={confirmarDesabilitado} aria-describedby={idMotivo}>
                  {gravando === "confirmar" ? "Confirmando…" : "Confirmar"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
