import { getSession, type Credentials } from "@/shared/api";
import type { User } from "./types";

export type ProfileResult = { user: User; error?: never } | { user?: never; error: unknown };

/** Результат старого запроса профиля не должен затронуть новую сессию. */
export async function loadSessionProfile(
  session: Credentials,
  getProfile: () => Promise<User>,
  onResult: (result: ProfileResult) => void,
): Promise<void> {
  try {
    const user = await getProfile();
    if (getSession() === session) onResult({ user });
  } catch (error) {
    if (getSession() === session) onResult({ error });
  }
}
