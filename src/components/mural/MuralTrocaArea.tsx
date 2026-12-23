// Mural — a área "Mover para outro lançamento" do painel lateral da peça (Parte 3; desenho § 5.3 e § 6.4; plano D31). Vai no `rodape` do `MuralPecaSheet`.
// Trocar de lançamento NÃO move a peça na hora: abre um PEDIDO (`mural_pedir_troca`) que quem tem a opção "Aprovar troca de lançamento" aprova ou recusa (outra opção, separada de "Mover card para outro lançamento"; na aba Aprovações); até lá a peça fica onde está,
// com o contorno amarelo. Quem pediu (ou quem administra a loja) cancela o pedido pendente.
//  · O RESULTADO (Task 16C): aprovado ou recusado, a peça fica verde ou vermelha e este painel mostra "Troca aprovada/recusada", quem pediu, de → para, quem decidiu e quando e, na recusa, o MOTIVO, até
//    quem pediu (ou o admin) clicar em "Confirmar" (`mural_confirmar_resultado_troca`). `MuralResultadoTroca` é exportado: o leitor também vê o bloco (só leitura, sem o botão).
//    O bloco não depende de `pegaDaPeca` nem do pedido pendente: peça aprovada e depois lançada continua com o resultado à mostra (senão ficaria verde para sempre, sem como confirmar), e o
//    pedido novo de OUTRA pessoa não apaga o resultado de quem pediu antes (só a MESMA pessoa pedindo de novo o confirma sozinha). A cor da peça, sim, é a do pendente (pendente › resultado).
//  · VÁRIOS resultados na mesma peça (rodada de correção 1): a Ana é recusada e não confirma; o Caio pede a mesma peça e é aprovado → são DOIS blocos, um por pedido (`key` = o pedido, cada um com a sua trava),
//    primeiro os de quem está logado e depois os outros, do mais recente ao mais antigo (`resultadosDoUsuarioPrimeiro`); o botão Confirmar de cada bloco é só de quem pediu AQUELE pedido ou de quem administra a loja (e só aparece dentro desta área, que exige a opção Mover).
//    A cor da peça é a do resultado mais recente (`resultadosDoQuadro`).
//  · Quem NÃO tem a opção Mover (o leitor, e também quem só tem Aprovar) usa `MuralTrocaLeitura`: os mesmos blocos de resultado e o do pedido esperando (`PedidoPendenteTroca`), tudo só leitura: sem Confirmar, sem Cancelar, sem a área de pedir.
//  · As opções do formulário saem SÓ de `destinos` (`destinosDeTroca(faixas do quadro)`): as coleções que estão no quadro, as subcoleções cadastradas e "Sem subcoleção" (as DUAS, de TODA coleção,
//    mesmo vazias), os lançamentos `normal` de cada uma e, por último, "Sem lançamento" (Task 16E: a peça pode ficar na subcoleção/coleção sem lançamento; o servidor tira a data de lançamento).
//    Para mandar a peça a uma coleção fora do filtro, a pessoa a marca no filtro. A chave do bloco guardada no estado é só uma CHAVE: o destino sai sempre de `destinos.get()`
//    (se o quadro for relido e o bloco sumir, o botão desabilita; a chave nunca é lida como texto).
//  · Peça lançada (flag `lancado` OU data de lançamento real preenchida) ou com pedido (`pegaDaPeca`) mostra o aviso e NÃO o formulário. A peça LACRADA troca como qualquer outra (Task 16E: só o
//    lançamento real trava); o borda verde grossa dela continua no quadro. Com pedido pendente mostra também de → para, quem pediu e quando — e o Cancelar — MESMO
//    se a peça foi lançada depois do pedido (senão o pedido ficaria preso).
//  · Esta área só é montada para quem tem a opção "Mover card para outro lançamento" (`permissoesDoMural().mover`; Ver ou Editar do Mural, sozinhos, não bastam, e Aprovar também não): `MuralPage` só lhe passa o `rodape` com `podePedir`. Dentro do `fieldset` do painel, tudo o que grava é `<button>`/`<select>`/`<textarea>` de verdade.
//  · O MOTIVO do pedido é OBRIGATÓRIO (Task 16E): o botão "Pedir troca" só vale com algum texto (espaços não contam); o servidor confere de novo (`mural_troca_motivo_obrigatorio`).
//  · A Integração a tela não lê (D17): a recusa do servidor aparece no toast, em PT (`mensagemMural`).
import { useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { InfoHover } from "@/components/shared/InfoHover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { dataBrTexto, dataHoraBrLocal } from "@/lib/mural/formatar";
import type { MuralCard } from "@/lib/mural/tipos";
import { AVISO_PEGA, lugarDoPedido, mesmoLugar, pegaDaPeca, resultadosDoUsuarioPrimeiro, type DestinoTroca, type PedidoTroca } from "@/lib/mural/troca";
import { cn } from "@/lib/utils";

export type MuralTrocaAreaProps = {
  card: MuralCard;
  /** O pedido de troca PENDENTE desta peça; `null` = nenhum. */
  pedido: PedidoTroca | null;
  /** Os resultados (aprovado ou recusado) das trocas desta peça que quem pediu ainda NÃO confirmou, do mais recente ao mais antigo; vazio/ausente = nenhum. Aparecem também com pedido pendente: o pedido novo de OUTRA pessoa não apaga o resultado de quem pediu antes. */
  resultados?: readonly PedidoTroca[];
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
  const motivoOk = motivo.trim() !== "";   // o motivo é obrigatório (Task 16E): só espaços não vale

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
    if (!destino || igual || pedindo || !motivoOk) return;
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
        <Label htmlFor="mural-troca-motivo">Motivo (obrigatório)</Label>
        <Textarea id="mural-troca-motivo" rows={2} maxLength={MAX_MOTIVO} value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={pedindo} required aria-required="true" placeholder="Por que trocar de lançamento?" />
      </div>
      <Button type="button" onClick={() => void pedir()} disabled={!destino || igual || pedindo || !motivoOk} aria-busy={pedindo}>Pedir troca</Button>
    </div>
  );
}

