-- Deploy E, parte (b) segurança, Tarefa 8: a CHAVE. `authenticated` perde o UPDATE direto de `modelo_id` em produtos_acabados e produtos_importados.
--   Depois dela, ligar produto a card (e desligar) só acontece pelas RPCs DEFINER: criar_produto_no_card (999804), criar_card_produto_acabado/importado e os gravadores do Planejamento.
--   O UPDATE de qualquer OUTRA coluna (mix_id, nome, preço...) segue como antes. Os gatilhos de vínculo, loja, OC, integração e grade ficam como 2ª barreira.
-- ORDEM (a chave é o ÚLTIMO passo da ida e o PRIMEIRO da volta): aplicar SÓ DEPOIS do site novo conferido e de as abas antigas terem recarregado. O site antigo e as abas abertas ligam produto por UPDATE
--   direto: com a coluna fechada antes do site, o produto novo ficaria sem card (a aba antiga recebe "nao deu para confirmar se foi ligado"). Volta: `_down` desta ANTES do site e de qualquer `_down` da parte (b).
-- Idempotente: reaplicar com a chave viva não muda nada. Sem trava de tabela (só catálogo de privilégios); aplicar fora de transação: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- Dois formatos de ACL (a produção pode ter qualquer um): (1) só GRANT de COLUNA (a cópia local: authenticated=w em modelo_id e mix_id) -> REVOKE UPDATE (modelo_id);
--   (2) GRANT de TABELA (UPDATE na tabela inteira) -> REVOKE UPDATE da tabela e GRANT UPDATE de cada coluna MENOS modelo_id. O mesmo para PUBLIC e anon se tiverem.
-- Guarda: a RPC criar_produto_no_card tem de existir (sem ela não sobra caminho para ligar) = segb890_dep. Pós-condição: authenticated sem UPDATE de modelo_id (nem PUBLIC, nem anon),
--   com UPDATE de mix_id, e a lista das OUTRAS colunas atualizáveis idêntica à de antes (nada além de modelo_id sai) = segb890_pos.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $chave$
DECLARE
  v_tab text;
  v_papel text;
  v_cols text;
  v_antes text[];
  v_depois text[];
  v_tem_tabela boolean;
BEGIN
  IF to_regprocedure('public.criar_produto_no_card(text,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'segb890_dep: aplique antes a migration que cria a RPC criar_produto_no_card (999804); sem ela nao sobra caminho para ligar produto a card' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF to_regclass('public.' || v_tab) IS NULL THEN
      RAISE EXCEPTION 'segb890_dep: tabela public.% nao existe', v_tab USING ERRCODE = 'P0001';
    END IF;
    -- fotografia de antes: as colunas (menos modelo_id) que authenticated atualiza hoje
    SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname), '{}'::text[]) INTO v_antes
      FROM pg_attribute a
     WHERE a.attrelid = ('public.' || v_tab)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attname <> 'modelo_id'
       AND has_column_privilege('authenticated', a.attrelid, a.attnum, 'UPDATE');
    -- todas as colunas gravaveis menos modelo_id (para o formato de GRANT de tabela)
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_cols
      FROM pg_attribute a
     WHERE a.attrelid = ('public.' || v_tab)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attname <> 'modelo_id';
    FOREACH v_papel IN ARRAY ARRAY['PUBLIC', 'anon', 'authenticated'] LOOP
      -- UPDATE de TABELA dado direto a este papel (aclexplode do relacl; grantee 0 = PUBLIC)
      SELECT EXISTS (
               SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) x
                WHERE c.oid = ('public.' || v_tab)::regclass AND x.privilege_type = 'UPDATE'
                  AND x.grantee = CASE WHEN v_papel = 'PUBLIC' THEN 0::oid ELSE (SELECT r.oid FROM pg_roles r WHERE r.rolname = v_papel) END
             ) INTO v_tem_tabela;
      IF v_tem_tabela THEN
        EXECUTE format('REVOKE UPDATE ON public.%I FROM %s', v_tab, CASE WHEN v_papel = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(v_papel) END);
        EXECUTE format('GRANT UPDATE (%s) ON public.%I TO %s', v_cols, v_tab, CASE WHEN v_papel = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(v_papel) END);
      END IF;
      EXECUTE format('REVOKE UPDATE (modelo_id) ON public.%I FROM %s', v_tab, CASE WHEN v_papel = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(v_papel) END);
    END LOOP;
    -- pos-condicao
    FOREACH v_papel IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
      IF has_column_privilege(v_papel, ('public.' || v_tab)::regclass, 'modelo_id', 'UPDATE') THEN
        RAISE EXCEPTION 'segb890_pos: % ainda atualiza modelo_id de public.%', v_papel, v_tab USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
    IF NOT has_column_privilege('authenticated', ('public.' || v_tab)::regclass, 'mix_id', 'UPDATE') THEN
      RAISE EXCEPTION 'segb890_pos: authenticated perdeu o UPDATE de mix_id em public.%', v_tab USING ERRCODE = 'P0001';
    END IF;
    SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname), '{}'::text[]) INTO v_depois
      FROM pg_attribute a
     WHERE a.attrelid = ('public.' || v_tab)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attname <> 'modelo_id'
       AND has_column_privilege('authenticated', a.attrelid, a.attnum, 'UPDATE');
    IF v_depois IS DISTINCT FROM v_antes THEN
      RAISE EXCEPTION 'segb890_pos: as outras colunas atualizaveis de public.% mudaram (antes %, depois %)', v_tab, v_antes, v_depois USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$chave$;

NOTIFY pgrst, 'reload schema';
COMMIT;
