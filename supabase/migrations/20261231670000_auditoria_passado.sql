-- Auditoria global (Deploy B, Task 5): a PASSAGEM DO PASSADO. Preenche verbo, rotulo, modelo_id (produto), origem e motivo nas linhas ANTIGAS de audit_log (as que foram gravadas antes
-- da 620000 e por isso tem as 5 colunas nulas), EM LOTES, para que o filtro por pessoa/periodo/produto e a tela de leitura enxerguem o historico inteiro.
-- Plano: docs/superpowers/plans/2026-12-18-auditoria-global.md (Task 5; D9; RF-6). A migration SO CRIA 3 funcoes e 1 tabela de marcas: NAO toca em nenhuma linha de audit_log. Quem preenche e o kit,
-- chamando a ida em lotes ATE devolver 0 (uma chamada = uma transacao curta).
--   1. public.audit_passado_marca (id uuid PK, regra text): UMA linha por linha de audit_log que a ida preencheu. E o que deixa a volta zerar SO o que a ida fez (uma linha nova, gravada
--      com verbo pelo fn_audit, nunca e marcada nem tocada). Nenhuma coluna de audit_log serve de marca (as 5 que a ida preenche tambem sao preenchidas pelas linhas novas; salvar_id
--      com valor-sentinela agruparia as linhas na tela). RLS ligada, SEM policy, REVOKE ALL de PUBLIC/anon/authenticated: so o servidor.
--   2. _audit_passado_rodar(_lote integer DEFAULT 2000) RETURNS bigint: pega ate _lote linhas CANDIDATAS (as 5 colunas todas nulas; FOR UPDATE OF a SKIP LOCKED), preenche as 5 e marca,
--      numa so instrucao, e devolve QUANTAS FALTAM na tabela inteira (contagem simples, inclui linha travada por outro). O kit repete ate 0; se duas chamadas seguidas devolverem o mesmo
--      numero, PARE (ha linha travada por outra sessao: "faltam 0" so vale sem linha pulada). Toda linha candidata ganha verbo E origem, entao nunca fica candidata de novo (o laco termina).
--      Recusa lote fora de 1..20000 (audg670_lote) e audit_log com gatilho proprio (audg670_gatilho: o lote nao pode disparar gatilho nem gravar auditoria de si mesmo).
--   3. _audit_passado_desfazer(_lote integer DEFAULT 2000) RETURNS bigint: zera as 5 colunas SO das linhas marcadas e apaga as marcas, em lotes; devolve quantas marcas restam.
--   4. _audit_passado_resumo() RETURNS jsonb: faltam, marcadas, por_regra, por_verbo, por_motivo (linhas de sistema), sem_produto.
-- AS REGRAS (tudo deduzido das colunas que a ida NUNCA muda; por isso o resultado nao depende do tamanho do lote):
--   verbo   = _audit_verbo(tabela, acao, dados) (a MESMA regra do fn_audit de hoje); registro de SECAO (tabelas modelo_tecidos/aviamentos/etiquetas/grades/servico_mo; cad com entidade
--             Explosao, ou CAD com chave em texto livre no de->para) = 'salvou'; acao desconhecida (regerar_skus_loja, resetar...) = 'editou' e conta como regra 'generico' no resumo.
--   origem  = 'pessoa' se a linha tem user_id (user_id e user_nome NUNCA sao mexidos, nem de pessoa removida); senao 'sistema'. A tela monta "Sistema (<motivo>)" a partir de origem+motivo.
--   motivo  (so quem nao tem user_id): tabelas de acesso (users, user_roles, user_permissions, papeis, papel_permissoes) = 'não identificado'; loja Delight entre 30/nov e 01/dez/2026
--             (fim do dia 01/dez em Sao Paulo = 02/dez 03:00 UTC) = 'migração de dados'; 3 ou mais linhas sem autor (fora as de acesso) na MESMA TRANSACAO (mesmo created_at: um lote de migration e uma transacao so, e todas as linhas dela tem o mesmo instante) e nao so exclusoes = 'deploy';
--             o resto = 'não identificado'. Os numeros (a janela, o 3, o mesmo created_at) sao heuristicas de leitura do historico: ficam num so lugar, aqui.
--   modelo_id = registro_id nas linhas de modelos e de secao; nas demais, o produto da linha viva (cad, estoque_peca_teste_baixas, lancamentos,
--             modelo_peca_teste_tentativas, produtos_acabados; via cad_id: controle_qualidade, direcionamento, direcionamento_lojas, estoque_tecido_baixas, producao_oficina,
--             producao_terceirizados; modelo_peca_teste_mini nao tem coluna id e a linha dela nasce com registro_id nulo: nada a procurar). Filho apagado (por exemplo producao_oficina de um CAD excluido): a linha de exclusao do filho nao guarda o produto (dados vazios) e a do cad tambem
--             nao: fica NULL, nunca adivinha; o resumo conta quantas (sem_produto).
--   rotulo  = modelos e secao: ref (senao nome) do card VIVO; card apagado: o nome que a descricao ja trazia (secao apagada: nulo); demais: o que a descricao ja trazia entre aspas
--             (tirado pelo prefixo conhecido 'Criou|Editou|Excluiu <entidade> "' e pela aspa final, nunca por regex: o nome pode ter aspas).
-- ACCEPTED-MD5 (md5 do pg_get_functiondef; as 3 funcoes sao NOVAS = ANTES ausente; nenhuma cita o md5 de fn_audit nem de auxiliar):
--   public._audit_passado_rodar(integer)  ANTES (ausente: funcao NOVA)  DEPOIS cb49fffd46897eb49fd3662d61b1d29b
--   public._audit_passado_desfazer(integer)  ANTES (ausente: funcao NOVA)  DEPOIS 525b6696d6d6b7012438e811eca97cce
--   public._audit_passado_resumo()  ANTES (ausente: funcao NOVA)  DEPOIS 6f180bb95797dc4af48484acd035529e
-- Guarda: audit_log com as 6 colunas da 610000 e a _audit_verbo(text,text,jsonb) existem; a 620000 esta viva (fn_audit e _audit_evento_secao ja citam a _audit_verbo: senao `audg670_620`); audit_log sem gatilho proprio; audit_passado_marca, se ja existir, tem as colunas certas; cada funcao
-- ou nao existe ou esta no DEPOIS (idempotente; texto desconhecido = P0001 `audg670_texto`, NADA muda).
-- ORDEM: depois da 610000 e da 620000 (as linhas NOVAS ja nascem com verbo; a passagem so enxerga as sem; a guarda recusa a ida sem a 620000). Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). NAO ha dado a preencher nesta migration: o kit chama `SELECT public._audit_passado_rodar(2000);` ate devolver 0 (fora do horario de pico;
-- cada chamada deixa ~2x o espaco das linhas tocadas ate o proximo VACUUM de audit_log).
-- KIT (revisao da Task 5, M2/M3): ligue `SET lock_timeout = '2s'` na sessao do laco (a volta espera sem limite por linha de audit_log presa por outra sessao); NUNCA rode ida e volta juntas; Passo 0 em
-- producao: o maior grupo de linhas sem autor com o MESMO created_at (o custo cresce com o quadrado do grupo: PARE se passar de 5 mil).
-- Volta: supabase/rollback/20261231670000_auditoria_passado_down.sql (zera so o que a ida marcou; as funcoes ficam, inertes) e _down_drop.sql (opcional, DEPOIS; apaga as 3 funcoes e a tabela).
-- ATENCAO ao _down_drop da 610000: ele recusa (audg610x_em_uso) enquanto estas funcoes existirem (citam _audit_verbo): rode antes o _down_drop desta.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regclass('public.audit_log') IS NULL OR to_regprocedure('public._audit_verbo(text,text,jsonb)') IS NULL
     OR (SELECT count(*) FROM pg_attribute a
          WHERE a.attrelid = 'public.audit_log'::regclass AND a.attnum > 0 AND NOT a.attisdropped
            AND format('%s:%s', a.attname, format_type(a.atttypid, a.atttypmod)) IN ('verbo:text', 'modelo_id:uuid', 'rotulo:text', 'origem:text', 'motivo:text', 'salvar_id:uuid')) <> 6 THEN
    RAISE EXCEPTION 'audg670_610: falta a base da auditoria (20261231610000: as 6 colunas de audit_log e a _audit_verbo) - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  -- a 620000 esta viva quando os 2 gravadores dela (fn_audit e _audit_evento_secao) ja citam a _audit_verbo; sem ela as linhas NOVAS nasceriam sem verbo e a ida nunca chegaria a 0 de forma duradoura
  IF (SELECT count(*) FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public.fn_audit()'), to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)')]) AND strpos(p.prosrc, '_audit_verbo') > 0) <> 2 THEN
    RAISE EXCEPTION 'audg670_620: falta a 20261231620000 (fn_audit e _audit_evento_secao ainda nao gravam verbo) - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.audit_log'::regclass AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'audg670_gatilho: audit_log tem gatilho proprio; a passagem do passado nao pode rodar com ele - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.audit_passado_marca') IS NOT NULL THEN
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v FROM pg_attribute a
     WHERE a.attrelid = 'public.audit_passado_marca'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
    IF v IS DISTINCT FROM 'id:uuid,regra:text' THEN
      RAISE EXCEPTION 'audg670_marca: audit_passado_marca ja existe com outras colunas (%) - nada foi mudado', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._audit_passado_rodar(integer)', 'cb49fffd46897eb49fd3662d61b1d29b'),
      ('public._audit_passado_desfazer(integer)', '525b6696d6d6b7012438e811eca97cce'),
      ('public._audit_passado_resumo()', '6f180bb95797dc4af48484acd035529e')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'audg670_texto: % ja existe com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- 1. as marcas (so o servidor mexe)
