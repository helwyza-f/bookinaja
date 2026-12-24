import { ArrowUpRight } from "lucide-react";
import { TESTIMONIALS } from "@/lib/testimonials";
import { cn } from "@/lib/utils";

/** Testimoni pelanggan. Tidak merender apa pun selama belum ada isinya. */
export function TestimonialList({ className }: { className?: string }) {
  if (TESTIMONIALS.length === 0) return null;
  return (
    <div
      className={cn(
        "grid gap-4",
        TESTIMONIALS.length > 1 && "md:grid-cols-2",
        className,
      )}
    >
      {TESTIMONIALS.map((item) => (
        <figure
          key={`${item.name}-${item.role}`}
          className="flex flex-col justify-between gap-6 rounded-2xl border border-border bg-card p-6 text-left md:p-8"
        >
          <blockquote className="text-lg font-medium leading-8 text-foreground">
            &ldquo;{item.quote}&rdquo;
          </blockquote>
          <figcaption className="flex flex-wrap items-end justify-between gap-3 text-sm">
            <span>
              <span className="block font-semibold text-foreground">
                {item.name}
              </span>
              <span className="block text-muted-foreground">
                {item.role}, {item.city}
              </span>
            </span>
            {item.href ? (
              <a
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Lihat halaman bookingnya
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ) : null}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
