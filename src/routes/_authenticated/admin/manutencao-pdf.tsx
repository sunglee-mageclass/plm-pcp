import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileImage, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { supabase } from "@/integrations/supabase/client";
import { buscarTodas } from "@/lib/buscar-todas";
import { mensagemErro } from "@/lib/erro-mensagem";
import { converterPdfEmJpg } from "@/lib/pdf-para-imagem";
import {
  coletarPdfs, dirDoPath, listarIrmasExistentes, pdfsSemIrma, rodarBackfill,
  type AlvoBackfill, type DepsBackfill, type FalhaBackfill, type ProgressoBackfill,
} from "@/lib/pdf-backfill";

// Backfill ÚNICO (Frente A — PDF→imagem nos imprimíveis): gera a imagem-irmã (`<pdf>.jpg`) dos PDFs que
// JÁ estavam anexados antes do site novo. Roda NO NAVEGADOR (a conversão usa pdf.js + canvas; não existe
// no Worker). Só super admin (mesmo gate das outras telas globais do /admin). Só mexe no STORAGE:
// nenhuma coluna do banco é alterada (a irmã é achada por convenção de nome). Idempotente.
export const Route = createFileRoute("/_authenticated/admin/manutencao-pdf")({
  component: ManutencaoPdfPage,
});

const FONTES = [
  { bucket: "oc-tecido", tabela: "artigos", coluna: "etiqueta_lavagem_urls", rotulo: "Etiqueta de lavagem (tecidos)" },
  { bucket: "modelos", tabela: "modelos", coluna: "fotos_modelo", rotulo: "Fotos do modelo" },
] as const;

const listar: DepsBackfill["listar"] = async (bucket, dir, offset, limite) => {
  const { data, error } = await supabase.storage.from(bucket).list(dir, { limit: limite, offset });
  if (error) throw error;
  return (data ?? []).map((o) => o.name);
};

const deps: DepsBackfill = {
  listar,
  baixar: async (bucket, path) => {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300);
    if (error || !data?.signedUrl) throw error ?? new Error("Não foi possível assinar o PDF.");
    const resp = await fetch(data.signedUrl);
    if (!resp.ok) throw new Error(`Download do PDF falhou (${resp.status}).`);
    return await resp.blob();
  },
  converter: converterPdfEmJpg,
  subir: async (bucket, irmaPath, jpg) => {
    const { error } = await supabase.storage.from(bucket).upload(irmaPath, jpg, { upsert: true, contentType: "image/jpeg" });
    if (error) throw error;
  },
};

type Resumo = { porFonte: Array<{ rotulo: string; pdfs: number; semIrma: number; semListagem: number }>; alvos: AlvoBackfill[]; pdfs: number; semIrma: number };

async function lerAlvos(tenantId: string): Promise<AlvoBackfill[]> {
  const alvos: AlvoBackfill[] = [];
  for (const f of FONTES) {
    const linhas = await buscarTodas<{ id: string; [k: string]: unknown }>((de, ate) =>
      (supabase.from(f.tabela) as any)
        .select(`id, ${f.coluna}`)
        .eq("tenant_id", tenantId)
        .not(f.coluna, "is", null)
        .order("id")
        .range(de, ate),
    );
    for (const path of coletarPdfs(linhas.map((l) => l[f.coluna] as string[] | null))) {
      alvos.push({ bucket: f.bucket, path });
    }
  }
  return alvos;
}