export type MuralResultadoTrocaProps = {
  /** O pedido já decidido (aprovado ou recusado) e ainda não confirmado. */
  resultado: PedidoTroca;
  lancamentos?: readonly LancamentoOpcao[];
  /** Mostra o botão "Confirmar" (quem pediu ou o admin). O leitor e os outros veem o bloco sem ele. */
  podeConfirmar: boolean;
};

function ResultadoDaTroca({ resultado, lancamentos = [], podeConfirmar }: MuralResultadoTrocaProps) {
  const { confirmarResultado } = useMuralAcoes();
  // Depois do sucesso o botão NÃO volta a valer até o quadro reler (a releitura não é esperada): o 2º clique nem sairia (o servidor aceitaria, sem efeito), mas o aviso se repetiria. Se o servidor
  // recusar, a trava solta. O bloco é montado com `key` = o pedido (`MuralResultadoTroca`): outro resultado da mesma peça nasce com o botão vivo.
  const [confirmado, setConfirmado] = useState(false);
  /** Segura o clique duplo no mesmo instante: `isPending` só aparece no render seguinte, e o 2º clique chegaria antes. */
  const emVoo = useRef(false);
  const aprovado = resultado.status === "aprovado";
  const Icone = aprovado ? CheckCircle2 : XCircle;

  async function confirmar() {
    if (confirmarResultado.isPending || emVoo.current || confirmado) return;
    emVoo.current = true;
    try {
      await confirmarResultado.mutateAsync({ pedidoId: resultado.id });
      setConfirmado(true);
      toast.success("Resultado confirmado.");
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível confirmar o resultado."));
    } finally {
      emVoo.current = false;
    }
  }

  return (
    <div data-mural-troca-resultado={resultado.status} data-mural-resultado-id={resultado.id} className={cn("flex flex-col gap-1 rounded-md border-2 p-3 text-sm", aprovado ? "border-success" : "border-destructive")}>
      <p className="flex items-center gap-1.5 font-semibold">
        <Icone aria-hidden className={cn("h-4 w-4 shrink-0", aprovado ? "text-success" : "text-destructive")} />
        {aprovado ? "Troca aprovada" : "Troca recusada"}
      </p>
      <p><span className="text-muted-foreground">De: </span>{lugarDoPedido(resultado.de, lancamentos)}</p>
      <p><span className="text-muted-foreground">Para: </span>{lugarDoPedido(resultado.para, lancamentos)}</p>
      <p className="text-xs text-muted-foreground">{`Pedido por ${resultado.pedidoPorNome ?? "alguém"}`}</p>
      <p className="text-xs text-muted-foreground">{`Por ${resultado.decididoPorNome ?? "alguém"} em ${dataHoraBrLocal(resultado.decididoEm) ?? "—"}`}</p>
      {!aprovado && <p>{`Motivo da recusa: ${resultado.motivoDecisao ?? "sem motivo"}`}</p>}
      {podeConfirmar ? (
        <Button type="button" size="sm" className="mt-1 self-start" onClick={() => void confirmar()} disabled={confirmarResultado.isPending || confirmado}>Confirmar</Button>
      ) : (
        <p className="text-xs text-muted-foreground">{`Aguardando ${resultado.pedidoPorNome ?? "quem pediu"} confirmar o resultado.`}</p>
      )}
    </div>
  );
}

