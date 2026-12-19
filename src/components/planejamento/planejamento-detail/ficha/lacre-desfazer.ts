// Lacrado (I1, 19/dez): o que a ficha devolve ao servidor quando OUTRA pessoa fecha o produto enquanto esta tela tem grade ou cores do Tecido 1 não salvas.
// Função PURA (estado da tela + estado do servidor → estado novo): só a parte que o lacre trava volta (a grade = células e total; o tecido, as cores e os
// substitutos do Tecido 1 que o lacre barraria). Consumo, % loss, aviamentos, insumos e o resto do rascunho ficam como a pessoa digitou. Quem aplica é o `useFichaBom`.
import { blocoComCoresDoServidor, divergenciaTravadaPeloLacre, ehTecido1 } from "@/lib/lacrado";
import type { EstadoBom } from "./ficha-calc";

export type DesfazerPeloLacre = {
  /** O estado da tela depois de devolver a parte travada (os blocos do Tecido 1 ainda SEM o custo refeito — quem aplica refaz). */
  proximo: EstadoBom;
  /** A grade (células e total digitados) voltou ao servidor. */
  grade: boolean;
  /** O tecido/as cores/os substitutos do Tecido 1 voltaram ao servidor. */
  cores: boolean;
  /** O tecido principal do Tecido 1 mudou na volta (o CAD, que recebeu a troca, precisa receber a volta). */
  artigoMudou: boolean;
  /** Nenhum bloco da tela tem consumo/% loss diferente do servidor (a marca de "consumo mexido" pode sair junto com as cores). */
  consumoIgualAoServidor: boolean;
};

const mesmoBloco = (a: { tipo: string; numero: number }, b: { tipo: string; numero: number }) => a.tipo === b.tipo && a.numero === b.numero;

export function desfazerMudancasTravadasPeloLacre(a: {
  local: EstadoBom; servidor: EstadoBom; varianteArtigoMap: Record<string, string> | null | undefined;
}): DesfazerPeloLacre {
  const { local, servidor } = a;
  const t1Local = local.blocks.find((b) => ehTecido1(b)) ?? null;
  const t1Servidor = servidor.blocks.find((b) => ehTecido1(b)) ?? null;
  const d = divergenciaTravadaPeloLacre({
    local: { grades: local.grades, bloco: t1Local }, servidor: { grades: servidor.grades, bloco: t1Servidor }, varianteArtigoMap: a.varianteArtigoMap,
  });
  const blocks = d.cores && t1Local && t1Servidor
    ? local.blocks.map((b) => (ehTecido1(b) ? blocoComCoresDoServidor(b, t1Servidor) : b))
    : local.blocks;
  const consumoIgualAoServidor = blocks.every((b) => {
    const s = servidor.blocks.find((x) => mesmoBloco(x, b));
    return s ? Number(s.consumo) === Number(b.consumo) && Number(s.loss_percent) === Number(b.loss_percent) : Number(b.consumo) === 0 && Number(b.loss_percent) === 0;
  });
  return {
    proximo: { ...local, blocks, grades: d.grade ? servidor.grades.map((g) => ({ ...g, grades: { ...g.grades } })) : local.grades },
    grade: d.grade,
    cores: d.cores,
    artigoMudou: d.cores && !!t1Local && !!t1Servidor && (t1Local.artigo_id ?? null) !== (t1Servidor.artigo_id ?? null),
    consumoIgualAoServidor,
  };
}
