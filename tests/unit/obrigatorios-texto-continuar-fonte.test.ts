// CAMPOS OBRIGATÓRIOS (Deploy E, revisão final, achado D e "Próxima:") — pinos de fonte dos gestos que NÃO movem o card mas podem receber a recusa de mover do banco
// (`obrigatorios_faltando_mover`, julgada no commit): a frase é "Para continuar, preencha: …", não "Para sair desta etapa". O texto em si é testado em
// `erro-mensagem-obrigatorios.test.ts` e o do Salvar em `obrigatorios-salvar-hook.test.ts`; aqui só que cada tela chama a variante certa e que o arraste continua no `mensagemErro`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ler = (p: string) => readFileSync(p, "utf8");
const detail = ler("src/components/planejamento/PlanejamentoDetail.tsx");
const planTecido = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
const salvar = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
const fichaKanban = ler("src/components/planejamento/planejamento-detail/ficha/useFichaKanban.ts");

/** O trecho de `ini` até `fim` (só texto: o pino não depende de formatação além disso). */
function trecho(src: string, ini: string, fim: string): string {
  const i = src.indexOf(ini);
  expect(i, `âncora ausente: ${ini}`).toBeGreaterThanOrEqual(0);
  const f = src.indexOf(fim, i + ini.length);
  expect(f, `âncora ausente: ${fim}`).toBeGreaterThan(i);
  return src.slice(i, f);
}

describe("gestos que não movem: 'Para continuar' em vez de 'Para sair desta etapa'", () => {
  it("religar/cancelar a Ordem de Criação (`enviar`): o onError usa mensagemErroAoContinuar", () => {
    const onError = trecho(detail, "const enviar = useMutation({", "onSuccess: (_d, send: boolean) => {");
    expect(onError).toMatch(/toast\.error\(mensagemErroAoContinuar\(e, "Erro"\)\)/);
    expect(onError).not.toMatch(/toast\.error\(mensagemErro\(/);
  });
  it("status da vaga no Plan. Tecido (tirar do Reprovado): o catch usa mensagemErroAoContinuar", () => {
    const f = trecho(planTecido, "async function aplicarStatusVaga(", "// G5:");
    expect(f).toMatch(/mensagemErroAoContinuar\(e, "Não foi possível alterar o status do card\."\)/);
    expect(f).not.toMatch(/[^o]mensagemErro\(e/);
  });
  it("Salvar do Sheet (troca de origem): os dois toasts de falha do núcleo/final usam mensagemErroAoContinuar", () => {
    expect(salvar).toMatch(/\$\{textoCard \?\? mensagemErroAoContinuar\(e, "Tente de novo\."\)\}/);
    expect(salvar).toMatch(/toast\.error\(textoCard \?\? mensagemErroAoContinuar\(e, "Erro"\)\);/);
    // o aviso fixo do Salvar segue só para a recusa de SALVAR (`faltasDoSalvarParaAviso` não aceita "mover")
    expect(ler("src/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha.ts")).toMatch(/if \(!f \|\| f\.tipo !== "salvar"\) return null;/);
  });
  it("o arraste e o 'Mover para…' seguem no mensagemErro (texto de sempre)", () => {
    expect(ler("src/components/planejamento/planejamento-detail/ficha/useMoverEtapa.ts")).not.toMatch(/mensagemErroAoContinuar/);
    expect(ler("src/routes/_authenticated/criacao.desenvolvimento.tsx")).not.toMatch(/mensagemErroAoContinuar/);
  });
});

describe("'Próxima:' da ficha com o nome curto do campo", () => {
  it("o Sheet passa o limite do MESMO cálculo da derivação (vem do useFichaKanban, não de uma 2ª conta)", () => {
    expect(detail).toMatch(/proximaEtapa\(kanbanCard\.derivacao,\s*kanbanCard\.kanbanCfg,\s*kanbanCard\.limite\)/);
    expect(fichaKanban).toMatch(/const derivacao = [^;]*derivarComObrig\(modeloObrig, kanbanCfg, obrigDecidivel\(obrigEstado\), cond\)/);
    expect(fichaKanban).toMatch(/const limite = [^;]*limiteDoModelo\(modeloObrig, kanbanCfg, obrigDecidivel\(obrigEstado\), cond\)/);
  });
});
