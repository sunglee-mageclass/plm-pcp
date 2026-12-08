// Reforma do Direcionamento — T5: DRAWER de configuração das regras de distribuição (config GLOBAL da loja, dentro do Direcionamento).
//
// • Lista ORDENADA de regras (a ordem = prioridade; arrastável + Subir/Descer), catálogo agrupado, "criar um jeito novo" por blocos
//   (frase gerada ao vivo) e parâmetros da leitura da proporção.
// • Grava SÓ por `salvar_config_loja` (o MESMO caminho da Config da Loja colaborativa: `_mudancas`/`_base` com compare-and-set por
//   coluna; P0409 `conflito_versao: config_loja` vira o aviso "outra pessoa mudou as regras", nunca sobrescreve calado). O servidor
//   (`_dir_regras_motivo`) revalida o catálogo; a lógica pura (frase, Σ=100%, serialização, payload) mora em `regras-editor.ts`.
// • Permissão: montar regras = ADMIN da loja (é o que `salvar_config_loja` exige) e fora do modo só-leitura (`useReadOnly`). O leitor vê
//   a lista e as frases, não edita.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  GripVertical,
  Trash2,
  TriangleAlert,
} from "lucide-react";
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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useAuth } from "@/hooks/useAuth";
import { useReadOnly } from "@/components/RequirePermission";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { EmptyState } from "@/components/shared/EmptyState";
import { mensagemErro } from "@/lib/erro-mensagem";
import { igual } from "@/lib/colab/merge";
import {
  normalizarLeitura,
  type ParamsLeitura as Leitura,
  type Regra,
  type RegraBlocos,
  type RegraSimples,
  type TipoSimples,
} from "@/lib/direcionamento/tipos";
import { tamanhosConfigurados } from "@/lib/direcionamento/detalhe";
import {
  COL_LEITURA,
  COL_REGRAS,
  MAX_REGRAS,
  TIPO_META,
  carregarItens,
  contarReferenciasOrfas,
  errosRegra,
  fraseRegra,
  montarPayloadRegras,
  regraNova,
  serializarItens,
  serializarLeitura,
  type ItemEditor,
} from "@/lib/direcionamento/regras-editor";
import { CatalogoTipos } from "./CatalogoTipos";
import { ConstrutorBlocos, NovoJeitoDialog } from "./ConstrutorBlocos";
import { ParamsLeitura } from "./ParamsLeitura";
import { ParamsRegra } from "./ParamsRegra";
import { LojasPicker, ROTULO_LOJA_REMOVIDA, type CtxRegras, type LojaOpt } from "./RegrasCampos";

type CfgRow = { direcionamento_regras: unknown; direcionamento_leitura: unknown } | null;
type Estado = {
  itens: ItemEditor[];
  leitura: Leitura;
  /** serializado no momento da carga — a régua do "tem alteração?" (mesmo pipeline do que vai pro banco). */
  regrasInicial: unknown[];
  leituraInicial: Leitura;
};

/** Nome curto do tipo do item (linha do banco que o catálogo não conhece = "regra desconhecida"). */
const rotuloItem = (i: ItemEditor) =>
  i.regra
    ? i.regra.tipo === "blocos"
      ? "Jeito novo (blocos)"
      : TIPO_META[i.regra.tipo].rotulo
    : "Regra desconhecida";

function RegraEditor({
  regra,
  onChange,
  ctx,
}: {
  regra: Regra;
  onChange: (r: Regra) => void;
  ctx: CtxRegras;
}) {
  if (regra.tipo === "blocos")
    return <ConstrutorBlocos value={regra} ctx={ctx} onChange={onChange} />;
  const meta = TIPO_META[regra.tipo];
  return (
    <div className="space-y-3">
      {regra.tipo !== "percent_lojas" && (
        <LojasPicker
          rotulo={
            meta.exigeLojas
              ? "Para quais lojas"
              : "Vale para (vazio = a regra de quantidade anterior)"
          }
          value={regra.lojas}
          ctx={ctx}
          onChange={(lojas) => onChange({ ...regra, lojas } as RegraSimples)}
        />
      )}
      <ParamsRegra
        tipo={regra.tipo}
        params={regra.params}
        ctx={ctx}
        onChange={(params) => onChange({ ...regra, params } as RegraSimples)}
      />
    </div>
  );
}

