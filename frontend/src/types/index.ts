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
  shipments_total: number;
  shipments_this_month: number;
  members: Array<{ id: number; full_name: string; email: string; role: UserRole; is_active: boolean; last_active_at: string | null; email_verified: boolean; two_factor_enabled: boolean }>;
  payments: SubscriptionPayment[];
  voidable_payment_id: number | null;
  open_request: UpgradeRequest | null;
  history: Array<{ id: number; action: string; changes: Record<string, string | number> | null; created_at: string; by: string | null }>;
}

export interface TrendMonth { month: string; signups: number; shipments: number; revenue: number }

export interface PlatformOverview {
  counts: Record<OrgStatus | 'total', number>;
  recurring_ngn: number;
  active_users_30d: number;
  trend: TrendMonth[];
  schedule: OrgSummary[];
  requests: UpgradeRequest[];
  published_plans: number;
  payment_instructions_set: boolean;
  email_enabled: boolean;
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
  email_verified: boolean;
  two_factor_enabled: boolean;
  must_verify_email: boolean;
  must_set_up_two_factor: boolean;
  organisation?: Organisation | null;
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export type Stage = 'paar_applied' | 'paar_approved' | 'arrived' | 'duty_paid' | 'examination' | 'released' | 'picked_up';

export interface StageChange { from_stage: Stage | null; to_stage: Stage; reason: string | null; by: string | null; changed_at: string }

export interface Vehicle { vin: string; make: string; model: string; year: number; color?: string | null }

export interface Container { number: string; size?: string | null; cargo_description?: string | null; vehicles: Vehicle[] }

export interface ShipmentListItem {
  id: number;
  title: string;
  contents: string;
  stage: Stage;
  stage_changed_at: string;
  is_stuck: boolean;
  assigned_to_id?: number | null;
  assigned_to_name?: string | null;
  client_name: string;
  port: string;
  terminal?: string | null;
  bl_number?: string | null;
  arrival_date?: string | null;
  created_at: string;
}

export interface Shipment extends ShipmentListItem {
  expected_delivery?: string | null;
  vehicles: Vehicle[];
  containers: Container[];
  paar_number?: string | null;
  history: StageChange[];
  client_phone?: string | null;
  client_email?: string | null;
  notes?: string | null;
}

export interface Assignee { id: number; full_name: string; role: UserRole }

export interface Port { group: string; name: string; terminals: string[]; bonded: string[]; yours: string[] }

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
  shipment_id: number;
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
  shipment_id: number;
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
  shipments: {
    total: number;
    active: number;
    stuck: number;
    by_stage: Partial<Record<Stage, number>>;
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
    shipment_id?: number;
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
