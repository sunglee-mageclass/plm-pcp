import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, GripVertical, Pencil, Trash2 } from "lucide-react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DIM_BY_KEY, MEDIDA_BY_KEY } from "@/lib/relatorio/catalogo";
import type { BlocoRelatorio, DocumentoRelatorio } from "@/lib/relatorio/documento";

type Props = {
  documento: DocumentoRelatorio;
  /** Resultados já carregados por id de bloco (a lista só usa a presença; o conteúdo é da prévia). */
  resultados: Map<string, unknown>;
  /** Ids de blocos cuja config mudou desde a última execução. */
  desatualizados: Set<string>;
  onReordenar: (blocos: BlocoRelatorio[]) => void;
  onEditar: (id: string) => void;
  onDuplicar: (id: string) => void;
  onRemover: (id: string) => void;
  onRenomear: (id: string, titulo: string) => void;
};

function resumoDoBloco(b: BlocoRelatorio): string {
  const eixos = b.config.eixos.map((e) => DIM_BY_KEY[e]?.rotulo ?? e).join(" › ");
  const medidas = b.config.medidas.map((m) => MEDIDA_BY_KEY[m]?.rotulo ?? m).join(", ");
  return `${eixos} × ${medidas}`;
}

/**
 * Lista REORDENÁVEL dos blocos do documento (arrastar + setas ↑↓ p/ teclado/mobile).
 * A ORDEM de `documento.blocos` manda em tudo (prévia, impressão, download).
 */
export function BlocosDoDocumento({
  documento,
  resultados,
  desatualizados,
  onReordenar,
  onEditar,
  onDuplicar,
  onRemover,
  onRenomear,
}: Props) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const blocos = documento.blocos;
  const ids = blocos.map((b) => b.id);

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onReordenar(arrayMove(blocos, oldIndex, newIndex));
  };

  const mover = (from: number, to: number) => {
    if (to < 0 || to >= blocos.length) return;
    onReordenar(arrayMove(blocos, from, to));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="space-y-2">
          {blocos.map((b, idx) => (
            <ItemBloco
              key={b.id}
              bloco={b}
              indice={idx}
              total={blocos.length}
              temResultado={resultados.has(b.id)}
              desatualizado={desatualizados.has(b.id)}
              onMover={(to) => mover(idx, to)}
              onEditar={() => onEditar(b.id)}
              onDuplicar={() => onDuplicar(b.id)}
              onRemover={() => onRemover(b.id)}
              onRenomear={(t) => onRenomear(b.id, t)}
            />
          ))}
          {blocos.length === 0 && (
            <li className="text-sm text-muted-foreground italic">Nenhum bloco ainda.</li>
          )}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function ItemBloco({
  bloco,
  indice,
  total,
  temResultado,
  desatualizado,
  onMover,
  onEditar,
  onDuplicar,
  onRemover,
  onRenomear,
}: {
  bloco: BlocoRelatorio;
  indice: number;
  total: number;
  temResultado: boolean;
  desatualizado: boolean;
  onMover: (to: number) => void;
  onEditar: () => void;
  onDuplicar: () => void;
  onRemover: () => void;
  onRenomear: (titulo: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: bloco.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  const titulo = bloco.titulo?.trim() || `Bloco ${indice + 1}`;

  return (
    <li
      ref={setNodeRef}
      style={style}
      className="rounded-md border bg-card p-2"
      data-com-resultado={temResultado ? "true" : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="flex shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground touch-none hover:text-foreground max-md:min-h-11 max-md:min-w-10"
          {...attributes}
          {...listeners}
          aria-label={`Arrastar ${titulo}`}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            size="iconSm"
            variant="ghost"
            disabled={indice === 0}
            onClick={() => onMover(indice - 1)}
            aria-label={`Mover para cima: ${titulo}`}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="iconSm"
            variant="ghost"
            disabled={indice === total - 1}
            onClick={() => onMover(indice + 1)}
            aria-label={`Mover para baixo: ${titulo}`}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-w-[9rem] flex-1">
          <TituloEditavel titulo={titulo} valorInicial={bloco.titulo ?? ""} onCommit={onRenomear} />
          <p className="truncate px-2 text-xs text-muted-foreground">{resumoDoBloco(bloco)}</p>
        </div>
        {desatualizado && (
          <Badge variant="outline" className="shrink-0 border-warning text-warning">
            desatualizado
          </Badge>
        )}
        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            size="iconSm"
            variant="ghost"
            onClick={onEditar}
            aria-label={`Editar ${titulo}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="iconSm"
            variant="ghost"
            onClick={onDuplicar}
            aria-label={`Duplicar ${titulo}`}
          >
            <Copy className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="iconSm"
            variant="ghost"
            onClick={onRemover}
            aria-label={`Remover ${titulo}`}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </div>
    </li>
  );
}

/** Título como texto; clicar abre o campo, e o blur (ou Enter) confirma via `onCommit`. */
function TituloEditavel({
  titulo,
  valorInicial,
  onCommit,
}: {
  titulo: string;
  valorInicial: string;
  onCommit: (titulo: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(valorInicial);

  if (!editando) {
    return (
      <button
        type="button"
        className="block w-full truncate rounded px-2 py-1 text-left text-sm font-medium hover:bg-muted"
        onClick={() => {
          setValor(valorInicial);
          setEditando(true);
        }}
        aria-label={`Renomear ${titulo}`}
      >
        {titulo}
      </button>
    );
  }
  return (
    <Input
      autoFocus
      value={valor}
      onChange={(e) => setValor(e.target.value)}
      onBlur={() => {
        setEditando(false);
        if (valor.trim() !== valorInicial.trim()) onCommit(valor);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setValor(valorInicial);
          setEditando(false);
        }
      }}
      maxLength={120}
      aria-label={`Título de ${titulo}`}
      className="h-8 max-md:h-11"
    />
  );
}
