// Baris lowkey "Dibuat dengan Bookinaja" untuk halaman publik tenant. Tautannya
// membawa kode referral bisnis ini (via /r/t/<slug>), jadi bisnisnya yang dapat bonus.
export function madeWithHref(slug?: string | null) {
  const s = (slug || "").trim();
  return `https://bookinaja.com/r/t/${encodeURIComponent(s)}?utm_source=tenant_page&utm_medium=referral`;
}

export function MadeWithBookinaja({
  slug,
  variant = "footer",
  className = "",
}: {
  slug?: string | null;
  variant?: "footer" | "booking";
  className?: string;
}) {
  if (!slug) return null;
  const href = madeWithHref(slug);
  return (
    <p className={`text-center text-xs text-slate-400 dark:text-slate-500 ${className}`}>
      {variant === "booking" ? "Punya usaha juga? " : "Dibuat dengan "}
      <a
        href={href}
        target="_blank"
        rel="noopener"
        data-cta={variant === "booking" ? "made_with_booking" : "made_with_footer"}
        className="font-medium text-slate-500 underline-offset-2 hover:underline dark:text-slate-400"
      >
        {variant === "booking" ? "Coba Bookinaja →" : "Bookinaja"}
      </a>
    </p>
  );
}
