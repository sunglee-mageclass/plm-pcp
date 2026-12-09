// "Distribuir por loja" nos cards de Produto Acabado (revenda) e Importado (T3/T4).
//
// O dialog `DistribuirPorLojaDialog` é agnóstico à fonte: no Plan. Tecido o adaptador é `fonteDoSlot`/
// `aplicarDistribuicaoNoSlot` (ModelCard). Aqui o host é o CARD do produto comprado, cujo contexto é
// diferente do Sheet do Planejamento — por isso NÃO reusamos `useGradeComprado` (fortemente acoplado ao
// Sheet: modeloId, revRef, orquestrador, seed/merge). Lemos a MESMA fonte de verdade da grade cor×tamanho
// do comprado (`modelo_grades` por `variante_numero` = `ordem` da variante, gravada por
// `_criar_card_produto_*_core`/`salvar_grade_revenda`/`salvar_modelo_bom`) numa consulta local focada,
// só o que o dialog precisa: a LISTA de tamanhos da grade, se a grade está preenchida, o `pcCard` por
// variante (total da grade por cor) e se o CAD já foi enviado à Explosão (dialog só-leitura).
//
// A grade cor×tamanho do CARD mora no modelo espelho (`modelo_grades`), mas o dialog NÃO depende dela: a grade é
// derivável da proporção × qtd. Produto sem card (ou card sem grade) devolve tamanhos vazios aqui e o card do produto
// deriva da proporção (`resolverGradeDistribuicaoComprado`, em `distribuicao-produto.ts`). Acessório = grade única "UN".
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tamanhosDoTipo, tipoDoProduto } from "@/lib/distribuicao-produto";

type GradeModeloRow = { variante_numero: number; grades: Record<string, number> | null; grade_total: number };

export type DistribuicaoComprado = {
  /** A grade cor×tamanho do comprado já carregou (sucesso OU "não se aplica"). */
  pronto: boolean;
  /** A consulta da grade FALHOU — o gatilho fica desabilitado com aviso de recarregar. */
  erro: boolean;
  /** Tamanhos da grade (no lado do "Tamanho em"); acessório = ["UN"]. */
  tamanhosGrade: string[];
  /** Grade do CARD sem nenhuma célula preenchida (informativo; o gatilho usa `resolverGradeDistribuicaoComprado`, que
   *  também olha a proporção do rascunho). */
  gradeVazia: boolean;
  /** CAD enviado à Explosão → dialog só-leitura. */
  enviadoExplosao: boolean;
  /** `variante_numero` (= `ordem`) → total da grade daquela cor (o `pcCard` do dialog). */
  pcCardPorOrdem: Record<number, number>;
};

const VAZIO: DistribuicaoComprado = {
  pronto: false, erro: false, tamanhosGrade: [], gradeVazia: true, enviadoExplosao: false, pcCardPorOrdem: {},
};

/** Lê a grade cor×tamanho do comprado (modelo espelho) + o estado do CAD, para montar a `FonteDistribuicao`
 *  do dialog no card. `modeloId` null (produto ainda sem card) ⇒ grade inexistente (`gradeVazia`). */
export function useDistribuicaoComprado({ modeloId, tamanhoTipo, acessorio, enabled }: {
  modeloId: string | null;
  tamanhoTipo: "letra" | "numero" | null | undefined;
  acessorio: boolean;
  /** Só consulta quando o módulo `distribuicao` está ligado e o card está aberto (evita busca à toa). */
  enabled: boolean;
}): DistribuicaoComprado {
  const on = enabled && !!modeloId;

  const { data, isFetched, isError } = useQuery({
    queryKey: ["dist-comprado-grade", modeloId],
    enabled: on,
    queryFn: async () => {
      const [gradeRes, cadRes] = await Promise.all([
        supabase.from("modelo_grades").select("variante_numero, grades, grade_total").eq("modelo_id", modeloId as string),
        (supabase as any).from("cad").select("enviado_corte").eq("modelo_id", modeloId as string).maybeSingle(),
      ]);
      if (gradeRes.error) throw gradeRes.error;
      if (cadRes.error) throw cadRes.error;
      return {
        grades: (gradeRes.data ?? []) as GradeModeloRow[],
        enviadoExplosao: (cadRes.data as { enviado_corte: boolean | null } | null)?.enviado_corte === true,
      };
    },
  });

  // Sem card (`modeloId` null) não há grade do card a esperar: já está "pronta" (vazia) e o card do produto deriva
  // tamanhos/`gradeVazia` da PROPORÇÃO (`resolverGradeDistribuicaoComprado`). Com card mas gatilho inativo = ainda não pronto.
  if (!modeloId) return { ...VAZIO, pronto: true };
  if (!on) return { ...VAZIO, pronto: false };
  if (isError) return { ...VAZIO, pronto: true, erro: true };
  if (!isFetched || !data) return { ...VAZIO, pronto: false };

  const rows = data.grades;
  // Acessório: grade única "UN" (o dialog não espalha). Caso contrário, os tamanhos = a UNIÃO das chaves de
  // célula de todas as variantes, filtrada pelo lado do "Tamanho em" (`tamanhosDoTipo` — par sempre entra;
  // item solto só do lado certo; nenhum do lado ⇒ mostra todos, nunca esconde a grade inteira).
  const chavesCelula = new Set<string>();
  const pcCardPorOrdem: Record<number, number> = {};
  let algumaCelula = false;
  for (const r of rows) {
    pcCardPorOrdem[r.variante_numero] = Number(r.grade_total) || 0;
    for (const [tam, q] of Object.entries(r.grades ?? {})) {
      if ((Number(q) || 0) > 0) { chavesCelula.add(tam); algumaCelula = true; }
    }
  }
  const tamanhosGrade = acessorio
    ? ["UN"]
    : tamanhosDoTipo([...chavesCelula], tipoDoProduto(tamanhoTipo));
  // Acessório preenche a grade na coluna UN; "vazia" = nenhuma célula > 0 em nenhuma variante.
  const gradeVazia = !algumaCelula;

  return {
    pronto: true,
    erro: false,
    tamanhosGrade,
    gradeVazia,
    enviadoExplosao: data.enviadoExplosao,
    pcCardPorOrdem,
  };
}
