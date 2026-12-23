// Mural — a JANELA das fotos de referência de UM painel (Task 12B; desenho § 5.4; D23–D26). Abre ao clicar na área das fotos do painel (`MuralReferencias`) e fica FORA da janela com zoom do quadro (`MuralQuadro` a monta): um diálogo dentro dela
// herdaria o `transform`. Título "Fotos de referência — <painel>" + o selo "alterações não salvas"; o corpo é a grade das fotos VISÍVEIS (em pé, 3:4), cada uma dizendo de onde veio ("do card REF X" / "subida por <nome>" / "nova") e com UM botão:
// foto de CARD = "Esconder do Mural" (o card continua com ela no Planejamento), foto SUBIDA = "Excluir foto", foto NOVA = "Tirar". Abaixo, "Escondidas (n)" (cada uma com "Mostrar de novo") e "A excluir ao salvar (n)" (cada uma com "Desfazer"),
// só quando n > 0, e a área de adicionar (botão + soltar arquivos; só imagens, sem PDF: D26).
//  · NADA GRAVA ANTES DO SALVAR (D23): arrastar (o mouse na foto; o dedo pela alça de toque do canto, para a janela rolar; o teclado na foto), esconder, mostrar, marcar a exclusão e escolher arquivos só mexem no RASCUNHO (`@/lib/mural/referencias`). "Salvar" = `salvarReferencias` (sobe as novas, UMA RPC com
//    tudo, apaga do bucket o que saiu); sucesso fecha. Voltar, o ×, o Esc e o clique fora com mudança perguntam "Descartar alterações?" (`useUnsavedGuard`); sem mudança fecham direto.
//  · VERSÃO: o Salvar manda o `rev` do arranjo de quando o RASCUNHO foi montado (na abertura ou ao refazer), nunca o "de agora": se outra pessoa arrumou o painel no meio, o servidor responde P0409 (nunca sobrescreve calado). P0409 (e P0002, a foto
//    marcada para excluir já foi excluída por outra pessoa): a janela fica aberta, avisa, REFAZ o rascunho do estado novo do servidor e MANTÉM as fotos novas ainda não gravadas (os `File` continuam na memória). O estado novo pode já ter chegado (o realtime
//    vem antes do erro) ou chegar depois da releitura: as duas ordens refazem (`aguardando`).
//  · Com a janela aberta e SEM mudança, dado novo do servidor (`rev` diferente, foto de card nova ou tirada) refaz o rascunho; COM mudança o rascunho fica, e o que mudou por fora aparece no Salvar (o P0409 acima).
//  · SOLTAR ARQUIVOS vale em QUALQUER ponto da janela (o tratamento fica no `DialogContent`; a caixa tracejada é só a dica visual e acende quando se arrasta arquivo por cima de qualquer ponto). Enquanto a janela está aberta, soltar arquivo
//    em qualquer ponto da tela (o fundo escuro inclusive) nunca faz o navegador abrir o arquivo e sair do app (`useSegurarSoltar`); bloqueada (salvando, ou 50 fotos novas já escolhidas) só ignora, com o aviso do limite.
//  · ESC no meio do arrasto por teclado só cancela o arrasto (`onEscapeKeyDown`); sem arrasto, fecha como sempre.
//  · QUEM EDITA (23/dez): só quem tem a opção Fotos de referência do Mural + a BASE (editar o Planejamento ou o Desenvolvimento; `useMuralPermissoes().referencias`); a janela que grava vai fora da trava de "somente leitura" da PÁGINA (`ReadOnlyScope value={false}`: o `Dialog` a herdaria e desligaria por cima da opção). Todos que veem o Mural abrem a janela e veem as fotos.
//  · SÓ PARA OLHAR (sem a opção, ou painel sem escopo: `editavel` falso): a mesma grade só com as visíveis, sem arrasto (a célula nem é `useSortable`), sem Esconder/Excluir/Adicionar, sem área de soltar, sem `input[type=file]`, sem as seções
//    Escondidas/A excluir e sem Salvar. O `fieldset disabled` do `DialogContent` mata `<button>` para o leitor: o Voltar é `BotaoLeitura` (o × fica fora dele). Editor em painel que não tem escopo vê "Cadastre a subcoleção na coleção…". Quem TEM a opção e NÃO a BASE vê a grade só para olhar com o aviso (`AVISO_FALTA_BASE`) no topo (`data-mural-referencias-aviso`); quem não tem a opção não vê aviso nenhum.
//  · O contexto do React atravessa o Portal: a grade vai dentro de `MuralRaizContext = undefined` e `MuralFotosLigadasContext = true` (abaixo de 35% de zoom as fotos do quadro não carregam; as da janela sim, e o observador usa a janela do navegador, não a caixa do quadro).
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, GripVertical, ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { MuralFoto, MuralFotosLigadasContext, MuralRaizContext } from "@/components/mural/MuralFoto";
import { seloDaFoto } from "@/components/mural/MuralReferencias";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { BotaoLeitura } from "@/components/shared/leitura-navegavel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { serializeSnapshot } from "@/hooks/useDirtySnapshot";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { useMuralPermissoes } from "@/hooks/useMuralPermissoes";
import { ehImagemComprimivel } from "@/lib/comprimir-imagem";
import { mensagemErro, textoFotosRecusadas } from "@/lib/erro-mensagem";
import {
  MAX_FOTOS_NOVAS_POR_SALVAR, aplicarNoRascunho, ordenarReferencias, rascunhoInicial, rascunhoMudou, soAMouse,
  type FotoDoCard, type FotoReferencia, type RascunhoReferencias,
} from "@/lib/mural/referencias";
import { INSTRUCOES_DAS_FOTOS, anunciosDasFotos } from "@/lib/mural/referencias-acessibilidade";
import type { MuralArranjoReferencias, MuralReferencia } from "@/lib/mural/tipos";
import { cn } from "@/lib/utils";