function ManutencaoPdfPage() {
  const { isSuperAdmin, loading } = useAuth();
  const tenantId = useActiveTenantId();
  const [verificando, setVerificando] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [confirma, setConfirma] = useState(false);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [progresso, setProgresso] = useState<ProgressoBackfill | null>(null);
  const [falhas, setFalhas] = useState<FalhaBackfill[]>([]);
  const ocupado = useRef(false);
  const tenantAtual = useRef(tenantId);
  tenantAtual.current = tenantId;

  // O resumo é um retrato da loja de quando se clicou "Verificar": trocou de loja = recomeça (exige
  // novo "Verificar"), senão o "Gerar" rodaria nos PDFs da loja ANTIGA com a tela dizendo "loja ativa".
  useEffect(() => {
    setResumo(null);
    setProgresso(null);
    setFalhas([]);
  }, [tenantId]);

  if (loading) return null;
  if (!isSuperAdmin) return <Navigate to="/admin" replace />;

  async function verificar() {
    if (ocupado.current || !tenantId) return;
    ocupado.current = true;
    setVerificando(true);
    setProgresso(null);
    setFalhas([]);
    try {
      const alvos = await lerAlvos(tenantId);
      const porFonte: Resumo["porFonte"] = [];
      let semIrma = 0;
      for (const f of FONTES) {
        const paths = alvos.filter((a) => a.bucket === f.bucket).map((a) => a.path);
        // Mesmo tratamento do "Gerar": pasta que não lista NÃO entra em "sem imagem" (não se sabe) — vira
        // "não foi possível listar", para a prévia bater com o que o Gerar vai fazer.
        const pastasComErro = new Set<string>();
        const existentes = await listarIrmasExistentes(f.bucket, paths, listar, undefined, (dir) =>
          pastasComErro.add(dir),
        );
        const listaveis = paths.filter((p) => !pastasComErro.has(dirDoPath(p)));
        const faltam = pdfsSemIrma(listaveis, existentes).length;
        porFonte.push({ rotulo: f.rotulo, pdfs: paths.length, semIrma: faltam, semListagem: paths.length - listaveis.length });
        semIrma += faltam;
      }
      if (tenantAtual.current !== tenantId) return; // trocou de loja durante a verificação: descarta
      setResumo({ porFonte, alvos, pdfs: alvos.length, semIrma });
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível verificar os PDFs."));
    } finally {
      ocupado.current = false;
      setVerificando(false);
    }
  }

  async function gerar() {
    if (ocupado.current || !resumo) return;
    ocupado.current = true;
    setRodando(true);
    setFalhas([]);
    try {
      const r = await rodarBackfill(resumo.alvos, deps, setProgresso);
      setFalhas(r.falhas);
      toast.success(`Concluído: ${r.feitos} geradas, ${r.jaTinham} já existiam, ${r.falhas.length} falharam.`);
    } catch (e) {
      toast.error(mensagemErro(e, "O backfill foi interrompido."));
    } finally {
      ocupado.current = false;
      setRodando(false);
    }
  }

  return (
    <div className="container mx-auto p-3 sm:p-6 space-y-6">
      <Button asChild variant="ghost" size="sm" className="max-sm:hidden -ml-2 w-fit text-muted-foreground">
        <Link to="/admin"><ArrowLeft className="mr-1 h-4 w-4" /> Voltar ao Admin</Link>
      </Button>
      <header className="flex items-start gap-3">
        <FileImage className="h-7 w-7 shrink-0 text-primary mt-0.5" />
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold tracking-tight">Imagens dos PDFs anexados</h1>
          <p className="text-sm text-muted-foreground">
            Gera a imagem da 1ª página dos PDFs de etiqueta de lavagem e de foto que foram anexados antes da
            impressão passar a usar imagem. Só afeta a <strong>loja ativa</strong>; não altera nenhum cadastro.
            Pode rodar de novo sem duplicar nada. Mantenha esta aba aberta até terminar.
          </p>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>1. Verificar</CardTitle>
          <CardDescription>Conta os PDFs anexados e quantos ainda não têm imagem (nada é gravado).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button onClick={verificar} disabled={verificando || rodando || !tenantId} variant="outline">
            {verificando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {verificando ? "Verificando…" : "Verificar PDFs"}
          </Button>
          {resumo && (
            <ul className="text-sm space-y-1">
              {resumo.porFonte.map((f) => (
                <li key={f.rotulo}>
                  {f.rotulo}: <strong>{f.pdfs}</strong> PDF(s), <strong>{f.semIrma}</strong> sem imagem
                  {f.semListagem > 0 && (
                    <span className="text-destructive"> · {f.semListagem} em pasta que não foi possível listar</span>
                  )}
                </li>
              ))}
              <li className="pt-1">
                Total: <strong>{resumo.pdfs}</strong> PDF(s), <strong>{resumo.semIrma}</strong> a converter
              </li>
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Gerar imagens</CardTitle>
          <CardDescription>Baixa cada PDF sem imagem, converte a 1ª página e salva a imagem ao lado do original.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button onClick={() => setConfirma(true)} disabled={!resumo || resumo.semIrma === 0 || rodando || verificando}>
            {rodando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {rodando ? "Gerando…" : "Gerar imagens faltantes"}
          </Button>
          {resumo && resumo.semIrma === 0 && (
            <p className="text-sm text-muted-foreground">Nada a fazer: todos os PDFs já têm imagem.</p>
          )}
          {progresso && (
            <p className="text-sm" role="status">
              {progresso.processados} de {progresso.total} · {progresso.feitos} geradas · {progresso.jaTinham} já existiam ·{" "}
              <span className={progresso.falhas ? "text-destructive font-medium" : ""}>{progresso.falhas} falharam</span>
            </p>
          )}
          {falhas.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm font-medium text-destructive">PDFs que falharam ({falhas.length}):</p>
              <ul className="max-h-72 overflow-auto rounded-md border p-2 text-xs space-y-1">
                {falhas.map((f) => (
                  <li key={`${f.bucket}/${f.path}`} className="break-all">
                    <span className="font-mono">{f.bucket}/{f.path}</span> — {f.motivo}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirma} onOpenChange={setConfirma}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Gerar {resumo?.semIrma ?? 0} imagem(ns)?</AlertDialogTitle>
            <AlertDialogDescription>
              Os PDFs originais não são alterados; só são criadas as imagens ao lado deles. Isso pode levar alguns
              minutos — não feche esta aba.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void gerar()}>Gerar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
