// Mural — a aba APROVAÇÕES (Task 16; desenho § 6.4; mockup `Aprovacoes.dc.html`): a lista dos pedidos de troca de lançamento da LOJA INTEIRA (não depende do filtro de coleção do quadro),
// em 3 listas — Esperando / Aprovados / Recusados —, cada pedido com a foto da peça, REF, "de → para" (a coleção só quando ela muda), quem pediu, quando e o motivo.
//  · Aprovar e Recusar só aparecem para quem tem a opção "Aprovar troca de lançamento" do Mural (`criacao_mural:aprovar_troca_lancamento`, `canEdit(CHAVE_APROVAR_TROCA)`; o admin da loja e o super admin passam em tudo). É uma permissão SEPARADA de
//    "Mover card para outro lançamento" (quem pede não aprova só por pedir) e não exige editar o Planejamento nem o Desenvolvimento. O servidor confere de novo (`mural_decidir_troca`).
//    A opção NÃO exige editar a página: o `ReadOnlyScope` do trecho decide pela opção, e não herda a trava de "somente leitura" da página (senão o `Dialog` e o `AlertDialogAction` se desabilitariam).
//  · Aprovar pede CONFIRMAÇÃO (`ConfirmarAcaoDialog`); Recusar abre um Dialog que EXIGE o motivo (o botão só vale com texto; o servidor também recusa sem motivo).
//  · Decidir não é esperado até a lista reler (a releitura são várias consultas): o pedido decidido fica com os botões DESABILITADOS até sair da lista (um 2º clique daria `mural_troca_ja_decidida`),
//    e um `ref` segura o clique duplo no mesmo instante. Se o servidor recusar, a trava solta e o texto em PT-BR vai para o toast (`mensagemErro`).
//  · Carga sem enganar: carregando, erro (com "Tentar de novo") e lista vazia de verdade são estados diferentes; "Nenhum pedido nesta aba." só aparece com a leitura concluída.
//  · A foto é a da hierarquia (`MuralFoto` ← `useFotoUrl` ← `fotoPrincipal`): esta tela nunca escolhe foto.
//  · Cor do estado (Task 16C), a mesma da peça no quadro: a seta e a etiqueta "para" são AMARELAS no Esperando, VERDES nos Aprovados e VERMELHAS nos Recusados (tons semânticos `TONE_BG/TONE_FG`,
//    texto legível; o estado também vem escrito, nunca só a cor). Aprovados e Recusados dizem se quem pediu já CONFIRMOU o resultado ("Confirmado por …") ou se ainda se espera por ele.
//  · A recusa do servidor ao APROVAR é lida por quem aprova: o texto diz a saída dele (recusar o pedido…), e não o "peça de novo" de quem pede (`mensagemErroAoAprovar`).
import { useRef, useState } from "react";
import { ArrowRight, CheckCircle2, WifiOff, XCircle } from "lucide-react";
import { toast } from "sonner";
import { MuralFoto } from "@/components/mural/MuralFoto";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { ConfirmarAcaoDialog, type PedidoConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { useMuralPedidos, type PedidoComPeca, type StatusAbaPedidos } from "@/hooks/useMuralPedidos";
import { TONE_BG, TONE_FG, type Tone } from "@/lib/chart-colors";
import { mensagemErro, mensagemErroAoAprovar } from "@/lib/erro-mensagem";
import type { LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { dataHoraBrLocal } from "@/lib/mural/formatar";
import { CHAVE_APROVAR_TROCA } from "@/lib/mural/permissoes";
import { lugarDoPedido, mensagemDecisao, mudaColecao, type StatusPedidoTroca } from "@/lib/mural/troca";

const MAX_MOTIVO = 500;
const ABAS: ReadonlyArray<{ status: StatusAbaPedidos; rotulo: string }> = [
  { status: "pendente", rotulo: "Esperando" },
  { status: "aprovado", rotulo: "Aprovados" },
  { status: "recusado", rotulo: "Recusados" },
];
/** O tom de cada estado do pedido: o mesmo par amarelo/verde/vermelho do contorno da peça no quadro (pendente, aprovado, recusado). */
const TOM_DO_PEDIDO: Partial<Record<StatusPedidoTroca, Tone>> = { pendente: "warning", aprovado: "success", recusado: "danger" };
const TEXTO_SEM_PERMISSAO = 'Só quem tem a permissão "Aprovar troca de lançamento" vê os botões Aprovar e Recusar.';

/** O "de" e o "para" do pedido em uma linha cada; a coleção só aparece quando ela muda. */
function lugaresDoPedido(item: PedidoComPeca, lancamentos: readonly LancamentoOpcao[]): { de: string; para: string } {
  const comColecao = mudaColecao(item.pedido);
  return { de: lugarDoPedido(item.pedido.de, lancamentos, comColecao), para: lugarDoPedido(item.pedido.para, lancamentos, comColecao) };
}

const nomeDaPeca = (item: PedidoComPeca): string => {
  const nome = item.peca?.nome.trim() || "Peça indisponível";
  return item.peca?.ref ? `${nome} (REF ${item.peca.ref})` : nome;
};

type CartaoProps = {
  item: PedidoComPeca; lancamentos: readonly LancamentoOpcao[];
  /** Mostra Aprovar/Recusar (só pedido pendente, só para quem tem a opção "Aprovar troca de lançamento"). */
  podeDecidir: boolean;
  /** Desabilita os botões: uma decisão em andamento ou este pedido já decidido (a lista ainda não releu). */
  travado: boolean; jaDecidido: boolean;
  onAprovar: () => void; onRecusar: () => void;
};

function Cartao({ item, lancamentos, podeDecidir, travado, jaDecidido, onAprovar, onRecusar }: CartaoProps) {
  const { pedido, peca } = item;
  const { de, para } = lugaresDoPedido(item, lancamentos);
  const nome = peca?.nome.trim() || "Peça indisponível";
  const ref = peca?.ref ?? null;
  const tom: Tone = TOM_DO_PEDIDO[pedido.status] ?? "neutral";
  // O resultado já foi confirmado? Vale a DATA (`vistoEm`), nunca o nome: o gatilho do pedido novo da MESMA pessoa na peça também confirma, e um nome vazio não pode virar "aguardando"
  const confirmadoPor = pedido.vistoEm ? (pedido.vistoPorNome ? `Confirmado por ${pedido.vistoPorNome}` : "Confirmado") : null;
  const textoConfirmacao = confirmadoPor ? `${confirmadoPor} em ${dataHoraBrLocal(pedido.vistoEm) ?? "—"}` : "Aguardando quem pediu confirmar";
  return (
    <article data-mural-pedido={pedido.id} className="flex flex-wrap items-center gap-5 rounded-xl border bg-card p-4 text-card-foreground">
      <span className="relative block aspect-[3/4] w-24 shrink-0 overflow-hidden rounded-lg border bg-muted">
        <MuralFoto fonte={peca?.fontesFoto ?? null} alt={nome} rotulo={ref ?? nome} />
      </span>
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-sm bg-warning px-1.5 py-0.5 text-xs font-bold text-warning-foreground">{ref ?? "sem REF"}</span>
          <b className="text-base">{nome}</b>
          {peca?.versao ? <span className="text-xs text-muted-foreground">{`v${peca.versao}`}</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <span data-mural-pedido-de className="rounded-md bg-muted px-2.5 py-1">{de}</span>
          <ArrowRight role="img" aria-label="para" className="h-5 w-5 shrink-0" style={{ color: TONE_FG[tom] }} />
          <span data-mural-pedido-para style={{ backgroundColor: TONE_BG[tom], color: TONE_FG[tom] }} className="rounded-md px-2.5 py-1 font-semibold">{para}</span>
        </div>
        <p className="text-sm">Pedido por <b>{pedido.pedidoPorNome ?? "alguém"}</b> em <span className="tabular-nums">{dataHoraBrLocal(pedido.pedidoEm) ?? "—"}</span></p>
        <p className="text-sm">{`Motivo: ${pedido.motivo ?? "sem motivo"}`}</p>
        {pedido.status === "aprovado" && (
          <p className="flex items-start gap-1.5 text-sm font-semibold">
            <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            {`Aprovado por ${pedido.decididoPorNome ?? "alguém"} em ${dataHoraBrLocal(pedido.decididoEm) ?? "—"} — a peça já está no novo lançamento.`}
          </p>
        )}
        {pedido.status === "recusado" && (
          <>
            <p className="flex items-start gap-1.5 text-sm font-semibold">
              <XCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              {`Recusado por ${pedido.decididoPorNome ?? "alguém"} em ${dataHoraBrLocal(pedido.decididoEm) ?? "—"} — a peça ficou onde estava.`}
            </p>
            <p className="text-sm">{`Motivo da recusa: ${pedido.motivoDecisao ?? "sem motivo"}`}</p>
          </>
        )}
        {(pedido.status === "aprovado" || pedido.status === "recusado") && (
          <p data-mural-pedido-confirmacao={confirmadoPor ? "confirmado" : "aguardando"} className="text-sm text-muted-foreground">{textoConfirmacao}</p>
        )}
      </div>
      {podeDecidir && pedido.status === "pendente" && (
        <div className="flex basis-48 shrink-0 flex-col gap-2">
          <Button type="button" className="h-11" onClick={onAprovar} disabled={travado}>Aprovar a troca</Button>
          <Button type="button" variant="outline" className="h-11 border-destructive text-destructive hover:text-destructive" onClick={onRecusar} disabled={travado}>Recusar</Button>
          <span role={jaDecidido ? "status" : undefined} className="text-xs text-muted-foreground">
            {jaDecidido ? "Decisão registrada. Atualizando a lista…" : "A decisão fica na Auditoria, com o seu nome e a hora."}
          </span>
        </div>
      )}
    </article>
  );
}

/** O Dialog da recusa: o motivo é OBRIGATÓRIO. Montado só com um pedido (`key` = o pedido): cada recusa nasce com o motivo limpo. */
function RecusarDialog({ item, enviando, onFechar, onRecusar }: { item: PedidoComPeca; enviando: boolean; onFechar: () => void; onRecusar: (motivo: string) => Promise<boolean> }) {
  const [motivo, setMotivo] = useState("");
  const motivoLimpo = motivo.trim();
  async function recusar() {
    if (!motivoLimpo || enviando) return;
    if (await onRecusar(motivoLimpo)) onFechar();   // o erro do servidor deixa o Dialog aberto, com o motivo escrito
  }
  return (
    // enquanto a recusa vai, Esc e clique fora não fecham (ela já está a caminho)
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !enviando) onFechar(); }}>
      <DialogContent data-mural-recusar-dialog>
        <DialogHeader>
          <DialogTitle>Recusar o pedido de troca</DialogTitle>
          <DialogDescription>{`A peça “${nomeDaPeca(item)}” fica onde está. O motivo aparece no pedido recusado.`}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mural-recusa-motivo">Motivo da recusa (obrigatório)</Label>
          <Textarea id="mural-recusa-motivo" rows={3} maxLength={MAX_MOTIVO} value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={enviando} placeholder="Por que recusar a troca?" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFechar} disabled={enviando}>Voltar</Button>
          <Button type="button" variant="destructive" className="ml-auto" onClick={() => void recusar()} disabled={!motivoLimpo || enviando} aria-busy={enviando}>Recusar pedido</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MuralAprovacoes() {
  const { canEdit } = useAuth();
  const podeDecidir = canEdit(CHAVE_APROVAR_TROCA);
  const { lista: lancamentos } = useLancamentoOpcoes();
  const { decidirTroca } = useMuralAcoes();
  const [status, setStatus] = useState<StatusAbaPedidos>("pendente");
  const pendentes = useMuralPedidos("pendente");   // o contador do Esperando (a mesma leitura do contador da aba do Mural: uma consulta só)
  const lista = useMuralPedidos(status);

  const [aprovando, setAprovando] = useState<PedidoComPeca | null>(null);
  const [recusando, setRecusando] = useState<PedidoComPeca | null>(null);
  const [decididos, setDecididos] = useState<ReadonlySet<string>>(() => new Set());
  /** Segura o clique duplo no mesmo instante: `isPending` só aparece no render seguinte, e o 2º clique chegaria antes. */
  const emVoo = useRef(false);
  const decidindo = decidirTroca.isPending;

  /** Manda a decisão. `true` = o servidor aceitou. O erro vira toast em PT-BR e solta a trava. */
  async function decidir(item: PedidoComPeca, aprovar: boolean, motivo: string): Promise<boolean> {
    if (emVoo.current || decidirTroca.isPending || decididos.has(item.pedido.id)) return false;
    emVoo.current = true;
    try {
      const r = await decidirTroca.mutateAsync({ pedidoId: item.pedido.id, aprovar, motivo });
      setDecididos((antes) => new Set(antes).add(item.pedido.id));   // fica travado até a lista reler e o pedido sair dela
      toast.success(mensagemDecisao(aprovar, r.aviso));
      return true;
    } catch (e) {
      // quem APROVA lê a recusa do servidor com a saída dele (recusar o pedido…); quem recusa recebe o texto de sempre
      toast.error(aprovar ? mensagemErroAoAprovar(e, "Não foi possível aprovar a troca.") : mensagemErro(e, "Não foi possível recusar o pedido de troca."));
      return false;
    } finally {
      emVoo.current = false;
    }
  }

  const confirmacao: PedidoConfirmacao | null = aprovando
    ? (() => {
        const { de, para } = lugaresDoPedido(aprovando, lancamentos);
        return {
          titulo: "Aprovar a troca de lançamento?",
          descricao: `A peça “${nomeDaPeca(aprovando)}” vai de ${de} para ${para}. O card muda de lugar assim que você confirmar.`,
          confirmar: "Aprovar a troca", cancelar: "Cancelar", destrutivo: false,
          onConfirmar: () => { void decidir(aprovando, true, ""); },
        };
      })()
    : null;

  const itens = lista.itens;
  let corpo;
  if (lista.erro) {
    corpo = (
      <div role="alert" className="flex min-h-[30vh] flex-col items-center justify-center gap-3">
        <EmptyState icon={WifiOff} title="Não foi possível carregar os pedidos" description="Tente de novo. Se continuar, verifique a conexão ou entre outra vez." className="max-w-lg" />
        <Button type="button" onClick={lista.tentarDeNovo} disabled={lista.tentando}>{lista.tentando ? "Tentando…" : "Tentar de novo"}</Button>
      </div>
    );
  } else if (itens === undefined) {
    corpo = lista.carregando ? (
      <div role="status" aria-busy="true" className="space-y-3">
        <p className="text-sm text-muted-foreground">Carregando os pedidos…</p>
        <Skeleton className="h-32 w-full" />
      </div>
    ) : (
      <EmptyState title="Nenhuma loja ativa" description="Escolha uma loja para ver os pedidos de troca." />
    );
  } else if (itens.length === 0) {
    corpo = <div data-mural-aprovacoes-vazio><EmptyState title="Nenhum pedido nesta aba." /></div>;
  } else {
    corpo = (
      <div className="flex flex-col gap-4">
        {itens.map((item) => (
          <Cartao
            key={item.pedido.id} item={item} lancamentos={lancamentos} podeDecidir={podeDecidir}
            travado={decidindo || decididos.has(item.pedido.id)} jaDecidido={decididos.has(item.pedido.id)}
            onAprovar={() => setAprovando(item)} onRecusar={() => setRecusando(item)}
          />
        ))}
      </div>
    );
  }

  return (
    // a opção decide a escrita: a trava de "somente leitura" da PÁGINA não vale aqui (sem a opção, nem há botão)
    <ReadOnlyScope value={!podeDecidir}>
      <div data-mural-aprovacoes className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {ABAS.map((a) => {
            const ativo = a.status === status;
            const rotulo = a.status === "pendente" && pendentes.itens ? `${a.rotulo} (${pendentes.itens.length})` : a.rotulo;
            return (
              <Button key={a.status} type="button" variant={ativo ? "default" : "outline"} className="rounded-full" aria-pressed={ativo} onClick={() => setStatus(a.status)}>
                {rotulo}
              </Button>
            );
          })}
          {!podeDecidir && <span className="ml-auto text-sm text-muted-foreground">{TEXTO_SEM_PERMISSAO}</span>}
        </div>
        {corpo}
        <ConfirmarAcaoDialog pedido={confirmacao} onClose={() => setAprovando(null)} pendente={decidindo} />
        {recusando && (
          <RecusarDialog
            key={recusando.pedido.id} item={recusando} enviando={decidindo} onFechar={() => setRecusando(null)}
            onRecusar={(motivo) => decidir(recusando, false, motivo)}
          />
        )}
      </div>
    </ReadOnlyScope>
  );
}
