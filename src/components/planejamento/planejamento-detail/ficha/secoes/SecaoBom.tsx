// F3.2 — cabeçalho de seção vinda do Desenvolvimento no Sheet do Planejamento (mockup Main/Anotado:
// título + selo à direita; chip "do Desenvolvimento" REMOVIDO 25/set — fusão Planejamento+Dev tornou
// a origem irrelevante). Recolhida por padrão (decisão travada 6). O botão de
// abrir e o selo são IRMÃOS (o selo pode ter o "i" do CondicaoInfo, que é um <button> — botão dentro de
// botão é HTML inválido). `open`/`onOpenChange` opcionais p/ a F3.3 abrir a seção por link.
import { useRef, useState, type ReactNode } from "react";
import { usePedidoAbertura } from "@/components/planejamento/planejamento-detail/secoes-abertas";
import { CabecalhoSecao } from "@/components/planejamento/planejamento-detail/CabecalhoSecao";

export function SecaoBom({ id, titulo, numero, selo, defaultOpen = false, open: openProp, onOpenChange, oculta = false, children }: {
  id: string;
  titulo: string;
  /** F3.3 — numeração dinâmica "N." (selos-secoes.ts `numerarSecoes`). */
  numero?: number;
  selo?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
  /** F3.4 — seção fora do fluxo desta origem (comprado: "Fluxo de Revenda"). Os hooks rodam antes do retorno. */
  oculta?: boolean;
  children: ReactNode;
}) {
  const [openLocal, setOpenLocal] = useState(defaultOpen);
  const open = openProp ?? openLocal;
  const alternar = () => {
    const v = !open;
    if (openProp === undefined) setOpenLocal(v);
    onOpenChange?.(v);
  };
  // F3.3 — link "Para enviar, falta…" pede esta seção: abre e rola até ela.
  const ref = useRef<HTMLElement>(null);
  usePedidoAbertura(id, () => {
    if (openProp === undefined) setOpenLocal(true);
    onOpenChange?.(true);
  }, ref);
  // F3.4 — depois dos hooks (regra dos hooks): a seção some sem mudar a ordem deles.
  if (oculta) return null;
  return (
    <section ref={ref} className="space-y-3" data-secao={id}>
      {/* Cabeçalho = `BotaoNavegacao` (não <button>): a seção mora num fieldset de somente leitura e continua abrindo/fechando para quem só VÊ (C-056). */}
      <CabecalhoSecao aberto={open} onAlternar={alternar} titulo={titulo} numero={numero} selo={selo} />
      {open && children}
    </section>
  );
}