/** O bloco do resultado da troca. `key` = o pedido: outro resultado da mesma peça recomeça o botão. Com a opção Mover ele vive dentro da área (o "Confirmar" é só de quem fez AQUELE pedido ou de quem administra a loja); sem a opção (o leitor, ou quem só tem Aprovar) ele aparece sozinho dentro de `MuralTrocaLeitura`, sem botão. */
export function MuralResultadoTroca(props: MuralResultadoTrocaProps) {
  return <ResultadoDaTroca key={props.resultado.id} {...props} />;
}

/** O pedido de troca ESPERANDO (de → para, quem pediu e quando, o motivo). `children` é o que só quem pode age (o "Cancelar pedido"); o leitor monta o bloco sem filhos. */
export function PedidoPendenteTroca({ pedido, lancamentos = [], children }: { pedido: PedidoTroca; lancamentos?: readonly LancamentoOpcao[]; children?: ReactNode }) {
  return (
    <div data-mural-troca-pedido className="flex flex-col gap-1 text-sm">
      <p><span className="text-muted-foreground">De: </span>{lugarDoPedido(pedido.de, lancamentos)}</p>
      <p><span className="text-muted-foreground">Para: </span>{lugarDoPedido(pedido.para, lancamentos)}</p>
      <p className="text-xs text-muted-foreground">{`Pedido por ${pedido.pedidoPorNome ?? "alguém"} em ${dataHoraBrLocal(pedido.pedidoEm) ?? "—"}`}</p>
      {pedido.motivo && <p>{`Motivo: ${pedido.motivo}`}</p>}
      {children}
    </div>
  );
}

/**
 * O que vê no painel da peça quem NÃO tem a opção Mover (quem só lê, ou só aprova): os blocos de resultado ainda não confirmados (os de quem está logado primeiro) e, se houver, o do pedido esperando, para o amarelo da
 * peça ter explicação. Só leitura: nenhum botão, nenhum campo, nem o título "Mover para outro lançamento" (esta NÃO é a área `[data-mural-troca]`). O `MuralPage` só o monta com pedido esperando ou resultado a mostrar.
 */
export function MuralTrocaLeitura({ pedido, resultados, lancamentos = [] }: { pedido: PedidoTroca | null; resultados: readonly PedidoTroca[]; lancamentos?: readonly LancamentoOpcao[] }) {
  const { user } = useAuth();
  return (
    <section data-mural-troca-leitura className="flex flex-col gap-3">
      {resultadosDoUsuarioPrimeiro(resultados, user?.id).map((r) => <MuralResultadoTroca key={r.id} resultado={r} lancamentos={lancamentos} podeConfirmar={false} />)}
      {pedido && <PedidoPendenteTroca pedido={pedido} lancamentos={lancamentos} />}
    </section>
  );
}

function AreaDaPeca({ card, pedido, resultados = [], destinos, lancamentos = [] }: MuralTrocaAreaProps) {
  const { user, isTenantAdmin, isSuperAdmin } = useAuth();
  const { cancelarTroca } = useMuralAcoes();
  const pega = pegaDaPeca(card, pedido !== null);
  // só quem pediu ou o admin da loja cancela (o servidor confere de novo: `mural_sem_permissao_autor`)
  const podeCancelar = pedido !== null && (isTenantAdmin || isSuperAdmin || (!!user?.id && pedido.pedidoPor === user.id));
  // idem o botão Confirmar de cada resultado: só quem pediu AQUELE pedido ou o admin (o servidor confere de novo: `mural_sem_permissao_autor`)
  const ehAdmin = isTenantAdmin || isSuperAdmin;
  const podeConfirmar = (r: PedidoTroca): boolean => ehAdmin || (!!user?.id && r.pedidoPor === user.id);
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
      {resultadosDoUsuarioPrimeiro(resultados, user?.id).map((r) => <MuralResultadoTroca key={r.id} resultado={r} lancamentos={lancamentos} podeConfirmar={podeConfirmar(r)} />)}
      {pega !== "livre" && <p role="status" className="rounded-md border border-border bg-muted p-2 text-sm">{AVISO_PEGA[pega]}</p>}
      {pedido && (
        <PedidoPendenteTroca pedido={pedido} lancamentos={lancamentos}>
          {podeCancelar && (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => void cancelar()} disabled={cancelarTroca.isPending || jaCancelado}>Cancelar pedido</Button>
          )}
        </PedidoPendenteTroca>
      )}
      {pega === "livre" && <FormularioTroca card={card} destinos={destinos} />}
    </section>
  );
}

/** `key` = a peça: abrir outra peça com o painel aberto recomeça o formulário (nada da peça anterior vaza). */
export function MuralTrocaArea(props: MuralTrocaAreaProps) {
  return <AreaDaPeca key={props.card.id} {...props} />;
}
