/**
 * Axios API client.
 *
 * Token storage: localStorage (acceptable for a business app with trained staff).
 * Tokens are set as Authorization headers — not cookies — to avoid CSRF risk.
 * Refresh token rotation is implemented below.
 */
import axios, { type AxiosError } from 'axios';
import type { TokenResponse } from '../types';

// In Docker: vite proxies /api to backend. In dev: set VITE_API_URL in .env
const BASE_URL = import.meta.env.VITE_API_URL || '/api';

export const api = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

// --- Token management ---

export const tokenStorage = {
  getAccess: () => localStorage.getItem('vcms_access_token'),
  getRefresh: () => localStorage.getItem('vcms_refresh_token'),
  set: (tokens: TokenResponse) => {
    localStorage.setItem('vcms_access_token', tokens.access_token);
    localStorage.setItem('vcms_refresh_token', tokens.refresh_token);
  },
  clear: () => {
    localStorage.removeItem('vcms_access_token');
    localStorage.removeItem('vcms_refresh_token');
  },
};

// --- Request interceptor: attach access token ---
api.interceptors.request.use((config) => {
  const token = tokenStorage.getAccess();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// --- Response interceptor: refresh on 401 ---
let isRefreshing = false;
let failedQueue: Array<{ resolve: (v: string) => void; reject: (e: unknown) => void }> = [];

function processQueue(error: unknown, token: string | null) {
  failedQueue.forEach((p) => (error ? p.reject(error) : p.resolve(token!)));
  failedQueue = [];
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as typeof error.config & { _retry?: boolean };

    // A 401 from these means "wrong credentials", not "session expired".
    const isCredentialCall = /\/auth\/(login|login\/two-factor|signup|accept-invite)$/.test(original?.url ?? '');

    if (error.response?.status !== 401 || original._retry || isCredentialCall) {
      return Promise.reject(error);
    }

    const refreshToken = tokenStorage.getRefresh();
    if (!refreshToken) {
      tokenStorage.clear();
      window.location.href = '/login';
      return Promise.reject(error);
    }

    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      }).then((token) => {
        original.headers!.Authorization = `Bearer ${token}`;
        return api(original);
      });
    }

    original._retry = true;
    isRefreshing = true;

    try {
      const { data } = await axios.post<TokenResponse>(`${BASE_URL}/auth/refresh`, null, {
        headers: { Authorization: `Bearer ${refreshToken}` },
      });
      tokenStorage.set(data);
      processQueue(null, data.access_token);
      original.headers!.Authorization = `Bearer ${data.access_token}`;
      return api(original);
    } catch (refreshError) {
      processQueue(refreshError, null);
      tokenStorage.clear();
      window.location.href = '/login';
      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  },
);
