BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type
    JOIN pg_namespace ON pg_namespace.oid = pg_type.typnamespace
    WHERE pg_namespace.nspname = 'public'
      AND pg_type.typname = 'user_role'
      AND pg_type.typtype = 'e'
  ) THEN
    ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'super_admin';
  END IF;
END;
$$;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_bpmn_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_bpmn_check
  CHECK (role::TEXT IN (
    'sales_marketing',
    'sales_support',
    'exim',
    'admin_invoice',
    'accounting',
    'bod',
    'super_admin'
  ));

DROP POLICY IF EXISTS "Internal users read shared workflow records" ON public.workflow_records;
CREATE POLICY "Internal users read shared workflow records"
  ON public.workflow_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN (
          'sales_marketing',
          'sales_support',
          'exim',
          'admin_invoice',
          'accounting',
          'bod',
          'super_admin'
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
          profiles.role::TEXT = 'super_admin'
          OR (record_type = 'job_document' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type = 'pnl_report' AND profiles.role::TEXT IN ('accounting', 'sales_marketing'))
          OR (record_type IN ('vendor', 'vendor_bill')
            AND profiles.role::TEXT IN ('sales_support', 'admin_invoice', 'accounting', 'bod'))
          OR (record_type = 'field_task' AND profiles.role::TEXT IN ('exim', 'sales_support'))
          OR (record_type IN ('procurement_request', 'petty_cash')
            AND profiles.role::TEXT IN ('admin_invoice', 'accounting'))
          OR (record_type = 'debit_note' AND profiles.role::TEXT IN ('admin_invoice', 'accounting', 'bod'))
        )
    )
  );

DROP POLICY IF EXISTS "Accounting can view costing" ON public.job_costs;
CREATE POLICY "Accounting can view costing"
  ON public.job_costs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN ('accounting', 'bod', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Finance roles can view invoices" ON public.invoices;
CREATE POLICY "Finance roles can view invoices"
  ON public.invoices
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN ('admin_invoice', 'accounting', 'sales_marketing', 'bod', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Accounting and Sales can view PNL reports" ON public.pnl_reports;
CREATE POLICY "Accounting and Sales can view PNL reports"
  ON public.pnl_reports
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN ('accounting', 'sales_marketing', 'super_admin')
    )
  );

COMMIT;
