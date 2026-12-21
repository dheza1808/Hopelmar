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
    ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'accounting';
    ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'bod';
    ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'super_admin';
  END IF;
END;
$$;

ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'sales_marketing';

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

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

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  meta_full_name TEXT;
  meta_username TEXT;
  meta_role TEXT;
BEGIN
  meta_full_name := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), '');
  IF meta_full_name IS NULL THEN
    meta_full_name := COALESCE(NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''), 'User');
  END IF;

  meta_username := LOWER(NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'username', '')), ''));
  meta_role := LOWER(NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'role', '')), ''));
  IF meta_role IS NULL OR meta_role NOT IN (
    'sales_marketing',
    'sales_support',
    'exim',
    'admin_invoice',
    'accounting',
    'bod',
    'super_admin'
  ) THEN
    meta_role := 'sales_marketing';
  END IF;

  INSERT INTO public.profiles (id, email, username, full_name, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    meta_username,
    meta_full_name,
    meta_role::public.user_role,
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DO $$
DECLARE
  trg RECORD;
BEGIN
  FOR trg IN
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace cn ON cn.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_namespace pn ON pn.oid = p.pronamespace
    WHERE cn.nspname = 'auth'
      AND c.relname = 'users'
      AND pn.nspname = 'public'
      AND NOT t.tgisinternal
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON auth.users', trg.tgname);
  END LOOP;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

DROP POLICY IF EXISTS "Sales insert shared customers" ON public.workflow_records;
CREATE POLICY "Sales insert shared customers"
  ON public.workflow_records
  FOR INSERT TO authenticated
  WITH CHECK (
    record_type = 'customer'
    AND updated_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN ('sales_marketing', 'sales_support')
    )
  );

DROP POLICY IF EXISTS "Sales update shared customers" ON public.workflow_records;
CREATE POLICY "Sales update shared customers"
  ON public.workflow_records
  FOR UPDATE TO authenticated
  USING (
    record_type = 'customer'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN ('sales_marketing', 'sales_support')
    )
  )
  WITH CHECK (
    record_type = 'customer'
    AND updated_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role::TEXT IN ('sales_marketing', 'sales_support')
    )
  );
