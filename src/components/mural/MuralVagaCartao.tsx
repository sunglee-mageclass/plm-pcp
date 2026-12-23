// Mural — a VAGA no quadro (Task 10; desenho § 5.5): um lugar reservado, tracejado, na fila do tecido dela. Clicar nela abre "Deseja criar este card?" (ou "Deseja criar esta repetição?").
//  · NÃO leva `data-mural-pega` nem `data-mural-peca`: arrastar sobre a vaga move o quadro (só a PEÇA se arrasta) e o painel lateral da peça nunca procura a vaga.
//  · Quem abre (23/dez): a vaga de Novidade, a opção Vagas + a BASE (`podeEditar`); a de Repetição, Vagas OU Duplicar (`podeAbrirRepeticao`). Com a opção Vagas e SEM a BASE (`aviso`) a vaga é um botão DESLIGADO (`aria-disabled`) e o clique só mostra o aviso
//    (a decisão é do anfitrião, `MuralVagasHost`). Sem a opção ela é só para olhar: nada abre, nada exclui, nada avisa.
//  · O visual do desligado (a vaga e o "×") é o bloco SÓLIDO de token (`aria-disabled:bg-muted` + `text-muted-foreground`, sem borda nem sombra), nunca `opacity` (`docs/design/ui-padroes.md`); as classes ficam LITERAIS no `className` (`mural-vaga-contraste.test.ts` lê o fonte).
//  · O "×" é só de quem criou a vaga ou do administrador (o servidor confere de novo: `mural_sem_permissao_autor`) e só para quem tem a opção Vagas (desligado, com o aviso, se falta a BASE).
import { useContext } from "react";
import { MuralVagasContext } from "@/components/mural/mural-vagas-contexto";
import { useAuth } from "@/hooks/useAuth";
import type { MuralVaga } from "@/lib/mural/tipos";
import { podeExcluirVaga } from "@/lib/mural/vagas";

/** O traço da vaga (tracejado, cor da borda do tema): a LEGENDA do quadro desenha a amostra com esta mesma classe (Task 10a, M1). */
export const CONTORNO_VAGA = "border-dashed border-border";
const MOLDE = `flex aspect-[3/4] w-20 flex-col items-center justify-center gap-0.5 rounded-md border-2 ${CONTORNO_VAGA} bg-card p-1 text-center text-[11px] leading-tight text-muted-foreground`;

export function MuralVagaCartao({ vaga }: { vaga: MuralVaga }) {
  const { podeEditar, podeAbrirRepeticao, aviso, aoAbrirVaga, aoExcluirVaga } = useContext(MuralVagasContext);
  const { user, isTenantAdmin, isSuperAdmin } = useAuth();
  const nome = vaga.nomeProvisorio?.trim() || null;
  const dica = nome ? `Vaga: ${nome}` : "Vaga reservada";
  const corpo = (
    <>
      <span className="font-medium text-foreground">vaga</span>
      {nome && <span className="line-clamp-3 break-words" title={nome}>{nome}</span>}
    </>
  );
  const abre = vaga.grupo === "repeticao" ? podeAbrirRepeticao : podeEditar;
  const abreDesligada = !abre && !!aviso;                // a opção Vagas sem a BASE: visível, desligada, com o aviso
  const excluirDesligado = !podeEditar && !!aviso;
  const excluir = (podeEditar || !!aviso) && podeExcluirVaga(vaga, user?.id, !!isTenantAdmin || !!isSuperAdmin);
  return (
    <div data-mural-vaga={vaga.id} className="relative w-20 shrink-0">
      {abre || abreDesligada ? (
        <button
          type="button"
          data-mural-vaga-abrir={vaga.id}
          aria-disabled={abreDesligada ? true : undefined}
          title={abreDesligada ? `${dica} — ${aviso}` : `${dica} — clique para criar o card`}
          aria-label={abreDesligada ? `${dica}. ${aviso}` : `${dica}. Clique para criar o card`}
          onClick={() => aoAbrirVaga(vaga)}
          className={`${MOLDE} hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground`}
        >
          {corpo}
        </button>
      ) : (
        <div title={dica} className={MOLDE}>{corpo}</div>
      )}
      {excluir && (
        <button
          type="button"
          data-mural-vaga-excluir={vaga.id}
          aria-disabled={excluirDesligado ? true : undefined}
          aria-label={excluirDesligado ? `Excluir vaga. ${aviso}` : "Excluir vaga"}
          title={excluirDesligado ? `Excluir vaga — ${aviso}` : "Excluir vaga"}
          onClick={() => aoExcluirVaga(vaga)}
          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border bg-card text-xs font-bold leading-none text-muted-foreground shadow-sm hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground"
        >
          ×
        </button>
      )}
    </div>
  );
}
