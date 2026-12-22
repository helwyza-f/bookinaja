import Link from "next/link";
import {
  Baby, Cake, Camera, Gem, GraduationCap, Heart, HeartHandshake, IdCard, MapPin,
  PartyPopper, PawPrint, Plane, Smile, User, Users, UsersRound, type LucideIcon,
} from "lucide-react";
import { BRANCHES, CATEGORIES, type Category } from "./data";

const ICONS: Record<string, LucideIcon> = {
  user: User, couple: HeartHandshake, group: UsersRound, graduation: GraduationCap, family: Users,
  maternity: Baby, kids: Smile, id: IdCard, birthday: Cake, pet: PawPrint, camera: Camera,
  heart: Heart, rings: Gem, party: PartyPopper, holiday: Plane,
};
const GROUPS: Category["group"][] = ["Photo Studio Package", "Self Photo Package", "Wedding Package", "Others"];

export default function WarnaIndonesiaDemoPage() {
  return (
    <>
      <section className="bg-[#9fbcc5] px-4 py-10 sm:py-16">
        <div className="mx-auto max-w-3xl rounded-lg bg-[#ececec] px-6 py-10 sm:px-12 sm:py-14">
          <h1 className="font-[family-name:var(--font-wi)] text-4xl font-bold leading-tight text-[#5d716b] sm:text-5xl">
            Studio Foto Jogja
          </h1>
          <p className="mt-3 max-w-md text-base text-[#4a4a4a]">
            Pilih paket, pilih cabang, lalu langsung ambil jam yang masih kosong.
          </p>
          <Link href="#paket" className="mt-7 inline-flex h-12 items-center rounded-md bg-[#5d716b] px-6 text-sm font-bold text-white hover:bg-[#4b5d58]">
            Pilih paket
          </Link>
        </div>
      </section>

      <div id="paket" className="mx-auto max-w-3xl scroll-mt-20 px-4 pt-12">
        {GROUPS.map((group) => (
          <section key={group} className="mb-12">
            <h2 className="font-[family-name:var(--font-wi)] text-2xl font-bold text-[#0f0f0f]">{group}</h2>
            <ul className="mt-6 grid grid-cols-3 gap-x-2 gap-y-7 sm:grid-cols-4">
              {CATEGORIES.filter((c) => c.group === group).map((c) => {
                const Icon = ICONS[c.icon] ?? Camera;
                return (
                  <li key={c.slug}>
                    <Link href={`/wi/${c.slug}`} className="group flex flex-col items-center gap-2 text-center">
                      <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[#eaf5f1] text-[#4f9d8d] transition-colors group-hover:bg-[#d3eae3]">
                        <Icon size={32} strokeWidth={1.4} aria-hidden />
                      </span>
                      <span className="font-[family-name:var(--font-wi)] text-base text-[#555]">{c.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <section id="cabang" className="scroll-mt-16 bg-[#f4f9f7] px-4 py-12">
        <div className="mx-auto max-w-3xl">
          <h2 className="font-[family-name:var(--font-wi)] text-2xl font-bold text-[#0f0f0f]">Cabang</h2>
          <ul className="mt-5 divide-y divide-[#dbe9e4]">
            {BRANCHES.map((b) => (
              <li key={b.slug} className="flex gap-3 py-4">
                <MapPin size={20} className="mt-0.5 shrink-0 text-[#4f9d8d]" aria-hidden />
                <div>
                  <p className="font-bold">{b.name}</p>
                  <p className="text-sm text-[#5f6b68]">{b.address}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
