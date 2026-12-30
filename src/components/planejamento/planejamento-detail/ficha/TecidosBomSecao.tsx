// F3.2 — CÓPIA de src/components/desenvolvimento/modelo-detail/ModeloTecidosSection.tsx (blob 13b85667,
// 23/set/2026) para o Sheet do Planejamento. Decisão F3 #10: o seletor do tecido mostra preço/m e
// estoque/disponível — o rótulo da opção é montado DENTRO do componente do Dev (:361) e mexer nele ou em
// `artigo-label.ts` alteraria o Dev e a OC Tecido (decisão travada 8). O original fica intocado; esta cópia
// vira a única na F5. Diferenças: (1) seletor principal com preço/estoque (`ArtigoComEstoqueSelect`);
// (2) queryKeys internas com prefixo "plan-" (queryKey única por tela); (3) imports absolutos.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/shared/NumberInput";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { semAcento } from "@/lib/busca";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { artigoLabel } from "@/lib/artigo-label";
import { cn } from "@/lib/utils";
import { CLASSE_PLACEHOLDER } from "@/lib/placeholder";
import { Plus, Trash2, AlertTriangle, Check, Link2, ChevronsUpDown } from "lucide-react";
import { Field } from "@/components/desenvolvimento/modelo-detail/shared";
import { useModoOcRolo } from "@/hooks/useModoOcRolo";
import { TIPOS, TIPO_LABEL, type TecidoBlock, type GradeRow, type OcAlloc } from "@/components/desenvolvimento/modelo-detail/types";
import type { EstoqueArtigo } from "@/components/planejamento/planejamento-detail/campos";
import { EtiquetaLavagemArtigoView } from "@/components/shared/EtiquetaLavagemArtigo";
import { InfoHover } from "@/components/shared/InfoHover";
import { ConsumoSugestao } from "@/components/shared/ConsumoSugestao";
import { sugestaoConsumo } from "@/lib/consumo-sugestao";
import { brl, fmtNum } from "@/lib/format";
import { labelVarianteRow } from "@/lib/variante";
import { classeCopiado } from "@/components/desenvolvimento/importar/highlight";
import { gradeEfetivaPar } from "@/lib/casar-variantes-grade";
import { textoMotivoCorLacrada, type MotivoCorLacrada } from "@/lib/lacrado";

type ArtigoOpt = {
  id: string;
  nome: string;
  unidade_medida?: string | null;
  preco_por_metro?: number | null;
  empresa?: { nome_fantasia: string | null; razao_social: string | null } | null;
};

/** Lacrado (Task 6): o que, no Tecido 1, a tela trava (ver `useFichaTecnica.travaTecido1`). */
export type TravaTecido1 = { artigo: boolean; variante: (vIdx: number) => MotivoCorLacrada | null; substituto: (artigoId: string) => boolean };

const SEM_ESTOQUE: Record<string, EstoqueArtigo> = {};

const fmtM = (n: number) => fmtNum(n);

