// Mural — a VAGA no quadro (Task 10; desenho § 5.5): um lugar reservado, tracejado, na fila do tecido dela. Clicar nela (quem edita) abre "Deseja criar este card?".
//  · NÃO leva `data-mural-pega` nem `data-mural-peca`: arrastar sobre a vaga move o quadro (só a PEÇA se arrasta) e o painel lateral da peça nunca procura a vaga.
//  · O "×" é só de quem criou a vaga ou do administrador (o servidor confere de novo: `mural_sem_permissao_autor`) e só para quem edita.
//  · O leitor vê a vaga, mas ela não é botão: nada abre, nada exclui.
import { useContext } from "react";
import { MuralVagasContext } from "@/components/mural/mural-vagas-contexto";
import { useAuth } from "@/hooks/useAuth";
import type { MuralVaga } from "@/lib/mural/tipos";
import { podeExcluirVaga } from "@/lib/mural/vagas";

/** O traço da vaga (tracejado, cor da borda do tema): a LEGENDA do quadro desenha a amostra com esta mesma classe (Task 10a, M1). */
export const CONTORNO_VAGA = "border-dashed border-border";
const MOLDE = `flex aspect-[3/4] w-20 flex-col items-center justify-center gap-0.5 rounded-md border-2 ${CONTORNO_VAGA} bg-card p-1 text-center text-[11px] leading-tight text-muted-foreground`;

export function MuralVagaCartao({ vaga }: { vaga: MuralVaga }) {
  const { podeEditar, aoAbrirVaga, aoExcluirVaga } = useContext(MuralVagasContext);
  const { user, isTenantAdmin, isSuperAdmin } = useAuth();
  const nome = vaga.nomeProvisorio?.trim() || null;
  const dica = nome ? `Vaga: ${nome}` : "Vaga reservada";
  const corpo = (
    <>
      <span className="font-medium text-foreground">vaga</span>
      {nome && <span className="line-clamp-3 break-words" title={nome}>{nome}</span>}
    </>
  );
  const excluir = podeEditar && podeExcluirVaga(vaga, user?.id, !!isTenantAdmin || !!isSuperAdmin);
  return (
    <div data-mural-vaga={vaga.id} className="relative w-20 shrink-0">
      {podeEditar ? (
        <button
          type="button"
          data-mural-vaga-abrir={vaga.id}
          title={`${dica} — clique para criar o card`}
          aria-label={`${dica}. Clique para criar o card`}
          onClick={() => aoAbrirVaga(vaga)}
          className={`${MOLDE} hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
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
          aria-label="Excluir vaga"
          title="Excluir vaga"
          onClick={() => aoExcluirVaga(vaga)}
          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border bg-card text-xs font-bold leading-none text-muted-foreground shadow-sm hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          ×
        </button>
      )}
    </div>
  );
}
