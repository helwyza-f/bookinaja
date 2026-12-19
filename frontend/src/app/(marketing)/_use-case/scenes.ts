// Foto & contoh layar per halaman Solusi.
// Foto: Unsplash License (hotlink images.unsplash.com). Harga di contoh layar
// hanya ilustrasi, bukan harga tenant sungguhan.

export type BookingFlow = {
  /** Nama bisnis contoh di layar HP. */
  business: string;
  unitLabel: string;
  units: [string, string, string];
  /** [nama paket, durasi, harga] */
  options: [string, string, number][];
  extra: [string, number];
};

export type Scene = { photo: string; alt: string; flow?: BookingFlow };

export const SCENES: Record<string, Scene> = {
  "aplikasi-kasir": {
    photo: "1556740758-90de374c12ad",
    alt: "Pelanggan membayar di meja kasir dengan tablet",
  },
  "aplikasi-kasir-cafe": {
    photo: "1507915135761-41a0a222c709",
    alt: "Barista menuang latte di cafe",
  },
  "aplikasi-kasir-restoran": {
    photo: "1620131810504-79cc8cb61a70",
    alt: "Staf restoran menyiapkan pesanan di meja bar",
  },
  "aplikasi-kasir-toko": {
    photo: "1604719312566-8912e9227c6a",
    alt: "Lorong toko dengan rak penuh barang",
  },
  "aplikasi-qr-order-meja": {
    photo: "1556742521-9713bf272865",
    alt: "Pelanggan memindai pembayaran dengan HP",
  },
  "booking-kasir": {
    photo: "1556742393-d75f468bfcb0",
    alt: "Pemilik usaha melayani pelanggan dari meja kasir",
    flow: {
      business: "Ruang Temu",
      unitLabel: "Pilih ruang",
      units: ["Ruang A", "Ruang B", "Teras"],
      options: [
        ["Sewa 1 jam", "1 jam", 75000],
        ["Sewa 2 jam", "2 jam", 140000],
        ["Setengah hari", "4 jam", 250000],
      ],
      extra: ["Paket kopi", 60000],
    },
  },
  "aplikasi-booking": {
    photo: "1609941699682-8188acb757df",
    alt: "Garis lapangan olahraga dilihat dari atas",
    flow: {
      business: "Usaha Kamu",
      unitLabel: "Pilih unit",
      units: ["Unit A", "Unit B", "Unit C"],
      options: [
        ["Sesi singkat", "1 jam", 100000],
        ["Sesi panjang", "2 jam", 180000],
        ["Setengah hari", "4 jam", 320000],
      ],
      extra: ["Tambahan", 50000],
    },
  },
  "aplikasi-booking-studio": {
    photo: "1586232702178-f044c5f4d4b7",
    alt: "Ruang studio foto dengan latar putih, lampu, dan kursi",
    flow: {
      business: "Studio Senja",
      unitLabel: "Pilih ruang",
      units: ["Studio A", "Studio B", "Studio C"],
      options: [
        ["Foto keluarga", "1 jam", 250000],
        ["Foto wisuda", "1 jam", 200000],
        ["Prewedding", "3 jam", 650000],
      ],
      extra: ["Cetak foto", 50000],
    },
  },
  "aplikasi-booking-lapangan": {
    photo: "1587384474964-3a06ce1ce699",
    alt: "Bola dan gawang di lapangan futsal",
    flow: {
      business: "Arena Juara",
      unitLabel: "Pilih lapangan",
      units: ["Lap. 1", "Lap. 2", "Lap. 3"],
      options: [
        ["Main 1 jam", "1 jam", 120000],
        ["Main 2 jam", "2 jam", 220000],
        ["Turnamen", "4 jam", 420000],
      ],
      extra: ["Sewa rompi", 30000],
    },
  },
  "booking-gaming": {
    photo: "1509198397868-475647b2a1e5",
    alt: "Stik PlayStation putih",
    flow: {
      business: "Level Up PS",
      unitLabel: "Pilih unit",
      units: ["PS5-01", "PS5-02", "VIP"],
      options: [
        ["Main 1 jam", "1 jam", 15000],
        ["Main 3 jam", "3 jam", 40000],
        ["Paket malam", "5 jam", 60000],
      ],
      extra: ["Stik tambahan", 10000],
    },
  },
  "aplikasi-booking-salon": {
    photo: "1585747860715-2ba37e788b70",
    alt: "Deretan kursi barbershop dengan dinding bata",
    flow: {
      business: "Rapi Barber",
      unitLabel: "Pilih kapster",
      units: ["Kursi 1", "Kursi 2", "Kursi 3"],
      options: [
        ["Potong rambut", "45 menit", 60000],
        ["Potong & cuci", "1 jam", 85000],
        ["Warna rambut", "2 jam", 250000],
      ],
      extra: ["Hair tonic", 35000],
    },
  },
  "aplikasi-booking-ruang-meeting": {
    photo: "1542744173-8e7e53415bb0",
    alt: "Rapat di ruang meeting dengan laptop di meja",
    flow: {
      business: "Kolega Space",
      unitLabel: "Pilih ruang",
      units: ["Ruang 4", "Ruang 8", "Ruang 12"],
      options: [
        ["Sewa 2 jam", "2 jam", 150000],
        ["Setengah hari", "4 jam", 275000],
        ["Full day", "8 jam", 500000],
      ],
      extra: ["Paket snack", 100000],
    },
  },
  "aplikasi-booking-rental": {
    photo: "1516035069371-29a1b244cc32",
    alt: "Kamera dan lensa di atas meja gelap",
    flow: {
      business: "Lensa Rental",
      unitLabel: "Pilih barang",
      units: ["Sony A7", "Canon R6", "Drone"],
      options: [
        ["Sewa 6 jam", "6 jam", 150000],
        ["Sewa 12 jam", "12 jam", 225000],
        ["Sewa 24 jam", "24 jam", 350000],
      ],
      extra: ["Lensa tambahan", 75000],
    },
  },
};

export function scenePhoto(scene: Scene, width = 1400) {
  return `https://images.unsplash.com/photo-${scene.photo}?auto=format&fit=crop&w=${width}&q=75`;
}
