// Consumo zerado (Etapa 2b, 03/dez) — o consumo de tecido nasce VAZIO em cada nível (Plan. Tecido → BOM → CAD) e o
// planejado do nível de cima vira só uma SUGESTÃO ("Foi planejado o uso de X na seção N" + botão "Reutilizar"; padrão
// InfoHover). Função pura: usada pelo campo "Consumo" do BOM (nível de cima = Plan. Tecido) e pelo "Consumo CAD"
// (nível de cima = BOM).
const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

/**
 * O valor a sugerir, ou `null` (não sugere). Sugere quando o campo está 0/vazio E o nível de cima tem um planejado > 0
 * (e diferente do que já está no campo). Campo preenchido nunca é sugerido de volta.
 */
export function sugestaoConsumo(i: { atual: number | null | undefined; planejado: number | null | undefined }): number | null {
  const atual = num(i.atual);
  const planejado = num(i.planejado);
  if (atual > 0) return null;
  if (planejado <= 0 || planejado === atual) return null;
  return planejado;
}
