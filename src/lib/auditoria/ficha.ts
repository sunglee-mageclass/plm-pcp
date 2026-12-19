// A "ficha" de uma linha da Auditoria: como mostrar cada campo (antes → depois, só o valor criado, ou o que foi apagado). Mesmo texto na tela e no Excel.
// Puro: sem React, sem Supabase. Os valores já vêm legíveis de `paresDaLinha` (UUID → nome, data no fuso da loja, valor escondido = aviso).
import { TEXTO_VALOR_OCULTO } from "@/lib/audit-legivel";
import type { ParDaLinha } from "@/lib/auditoria/agrupar";

/** `excluido` = a linha apagou o registro (a ficha mostra o que ele TINHA); `criado` = só o que passou a valer; `alterado` = de → para. */
export type ModoFicha = "excluido" | "criado" | "alterado";

export function modoDaFicha(acao: string | null | undefined): ModoFicha {
  if (acao === "excluir") return "excluido";
  if (acao === "criar") return "criado";
  return "alterado";
}

/** O valor (ou os valores) de UM campo, em texto. Campo com valor escondido pelo banco diz que falta permissão — nunca "—" (que diria "vazio"). */
export function valorDoPar(modo: ModoFicha, p: ParDaLinha): { antes: string | null; depois: string | null } {
  if (p.oculto) return { antes: null, depois: TEXTO_VALOR_OCULTO };
  if (modo === "excluido") return { antes: null, depois: p.de ?? p.para };
  if (modo === "criado") return { antes: null, depois: p.para };
  return { antes: p.de, depois: p.para };
}

/** "Nº do pedido: 123" · "Quantidade: 10 → 12" · "Valor: sem permissão para ver valores". */
export function textoDoPar(modo: ModoFicha, p: ParDaLinha): string {
  const v = valorDoPar(modo, p);
  return v.antes === null ? `${p.rotulo}: ${v.depois}` : `${p.rotulo}: ${v.antes} → ${v.depois}`;
}