CREATE TABLE IF NOT EXISTS public.audit_passado_marca (
  id uuid PRIMARY KEY,
  regra text NOT NULL CHECK (regra IN ('regra', 'secao', 'generico'))
);
ALTER TABLE public.audit_passado_marca ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_passado_marca FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.audit_passado_marca IS 'Uma linha por linha ANTIGA de audit_log que a passagem do passado preencheu (a volta zera so estas). Sem policy: so o servidor. Auditoria global, 20261231670000.';

-- 2. a ida, em lotes
CREATE OR REPLACE FUNCTION public._audit_passado_rodar(_lote integer DEFAULT 2000)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_feitas bigint;
  v_faltam bigint;
BEGIN
  -- Preenche verbo, rotulo, modelo_id, origem e motivo das linhas ANTIGAS (as 5 colunas todas nulas), ate _lote por chamada, e devolve quantas AINDA faltam na tabela inteira.
  -- A regra de cada coluna vem so de colunas que esta funcao nunca muda (acao, tabela, entidade, registro_id, descricao, dados, user_id, tenant_id, created_at): o resultado nao depende
  -- do tamanho do lote. Toda candidata sai com verbo E origem preenchidos, entao nunca volta a ser candidata (o laco do kit termina em 0).
  IF _lote IS NULL OR _lote < 1 OR _lote > 20000 THEN
    RAISE EXCEPTION 'audg670_lote: o lote tem de ficar entre 1 e 20000' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.audit_log'::regclass AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'audg670_gatilho: audit_log tem gatilho proprio; o lote nao pode rodar (dispararia o gatilho)' USING ERRCODE = 'P0001';
  END IF;
  WITH lote AS MATERIALIZED (
    SELECT a.id
      FROM public.audit_log a
     WHERE a.verbo IS NULL AND a.modelo_id IS NULL AND a.rotulo IS NULL AND a.origem IS NULL AND a.motivo IS NULL
     LIMIT _lote
       FOR UPDATE OF a SKIP LOCKED
  ), base AS (
    SELECT a.id, a.acao, a.tabela, a.entidade, a.registro_id, a.dados, a.user_id, a.tenant_id, a.created_at,
           -- registro de SECAO (gravado por _audit_evento_secao, 1 linha por Salvar): as 5 tabelas modelo_* nao tem gatilho; no cad, a Explosao e o CAD com chave em texto livre
           coalesce(a.tabela IN ('modelo_tecidos', 'modelo_aviamentos', 'modelo_etiquetas', 'modelo_grades', 'modelo_servico_mo')
                    OR (a.tabela = 'cad' AND (a.entidade = 'Explosão'
                                              OR (a.entidade = 'CAD' AND CASE WHEN jsonb_typeof(a.dados) = 'object'
                                                                             THEN EXISTS (SELECT 1 FROM jsonb_object_keys(a.dados) k WHERE k LIKE '% %')
                                                                             ELSE false END))), false) AS eh_secao,
           coalesce(a.tabela IN ('users', 'user_roles', 'user_permissions', 'papeis', 'papel_permissoes'), false) AS eh_acesso,
           -- a migracao de dados da Delight (loja criada em 30/nov/2026; o fim do dia 01/dez em Sao Paulo e 02/dez 03:00 UTC)
           coalesce(a.tenant_id = 'b15e377a-8d48-4a38-9609-ca92f39e9667'::uuid
                    AND a.created_at >= timestamptz '2026-11-30 00:00:00+00' AND a.created_at < timestamptz '2026-12-02 03:00:00+00', false) AS eh_delight,
           -- o que a descricao ja trazia entre aspas: 'Criou|Editou|Excluiu <entidade> "<rotulo>"' (tira o prefixo conhecido e a aspa final; o nome pode ter aspas dentro)
           CASE WHEN p.pref IS NOT NULL AND a.descricao IS NOT NULL AND length(a.descricao) > length(p.pref) AND left(a.descricao, length(p.pref)) = p.pref AND right(a.descricao, 1) = '"'
                THEN nullif(substr(a.descricao, length(p.pref) + 1, length(a.descricao) - length(p.pref) - 1), '')
           END AS rot_descricao
      FROM lote l
      JOIN public.audit_log a ON a.id = l.id
      CROSS JOIN LATERAL (
        SELECT CASE a.acao WHEN 'criar' THEN 'Criou ' WHEN 'editar' THEN 'Editou ' WHEN 'excluir' THEN 'Excluiu ' END || a.entidade || ' "' AS pref
      ) p
  ), grupo AS (
    -- quantas linhas SEM autor (fora as de acesso) tem o MESMO created_at (= a mesma transacao: o `now()` de uma transacao e um so), em toda a tabela (so para quem pode virar 'deploy'; nao muda com o lote).
    -- Nao agrupa por segundo: testes automaticos rodados em seguida cairiam no mesmo segundo em transacoes DIFERENTES e receberiam um rotulo falso (revisao da Task 5, I1)
    SELECT b.*, g.n AS grupo_n, g.algum_nao_excluir
      FROM base b
      LEFT JOIN LATERAL (
        SELECT count(*) AS n, coalesce(bool_or(x.acao <> 'excluir'), false) AS algum_nao_excluir
          FROM public.audit_log x
         WHERE b.user_id IS NULL AND NOT b.eh_acesso AND NOT b.eh_delight
           AND x.user_id IS NULL
           AND x.tabela NOT IN ('users', 'user_roles', 'user_permissions', 'papeis', 'papel_permissoes')
           AND x.created_at = b.created_at
      ) g ON true
  ), calc AS (
    SELECT p.id,
           CASE WHEN p.eh_secao THEN 'salvou'
                WHEN p.acao IN ('criar', 'editar', 'excluir') THEN coalesce(public._audit_verbo(p.tabela, p.acao, p.dados), 'editou')
                ELSE 'editou' END AS verbo,
           CASE WHEN p.eh_secao THEN 'secao'
                WHEN coalesce(p.acao, '') NOT IN ('criar', 'editar', 'excluir') THEN 'generico'
                WHEN p.acao = 'editar' AND jsonb_typeof(p.dados) IS DISTINCT FROM 'object' THEN 'generico'
                ELSE 'regra' END AS regra,
           -- produto: o proprio card (modelos e secao) ou o produto da linha VIVA; filho apagado = nulo (nunca adivinha)
           CASE WHEN p.tabela = 'modelos' OR p.eh_secao THEN p.registro_id
                ELSE CASE p.tabela
                       WHEN 'cad' THEN (SELECT c.modelo_id FROM public.cad c WHERE c.id = p.registro_id)
                       WHEN 'estoque_peca_teste_baixas' THEN (SELECT x.modelo_id FROM public.estoque_peca_teste_baixas x WHERE x.id = p.registro_id)
                       WHEN 'lancamentos' THEN (SELECT x.modelo_id FROM public.lancamentos x WHERE x.id = p.registro_id)
                       WHEN 'modelo_peca_teste_tentativas' THEN (SELECT x.modelo_id FROM public.modelo_peca_teste_tentativas x WHERE x.id = p.registro_id)
                       WHEN 'produtos_acabados' THEN (SELECT x.modelo_id FROM public.produtos_acabados x WHERE x.id = p.registro_id)
                       WHEN 'controle_qualidade' THEN (SELECT c.modelo_id FROM public.controle_qualidade x JOIN public.cad c ON c.id = x.cad_id WHERE x.id = p.registro_id)
                       WHEN 'direcionamento' THEN (SELECT c.modelo_id FROM public.direcionamento x JOIN public.cad c ON c.id = x.cad_id WHERE x.id = p.registro_id)
                       WHEN 'direcionamento_lojas' THEN (SELECT c.modelo_id FROM public.direcionamento_lojas x JOIN public.cad c ON c.id = x.cad_id WHERE x.id = p.registro_id)
                       WHEN 'estoque_tecido_baixas' THEN (SELECT c.modelo_id FROM public.estoque_tecido_baixas x JOIN public.cad c ON c.id = x.cad_id WHERE x.id = p.registro_id)
                       WHEN 'producao_oficina' THEN (SELECT c.modelo_id FROM public.producao_oficina x JOIN public.cad c ON c.id = x.cad_id WHERE x.id = p.registro_id)
                       WHEN 'producao_terceirizados' THEN (SELECT c.modelo_id FROM public.producao_terceirizados x JOIN public.cad c ON c.id = x.cad_id WHERE x.id = p.registro_id)
                     END
           END AS modelo_id_calc,
           -- rotulo: card vivo = REF, senao nome; card apagado = o que a descricao trazia (secao: nada); demais tabelas = o que a descricao trazia
           CASE WHEN p.tabela = 'modelos' OR p.eh_secao THEN coalesce(nullif(m.ref, ''), nullif(m.nome, ''), CASE WHEN p.eh_secao THEN NULL ELSE p.rot_descricao END)
                ELSE p.rot_descricao END AS rotulo_calc,
           CASE WHEN p.user_id IS NOT NULL THEN 'pessoa' ELSE 'sistema' END AS origem_calc,
           CASE WHEN p.user_id IS NOT NULL THEN NULL
                WHEN p.eh_acesso THEN 'não identificado'
                WHEN p.eh_delight THEN 'migração de dados'
                WHEN p.grupo_n >= 3 AND p.algum_nao_excluir THEN 'deploy'
                ELSE 'não identificado' END AS motivo_calc
      FROM grupo p
      LEFT JOIN public.modelos m ON m.id = CASE WHEN p.tabela = 'modelos' OR p.eh_secao THEN p.registro_id END
  ), feitas AS (
    UPDATE public.audit_log a
       SET verbo = c.verbo, modelo_id = c.modelo_id_calc, rotulo = c.rotulo_calc, origem = c.origem_calc, motivo = c.motivo_calc
      FROM calc c
     WHERE a.id = c.id
       AND a.verbo IS NULL AND a.modelo_id IS NULL AND a.rotulo IS NULL AND a.origem IS NULL AND a.motivo IS NULL
    RETURNING a.id, c.regra
  ), marcas AS (
    INSERT INTO public.audit_passado_marca (id, regra)
    SELECT f.id, f.regra FROM feitas f
    ON CONFLICT (id) DO UPDATE SET regra = excluded.regra
    RETURNING 1
  )
  SELECT count(*) INTO v_feitas FROM marcas;
  -- "faltam" = contagem simples da tabela inteira (inclui linha travada por outra sessao): so 0 depois de uma chamada sem linha pulada vale como "terminou"
  SELECT count(*) INTO v_faltam FROM public.audit_log a
   WHERE a.verbo IS NULL AND a.modelo_id IS NULL AND a.rotulo IS NULL AND a.origem IS NULL AND a.motivo IS NULL;
  RAISE NOTICE 'audg670: lote % feitas % faltam %', _lote, v_feitas, v_faltam;
  RETURN v_faltam;
