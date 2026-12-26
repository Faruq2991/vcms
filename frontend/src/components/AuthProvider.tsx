import React, { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, tokenStorage } from '../services/api';
import type { TokenResponse, User } from '../types';
import { AuthContext, type SignupData } from '../hooks/useAuth';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!tokenStorage.getAccess()) {
      setIsLoading(false);
      return;
    }
    api.get<User>('/auth/me')
      .then((res) => setUser(res.data))
      .catch((err) => {
        // Only drop the session if the server rejected it, not on a network blip or 429.
        if ([401, 403].includes(err?.response?.status)) tokenStorage.clear();
      })
      .finally(() => setIsLoading(false));
  }, []);

  // Pick up changes such as a confirmed payment when the person returns to the tab.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible' && tokenStorage.getAccess()) {
        api.get<User>('/auth/me').then((res) => setUser(res.data)).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  const finish = useCallback(async (tokens: TokenResponse) => {
    tokenStorage.set(tokens);
    const me = await api.get<User>('/auth/me');
    setUser(me.data);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post('/auth/login', { email, password });
    if (data.two_factor_challenge) return { token: data.two_factor_challenge as string, canTrust: !!data.can_trust_device };
    await finish(data);
    return null;
  }, [finish]);

  const answerTwoFactor = useCallback(async (challenge: string, code: string, trustDevice: boolean) => {
    const { data } = await api.post<TokenResponse>('/auth/login/two-factor', { challenge, code, trust_device: trustDevice });
    await finish(data);
  }, [finish]);

  const refreshUser = useCallback(async () => {
    setUser((await api.get<User>('/auth/me')).data);
  }, []);

  const signup = useCallback(async (payload: SignupData) => {
    const { data } = await api.post<TokenResponse>('/auth/signup', payload);
    await finish(data);
  }, [finish]);

  const acceptInvite = useCallback(async (token: string, full_name: string, password: string) => {
    const { data } = await api.post<TokenResponse>('/auth/accept-invite', { token, full_name, password });
    await finish(data);
  }, [finish]);

  const logout = useCallback(() => {
    queryClient.clear(); // the next person on this browser must not see cached records
    tokenStorage.clear();
    setUser(null);
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, answerTwoFactor, refreshUser, signup, acceptInvite, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
