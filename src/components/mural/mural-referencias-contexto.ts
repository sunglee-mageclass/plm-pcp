// Mural — o que cada PAINEL precisa para as FOTOS DE REFERÊNCIA (Task 12B), por CONTEXTO (e não por prop pela árvore: o `ConteudoDoQuadro` é `memo` e o zoom e o arrasto não podem redesenhar os painéis).
// `porEscopo` = as fotos subidas e o arranjo de cada painel (`escoposDeReferencias`, montado UMA vez por leitura pelo `MuralQuadro`); `onAbrir` = abrir a janela das fotos do painel (a chave do painel; o estado "qual está aberto" mora no
// quadro e a janela fica FORA da janela com zoom). O valor só muda quando a leitura das fotos muda. Sem Provider (o quadro solto): nenhum painel tem foto subida e a área das fotos não abre nada.
import { createContext } from "react";
import { SEM_ESCOPOS_REFERENCIAS, type EscopoReferencias } from "@/lib/mural/referencias";

export type MuralReferenciasNoQuadro = {
  porEscopo: ReadonlyMap<string, EscopoReferencias>;
  /** Abre a janela das fotos do painel de chave `painelChave` (`PainelMural.chave`). ESTÁVEL (`useCallback`). */
  onAbrir: (painelChave: string) => void;
};

const nada = () => {};

export const MuralReferenciasContext = createContext<MuralReferenciasNoQuadro>({ porEscopo: SEM_ESCOPOS_REFERENCIAS, onAbrir: nada });