END
$function$;

-- 3. a volta, em lotes
CREATE OR REPLACE FUNCTION public._audit_passado_desfazer(_lote integer DEFAULT 2000)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_feitas bigint;
  v_resta bigint;
BEGIN
  -- Zera as 5 colunas SO das linhas marcadas pela ida e apaga as marcas, ate _lote por chamada; devolve quantas marcas restam (0 = terminou).
  -- Linha NOVA (gravada com verbo pelo fn_audit) nunca tem marca, entao nunca e tocada. Marca travada por outra sessao e pulada: se o numero nao baixar entre duas chamadas, PARE.
  IF _lote IS NULL OR _lote < 1 OR _lote > 20000 THEN
    RAISE EXCEPTION 'audg670_lote: o lote tem de ficar entre 1 e 20000' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.audit_log'::regclass AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'audg670_gatilho: audit_log tem gatilho proprio; o lote nao pode rodar (dispararia o gatilho)' USING ERRCODE = 'P0001';
  END IF;
  WITH lote AS MATERIALIZED (
    SELECT m.id
      FROM public.audit_passado_marca m
     LIMIT _lote
       FOR UPDATE OF m SKIP LOCKED
  ), zera AS (
    UPDATE public.audit_log a
       SET verbo = NULL, modelo_id = NULL, rotulo = NULL, origem = NULL, motivo = NULL
      FROM lote l
     WHERE a.id = l.id
    RETURNING a.id
  ), apaga AS (
    DELETE FROM public.audit_passado_marca m
     USING lote l
     WHERE m.id = l.id
    RETURNING m.id
  )
  SELECT count(*) INTO v_feitas FROM apaga;
  SELECT count(*) INTO v_resta FROM public.audit_passado_marca;
  RAISE NOTICE 'audg670: volta de % linha(s); marcas que restam %', v_feitas, v_resta;
  RETURN v_resta;
