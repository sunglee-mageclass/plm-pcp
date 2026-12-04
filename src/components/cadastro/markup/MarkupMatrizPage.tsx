import { Fragment as ReactFragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Save, X, Copy, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PageActionBar } from "@/components/shared/PageActionBar";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { useReadOnly } from "@/components/RequirePermission";
import { contagemPorFaixa, custoAlvo, dentroDoAlvo, faixasOrdenadas } from "@/lib/markup/sugestao";
import {
  mapearCopia, combinacoesASobrescrever, chaveCombinacao, type CamposArquitetura,
} from "@/lib/markup/copiar-escopo";
import {
  FAIXAS_PADRAO, escopoPronto, useMatriz, useOpcoesEscopo, useSubcolecoes, buscarMatriz,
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

  const [tab, setTab] = useState<Tab>("matriz");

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
  const addFaixa = () => {
    const raw = window.prompt("Novo ponto de preço (R$):");
    if (raw == null) return;
    const n = Number(raw.replace(",", "."));
    if (n > 0) setFaixasEdit((f) => faixasOrdenadas([...(f ?? faixas), n]));
  };
  const editarFaixa = (v: number) => {
    const raw = window.prompt("Editar ponto de preço:", String(v));
    if (raw == null) return;
    const n = Number(raw.replace(",", "."));
    if (n > 0) setFaixasEdit((f) => faixasOrdenadas([...(f ?? faixas).filter((x) => x !== v), n]));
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

      {/* tabs */}
      <div className="mb-4 flex gap-1 border-b border-border">
        {(["matriz", "config"] as const).map((t) => (
          <button
            key={t}
            className={cn(
              "-mb-px border-b-2 px-3.5 py-2 text-sm font-semibold",
              tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setTab(t)}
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
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={nivel}
                onChange={(e) => mudarNivel(e.target.value as NivelEscopo)}
              >
                <option value="colecao">Por Coleção</option>
                <option value="colsub">Por Coleção × Subcoleção</option>
                <option value="mesano">Por Mês × Ano</option>
              </select>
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
                <select className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm" value={cpNivel} onChange={(e) => { setCpNivel(e.target.value as NivelEscopo); setCpSub(null); }}>
                  <option value="colecao">Por Coleção</option>
                  <option value="colsub">Por Coleção × Subcoleção</option>
                  <option value="mesano">Por Mês × Ano</option>
                </select>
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
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabela da matriz (estilo planilha, colunas congeladas até Markup, linhas com respiro ~44px)
// ---------------------------------------------------------------------------
function MatrizTabela({
  dims, combinacoes, faixas, mostrarOcasiao, editando, cfgDe, setCfg, abertos, toggleAberto,
  onAddFaixa, onEditarFaixa, onRemoverFaixa,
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
}) {
  // Colunas CONGELADAS (dims → Markup): sticky à esquerda. O header é sticky no TOPO.
  // `position: sticky` só gruda com um offset: `top-0` no header; `left` acumulado por coluna
  // nas congeladas (larguras variam, então medimos após o render — como o `congelarColunas` do
  // mockup v12). As congeladas levam `data-frz`; o header, `data-frz-head` (para medir as larguras).
  const thFrz = "sticky top-0 z-30 bg-muted/60";
  const tdFrz = "sticky z-20 bg-background";
  const tableRef = useRef<HTMLTableElement>(null);

  // nº de colunas congeladas (mesma ordem no header e em cada linha): dims + (ocasião) + 3 fixas.
  const nFrz = dims.length + (mostrarOcasiao ? 1 : 0) + 3;

  useEffect(() => {
    const tbl = tableRef.current;
    if (!tbl) return;
    const aplicar = () => {
      const headCells = tbl.querySelectorAll<HTMLElement>("thead [data-frz-head]");
      const lefts: number[] = [];
      let acc = 0;
      headCells.forEach((th) => {
        lefts.push(acc);
        acc += th.getBoundingClientRect().width;
      });
      // aplica o left acumulado em TODA célula congelada (header + corpo), por índice de coluna.
      tbl.querySelectorAll<HTMLElement>("tr").forEach((tr) => {
        const frz = tr.querySelectorAll<HTMLElement>("[data-frz]");
        frz.forEach((cell, i) => {
          if (lefts[i] != null) cell.style.left = `${lefts[i]}px`;
        });
      });
    };
    aplicar();
    const ro = new ResizeObserver(aplicar);
    ro.observe(tbl);
    window.addEventListener("resize", aplicar);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", aplicar);
    };
  }, [dims, faixas, mostrarOcasiao, editando, combinacoes, nFrz]);

  let linhaAnterior: string | null = null;

  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table ref={tableRef} className="w-full border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            {dims.map((d) => (
              <th key={d} data-frz data-frz-head className={cn(thFrz, "whitespace-nowrap border-b border-border px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>
                {DIM_LABEL[d]}
              </th>
            ))}
            {mostrarOcasiao && <th data-frz data-frz-head className={cn(thFrz, "border-b border-border px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Ocasião</th>}
            <th data-frz data-frz-head className={cn(thFrz, "border-b border-border px-3 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Modelos-alvo</th>
            <th data-frz data-frz-head className={cn(thFrz, "border-b border-border px-3 py-2.5 text-center text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Realizado / meta</th>
            <th data-frz data-frz-head className={cn(thFrz, "border-b border-r-2 border-border px-3 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground shadow-[2px_0_0_var(--border)]")}>Markup</th>
            <th className={cn(thFrz, "border-b border-border px-3 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Preço mín</th>
            <th className={cn(thFrz, "border-b border-border px-3 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Preço máx</th>
            <th className={cn(thFrz, "border-b border-border px-3 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Custo-alvo mín</th>
            <th className={cn(thFrz, "border-b border-r border-border px-3 py-2.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground")}>Custo-alvo máx</th>
            {faixas.map((v) => (
              <th key={v} className={cn(thFrz, "border-b border-l border-border px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wide text-primary")}>
                <div className="flex flex-col items-center gap-0.5">
                  <button className="font-extrabold hover:underline disabled:cursor-default disabled:no-underline" disabled={!editando} onClick={() => editando && onEditarFaixa(v)}>
                    {brl0(v)}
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
              <th className={cn(thFrz, "border-b border-l-2 border-border px-2 py-2.5")}>
                <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={onAddFaixa}>
                  <Plus className="mr-1 h-3 w-3" /> faixa
                </Button>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {combinacoes.map((c) => {
            const chave = chaveCombinacao(c);
            const cfg = cfgDe(c);
            const mk = cfg.markup ?? 0;
            const cont = contagemPorFaixa(c.precos, faixas);
            const pMin = cfg.preco_min;
            const pMax = cfg.preco_max;
            const caMin = pMin != null && mk > 0 ? custoAlvo(pMin, mk) : null;
            const caMax = pMax != null && mk > 0 ? custoAlvo(pMax, mk) : null;
            const meta = cfg.modelos_alvo ?? 0;
            const realizado = c.precos.filter((p) => p > 0).length;
            const diff = realizado - meta;
            const blocoNovo = linhaAnterior !== (c.linha_nome ?? "");
            linhaAnterior = c.linha_nome ?? "";
            const aberta = !!abertos[chave];

            return (
              <ReactFragment key={chave}>
                <tr
                  className={cn("cursor-pointer hover:bg-primary/5", aberta && "bg-primary/5", blocoNovo && "border-t-2")}
                  onClick={() => toggleAberto(chave)}
                >
                  {dims.map((d, i) => (
                    <td
                      key={d}
                      data-frz
                      className={cn(
                        tdFrz, "h-11 whitespace-nowrap border-b border-border px-3 align-middle",
                        i === 0 ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
                        aberta && "bg-primary/5",
                      )}
                    >
                      {nomeDim(c, d) ?? "—"}
                    </td>
                  ))}

                  {mostrarOcasiao && (
                    <td data-frz className={cn(tdFrz, "h-11 border-b border-border px-3 align-middle", aberta && "bg-primary/5")} onClick={(e) => editando && e.stopPropagation()}>
                      {editando ? (
                        <Input className="h-8 w-28 text-xs" value={cfg.ocasiao ?? ""} placeholder="—" onChange={(e) => setCfg(c, { ocasiao: e.target.value || null })} />
                      ) : (
                        cfg.ocasiao || "—"
                      )}
                    </td>
                  )}

                  {/* modelos-alvo */}
                  <td data-frz className={cn(tdFrz, "h-11 border-b border-border px-3 text-right align-middle tabular-nums", aberta && "bg-primary/5")} onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <Input type="number" min="0" step="1" className="ml-auto h-8 w-16 text-right text-xs tabular-nums" value={cfg.modelos_alvo ?? ""} onChange={(e) => setCfg(c, { modelos_alvo: e.target.value === "" ? null : Math.max(0, parseInt(e.target.value, 10) || 0) })} />
                    ) : (
                      <span className="font-bold text-muted-foreground">{meta || "—"}</span>
                    )}
                  </td>

                  {/* realizado / meta */}
                  <td data-frz className={cn(tdFrz, "h-11 border-b border-border px-3 text-center align-middle tabular-nums", aberta && "bg-primary/5")}>
                    <span className="font-extrabold">{realizado}</span>
                    <span className="text-muted-foreground"> / {meta}</span>{" "}
                    {meta > 0 && (
                      <SeloDiff diff={diff} />
                    )}
                  </td>

                  {/* markup (última congelada) */}
                  <td data-frz className={cn(tdFrz, "h-11 border-b border-r-2 border-border px-3 text-right align-middle tabular-nums shadow-[2px_0_0_var(--border)]", aberta && "bg-primary/5")} onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <Input type="number" step="0.1" min="0" className="ml-auto h-8 w-16 text-right text-xs tabular-nums" value={cfg.markup ?? ""} onChange={(e) => setCfg(c, { markup: e.target.value === "" ? null : Number(e.target.value) })} />
                    ) : (
                      <span className="font-bold text-primary">{mult(cfg.markup)}</span>
                    )}
                  </td>

                  {/* preço mín / máx */}
                  <td className="h-11 border-b border-border px-3 text-right align-middle tabular-nums" onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <FaixaPicker valor={pMin} faixas={faixas} rotulo="mín" limite={{ max: pMax }} onPick={(v) => setCfg(c, { preco_min: v, ...(v != null && pMax != null && pMax < v ? { preco_max: v } : {}) })} />
                    ) : (
                      <span className="font-bold">{brl0(pMin)}</span>
                    )}
                  </td>
                  <td className="h-11 border-b border-border px-3 text-right align-middle tabular-nums" onClick={(e) => editando && e.stopPropagation()}>
                    {editando ? (
                      <FaixaPicker valor={pMax} faixas={faixas} rotulo="máx" limite={{ min: pMin }} onPick={(v) => setCfg(c, { preco_max: v, ...(v != null && pMin != null && pMin > v ? { preco_min: v } : {}) })} />
                    ) : (
                      <span className="font-bold">{brl0(pMax)}</span>
                    )}
                  </td>

                  {/* custo-alvo */}
                  <td className="h-11 border-b border-border px-3 text-right align-middle font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{brl0(caMin)}</td>
                  <td className="h-11 border-b border-r border-border px-3 text-right align-middle font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{brl0(caMax)}</td>

                  {/* faixas = contagem; verde se dentro do alvo */}
                  {faixas.map((v, i) => {
                    const n = cont[i];
                    const noAlvo = dentroDoAlvo(v, pMin, pMax);
                    return (
                      <td key={v} className={cn("h-11 border-b border-l border-border px-2 text-center align-middle tabular-nums", noAlvo && "bg-emerald-50 dark:bg-emerald-950/40")}>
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
                    <td colSpan={dims.length + (mostrarOcasiao ? 1 : 0) + 7 + faixas.length + (editando ? 1 : 0)} className="border-b border-border p-0">
                      <MarkupProdutos
                        modelos={c.modelos}
                        markup={cfg.markup}
                        faixas={faixas}
                        precoMin={pMin}
                        precoMax={pMax}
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
  return (
    <select
      className={cn("h-9 rounded-md border border-border bg-background px-2 text-sm", full ? "w-full" : "min-w-[130px]")}
      value={value ?? ""}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">{placeholder}</option>
      {opts.map((o) => (
        <option key={o.id} value={o.id}>{o.nome}</option>
      ))}
    </select>
  );
}