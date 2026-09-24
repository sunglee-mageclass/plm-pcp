// Admin Mestre → Avisos (super admin). Envia aviso Informativo/Manutenção para todas as lojas ou lojas escolhidas e
// lista os ativos e os antigos, com "Encerrar agora". Spec docs/superpowers/specs/2026-09-24-aviso-global-design.md.
// Gate igual a lojas.tsx/usuarios.tsx (isSuperAdmin; senão /dashboard). O banco garante de novo (RLS is_super_admin()).
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, Megaphone, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { mensagemErro } from "@/lib/erro-mensagem";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { SkeletonTableRow } from "@/components/shared/Skeletons";
import { MobileActionBar } from "@/components/shared/MobileActionBar";
import { NovoAvisoDialog, type LojaDestino } from "@/components/avisos/NovoAvisoDialog";
import { AVISOS_ATIVOS_KEY, sinalizarAvisosGlobais } from "@/hooks/useAvisosGlobais";
import {
  NIVEL_ROTULO, SITUACAO_ROTULO, formatarDataHora, ordenarAvisosAdmin, rotuloDestino, situacaoAviso, type AvisoGlobal,
} from "@/lib/aviso-global";

export const Route = createFileRoute("/_authenticated/admin/avisos")({
  component: AvisosPage,
});

const LISTA_KEY = ["admin", "avisos"] as const;