export type MuralReferenciasDialogProps = {
  /** O título da janela inteiro ("Fotos de referência — <painel>"). */
  titulo: string;
  /** A coleção do painel; `null` = coleção só em texto (sem id: nada se grava). */
  colecaoId: string | null;
  /** A subcoleção do painel; `null` = o painel "Sem subcoleção". */
  subcolecaoId: string | null;
  /** O painel tem escopo para gravar (coleção cadastrada e subcoleção cadastrada ou "Sem subcoleção")? Falso = só para olhar, mesmo para quem edita. */
  editavel: boolean;
  /** As fotos dos cards do painel (`referenciasDoPainel`), sem repetido. */
  doCard: readonly FotoDoCard[];
  /** As fotos subidas no Mural neste painel. */
  doMural: readonly MuralReferencia[];
  /** O arranjo do painel (nulo = ninguém arrumou ainda). */
  arranjo: MuralArranjoReferencias | null;
  onFechar: () => void;
};

const FRASE_SEM_ESCOPO = "Cadastre a subcoleção na coleção para organizar as fotos deste painel.";
const SEM_FOTOS = "Este painel ainda não tem fotos de referência.";
const GRADE = "grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3";

/** O contexto das fotos DENTRO da janela (ver o topo do arquivo). */
function FotosDaJanela({ children }: { children: ReactNode }) {
  return (
    <MuralRaizContext.Provider value={undefined}>
      <MuralFotosLigadasContext.Provider value={true}>{children}</MuralFotosLigadasContext.Provider>
    </MuralRaizContext.Provider>
  );
}

/** Enquanto a janela está aberta, soltar arquivo em QUALQUER ponto da tela (o fundo escuro inclusive) NUNCA faz o navegador abrir o arquivo e sair do app: `dragover` e `drop` são cancelados na janela do navegador. Quem adiciona é o `DialogContent`. */
function useSegurarSoltar() {
  useEffect(() => {
    const segurar = (e: Event) => e.preventDefault();
    window.addEventListener("dragover", segurar);
    window.addEventListener("drop", segurar);
    return () => {
      window.removeEventListener("dragover", segurar);
      window.removeEventListener("drop", segurar);
    };
  }, []);
}

