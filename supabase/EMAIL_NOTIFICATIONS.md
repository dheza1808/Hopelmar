# Panduan Mengaktifkan Notifikasi Email ke HP

Dengan pengaturan ini, setiap notifikasi workflow dikirim ke alamat email penerima. HP menampilkan pemberitahuan dari aplikasi email. Email hanya untuk memberi tahu; pekerjaan tetap dilakukan melalui Hopelmar di laptop/PC.

## 1. Siapkan Resend

1. Buat akun di Resend.
2. Tambahkan dan verifikasi domain email yang akan dipakai sebagai alamat pengirim. Ikuti petunjuk Resend untuk menambahkan catatan DNS domain. Domain harus berstatus terverifikasi sebelum email produksi dapat dikirim.
3. Buat API key di Resend dan simpan dengan aman. Jangan masukkan API key ke kode frontend, `.env` yang dikirim ke browser, atau repository.
4. Tentukan alamat pengirim dari domain yang sudah diverifikasi, misalnya `notifications@domain-perusahaan.com`.

## 2. Hubungkan Supabase CLI ke proyek

Jalankan PowerShell dari folder utama proyek Hopelmar. Pastikan Supabase CLI sudah terpasang, lalu masuk dan hubungkan CLI ke proyek Supabase:

```powershell
supabase login
supabase link --project-ref kode-project-anda
```

Ganti `kode-project-anda` dengan **Project Ref** yang dapat dilihat di Supabase Dashboard pada **Project Settings > General**.

## 3. Simpan secret dan deploy fungsi email

Jalankan perintah berikut di PowerShell yang sama. Ganti API key dan alamat pengirim contoh dengan nilai sebenarnya:

```powershell
$webhookSecret = [guid]::NewGuid().ToString('N')
Write-Output $webhookSecret
supabase secrets set RESEND_API_KEY=re_ganti_dengan_api_key "EMAIL_FROM=Hopelmar <notifications@domain-perusahaan.com>" "NOTIFICATION_WEBHOOK_SECRET=$webhookSecret"
supabase functions deploy send-email
```

Simpan nilai webhook secret yang ditampilkan. Nilai ini diperlukan saat membuat webhook. Jangan bagikan atau masukkan secret ke aplikasi frontend.

## 4. Buat Database Webhook di Supabase

Di Supabase Dashboard, buka **Database > Webhooks**, lalu buat webhook baru dengan pengaturan berikut:

- Nama: `hopelmar-email-notifications`
- Tabel: `public.notifications`
- Peristiwa: `INSERT`
- Metode: `POST`
- URL: `https://kode-project-anda.supabase.co/functions/v1/send-email`
- Header:
  - Nama: `x-notification-secret`
  - Nilai: webhook secret yang dibuat pada langkah 3

Ganti `kode-project-anda` di URL dengan Project Ref Supabase yang sama. Pastikan nilai header sama persis dengan webhook secret. Simpan webhook setelah semua kolom terisi.

## 5. Pastikan email pengguna dan notifikasi HP siap

1. Pastikan alamat email setiap pengguna di `public.profiles.email` benar dan dapat menerima email.
2. Di HP pengguna, masuk ke aplikasi email dengan akun tersebut.
3. Aktifkan izin notifikasi untuk aplikasi email di pengaturan HP. Pengaturan ini yang membuat email baru muncul sebagai pemberitahuan di HP.
4. Deploy versi web Hopelmar terbaru agar tampilan pengaturan notifikasi di HP menunjukkan alamat email penerima. API key Resend tetap hanya disimpan di Supabase.

## 6. Kirim email percobaan

Di Supabase Dashboard, buka **SQL Editor** dan jalankan kueri berikut. Ganti alamat email contoh dengan alamat pengguna yang ingin dites:

```sql
INSERT INTO public.notifications (user_id, source_key, title, message, target_tab)
SELECT
  id,
  'email-test-' || uuid_generate_v4()::text,
  'Tes notifikasi Hopelmar',
  'Ini email percobaan. Untuk menindaklanjuti, buka Hopelmar melalui laptop atau PC.',
  'dashboard'
FROM public.profiles
WHERE email = 'email-anda@contoh.com';
```

Kueri ini menambahkan notifikasi percobaan ke riwayat aplikasi sekaligus memicu pengiriman email. Tunggu sebentar, lalu periksa kotak masuk dan folder spam di HP. Pastikan kueri menemukan satu pengguna; jika tidak ada baris yang ditambahkan, periksa kembali alamat email di `profiles.email`.

## Jika email belum masuk

Periksa hal-hal berikut:

1. Domain pengirim di Resend sudah terverifikasi dan DNS sudah dikonfigurasi.
2. `RESEND_API_KEY`, `EMAIL_FROM`, dan `NOTIFICATION_WEBHOOK_SECRET` sudah tersimpan di Supabase.
3. Fungsi `send-email` berhasil dideploy dan Database Webhook aktif dengan alamat serta secret yang benar.
4. Alamat email penerima di `profiles.email` benar.
5. Periksa log fungsi `send-email` di Supabase Dashboard dan riwayat pengiriman di Resend.
6. Periksa folder spam dan izin notifikasi aplikasi email di HP.

## Push browser desktop yang sudah ada

Jika sebelumnya sudah menggunakan `send-push`, deploy ulang fungsi tersebut agar push browser hanya dikirim ke perangkat desktop:

```powershell
supabase functions deploy send-push
```

Jangan hapus webhook `send-push` atau VAPID secret yang sudah ada jika push browser desktop masih diperlukan. Pemberitahuan workflow ke HP dikirim melalui webhook email.

## Alur notifikasi

Saat perubahan alur kerja menghasilkan notifikasi, penerima mendapat email berbahasa Indonesia dan catatan di riwayat notifikasi Hopelmar. Pengirim harus membuka aplikasi web untuk menyimpan perubahan. Penerima tidak perlu membuka Hopelmar untuk menerima email, tetapi tindak lanjut pekerjaan tetap dilakukan melalui laptop/PC.
