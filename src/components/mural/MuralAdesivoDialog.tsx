// Mural — o diálogo do ADESIVO (Task 12; desenho § 5.6): "Novo adesivo" (a ferramenta "Adesivo" clicou no quadro) e "Editar adesivo" (a nota foi aberta por quem pode mexer nela). Texto de 1 a 500 caracteres e uma das 5 cores;
// ao editar também "Excluir adesivo" (com a pergunta "Tem certeza?"). Fica FORA da janela com zoom (`MuralAdesivosHost`): um diálogo dentro dela herdaria o `transform`.
//  · Colar/Salvar → `mural_salvar_adesivo` (`useMuralAcoes().salvarAdesivo`). Sucesso: toast e fecha (o adesivo novo aparece pela releitura do quadro; o editado já entra no cache). Erro: toast com o texto em PT (`mensagemErro`) e o
//    diálogo CONTINUA aberto — menos no conflito de versão (P0409): outra pessoa salvou este adesivo no meio, o quadro já está relendo o adesivo e o diálogo FECHA para mostrar a versão nova (o aviso diz para conferir e refazer).
//  · `revBase` é a versão que a pessoa VIU ao abrir: se outra pessoa salvar com o diálogo aberto, o salvar dá P0409 (nunca sobrescreve calado).
//  · Montagem condicional (o `Host` só monta enquanto há pedido): cada abertura nasce com o formulário do adesivo de agora. Clique duplo salva UMA vez só (`emVoo`). Enquanto vai, Esc e clique fora não fecham.
//  · Regra do projeto (`docs/regras/ui-edicao.md`; Task 12R, M8): o rodapé é Voltar (esquerda) · Excluir adesivo · Salvar (direita) e há guarda de "alterações não salvas" (`useUnsavedGuard` + `UnsavedChangesGuard`): Voltar, o ×, o Esc e o clique fora
//    com o texto ou a cor mudados perguntam "Descartar alterações?" antes de largar o que foi escrito. O "Novo adesivo" segue Dialog e segue a mesma regra (Voltar · Colar adesivo). Gravar com sucesso e o conflito de versão fecham sem perguntar.
//  · SÓ LEITURA (revisão da Task 12R, I2): quem não pode mexer no adesivo (quem não tem a opção Adesivos, ou o editor que não é o autor nem administrador) também abre a nota, e vê esta MESMA janela sem nada editável (`tipo: "ler"`, `MuralAdesivoLeitura`): o nome
//    de quem criou no título, o texto INTEIRO (rolável, sem corte) no papel da cor do adesivo e o nome da cor; o rodapé é só "Voltar". Não há alteração a perder, então Voltar, ×, Esc e clique fora fecham sem perguntar. O adesivo é sempre o da leitura de agora
//    (quem o editou por fora aparece; se for excluído, a janela fecha). A janela só LÊ e não herda a trava de "somente leitura" da página (`ReadOnlyScope value={false}`): o `DialogContent` põe os botões sob um `fieldset disabled` e o Voltar morreria.
//    Quem seria dono da nota (o autor, ou o administrador) mas tem a opção SEM a BASE (editar o Planejamento ou o Desenvolvimento) lê a nota com o aviso do que falta no alto (`aviso`, `data-mural-adesivo-aviso`); a nota de outra pessoa não leva aviso.
import { useRef, useState, type ClipboardEvent } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { toast } from "sonner";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { useDirtySnapshot } from "@/hooks/useDirtySnapshot";
import { MURAL_ADESIVO_COR, MURAL_ADESIVO_TEXTO } from "@/lib/chart-colors";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { LugarDoAdesivo } from "@/lib/mural/ancora";
import { CORES_ADESIVO, MAX_TEXTO_ADESIVO, type CorAdesivo, type MuralAdesivo } from "@/lib/mural/tipos";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { cn } from "@/lib/utils";

/** O pedido do diálogo: um adesivo NOVO neste lugar (o lugar livre mais perto do clique, já conferido com o tamanho padrão da nota: Task 12R3), a edição de um que já existe (a foto de quando abriu: o resto vem sempre da leitura de agora) ou a LEITURA de um adesivo que a pessoa não pode mexer (o adesivo de agora). */
export type PedidoAdesivo = { tipo: "novo"; lugar: LugarDoAdesivo } | { tipo: "editar"; adesivo: MuralAdesivo } | { tipo: "ler"; adesivo: MuralAdesivo };

const NOME_SEM_AUTOR = "Sem nome";

const COR_PADRAO: CorAdesivo = "amarelo";
/** O adesivo mudou ou sumiu por fora (P0409 = outra pessoa salvou no meio; P0002 = outra pessoa o excluiu): o que a pessoa está editando já não vale. */
const ehConflito = (e: unknown): boolean => ["P0409", "P0002"].includes((e as { code?: string } | null)?.code ?? "");

