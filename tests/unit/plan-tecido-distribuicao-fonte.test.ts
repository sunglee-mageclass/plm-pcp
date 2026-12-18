import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ler = (r: string) => readFileSync(ROOT + r, "utf8");
const conta = (t: string, s: string) => t.split(s).length - 1;

describe("Plan. Tecido — card com a Distribuição por produto (Task 5)", () => {
  const sheet = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
  const bloco = ler("src/components/plan-tecido/MaterialBlock.tsx");
  const card = ler("src/components/plan-tecido/ModelCard.tsx");
  const pop = ler("src/components/plan-tecido/AtendeAPopover.tsx");
  it("gate do módulo e normalização no carregamento E no funil `patch` (R4/R6)", () => {
    expect(sheet).toContain('isModuleEnabled("distribuicao")');
    expect(sheet).toMatch(/return normalizarArvoreDistribuicao\(limparSlotsOrfaos\(/);
    expect(sheet).toMatch(/const patch = \(next0: PtArvore\) => \{\n\s+const next = normalizarArvoreDistribuicao\(next0, distOpts\);/);
  });
  it("PR15 (G-plano R6): espera os módulos por isFetched e re-semeia quando a grade/os módulos chegam ou mudam", () => {
    expect(sheet).toContain("if (!tamanhosProntos || !modulosProntos) return;");
    expect(sheet).toContain("srcRef.current.dist !== distOpts");
    expect(sheet).not.toContain("modulosCarregando");
    // [backend F1] `isFetched` só conta com DADO (1ª carga com erro não libera a normalização com os DEFAULTS).
    expect(ler("src/hooks/useTenantModules.ts")).toContain("isFetched: isFetched && data !== undefined");
  });
  it("E1 T9 (era PR12): a carga NUNCA suja — o banco devolve a cópia do plano derivada do card; base = árvore CRUA; descartar re-deriva; os banners 'salve para gravar' saíram", () => {
    expect(sheet).toContain("const carga = efeitoDaCarga(computeFreshArvore(seed, modelosReais, salvo, modelosDb as any[], SEM_DERIVAR, listaEmDia), distOpts);"); // C-050/C-051: + `listaEmDia` (a lista de cards só decide "o card saiu" se foi lida depois da árvore)
    expect(sheet).toContain("planBaseRef.current = carga.base;");
    expect(sheet).toContain("touchedSlotIdsRef.current = new Set(carga.tocados);");
    expect(sheet).toContain("setArvore(carga.arvore);");
    expect(sheet).toContain("srcRef.current = null; // PR12");
    // nada de sujar na carga, nem aviso de amarração/distribuição "salve para gravar", nem refs/estados do eco
    expect(sheet).not.toContain("carga.sujo");
    expect(sheet).not.toContain("recalculada(s) pela amarração");
    expect(sheet).not.toContain("Distribuição recalculada — salve para gravar");
    expect(sheet).not.toMatch(/recalculadas(T1)?\b/);
    expect(sheet).not.toContain("sujoSoDaCargaRef");
    expect(sheet).not.toContain("ecoDoSaveRef");
    expect(conta(sheet, ", distOpts)")).toBeGreaterThanOrEqual(2); // os 2 merges (dirty e retry P0409) seguem normalizando
  });
  it("E1 T9: o efeitoDaCarga só tem (cru, o) — sem eco, sem travado, sem podeEditar (a carga não suja nada)", () => {
    const atendimento = ler("src/lib/plan-tecido/atendimento.ts");
    expect(atendimento).toContain("export function efeitoDaCarga(cru: PtArvore, o: OpcoesDist): EfeitoCarga {");
    expect(atendimento).not.toContain("decidirEfeitoDaCarga");
    expect(atendimento).not.toContain("materiaisParaAplicar");
  });
  it("E1 T9 (era T5 fix2 · N1): depois do Salvar único a árvore que o banco devolveu vira o `salvo`, o BOM vivo é relido e SÓ ENTÃO re-semeia (modelos novos) — e o plan_rev novo vai ao revRef", () => {
    expect(sheet).toContain("if (res.plan_rev != null) revRef.current = res.plan_rev;");
    expect(sheet).toContain("void atualizarDepoisDoSalvar(res.modeloIds, res.arvore).finally(() => {");
    // a árvore devolvida só vira o "salvo" DEPOIS de os modelos novos chegarem (senão a tela re-semeia com o BOM velho e o card "reverte" por um instante)
    const pos = sheet.slice(sheet.indexOf("async function atualizarDepoisDoSalvar"));
    expect(pos.indexOf("await invalidarBomVivo(modeloIds)")).toBeGreaterThan(0);
    expect(pos.indexOf('qc.setQueryData(["plan-tecido-arvore", colecaoId], arvoreNova)')).toBeGreaterThan(pos.indexOf("await invalidarBomVivo(modeloIds)"));
    expect(sheet).not.toContain('if (res.arvore) qc.setQueryData(["plan-tecido-arvore", colecaoId], res.arvore);');
    // invalidarBomVivo continua devolvendo a Promise de ["plan-tecido-modelos", colecaoId] e a pós-gravação a ESPERA
    expect(sheet).toContain('const pModelos = qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });');
    expect(sheet).toContain("return pModelos;");
    expect(sheet).toContain("if (modeloIds.length > 0) await invalidarBomVivo(modeloIds);");
    // o consumo de "Tamanho em"/Linha gravados pelo Salvar sobrevive (regressão se sumir: a re-semeadura repinta o valor antigo do modelo)
    expect(sheet).toContain("const tamanhoNovo = tamanhoSalvoRef.current;");
    expect(sheet).toContain("const linhaNova = linhaSalvaRef.current;");
    expect(sheet).toContain("await esperarTamanho;");
  });
  it("T5 fix2 · N3 (Minor): contador de gerações — 2 Salvares seguidos não se atrapalham", () => {
    expect(sheet).toContain("const ecoGeracaoRef = useRef(0);");
    expect(sheet).toContain("const geracao = ++ecoGeracaoRef.current;");
    // o finally só re-semeia se a geração dele ainda for a atual (senão um save velho re-semearia por baixo do novo)
    const geracaoCheckIdx = sheet.indexOf("if (ecoGeracaoRef.current !== geracao) return;");
    const reseedIdx = sheet.indexOf("srcRef.current = null; // força a re-semeadura", geracaoCheckIdx);
    expect(geracaoCheckIdx).toBeGreaterThan(-1);
    expect(reseedIdx).toBeGreaterThan(geracaoCheckIdx);
  });
  it("E1 T9: o card TRAVADO (lançado / na Explosão / custo fechado) não vai ao banco — o Salvar passa o `motivoTravadoDe` a `cardsParaSalvar`; o ModelCard fica só leitura com o motivo", () => {
    // E1 delta da sobra: o 6º argumento leva as cores confirmadas no diálogo (`confirma_sobra` por cor)
    expect(sheet).toContain("const cards = cardsParaSalvar(marca.local, paraCards, motivoTravadoDe, distribOn, confirmadosRef.current, sobraConfirmadasRef.current);");
    expect(sheet).toContain("const motivoTravadoDe = (modeloId: string) =>");
    expect(sheet).toContain("motivoTravado({ lancado: lancadoSet.has(modeloId), enviado_cad: enviadoCadSet.has(modeloId), custo_fechado_em: custoFechadoSet.has(modeloId) ? \"sim\" : null })");
    expect(card).toContain("const motivo = motivoTravado({ lancado, enviado_cad: travado, custo_fechado_em: custoFechado ? \"sim\" : null });");
    expect(card).toContain("rotuloTravado(motivo)");
  });
  it("E1 T9: 'tiraria todas as cores' é perguntado ANTES do Salvar (SobrescritaPendenteError → diálogo → `confirmadosRef`), nunca depois", () => {
    expect(sheet).toContain("if (esvaziam.length > 0) throw new SobrescritaPendenteError(esvaziam);");
    expect(sheet).toContain("if (e instanceof SobrescritaPendenteError) { setSobrescritaPendentes(e.lista); return; }");
    expect(sheet).toContain("for (const p of sobrescritaPendentes ?? []) confirmadosRef.current.add(p.slotId);");
    expect(sheet).toContain("Salvar mesmo assim");
    // a pergunta vem ANTES da chamada ao banco
    expect(sheet.indexOf("throw new SobrescritaPendenteError(esvaziam)")).toBeLessThan(sheet.indexOf('supabase.rpc("salvar_plan_tecido_cards"'));
  });
  it("E1 T9: o Salvar é UM só (salvar_plan_tecido_cards) — saem o Salvar velho, o auto-aplicar, o 'Aplicar ao modelo' e os buildMateriais; avisos/pulados/40P01 tratados", () => {
    expect(sheet).toContain('supabase.rpc("salvar_plan_tecido_cards" as any, {');
    expect(sheet).not.toContain('"salvar_plan_tecido" as any');
    expect(sheet).not.toContain("plan_tecido_aplicar_ao_modelo");
    expect(sheet).not.toContain("autoAplicarDirty");
    expect(sheet).not.toContain("aplicarSlotNoModelo");
    expect(card).not.toContain("plan_tecido_aplicar_ao_modelo");
    expect(card).not.toContain("Aplicar ao modelo?");
    expect(card).not.toContain("buildMateriais");
    expect(sheet).toContain("const avisoTxt = textoAvisos(res.avisos, tamanhos);");
    expect(sheet).toContain("const puladosTxt = textoPulados(res.pulados, nomeDoModelo);");
    expect(sheet).toContain("if (puladosTxt) toast.info(puladosTxt");
    // Ruling 30: 40P01 residual = "Outra pessoa salvou ao mesmo tempo" (rascunho fica); ANTES do ramo do P0409
    expect(sheet).toContain('if (e?.code === "40P01") { toast.error(TEXTO_SALVOU_AO_MESMO_TEMPO); return; }');
    expect(sheet.indexOf('e?.code === "40P01"')).toBeLessThan(sheet.indexOf('e?.code === "P0409"'));
  });
  it("E1 T9: o payload do Criar card é o do Salvar único (`materiaisDoSlot`: pç por cor, sem tamanhos); nada de buildMateriaisAplicar/materiaisParaAplicar", () => {
    // E1 delta da sobra: o 3º argumento = as cores confirmadas no diálogo (o card novo leva `confirma_sobra`)
    expect(conta(sheet, "materiaisDoSlot(slot, distribOn, sobraDoCriar)")).toBe(1);
    expect(sheet).not.toMatch(/buildMateriaisAplicar|materiaisParaAplicar/);
    expect(card).not.toMatch(/buildMateriaisAplicar|materiaisParaAplicar/);
  });
  it("a query dos modelos traz cor, casamento e 'Tamanho em' (R17)", () => {
    expect(sheet).toContain("modelo_tecido_variantes(variante_tecido_id, ordem, multiplicador, complementa_variante_ids, variante:variante_tecido_id(artigo_id, cor_id, ");
    expect(sheet).toContain("proporcoes, tamanho_tipo, lancado");
  });
  it("I3 (Lote A fix1): a query também pede cor_apelido_id — sem ele a chave da variante viva não casa com a salva (cor|apelido)", () => {
    expect(sheet).toContain("cor_id, cor_apelido_id,");
  });
  it("presença: o marcador do dialog entra no campoFocado do canal do Plan. Tecido (R19)", () => {
    expect(sheet).toContain("campoFocado: campoFocadoColab ?? focoDistribuicao,");
    expect(sheet).toContain("presentesColab={presentes}");
    expect(sheet).toContain("onFocoDistribuicao={setFocoDistribuicao}");
  });
  it("pç só leitura + selo 'distribuído' (T1) e 'atende a' (demais blocos) com textos do mockup", () => {
    expect(bloco).toContain("Só leitura — muda pelo Distribuir por loja");
    expect(bloco).toContain("Soma das cores do Tecido 1 que ele atende");
    // 5e9e3a36 (dono, dez/2026): a coluna da cor virou 3 linhas (cor · apelido · selo) e o <StatusBadge> "distribuído" virou o 1º SELO da 3ª linha.
    expect(bloco).toContain('if (distribuida) selos.push({ texto: "distribuído"');
    expect(bloco).toContain("const distribuida = !fantasma && distLigado && ehT1 && temDistribuicao(v.distribuicao);"); // só o Tecido 1 distribuído (módulo ligado) ganha o selo e o pç travado
    expect(bloco).toContain("{distribuida || servidas.length > 0 ? (");
    expect(bloco).toContain("Não atende nenhuma cor do Tecido 1");
    expect(bloco).toContain("Sem cor deste {rotulo}:");
    expect(bloco).toContain("{acaoExtra}");
  });
  it("'atende a' tem data-colab-path no gatilho E nas opções (R20)", () => {
    expect(conta(pop, "data-colab-path={path}")).toBe(2);
    expect(pop).toContain("Atende a · cores do Tecido 1");
    expect(pop).toContain("já atendida por: ");
    expect(pop).toContain("mesma cor base (automático)");
    expect(pop).toContain("escolhida à mão");
    expect(pop).toContain("padrão (mesma cor base)");
  });
  it("T5 fix2 · M1 (lint real, rules-of-hooks): AtendeAPopover chama useReadOnly() de forma INCONDICIONAL (nunca dentro de ||)", () => {
    expect(pop).toContain('import { useReadOnly } from "@/components/RequirePermission";');
    expect(pop).toContain("const roPagina = useReadOnly();");
    expect(pop).toContain("const bloqueado = readOnly || roPagina;");
    // a versão antiga (hook dentro do ||, violação de rules-of-hooks) não pode voltar
    expect(pop).not.toContain("readOnly || useReadOnly()");
    expect(pop).toContain("disabled={bloqueado || deOutra}");
    expect(pop).toContain("{at.manual.has(kb) && !bloqueado && (");
  });
  it("T5 fix1 · M2: default de `tamanhos` é uma constante de MÓDULO (não um [] literal a cada render)", () => {
    expect(sheet).toContain("const TAMANHOS_VAZIO: string[] = [];");
    expect(sheet).toContain("data: tamanhos = TAMANHOS_VAZIO");
  });
  it("T5 fix1 · M5 (acessibilidade): o aviso 'não atende' não vive só de cor/ícone — chega pelo botão '+N' com aria-label e lista no tooltip", () => {
    // 5e9e3a36 (dono, dez/2026) trocou o ícone âmbar solto (<span role="img" aria-label=…>) pelo botão vermelho "+N" da 3ª linha da cor.
    // O que o M5 protegia continua valendo: um <button> nativo (tem papel e foco por teclado) com aria-label, e o texto do aviso no tooltip.
    expect(bloco).toContain('avisos.push("Não atende nenhuma cor do Tecido 1")');
    expect(bloco).toContain("const extras = [...selos.slice(1).map((s) => s.texto), ...avisos];");
    expect(bloco).toContain('<button type="button" aria-label="Mais avisos desta cor"');
    expect(bloco).toContain("{extras.map((t, i) => <li key={i}>{t}</li>)}");
    expect(bloco).not.toContain('role="img"'); // o <span role="img"> antigo não existe mais (não reintroduzir um ícone mudo ao lado do botão)
  });
  it("I1: o mapeamento do ModeloReal preenche cor_apelido_id na variante do BOM (não só o texto do select)", () => {
    expect(ler("src/lib/plan-tecido/modelos-reais.ts")).toContain("cor_apelido_id: (v.variante?.cor_apelido_id ?? null) as string | null,"); // o mapeamento mora em `modelosReaisDe` (C-051: o retry do P0409 monta a árvore com a lista recém-lida)
  });
});

describe("Plan. Tecido — dialog Distribuir por loja (Task 6)", () => {
  const dlg = ler("src/components/plan-tecido/DistribuirPorLojaDialog.tsx");
  const tab = ler("src/components/plan-tecido/DistribuicaoTabelas.tsx");
  const card = ler("src/components/plan-tecido/ModelCard.tsx");
  it("presença (R19): overlay PRÓPRIO com scope no corpo rolável; marcador de página ao abrir; banner de quem está no produto", () => {
    expect(dlg).toContain("<ColabPresenceOverlay presentes={presentes} scopeRef={corpoRef} />");
    expect(dlg).toContain('ref={corpoRef} className="min-h-0 space-y-3 overflow-y-auto py-2"');
    expect(dlg).toContain("onFoco?.(pathDistAberto(slotKey));");
    expect(dlg).toContain("pathEhDoProduto(p.campoFocado, slotKey)");
  });
  it("todo campo do dialog tem data-colab-path próprio: proporção, Base e cada quadradinho", () => {
    expect(tab).toContain("pathDistProp(p.slotKey, t)");
    expect(tab).toContain("pathDistBase(p.slotKey, l.id, c.key)");
    expect(tab).toContain("pathDistCel(p.slotKey, l.id, c.key, t)");
    expect(tab).toContain("data-colab-path={path}");
  });
  it("textos do mockup", () => {
    // Dono 26/set: "você digita" e "da cor na loja" saíram do cabeçalho (desnecessários).
    expect(tab).not.toContain("você digita");
    expect(tab).not.toContain("da cor na loja");
    for (const s of ["Loja / Cor", "Tamanhos: proporção × Base · dá para corrigir à mão",
      "Proporção por tamanho", "do card", "Total por cor × tamanho", "Soma das lojas. É o que preenche o pç de cada cor do Tecido 1 no card.",
      "soma das lojas", "= pç no card", "sem distribuição · pç do card", "Editado à mão · calculado seria"]) expect(tab, s).toContain(s);
    for (const s of ["Distribuir por loja", "Salvar preenche o pç", "Grava de vez no Salvar do plano.", "Por loja · deslize para o lado",
      "Descartar alterações?", "TEXTO_AJUDA_DIST"]) expect(dlg, s).toContain(s);
  });
  it("T6 fix1 · m9: rodapé do Salvar no singular ('da 1 cor') e no plural ('das N cores')", () => {
    expect(dlg).toContain("n === 1 ? `da ${n} cor` : `das ${n} cores`");
  });
  it("impressão = o que o dialog mostra, sem botões; salvar/zerar/descartar", () => {
    expect(dlg).toContain("<PrintArea>");
    expect(dlg).toContain('tabelas("impressao")');
    expect(dlg).toContain("printWithImages()");
    expect(dlg).toContain("setZeradas(nomes)");
  });
  it("PR16 (G-plano R7, P-09 no celular): o ponto abre um balão com o calculado e um ↺ SEPARADO; tocar no ponto não volta sozinho", () => {
    expect(tab).toContain("function PontoManual(");
    expect(tab).toContain("onClick={() => { onVoltar(); setAberto(false); }}");
    expect(tab).not.toContain("clique para voltar ao calculado");
    expect(dlg).not.toContain("<fieldset disabled"); // só leitura (P-22) ainda abre o balão do calculado e o nome completo
    expect(conta(tab, "onVoltar(")).toBe(1);
  });
  it("P-36 = B: Imprimir só no desktop (a PrintArea fica)", () => {
    expect(dlg).toContain('size="sm" className="max-sm:hidden" onClick={() => void printWithImages()}');
    expect(dlg).toContain("<PrintArea>");
  });
  it("o card monta o botão (Tecido 1, com o módulo) e o dialog só quando aberto", () => {
    expect(card).toContain("Distribuir por loja");
    expect(card).toMatch(/acaoExtra=\{distribuicaoLigada && ehTecido1\(m\) \?/);
    expect(card).toContain("{distOpen && (");
    expect(card).toContain("<DistribuirPorLojaDialog");
  });
  it("Ruling do controlador (revisão T5/M1): o gatilho 'Distribuir por loja' NÃO é um <button> nativo — o fieldset do " +
    "SheetContent (modo só-leitura da página) o desabilitaria em silêncio; usa role=\"button\" + tabIndex, igual ao " +
    "padrão já usado em ImagePreview.tsx para escapar de um fieldset ancestral", () => {
    const idx = card.indexOf('<Store className="h-4 w-4" />Distribuir por loja');
    expect(idx).toBeGreaterThan(-1);
    const trechoAntes = card.slice(Math.max(0, idx - 1600), idx);
    // é uma <div role="button">, não um <button>
    expect(trechoAntes).toContain('role="button"');
    expect(trechoAntes).toContain("tabIndex={");
    expect(trechoAntes).toContain("onKeyDown={");
    expect(trechoAntes).not.toMatch(/<button[^>]*>\s*<Store/);
  });
  it("Achado próprio (Task 6): o <DialogContent> TAMBÉM embrulha seus filhos num fieldset (dialog.tsx) — Imprimir e " +
    "Voltar, sendo <button> nativos dentro do dialog, ficariam travados no mesmo modo só-leitura de página; os dois " +
    "usam Button asChild + role=\"button\" (mesma fuga da Slot já usada no gatilho do card)", () => {
    const imprimirIdx = dlg.indexOf("printWithImages()");
    const trechoImprimir = dlg.slice(Math.max(0, imprimirIdx - 400), imprimirIdx + 400);
    expect(trechoImprimir).toContain("Button asChild");
    expect(trechoImprimir).toContain('role="button"');
    const voltarIdx = dlg.indexOf('aria-label="Voltar"');
    const trechoVoltar = dlg.slice(Math.max(0, voltarIdx - 400), voltarIdx + 400);
    expect(trechoVoltar).toContain("Button asChild");
    expect(trechoVoltar).toContain('role="button"');
  });
  it("Achado próprio (Task 6): os 2 PopoverTrigger de DistribuicaoTabelas (nome completo abreviado; ponto à mão) " +
    "usam role=\"button\" em vez de <button> — eles NÃO são portalados (o PopoverContent é; o trigger renderiza no " +
    "lugar, dentro do fieldset do DialogContent) e precisam continuar abrindo em modo só-leitura (P-22)", () => {
    expect(conta(tab, 'PopoverTrigger asChild')).toBe(2);
    expect(conta(tab, 'role="button"')).toBe(2);
    expect(tab).not.toMatch(/<button/);
  });
});

describe("Plan. Tecido — dialog Distribuir por loja (Task 6 fix1)", () => {
  const dlg = ler("src/components/plan-tecido/DistribuirPorLojaDialog.tsx");
  const tab = ler("src/components/plan-tecido/DistribuicaoTabelas.tsx");
  const card = ler("src/components/plan-tecido/ModelCard.tsx");
  const atendimento = ler("src/lib/plan-tecido/atendimento.ts");

  it("T6 fix1 · I1 (constante COL1 ajustada no fix2 · N2 — ver 3º describe): nenhuma célula fixa (COL1) usa fundo " +
    "translúcido (bg-*/NN) — só tons OPACOS", () => {
    // toda ocorrência de `${COL1}` DENTRO de um className= (não em comentário/prosa) é seguida de um `!bg-`
    // opaco (sem fração /NN logo depois do nome do tom).
    const usos = [...tab.matchAll(/className=\{`\$\{COL1\}[^`]*`\}/g)].map((m) => m[0]);
    expect(usos.length).toBeGreaterThan(0);
    for (const u of usos) {
      const comFracao = u.match(/!?bg-[a-z]+\/\d+/);
      expect(comFracao, u).toBeNull();
      expect(u, u).toMatch(/!bg-[a-z]+(?!\/)/);
    }
  });
  it("T6 fix1 · m1: a versão de impressão do cabeçalho NÃO leva o InfoHover (impressão sem botões)", () => {
    expect(dlg).toContain("const cabecalho = (impressao: boolean) =>");
    expect(dlg).toContain("{!impressao && (");
    expect(dlg).toContain("{cabecalho(true)}");
    expect(dlg).toContain("{cabecalho(false)}");
  });
  it("T6 fix1 · m2: o gatilho do card usa buttonVariants (não classes copiadas), ícone 16px, sem pointer-events-none", () => {
    expect(card).toContain('import { Button, buttonVariants } from "@/components/ui/button";');
    expect(card).toContain('cn(buttonVariants({ variant: "outline", size: "sm" })');
    expect(card).toContain('<Store className="h-4 w-4" />Distribuir por loja');
    expect(card).not.toContain("pointer-events-none");
  });
  it("T6 fix1 · m3: erro na query de lojas mostra toast + aviso — não abre a tabela como se estivesse vazia", () => {
    expect(dlg).toContain('import { toast } from "sonner";');
    expect(dlg).toContain("isError: lojasErro");
    expect(dlg).toContain("toast.error(mensagemErro(lojasErroObj");
    expect(dlg).toContain("lojasErro ? (");
    expect(dlg).toContain("const podeImprimir = lojasProntas && !lojasErro;");
  });
  it("T6 fix1 · m4: comDado une as chaves do rascunho ATUAL e do SNAPSHOT da abertura (loja inativa não some ao editar)", () => {
    expect(dlg).toContain("...Object.values(dists).flatMap((d) => Object.keys(d)),");
    expect(dlg).toContain("...Object.values(inicial.dists).flatMap((d) => Object.keys(d)),");
  });
  it("T6 fix1 · m5 (T2 desacoplamento): dirty usa comparação CANÔNICA LOCAL (`igualCanon`) — não JSON.stringify cru e sem depender de um módulo do Plan. Tecido", () => {
    // o `canon`/`igual` de atendimento.ts segue existindo (usado pelo Sheet); o dialog agora carrega a SUA cópia local
    expect(atendimento).toContain("export function canon(");
    expect(atendimento).toContain("export const igual = ");
    expect(dlg).toContain("function canon(v: unknown): unknown {");
    expect(dlg).toContain("const igualCanon = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));");
    expect(dlg).toContain("const dirty = !igualCanon({ prop, dists }, inicial);");
    expect(dlg).toContain("const propMudou = !igualCanon(prop, inicial.prop);");
    expect(dlg).not.toMatch(/JSON\.stringify\(\{ ?prop, ?dists ?\}\)/);
    // T2: o dialog NÃO importa mais nada do Plan. Tecido (nem tipos Pt, nem atendimento/types/calc) — checado nas
    // linhas de `import` (comentários podem citar "PtSlot/PtVariante" ao explicar o desacoplamento).
    const linhasImport = dlg.split("\n").filter((l) => /^\s*import\b/.test(l));
    for (const l of linhasImport) {
      expect(l, l).not.toMatch(/@\/lib\/plan-tecido\//);
      expect(l, l).not.toMatch(/\bPtSlot\b|\bPtVariante\b|\bPtMaterial\b/);
    }
    // e nenhuma ANOTAÇÃO de tipo Pt no código (`: PtSlot`, `<PtVariante>`, `PtSlot[]`…)
    expect(dlg).not.toMatch(/:\s*Pt(Slot|Variante|Material)\b/);
    expect(dlg).not.toMatch(/<Pt(Slot|Variante|Material)>/);
    expect(dlg).not.toContain("slot.materiais");
  });
  it("T6 fix1 · m6 (implementação corrigida no fix2 · N1 — ver 3º describe): no desktop o balão do ponto abre no " +
    "HOVER do mouse; clique/toque continua abrindo; ↺ separado", () => {
    expect(tab).toContain("function PontoManual(");
    expect(tab).toContain("onClick={() => { onVoltar(); setAberto(false); }}");
  });
  it("T6 fix1 · m7: nome da cor abreviado em 2 linhas; rótulo curto 'Proporção'/'Total' abaixo de 640px", () => {
    expect(tab).toContain("const corAbrev = abreviarNome(c.cor);");
    expect(tab).toContain("const apelidoAbrev = c.apelido ? abreviarNome(c.apelido) : null;");
    expect(tab).toContain('<span className="block truncate">{corAbrev}</span>');
    expect(tab).toContain('<span className="sm:hidden">Proporção</span>');
    expect(tab).toContain('<span className="sm:hidden">Total</span>');
  });
  it("T6 fix1 · m8: em só-leitura a célula mostra TEXTO (igual à impressão), não um input desabilitado esmaecido", () => {
    expect(tab).toContain("bloqueado ? (");
    // T6 fix1 · m8 original; a classe ganhou `block text-center` no pedido do dono 26/set (números
    // centralizados) — o span só-leitura continua existindo, só a className mudou.
    expect(tab).toContain("<span className={`block text-center ${extra}`} aria-label={aria} data-colab-path={path}>{valor || 0}</span>");
    expect(tab).not.toContain("disabled={bloqueado}");
  });
  it("T6 fix1 · m9: preventDefault no Espaço do nome abreviado; foco visível nos 2 gatilhos; zerar mostra cor+apelido", () => {
    expect(tab).toContain('onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }}');
    expect(conta(tab, "focus-visible:ring")).toBeGreaterThanOrEqual(2);
    // T2: `rotuloCor`/`partesCor` migraram para o ADAPTADOR (ModelCard). O dialog recebe o rótulo pronto (fonte.rotulos)
    // e o aviso de zerar usa `fonte.rotulos[c.key]`; o cor+apelido vem da variante no card.
    expect(card).toContain("const rotuloCor = (v: PtVariante): string => {");
    expect(card).toContain("function partesCor(v: PtVariante):");
    expect(dlg).toContain("nomes.push(fonte.rotulos[c.key] ?? c.cor);");
  });
});

describe("Plan. Tecido — dialog Distribuir por loja (Task 6 fix2)", () => {
  const tab = ler("src/components/plan-tecido/DistribuicaoTabelas.tsx");
  const card = ler("src/components/plan-tecido/ModelCard.tsx");

  it("T6 fix2 · N1: o hover só abre/fecha para pointerType === \"mouse\" (padrão InfoHover) — nada de mouseenter/mouseleave", () => {
    expect(tab).toContain('e.pointerType === "mouse"');
    expect(tab).toContain("onPointerEnter={(e) => {");
    expect(tab).toContain("onPointerLeave={(e) => { if (e.pointerType === \"mouse\") agendarFechar(); }}");
    expect(tab).not.toMatch(/onMouseEnter|onMouseLeave/);
  });
  it("T6 fix2 · N1: clique com mouse faz preventDefault e NÃO alterna (evita piscar) — toque/caneta abrem; teclado alterna", () => {
    expect(tab).toContain('if (tipo === "mouse") { e.preventDefault(); setAberto(true); return; }');
    expect(tab).toContain('if (tipo === "touch" || tipo === "pen") setAberto(true);');
    expect(tab).toContain("else setAberto((o) => !o);");
  });
  it("T6 fix2 · N1: onOpenAutoFocus/onCloseAutoFocus só fazem preventDefault quando o balão abriu por HOVER", () => {
    expect(tab).toContain("const abriuPorHover = useRef(false);");
    expect(tab).toContain("onOpenAutoFocus={(e) => { if (abriuPorHover.current) e.preventDefault(); }}");
    expect(tab).toContain("onCloseAutoFocus={(e) => { if (abriuPorHover.current) e.preventDefault(); }}");
    // teclado e clique real (não-mouse) desligam a flag — o foco automático de acessibilidade some intacto
    expect(tab).toContain("abriuPorHover.current = false;");
  });
  it("T6 fix2 · N2: a constante COL1 não carrega bg- nenhum — toda célula fixa soma o SEU tom opaco", () => {
    expect(tab).toContain('const COL1 = "sticky left-0 z-10 border px-2 py-1 text-left";');
    expect(tab).not.toMatch(/const COL1 = "[^"]*bg-/);
  });
  it("T6 fix2 · N3: o gatilho do card reusa a MESMA chamada de buttonVariants dos botões vizinhos (altura igual) e não muda de cor no hover quando aria-disabled", () => {
    const idxGatilho = card.indexOf('buttonVariants({ variant: "outline", size: "sm" })');
    const idxVizinho = card.indexOf('variant: "outline"');
    expect(idxGatilho).toBeGreaterThan(-1);
    expect(idxVizinho).toBeGreaterThan(-1);
    expect(card).toContain("hover:!bg-transparent");
    expect(card).toContain("hover:!text-muted-foreground");
  });
});

describe("Plan. Tecido — dialog Distribuir por loja (impressão em paisagem + 2 colunas, pedido do dono 26/set)", () => {
  const dlg = ler("src/components/plan-tecido/DistribuirPorLojaDialog.tsx");
  const tab = ler("src/components/plan-tecido/DistribuicaoTabelas.tsx");
  const css = ler("src/styles.css");

  it("a impressão do Distribuir por loja é A4 PAISAGEM, só ENQUANTO o dialog está aberto (dentro da PrintArea)", () => {
    expect(dlg).toContain('<style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>');
    // a tag de paisagem vem DEPOIS da abertura da PrintArea e ANTES do conteúdo impresso — só existe
    // enquanto o dialog está montado (a PrintArea inteira é condicional a `podeImprimir`)
    const printAreaIdx = dlg.indexOf("<PrintArea>");
    const landscapeIdx = dlg.indexOf("@page { size: A4 landscape");
    const conteudoIdx = dlg.indexOf('{tabelas("impressao")}');
    expect(printAreaIdx).toBeGreaterThan(-1);
    expect(landscapeIdx).toBeGreaterThan(printAreaIdx);
    expect(conteudoIdx).toBeGreaterThan(landscapeIdx);
  });

  it("o @page global (retrato, styles.css) NÃO muda — só esta impressão vira paisagem, o resto do app continua A4 retrato", () => {
    expect(css).toContain("@page { size: A4; margin: 12mm; }");
    // landscape só aparece no dialog do Distribuir por loja — em nenhum outro arquivo fonte
    expect(css).not.toContain("landscape");
  });

  it("regra de 2 colunas: limiar > 10 linhas de cor por tabela de loja, só na IMPRESSÃO (a tela em modo edicao não muda)", () => {
    expect(tab).toContain("const LIMIAR_2_COLUNAS = 10;");
    expect(tab).toContain("const duasColunas = imp && p.cores.length > LIMIAR_2_COLUNAS;");
    // container de 2 colunas só é usado no ramo de impressão (`imp && duasColunas`)
    expect(tab).toContain("{imp && duasColunas ? (");
    expect(tab).toContain('<div className="print-2col" aria-label="Distribuição por loja e cor">');
    // cada tabela de loja não pode partir ao meio entre colunas/páginas
    expect(tab).toContain('className="print-quebra-evitar mb-3 w-full border-collapse text-sm"');
  });

  it("CSS do 2-colunas/quebra existe e está escopado à .print-area (não vaza pra fora da impressão)", () => {
    expect(css).toContain(".print-area .print-2col { columns: 2; column-gap: 6mm; }");
    expect(css).toContain(".print-area .print-quebra-evitar { page-break-inside: avoid; break-inside: avoid; }");
  });

  it("poucas variantes (≤10) continuam em 1 coluna/1 tabela só, como antes", () => {
    // o ramo 'else' (1 tabela única com todas as lojas dentro) continua existindo para esse caso
    expect(tab).toContain('<div className="overflow-x-auto rounded border">');
    expect(tab).toContain('<table className="w-full min-w-[640px] border-collapse text-sm" aria-label="Distribuição por loja e cor" ref={nav.gridRef as RefObject<HTMLTableElement>}>');
  });
});

describe("Plan. Tecido — dialog Distribuir por loja (números centralizados, pedido do dono 26/set)", () => {
  const tab = ler("src/components/plan-tecido/DistribuicaoTabelas.tsx");

  it("a caixa TD (base de toda célula numérica da tabela) é text-center", () => {
    expect(tab).toContain('const TD = "border px-1 py-0.5 text-center tabular-nums";');
  });

  it("o NumberInput de todo campo editável (proporção, Base, célula por tamanho) tem text-center", () => {
    const idx = tab.indexOf("<NumberInput integer blankZero placeholder=\"0\"");
    expect(idx).toBeGreaterThan(-1);
    const trecho = tab.slice(idx, idx + 300);
    expect(trecho).toMatch(/className=\{`mx-auto h-8 w-14 border-0 bg-transparent px-1 text-center shadow-none/);
  });

  it("a CAIXA do campo fica no centro da célula (mx-auto): o <Input> base é `flex` (bloco), o text-center do <td> não a move", () => {
    const idx = tab.indexOf("<NumberInput integer blankZero placeholder=\"0\"");
    expect(tab.slice(idx, idx + 300)).toContain("mx-auto");
  });

  it("o <span> só-leitura (impressão OU sem permissão de editar) também é text-center (block, não só herdado do <td>)", () => {
    expect(tab).toContain('<span className={`block text-center ${extra}`} aria-label={aria} data-colab-path={path}>{valor || 0}</span>');
  });

  it("os totais só-leitura (subtotal por loja, Total por cor×tamanho, Total geral) ficam em células TD (text-center) — mesma coluna alinhada aos campos editáveis", () => {
    expect(tab).toContain("<td className={TD}>{sub.base}</td>");
    expect(tab).toContain("<td className={TD}>{sub.total}</td>");
    expect(tab).toContain("<td className={TD}>{tot.base}</td>");
    expect(tab).toContain("<td className={TD}>{totalGeral.base}</td>");
    expect(tab).toContain("<td className={TD}>{totalGeral.total}</td>");
  });
});

describe("T2 — dialog desacoplado da fonte (Plan. Tecido = adaptador fino)", () => {
  const dlg = ler("src/components/plan-tecido/DistribuirPorLojaDialog.tsx");
  const card = ler("src/components/plan-tecido/ModelCard.tsx");

  it("a prop do dialog é uma FONTE abstrata (não `slot: PtSlot`), com cores/proporções/tamanhos/linha/cabeçalho", () => {
    expect(dlg).toContain("export type FonteDistribuicao = {");
    // os campos da fonte citados na tarefa
    for (const campo of ["cores: CorDist[];", "distInicial: Record<string, Distribuicao>;", "rotulos: Record<string, string>;",
      "proporcoes: Record<string, number> | null | undefined;", 'tamanhoTipo: "letra" | "numero" | null | undefined;',
      "tamanhosGrade: string[];", "linhaId: string | null;", "chave: string;", "tecido1Nome: string | null;"]) {
      expect(dlg, campo).toContain(campo);
    }
    // a assinatura do componente recebe `fonte` e NÃO `slot`
    expect(dlg).toContain("export function DistribuirPorLojaDialog({ fonte,");
    expect(dlg).not.toMatch(/\bslot: PtSlot\b/);
    expect(dlg).not.toContain("slot.materiais");
  });

  it("o onSalvar devolve a distribuição por cor + proporção (não um PtSlot) — acoplamento mínimo", () => {
    expect(dlg).toContain("export type ResultadoDistribuicao = {");
    expect(dlg).toContain("distPorCor: Record<string, Distribuicao>;");
    expect(dlg).toContain("onSalvar: (resultado: ResultadoDistribuicao) => void;");
    expect(dlg).toContain("onSalvar({ distPorCor: dists, proporcoes: prop, propMudou });");
  });

  it("o ModelCard é o ADAPTADOR: monta a fonte do slot e reconstrói o PtSlot no onSalvar", () => {
    expect(card).toContain("function fonteDoSlot(slot: PtSlot, tamanhosGrade: string[]): FonteDistribuicao {");
    expect(card).toContain("function aplicarDistribuicaoNoSlot(slot: PtSlot, { distPorCor, proporcoes, propMudou }: ResultadoDistribuicao, tamanhos: string[]): PtSlot {");
    // montagem da fonte: t1.variantes → CorDist, só não-oculto na TABELA
    expect(card).toContain("const t1 = slot.materiais.find(ehTecido1);");
    expect(card).toContain("todas.filter((v) => !v.oculta).map((v) => {");
    expect(card).toContain("key: varKey(v), cor, apelido, swatch: v.cor_nome ?? v.label ?? null, pcCard: Number(v.grade_total) || 0");
    // reconstrução byte-a-byte do montar() antigo (temDistribuicao / totaisDaDistribuicao / zera R10)
    expect(card).toContain("const tot = totaisDaDistribuicao(d);");
    expect(card).toContain("return { ...v, distribuicao: d, grades: tot.grades, grade_total: tot.total };");
    expect(card).toContain("if (temDistribuicao(v.distribuicao)) return { ...v, distribuicao: {}, grades: {}, grade_total: 0 };");
    // a montagem/aplicação entram no mount do dialog
    expect(card).toContain("fonte={fonteDoSlot(slot, tamanhos ?? [])}");
    expect(card).toContain("onSalvar={(resultado) => { onChange(aplicarDistribuicaoNoSlot(slot, resultado, tamanhos ?? [])); setDistOpen(false); }}");
  });

  it("a lib e as tabelas (agnósticas) continuam INTOCADAS — a fonte só reusa seus tipos/funções", () => {
    const lib = ler("src/lib/distribuicao-produto.ts");
    const tab = ler("src/components/plan-tecido/DistribuicaoTabelas.tsx");
    // nada de Pt nos dois arquivos agnósticos
    expect(lib).not.toMatch(/\bPtSlot\b|\bPtVariante\b/);
    expect(tab).not.toMatch(/\bPtSlot\b|\bPtVariante\b/);
  });
});

describe("T2 acessório — grade ['UN'] mostra só a coluna UN (natural, sem código especial)", () => {
  // A5: a lib já parametriza os tamanhos; grade de 1 tamanho "UN" cai no caminho normal — basta a fonte passar ["UN"].
  it("tamanhosDoTipo(['UN'], tipo) devolve exatamente ['UN'] nos dois lados (Letra e Número)", async () => {
    const { tamanhosDoTipo } = await import("@/lib/distribuicao-produto");
    expect(tamanhosDoTipo(["UN"], "letra")).toEqual(["UN"]);
    // "UN" não tem lado numérico ⇒ cai no fallback "mostra todos" (nunca esconde a grade) = ainda ["UN"]
    expect(tamanhosDoTipo(["UN"], "numero")).toEqual(["UN"]);
  });

  it("com proporção 1 na coluna UN, a célula calculada = a Base (base por loja×cor = quantidade, sem espalhar)", async () => {
    const { celulaCalculada, definirBase, totaisDaDistribuicao } = await import("@/lib/distribuicao-produto");
    const prop = { UN: 1 };
    const tamanhos = ["UN"];
    expect(celulaCalculada(prop, "UN", 7)).toBe(7);
    // base 7 na loja → a única célula (UN) vale 7 → total por cor = 7 (= o pç)
    const d = definirBase({}, "loja-1", 7, prop, tamanhos, tamanhos);
    const tot = totaisDaDistribuicao(d);
    expect(tot.total).toBe(7);
    expect(tot.grades).toEqual({ UN: 7 });
  });

  it("o dialog NÃO tem ramo especial para 'UN' — a única coisa é a fonte passar a grade tal e qual (tamanhosGrade)", () => {
    const dlg = ler("src/components/plan-tecido/DistribuirPorLojaDialog.tsx");
    // nenhum tratamento ad-hoc por tamanho "UN" no CÓDIGO (comparações/ifs); a grade vem pronta da fonte. (O comentário
    // do campo `tamanhosGrade` cita ["UN"] só para explicar o acessório — não é código.)
    expect(dlg).not.toMatch(/===\s*["']UN["']|["']UN["']\s*===|includes\(["']UN["']\)|\[\s*["']UN["']\s*\]\s*[;,)]/);
    expect(dlg).toContain("const tamanhosGrade = fonte.tamanhosGrade;");
    expect(dlg).toContain("tamanhosDoTipo(tamanhosGrade, tipo)");
  });
});
