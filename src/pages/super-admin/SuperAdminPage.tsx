import React, { ReactNode, useEffect, useState } from 'react';
import { UserPlus, KeyRound, Ban, CheckCircle2, Search, ShieldCheck } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

type Account = {
  id: string;
  email: string;
  username: string | null;
  full_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
};

type ActivityLog = {
  id: string;
  actor_name: string | null;
  action: string;
  target_username: string | null;
  details: string | null;
  created_at: string;
};

type AccountStatusFilter = 'all' | 'active' | 'inactive';

interface SuperAdminPageProps {
  activeTab: string;
  businessDashboard: ReactNode;
}

export const SuperAdminPage: React.FC<SuperAdminPageProps> = ({ activeTab, businessDashboard }) => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [accountStatusFilter, setAccountStatusFilter] = useState<AccountStatusFilter>('all');
  const [accountSearch, setAccountSearch] = useState('');
  const [form, setForm] = useState({ email: '', username: '', fullName: '', password: '', role: 'sales_marketing' });

  const loadData = async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    setError('');
    const [{ data: profiles, error: profileError }, { data: activity, error: logError }] = await Promise.all([
      supabase.from('profiles').select('id,email,username,full_name,role,is_active,created_at').order('created_at', { ascending: false }),
      supabase.from('account_activity_logs').select('id,actor_name,action,target_username,details,created_at').order('created_at', { ascending: false }).limit(100),
    ]);
    if (profileError) setError(profileError.message);
    if (logError) setError(logError.message);
    setAccounts((profiles || []) as Account[]);
    setLogs((activity || []) as ActivityLog[]);
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const callAdmin = async (action: string, body: Record<string, unknown>) => {
    setError('');
    setMessage('');
    const { data, error: invokeError } = await supabase.functions.invoke('manage-users', {
      body: { action, ...body },
    });
    if (invokeError) throw invokeError;
    if (data?.error) throw new Error(data.error);
    setMessage(data?.message || 'Perubahan berhasil disimpan.');
    await loadData();
  };

  const createAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await callAdmin('create', form);
      setForm({ email: '', username: '', fullName: '', password: '', role: 'sales_marketing' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal membuat akun.');
    }
  };

  const changePassword = async () => {
    const password = window.prompt('Masukkan password baru (minimal 8 karakter):');
    if (!password) return;
    try {
      const { error: passwordError } = await supabase.auth.updateUser({ password });
      if (passwordError) throw passwordError;
      setMessage('Password Anda berhasil diperbarui.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal mengganti password.');
    }
  };

  if (activeTab === 'activity-log') {
    return (
      <div className="space-y-4">
        <Panel title="Log Aktivitas" subtitle="Riwayat login dan tindakan keamanan pada akun pengguna." tone="red">
          {loading ? <p className="text-xs text-slate-500">Memuat log...</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50/80"><tr className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-bold">Waktu</th><th className="px-3 py-3 font-bold">Aktor</th><th className="px-3 py-3 font-bold">Tindakan</th><th className="px-3 py-3 font-bold">Target</th><th className="px-3 py-3 font-bold">Detail</th></tr></thead>
                <tbody>{logs.map((log) => (
                  <tr key={log.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{new Date(log.created_at).toLocaleString('id-ID')}</td>
                    <td className="px-3 py-3 font-semibold text-slate-800">{log.actor_name || '-'}</td>
                    <td className="px-3 py-3"><StatusText action={log.action} /></td>
                    <td className="px-3 py-3 text-slate-600">{log.target_username || '-'}</td>
                    <td className="max-w-[280px] px-3 py-3 text-slate-500">{log.details || '-'}</td>
                  </tr>
                ))}</tbody>
              </table>
              {!logs.length && <p className="py-8 text-center text-slate-400">Belum ada aktivitas tercatat.</p>}
            </div>
          )}
        </Panel>
      </div>
    );
  }

  if (activeTab === 'accounts') {
    const filteredAccounts = accounts.filter((account) => {
      const matchesStatus = accountStatusFilter === 'all'
        || (accountStatusFilter === 'active' && account.is_active)
        || (accountStatusFilter === 'inactive' && !account.is_active);
      const keyword = accountSearch.trim().toLowerCase();
      const matchesSearch = !keyword
        || account.full_name.toLowerCase().includes(keyword)
        || account.email.toLowerCase().includes(keyword)
        || (account.username || '').toLowerCase().includes(keyword);
      return matchesStatus && matchesSearch;
    });
    return (
      <div className="space-y-4">
        {message && <Notice type="success" text={message} />}
        {error && <Notice type="error" text={error} />}
        <section className="flex flex-col gap-4 rounded-2xl border border-red-100 bg-gradient-to-r from-white to-red-50/70 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900">Manajemen Platform</h2>
              <p className="mt-1 max-w-xl text-xs leading-5 text-slate-500">
                Kelola akun, otorisasi role, dan keamanan akses. Perbarui password akun Super Admin Anda secara berkala.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={changePassword}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-sm transition hover:border-red-200 hover:bg-red-50 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <KeyRound className="h-4 w-4" />
            Ganti password saya
          </button>
        </section>
        <Panel title="Tambah Akun Pengguna" subtitle="Buat akun baru, tentukan username, role, dan password awal." tone="red">
          <form onSubmit={createAccount} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Input label="Nama lengkap" value={form.fullName} onChange={(value) => setForm({ ...form, fullName: value })} required />
            <Input label="Email" type="email" value={form.email} onChange={(value) => setForm({ ...form, email: value })} required />
            <Input label="Username" value={form.username} onChange={(value) => setForm({ ...form, username: value.toLowerCase() })} required />
            <Input label="Password awal" type="password" value={form.password} onChange={(value) => setForm({ ...form, password: value })} required />
            <label className="space-y-1 text-xs font-bold text-slate-700">
              <span>Role</span>
              <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100">
                <option value="sales_marketing">Sales & Marketing</option>
                <option value="sales_support">Sales Support</option>
                <option value="exim">Exim</option>
                <option value="admin_invoice">Admin Invoice</option>
                <option value="accounting">Accounting</option>
                <option value="bod">BOD</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </label>
            <button type="submit" className="mt-auto flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-red-800"><UserPlus className="h-4 w-4" /> Buat & undang akun</button>
          </form>
        </Panel>

        <Panel title="Daftar Pengguna" subtitle="Status akun, role, dan kontrol akses platform." tone="slate">
          {loading ? <p className="text-xs text-slate-500">Memuat akun...</p> : (
            <div>
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-2">
                {([
                  ['all', `Semua (${accounts.length})`],
                  ['active', `Aktif (${accounts.filter((account) => account.is_active).length})`],
                  ['inactive', `Tidak aktif (${accounts.filter((account) => !account.is_active).length})`],
                ] as const).map(([filter, label]) => (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={accountStatusFilter === filter}
                    onClick={() => setAccountStatusFilter(filter)}
                    className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                      accountStatusFilter === filter
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                </div>
                <label className="relative block sm:w-[280px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={accountSearch}
                    onChange={(event) => setAccountSearch(event.target.value)}
                    placeholder="Cari nama, email, atau username"
                    className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-red-300 focus:ring-2 focus:ring-red-100"
                  />
                </label>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50/80"><tr className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-bold">Pengguna</th><th className="px-3 py-3 font-bold">Username</th><th className="px-3 py-3 font-bold">Role</th><th className="px-3 py-3 font-bold">Status</th><th className="px-4 py-3 text-right font-bold">Aksi</th></tr></thead>
                <tbody>{filteredAccounts.map((account) => (
                  <tr key={account.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="px-4 py-3"><div className="font-bold text-slate-800">{account.full_name}</div><div className="mt-0.5 text-slate-400">{account.email}</div></td>
                    <td className="px-3 py-3 text-slate-600">{account.username || '-'}</td>
                    <td className="px-3 py-3">
                      <select className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 outline-none focus:border-red-300" value={account.role} onChange={(event) => void callAdmin('update_role', { userId: account.id, role: event.target.value }).catch((caught) => setError(caught instanceof Error ? caught.message : 'Gagal mengubah role.'))}>
                        <option value="sales_marketing">Sales & Marketing</option><option value="sales_support">Sales Support</option><option value="exim">Exim</option><option value="admin_invoice">Admin Invoice</option><option value="accounting">Accounting</option><option value="bod">BOD</option><option value="super_admin">Super Admin</option>
                      </select>
                    </td>
                    <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 font-bold ${account.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{account.is_active ? 'Aktif' : 'Dinonaktifkan'}</span></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" title="Reset password" onClick={() => {
                        const password = window.prompt('Masukkan password baru untuk akun ini (minimal 8 karakter):');
                        if (password) void callAdmin('reset_password', { userId: account.id, password }).catch((caught) => setError(caught instanceof Error ? caught.message : 'Gagal reset password.'));
                      }} className="inline-flex rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><KeyRound className="h-3.5 w-3.5" /></button>
                      <button type="button" title={account.is_active ? 'Suspend akun' : 'Aktifkan akun'} onClick={() => void callAdmin('set_status', { userId: account.id, isActive: !account.is_active }).catch((caught) => setError(caught instanceof Error ? caught.message : 'Gagal mengubah status.'))} className={`inline-flex rounded-lg border p-2 ${account.is_active ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'}`}>
                        {account.is_active ? <Ban className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
              {filteredAccounts.length === 0 && <p className="py-8 text-center text-slate-400">Tidak ada akun pada filter ini.</p>}
              </div>
            </div>
          )}
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {message && <Notice type="success" text={message} />}
      {error && <Notice type="error" text={error} />}
      {businessDashboard}
    </div>
  );
};

const Panel: React.FC<{ title: string; subtitle: string; children: React.ReactNode; tone?: 'red' | 'slate' }> = ({ title, subtitle, children, tone = 'slate' }) => (
  <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
    <div className="mb-4 flex items-start gap-3">
      <span className={`mt-0.5 h-8 w-1 rounded-full ${tone === 'red' ? 'bg-red-600' : 'bg-slate-300'}`} />
      <div>
        <h2 className="text-sm font-black text-slate-900">{title}</h2>
        <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
      </div>
    </div>
    {children}
  </section>
);

const Notice: React.FC<{ type: 'success' | 'error'; text: string }> = ({ type, text }) => (
  <div className={`rounded-lg border px-4 py-3 text-xs ${type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{text}</div>
);

const Input: React.FC<{ label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean }> = ({ label, value, onChange, type = 'text', required }) => (
  <label className="space-y-1 text-xs font-bold text-slate-700"><span>{label}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} className="w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none placeholder:text-slate-300 focus:border-red-300 focus:ring-2 focus:ring-red-100" /></label>
);

const StatusText: React.FC<{ action: string }> = ({ action }) => (
  <span className="font-bold text-slate-700">{action === 'LOGIN' ? 'Login berhasil' : action === 'LOGIN_DENIED' ? 'Login ditolak' : action.replace(/_/g, ' ')}</span>
);
