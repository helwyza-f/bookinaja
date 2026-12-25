"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

/**
 * Pengganti `window.confirm` bergaya aplikasi.
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title: "Batalkan pesanan?" }))) return;
 *   ...
 *   return <>{...}{confirmDialog}</>;
 */
export function useConfirm(): [(opts: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setOpts(o);
      }),
    [],
  );

  const settle = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  };

  const dialog = (
    <AlertDialog open={opts !== null} onOpenChange={(o) => !o && settle(false)}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{opts?.title}</AlertDialogTitle>
          {opts?.description ? <AlertDialogDescription>{opts.description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => settle(false)}>{opts?.cancelLabel ?? "Batal"}</AlertDialogCancel>
          <AlertDialogAction
            variant={opts?.destructive ? "destructive" : "default"}
            onClick={() => settle(true)}
          >
            {opts?.confirmLabel ?? "Ya, lanjutkan"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return [confirm, dialog];
}

let ask: ((opts: ConfirmOptions) => Promise<boolean>) | null = null;

/**
 * Konfirmasi dari mana saja, tanpa memasang dialog di tiap halaman:
 *
 *   if (!(await confirmAction({ title: "Hapus paket ini?", destructive: true }))) return;
 */
export function confirmAction(opts: ConfirmOptions): Promise<boolean> {
  return ask ? ask(opts) : Promise.resolve(false);
}

/** Dipasang sekali di root layout. */
export function ConfirmHost() {
  const [confirm, dialog] = useConfirm();
  useEffect(() => {
    ask = confirm;
    return () => {
      ask = null;
    };
  }, [confirm]);
  return dialog;
}
