// Mural — o PINCEL que abre a janela de aparência de uma faixa ou de um painel (Task 12C; desenho § 5.9). Fica ao lado do título; discreto (mais forte com o mouse em cima ou o foco do teclado; em tela de toque fica sempre visível).
// Só existe no DOM quando a pessoa tem a opção Aparência do Mural (23/dez; `useMuralPermissoes`) e o alvo tem onde gravar (quem o monta só o chama para faixa e painel de COLEÇÃO CADASTRADA, e painel de subcoleção cadastrada ou "Sem subcoleção"): quem não tem a opção, coleção só em texto e o
// painel "subcoleção não cadastrada" não têm pincel. Com a opção e SEM a BASE (editar o Planejamento ou o Desenvolvimento) ele fica à vista, DESLIGADO (`aria-disabled`, nunca `disabled`: o clique precisa chegar) e o clique só mostra o aviso (toast de id "mural-perm"), sem abrir a janela. O desligado é um bloco SÓLIDO (`bg-muted` + `text-muted-foreground`, sem `border`/`shadow`, o padrão de `docs/design/ui-padroes.md`: nunca `opacity`); por isso o `style` com a cor do título só vale LIGADO (um `style` inline venceria a classe) e o `aria-disabled:opacity-100` só desfaz o `opacity-40` de repouso do pincel. O clique depois de arrastar o quadro é engolido pela guarda do `useVistaQuadro`, como o de qualquer botão do quadro. Com a janela aberta o CSS (`[data-mural-aparencia-aberta]`) apaga os pincéis
// e tira o clique deles: a janela é de UM alvo por vez.
// A cor do pincel é a do título dele (a variável da aparência, com a cor de hoje como reserva): sobre um fundo escuro escolhido o pincel não some.
import { Paintbrush } from "lucide-react";
import { toast } from "sonner";
import { useMuralPermissoes } from "@/hooks/useMuralPermissoes";
import type { AlvoAparencia } from "@/lib/mural/tipos";

/** O alvo da janela de aparência: o que o quadro guarda enquanto ela está aberta. `titulo` = o nome que a janela e o pincel dizem. */
export type AlvoDaAparencia = { alvo: AlvoAparencia; colecaoId: string; subcolecaoId: string | null; titulo: string };

const COR_DO_PINCEL: Record<AlvoAparencia, string> = {
  faixa: "var(--mural-faixa-titulo-cor, var(--foreground))",
  painel: "var(--mural-painel-titulo-cor, var(--card-foreground))",
};

export function MuralPincel({ alvo, onAbrir }: { alvo: AlvoDaAparencia; onAbrir?: (alvo: AlvoDaAparencia) => void }) {
  const { aparencia: pode, aviso: { aparencia: aviso } } = useMuralPermissoes();
  const desligado = !pode;   // a opção sem a BASE: à vista, desligado (o clique só avisa)
  if ((!pode && !aviso) || !onAbrir) return null;
  return (
    <button
      type="button"
      data-mural-pincel
      aria-disabled={desligado ? true : undefined}
      aria-label={`Aparência de ${alvo.titulo}: mudar cores e letra`}
      title={desligado ? `Mudar cores e letra — ${aviso}` : "Mudar cores e letra"}
      onClick={() => { if (desligado) { if (aviso) toast.info(aviso, { id: "mural-perm" }); return; } onAbrir(alvo); }}
      style={desligado ? undefined : { color: COR_DO_PINCEL[alvo.alvo] }}
      className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm opacity-40 hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring any-pointer-coarse:size-9 any-pointer-coarse:opacity-100 aria-disabled:opacity-100 aria-disabled:hover:opacity-100 aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground"
    >
      <Paintbrush size={14} aria-hidden="true" />
    </button>
  );
}
