// Contoh pertanyaan booking per jenis bisnis - mirror mobile
// lib/utils/booking_question_templates.dart. Kategori kanonik + fallback kata
// kunci utk kategori teks bebas ("STUDIO PHOTOGRAPHY", "studio_makeup", …).
import type { BookingQuestion } from "@/components/booking/booking-questions";

export type QuestionTemplate = { name: string; q: Omit<BookingQuestion, "id"> };

const t = (
  name: string,
  label: string,
  opts: Partial<Omit<BookingQuestion, "id" | "label">> = {},
): QuestionTemplate => ({
  name,
  q: { label, type: "single", options: [], allow_other: false, required: false, ...opts },
});

function kind(category: string) {
  const c = (category || "").toLowerCase();
  const has = (k: string[]) => k.some((x) => c.includes(x));
  if (has(["makeup", "make up", "mua", "salon", "beauty", "barber", "spa", "nail", "kecantikan"])) return "beauty";
  if (has(["photo", "foto", "creative", "studio"])) return "photo";
  if (has(["sport", "futsal", "badminton", "lapangan", "padel", "tenis", "basket", "gym", "olahraga"])) return "sport";
  if (has(["gaming", "game", "ps", "rental", "billiard", "biliar", "esport"])) return "gaming";
  if (has(["homestay", "villa", "penginapan", "kost", "guest", "hotel"])) return "stay";
  if (has(["social", "cowork", "meeting", "ruang", "hall", "aula", "event"])) return "space";
  if (has(["cafe", "coffee", "kopi", "restaurant", "resto", "makan", "food", "bakery", "minuman", "catering", "warung"]))
    return "fnb";
  return "general";
}

export function questionTemplatesFor(category: string): QuestionTemplate[] {
  const jumlahOrang = t("Jumlah orang", "Jumlah orang", { options: ["1–2", "3–5", "6–10", "> 10"] });
  const keperluan = t("Keperluan / acara", "Keperluan / acara", { type: "text" });
  switch (kind(category)) {
    case "photo":
      return [
        t("Jenis pemotretan", "Jenis Pemotretan", {
          options: ["Prewedding", "Keluarga", "Wisuda", "Portrait", "Baby", "Maternity", "Fashion", "Produk"],
          allow_other: true,
          required: true,
        }),
        jumlahOrang,
        t("Konsep / tema", "Konsep / tema yang diinginkan", { type: "text" }),
      ];
    case "beauty":
      return [
        t("Untuk acara apa", "Untuk acara apa?", {
          options: ["Wisuda", "Wedding", "Lamaran", "Pesta", "Photoshoot", "Harian"],
          allow_other: true,
          required: true,
        }),
        t("Jumlah orang", "Jumlah orang", { options: ["1", "2", "3–5", "> 5"] }),
        t("Referensi gaya", "Referensi gaya / catatan", { type: "text" }),
      ];
    case "sport":
      return [
        t("Jumlah pemain", "Jumlah pemain", { options: ["2–4", "5–10", "11–20", "> 20"] }),
        t("Sewa perlengkapan", "Perlu sewa perlengkapan?", { options: ["Ya", "Tidak"] }),
        t("Nama tim", "Nama tim / komunitas", { type: "text" }),
      ];
    case "gaming":
      return [
        t("Jumlah pemain", "Jumlah pemain", { options: ["1", "2", "3–4", "> 4"] }),
        t("Game yang dimainkan", "Game yang ingin dimainkan", { type: "text" }),
      ];
    case "stay":
      return [
        t("Jumlah tamu", "Jumlah tamu", { options: ["1–2", "3–4", "5–8", "> 8"], required: true }),
        t("Perkiraan check-in", "Perkiraan jam check-in", { options: ["Siang", "Sore", "Malam"] }),
        t("Permintaan khusus", "Permintaan khusus", { type: "text" }),
      ];
    case "space":
      return [
        t("Jenis kegiatan", "Jenis kegiatan", {
          options: ["Meeting", "Workshop", "Arisan", "Ulang tahun", "Gathering"],
          allow_other: true,
          required: true,
        }),
        t("Jumlah peserta", "Jumlah peserta", { options: ["< 10", "10–25", "25–50", "> 50"] }),
        keperluan,
      ];
    case "fnb":
      return [
        t("Jumlah tamu", "Jumlah tamu", { options: ["1–2", "3–4", "5–8", "> 8"], required: true }),
        t("Acara khusus", "Ada acara khusus?", {
          options: ["Ulang tahun", "Meeting", "Arisan", "Tidak ada"],
          allow_other: true,
        }),
      ];
    default:
      return [keperluan, jumlahOrang];
  }
}

export function questionPlaceholderFor(category: string) {
  return `Tulis pertanyaan, mis. ${questionTemplatesFor(category)[0].q.label}`;
}
