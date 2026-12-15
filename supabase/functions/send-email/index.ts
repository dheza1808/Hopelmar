import { createClient } from 'npm:@supabase/supabase-js@2';

interface NotificationWebhookPayload {
  type?: string;
  table?: string;
  record?: {
    id?: unknown;
    user_id?: unknown;
    title?: unknown;
    message?: unknown;
  };
}

const htmlEscapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => htmlEscapes[character] || character);

const translateNotification = (title: string, message: string) => {
  const translatedTitles: Record<string, string> = {
    'Quotation siap diproses': 'Penawaran siap diproses',
    'Job baru menunggu Exim': 'Pekerjaan baru menunggu tim Exim',
    'Job perlu tindak lanjut Support': 'Pekerjaan perlu ditindaklanjuti tim Support',
    'Job siap dibuatkan invoice': 'Pekerjaan siap dibuatkan faktur',
    'Invoice baru masuk': 'Faktur baru masuk',
  };
  const translatedMessages: Array<[RegExp, string]> = [
    [/ siap dibuatkan Job Order\.$/, ' siap dibuatkan Perintah Kerja (Job Order).'],
    [/ perlu dilengkapi dokumen dan Incoterm\.$/, ' perlu dilengkapi dokumen dan ketentuan Incoterms.'],
    [/ menunggu keputusan atau input biaya tambahan\.$/, ' menunggu keputusan atau pencatatan biaya tambahan.'],
    [/ menunggu invoice\.$/, ' menunggu pembuatan faktur.'],
  ];

  const translatedMessage = translatedMessages.reduce(
    (currentMessage, [pattern, replacement]) => currentMessage.replace(pattern, replacement),
    message,
  );
  return {
    title: translatedTitles[title] || title,
    message: translatedMessage,
  };
};

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }

  const expectedSecret = Deno.env.get('NOTIFICATION_WEBHOOK_SECRET');
  if (!expectedSecret || request.headers.get('x-notification-secret') !== expectedSecret) {
    return Response.json({ error: 'Unauthorized webhook.' }, { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const emailFrom = Deno.env.get('EMAIL_FROM');
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !emailFrom) {
    return Response.json({ error: 'Email notification server secrets are not configured.' }, { status: 500 });
  }

  try {
    const payload = await request.json() as NotificationWebhookPayload;
    const record = payload.record;
    if (
      payload.type !== 'INSERT'
      || payload.table !== 'notifications'
      || typeof record?.id !== 'string'
      || typeof record?.user_id !== 'string'
      || typeof record.title !== 'string'
      || typeof record.message !== 'string'
      || record.id.length > 100
      || record.title.length > 200
      || record.message.length > 5000
    ) {
      return Response.json({ error: 'Invalid notification webhook payload.' }, { status: 400 });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('email')
      .eq('id', record.user_id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.email) {
      return Response.json({ error: 'Notification recipient email was not found.' }, { status: 404 });
    }

    const translated = translateNotification(record.title, record.message);
    const title = translated.title.replace(/[\r\n]+/g, ' ').trim();
    const message = translated.message;
    const text = `${title}\n\n${message}\n\nSilakan buka Hopelmar melalui laptop/PC untuk menindaklanjuti. Email ini hanya pemberitahuan; pekerjaan tetap dilakukan di aplikasi.`;
    const html = `<div style="font-family:Arial,sans-serif;color:#172033;line-height:1.6"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p><p>Silakan buka Hopelmar melalui laptop/PC untuk menindaklanjuti. Email ini hanya pemberitahuan; pekerjaan tetap dilakukan di aplikasi.</p></div>`;

    const emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': record.id,
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [profile.email],
        subject: title,
        text,
        html,
      }),
    });
    if (!emailResponse.ok) {
      console.error(`Resend email delivery failed with status ${emailResponse.status}.`);
      return Response.json({ error: 'Email notification could not be sent.' }, { status: 502 });
    }

    return Response.json({ sent: true });
  } catch (error) {
    console.error('Email notification webhook failed.', error);
    return Response.json({ error: 'Email notification could not be sent.' }, { status: 500 });
  }
});
