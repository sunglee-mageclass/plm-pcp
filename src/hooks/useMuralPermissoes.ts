import { useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { permissoesDoMural, type PermissoesMural } from "@/lib/mural/permissoes";

/**
 * As bandeiras de permissão do Mural da pessoa logada (`permissoesDoMural`): cada área do Mural lê a sua, em vez do "somente leitura" da página.
 * Memoizado sobre `canView`/`canEdit` do `useAuth`, que só mudam quando as permissões ou os cargos mudam: o objeto é estável entre os desenhos.
 */
export function useMuralPermissoes(): PermissoesMural {
  const { canView, canEdit } = useAuth();
  return useMemo(() => permissoesDoMural(canView, canEdit), [canView, canEdit]);
}
