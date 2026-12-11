// Ficha Técnica no menu ⋯ do Sheet do Planejamento (Parte 2, antes da Explosão). Junta as 3 decisões em UM lugar testável (o Sheet é grande demais
// p/ montar em teste): (1) o item existe p/ todo card SALVO (`fichaDisponivel`); (2) ANTES da Explosão a ficha lê o que está SALVO — com alteração
// não salva (o `dirty` do selo "não salvo" e do guard, OU o pré-preenchimento do Tecido Planejado pendente de gravação: `pendenteDeGravar`, lido no clique) o clique avisa e NÃO imprime,
// sem incrementar o token (nada monta, nada lê); (3) o `PrintFicha`
// só monta no 1º clique quando o card ainda não foi enviado (`montar`) e depois não desmonta. As regras puras moram em `@/lib/ficha-antes-explosao`.
import { useState } from "react";
import { toast } from "sonner";
import { TEXTO_FICHA_USA_O_SALVO, acaoDoCliqueFicha, deveMontarFichaOculta, fichaDisponivel } from "@/lib/ficha-antes-explosao";

export function useFichaTecnicaDoSheet({ isEdit, modeloId, enviadoCad, dirty, pendenteDeGravar }: {
  isEdit: boolean;
  modeloId: string | null | undefined;
  /** `modelos.enviado_cad` (lido ao vivo: o card pode ser enviado à Explosão com o Sheet aberto). */
  enviadoCad: boolean;
  /** O MESMO `dirty` que alimenta o `UnsavedIndicator` e o `useUnsavedGuard` do Sheet (BOM, grade, Importar dados em staging, M.O.…). */
  dirty: boolean;
  /** Revisão da Parte 2, achado C (+ M1): o pré-preenchimento do "Tecido Planejado" no BOM vazio NÃO acende o `dirty` (a ficha não foi tocada), mas o
   *  próximo Salvar GRAVA esses tecidos — a ficha lida do servidor ainda não os tem. Lido NO CLIQUE (não no render), pela ref viva da ficha:
   *  `() => fichaRef.current.save.bomPrefillPendente()` — SÓ o prefill, nunca a marca de "tocado" (que não volta a falso ao desfazer a edição;
   *  o que está editado e não salvo já vem no `dirty`). */
  pendenteDeGravar?: () => boolean;
}) {
  const [token, setToken] = useState(0);
  const aoClicar = () => {
    if (acaoDoCliqueFicha({ enviadoCad, dirty: dirty || !!pendenteDeGravar?.() }) === "salvar-antes") {
      toast.info(TEXTO_FICHA_USA_O_SALVO);
      return;
    }
    setToken((t) => t + 1);
  };
  return {
    /** Pedido de impressão (cresce a cada clique que imprime); vai no `token` do `PrintFicha`. */
    token,
    /** Handler do item do menu; `undefined` = card novo (o item some). */
    aoClicar: fichaDisponivel({ isEdit, modeloId }) ? aoClicar : undefined,
    /** O `PrintFicha` (oculto) está montado: card enviado, ou depois do 1º clique. */
    montar: deveMontarFichaOculta({ isEdit, modeloId, enviadoCad, token }),
  };
}