/** A imagem de uma foto (3:4, preenche o pai `relative`): as do servidor pela fila de fotos do quadro (`MuralFoto`); a NOVA pela prévia local (`URL.createObjectURL`). */
function ImagemDaFoto({ foto, previa }: { foto: FotoReferencia | null; previa?: string | null }) {
  if (!foto) {
    return previa
      ? <img src={previa} alt="Foto nova, ainda não gravada" draggable={false} className="h-full w-full object-cover" />
      : <span className="grid h-full w-full place-items-center p-1 text-center text-[11px] text-muted-foreground">Foto nova</span>;
  }
  return <MuralFoto fonte={foto.path} alt={`Foto de referência ${seloDaFoto(foto)}`} rotulo={foto.ref} />;
}

/** O que `useSortable` entrega à célula ordenável: a célula (ref e estilo), a FOTO (ref + `attributes` + `listeners` do mouse e do teclado), a ALÇA DE TOQUE (o `onPointerDown` do dedo) e se está sendo arrastada. */
type Ordenavel = {
  refCelula: (el: HTMLElement | null) => void; estilo: CSSProperties; arrastando: boolean; refAlca: (el: HTMLElement | null) => void;
  alca: HTMLAttributes<HTMLDivElement>; alcaToque: HTMLAttributes<HTMLSpanElement>;
};
type CelulaProps = { chave: string; selo: string; imagem: ReactNode; acao?: ReactNode; sortable?: Ordenavel };

/**
 * A célula de uma foto da grade: a foto (arrasta com o mouse e com o teclado; SEM `touch-none`, para o dedo rolar a janela por cima dela), a ALÇA DE TOQUE no canto (a única parte com `touch-none`: o dedo que começa nela arrasta),
 * de onde veio e o botão de ação (irmão da foto: clicar nele nunca começa um arrasto).
 */
function Celula({ chave, selo, imagem, acao, sortable }: CelulaProps) {
  return (
    <figure
      ref={sortable?.refCelula}
      data-mural-ref-celula={chave}
      style={sortable?.estilo}
      title={selo}
      className={cn("relative m-0 flex min-w-0 flex-col gap-1 rounded-md border bg-card p-1", sortable?.arrastando && "z-20 opacity-40")}
    >
      <div
        ref={sortable?.refAlca}
        {...sortable?.alca}
        className={cn("relative aspect-[3/4] w-full overflow-hidden rounded bg-muted", sortable && "cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
      >
        {imagem}
        {sortable && (
          <span
            data-mural-ref-toque
            aria-hidden="true"
            {...sortable.alcaToque}
            className="absolute bottom-1 right-1 grid h-10 w-10 cursor-grab touch-none place-items-center rounded-md bg-background/85 text-muted-foreground shadow-sm ring-1 ring-border active:cursor-grabbing"
          >
            <GripVertical className="h-5 w-5" />
          </span>
        )}
      </div>
      <figcaption className="truncate text-xs text-muted-foreground">{selo}</figcaption>
      {acao}
    </figure>
  );
}

function CelulaOrdenavel({ chave, selo, imagem, acao, desabilitada }: Omit<CelulaProps, "sortable"> & { desabilitada: boolean }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: chave, disabled: desabilitada });
  const ativadores = (desabilitada ? {} : listeners ?? {}) as { onPointerDown?: (e: ReactPointerEvent<HTMLElement>) => void; onKeyDown?: HTMLAttributes<HTMLDivElement>["onKeyDown"] };
  // a foto: mouse e teclado. O dedo só arrasta pela alça do canto (`alcaToque`); o `onPointerDown` da foto o ignora (o da alça já ativou o arrasto, e o dnd-kit não ativa duas vezes o mesmo evento)
  const alca: HTMLAttributes<HTMLDivElement> = { ...(attributes as HTMLAttributes<HTMLDivElement>), ...ativadores, onPointerDown: soAMouse(ativadores.onPointerDown), "aria-label": `Mover a foto ${selo}` };
  const alcaToque: HTMLAttributes<HTMLSpanElement> = { onPointerDown: ativadores.onPointerDown };
  return (
    <Celula
      chave={chave}
      selo={selo}
      imagem={imagem}
      acao={acao}
      sortable={{ refCelula: setNodeRef, estilo: { transform: CSS.Transform.toString(transform), transition }, arrastando: isDragging, refAlca: setActivatorNodeRef, alca, alcaToque }}
    />
  );
}

