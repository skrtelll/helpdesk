"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { getSession, subscribeSession, type Credentials } from "@/shared/api";
import { getMe } from "../api/userApi";
import { loadSessionProfile, type ProfileResult } from "./profile";
import type { User } from "./types";

interface Session {
  user: User | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

const Ctx = createContext<Session | null>(null);
const serverSnapshot = () => null;

export function SessionProvider({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribeSession, getSession, serverSnapshot);
  const [profile, setProfile] = useState<{ session: Credentials; result: ProfileResult } | null>(null);
  const [tick, setTick] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => { setHydrated(true); }, []);
  useEffect(() => {
    setProfile(null);
    if (!session) return;
    let cancelled = false;
    void loadSessionProfile(session, getMe, (result) => {
      if (!cancelled) setProfile({ session, result });
    });
    return () => { cancelled = true; };
  }, [session, tick]);

  const reload = useCallback(() => {
    setProfile(null);
    setTick((t) => t + 1);
  }, []);

  const result = profile?.session === session ? profile?.result : undefined;
  const user = result?.user ?? null;
  const error = result?.error;
  const loading = !hydrated || (session !== null && !result);
  const value = useMemo<Session>(() => ({ user, loading, error, reload }), [user, loading, error, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession вне SessionProvider");
  return v;
}
