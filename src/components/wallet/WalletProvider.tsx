"use client";

import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import {
  SolanaSignIn,
  SolanaSignMessage,
  SolanaSignTransaction,
  type SolanaSignInFeature,
  type SolanaSignMessageFeature,
  type SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import { base64 } from "@scure/base";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildSiwsMessage } from "@/lib/siws/message";
import type { SiwsChallenge } from "@/lib/siws/constants";

/* ------------------------------------------------------------------ */
/* Wallet Standard feature shapes (connect/disconnect/events).         */
/* Typed locally: @wallet-standard/features is not a direct dependency. */
/* ------------------------------------------------------------------ */

const StandardConnect = "standard:connect";
const StandardDisconnect = "standard:disconnect";
const StandardEvents = "standard:events";
export const SOLANA_MAINNET = "solana:mainnet";

type ConnectFeature = { [StandardConnect]: { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> } };
type DisconnectFeature = { [StandardDisconnect]: { disconnect(): Promise<void> } };
type EventsFeature = {
  [StandardEvents]: { on(event: "change", listener: (p: { accounts?: readonly WalletAccount[]; features?: unknown; chains?: unknown }) => void): () => void };
};

function feature<F extends object>(wallet: Wallet | null, name: keyof F & string): F[keyof F & string] | null {
  if (!wallet || !(name in wallet.features)) return null;
  return (wallet.features as unknown as F)[name] ?? null;
}

/** A wallet we can use: speaks Solana and supports standard:connect. */
function isSolanaWallet(w: Wallet): boolean {
  return w.chains.some((c) => c.startsWith("solana:")) && StandardConnect in w.features;
}

function sortWallets(ws: readonly Wallet[]): Wallet[] {
  const seen = new Set<string>();
  return ws
    .filter(isSolanaWallet)
    .filter((w) => (seen.has(w.name) ? false : (seen.add(w.name), true)))
    .sort((a, b) => (a.name === "Phantom" ? -1 : b.name === "Phantom" ? 1 : a.name.localeCompare(b.name)));
}

const STORAGE_KEY = "fill-report:wallet";

export type WalletStatus = "discovering" | "disconnected" | "connecting" | "connected";
export type SessionStatus = "loading" | "anonymous" | "signing" | "verified" | "error";

export interface WalletContextValue {
  wallets: Wallet[];
  wallet: Wallet | null;
  account: WalletAccount | null;
  address: string | null;
  status: WalletStatus;
  error: string | null;
  connect(wallet: Wallet): Promise<void>;
  disconnect(): Promise<void>;
  /** True when the connected wallet can sign (not send) a v0 transaction via `solana:signTransaction`. */
  canSignTransaction: boolean;
  /** Ask the wallet to sign a serialized transaction. Never sends it. */
  signTransaction(tx: Uint8Array): Promise<Uint8Array>;
  session: {
    address: string | null;
    status: SessionStatus;
    error: string | null;
    signIn(): Promise<boolean>;
    signOut(): Promise<void>;
  };
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}

/** Same as useWallet but returns null outside a provider (for self-contained components). */
export function useOptionalWallet(): WalletContextValue | null {
  return useContext(WalletContext);
}

