import { permanentRedirect } from "next/navigation";

// Landing bisnis kini di root `/` (marketplace pindah ke /jelajah).
export default function BisnisRedirect() {
  permanentRedirect("/");
}
