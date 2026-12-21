import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/platform/legal-page";

// Versi lengkap dari ringkasan S&K yang disetujui tenant di aplikasi
// (backend bookinajapay.Terms, versi 2026-12-v2). Ubah keduanya bersamaan.
export const metadata: Metadata = {
  title: "Syarat & Ketentuan Bookinaja Pay (QRIS Otomatis)",
  description:
    "Syarat dan ketentuan layanan Bookinaja Pay: penerimaan pembayaran QRIS otomatis, biaya, pencairan otomatis H+1 atau tarik kapan saja, refund, dan penangguhan.",
  alternates: { canonical: "/terms/bookinaja-pay" },
};

const sections: LegalSection[] = [
  {
    title: "Tentang Layanan",
    body: [
      "Bookinaja Pay adalah layanan penerimaan pembayaran QRIS otomatis untuk bisnis (\"tenant\") yang memakai Bookinaja. Pelanggan membayar dengan memindai QR yang dibuat untuk setiap tagihan, dan status pembayaran tercatat otomatis tanpa pengecekan manual.",
      "Ketentuan ini melengkapi Syarat & Ketentuan umum Bookinaja. Dengan mendaftar dan menyetujui di aplikasi, tenant terikat pada ketentuan ini.",
    ],
  },
  {
    title: "Pendaftaran & Verifikasi",
    body: [
      "Tenant wajib mengisi data pemilik dan tujuan pencairan (rekening bank atau e-wallet) yang benar dan atas nama yang sah. Layanan baru aktif setelah data diverifikasi tim Bookinaja.",
    ],
    bullets: [
      "Bookinaja dapat meminta data tambahan atau menolak pendaftaran bila data tidak dapat diverifikasi.",
      "Setiap perubahan tujuan pencairan diperiksa ulang tim Bookinaja sebelum pencairan berikutnya.",
    ],
  },
  {
    title: "Alur Dana",
    body: [
      "Pembayaran pelanggan lewat Bookinaja Pay diterima di rekening Bookinaja, lalu langsung dicatat sebagai saldo milik tenant. Saldo tersebut adalah hak tenant dan dicairkan sesuai jadwal pencairan.",
    ],
  },
  {
    title: "Kode Verifikasi",
    body: [
      "Agar setiap pembayaran dapat dikenali otomatis, nominal QR ditambah kode verifikasi Rp1 sampai Rp999 yang ditampilkan jelas kepada pelanggan sebelum membayar.",
      "Kode verifikasi dibayar pelanggan, tidak menjadi bagian dari penjualan maupun saldo tenant, dan merupakan bagian dari biaya layanan yang diterima Bookinaja.",
    ],
  },
  {
    title: "Biaya",
    body: [
      "Biaya layanan sebesar 0,7% dari nilai tagihan untuk setiap transaksi yang lunas, dipotong otomatis sebelum dicatat ke saldo. Tidak ada biaya pendaftaran, bulanan, atau pencairan.",
      "Perubahan besaran biaya akan diberitahukan terlebih dahulu dan hanya berlaku untuk transaksi sesudah tanggal berlaku.",
    ],
  },
  {
    title: "Pencairan",
    body: [
      "Pencairan otomatis H+1 (sehari setelah transaksi): seluruh transaksi lunas pada suatu hari dicairkan ke tujuan pencairan tenant pada hari berikutnya, paling lambat pukul 12.00 WIB.",
      "Tenant juga dapat menarik saldo kapan saja, termasuk transaksi pada hari yang sama, dengan nominal yang ditentukan sendiri. Penarikan diproses tim Bookinaja secepatnya, tanpa biaya. Selama satu penarikan masih diproses, penarikan berikutnya belum dapat diajukan.",
      "Nominal minimal pencairan, baik otomatis maupun penarikan, adalah Rp10.000. Saldo di bawah nominal tersebut tetap menjadi hak tenant dan ikut dicairkan pada pencairan berikutnya setelah terkumpul.",
      "Bukti transfer setiap pencairan dapat dilihat tenant di riwayat pencairan menu Bookinaja Pay.",
      "Keterlambatan dapat terjadi karena gangguan bank, e-wallet, atau jaringan pembayaran, maupun hari libur bank. Bookinaja akan memproses pencairan secepatnya setelah gangguan selesai.",
    ],
  },
  {
    title: "Pembatalan & Refund",
    body: [
      "Pembatalan atau pengembalian dana kepada pelanggan dilakukan langsung oleh tenant (tunai atau transfer) dan dicatat melalui detail pesanan di Bookinaja. Biaya layanan atas transaksi yang dikembalikan tidak dapat dikembalikan.",
    ],
  },
  {
    title: "Penahanan & Penangguhan",
    body: [
      "Bookinaja dapat menahan pencairan atau menangguhkan layanan bila terdapat indikasi penipuan, penyalahgunaan, transaksi tidak wajar, atau sengketa pembayaran, sampai pemeriksaan selesai.",
      "Bookinaja dapat menghentikan sementara penerimaan pembayaran baru (misalnya untuk pemeliharaan atau gangguan mitra pembayaran). Dalam kondisi ini saldo, pencairan, dan riwayat transaksi tenant tetap berjalan seperti biasa.",
    ],
  },
  {
    title: "Kewajiban Tenant",
    body: [
      "Tenant hanya boleh memakai Bookinaja Pay untuk transaksi penjualan barang atau jasa yang sah milik usahanya sendiri.",
    ],
    bullets: [
      "Dilarang memakai layanan untuk transaksi fiktif, tarik tunai, pinjaman, judi, atau aktivitas yang melanggar hukum.",
      "Tenant bertanggung jawab atas barang/jasa yang dijual dan penyelesaian keluhan pelanggan.",
    ],
  },
  {
    title: "Perubahan Ketentuan",
    body: [
      "Bookinaja dapat memperbarui ketentuan ini. Perubahan material akan diberitahukan melalui aplikasi, dan tenant diminta menyetujui versi terbaru sebelum melanjutkan pemakaian.",
    ],
  },
  {
    title: "Hubungi Kami",
    body: ["Pertanyaan seputar Bookinaja Pay dapat dikirim ke support@bookinaja.com."],
  },
];

export default function BookinajaPayTermsPage() {
  return (
    <LegalPage
      eyebrow="Bookinaja Pay"
      title="Syarat & Ketentuan Bookinaja Pay"
      subtitle="Ketentuan penerimaan pembayaran QRIS otomatis untuk bisnis yang memakai Bookinaja."
      effectiveDate="21 Desember 2026"
      introTitle="Pembayaran otomatis, aturan yang jelas."
      introBody="Halaman ini menjelaskan bagaimana dana pelanggan diterima, berapa biayanya, kapan dicairkan, dan apa yang terjadi saat ada refund atau masalah."
      sections={sections}
    />
  );
}
