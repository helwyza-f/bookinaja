// Proxy same-origin untuk logo struk. Printer thermal web menggambar logo ke
// <canvas> lalu membaca piksel (getImageData) untuk raster ESC/POS. Gambar
// lintas-origin dari cdn.bookinaja.com menodai canvas (CDN tak kirim CORS) →
// getImageData throw → logo hilang. Dengan memuat lewat origin aplikasi sendiri,
// canvas tak ternoda dan logo bisa dicetak. Guard host CDN mencegah SSRF.

const ALLOWED_HOSTS = new Set(["cdn.bookinaja.com", "cdn-test.bookinaja.com"]);

export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url") || "";
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return new Response("url tidak valid", { status: 400 });
  }
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) {
    return new Response("host tidak diizinkan", { status: 400 });
  }
  try {
    const upstream = await fetch(parsed.toString(), { cache: "no-store" });
    if (!upstream.ok) return new Response("gagal mengambil gambar", { status: 502 });
    const contentType = upstream.headers.get("content-type") || "image/png";
    if (!contentType.startsWith("image/")) {
      return new Response("bukan gambar", { status: 415 });
    }
    const body = await upstream.arrayBuffer();
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return new Response("gagal mengambil gambar", { status: 502 });
  }
}
