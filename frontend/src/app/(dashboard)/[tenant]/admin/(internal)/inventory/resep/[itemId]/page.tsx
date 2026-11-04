"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RecipeEditorPanel } from "@/components/inventory/recipe-editor";

// Editor resep halaman penuh (paritas RecipeEditorScreen mobile) — pengganti
// modal bertumpuk. ?name= & ?price= dioper dari daftar agar judul/margin instan.
export default function RecipeEditorPage() {
  const router = useRouter();
  const params = useParams<{ itemId: string }>();
  const sp = useSearchParams();
  const itemId = String(params.itemId || "");
  const name = sp.get("name") || "Menu";
  const price = Number(sp.get("price") || 0) || 0;
  const back = sp.get("back") || "/admin/inventory?tab=recipe";

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 pb-20">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="mt-0.5 shrink-0" onClick={() => router.push(back)} title="Kembali">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <ScrollText className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold leading-tight">Resep — {name}</h1>
          <p className="text-xs text-muted-foreground">
            Tiap porsi terjual memotong bahan di bawah. Porsi tersedia dihitung otomatis dari stok bahan.
          </p>
        </div>
      </div>

      <RecipeEditorPanel
        itemId={itemId}
        itemName={name}
        itemPrice={price}
        onSaved={() => router.push(back)}
        onCancel={() => router.push(back)}
      />
    </div>
  );
}
