import { Fragment as ReactFragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Save, X, Copy, Plus, Trash2, ArrowUp, ArrowDown, ChevronsUpDown, Layers } from "lucide-react";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { CLASSE_PLACEHOLDER } from "@/lib/placeholder";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { PageActionBar } from "@/components/shared/PageActionBar";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { useSort } from "@/components/shared/sort";
import { useReadOnly } from "@/components/RequirePermission";
import { useUserPref } from "@/hooks/useUiPrefs";
import { contagemPorFaixa, custoAlvo, dentroDoAlvo, faixasOrdenadas } from "@/lib/markup/sugestao";
import {
  mapearCopia, combinacoesASobrescrever, chaveCombinacao,
  mapearMarkupPorLinha, combinacoesComMarkup, type CamposArquitetura,
} from "@/lib/markup/copiar-escopo";
import {
  FAIXAS_PADRAO, escopoPronto, useMatriz, useOpcoesEscopo, useSubcolecoes, buscarMatriz, markupMedio,
  type ComboMatriz, type EscopoSel, type NivelEscopo,
} from "@/components/cadastro/markup/markup-data";
import { FaixaPicker } from "@/components/cadastro/markup/FaixaPicker";
import { MarkupProdutos } from "@/components/cadastro/markup/MarkupProdutos";
import { MarkupConfigTab } from "@/components/cadastro/markup/MarkupConfigTab";

const brl0 = (v: number | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 }));
const mult = (v: number | null) => (v == null ? "—" : `${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`);

const DIMS_MACRO = ["linha", "grupo", "categoria", "sub1", "cat_tecido"] as const;
const DIMS_MICRO = [...DIMS_MACRO, "sub_tecido"] as const;
const DIM_LABEL: Record<string, string> = {
  linha: "Linha", grupo: "Grupo", categoria: "Categoria", sub1: "Subcategoria",
  cat_tecido: "Cat. tecido", sub_tecido: "Subcat. tecido",
};

// As 6 dimensões empilhadas em 3 COLUNAS-DUPLAS (cima + baixo). O 2º par da 3ª coluna
// (sub_tecido) só aparece no MICRO. Cada coluna tem rótulo próprio e largura fixa (p/ o freeze).
const DIM_PARES: { cima: string; baixo: string; label: string }[] = [
  { cima: "linha", baixo: "grupo", label: "Linha / Grupo" },
  { cima: "categoria", baixo: "sub1", label: "Categoria / Sub 1" },
  { cima: "cat_tecido", baixo: "sub_tecido", label: "Cat. tecido / Sub. tecido" },
];

// -------------------------------------------------------------------------
// Larguras das colunas CONGELADAS (redimensionáveis por arrastar) — Parte A.
// A fonte da verdade é o `w` de cada coluna; o `left` acumulado (leftAcc) deriva daí,
// então recalcular o `w` de uma congelada reposiciona automaticamente as SEGUINTES.
// -------------------------------------------------------------------------
const COL_MIN = 80;
const COL_MAX = 400;
/** Larguras-padrão (px) por chave de coluna congelada — fallback quando não há pref salva. */
const COLS_FRZ_DEFAULT: Record<string, number> = {
  par0: 150, par1: 150, par2: 150, ocasiao: 180, alvo: 96, realizado: 128, markup: 84,
};
// Larguras PADRÃO FIXAS das colunas que ROLAM (não redimensionáveis) — Parte B.
const COL_W_NUM = 110; // Preço mín/máx, Custo-alvo mín/máx
const COL_W_MKMEDIO = 124; // Markup médio (header "Markup médio" + ⇕ não cabe em 110 → invadia a Markup)
const COL_W_FAIXA = 64; // cada faixa

/** `["par0:150",...]` → `{par0:150,...}` (ignora chave/valor inválido; clampa em [MIN,MAX]). */
function parseColWidths(raw: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of raw) {
    const i = item.indexOf(":");
    if (i <= 0) continue;
    const key = item.slice(0, i);
    const n = Number(item.slice(i + 1));
    if (!(n > 0) || !(key in COLS_FRZ_DEFAULT)) continue;
    out[key] = Math.min(COL_MAX, Math.max(COL_MIN, Math.round(n)));
  }
  return out;
}
/** `{par0:150,...}` → `["par0:150",...]` (ordem estável das chaves conhecidas). */
function serializeColWidths(w: Record<string, number>): string[] {
  return Object.keys(COLS_FRZ_DEFAULT)
    .filter((k) => w[k] != null)
    .map((k) => `${k}:${w[k]}`);
}

/** Estado de arquitetura editável por combinação (chave = `chaveCombinacao`). */
type CfgCombo = CamposArquitetura;

/** Lê o nome da dimensão de uma combinação. */
function nomeDim(c: ComboMatriz, d: string): string | null {
  switch (d) {
    case "linha": return c.linha_nome;
    case "grupo": return c.grupo_nome;
    case "categoria": return c.categoria_nome;
    case "sub1": return c.subcategoria1_nome;
    case "cat_tecido": return c.categoria_tecido_nome;
    case "sub_tecido": return c.subcategoria_tecido_nome;
    default: return null;
  }
}

function comboParaCampos(c: ComboMatriz): CfgCombo {
  return {
    markup: c.markup,
    preco_min: c.preco_min,
    preco_max: c.preco_max,
    modelos_alvo: c.modelos_alvo,
    ocasiao: c.ocasiao,
  };
}

/** Campos → payload de combinação do `markup_arquitetura_salvar`. */
function comboPayload(c: ComboMatriz, cfg: CfgCombo) {
  return {
    linha_id: c.linha_id,
    grupo_id: c.grupo_id,
    categoria_id: c.categoria_id,
    subcategoria1_id: c.subcategoria1_id,
    categoria_tecido_id: c.categoria_tecido_id,
    subcategoria_tecido_id: c.subcategoria_tecido_id,
    markup: cfg.markup,
    preco_min: cfg.preco_min,
    preco_max: cfg.preco_max,
    modelos_alvo: cfg.modelos_alvo,
    ocasiao: cfg.ocasiao,
  };
}

type Tab = "matriz" | "config";

