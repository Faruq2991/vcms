import type { DocumentType, IssueType, Move, PaarStatus, Shipment, Stage } from './types';

export const STAGES: Record<Stage, { label: string; meaning: string }> = {
  in_transit: { label: 'In transit', meaning: 'The cargo is still on its way' },
  arrived: { label: 'Arrived', meaning: 'The cargo has landed' },
  duty_paid: { label: 'Duty paid', meaning: 'Customs duty has been paid' },
  examination: { label: 'Examination', meaning: 'Waiting for or going through customs examination' },
  released: { label: 'Released', meaning: 'Customs has released the cargo' },
  picked_up: { label: 'Picked up', meaning: 'The cargo has left the port' },
};
export const STAGE_ORDER = Object.keys(STAGES) as Stage[];
export const nextStage = (s: Shipment): Stage | undefined => STAGE_ORDER[STAGE_ORDER.indexOf(s.stage) + 1];

/** Runs beside the stages, for containers only. */
export const PAAR: Record<PaarStatus, string> = { not_applied: 'PAAR not applied yet', applied: 'PAAR applied', approved: 'PAAR approved' };
export const PAAR_ORDER = Object.keys(PAAR) as PaarStatus[];
/** A container's PAAR must be approved before duty is paid. The server enforces the same rule. */
export const needsPaar = (stage: Stage) => STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf('duty_paid');
export const isPaarMove = (m: Move): m is `paar_${PaarStatus}` => m.startsWith('paar_');
export const moveLabel = (m: Move) => (isPaarMove(m) ? PAAR[m.slice(5) as PaarStatus] : STAGES[m]?.label ?? m);

/** Today on this device, as a date field wants it. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Due in 8 days", "Due today", "3 days late". Dates only, so the time of day doesn't matter. */
export function due(expected: string | null | undefined): string {
  if (!expected) return 'No arrival date yet';
  const left = Math.round((Date.parse(expected) - Date.parse(todayIso())) / 86_400_000);
  if (left < 0) return `${days(-left)} late`;
  return left === 0 ? 'Due today' : left === 1 ? 'Due tomorrow' : `Due in ${days(left)}`;
}

/** "less than an hour", "5 hours", "3 days" */
export function howLong(from: string, to: string | number = Date.now()): string {
  const hours = Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 3_600_000);
  if (hours < 1) return 'less than an hour';
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

export const ISSUES: Record<IssueType, string> = {
  officer_assignment: 'Waiting for officer assignment',
  officer_availability: 'Waiting for the examination officer',
  customs_query: 'Customs query',
  duty_reassessment: 'Duty reassessment',
  document_rejected: 'Document rejected, resubmission needed',
  other: 'Other issue',
};

export const DOCUMENTS: Record<DocumentType, string> = {
  bill_of_lading: 'Bill of lading',
  form_m: 'Form M',
  commercial_invoice: 'Commercial invoice',
  paar: 'PAAR',
  duty_receipt: 'Duty payment receipt',
  release_order: 'Release order',
  customs_form: 'Customs form',
  inspection_report: 'Inspection report',
  client_id: 'Client ID',
  power_of_attorney: 'Power of attorney',
  other: 'Other',
};

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
/** days_left is 0 on the last free day and negative once demurrage is running. */
export function freeDays(left: number): string {
  if (left < 0) return `${days(-left)} over`;
  return left === 0 ? 'Last free day' : `${days(left)} left`;
}

export const cleanVin = (v: string) => v.toUpperCase().replace(/\s/g, '');
export const cleanContainer = (v: string) => v.toUpperCase().replace(/[\s\-/]/g, '');

export function vinProblem(vin: string): string {
  if (!vin) return '';
  if (/[IOQ]/.test(vin)) return 'A VIN never contains I, O or Q. Check for 1 or 0.';
  if (/[^A-Z0-9]/.test(vin)) return 'Only letters and numbers';
  return vin.length === 17 ? '' : `${vin.length} of 17 characters`;
}

/** Shipping containers end in a check digit, worked out from the other ten characters (ISO 6346). */
export function containerProblem(no: string): { error?: string; warning?: string } {
  if (!no) return {};
  if (!/^[A-Z]{4}\d{7}$/.test(no)) return { error: '4 letters then 7 numbers, for example MSCU1234566' };
  const value = (c: string) => {
    if (/\d/.test(c)) return Number(c);
    const n = c.charCodeAt(0) - 55; // A = 10; values skip 11, 22 and 33
    return n + Math.floor((n - 1) / 10);
  };
  const sum = [...no.slice(0, 10)].reduce((t, c, i) => t + value(c) * 2 ** i, 0);
  return (sum % 11) % 10 === Number(no[10]) ? {} : { warning: "The last digit doesn't match the rest. Check for a typing mistake." };
}
