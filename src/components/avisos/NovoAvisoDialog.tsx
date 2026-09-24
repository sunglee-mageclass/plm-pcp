// "Novo aviso" (Admin Mestre → Avisos) — Dialog de CRIAR (padrão: novo = Dialog). Só o super admin chega aqui (a
// tela redireciona os outros) e o banco garante de novo (policy de INSERT com is_super_admin()).
// Formulário: nível, mensagem, destino (todas as lojas por padrão, ou lojas escolhidas), início da manutenção
// (só Manutenção — alvo da contagem) e validade (padrão +30 min do início; acompanha o início até ser mexida).
import { useState, type MutableRefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { DateField } from "@/components/shared/DateField";
import { HoraField } from "@/components/shared/HoraField";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { AVISOS_ATIVOS_KEY, sinalizarAvisosGlobais } from "@/hooks/useAvisosGlobais";
import {
  MENSAGEM_MAX, NIVEL_ROTULO, combinarDataHora, formInicial, montarAvisoPayload, padraoValidade, separarDataHora,
  validarAviso, type AvisoForm, type NivelAviso,
} from "@/lib/aviso-global";

export type LojaDestino = { id: string; nome: string; ativo: boolean };

export function NovoAvisoDialog({
  lojas,
  onClose,
  requestCloseRef,
}: {
  lojas: LojaDestino[];
  onClose: () => void;
  requestCloseRef: MutableRefObject<(() => void) | null>;
}) {
  const qc = useQueryClient();
  const [inicial] = useState(() => formInicial(Date.now()));
  const [form, setForm] = useState<AvisoForm>(inicial);
  const [validadeTocada, setValidadeTocada] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const dirty = JSON.stringify(form) !== JSON.stringify(inicial);
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose });
  requestCloseRef.current = requestClose;

  const set = <K extends keyof AvisoForm>(k: K, v: AvisoForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  // A validade acompanha o início (+30 min) até a pessoa mexer nela.
  const mudarInicio = (patch: Partial<Pick<AvisoForm, "inicioData" | "inicioHora">>) =>
    setForm((f) => {
      const g = { ...f, ...patch };
      const ini = validadeTocada ? null : combinarDataHora(g.inicioData, g.inicioHora);
      if (ini) {
        const v = separarDataHora(padraoValidade(ini));
        g.expiraData = v.data;
        g.expiraHora = v.hora;
      }
      return g;
    });
  const mudarValidade = (patch: Partial<Pick<AvisoForm, "expiraData" | "expiraHora">>) => {
    setValidadeTocada(true);
    setForm((f) => ({ ...f, ...patch }));
  };
  const alternarLoja = (id: string, marcado: boolean) =>
    setForm((f) => ({ ...f, lojas: marcado ? [...f.lojas, id] : f.lojas.filter((x) => x !== id) }));
  const lojasAtivas = lojas.filter((l) => l.ativo);

  const enviar = async () => {
    if (enviando) return;
    const agora = Date.now();
    const erro = validarAviso(form, agora);
    if (erro) {
      toast.error(erro);
      return;
    }
    setEnviando(true);
    try {
      const { error } = await supabase.from("avisos_globais" as never).insert(montarAvisoPayload(form, agora) as never);
      if (error) throw error;
      await sinalizarAvisosGlobais();
      qc.invalidateQueries({ queryKey: ["admin", "avisos"] });
      qc.invalidateQueries({ queryKey: AVISOS_ATIVOS_KEY });
      toast.success("Aviso enviado — já aparece para quem está com o sistema aberto.");
      onClose();
    } catch (e) {
      toast.error(mensagemErro(e, "Erro ao enviar o aviso"));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <DialogContent fixedFooter mobileFull>
      <DialogHeader>
        <div className="space-y-1">
          <Breadcrumb items={[{ label: "Admin" }, { label: "Avisos" }, { label: "Novo aviso" }]} />
          <div className="flex items-center gap-2">
            <DialogTitle>Novo aviso</DialogTitle>
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </div>
        </div>
      </DialogHeader>
      <DialogBody className="space-y-4 py-4">
        <div className="space-y-1">
          <Label htmlFor="aviso-nivel">Nível</Label>
          <Select value={form.nivel} onValueChange={(v) => set("nivel", v as NivelAviso)}>
            <SelectTrigger id="aviso-nivel" data-testid="aviso-nivel">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manutencao">{NIVEL_ROTULO.manutencao} — faixa vermelha fixa, contagem e cartão</SelectItem>
              <SelectItem value="informativo">{NIVEL_ROTULO.informativo} — faixa discreta, o usuário pode fechar</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="aviso-mensagem">Mensagem</Label>
          <Textarea
            id="aviso-mensagem"
            value={form.mensagem}
            maxLength={MENSAGEM_MAX}
            rows={3}
            placeholder="Ex.: O sistema vai passar por manutenção. Salve o que estiver fazendo antes do horário."
            onChange={(e) => set("mensagem", e.target.value)}
          />
          <p className="text-right text-xs tabular-nums text-muted-foreground">
            {form.mensagem.length}/{MENSAGEM_MAX}
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="aviso-todas">Todas as lojas</Label>
            <Switch id="aviso-todas" checked={form.todasLojas} onCheckedChange={(v) => set("todasLojas", v)} />
          </div>
          {!form.todasLojas && (
            <div className="grid gap-1 rounded-md border p-2 sm:grid-cols-2" data-testid="aviso-lojas">
              {lojasAtivas.map((l) => (
                <label key={l.id} className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent sm:min-h-9">
                  <Checkbox checked={form.lojas.includes(l.id)} onCheckedChange={(v) => alternarLoja(l.id, v === true)} />
                  <span className="min-w-0 truncate">{l.nome}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {form.nivel === "manutencao" && (
          <div className="space-y-1">
            <Label htmlFor="aviso-inicio-data">Início da manutenção</Label>
            <div className="flex flex-wrap items-center gap-2">
              <DateField
                id="aviso-inicio-data"
                className="w-40"
                value={form.inicioData}
                onChange={(e) => mudarInicio({ inicioData: e.target.value })}
                aria-label="Data do início da manutenção"
              />
              <HoraField
                value={form.inicioHora}
                onChange={(v) => mudarInicio({ inicioHora: v })}
                aria-label="Hora do início da manutenção"
              />
            </div>
            <p className="text-xs text-muted-foreground">A faixa mostra a contagem até esse horário.</p>
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="aviso-expira-data">Validade (o aviso some sozinho)</Label>
          <div className="flex flex-wrap items-center gap-2">
            <DateField
              id="aviso-expira-data"
              className="w-40"
              value={form.expiraData}
              onChange={(e) => mudarValidade({ expiraData: e.target.value })}
              aria-label="Data da validade"
            />
            <HoraField
              value={form.expiraHora}
              onChange={(v) => mudarValidade({ expiraHora: v })}
              aria-label="Hora da validade"
            />
          </div>
          <p className="text-xs text-muted-foreground">Padrão: 30 minutos depois do início. Máximo: 7 dias.</p>
        </div>
      </DialogBody>
      <DialogFooter className="!flex-row items-center border-t bg-background -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 px-4 sm:px-6 py-3">
        <Button variant="outline" onClick={requestClose} aria-label="Voltar" className="max-sm:aspect-square max-sm:px-0">
          <ArrowLeft className="h-4 w-4 sm:mr-1" />
          <span className="max-sm:sr-only">Voltar</span>
        </Button>
        <Button
          onClick={() => void enviar()}
          disabled={enviando}
          aria-label="Enviar aviso"
          data-testid="aviso-enviar"
          className="ml-auto max-sm:aspect-square max-sm:px-0"
        >
          <Send className="h-4 w-4 sm:mr-1" />
          <span className="max-sm:sr-only">{enviando ? "Enviando…" : "Enviar aviso"}</span>
        </Button>
      </DialogFooter>
      <UnsavedChangesGuard confirm={confirm} message="O aviso ainda não foi enviado." />
    </DialogContent>
  );
}
