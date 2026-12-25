import React, { useState } from 'react';
import { ExternalLink, LogIn, Moon, Sun } from 'lucide-react';
import type { Auth } from 'firebase/auth';
import { AgentCore3D } from './AgentCore3D';
import { BrandLogo } from './BrandLogo';
import { normalizeLoopbackHost, signInWithGooglePopup } from '../lib/firebase';
import type { ThemeMode } from '../types';

interface Props {
  auth: Auth | null;
  error: string;
  loading: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onAuthError: (msg: string) => void;
}

export const SignInView: React.FC<Props> = ({
  auth,
  error,
  loading,
  theme,
  onToggleTheme,
  onAuthError,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [showBrowserFallback, setShowBrowserFallback] = useState(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  });

  const standaloneUrl = (() => {
    const u = new URL(window.location.href);
    if (u.hostname === '127.0.0.1') u.hostname = 'localhost';
    return u.toString();
  })();

  const handleGoogleSignIn = async () => {
    if (normalizeLoopbackHost() || !auth) return;
    setSigningIn(true);
    onAuthError('');
    try {
      await signInWithGooglePopup(auth);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = (err as { message?: string })?.message || 'Google Sign-In failed.';
      onAuthError(msg);
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowBrowserFallback(true);
      }
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="signin-stage">
      <div className="signin-theme-corner">
        <button
          type="button"
          className="bm-icon-btn"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>
      </div>

      <div className="signin-monolith">
        <AgentCore3D size={146} active={signingIn || loading} />
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <BrandLogo size={28} />
          <h1>Botfather Mafia</h1>
        </div>
        <p>
          Private single-owner AI orchestrator. Verify your Google account to enter.
        </p>

        {error && (
          <div className="studio-notice warm" role="alert" style={{ width: '100%', textAlign: 'left' }}>
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          className="btn-3d btn-3d-orange"
          style={{ width: '100%', minHeight: 50, fontSize: '0.96rem', borderRadius: 16 }}
          disabled={loading || signingIn || !auth}
          onClick={handleGoogleSignIn}
        >
          <LogIn size={18} />
          {loading ? 'Preparing studio...' : signingIn ? 'Verifying...' : 'Sign in with Google'}
        </button>

        {showBrowserFallback && (
          <a
            href={standaloneUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-3d btn-3d-ghost btn-3d-sm"
            style={{ width: '100%', textDecoration: 'none' }}
          >
            <ExternalLink size={15} />
            Open in Browser to Sign In
          </a>
        )}
      </div>
    </div>
  );
};
