import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export interface SignInResult {
  cancelled: boolean;
  error: string | null;
}

export async function signInWithGoogle(): Promise<SignInResult> {
  try {
    await signInWithPopup(auth, googleAuthProvider);
    return { cancelled: false, error: null };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { cancelled: true, error: null };
    }
    if (code === 'auth/popup-blocked') {
      return {
        cancelled: false,
        error: 'Your browser blocked the sign-in window. Please allow popups for this site and try again.',
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        cancelled: false,
        error: 'Unable to reach Google Sign-In. Check your internet connection and try again.',
      };
    }
    if (code === 'auth/unauthorized-domain') {
      return {
        cancelled: false,
        error: 'This preview domain is not authorized for Google Sign-In yet. Please try from the main workspace URL.',
      };
    }
    return {
      cancelled: false,
      error: 'Sign-in could not be completed right now. Please try again.',
    };
  }
}

export const logOut = () => signOut(auth);

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
  timeoutMs = 20000,
): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new ApiError('Please sign in to continue.', 401, 'unauthenticated');
  }

  const doFetch = async (forceRefresh: boolean) => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(input, {
        ...init,
        headers,
        signal: init.signal ?? controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await doFetch(false);
  if (res.status === 401) {
    // One silent ID token refresh retry on auth expiry
    res = await doFetch(true);
  }
  return res;
}

export async function apiJson<T>(
  input: string,
  init: RequestInit = {},
  timeoutMs = 20000,
): Promise<T> {
  const res = await authFetch(input, init, timeoutMs);
  const contentType = res.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const msg =
      (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
        ? payload.error
        : null) ?? `Request failed (${res.status})`;
    const code =
      payload && typeof payload === 'object' && 'code' in payload && typeof payload.code === 'string'
        ? payload.code
        : undefined;
    throw new ApiError(msg, res.status, code, payload);
  }
  return payload as T;
}