END
$function$;

-- 4. o resumo (so leitura)
CREATE OR REPLACE FUNCTION public._audit_passado_resumo()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'faltam', (SELECT count(*) FROM public.audit_log a
                WHERE a.verbo IS NULL AND a.modelo_id IS NULL AND a.rotulo IS NULL AND a.origem IS NULL AND a.motivo IS NULL),
    'marcadas', (SELECT count(*) FROM public.audit_passado_marca),
    'por_regra', coalesce((SELECT jsonb_object_agg(x.regra, x.n) FROM (SELECT m.regra, count(*) AS n FROM public.audit_passado_marca m GROUP BY m.regra) x), '{}'::jsonb),
    'por_verbo', coalesce((SELECT jsonb_object_agg(x.verbo, x.n)
                             FROM (SELECT a.verbo, count(*) AS n FROM public.audit_passado_marca m JOIN public.audit_log a ON a.id = m.id WHERE a.verbo IS NOT NULL GROUP BY a.verbo) x), '{}'::jsonb),
    'por_motivo', coalesce((SELECT jsonb_object_agg(x.motivo, x.n)
                              FROM (SELECT a.motivo, count(*) AS n FROM public.audit_passado_marca m JOIN public.audit_log a ON a.id = m.id
                                     WHERE a.origem = 'sistema' AND a.motivo IS NOT NULL GROUP BY a.motivo) x), '{}'::jsonb),
    -- linhas de tabela que TEM elo com o produto e que a ida deixou sem produto (filho apagado, sem pista): nunca adivinhado
    'sem_produto', (SELECT count(*) FROM public.audit_passado_marca m JOIN public.audit_log a ON a.id = m.id
                     WHERE a.modelo_id IS NULL AND m.regra = 'regra'
                       AND a.tabela IN ('cad', 'estoque_peca_teste_baixas', 'lancamentos', 'modelo_peca_teste_tentativas', 'produtos_acabados',
                                        'controle_qualidade', 'direcionamento', 'direcionamento_lojas', 'estoque_tecido_baixas', 'producao_oficina', 'producao_terceirizados'))
  )
