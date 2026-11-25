// Salvar / atualizar / renomear um relatório (Dialog = "novo/salvar"; spec §8). Chama `relatorio_salvar` com o DOCUMENTO recebido
// (o ATUAL do construtor, ou o conteúdo do próprio salvo no "Renomear", enviado como está). Sucesso → invalida a lista e fecha.
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { validarDocumento, type DocumentoRelatorio } from "@/lib/relatorio/documento";
import { montarConfigParaSalvar } from "@/lib/relatorio/documento-editor";
import { QK_RELATORIOS, textoErroSalvos } from "@/lib/relatorio/salvos";

export type SalvoEmEdicao = { id?: string; nome: string; descricao?: string | null; compartilhado?: boolean };
export type ResultadoSalvar = { id: string; nome: string; descricao: string | null; compartilhado: boolean };

const MAX_NOME = 80;
const MAX_DESC = 500;

export function SalvarRelatorioDialog({
  open, onOpenChange, documento, inicial, modo = "salvar", onSalvo,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Gravado em `_config`. No "salvar" é o DocumentoRelatorio do construtor (validado aqui); no "renomear" é o conteúdo do próprio
   *  salvo (documento ou config antiga), mantido como está. */
  documento: unknown;
  /** Com `id` = atualiza esse relatório (dono); sem `id` = cria um novo (nome/descrição sugeridos). */
  inicial?: SalvoEmEdicao;
  /** "renomear" não revalida a config (ela não muda). */
  modo?: "salvar" | "renomear";
  onSalvo?: (r: ResultadoSalvar) => void;
}) {
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [loja, setLoja] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNome(inicial?.nome ?? "");
    setDescricao(inicial?.descricao ?? "");
    setLoja(inicial?.compartilhado === true);
    setErro(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const salvar = useMutation({
    mutationFn: async ({ id, cfg }: { id: string | null; cfg: unknown }) => {
      const { data, error } = await supabase.rpc("relatorio_salvar" as never, {
        _id: id, _nome: nome.trim(), _descricao: descricao.trim() || null, _config: cfg, _compartilhado: loja,
      } as never);
      if (error) throw error;
      return data as unknown as string;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: [QK_RELATORIOS] });
      toast.success(modo === "renomear" ? "Relatório atualizado." : "Relatório salvo.");
      onSalvo?.({ id, nome: nome.trim(), descricao: descricao.trim() || null, compartilhado: loja });
      onOpenChange(false);
    },
    onError: (e) => setErro(textoErroSalvos(e, "Não foi possível salvar o relatório.")),
  });

  /** `comoNovo` ignora o id (cria uma cópia) — usado em "Salvar como novo". */
  const enviar = (comoNovo: boolean) => {
    if (salvar.isPending) return; // duplo Enter / duplo clique não cria 2 relatórios
    if (!nome.trim()) { setErro("Informe o nome do relatório."); return; }
    if (nome.trim().length > MAX_NOME) { setErro(`O nome pode ter no máximo ${MAX_NOME} caracteres.`); return; }
    let cfg: unknown = documento;
    if (modo === "salvar") {
      const v = validarDocumento(montarConfigParaSalvar(documento as DocumentoRelatorio, nome));
      if (!v.ok) { setErro(`O relatório não está válido: ${v.erro}`); return; }
      cfg = v.doc;
    }
    setErro(null);
    salvar.mutate({ id: comoNovo ? null : inicial?.id ?? null, cfg });
  };

  const editando = !!inicial?.id;
  const opcoes: { v: boolean; titulo: string; desc: string }[] = [
    { v: false, titulo: "Privado", desc: "Só você vê." },
    { v: true, titulo: "Da loja", desc: "Todos da loja podem abrir." },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!salvar.isPending) onOpenChange(o); }}>
      <DialogContent fixedFooter mobileFull className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{modo === "renomear" ? "Renomear relatório" : "Salvar relatório"}</DialogTitle>
          <DialogDescription>
            {modo === "renomear" ? "Altere o nome, a descrição ou quem pode ver." : "Guarda todos os blocos (eixos, medidas, filtros, período e gráfico) como estão agora."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="grid gap-1.5">
            <Label htmlFor="rel-nome">Nome</Label>
            <Input id="rel-nome" value={nome} maxLength={MAX_NOME} autoFocus onChange={(e) => setNome(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") enviar(false); }} className="max-md:h-11" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rel-desc">Descrição (opcional)</Label>
            <Textarea id="rel-desc" value={descricao} maxLength={MAX_DESC} rows={3} onChange={(e) => setDescricao(e.target.value)} />
          </div>
          <div className="grid gap-1.5" role="radiogroup" aria-label="Quem pode ver">
            <Label>Quem pode ver</Label>
            <div className="grid grid-cols-2 gap-2">
              {opcoes.map((o) => (
                <button key={o.titulo} type="button" role="radio" aria-checked={loja === o.v} onClick={() => setLoja(o.v)}
                  className={cn("rounded-md border p-2.5 text-left text-sm transition-colors max-md:min-h-11",
                    loja === o.v ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
                  <span className="block font-medium">{o.titulo}</span>
                  <span className="block text-xs text-muted-foreground">{o.desc}</span>
                </button>
              ))}
            </div>
          </div>
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
        </DialogBody>
        <DialogFooter className="max-md:flex-col-reverse">
          <Button type="button" variant="outline" disabled={salvar.isPending} onClick={() => onOpenChange(false)} className="max-md:min-h-11">Cancelar</Button>
          {editando && modo === "salvar" && (
            <Button type="button" variant="outline" disabled={salvar.isPending} onClick={() => enviar(true)} className="max-md:min-h-11">Salvar como novo</Button>
          )}
          <Button type="button" disabled={salvar.isPending} onClick={() => enviar(false)} className="max-md:min-h-11">
            {salvar.isPending && <Loader2 className="animate-spin" />}
            {editando && modo === "salvar" ? "Atualizar" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
