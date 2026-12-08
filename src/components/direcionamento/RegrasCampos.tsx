// Reforma do Direcionamento — T5: campos compartilhados do drawer de regras (número com limites, loja única, lojas em ordem de prioridade).
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NumberInput } from "@/components/shared/NumberInput";
import { cn } from "@/lib/utils";

export type LojaOpt = { id: string; nome: string; ativo: boolean };

/** O que todo sub-componente do drawer precisa saber da loja (lojas do cadastro, tamanhos da grade, permissão). */
export type CtxRegras = {
  lojas: LojaOpt[];
  /** `tenant_config.tamanhos_grade` já normalizado (ordem do cadastro). */
  tamanhos: string[];
  podeEditar: boolean;
  nomeLoja: (id: string) => string;
  lojaExiste: (id: string) => boolean;
};

export const ROTULO_LOJA_REMOVIDA = "loja removida";

const limita = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Campo numérico com faixa (a MESMA que o servidor aceita) — o `NumberInput` do projeto, sem valor solto. */
export function NumField({
  value,
  onChange,
  min = 0,
  max = 9999,
  integer = true,
  className,
  ...rest
}: {
  value: number | undefined;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  className?: string;
  "data-testid"?: string;
  "aria-label"?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <NumberInput
      {...rest}
      integer={integer}
      value={value ?? ""}
      className={cn("w-24", className)}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (!Number.isFinite(n)) return;
        onChange(limita(integer ? Math.trunc(n) : n, min, max));
      }}
    />
  );
}

/** Seleção de UMA loja; um id que não existe mais aparece como "loja removida" (não trava, a pessoa troca). */
export function LojaSelect({
  value,
  onChange,
  ctx,
  placeholder = "Escolha a loja",
  ...rest
}: {
  value: string | undefined;
  onChange: (id: string) => void;
  ctx: CtxRegras;
  placeholder?: string;
  "data-testid"?: string;
  "aria-label"?: string;
}) {
  const orfa = !!value && !ctx.lojaExiste(value);
  return (
    <Select value={value ?? ""} onValueChange={onChange} disabled={!ctx.podeEditar}>
      <SelectTrigger className="w-56" {...rest}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {orfa && <SelectItem value={value!}>{ROTULO_LOJA_REMOVIDA}</SelectItem>}
        {ctx.lojas
          .filter((l) => l.ativo || l.id === value)
          .map((l) => (
            <SelectItem key={l.id} value={l.id}>
              {l.nome}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

/** Lojas da regra, EM ORDEM de prioridade (a ordem importa: desempate e "loja principal"). Loja apagada fica visível como "loja removida". */
export function LojasPicker({
  value,
  onChange,
  ctx,
  rotulo,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  ctx: CtxRegras;
  rotulo: string;
}) {
  const faltam = ctx.lojas.filter((l) => l.ativo && !value.includes(l.id));
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const n = [...value];
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  return (
    <div className="space-y-2" data-testid="lojas-picker">
      <p className="text-sm font-medium">{rotulo}</p>
      <div className="flex flex-wrap items-center gap-2">
        {value.length === 0 && (
          <span className="text-sm text-muted-foreground">Nenhuma loja escolhida.</span>
        )}
        {value.map((id, i) => {
          const orfa = !ctx.lojaExiste(id);
          return (
            <Badge
              key={id}
              variant={orfa ? "destructive" : "secondary"}
              className="gap-1 py-1"
              data-testid="loja-chip"
              data-loja={id}
            >
              <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
              {orfa ? ROTULO_LOJA_REMOVIDA : ctx.nomeLoja(id)}
              {ctx.podeEditar && value.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label={`Subir prioridade de ${ctx.nomeLoja(id)}`}
                    disabled={i === 0}
                    onClick={() => mover(i, -1)}
                    className="rounded p-0.5 hover:bg-background/40 disabled:opacity-40"
                  >
                    <ArrowLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Descer prioridade de ${ctx.nomeLoja(id)}`}
                    disabled={i === value.length - 1}
                    onClick={() => mover(i, 1)}
                    className="rounded p-0.5 hover:bg-background/40 disabled:opacity-40"
                  >
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </>
              )}
              {ctx.podeEditar && (
                <button
                  type="button"
                  aria-label={`Remover ${orfa ? ROTULO_LOJA_REMOVIDA : ctx.nomeLoja(id)} da regra`}
                  onClick={() => onChange(value.filter((x) => x !== id))}
                  className="rounded p-0.5 hover:bg-background/40"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </Badge>
          );
        })}
        {ctx.podeEditar && faltam.length > 0 && (
          <Select value="" onValueChange={(id) => onChange([...value, id])}>
            <SelectTrigger
              className="h-8 w-44"
              aria-label="Adicionar loja"
              data-testid="lojas-adicionar"
            >
              <SelectValue placeholder="+ Adicionar loja" />
            </SelectTrigger>
            <SelectContent>
              {faltam.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
    </div>
  );
}

/** Botão a botão "Sim / Não" (campo booleano): grava true/false de verdade, nunca texto. */
export function SimNao({
  value,
  onChange,
  disabled,
  testidPrefix,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  testidPrefix: string;
}) {
  return (
    <div className="inline-flex rounded-md border p-0.5" role="group">
      <Button
        type="button"
        size="sm"
        variant={value ? "default" : "ghost"}
        aria-pressed={value}
        disabled={disabled}
        data-testid={`${testidPrefix}-sim`}
        onClick={() => onChange(true)}
      >
        Sim
      </Button>
      <Button
        type="button"
        size="sm"
        variant={!value ? "default" : "ghost"}
        aria-pressed={!value}
        disabled={disabled}
        data-testid={`${testidPrefix}-nao`}
        onClick={() => onChange(false)}
      >
        Não
      </Button>
    </div>
  );
}
