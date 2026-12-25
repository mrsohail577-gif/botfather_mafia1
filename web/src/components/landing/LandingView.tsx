import React, { useState } from 'react';
import { ArrowRight, ExternalLink, LogIn, Moon, Sun } from 'lucide-react';
import type { Auth } from 'firebase/auth';
import { BrandLogo } from '../BrandLogo';
import { normalizeLoopbackHost, signInWithGooglePopup } from '../../lib/firebase';
import type { ThemeMode } from '../../types';
import { DeviceShowcase } from './DeviceShowcase';
import { EditorialBento } from './EditorialBento';

interface Props {
  auth: Auth | null;
  error: string;
  loading: boolean;
  theme: ThemeMode;
  isAuthenticated?: boolean;
  onEnterWorkspace?: () => void;
  onToggleTheme: () => void;
  onAuthError: (msg: string) => void;
}

/**
 * Editorial Web & Mobile Product Landing Page for Botfather Mafia.
 * Crafted with Asterix spacing discipline, 1px Hairline framing, Hallmark Light/Night surfaces,
 * and interactive Web + Mobile device frames.
 */
export const LandingView: React.FC<Props> = ({
  auth,
  error,
  loading,
  theme,
  isAuthenticated = false,
  onEnterWorkspace,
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

  const handlePrimaryAction = async () => {
    if (isAuthenticated && onEnterWorkspace) {
      onEnterWorkspace();
      return;
    }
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

  const primaryLabel = isAuthenticated
    ? 'Open Workspace'
    : loading
    ? 'Preparing...'
    : signingIn
    ? 'Verifying...'
    : 'Sign in with Google';

  return (
    <div className="ed-page">
      {/* Sticky Hairline Header */}
      <header className="ed-header">
        <div className="ed-header-inner">
          <a href="#top" className="ed-brand">
            <BrandLogo size={28} />
            <span>Botfather Mafia</span>
          </a>

          <nav className="ed-nav" aria-label="Landing navigation">
            <a href="#architecture" className="ed-nav-link">Architecture</a>
            <a href="#mobile" className="ed-nav-link">Mobile</a>
            <a href="#security" className="ed-nav-link">Security</a>
            <a href="#mesh" className="ed-nav-link">Device Mesh</a>
          </nav>

          <div className="ed-header-actions">
            <button
              type="button"
              className="hl-icon-btn"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <button
              type="button"
              className="hl-btn hl-btn-primary hl-btn-sm"
              disabled={!isAuthenticated && (loading || signingIn || !auth)}
              onClick={handlePrimaryAction}
            >
              {isAuthenticated ? <ArrowRight size={14} /> : <LogIn size={14} />}
              <span>{isAuthenticated ? 'Workspace' : 'Sign In'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Section 1 — Editorial Split Hero with Interactive Web + Mobile Device Frames */}
      <main id="top">
        <section className="ed-hero">
          <div className="ed-hero-grid">
            <div className="ed-hero-copy">
              <h1 className="ed-h1">
                Your private AI orchestrator, across web and mobile.
              </h1>
              <p className="ed-lead">
                Direct multiple frontier models, inspect and steer live agents, audit every output with Jev, and talk
                hands-free—locked strictly to a single verified owner.
              </p>

              {error && (
                <div className="ed-auth-alert" role="alert">
                  {error}
                </div>
              )}

              <div className="ed-cta-row">
                <button
                  type="button"
                  className="hl-btn hl-btn-amber"
                  disabled={!isAuthenticated && (loading || signingIn || !auth)}
                  onClick={handlePrimaryAction}
                >
                  {isAuthenticated ? <ArrowRight size={16} /> : <LogIn size={16} />}
                  <span>{primaryLabel}</span>
                </button>

                <a href="#architecture" className="hl-btn">
                  Explore Architecture
                </a>
              </div>

              {showBrowserFallback && !isAuthenticated && (
                <div>
                  <a
                    href={standaloneUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hl-btn hl-btn-sm"
                  >
                    <ExternalLink size={14} />
                    Open in Browser to Sign In
                  </a>
                </div>
              )}

              <div className="ed-hero-meta" aria-label="System architecture summary">
                <div className="ed-meta-pair">
                  <span className="ed-meta-val">1 Owner</span>
                  <span className="ed-meta-lbl">Strict Google Auth Lock</span>
                </div>
                <div className="ed-meta-pair">
                  <span className="ed-meta-val">4-Axis Jev</span>
                  <span className="ed-meta-lbl">Auto-Revise Quality Gate</span>
                </div>
                <div className="ed-meta-pair">
                  <span className="ed-meta-val">Fernet</span>
                  <span className="ed-meta-lbl">Zero-Echo Key Vault</span>
                </div>
              </div>
            </div>

            <div className="ed-hero-stage">
              <DeviceShowcase />
            </div>
          </div>
        </section>

        {/* Sections 2–5: Spec Strip, Hairline Bento, Mobile Showcase, Phase 2 Mesh */}
        <EditorialBento />

        {/* Closing Hairline CTA Gate */}
        <section className="ed-section">
          <div className="ed-section-frame">
            <div className="ed-closing">
              <div>
                <h2 className="ed-h2" style={{ maxWidth: '28ch' }}>
                  Ready to step into your private command workspace?
                </h2>
                <p className="ed-body">
                  Verify your owner Google account to open live sessions, encrypted keys, Jev scorecards, and voice
                  orchestration.
                </p>
              </div>
              <div className="ed-cta-row">
                <button
                  type="button"
                  className="hl-btn hl-btn-amber"
                  disabled={!isAuthenticated && (loading || signingIn || !auth)}
                  onClick={handlePrimaryAction}
                >
                  {isAuthenticated ? <ArrowRight size={16} /> : <LogIn size={16} />}
                  <span>{primaryLabel}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="ed-footer">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <BrandLogo size={20} />
          <span style={{ color: 'var(--ed-ink-strong)', fontWeight: 600 }}>Botfather Mafia</span>
        </div>
        <span>Single-owner private orchestrator · Web &amp; Mobile</span>
      </footer>
    </div>
  );
};
