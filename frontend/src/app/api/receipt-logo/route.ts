// Proxy same-origin untuk logo struk. Printer thermal web menggambar logo ke
// <canvas> lalu membaca piksel (getImageData) untuk raster ESC/POS. Gambar
// lintas-origin dari cdn.bookinaja.com menodai canvas (CDN tak kirim CORS) →
// getImageData throw → logo hilang. Dengan memuat lewat origin aplikasi sendiri,
// canvas tak ternoda dan logo bisa dicetak. Guard host CDN mencegah SSRF.

// Host aset yang dipakai berbeda per-env (cdn/cdn-test.bookinaja.com di prod/
// staging, bucket R2 publik di dev). Izinkan subdomain bookinaja.com + host
// bucket milik sendiri (NEXT_PUBLIC_R2_URL) saja — bukan *.r2.dev milik siapa pun.
const OWN_R2_HOST = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_R2_URL || "").hostname.toLowerCase();
  } catch {
    return "";
  }
})();

function isAllowedHost(host: string) {
  const h = host.toLowerCase();
  return h === "bookinaja.com" || h.endsWith(".bookinaja.com") || (!!OWN_R2_HOST && h === OWN_R2_HOST);
}

export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url") || "";
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return new Response("url tidak valid", { status: 400 });
  }
  if (parsed.protocol !== "https:" || !isAllowedHost(parsed.hostname)) {
    return new Response("host tidak diizinkan", { status: 400 });
  }
  try {
    // redirect "manual": jangan ikuti redirect — host tujuan redirect tak lolos allowlist.
    const upstream = await fetch(parsed.toString(), { cache: "no-store", redirect: "manual" });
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
