import { auth, getAppCheckHeader } from './firebase';

/**
 * Returns Authorization Bearer + optional Firebase App Check headers for the signed-in user.
 * Returns null if no user is currently signed in.
 */
export async function getFirebaseBearerHeaders(
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const [token, appCheckHeader] = await Promise.all([
      user.getIdToken(),
      getAppCheckHeader(),
    ]);
    if (!token) return null;
    return {
      ...extraHeaders,
      ...appCheckHeader,
      Authorization: `Bearer ${token}`,
    };
  } catch {
    return null;
  }
}
