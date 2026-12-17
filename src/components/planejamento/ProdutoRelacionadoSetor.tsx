import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { fotoPrincipal, type FontesFoto } from "@/lib/foto-principal";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Trash2, ImageOff, Undo2, AlertTriangle } from "lucide-react";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { useAuth } from "@/hooks/useAuth";
import { podeVerPrecoVarejo, podeEditarPrecoVarejo } from "@/lib/preco-permissao";
import { brl } from "@/lib/format";
import { palavrasSignificativas, sugerirParecidos } from "@/lib/conjunto/sugestao";
import { BotaoNavegacao } from "@/components/shared/leitura-navegavel";

// As 4 colunas de foto (`FontesFoto`): a miniatura é a 1ª pela hierarquia do dono (modelo > croqui > desenho técnico > referência; `src/lib/foto-principal.ts`).
type Membro = { id: string; ref: string | null; nome: string } & FontesFoto;
type Resultado = Membro & { conjunto_id: string | null };
// RPC `conjunto_preco` (jsonb): NULL com < 2 membros. `membros_sem_preco` inclui o modelo atual.
type PrecoConjunto = { preco_efetivo: number; soma: number; editado: boolean; membros_sem_preco: string[] };

const MAX_SUGESTOES = 8;
const TETO_CANDIDATOS = 500; // coerente com o teto do Exportar dados; ver a query "conjunto-sugestoes"

// `zoom` (opt-in): clicar amplia (padrão do sistema). NÃO ligar dentro do picker (competiria com o
// clique de selecionar) — só na lista de membros do conjunto.
function Thumb({ path, alt, zoom = false }: { path: string | null; alt: string; zoom?: boolean }) {
  const { url } = useFotoUrl(path); // `path` já vem escolhido por `fotoPrincipal`; PDF = imagem-irmã
  // Foto de produto = retrato 4:5 (padrão das fotos do sistema); object-cover corta sem distorcer.
  const box = "flex aspect-[4/5] w-12 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted/40";
  if (!url) return <div className={box}><ImageOff className="h-4 w-4 text-muted-foreground" /></div>;
  const img = <img src={url} alt={alt} className="h-full w-full object-cover" />;
  if (!zoom) return <div className={box}>{img}</div>;
  return <ImagePreview src={url} alt={alt} className={box}>{img}</ImagePreview>;
}