export function MarkupMatrizPage({ modoAvancado }: { modoAvancado: boolean }) {
  const qc = useQueryClient();
  const roCtx = useReadOnly();
  const { colecoes, meses, anos } = useOpcoesEscopo();

  // No modo SIMPLES só existe a aba Configurações (markups-base); a matriz (Arquitetura de preço)
  // é escondida. Default no simples = Configurações; no avançado = Arquitetura de preço.
  const [tab, setTab] = useState<Tab>(modoAvancado ? "matriz" : "config");
  const [tabTocado, setTabTocado] = useState(false);
  const escolherTab = useCallback((t: Tab) => { setTabTocado(true); setTab(t); }, []);
  // `modoAvancado` chega async (useMarkupModo cai em "simples" no 1º render). Enquanto a pessoa não
  // escolheu uma aba: simples → Configurações; avançado → Arquitetura de preço (default de hoje).
  // Mesmo depois de escolhida, no simples a aba Arquitetura não existe → cai em Configurações.
  useEffect(() => {
    if (!modoAvancado && tab === "matriz") { setTab("config"); return; }
    if (!tabTocado) setTab(modoAvancado ? "matriz" : "config");
  }, [modoAvancado, tab, tabTocado]);

  // --- escopo ---
  const [nivel, setNivel] = useState<NivelEscopo>("colecao");
  const [colecaoId, setColecaoId] = useState<string | null>(null);
  const [subcolecaoId, setSubcolecaoId] = useState<string | null>(null);
  const [mesId, setMesId] = useState<string | null>(null);
  const [anoId, setAnoId] = useState<string | null>(null);
  const subcolecoes = useSubcolecoes(colecaoId);
  const escopo: EscopoSel = { nivel, colecaoId, subcolecaoId, mesId, anoId };

  const [micro, setMicro] = useState(false);
  const [mostrarOcasiao, setMostrarOcasiao] = useState(false);

  // --- larguras das colunas congeladas (persistidas por usuário no banco) ---
  const [colWidthsRaw, setColWidthsRaw] = useUserPref("ui", "markup", "col-widths", []);
  const colWidths = useMemo(() => parseColWidths(colWidthsRaw), [colWidthsRaw]);
  const setColWidth = useCallback(
    (key: string, w: number) => {
      const next = { ...parseColWidths(colWidthsRaw), [key]: Math.min(COL_MAX, Math.max(COL_MIN, Math.round(w))) };
      setColWidthsRaw(serializeColWidths(next));
    },
    [colWidthsRaw, setColWidthsRaw],
  );

  const DIMS = micro ? DIMS_MICRO : DIMS_MACRO;

  const { data: matriz, isLoading, isError, error, refetch } = useMatriz(escopo, micro);
  const combinacoes = matriz?.combinacoes ?? [];

  // --- edição (tela travada por padrão) ---
  const [editando, setEditando] = useState(false);
  const [cfgMap, setCfgMap] = useState<Record<string, CfgCombo>>({}); // overrides em edição
  const [faixasEdit, setFaixasEdit] = useState<number[] | null>(null); // régua em edição
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});

  // régua de faixas SALVA (do escopo; cai no padrão quando o escopo ainda não tem faixas).
  // É a baseline do dirty: entrar em edição copia ESTA para `faixasEdit`, então ainda não é "mudança".
  const faixasSalvas = useMemo(() => {
    const salvas = matriz?.faixas ?? [];
    return faixasOrdenadas(salvas.length ? salvas : FAIXAS_PADRAO);
  }, [matriz]);

  // régua de faixas efetiva (edição > salvas/padrão)
  const faixas = useMemo(() => {
    if (editando && faixasEdit) return faixasOrdenadas(faixasEdit);
    return faixasSalvas;
  }, [editando, faixasEdit, faixasSalvas]);

  // campos efetivos de uma combinação (override em edição, senão o salvo)
  const cfgDe = useCallback(
    (c: ComboMatriz): CfgCombo => {
      const k = chaveCombinacao(c);
      return cfgMap[k] ?? comboParaCampos(c);
    },
    [cfgMap],
  );

  const bloqueado = !modoAvancado || roCtx;

  // dirty = há overrides de combinação OU a régua FOI de fato alterada (≠ salva). Entrar em
  // edição copia a régua salva para `faixasEdit` (não-nulo), então `faixasEdit != null` sozinho
  // NÃO é mudança — compara-se com a salva (espelha o padrão do MarkupConfigTab, que compara
  // cada rascunho vs o valor salvo).
  const faixasMudou =
    faixasEdit != null && JSON.stringify(faixasOrdenadas(faixasEdit)) !== JSON.stringify(faixasSalvas);
  const dirty = editando && (Object.keys(cfgMap).length > 0 || faixasMudou);

  const setCfg = (c: ComboMatriz, patch: Partial<CfgCombo>) => {
    const k = chaveCombinacao(c);
    setCfgMap((m) => ({ ...m, [k]: { ...(m[k] ?? comboParaCampos(c)), ...patch } }));
  };

  const entrarEdicao = () => {
    if (bloqueado) return;
    setEditando(true);
    setCfgMap({});
    setFaixasEdit(faixas.slice());
  };
  const cancelar = () => {
    setEditando(false);
    setCfgMap({});
    setFaixasEdit(null);
  };

  const salvar = async () => {
    try {
      const combos = combinacoes.map((c) => comboPayload(c, cfgDe(c)));
      const { error } = await (supabase.rpc as any)("markup_arquitetura_salvar", {
        _nivel: nivel,
        _colecao_id: colecaoId,
        _subcolecao_id: subcolecaoId,
        _mes_id: mesId,
        _ano_id: anoId,
        _faixas: faixas,
        _combinacoes: combos,
      });
      if (error) throw error;
      toast.success("Arquitetura de markup salva.");
      setEditando(false);
      setCfgMap({});
      setFaixasEdit(null);
      await qc.invalidateQueries({ queryKey: ["markup-matriz"] });
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível salvar a arquitetura."));
    }
  };

  // --- faixas: add / editar / remover (em edição) ---
  // Dialog de faixa (substitui window.prompt): {editando: valor original | null (= adicionar)}
  const [faixaDlg, setFaixaDlg] = useState<{ original: number | null } | null>(null);
  const [faixaValor, setFaixaValor] = useState<string>("");
  const addFaixa = () => { setFaixaDlg({ original: null }); setFaixaValor(""); };
  const editarFaixa = (v: number) => { setFaixaDlg({ original: v }); setFaixaValor(String(v)); };
  const confirmarFaixa = () => {
    const n = Number(String(faixaValor).replace(",", "."));
    if (!(n > 0)) return;
    setFaixasEdit((f) => {
      const base = (f ?? faixas).filter((x) => faixaDlg?.original == null || x !== faixaDlg.original);
      if (base.includes(n)) return faixasOrdenadas(base); // não duplica
      return faixasOrdenadas([...base, n]);
    });
    setFaixaDlg(null);
  };
  const removerFaixa = (v: number) => setFaixasEdit((f) => (f ?? faixas).filter((x) => x !== v));

  // --- guarda de não-salvo (bloqueia navegação de rota) ---
  const { confirm } = useUnsavedGuard({ dirty: dirty || false, blockNav: true });

  // --- trocar de escopo com rascunho = confirma descarte (reusa o mesmo AlertDialog via state próprio) ---
  const mudarNivel = (n: NivelEscopo) => {
    if (dirty && !window.confirm("Há alterações não salvas. Trocar de escopo vai descartá-las. Continuar?")) return;
    cancelar();
    setNivel(n);
  };

  // =========================================================================
  // "Copiar configurações de…" — rascunho no front (lê o escopo-origem e mapeia por combinação)
  // =========================================================================
  const [copiarAberto, setCopiarAberto] = useState(false);
  const [cpNivel, setCpNivel] = useState<NivelEscopo>("colecao");
  const [cpColecao, setCpColecao] = useState<string | null>(null);
  const [cpSub, setCpSub] = useState<string | null>(null);
  const [cpMes, setCpMes] = useState<string | null>(null);
  const [cpAno, setCpAno] = useState<string | null>(null);
  const cpSubcolecoes = useSubcolecoes(cpColecao);
  const [cpPendente, setCpPendente] = useState<ReadonlyMap<string, CamposArquitetura> | null>(null);
  const [cpAviso, setCpAviso] = useState(0);
  const cpEscopo: EscopoSel = { nivel: cpNivel, colecaoId: cpColecao, subcolecaoId: cpSub, mesId: cpMes, anoId: cpAno };

  const aplicarCopia = (aplicar: ReadonlyMap<string, CamposArquitetura>) => {
    setCfgMap((m) => {
      const next = { ...m };
      for (const c of combinacoes) {
        const k = chaveCombinacao(c);
        const campos = aplicar.get(k);
        if (campos) next[k] = { ...campos };
      }
      return next;
    });
  };

  const copiarDe = async () => {
    if (!escopoPronto(cpEscopo)) {
      toast.error("Escolha o escopo de origem.");
      return;
    }
    try {
      const origem = await buscarMatriz(cpEscopo, micro);
      const r = mapearCopia(origem.combinacoes, combinacoes);
      if (r.afetadas === 0) {
        toast.info("Nenhuma combinação da origem casa com o escopo atual.");
        setCopiarAberto(false);
        return;
      }
      const sobrescreve = combinacoesASobrescrever(combinacoes, r.aplicar);
      if (sobrescreve > 0) {
        setCpPendente(r.aplicar);
        setCpAviso(sobrescreve);
        return; // AlertDialog decide
      }
      aplicarCopia(r.aplicar);
      setCopiarAberto(false);
      toast.success(`Copiado (rascunho — revise e Salve). ${r.afetadas} combinação(ões) preenchida(s).`);
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível ler a arquitetura de origem."));
    }
  };

  const confirmarSobrescrita = () => {
    if (cpPendente) {
      aplicarCopia(cpPendente);
      toast.success("Copiado (rascunho — revise e Salve).");
    }
    setCpPendente(null);
    setCpAviso(0);
    setCopiarAberto(false);
  };

  // =========================================================================
  // "Copiar markup das Configurações" — aplica o markup-BASE de cada Linha (linhas.markup, a
  // mesma fonte da aba Config) na matriz, casando SÓ por Linha. Rascunho: preenche o estado em
  // edição (NÃO grava — revê e Salva), com AlertDialog de aviso quando há markups a sobrescrever.
  // =========================================================================
  const {
    data: linhasBase = [],
    isLoading: linhasLoading,
    isError: linhasErro,
  } = useQuery({
    queryKey: ["markup-config-linhas"], // mesma key do MarkupConfigTab (reaproveita o cache)
    queryFn: async () => {
      const { data, error } = await supabase.from("linhas").select("id, nome, markup").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string; markup: number | null }[];
    },
  });
  // GATE (P-57): não aplicar markup-base enquanto a lista de linhas não carregou / falhou / está
  // vazia — senão o "Copiar markup das Configurações" escreveria sobre dado não-carregado.
  const markupConfigPronto = !linhasLoading && !linhasErro && linhasBase.length > 0;

  const [cpMkAviso, setCpMkAviso] = useState(0); // >0 = AlertDialog de sobrescrita aberto

  const aplicarMarkupPorLinha = () => {
    if (!markupConfigPronto) {
      toast.error(
        linhasErro
          ? "Não foi possível carregar os markups-base das linhas. Tente de novo."
          : "Markups-base das linhas ainda não carregaram.",
      );
      return;
    }
    // destino = combinações com os campos EFETIVOS (override em edição ou salvo)
    const destino = combinacoes.map((c) => ({ ...c, ...cfgDe(c) }));
    const aplicar = mapearMarkupPorLinha(linhasBase, destino);
    if (aplicar.size === 0) {
      toast.info("Nenhuma combinação tem Linha com markup-base definido.");
      return;
    }
    setCfgMap((m) => {
      const next = { ...m };
      for (const c of combinacoes) {
        const k = chaveCombinacao(c);
        const campos = aplicar.get(k);
        if (campos) next[k] = { ...campos };
      }
      return next;
    });
    toast.success(`Markup das Configurações aplicado (rascunho — revise e Salve). ${aplicar.size} combinação(ões).`);
  };

  const copiarMarkupDasConfig = () => {
    if (!markupConfigPronto) {
      toast.error(
        linhasErro
          ? "Não foi possível carregar os markups-base das linhas. Tente de novo."
          : "Markups-base das linhas ainda não carregaram.",
      );
      return;
    }
    const destino = combinacoes.map((c) => ({ ...c, ...cfgDe(c) }));
    const aplicar = mapearMarkupPorLinha(linhasBase, destino);
    if (aplicar.size === 0) {
      toast.info("Nenhuma combinação tem Linha com markup-base definido.");
      return;
    }
    const sobrescreve = combinacoesComMarkup(destino, aplicar);
    if (sobrescreve > 0) {
      setCpMkAviso(sobrescreve);
      return; // AlertDialog decide
    }
    aplicarMarkupPorLinha();
  };

  // =========================================================================
  // render
  // =========================================================================
  const nSalvar = combinacoes.length;

  return (
    <div className="pb-24">
      {/* crumb + título */}
      <div className="mb-1 text-xs text-muted-foreground">Cadastro › <span className="font-semibold text-foreground/70">Markup avançado</span></div>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold tracking-tight">Markup avançado</h1>
        <span className="ml-auto flex items-center gap-2 text-xs">
          <span className="uppercase tracking-wide text-muted-foreground">Modo da loja</span>
          <span className={cn("rounded-full px-2.5 py-1 font-semibold", modoAvancado ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
            {modoAvancado ? "Avançado" : "Simples"}
          </span>
        </span>
      </div>

      {!modoAvancado && (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <b>Modo da loja = Simples.</b> A arquitetura abaixo é de referência; ligue o modo <b>Avançado</b> em Config da Loja
          para ela valer. A tela fica somente leitura.
        </div>
      )}

      {/* tabs — no modo SIMPLES a aba "Arquitetura de preço" (matriz) não aparece */}
      <div className="mb-4 flex gap-1 border-b border-border">
        {(modoAvancado ? (["matriz", "config"] as const) : (["config"] as const)).map((t) => (
          <button
            key={t}
            className={cn(
              "-mb-px border-b-2 px-3.5 py-2 text-sm font-semibold",
              tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            onClick={() => escolherTab(t)}
          >
            {t === "matriz" ? "Arquitetura de preço" : "Configurações (markups-base)"}
          </button>
        ))}
      </div>

      {tab === "config" ? (
        <MarkupConfigTab somenteLeitura={bloqueado} />
      ) : (
        <>
          {/* filtros + ações */}
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <Campo label="Nível de escopo (onde salva)">
              <Select value={nivel} onValueChange={(v) => mudarNivel(v as NivelEscopo)}>
                <SelectTrigger className="h-9 min-w-[220px] text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="colecao">Por Coleção</SelectItem>
                  <SelectItem value="colsub">Por Coleção × Subcoleção</SelectItem>
                  <SelectItem value="mesano">Por Mês × Ano</SelectItem>
                </SelectContent>
              </Select>
            </Campo>

            <Campo label="Coleção" dim={nivel === "mesano"}>
              <SelId value={colecaoId} opts={colecoes} placeholder="Escolha…" onChange={(v) => { setColecaoId(v); setSubcolecaoId(null); }} disabled={nivel === "mesano"} />
            </Campo>
            <Campo label="Subcoleção" dim={nivel !== "colsub"}>
              <SelId value={subcolecaoId} opts={subcolecoes} placeholder={colecaoId ? "Escolha…" : "escolha a coleção"} onChange={setSubcolecaoId} disabled={nivel !== "colsub" || !colecaoId} />
            </Campo>
            <Campo label="Mês" dim={nivel !== "mesano"}>
              <SelId value={mesId} opts={meses} placeholder="Escolha…" onChange={setMesId} disabled={nivel !== "mesano"} />
            </Campo>
            <Campo label="Ano" dim={nivel !== "mesano"}>
              <SelId value={anoId} opts={anos} placeholder="Escolha…" onChange={setAnoId} disabled={nivel !== "mesano"} />
            </Campo>

            <div className="ml-auto flex items-end gap-2">
              <Label className="flex items-center gap-1.5 pb-2 text-xs text-muted-foreground">
                <Checkbox checked={mostrarOcasiao} onCheckedChange={(v) => setMostrarOcasiao(!!v)} /> Mostrar Ocasião
              </Label>
              <div className="flex rounded-full border border-border bg-muted/40 p-0.5">
                {(["macro", "micro"] as const).map((v) => (
                  <button
                    key={v}
                    className={cn("rounded-full px-3 py-1 text-xs font-semibold", (v === "micro") === micro ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
                    onClick={() => setMicro(v === "micro")}
                  >
                    {v === "macro" ? "Macro" : "Micro"}
                  </button>
                ))}
              </div>
              <UnsavedIndicator show={!!dirty} />
              {editando && (
                <Button variant="outline" size="sm" onClick={() => setCopiarAberto(true)}>
                  <Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar configurações de…
                </Button>
              )}
              {editando && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!markupConfigPronto}
                  title={!markupConfigPronto ? "Markups-base das linhas ainda não carregaram" : undefined}
                  onClick={copiarMarkupDasConfig}
                >
                  <Layers className="mr-1.5 h-3.5 w-3.5" /> Copiar markup das Configurações
                </Button>
              )}
              {!editando ? (
                <Button variant="outline" size="sm" disabled={bloqueado} onClick={entrarEdicao}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" /> Editar
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" onClick={cancelar}>
                    <X className="mr-1.5 h-3.5 w-3.5" /> Cancelar
                  </Button>
                  <Button size="sm" disabled={!dirty} onClick={() => void salvar()}>
                    <Save className="mr-1.5 h-3.5 w-3.5" /> Salvar
                  </Button>
                </>
              )}
            </div>
          </div>

          <p className="mb-3 text-xs italic text-muted-foreground">
            {nivel === "colecao" && "Salvando por COLEÇÃO: a arquitetura vale para a coleção inteira."}
            {nivel === "colsub" && "Salvando por COLEÇÃO × SUBCOLEÇÃO: cada subcoleção tem sua própria arquitetura."}
            {nivel === "mesano" && "Salvando por MÊS × ANO: escopo transversal (cruza coleções) por período."}
          </p>

          {/* tabela */}
          {!escopoPronto(escopo) ? (
            <div className="rounded-md border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
              Escolha o escopo acima para ver a arquitetura de preço.
            </div>
          ) : isError ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-6 text-center text-sm">
              <p className="mb-2 text-destructive">{mensagemErro(error, "Não foi possível carregar a matriz.")}</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>Tentar de novo</Button>
            </div>
          ) : isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">Carregando…</div>
          ) : combinacoes.length === 0 ? (
            <div className="rounded-md border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
              Nenhum produto neste escopo.
            </div>
          ) : (
            <MatrizTabela
              dims={DIMS as readonly string[]}
              combinacoes={combinacoes}
              faixas={faixas}
              mostrarOcasiao={mostrarOcasiao}
              editando={editando}
              cfgDe={cfgDe}
              setCfg={setCfg}
              abertos={abertos}
              toggleAberto={(k) => setAbertos((a) => ({ ...a, [k]: !a[k] }))}
              onAddFaixa={addFaixa}
              onEditarFaixa={editarFaixa}
              onRemoverFaixa={removerFaixa}
              colWidths={colWidths}
              onResizeCol={setColWidth}
            />
          )}

          <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span>Células das faixas = quantos modelos têm preço naquela faixa.</span>
            <span className="text-emerald-600 dark:text-emerald-400">Custo-alvo = preço ÷ markup.</span>
            <span>Clique na linha para ver os preços sugeridos.</span>
          </div>

          {editando && (
            <PageActionBar>
              <UnsavedIndicator show={!!dirty} />
              <div className="ml-auto flex gap-2">
                <Button variant="outline" onClick={cancelar}>Cancelar</Button>
                <Button disabled={!dirty} onClick={() => void salvar()}>Salvar ({nSalvar} combinações)</Button>
              </div>
            </PageActionBar>
          )}
        </>
      )}

      <UnsavedChangesGuard confirm={confirm} message="Há alterações não salvas na arquitetura de markup." />

      {/* popover "Copiar configurações de…" */}
      <AlertDialog open={copiarAberto} onOpenChange={(o) => { if (!o) { setCopiarAberto(false); setCpPendente(null); setCpAviso(0); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Copiar configurações de…</AlertDialogTitle>
            <AlertDialogDescription>
              Puxa a arquitetura já salva de outro escopo para o escopo atual (rascunho — você revê e Salva).
              Aplica markup, preço mín/máx, modelos-alvo e ocasião onde a combinação existe aqui.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {cpAviso > 0 ? (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <b>{cpAviso}</b> combinação(ões) deste escopo já têm valores e serão <b>sobrescritas</b> (fica como rascunho — você ainda revisa e Salva). Continuar?
            </div>
          ) : (
            <div className="space-y-3">
              <Campo label="Nível de origem">
                <Select value={cpNivel} onValueChange={(v) => { setCpNivel(v as NivelEscopo); setCpSub(null); }}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="colecao">Por Coleção</SelectItem>
                    <SelectItem value="colsub">Por Coleção × Subcoleção</SelectItem>
                    <SelectItem value="mesano">Por Mês × Ano</SelectItem>
                  </SelectContent>
                </Select>
              </Campo>
              {cpNivel !== "mesano" && (
                <Campo label="Coleção">
                  <SelId value={cpColecao} opts={colecoes} placeholder="Escolha…" onChange={(v) => { setCpColecao(v); setCpSub(null); }} full />
                </Campo>
              )}
              {cpNivel === "colsub" && (
                <Campo label="Subcoleção">
                  <SelId value={cpSub} opts={cpSubcolecoes} placeholder={cpColecao ? "Escolha…" : "escolha a coleção"} onChange={setCpSub} disabled={!cpColecao} full />
                </Campo>
              )}
              {cpNivel === "mesano" && (
                <div className="flex gap-3">
                  <Campo label="Mês"><SelId value={cpMes} opts={meses} placeholder="Escolha…" onChange={setCpMes} full /></Campo>
                  <Campo label="Ano"><SelId value={cpAno} opts={anos} placeholder="Escolha…" onChange={setCpAno} full /></Campo>
                </div>
              )}
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {cpAviso > 0 ? (
              <AlertDialogAction onClick={confirmarSobrescrita}>Sobrescrever</AlertDialogAction>
            ) : (
              <AlertDialogAction onClick={(e) => { e.preventDefault(); void copiarDe(); }}>Copiar</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* AlertDialog "Copiar markup das Configurações" — só quando há markups a sobrescrever */}
      <AlertDialog open={cpMkAviso > 0} onOpenChange={(o) => { if (!o) setCpMkAviso(0); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Copiar markup das Configurações</AlertDialogTitle>
            <AlertDialogDescription>
              Aplica o markup-base de cada Linha (aba Configurações) em TODAS as combinações, casando por Linha.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <b>{cpMkAviso}</b> combinação(ões) já têm markup e serão <b>sobrescritas</b> (fica como rascunho — você ainda revisa e Salva). Continuar?
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setCpMkAviso(0); aplicarMarkupPorLinha(); }}>Sobrescrever</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog de ponto de preço (faixa) — substitui window.prompt; dinheiro via MoneyInput. */}
      <Dialog open={faixaDlg != null} onOpenChange={(o) => { if (!o) setFaixaDlg(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{faixaDlg?.original == null ? "Adicionar ponto de preço" : "Editar ponto de preço"}</DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Valor (R$)</label>
            <MoneyInput
              value={faixaValor}
              onChange={(e) => setFaixaValor(e.target.value)}
              fixedDecimals
              autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") confirmarFaixa(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFaixaDlg(null)}>Cancelar</Button>
            <Button onClick={confirmarFaixa} disabled={!(Number(String(faixaValor).replace(",", ".")) > 0)}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabela da matriz (estilo planilha, colunas congeladas até Markup, linhas com respiro ~44px)
// ---------------------------------------------------------------------------
function MatrizTabela({
  dims, combinacoes, faixas, mostrarOcasiao, editando, cfgDe, setCfg, abertos, toggleAberto,
  onAddFaixa, onEditarFaixa, onRemoverFaixa, colWidths, onResizeCol,
}: {
  dims: readonly string[];
  combinacoes: ComboMatriz[];
  faixas: number[];
  mostrarOcasiao: boolean;
  editando: boolean;
  cfgDe: (c: ComboMatriz) => CfgCombo;
  setCfg: (c: ComboMatriz, patch: Partial<CfgCombo>) => void;
  abertos: Record<string, boolean>;
  toggleAberto: (k: string) => void;
  onAddFaixa: () => void;
  onEditarFaixa: (v: number) => void;
  onRemoverFaixa: (v: number) => void;
  colWidths: Record<string, number>;
  onResizeCol: (key: string, w: number) => void;
}) {
  // Colunas CONGELADAS (3 dims-duplas + Ocasião? + Modelos-alvo + Realizado/meta + Markup): sticky
  // à esquerda. O header é sticky no TOPO (`top-0`). Para o `left` grudar sem sobrepor a coluna
  // seguinte, as congeladas têm LARGURA FIXA e o `left` é a soma estática das larguras anteriores
  // (sem medir no DOM — o cálculo medido sobrepunha). `col-<key>` → largura; `leftDe(key)` → offset.
  // DUAS classes distintas (o bug era usar a mesma p/ tudo):
  // - thFrz/tdFrz: coluna CONGELADA horizontalmente (dims-duplas..Markup) — sticky + left (via frzStyle) + z alto + bg OPACO.
  //   bg opaco (bg-background, não /60) p/ o conteúdo que rola por baixo NÃO transparecer.
  // - thTopo: só o header grudado no TOPO (rola horizontal normal) — sticky top-0, z BAIXO (abaixo das congeladas).
  // z-index: cabeçalho congelado (top+left) > corpo congelado (só left) > cabeçalho que rola (só top) > corpo que rola.
  // TODOS os cabeçalhos têm bg OPACO (não /60) — senão as linhas de dados transparecem sob o header ao rolar VERTICAL.
  const thFrz = "sticky top-0 z-30 bg-background";
  const tdFrz = "sticky z-20 bg-background";
  const thTopo = "sticky top-0 z-10 bg-muted";
  // micro = o conjunto de dims inclui a subcategoria de tecido (o pai passa DIMS_MICRO no micro).
  const micro = dims.includes("sub_tecido");

  // larguras (px) de cada coluna congelada, NA ORDEM. O `w` vem da pref do usuário (colWidths)
  // e cai no padrão quando não há valor salvo — é a FONTE, e o `left` acumulado (leftAcc) deriva
  // dela: mudar o `w` de uma congelada reposiciona automaticamente as SEGUINTES (sem sobrepor).
  const wDe = (key: string) => colWidths[key] ?? COLS_FRZ_DEFAULT[key];
  const colsFrz: { key: string; w: number }[] = [
    { key: "par0", w: wDe("par0") }, { key: "par1", w: wDe("par1") }, { key: "par2", w: wDe("par2") },
    ...(mostrarOcasiao ? [{ key: "ocasiao", w: wDe("ocasiao") }] : []),
    { key: "alvo", w: wDe("alvo") }, { key: "realizado", w: wDe("realizado") }, { key: "markup", w: wDe("markup") },
  ];
  const leftAcc: Record<string, number> = {};
  { let a = 0; for (const c of colsFrz) { leftAcc[c.key] = a; a += c.w; } }
  const frzStyle = (key: string): React.CSSProperties => {
    const col = colsFrz.find((c) => c.key === key);
    return { left: leftAcc[key], width: col?.w, minWidth: col?.w, maxWidth: col?.w };
  };

  // Alça de redimensionamento na borda DIREITA do th congelado (Parte A). Pointer events:
  // pointerdown captura, pointermove calcula o delta sobre a largura inicial, pointerup grava a pref.
  const ResizeHandle = ({ colKey }: { colKey: string }) => (
    <div
      role="separator"
      aria-orientation="vertical"
      title="Arrastar para ajustar a largura"
      className="absolute right-0 top-0 z-40 h-full w-1.5 cursor-col-resize select-none touch-none hover:bg-primary/40"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = wDe(colKey);
        // Listeners no WINDOW (não no <div>): o ResizeHandle é recriado a cada re-render (o
        // onResizeCol muda a largura → re-render → o <div> remonta), o que derrubaria
        // setPointerCapture/listeners presos ao elemento e "soltava" o arraste sozinho.
        // No window o arraste sobrevive aos re-renders até o pointerup.
        const onMove = (ev: PointerEvent) => {
          const w = Math.min(COL_MAX, Math.max(COL_MIN, startW + (ev.clientX - startX)));
          onResizeCol(colKey, w);
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          document.body.style.userSelect = "";
          document.body.style.cursor = "";
        };
        document.body.style.userSelect = "none"; // não seleciona texto durante o arraste
        document.body.style.cursor = "col-resize";
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      }}
    />
  );

  // ---- Ordenação clicável (ERRO 4; reusa `useSort` de @/components/shared/sort) ----
  // Livre: reordena a tabela INTEIRA pela coluna clicada. Estado inicial (sortKey null) = ordem
  // hierárquica que a RPC já devolve. A coluna "Linha / Grupo" (par0) ordena pela TUPLA das 6 dims
  // → asc reproduz o padrão hierárquico. Faixas: key `fx:<valor>` ordena pela contagem daquela faixa.
  const tupla = (c: ComboMatriz) =>
    [c.linha_nome, c.grupo_nome, c.categoria_nome, c.subcategoria1_nome, c.categoria_tecido_nome, c.subcategoria_tecido_nome]
      .map((x) => (x ?? "").toString().toLowerCase())
      .join("\u0001");
  const precosPos = (c: ComboMatriz) => c.precos.filter((p) => p > 0).length;
  const sortAccessors = useMemo(() => {
    const acc: Record<string, (c: ComboMatriz) => unknown> = {
      par0: (c) => tupla(c),
      par1: (c) => (c.categoria_nome ?? "").toLowerCase(),
      par2: (c) => (c.categoria_tecido_nome ?? "").toLowerCase(),
      alvo: (c) => cfgDe(c).modelos_alvo,
      realizado: (c) => precosPos(c),
      markup: (c) => cfgDe(c).markup,
      mk_medio: (c) => markupMedio(c.modelos),
      preco_min: (c) => cfgDe(c).preco_min,
      preco_max: (c) => cfgDe(c).preco_max,
      ca_min: (c) => { const g = cfgDe(c); return g.markup && g.markup > 0 && g.preco_min != null ? g.preco_min / g.markup : null; },
      ca_max: (c) => { const g = cfgDe(c); return g.markup && g.markup > 0 && g.preco_max != null ? g.preco_max / g.markup : null; },
    };
    for (const v of faixas) acc[`fx:${v}`] = (c) => contagemPorFaixa(c.precos, faixas)[faixas.indexOf(v)] ?? 0;
    return acc;
  }, [cfgDe, faixas]);
  const sortOpts = useMemo(() => ({ accessors: sortAccessors }), [sortAccessors]);
  const { sorted, sortKey, sortDir, toggle } = useSort<ComboMatriz>(combinacoes, sortOpts);
  // só agrupa (separador por Linha) quando a ordem respeita a hierarquia (padrão ou por Linha/Grupo).
  const agrupar = sortKey === null || sortKey === "par0";

  const indic = (key: string) =>
    sortKey !== key ? <ChevronsUpDown className="ml-1 inline h-3 w-3 opacity-40" />
      : sortDir === "asc" ? <ArrowUp className="ml-1 inline h-3 w-3" />
        : <ArrowDown className="ml-1 inline h-3 w-3" />;
  const thBtn = (key: string, label: React.ReactNode) => (
    <button type="button" onClick={() => toggle(key)} className="inline-flex items-center hover:text-foreground">
      {label}{indic(key)}
    </button>
  );

  let linhaAnterior: string | null = null;

  // Largura VISÍVEL do container de scroll — o bloco expandido (MarkupProdutos) fica sticky-left
  // com ESTA largura (não a largura total da matriz), p/ acompanhar o scroll grudado à esquerda.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [larguraVisivel, setLarguraVisivel] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const medir = () => setLarguraVisivel(el.clientWidth);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={scrollRef} className="max-h-[70vh] overflow-auto rounded-md border border-border">
      <table className="w-max border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            {DIM_PARES.map((par, i) => (
              <th
                key={par.cima}
                style={frzStyle(`par${i}`)}
                className={cn(thFrz, "whitespace-normal border-b border-border px-1.5 py-2.5 text-left text-[10px] font-bold uppercase leading-tight tracking-wide text-muted-foreground")}
              >
                {thBtn(`par${i}`, par.label)}
                <ResizeHandle colKey={`par${i}`} />
              </th>
            ))}
            {mostrarOcasiao && <th style={frzStyle("ocasiao")} className={cn(thFrz, "border-b border-border px-1.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Ocasião<ResizeHandle colKey="ocasiao" /></th>}
            <th style={frzStyle("alvo")} className={cn(thFrz, "border-b border-border px-1.5 py-2.5 text-right text-[10px] font-bold uppercase leading-tight tracking-wide text-muted-foreground")}>{thBtn("alvo", "Modelos-alvo")}<ResizeHandle colKey="alvo" /></th>
            <th style={frzStyle("realizado")} className={cn(thFrz, "border-b border-border px-1.5 py-2.5 text-center text-[10px] font-bold uppercase leading-tight tracking-wide text-muted-foreground")}>{thBtn("realizado", "Realizado / meta")}<ResizeHandle colKey="realizado" /></th>
            <th style={frzStyle("markup")} className={cn(thFrz, "border-b border-r-2 border-border px-1.5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground shadow-[2px_0_0_var(--border)]")}>{thBtn("markup", "Markup")}<ResizeHandle colKey="markup" /></th>
            <th style={{ width: COL_W_MKMEDIO, minWidth: COL_W_MKMEDIO }} className={cn(thTopo, "whitespace-nowrap border-b border-l border-border px-2 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")} title="Markup médio = média do preço ÷ custo dos modelos">{thBtn("mk_medio", "Markup médio")}</th>
            <th style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className={cn(thTopo, "border-b border-border px-1.5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>{thBtn("preco_min", "Preço mín")}</th>
            <th style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className={cn(thTopo, "border-b border-border px-1.5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>{thBtn("preco_max", "Preço máx")}</th>
            <th style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className={cn(thTopo, "border-b border-border px-1.5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>{thBtn("ca_min", "Custo-alvo mín")}</th>
            <th style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className={cn(thTopo, "border-b border-r border-border px-1.5 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>{thBtn("ca_max", "Custo-alvo máx")}</th>
            {faixas.map((v) => (
              <th key={v} style={{ width: COL_W_FAIXA, minWidth: COL_W_FAIXA }} className={cn(thTopo, "border-b border-l border-border px-1.5 py-2.5 text-center text-[10px] font-bold uppercase tracking-wide text-primary")}>
                <div className="flex flex-col items-center gap-0.5">
                  {/* Editando: o botão do valor abre o Dialog de editar a faixa. Em leitura: ordena pela contagem daquela faixa. */}
                  <button
                    className="font-extrabold hover:underline"
                    title={editando ? "editar faixa" : "ordenar pela contagem desta faixa"}
                    onClick={() => (editando ? onEditarFaixa(v) : toggle(`fx:${v}`))}
                  >
                    {brl0(v)}{!editando && sortKey === `fx:${v}` && (sortDir === "asc" ? " ▲" : " ▼")}
                  </button>
                  {editando && (
                    <button className="text-muted-foreground hover:text-destructive" title="remover" onClick={() => onRemoverFaixa(v)}>
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </th>
            ))}
            {editando && (
              <th className={cn(thFrz, "border-b border-l-2 border-border px-1.5 py-2.5")}>
                <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={onAddFaixa}>
                  <Plus className="mr-1 h-3 w-3" /> faixa
                </Button>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sorted.map((c) => {
            const chave = chaveCombinacao(c);
            const cfg = cfgDe(c);
            const mk = cfg.markup ?? 0;
            const cont = contagemPorFaixa(c.precos, faixas);
            const pMin = cfg.preco_min;
            const pMax = cfg.preco_max;
            const caMin = pMin != null && mk > 0 ? custoAlvo(pMin, mk) : null;
            const caMax = pMax != null && mk > 0 ? custoAlvo(pMax, mk) : null;
            const mkMedio = markupMedio(c.modelos); // média do preço÷custo dos modelos (null se nenhum tem custo+preço)
            const meta = cfg.modelos_alvo ?? 0;
            const realizado = c.precos.filter((p) => p > 0).length;
            const diff = realizado - meta;
            // separador por Linha só quando a ordem respeita a hierarquia (padrão/por Linha-Grupo).
            const blocoNovo = agrupar && linhaAnterior !== (c.linha_nome ?? "");
            linhaAnterior = c.linha_nome ?? "";
            const aberta = !!abertos[chave];

            return (
              <ReactFragment key={chave}>
                <tr
                  className={cn("cursor-pointer hover:bg-primary/5", aberta && "bg-primary/5", blocoNovo && "border-t-2")}
                  onClick={() => toggleAberto(chave)}
                >
                  {DIM_PARES.map((par, i) => {
                    const cima = nomeDim(c, par.cima) ?? "—";
                    const mostrarBaixo = par.baixo !== "sub_tecido" || micro;
                    const baixo = mostrarBaixo ? (nomeDim(c, par.baixo) ?? "—") : null;
                    return (
                      <td
                        key={par.cima}
                        data-frz
                        style={frzStyle(`par${i}`)}
                        className={cn(tdFrz, "border-b border-border px-2 py-1.5 align-middle", aberta && "bg-primary/5")}
                      >
                        <div className="truncate font-semibold text-foreground" title={cima}>{cima}</div>
                        {baixo != null && (
                          <div className="truncate text-[11px] font-medium text-muted-foreground" title={baixo}>{baixo}</div>
                        )}
                      </td>
                    );
                  })}

                  {mostrarOcasiao && (
                    <td data-frz style={frzStyle("ocasiao")} className={cn(tdFrz, "border-b border-border px-1.5 py-1.5 align-top", aberta && "bg-primary/5")} onClick={(e) => editando && e.stopPropagation()}>
                      {editando ? (
                        <Textarea
                          className="min-h-[3rem] w-full resize-y whitespace-pre-wrap break-words text-xs"
                          rows={2}
                          value={cfg.ocasiao ?? ""}
                          placeholder="—"
                          onChange={(e) => setCfg(c, { ocasiao: e.target.value || null })}
                        />
                      ) : (
                        <span className="whitespace-pre-wrap break-words">{cfg.ocasiao || "—"}</span>
                      )}
                    </td>
                  )}

                  {/* modelos-alvo */}
                  <td data-frz style={frzStyle("alvo")} className={cn(tdFrz, "border-b border-border px-2 text-right align-middle tabular-nums", aberta && "bg-primary/5")} onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <Input type="number" min="0" step="1" className="ml-auto h-8 w-16 text-right text-xs tabular-nums" value={cfg.modelos_alvo ?? ""} onChange={(e) => setCfg(c, { modelos_alvo: e.target.value === "" ? null : Math.max(0, parseInt(e.target.value, 10) || 0) })} />
                    ) : (
                      <span className="font-bold text-muted-foreground">{meta || "—"}</span>
                    )}
                  </td>

                  {/* realizado / meta */}
                  <td data-frz style={frzStyle("realizado")} className={cn(tdFrz, "border-b border-border px-2 text-center align-middle tabular-nums", aberta && "bg-primary/5")}>
                    <span className="font-extrabold">{realizado}</span>
                    <span className="text-muted-foreground"> / {meta}</span>{" "}
                    {meta > 0 && (
                      <SeloDiff diff={diff} />
                    )}
                  </td>

                  {/* markup (última congelada) */}
                  <td data-frz style={frzStyle("markup")} className={cn(tdFrz, "border-b border-r-2 border-border px-2 text-right align-middle tabular-nums shadow-[2px_0_0_var(--border)]", aberta && "bg-primary/5")} onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <Input type="number" step="0.1" min="0" className="ml-auto h-8 w-16 text-right text-xs tabular-nums" value={cfg.markup ?? ""} onChange={(e) => setCfg(c, { markup: e.target.value === "" ? null : Number(e.target.value) })} />
                    ) : (
                      <span className="font-bold text-primary">{mult(cfg.markup)}</span>
                    )}
                  </td>

                  {/* markup médio (derivado dos modelos; "—" sem custo/permissão) */}
                  <td style={{ width: COL_W_MKMEDIO, minWidth: COL_W_MKMEDIO }} className="h-11 border-b border-l border-border px-2 text-right align-middle tabular-nums text-muted-foreground">{mkMedio != null ? mult(mkMedio) : "—"}</td>

                  {/* preço mín / máx */}
                  <td style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className="h-11 border-b border-border px-2 text-right align-middle tabular-nums" onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <FaixaPicker valor={pMin} faixas={faixas} rotulo="mín" limite={{ max: pMax }} onPick={(v) => setCfg(c, { preco_min: v, ...(v != null && pMax != null && pMax < v ? { preco_max: v } : {}) })} />
                    ) : (
                      <span className="font-bold">{brl0(pMin)}</span>
                    )}
                  </td>
                  <td style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className="h-11 border-b border-border px-2 text-right align-middle tabular-nums" onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <FaixaPicker valor={pMax} faixas={faixas} rotulo="máx" limite={{ min: pMin }} onPick={(v) => setCfg(c, { preco_max: v, ...(v != null && pMin != null && pMin > v ? { preco_min: v } : {}) })} />
                    ) : (
                      <span className="font-bold">{brl0(pMax)}</span>
                    )}
                  </td>

                  {/* custo-alvo */}
                  <td style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className="h-11 border-b border-border px-2 text-right align-middle font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{brl0(caMin)}</td>
                  <td style={{ width: COL_W_NUM, minWidth: COL_W_NUM }} className="h-11 border-b border-r border-border px-2 text-right align-middle font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{brl0(caMax)}</td>

                  {/* faixas = contagem; verde se dentro do alvo */}
                  {faixas.map((v, i) => {
                    const n = cont[i];
                    const noAlvo = dentroDoAlvo(v, pMin, pMax);
                    return (
                      <td key={v} style={{ width: COL_W_FAIXA, minWidth: COL_W_FAIXA }} className={cn("h-11 border-b border-l border-border px-1.5 text-center align-middle tabular-nums", noAlvo && "bg-emerald-50 dark:bg-emerald-950/40")}>
                        {n > 0 ? (
                          <span className={cn("font-bold", noAlvo ? "text-emerald-600 dark:text-emerald-400" : "rounded px-1.5 text-destructive ring-1 ring-destructive/60")}>{n}</span>
                        ) : (
                          <span className="text-muted-foreground/40">{noAlvo ? "" : "·"}</span>
                        )}
                      </td>
                    );
                  })}
                  {editando && <td className="h-11 border-b border-l-2 border-border bg-muted/30" />}
                </tr>

                {aberta && (
                  <tr>
                    <td colSpan={dims.length + (mostrarOcasiao ? 1 : 0) + 8 + faixas.length + (editando ? 1 : 0)} className="border-b border-border p-0">
                      <MarkupProdutos
                        modelos={c.modelos}
                        markup={cfg.markup}
                        faixas={faixas}
                        precoMin={pMin}
                        precoMax={pMax}
                        larguraVisivel={larguraVisivel}
                      />
                    </td>
                  </tr>
                )}
              </ReactFragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SeloDiff({ diff }: { diff: number }) {
  if (diff === 0) return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">no alvo</span>;
  if (diff > 0) return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">+{diff} acima</span>;
  return <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-bold text-destructive">{diff} abaixo</span>;
}

function Campo({ label, children, dim }: { label: string; children: React.ReactNode; dim?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", dim && "opacity-40")}>
      <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function SelId({ value, opts, placeholder, onChange, disabled, full }: {
  value: string | null;
  opts: { id: string; nome: string }[];
  placeholder: string;
  onChange: (v: string | null) => void;
  disabled?: boolean;
  full?: boolean;
}) {
  // Combobox com LUPA (busca por nome) — a lista de coleção/subcoleção pode crescer.
  // Reusa o padrão do FaixaPicker (Popover + Command/CommandInput).
  const [open, setOpen] = useState(false);
  const sel = opts.find((o) => o.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "inline-flex h-9 items-center justify-between gap-1 rounded-md border border-border bg-background px-2 text-sm",
            full ? "w-full" : "min-w-[130px]",
            "hover:border-primary disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          <span className={cn("truncate", !sel && CLASSE_PLACEHOLDER)}>{sel ? sel.nome : placeholder}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[240px] p-0">
        <Command>
          <CommandInput placeholder="buscar…" />
          <CommandList>
            <CommandEmpty>Nenhum resultado.</CommandEmpty>
            <CommandGroup>
              <CommandItem value={placeholder} className="italic text-muted-foreground" onSelect={() => { onChange(null); setOpen(false); }}>
                {placeholder}
              </CommandItem>
              {opts.map((o) => (
                <CommandItem key={o.id} value={o.nome} onSelect={() => { onChange(o.id); setOpen(false); }}>
                  <span className={cn(o.id === value && "font-semibold text-primary")}>{o.nome}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}