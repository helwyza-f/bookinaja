// Healthcheck ringan untuk Docker (dipanggil tiap beberapa detik). Dulu
// healthcheck memanggil "/" → render penuh halaman + fetch API setiap 5 dtk,
// penyebab lonjakan CPU container frontend.
export const dynamic = "force-static";

export function GET() {
  return new Response("ok", { headers: { "content-type": "text/plain" } });
}
