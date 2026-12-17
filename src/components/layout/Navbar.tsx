import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Search, Plus, Bell, HelpCircle, X } from 'lucide-react';
import hopelmarSymbol from '../../../assets/hopelmar-symbol.jpeg';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

export interface WorkspaceNotification {
  id: string;
  title: string;
  message: string;
  tab: string;
  createdAt?: string;
  readAt?: string | null;
}

interface NotificationRecord {
  source_key: string;
  title: string;
  message: string;
  target_tab: string;
  created_at: string;
  read_at: string | null;
}

export interface WorkspaceSearchResult {
  id: string;
  label: string;
  detail: string;
  tab: string;
}

interface NavbarProps {
  breadcrumb: string[];
  onNewQuotation?: () => void;
  onNavigateHome?: () => void;
  notifications?: WorkspaceNotification[];
  onSelectNotification?: (notification: WorkspaceNotification) => void;
  searchResults?: WorkspaceSearchResult[];
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onSelectSearchResult?: (result: WorkspaceSearchResult) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ 
  breadcrumb, 
  onNewQuotation,
  onNavigateHome,
  notifications = [],
  onSelectNotification,
  searchResults = [],
  searchValue = '',
  onSearchChange,
  onSelectSearchResult,
}) => {
  const { user } = useAuth();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [notificationError, setNotificationError] = useState('');
  const [historyAvailable, setHistoryAvailable] = useState(false);
  const [notificationHistory, setNotificationHistory] = useState<WorkspaceNotification[]>([]);
  const [selectedNotification, setSelectedNotification] = useState<WorkspaceNotification | null>(null);
  const [readIds, setReadIds] = useState<string[]>([]);
  const readNotificationsKey = `hopelmar.read-notifications.${user?.id || 'guest'}`;
  const [searchOpen, setSearchOpen] = useState(false);
  const searchContainer = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const previousLocalNotificationIds = useRef<Set<string> | null>(null);
  const notificationList = useMemo(() => {
    if (!historyAvailable) return notifications;
    return notificationHistory;
  }, [historyAvailable, notificationHistory, notifications]);
  const isRead = (notification: WorkspaceNotification) => (
    historyAvailable ? Boolean(notification.readAt) : readIds.includes(notification.id)
  );
  const unreadCount = notificationList.filter((notification) => !isRead(notification)).length;

  useEffect(() => {
    try {
      setReadIds(JSON.parse(localStorage.getItem(readNotificationsKey) || '[]') as string[]);
    } catch (error) {
      console.error('Failed to load read notification state.', error);
      setReadIds([]);
    }
  }, [readNotificationsKey]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    void (async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration('/sw.js');
        if (!registration) return;

        try {
          const subscription = await registration.pushManager.getSubscription();
          if (subscription) await subscription.unsubscribe();
          const activeNotifications = await registration.getNotifications();
          activeNotifications.forEach((notification) => notification.close());
        } finally {
          await registration.unregister();
        }
      } catch (error) {
        console.error('Failed to remove browser push notification setup.', error);
      }
    })();
  }, []);

  useEffect(() => {
    if (!user?.id || !isSupabaseConfigured) {
      setNotificationHistory([]);
      setHistoryAvailable(false);
      setNotificationError('');
      return;
    }

    let active = true;
    setNotificationHistory([]);
    setHistoryAvailable(false);
    setNotificationError('');
    setSelectedNotification(null);
    const toNotification = (item: NotificationRecord): WorkspaceNotification => ({
      id: item.source_key,
      title: item.title,
      message: item.message,
      tab: item.target_tab,
      createdAt: item.created_at,
      readAt: item.read_at,
    });
    const loadHistory = async () => {
      try {
        const { data, error } = await supabase.from('notifications')
          .select('source_key, title, message, target_tab, created_at, read_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(100);
        if (error) throw error;
        if (active) {
          setNotificationHistory((data || []).map((item: NotificationRecord) => toNotification(item)));
          setHistoryAvailable(true);
          setNotificationError('');
        }
      } catch (error) {
        console.error('Failed to sync notification history.', error);
        if (active) {
          setHistoryAvailable(false);
          setNotificationError('Riwayat notifikasi gagal disinkronkan. Pastikan migration notifikasi sudah dijalankan.');
        }
      }
    };
    void loadHistory();

    const channel = supabase.channel(`notification-history-${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${user.id}`,
      }, (change) => {
        const row = change.new as NotificationRecord;
        if (change.eventType === 'INSERT') {
          const notification = toNotification(row);
          setNotificationHistory((current) => [
            notification,
            ...current.filter((item) => item.id !== notification.id),
          ].slice(0, 100));
          setSelectedNotification(notification);
        } else if (change.eventType === 'UPDATE') {
          setNotificationHistory((current) => current.map((item) => (
            item.id === row.source_key ? { ...item, readAt: row.read_at } : item
          )));
        }
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Notification history updates could not be received.', status);
          if (active) setNotificationError('Pembaruan notifikasi langsung terputus. Muat ulang aplikasi untuk menyinkronkan ulang.');
        }
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    if (user?.id && isSupabaseConfigured) {
      previousLocalNotificationIds.current = null;
      return;
    }
    const currentIds = new Set(notifications.map((notification) => notification.id));
    if (previousLocalNotificationIds.current === null) {
      previousLocalNotificationIds.current = currentIds;
      return;
    }
    const added = notifications.filter((notification) => !previousLocalNotificationIds.current?.has(notification.id));
    previousLocalNotificationIds.current = currentIds;
    if (added.length === 0) return;

    const latest = added[0];
    setSelectedNotification(latest);
  }, [notifications, user?.id]);

  useEffect(() => {
    if (!selectedNotification) return;
    const timer = window.setTimeout(() => setSelectedNotification(null), 8000);
    return () => window.clearTimeout(timer);
  }, [selectedNotification]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!searchContainer.current?.contains(event.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const markAllRead = async () => {
    if (historyAvailable && user?.id) {
      try {
        const readAt = new Date().toISOString();
        const { error } = await supabase.from('notifications')
          .update({ read_at: readAt })
          .eq('user_id', user.id)
          .is('read_at', null);
        if (error) throw error;
        setNotificationHistory((current) => current.map((notification) => ({
          ...notification,
          readAt: notification.readAt || readAt,
        })));
      } catch (error) {
        console.error('Failed to mark notifications as read.', error);
        setNotificationError('Status baca notifikasi gagal disimpan.');
      }
      return;
    }

    const nextReadIds = [...new Set([...readIds, ...notificationList.map((notification) => notification.id)])];
    setReadIds(nextReadIds);
    try {
      localStorage.setItem(readNotificationsKey, JSON.stringify(nextReadIds));
    } catch (error) {
      console.error('Failed to persist notification read state.', error);
    }
  };

  const handleNotificationClick = async (notification: WorkspaceNotification) => {
    if (historyAvailable && user?.id && !notification.readAt) {
      try {
        const readAt = new Date().toISOString();
        const { error } = await supabase.from('notifications')
          .update({ read_at: readAt })
          .eq('user_id', user.id)
          .eq('source_key', notification.id);
        if (error) throw error;
        setNotificationHistory((current) => current.map((item) => (
          item.id === notification.id ? { ...item, readAt } : item
        )));
      } catch (error) {
        console.error('Failed to mark notification as read.', error);
        setNotificationError('Status baca notifikasi gagal disimpan.');
      }
    } else if (!historyAvailable && !readIds.includes(notification.id)) {
      const nextReadIds = [...readIds, notification.id];
      setReadIds(nextReadIds);
      try {
        localStorage.setItem(readNotificationsKey, JSON.stringify(nextReadIds));
      } catch (error) {
        console.error('Failed to persist notification read state.', error);
      }
    }
    setNotificationsOpen(false);
    onSelectNotification?.(notification);
  };

  return (
    <header className="sticky top-0 z-30 flex min-h-[60px] flex-wrap border-b border-slate-200 bg-white font-['Plus_Jakarta_Sans',sans-serif] md:flex-nowrap">
      <div className="flex h-[52px] w-full shrink-0 items-center border-b border-slate-200 px-3 md:h-auto md:w-[240px] md:border-b-0 md:border-r">
        <div className="flex items-center gap-2">
          <img src={hopelmarSymbol} alt="" className="h-9 w-9 shrink-0 object-contain" />
          <div className="min-w-0">
            <p className="whitespace-nowrap text-[12px] font-extrabold leading-tight tracking-tight text-slate-900">PT Hopelmar International</p>
            <p className="mt-0.5 whitespace-nowrap text-[8px] leading-tight text-slate-600">Freight Forwarding &amp; Logistics</p>
          </div>
        </div>
      </div>

      <div className="flex min-h-[52px] w-full min-w-0 flex-1 items-center justify-between gap-2 px-3 sm:px-4 md:w-auto md:gap-4 md:px-6">
        {/* Left Breadcrumb */}
        <div className="flex min-w-0 shrink items-center gap-1.5 truncate text-[11px] md:shrink-0 md:text-xs">
          {breadcrumb.map((crumb, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <span className="text-slate-400">/</span>}
              <span
                onClick={idx === 0 && onNavigateHome ? onNavigateHome : undefined}
                className={`truncate ${
                  idx === breadcrumb.length - 1
                    ? 'font-bold text-slate-800'
                    : 'text-slate-500 font-medium cursor-pointer hover:text-slate-800'
                }`}
              >
                {crumb}
              </span>
            </React.Fragment>
          ))}
        </div>

        {/* Center Search Input */}
        <div
          ref={searchContainer}
          className={`${searchOpen ? 'block' : 'hidden'} absolute left-3 right-3 top-full z-40 md:relative md:left-auto md:right-auto md:top-auto md:mx-2 md:block md:min-w-0 md:max-w-md md:flex-1`}
        >
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3" />
            <input
              ref={searchInput}
              type="text"
              placeholder="Search Job, BL, Quotation, Client..."
              value={searchValue}
              onFocus={() => setSearchOpen(true)}
              onChange={(event) => {
                onSearchChange?.(event.target.value);
                setSearchOpen(true);
              }}
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder-slate-400 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-red-600 focus:border-red-600 transition"
            />
          </div>
          {searchOpen && searchValue.trim() && (
            <div className="absolute left-0 right-0 top-full z-50 mt-2 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
              {searchResults.length ? searchResults.map((result) => (
                <button
                  type="button"
                  key={result.id}
                  onClick={() => {
                    onSelectSearchResult?.(result);
                    setSearchOpen(false);
                    onSearchChange?.('');
                  }}
                  className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="block text-xs font-bold text-slate-800">{result.label}</span>
                  <span className="mt-0.5 block text-[10px] text-slate-500">{result.detail}</span>
                </button>
              )) : <p className="p-3 text-xs text-slate-500">Tidak ada hasil yang cocok.</p>}
            </div>
          )}
        </div>

        {/* Right User & Actions */}
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            title="Search"
            aria-label="Cari"
            aria-expanded={searchOpen}
            onClick={() => {
              const willOpen = !searchOpen;
              setSearchOpen(willOpen);
              setNotificationsOpen(false);
              setHelpOpen(false);
              if (willOpen) window.setTimeout(() => searchInput.current?.focus(), 0);
            }}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 md:hidden"
          >
            <Search className="h-4 w-4" />
          </button>
          {onNewQuotation && (
            <button
              type="button"
              title="New Quotation"
              aria-label="Buat quotation baru"
              onClick={onNewQuotation}
              className="flex items-center gap-1.5 rounded-lg bg-[#b91c1c] px-2 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#991b1b] sm:px-3"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">New Quotation</span>
            </button>
          )}

          <div className="h-4 w-px bg-slate-200 mx-1 hidden sm:block"></div>

          {/* Notifications */}
          <div className="relative">
            <button
              type="button"
              title="Notifications"
              aria-label={`Notifikasi, ${unreadCount} belum dibaca`}
              aria-expanded={notificationsOpen}
              onClick={() => {
                setNotificationsOpen(!notificationsOpen);
                setHelpOpen(false);
              }}
              className="relative rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[9px] font-bold leading-4 text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </button>
            {notificationsOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[min(90vw,360px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <div><p className="text-sm font-bold text-slate-900">Notifikasi</p><p className="text-[10px] text-slate-500">{notificationList.length} notifikasi tersimpan</p></div>
                  <button type="button" onClick={() => void markAllRead()} className="text-[10px] font-bold text-blue-700 hover:text-blue-900">Tandai dibaca</button>
                </div>
                <div className="max-h-80 overflow-y-auto p-2">
                  {notificationList.length ? notificationList.map((notification) => (
                    <button type="button" key={notification.id} onClick={() => void handleNotificationClick(notification)} className={`mb-1 block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-50 ${!isRead(notification) ? 'bg-blue-50/70' : ''}`}>
                      <span className="flex items-start gap-2">
                        {!isRead(notification) && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-blue-600" />}
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-slate-800">{notification.title}</span>
                          <span className="mt-1 block text-[10px] leading-relaxed text-slate-600">{notification.message}</span>
                          {notification.createdAt && <span className="mt-1 block text-[9px] text-slate-400">{new Date(notification.createdAt).toLocaleString('id-ID')}</span>}
                          <span className="mt-1 block text-[10px] font-bold text-blue-700">Buka daftar terkait</span>
                        </span>
                      </span>
                    </button>
                  )) : <p className="p-5 text-center text-xs text-slate-500">Belum ada notifikasi.</p>}
                </div>
                {notificationError && (
                  <p role="status" className="border-t border-slate-100 p-3 text-center text-[10px] text-red-600">
                    {notificationError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Help */}
          <div className="relative">
            <button
              type="button"
              title="Help & Guidelines"
              aria-label="Bantuan dan panduan"
              aria-expanded={helpOpen}
              onClick={() => {
                setHelpOpen(!helpOpen);
                setNotificationsOpen(false);
              }}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            {helpOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[min(90vw,330px)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-sm font-bold text-slate-900">Bantuan & panduan</p><p className="mt-1 text-[10px] text-slate-500">Panduan singkat penggunaan Hopelmar Job Tracker.</p></div>
                  <button type="button" aria-label="Tutup panduan" onClick={() => setHelpOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
                </div>
                <ol className="mt-3 space-y-2 text-[11px] leading-relaxed text-slate-600">
                  <li><strong className="text-slate-800">Pencarian:</strong> cari nomor job, BL/AWB, quotation, atau nama customer melalui kotak pencarian.</li>
                  <li><strong className="text-slate-800">Notifikasi:</strong> lonceng menampilkan hal yang perlu ditindaklanjuti pada alur kerja Anda.</li>
                  <li><strong className="text-slate-800">Dokumen legalitas:</strong> buka Master Customer, pilih Dokumen legalitas, lalu unggah file. Dokumen digunakan kembali untuk order berikutnya.</li>
                </ol>
              </div>
            )}
          </div>

          {/* User Card */}
          <div className="flex items-center gap-2 pl-2">
            <div className="w-7 h-7 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-xs text-slate-800">
              {user?.avatarChar || 'F'}
            </div>
            <div className="hidden sm:block text-left leading-tight">
              <div className="text-xs font-bold text-slate-800">{user?.fullName || 'Farah'}</div>
              <div className="text-[10px] text-slate-400 font-medium">{user?.title || 'Sales'}</div>
            </div>
          </div>
        </div>
      </div>
      {selectedNotification && (
        <div role="status" className="fixed right-4 top-[72px] z-[70] w-[min(90vw,380px)] rounded-xl border border-blue-200 bg-white p-4 shadow-2xl">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 rounded-full bg-blue-100 p-1.5"><Bell className="h-4 w-4 text-blue-700" /></span>
            <div className="min-w-0 flex-1"><p className="text-xs font-bold text-slate-900">{selectedNotification.title}</p><p className="mt-1 text-[11px] leading-relaxed text-slate-600">{selectedNotification.message}</p><button type="button" onClick={() => handleNotificationClick(selectedNotification)} className="mt-2 text-[10px] font-bold text-blue-700 hover:text-blue-900">Buka sekarang</button></div>
            <button type="button" aria-label="Tutup notifikasi" onClick={() => setSelectedNotification(null)} className="text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </header>
  );
};
