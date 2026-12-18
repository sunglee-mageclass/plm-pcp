import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Compass, SlidersHorizontal } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { DirecionamentoDetail } from "@/routes/_authenticated/expedicao.direcionamento.$modeloId";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { rotuloColecaoDoModelo } from "@/lib/colecao-rotulo";
import { supabase } from "@/integrations/supabase/client";
import { cqLiberado } from "@/lib/cq-status";
import { Button } from "@/components/ui/button";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { useFilterState } from "@/hooks/useFilterState";
import { FilterButton } from "@/components/shared/filters";
import { useReadOnly } from "@/components/RequirePermission";
import { useConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { textoDesmarcarDirecionamento } from "@/lib/confirmacoes-textos";
import { mensagemErro } from "@/lib/erro-mensagem";
import { DirecionamentoLupa } from "@/components/direcionamento/DirecionamentoLupa";
import { RegrasDrawer } from "@/components/direcionamento/RegrasDrawer";
import { aplicarFiltrosDir, type DirProduto } from "@/lib/direcionamento-indice";

export const Route = createFileRoute("/_authenticated/expedicao/direcionamento/")({
  component: DirListPage,
});

function DirListPage() {
  const fl = useFieldLabels();
  const [sheetId, setSheetId] = useState<string | null>(null);
  // Guarda de "alterações não salvas" do Direcionamento aberto no Sheet: o detalhe
  // reporta se há edições pendentes; fechar (X/ESC/fora) com pendências pede confirmação.
  const [dirDirty, setDirDirty] = useState(false);
  const closeSheet = () => { setDirDirty(false); setSheetId(null); };
  const { requestClose, confirm } = useUnsavedGuard({ dirty: dirDirty, onClose: closeSheet });
  // Drawer de configuração das regras de distribuição (config global da loja; admin edita, leitor só vê).
  const [regrasAberto, setRegrasAberto] = useState(false);
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const [fColecao, setFColecao] = useFilterState("direcionamento", "Coleção", []);
  const [fMes, setFMes] = useFilterState("direcionamento", "Mês", []);
  const [fAno, setFAno] = useFilterState("direcionamento", "Ano", []);
  const [fLinha, setFLinha] = useFilterState("direcionamento", "Linha", []);
  const [fStatus, setFStatus] = useFilterState("direcionamento", "Status", []);
  const [fOrigem, setFOrigem] = useFilterState("direcionamento", "Origem", []);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["dir-list"],
    queryFn: async () => {
      // Comprado (Revenda/Importado): nunca passa por Desenvolvimento/CAD, então
      // `enviado_cad` fica sempre false — o `cad` (com `controle_qualidade`/
      // `cad_grades`) nasce direto em `receber_oc_p_acabado`/`receber_oc_importado`. Sem o
      // `.or(...)` abaixo, um modelo comprado com OC recebida nunca aparecia aqui, mesmo
      // com CQ liberado (`cqLiberado` já é origem-agnóstico — só faltava esta linha buscar
      // a linha). `cqLiberado` no filtro abaixo segue igual pros dois casos.
      const { data, error } = await supabase
        .from("modelos")
        .select("id, ref, versao, nome, colecao, colecoes(nome), mes_id, ano_id, linha_id, revisao_pendente, origem, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, linha:linha_id(nome), categorias_produto:categoria_principal_id(nome), cad(id, direcionamento_status, producao_terceirizados(ativo, categorias_terceirizado(etapa)), controle_qualidade(status, status_pos))")
        .or("enviado_cad.eq.true,origem.eq.revenda,origem.eq.importado")
        .order("created_at", { ascending: false });
      if (error) throw error;
      // Só aparece após o CQ ser Confirmado: o Pré sempre; e o Pós também quando o
      // modelo tem serviço de acabamento (pós-costura).
      return (data ?? [])
        .filter((m: any) => cqLiberado(m.cad?.[0]))
        .map((m: any) => ({
          modelo_id: m.id, ref: m.ref, versao: m.versao, nome: m.nome, colecao: rotuloColecaoDoModelo(m),
          mes_id: m.mes_id, ano_id: m.ano_id, linha_id: m.linha_id, revisao_pendente: m.revisao_pendente,
          fotos_modelo: m.fotos_modelo, desenho_tecnico_url: m.desenho_tecnico_url, croqui_url: m.croqui_url, fotos_referencia: m.fotos_referencia,
          linha_nome: m.linha?.nome ?? null,
          categoria_nome: m.categorias_produto?.nome ?? null,
          origem: m.origem ?? null,
          cad_id: m.cad?.[0]?.id ?? null,
          dir_status: m.cad?.[0]?.direcionamento_status ?? "pendente",
        }));
    },
  });

  const { data: meses = [] } = useQuery({
    queryKey: ["opt", "meses"],
    queryFn: async () => (await supabase.from("meses").select("id, nome:mes").order("ordem")).data ?? [],
  });
  const { data: anos = [] } = useQuery({
    queryKey: ["opt", "anos"],
    queryFn: async () => (await supabase.from("anos").select("id, nome:ano").order("ano")).data ?? [],
  });
  const { data: linhas = [] } = useQuery({
    queryKey: ["opt", "linhas"],
    queryFn: async () => (await supabase.from("linhas").select("id, nome").order("nome")).data ?? [],
  });

  const colecoes = useMemo(
    () => Array.from(new Set(rows.map((r: any) => r.colecao).filter(Boolean))) as string[],
    [rows],
  );
  // Tela ÚNICA (sem abas): os filtros do FilterButton alimentam a lista; a busca de texto (nome/REF) é a da própria lupa e só REFINA.
  const filtradosPorFiltro = useMemo(
    () => aplicarFiltrosDir(rows as DirProduto[], { colecao: fColecao, mes: fMes, ano: fAno, linha: fLinha, status: fStatus, origem: fOrigem }),
    [rows, fColecao, fMes, fAno, fLinha, fStatus, fOrigem],
  );

  // Desconfirmar daqui do índice = o MESMO UPDATE direto em `cad` da tela de detalhe (`desmarcarMut`) e o MESMO
  // diálogo (`textoDesmarcarDirecionamento`, [camada C2 · P-263 A]). As quantidades por loja já digitadas ficam salvas.
  const desmarcarMut = useMutation({
    mutationFn: async (p: DirProduto) => {
      if (!p.cad_id) return;
      const { error } = await supabase
        .from("cad")
        .update({ direcionamento_status: "pendente", direcionamento_confirmado_at: null } as any)
        .eq("id", p.cad_id);
      if (error) throw error;
    },
    onSuccess: async (_d, p) => {
      toast.success("Confirmação desmarcada — voltou a editável");
      // O detalhe (Sheet) está desmontado: `invalidate` numa query INATIVA só marca stale e o detalhe reaberto montaria do cache
      // com 'separado' (flash "travado" até o refetch). REMOVE o cache DESTE modelo — reabrir busca o dado fresco.
      qc.removeQueries({ queryKey: ["dir-cad", p.modelo_id] });
      await qc.invalidateQueries({ queryKey: ["dir-list"] });
      await qc.invalidateQueries({ queryKey: ["sidebar-badges"] });
      await qc.invalidateQueries({ queryKey: ["dir-plano-modelo"] }); // "X modelos direcionados" do cabeçalho do detalhe (igual ao desmarcar de lá)
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao desmarcar")),
  });
  const { pedir: pedirConfirmacao, dialog: dialogConfirmacao } = useConfirmacao(desmarcarMut.isPending);
  const pedirDesmarcar = (p: DirProduto) =>
    pedirConfirmacao({ ...textoDesmarcarDirecionamento({ nome: p.nome }), onConfirmar: () => desmarcarMut.mutate(p) });

  return (
    <div className="container mx-auto p-3 sm:p-6 space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-start gap-3">
          <Compass className="h-7 w-7 text-primary mt-0.5 shrink-0" />
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight">Direcionamento</h1>
            <p className="text-sm text-muted-foreground">Distribuição entre as lojas cadastradas.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setRegrasAberto(true)} data-testid="dir-abrir-regras">
            <SlidersHorizontal /> Regras de distribuição
          </Button>
          <FilterButton
            screen="direcionamento"
            filters={[
              { label: "Status", value: fStatus, onChange: setFStatus, options: [{ id: "pendente", nome: "Pendente" }, { id: "separado", nome: "Confirmado" }] },
              { label: "Coleção", value: fColecao, onChange: setFColecao, options: colecoes.map((c) => ({ id: c, nome: c })) },
              { label: "Mês", value: fMes, onChange: setFMes, options: meses as any[] },
              { label: "Ano", value: fAno, onChange: setFAno, options: anos as any[] },
              { label: fl("linha"), value: fLinha, onChange: setFLinha, options: linhas as any[] },
              { label: "Origem", value: fOrigem, onChange: setFOrigem, options: [
                { id: "interno", nome: "Interno" },
                { id: "revenda", nome: "Revenda" },
                { id: "importado", nome: "Importado" },
              ] },
            ]}
          />
        </div>
      </header>

      <DirecionamentoLupa
        produtos={filtradosPorFiltro}
        isLoading={isLoading}
        refLabel={fl("ref")}
        readOnly={readOnly}
        desconfirmando={desmarcarMut.isPending}
        onAbrir={setSheetId}
        onDesconfirmar={pedirDesmarcar}
      />

      {dialogConfirmacao}

      <RegrasDrawer open={regrasAberto} onOpenChange={setRegrasAberto} />

      <Sheet open={!!sheetId} onOpenChange={(o) => { if (!o) requestClose(); }}>
        <SheetContent size="editor" className="flex flex-col p-0 max-md:[&>button]:hidden">
          {sheetId && <DirecionamentoDetail modeloId={sheetId} onClose={requestClose} onDirtyChange={setDirDirty} />}
          {/* Guarda DENTRO do SheetContent (portal): fora do portal o indicador "não salvo" não aparecia. */}
          <UnsavedChangesGuard confirm={confirm} message="Há alterações não salvas no direcionamento." />
        </SheetContent>
      </Sheet>
    </div>
  );
}
