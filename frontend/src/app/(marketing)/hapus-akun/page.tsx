import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/platform/legal-page";

export const metadata: Metadata = {
  title: "Hapus Akun — Bookinaja",
  description:
    "Cara menghapus akun Bookinaja beserta data terkait, langkah dari dalam aplikasi maupun lewat permintaan email, serta data yang dihapus dan disimpan.",
  alternates: { canonical: "/hapus-akun" },
};

const sections: LegalSection[] = [
  {
    title: "Menghapus Akun dari Dalam Aplikasi",
    body: [
      "Kamu dapat menghapus akun Bookinaja kapan saja langsung dari aplikasi. Penghapusan bersifat permanen dan tidak dapat dibatalkan.",
    ],
    bullets: [
      "Akun Pelanggan: buka aplikasi Bookinaja → menu Profil/Akun → Hapus akun, lalu ikuti konfirmasi.",
      "Akun Bisnis/Tenant (Owner): buka Pengaturan Akun Owner → Hapus akun, masukkan konfirmasi (dan password bila diminta).",
    ],
  },
  {
    title: "Menghapus Akun Tanpa Aplikasi",
    body: [
      "Jika kamu sudah menghapus aplikasi atau tidak bisa mengaksesnya, kirim permintaan penghapusan ke support@bookinaja.com dari alamat email atau dengan menyebutkan nomor WhatsApp yang terdaftar pada akun kamu.",
      "Kami akan memverifikasi identitas pemilik akun sebelum memproses permintaan, dan menyelesaikan penghapusan dalam waktu wajar setelah verifikasi.",
    ],
  },
  {
    title: "Data yang Dihapus",
    body: [
      "Saat akun dihapus, data identitas pribadi yang membuat akun dapat dikenali akan dihapus atau dilepaskan sehingga tidak lagi tertaut ke kamu.",
    ],
    bullets: [
      "Nama, alamat email, nomor WhatsApp, tautan akun Google, dan foto profil.",
      "Kredensial login (password) dinonaktifkan sehingga akun tidak dapat digunakan untuk masuk kembali.",
      "Preferensi seperti persetujuan komunikasi pemasaran.",
    ],
  },
  {
    title: "Data yang Disimpan",
    body: [
      "Sebagian data tetap kami simpan dalam bentuk yang tidak lagi terhubung ke identitas pribadi kamu, sejauh diperlukan untuk kewajiban hukum, pencatatan transaksi, pencegahan penyalahgunaan, dan integritas catatan tenant.",
    ],
    bullets: [
      "Catatan transaksi seperti riwayat booking dan pembayaran disimpan sesuai kewajiban hukum dan kebutuhan akuntansi tenant, dalam keadaan terpisah dari identitas pribadi kamu.",
      "Log teknis dan catatan keamanan dapat disimpan untuk periode terbatas guna mencegah fraud dan menjaga stabilitas layanan.",
      "Data yang wajib dipertahankan berdasarkan peraturan yang berlaku akan disimpan selama periode retensi yang diwajibkan.",
    ],
  },
  {
    title: "Bantuan",
    body: [
      "Untuk pertanyaan atau bantuan terkait penghapusan akun dan data, hubungi kami di support@bookinaja.com.",
    ],
  },
];

export default function DeleteAccountPage() {
  return (
    <LegalPage
      eyebrow="Penghapusan Akun"
      title="Hapus Akun Bookinaja"
      subtitle="Langkah menghapus akun Bookinaja beserta data terkait, dari dalam aplikasi maupun lewat permintaan email."
      effectiveDate="02 September 2026"
      introTitle="Kontrol penuh atas akun dan datamu."
      introBody="Kamu dapat menghapus akun Bookinaja kapan saja. Halaman ini menjelaskan langkah penghapusan, data apa yang dihapus, dan data apa yang tetap disimpan sesuai kewajiban hukum dan pencatatan transaksi."
      sections={sections}
    />
  );
}
