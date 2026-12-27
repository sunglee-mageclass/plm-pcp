// Resumo (toast) do Salvar da grade "Lista" do Planejamento de Produto (PURO): junta o resultado de CADA linha — salvou, conflito (P0409,
// outra pessoa salvou antes), erro — e os campos que a Integração travou e NÃO foram enviados. Resultado PARCIAL é normal: uma linha
// com problema nunca derruba as outras.
import type { OmissaoProduto } from "./salvar";

/** Como terminou o Salvar de UMA linha. */
export type ResultadoLinha = {
  id: string;
  nome: string;
  /** REF oficial do card (`ModeloGradeEntrada.ref`): o resumo nomeia a linha que falhou como "REF – Nome"; sem REF, só o nome. */
  ref?: string | null;
  tipo: "ok" | "conflito" | "erro";
  /** `ok` + `enviou:false` = tudo o que a pessoa mexeu estava travado/sem permissão: nada foi ao servidor. */
  enviou?: boolean;
  omitidas?: OmissaoProduto[];
  /**
   * `erro` que o banco recusou por causa do LACRE (o produto foi fechado antes do Salvar). O rascunho da grade dessa linha sai sozinho quando a lista relê o lacre,
   * então o alerta vermelho da linha já não existe: o resumo conta o que houve em vez de mandar olhar a linha.
   */
  lacrado?: boolean;
  /**
   * `erro` que o banco recusou porque a grade passou a ter DONO (OC encomendada ou já recebido; `grade_pela_oc` / `grade_real_existe`). Igual ao lacre: a lista relê o dono, o rascunho da grade sai sozinho
   * com o aviso (toast) "… A grade que você digitou voltou ao valor salvo." e o alerta vermelho da linha também some — o resumo conta o que houve em vez de mandar olhar a linha.
   */
  donoGrade?: boolean;
};

export type ResumoSalvar = { tom: "sucesso" | "aviso" | "erro"; texto: string; detalhe?: string };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Até 3 nomes; o resto vira "e mais N". */
function listar(itens: readonly string[]): string {
  if (itens.length <= 3) return itens.join("; ");
  return `${itens.slice(0, 3).join("; ")} e mais ${itens.length - 3}`;
}

/** Como o aviso chama a linha que falhou: "REF – Nome" (sem REF, só o nome). */
const rotuloLinha = (r: ResultadoLinha): string => {
  const ref = (r.ref ?? "").trim();
  return ref ? `${ref} – ${r.nome}` : r.nome;
};

export function resumoSalvar(rs: readonly ResultadoLinha[]): ResumoSalvar {
  const salvos = rs.filter((r) => r.tipo === "ok" && r.enviou !== false).length;
  const conflitos = rs.filter((r) => r.tipo === "conflito").length;
  const recusadosPeloLacre = rs.filter((r) => r.tipo === "erro" && r.lacrado === true);
  const recusadosPeloDono = rs.filter((r) => r.tipo === "erro" && r.lacrado !== true && r.donoGrade === true);
  // Uma linha (produto) conta 1 vez, mesmo que 2 rascunhos dela (cabeçalho e grade) tenham falhado.
  const comErro = [...new Map(rs.filter((r) => r.tipo === "erro" && r.lacrado !== true && r.donoGrade !== true).map((r) => [r.id, r])).values()];
  const erros = comErro.length;
  const falhas = conflitos + erros + recusadosPeloLacre.length + recusadosPeloDono.length;
  const travadas = rs.flatMap((r) =>
    (r.omitidas ?? []).filter((o) => o.motivo === "travada").map((o) => `${r.nome} (${o.rotulo})`),
  );

  const partes: string[] = [];
  if (conflitos > 0) {
    partes.push(
      `${plural(conflitos, "produto foi salvo", "produtos foram salvos")} por outra pessoa antes: a linha foi atualizada — confira as suas alterações e salve de novo.`,
    );
  }
  if (recusadosPeloLacre.length > 0) {
    const n = recusadosPeloLacre.length;
    partes.push(
      `${plural(n, "produto foi fechado (lacrado)", "produtos foram fechados (lacrados)")} antes do Salvar e a grade ${n === 1 ? "voltou" : "de cada um voltou"} ao valor salvo: ${listar(recusadosPeloLacre.map((r) => r.nome))}.`,
    );
  }
  if (recusadosPeloDono.length > 0) {
    const n = recusadosPeloDono.length;
    partes.push(
      `${plural(n, "produto passou a ter a grade travada pela OC ou pelo recebimento", "produtos passaram a ter a grade travada pela OC ou pelo recebimento")} antes do Salvar e a grade ${n === 1 ? "voltou" : "de cada um voltou"} ao valor salvo: ${listar(recusadosPeloDono.map((r) => r.nome))}.`,
    );
  }
  if (erros > 0)
    partes.push(
      `${plural(erros, "linha não salvou", "linhas não salvaram")} — veja o aviso vermelho na própria linha: ${listar(comErro.map(rotuloLinha))}.`,
    );
  if (travadas.length > 0) {
    partes.push(`Travado pela Integração (não enviado): ${listar(travadas)}.`);
  }
  const detalhe = partes.length > 0 ? partes.join(" ") : undefined;

  if (falhas > 0) {
    const texto =
      salvos > 0
        ? `${plural(salvos, "produto salvo", "produtos salvos")}; ${plural(falhas, "não salvou", "não salvaram")}.`
        : falhas === 1
          ? "O produto não foi salvo."
          : `${falhas} produtos não foram salvos.`;
    return { tom: salvos > 0 ? "aviso" : "erro", texto, detalhe };
  }
  if (salvos > 0) {
    return {
      tom: travadas.length > 0 ? "aviso" : "sucesso",
      texto: salvos === 1 ? "1 produto salvo." : `${salvos} produtos salvos.`,
      detalhe,
    };
  }
  return { tom: "aviso", texto: "Nada foi enviado ao servidor.", detalhe };
}
