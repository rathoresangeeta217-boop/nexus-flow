import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { UserProfile, getUserProfile, createUserProfile, resolveDefaultUserIdentity } from '../lib/users';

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
      setProfile(p);
    }
  };

  useEffect(() => {
    // Safety timer: Ensure loading never stays true indefinitely
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 2000);

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      clearTimeout(safetyTimer);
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
        try {
          // Timeout after 2.5s if Firestore connection stalls
          const fetchPromise = getUserProfile(currentUser.uid);
          const timeoutPromise = new Promise<UserProfile | null>((resolve) => 
            setTimeout(() => resolve(null), 2500)
          );

          let p = await Promise.race([fetchPromise, timeoutPromise]);
          const {
            defaultRole,
            defaultName,
            isKnownSuperAdmin,
            isKnownAdmin,
            isKnownSalesExec
          } = resolveDefaultUserIdentity(currentUser.email, p?.displayName || currentUser.displayName);

          if (p) {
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
          } else {
            const pData: UserProfile = {
              uid: currentUser.uid,
              email: currentUser.email || '',
              displayName: currentUser.displayName || defaultName,
              role: defaultRole,
              isActive: true,
            };
            try {
              await createUserProfile(pData);
            } catch (createErr) {
              console.warn("Could not save user profile to firestore", createErr);
            }
            p = pData;
          }
          setProfile(p);
        } catch (err: any) {
          console.warn("Error fetching/creating profile", err);
          const { defaultRole, defaultName } = resolveDefaultUserIdentity(
            currentUser.email,
            currentUser.displayName
          );

          setProfile({
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || defaultName,
            role: defaultRole,
            isActive: true,
          });
        }
      } else {
        setProfile(null);
        clearAdminLoginSession();
      }
      setLoading(false);
    });
    return () => {
      clearTimeout(safetyTimer);
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      if (typeof window !== 'undefined' && isAdminRoutePath(window.location.pathname)) {
        markAdminLoginSession();
      }
    } catch (error) {
      console.error("Error signing in with Google", error);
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
