// Mural — o pedido de troca ABERTO ao soltar uma peça sobre outro lançamento (Task 15B; desenho § 2 "Ajuste do dono na prévia" e § 6.4; plano D29–D31).
// É uma CONFIRMAÇÃO de criar um pedido, então é Dialog (`docs/regras/ui-edicao.md`: criar/confirmar = Dialog; editar registro = Sheet). Mostra a peça, "De → Para" (a coleção só quando
// muda) e pede o motivo (OBRIGATÓRIO, Task 16E); a peça NÃO muda de lugar na hora: só depois que alguém com a seção "Aprovar troca de lançamento" aprovar.
//  · O destino vem pronto do quadro (`DestinoTroca`, de `destinosDeTroca`); a chave do bloco nunca é lida como texto.
//  · Enviar → `mural_pedir_troca` (`useMuralAcoes().pedirTroca`). Sucesso: toast e fecha (a peça ganha o contorno amarelo pela releitura). Erro: toast com o texto em PT e o Dialog CONTINUA
//    aberto — é aqui que aparece a recusa do servidor (lançada, Integração, destino que sumiu, motivo vazio; D17). A peça LACRADA pode pedir; o destino pode ser "Sem lançamento" (semana nula).
//  · O botão "Enviar pedido" só vale com algum texto no motivo (espaços não contam).
//  · Montagem condicional (`card` e `destino` nulos = nada montado): cada soltura nasce com o motivo limpo.
import { useRef, useState } from "react";
import { toast } from "sonner";
import { MuralFoto } from "@/components/mural/MuralFoto";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { mensagemErro } from "@/lib/erro-mensagem";
import { nomeLancamento } from "@/lib/lancamentos-opcoes";
import { diaMes } from "@/lib/mural/formatar";
import type { EntradaMural, MuralCard } from "@/lib/mural/tipos";
import type { DestinoTroca } from "@/lib/mural/troca";

export type MuralTrocaDialogProps = {
  /** A peça solta; `null` = nada aberto. */
  card: MuralCard | null;
  /** O bloco de lançamento onde ela foi solta; `null` = nada aberto. */
  destino: DestinoTroca | null;
  onFechar: () => void;
  /** O que alimentou o quadro: o nome da coleção de hoje e o nome do lançamento de hoje da peça (para escrever o "De"). Sem ele o "De" fica só com a subcoleção e o número do lançamento. */
  entrada?: Pick<EntradaMural, "colecoes" | "lancamentos">;
};

const MAX_MOTIVO = 500;
const NOME_SEM_SUBCOLECAO = "Sem subcoleção";

/** O nome da coleção de hoje da peça (a coleção só em texto vem da própria chave). */
function colecaoDoCard(card: MuralCard, entrada: MuralTrocaDialogProps["entrada"]): string {
  const achada = entrada?.colecoes.find((c) => c.chave === card.colecaoChave)?.nome;
  if (achada) return achada;
  return card.colecaoChave.startsWith("txt:") ? card.colecaoChave.slice(4).trim() : "";
}

function ConteudoDoDialog({ card, destino, onFechar, entrada }: { card: MuralCard; destino: DestinoTroca } & Pick<MuralTrocaDialogProps, "onFechar" | "entrada">) {
  const { pedirTroca } = useMuralAcoes();
  const [motivo, setMotivo] = useState("");
  const enviando = pedirTroca.isPending;
  const motivoOk = motivo.trim() !== "";
  /** Segura o duplo clique: `isPending` só aparece no render seguinte, e o segundo clique chegaria antes. */
  const emVoo = useRef(false);
  const nome = card.ref ? `${card.nome} (REF ${card.ref})` : card.nome;

  // a coleção só aparece quando MUDA (a peça segue na mesma coleção = o "De" e o "Para" ficam curtos)
  const mudaColecao = card.colecaoChave !== `id:${destino.colecaoId}`;
  const semana = (card.semana ?? "").trim();
  const lancamentoAtual = semana ? `Lançamento ${nomeLancamento(entrada?.lancamentos ?? [], semana)}` : "Sem lançamento";
  const data = diaMes(destino.data);
  const de = [mudaColecao ? colecaoDoCard(card, entrada) : "", (card.subcolecao ?? "").trim() || NOME_SEM_SUBCOLECAO, lancamentoAtual].filter(Boolean).join(" · ");
  const para = [mudaColecao ? destino.colecao : "", destino.subcolecao ?? NOME_SEM_SUBCOLECAO, data ? `${destino.titulo} (${data})` : destino.titulo].filter(Boolean).join(" · ");

  async function enviar() {
    if (enviando || emVoo.current || !motivoOk) return;
    emVoo.current = true;
    try {
      await pedirTroca.mutateAsync({ modeloId: card.id, colecaoId: destino.colecaoId, subcolecaoId: destino.subcolecaoId, semana: destino.semana, motivo: motivo.trim() });
      toast.success("Pedido de troca enviado para aprovação.");
      onFechar();
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível pedir a troca."));
    } finally {
      emVoo.current = false;
    }
  }

  return (
    // enquanto o pedido vai, Esc e clique fora não fecham (o pedido já está a caminho)
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !enviando) onFechar(); }}>
      <DialogContent data-mural-troca-dialog>
        <DialogHeader>
          <DialogTitle>Pedir troca de lançamento</DialogTitle>
          <DialogDescription>A peça só muda de lugar depois que o pedido for aprovado.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3">
          <span className="relative block aspect-[3/4] w-14 shrink-0 overflow-hidden rounded border bg-muted">
            <MuralFoto fonte={card.fontesFoto} alt={nome} rotulo={card.ref?.trim() || card.nome} />
          </span>
          <div className="min-w-0">
            <p className="inline-block rounded-sm bg-warning px-1 text-xs font-bold text-warning-foreground">{card.ref ?? "sem REF"}</p>
            <p className="truncate text-sm font-medium" title={card.nome}>{card.nome}</p>
          </div>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <p data-mural-troca-de><span className="text-muted-foreground">De: </span>{de}</p>
          <p data-mural-troca-para><span className="text-muted-foreground">Para: </span>{para}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mural-troca-dialog-motivo">Motivo (obrigatório)</Label>
          <Textarea
            id="mural-troca-dialog-motivo"
            rows={3}
            maxLength={MAX_MOTIVO}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            disabled={enviando}
            required
            aria-required="true"
            placeholder="Por que trocar de lançamento?"
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFechar} disabled={enviando}>Cancelar</Button>
          <Button type="button" className="ml-auto" onClick={() => void enviar()} disabled={enviando || !motivoOk} aria-busy={enviando}>Enviar pedido</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** `key` = peça + destino: cada soltura recomeça o formulário (o motivo da anterior não vaza). */
export function MuralTrocaDialog({ card, destino, onFechar, entrada }: MuralTrocaDialogProps) {
  if (!card || !destino) return null;
  return <ConteudoDoDialog key={`${card.id}|${destino.blocoChave}`} card={card} destino={destino} onFechar={onFechar} entrada={entrada} />;
}
