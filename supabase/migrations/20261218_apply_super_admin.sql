ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE public.profiles
SET role = 'super_admin'
WHERE role::TEXT = 'accounting';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_bpmn_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_bpmn_check
  CHECK (role::TEXT IN (
    'sales_marketing',
    'sales_support',
    'exim',
    'admin_invoice',
    'super_admin'
  ));

CREATE TABLE IF NOT EXISTS public.account_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id),
  actor_name TEXT,
  action TEXT NOT NULL,
  target_user_id UUID,
  target_username TEXT,
  details TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.account_activity_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_active_super_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role::TEXT = 'super_admin'
      AND is_active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_super_admin() TO authenticated;

DROP POLICY IF EXISTS "Super admins can view all profiles" ON public.profiles;
CREATE POLICY "Super admins can view all profiles"
  ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_active_super_admin());
GRANT SELECT ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "Super admins can read account activity logs" ON public.account_activity_logs;
CREATE POLICY "Super admins can read account activity logs"
  ON public.account_activity_logs
  FOR SELECT TO authenticated
  USING (public.is_active_super_admin());

DROP POLICY IF EXISTS "Super admins can insert account activity logs" ON public.account_activity_logs;
CREATE POLICY "Super admins can insert account activity logs"
  ON public.account_activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_super_admin());
GRANT SELECT, INSERT ON public.account_activity_logs TO authenticated;
