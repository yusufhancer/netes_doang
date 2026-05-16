# SIHADIR Frontend + Backend Connection

Ini menambahkan backend Express untuk menghubungkan frontend HTML ke database MySQL/MariaDB.

## Langkah install

1. Copy `.env.example` ke `.env` dan sesuaikan konfigurasi database.
2. Import `schema_presensi2.0.sql` ke database MySQL/MariaDB.
3. Jalankan:

```powershell
npm install
npm start
```

4. Buka browser:

```text
http://localhost:3000/login.html
```

## Endpoint utama

- `POST /api/register` — registrasi siswa
- `POST /api/login` — login pelajar/guru/ketua kelas
- `POST /api/attendance` — submit absensi
- `GET /api/logout` — logout

## Catatan

- Backend menggunakan session cookie, jadi jalankan halaman dari server (`http://localhost:3000`), jangan langsung buka file HTML.
- `schema_presensi2.0.sql` berisi struktur database. Pastikan database `db_presensi` sudah di-import sebelum menjalankan server.
