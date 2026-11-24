// Gráfico do relatório: tipo + medida (das escolhidas) + Top N. "Linha" só com o 1º eixo de tempo; com 2+ eixos os subtotais são
// obrigatórios (o gráfico lê o 1º nível dos subtotais) — o checkbox fica marcado e travado, com o aviso.
import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ConfigRelatorio, Grafico } from "@/lib/relatorio/config";
import { MEDIDA_BY_KEY, type MedidaKey } from "@/lib/relatorio/catalogo";
import { temEixoTempo } from "@/lib/relatorio/gates";

const TIPOS: { value: Grafico["tipo"]; label: string }[] = [
  { value: "barras", label: "Barras" },
  { value: "barras_empilhadas", label: "Barras empilhadas" },
  { value: "barras_horizontais", label: "Barras horizontais" },
  { value: "pizza", label: "Pizza" },
  { value: "rosca", label: "Rosca" },
  { value: "linha", label: "Linha (evolução no tempo)" },
  { value: "tabela", label: "Só tabela (sem gráfico)" },
];

export function GraficoSeletor({
  config, onChange,
}: { config: ConfigRelatorio; onChange: (patch: { grafico?: Partial<Grafico>; opcoes?: Partial<ConfigRelatorio["opcoes"]> }) => void }) {
  const { grafico, medidas, eixos, opcoes } = config;
  const comTempo = temEixoTempo(eixos);
  const varios = eixos.length >= 2;
  const semGrafico = grafico.tipo === "tabela";
  // Aviso (só UI): o tipo era "linha" e o normalizarConfig o trocou por barras porque o 1º eixo deixou de ser de tempo.
  const tipoAnterior = useRef(grafico.tipo);
  const [avisoLinha, setAvisoLinha] = useState(false);
  useEffect(() => {
    if (tipoAnterior.current === "linha" && grafico.tipo === "barras" && !comTempo) setAvisoLinha(true);
    else if (grafico.tipo !== "barras" || comTempo) setAvisoLinha(false);
    tipoAnterior.current = grafico.tipo;
  }, [grafico.tipo, comTempo]);
  const medidaAtual: MedidaKey | undefined = grafico.medida && medidas.includes(grafico.medida) ? grafico.medida : medidas[0];

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1">
          <Label className="text-xs">Tipo</Label>
          <Select value={grafico.tipo} onValueChange={(v) => onChange({ grafico: { tipo: v as Grafico["tipo"] } })}>
            <SelectTrigger className="h-8 max-md:h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TIPOS.map((t) => (
                <SelectItem key={t.value} value={t.value} disabled={t.value === "linha" && !comTempo}>
                  {t.label}{t.value === "linha" && !comTempo ? " — exige o 1º eixo de tempo" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Medida do gráfico</Label>
          <Select
            value={medidaAtual ?? ""}
            onValueChange={(v) => onChange({ grafico: { medida: v as MedidaKey } })}
            disabled={semGrafico || medidas.length === 0}
          >
            <SelectTrigger className="h-8 max-md:h-11"><SelectValue placeholder="Escolha uma medida" /></SelectTrigger>
            <SelectContent>
              {medidas.map((k) => <SelectItem key={k} value={k}>{MEDIDA_BY_KEY[k]?.rotulo ?? k}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Top N (resto vira “Outros”)</Label>
          <Input
            type="number" inputMode="numeric" min={1} max={500} placeholder="10" className="h-8 max-md:h-11"
            disabled={semGrafico || grafico.tipo === "linha"}
            value={grafico.top ?? ""}
            onChange={(e) => {
              const n = e.target.value === "" ? undefined : Math.min(500, Math.max(1, Math.trunc(Number(e.target.value)) || 1));
              onChange({ grafico: { top: n } });
            }}
          />
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm max-md:min-h-11">
        <Checkbox
          className="mt-0.5"
          checked={varios ? true : opcoes.subtotais !== false}
          disabled={varios}
          onCheckedChange={(c) => onChange({ opcoes: { subtotais: c === true } })}
        />
        <span>
          Mostrar subtotais por nível
          {varios && (
            <span className="block text-xs text-muted-foreground">
              Obrigatório com 2 ou mais eixos: o gráfico usa o total do 1º eixo.
            </span>
          )}
        </span>
      </label>
      {avisoLinha && (
        <p role="status" className="text-xs text-warning">Gráfico de linha exige o 1º eixo de tempo — alterado para barras.</p>
      )}
      {!comTempo && (
        <p className="text-xs text-muted-foreground">Para o gráfico de linha, coloque um eixo de tempo (Semana, Mês, Ano ou Mês de lançamento) em 1º lugar.</p>
      )}
    </div>
  );
}
