"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { format, parseISO } from "date-fns";
import {
  CalendarIcon,
  ReceiptText,
  Save,
  Upload,
} from "lucide-react";
import api from "@/lib/api";
import { prepareImageForUpload } from "@/lib/image-upload-prep";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export type ExpenseRecord = {
  id: string;
  title: string;
  category: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  vendor?: string;
  notes?: string;
  receipt_url?: string;
  /** "inventory_restock" = dicatat otomatis dari restock modul Stok. */
  source?: string;
  created_at?: string;
  updated_at?: string;
};

type ExpenseDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingExpense: ExpenseRecord | null;
  onSuccess: () => void;
};

// Saran kategori (bebas diisi - mirror field kategori free-text di mobile).
const categoryOptions = [
  "Operasional",
  "Gaji",
  "Marketing",
  "Maintenance",
  "Inventory",
  "Sewa tempat",
  "Listrik",
  "Lainnya",
];

// Metode bayar - selaras daftar mobile.
const paymentMethods = ["Cash", "Transfer", "QRIS", "Kartu", "Lainnya"];

const formatMoneyInput = (value: string) => {
  const raw = value.replace(/\D/g, "");
  if (!raw) return "";
  return new Intl.NumberFormat("id-ID").format(Number(raw));
};

export function ExpenseDialog({
  open,
  onOpenChange,
  editingExpense,
  onSuccess,
}: ExpenseDialogProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Operasional");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState<Date | undefined>(new Date());
  const [receiptUrl, setReceiptUrl] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [vendor, setVendor] = useState("");
  const [notes, setNotes] = useState("");
  // Opsi: catat biaya ini juga sebagai Kas keluar di shift kas berjalan
  // (best-effort, mirror alsoCashOut mobile). Hanya relevan untuk biaya tunai.
  const [alsoCashOut, setAlsoCashOut] = useState(false);

  useEffect(() => {
    if (editingExpense) {
      setTitle(editingExpense.title || "");
      setCategory(editingExpense.category || "Operasional");
      setAmount(String(editingExpense.amount || ""));
      setExpenseDate(
        editingExpense.expense_date
          ? parseISO(editingExpense.expense_date)
          : new Date(),
      );
      setReceiptUrl(editingExpense.receipt_url || "");
      setPaymentMethod(editingExpense.payment_method || "Cash");
      setVendor(editingExpense.vendor || "");
      setNotes(editingExpense.notes || "");
      setAlsoCashOut(false);
      return;
    }

    resetForm();
  }, [editingExpense, open]);

  const resetForm = () => {
    setTitle("");
    setCategory("Operasional");
    setAmount("");
    setExpenseDate(new Date());
    setReceiptUrl("");
    setPaymentMethod("Cash");
    setVendor("");
    setNotes("");
    setAlsoCashOut(false);
  };

  const handleReceiptUpload = async (file: File) => {
    const preparedFile = await prepareImageForUpload(file, "default").catch(() => file);
    if (preparedFile.size > 5 * 1024 * 1024) {
      toast.error("File masih terlalu besar setelah diproses, maksimal 5MB");
      return;
    }

    const formData = new FormData();
    formData.append("image", preparedFile);

    setIsUploading(true);
    try {
      const res = await api.post("/expenses/upload-receipt", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setReceiptUrl(res.data.url || "");
      toast.success("Foto struk berhasil diupload");
    } catch {
      toast.error("Gagal mengupload foto struk");
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!title.trim() || !amount || !expenseDate) {
      toast.error("Lengkapi data wajib");
      return;
    }

    const parsedAmount = Number(amount.replace(/\D/g, ""));
    if (!parsedAmount) {
      toast.error("Nominal tidak valid");
      return;
    }

    setIsSubmitting(true);

    const payload = {
      title: title.trim(),
      category: category.trim() || "Lainnya",
      amount: parsedAmount,
      expense_date: format(expenseDate, "yyyy-MM-dd"),
      payment_method: paymentMethod || "Cash",
      vendor: vendor.trim(),
      notes: notes.trim(),
      receipt_url: receiptUrl.trim(),
    };

    try {
      if (editingExpense) {
        await api.put(`/expenses/${editingExpense.id}`, payload);
        toast.success("Expense diperbarui");
      } else {
        await api.post("/expenses", payload);
        // Mode-aware: bila dipilih, catat juga sebagai Kas keluar di shift
        // berjalan. Best-effort - laci & biaya dua ledger terpisah, kegagalan
        // tak membatalkan biaya yang sudah tersimpan (mirror mobile).
        if (alsoCashOut && paymentMethod === "Cash" && parsedAmount > 0) {
          try {
            await api.post("/admin/cash/movement", {
              kind: "cash_out",
              amount: parsedAmount,
              reason: `Biaya: ${title.trim()}`,
            });
            toast.success("Pengeluaran dicatat & kas laci dikurangi");
          } catch {
            toast.warning("Biaya tersimpan, tapi gagal catat Kas keluar (shift belum dibuka?)");
          }
        } else {
          toast.success("Expense disimpan");
        }
      }

      onSuccess();
      onOpenChange(false);
    } catch {
      toast.error("Gagal menyimpan expense");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-hidden rounded-none border border-slate-200 bg-white p-0 shadow-2xl dark:border-white/10 dark:bg-slate-950 sm:h-auto sm:max-h-[92vh] sm:w-[calc(100vw-1rem)] sm:max-w-xl sm:rounded-2xl">
        <DialogTitle className="px-4 pt-4 text-lg font-semibold tracking-tight text-slate-950 dark:text-white md:px-5 md:text-xl">
          {editingExpense ? "Ubah Pengeluaran" : "Tambah Pengeluaran"}
        </DialogTitle>

        <form
          onSubmit={handleSubmit}
          className="flex h-[calc(100dvh-64px)] max-h-[calc(100dvh-64px)] flex-col overflow-hidden sm:h-auto sm:max-h-[82vh]"
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-4 pt-3 md:p-5 md:pt-3">
              <FieldGroup label="Keterangan">
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: bayar listrik bulan ini"
                  className="h-11 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-white/5"
                  autoComplete="off"
                  required
                />
              </FieldGroup>

              <div className="grid gap-3 sm:grid-cols-2">
                <FieldGroup label="Nominal">
                  <Input
                    value={formatMoneyInput(amount)}
                    onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                    placeholder="0"
                    inputMode="numeric"
                    className="h-11 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold text-blue-600 focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-white/5"
                    required
                  />
                </FieldGroup>

                <FieldGroup label="Tanggal">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        className={cn(
                          "h-11 w-full justify-between rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold dark:border-white/10 dark:bg-white/5",
                          !expenseDate && "text-slate-400",
                        )}
                      >
                        <span className="text-sm">
                          {expenseDate
                            ? format(expenseDate, "dd MMM yyyy")
                            : "Pilih tanggal"}
                        </span>
                        <CalendarIcon className="h-4 w-4 text-blue-600" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      className="w-auto max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-950"
                    >
                      <Calendar
                        mode="single"
                        selected={expenseDate}
                        onSelect={(date) => date && setExpenseDate(date)}
                        initialFocus
                        className="[--cell-size:2.55rem]"
                      />
                    </PopoverContent>
                  </Popover>
                </FieldGroup>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <FieldGroup label="Kategori">
                  <Input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    list="expense-category-options"
                    placeholder="mis. Sewa tempat, Listrik…"
                    className="h-11 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-white/5"
                    autoComplete="off"
                  />
                  <datalist id="expense-category-options">
                    {categoryOptions.map((item) => (
                      <option key={item} value={item} />
                    ))}
                  </datalist>
                </FieldGroup>

                <FieldGroup label="Metode bayar">
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold focus:ring-4 focus:ring-blue-600/10 dark:border-white/10 dark:bg-white/5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl font-medium">
                      {paymentMethods.map((item) => (
                        <SelectItem key={item} value={item} className="text-xs">
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FieldGroup>
              </div>

              <FieldGroup label="Vendor (opsional)">
                <Input
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  placeholder="mis. Toko Makmur, PLN…"
                  className="h-11 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-white/5"
                  autoComplete="off"
                />
              </FieldGroup>

              <FieldGroup label="Catatan (opsional)">
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Nomor nota, keterangan tambahan…"
                  className="resize-none rounded-xl border-slate-200 bg-slate-50 px-4 py-2.5 font-medium focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-white/5"
                />
              </FieldGroup>

              {!editingExpense && paymentMethod === "Cash" ? (
                <label className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 dark:text-white">
                      Catat juga sebagai Kas keluar
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Kurangi laci kas di shift berjalan sebesar nominal ini.
                    </p>
                  </div>
                  <Switch checked={alsoCashOut} onCheckedChange={setAlsoCashOut} />
                </label>
              ) : null}

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Foto Struk
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                      Bukti transaksi
                    </p>
                  </div>
                  {receiptUrl ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setReceiptUrl("")}
                      className="h-8 rounded-xl px-3 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-white/5 dark:hover:text-white"
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>

                {receiptUrl ? (
                  <div className="mt-3 overflow-hidden rounded-[1.25rem] border border-slate-200 bg-white dark:border-white/5 dark:bg-slate-950">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={receiptUrl}
                      alt="Receipt preview"
                      className="h-56 w-full object-cover sm:h-72"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3 flex w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center transition-colors hover:border-blue-500/50 hover:bg-blue-50/30 dark:border-white/10 dark:bg-slate-950 dark:hover:bg-blue-950/10"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500">
                      <ReceiptText className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-950 dark:text-white">
                        Upload foto struk
                      </p>
                      <p className="text-xs font-medium text-slate-400">
                        PNG / JPG, max 2MB
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-3 py-2 text-xs font-semibold text-white">
                      {isUploading ? (
                        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Pilih file
                    </div>
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void handleReceiptUpload(file);
                    e.currentTarget.value = "";
                  }}
                  disabled={isUploading}
                />
              </div>
          </div>

          <div className="z-10 border-t border-slate-200 bg-white/95 px-4 py-4 backdrop-blur dark:border-white/5 dark:bg-slate-950/95 md:px-5">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                className="h-11 flex-1 rounded-xl text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-white/5 dark:hover:text-white"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="h-11 flex-[2] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 active:scale-95"
              >
                {isSubmitting ? (
                  "Menyimpan..."
                ) : (
                  <span className="flex items-center gap-2">
                    <Save className="h-4 w-4" strokeWidth={3} />
                    Simpan Pengeluaran
                  </span>
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
        {label}
      </Label>
      {children}
    </div>
  );
}
