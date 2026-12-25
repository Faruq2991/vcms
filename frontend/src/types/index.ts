// ============================================================
// Shared TypeScript types — mirrors backend Pydantic schemas
// ============================================================

export type UserRole = 'platform_admin' | 'owner' | 'manager' | 'staff';

export interface Organisation {
  id: number;
  name: string;
  account_type: 'individual' | 'company';
  plan: string;
  seat_limit: number;
  is_active: boolean;
  trial_ends_at?: string;
}

export interface Invite {
  id: number;
  email: string;
  role: UserRole;
  expires_at: string;
  created_at: string;
}

export interface User {
  organisation?: Organisation | null;
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export type VehicleStatus =
  | 'arrived'
  | 'under_inspection'
  | 'customs_hold'
  | 'cleared'
  | 'released'
  | 'delivered';

export interface Vehicle {
  id: number;
  vin: string;
  make: string;
  model: string;
  year: number;
  color?: string;
  port: string;
  terminal?: string;
  bl_number?: string;
  container_number?: string;
  arrival_date?: string;
  expected_delivery?: string;
  status: VehicleStatus;
  client_name: string;
  client_phone?: string;
  client_email?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface VehicleListItem {
  id: number;
  vin: string;
  make: string;
  model: string;
  year: number;
  status: VehicleStatus;
  client_name: string;
  port: string;
  arrival_date?: string;
  created_at: string;
}

export type DocumentType =
  | 'bill_of_lading'
  | 'customs_form'
  | 'inspection_report'
  | 'duty_receipt'
  | 'release_order'
  | 'client_id'
  | 'power_of_attorney'
  | 'other';

export interface Document {
  id: number;
  vehicle_id: number;
  doc_type: DocumentType;
  filename: string;
  mime_type?: string;
  file_size_bytes?: number;
  notes?: string;
  created_at: string;
}

export interface PaymentRecord {
  id: number;
  amount: number;
  currency: string;
  payment_method?: string;
  reference?: string;
  notes?: string;
  paid_at: string;
  created_at: string;
}

export interface Financials {
  id: number;
  vehicle_id: number;
  customs_duty: number;
  clearing_fee: number;
  port_charges: number;
  transport_fee: number;
  other_charges: number;
  total_cost: number;
  amount_paid: number;
  balance: number;
  currency: string;
  notes?: string;
  payments: PaymentRecord[];
  updated_at: string;
}

export interface DashboardData {
  vehicles: {
    total: number;
    active: number;
    by_status: Partial<Record<VehicleStatus, number>>;
  };
  financials: {
    total_billed: number;
    total_paid: number;
    outstanding: number;
  };
  recent_activity: Array<{
    id: number;
    action: string;
    entity_type: string;
    vehicle_id?: number;
    created_at: string;
  }>;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface ApiError {
  detail: string;
}
