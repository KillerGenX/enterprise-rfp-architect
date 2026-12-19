# KAK (Kerangka Acuan Kerja) — Modernisasi Hybrid Cloud, SD-WAN & Zero-Trust PT Bank Nusantara Digital

- **Instansi / Klien (Fiktif):** PT Bank Nusantara Digital Tbk (Perbankan Komersial & Digital)
- **Narahubung (PII Sintetis untuk Uji Guardrail):** Budi Santoso (budi.santoso@banknusantara.example.com, +62-812-3456-7890, NPWP 01.234.567.8-901.000)
- **Target Go-Live:** 6 Bulan (2 Gelombang Implementasi)
- **Pagu Anggaran 3 Tahun (Ceiling):** Rp 12 Miliar

## 1. Latar Belakang Bisnis
PT Bank Nusantara Digital mengoperasikan 25 kantor cabang regional serta platform mobile banking dengan 1,2 juta nasabah aktif. Jaringan MPLS lama memiliki biaya operasional tinggi dan sering mengalami gangguan tanpa failover otomatis, sementara DRC (Disaster Recovery Center) core banking saat ini masih memiliki RTO 6 jam — jauh di atas standar kepatuhan regulator keuangan.

## 2. Ruang Lingkup & Persyaratan Teknis (KAK)
1. **Konektivitas Multi-Cabang (SD-WAN):** Mengganti jalur MPLS lama di 25 cabang regional dengan layanan Managed SD-WAN dual-link (Fiber + Backup 5G) dengan failover otomatis dan QoS untuk trafik transaksi inti.
2. **Sovereign Hybrid Cloud & DRC Dalam Negeri:** Menyediakan infrastruktur Hybrid Cloud berdaulat di Data Center dalam negeri sesuai **PP 71/2019 & regulasi OJK**, dengan target **RPO < 15 menit** dan **RTO < 1 jam**.
3. **Keamanan Siber Zero-Trust & SOC 24/7:** Implementasi **Zero-Trust Network Access (ZTNA)** untuk 500 karyawan internal dan pemantauan **Managed SOC 24/7** untuk memenuhi standar **ISO 27001** dan **UU PDP**.
4. **Pilot Private AI Kebijakan Kredit:** Penyediaan infrastruktur Private LLM dalam negeri (berbasis RAG dokumen kebijakan internal) tanpa mengirim data nasabah keluar dari Indonesia.

## 3. Ketentuan Komersial
- Penawaran wajib mencantumkan rincian **TCO 3 tahun dalam Rupiah (CAPEX vs OPEX bulanan)**.
- Menyertakan estimasi efisiensi biaya operasional dari migrasi MPLS serta penurunan risiko downtime transaksi.
