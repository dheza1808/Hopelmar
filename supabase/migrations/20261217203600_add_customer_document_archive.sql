BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_document_archives (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_document_id UUID NOT NULL,
  customer_key TEXT NOT NULL,
  document_type TEXT NOT NULL,
  document_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by UUID REFERENCES public.profiles(id),
  replaced_by UUID REFERENCES public.profiles(id),
  replaced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS customer_document_archives_document_replaced_at_idx
  ON public.customer_document_archives (customer_document_id, replaced_at DESC);

ALTER TABLE public.customer_document_archives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Internal users can view customer document archives" ON public.customer_document_archives;
CREATE POLICY "Internal users can view customer document archives"
  ON public.customer_document_archives
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN (
          'sales_marketing', 'sales_support', 'exim', 'admin_invoice', 'accounting'
        )
    )
  );

GRANT SELECT ON public.customer_document_archives TO authenticated;

CREATE OR REPLACE FUNCTION public.archive_customer_document_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
BEGIN
  IF OLD.file_path IS DISTINCT FROM NEW.file_path THEN
    INSERT INTO public.customer_document_archives (
      customer_document_id,
      customer_key,
      document_type,
      document_name,
      file_path,
      uploaded_by,
      replaced_by,
      replaced_at
    )
    VALUES (
      OLD.id,
      OLD.customer_key,
      OLD.document_type,
      OLD.document_name,
      OLD.file_path,
      OLD.uploaded_by,
      auth.uid(),
      pg_catalog.now()
    );
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.archive_customer_document_before_update() FROM PUBLIC;

DROP TRIGGER IF EXISTS archive_customer_document_before_update ON public.customer_documents;
CREATE TRIGGER archive_customer_document_before_update
  BEFORE UPDATE OF file_path ON public.customer_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.archive_customer_document_before_update();

COMMIT;
