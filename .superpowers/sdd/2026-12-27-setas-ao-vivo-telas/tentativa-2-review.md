# Revisao Opus — tentativa 2 (eb0326cb..887350c6): indice de quem RECEBE

Veredito: **APROVA (0C / 0I / 4M)**. colab-ancora-dom 129/129, cursores-do-registro 52/52, cursores-do-registro-telas 33/33 (rodados aqui, um por vez, caminho literal, DATABASE_URL local). Originais intactos (numstat dos 2 testes: 180/0 e 102/0).

## Respostas ao foco

**1. Um indice velho pode sobreviver entre renders?** Nao, por nenhum caminho alcancavel em que o DOM tenha mudado.
- O `resolver` so e chamado dentro do render do `CursoresAoVivo` (CursoresDoRegistro.tsx:178; nao vai a efeito, rAF nem handler). O `CursoresAoVivo` e `memo` sem estado nem contexto proprio: so renderiza quando o `CursoresDoRegistro` renderiza na mesma passada. Dentro de uma chamada dele, o laco das setas e sincrono: o DOM nao muda entre a 1a e a ultima seta.
- O DOM so muda (pelo React) num commit. Se a passada commita, o `CursoresDoRegistro` renderizou nela, entao o efeito sem lista (CursoresDoRegistro.tsx:151) fica pendente. O React 19.2.7 descarrega os efeitos pendentes ANTES de qualquer render novo: `performSyncWorkOnRoot` comeca com `if (flushPendingEffects()) return null` e `performWorkOnRootViaSchedulerTask` chama `flushPendingEffects()` antes de `performWorkOnRoot` (node_modules/react-dom/cjs/react-dom-client.development.js:18934-18972). Nao ha `<Activity>`/Offscreen no `src` (efeito que nao rodaria em arvore escondida).
- Se a passada NAO commita (concurrent interrompido, descartado, Suspense): a pausa do concurrent e o fim de uma macrotarefa do Scheduler, entao a microtarefa (CursoresDoRegistro.tsx:167-169) zera antes do proximo render. Repeticao sincrona depois de erro e a 2a invocacao do StrictMode acontecem sem commit no meio: o DOM e o mesmo, e reusar e correto (e e de onde vem o ganho 4→1 em dev).
- Troca de `scopeRef`: `guardado.scope !== scope` remonta (:162). Na pratica o efeito ja zerou antes (ver M1).
- O unico erro inseguro possivel seria um duplicado novo que o indice velho nao ve (a seta ficaria no 1o elemento). Nao achei caminho alcancavel para isso. Os outros desvios (elemento removido, levado a outro scope, path trocado, campo novo) caem em `null` por `contains`/atributo (ancora-dom.ts:150), na direcao segura.

**2. Com indice = sem indice?** Sim, para o mesmo DOM. `montarIndice` (ancora-dom.ts:115-132) usa o mesmo seletor fixo e a mesma iteracao de `campoDoPath` (:97-109): 1 elemento = ele; 2 ou mais = AMBIGUO = `null` (o mesmo que "repetido"); ausente = `null` (o mesmo que 0). As conferencias extras de `campoDoIndice` (:150) nao mudam nada com o DOM igual (o `querySelectorAll` nunca contem o scope). Falha do DOM: `indiceDosCampos` = `null` → `pontoDaAncora` sem indice (CursoresDoRegistro.tsx:164); indice hostil lanca dentro do `try` externo → `null`. `campo` passou para `Element`: os usos (`getBoundingClientRect`, `parentElement`, `contains`) existem em `Element`; tsc limpo segundo o relatorio. A ancora de conteiner nao consulta o indice (:160), e o ramo `tela:` nao mudou. Linhas de custo: o filtro e de quem envia; quem recebe resolve igual antes e depois.

**3. Vazamento:** nenhum. No maximo 1 `Map` por instancia, num `ref`, zerado no proximo commit ou microtarefa. O fechamento da microtarefa segura o `Map` so ate ela rodar. Nada em estado de modulo.

**4. Os testes provam o que dizem?**
- "3 setas = 1 varredura" (cursores-do-registro.test.ts:915), "render seguinte monta de novo" (:923) e "duplicado entre 2 renders" (:944) provam: com `act` sincrono nenhuma microtarefa roda entre um `definirEstado` e o outro, entao sem o efeito de :151 os 3 falham. O relatorio confirma por mutacao, e o traco bate.
- "scope que troca de elemento" (:980) NAO prova a amarracao ao scope (ver M1).
- Microtarefa e StrictMode: sem teste (o relatorio admite; ver M2).

## Achados

Nenhum CRITICO. Nenhum IMPORTANTE.

### MENOR
- **M1** cursores-do-registro.test.ts:980: o teste "scope que troca de elemento" passa sem a clausula `guardado.scope !== scope` (CursoresDoRegistro.tsx:162). O `renderizar()` commita e o efeito de :151 ja zerou o ref antes de o scope novo ser resolvido. A "leitura 2" do relatorio fica sem prova por teste (e defesa em profundidade; nenhum caminho do componente a alcanca). Correcao: renomear o teste para "caracterizacao" ou aceitar como esta; nao exige rodada.
- **M2** CursoresDoRegistro.tsx:167-169: a microtarefa (render que nao commita) e o reuso na 2a passada do StrictMode nao tem teste. Isso so afeta a velocidade e a defesa: o caminho que commita esta coberto pelo efeito. Correcao opcional: um teste assincrono que monte o indice num render descartado e confira, depois de `await Promise.resolve()`, que o ref ficou `null`.
- **M3** CursoresDoRegistro.tsx:160-171: o indice e montado ANTES das rejeicoes baratas do `pontoDaAncora` (chave `c:` vazia, longa ou com controle; `dx`/`dy` fora de 0 a 1; scope sem area). Uma seta `c:` malformada passa de 0 para 1 varredura por render. So custo, nada visivel; a medida decide se importa.
- **M4** docs/regras/colaboracao-e-carga.md:133 ainda descreve a busca de quem recebe so como `campoDoPath`, sem o indice da 1b nem o desta tentativa. O texto continua verdadeiro na substancia (igualdade de atributo, 0 ou 2+ = `null`, o path fora do seletor). Correcao: uma frase no proximo toque do arquivo.

## O que verifiquei
- Diff `eb0326cb..887350c6` inteiro (2 arquivos de `src`, 2 de teste). `CursoresAoVivo.tsx` (sem estado ou contexto; resolver so no render). Ordem dos hooks: `useRef`/`useEffect` antes da saida antecipada de :175.
- Fonte do react-dom 19.2.7 instalado: efeitos pendentes descarregados antes de render sincrono e de render pelo Scheduler.
- Testes (acima). Lint nos 2 arquivos: nenhum erro de `react-hooks`. Sobra `prettier` (padrao do arquivo; CursoresDoRegistro subiu de 22 para 37 avisos de formatacao) e um `no-control-regex` que ja existia em ancora-dom.ts:48.
- Busca por texto velho ("NAO usa indice", "nao usa cache") em docs/regras, Manual e testes: so M4.
- Lente React aplicada (projeto.md diz React): sem achado de hooks, chaves ou efeito. O efeito sem lista e intencional e documentado.
- Nao medi (nao e escopo). O ganho na 8c e da medida separada.

## Perguntas
- Nenhuma de regra de negocio. Se a medida mostrar que 1 seta por render ficou mais cara (preocupacao 2 do relatorio), vale montar o indice so a partir da 2a seta de campo. Isso e decisao de quem mede.
