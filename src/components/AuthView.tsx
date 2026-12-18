import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { LogIn, Loader2, Clock } from 'lucide-react';

export function AuthView({ onReturnToStorefront }: { onReturnToStorefront?: () => void } = {}) {
  const { user, profile, loading, signInWithGoogle, signOut, markAdminLoginSession } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setIsGoogleSigningIn(true);
    try {
      await signInWithGoogle();
      markAdminLoginSession();
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Google sign-in popup was closed before completing.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('This domain needs to be added to Authorized Domains in Firebase Authentication.');
      } else {
        setAuthError(err?.message || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setIsSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password.trim());
      markAdminLoginSession();
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/operation-not-allowed') {
        setAuthError('Email/Password sign-in is not enabled in Firebase Console. Try "Continue with Google" below.');
      } else if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found') {
        setAuthError('Invalid email or password. You can also sign in with Google or click "Developer: Seed System Accounts" below.');
      } else if (err.code === 'auth/too-many-requests') {
        setAuthError('Too many failed attempts. Please wait a minute or sign in with Google.');
      } else if (err.code === 'auth/network-request-failed') {
        setAuthError('Network error while connecting to authentication service. Check your connection and try again.');
      } else {
        setAuthError(err?.message || 'Invalid email or password.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
      </div>
    );
  }

  if (user && profile && !profile.isActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full text-center">
          <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <Clock className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 mb-2">Account Pending Approval</h2>
          <p className="text-slate-600 mb-6">
            Your account has been created, but it requires administrator approval before you can access the system.
          </p>
          <button
            onClick={signOut}
            className="w-full py-3 bg-slate-100 text-slate-700 font-semibold rounded-xl hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full text-center">
        <div className="flex justify-center mb-6">
          <div className="bg-indigo-600 w-16 h-16 rounded-2xl flex items-center justify-center transform rotate-3 shadow-lg">
            <div className="bg-white w-8 h-8 rounded-lg transform -rotate-6" />
          </div>
        </div>
        <h1 className="text-2xl font-bold text-slate-900 mb-2">Welcome to SRK Modular Furniture co.</h1>
        <p className="text-slate-500 mb-6">Sign in to manage orders, inventory, and operations.</p>

        {authError && (
          <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm border border-red-100 mb-5 text-left">
            {authError}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isGoogleSigningIn || isSigningIn}
          className="w-full py-3 px-4 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-2.5 shadow-2xs cursor-pointer mb-5"
        >
          {isGoogleSigningIn ? (
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          ) : (
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
            </svg>
          )}
          Continue with Google
        </button>

        <div className="relative flex items-center justify-center mb-5">
          <div className="border-t border-slate-200 w-full" />
          <span className="bg-white px-3 text-xs font-medium text-slate-400 uppercase tracking-wider shrink-0">
            or with email
          </span>
          <div className="border-t border-slate-200 w-full" />
        </div>

        <form onSubmit={handleEmailSignIn} className="space-y-4 mb-6 text-left">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
            <input 
              type="email" 
              value={email}
              onChange={(e) => setEmail(e.target.value.trim())}
              required
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
              placeholder="Enter your email"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
            <input 
              type="password" 
              value={password}
              onChange={(e) => setPassword(e.target.value.trim())}
              required
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
              placeholder="Enter your password"
            />
          </div>
          <button
            type="submit"
            disabled={isSigningIn || isGoogleSigningIn}
            className="w-full py-3 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSigningIn ? <Loader2 className="w-5 h-5 animate-spin" /> : <LogIn className="w-5 h-5" />}
            Sign In
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-slate-100 flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (onReturnToStorefront) {
                onReturnToStorefront();
                return;
              }
              try {
                localStorage.setItem('srk_active_tab', 'Storefront');
              } catch {}
              window.history.pushState({}, '', '/');
              window.location.reload();
            }}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
          >
            ← Return to Public Storefront Showroom
          </button>
          <button
            type="button"
            onClick={async () => {
              setAuthError('Seeding users... please wait.');
              try {
                const res = await fetch('/api/seed-users', { method: 'POST' });
                const data = await res.json();
                if (data.results && data.results.some((r: any) => r.status === 'error' && r.error === 'OPERATION_NOT_ALLOWED')) {
                  setAuthError('Failed: You must enable "Email/Password" in Firebase Auth Console first, or use "Continue with Google" above.');
                } else if (data.success) {
                  setAuthError('Users seeded successfully! You can now log in.');
                } else {
                  setAuthError(data.error || 'Unknown error occurred.');
                }
              } catch (e: any) {
                setAuthError(e.message);
              }
            }}
            className="text-xs text-slate-400 hover:text-indigo-600 underline cursor-pointer"
          >
            Developer: Seed System Accounts
          </button>
        </div>
      </div>
    </div>
  );
}
