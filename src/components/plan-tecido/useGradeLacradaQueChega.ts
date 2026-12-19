// Lacrado (dez/2026) × Plan. Tecido — o lacre CHEGA com a tela aberta (outra pessoa fechou o produto): a GRADE do card volta ao valor salvo (SÓ a grade — o resto da edição continua) e sai 1 aviso por card,
// com o nome de quem fechou. Sem isto a tela ficava presa: o Salvar recusado pelo banco e a grade digitada sem saída (achado I1 da revisão das telas).
//
// Fica num gancho PRÓPRIO (e não solto no `PlanTecidoSheet`) por causa da ORDEM dos efeitos: no mesmo render pode chegar (a) o salvamento de OUTRA pessoa — o efeito de carga funde a edição dela na árvore — e (b) o lacre.
// Este efeito lê a árvore pelo ESPELHO SÍNCRONO (`arvoreRef`), que o efeito de carga atualiza antes de chamar o `setArvore`; ler a árvore "do render" desfaria a mescla (o último `setState` vence) e o Salvar seguinte
// mandaria a árvore velha inteira, apagando calado o que a outra pessoa gravou (achado I1 desta correção). O gancho tem de ser chamado DEPOIS do efeito de carga.
import { useEffect, useRef, type MutableRefObject } from "react";
import { toast } from "sonner";
import type { Lacre } from "@/lib/lacrado";
import { textoGradeDesfeitaPeloLacre } from "@/lib/lacrado-telas";
import { lacradosNovos, restaurarGradeLacradaNaArvore } from "@/lib/plan-tecido/grade-lacrada";
import type { PtArvore } from "@/lib/plan-tecido/types";

export function useGradeLacradaQueChega(p: {
  /** A lista de cards já foi lida? (`undefined` = ainda não: nada a comparar.) */
  listaLida: boolean;
  /** Os cards lacrados de agora (ids de modelo) e o lacre (quem/quando) de cada um. */
  lacradoSet: ReadonlySet<string>;
  lacreMap: ReadonlyMap<string, Lacre>;
  /** Há edição em andamento? Sem ela a carga normal já traz o card como está. */
  dirty: boolean;
  /** Espelho síncrono da árvore da tela (o efeito de carga o atualiza junto com o `setArvore`). */
  arvoreRef: MutableRefObject<PtArvore | null>;
  /** Base do merge colab: recebe a grade fresca dos cards que passaram a lacrados. */
  baseRef: MutableRefObject<PtArvore | null>;
  /** A árvore "fresca" de agora (o valor salvo, `computeFreshArvore`); `null` = ainda falta dado (semente, plano salvo, tamanhos, módulos). */
  fresca: () => PtArvore | null;
  setArvore: (a: PtArvore) => void;
}): void {
  const antesRef = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!p.listaLida) return;
    const novos = lacradosNovos(antesRef.current, p.lacradoSet);
    antesRef.current = p.lacradoSet; // 1ª leitura só grava (null → ninguém "passou a" lacrado)
    const atual = p.arvoreRef.current;
    if (novos.length === 0 || !p.dirty || !atual) return; // sem edição em andamento a carga normal já traz o card como está
    const fresh = p.fresca();
    if (!fresh) return;
    const ids = new Set(novos);
    // A base também recebe a grade fresca, para a sobra/"tiraria todas as cores" não compararem o rascunho com uma base de antes.
    if (p.baseRef.current) p.baseRef.current = restaurarGradeLacradaNaArvore(p.baseRef.current, fresh, ids).arvore;
    const r = restaurarGradeLacradaNaArvore(atual, fresh, ids);
    if (r.restaurados.length === 0) return;
    p.arvoreRef.current = r.arvore; // o Salvar lê o espelho: o `setArvore` só chega no próximo render
    p.setArvore(r.arvore);
    for (const sl of r.restaurados) toast.warning(textoGradeDesfeitaPeloLacre({ produto: sl.nome ?? sl.ref ?? null, porNome: p.lacreMap.get(sl.modelo_id ?? "")?.porNome ?? null }));
  }, [p.lacradoSet]); // eslint-disable-line react-hooks/exhaustive-deps -- só reage à VIRADA do conjunto de lacrados; o resto é lido do render em que ela aconteceu
}