export function ProdutoRelacionadoSetor({ modeloId }: { modeloId: string }) {
  const qc = useQueryClient();
  const { canView, canEdit } = useAuth();
  // Preço do conjunto = preço de venda (varejo): mesmas chaves do Sheet (VER = só tela; EDITAR = trancado também no banco).
  const veVarejo = podeVerPrecoVarejo(canView);
  const editaVarejo = podeEditarPrecoVarejo(canEdit);
  const [rascunhoPreco, setRascunhoPreco] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busca, setBusca] = useState("");
  const [mover, setMover] = useState<Resultado | null>(null);

  const { data: conjuntoId = null } = useQuery({
    queryKey: ["modelo-conjunto", modeloId],
    queryFn: async () => {
      const { data, error } = await (supabase.from("modelos") as any).select("conjunto_id").eq("id", modeloId).maybeSingle();
      if (error) throw error;
      return ((data as { conjunto_id?: string | null } | null)?.conjunto_id) ?? null;
    },
  });

  const { data: membros = [] } = useQuery({
    queryKey: ["conjunto-membros", conjuntoId, modeloId],
    enabled: !!conjuntoId,
    queryFn: async () => {
      const { data, error } = await (supabase
        .from("modelos").select("id, ref, nome, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia") as any)
        .eq("conjunto_id", conjuntoId as string).neq("id", modeloId);
      if (error) throw error;
      return (data ?? []) as unknown as Membro[];
    },
  });

  // Nome do modelo atual: base das sugestões por nome parecido (o setor só recebe o id).
  const { data: nomeAtual = "" } = useQuery({
    queryKey: ["conjunto-nome-atual", modeloId],
    queryFn: async () => {
      const { data, error } = await (supabase.from("modelos") as any).select("nome").eq("id", modeloId).maybeSingle();
      if (error) throw error;
      return ((data as { nome?: string | null } | null)?.nome) ?? "";
    },
  });

  // Preço do conjunto (≥ 2 membros no total = pelo menos 1 outro além deste). NULL = não há conjunto de verdade.
  const temConjunto = !!conjuntoId && membros.length >= 1;
  const precoQ = useQuery({
    queryKey: ["conjunto-preco", conjuntoId],
    enabled: temConjunto && veVarejo,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("conjunto_preco" as any, { _conjunto_id: conjuntoId } as any);
      if (error) throw error;
      return (data ?? null) as unknown as PrecoConjunto | null;
    },
  });
  const preco = precoQ.data ?? null;

  const memberIds = new Set([modeloId, ...membros.map((m) => m.id)]);
  const { data: resultados = [] } = useQuery({
    queryKey: ["conjunto-busca", busca, modeloId],
    enabled: pickerOpen && busca.trim().length >= 1,
    queryFn: async () => {
      const q = busca.trim().replace(/[%,]/g, "");
      const { data, error } = await supabase
        .from("modelos").select("id, ref, nome, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, conjunto_id")
        .or(`ref.ilike.%${q}%,nome.ilike.%${q}%`).limit(20);
      if (error) throw error;
      return (data ?? []) as unknown as Resultado[];
    },
  });

  // Sugeridos (busca vazia): candidatos que dividem alguma palavra do nome do modelo atual (filtro no banco, teto
  // TETO_CANDIDATOS) e ranking no cliente (`sugerirParecidos`, que mostra só os MAX_SUGESTOES melhores). O teto é alto de
  // propósito: com palavra comum no nome ("Conjunto", "Vestido") um limite pequeno e sem ordem deixaria o melhor par (o que
  // divide a palavra rara) de fora ANTES do ranking. Lojas de ~280 cards cabem inteiras; acima do teto a sugestão degrada
  // (pode perder o melhor par) — a busca livre segue valendo. Falha aqui é só cosmética.
  const palavrasNome = palavrasSignificativas(nomeAtual);
  const { data: candidatos = [], isFetching: carregandoSugestoes } = useQuery({
    queryKey: ["conjunto-sugestoes", modeloId, nomeAtual],
    enabled: pickerOpen && busca.trim().length === 0 && palavrasNome.length > 0,
    queryFn: async () => {
      const filtro = palavrasNome.map((w) => `nome.ilike.%${w}%`).join(",");
      const { data, error } = await supabase
        .from("modelos").select("id, ref, nome, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, conjunto_id")
        .neq("id", modeloId).or(filtro).order("nome").limit(TETO_CANDIDATOS);
      if (error) throw error;
      return (data ?? []) as unknown as Resultado[];
    },
  });
  const sugeridos = sugerirParecidos(nomeAtual, candidatos.filter((r) => !memberIds.has(r.id))).slice(0, MAX_SUGESTOES);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["modelo-conjunto", modeloId] });
    qc.invalidateQueries({ queryKey: ["conjunto-membros"] });
    qc.invalidateQueries({ queryKey: ["conjunto-preco"] });
    qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
  };

  const adicionar = useMutation({
    mutationFn: async (addId: string) => {
      const { error } = await supabase.rpc("conjunto_adicionar" as never, { _modelo_id: modeloId, _add_id: addId } as never);
      if (error) throw error;
    },
    onSuccess: () => { invalidate(); setPickerOpen(false); setBusca(""); setMover(null); toast.success("Produto relacionado adicionado."); },
    onError: (e: unknown) => toast.error(mensagemErro(e, "Erro ao relacionar.")),
  });

  const remover = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("conjunto_remover" as never, { _modelo_id: id } as never);
      if (error) throw error;
    },
    onSuccess: () => { invalidate(); toast.success("Produto removido do conjunto."); },
    onError: (e: unknown) => toast.error(mensagemErro(e, "Erro ao remover.")),
  });

  // Grava (ou, com null, volta à soma automática). Relê o preço depois: o servidor é a fonte.
  const definirPreco = useMutation({
    mutationFn: async (valor: number | null) => {
      const { error } = await supabase.rpc("conjunto_definir_preco" as any, { _conjunto_id: conjuntoId, _preco: valor } as any);
      if (error) throw error;
    },
    onSuccess: async (_d, valor) => {
      // mantém o valor digitado até a releitura chegar (sem "piscar" o preço antigo)
      await qc.invalidateQueries({ queryKey: ["conjunto-preco"] });
      setRascunhoPreco(null);
      toast.success(valor === null ? "Preço do conjunto voltou à soma dos produtos." : "Preço do conjunto atualizado.");
    },
    onError: (e: unknown) => {
      setRascunhoPreco(null);
      const msg = String((e as { message?: string } | null)?.message ?? "");
      toast.error(msg.includes("preco_conjunto_sem_permissao")
        ? "Você não tem permissão para editar o preço de venda."
        : mensagemErro(e, "Erro ao salvar o preço do conjunto."));
    },
  });

  // Confirma o que foi digitado (blur/Enter): só chama o servidor se o valor é válido e mudou.
  const confirmarPreco = () => {
    if (rascunhoPreco === null || !preco) return;
    const v = Number(rascunhoPreco);
    if (!Number.isFinite(v) || v <= 0 || Math.round(v * 100) === Math.round(preco.preco_efetivo * 100)) {
      setRascunhoPreco(null);
      return;
    }
    definirPreco.mutate(Math.round(v * 100) / 100);
  };

  // Aviso âmbar: nomes dos produtos sem preço de venda (a lista do servidor inclui o modelo atual).
  const nomePorId = new Map<string, string>([[modeloId, nomeAtual || "Este produto"], ...membros.map((m) => [m.id, m.nome] as [string, string])]);
  const semPreco = (preco?.membros_sem_preco ?? []).map((id) => nomePorId.get(id) ?? "Produto sem nome");
  const somaDifere = !!preco && preco.editado && Math.round(preco.preco_efetivo * 100) !== Math.round(preco.soma * 100);

  const escolher = (r: Resultado) => (r.conjunto_id ? setMover(r) : adicionar.mutate(r.id));
  const visiveis = resultados.filter((r) => !memberIds.has(r.id));

  const itemPicker = (r: Resultado) => (
    <li key={r.id}>
      <button type="button" onClick={() => escolher(r)} className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-muted">
        <Thumb path={fotoPrincipal(r)} alt={r.ref ?? r.nome} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs text-primary">{r.ref ?? "—"}</p>
          <p className="truncate text-sm">{r.nome}</p>
        </div>
        {r.conjunto_id && <span className="shrink-0 text-[10px] text-amber-600">em outro conjunto</span>}
      </button>
    </li>
  );

  return (
    <div className="space-y-3">
      {membros.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum produto relacionado.</p>
      ) : (
        <ul className="space-y-2">
          {membros.map((m) => (
            <li key={m.id} className="flex items-center gap-3 rounded-md border p-2">
              <Thumb path={fotoPrincipal(m)} alt={m.ref ?? m.nome} zoom />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-xs text-primary">{m.ref ?? "—"}</p>
                <p className="truncate text-sm">{m.nome}</p>
              </div>
              <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label="Remover" onClick={() => remover.mutate(m.id)} disabled={remover.isPending}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {temConjunto && (
        <div className="space-y-2 rounded-md border p-3" data-testid="preco-conjunto">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="preco-conjunto-input" className="text-sm font-medium">Preço do conjunto</label>
            {veVarejo && preco && !preco.editado && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">soma automática</span>
            )}
            {veVarejo && preco?.editado && (
              <Button
                type="button" variant="ghost" size="sm" className="h-6 gap-1 px-2 text-xs"
                onClick={() => definirPreco.mutate(null)}
                disabled={!editaVarejo || definirPreco.isPending}
                title={editaVarejo ? "Voltar a somar os preços dos produtos" : "Você não tem permissão para editar o preço de venda"}
              >
                <Undo2 className="h-3 w-3" /> voltar à soma
              </Button>
            )}
          </div>
          {!veVarejo ? (
            <p className="text-sm text-muted-foreground" data-testid="preco-conjunto-oculto">—</p>
          ) : precoQ.isError ? (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Não foi possível carregar o preço do conjunto.{" "}
              <BotaoNavegacao como="span" className="underline" onAtivar={() => precoQ.refetch()} desabilitado={precoQ.isFetching}>
                {precoQ.isFetching ? "Tentando…" : "Tentar de novo"}
              </BotaoNavegacao>
            </p>
          ) : !preco ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <>
              <MoneyInput
                id="preco-conjunto-input"
                className="max-w-[10rem]"
                fixedDecimals
                // remonta quando o servidor muda o valor (o MoneyInput não atualiza o texto em foco)
                key={`${preco.preco_efetivo}-${preco.editado}`}
                value={rascunhoPreco ?? preco.preco_efetivo}
                disabled={!editaVarejo || definirPreco.isPending}
                onChange={(e) => setRascunhoPreco(e.target.value)}
                onBlur={confirmarPreco}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              />
              {!editaVarejo && (
                <p className="text-xs text-muted-foreground">Você pode ver, mas não editar o preço de venda.</p>
              )}
              {semPreco.length > 0 && (
                <p role="status" className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300" data-testid="preco-conjunto-sem-preco">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>Sem preço de venda (não entram na soma): {semPreco.join(", ")}.</span>
                </p>
              )}
              {somaDifere && (
                <p role="status" className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300" data-testid="preco-conjunto-composicao">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Preço definido à mão; a soma atual dos produtos é {brl(preco.soma)}. Se a composição do conjunto mudou, confira o
                    valor ou volte à soma.
                  </span>
                </p>
              )}
            </>
          )}
        </div>
      )}
      <Button variant="outline" onClick={() => setPickerOpen(true)}>
        <Plus className="mr-1 h-4 w-4" /> Adicionar produto
      </Button>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Relacionar produto</DialogTitle></DialogHeader>
          <Input autoFocus placeholder="Buscar por referência ou nome…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {busca.trim().length === 0 ? (
              <>
                {sugeridos.length > 0 && (
                  <li className="px-2 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Sugeridos (nome parecido)</li>
                )}
                {sugeridos.map(itemPicker)}
                {carregandoSugestoes && sugeridos.length === 0 && (
                  <li className="p-2 text-sm text-muted-foreground">Procurando produtos parecidos…</li>
                )}
              </>
            ) : (
              <>
                {visiveis.map(itemPicker)}
                {visiveis.length === 0 && <li className="p-2 text-sm text-muted-foreground">Nenhum produto encontrado.</li>}
              </>
            )}
          </ul>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!mover} onOpenChange={(o) => !o && setMover(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mover produto?</AlertDialogTitle>
            <AlertDialogDescription>
              "{mover?.nome}" já está em outro conjunto e será movido para este. Continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => mover && adicionar.mutate(mover.id)} disabled={adicionar.isPending}>Mover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
