"use client";

/* eslint-disable @next/next/no-img-element -- wallet icons are data: URIs supplied by the extension */
import { BadgeCheck, ChevronDown, ExternalLink, LogOut, ScanSearch, ShieldCheck, Wallet as WalletIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { Spinner } from "@/components/ui/Spinner";
import { useSession } from "./useSession";
import { useWallet } from "./WalletProvider";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * Connect / account button. Disconnected: lists installed Solana wallets
 * (Phantom first) or links to Phantom's download page. Connected: shows the
 * short address and a menu (analyse, verify ownership via SIWS, disconnect).
 */
export function ConnectButton({ className, days = 7 }: { className?: string; days?: 7 | 30 }) {
  const { wallets, wallet, address, status, error, connect, disconnect } = useWallet();
  const session = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((focusTrigger = false) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  }, []);

  // Click outside closes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  // Focus the first item when the menu opens.
  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus();
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(i + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      close();
    }
  };

  const itemClass =
    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-fg outline-none transition-colors hover:bg-hover focus-visible:bg-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-60 sm:py-2";

  const connected = status === "connected" && address;
  const busy = status === "connecting" || status === "discovering";

  let label: ReactNode;
  if (connected) {
    label = (
      <>
        {wallet?.icon ? <img src={wallet.icon} alt="" className="size-4 rounded-sm" /> : <WalletIcon aria-hidden className="size-4" />}
        <span className="num">{short(address)}</span>
        {session.verified && <BadgeCheck aria-label="Ownership verified" className="size-4 text-emerald-400" />}
        <ChevronDown aria-hidden className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")} />
      </>
    );
  } else if (status === "connecting") {
    label = (
      <>
        <Spinner label="Connecting" className="size-4" />
        Connecting…
      </>
    );
  } else {
    label = (
      <>
        <WalletIcon aria-hidden className="size-4" />
        <span className="whitespace-nowrap">Connect wallet</span>
      </>
    );
  }

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={status === "connecting"}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={buttonClasses(connected ? "secondary" : "primary", "md", "min-w-0")}
      >
        {label}
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={connected ? "Wallet menu" : "Choose a wallet"}
          onKeyDown={onMenuKey}
          className="absolute right-0 z-50 mt-2 w-[min(18rem,calc(100vw-2rem))] origin-top-right rounded-xl border border-line-strong bg-raised p-1.5 shadow-2xl shadow-black/50"
        >
          {connected ? (
            <>
              <div className="px-3 pb-2 pt-1.5 text-xs text-muted" role="presentation">
                Connected with {wallet?.name ?? "wallet"}
                <div className="num mt-0.5 truncate text-fg" title={address}>
                  {address}
                </div>
              </div>
              <div className="my-1 h-px bg-line" role="separator" />
              <button
                type="button"
                role="menuitem"
                className={itemClass}
                onClick={() => {
                  close();
                  router.push(`/report/${address}?days=${days}`);
                }}
              >
                <ScanSearch aria-hidden className="size-4 text-accent" />
                Analyse my wallet
              </button>
              <button
                type="button"
                role="menuitem"
                aria-disabled={session.verified || session.status === "signing"}
                className={itemClass}
                onClick={async () => {
                  if (session.verified || session.status === "signing") return;
                  await session.signIn();
                }}
              >
                {session.status === "signing" ? (
                  <Spinner label="Waiting for signature" className="size-4" />
                ) : session.verified ? (
                  <BadgeCheck aria-hidden className="size-4 text-emerald-400" />
                ) : (
                  <ShieldCheck aria-hidden className="size-4 text-muted" />
                )}
                <span className="min-w-0">
                  {session.verified ? "Ownership verified" : session.status === "signing" ? "Check your wallet…" : "Sign in to verify ownership"}
                  {!session.verified && <span className="block text-xs text-faint">Free message signature, no transaction</span>}
                </span>
              </button>
              {session.error && (
                <p role="alert" className="px-3 pb-1 text-xs text-rose-300">
                  {session.error}
                </p>
              )}
              <div className="my-1 h-px bg-line" role="separator" />
              <button
                type="button"
                role="menuitem"
                className={itemClass}
                onClick={async () => {
                  close(true);
                  if (session.address) await session.signOut();
                  await disconnect();
                }}
              >
                <LogOut aria-hidden className="size-4 text-muted" />
                Disconnect
              </button>
            </>
          ) : busy && wallets.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted">
              <Spinner className="size-4" /> Looking for wallets…
            </div>
          ) : wallets.length === 0 ? (
            <div className="px-3 py-2.5">
              <p className="text-sm font-medium">No Solana wallet found</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Install Phantom to connect. You can still analyse any wallet by pasting its address — no wallet needed.
              </p>
              <a
                role="menuitem"
                href="https://phantom.com/download"
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses("primary", "sm", "mt-3 w-full")}
              >
                Get Phantom <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </div>
          ) : (
            <>
              <p className="px-3 pb-1.5 pt-1 text-xs text-muted" role="presentation">
                Connecting is read-only. We never ask to send a transaction.
              </p>
              {wallets.map((w) => (
                <button
                  key={w.name}
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => {
                    close();
                    void connect(w);
                  }}
                >
                  <img src={w.icon} alt="" className="size-5 rounded" />
                  <span className="flex-1">{w.name}</span>
                  {w.name === "Phantom" && <span className="text-[11px] text-faint">Recommended</span>}
                </button>
              ))}
              {!wallets.some((w) => w.name === "Phantom") && (
                <a role="menuitem" href="https://phantom.com/download" target="_blank" rel="noopener noreferrer" className={itemClass}>
                  <ExternalLink aria-hidden className="size-4 text-muted" />
                  Get Phantom
                </a>
              )}
            </>
          )}
        </div>
      )}

      {error && !open && (
        <p role="alert" className="absolute right-0 mt-2 w-max max-w-[16rem] rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 ring-1 ring-rose-400/25">
          {error}
        </p>
      )}
    </div>
  );
}
