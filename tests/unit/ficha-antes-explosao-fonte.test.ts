// Teste de FONTE (lê o texto dos arquivos) da fiação da Ficha Técnica ANTES de "Enviar à Explosão" (Parte 2): o Sheet do Planejamento é grande
// demais p/ montar em teste de unidade, então o que decide (regras puras em src/lib/ficha-antes-explosao.ts, testadas à parte) tem de ESTAR LIGADO
// nos dois arquivos: o menu ⋯ (MenuMaisAcoes) e o PlanejamentoDetail. Mesmo padrão de planejamento-permissao-secao-fonte.test.ts.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ler = (f: string) => readFileSync(ROOT + f, "utf8");
/** Tira comentários de bloco e de linha (strings preservadas) — comentário não conta como fiação. */
const sem = (s: string) => s.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str?: string) => str ?? "");

const MENU = sem(ler("src/components/planejamento/planejamento-detail/MenuMaisAcoes.tsx"));
const SHEET = sem(ler("src/components/planejamento/PlanejamentoDetail.tsx"));
const HOOK = sem(ler("src/components/planejamento/planejamento-detail/useFichaTecnicaDoSheet.ts"));
const SAVE = sem(ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts"));
const FICHA_DATA = sem(ler("src/components/producao/cad/useFichaData.ts"));

describe("MenuMaisAcoes: o item 'Ficha Técnica' deixou de ser 'após Enviar'", () => {
  it("sem o rótulo 'após Enviar' nem a dica 'Disponível após Enviar à Explosão'", () => {
    expect(MENU).not.toMatch(/após Enviar/i);
    expect(MENU).not.toMatch(/Disponível após/i);
  });

  it("o item só aparece COM handler (card novo, sem id, não tem o item — como Importar/Histórico), e clica no handler", () => {
    expect(MENU).toMatch(/\{onFichaTecnica && \(/);
    expect(MENU).toMatch(/onClick=\{onFichaTecnica\}/);
    expect(MENU).not.toMatch(/disabled=\{!onFichaTecnica\}/);
  });
});

describe("PlanejamentoDetail: Ficha Técnica p/ card SALVO, montagem preguiçosa e aviso de alteração não salva", () => {
  it("usa o hook useFichaTecnicaDoSheet com o MESMO `dirty` do UnsavedIndicator/guard e o `enviadoCad` ao vivo", () => {
    expect(SHEET).toMatch(/import \{ useFichaTecnicaDoSheet \} from "@\/components\/planejamento\/planejamento-detail\/useFichaTecnicaDoSheet";/);
    // o `dirty` combinado (BOM/ficha, grade, MO, Importar dados em staging, peça teste…) alimenta o selo, o guard E a ficha
    expect(SHEET).toMatch(/const dirty = draftDirty \|\| /);
    expect(SHEET).toMatch(/<UnsavedIndicator show=\{dirty\}/);
    expect(SHEET).toMatch(/useUnsavedGuard\(\{ dirty,/);
    const chamada = /const fichaTecnica = useFichaTecnicaDoSheet\(\{([^}]*)\}\);/.exec(SHEET);
    expect(chamada, "const fichaTecnica = useFichaTecnicaDoSheet({…})").not.toBeNull();
    for (const k of ["isEdit", "modeloId", "enviadoCad", "dirty"]) expect(chamada![1], k).toMatch(new RegExp(`\\b${k}\\b`));
    // achado C + M1: o pré-preenchimento do Tecido Planejado (`bomPrefillPendente`) também é "não salvo" — lido NO CLIQUE, pela ref viva da ficha;
    // NUNCA `bomPendenteDeGravar` (inclui a marca "tocado", que não volta a falso ao desfazer a edição)
    expect(chamada![1]).toMatch(/pendenteDeGravar:\s*\(\)\s*=>\s*fichaRef\.current\.save\.bomPrefillPendente\(\)/);
    expect(chamada![1]).not.toMatch(/bomPendenteDeGravar/);
    // declarado DEPOIS do `dirty` (senão leria um `dirty` ainda não definido)
    expect(SHEET.indexOf("const fichaTecnica = useFichaTecnicaDoSheet")).toBeGreaterThan(SHEET.indexOf("const dirty = draftDirty"));
  });

  it("o item do menu NÃO depende mais de enviadoCad: vale p/ todo card salvo (o handler do hook, undefined só no card novo)", () => {
    const m = /onFichaTecnica=\{([^\n]*)\}\s*\n/.exec(SHEET);
    expect(m, "prop onFichaTecnica").not.toBeNull();
    expect(m![1]).toBe("fichaTecnica.aoClicar");
    expect(SHEET).not.toMatch(/setPrintTecnicaToken/);
  });

  it("o PrintFicha só monta quando o hook manda (card enviado ou depois do 1º clique) e segue com modeloId/kind/token do hook", () => {
    const m = /\{modeloId && fichaTecnica\.montar && <PrintFicha ([^/]*)\/>\}/.exec(SHEET);
    expect(m, "<PrintFicha> montado por fichaTecnica.montar").not.toBeNull();
    expect(m![1]).toMatch(/modeloId=\{modeloId\}/);
    expect(m![1]).toMatch(/kind="tecnica"/);
    expect(m![1]).toMatch(/token=\{fichaTecnica\.token\}/);
    expect(SHEET).not.toMatch(/enviadoCad && <PrintFicha/);
  });
});

describe("useFichaTecnicaDoSheet: a fiação das regras puras", () => {
  it("usa as regras de src/lib/ficha-antes-explosao (item, montagem, ação do clique) e o texto do aviso", () => {
    const m = /import\s*\{([^}]*)\}\s*from\s*"@\/lib\/ficha-antes-explosao"/.exec(HOOK);
    expect(m, "import de @/lib/ficha-antes-explosao").not.toBeNull();
    for (const n of ["TEXTO_FICHA_USA_O_SALVO", "acaoDoCliqueFicha", "deveMontarFichaOculta", "fichaDisponivel"]) expect(m![1], n).toContain(n);
  });

  it("com alteração não salva avisa (toast) e devolve ANTES de incrementar o token", () => {
    const m = /const aoClicar = \(\) => \{([\s\S]*?)\n  \};/.exec(HOOK);
    expect(m, "handler aoClicar").not.toBeNull();
    const corpo = m![1];
    expect(corpo).toMatch(/acaoDoCliqueFicha\(\{ enviadoCad, dirty: dirty \|\| !!pendenteDeGravar\?\.\(\) \}\) === "salvar-antes"/);
    expect(corpo).toMatch(/toast\.info\(TEXTO_FICHA_USA_O_SALVO\)/);
    expect(corpo.indexOf("return")).toBeGreaterThan(corpo.indexOf("TEXTO_FICHA_USA_O_SALVO"));
    expect(corpo.indexOf("setToken")).toBeGreaterThan(corpo.indexOf("return"));
  });
});

describe("Salvar: a ficha já montada relê o que mudou — também quando o Salvar NÃO toca o BOM", () => {
  it("o onSuccess do Salvar invalida ft-modelo (cabeçalho) e ft-grades (grade) do card, sem depender de bom.gravar", () => {
    const i = SAVE.indexOf('qc.invalidateQueries({ queryKey: ["modelo"] });');
    expect(i, "invalidação de ['modelo'] no onSuccess").toBeGreaterThan(-1);
    const depois = SAVE.slice(i, i + 900);
    expect(depois).toContain('qc.invalidateQueries({ queryKey: ["ft-modelo", modeloId] });');
    expect(depois).toContain('qc.invalidateQueries({ queryKey: ["ft-grades", modeloId] });');
    // fora do `if (…bom?.gravar)` que invalida o resto do `ft-`: as duas vêm ANTES dele
    expect(SAVE.indexOf('["ft-modelo", modeloId]')).toBeLessThan(SAVE.indexOf('.startsWith("ft-")'));
  });
});

describe("useFichaData: o estado do card (enviado_cad) vem do ft-modelo, sem consulta nova", () => {
  it("o select do ft-modelo traz enviado_cad e a regra pura decide (ehComprado, semCad, enviado_cad)", () => {
    const sel = /\.from\("modelos"\)\s*\/\/[^\n]*\n?\s*\.select\("([^"]*)"\)/.exec(FICHA_DATA) ?? /\.from\("modelos"\)\s*\.select\("([^"]*)"\)/.exec(FICHA_DATA);
    expect(sel, "select de modelos no ft-modelo").not.toBeNull();
    expect(sel![1]).toMatch(/\benviado_cad\b/);
    expect(FICHA_DATA).toMatch(/aEnviarDoCadEhZero\(\{[^}]*ehComprado[^}]*semCad[^}]*enviadoCad[^}]*\}\)/);
    // `enviado_corte` (o CAD já saiu da Explosão?) vem na MESMA leitura do `ft-cad`, que já existia — uma coluna a mais, nenhuma consulta nova
    const cad = /\.from\("cad"\)\s*\.select\("([^"]*)"\)/.exec(FICHA_DATA);
    expect(cad, "select de cad no ft-cad").not.toBeNull();
    expect(cad![1]).toMatch(/\benviado_corte\b/);
    expect((FICHA_DATA.match(/\.from\("cad"\)/g) ?? []).length).toBe(1);
    expect(FICHA_DATA).toMatch(/enviadoCorte:\s*\(cadRow as any\)\?\.enviado_corte/);
    // nenhuma leitura de `modelos` além do ft-modelo
    expect((FICHA_DATA.match(/\.from\("modelos"\)/g) ?? []).length).toBe(1);
  });
});