type DialogProps = { pedido: PedidoAdesivo; onFechar: () => void; onExcluir: (adesivo: MuralAdesivo) => void };

/** `aviso` (só na leitura): o que falta à pessoa que seria dona desta nota (é o autor ou administra a loja) e não pode editar por falta da BASE (`AVISO_FALTA_BASE`); `null` = nada a dizer. */
export function MuralAdesivoDialog({ pedido, onFechar, onExcluir, aviso = null }: DialogProps & { aviso?: string | null }) {
  // dois componentes, cada um com os seus hooks: o formulário (novo/editar) e a leitura (sem estado, sem gravação, sem guarda). O `Host` troca a `key` quando o tipo muda, então nunca um vira o outro com estado.
  if (pedido.tipo === "ler") return <MuralAdesivoLeitura adesivo={pedido.adesivo} aviso={aviso} onFechar={onFechar} />;
  return <MuralAdesivoFormulario pedido={pedido} onFechar={onFechar} onExcluir={onExcluir} />;
}

/** A janela SÓ PARA LER do adesivo de outra pessoa (ou de quem só lê o Planejamento): título = o nome de quem criou, o texto inteiro no papel da cor, e só "Voltar". */
function MuralAdesivoLeitura({ adesivo, aviso, onFechar }: { adesivo: MuralAdesivo; aviso: string | null; onFechar: () => void }) {
  const autor = adesivo.autorNome?.trim() || NOME_SEM_AUTOR;
  const cor = MURAL_ADESIVO_COR[adesivo.cor];
  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      {/* só lê: não herda a trava de "somente leitura" da página (senão o Voltar ficaria sob o `fieldset disabled` do DialogContent) */}
      <ReadOnlyScope value={false}>
        <DialogContent data-mural-adesivo-dialog data-mural-adesivo-leitura>
          <DialogHeader>
            <DialogTitle>{autor}</DialogTitle>
            <DialogDescription>Anotação do quadro, só para ler. Só quem colou (com a opção “Adesivos”) ou quem administra a loja edita e exclui.</DialogDescription>
          </DialogHeader>
          {aviso && <p role="note" data-mural-adesivo-aviso className="text-sm text-muted-foreground">{aviso}</p>}
          {/* o texto INTEIRO: a janela tem altura limitada e o papel rola (focável, para rolar também pelo teclado) */}
          <div
            data-mural-adesivo-papel
            data-cor={adesivo.cor}
            role="region"
            aria-label={`Texto da nota de ${autor}`}
            tabIndex={0}
            style={{ backgroundColor: cor.fundo, color: MURAL_ADESIVO_TEXTO }}
            className="max-h-[50dvh] overflow-y-auto whitespace-pre-wrap break-words rounded-sm p-3 text-sm leading-snug shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {adesivo.texto}
          </div>
          <p className="text-xs text-muted-foreground">{`Cor: ${cor.nome}`}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onFechar}><ArrowLeft className="mr-1 h-4 w-4" />Voltar</Button>
          </DialogFooter>
        </DialogContent>
      </ReadOnlyScope>
    </Dialog>
  );
}

