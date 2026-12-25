// ============================================================
// Shared TypeScript types — mirrors backend Pydantic schemas
// ============================================================

export type UserRole = 'platform_admin' | 'owner' | 'manager' | 'staff';

export type OrgStatus = 'active' | 'trial' | 'trial_ended' | 'overdue' | 'suspended';

export interface Organisation {
  id: number;
  name: string;
  account_type: 'individual' | 'company';
  status: OrgStatus;
  plan_name: string;
  total_seats: number;
  access_ends_at?: string | null;
  is_read_only: boolean;
}

export interface Plan {
  id: number;
  name: string;
  description: string;
  price_ngn: number;
  seat_limit: number;
  features: string[];
  is_published: boolean;
}

export interface PlanAdmin extends Plan { organisations: number }

export interface SubscriptionPayment {
  id: number;
  plan_name: string;
  months: number;
  amount_ngn: number;
  method: string;
  reference?: string | null;
  paid_at: string;
  period_start: string;
  period_end: string;
  voided_at?: string | null;
}

export interface UpgradeRequest {
  id: number;
  organisation_id: number;
  organisation_name: string;
  plan_id: number;
  plan_name: string;
  months: number;
  note?: string | null;
  requested_by?: string | null;
  created_at: string;
}

export interface OrgSummary {
  id: number;
  name: string;
  account_type: 'individual' | 'company';
  status: OrgStatus;
  plan_id: number | null;
  plan_name: string;
  seats_used: number;
  total_seats: number;
  extra_seats: number;
  trial_ends_at: string | null;
  paid_until: string | null;
  access_ends_at: string | null;
  last_active_at: string | null;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
}

export interface OrgDetail extends OrgSummary {
  plan_features: string[];
  plan_price_ngn: number | null;
  vehicles_total: number;
  vehicles_this_month: number;
  members: Array<{ id: number; full_name: string; email: string; role: UserRole; is_active: boolean; last_active_at: string | null }>;
  payments: SubscriptionPayment[];
  voidable_payment_id: number | null;
  open_request: UpgradeRequest | null;
  history: Array<{ id: number; action: string; changes: Record<string, string | number> | null; created_at: string; by: string | null }>;
}

export interface TrendMonth { month: string; signups: number; vehicles: number; revenue: number }

export interface PlatformOverview {
  counts: Record<OrgStatus | 'total', number>;
  recurring_ngn: number;
  active_users_30d: number;
  trend: TrendMonth[];
  schedule: OrgSummary[];
  requests: UpgradeRequest[];
  published_plans: number;
  payment_instructions_set: boolean;
}

export interface PlatformSettings { payment_instructions: string; support_contact: string }

export interface Billing extends PlatformSettings {
  organisation: Organisation;
  plan_id: number | null;
  seats_used: number;
  plans: Plan[];
  payments: SubscriptionPayment[];
  open_request: UpgradeRequest | null;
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
  voided_at?: string | null;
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
