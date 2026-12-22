// Mural — as 2 linhas de ETAPA da peça, logo ABAIXO da REF amarela (Task 16E): "Dev: <coluna do kanban de Desenvolvimento>" e, com o módulo Etapas PL ligado e a peça com etapa, "PL: <etapa>".
// Componente FILHO da peça de propósito: é ele quem lê os 2 contextos (as etapas da loja e o zoom), não o `MuralPeca`. Assim cruzar 35% de zoom ou chegar a config redesenha só estas linhas (as peças, que o quadro
// guarda em `memo`, ficam quietas; `mural-fotos.test.ts` trava que cruzar o limiar não redesenha a peça).
//  · Some abaixo de 35% de zoom (`MuralFotosLigadasContext`: o mesmo limiar que desliga as fotos). Sem as etapas no contexto (config ainda não lida), nada.
//  · Texto pequeno (11px, o piso) em até 2 linhas (`line-clamp-2`; numa linha só, "Corte de Piloto I/II/III" e "Prova de Roupa I…V" saíam todos iguais na peça de 80 px) e o nome inteiro no `title`; o painel lateral
//    da peça escreve o nome inteiro também (no toque não há `title`). Só tokens do tema (nada de cor solta).
import { useContext } from "react";
import { MuralFotosLigadasContext } from "@/components/mural/MuralFoto";
import { MuralEtapasContext } from "@/components/mural/mural-etapas-contexto";
import { linhaDev, linhaPl } from "@/lib/mural/etapas";
import type { MuralCard } from "@/lib/mural/tipos";

const CLASSE = "block w-full line-clamp-2 break-words text-center text-[11px] leading-tight text-muted-foreground";

export function LinhasDeEtapa({ card }: { card: Pick<MuralCard, "lancado" | "statusDesenvolvimento" | "statusEtapaPl"> }) {
  const etapas = useContext(MuralEtapasContext);
  const ligadas = useContext(MuralFotosLigadasContext);
  if (!etapas || !ligadas) return null;
  const dev = linhaDev(card, etapas);
  const pl = linhaPl(card, etapas);
  return (
    <>
      <span data-mural-etapa="dev" title={dev} className={CLASSE}>{dev}</span>
      {pl && <span data-mural-etapa="pl" title={pl} className={CLASSE}>{pl}</span>}
    </>
  );
}
