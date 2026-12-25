import type { Shipment, Stage } from './types';

export const STAGES: Record<Stage, { label: string; meaning: string }> = {
  paar_applied: { label: 'PAAR applied', meaning: 'Contents listed and the PAAR requested' },
  paar_approved: { label: 'PAAR approved', meaning: 'PAAR issued' },
  arrived: { label: 'Arrived', meaning: 'The cargo has landed' },
  duty_paid: { label: 'Duty paid', meaning: 'Customs duty has been paid' },
  examination: { label: 'Examination', meaning: 'Waiting for or going through customs examination' },
  released: { label: 'Released', meaning: 'Customs has released the cargo' },
  picked_up: { label: 'Picked up', meaning: 'The cargo has left the port' },
};
export const STAGE_ORDER = Object.keys(STAGES) as Stage[];
export const isPaar = (s: Stage) => s === 'paar_applied' || s === 'paar_approved';

/** PAAR applies only when there is a container. */
export const stagesFor = (hasContainer: boolean) => STAGE_ORDER.filter((s) => hasContainer || !isPaar(s));
export const nextStage = (s: Shipment): Stage | undefined => STAGE_ORDER[STAGE_ORDER.indexOf(s.stage) + 1];

/** "less than an hour", "5 hours", "3 days" */
export function howLong(from: string, to: string | number = Date.now()): string {
  const hours = Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 3_600_000);
  if (hours < 1) return 'less than an hour';
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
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
