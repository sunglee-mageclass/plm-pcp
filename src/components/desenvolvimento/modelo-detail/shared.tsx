import { useState, type ReactNode } from "react";
import { ChevronsUpDown } from "lucide-react";
import { fmtNum } from "@/lib/format";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { semAcento } from "@/lib/busca";
import { cn } from "@/lib/utils";
import { CLASSE_PLACEHOLDER } from "@/lib/placeholder";
import type { Opt } from "./types";

/**
 * `compacto` (opt-in, só para colunas estreitas que precisam alinhar a caixa pelo topo — linha Tecido/Consumo/% Loss/Custo): o rótulo fica
 * SEMPRE em 1 linha (`truncate` + `title` com o texto inteiro; se quebrasse, a caixa dessa coluna desceria 1 linha em relação às vizinhas) e a
 * coluna do próprio Field é `grid-cols-1` (= `minmax(0,1fr)`: um select de `whitespace-nowrap` não alarga a célula). Sem a prop, nada muda.
 */
export function Field({ label, children, full, compacto }: { label: string; children: ReactNode; full?: boolean; compacto?: boolean }) {
  return (
    <div className={`grid gap-1 ${compacto ? "grid-cols-1" : ""} ${full ? "sm:col-span-2" : ""}`}>
      <Label className={compacto ? "truncate text-xs" : "text-xs"} title={compacto ? label : undefined}>{label}</Label>
      {children}
    </div>
  );
}

export function FieldSelectOpt({ label, value, onChange, options, compacto }: {
  label: string;
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  options: Opt[];
  /** Ver `Field`. */
  compacto?: boolean;
}) {
  const select = (
    <Select value={value ?? ""} onValueChange={(v) => onChange(v === "__none__" ? null : v)}>
      <SelectTrigger><SelectValue placeholder="Selecione…" /></SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">— Nenhum —</SelectItem>
        {options.map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
      </SelectContent>
    </Select>
  );
  // `compacto`: o valor escolhido pode aparecer cortado na coluna estreita — o `title` com o nome inteiro mora num `div` em volta do Select
  // (não no gatilho, que desabilitado não recebe hover). Sem `compacto` o DOM é o de sempre (sem o `div`).
  return (
    <Field label={label} compacto={compacto}>
      {compacto ? <div title={options.find((o) => o.id === value)?.nome}>{select}</div> : select}
    </Field>
  );
}

/**
 * Como o FieldSelectOpt, mas com LUPA (busca por nome, sem acento) — para listas longas (aviamento/insumo).
 * Drop-in: mesma assinatura. Reusa o padrão do seletor de tecido (Popover + Command + semAcento), inclusive o
 * tratamento do bug Radix #1159 (Sheet come wheel/touch) via overscroll-contain/touch-pan-y + stopPropagation.
 */
export function FieldComboboxOpt({ label, value, onChange, options, placeholder = "Buscar…" }: {
  label: string;
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  options: Opt[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const sel = options.find((o) => o.id === value) ?? null;
  const escolher = (v: string | null) => { onChange(v); setOpen(false); };
  return (
    <Field label={label}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            className="flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm shadow-sm ring-offset-background cursor-pointer focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:h-11"
          >
            <span className={cn("line-clamp-1", !sel && CLASSE_PLACEHOLDER)}>{sel ? sel.nome : "Selecione…"}</span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[260px] p-0">
          <Command filter={(_id, search, keywords) => (semAcento((keywords ?? []).join(" ")).includes(semAcento(search.trim())) ? 1 : 0)}>
            <CommandInput placeholder={placeholder} />
            {/* Bug Radix primitives#1159: o Sheet (Dialog) instala o react-remove-scroll e a lista nao rola;
                overscroll-contain/touch-pan-y + stopPropagation devolvem o scroll a lista (ver TecidosBomSecao). */}
            <CommandList
              className="max-h-[min(50vh,18rem)] overscroll-contain touch-pan-y"
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            >
              <CommandEmpty>Nada encontrado.</CommandEmpty>
              <CommandGroup>
                <CommandItem value="__none__" keywords={["Nenhum"]} onSelect={() => escolher(null)}>— Nenhum —</CommandItem>
                {options.map((o) => (
                  <CommandItem key={o.id} value={o.id} keywords={[o.nome]} onSelect={() => escolher(o.id)}>{o.nome}</CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  );
}

export function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "font-semibold text-base" : ""}`}>
      <span>{label}</span>
      <span>R$ {fmtNum(value)}</span>
    </div>
  );
}
