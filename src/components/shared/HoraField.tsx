import { Input } from "@/components/ui/input";
import { maskHora } from "@/lib/hora";
import { cn } from "@/lib/utils";

/**
 * Campo de HORA "hh:mm" (24 h), par do <DateField>: texto mascarado — o <input type="time"> nativo segue o idioma do
 * aparelho (AM/PM num celular em inglês), o mesmo motivo que aposentou o <input type="date">.
 * Emite o texto digitado (pode vir incompleto, ex. "14:"): quem salva valida com `horaValida` (@/lib/hora).
 */
export function HoraField({
  value,
  onChange,
  id,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (hhmm: string) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <Input
      id={id}
      value={value}
      onChange={(e) => onChange(maskHora(e.target.value))}
      inputMode="numeric"
      autoComplete="off"
      placeholder="hh:mm"
      maxLength={5}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn("w-24 tabular-nums", className)}
    />
  );
}
