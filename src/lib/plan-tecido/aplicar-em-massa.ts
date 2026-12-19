// "Aplicar tecido/forro em massa" do Plan. Tecido: troca o Tecido 1 / Forro 1 das vagas selecionadas (loss-geral T9, revisão I1).
// REGRA do loss: segue a mesma de trocar o artigo num bloco já preenchido — se a vaga JÁ tem material nesse papel, o loss dele FICA (o que está no
// banco/rascunho do card: nunca 0, nunca o padrão); o material só nasce com o % Loss padrão quando a linha não existia ou estava sem material.
// O loss é do MATERIAL (do bloco), não da cor: vale igual com 1 ou várias cores.
import type { PtMaterial } from "./types";

/** Loss do material que entra na vaga: `existente` = o Tecido 1 / Forro 1 que a vaga já tinha; `lossDeNascimento` = o do formulário (o padrão da loja). */
export function lossDoMaterialAplicado(
  existente: Pick<PtMaterial, "artigo_id" | "loss_percent"> | undefined,
  lossDeNascimento: number,
): number {
  if (!existente) return lossDeNascimento; // a linha não existia → nasce com o padrão
  const atual = Number(existente.loss_percent) || 0;
  if (existente.artigo_id) return atual; // já tinha material → o loss dele fica (inclusive 0 gravado)
  return atual !== 0 ? atual : lossDeNascimento; // linha sem material: loss digitado fica; sem nada digitado → padrão
}

/** Lista de materiais da vaga depois de aplicar `material` como Tecido 1 / Forro 1 (tecido na frente, forro atrás — a ordem de sempre). */
export function materiaisComAplicado(materiais: PtMaterial[], material: PtMaterial): PtMaterial[] {
  const mesmoPapel = (m: PtMaterial) => m.tipo === material.tipo && m.numero === 1;
  const novo: PtMaterial = { ...material, loss_percent: lossDoMaterialAplicado(materiais.find(mesmoPapel), material.loss_percent) };
  const resto = materiais.filter((m) => !mesmoPapel(m));
  return material.tipo === "tecido" ? [novo, ...resto] : [...resto, novo];
}
