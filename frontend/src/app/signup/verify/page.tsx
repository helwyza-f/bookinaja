import { redirect } from "next/navigation";

// Dulu: layar "cek inbox" setelah daftar email. Kini daftar = langsung masuk
// (verifikasi email jadi syarat Terbitkan), jadi link lama diarahkan ke wizard.
export default function SignupVerifyPage() {
  redirect("/signup");
}
