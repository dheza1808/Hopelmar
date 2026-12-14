BEGIN;

UPDATE public.profiles
SET role = 'sales_marketing'
WHERE LOWER(BTRIM(role::TEXT)) = 'sales';

UPDATE public.profiles
SET role = 'admin_invoice'
WHERE LOWER(BTRIM(role::TEXT)) = 'finance';

UPDATE public.profiles
SET role = 'accounting'
WHERE LOWER(BTRIM(role::TEXT)) = 'manager';

UPDATE public.profiles
SET role = 'exim'
WHERE LOWER(BTRIM(role::TEXT)) IN (
  'customer_service',
  'customer service',
  'customer-service',
  'exim1',
  'exim2',
  'exim 1',
  'exim 2',
  'exim_1',
  'exim_2',
  'exim-1',
  'exim-2'
);

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_bpmn_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_bpmn_check
  CHECK (role::TEXT IN (
    'sales_marketing',
    'sales_support',
    'exim',
    'admin_invoice',
    'accounting'
  ));

DO $$
BEGIN
  IF to_regclass('public.customer_documents') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Internal users can access customer legal documents" ON public.customer_documents';
    EXECUTE $policy$
      CREATE POLICY "Internal users can access customer legal documents"
        ON public.customer_documents
        FOR ALL TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid()
              AND profiles.role::TEXT IN (
                'sales_marketing',
                'sales_support',
                'exim',
                'admin_invoice',
                'accounting'
              )
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid()
              AND profiles.role::TEXT IN (
                'sales_marketing',
                'sales_support',
                'exim',
                'admin_invoice',
                'accounting'
              )
          )
        )
    $policy$;
  END IF;
END
$$;

DROP POLICY IF EXISTS "Internal users can access private customer documents" ON storage.objects;
CREATE POLICY "Internal users can access private customer documents"
  ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'customer-documents'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN (
          'sales_marketing',
          'sales_support',
          'exim',
          'admin_invoice',
          'accounting'
        )
    )
  )
  WITH CHECK (
    bucket_id = 'customer-documents'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN (
          'sales_marketing',
          'sales_support',
          'exim',
          'admin_invoice',
          'accounting'
        )
    )
  );

DROP POLICY IF EXISTS "Role based visibility for shared operational records" ON public.workflow_records;
CREATE POLICY "Role based visibility for shared operational records"
  ON public.workflow_records
  AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING (
    record_type NOT IN (
      'job_document',
      'pnl_report',
      'vendor',
      'vendor_bill',
      'field_task',
      'procurement_request',
      'petty_cash',
      'debit_note'
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND (
          (record_type = 'job_document' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type = 'pnl_report' AND profiles.role::TEXT IN ('accounting', 'sales_marketing'))
          OR (record_type IN ('vendor', 'vendor_bill')
            AND profiles.role::TEXT IN ('sales_support', 'admin_invoice', 'accounting'))
          OR (record_type = 'field_task' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type IN ('procurement_request', 'petty_cash', 'debit_note')
            AND profiles.role::TEXT IN ('admin_invoice', 'accounting'))
        )
    )
  );

DROP POLICY IF EXISTS "Internal users insert shared operational records" ON public.workflow_records;
CREATE POLICY "Internal users insert shared operational records"
  ON public.workflow_records
  FOR INSERT TO authenticated
  WITH CHECK (
    updated_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND (
          (record_type = 'job_document' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type = 'pnl_report' AND profiles.role::TEXT = 'accounting')
          OR (record_type IN ('vendor', 'vendor_bill') AND profiles.role::TEXT = 'sales_support')
          OR (record_type = 'field_task' AND profiles.role::TEXT = 'exim')
          OR (record_type IN ('procurement_request', 'petty_cash', 'debit_note')
            AND profiles.role::TEXT = 'admin_invoice')
        )
    )
  );

DROP POLICY IF EXISTS "Internal users update shared operational records" ON public.workflow_records;
CREATE POLICY "Internal users update shared operational records"
  ON public.workflow_records
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND (
          (record_type = 'job_document' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type = 'pnl_report' AND profiles.role::TEXT = 'accounting')
          OR (record_type IN ('vendor', 'vendor_bill') AND profiles.role::TEXT = 'sales_support')
          OR (record_type = 'field_task' AND profiles.role::TEXT = 'exim')
          OR (record_type IN ('procurement_request', 'petty_cash', 'debit_note')
            AND profiles.role::TEXT = 'admin_invoice')
        )
    )
  )
  WITH CHECK (
    updated_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND (
          (record_type = 'job_document' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type = 'pnl_report' AND profiles.role::TEXT = 'accounting')
          OR (record_type IN ('vendor', 'vendor_bill') AND profiles.role::TEXT = 'sales_support')
          OR (record_type = 'field_task' AND profiles.role::TEXT = 'exim')
          OR (record_type IN ('procurement_request', 'petty_cash', 'debit_note')
            AND profiles.role::TEXT = 'admin_invoice')
        )
    )
  );

COMMIT;