// ───────────────────────────── só para olhar ─────────────────────────────

function JanelaLeitura({ titulo, doCard, doMural, arranjo, editavelPorEscopo, leitor, aviso, onFechar }: Pick<MuralReferenciasDialogProps, "titulo" | "doCard" | "doMural" | "arranjo" | "onFechar"> & { editavelPorEscopo: boolean; leitor: boolean; aviso: string | null }) {
  // as fotos são sempre as de agora (outra pessoa pode arrumar com a janela aberta): não há rascunho a proteger
  const { visiveis } = useMemo(() => ordenarReferencias(doCard, doMural, arranjo), [doCard, doMural, arranjo]);
  const frase = !leitor && !editavelPorEscopo ? FRASE_SEM_ESCOPO : null;
  useSegurarSoltar();
  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      <DialogContent fixedFooter mobileFull className="max-w-4xl" data-mural-referencias-dialog data-mural-referencias-leitura>
        <DialogHeader>
          <DialogTitle className="pr-8">{titulo}</DialogTitle>
          <DialogDescription>{frase ?? "As fotos de referência deste painel, só para olhar."}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {/* a pessoa tem a opção Fotos de referência e falta a BASE: o que falta, no topo (quem nem tem a opção não recebe aviso) */}
          {aviso && <p role="note" data-mural-referencias-aviso className="rounded-md border bg-muted px-3 py-2 text-sm text-muted-foreground">{aviso}</p>}
          {visiveis.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{SEM_FOTOS}</p>
          ) : (
            <FotosDaJanela>
              <div className={GRADE} aria-label="Fotos de referência">
                {visiveis.map((f) => (
                  <Celula key={f.path} chave={f.path} selo={seloDaFoto(f)} imagem={<ImagemDaFoto foto={f} />} />
                ))}
              </div>
            </FotosDaJanela>
          )}
        </DialogBody>
        <DialogFooter>
          {/* `BotaoLeitura` (role=button): um `<button>` morreria sob o `fieldset disabled` do `DialogContent` para quem só lê */}
          <BotaoLeitura variant="outline" onAtivar={onFechar}><ArrowLeft className="mr-1 h-4 w-4" />Voltar</BotaoLeitura>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────── editar ─────────────────────────────

/** O rascunho montado do estado do servidor: a base (nada mudou), o rascunho de agora, o `rev` que o servidor tinha e as fotos conhecidas por caminho. `chave` = o instantâneo do servidor de que veio. */
type Montagem = { chave: string; base: RascunhoReferencias; rascunho: RascunhoReferencias; rev: number; fotos: ReadonlyMap<string, FotoReferencia> };
type Nova = { chave: string; file: File; url: string | null };

type Servidor = { visiveis: FotoReferencia[]; escondidas: FotoReferencia[]; rev: number; chave: string };

function montarDoServidor(s: Servidor, novas: readonly Nova[]): Montagem {
  const base = rascunhoInicial(s.visiveis, s.escondidas);
  const rascunho = novas.length > 0 ? aplicarNoRascunho(base, { tipo: "adicionar", chaves: novas.map((n) => n.chave) }) : base;
  return { chave: s.chave, base, rascunho, rev: s.rev, fotos: new Map([...s.visiveis, ...s.escondidas].map((f) => [f.path, f])) };
}

const criarPrevia = (file: File): string | null => (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : null);
const soltarPrevia = (url: string | null) => { if (url && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url); };
const ehConflito = (e: unknown): boolean => ["P0409", "P0002"].includes((e as { code?: string } | null)?.code ?? "");

