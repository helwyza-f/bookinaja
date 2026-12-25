import Image from "next/image";
import { Clock, MapPin } from "lucide-react";
import { BLUR_DATA_URL } from "@/lib/blur-placeholder";

/** Hero ringkas: foto, nama, alamat, dan jam buka. Katalog langsung terlihat di bawahnya. */
export function HeroBanner({
  name,
  banner,
  address,
  hours,
  primaryColor,
}: {
  name: string;
  banner?: string;
  address?: string;
  hours?: string;
  primaryColor: string;
}) {
  return (
    <section className="relative flex min-h-[clamp(270px,38svh,330px)] items-end overflow-hidden md:min-h-[clamp(280px,40svh,380px)]" style={{ backgroundColor: `color-mix(in srgb, ${primaryColor} 45%, black)` }}>
      {banner?.trim() ? (
        <Image src={banner} alt="" fill priority sizes="100vw" placeholder="blur" blurDataURL={BLUR_DATA_URL} className="object-cover object-center" />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />
      <div className="relative mx-auto w-full max-w-6xl px-6 pb-5 pt-[100px] text-white md:px-8 md:pb-5 md:pt-[124px]">
        <h1 data-field="name" className="text-3xl font-bold leading-tight tracking-tight md:text-[42px]">{name}</h1>
        <div className="mt-1.5 flex flex-col gap-x-6 gap-y-1 text-[15px] text-white/90 md:flex-row">
          {address ? <p data-field="address" className="flex items-start gap-2"><MapPin size={17} className="mt-[3px] shrink-0" aria-hidden />{address}</p> : null}
          {hours ? <p data-field="hours" className="flex items-start gap-2"><Clock size={17} className="mt-[3px] shrink-0" aria-hidden />{hours}</p> : null}
        </div>
      </div>
    </section>
  );
}
