import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const allowedRoles = new Set([
  'sales_marketing',
  'sales_support',
  'exim',
  'admin_invoice',
  'accounting',
  'bod',
  'super_admin',
]);

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json(500, { error: 'Konfigurasi server belum lengkap.' });

  const authHeader = request.headers.get('Authorization') || '';
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !callerData.user) return json(401, { error: 'Sesi tidak valid.' });

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: callerProfile, error: profileError } = await adminClient
    .from('profiles')
    .select('id, full_name, role, is_active')
    .eq('id', callerData.user.id)
    .maybeSingle();
  if (profileError || !callerProfile || callerProfile.role !== 'super_admin' || callerProfile.is_active !== true) {
    return json(403, { error: 'Akses hanya untuk Super Admin aktif.' });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Payload tidak valid.' });
  }
  const action = String(body.action || '');

  if (action === 'create') {
    const email = String(body.email || '').trim().toLowerCase();
    const username = String(body.username || '').trim().toLowerCase();
    const fullName = String(body.fullName || '').trim();
    const password = String(body.password || '');
    const role = String(body.role || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[a-z0-9._-]{3,64}$/.test(username) || fullName.length < 2 || password.length < 8 || !allowedRoles.has(role)) {
      return json(200, { error: 'Data akun tidak valid. Password minimal 8 karakter.' });
    }
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, username, role },
    });
    if (createError || !created.user) return json(200, { error: createError?.message || 'Gagal membuat akun.' });
    const { error: profileUpsertError } = await adminClient.from('profiles').upsert({
      id: created.user.id,
      email,
      username,
      full_name: fullName,
      role,
      is_active: true,
    });
    if (profileUpsertError) return json(200, { error: `Akun autentikasi dibuat, tetapi profil gagal disimpan: ${profileUpsertError.message}` });
    await log(adminClient, callerProfile, callerData.user.id, 'CREATE_ACCOUNT', created.user.id, username, `Akun dibuat dengan role ${role}.`);
    return json(200, { message: 'Akun berhasil dibuat dan dapat langsung digunakan.' });
  }

  if (action === 'update_role' || action === 'set_status' || action === 'reset_password') {
    const userId = String(body.userId || '');
    if (!userId) return json(200, { error: 'Pengguna tidak dipilih.' });
    const { data: target, error: targetError } = await adminClient
      .from('profiles')
      .select('id, username, full_name, role')
      .eq('id', userId)
      .maybeSingle();
    if (targetError || !target) return json(200, { error: 'Profil pengguna tidak ditemukan.' });

    if (action === 'update_role') {
      const role = String(body.role || '');
      if (!allowedRoles.has(role)) return json(200, { error: 'Role tidak valid.' });
      const { error } = await adminClient.from('profiles').update({ role }).eq('id', userId);
      if (error) return json(200, { error: error.message });
      await log(adminClient, callerProfile, callerData.user.id, 'UPDATE_ROLE', userId, target.username, `Role diubah menjadi ${role}.`);
      return json(200, { message: 'Role pengguna berhasil diperbarui.' });
    }

    if (action === 'set_status') {
      const isActive = body.isActive === true;
      const { error } = await adminClient.from('profiles').update({ is_active: isActive }).eq('id', userId);
      if (error) return json(200, { error: error.message });
      if (!isActive) await adminClient.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
      else await adminClient.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      await log(adminClient, callerProfile, callerData.user.id, isActive ? 'ACTIVATE_ACCOUNT' : 'SUSPEND_ACCOUNT', userId, target.username, isActive ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.');
      return json(200, { message: isActive ? 'Akun berhasil diaktifkan.' : 'Akun berhasil dinonaktifkan.' });
    }

    const password = String(body.password || '');
    if (password.length < 8) return json(200, { error: 'Password baru minimal 8 karakter.' });
    const { error } = await adminClient.auth.admin.updateUserById(userId, { password });
    if (error) return json(200, { error: error.message });
    await log(adminClient, callerProfile, callerData.user.id, 'RESET_PASSWORD', userId, target.username, 'Password pengguna di-reset oleh Super Admin.');
    return json(200, { message: 'Password pengguna berhasil di-reset.' });
  }

  return json(200, { error: 'Aksi tidak dikenal.' });
});

const json = (status: number, body: Record<string, unknown>) => new Response(
  JSON.stringify(body),
  { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
);

const log = async (client: ReturnType<typeof createClient>, caller: Record<string, unknown>, actorId: string, action: string, targetId: string, targetUsername: string | null, details: string) =>
  client.from('account_activity_logs').insert({
    actor_id: actorId,
    actor_name: caller.full_name,
    action,
    target_user_id: targetId,
    target_username: targetUsername,
    details,
  });