function MuralAdesivoFormulario({ pedido, onFechar, onExcluir }: DialogProps & { pedido: Exclude<PedidoAdesivo, { tipo: "ler" }> }) {
  const { salvarAdesivo } = useMuralAcoes();
  // A FOTO de quando abriu: o `Host` passa o adesivo de AGORA (a nota já mostra a releitura), mas o que se grava parte do que a pessoa VIU. Se outra pessoa salvar com o diálogo aberto, a `rev` daqui continua a velha e o servidor
  // responde P0409; com a `rev` nova e o texto velho ele aceitaria e apagaria a edição dela em silêncio.
  const aoAbrir = useRef(pedido.tipo === "editar" ? pedido.adesivo : null);
  const editando = aoAbrir.current;
  const [texto, setTexto] = useState(editando?.texto ?? "");
  const [cor, setCor] = useState<CorAdesivo>(editando?.cor ?? COR_PADRAO);
  const salvando = salvarAdesivo.isPending;
  const emVoo = useRef(false);
  // "alterações não salvas": o texto ou a cor diferentes de quando abriu (voltar ao que estava limpa o aviso). Modal: o guarda age no fechar (sem `blockNav`)
  const { dirty } = useDirtySnapshot({ texto, cor });
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose: onFechar });
  const aparado = texto.trim();
  const valido = aparado !== "" && aparado.length <= MAX_TEXTO_ADESIVO;
  // o campo PARA em 500 (`maxLength`) e nada é cortado calado: o contador mostra o quanto falta, e no limite (ou quando o que foi COLADO passava dele e o navegador cortou) um aviso diz isso
  const noLimite = texto.length >= MAX_TEXTO_ADESIVO;
  const [colouDemais, setColouDemais] = useState(false);
  function aoColar(e: ClipboardEvent<HTMLTextAreaElement>) {
    const campo = e.currentTarget;
    const colado = e.clipboardData?.getData("text") ?? "";
    const substituido = Math.abs(campo.selectionEnd - campo.selectionStart);
    if (texto.length - substituido + colado.length > MAX_TEXTO_ADESIVO) setColouDemais(true);
  }

  async function salvar() {
    if (salvando || emVoo.current || !valido) return;
    emVoo.current = true;
    try {
      if (editando) {
        await salvarAdesivo.mutateAsync({
          id: editando.id, colecaoId: editando.colecaoId, subcolecaoId: editando.subcolecaoId, x: editando.x, y: editando.y, texto: aparado, cor, revBase: editando.rev,
        });
        toast.success("Adesivo salvo.");
      } else if (pedido.tipo === "novo") {
        // os adesivos não se sobrepõem (Task 12R3): o lugar já foi conferido ao clicar, com o tamanho padrão da nota (o texto não muda o retângulo, rola dentro dela): grava-se esse lugar
        const l = pedido.lugar;
        await salvarAdesivo.mutateAsync({ id: null, colecaoId: l.colecaoId, subcolecaoId: l.subcolecaoId, x: l.x, y: l.y, texto: aparado, cor, revBase: null });
        toast.success("Adesivo colado.");
      }
      onFechar();
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível salvar o adesivo."), { id: "mural-adesivo-erro" });
      if (ehConflito(e)) onFechar(); // o quadro relê o adesivo (onSettled): o diálogo sai para a pessoa ver a versão nova
    } finally {
      emVoo.current = false;
    }
  }

  return (
    // enquanto o adesivo vai, Esc e clique fora não fecham (o pedido já está a caminho)
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !salvando) requestClose(); }}>
      <DialogContent data-mural-adesivo-dialog>
        <DialogHeader>
          <DialogTitle>{editando ? "Editar adesivo" : "Novo adesivo"}</DialogTitle>
          <DialogDescription>
            {editando
              ? `Anotação de ${editando.autorNome?.trim() || NOME_SEM_AUTOR}. Toda a equipe vê; só quem colou (ou quem administra a loja) edita e exclui.`
              : "Uma anotação no quadro. Toda a equipe vê; só quem colou (ou quem administra a loja) edita e exclui."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mural-adesivo-texto">Texto</Label>
          <Textarea
            id="mural-adesivo-texto"
            value={texto}
            maxLength={MAX_TEXTO_ADESIVO}
            rows={4}
            autoFocus
            disabled={salvando}
            onChange={(e) => { setTexto(e.target.value); if (e.target.value.length < MAX_TEXTO_ADESIVO) setColouDemais(false); }}
            onPaste={aoColar}
            placeholder="Escreva a anotação"
          />
          <div className="flex items-start justify-between gap-2">
            <p role="status" className="text-[11px] text-destructive">
              {colouDemais ? `O texto colado passava de ${MAX_TEXTO_ADESIVO} letras e foi cortado no limite.` : noLimite ? `Chegou ao limite de ${MAX_TEXTO_ADESIVO} letras.` : ""}
            </p>
            <p className={cn("ml-auto text-[11px] tabular-nums", noLimite ? "text-destructive" : "text-muted-foreground")} aria-live="off">{`${texto.length}/${MAX_TEXTO_ADESIVO}`}</p>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span id="mural-adesivo-cor-rotulo" className="text-sm font-medium">Cor</span>
          <div role="radiogroup" aria-labelledby="mural-adesivo-cor-rotulo" className="flex flex-wrap gap-2">
            {CORES_ADESIVO.map((c) => {
              const marcada = c === cor;
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={marcada}
                  disabled={salvando}
                  onClick={() => setCor(c)}
                  className={cn(
                    "flex h-11 min-w-20 items-center justify-center gap-1 rounded-md border px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    marcada ? "border-2 border-primary" : "border-border",
                  )}
                  style={{ backgroundColor: MURAL_ADESIVO_COR[c].fundo, color: MURAL_ADESIVO_TEXTO }}
                >
                  {marcada && <Check className="h-4 w-4" aria-hidden />}
                  {MURAL_ADESIVO_COR[c].nome}
                </button>
              );
            })}
          </div>
        </div>
        <UnsavedChangesGuard confirm={confirm} message="O texto ou a cor deste adesivo foram mudados e não foram salvos." />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={requestClose} disabled={salvando}><ArrowLeft className="mr-1 h-4 w-4" />Voltar</Button>
          {editando && (
            <Button type="button" variant="destructive" onClick={() => onExcluir(editando)} disabled={salvando}>Excluir adesivo</Button>
          )}
          <Button type="button" className="ml-auto" onClick={() => void salvar()} disabled={salvando || !valido} aria-busy={salvando}>
            {editando ? "Salvar" : "Colar adesivo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
