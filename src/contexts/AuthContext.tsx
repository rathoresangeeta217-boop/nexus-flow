import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  UserProfile,
  getUserProfile,
  createUserProfile,
  resolveDefaultUserIdentity,
  subscribeToUserProfile,
} from '../lib/users';

const ADMIN_LOGIN_SESSION_KEY = 'srk_admin_login_session';

const isAdminRoutePath = (pathname: string) =>
  /^\/adminlogin\/?$/i.test(pathname) || /^\/admin(\/|$)/i.test(pathname);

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
    if (user) {
      const p = await getUserProfile(user.uid);
      if (p) setProfile(p);
    }
  };

  useEffect(() => {
    let active = true;
    let authGeneration = 0;
    let unsubscribeProfile: (() => void) | null = null;
    // Hard safety timer: Ensure loading NEVER stays true indefinitely even if Auth/Firestore stalls
    const safetyTimer = setTimeout(() => {
      if (active) setLoading(false);
    }, 1500);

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

        // Immediately unblock UI with resolved identity profile while syncing Firestore in background
        const {
          defaultRole,
          defaultName,
          isKnownSuperAdmin,
          isKnownAdmin,
          isKnownSalesExec
        } = resolveDefaultUserIdentity(currentUser.email, currentUser.displayName);

        const optimisticProfile: UserProfile = {
          uid: currentUser.uid,
          email: currentUser.email || '',
          displayName: currentUser.displayName || defaultName,
          role: defaultRole,
          isActive: true,
        };
        setProfile((prev) => (prev && prev.uid === currentUser.uid ? prev : optimisticProfile));
        setLoading(false);

        try {
          const fetchResult = await Promise.race([
            getUserProfile(currentUser.uid).then((docProfile) => ({ timedOut: false as const, docProfile })),
            new Promise<{ timedOut: true; docProfile: null }>((resolve) =>
              setTimeout(() => resolve({ timedOut: true, docProfile: null }), 2500)
            ),
          ]);
          if (!active || gen !== authGeneration) return;

          if (fetchResult.docProfile) {
            let p = fetchResult.docProfile;
            if (isKnownSuperAdmin && p.role !== 'super_admin') {
              p = { ...p, role: 'super_admin' };
            } else if (isKnownAdmin && p.role !== 'admin' && p.role !== 'super_admin') {
              p = { ...p, role: 'admin' };
            } else if (
              isKnownSalesExec &&
              p.role !== 'sales_executive' &&
              p.role !== 'admin' &&
              p.role !== 'super_admin'
            ) {
              p = { ...p, role: 'sales_executive' };
            }
            setProfile(p);
          } else if (!fetchResult.timedOut) {
            // Only create profile doc if Firestore confirmed it doesn't exist (never on timeout)
            createUserProfile(optimisticProfile).catch((createErr) => {
              console.warn("Could not save user profile to firestore", createErr);
            });
          }
        } catch (err: any) {
          console.warn("Error fetching/creating profile", err);
        }

        // Subscribe to live profile updates so tab access / role changes apply immediately
        if (active && gen === authGeneration) {
          if (unsubscribeProfile) {
            unsubscribeProfile();
            unsubscribeProfile = null;
          }
          unsubscribeProfile = subscribeToUserProfile(currentUser.uid, (liveProfile) => {
            if (!active || gen !== authGeneration || !liveProfile) return;
            setProfile(liveProfile);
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
