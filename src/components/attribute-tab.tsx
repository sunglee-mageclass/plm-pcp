import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, Pencil, Trash2, Check, X, Loader2, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { normalizarSigla } from "@/lib/sku-montar";
import {
  MSG_CODIGO_SKU_ESGOTADO,
  encontrarConflitoCodigoSku,
  proximoCodigoSku2,
  textoCodigoSkuDuplicado,
  validarCodigoSku2,
  type OrigemCodigoSku,
} from "@/lib/codigo-sku-auto";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { MobileActionBar } from "@/components/shared/MobileActionBar";
import { useReadOnly } from "@/components/RequirePermission";
import { useSort, SortHead } from "@/components/shared/sort";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/hooks/useAuth";
import { useUnsavedGuard, UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { InfoHover } from "@/components/shared/InfoHover";
import { ExtraToggleCell, ExtraToggleField } from "@/components/attribute-extra-toggle";
import {
  algumToggleLigado,
  payloadExtraToggles,
  rotulosTogglesLigados,
  togglesDaLinha,
  togglesMudaram,
  togglesPadrao,
  type ExtraToggle,
  type ExtraTogglesEstado,
} from "@/lib/attribute-extra-toggles";

export type { ExtraToggle };

export type UsageRef = { table: string; column: string };

export type ExtraSelect = {
  field: string; // column on this table
  label: string;
  from: string; // table to load options
  optionLabel: string; // column to display
  // PostgREST select das opções (default: `id, ${optionLabel}`). Use p/ trazer um
  // embed do avô e compor o rótulo (ex.: "Grupo › Categoria").
  optionSelect?: string;
  // Compõe o texto exibido de cada opção (default: row[optionLabel]).
  optionLabelFn?: (row: Record<string, any>) => string;
  required?: boolean;
};

export type AttributeTabConfig = {
  table: string;
  nameField: string; // column treated as the "name"
  singular: string; // for messages: "cor", "ano"
  plural: string; // for headers
  usage: UsageRef[];
  extra?: ExtraSelect;
  /** Renderiza a coluna/campo `extra` ANTES do Nome (lista E dialog de criação). Opt-in por atributo. */
  extraFirst?: boolean;
  /** Campo numérico opcional, editável inline (ex.: SLA de oficina em dias, markup). */
  extraNumber?: { field: string; label: string; placeholder?: string; step?: string };
  /** Campo de TEXTO curto opcional por linha (ex.: "Sigla SKU" da cor — F3.5a). Vazio grava NULL (ou auto-gera se `autoCodigo2`);
   *  o servidor pode normalizar no salvar (gatilho) — a lista relê depois de gravar e mostra o valor final. */
  extraText?: {
    field: string;
    label: string;
    placeholder?: string;
    maxLength?: number;
    hint?: string;
    /** Código SKU automático de 2 caracteres (00..99 → A0..Z9 → AA..ZZ → 0A..9Z): gera no servidor quando vazio ao criar e exige <= 2 chars quando criado/alterado (legado > 2 chars preservado ao editar outros campos). */
    autoCodigo2?: boolean;
    /** Exige unicidade na loja com alerta imediato e bloqueio ao salvar mostrando qual registro já usa o código. */
    unicoNaLoja?: boolean;
    /** Origem usada na mensagem de conflito ("cores" | "cores_apelido" | "empresas"). */
    origemCodigoSku?: OrigemCodigoSku;
  };
  // Campo enum (select de opções fixas) por linha — ex.: etapa "Até costura"/"Pós costura", tonalidade "Claro"/"Médio"/"Escuro".
  // `requiredOnCreate`: exige escolha explícita ao criar (sem default) e permite manter NULL em registros antigos na edição.
  extraEnum?: { field: string; label: string; options: { value: string; label: string }[]; requiredOnCreate?: boolean };
  fixedFilter?: { field: string; value: string };
  /** Nomes fixos do sistema (case-insensitive) que NÃO podem ser editados/excluídos. */
  protectedNames?: string[];
  /** Coluna booleana por linha que marca item FIXO do sistema (ex.: `fixa`) — badge "fixo",
   *  sem renomear/excluir; o toggle (`toggleField`) continua disponível. Soma-se a protectedNames. */
  protectedFlagField?: string;
  /** Coluna booleana; quando true, esconde SÓ a lixeira e tira da exclusão em massa — o
   *  Nome continua editável (diferente de protectedFlagField, que também trava o nome). */
  noDeleteFlagField?: string;
  /** Conjunto FIXO (ex.: os 12 meses): não dá pra criar nem excluir, só renomear. */
  fixed?: boolean;
  /** Coluna de ordenação da lista e dos dropdowns (ex.: "ordem"). Default: nameField. */
  orderField?: string;
  /** Toggle booleano por linha (soft-hide). Coluna `field` bool NOT NULL. Ex.: ativo. */
  toggleField?: { field: string; label: string; hint?: string };
  /** Switches EXTRAS por linha (booleana NOT NULL DEFAULT false — ex.: "Exige peça teste", R9). Aparecem como coluna da tabela
   *  (Switch inline na linha em edição, selo na leitura), no Sheet mobile e no Dialog "Novo" (padrão DESLIGADO); o insert/update
   *  manda o campo. Lógica pura em `@/lib/attribute-extra-toggles`. */
  extraToggles?: ExtraToggle[];
};

type Row = Record<string, any>;

export function AttributeTab({
  config,
  onChanged,
  onFilteredCount,
  readOnly: readOnlyProp,
}: {
  config: AttributeTabConfig;
  /** Chamado após criar/editar/excluir, p/ o pai atualizar contadores próprios. */
  onChanged?: () => void;
  /** Reporta a contagem FILTRADA (após busca) — o cabeçalho mostra "X de Y itens". */
  onFilteredCount?: (n: number) => void;
  /** Somente-leitura por PERMISSÃO do atributo (section). OR com o readOnly da PÁGINA (contexto). */
  readOnly?: boolean;
}) {
  const qc = useQueryClient();
  const pageReadOnly = useReadOnly();
  // A permissão por ATRIBUTO (section) é a fonte de verdade quando o pai a informa (`readOnlyProp`
  // != undefined) — NÃO fazer OR com o `useReadOnly()` da página, senão o contexto readOnly da
  // PÁGINA (editor-da-página ausente) travaria um atributo que a SECTION liberou (o intent da
  // feature é "liberar só editar Linha" independente do editor-da-página). Sem a prop (usos legados
  // do AttributeTab fora de Atributos), cai no contexto da página como antes.
  const readOnly = readOnlyProp !== undefined ? readOnlyProp : pageReadOnly;
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newExtra, setNewExtra] = useState<string>("");
  const [newExtraNum, setNewExtraNum] = useState<string>("");
  const [newExtraText, setNewExtraText] = useState<string>("");
  const [newEnum, setNewEnum] = useState<string>("");
  const [newToggles, setNewToggles] = useState<ExtraTogglesEstado>(() => togglesPadrao(config.extraToggles));
  const { isAdmin } = useAuth(); // exclusão em massa é só p/ admin+ (tenant_admin ou super_admin)
  // Conjunto fixo (meses): sem criar/excluir/seleção em massa — só renomear.
  const showCheck = isAdmin && !config.fixed;
  const colCount = 2 + (showCheck ? 1 : 0) + (config.extra ? 1 : 0) + (config.extraNumber ? 1 : 0) + (config.extraText ? 1 : 0) + (config.extraEnum ? 1 : 0) + (config.toggleField ? 1 : 0) + (config.extraToggles?.length ?? 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  // Edição inline unificada do DESKTOP: o lápis liga a linha inteira (Nome + extra +
  // extraNumber + extraText + extraEnum + toggle) num único rascunho local — espelha os states do
  // Sheet mobile (sheetExtra/sheetNum/sheetText/sheetEnum/sheetAtivo), só que renderizado na td
  // em vez de num Sheet. Nada salva sem clicar ✓ (save atômico único).
  const [editExtra, setEditExtra] = useState("");
  const [editNum, setEditNum] = useState("");
  const [editText, setEditText] = useState("");
  const [editEnum, setEditEnum] = useState("");
  const [editAtivo, setEditAtivo] = useState(true);
  const [editToggles, setEditToggles] = useState<ExtraTogglesEstado>({});
  const [deleteRow, setDeleteRow] = useState<Row | null>(null);
  const [deleteUsage, setDeleteUsage] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set()); // seleção p/ exclusão em massa
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Guarda de alterações não salvas no diálogo "Novo …"
  const createDirty = createOpen && (newName !== "" || newExtra !== "" || newExtraNum !== "" || newExtraText !== "" || newEnum !== "" || algumToggleLigado(config.extraToggles, newToggles));
  const { requestClose: requestCreateClose, confirm: createConfirm } = useUnsavedGuard({
    dirty: createDirty,
    onClose: () => setCreateOpen(false),
  });

  const listKey = ["attr", config.table, config.fixedFilter?.value ?? ""];

  // Itens fixos do sistema (ex.: Corte/Oficina) — não podem ser renomeados nem
  // excluídos (renomear "Oficina" quebraria a detecção ILIKE 'oficina', e a loja
  // ficaria sem o processo). Espelha os tipos fixos do cadastro de colaboradores.
  const protectedSet = useMemo(
    () => new Set((config.protectedNames ?? []).map((n) => n.toLowerCase())),
    [config.protectedNames],
  );
  const isProtected = (row: Row) =>
    protectedSet.has(String(row[config.nameField] ?? "").toLowerCase()) ||
    (!!config.protectedFlagField && row[config.protectedFlagField] === true);

  // Bloqueia SÓ a exclusão (não o rename). isProtected() ⊇ implica no-delete também
  // (fixa não renomeia nem exclui); noDelete é o caso mais fraco (só não exclui).
  const isNoDelete = (row: Row) =>
    isProtected(row) ||
    (!!config.noDeleteFlagField && row[config.noDeleteFlagField] === true);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: listKey,
    queryFn: async () => {
      let q = supabase.from(config.table as any).select("*").order(config.orderField ?? config.nameField);
      if (config.fixedFilter) {
        q = q.eq(config.fixedFilter.field, config.fixedFilter.value);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const extraLabel = (row: Row) =>
    config.extra?.optionLabelFn ? config.extra.optionLabelFn(row) : row[config.extra!.optionLabel];

  const { data: extraOptions = [] } = useQuery({
    queryKey: ["attr-extra", config.extra?.from, config.extra?.optionSelect ?? ""],
    enabled: !!config.extra,
    queryFn: async () => {
      const { data, error } = await supabase
        .from(config.extra!.from as any)
        .select(config.extra!.optionSelect ?? `id, ${config.extra!.optionLabel}`)
        .order(config.extra!.optionLabel);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const extraMap = useMemo(() => {
    const m = new Map<string, string>();
    extraOptions.forEach((o) => m.set(o.id, extraLabel(o)));
    return m;
  }, [extraOptions, config.extra]);

  const enumLabel = (row: Row): string | null => {
    if (!config.extraEnum) return null;
    const raw = row[config.extraEnum.field];
    if (config.extraEnum.requiredOnCreate) {
      if (!raw) return null;
      return config.extraEnum.options.find((o) => o.value === String(raw))?.label ?? null;
    }
    return (
      config.extraEnum.options.find(
        (o) => o.value === String(raw ?? config.extraEnum!.options[0].value),
      )?.label ?? null
    );
  };

  const normBusca = (v: string) =>
    v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  const filtered = useMemo(() => {
    const s = normBusca(search.trim());
    if (!s) return rows;
    return rows.filter((r) => {
      if (normBusca(String(r[config.nameField] ?? "")).includes(s)) return true;
      if (config.extraText && normBusca(String(r[config.extraText.field] ?? "")).includes(s)) return true;
      const eLabel = enumLabel(r);
      if (eLabel && normBusca(eLabel).includes(s)) return true;
      return false;
    });
  }, [rows, search, config.nameField, config.extraText, config.extraEnum]);

  const proxCodigoAuto = useMemo(() => {
    if (!config.extraText?.autoCodigo2) return null;
    return proximoCodigoSku2(rows.map((r) => r[config.extraText!.field]));
  }, [rows, config.extraText]);

  const validarExtraText = (
    valorBruto: string,
    rowAtual: Row | null,
  ): { ok: true; normalizado: string | null; mudou: boolean } | { ok: false; erro: string } => {
    if (!config.extraText) return { ok: true, normalizado: null, mudou: false };
    const ehCodigoSku = !!(config.extraText.autoCodigo2 || config.extraText.unicoNaLoja);
    const norm = ehCodigoSku
      ? normalizarSigla(valorBruto)
      : valorBruto.trim() === ""
        ? null
        : valorBruto;
    const origBruto = rowAtual ? rowAtual[config.extraText.field] : null;
    const origNorm = ehCodigoSku
      ? normalizarSigla(origBruto == null ? null : String(origBruto))
      : (origBruto ?? null);
    const mudou = rowAtual === null || norm !== origNorm;

    // Preserva legado (ex.: 3 chars ou duplicata pré-existente) quando o usuário edita outros campos sem mudar o código.
    if (!mudou) return { ok: true, normalizado: origNorm, mudou: false };

    if (config.extraText.autoCodigo2 && norm !== null) {
      const valid = validarCodigoSku2(norm);
      if (!valid.ok) return { ok: false, erro: valid.erro };
    }

    if (config.extraText.unicoNaLoja && norm !== null) {
      const itens = rows.map((r) => ({
        id: String(r.id),
        nome: String(r[config.nameField] ?? ""),
        sigla_sku: r[config.extraText!.field] == null ? null : String(r[config.extraText!.field]),
      }));
      const conflito = encontrarConflitoCodigoSku(itens, norm, rowAtual ? String(rowAtual.id) : null);
      if (conflito) {
        return {
          ok: false,
          erro: textoCodigoSkuDuplicado(norm, conflito.nome, config.extraText.origemCodigoSku ?? null),
        };
      }
    }

    return { ok: true, normalizado: norm, mudou: true };
  };

  // Reporta a contagem filtrada ao pai (cabeçalho "X de Y itens"). Ref p/ não depender
  // da identidade da callback (evita re-disparo a cada render).
  const onFilteredCountRef = useRef(onFilteredCount);
  onFilteredCountRef.current = onFilteredCount;
  useEffect(() => {
    onFilteredCountRef.current?.(filtered.length);
  }, [filtered.length]);

  // Ordenação clicável: por Nome e pelos campos extra/extraNumber quando existirem.
  // A coluna "extra" exibe o rótulo mapeado (extraMap), então ordena por esse valor cru.
  const sortAccessors = useMemo(() => {
    const acc: Record<string, (row: Row) => unknown> = {};
    if (config.extra) {
      const field = config.extra.field;
      acc[field] = (row) => (row[field] ? extraMap.get(row[field]) ?? "" : "");
    }
    if (config.extraEnum) {
      const field = config.extraEnum.field;
      acc[field] = (row) => enumLabel(row) ?? "";
    }
    return acc;
  }, [config.extra, extraMap, config.extraEnum]);

  const sortState = useSort(filtered, { key: config.nameField, accessors: sortAccessors });
  // Conjunto fixo (meses): ordem cronológica estável pela coluna `orderField`, ignorando o
  // clique de ordenação — a listagem tem que sair sempre na ordem certa.
  const sorted = config.fixed && config.orderField
    ? [...filtered].sort((a, b) => Number(a[config.orderField!] ?? 0) - Number(b[config.orderField!] ?? 0))
    : sortState.sorted;

  const createMut = useMutation({
    mutationFn: async () => {
      const v = newName.trim();
      if (!v) throw new Error("Preencha o nome.");
      const payload: Row = { [config.nameField]: v };
      if (config.extra) {
        if (config.extra.required && !newExtra) {
          throw new Error(`Selecione ${config.extra.label}.`);
        }
        payload[config.extra.field] = newExtra || null;
      }
      if (config.extraNumber) {
        const n = newExtraNum.trim().replace(",", ".");
        const num = n === "" ? null : Number(n);
        if (num !== null && num < 0) throw new Error("O valor não pode ser negativo.");
        payload[config.extraNumber.field] = num;
      }
      // Só manda a coluna quando há valor: sem valor, Cor apelido auto-gera no servidor (e Cor base fica NULL).
      if (config.extraText) {
        const res = validarExtraText(newExtraText, null);
        if (!res.ok) throw new Error(res.erro);
        if (config.extraText.autoCodigo2 && res.normalizado === null && proxCodigoAuto === null) {
          throw new Error(MSG_CODIGO_SKU_ESGOTADO);
        }
        if (res.normalizado !== null) payload[config.extraText.field] = res.normalizado;
      }
      if (config.extraEnum) {
        if (config.extraEnum.requiredOnCreate) {
          if (!newEnum) throw new Error(`Selecione ${config.extraEnum.label} (obrigatório).`);
          payload[config.extraEnum.field] = newEnum;
        } else {
          payload[config.extraEnum.field] = newEnum || config.extraEnum.options[0].value;
        }
      }
      // Switches extras (R9): SEMPRE manda o valor (padrão desligado) — o "Novo" nunca depende do DEFAULT do banco.
      Object.assign(payload, payloadExtraToggles(config.extraToggles, newToggles));
      if (config.fixedFilter) {
        payload[config.fixedFilter.field] = config.fixedFilter.value;
      }
      // Semeia a ordem (senão cai no default 0 e a lista fica não-determinística):
      // próxima = maior ordem do tenant + 1.
      if (config.orderField) {
        const next = rows.reduce((mx, r) => Math.max(mx, Number(r[config.orderField!] ?? 0)), -1) + 1;
        payload[config.orderField] = next;
      }
      const { error } = await supabase.from(config.table as any).insert(payload);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`${config.singular} criado.`);
      setCreateOpen(false);
      setNewName("");
      setNewExtra("");
      setNewExtraNum("");
      setNewExtraText("");
      setNewEnum("");
      setNewToggles(togglesPadrao(config.extraToggles));
      qc.invalidateQueries({ queryKey: listKey });
      onChanged?.();
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao criar.")),
  });

  // Save atômico da linha (DESKTOP) — o lápis liga a edição da linha inteira; ✓ grava
  // Nome + extra + extraNumber + extraText + extraEnum + toggle NUM SÓ UPDATE. Substitui as antigas
  // updateExtraMut/updateExtraNumMut/updateEnumMut/updateToggleMut (salvavam no ato a
  // cada mudança direta na linha em modo leitura — removidas; nada mais as chama, e
  // grep confirmou que não há uso fora deste arquivo). Espelha `sheetSaveMut` (mobile).
  const updateRowMut = useMutation({
    mutationFn: async (row: Row) => {
      // Fixa (isProtected): Nome fica travado — mesmo que o rascunho local tenha
      // divergido por algum motivo, o payload manda sempre o nome ORIGINAL da linha
      // (nunca renomeia uma fixa). Não-fixa: comportamento de sempre (rascunho editável).
      const v = isProtected(row) ? String(row[config.nameField] ?? "").trim() : editValue.trim();
      if (!v) throw new Error("Preencha o nome.");
      const payload: Row = { [config.nameField]: v };
      if (config.extra) {
        if (config.extra.required && !editExtra) throw new Error(`Selecione ${config.extra.label}.`);
        payload[config.extra.field] = editExtra || null;
      }
      if (config.extraNumber) {
        const n = editNum.trim().replace(",", ".");
        const num = n === "" ? null : Number(n);
        if (num !== null && num < 0) throw new Error("O valor não pode ser negativo.");
        payload[config.extraNumber.field] = num;
      }
      if (config.extraText) {
        // Só manda a coluna se MUDOU (preserva legado de 3+ chars ou duplicata antiga quando edita outro campo).
        const res = validarExtraText(editText, row);
        if (!res.ok) throw new Error(res.erro);
        if (res.mudou) payload[config.extraText.field] = res.normalizado;
      }
      if (config.extraEnum) {
        if (config.extraEnum.requiredOnCreate) {
          const orig = row[config.extraEnum.field] ?? "";
          if (editEnum) payload[config.extraEnum.field] = editEnum;
          else if (orig) throw new Error(`Selecione ${config.extraEnum.label} (obrigatório).`);
        } else {
          payload[config.extraEnum.field] = editEnum || config.extraEnum.options[0].value;
        }
      }
      if (config.toggleField) payload[config.toggleField.field] = editAtivo;
      Object.assign(payload, payloadExtraToggles(config.extraToggles, editToggles));
      const { data, error } = await supabase.from(config.table as any).update(payload).eq("id", row.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Sem permissão para editar este item.");
    },
    onSuccess: () => {
      toast.success("Atualizado.");
      setEditingId(null);
      qc.invalidateQueries({ queryKey: listKey });
      onChanged?.();
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao atualizar.")),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from(config.table as any).delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Sem permissão para excluir este item.");
    },
    onSuccess: () => {
      toast.success("Excluído.");
      setDeleteRow(null);
      setDeleteUsage(null);
      qc.invalidateQueries({ queryKey: listKey });
      onChanged?.();
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao excluir.")),
  });

  const startDelete = async (row: Row) => {
    setDeleteRow(row);
    setDeleteUsage(null);
    let total = 0;
    for (const ref of config.usage) {
      const { count, error } = await supabase
        .from(ref.table as any)
        .select("*", { count: "exact", head: true })
        .eq(ref.column, row.id);
      // Não conseguiu verificar (tabela/rede) → trata como "em uso" p/ não apagar às cegas.
      total += error ? 1 : (count ?? 0);
    }
    setDeleteUsage(total);
  };

  // Exclusão em MASSA: só linhas não-protegidas; pula as em uso (conta config.usage) e reporta.
  const selectableIds = useMemo(
    () => sorted.filter((r) => !isNoDelete(r)).map((r) => r.id),
    [sorted, protectedSet, config.protectedFlagField, config.noDeleteFlagField],
  );
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectableIds));
  const toggleOne = (id: string) =>
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const bulkDelete = async () => {
    setBulkBusy(true);
    let ok = 0, emUso = 0;
    for (const id of Array.from(selected)) {
      let usage = 0;
      for (const ref of config.usage) {
        const { count, error } = await supabase.from(ref.table as any).select("*", { count: "exact", head: true }).eq(ref.column, id);
        usage += error ? 1 : (count ?? 0);
      }
      if (usage > 0) { emUso++; continue; }
      // .select() p/ saber se realmente apagou: 0 linhas = RLS bloqueou (sem erro).
      const { data, error } = await supabase.from(config.table as any).delete().eq("id", id).select("id");
      if (error || !data?.length) { emUso++; continue; }
      ok++;
    }
    setBulkBusy(false);
    setBulkOpen(false);
    setSelected(new Set());
    qc.invalidateQueries({ queryKey: listKey });
    onChanged?.();
    if (ok > 0) toast.success(`${ok} excluído(s).${emUso > 0 ? ` ${emUso} em uso (não excluído(s)).` : ""}`);
    else toast.error(`Nenhum excluído${emUso > 0 ? ` — ${emUso} em uso` : ""}.`);
  };

  const startEdit = (row: Row) => {
    setEditingId(row.id);
    setEditValue(String(row[config.nameField] ?? ""));
    setEditExtra(config.extra ? (row[config.extra.field] ?? "") : "");
    setEditNum(config.extraNumber && row[config.extraNumber.field] != null ? String(row[config.extraNumber.field]) : "");
    setEditText(config.extraText ? String(row[config.extraText.field] ?? "") : "");
    setEditEnum(
      config.extraEnum
        ? config.extraEnum.requiredOnCreate
          ? String(row[config.extraEnum.field] ?? "")
          : String(row[config.extraEnum.field] ?? config.extraEnum.options[0].value)
        : "",
    );
    setEditAtivo(config.toggleField ? row[config.toggleField.field] !== false : true);
    setEditToggles(togglesDaLinha(config.extraToggles, row));
  };

  // Sheet de edição mobile (lápis do card): TODOS os campos editáveis num único
  // formulário, save = 1 UPDATE atômico (desktop continua com edição inline por campo).
  const [sheetRow, setSheetRow] = useState<Row | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [sheetExtra, setSheetExtra] = useState("");
  const [sheetNum, setSheetNum] = useState("");
  const [sheetText, setSheetText] = useState("");
  const [sheetEnum, setSheetEnum] = useState("");
  const [sheetAtivo, setSheetAtivo] = useState(true);
  const [sheetToggles, setSheetToggles] = useState<ExtraTogglesEstado>({});
  const openEditSheet = (row: Row) => {
    setSheetRow(row);
    setSheetName(String(row[config.nameField] ?? ""));
    setSheetExtra(config.extra ? (row[config.extra.field] ?? "") : "");
    setSheetNum(config.extraNumber && row[config.extraNumber.field] != null ? String(row[config.extraNumber.field]) : "");
    setSheetText(config.extraText ? String(row[config.extraText.field] ?? "") : "");
    setSheetEnum(
      config.extraEnum
        ? config.extraEnum.requiredOnCreate
          ? String(row[config.extraEnum.field] ?? "")
          : String(row[config.extraEnum.field] ?? config.extraEnum.options[0].value)
        : "",
    );
    setSheetAtivo(config.toggleField ? row[config.toggleField.field] !== false : true);
    setSheetToggles(togglesDaLinha(config.extraToggles, row));
  };

  const sheetDirty = !!sheetRow && (
    sheetName !== String(sheetRow[config.nameField] ?? "") ||
    (!!config.extra && (sheetExtra || "") !== (sheetRow[config.extra.field] ?? "")) ||
    (!!config.extraNumber && sheetNum !== (sheetRow[config.extraNumber.field] != null ? String(sheetRow[config.extraNumber.field]) : "")) ||
    (!!config.extraText && sheetText !== String(sheetRow[config.extraText.field] ?? "")) ||
    (!!config.extraEnum && sheetEnum !== String(sheetRow[config.extraEnum.field] ?? (config.extraEnum.requiredOnCreate ? "" : config.extraEnum.options[0].value))) ||
    (!!config.toggleField && sheetAtivo !== (sheetRow[config.toggleField.field] !== false)) ||
    togglesMudaram(config.extraToggles, sheetToggles, sheetRow)
  );
  const { requestClose: requestSheetClose, confirm: sheetConfirm } = useUnsavedGuard({
    dirty: sheetDirty,
    onClose: () => setSheetRow(null),
  });

  const sheetSaveMut = useMutation({
    mutationFn: async () => {
      if (!sheetRow) return;
      // Fixa (isProtected): Nome fica travado — o payload manda sempre o nome ORIGINAL
      // da linha (nunca renomeia uma fixa), mesma defesa do updateRowMut (desktop).
      const v = isProtected(sheetRow) ? String(sheetRow[config.nameField] ?? "").trim() : sheetName.trim();
      if (!v) throw new Error("Preencha o nome.");
      const payload: Row = { [config.nameField]: v };
      if (config.extra) {
        if (config.extra.required && !sheetExtra) throw new Error(`Selecione ${config.extra.label}.`);
        payload[config.extra.field] = sheetExtra || null;
      }
      if (config.extraNumber) {
        const n = sheetNum.trim().replace(",", ".");
        const num = n === "" ? null : Number(n);
        if (num !== null && num < 0) throw new Error("O valor não pode ser negativo.");
        payload[config.extraNumber.field] = num;
      }
      if (config.extraText) {
        const res = validarExtraText(sheetText, sheetRow);
        if (!res.ok) throw new Error(res.erro);
        if (res.mudou) payload[config.extraText.field] = res.normalizado;
      }
      if (config.extraEnum) {
        if (config.extraEnum.requiredOnCreate) {
          const orig = sheetRow[config.extraEnum.field] ?? "";
          if (sheetEnum) payload[config.extraEnum.field] = sheetEnum;
          else if (orig) throw new Error(`Selecione ${config.extraEnum.label} (obrigatório).`);
        } else {
          payload[config.extraEnum.field] = sheetEnum || config.extraEnum.options[0].value;
        }
      }
      if (config.toggleField) payload[config.toggleField.field] = sheetAtivo;
      Object.assign(payload, payloadExtraToggles(config.extraToggles, sheetToggles));
      const { data, error } = await supabase.from(config.table as any).update(payload).eq("id", sheetRow.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Sem permissão para editar este item.");
    },
    onSuccess: () => {
      toast.success("Atualizado.");
      setSheetRow(null);
      qc.invalidateQueries({ queryKey: listKey });
      onChanged?.();
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao atualizar.")),
  });

  const createExtraTextErro = useMemo(() => {
    if (!config.extraText || !createOpen) return null;
    const res = validarExtraText(newExtraText, null);
    return res.ok ? null : res.erro;
  }, [config.extraText, createOpen, newExtraText, rows]);

  const editingRowObj = useMemo(
    () => (editingId ? rows.find((r) => r.id === editingId) ?? null : null),
    [editingId, rows],
  );
  const editExtraTextErro = useMemo(() => {
    if (!config.extraText || !editingRowObj) return null;
    const res = validarExtraText(editText, editingRowObj);
    return res.ok ? null : res.erro;
  }, [config.extraText, editingRowObj, editText, rows]);

  const sheetExtraTextErro = useMemo(() => {
    if (!config.extraText || !sheetRow) return null;
    const res = validarExtraText(sheetText, sheetRow);
    return res.ok ? null : res.erro;
  }, [config.extraText, sheetRow, sheetText, rows]);

  // Campo `extra` do dialog "Novo" — hoisted p/ poder ser renderizado antes OU depois
  // do Nome conforme `config.extraFirst` (mesmo conteúdo, só muda a posição).
  const extraField = config.extra && (
    <div className="space-y-1.5">
      <Label>
        {config.extra.label}
        {config.extra.required && <span className="text-destructive"> *</span>}
      </Label>
      <Select value={newExtra} onValueChange={setNewExtra}>
        <SelectTrigger>
          <SelectValue placeholder={`Selecione ${config.extra.label.toLowerCase()}…`} />
        </SelectTrigger>
        <SelectContent>
          {extraOptions.map((opt) => (
            <SelectItem key={opt.id} value={opt.id}>
              {extraLabel(opt)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  // Mesmo campo `extra`, versão do Sheet de edição mobile (sheetExtra/setSheetExtra).
  const sheetExtraField = config.extra && (
    <div className="space-y-1.5">
      <Label>
        {config.extra.label}
        {config.extra.required && <span className="text-destructive"> *</span>}
      </Label>
      <Select value={sheetExtra} onValueChange={setSheetExtra}>
        <SelectTrigger>
          <SelectValue placeholder={`Selecione ${config.extra.label.toLowerCase()}…`} />
        </SelectTrigger>
        <SelectContent>
          {extraOptions.map((opt) => (
            <SelectItem key={opt.id} value={opt.id}>
              {extraLabel(opt)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={`Buscar ${config.plural.toLowerCase()}…`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        {showCheck && selected.size > 0 && !readOnly && (
          <Button variant="destructive" onClick={() => setBulkOpen(true)}>
            <Trash2 className="h-4 w-4 mr-1" /> Excluir ({selected.size})
          </Button>
        )}
        {!config.fixed && (
          <Button className="max-sm:hidden" onClick={() => setCreateOpen(true)} disabled={readOnly}>
            <Plus className="h-4 w-4 mr-1" />
            Novo
          </Button>
        )}
      </div>

      <div className="rounded-lg border">
        <Table className="card-table card-table-atrib">
          <TableHeader>
            <TableRow>
              {showCheck && (
                <TableHead className="w-10">
                  {selectableIds.length > 0 && !readOnly && (
                    <Checkbox checked={allSelected} onCheckedChange={toggleAll} aria-label="Selecionar todos" />
                  )}
                </TableHead>
              )}
              {config.extraFirst && config.extra && (
                <SortHead label={config.extra.label} sortKey={config.extra.field} sortState={sortState} className="w-64" />
              )}
              {config.fixed ? (
                <TableHead>Nome</TableHead>
              ) : (
                <SortHead label="Nome" sortKey={config.nameField} sortState={sortState} />
              )}
              {!config.extraFirst && config.extra && (
                <SortHead label={config.extra.label} sortKey={config.extra.field} sortState={sortState} className="w-64" />
              )}
              {config.extraNumber && (
                <SortHead label={config.extraNumber.label} sortKey={config.extraNumber.field} sortState={sortState} align="left" className="w-32 [&>span]:w-full [&>span]:justify-start [&>span>button]:text-left" />
              )}
              {config.extraText && (
                <SortHead label={config.extraText.label} sortKey={config.extraText.field} sortState={sortState} className="w-32" />
              )}
              {config.extraEnum && (
                <SortHead label={config.extraEnum.label} sortKey={config.extraEnum.field} sortState={sortState} className="w-44" />
              )}
              {config.toggleField && (
                <TableHead className="w-32">{config.toggleField.label}</TableHead>
              )}
              {config.extraToggles?.map((t) => (
                <TableHead key={t.field} className="w-40">
                  <span className="inline-flex items-center gap-1">
                    {t.label}
                    {t.hint && <InfoHover ariaLabel={`O que é "${t.label}"`}>{t.hint}</InfoHover>}
                  </span>
                </TableHead>
              ))}
              <TableHead className="w-32 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell data-label="card" colSpan={colCount} className="text-center py-8 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                  Carregando…
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell data-label="card" colSpan={colCount} className="text-center py-8 text-muted-foreground">
                  Nenhum {config.singular.toLowerCase()} encontrado.
                </TableCell>
              </TableRow>
            ) : (
              sorted.map((row) => {
                const isEditingRow = editingId === row.id;
                // extra: em edição, Select ligado ao rascunho da linha; em leitura, TEXTO
                // fixo (extraMap) — sem dropdown clicável solto na linha (decisão do dono).
                const extraCell = config.extra && (
                  <TableCell className="w-64">
                    {isEditingRow ? (
                      <Select value={editExtra} onValueChange={setEditExtra} disabled={readOnly}>
                        <SelectTrigger className="h-8 w-56">
                          <SelectValue placeholder="—">
                            {editExtra ? extraMap.get(editExtra) ?? "—" : "—"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {extraOptions.map((opt) => (
                            <SelectItem key={opt.id} value={opt.id}>
                              {extraLabel(opt)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-sm">
                        {row[config.extra.field] ? extraMap.get(row[config.extra.field]) ?? "—" : "—"}
                      </span>
                    )}
                  </TableCell>
                );
                // Sublinha do card mobile: Grupo/valores extra concatenados (§ plano 3.4).
                const subParts: string[] = [];
                if (config.extra && row[config.extra.field])
                  subParts.push(extraMap.get(row[config.extra.field]) ?? "—");
                const eLabel = enumLabel(row);
                if (eLabel) subParts.push(eLabel);
                if (config.extraNumber && row[config.extraNumber.field] != null && row[config.extraNumber.field] !== "")
                  subParts.push(`${config.extraNumber.label}: ${String(row[config.extraNumber.field]).replace(".", ",")}`);
                if (config.extraText && row[config.extraText.field])
                  subParts.push(`${config.extraText.label}: ${String(row[config.extraText.field])}`);
                subParts.push(...rotulosTogglesLigados(config.extraToggles, row));
                const sublinha = subParts.join(" · ");
                return (
                <TableRow key={row.id} data-state={selected.has(row.id) ? "selected" : undefined}>
                  {/* MOBILE: card de leitura — .card-table-atrib esconde as demais td; editar = lápis → Sheet.
                      `items-start` + a PRIMEIRA linha (checkbox/nome/ações) com h-11: o checkbox e os
                      botões ficam alinhados com o NOME (não com o centro do card), então não desalinham
                      quando há sublinha (ex.: Cor apelido, via extraText) nem quando não há (ex.: Cores base). A
                      sublinha, quando existe, cai ABAIXO dessa linha. */}
                  <TableCell data-label="card" className="md:hidden">
                    <div className="flex items-start gap-1">
                      {showCheck && (
                        <span
                          className="-ml-2 flex h-11 w-9 shrink-0 items-center justify-center"
                          onClick={() => { if (!isNoDelete(row) && !readOnly) toggleOne(row.id); }}
                        >
                          {!isNoDelete(row) && !readOnly && (
                            <Checkbox
                              checked={selected.has(row.id)}
                              onCheckedChange={() => toggleOne(row.id)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label="Selecionar"
                            />
                          )}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex h-11 items-center gap-2">
                          <span className="truncate text-sm font-semibold">{row[config.nameField]}</span>
                          {isProtected(row) && (
                            <Badge variant="secondary" className="shrink-0 text-[10px]">fixo</Badge>
                          )}
                          {config.toggleField && row[config.toggleField.field] === false && (
                            <Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">Inativo</Badge>
                          )}
                        </div>
                        {/* Sublinha só quando HÁ conteúdo (Grupo/extra/enum) — sem reservar altura vazia
                            (o desalinhamento das listas só-nome vinha do min-h vazio). */}
                        {sublinha && (
                          <div className="line-clamp-2 pb-1 text-xs leading-4 text-muted-foreground">
                            {sublinha}
                          </div>
                        )}
                      </div>
                      <div className="flex h-11 shrink-0 items-center">
                        <Button size="icon" variant="ghost" aria-label="Editar"
                          onClick={() => openEditSheet(row)} disabled={readOnly}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {!isNoDelete(row) && !config.fixed && (
                          <Button size="icon" variant="ghost" aria-label="Excluir"
                            onClick={() => startDelete(row)} disabled={readOnly}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  {showCheck && (
                    <TableCell className="w-10">
                      {!isNoDelete(row) && !readOnly && (
                        <Checkbox checked={selected.has(row.id)} onCheckedChange={() => toggleOne(row.id)} aria-label="Selecionar" />
                      )}
                    </TableCell>
                  )}
                  {config.extraFirst && extraCell}
                  <TableCell>
                    {isEditingRow && isProtected(row) ? (
                      <span className="inline-flex items-center gap-2">
                        {editValue}
                        <Badge variant="secondary" className="text-[10px]">fixo</Badge>
                      </span>
                    ) : isEditingRow ? (
                      <Input
                        autoFocus
                        data-colab-path={`nome:${row.id}`}
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") updateRowMut.mutate(row);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="h-8 max-md:h-11"
                      />
                    ) : isProtected(row) ? (
                      <span className="inline-flex items-center gap-2">
                        {row[config.nameField]}
                        <Badge variant="secondary" className="text-[10px]">fixo</Badge>
                      </span>
                    ) : (
                      <span className="text-sm">{row[config.nameField]}</span>
                    )}
                  </TableCell>
                  {!config.extraFirst && extraCell}
                  {config.extraNumber && (
                    <TableCell className="w-32 text-left">
                      {isEditingRow ? (
                        <Input
                          type="number"
                          data-colab-path={`extraNumber:${row.id}`}
                          inputMode="decimal"
                          min={0}
                          step={config.extraNumber.step ?? "0.5"}
                          value={editNum}
                          onChange={(e) => setEditNum(e.target.value)}
                          placeholder={config.extraNumber.placeholder ?? "—"}
                          disabled={readOnly}
                          className="h-8 w-28"
                        />
                      ) : (
                        <span className="text-sm">
                          {row[config.extraNumber.field] != null && row[config.extraNumber.field] !== ""
                            ? String(row[config.extraNumber.field]).replace(".", ",")
                            : "—"}
                        </span>
                      )}
                    </TableCell>
                  )}
                  {config.extraText && (
                    <TableCell className="w-32">
                      {isEditingRow ? (
                        <div>
                          <Input
                            data-colab-path={`extraText:${row.id}`}
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") updateRowMut.mutate(row);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            placeholder={config.extraText.placeholder ?? "—"}
                            maxLength={config.extraText.maxLength}
                            disabled={readOnly}
                            aria-label={config.extraText.label}
                            aria-invalid={!!editExtraTextErro}
                            className={cn(
                              "h-8 w-28 uppercase max-md:h-11",
                              editExtraTextErro && "border-destructive focus-visible:ring-destructive",
                            )}
                          />
                          {editExtraTextErro && (
                            <p role="alert" className="mt-1 text-xs text-destructive leading-snug max-w-52 whitespace-normal">
                              {editExtraTextErro}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="font-mono text-sm">
                          {row[config.extraText.field] ? String(row[config.extraText.field]) : "—"}
                        </span>
                      )}
                    </TableCell>
                  )}
                  {config.extraEnum && (
                    <TableCell>
                      {isEditingRow ? (
                        <Select value={editEnum} onValueChange={setEditEnum} disabled={readOnly}>
                          <SelectTrigger className="h-8 w-44" data-colab-path={`extraEnum:${row.id}`}>
                            <SelectValue placeholder="—" />
                          </SelectTrigger>
                          <SelectContent>
                            {config.extraEnum.options.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="text-sm">{enumLabel(row) ?? "—"}</span>
                      )}
                    </TableCell>
                  )}
                  {config.toggleField && (
                    <TableCell>
                      {isEditingRow ? (
                        <div className="flex items-center gap-2" title={config.toggleField.hint}>
                          <Switch
                            checked={editAtivo}
                            onCheckedChange={setEditAtivo}
                            aria-label={config.toggleField.label}
                            disabled={readOnly}
                          />
                          <span className="text-xs text-muted-foreground">{editAtivo ? "Ativo" : "Inativo"}</span>
                        </div>
                      ) : (
                        <Badge variant={row[config.toggleField.field] !== false ? "secondary" : "outline"} className="text-[10px] font-normal text-muted-foreground">
                          {row[config.toggleField.field] !== false ? "Ativo" : "Inativo"}
                        </Badge>
                      )}
                    </TableCell>
                  )}
                  {config.extraToggles?.map((t) => (
                    <TableCell key={t.field}>
                      <ExtraToggleCell
                        toggle={t}
                        valor={isEditingRow ? editToggles[t.field] === true : row[t.field] === true}
                        editando={isEditingRow}
                        onChange={(v) => setEditToggles((s) => ({ ...s, [t.field]: v }))}
                        disabled={readOnly}
                      />
                    </TableCell>
                  ))}
                  <TableCell className="text-right">
                    {isEditingRow ? (
                      <>
                        <Button
                          size="iconSm"
                          variant="ghost"
                          onClick={() => updateRowMut.mutate(row)}
                          disabled={updateRowMut.isPending}
                        >
                          <Check className="h-4 w-4 text-green-600" />
                        </Button>
                        <Button size="iconSm" variant="ghost" onClick={() => setEditingId(null)} disabled={updateRowMut.isPending}>
                          <X className="h-4 w-4" />
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button size="iconSm" variant="ghost" onClick={() => startEdit(row)} disabled={readOnly}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {!isNoDelete(row) && !config.fixed && (
                          <Button size="iconSm" variant="ghost" onClick={() => startDelete(row)} disabled={readOnly}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </>
                    )}
                  </TableCell>
                </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create modal */}
      <UnsavedChangesGuard confirm={createConfirm} message="Há dados não salvos no formulário de criação." />
      <Dialog open={createOpen} onOpenChange={(o) => { if (!o) requestCreateClose(); else setCreateOpen(true); }}>
        <DialogContent>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <DialogTitle>Novo {config.singular}</DialogTitle>
              <UnsavedIndicator show={createDirty} className="ml-auto shrink-0" />
            </div>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {config.extraFirst && extraField}
            <div className="space-y-1.5">
              <Label>Nome</Label>
              <Input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") createMut.mutate();
                }}
              />
            </div>
            {!config.extraFirst && extraField}
            {config.extraNumber && (
              <div className="space-y-1.5">
                <Label>{config.extraNumber.label}</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={config.extraNumber.step ?? "0.5"}
                  value={newExtraNum}
                  onChange={(e) => setNewExtraNum(e.target.value)}
                  placeholder={config.extraNumber.placeholder}
                />
              </div>
            )}
            {config.extraText && (
              <div className="space-y-1.5">
                <Label>{config.extraText.label}</Label>
                <Input
                  value={newExtraText}
                  onChange={(e) => setNewExtraText(e.target.value)}
                  placeholder={
                    config.extraText.autoCodigo2
                      ? proxCodigoAuto
                        ? `Automático (${proxCodigoAuto})`
                        : "Automático"
                      : config.extraText.placeholder
                  }
                  maxLength={config.extraText.maxLength}
                  aria-invalid={!!createExtraTextErro}
                  className={cn(
                    "uppercase font-mono",
                    createExtraTextErro && "border-destructive focus-visible:ring-destructive",
                  )}
                />
                {createExtraTextErro ? (
                  <p role="alert" className="text-xs text-destructive">{createExtraTextErro}</p>
                ) : config.extraText.autoCodigo2 && !newExtraText.trim() ? (
                  <p className="text-xs text-muted-foreground">
                    {proxCodigoAuto
                      ? `Deixe vazio para gerar automaticamente (próximo livre: ${proxCodigoAuto}).`
                      : MSG_CODIGO_SKU_ESGOTADO}
                  </p>
                ) : null}
                {config.extraText.hint && <p className="text-xs text-muted-foreground">{config.extraText.hint}</p>}
              </div>
            )}
            {config.extraEnum && (
              <div className="space-y-1.5">
                <Label>
                  {config.extraEnum.label}
                  {config.extraEnum.requiredOnCreate && <span className="text-destructive"> *</span>}
                </Label>
                <Select
                  value={config.extraEnum.requiredOnCreate ? newEnum : newEnum || config.extraEnum.options[0].value}
                  onValueChange={setNewEnum}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={`Selecione ${config.extraEnum.label.toLowerCase()}…`} />
                  </SelectTrigger>
                  <SelectContent>
                    {config.extraEnum.options.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {config.extraToggles?.map((t) => (
              <ExtraToggleField
                key={t.field}
                idPrefix="novo"
                toggle={t}
                valor={newToggles[t.field] === true}
                onChange={(v) => setNewToggles((s) => ({ ...s, [t.field]: v }))}
              />
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={requestCreateClose}>
              <ArrowLeft className="h-4 w-4 mr-1" />Voltar
            </Button>
            <Button onClick={() => createMut.mutate()} disabled={createMut.isPending}>
              {createMut.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sheet de edição mobile (lápis do card de leitura) */}
      {sheetRow && (
        <Sheet open onOpenChange={(o) => { if (!o) requestSheetClose(); }}>
          <SheetContent side="right" size="editor" className="flex flex-col gap-0 p-0 [&>button]:hidden">
            <SheetHeader className="border-b p-4">
              <div className="flex items-center gap-2">
                <SheetTitle>Editar {config.singular}</SheetTitle>
                <UnsavedIndicator show={sheetDirty} className="ml-auto shrink-0" />
              </div>
              <SheetDescription className="sr-only">
                Editar os campos de {config.singular.toLowerCase()}.
              </SheetDescription>
            </SheetHeader>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {config.extraFirst && config.extra && sheetExtraField}
              <div className="space-y-1.5">
                <Label className="inline-flex items-center gap-2">
                  Nome
                  {isProtected(sheetRow) && <Badge variant="secondary" className="text-[10px]">fixo</Badge>}
                </Label>
                <Input
                  autoFocus={!isProtected(sheetRow)}
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  disabled={isProtected(sheetRow)}
                />
              </div>
              {!config.extraFirst && config.extra && sheetExtraField}
              {config.extraNumber && (
                <div className="space-y-1.5">
                  <Label>{config.extraNumber.label}</Label>
                  <Input type="number" inputMode="decimal" min={0} step={config.extraNumber.step ?? "0.5"}
                    value={sheetNum} onChange={(e) => setSheetNum(e.target.value)}
                    placeholder={config.extraNumber.placeholder} />
                </div>
              )}
              {config.extraText && (
                <div className="space-y-1.5">
                  <Label>{config.extraText.label}</Label>
                  <Input
                    value={sheetText}
                    onChange={(e) => setSheetText(e.target.value)}
                    placeholder={config.extraText.placeholder}
                    maxLength={config.extraText.maxLength}
                    aria-invalid={!!sheetExtraTextErro}
                    className={cn(
                      "uppercase font-mono",
                      sheetExtraTextErro && "border-destructive focus-visible:ring-destructive",
                    )}
                  />
                  {sheetExtraTextErro && (
                    <p role="alert" className="text-xs text-destructive">{sheetExtraTextErro}</p>
                  )}
                  {config.extraText.hint && <p className="text-xs text-muted-foreground">{config.extraText.hint}</p>}
                </div>
              )}
              {config.extraEnum && (
                <div className="space-y-1.5">
                  <Label>{config.extraEnum.label}</Label>
                  <Select value={sheetEnum} onValueChange={setSheetEnum}>
                    <SelectTrigger>
                      <SelectValue placeholder={`Selecione ${config.extraEnum.label.toLowerCase()}…`} />
                    </SelectTrigger>
                    <SelectContent>
                      {config.extraEnum.options.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {config.toggleField && (
                <div className="flex items-center gap-2 pt-1" title={config.toggleField.hint}>
                  <Switch checked={sheetAtivo} onCheckedChange={setSheetAtivo} aria-label={config.toggleField.label} />
                  <span className="text-sm">{sheetAtivo ? "Ativo" : "Inativo"}</span>
                </div>
              )}
              {config.extraToggles?.map((t) => (
                <ExtraToggleField
                  key={t.field}
                  idPrefix="sheet"
                  toggle={t}
                  valor={sheetToggles[t.field] === true}
                  onChange={(v) => setSheetToggles((s) => ({ ...s, [t.field]: v }))}
                />
              ))}
            </div>
            <div className="flex items-center gap-2 border-t p-4">
              <Button variant="outline" onClick={requestSheetClose}>
                <ArrowLeft className="h-4 w-4 mr-1" />Voltar
              </Button>
              <Button className="ml-auto" onClick={() => sheetSaveMut.mutate()} disabled={sheetSaveMut.isPending}>
                {sheetSaveMut.isPending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
            <UnsavedChangesGuard confirm={sheetConfirm} message="Há alterações não salvas." />
          </SheetContent>
        </Sheet>
      )}

      {/* Delete confirmation */}
      <AlertDialog
        open={!!deleteRow}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteRow(null);
            setDeleteUsage(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {config.singular}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteUsage === null ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verificando uso…
                </span>
              ) : deleteUsage > 0 ? (
                <>
                  Este item está em uso em <strong>{deleteUsage}</strong> registro(s).
                  Remova os vínculos antes de excluir.
                </>
              ) : (
                <>
                  Tem certeza que deseja excluir <strong>{deleteRow?.[config.nameField]}</strong>?
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleteRow) deleteMut.mutate(deleteRow.id);
              }}
              disabled={deleteUsage === null || (deleteUsage ?? 0) > 0 || deleteMut.isPending}
              variant="destructive"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Exclusão em massa (só admin — ver gate no render da coluna/checkbox). */}
      <AlertDialog open={bulkOpen} onOpenChange={(o) => { if (!o && !bulkBusy) setBulkOpen(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selected.size} selecionado(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Itens EM USO em outros registros são pulados (não excluídos). Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkBusy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); bulkDelete(); }}
              disabled={bulkBusy}
              variant="destructive"
            >
              {bulkBusy ? "Excluindo…" : `Excluir ${selected.size}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Mobile: o "+ Novo" desce pra barra fixa, com o nome do atributo selecionado. */}
      {!config.fixed && (
        <MobileActionBar>
          <Button className="ml-auto" onClick={() => setCreateOpen(true)} disabled={readOnly}>
            <Plus className="h-4 w-4 mr-1" />
            Novo
          </Button>
        </MobileActionBar>
      )}
    </div>
  );
}