export function TecidosBomSecao({
  modeloId,
  blocks,
  artigos,
  artigosForro,
  artigosEntretela,
  grades,
  onChangeBlock,
  onChangeVariante,
  onChangeOcLinks,
  camposCopiados = new Set(),
  onCampoEditado,
  estoque = SEM_ESTOQUE,
  categoriasPorArtigo,
  disabled = false,
  travaTecido1,
  planTecidoConsumo,
  cadPreenchidoPorLinha,
}: {
  modeloId: string;
  blocks: TecidoBlock[];
  artigos: ArtigoOpt[];
  artigosForro: ArtigoOpt[];
  artigosEntretela: ArtigoOpt[];
  grades: GradeRow[];
  onChangeBlock: (idx: number, patch: Partial<TecidoBlock>) => void;
  onChangeVariante: (idx: number, vIdx: number, value: string | null) => void;
  onChangeOcLinks: (idx: number, vIdx: number, allocs: OcAlloc[]) => void;
  camposCopiados?: Set<string>;
  onCampoEditado?: (k: string) => void;
  /** F3.2 — estoque por artigo (`estoque_tecido_por_artigo`) p/ o seletor (decisão F3 #10). */
  estoque?: Record<string, EstoqueArtigo>;
  /** artigo_id → "Categoria › Subcategoria, …" (SÓ leitura; vem de `useFichaDados`, helper `tecido-categoria-label`). */
  categoriasPorArtigo?: Map<string, string>;
  /**
   * T9 I1(b) — o Radix Select ignora `<fieldset disabled>` (F3.1, `DevEquipeSection.tsx:15-20`): o
   * `<fieldset>` do `BomSecoes` trava inputs nativos, mas não os Selects/botão desta cópia. Camada (b):
   * `disabled` explícito nos Selects de tecido/variante e no botão "+ adicionar tecido" (substituto).
   */
  disabled?: boolean;
  /** Lacrado (Task 6): só o bloco do Tecido 1 usa — desabilita o tecido, as cores e os substitutos que mexeriam na grade (o Radix Select ignora `<fieldset disabled>`). Omitido = nada travado. */
  travaTecido1?: TravaTecido1;
  /**
   * Consumo zerado (03/dez): `tipo|numero` → consumo planejado no Plan. Tecido (o nível de cima). Com o Consumo do bloco em 0 o
   * campo ganha o "i" + "Reutilizar" (`sugestaoConsumo`). Sem a prop / bloco sem planejado = sem sugestão.
   */
  planTecidoConsumo?: Record<string, number>;
  /**
   * "CAD manda" (03/dez): `true` = o CAD deste tipo+número já tem consumo > 0 — o Consumo do BOM fica SOMENTE LEITURA (o
   * Salvar regravaria o BOM com o valor do CAD). Sem a prop / `false` (CAD zerado ou ausente) = editável como sempre.
   */
  cadPreenchidoPorLinha?: (tipo: TecidoBlock["tipo"], numero: number) => boolean;
}) {
  const artigoNomeById = new Map(artigos.map((a) => [a.id, a.nome] as const));
  // Peças por posição de variante (grade_total por variante_numero), p/ a
  // necessidade de cada variante = consumo × (1+loss) × peças.
  const gradeTotalByPos = (numero: number) =>
    grades.find((g) => g.variante_numero === numero)?.grade_total ?? 0;
  const [visible, setVisible] = useState<Set<string>>(new Set());

  // Casar variantes: as variantes do Tecido 1 que os blocos complementares podem
  // "casar". Pool de artigos = artigo principal do Tecido 1 + substitutos (mesmo
  // padrão do `poolArtigoIds` do bloco). Só as variantes efetivamente USADAS no
  // Tecido 1 entram no dropdown, na ORDEM em que aparecem no bloco.
  const blocoTecido1 = blocks.find((b) => b.tipo === "tecido" && b.numero === 1);
  const tecido1PoolIds = (() => {
    const s = new Set<string>();
    if (blocoTecido1?.artigo_id) s.add(blocoTecido1.artigo_id);
    (blocoTecido1?.artigoIdsExtra ?? []).forEach((id) => id && s.add(id));
    return Array.from(s);
  })();
  const { data: tecido1Pool = [] } = useQuery({
    queryKey: ["plan-tecido1-variantes", tecido1PoolIds.slice().sort().join(",")],
    enabled: tecido1PoolIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("variantes_tecido")
        .select("id, nome_variante, codigo_variante, artigo_id, cor:cor_id(nome), apelido:cor_apelido_id(nome)")
        .in("artigo_id", tecido1PoolIds);
      if (error) throw error;
      return (data ?? [])
        .map((v: any) => ({
          id: v.id,
          artigo_id: v.artigo_id as string,
          nome: labelVarianteRow(v) !== "—" ? labelVarianteRow(v) : v.id,
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
  });
  // Só as variantes que o Tecido 1 realmente usa, na ordem do bloco. O label é SÓ a
  // cor/variante — o popover agrupa por tecido (principal/substituto), então o nome
  // do artigo mora no cabeçalho do grupo (`artigoNome`), não no label do item.
  const tecido1MultiFabric = tecido1PoolIds.length > 1;
  const tecido1Variantes: { id: string; label: string; artigoNome: string; isSubstituto: boolean }[] = (
    blocoTecido1?.variantes ?? []
  )
    .filter((vid): vid is string => !!vid)
    .map((vid) => {
      const v = tecido1Pool.find((p) => p.id === vid);
      if (!v) return { id: vid, label: "Variante", artigoNome: "Tecido", isSubstituto: false };
      return {
        id: vid,
        label: v.nome,
        artigoNome: artigoNomeById.get(v.artigo_id) ?? "Tecido",
        isSubstituto: v.artigo_id !== blocoTecido1?.artigo_id,
      };
    })
    // Principais primeiro; estável por (isSubstituto, label).
    .sort((a, b) => Number(a.isSubstituto) - Number(b.isSubstituto) || a.label.localeCompare(b.label, "pt-BR"));

  // Casar variantes (Fatia 2B): mapa `variante_tecido_id (Tecido 1) → grade_total` da
  // POSIÇÃO daquela variante no bloco Tecido 1 (ordem = índice 1-based em `variantes`).
  // Alimenta `gradeEfetivaPar` p/ que o consumo de uma variante complementar CASADA use a
  // Σ das grades das cores do Tecido 1 com que ela casa, não a grade da própria posição.
  const gradePorVarianteTecido1 = new Map<string, number>();
  (blocoTecido1?.variantes ?? []).forEach((vid, i) => {
    if (vid) gradePorVarianteTecido1.set(vid, gradeTotalByPos(i + 1));
  });

  useEffect(() => {
    setVisible((prev) => {
      const next = new Set(prev);
      next.add("tecido-1");
      blocks.forEach((b) => {
        if (b.artigo_id) {
          next.add(`${b.tipo}-${b.numero}`);
        }
      });
      return next;
    });
  }, [blocks]);

  const showBlock = (tipo: TecidoBlock["tipo"], numero: number) => {
    setVisible((prev) => new Set(prev).add(`${tipo}-${numero}`));
  };

  const hideBlock = (idx: number, tipo: TecidoBlock["tipo"], numero: number) => {
    onChangeBlock(idx, {
      artigo_id: null,
      artigoIdsExtra: [],
      consumo: 0,
      loss_percent: 0,
      variantes: Array(10).fill(null),
      complementas: Array(10).fill(null),
    });
    setVisible((prev) => {
      const next = new Set(prev);
      next.delete(`${tipo}-${numero}`);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {TIPOS.map((tipo) => {
        const blocksOfType = blocks.filter((b) => b.tipo === tipo);
        const visibleOfType = blocksOfType.filter((b) => visible.has(`${tipo}-${b.numero}`));
        const canAdd = visibleOfType.length < 3;

        const artigosBase = tipo === "forro" ? artigosForro : tipo === "entretela" ? artigosEntretela : artigos;

        return (
          <div key={tipo} className="space-y-2">
            <p className="text-sm font-semibold">{TIPO_LABEL[tipo]}</p>
            <div className="space-y-2">
              {blocksOfType.map((b) => {
                if (!visible.has(`${tipo}-${b.numero}`)) return null;
                const idx = blocks.findIndex((bb) => bb.tipo === tipo && bb.numero === b.numero);
                if (idx < 0) return null;
                let artigosOpts = artigosBase;
                if (b.artigo_id && !artigosOpts.some((a) => a.id === b.artigo_id)) {
                  const existing = artigos.find((a) => a.id === b.artigo_id);
                  if (existing) artigosOpts = [existing, ...artigosOpts];
                }
                return (
                  <TecidoBlockEditor
                    key={`${tipo}-${b.numero}`}
                    modeloId={modeloId}
                    estoque={estoque}
                    block={b}
                    artigos={artigosOpts}
                    allArtigos={artigos}
                    artigoNomeById={artigoNomeById}
                    categoriasPorArtigo={categoriasPorArtigo}
                    gradeTotalByPos={gradeTotalByPos}
                    onChangeBlock={(p) => onChangeBlock(idx, p)}
                    onChangeVariante={(vi, val) => onChangeVariante(idx, vi, val)}
                    onChangeOcLinks={(vi, allocs) => onChangeOcLinks(idx, vi, allocs)}
                    onRemove={() => hideBlock(idx, tipo, b.numero)}
                    removable={!(tipo === "tecido" && b.numero === 1)}
                    tecido1Variantes={tecido1Variantes}
                    gradePorVarianteTecido1={gradePorVarianteTecido1}
                    camposCopiados={camposCopiados}
                    onCampoEditado={onCampoEditado}
                    disabled={disabled}
                    trava={tipo === "tecido" && b.numero === 1 ? travaTecido1 : undefined}
                    consumoPlanejado={planTecidoConsumo?.[`${tipo}|${b.numero}`]}
                    consumoTravadoPeloCad={!!cadPreenchidoPorLinha?.(tipo, b.numero)}
                  />
                );
              })}
            </div>
            {canAdd && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={() => {
                  const nextNum = blocksOfType.find((b) => !visible.has(`${tipo}-${b.numero}`))?.numero;
                  if (nextNum) showBlock(tipo, nextNum);
                }}
              >
                <Plus className="h-4 w-4 mr-1" />
                Adicionar {TIPO_LABEL[tipo]}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TecidoBlockEditor({
  modeloId,
  block,
  artigos,
  allArtigos,
  artigoNomeById,
  categoriasPorArtigo,
  gradeTotalByPos,
  onChangeBlock,
  onChangeVariante,
  onChangeOcLinks,
  onRemove,
  removable,
  tecido1Variantes,
  gradePorVarianteTecido1,
  camposCopiados = new Set(),
  onCampoEditado,
  estoque,
  disabled = false,
  trava,
  consumoPlanejado,
  consumoTravadoPeloCad = false,
}: {
  modeloId: string;
  estoque: Record<string, EstoqueArtigo>;
  block: TecidoBlock;
  artigos: ArtigoOpt[];
  allArtigos: ArtigoOpt[];
  artigoNomeById: Map<string, string>;
  categoriasPorArtigo?: Map<string, string>;
  gradeTotalByPos: (numero: number) => number;
  onChangeBlock: (p: Partial<TecidoBlock>) => void;
  onChangeVariante: (vIdx: number, val: string | null) => void;
  onChangeOcLinks: (vIdx: number, allocs: OcAlloc[]) => void;
  onRemove: () => void;
  removable: boolean;
  tecido1Variantes: { id: string; label: string; artigoNome: string; isSubstituto: boolean }[];
  gradePorVarianteTecido1: Map<string, number>;
  camposCopiados?: Set<string>;
  onCampoEditado?: (k: string) => void;
  disabled?: boolean;
  /** Lacrado (Task 6): travas do Tecido 1 (só chega no bloco Tecido 1 de um card fechado). */
  trava?: TravaTecido1;
  /** Consumo zerado: o consumo planejado no Plan. Tecido para este bloco (tipo+número), se houver. */
  consumoPlanejado?: number;
  /** "CAD manda": o Consumo é só leitura (o CAD do mesmo tipo+número tem consumo > 0). */
  consumoTravadoPeloCad?: boolean;
}) {
  // Consumo zerado: só sugere com o campo em 0 e editável (botão dentro de `<fieldset disabled>` não responde ao hover).
  const sugestaoPlan = disabled || consumoTravadoPeloCad ? null : sugestaoConsumo({ atual: block.consumo, planejado: consumoPlanejado });
  const keyArtigo = `tecido:${block.tipo}:${block.numero}:artigo`;
  const keyConsumo = `tecido:${block.tipo}:${block.numero}:consumo`;
  const keyVariantes = `tecido:${block.tipo}:${block.numero}:variantes`;
  // Tecido e forro podem ser feitos de mais de um artigo (substitutos): quando
  // um acaba, completa-se com outro. O pool de variantes de CADA bloco é ESTRITO:
  // o artigo principal do bloco + os substitutos adicionados manualmente ali.
  // Nenhum bloco injeta automaticamente variantes de outros tecidos (planejados
  // ou dos blocos vizinhos) — só aparece o que pertence ao artigo escolhido (+ os
  // substitutos explícitos). Tecido 2/3 são blocos próprios, não substitutos do 1.
  const canSubstitutos = block.tipo === "tecido" || block.tipo === "forro";
  const poolArtigoIds = (() => {
    const s = new Set<string>();
    if (block.artigo_id) s.add(block.artigo_id);
    (block.artigoIdsExtra ?? []).forEach((id) => id && s.add(id));
    return Array.from(s);
  })();
  const multiFabric = poolArtigoIds.length > 1;
  // Opções de substituto: catálogo completo, menos o que já está no pool.
  const substitutoOptions = allArtigos.filter((a) => !poolArtigoIds.includes(a.id));
  // Label do dropdown de substituto: "Nome · Fornecedor [unidade]" — só aqui (P4).
  // Não mexe no artigoLabel (usado no principal/forro/entretela).
  const fornecedorNome = (a: any) => a.empresa?.nome_fantasia || a.empresa?.razao_social || null;
  const substitutoLabel = (a: any) => {
    const forn = fornecedorNome(a);
    const base = a.nome ?? "—";
    const u = (a.unidade_medida ?? "").trim();
    return `${base}${forn ? ` · ${forn}` : ""}${u ? ` [${u}]` : ""}`;
  };

  // Multiplicador de cobertura: só nos complementares (Tecido 2/3, Forro, Entretela).
  const canMultiplicador = !(block.tipo === "tecido" && block.numero === 1);
  const multAt = (i: number) => Number(block.multiplicadores?.[i] ?? 1) || 1;
  const setMult = (i: number, val: number) => {
    const next = [...(block.multiplicadores ?? [])];
    while (next.length < 10) next.push(1);
    next[i] = val > 0 ? val : 1;
    onChangeBlock({ multiplicadores: next });
  };

  // Casar variantes com o Tecido 1: só em blocos complementares e quando o Tecido 1
  // tem variantes. Estado derivado do dado (algum complemento preenchido); um estado
  // local revela os dropdowns mesmo antes de escolher o 1º par.
  const podeCasar = canMultiplicador && tecido1Variantes.length > 0;
  const casando = block.complementas?.some((a) => a && a.length) ?? false;
  const [casarAberto, setCasarAberto] = useState(casando);
  const mostrarCasar = podeCasar && (casarAberto || casando);
  const toggleCasar = (on: boolean) => {
    if (on) {
      setCasarAberto(true);
    } else {
      // Desligar: limpa TODOS os pares do bloco.
      setCasarAberto(false);
      onChangeBlock({ complementas: Array(10).fill(null) });
      onCampoEditado?.(keyVariantes);
    }
  };
  // N-pra-N: cada slot casa com um ARRAY de variantes do Tecido 1.
  const complementaAt = (i: number): string[] => (block.complementas?.[i] as string[] | null) ?? [];
  const toggleComplementa = (i: number, vid: string) => {
    const cur = complementaAt(i);
    const nextArr = cur.includes(vid) ? cur.filter((x) => x !== vid) : [...cur, vid];
    const next: (string[] | null)[] = [...(block.complementas ?? Array(10).fill(null))];
    while (next.length < 10) next.push(null);
    next[i] = nextArr.length ? nextArr : null;
    onChangeBlock({ complementas: next });
    onCampoEditado?.(keyVariantes);
  };

  const { data: variantesPool = [] } = useQuery({
    queryKey: ["plan-variantes-pool", poolArtigoIds.slice().sort().join(",")],
    enabled: poolArtigoIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("variantes_tecido")
        .select("id, nome_variante, codigo_variante, artigo_id, cor:cor_id(nome), apelido:cor_apelido_id(nome)")
        .in("artigo_id", poolArtigoIds);
      if (error) throw error;
      return (data ?? [])
        .map((v: any) => ({
          id: v.id,
          artigo_id: v.artigo_id as string,
          nome: labelVarianteRow(v) !== "—" ? labelVarianteRow(v) : v.id,
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
  });
  const varianteLabel = (v: { artigo_id: string; nome: string }) =>
    multiFabric ? `${artigoNomeById.get(v.artigo_id) ?? "Tecido"} · ${v.nome}` : v.nome;

  return (
    <Card className="p-3 space-y-2 relative">
      {removable && (
        <div className="absolute top-2 right-2">
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={onRemove}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      )}
      {/* Ordem do mockup: material → consumo → loss → CUSTO (calculado, à direita).
          `items-start`: sem isso a coluna do Tecido (mais alta: "Categoria › Subcategoria" embaixo) estica as outras 3 e o `grid gap-1`
          de cada `Field` reparte a sobra entre rótulo e caixa — as caixas de Consumo/% Loss/Custo desciam; no Consumo o `items-center` somava mais.
          Colunas `minmax(0,…)` (proporção 2:1:1:1 garantida): o select do tecido (`whitespace-nowrap`) não alarga a coluna do Tecido até espremer as outras
          (a 768 px o % Loss ficava com 26 px). O nome do tecido, no select, agora trunca com reticências (`truncate`; no Forro de nome longo a coluna crescia
          além de 2fr). Rótulos `compacto` (1 linha, `truncate`): um rótulo que quebra empurrava a caixa da própria coluna 1 linha para baixo. */}
      <div className="grid grid-cols-1 items-start sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <div className={classeCopiado(camposCopiados, keyArtigo)}>
          <ArtigoComEstoqueSelect
            label={`${TIPO_LABEL[block.tipo]} ${block.numero}`}
            value={block.artigo_id}
            onChange={(v) => { onChangeBlock({ artigo_id: v, variantes: Array(10).fill(null) }); onCampoEditado?.(keyArtigo); }}
            artigos={artigos}
            estoque={estoque}
            disabled={disabled || !!trava?.artigo}
          />
          {/* Só leitura: "Categoria › Subcategoria" do tecido escolhido (sem categoria → nada). */}
          {block.artigo_id && categoriasPorArtigo?.get(block.artigo_id) && (
            <p className="mt-1 text-xs text-muted-foreground" data-testid="tecido-categorias">{categoriasPorArtigo.get(block.artigo_id)}</p>
          )}
        </div>
        <Field label="Consumo" compacto>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <NumberInput type="number" step="0.001" placeholder="ex. 0,000" readOnly={consumoTravadoPeloCad} className={`min-w-0 flex-1 ${classeCopiado(camposCopiados, keyConsumo)}${consumoTravadoPeloCad ? " bg-muted" : ""}`} value={block.consumo || ""} onChange={(e) => { if (consumoTravadoPeloCad) return; onChangeBlock({ consumo: Number(e.target.value) || 0 }); onCampoEditado?.(keyConsumo); }} />
            {consumoTravadoPeloCad && (
              <InfoHover ariaLabel="Consumo definido no CAD">O consumo é definido no CAD — altere lá (seção CAD).</InfoHover>
            )}
            {sugestaoPlan !== null && (
              <ConsumoSugestao
                valor={sugestaoPlan}
                onde="no Planejamento de Tecido"
                onReutilizar={() => { onChangeBlock({ consumo: sugestaoPlan }); onCampoEditado?.(keyConsumo); }}
              />
            )}
          </div>
        </Field>
        <Field label="% Loss" compacto>
          <NumberInput type="number" step="0.01" placeholder="ex. 0,00" value={block.loss_percent || ""} onChange={(e) => onChangeBlock({ loss_percent: Number(e.target.value) || 0 })} />
        </Field>
        <Field label="Custo Previsto" compacto>
          <Input readOnly className="bg-muted/50 text-right tabular-nums cursor-default" placeholder="R$ —" value={block.custo_previsto ? `R$ ${fmtNum(block.custo_previsto)}` : ""} />
        </Field>
      </div>

      {canSubstitutos && block.artigo_id && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {TIPO_LABEL[block.tipo]}s que também podem ser usados (quando o principal acaba)
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {(block.artigoIdsExtra ?? []).map((id) => (
              <Badge key={id} variant="secondary" className="gap-1">
                {artigoNomeById.get(id) ?? id}
                {categoriasPorArtigo?.get(id) && <span className="font-normal text-muted-foreground">· {categoriasPorArtigo.get(id)}</span>}
                <button
                  type="button"
                  aria-label="Remover"
                  disabled={!!trava?.substituto(id)}
                  className="ml-0.5 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-inherit"
                  onClick={() => onChangeBlock({ artigoIdsExtra: (block.artigoIdsExtra ?? []).filter((x) => x !== id) })}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            {substitutoOptions.length > 0 && (
              <Select disabled={disabled} value="" onValueChange={(v) => v && onChangeBlock({ artigoIdsExtra: [...(block.artigoIdsExtra ?? []), v] })}>
                <SelectTrigger className="h-7 w-auto min-w-[150px] text-xs"><SelectValue placeholder="+ adicionar tecido" /></SelectTrigger>
                <SelectContent>
                  {substitutoOptions.map((a) => <SelectItem key={a.id} value={a.id}>{substitutoLabel(a)}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
      )}

      {block.artigo_id && (
        <EtiquetaLavagemArtigoView artigoId={block.artigo_id} size="sm" />
      )}

      {poolArtigoIds.length > 0 && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Variantes{multiFabric ? " — de qualquer tecido do pool; custo usa o maior preço/metro" : ""}
              {trava?.artigo && <span data-testid="aviso-tecido1-lacrado"> · produto lacrado: as cores que já têm grade não podem ser trocadas nem tiradas (toque ou passe o mouse no "i" de cada cor).</span>}
            </p>
            {podeCasar && (
              <Label className="flex items-center gap-1.5 text-xs font-normal cursor-pointer text-muted-foreground">
                <Checkbox
                  checked={mostrarCasar}
                  onCheckedChange={(c) => toggleCasar(c === true)}
                />
                <Link2 className="h-3.5 w-3.5" />
                Casar variantes com o Tecido 1
              </Label>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {Array.from({ length: 10 }).map((_, i) => {
              const prevFilled = i === 0 || !!block.variantes[i - 1];
              if (!prevFilled) return null;
              const current = block.variantes[i];
              const usedElsewhere = new Set(
                block.variantes.filter((v, j) => j !== i && !!v) as string[],
              );
              const available = variantesPool.filter(
                (v) => v.id === current || !usedElsewhere.has(v.id),
              );
              // Lacrado: `grade` = a cor tem peça (nem troca nem sai); `ordem` = sem peça, mas tirá-la mudaria a ordem de uma cor com peça depois dela (trocar passa).
              const motivoLacre = current ? trava?.variante(i) ?? null : null;
                return (
                  <div key={i} className={`space-y-1 ${classeCopiado(camposCopiados, keyVariantes)}`}>
                    <div className="flex items-center gap-1.5">
                      <Select
                        disabled={disabled || motivoLacre === "grade"}
                        value={current ?? ""}
                        onValueChange={(v) => { onChangeVariante(i, v === "__none__" ? null : v); onCampoEditado?.(keyVariantes); }}
                      >
                        <SelectTrigger><SelectValue placeholder={`Variante ${i + 1}`} /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__" disabled={motivoLacre === "ordem"}>— Remover —</SelectItem>
                          {available.map((v) => <SelectItem key={v.id} value={v.id}>{varianteLabel(v)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      {motivoLacre && (
                        <InfoHover className="p-1" ariaLabel={motivoLacre === "grade" ? "Por que esta cor está travada" : "Por que esta cor não pode ser tirada"}>
                          <span data-testid="motivo-cor-lacrada" data-motivo={motivoLacre}>{textoMotivoCorLacrada(motivoLacre)}</span>
                        </InfoHover>
                      )}
                    </div>
                    {canMultiplicador && current && (
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="whitespace-nowrap">× grade (cobre quantas variantes)</span>
                        <NumberInput
                          type="number"
                          step="0.01"
                          min={0}
                          className="h-7 w-16"
                          data-colab-path={`tec-mult:${block.tipo}:${block.numero}:${current}`}
                          value={multAt(i)}
                          onChange={(e) => setMult(i, Number(e.target.value) || 1)}
                        />
                      </div>
                    )}
                    {mostrarCasar && current && (() => {
                      const sel = complementaAt(i);
                      const principais = tecido1Variantes.filter((v) => !v.isSubstituto);
                      const substitutos = tecido1Variantes.filter((v) => v.isSubstituto);
                      const grupos: { chave: string; titulo: string; itens: typeof tecido1Variantes }[] = [];
                      if (principais.length > 0) {
                        const nome = principais[0]?.artigoNome ?? "Tecido 1";
                        grupos.push({ chave: "principal", titulo: `Tecido 1 — ${nome} (principal)`, itens: principais });
                      }
                      // Substitutos podem vir de artigos diferentes: agrupa por artigo.
                      const porArtigo = new Map<string, typeof tecido1Variantes>();
                      substitutos.forEach((v) => {
                        const arr = porArtigo.get(v.artigoNome) ?? [];
                        arr.push(v);
                        porArtigo.set(v.artigoNome, arr);
                      });
                      porArtigo.forEach((itens, nome) =>
                        grupos.push({ chave: `sub:${nome}`, titulo: `Tecido 1 — ${nome} (substituto)`, itens }),
                      );
                      return (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Link2 className="h-3 w-3 shrink-0" />
                            <span className="whitespace-nowrap">Casa com</span>
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button type="button" variant="outline" size="sm" className="h-7 flex-1 justify-start text-xs font-normal">
                                  {sel.length > 0
                                    ? `${sel.length} variante${sel.length > 1 ? "s" : ""} do Tecido 1`
                                    : "casar com variantes do Tecido 1"}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-64 p-0">
                                <div className="max-h-64 overflow-y-auto p-1">
                                  {grupos.map((g) => (
                                    <div key={g.chave} className="py-1">
                                      <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        {g.titulo}
                                      </p>
                                      {g.itens.map((v) => (
                                        <label
                                          key={v.id}
                                          className="flex items-center gap-2 rounded-sm px-2 py-1 text-xs cursor-pointer hover:bg-accent"
                                        >
                                          <Checkbox
                                            checked={sel.includes(v.id)}
                                            onCheckedChange={() => toggleComplementa(i, v.id)}
                                          />
                                          <span className="flex-1">{v.label}</span>
                                          {v.isSubstituto && (
                                            <Badge variant="outline" className="h-4 px-1 text-[9px] border-amber-500 text-amber-600">
                                              substituto
                                            </Badge>
                                          )}
                                        </label>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              </PopoverContent>
                            </Popover>
                          </div>
                          {sel.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 pl-4">
                              {sel.map((vid) => {
                                const v = tecido1Variantes.find((x) => x.id === vid);
                                return (
                                  <Badge key={vid} variant="secondary" className="gap-1">
                                    {v?.label ?? "Variante"}
                                    {v?.isSubstituto && <span className="text-amber-600">·s</span>}
                                    <button
                                      type="button"
                                      aria-label="Remover par"
                                      className="ml-0.5 hover:text-destructive"
                                      onClick={() => toggleComplementa(i, vid)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </Badge>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    {current && (
                      <OcLinksField
                        modeloId={modeloId}
                        varianteId={current}
                        need={(block.consumo || 0) * (1 + (block.loss_percent || 0) / 100) * gradeEfetivaPar({
                          isTecido1: block.tipo === "tecido" && block.numero === 1,
                          complementaIds: complementaAt(i),
                          gradePosicao: gradeTotalByPos(i + 1),
                          gradePorVarianteTecido1,
                        }) * multAt(i)}
                        value={block.oc_links?.[i] ?? []}
                        onChange={(allocs) => onChangeOcLinks(i, allocs)}
                      />
                    )}
                  </div>
                );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

type OcDisp = {
  oc_tecido_item_id: string;
  numero_pedido: string;
  is_rolo?: boolean;
  rolo_codigo?: string | null;
  rolo_origem_item_id?: string | null;
  oc_origem_id?: string | null;       // OC de onde o rolo foi separado (híbrido)
  oc_origem_numero?: string | null;
  data_entrega: string | null;
  recebida: boolean;
  disponivel_m: number;
};

/**
 * Vínculo de OCs de uma variante. Pode marcar mais de uma OC (a sobra de uma
 * completa com outra) — alocação automática por saldo, na ordem de marcação.
 * Mostra recebidas e previstas (plano), e alerta se a cobertura é suficiente.
 * Sem marcar nenhuma = FIFO no corte.
 */
function OcLinksField({
  modeloId,
  varianteId,
  need,
  value,
  onChange,
}: {
  modeloId: string;
  varianteId: string;
  need: number;
  value: OcAlloc[];
  onChange: (allocs: OcAlloc[]) => void;
}) {
  const { data: ocs = [] } = useQuery({
    queryKey: ["plan-ocs-disponiveis-variante", varianteId, modeloId],
    enabled: !!varianteId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("ocs_disponiveis_variante" as any, { _variante_id: varianteId, _modelo_id: modeloId });
      if (error) throw error;
      return (data ?? []) as OcDisp[];
    },
  });
  const modo = useModoOcRolo();

  const ocById = new Map(ocs.map((o) => [o.oc_tecido_item_id, o]));
  // Aloca a necessidade pelos saldos das OCs marcadas, na ordem (prioridade).
  const allocate = (ids: string[]): OcAlloc[] => {
    let restante = need;
    return ids.map((id, idx) => {
      const saldo = Math.max(0, Number(ocById.get(id)?.disponivel_m ?? 0));
      const q = need > 0 ? Math.min(restante, saldo) : 0;
      restante = Math.max(0, restante - q);
      return { oc_tecido_item_id: id, quantidade_m: Math.round(q * 100) / 100, prioridade: idx + 1 };
    });
  };

  const selectedIds = value.map((v) => v.oc_tecido_item_id);
  const toggle = (id: string) => {
    const ids = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
    onChange(allocate(ids));
  };

  // OC com 0m disponível não é selecionável (não aparece) — exceto se já estiver
  // marcada nesta variante, p/ não sumir uma escolha existente.
  // Filtro OC/Rolo da loja (modo_oc_rolo): só o tipo configurado aparece; vínculos já marcados continuam.
  const matchModo = (o: OcDisp) => modo === "ambos" || selectedIds.includes(o.oc_tecido_item_id) || (modo === "rolo" ? !!o.is_rolo : !o.is_rolo);
  const visibleOcs = ocs.filter((o) => (Number(o.disponivel_m) > 0 || selectedIds.includes(o.oc_tecido_item_id)) && matchModo(o));
  // OCs vinculadas que não voltaram na lista (ex.: já zeradas) não somem.
  const extraSelected: OcDisp[] = value
    .filter((v) => !ocById.has(v.oc_tecido_item_id))
    .map((v) => ({ oc_tecido_item_id: v.oc_tecido_item_id, numero_pedido: "(vínculo)", data_entrega: null, recebida: true, disponivel_m: 0 }));
  const rows = [...visibleOcs, ...extraSelected];

  const renderRow = (o: OcDisp) => {
    const alloc = value.find((v) => v.oc_tecido_item_id === o.oc_tecido_item_id);
    const checked = !!alloc;
    const entrega = o.data_entrega ? new Date(o.data_entrega).toLocaleDateString("pt-BR") : "—";
    const semSaldo = Number(o.disponivel_m) <= 0;
    // Fix mobile (F3.3, achado 4) — checkbox nativo de 12×12px numa linha de ~16,5px de altura
    // total: trocado pelo `Checkbox` compartilhado (já usado nesta tela p/ "Casar variantes",
    // linhas 446/537). O Radix `Checkbox` é um `<button role="checkbox">`, não um input nativo —
    // `<label>` só encaminha clique pra elemento nativo (input/select/textarea) ou via
    // `htmlFor`/`id` explícitos; sem isso, clicar no TEXTO do rótulo não alternava (medido no
    // laudo). `htmlFor`/`id` explícitos + `py-2 -my-2` no rótulo (padding vertical que estende a
    // área de toque sem mudar a altura visual da linha, `-my-2` cancela o espaçamento extra entre
    // linhas) somam ≥32px de altura clicável. Comportamento (o que marca/grava) idêntico — só o
    // controle visual e a área de toque mudam. `id` prefixado por `varianteId`: a mesma OC pode
    // aparecer em `OcLinksField` de mais de uma variante (cada uma sua própria instância deste
    // componente) — sem o prefixo, `oc_tecido_item_id` sozinho colidiria (id duplicado no DOM,
    // `htmlFor` sempre bindando na 1ª ocorrência).
    const inputId = `oc-link-${varianteId}-${o.oc_tecido_item_id}`;
    return (
      <label
        key={o.oc_tecido_item_id}
        htmlFor={inputId}
        className="flex items-center gap-1.5 py-2 -my-2 text-[11px] cursor-pointer"
      >
        <Checkbox id={inputId} className="h-3 w-3 shrink-0" checked={checked} onCheckedChange={() => toggle(o.oc_tecido_item_id)} />
        <span className="font-mono">{o.is_rolo ? `Rolo ${o.rolo_codigo ?? o.numero_pedido}` : `OC ${o.numero_pedido}`}</span>
        {!o.recebida && (
          <Badge variant="outline" className="h-4 px-1 text-[9px] border-amber-500 text-amber-600">prevista · {entrega}</Badge>
        )}
        <span className={semSaldo ? "text-destructive" : "text-muted-foreground"}>
          {o.recebida ? "saldo" : "prev."} {fmtM(o.disponivel_m)}m
        </span>
        {checked && alloc && alloc.quantidade_m > 0 && (
          <span className="ml-auto text-foreground whitespace-nowrap">usa {fmtM(alloc.quantidade_m)}m</span>
        )}
      </label>
    );
  };

  // Híbrido: agrupa os rolos pela OC de ORIGEM; OC total (não-rolo) vira seu próprio
  // grupo; rolos avulsos (sem OC) ficam num grupo separado no fim.
  const grupos = (() => {
    if (modo !== "ambos") return [] as { key: string; label: string; ord: number; items: OcDisp[] }[];
    const map = new Map<string, { key: string; label: string; ord: number; items: OcDisp[] }>();
    const add = (key: string, label: string, ord: number, o: OcDisp) => {
      const g = map.get(key) ?? { key, label, ord, items: [] };
      g.items.push(o); map.set(key, g);
    };
    for (const o of rows) {
      if (o.is_rolo) {
        if (o.oc_origem_id) add(`oc:${o.oc_origem_id}`, `OC ${o.oc_origem_numero ?? "—"}`, 1, o);
        else add("avulsos", "Avulsos (sem OC)", 3, o);
      } else {
        add(`total:${o.oc_tecido_item_id}`, `OC ${o.numero_pedido}`, 0, o);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.ord - b.ord || a.label.localeCompare(b.label));
  })();

  if (rows.length === 0) {
    return <p className="text-[11px] text-muted-foreground">Sem OC desta variante — corte usa FIFO.</p>;
  }

  const coberto = value.reduce((s, v) => s + (v.quantidade_m || 0), 0);
  const suficiente = need <= 0 || coberto + 1e-6 >= need;

  return (
    <div className="rounded-md border p-1.5 space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">OCs (sem marcar = FIFO no corte)</span>
        {need > 0 && (
          <span className="flex items-center gap-1.5">
            {value.length > 0 && (
              <button type="button" className="text-[10px] text-muted-foreground hover:text-foreground underline" onClick={() => onChange(allocate(selectedIds))}>
                redistribuir
              </button>
            )}
            <span className={`text-[11px] inline-flex items-center gap-0.5 ${suficiente ? "text-emerald-600" : "text-destructive"}`}>
              {suficiente ? <Check className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {fmtM(coberto)} / {fmtM(need)}m
            </span>
          </span>
        )}
      </div>
      {!suficiente && need > 0 && (
        <p className="text-[11px] text-destructive">Faltam {fmtM(need - coberto)}m — marque mais OCs ou ajuste consumo/grade.</p>
      )}
      {modo === "ambos" ? (
        // Híbrido: escolher pela OC (grupo) e marcar os rolos dela; avulsos à parte.
        <div className="space-y-1.5">
          {grupos.map((g) => (
            <div key={g.key} className="space-y-0.5">
              <div className="text-[11px] font-semibold text-foreground">{g.label}</div>
              <div className="space-y-0.5 pl-3">{g.items.map(renderRow)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-0.5">{rows.map(renderRow)}</div>
      )}
    </div>
  );
}

/**
 * F3.2 (decisão F3 #10) — seletor do artigo principal do bloco com preço/m e estoque/disponível, no
 * formato do antigo "Tecido Planejado" (MultiArtigosField). O TRIGGER mostra só o nome (children do
 * trigger); as 2 linhas extras aparecem na lista e, do tecido escolhido, no "i" ao lado do rótulo (dono 25/set).
 * Pedido do dono (11/nov): lupa de pesquisa (Popover + Command) — mesmo padrao do `OcRoloCombobox`.
 */
function ArtigoComEstoqueSelect({ label, value, onChange, artigos, estoque, disabled = false }: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  artigos: ArtigoOpt[];
  estoque: Record<string, EstoqueArtigo>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sel = value ? artigos.find((a) => a.id === value) : undefined;
  const eSel = value ? estoque[value] : undefined;
  const escolher = (v: string | null) => { onChange(v); setOpen(false); };
  // Dono 25/set: preço/estoque do tecido escolhido saem da legenda fixa embaixo do campo e vão para o "i" ao lado do
  // rótulo (hover). A lista do seletor continua mostrando preço/estoque de cada opção (ajuda a escolher).
  return (
    <div className="grid grid-cols-1 gap-1">
      <div className="flex items-center gap-1.5">
        <Label className="truncate text-xs" title={label}>{label}</Label>
        {sel && (
          <InfoHover ariaLabel={`Preço e estoque — ${label}`}>
            <p>Preço/m: {sel.preco_por_metro != null ? brl(sel.preco_por_metro) : "—"}</p>
            {eSel && (
              <p>
                Estoque: {fmtNum(eSel.fisico_m)} m{" · "}
                {/* tooltip é navy (bg-primary): vermelho em texto não lê — disponível ≤ 0 vira etiqueta vermelha */}
                <span className={eSel.disponivel_m <= 0 ? "rounded-sm bg-destructive px-1 font-medium text-destructive-foreground" : ""}>disp.: {fmtNum(eSel.disponivel_m)} m</span>
              </p>
            )}
          </InfoHover>
        )}
      </div>
      {/* `title` com o nome INTEIRO do tecido: o botão trunca com reticências em coluna estreita. Fica num `div` em volta do Popover, não no <button>: com o
          campo travado ("Enviado à Explosão") o botão está `disabled` e não recebe o hover (mesmo motivo do `title` no <span> de `LacradoBotao`). */}
      <div title={sel ? artigoLabel(sel) : undefined}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              role="combobox"
              aria-expanded={open}
              disabled={disabled}
              className="flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm shadow-sm ring-offset-background cursor-pointer focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:h-11"
            >
              <span className={cn("truncate", !sel && CLASSE_PLACEHOLDER)}>{sel ? artigoLabel(sel) : "Selecione…"}</span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[260px] p-0">
            {/* Busca por NOME do tecido (e fornecedor) sem acento/caixa. O artigo nao tem coluna de codigo no cadastro. */}
            <Command filter={(_id, search, keywords) => (semAcento((keywords ?? []).join(" ")).includes(semAcento(search.trim())) ? 1 : 0)}>
              <CommandInput placeholder="Buscar tecido por nome ou fornecedor…" />
              {/* Bug Radix primitives#1159: o Sheet (Dialog) instala o react-remove-scroll, que come wheel/touch e a lista
                  nao rola. overscroll-contain/touch-pan-y + stopPropagation devolvem o scroll a lista (ver MoverEtapaMenu). */}
              <CommandList
                className="max-h-[min(50vh,18rem)] overscroll-contain touch-pan-y"
                onWheel={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
              >
                <CommandEmpty>Nenhum tecido encontrado.</CommandEmpty>
                <CommandGroup>
                  <CommandItem value="__none__" keywords={["Nenhum"]} onSelect={() => escolher(null)}>
                    — Nenhum —
                  </CommandItem>
                  {artigos.map((a) => {
                    const e = estoque[a.id];
                    const fornecedor = a.empresa?.nome_fantasia || a.empresa?.razao_social || "";
                    return (
                      <CommandItem key={a.id} value={a.id} keywords={[artigoLabel(a), fornecedor]} onSelect={() => escolher(a.id)}>
                        <span className="flex min-w-0 flex-col">
                          <span>{artigoLabel(a)}</span>
                          <span className="text-xs text-muted-foreground">Preço/m: {a.preco_por_metro != null ? brl(a.preco_por_metro) : "—"}</span>
                          {e && (
                            <span className={`text-xs ${e.disponivel_m <= 0 ? "text-destructive" : "text-muted-foreground"}`}>
                              Estoque: {fmtNum(e.fisico_m)} m · disp.: {fmtNum(e.disponivel_m)} m
                            </span>
                          )}
                        </span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
