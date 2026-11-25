// Visão "Salvos" do Relatório personalizável: Prontos de fábrica (só-leitura) · Da loja · Meus. Abrir carrega o DOCUMENTO no construtor
// (`onAbrir`); "Salvar cópia" cria um relatório MEU a partir de um pronto/da loja. Query própria `relatorios_listar` (renova o expurgo de 6 meses).
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FolderOpen, Globe, Loader2, Lock, Pencil, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { textoExcluirRelatorio } from "@/lib/confirmacoes-textos";
import { migrarParaDocumento, type DocumentoRelatorio } from "@/lib/relatorio/documento";
import { PRONTOS_FABRICA } from "@/lib/relatorio/fabrica";
import { QK_RELATORIOS, textoErroSalvos, type ListaRelatorios, type RelatorioAberto, type RelatorioSalvo } from "@/lib/relatorio/salvos";
import { AvisoRetencao } from "./AvisoRetencao";
import { SalvarRelatorioDialog, type ResultadoSalvar, type SalvoEmEdicao } from "./SalvarRelatorioDialog";

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Dlg = { documento: unknown; inicial: SalvoEmEdicao; modo: "salvar" | "renomear" };

export function ListaSalvos({
  onAbrir, onExcluido, onRenomeado, onCompartilhado, apagadosVisto, onApagados,
}: {
  /** Carrega o documento (já migrado/validado: salvo antigo de 1 config vira documento de 1 bloco) no construtor; o pai troca para "Montar". */
  onAbrir: (documento: DocumentoRelatorio, aberto: RelatorioAberto) => void;
  /** Avisa o pai que um relatório foi excluído (se era o aberto, "Salvar" volta a criar um novo). */
  onExcluido?: (id: string) => void;
  /** Avisa o pai que um salvo foi renomeado/atualizado (se era o aberto, o título acompanha). */
  onRenomeado?: (r: ResultadoSalvar) => void;
  /** Avisa o pai que o compartilhamento mudou (o "Salvar" do construtor não pode desfazê-lo com um valor velho). */
  onCompartilhado?: (id: string, loja: boolean) => void;
  /** Maior "N apagados" visto na tela (o expurgo só informa na 1ª chamada) + como reportar um novo. */
  apagadosVisto: number;
  onApagados: (n: number) => void;
}) {
  const { isTenantAdmin, isSuperAdmin } = useAuth();
  const podeExcluirDaLoja = isTenantAdmin || isSuperAdmin; // o servidor também exige: dono OU admin da loja (se compartilhado)
  const qc = useQueryClient();
  const tenantId = useActiveTenantId();
  const [busca, setBusca] = useState("");
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [abrindo, setAbrindo] = useState<string | null>(null);
  const { pedir, dialog } = useConfirmacao();

  const q = useQuery({
    queryKey: [QK_RELATORIOS, tenantId],
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false, // o expurgo roda a cada chamada; refetch sem o usuário pedir só gasta
    queryFn: async (): Promise<ListaRelatorios> => {
      const { data, error } = await supabase.rpc("relatorios_listar" as never);
      if (error) throw error;
      const d = (data ?? {}) as Partial<ListaRelatorios>;
      return { apagados: d.apagados ?? 0, meus: d.meus ?? [], da_loja: d.da_loja ?? [] };
    },
  });
  const apagadosAgora = q.data?.apagados ?? 0;
  useEffect(() => { if (apagadosAgora > 0) onApagados(apagadosAgora); }, [apagadosAgora]); // eslint-disable-line react-hooks/exhaustive-deps
  const invalidar = () => qc.invalidateQueries({ queryKey: [QK_RELATORIOS] });

  const abrirSalvo = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.rpc("relatorio_abrir" as never, { _id: id } as never);
      if (error) throw error;
      return data as unknown as { id: string; nome: string; descricao: string | null; config: unknown; compartilhado: boolean; dono: boolean };
    },
    onMutate: (id) => setAbrindo(id),
    onSettled: () => setAbrindo(null),
    onSuccess: (r) => {
      const v = migrarParaDocumento(r.config);
      if (!v.ok) { toast.error(`Este relatório usa opções que não existem mais (${v.erro}).`); return; }
      void invalidar(); // aberto_em renovou: a ordem da lista muda
      onAbrir(v.doc, { id: r.id, nome: r.nome, descricao: r.descricao, compartilhado: r.compartilhado, dono: r.dono });
    },
    onError: (e) => { toast.error(textoErroSalvos(e, "Não foi possível abrir o relatório.")); void invalidar(); },
  });

  const compartilhar = useMutation({
    mutationFn: async ({ id, loja }: { id: string; loja: boolean }) => {
      const { error } = await supabase.rpc("relatorio_compartilhar" as never, { _id: id, _compartilhado: loja } as never);
      if (error) throw error;
      return { id, loja };
    },
    onSuccess: ({ id, loja }) => { onCompartilhado?.(id, loja); toast.success(loja ? "Relatório compartilhado com a loja." : "Relatório agora é privado."); void invalidar(); },
    onError: (e) => { toast.error(textoErroSalvos(e, "Não foi possível alterar o compartilhamento.")); void invalidar(); },
  });

  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("relatorio_excluir" as never, { _id: id } as never);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => { toast.success("Relatório excluído."); onExcluido?.(id); void invalidar(); },
    onError: (e) => { toast.error(textoErroSalvos(e, "Não foi possível excluir o relatório.")); void invalidar(); },
  });

  const termo = semAcento(busca.trim());
  const casa = (nome: string, desc?: string | null) => !termo || semAcento(nome).includes(termo) || semAcento(desc ?? "").includes(termo);

  const fabrica = useMemo(() => {
    const grupos = new Map<string, typeof PRONTOS_FABRICA>();
    for (const p of PRONTOS_FABRICA) {
      if (!casa(p.nome, p.descricao)) continue;
      grupos.set(p.grupo, [...(grupos.get(p.grupo) ?? []), p]);
    }
    return [...grupos.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termo]);
  const daLoja = (q.data?.da_loja ?? []).filter((r) => casa(r.nome, r.descricao));
  const meus = (q.data?.meus ?? []).filter((r) => casa(r.nome, r.descricao));

  /** "Salvar cópia" de um salvo da loja / pronto de fábrica: vira documento (config antiga → 1 bloco) com o nome da cópia no título. */
  const copiar = (nome: string, descricao: string | null, bruto: unknown, sufixo = "") => {
    const v = migrarParaDocumento(structuredClone(bruto));
    if (!v.ok) { toast.error(`Este relatório usa opções que não existem mais (${v.erro}).`); return; }
    const nomeCopia = `${nome}${sufixo}`.slice(0, 80);
    setDlg({ documento: { ...v.doc, titulo: nomeCopia }, modo: "salvar", inicial: { nome: nomeCopia, descricao } });
  };

  const botao = "max-md:min-h-11";
  const pendente = compartilhar.isPending || excluir.isPending;

  const linha = (key: string, titulo: string, desc: string | null | undefined, badge: React.ReactNode, acoes: React.ReactNode) => (
    <li key={key} className="flex flex-col gap-2 rounded-md border p-3 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium"><span className="break-words">{titulo}</span>{badge}</p>
        {desc && <p className="text-xs text-muted-foreground">{desc}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{acoes}</div>
    </li>
  );

  const abrirBtn = (id: string, onClick: () => void) => (
    <Button type="button" size="sm" variant="outline" className={botao} disabled={abrindo !== null} onClick={onClick}>
      {abrindo === id ? <Loader2 className="animate-spin" /> : <FolderOpen />} Abrir
    </Button>
  );
  const copiarBtn = (onClick: () => void) => (
    <Button type="button" size="sm" variant="ghost" className={botao} onClick={onClick}><Copy /> Salvar cópia</Button>
  );

  const bloco = (titulo: string, n: number, vazio: string, itens: React.ReactNode) => (
    <section className="space-y-2" aria-label={titulo}>
      <h3 className="text-sm font-semibold">{titulo} <span className="font-normal text-muted-foreground">({n})</span></h3>
      {n === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">{vazio}</p> : itens}
    </section>
  );

  return (
    <div className="space-y-4">
      <AvisoRetencao apagados={Math.max(apagadosVisto, apagadosAgora)} />

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar relatório pelo nome" aria-label="Buscar relatório"
          className="pl-8 max-md:h-11" />
      </div>

      {q.isError && (
        <p role="alert" className="text-sm text-destructive">
          {textoErroSalvos(q.error, "Não foi possível carregar os relatórios salvos.")}{" "}
          <button type="button" className="underline" onClick={() => void q.refetch()}>Tentar de novo</button>
        </p>
      )}

      {bloco("Meus", meus.length, termo ? "Nenhum relatório seu com esse nome." : "Você ainda não salvou nenhum relatório. Monte um e use “Salvar”.",
        q.isLoading ? <Skeleton className="h-16 w-full" /> : (
          <ul className="space-y-2">
            {meus.map((r: RelatorioSalvo) => linha(r.id, r.nome, r.descricao,
              <Badge variant="outline" className="gap-1 text-[11px]">{r.compartilhado ? <><Globe className="size-3" /> Da loja</> : <><Lock className="size-3" /> Privado</>}</Badge>,
              <>
                {abrirBtn(r.id, () => abrirSalvo.mutate(r.id))}
                <Button type="button" size="sm" variant="ghost" className={botao}
                  onClick={() => setDlg({ documento: r.config, modo: "renomear", inicial: { id: r.id, nome: r.nome, descricao: r.descricao, compartilhado: r.compartilhado } })}>
                  <Pencil /> Renomear
                </Button>
                <Button type="button" size="sm" variant="ghost" className={botao} disabled={pendente}
                  onClick={() => compartilhar.mutate({ id: r.id, loja: !r.compartilhado })}>
                  {r.compartilhado ? <><Lock /> Tornar privado</> : <><Globe /> Compartilhar com a loja</>}
                </Button>
                <Button type="button" size="icon" variant="ghost" className="text-destructive max-md:min-h-11" aria-label={`Excluir ${r.nome}`} disabled={pendente}
                  onClick={() => pedir({ ...textoExcluirRelatorio(r.nome), onConfirmar: () => excluir.mutate(r.id) })}>
                  <Trash2 />
                </Button>
              </>))}
          </ul>
        ))}

      {bloco("Da loja", daLoja.length, termo ? "Nenhum relatório da loja com esse nome." : "Ninguém compartilhou relatórios com a loja ainda.",
        q.isLoading ? <Skeleton className="h-16 w-full" /> : (
          <ul className="space-y-2">
            {daLoja.map((r) => linha(r.id, r.nome, r.descricao, null, (
              <>
                {abrirBtn(r.id, () => abrirSalvo.mutate(r.id))}
                {copiarBtn(() => copiar(r.nome, r.descricao, r.config, " (cópia)"))}
                {podeExcluirDaLoja && (
                  <Button type="button" size="icon" variant="ghost" className="text-destructive max-md:min-h-11" aria-label={`Excluir ${r.nome}`} disabled={pendente}
                    onClick={() => pedir({ ...textoExcluirRelatorio(r.nome), onConfirmar: () => excluir.mutate(r.id) })}>
                    <Trash2 />
                  </Button>
                )}
              </>
            )))}
          </ul>
        ))}

      <section className="space-y-3" aria-label="Prontos de fábrica">
        <h3 className="text-sm font-semibold">Prontos de fábrica <span className="font-normal text-muted-foreground">({fabrica.reduce((n, [, l]) => n + l.length, 0)})</span></h3>
        {fabrica.length === 0 && <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhum pronto com esse nome.</p>}
        {fabrica.map(([grupo, itens]) => (
          <div key={grupo} className="space-y-2">
            <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{grupo}</h4>
            <ul className="space-y-2">
              {itens.map((p) => linha(p.id, p.nome, p.descricao, null, (
                <>
                  {abrirBtn(p.id, () => {
                    const v = migrarParaDocumento(structuredClone(p.config));
                    if (v.ok) onAbrir(v.doc, { nome: p.nome, descricao: p.descricao, dono: false });
                    else toast.error(`Este relatório usa opções que não existem mais (${v.erro}).`);
                  })}
                  {copiarBtn(() => copiar(p.nome, p.descricao, p.config))}
                </>
              )))}
            </ul>
          </div>
        ))}
      </section>

      {dialog}
      {dlg && (
        <SalvarRelatorioDialog open onOpenChange={(o) => { if (!o) setDlg(null); }} documento={dlg.documento} inicial={dlg.inicial} modo={dlg.modo}
          onSalvo={dlg.modo === "renomear" ? onRenomeado : undefined} />
      )}
    </div>
  );
}
