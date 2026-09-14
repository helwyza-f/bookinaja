export default function Home() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        padding: 24,
        textAlign: "center",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: "0.35em",
          textTransform: "uppercase",
          color: "#64748b",
        }}
      >
        Bookinaja
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 800, color: "#f8fafc" }}>
        Platform Admin
      </h1>
      <p style={{ maxWidth: 420, color: "#94a3b8", lineHeight: 1.6 }}>
        Console admin platform berjalan di container terpisah. Halaman platform
        admin akan dipindahkan ke sini pada tahap wiring berikutnya.
      </p>
      <div
        style={{
          marginTop: 8,
          fontSize: 12,
          color: "#475569",
        }}
      >
        admin.bookinaja.com
      </div>
    </main>
  );
}
