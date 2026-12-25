import { createContext, useContext } from 'react';
import type { User } from '../types';

export interface SignupData {
  full_name: string;
  email: string;
  password: string;
  account_type: 'individual' | 'company';
  organisation_name?: string;
}

export interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (data: SignupData) => Promise<void>;
  acceptInvite: (token: string, full_name: string, password: string) => Promise<void>;
  logout: () => void;
}

/** True when the organisation's trial or plan has ended: hide anything that adds or changes records. */
export const useReadOnly = () => !!useAuth().user?.organisation?.is_read_only;

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
