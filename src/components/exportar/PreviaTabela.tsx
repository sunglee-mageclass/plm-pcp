// Tabela da PRÉVIA do Exportar dados — reordenável (arrastar o cabeçalho), 1ª linha congelada, colunas congeláveis à escolha,
// linha separadora entre colunas e largura ajustável por coluna. Tudo salvo POR USUÁRIO (as prefs chegam do pai via `useUserPref`).
//
// - `ordem` é a MESMA pref que `ordenarColunas` usa (Task 4): reordenar aqui muda também a ordem do arquivo baixado.
// - `largura`: lista de "<chave>:<px>"; `congeladas`: lista de chaves (a ordem da pref não importa — o offset segue a ordem das colunas).
// - Sem @tanstack/react-table: sticky por CSS (padrão do `TabelaAnalise`), drag com dnd-kit (horizontal), resize por pointer manual.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GripVertical, Pin, PinOff } from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

export const LARGURA_PADRAO = 160;
export const LARGURA_MIN = 60;
export const LARGURA_MAX = 600;

const limitar = (n: number) => Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, Math.round(n)));

// ---------------------------------------------------------------------------------------------------------------------
// Funções PURAS (testadas em tests/unit/exportar-previa-tabela.test.tsx)
// ---------------------------------------------------------------------------------------------------------------------

/** Pref de largura ("<chave>:<px>") → mapa chave→px. Entrada inválida (sem ":", px não numérico) é ignorada; a última vence. */
export function larguraMap(pref: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const item of pref) {
    const i = item.lastIndexOf(":");
    if (i <= 0) continue;
    const px = Number(item.slice(i + 1));
    if (!Number.isFinite(px) || px <= 0) continue;
    m.set(item.slice(0, i), limitar(px));
  }
  return m;
}

/** Mapa chave→px → pref de largura ("<chave>:<px>"). */
export function larguraSerialize(map: Map<string, number>): string[] {
  return Array.from(map.entries()).map(([k, px]) => `${k}:${Math.round(px)}`);
}

/** Liga/desliga a chave em `congeladas` (não muta; ao ligar, vai para o fim). */
export function alternarCongelada(congeladas: string[], key: string): string[] {
  return congeladas.includes(key) ? congeladas.filter((k) => k !== key) : [...congeladas, key];
}

/**
 * `left` (px) de cada coluna congelada = soma das larguras das congeladas ANTERIORES (na ordem recebida).
 * Quem chama passa `congeladas` já na ordem das colunas da tabela.
 */
export function offsetsCongeladas(
  congeladas: string[],
  larguraByKey: Map<string, number>,
  defaultW: number,
): Map<string, number> {
  const out = new Map<string, number>();
  let acc = 0;
  for (const k of congeladas) {
    out.set(k, acc);
    acc += larguraByKey.get(k) ?? defaultW;
  }
  return out;
}