function AvisosPage() {
  const { isSuperAdmin, loading } = useAuth();
  const qc = useQueryClient();
  const [novoAberto, setNovoAberto] = useState(false);
  const novoRequestCloseRef = useRef<(() => void) | null>(null);
  const [encerrarAlvo, setEncerrarAlvo] = useState<AvisoGlobal | null>(null);

  const { data: avisos = [], isLoading } = useQuery({
    queryKey: LISTA_KEY,
    enabled: isSuperAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("avisos_globais" as never)
        .select("id,mensagem,nivel,todas_lojas,lojas,inicio_em,expira_em,encerrado_em,created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as AvisoGlobal[];
    },
  });
  const { data: lojas = [] } = useQuery({
    queryKey: ["admin", "avisos", "lojas"],
    enabled: isSuperAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.from("tenants").select("id,nome,ativo").order("nome");
      if (error) throw error;
      return (data ?? []).map((t) => ({ id: t.id, nome: t.nome, ativo: t.ativo ?? true })) as LojaDestino[];
    },
  });
  const nomes = useMemo(() => Object.fromEntries(lojas.map((l) => [l.id, l.nome])), [lojas]);
  const agora = Date.now();
  const linhas = ordenarAvisosAdmin(avisos, agora);

  const encerrar = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from("avisos_globais" as never)
        .update({ encerrado_em: new Date().toISOString() } as never)
        .eq("id", id)
        .is("encerrado_em", null)
        .select("id");
      if (error) throw error;
      return ((data ?? []) as unknown[]).length;
    },
    onSuccess: async (n) => {
      setEncerrarAlvo(null);
      await sinalizarAvisosGlobais();
      qc.invalidateQueries({ queryKey: LISTA_KEY });
      qc.invalidateQueries({ queryKey: AVISOS_ATIVOS_KEY });
      if (n > 0) toast.success("Aviso encerrado — saiu da tela de todos.");
      else toast.info("Este aviso já tinha sido encerrado.");
    },
    onError: (e) => toast.error(mensagemErro(e, "Erro ao encerrar o aviso")),
  });

  if (loading) return null;
  if (!isSuperAdmin) return <Navigate to="/dashboard" replace />;

  return (
    <div className="container mx-auto p-3 sm:p-6 space-y-6 max-sm:pb-24">
      <Button asChild variant="ghost" size="sm" className="max-sm:hidden -ml-2 w-fit text-muted-foreground">
        <Link to="/admin"><ArrowLeft className="mr-1 h-4 w-4" /> Voltar ao Admin</Link>
      </Button>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <Megaphone className="h-7 w-7 text-primary mt-0.5 shrink-0" />
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight">Avisos</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Avise quem está usando o sistema: Manutenção (faixa vermelha com contagem) ou Informativo.
            </p>
          </div>
        </div>
        <Dialog
          open={novoAberto}
          onOpenChange={(o) => {
            if (!o) {
              const rc = novoRequestCloseRef.current;
              if (rc) rc();
              else setNovoAberto(false);
            } else setNovoAberto(true);
          }}
        >
          <DialogTrigger asChild>
            <Button className="max-sm:hidden" data-testid="aviso-novo">
              <Plus className="h-4 w-4" /> Novo aviso
            </Button>
          </DialogTrigger>
          {/* Monta só quando aberto → o formulário e o guarda nascem limpos a cada abertura. */}
          {novoAberto && (
            <NovoAvisoDialog lojas={lojas} onClose={() => setNovoAberto(false)} requestCloseRef={novoRequestCloseRef} />
          )}
        </Dialog>
      </div>

      <div className="border rounded-lg">
        <Table className="card-table">
          <TableHeader>
            <TableRow>
              <TableHead>Mensagem</TableHead>
              <TableHead>Nível</TableHead>
              <TableHead>Destino</TableHead>
              <TableHead>Início</TableHead>
              <TableHead>Validade</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <SkeletonTableRow cols={7} />
            ) : linhas.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                  Nenhum aviso enviado ainda.
                </TableCell>
              </TableRow>
            ) : (
              linhas.map((a) => {
                const situacao = situacaoAviso(a, agora);
                return (
                  <TableRow key={a.id} data-testid={`aviso-linha-${a.id}`}>
                    <TableCell className="max-w-[24rem] font-medium">
                      <span className="line-clamp-2 break-words" title={a.mensagem}>{a.mensagem}</span>
                    </TableCell>
                    <TableCell data-label="Nível">
                      <StatusBadge tone={a.nivel === "manutencao" ? "danger" : "info"}>{NIVEL_ROTULO[a.nivel]}</StatusBadge>
                    </TableCell>
                    <TableCell data-label="Destino" className="text-sm">{rotuloDestino(a, nomes)}</TableCell>
                    <TableCell data-label="Início" className="text-sm tabular-nums">{formatarDataHora(a.inicio_em)}</TableCell>
                    <TableCell data-label="Validade" className="text-sm tabular-nums">{formatarDataHora(a.expira_em)}</TableCell>
                    <TableCell data-label="Situação">
                      <StatusBadge tone={situacao === "ativo" ? "success" : "neutral"}>{SITUACAO_ROTULO[situacao]}</StatusBadge>
                    </TableCell>
                    <TableCell data-label="Ações" className="text-right">
                      {situacao === "ativo" && (
                        <Button variant="outline" size="sm" onClick={() => setEncerrarAlvo(a)} data-testid="aviso-encerrar">
                          <Ban className="h-4 w-4" /> Encerrar agora
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Encerrar é definitivo (o banco não deixa reabrir): confirma. */}
      <AlertDialog open={!!encerrarAlvo} onOpenChange={(o) => { if (!o) setEncerrarAlvo(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Encerrar este aviso agora?</AlertDialogTitle>
            <AlertDialogDescription>
              Ele sai na hora da tela de todos os usuários. Não dá para reativar — se precisar, envie um aviso novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={encerrar.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (encerrarAlvo) encerrar.mutate(encerrarAlvo.id);
              }}
            >
              {encerrar.isPending ? "Encerrando…" : "Encerrar agora"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MobileActionBar>
        <Button asChild variant="outline" size="icon" aria-label="Voltar">
          <Link to="/admin"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <Button className="ml-auto" onClick={() => setNovoAberto(true)}>
          <Plus className="h-4 w-4" /> Novo aviso
        </Button>
      </MobileActionBar>
    </div>
  );
}