function JanelaEdicao({ titulo, colecaoId, subcolecaoId, doCard, doMural, arranjo, onFechar }: Pick<MuralReferenciasDialogProps, "titulo" | "subcolecaoId" | "doCard" | "doMural" | "arranjo" | "onFechar"> & { colecaoId: string }) {
  const { salvarReferencias } = useMuralAcoes();
  const salvando = salvarReferencias.isPending;
  const emVoo = useRef(false);
  const arrastando = useRef(false);
  // o caderno dos caminhos das fotos novas que JÁ subiram numa tentativa de Salvar sem resposta do banco (chave `nova:<n>` → caminho): o Salvar seguinte reenvia os MESMOS caminhos, nunca sobe de novo (ver `salvarReferencias`)
  const subidas = useRef(new Map<string, string>());
  useSegurarSoltar();

  // o estado do servidor de AGORA (as duas fontes juntas, o `rev` do arranjo) e uma chave estável dele: os arrays que o quadro passa podem ser novos a cada desenho sem que nada tenha mudado
  const ordenadas = useMemo(() => ordenarReferencias(doCard, doMural, arranjo), [doCard, doMural, arranjo]);
  const rev = arranjo?.rev ?? 0;
  const servidor = useMemo<Servidor>(() => ({
    ...ordenadas, rev,
    chave: serializeSnapshot({ rev, v: ordenadas.visiveis.map((f) => [f.path, f.id]), e: ordenadas.escondidas.map((f) => f.path) }),
  }), [ordenadas, rev]);

  const [novas, setNovas] = useState<Nova[]>([]);
  const sequencia = useRef(0);
  const [m, setM] = useState<Montagem>(() => montarDoServidor(servidor, []));
  const [aguardando, setAguardando] = useState(false);
  const dirty = rascunhoMudou(m.base, m.rascunho);

  // prévias locais: revogadas ao tirar a foto (abaixo), ao salvar/fechar e ao desmontar
  const novasRef = useRef(novas);
  novasRef.current = novas;
  useEffect(() => () => { for (const n of novasRef.current) soltarPrevia(n.url); }, []);

  // Dado novo do servidor com a janela aberta: SEM mudança no rascunho, ele é refeito; COM mudança fica (o servidor responde P0409 no Salvar); depois de um P0409/P0002 (`aguardando`), refaz mantendo as novas.
  // A leitura do `useEffect` é a do desenho em que a chave mudou (as dependências são só a chave e o `aguardando`).
  useEffect(() => {
    if (servidor.chave === m.chave) return;
    if (aguardando || !rascunhoMudou(m.base, m.rascunho)) {
      refazerDoServidor(servidor);
      setAguardando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servidor.chave, aguardando]);

  // O rascunho recomeça do estado do servidor e MANTÉM as fotos novas, EXCETO as que o servidor já tem: uma tentativa de Salvar sem resposta pode ter gravado (a resposta é que se perdeu); a foto que já está lá, pelo caminho que o caderno
  // guardou, não entra duas vezes. As prévias dessas saem da tela e o caderno as esquece.
  function refazerDoServidor(s: Servidor) {
    const gravadas = new Set([...s.visiveis, ...s.escondidas].map((f) => f.path));
    const restantes = novasRef.current.filter((n) => !gravadas.has(subidas.current.get(n.chave) ?? ""));
    const jaGravadas = novasRef.current.filter((n) => !restantes.includes(n));
    if (jaGravadas.length > 0) {
      for (const n of jaGravadas) { soltarPrevia(n.url); subidas.current.delete(n.chave); }
      novasRef.current = restantes;
      setNovas(restantes);
      toast.info("A tentativa anterior de salvar chegou a gravar estas fotos. Elas já estão na janela, sem repetir.", { id: "mural-referencias-ja-gravadas" });
    }
    setM(montarDoServidor(s, restantes));
  }

  // o estado de agora para quem roda DEPOIS de um `await` (o Salvar): o desenho em que ele começou já ficou para trás
  const servidorRef = useRef(servidor);
  servidorRef.current = servidor;
  const mRef = useRef(m);
  mRef.current = m;

  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose: onFechar });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const aoSoltar = useCallback((ev: DragEndEvent) => {
    arrastando.current = false;
    const de = String(ev.active.id), para = ev.over ? String(ev.over.id) : null;
    if (para === null || de === para) return;
    setM((atual) => ({ ...atual, rascunho: aplicarNoRascunho(atual.rascunho, { tipo: "mover", de, para }) }));
  }, []);

  const aplicar = useCallback((acao: Parameters<typeof aplicarNoRascunho>[1]) => setM((atual) => ({ ...atual, rascunho: aplicarNoRascunho(atual.rascunho, acao) })), []);

  function adicionar(arquivos: File[]) {
    if (arquivos.length === 0) return;
    const imagens = arquivos.filter(ehImagemComprimivel);
    // o aviso diz o NOME de cada arquivo recusado (não só "uma foto não serve"); o id fixo evita empilhar, e todos os nomes vão juntos num aviso só
    if (imagens.length < arquivos.length) toast.error(textoFotosRecusadas(arquivos.filter((f) => !ehImagemComprimivel(f)).map((f) => f.name)), { id: "mural-referencias-aviso-tipo" });
    const vaga = Math.max(0, MAX_FOTOS_NOVAS_POR_SALVAR - m.rascunho.novas.length);
    if (imagens.length > vaga) toast.warning(`No máximo ${MAX_FOTOS_NOVAS_POR_SALVAR} fotos novas por vez. Salve e adicione as outras depois.`, { id: "mural-referencias-aviso-limite" });
    const aceitas = imagens.slice(0, vaga).map<Nova>((file) => ({ chave: `nova:${++sequencia.current}`, file, url: criarPrevia(file) }));
    if (aceitas.length === 0) return;
    setNovas((antes) => [...antes, ...aceitas]);
    aplicar({ tipo: "adicionar", chaves: aceitas.map((n) => n.chave) });
  }
  function tirarNova(chave: string) {
    const nova = novas.find((n) => n.chave === chave);
    soltarPrevia(nova?.url ?? null);
    subidas.current.delete(chave);
    setNovas((antes) => antes.filter((n) => n.chave !== chave));
    aplicar({ tipo: "tirarNova", chave });
  }

  async function salvar() {
    if (salvando || emVoo.current || !dirty) return;
    emVoo.current = true;
    try {
      await salvarReferencias.mutateAsync({ colecaoId, subcolecaoId, revBase: m.rev, rascunho: m.rascunho, arquivos: new Map(novas.map((n) => [n.chave, n.file])), subidas: subidas.current });
      toast.success("Fotos de referência salvas.");
      onFechar();
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível salvar as fotos de referência."), { id: "mural-referencias-erro" });
      if (ehConflito(e)) {
        // outra pessoa arrumou (P0409) ou excluiu a foto que eu ia excluir (P0002): o rascunho recomeça do estado novo, com as fotos novas. Se esse estado já chegou, refaz já; senão, quando chegar (a releitura é da gravação).
        if (servidorRef.current.chave !== mRef.current.chave) refazerDoServidor(servidorRef.current);
        else setAguardando(true);
      }
    } finally {
      emVoo.current = false;
    }
  }

  const fotoDe = (chave: string): FotoReferencia | null => m.fotos.get(chave) ?? null;
  const novaDe = (chave: string) => novas.find((n) => n.chave === chave) ?? null;
  const fotosPorId = useMemo(() => new Map([...m.fotos.values()].filter((f) => f.id !== null).map((f) => [f.id as string, f])), [m.fotos]);
  const escondidas = m.rascunho.escondidas.map(fotoDe).filter((f): f is FotoReferencia => f !== null);
  const aExcluir = m.rascunho.remover.map((id) => fotosPorId.get(id)).filter((f): f is FotoReferencia => f !== undefined);
  const grade = m.rascunho.ordem;
  // o que o leitor de tela diz ao ordenar pelo teclado: em português e pela POSIÇÃO ("foto 2 de 7"), nunca pelo caminho do arquivo
  const anuncios = useMemo(() => anunciosDasFotos(grade), [grade]);
  // a grade some no meio de um arrasto (o servidor trouxe um painel sem fotos): o `DndContext` sai de cena sem avisar fim nem cancelamento; sem isto o Esc ficaria preso e nunca mais fecharia a janela
  useEffect(() => { if (grade.length === 0) arrastando.current = false; }, [grade.length]);

  // SOLTAR ARQUIVOS em QUALQUER ponto da janela. `dragover` e `drop` são sempre cancelados (sem isso o navegador abre o arquivo e a pessoa sai do app, inclusive quando a janela está bloqueada); bloqueada só ignora:
  // salvando = silêncio; limite de 50 fotos novas = `adicionar` mostra o aviso do limite e não põe nada. A caixa tracejada só acende (`sobre`).
  const cheia = m.rascunho.novas.length >= MAX_FOTOS_NOVAS_POR_SALVAR;
  const [sobre, setSobre] = useState(false);
  const aoArrastarArquivo = (e: ReactDragEvent<HTMLElement>) => { e.preventDefault(); if (!salvando && !cheia) setSobre(true); };
  const aoSairDoArrasto = (e: ReactDragEvent<HTMLElement>) => {
    const para = e.relatedTarget as Node | null | undefined;
    if (!para || !e.currentTarget.contains(para)) setSobre(false);
  };
  const aoSoltarArquivo = (e: ReactDragEvent<HTMLElement>) => {
    e.preventDefault();
    setSobre(false);
    if (!salvando) adicionar(Array.from(e.dataTransfer?.files ?? []));
  };

  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !salvando) requestClose(); }}>
      <DialogContent
        fixedFooter
        mobileFull
        className="max-w-4xl"
        data-mural-referencias-dialog
        onDragOver={aoArrastarArquivo}
        onDragLeave={aoSairDoArrasto}
        onDrop={aoSoltarArquivo}
        // o Esc que cancela o arrasto por teclado (o dnd-kit o escuta depois do Radix) não fecha a janela
        onEscapeKeyDown={(e) => { if (arrastando.current) e.preventDefault(); }}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-8">
            <DialogTitle>{titulo}</DialogTitle>
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </div>
          <DialogDescription>Arraste as fotos para ordenar (no toque, pela marca no canto da foto; no teclado, foque a foto, aperte Espaço e use as setas). Nada é gravado até você salvar.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          <FotosDaJanela>
            {grade.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{SEM_FOTOS}</p>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={{ announcements: anuncios, screenReaderInstructions: { draggable: INSTRUCOES_DAS_FOTOS } }} onDragStart={() => { arrastando.current = true; }} onDragEnd={aoSoltar} onDragCancel={() => { arrastando.current = false; }}>
                <SortableContext items={grade} strategy={rectSortingStrategy} disabled={salvando}>
                  <div className={GRADE} aria-label="Fotos de referência">
                    {grade.map((chave) => {
                      const nova = novaDe(chave);
                      const foto = nova ? null : fotoDe(chave);
                      if (!nova && !foto) return null;
                      const selo = nova ? "nova" : seloDaFoto(foto!);
                      const acao = nova
                        ? <Button type="button" size="sm" variant="outline" disabled={salvando} aria-label={`Tirar a foto nova ${nova.file.name}`} onClick={() => tirarNova(chave)}>Tirar</Button>
                        : foto!.origem === "card"
                          ? <Button type="button" size="sm" variant="outline" disabled={salvando} aria-label={`Esconder do Mural a foto ${selo}`} onClick={() => aplicar({ tipo: "esconder", path: foto!.path })}>Esconder do Mural</Button>
                          : <Button type="button" size="sm" variant="outline" disabled={salvando} aria-label={`Excluir a foto ${selo}`} onClick={() => aplicar({ tipo: "remover", foto: foto! })}>Excluir foto</Button>;
                      return <CelulaOrdenavel key={chave} chave={chave} selo={selo} imagem={<ImagemDaFoto foto={foto} previa={nova?.url} />} acao={acao} desabilitada={salvando} />;
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            )}

            <AreaDeAdicionar desabilitada={salvando} cheia={cheia} sobre={sobre && !salvando && !cheia} onArquivos={adicionar} />

            {escondidas.length > 0 && (
              <section aria-label="Fotos escondidas" className="space-y-2">
                <h3 className="text-sm font-semibold">{`Escondidas (${escondidas.length})`}</h3>
                <p className="text-xs text-muted-foreground">Não aparecem no Mural, mas continuam no card.</p>
                <div className={GRADE}>
                  {escondidas.map((f) => (
                    <Celula
                      key={f.path}
                      chave={`escondida:${f.path}`}
                      selo={seloDaFoto(f)}
                      imagem={<ImagemDaFoto foto={f} />}
                      acao={<Button type="button" size="sm" variant="outline" disabled={salvando} aria-label={`Mostrar de novo a foto ${seloDaFoto(f)}`} onClick={() => aplicar({ tipo: "mostrar", path: f.path })}>Mostrar de novo</Button>}
                    />
                  ))}
                </div>
              </section>
            )}

            {aExcluir.length > 0 && (
              <section aria-label="Fotos a excluir" className="space-y-2">
                <h3 className="text-sm font-semibold">{`A excluir ao salvar (${aExcluir.length})`}</h3>
                <p className="text-xs text-muted-foreground">Saem do Mural e do armazenamento só quando você salvar.</p>
                <div className={GRADE}>
                  {aExcluir.map((f) => (
                    <Celula
                      key={f.id ?? f.path}
                      chave={`excluir:${f.id}`}
                      selo={seloDaFoto(f)}
                      imagem={<ImagemDaFoto foto={f} />}
                      acao={<Button type="button" size="sm" variant="outline" disabled={salvando} aria-label={`Desfazer a exclusão da foto ${seloDaFoto(f)}`} onClick={() => aplicar({ tipo: "desfazerRemover", foto: f })}>Desfazer</Button>}
                    />
                  ))}
                </div>
              </section>
            )}
          </FotosDaJanela>
        </DialogBody>
        <UnsavedChangesGuard confirm={confirm} message="A ordem, as fotos escondidas, as excluídas ou as novas deste painel foram mudadas e não foram salvas." />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={requestClose} disabled={salvando}><ArrowLeft className="mr-1 h-4 w-4" />Voltar</Button>
          <Button type="button" className="ml-auto" onClick={() => void salvar()} disabled={salvando || !dirty} aria-busy={salvando}>{salvando ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** O botão "Adicionar fotos" e a caixa tracejada, que é só a DICA VISUAL de soltar arquivos (quem trata o soltar é a janela inteira, `JanelaEdicao`; só imagens, várias; sem PDF: D26). O `input` é o do botão e some para quem só olha (esta área nem existe lá). */
function AreaDeAdicionar({ desabilitada, cheia, sobre, onArquivos }: { desabilitada: boolean; cheia: boolean; sobre: boolean; onArquivos: (arquivos: File[]) => void }) {
  const entrada = useRef<HTMLInputElement>(null);
  const bloqueada = desabilitada || cheia;
  return (
    <div
      data-mural-referencias-soltar
      className={cn("flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-3 py-5 text-center text-sm text-muted-foreground transition-colors", sobre && "border-primary bg-primary/5")}
    >
      <p>{cheia ? `Limite de ${MAX_FOTOS_NOVAS_POR_SALVAR} fotos novas por vez: salve e adicione as outras depois.` : "Solte as fotos aqui, ou em qualquer ponto da janela (JPG, PNG ou WebP)"}</p>
      <Button type="button" variant="outline" size="sm" disabled={bloqueada} onClick={() => entrada.current?.click()}><ImagePlus className="mr-1 h-4 w-4" />Adicionar fotos</Button>
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-mural-referencias-arquivo
        onChange={(e) => { onArquivos(Array.from(e.target.files ?? [])); e.target.value = ""; }}
      />
    </div>
  );
}

// ───────────────────────────── a janela ─────────────────────────────

export function MuralReferenciasDialog(props: MuralReferenciasDialogProps) {
  const { referencias: podeEditar, aviso: { referencias: aviso } } = useMuralPermissoes();
  const leitor = !podeEditar;
  const { editavel, colecaoId, ...resto } = props;
  // dois componentes, cada um com os seus hooks: quem só olha (sem a opção, ou o painel sem escopo para gravar) não tem rascunho, nem arrasto, nem gravação
  if (leitor || !editavel || colecaoId === null) {
    return <JanelaLeitura titulo={resto.titulo} doCard={resto.doCard} doMural={resto.doMural} arranjo={resto.arranjo} onFechar={resto.onFechar} editavelPorEscopo={editavel && colecaoId !== null} leitor={leitor} aviso={aviso} />;
  }
  // quem grava já foi liberado pela opção + a BASE: a trava de "somente leitura" da página (que o `Dialog` herda) não pode desligar a janela por cima
  return <ReadOnlyScope value={false}><JanelaEdicao {...resto} colecaoId={colecaoId} /></ReadOnlyScope>;
}