function texto(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

// ---------------------------------------------------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------------------------------------------------

interface Props {
  colunas: string[];
  linhas: Record<string, unknown>[];
  rotulos: Map<string, string>;
  setOrdem: (v: string[]) => void;
  largura: string[];
  setLargura: (v: string[]) => void;
  congeladas: string[];
  setCongeladas: (v: string[]) => void;
}

const SOMBRA_ULTIMA = "shadow-[6px_0_8px_-6px_color-mix(in_oklab,var(--foreground)_15%,transparent)]";

export function PreviaTabela({ colunas, linhas, rotulos, setOrdem, largura, setLargura, congeladas, setCongeladas }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const larguraSalva = useMemo(() => larguraMap(largura), [largura]);
  // Largura em arraste (só a coluna sendo redimensionada); no soltar vai para a pref.
  const [arraste, setArraste] = useState<{ key: string; px: number } | null>(null);
  const larguraDe = useCallback(
    (k: string) => (arraste?.key === k ? arraste.px : (larguraSalva.get(k) ?? LARGURA_PADRAO)),
    [arraste, larguraSalva],
  );
  const larguraByKey = useMemo(() => new Map(colunas.map((k) => [k, larguraDe(k)])), [colunas, larguraDe]);

  // Congeladas na ordem da tabela (e só as que estão visíveis).
  const congeladasOrdenadas = useMemo(() => colunas.filter((k) => congeladas.includes(k)), [colunas, congeladas]);
  const offsets = useMemo(() => offsetsCongeladas(congeladasOrdenadas, larguraByKey, LARGURA_PADRAO), [congeladasOrdenadas, larguraByKey]);
  const ultimaCongelada = congeladasOrdenadas[congeladasOrdenadas.length - 1];

  const larguraTotal = colunas.reduce((s, k) => s + larguraDe(k), 0);

  const aoSoltar = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const de = colunas.indexOf(String(active.id));
    const para = colunas.indexOf(String(over.id));
    if (de < 0 || para < 0) return;
    setOrdem(arrayMove(colunas, de, para));
  };

  const gravarLargura = (key: string, px: number) => {
    const m = new Map(larguraSalva);
    m.set(key, limitar(px));
    setLargura(larguraSerialize(m));
  };

  return (
    <div className="max-h-96 overflow-auto rounded-md border">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={aoSoltar}>
        <table
          className="border-separate border-spacing-0 text-sm"
          style={{ tableLayout: "fixed", width: larguraTotal }}
        >
          <thead>
            <tr>
              <SortableContext items={colunas} strategy={horizontalListSortingStrategy}>
                {colunas.map((k) => (
                  <CabecalhoColuna
                    key={k}
                    id={k}
                    rotulo={rotulos.get(k) ?? k}
                    largura={larguraDe(k)}
                    congelada={congeladasOrdenadas.includes(k)}
                    left={offsets.get(k)}
                    ultimaCongelada={k === ultimaCongelada}
                    onAlternar={() => setCongeladas(alternarCongelada(congeladas, k))}
                    onArrastarLargura={(px) => setArraste({ key: k, px })}
                    onSoltarLargura={(px) => {
                      setArraste(null);
                      gravarLargura(k, px);
                    }}
                  />
                ))}
              </SortableContext>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={i}>
                {colunas.map((k) => {
                  const congelada = offsets.has(k);
                  const w = larguraDe(k);
                  return (
                    <td
                      key={k}
                      title={texto(l[k])}
                      style={{ width: w, minWidth: w, maxWidth: w, ...(congelada ? { left: offsets.get(k) } : null) }}
                      className={cn(
                        "truncate whitespace-nowrap border-b border-r px-2.5 py-2",
                        congelada && "sticky z-[4] bg-card",
                        congelada && k === ultimaCongelada && SOMBRA_ULTIMA,
                      )}
                    >
                      {texto(l[k])}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </DndContext>
    </div>
  );
}

interface CabecalhoProps {
  id: string;
  rotulo: string;
  largura: number;
  congelada: boolean;
  left: number | undefined;
  ultimaCongelada: boolean;
  onAlternar: () => void;
  onArrastarLargura: (px: number) => void;
  onSoltarLargura: (px: number) => void;
}

function CabecalhoColuna({ id, rotulo, largura, congelada, left, ultimaCongelada, onAlternar, onArrastarLargura, onSoltarLargura }: CabecalhoProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });

  // Resize por pointer: a largura de partida vem do th (largura atual); durante o arraste só estado local; no soltar → pref.
  const limpar = useRef<(() => void) | null>(null);
  useEffect(() => () => limpar.current?.(), []);
  const iniciarResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = largura;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    const onMove = (ev: PointerEvent) => onArrastarLargura(limitar(w0 + ev.clientX - x0));
    const parar = () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      limpar.current = null;
    };
    const onUp = (ev: PointerEvent) => {
      parar();
      onSoltarLargura(limitar(w0 + ev.clientX - x0));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    limpar.current = parar;
  };

  return (
    <th
      ref={setNodeRef}
      scope="col"
      data-congelada={congelada ? "true" : undefined}
      style={{
        width: largura,
        minWidth: largura,
        maxWidth: largura,
        transform: CSS.Translate.toString(transform),
        transition,
        ...(congelada ? { left } : null),
      }}
      className={cn(
        "sticky top-0 border-b border-r bg-muted px-2 py-2 text-left font-medium",
        congelada ? "z-[5]" : "z-[3]",
        congelada && ultimaCongelada && SOMBRA_ULTIMA,
        isDragging && "z-[6] opacity-80",
      )}
    >
      <div className="flex items-center gap-1 pr-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Arrastar a coluna ${rotulo} para reordenar`}
          className="shrink-0 cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-0 flex-1 truncate whitespace-nowrap" title={rotulo}>{rotulo}</span>
        <button
          type="button"
          onClick={onAlternar}
          aria-pressed={congelada}
          aria-label={congelada ? `Descongelar a coluna ${rotulo}` : `Congelar a coluna ${rotulo}`}
          title={congelada ? "Descongelar coluna" : "Congelar coluna"}
          className={cn("shrink-0 hover:text-foreground", congelada ? "text-primary" : "text-muted-foreground")}
        >
          {congelada ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Ajustar a largura da coluna ${rotulo}`}
        onPointerDown={iniciarResize}
        className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary/40"
      />
    </th>
  );
}
