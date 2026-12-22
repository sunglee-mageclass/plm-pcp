// Mural — a área "Mover para outro lançamento" do painel lateral da peça (Parte 3; desenho § 5.3 e § 6.4; plano D31). Vai no `rodape` do `MuralPecaSheet`.
// Trocar de lançamento NÃO move a peça na hora: abre um PEDIDO (`mural_pedir_troca`) que quem tem a seção "Aprovar troca de lançamento" aprova ou recusa; até lá a peça fica onde está,
// com a borda vermelha. Quem pediu (ou o admin) cancela o pedido pendente.
//  · As opções do formulário saem SÓ de `destinos` (`destinosDeTroca(faixas do quadro)`): as coleções que estão no quadro, as subcoleções cadastradas e "Sem subcoleção", os lançamentos
//    `normal` de cada uma. Para mandar a peça a uma coleção fora do filtro, a pessoa a marca no filtro. A chave do bloco guardada no estado é só uma CHAVE: o destino sai sempre de `destinos.get()`
//    (se o quadro for relido e o bloco sumir, o botão desabilita; a chave nunca é lida como texto).
//  · Peça lançada, lacrada ou com pedido (`pegaDaPeca`) mostra o aviso e NÃO o formulário. Com pedido pendente mostra também de → para, quem pediu e quando — e o Cancelar — MESMO
//    se a peça foi lacrada depois do pedido (senão o pedido ficaria preso).
//  · Quem só vê o Planejamento nem monta esta área (`MuralPage` só passa o `rodape` a quem edita). Dentro do `fieldset` do painel, tudo o que grava é `<button>`/`<select>`/`<textarea>` de verdade.
//  · A Integração a tela não lê (D17): a recusa do servidor aparece no toast, em PT (`mensagemMural`).
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { InfoHover } from "@/components/shared/InfoHover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { mensagemErro } from "@/lib/erro-mensagem";
import { nomeLancamento, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { dataBrTexto, dataHoraBrLocal } from "@/lib/mural/formatar";
import type { MuralCard } from "@/lib/mural/tipos";
import { AVISO_PEGA, mesmoLugar, pegaDaPeca, type DestinoTroca, type PedidoTroca } from "@/lib/mural/troca";

export type MuralTrocaAreaProps = {
  card: MuralCard;
  /** O pedido de troca PENDENTE desta peça; `null` = nenhum. */
  pedido: PedidoTroca | null;
  /** Os blocos que podem receber a peça: `destinosDeTroca(dados.faixas)`. */
  destinos: ReadonlyMap<string, DestinoTroca>;
  /** Os nomes dos lançamentos (para escrever "de → para" do pedido); sem eles o lançamento aparece pelo número. */
  lancamentos?: readonly LancamentoOpcao[];
};

const SEM_SUBCOLECAO = "__sem__";   // valor do item "Sem subcoleção" (o Select do Radix não aceita valor vazio)
const NOME_SEM_SUBCOLECAO = "Sem subcoleção";
const MAX_MOTIVO = 500;

const chaveSub = (d: Pick<DestinoTroca, "subcolecaoId">): string => d.subcolecaoId ?? SEM_SUBCOLECAO;
const rotuloDoLancamento = (d: DestinoTroca): string => {
  const data = dataBrTexto(d.data);
  return data ? `${d.titulo} (${data})` : d.titulo;
};

/** O "de" ou o "para" do pedido em uma linha: "FALL 27 · Fall 1 · Lançamento 1". */
function lugarDoPedido(l: { colecao: string | null; subcolecao: string | null; semana: string | null }, lancamentos: readonly LancamentoOpcao[]): string {
  const lancamento = l.semana ? `Lançamento ${nomeLancamento(lancamentos, l.semana)}` : "Sem lançamento";
  return [l.colecao, l.subcolecao ?? NOME_SEM_SUBCOLECAO, lancamento].filter(Boolean).join(" · ");
}

/** Onde o formulário começa: na coleção e na subcoleção de hoje da peça (se estão entre os destinos); o lançamento sempre começa vazio. */
function escolhaInicial(card: MuralCard, destinos: readonly DestinoTroca[]): { colecaoId: string; subKey: string } {
  const daColecao = destinos.filter((d) => `id:${d.colecaoId}` === card.colecaoChave);
  if (daColecao.length === 0) return { colecaoId: "", subKey: "" };
  const nome = (card.subcolecao ?? "").trim() || null;
  const daSub = daColecao.find((d) => (d.subcolecao ?? null) === nome);
  const subs = new Set(daColecao.map(chaveSub));
  return { colecaoId: daColecao[0].colecaoId, subKey: daSub ? chaveSub(daSub) : subs.size === 1 ? [...subs][0] : "" };
}

function FormularioTroca({ card, destinos }: { card: MuralCard; destinos: ReadonlyMap<string, DestinoTroca> }) {
  const { pedirTroca } = useMuralAcoes();
  const lista = useMemo(() => [...destinos.values()], [destinos]);
  const [inicial] = useState(() => escolhaInicial(card, lista));
  const [colecaoId, setColecaoId] = useState(inicial.colecaoId);
  const [subKey, setSubKey] = useState(inicial.subKey);
  const [blocoChave, setBlocoChave] = useState("");
  const [motivo, setMotivo] = useState("");

  const colecoes = useMemo(() => [...new Map(lista.map((d) => [d.colecaoId, d.colecao])).entries()], [lista]);
  const subs = useMemo(
    () => [...new Map(lista.filter((d) => d.colecaoId === colecaoId).map((d) => [chaveSub(d), d.subcolecao ?? NOME_SEM_SUBCOLECAO])).entries()],
    [lista, colecaoId],
  );
  const lancamentos = useMemo(() => lista.filter((d) => d.colecaoId === colecaoId && chaveSub(d) === subKey), [lista, colecaoId, subKey]);

  // o destino SEMPRE sai do mapa; chave que sumiu da leitura (ou de outra coleção/subcoleção) = sem destino
  const escolhido = blocoChave ? destinos.get(blocoChave) ?? null : null;
  const destino = escolhido && escolhido.colecaoId === colecaoId && chaveSub(escolhido) === subKey ? escolhido : null;
  const igual = destino !== null && mesmoLugar(card, destino);
  const pedindo = pedirTroca.isPending;

  function aoMudarColecao(id: string) {
    setColecaoId(id);
    setBlocoChave("");
    const daColecao = lista.filter((d) => d.colecaoId === id);
    const unicas = [...new Set(daColecao.map(chaveSub))];
    setSubKey(unicas.length === 1 ? unicas[0] : "");   // coleção com uma subcoleção só: já vem escolhida (o lançamento nunca vem sozinho)
  }
  function aoMudarSub(chave: string) {
    setSubKey(chave);
    setBlocoChave("");
  }

  async function pedir() {
    if (!destino || igual || pedindo) return;
    try {
      await pedirTroca.mutateAsync({ modeloId: card.id, colecaoId: destino.colecaoId, subcolecaoId: destino.subcolecaoId, semana: destino.semana, motivo: motivo.trim() });
      toast.success("Pedido de troca enviado para aprovação.");
      setBlocoChave("");
      setMotivo("");
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível pedir a troca de lançamento."));
    }
  }

  if (lista.length === 0) {
    return <p className="text-sm text-muted-foreground">Não há lançamento de destino no quadro. Marque a coleção de destino no filtro do Mural.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        {/* informação complementar de campo = InfoHover ao lado do rótulo, nunca texto fixo embaixo (`ui-edicao.md`); fora do <label>, para o clique no "i" não focar o campo */}
        <div className="flex items-center gap-1">
          <Label htmlFor="mural-troca-colecao">Coleção</Label>
          <InfoHover ariaLabel="Sobre as coleções de destino">Só aparecem as coleções que estão no quadro; para mandar a peça a outra, marque-a no filtro.</InfoHover>
        </div>
        <Select value={colecaoId} onValueChange={aoMudarColecao} disabled={pedindo}>
          <SelectTrigger id="mural-troca-colecao" aria-label="Coleção de destino"><SelectValue placeholder="Escolha a coleção" /></SelectTrigger>
          <SelectContent>{colecoes.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mural-troca-subcolecao">Subcoleção</Label>
        <Select value={subKey} onValueChange={aoMudarSub} disabled={pedindo || !colecaoId}>
          <SelectTrigger id="mural-troca-subcolecao" aria-label="Subcoleção de destino"><SelectValue placeholder="Escolha a subcoleção" /></SelectTrigger>
          <SelectContent>{subs.map(([chave, nome]) => <SelectItem key={chave} value={chave}>{nome}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mural-troca-lancamento">Lançamento</Label>
        <Select value={blocoChave} onValueChange={setBlocoChave} disabled={pedindo || !subKey}>
          <SelectTrigger id="mural-troca-lancamento" aria-label="Lançamento de destino"><SelectValue placeholder="Escolha o lançamento" /></SelectTrigger>
          <SelectContent>{lancamentos.map((d) => <SelectItem key={d.blocoChave} value={d.blocoChave}>{rotuloDoLancamento(d)}</SelectItem>)}</SelectContent>
        </Select>
        {igual && <p role="status" className="text-xs text-muted-foreground">A peça já está nesse lançamento.</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mural-troca-motivo">Motivo (opcional)</Label>
        <Textarea id="mural-troca-motivo" rows={2} maxLength={MAX_MOTIVO} value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={pedindo} placeholder="Por que trocar de lançamento?" />
      </div>
      <Button type="button" onClick={() => void pedir()} disabled={!destino || igual || pedindo} aria-busy={pedindo}>Pedir troca</Button>
    </div>
  );
}

function AreaDaPeca({ card, pedido, destinos, lancamentos = [] }: MuralTrocaAreaProps) {
  const { user, isTenantAdmin, isSuperAdmin } = useAuth();
  const { cancelarTroca } = useMuralAcoes();
  const pega = pegaDaPeca(card, pedido !== null);
  // só quem pediu ou o admin da loja cancela (o servidor confere de novo: `mural_sem_permissao_autor`)
  const podeCancelar = pedido !== null && (isTenantAdmin || isSuperAdmin || (!!user?.id && pedido.pedidoPor === user.id));
  // O pedido que o servidor já cancelou segue na tela até o quadro reler (a releitura não é esperada: o aviso de sucesso não espera 8 consultas). Até lá o botão NÃO volta a valer: um
  // 2º clique daria "mural_troca_ja_decidida". A trava é por id: outro pedido da mesma peça nasce com o botão vivo; se o servidor recusar, a trava solta.
  const [canceladoId, setCanceladoId] = useState<string | null>(null);
  /** Segura o clique duplo no mesmo instante: `isPending` só aparece no render seguinte, e o 2º clique chegaria antes. */
  const emVoo = useRef(false);
  const jaCancelado = pedido !== null && canceladoId === pedido.id;

  async function cancelar() {
    if (!pedido || cancelarTroca.isPending || emVoo.current || jaCancelado) return;
    emVoo.current = true;
    try {
      await cancelarTroca.mutateAsync({ pedidoId: pedido.id });
      setCanceladoId(pedido.id);
      toast.success("Pedido de troca cancelado.");
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível cancelar o pedido de troca."));
    } finally {
      emVoo.current = false;
    }
  }

  return (
    <section data-mural-troca className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Mover para outro lançamento</h3>
      {pega !== "livre" && <p role="status" className="rounded-md border border-border bg-muted p-2 text-sm">{AVISO_PEGA[pega]}</p>}
      {pedido && (
        <div data-mural-troca-pedido className="flex flex-col gap-1 text-sm">
          <p><span className="text-muted-foreground">De: </span>{lugarDoPedido(pedido.de, lancamentos)}</p>
          <p><span className="text-muted-foreground">Para: </span>{lugarDoPedido(pedido.para, lancamentos)}</p>
          <p className="text-xs text-muted-foreground">{`Pedido por ${pedido.pedidoPorNome ?? "alguém"} em ${dataHoraBrLocal(pedido.pedidoEm) ?? "—"}`}</p>
          {pedido.motivo && <p>{`Motivo: ${pedido.motivo}`}</p>}
          {podeCancelar && (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => void cancelar()} disabled={cancelarTroca.isPending || jaCancelado}>Cancelar pedido</Button>
          )}
        </div>
      )}
      {pega === "livre" && <FormularioTroca card={card} destinos={destinos} />}
    </section>
  );
}

/** `key` = a peça: abrir outra peça com o painel aberto recomeça o formulário (nada da peça anterior vaza). */
export function MuralTrocaArea(props: MuralTrocaAreaProps) {
  return <AreaDaPeca key={props.card.id} {...props} />;
}
