import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  UserProfile,
  UserRole,
  getUserProfile,
  isValidUserRole,
  subscribeToUserProfile,
} from '../lib/users';

const ADMIN_LOGIN_SESSION_KEY = 'srk_admin_login_session';

const isAdminRoutePath = (pathname: string) =>
  /^\/adminlogin\/?$/i.test(pathname) || /^\/admin(\/|$)/i.test(pathname);

/**
 * Extracts authoritative staff role & active status strictly from
 * server-signed Firebase Auth custom claims (NEVER from Firestore or email/name matching).
 */
async function readServerVerifiedClaims(
  firebaseUser: User,
  forceRefresh = false
): Promise<{ role: UserRole; isActive: boolean; hasApprovedClaim: boolean }> {
  try {
    const tokenResult = await firebaseUser.getIdTokenResult(forceRefresh);
    const rawRole = tokenResult?.claims?.role;
    const rawActive = tokenResult?.claims?.isActive;
    if (isValidUserRole(rawRole)) {
      return {
        role: rawRole,
        isActive: rawActive !== false,
        hasApprovedClaim: true,
      };
    }
  } catch (err) {
    console.warn('Could not read Firebase Auth custom claims:', err);
  }
  return {
    role: 'viewer',
    isActive: false,
    hasApprovedClaim: false,
  };
}

function buildClaimBoundProfile(
  firebaseUser: User,
  claims: { role: UserRole; isActive: boolean },
  metadataDoc?: UserProfile | null
): UserProfile {
  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email || metadataDoc?.email || '',
    displayName:
      metadataDoc?.displayName ||
      firebaseUser.displayName ||
      (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'User'),
    role: claims.role,
    isActive: claims.isActive,
    ...(Array.isArray(metadataDoc?.allowedTabs) ? { allowedTabs: metadataDoc.allowedTabs } : {}),
    ...(metadataDoc?.phoneNumber ? { phoneNumber: metadataDoc.phoneNumber } : {}),
    ...(metadataDoc?.department ? { department: metadataDoc.department } : {}),
  };
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  isAdminSession: boolean;
  markAdminLoginSession: () => void;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdminSession, setIsAdminSession] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ADMIN_LOGIN_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });

  const markAdminLoginSession = () => {
    try {
      localStorage.setItem(ADMIN_LOGIN_SESSION_KEY, '1');
    } catch {}
    setIsAdminSession(true);
  };

  const clearAdminLoginSession = () => {
    try {
      localStorage.removeItem(ADMIN_LOGIN_SESSION_KEY);
    } catch {}
    setIsAdminSession(false);
  };

  const refreshProfile = async () => {
    if (!user) return;
    const [claims, docMeta] = await Promise.all([
      readServerVerifiedClaims(user, true),
      getUserProfile(user.uid).catch(() => null),
    ]);
    setProfile(buildClaimBoundProfile(user, claims, docMeta));
  };

  useEffect(() => {
    let active = true;
    let authGeneration = 0;
    let unsubscribeProfile: (() => void) | null = null;
    // Hard safety timer: Ensure loading NEVER stays true indefinitely even if Auth/Firestore stalls
    const safetyTimer = setTimeout(() => {
      if (active) setLoading(false);
    }, 2000);

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      const gen = ++authGeneration;
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }
      setUser(currentUser);
      if (currentUser) {
        if (typeof window !== 'undefined' && isAdminRoutePath(window.location.pathname)) {
          markAdminLoginSession();
        } else {
          try {
            setIsAdminSession(localStorage.getItem(ADMIN_LOGIN_SESSION_KEY) === '1');
          } catch {
            setIsAdminSession(false);
          }
        }

        const verifiedClaims = await readServerVerifiedClaims(currentUser, false);
        if (!active || gen !== authGeneration) return;

        // Immediately set claim-verified profile (role & isActive strictly from token claims)
        setProfile(buildClaimBoundProfile(currentUser, verifiedClaims, null));
        setLoading(false);

        try {
          const docProfile = await Promise.race([
            getUserProfile(currentUser.uid).catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
          ]);
          if (!active || gen !== authGeneration) return;
          if (docProfile) {
            setProfile(buildClaimBoundProfile(currentUser, verifiedClaims, docProfile));
          }
        } catch (err: any) {
          console.warn('Error fetching user profile metadata:', err);
        }

        // Subscribe to non-privileged UI metadata updates (e.g. allowedTabs); role & isActive
        // always remain bound strictly to server-verified custom claims.
        if (active && gen === authGeneration) {
          if (unsubscribeProfile) {
            unsubscribeProfile();
            unsubscribeProfile = null;
          }
          unsubscribeProfile = subscribeToUserProfile(currentUser.uid, (liveDoc) => {
            if (!active || gen !== authGeneration) return;
            setProfile(buildClaimBoundProfile(currentUser, verifiedClaims, liveDoc));
          });
        }
      } else {
        setProfile(null);
        clearAdminLoginSession();
        setLoading(false);
      }
    });
    return () => {
      active = false;
      clearTimeout(safetyTimer);
      if (unsubscribeProfile) unsubscribeProfile();
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      markAdminLoginSession();
    } catch (error: any) {
      console.error("Error signing in with Google", error);
      const code = String(error?.code || '');
      if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('This domain is not yet authorized in Firebase Authentication settings.');
      } else {
        setAuthError(error?.message || 'Unable to sign in with Google right now.');
      }
      throw error;
    }
  };

  const signOut = async () => {
    clearAdminLoginSession();
    try {
      localStorage.setItem('srk_active_tab', 'Storefront');
    } catch {}
    await firebaseSignOut(auth);
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, authError, isAdminSession, markAdminLoginSession, signInWithGoogle, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
