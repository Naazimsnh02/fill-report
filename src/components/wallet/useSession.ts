"use client";

import { useWallet, type SessionStatus } from "./WalletProvider";

export interface UseSession {
  /** Address proven by a server-verified SIWS signature (httpOnly cookie), or null. */
  address: string | null;
  /** True when the server session matches the currently connected wallet. */
  verified: boolean;
  status: SessionStatus;
  error: string | null;
  /** Free: asks the wallet to sign a message (not a transaction). */
  signIn(): Promise<boolean>;
  signOut(): Promise<void>;
}

export function useSession(): UseSession {
  const { session, address: connected } = useWallet();
  return {
    address: session.address,
    verified: !!session.address && session.address === connected,
    status: session.status,
    error: session.error,
    signIn: session.signIn,
    signOut: session.signOut,
  };
}