function errorText(err: unknown, fallback: string): string {
  const e = err as { code?: number; message?: string; name?: string } | null;
  if (e?.code === 4001 || /reject|declin|cancel|denied/i.test(e?.message ?? "")) return "Request was rejected in the wallet.";
  return e?.message ? e.message.slice(0, 160) : fallback;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [status, setStatus] = useState<WalletStatus>("discovering");
  const [error, setError] = useState<string | null>(null);
  const autoTried = useRef(false);

  const [sessionAddress, setSessionAddress] = useState<string | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("loading");
  const [sessionError, setSessionError] = useState<string | null>(null);

  /* ---------------- discovery ---------------- */
  useEffect(() => {
    const api = getWallets();
    const refresh = () => setWallets(sortWallets(api.get()));
    refresh();
    const offRegister = api.on("register", refresh);
    const offUnregister = api.on("unregister", refresh);
    // Extensions can register a beat after load; give them a moment before declaring "none installed".
    const t = setTimeout(() => setStatus((s) => (s === "discovering" ? "disconnected" : s)), 600);
    return () => {
      offRegister();
      offUnregister();
      clearTimeout(t);
    };
  }, []);

  /* ---------------- silent auto-reconnect ---------------- */
  useEffect(() => {
    if (autoTried.current || wallet) return;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* storage blocked */
    }
    if (!saved) return;
    const target = wallets.find((w) => w.name === saved);
    if (!target) return;
    autoTried.current = true;
    const c = feature<ConnectFeature>(target, StandardConnect);
    if (!c) return;
    c.connect({ silent: true })
      .then(({ accounts }) => {
        const acct = accounts.find((a) => a.chains.some((ch) => ch.startsWith("solana:"))) ?? accounts[0];
        if (acct) {
          setWallet(target);
          setAccount(acct);
          setStatus("connected");
        }
      })
      .catch(() => {
        /* silent: user must click connect */
      });
  }, [wallets, wallet]);

  /* ---------------- account changes ---------------- */
  useEffect(() => {
    const ev = feature<EventsFeature>(wallet, StandardEvents);
    if (!ev || !wallet) return;
    return ev.on("change", ({ accounts }) => {
      if (!accounts) return;
      if (accounts.length === 0) {
        setAccount(null);
        setWallet(null);
        setStatus("disconnected");
        return;
      }
      setAccount((prev) => accounts.find((a) => a.address === prev?.address) ?? accounts[0]);
    });
  }, [wallet]);

  const connect = useCallback(async (w: Wallet) => {
    const c = feature<ConnectFeature>(w, StandardConnect);
    if (!c) return;
    setError(null);
    setStatus("connecting");
    try {
      const { accounts } = await c.connect();
      const acct = accounts.find((a) => a.chains.some((ch) => ch.startsWith("solana:"))) ?? accounts[0];
      if (!acct) throw new Error("The wallet didn't share an account.");
      setWallet(w);
      setAccount(acct);
      setStatus("connected");
      try {
        localStorage.setItem(STORAGE_KEY, w.name);
      } catch {
        /* ignore */
      }
    } catch (err) {
      setStatus("disconnected");
      setError(errorText(err, "Couldn't connect to the wallet."));
    }
  }, []);

  const disconnect = useCallback(async () => {
    const d = feature<DisconnectFeature>(wallet, StandardDisconnect);
    try {
      await d?.disconnect();
    } catch {
      /* best effort */
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    setWallet(null);
    setAccount(null);
    setStatus("disconnected");
  }, [wallet]);

  /* ---------------- transaction signing (never sending) ---------------- */
  const signFeature = feature<SolanaSignTransactionFeature>(wallet, SolanaSignTransaction);
  const canSignTransaction = !!(
    signFeature &&
    account?.features.includes(SolanaSignTransaction) !== false &&
    signFeature.supportedTransactionVersions.includes(0)
  );

  const signTransaction = useCallback(
    async (tx: Uint8Array) => {
      if (!signFeature || !account) throw new Error("This wallet can't sign transactions here.");
      const [out] = await signFeature.signTransaction({ account, transaction: tx, chain: SOLANA_MAINNET });
      return out.signedTransaction;
    },
    [signFeature, account],
  );

  /* ---------------- SIWS session ---------------- */
  useEffect(() => {
    let alive = true;
    fetch("/api/siws/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { address: null }))
      .then((j: { address: string | null }) => {
        if (!alive) return;
        setSessionAddress(j.address ?? null);
        setSessionStatus(j.address ? "verified" : "anonymous");
      })
      .catch(() => alive && setSessionStatus("anonymous"));
    return () => {
      alive = false;
    };
  }, []);

  const signIn = useCallback(async (): Promise<boolean> => {
    if (!wallet || !account) {
      setSessionError("Connect a wallet first.");
      return false;
    }
    setSessionError(null);
    setSessionStatus("signing");
    try {
      const nonceRes = await fetch("/api/siws/nonce", { cache: "no-store" });
      if (!nonceRes.ok) throw new Error("Couldn't start sign-in. Try again.");
      const ch = (await nonceRes.json()) as SiwsChallenge;

      let address = account.address;
      let signedMessage: Uint8Array;
      let signature: Uint8Array;
      const siws = feature<SolanaSignInFeature>(wallet, SolanaSignIn);
      const sm = feature<SolanaSignMessageFeature>(wallet, SolanaSignMessage);
      if (siws) {
        const [out] = await siws.signIn({
          domain: ch.domain,
          address: account.address,
          statement: ch.statement,
          uri: ch.uri,
          version: ch.version,
          chainId: ch.chainId,
          nonce: ch.nonce,
          issuedAt: ch.issuedAt,
        });
        address = out.account.address;
        signedMessage = out.signedMessage;
        signature = out.signature;
      } else if (sm) {
        const text = buildSiwsMessage({
          domain: ch.domain,
          address: account.address,
          statement: ch.statement,
          uri: ch.uri,
          version: ch.version,
          chainId: ch.chainId,
          nonce: ch.nonce,
          issuedAt: ch.issuedAt,
        });
        const [out] = await sm.signMessage({ account, message: new TextEncoder().encode(text) });
        signedMessage = out.signedMessage;
        signature = out.signature;
      } else {
        throw new Error("This wallet doesn't support message signing.");
      }

      const res = await fetch("/api/siws/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, signedMessage: base64.encode(signedMessage), signature: base64.encode(signature) }),
      });
      const j = (await res.json().catch(() => ({}))) as { address?: string; error?: string };
      if (!res.ok || !j.address) throw new Error(j.error ?? "Sign-in failed.");
      setSessionAddress(j.address);
      setSessionStatus("verified");
      return true;
    } catch (err) {
      setSessionError(errorText(err, "Sign-in failed."));
      setSessionStatus(sessionAddress ? "verified" : "error");
      return false;
    }
  }, [wallet, account, sessionAddress]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/siws/logout", { method: "POST" });
    } finally {
      setSessionAddress(null);
      setSessionStatus("anonymous");
      setSessionError(null);
    }
  }, []);

  const value = useMemo<WalletContextValue>(
    () => ({
      wallets,
      wallet,
      account,
      address: account?.address ?? null,
      status,
      error,
      connect,
      disconnect,
      canSignTransaction,
      signTransaction,
      session: { address: sessionAddress, status: sessionStatus, error: sessionError, signIn, signOut },
    }),
    [wallets, wallet, account, status, error, connect, disconnect, canSignTransaction, signTransaction, sessionAddress, sessionStatus, sessionError, signIn, signOut],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}
