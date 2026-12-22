import Link from "next/link";
import type { ReactNode } from "react";
import {
  Baby, Brush, Cake, Camera, Gem, GraduationCap, Handshake, Heart, HeartHandshake, IdCard, Image as ImageIcon,
  MoonStar, Palmtree, PartyPopper, PawPrint, Plane, Shirt, Smile, Sparkles, User, Users, UsersRound, type LucideIcon,
} from "lucide-react";
import type { Category } from "./data";

const ICONS: Record<string, LucideIcon> = {
  user: User, couple: HeartHandshake, group: UsersRound, graduation: GraduationCap, family: Users,
  maternity: Baby, kids: Smile, id: IdCard, birthday: Cake, pet: PawPrint, camera: Camera, lebaran: MoonStar,
  heart: Heart, rings: Gem, ring: Sparkles, honeymoon: Palmtree, party: PartyPopper, holiday: Plane, gown: Shirt, mua: Brush, frame: ImageIcon, deal: Handshake,
};

/** Link internal pakai next/link, situs resmi buka tab baru. */
export function Go({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith("/") ? (
    <Link href={href} className={className}>{children}</Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
  );
}

export function CategoryLink({ category: c }: { category: Category }) {
  const Icon = ICONS[c.icon] ?? Camera;
  return (
    <Go href={c.href ?? `/wi/${c.slug}`} className="group flex flex-col items-center gap-2.5 text-center">
      <span className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[#e6f3ef] text-[#3f8f83] transition-colors group-hover:bg-[#3f8f83] group-hover:text-white sm:h-20 sm:w-20">
        <Icon strokeWidth={1.4} className="h-8 w-8 sm:h-9 sm:w-9" aria-hidden />
      </span>
      <span className="font-[family-name:var(--font-wi)] text-[15px] leading-tight text-[#444] sm:text-base">{c.name}</span>
    </Go>
  );
}
