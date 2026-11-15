"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import type { Result } from "@/lib/server/action";
import { humanError } from "@/lib/ui";

type Toast = { id: number; text: string; tone: "ok" | "error" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});

export function Toaster({ children }: { children: React.ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = ++n.current;
    setList((l) => [...l.slice(-2), { id, text, tone }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), tone === "error" ? 6000 : 3200);
  }, []);
  useEffect(() => {
    const flash = sessionStorage.getItem("swarm-flash");
    if (!flash) return;
    sessionStorage.removeItem("swarm-flash");
    push(flash, "error");
  }, [push]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast ${t.tone === "error" ? "error" : ""}`}>
            {t.tone === "error" ? <CircleAlert size={16} /> : <CircleCheck size={16} />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

type Opts<T> = { ok?: string | ((data: T | undefined) => string); then?: (data: T | undefined) => void; refresh?: boolean };

/** Runs a server action: shows its error as a toast, optionally a success toast, then refreshes the page's server data. */
export function useAct() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const act = useCallback(
    <T,>(fn: () => Promise<Result<T>>, opts: Opts<T> = {}) =>
      new Promise<boolean>((resolve) =>
        start(async () => {
          const r = await fn();
          if (!r.ok) {
            toast(humanError(r.error), "error");
            return resolve(false);
          }
          if (opts.ok) toast(typeof opts.ok === "function" ? opts.ok(r.data) : opts.ok);
          opts.then?.(r.data);
          if (opts.refresh !== false) router.refresh();
          resolve(true);
        }),
      ),
    [router, toast],
  );
  return { act, pending };
}
