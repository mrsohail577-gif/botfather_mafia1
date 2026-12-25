import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth, type User } from 'firebase/auth';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;

export async function initFirebaseAuth(): Promise<Auth> {
  if (authInstance) return authInstance;
  const resp = await fetch('/api/firebase-config');
  if (!resp.ok) {
    throw new Error('Authentication configuration is unavailable on the server.');
  }
  const cfg = await resp.json();
  appInstance = getApps().length ? getApps()[0] : initializeApp(cfg);
  authInstance = getAuth(appInstance);
  return authInstance;
}

export function normalizeLoopbackHost(): boolean {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
    window.location.replace(url.toString());
    return true;
  }
  return false;
}

export async function signInWithGooglePopup(auth: Auth): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(auth: Auth): Promise<void> {
  await signOut(auth);
}
