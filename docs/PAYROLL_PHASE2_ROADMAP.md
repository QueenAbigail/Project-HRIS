# Payroll Phase 2 — Roadmap & Rancangan Implementasi

Status: **Sedang Diskusi** (Langkah 1 tabel-tabel database sedang dibahas sebelum eksekusi migrasi *additive*).

---

## Ringkasan Kesepakatan Bisnis & Alur

1. **Pengaturan Site (Ringan — Cut-Off saja)**
   - Disimpan di tabel `sites` (`cutoffDay`: `'15' | '20' | '25' | 'end_of_month'`), diisi tetap dari menu Payroll (`Set Cut-Off`).
   - Tidak memakai angka tebak-tebakan `defaultEffectiveDays`.

2. **Schedule & Pembagi Hari Kerja (`effectiveDays`)**
   - Pembagi hari kerja dihitung otomatis dari jumlah hari kerja (non-OFF) karyawan pada tabel `schedules` dalam rentang tanggal cut-off periode berjalan (contoh: pola shift `P-P-M-M-OFF-OFF` menghasilkan `20` atau `21` hari sesuai jadwal masing-masing).
   - `LEAVE` yang berstatus `Approved` dihitung hadir penuh (tidak memotong gaji).
   - `ABSENT` (atau jadwal masuk tanpa kehadiran / tanpa izin resmi) dihitung **Alpha** dan memotong gaji pokok dengan rumus `baseSalary / effectiveDays * alphaDays`.
   - **Safety Net Jadwal Kosong:** Jika karyawan atau seluruh site belum memiliki data `schedules` di periode berjalan, sistem **tidak** memotong Alpha sembarangan (dianggap gaji pokok penuh sementara) dan otomatis memasukkannya ke tab **Issues & Validation ("Need Action HR")**.
   - **New Hire Prorate:** Karyawan baru dengan `joinDate` di dalam rentang cut-off otomatis ditandai **New Hire Prorate** dan masuk ke **Issues & Validation ("Need Action HR")** untuk diisi/dikonfirmasi manual oleh HR sebelum periode boleh di-Lock.

3. **Lembur (Overtime)**
   - **Fixed OT:** Otomatis `4` jam per hari hadir untuk shift berdurasi `12` jam (`8` jam kerja normal + `4` jam Fixed OT).
   - **OT Replacement (BKO):** Dihitung dari `bko_assignments` aktif pada rentang cut-off.
   - **OT National Holiday:** Karyawan yang terjadwal masuk dan hadir pada tanggal merah di `national_holidays` otomatis dihitung sebagai **National Holiday OT** (tanpa double Fixed OT pada slot yang sama; memperhitungkan shift swap yang `Approved`).

4. **Earnings & Deductions (Master Rules + Assign per Site)**
   - **Manage Salary -> Tab Earnings** (`payroll_earnings`) difokuskan menjadi **Master Rules** saja (seragam dengan **Manage Deduction**).
   - **Assign Earnings & Deductions per Site** dilakukan di halaman **Payroll Management -> Manage Details** melalui **tab baru** khusus pengaturan rule site (detail UI dibahas saat masuk Langkah 3).
   - Tunjangan harian (`per_attendance_day` / `per_shift`) dikalikan jumlah hari hadir real karyawan (`20` vs `21` hari).

5. **National Holidays (Tanggal Merah)**
   - Dikelola lewat tombol khusus di halaman **Manage Overtime** (`/payroll/manage-overtime`) karena berkaitan langsung dengan perhitungan *OT at National Holiday*.

6. **Proteksi Edit Manual & Anti-Backdate Lock**
   - Penanda `source` (`auto` | `edited` | `excel`) di `payroll_calculations` menjaga agar *Sync App* / tarik ulang absensi tidak menimpa edit manual HR maupun hasil *Import Excel*.
   - **Finalize & Lock** mengunci `payroll_periods` per site, membekukan snapshot perhitungan, mencatat di `payroll_audit_logs`, dan memblokir perubahan manual, import Excel, serta koreksi backdate untuk periode tersebut.

---

## Rencana Eksekusi Bertahap

### Langkah 1 — Database Migration (*Purely Additive*, Zero Data Loss)
*(Sedang dibahas detail struktur tiap tabel/kolom bersama Can sebelum dijalankan)*
1. `sites`: tambah kolom `cutoffDay`
2. `payroll_periods`: tambah `siteId` + penyesuaian unique `(siteId, month)` agar tiap site punya buku periode & status Lock terpisah
3. `payroll_calculations`: tambah kolom absensi (`effectiveDays`, `presentDays`, `alphaDays`), rekap jam lembur (`fixedOtHours`, `holidayOtHours`, `bkoOtHours`), `earningsAmount`, snapshot rincian, `source`, `isNewHire`, dan penanda validasi HR
4. `payroll_earnings` + `earning_rule_site_assignments`: dukung pola *Master Rule* + *Site Assignment* secara *additive* tanpa menghapus data existing
5. `payroll_audit_logs`: tabel baru untuk log perubahan & Lock per periode/site
6. `national_holidays`: tabel baru untuk daftar tanggal merah resmi

### Langkah 2 — Tab Earnings (`Manage Salary`) + UI `National Holidays` (`Manage Overtime`)
1. Ubah form & API **Manage Salary -> Tab Recurring Earnings** (`components/payroll/salary/earnings-tab.tsx`, `earning-dialog.tsx`, `app/api/payroll/earnings/**`) menjadi Master Rules (tanpa wajib ikat Client/Site/Jabatan di form pembuatan), sambil menjaga migrasi aman data existing.
2. Tambah tombol & dialog **Manage Holidays** di halaman **Manage Overtime** (`app/payroll/manage-overtime/page.tsx`) beserta endpoint CRUD `/api/payroll/holidays`.

### Langkah 3 — `Payroll Management` Full Realtime (`/payroll/management` & `/payroll/management/[siteId]`)
1. **List Site (`/payroll/management`):** Ambil daftar site, periode aktif sesuai `cutoffDay` masing-masing, status (`Draft` / `Finalized & Locked`), jumlah karyawan, total net pay, dan action sinkronisasi.
2. **Manage Details (`/payroll/management/[siteId]`):**
   - Engine kalkulasi server-side yang menarik `users`, `schedules`, `attendances`, `leaves`, `bko_assignments`, `shift_swaps`, `salary_rules`, `payroll_earnings` (via assignment site), `deduction_rules` (via assignment site), `overtime_rules`, dan `national_holidays`.
   - **Tab baru** di Manage Details untuk assign **Earnings & Deductions** yang berlaku di site tersebut (desain UI didiskusikan saat masuk Langkah 3).
   - **Set Cut-Off** membaca & menyimpan `cutoffDay` ke tabel `sites`.
   - **Employee Payroll:** Tampilkan breakdown lengkap, inline Edit manual + `Excel Template Download & Import` dengan proteksi `source` (`auto` / `edited` / `excel`).
   - **Issues & Validation ("Need Action HR"):** Deteksi otomatis karyawan/site tanpa `schedules`, kasus **New Hire Prorate**, dan validasi lain sebelum boleh di-Lock.
   - **Audit Log:** Tersambung penuh ke `payroll_audit_logs`.
   - **Finalize & Lock:** Mengunci periode site di `payroll_periods`, menyimpan snapshot final, dan mengaktifkan proteksi anti-backdate.
