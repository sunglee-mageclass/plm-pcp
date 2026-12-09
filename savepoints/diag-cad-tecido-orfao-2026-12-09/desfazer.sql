-- DESFAZ a limpeza do tecido fantasma: devolve ao CAD as linhas guardadas em _bkp_cad_tecido_orfao_20261209.
-- Só devolve se o CAD ainda existe e não há hoje uma linha com o mesmo (tipo, número) no CAD. A cópia NÃO é apagada.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
WITH b AS (
  SELECT b.* FROM public._bkp_cad_tecido_orfao_20261209 b
  WHERE EXISTS (SELECT 1 FROM public.cad c WHERE c.id = b.cad_id)
    AND NOT EXISTS (SELECT 1 FROM public.cad_tecidos ct WHERE ct.id = b.cad_tecido_id)
    AND NOT EXISTS (SELECT 1 FROM public.cad_tecidos ct WHERE ct.cad_id = b.cad_id AND ct.tipo = (b.linha->>'tipo') AND ct.numero = (b.linha->>'numero')::int)
), ins AS (
  INSERT INTO public.cad_tecidos SELECT (jsonb_populate_record(NULL::public.cad_tecidos, b.linha)).* FROM b RETURNING id
), insv AS (
  INSERT INTO public.cad_tecido_variantes
  SELECT (jsonb_populate_recordset(NULL::public.cad_tecido_variantes, b.variantes)).* FROM b
  WHERE EXISTS (SELECT 1 FROM ins WHERE ins.id = b.cad_tecido_id)
  RETURNING id
)
SELECT (SELECT count(*) FROM ins) AS tecidos_devolvidos, (SELECT count(*) FROM insv) AS variantes_devolvidas;
COMMIT;
