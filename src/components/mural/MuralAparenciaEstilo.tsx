// Mural — o `<style data-mural-aparencia>` do quadro (Task 12C; D38): UMA regra por alvo com as variáveis CSS da aparência (`cssDaAparencia`), que as classes `mural-*` do `styles.css` leem. É um IRMÃO do conteúdo com `memo` (as faixas e as ~300 peças):
// mudar a aparência gravada ou a PRÉVIA da janela troca só o texto deste elemento e nunca redesenha uma peça. Sem aparência nenhuma o texto é vazio e o quadro fica idêntico ao de antes.
// ⚠️ O texto vem de `cssDaAparencia`, que só deixa passar id em formato de uuid, cor `#rrggbb`, fonte e tamanho das listas (e nunca um `<`): nada vindo do banco entra aqui sem essa conferência. E vai como TEXTO filho do `<style>`
// (o React o grava como nó de texto, sem interpretar HTML), não por `dangerouslySetInnerHTML`: mesmo um texto torto nunca fecharia o elemento.
import { memo, useMemo } from "react";
import { cssDaAparencia, type AparenciaDoAlvo } from "@/lib/mural/aparencia";

export const MuralAparenciaEstilo = memo(function MuralAparenciaEstilo({ aparencias, previa }: { aparencias: readonly AparenciaDoAlvo[]; previa: AparenciaDoAlvo | null }) {
  const css = useMemo(() => cssDaAparencia(aparencias, previa), [aparencias, previa]);
  return <style data-mural-aparencia>{css}</style>;
});
