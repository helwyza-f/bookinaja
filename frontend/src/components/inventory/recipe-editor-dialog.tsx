"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RecipeEditorPanel } from "@/components/inventory/recipe-editor";

/**
 * Editor resep dalam SATU dialog (dipakai dari form menu). Cari/buat bahan
 * inline di dalam panel — tak lagi membuka modal di atas modal. Dari modul Stok,
 * editor resep memakai halaman penuh /admin/inventory/resep/[itemId].
 */
export function RecipeEditorDialog({
  itemId,
  itemName,
  itemPrice = 0,
  onClose,
  onSaved,
}: {
  itemId: string;
  itemName: string;
  itemPrice?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="truncate">Resep — {itemName}</DialogTitle>
          <DialogDescription>
            Tiap terjual memotong stok bahan baku. Porsi tersedia dihitung otomatis dari bahan.
          </DialogDescription>
        </DialogHeader>
        <RecipeEditorPanel
          itemId={itemId}
          itemName={itemName}
          itemPrice={itemPrice}
          layout="dialog"
          onSaved={onSaved}
          onCancel={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
