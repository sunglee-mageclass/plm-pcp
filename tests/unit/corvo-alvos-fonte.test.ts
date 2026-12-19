/**
 * corvo T5 — ANTI-DRIFT por LEITURA DE FONTE da ligação do corvo ao Sheet (padrão de `corvo-permissao-telas-fonte.test.ts`; sem DOM, sem banco).
 *
 * O voo (`useVooDoCorvo`) acha o alvo por `[data-corvo-alvo="<chave>"]`; marca que sumiu ou que nasceu com a chave errada NÃO quebra nada: o corvo cai
 * em silêncio no cabeçalho da seção. Por isso a conta é conferida aqui, com a tabela `ALVO_DA_CONDICAO` (`src/lib/corvo/alvos.ts`) como fonte:
 *   • todo alvo `campo`/`botao` do catálogo tem a marca no JSX (menos as exceções DOCUMENTADAS abaixo) e nenhuma marca é órfã (chave que ninguém aponta);
 *   • as marcas do próprio hook (`status_planejamento`, `lacrado`, `ref`) e os 2 botões do rodapé existem;
 *   • a montagem: o mascote é IRMÃO do container rolável e vem ANTES do rodapé; a janela fica depois do rodapé, ao lado do `UnsavedChangesGuard`; os dois
 *     fora de qualquer `fieldset`; nunca no Dialog do card novo; o hook liga `salvouEm`, as travas (incl. o lacre) e o voo;
 *   • `foco.ts` nunca acha o corvo por `data-testid`.
 * Regex em IDENTIFICADORES e atributos, nunca em número de linha. Se uma âncora quebrar: a tela mudou — releia o JSX e ajuste a marca E este teste.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALVO_DA_CONDICAO } from "@/lib/corvo/alvos";
import { SECOES_DA_FICHA } from "@/lib/corvo/permissao";

const DIR = "src/components/planejamento";
const PLAN = `${DIR}/PlanejamentoDetail.tsx`;
const DET = `${DIR}/planejamento-detail`;
const ler = (p: string) => readFileSync(p, "utf8");

/** Todos os .tsx de `src/components/planejamento` (a marca pode morar em qualquer seção). */
function arquivosTsx(raiz: string): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(raiz)) {
    const p = join(raiz, nome);
    if (statSync(p).isDirectory()) out.push(...arquivosTsx(p));
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const TODOS = arquivosTsx(DIR);
/** Marcas escritas direto (`data-corvo-alvo="x"`) OU passadas por prop (`corvoAlvo="x"`) a um componente que as repassa. */
const MARCAS = new Set<string>();
for (const f of TODOS) for (const m of ler(f).matchAll(/(?:data-corvo-alvo|corvoAlvo)="([a-z0-9_]+)"/g)) MARCAS.add(m[1]);

/** Tira comentários (`/* *\/`, `{/* *\/}` e `//` até o fim da linha) para contar tags sem cair em texto de comentário. */
const semComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");

/** As chaves de alvo `campo`/`botao` que o catálogo manda o corvo procurar por marca própria. */
const ALVOS_COM_MARCA = new Set<string>();
for (const a of Object.values(ALVO_DA_CONDICAO)) if (a.tipo === "campo" || a.tipo === "botao") ALVOS_COM_MARCA.add(a.alvo);

/** Alvos do catálogo SEM marca própria, de propósito: o botão mora numa linha de M.O. por serviço (várias, dinâmicas); o voo cai na SEÇÃO (`data-secao`). */
const EXCECOES_SEM_MARCA = new Set(["servico_aprovado", "servico_mo_decidido"]);
/** As marcas que o corvo usa sem passar pelo catálogo: `status_planejamento`/`lacrado` (a pendência da Ordem, `useCorvo`) e `ref` (a pendência da Explosão). */
const MARCAS_DO_HOOK = new Set(["status_planejamento", "lacrado", "ref"]);

describe("marcas `data-corvo-alvo` × `ALVO_DA_CONDICAO` (o voo acha o campo pela marca)", () => {
  it("toda condição `campo`/`botao` do catálogo tem a marca no JSX, salvo as exceções documentadas", () => {
    const faltam = [...ALVOS_COM_MARCA].filter((k) => !MARCAS.has(k) && !EXCECOES_SEM_MARCA.has(k));
    expect(faltam, `alvo(s) sem marca no JSX: ${faltam.join(", ")}`).toEqual([]);
  });

  it("as exceções são EXATAMENTE as 2 do botão de M.O. (e ficam sem marca: o voo cai na seção `preco`)", () => {
    for (const k of EXCECOES_SEM_MARCA) {
      expect(ALVOS_COM_MARCA.has(k), `${k} deixou de ser alvo campo/botao: tire da exceção`).toBe(true);
      expect(MARCAS.has(k), `${k} ganhou marca: tire da exceção`).toBe(false);
    }
    expect(ALVO_DA_CONDICAO.servico_aprovado).toMatchObject({ tipo: "botao", secao: "preco" });
    expect(ALVO_DA_CONDICAO.servico_mo_decidido).toMatchObject({ tipo: "botao", secao: "preco" });
  });

  it("nenhuma marca órfã: toda marca do JSX é um alvo do catálogo, uma marca do hook ou um botão do rodapé", () => {
    const validas = new Set<string>([...ALVOS_COM_MARCA, ...MARCAS_DO_HOOK]);
    const orfas = [...MARCAS].filter((k) => !validas.has(k));
    expect(orfas, `marca(s) que nada aponta (erro de digitação?): ${orfas.join(", ")}`).toEqual([]);
  });

  it("as marcas do hook existem e o `useCorvo` aponta para elas (Ordem: Status ou, com o card lacrado, a célula do Lacrado; Explosão: a REF)", () => {
    for (const k of MARCAS_DO_HOOK) expect(MARCAS.has(k), `falta a marca ${k}`).toBe(true);
    const hook = ler(`${DET}/corvo/useCorvo.ts`);
    expect(hook).toMatch(/alvo: "status_planejamento"/);
    expect(hook).toMatch(/alvo: "lacrado"/);
    expect(hook).toMatch(/alvo: "ref"/);
    const info = ler(`${DET}/InfoGeraisSecao.tsx`);
    // o Status: a marca está no GATILHO do Select (o botão), nunca na caixa de leitura do card lacrado (que não tem controle)
    expect(info).toMatch(/<SelectTrigger data-corvo-alvo="status_planejamento">/);
    // o Lacrado: a célula inteira (rótulo + o botão Fechar/Reabrir)
    expect(info).toMatch(/<div className="grid gap-1" data-testid="lacrado-campo" data-corvo-alvo="lacrado">/);
    expect(ler(`${DET}/codigos/CodigosSecao.tsx`)).toMatch(/id="codigos-ref"[\s\S]{0,400}?data-corvo-alvo="ref"/);
  });

  it("os componentes que RECEBEM `corvoAlvo` o repassam ao elemento do campo (`data-corvo-alvo={corvoAlvo}`) — N4: marca em quem tem input/botão/link", () => {
    const campos = ler(`${DET}/campos.tsx`);
    // FieldSelect: no gatilho do Select (um botão); FieldText: no Input; SingleFileField/PhotoList: no <label> do "enviar/adicionar" (que guarda o <input type=file>)
    expect(campos).toMatch(/<SelectTrigger data-corvo-alvo=\{corvoAlvo\}>/);
    expect(campos).toMatch(/<Input\s+value=\{value\}\s+onChange=\{\(e\) => onChange\(e\.target\.value\)\}\s+data-colab-path=\{colabPath\}\s+data-corvo-alvo=\{corvoAlvo\}/);
    expect((campos.match(/<label className="inline-flex items-center gap-2 text-sm border rounded-md px-3 py-2 cursor-pointer hover:bg-accent w-fit" data-corvo-alvo=\{corvoAlvo\}>/g) ?? []).length).toBe(2);
    expect(ler(`${DET}/ficha/secoes/DevEquipeSection.tsx`)).toMatch(/<div className="grid gap-1" data-corvo-alvo=\{corvoAlvo\}>/);
  });

  it("onde cada marca mora (arquivo × chave): a seção certa, no elemento certo", () => {
    const info = ler(`${DET}/InfoGeraisSecao.tsx`);
    for (const k of ["estilista_definido", "categoria_definida", "subcategoria1_definida", "subcategoria2_definida"]) expect(info, k).toContain(`corvoAlvo="${k}"`);
    const colecao = ler(`${DET}/ColecaoCampos.tsx`);
    expect(colecao).toContain('corvoAlvo="linha_definida"');
    // Coleção: o select (OTB ligado) E o texto livre (sem OTB) — são 2 ramos, cada um com a marca
    expect((colecao.match(/corvoAlvo="colecao_preenchida"/g) ?? []).length).toBe(2);
    const dev = ler(`${DET}/ficha/secoes/DevEquipeSection.tsx`);
    expect(dev).toContain('corvoAlvo="data_desenho_tecnico"');
    expect(dev).toContain('corvoAlvo="data_aprovacao"');
    // o piloteiro e o modelista: a linha do botão "Adicionar" (a lista é dinâmica; o botão está sempre lá e não é destrutivo)
    expect(dev).toMatch(/<div className="flex gap-2" data-corvo-alvo="piloteiro_definido">/);
    expect(ler(`${DET}/ficha/secoes/ModelistaSecao.tsx`)).toMatch(/<div className="flex gap-2" data-corvo-alvo="modelista_definido">/);
    const preco = ler(`${DET}/PrecoTabela.tsx`);
    // o preço de venda: no INPUT (só existe com permissão/sem trava; senão é um <span> e o voo cai na seção — nada de marca num elemento sem campo)
    expect(preco).toMatch(/aria-label="Preço de venda"[\s\S]{0,700}?data-corvo-alvo="preco_venda_preenchido"/);
    expect(preco).toMatch(/<div data-corvo-alvo="servico_mo_preenchido" className="max-md:sticky/);
    const plan = ler(PLAN);
    expect(plan).toMatch(/<div className="grid gap-1 flex-1 min-w-\[180px\]" data-corvo-alvo="data_lancamento_preenchida">/);
    expect(plan).toMatch(/<span className="inline-flex" data-corvo-alvo="lancado">\s*<Button\s+onClick=\{\(\) => lancar\.mutate\(true\)\}/);
    for (const [k, rotulo] of [["anexo_croqui", "Foto do Croqui"], ["desenho_tecnico_anexado", "Desenho Técnico"], ["anexo_modelo", "Foto do Modelo"]] as const) {
      expect(plan, k).toMatch(new RegExp(`label="${rotulo}"[\\s\\S]{0,120}?corvoAlvo="${k}"|corvoAlvo="${k}"[\\s\\S]{0,120}?label="${rotulo}"`));
    }
    expect(ler(`${DET}/ficha/secoes/AnexosDevCampos.tsx`)).toMatch(/label="Ficha de Medida"[\s\S]{0,200}?corvoAlvo="ficha_medida_anexada"|corvoAlvo="ficha_medida_anexada"[\s\S]{0,200}?label="Ficha de Medida"/);
  });
});

describe("botões do rodapé: o voo os acha pela marca no `span` que embrulha o botão", () => {
  const plan = ler(PLAN);
  it("Enviar Ordem de Criação e Enviar à Explosão carregam `data-corvo-alvo` (alvos de `ordem_criacao_enviada` e `enviado_cad`)", () => {
    expect(ALVO_DA_CONDICAO.ordem_criacao_enviada).toMatchObject({ tipo: "botao", secao: null, alvo: "enviar_ordem" });
    expect(ALVO_DA_CONDICAO.enviado_cad).toMatchObject({ tipo: "botao", secao: null, alvo: "enviar_explosao" });
    expect(plan).toMatch(/<span className="inline-flex shrink-0" data-corvo-alvo="enviar_ordem">\s*<Button variant="secondary" onClick=\{\(\) => enviar\.mutate\(true\)\}/);
    expect(plan).toMatch(/<span className="inline-flex shrink-0" data-corvo-alvo="enviar_explosao">\s*<Button\s+variant="secondary"\s+onClick=\{\(\) => setConfirmEnviarExplosao\(true\)\}/);
  });
});

describe("montagem no `PlanejamentoDetail` (ordem real, fora dos fieldsets, só no card existente)", () => {
  const plan = ler(PLAN);
  const idx = (s: string) => {
    const i = plan.indexOf(s);
    expect(i, `não achei: ${s}`).toBeGreaterThan(-1);
    return i;
  };
  /** Quantos `<fieldset` seguem abertos naquele ponto do `conteudo` (comentários de fora; nenhum fieldset do arquivo é auto-fechado). */
  const fieldsetsAbertosEm = (posicao: number) => {
    const ini = idx("const conteudo = (");
    const trecho = semComentarios(plan.slice(ini, posicao));
    return (trecho.match(/<fieldset\b/g) ?? []).length - (trecho.match(/<\/fieldset>/g) ?? []).length;
  };

  it("o mascote é IRMÃO do container rolável (ambos dentro do invólucro `relative`) e vem ANTES do rodapé; a janela vem DEPOIS do rodapé, junto do UnsavedChangesGuard", () => {
    // o plano dizia "depois do rodapé, antes do UnsavedChangesGuard" para o MASCOTE: errado (o mascote não pode ficar no rodapé nem rolar com o conteúdo); isso vale só para a JANELA
    expect(plan).toMatch(/<div className="relative flex-1 min-h-0 flex flex-col">\s*<div\s+ref=\{colabScopeRef\}/);
    const rolavel = idx("ref={colabScopeRef}");
    const mascote = idx("<CorvoMascote");
    const rodape = idx('<div className="shrink-0 border-t bg-background px-4 py-3 flex flex-wrap items-center gap-2">');
    const janela = idx("<CorvoJanela");
    const guarda = idx("<UnsavedChangesGuard confirm");
    expect(rolavel).toBeLessThan(mascote);
    expect(mascote).toBeLessThan(rodape);
    expect(rodape).toBeLessThan(janela);
    expect(Math.abs(janela - guarda)).toBeLessThan(800);
    // o mascote fecha o invólucro logo depois: `</div>` do invólucro antes do rodapé
    expect(plan.slice(mascote, rodape)).toMatch(/\/>\s*\)\}\s*<\/div>\s*\{\/\*/);
  });

  it("mascote e janela ficam FORA de todo `fieldset` (o `disabled` do fieldset mataria o clique de quem só VÊ o card)", () => {
    expect(fieldsetsAbertosEm(idx("<CorvoMascote"))).toBe(0);
    expect(fieldsetsAbertosEm(idx("<CorvoJanela"))).toBe(0);
  });

  it("só no card EXISTENTE e semeado (`corvoAtivoDe`: quem não vê o Desenvolvimento não espera a ficha); o card lançado não tem corvo; o Dialog do card novo nunca monta", () => {
    expect(plan).toMatch(/const corvoAtivo = corvoAtivoDe\(\{ isEdit, modeloId: modeloId \?\? null, semeado, fichaVisivel, fichaCarregada: ficha\.carregado, fichaFalhou \}\);/);
    // a ficha que FALHOU na 1ª carga (de quem a vê) libera o corvo, que então diz "não consegui conferir"; a flag é só de leitura em `useFichaDados`
    expect(plan).toMatch(/const fichaFalhou = ficha\.habilitada && !ficha\.carregado && ficha\.dados\.cargaErro;/);
    expect(ler(`${DET}/ficha/useFichaDados.ts`)).toMatch(/condicoesErro,\s[\s\S]*cargaErro,/);
    expect(plan).toMatch(/const corvoVisivel = corvoAtivo && !lancado;/);
    expect(plan).toMatch(/\{corvoVisivel && \(\s*<CorvoMascote/);
    expect(plan).toMatch(/\{corvoVisivel && modeloId && \(\s*<CorvoJanela/);
    // o hook recebe `ativo` (não fala nem pergunta nada à RPC fora disso)
    expect(plan).toMatch(/ativo: corvoAtivo,/);
    // o Dialog do card novo e o do Sheet usam o MESMO `conteudo`: o que o mantém fora do Dialog é o `isEdit &&` em `corvoAtivo`
    expect(plan).toMatch(/\) : \(\s*\/\/ Criar card NOVO/);
  });

  it("o scroller ganha respiro embaixo quando o corvo aparece (`pb-24`), para o mascote não cobrir o último campo", () => {
    expect(plan).toMatch(/corvoVisivel \? "pb-24" : "pb-4"/);
  });

  it("o `salvouEm` sobe no INÍCIO do `aoSalvar` (antes de qualquer `await`)", () => {
    expect(plan).toMatch(/const \[salvouEm, setSalvouEm\] = useState\(0\);/);
    expect(plan).toMatch(/const aoSalvar = async \(\) => \{\s*setSalvouEm\(\(n\) => n \+ 1\);/);
    expect(plan).toMatch(/salvouEm,\s*\n?\s*ativo: corvoAtivo,|salvouEm,[\s\S]{0,40}ativo: corvoAtivo/);
  });

  it("as travas do corvo espelham as da tela: `reprovado` CRU do banco (não o `kanbanCard.isReprovado`), custo/varejo fechados, Integração e o LACRE da grade", () => {
    const bloco = plan.slice(idx("const travasCorvo: TravasSheet = {"), idx("const corvo = useCorvo({"));
    expect(bloco).toMatch(/sheetSomenteLeitura: perm\.sheetSomenteLeitura/);
    expect(bloco).toMatch(/planBloqueado: perm\.planBloqueado/);
    expect(bloco).toMatch(/compartilhadoBloqueado: perm\.compartilhadoBloqueado/);
    expect(bloco).toMatch(/devBloqueado,/);
    expect(bloco).toMatch(/podeEditarDev,/);
    expect(bloco).toMatch(/enviadoCad,/);
    expect(bloco).toMatch(/reprovado: ehReprovadoNoGate\(\(modeloData as any\)\?\.status_desenvolvimento, \(modeloData as any\)\?\.status_planejamento\)/);
    expect(bloco).not.toMatch(/kanbanCard\.isReprovado/);
    expect(bloco).toMatch(/custoFechado,/);
    expect(bloco).toMatch(/varejoFechado,/);
    expect(bloco).toMatch(/travaIntegracao,/);
    // âncora do lacre: a MESMA frase que a tela usa (`avisoGradeLacrada={gradeLacrada ? textoGradeLacrada(lacre) : null}`)
    expect(bloco).toContain("motivoGradeLacrada: gradeLacrada ? textoGradeLacrada(lacre) : null");
  });

  it("o hook recebe o estado REAL do Sheet (Explosão = `pendenciasEnvio`, Ordem = `enviarBloqueios`, Lançar = `lancarBloqueios`, `vis` por seção, `canView` real)", () => {
    const bloco = plan.slice(idx("const corvo = useCorvo({"), idx("const corvo = useCorvo({") + 1800);
    expect(bloco).toMatch(/pendenciasEnvio,/);
    expect(bloco).toMatch(/enviarBloqueios,/);
    expect(bloco).toMatch(/lancarBloqueios,/);
    expect(bloco).toMatch(/mostraEnviarExplosao,/);
    expect(bloco).toMatch(/canEdit,/);
    expect(bloco).toMatch(/canView,/);
    expect(bloco).toMatch(/otb: otbOn,/);
    expect(bloco).toMatch(/travas: travasCorvo,/);
    expect(bloco).toMatch(/secaoVisivel: \(s\) => vis\[s\],/);
    expect(bloco).toMatch(/lacrado: lacre\.lacrado,/);
    expect(bloco).toMatch(/refJaGravada: !!\(\(modeloData as any\)\?\.ref\),/);
    expect(bloco).toMatch(/campoFocado,/);
  });

  it("[I-3] `SECOES_DA_FICHA` (as seções que somem para quem não vê o Desenvolvimento) são EXATAMENTE as de `vis` amarradas a `fichaVisivel &&`", () => {
    const vis = plan.slice(idx("const vis: Record<SecaoSheetKey, boolean> = {"), idx("const vis: Record<SecaoSheetKey, boolean> = {") + 3500);
    const daFicha = [...vis.matchAll(/\b(\w+): fichaVisivel && /g)].map((m) => m[1]).sort();
    expect(daFicha).toEqual([...SECOES_DA_FICHA].sort());
    // `grade_revenda` (a grade do comprado) NÃO mora na ficha: fonte própria, quem edita o Planejamento segue podendo
    expect(SECOES_DA_FICHA.has("grade_revenda")).toBe(false);
  });

  it("[I-3] o erro das condições da ficha espelha `condicoesProntas` (isError ⇄ isSuccess): senão a lista da Explosão ficava 'conferindo' para sempre depois de uma releitura que falhou", () => {
    const f = ler(`${DET}/ficha/useFichaDados.ts`);
    expect(f).toMatch(/condicoesProntas: qCondicoes\.isSuccess,/);
    expect(f).toMatch(/const condicoesErro = qCondicoes\.isError;/);
    // mesma conta para a ficha: o `catalogosProntos` também é `isSuccess`, então o erro é `isError` (só vale com a ficha ainda não carregada: `fichaFalhou`)
    expect(f).toMatch(/\.some\(\(q\) => q\.isError\)/);
  });

  it("[I-3, Menor 1, 2, 3, 6] o hook também recebe: se a pessoa vê a ficha, de onde vem a lista da Explosão, a grade indisponível e a releitura do card/ficha; o mascote recebe a conferência", () => {
    const bloco = plan.slice(idx("const corvo = useCorvo({"), idx("const corvo = useCorvo({") + 2400);
    expect(bloco).toMatch(/fichaVisivel,/);
    expect(bloco).toMatch(/fonteExplosao,/);
    expect(bloco).toMatch(/gradeIndisponivel,/);
    expect(bloco).toMatch(/relendo: modeloFetching \|\| \(ficha\.habilitada && \(ficha\.dados\.bomFetching \|\| ficha\.dados\.condicoesFetching\)\),/);
    // a fonte da Explosão usa as MESMAS contas da tela (gate da etapa, lista pronta, erro de carga) — nada recalculado
    expect(plan).toMatch(/const fonteExplosao = fonteExplosaoDe\(\{[\s\S]*?gateOk: gateEnvio\.ok, gateCarregando: gateEnvio\.carregando,[\s\S]*?listaCalculada: ficha\.carregado && gradeCompradoPronta && requisitosExplosaoProntos,[\s\S]*?falhou: gradeComprado\.gradeModeloError/);
    expect(plan).toMatch(/<CorvoMascote[\s\S]*?conferencia=\{corvo\.fala\.conferencia\}/);
  });

  it("o voo só roda no CLIQUE de um item da janela: `onIrAte` chama `voarAte(item.alvo)` (a janela já se fechou) e nada mais chama `voarAte`", () => {
    expect(plan).toMatch(/const \{ voarAte \} = useVooDoCorvo\(\{ scopeRef: colabScopeRef, abrirSecao \}\);/);
    expect(plan).toMatch(/onIrAte=\{\(item\) => voarAte\(item\.alvo\)\}/);
    expect((plan.match(/voarAte\(/g) ?? []).length).toBe(1);
    expect(plan).toMatch(/mobile=\{isMobile\}/);
    expect(plan).toMatch(/const isMobile = useIsMobile\(\);/);
  });

  it("os destinos seguem o 'pode ir para' da loja: o `useFichaKanban` expõe `transicoes` pela origem SALVA e o `useCorvo` as repassa a `destinosDoCorvo`", () => {
    const ficha = semComentarios(ler(`${DET}/ficha/useFichaKanban.ts`));
    expect(ficha).toMatch(/transicoesDoModelo\(cfgRow \?\? null, modeloKanban\.origem, fluxoDoModelo\(modeloKanban\.origem, kanbanCfg\)\.map\(\(c\) => c\.key\)\)/);
    expect(ficha).toMatch(/^\s+transicoes,$/m); // entra no objeto devolvido
    const corvo = semComentarios(ler(`${DET}/corvo/useCorvo.ts`));
    expect(corvo).toMatch(/"refNaEtapa" \| "transicoes">/);
    expect(corvo).toMatch(/destinosDoCorvo\(\{[^}]*transicoes: k\.transicoes[^}]*\}\)/);
  });
});

describe("`foco.ts` e `useVooDoCorvo.ts` acham o corvo pelos atributos PRÓPRIOS, nunca por `data-testid` (que é só de teste)", () => {
  it("nenhum `data-testid` no CÓDIGO (os comentários podem citá-lo)", () => {
    for (const f of ["foco.ts", "useVooDoCorvo.ts"]) {
      const codigo = semComentarios(ler(`${DET}/corvo/${f}`));
      expect(codigo, f).not.toContain("data-testid");
    }
    const foco = ler(`${DET}/corvo/foco.ts`);
    expect(foco).toContain('"[data-corvo-botao]"');
    expect(foco).toContain('"[data-corvo-janela]"');
  });

  it("o mascote e a janela carregam os atributos que o `foco.ts` procura", () => {
    expect(ler(`${DET}/corvo/CorvoMascote.tsx`)).toMatch(/data-corvo-botao=""/);
    expect(ler(`${DET}/corvo/CorvoJanela.tsx`)).toMatch(/data-corvo-janela=""/);
  });
});
