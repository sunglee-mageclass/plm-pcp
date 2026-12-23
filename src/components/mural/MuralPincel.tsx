// Mural — o PINCEL que abre a janela de aparência de uma faixa ou de um painel (Task 12C; desenho § 5.9). Fica ao lado do título; discreto (mais forte com o mouse em cima ou o foco do teclado; em tela de toque fica sempre visível).
// Só existe no DOM quando a pessoa pode editar (`!useReadOnly()`) e o alvo tem onde gravar (quem o monta só o chama para faixa e painel de COLEÇÃO CADASTRADA, e painel de subcoleção cadastrada ou "Sem subcoleção"): leitor, coleção só em texto e o
// painel "subcoleção não cadastrada" não têm pincel. O clique depois de arrastar o quadro é engolido pela guarda do `useVistaQuadro`, como o de qualquer botão do quadro. Com a janela aberta o CSS (`[data-mural-aparencia-aberta]`) apaga os pincéis
// e tira o clique deles: a janela é de UM alvo por vez.
// A cor do pincel é a do título dele (a variável da aparência, com a cor de hoje como reserva): sobre um fundo escuro escolhido o pincel não some.
import { Paintbrush } from "lucide-react";
import { useReadOnly } from "@/components/RequirePermission";
import type { AlvoAparencia } from "@/lib/mural/tipos";

/** O alvo da janela de aparência: o que o quadro guarda enquanto ela está aberta. `titulo` = o nome que a janela e o pincel dizem. */
export type AlvoDaAparencia = { alvo: AlvoAparencia; colecaoId: string; subcolecaoId: string | null; titulo: string };

const COR_DO_PINCEL: Record<AlvoAparencia, string> = {
  faixa: "var(--mural-faixa-titulo-cor, var(--foreground))",
  painel: "var(--mural-painel-titulo-cor, var(--card-foreground))",
};

export function MuralPincel({ alvo, onAbrir }: { alvo: AlvoDaAparencia; onAbrir?: (alvo: AlvoDaAparencia) => void }) {
  const somenteLeitura = useReadOnly();
  if (somenteLeitura || !onAbrir) return null;
  return (
    <button
      type="button"
      data-mural-pincel
      aria-label={`Aparência de ${alvo.titulo}: mudar cores e letra`}
      title="Mudar cores e letra"
      onClick={() => onAbrir(alvo)}
      style={{ color: COR_DO_PINCEL[alvo.alvo] }}
      className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm opacity-40 hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring any-pointer-coarse:size-9 any-pointer-coarse:opacity-100"
    >
      <Paintbrush size={14} aria-hidden="true" />
    </button>
  );
}