function RegraLinha({
  item,
  indice,
  total,
  aberto,
  erros,
  ctx,
  onToggle,
  onMover,
  onRemover,
  onChange,
}: {
  item: ItemEditor;
  indice: number;
  total: number;
  aberto: boolean;
  erros: string[];
  ctx: CtxRegras;
  onToggle: () => void;
  onMover: (d: -1 | 1) => void;
  onRemover: () => void;
  onChange: (r: Regra) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.key,
    disabled: !ctx.podeEditar,
  });
  const n = indice + 1;
  const regra = item.regra;
  const frase = regra
    ? fraseRegra(regra, { nomeLoja: ctx.nomeLoja, tamanhos: ctx.tamanhos })
    : "Esta regra não é reconhecida pelo catálogo atual. Ela é mantida como está; você pode removê-la.";
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-testid="regra-linha"
      data-tipo={regra ? regra.tipo : "desconhecida"}
      className={`rounded-lg border bg-card ${isDragging ? "shadow-lg" : ""}`}
    >
      <div className="flex items-start gap-2 p-3">
        <button
          type="button"
          className="mt-0.5 cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent disabled:cursor-not-allowed"
          aria-label={`Arrastar regra ${n}`}
          disabled={!ctx.podeEditar}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums">
          {n}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm" data-testid="regra-frase">
            {frase}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{rotuloItem(item)}</span>
            {regra?.pausada && <Badge variant="secondary">Pausada</Badge>}
            {erros.length > 0 && (
              <Badge variant="destructive" className="gap-1">
                <TriangleAlert className="h-3 w-3" />
                Falta completar
              </Badge>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="iconSm"
            aria-label={`Subir regra ${n}`}
            disabled={!ctx.podeEditar || indice === 0}
            onClick={() => onMover(-1)}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="iconSm"
            aria-label={`Descer regra ${n}`}
            disabled={!ctx.podeEditar || indice === total - 1}
            onClick={() => onMover(1)}
          >
            <ArrowDown />
          </Button>
          {regra && (
            <Button
              type="button"
              variant="ghost"
              size="iconSm"
              aria-label={`Editar regra ${n}`}
              aria-expanded={aberto}
              data-testid="regra-expandir"
              onClick={onToggle}
            >
              <ChevronDown
                className={aberto ? "rotate-180 transition-transform" : "transition-transform"}
              />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="iconSm"
            aria-label={`Remover regra ${n}`}
            disabled={!ctx.podeEditar}
            onClick={onRemover}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {erros.length > 0 && !aberto && (
        <p className="px-3 pb-2 text-xs text-destructive">{erros[0]}</p>
      )}
      {aberto && regra && (
        <div className="space-y-3 border-t p-3" data-testid="regra-editor">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={!regra.pausada}
              disabled={!ctx.podeEditar}
              aria-label="Regra ativa"
              onCheckedChange={(v) =>
                onChange({ ...regra, pausada: v ? undefined : true } as Regra)
              }
            />
            Regra ativa {regra.pausada ? "(pausada: o motor a ignora)" : ""}
          </label>
          <RegraEditor regra={regra} ctx={ctx} onChange={onChange} />
          {erros.map((e) => (
            <p key={e} className="text-xs text-destructive">
              {e}
            </p>
          ))}
        </div>
      )}
    </li>
  );
}

function RegrasConteudo({
  onFechar,
  onSalvou,
  onDirtyChange,
}: {
  onFechar: () => void;
  onSalvou: () => void;
  onDirtyChange: (d: boolean) => void;
}) {
  const tenantId = useActiveTenantId();
  const qc = useQueryClient();
  const readOnly = useReadOnly();
  const { isTenantAdmin, isSuperAdmin } = useAuth();
  const eAdmin = isTenantAdmin || isSuperAdmin;
  const podeEditar = !readOnly && eAdmin;

  // As MESMAS chaves/colunas que o detalhe do Direcionamento usa para lojas e tamanhos (cache compartilhado).
  const lojasQ = useQuery({
    queryKey: ["dir-lojas", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data, error } = await (supabase.from("lojas_direcionamento" as any) as any)
        .select("id, nome, ativo, is_default, ordem")
        .order("is_default", { ascending: false })
        .order("ordem", { ascending: true, nullsFirst: false })
        .order("nome");
      if (error) throw error;
      return (data ?? []) as unknown as Array<
        LojaOpt & { is_default: boolean; ordem: number | null }
      >;
    },
  });
  const tamanhosQ = useQuery({
    queryKey: ["tenant_config", "tamanhos", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tenant_config")
        .select("tamanhos_grade")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  // Leitura PRÓPRIA do editor (nunca o cache do detalhe): é a BASE do compare-and-set — tem de ser o que o servidor tinha AGORA.
  const cfgQ = useQuery({
    queryKey: ["dir-regras-edit", tenantId],
    enabled: !!tenantId,
    retry: 1,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<CfgRow> => {
      const { data, error } = await (supabase.from("tenant_config") as any)
        .select("direcionamento_regras, direcionamento_leitura")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as CfgRow;
    },
  });

  const tamanhos = useMemo(
    () => tamanhosConfigurados((tamanhosQ.data as any)?.tamanhos_grade) ?? [],
    [tamanhosQ.data],
  );
  const lojas: LojaOpt[] = useMemo(
    () =>
      (lojasQ.data ?? []).map((l) => ({ id: l.id.toLowerCase(), nome: l.nome, ativo: l.ativo })),
    [lojasQ.data],
  );
  const porId = useMemo(() => new Map(lojas.map((l) => [l.id, l])), [lojas]);
  const lojaExiste = useCallback((id: string) => porId.has(id.trim().toLowerCase()), [porId]);
  const nomeLoja = useCallback(
    (id: string) => porId.get(id.trim().toLowerCase())?.nome ?? ROTULO_LOJA_REMOVIDA,
    [porId],
  );
  const ctx: CtxRegras = useMemo(
    () => ({ lojas, tamanhos, podeEditar, nomeLoja, lojaExiste }),
    [lojas, tamanhos, podeEditar, nomeLoja, lojaExiste],
  );

  const contador = useRef(0);
  const novaChave = useCallback(() => `regra-${++contador.current}`, []);
  const baseRaw = useRef<Record<string, unknown>>({});
  const [estado, setEstado] = useState<Estado | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [novoJeito, setNovoJeito] = useState(false);
  const [conflito, setConflito] = useState(false);

  const hidratar = useCallback(
    (row: CfgRow) => {
      baseRaw.current = {
        [COL_REGRAS]: row?.direcionamento_regras ?? null,
        [COL_LEITURA]: row?.direcionamento_leitura ?? null,
      };
      const itens = carregarItens(row?.direcionamento_regras, tamanhos, novaChave);
      const leitura = normalizarLeitura(row?.direcionamento_leitura);
      setEstado({
        itens,
        leitura,
        regrasInicial: serializarItens(itens, lojaExiste, tamanhos),
        leituraInicial: leitura,
      });
      setAberto(null);
      setConflito(false);
    },
    [tamanhos, novaChave, lojaExiste],
  );

  const prontoParaCarregar =
    lojasQ.isSuccess &&
    !lojasQ.isFetching &&
    tamanhosQ.isSuccess &&
    cfgQ.isSuccess &&
    !cfgQ.isFetching;
  useEffect(() => {
    if (estado === null && prontoParaCarregar) hidratar(cfgQ.data ?? null);
  }, [estado, prontoParaCarregar, cfgQ.data, hidratar]);

  const regrasSerial = useMemo(
    () => (estado ? serializarItens(estado.itens, lojaExiste, tamanhos) : []),
    [estado, lojaExiste, tamanhos],
  );
  const dirty =
    !!estado &&
    (!igual(regrasSerial, estado.regrasInicial) ||
      !igual(serializarLeitura(estado.leitura), serializarLeitura(estado.leituraInicial)));
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const errosPorItem = useMemo(
    () =>
      estado
        ? estado.itens.map((i) => (i.regra ? errosRegra(i.regra, { lojaExiste, tamanhos }) : []))
        : [],
    [estado, lojaExiste, tamanhos],
  );
  const resumoErros = useMemo(() => {
    const out: string[] = [];
    errosPorItem.forEach((es, i) => es.forEach((e) => out.push(`Regra ${i + 1}: ${e}`)));
    if ((estado?.itens.length ?? 0) > MAX_REGRAS) out.push(`No máximo ${MAX_REGRAS} regras.`);
    return out;
  }, [errosPorItem, estado]);

  const atualizarItens = (fn: (itens: ItemEditor[]) => ItemEditor[]) =>
    setEstado((e) => (e ? { ...e, itens: fn(e.itens) } : e));
  const adicionar = (regra: Regra) => {
    const key = novaChave();
    atualizarItens((itens) => [...itens, { key, regra, raw: null }]);
    setAberto(key);
  };
  const mover = (i: number, d: -1 | 1) => atualizarItens((itens) => arrayMove(itens, i, i + d));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    atualizarItens((itens) => {
      const de = itens.findIndex((i) => i.key === active.id);
      const para = itens.findIndex((i) => i.key === over.id);
      return de < 0 || para < 0 ? itens : arrayMove(itens, de, para);
    });
  };

  const salvarMut = useMutation({
    mutationFn: async (): Promise<{ nada: boolean; orfas: number }> => {
      if (!tenantId || !estado) throw new Error("Loja não identificada.");
      const { mudancas, base } = montarPayloadRegras({
        regras: regrasSerial,
        regrasInicial: estado.regrasInicial,
        leitura: estado.leitura,
        leituraInicial: estado.leituraInicial,
        baseRaw: baseRaw.current,
      });
      if (Object.keys(mudancas).length === 0) return { nada: true, orfas: 0 };
      const orfas = contarReferenciasOrfas(estado.itens, lojaExiste);
      const { error } = await supabase.rpc(
        "salvar_config_loja" as any,
        { _tenant_id: tenantId, _mudancas: mudancas, _base: base } as any,
      );
      if (error) throw error;
      return { nada: false, orfas };
    },
    onSuccess: async (r) => {
      if (r.nada) {
        toast.info("Nenhuma alteração para salvar.");
      } else {
        toast.success(
          r.orfas > 0
            ? `Regras salvas. ${r.orfas} regra(s) citavam loja removida — a referência foi retirada.`
            : "Regras salvas",
        );
        // O detalhe do Direcionamento lê as regras pela chave `dir-regras`: a próxima abertura já usa as novas.
        await qc.invalidateQueries({ queryKey: ["dir-regras"] });
      }
      onSalvou();
    },
    onError: async (e: any) => {
      const msg = String(e?.message ?? "");
      if (e?.code === "P0409" && msg.startsWith("conflito_versao")) {
        await cfgQ.refetch(); // traz o que a outra pessoa gravou; as duas saídas do banner relêem de novo
        setConflito(true);
        return;
      }
      toast.error(mensagemErro(e, "Erro ao salvar as regras"));
    },
  });

  const usarVersaoNova = async () => {
    const r = await cfgQ.refetch();
    if (r.isError) {
      toast.error("Não foi possível reler as regras. Tente de novo.");
      return;
    }
    hidratar(r.data ?? null);
  };
  const manterMinhas = async () => {
    const r = await cfgQ.refetch();
    if (r.isError) {
      toast.error("Não foi possível reler as regras. Tente de novo.");
      return;
    }
    // A base do próximo Salvar passa a ser o que o servidor tem AGORA (a decisão consciente de sobrescrever); o rascunho fica.
    baseRaw.current = {
      [COL_REGRAS]: r.data?.direcionamento_regras ?? null,
      [COL_LEITURA]: r.data?.direcionamento_leitura ?? null,
    };
    setConflito(false);
  };

  const carregando = !estado && !(lojasQ.isError || tamanhosQ.isError || cfgQ.isError);
  const erroCarga = !estado && (lojasQ.isError || tamanhosQ.isError || cfgQ.isError);
  const tentarDeNovo = () => {
    void lojasQ.refetch();
    void tamanhosQ.refetch();
    void cfgQ.refetch();
  };
  const limiteAtingido = (estado?.itens.length ?? 0) >= MAX_REGRAS;
  const motivoTrava = readOnly
    ? "Somente leitura"
    : !eAdmin
      ? "Só o administrador da loja monta as regras"
      : limiteAtingido
        ? `Máximo de ${MAX_REGRAS} regras`
        : undefined;
  const travaCatalogo = !podeEditar || limiteAtingido || !estado;
  const bloqueiaSalvar =
    !podeEditar || !dirty || resumoErros.length > 0 || salvarMut.isPending || conflito || !estado;

  return (
    <>
      <SheetHeader className="space-y-1 border-b p-4 pr-12 text-left">
        <div className="flex items-center gap-2">
          <SheetTitle>Regras de distribuição</SheetTitle>
          <UnsavedIndicator show={dirty} className="ml-auto" />
        </div>
        <SheetDescription>
          Como o Direcionamento reparte entre as lojas o que foi recebido. A ordem é a prioridade.
          Produtos já confirmados não mudam — só os próximos usam a regra nova.
        </SheetDescription>
      </SheetHeader>

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {readOnly && (
          <p className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="regras-aviso">
            Somente leitura: você pode ver as regras, mas não alterá-las.
          </p>
        )}
        {!readOnly && !eAdmin && (
          <p className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="regras-aviso">
            Só o administrador da loja monta as regras. Você pode ver como estão configuradas.
          </p>
        )}

        {carregando && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {erroCarga && (
          <div className="space-y-2 rounded-md border border-destructive/40 p-3" role="alert">
            <p className="text-sm text-destructive">Não foi possível carregar as regras.</p>
            <Button type="button" size="sm" variant="outline" onClick={tentarDeNovo}>
              Tentar de novo
            </Button>
          </div>
        )}

        {conflito && (
          <div
            className="space-y-2 rounded-md border border-warning bg-warning/10 p-3"
            role="alert"
            data-testid="regras-conflito"
          >
            <p className="text-sm font-medium">
              Outra pessoa mudou as regras enquanto você editava.
            </p>
            <p className="text-sm text-muted-foreground">
              Nada foi gravado. Escolha: usar a versão nova (descarta as suas alterações) ou manter
              as suas (elas passam por cima da versão nova ao salvar).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="conflito-usar-novo"
                onClick={() => void usarVersaoNova()}
              >
                Usar a versão nova
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="conflito-manter"
                onClick={() => void manterMinhas()}
              >
                Manter as minhas
              </Button>
            </div>
          </div>
        )}

        {estado && (
          <>
            <section className="space-y-3" aria-labelledby="regras-lista-titulo">
              <h3 id="regras-lista-titulo" className="text-sm font-semibold">
                Suas regras ({estado.itens.length})
              </h3>
              {estado.itens.length === 0 ? (
                <EmptyState
                  title="Nenhuma regra ainda"
                  description={
                    podeEditar
                      ? "Escolha um tipo abaixo para começar. Sem regras, o Direcionamento usa o plano do Plan. Tecido."
                      : "Sem regras, o Direcionamento usa o plano do Plan. Tecido."
                  }
                />
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={onDragEnd}
                >
                  <SortableContext
                    items={estado.itens.map((i) => i.key)}
                    strategy={verticalListSortingStrategy}
                  >
                    <ol className="space-y-2">
                      {estado.itens.map((item, i) => (
                        <RegraLinha
                          key={item.key}
                          item={item}
                          indice={i}
                          total={estado.itens.length}
                          aberto={aberto === item.key}
                          erros={errosPorItem[i] ?? []}
                          ctx={ctx}
                          onToggle={() => setAberto((a) => (a === item.key ? null : item.key))}
                          onMover={(d) => mover(i, d)}
                          onRemover={() =>
                            atualizarItens((itens) => itens.filter((x) => x.key !== item.key))
                          }
                          onChange={(r) =>
                            atualizarItens((itens) =>
                              itens.map((x) => (x.key === item.key ? { ...x, regra: r } : x)),
                            )
                          }
                        />
                      ))}
                    </ol>
                  </SortableContext>
                </DndContext>
              )}
              {resumoErros.length > 0 && (
                <ul
                  className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
                  data-testid="regras-erros"
                >
                  {resumoErros.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-3" aria-labelledby="regras-catalogo-titulo">
              <h3 id="regras-catalogo-titulo" className="text-sm font-semibold">
                Adicionar uma regra
              </h3>
              <CatalogoTipos
                disabled={travaCatalogo}
                motivo={motivoTrava}
                onAdicionar={(t: TipoSimples) => adicionar(regraNova(t))}
                onNovoJeito={() => setNovoJeito(true)}
              />
            </section>

            <section className="space-y-3" aria-labelledby="regras-leitura-titulo">
              <h3 id="regras-leitura-titulo" className="text-sm font-semibold">
                Leitura da proporção
              </h3>
              <ParamsLeitura
                value={estado.leitura}
                podeEditar={podeEditar}
                onChange={(leitura) => setEstado((e) => (e ? { ...e, leitura } : e))}
              />
            </section>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t bg-background p-3">
        <Button type="button" variant="outline" onClick={onFechar}>
          <ArrowLeft /> Voltar
        </Button>
        {!podeEditar && motivoTrava && (
          <span className="text-xs text-muted-foreground">{motivoTrava}</span>
        )}
        {podeEditar && resumoErros.length > 0 && (
          <span className="text-xs text-destructive">Complete as regras marcadas para salvar.</span>
        )}
        <Button
          type="button"
          className="ml-auto"
          aria-label="Salvar"
          data-testid="regras-salvar"
          disabled={bloqueiaSalvar}
          onClick={() => salvarMut.mutate()}
        >
          {salvarMut.isPending ? "Salvando…" : "Salvar regras"}
        </Button>
      </div>

      <NovoJeitoDialog
        open={novoJeito}
        onOpenChange={setNovoJeito}
        ctx={ctx}
        onAdicionar={(b: RegraBlocos) => adicionar(b)}
      />
    </>
  );
}

/** Drawer (Sheet lateral) de configuração das regras. `open`/`onOpenChange` controlados pela tela do Direcionamento. */
export function RegrasDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [dirty, setDirty] = useState(false);
  const fechar = useCallback(() => {
    setDirty(false);
    onOpenChange(false);
  }, [onOpenChange]);
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose: fechar });
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) requestClose();
        else onOpenChange(true);
      }}
    >
      <SheetContent size="editor" className="flex flex-col p-0 max-md:[&>button]:hidden">
        {/* Montado só com o drawer aberto: cada abertura nasce limpa e relê o servidor (a base do compare-and-set). */}
        {open && (
          <RegrasConteudo onFechar={requestClose} onSalvou={fechar} onDirtyChange={setDirty} />
        )}
        <UnsavedChangesGuard confirm={confirm} message="Há alterações não salvas nas regras." />
      </SheetContent>
    </Sheet>
  );
}