$function$;

-- grants (inv. 9: revogar dos TRES; so o servidor chama)
REVOKE EXECUTE ON FUNCTION public._audit_passado_rodar(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_passado_rodar(integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_passado_desfazer(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_passado_desfazer(integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._audit_passado_resumo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_passado_resumo() TO service_role;

DO $pos$
DECLARE
  r record;
  v text;
  ruim text := '';
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._audit_passado_rodar(integer)', 'cb49fffd46897eb49fd3662d61b1d29b', '_audit_passado_rodar'),
      ('public._audit_passado_desfazer(integer)', '525b6696d6d6b7012438e811eca97cce', '_audit_passado_desfazer'),
      ('public._audit_passado_resumo()', '6f180bb95797dc4af48484acd035529e', '_audit_passado_resumo')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'audg670_pos: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      ruim := ruim || format(' [%s ficou com md5 %s (esperado %s)]', r.sig, v, r.depois);
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'audg670_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'audg670_pos: % com EXECUTE errado (so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF ruim <> '' THEN
    RAISE EXCEPTION 'audg670_pos:%', ruim USING ERRCODE = 'P0001';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.audit_passado_marca'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.audit_passado_marca'::regclass)
     OR has_table_privilege('anon', 'public.audit_passado_marca', 'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated', 'public.audit_passado_marca', 'SELECT')
     OR has_table_privilege('authenticated', 'public.audit_passado_marca', 'INSERT') OR has_table_privilege('authenticated', 'public.audit_passado_marca', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.audit_passado_marca', 'DELETE') THEN
    RAISE EXCEPTION 'audg670_pos: audit_passado_marca tem de ter RLS ligada, nenhuma policy e nenhum privilegio para anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
