import type { ShipmentStatus } from './types';

export const SHIPMENT_STATUS: Record<ShipmentStatus, { label: string; color: string }> = {
  arrived: { label: 'Arrived', color: '#1565C0' },
  under_inspection: { label: 'Under inspection', color: '#B45309' },
  customs_hold: { label: 'Customs hold', color: '#B42318' },
  cleared: { label: 'Cleared', color: '#1B7F4B' },
  released: { label: 'Released', color: '#1B7F4B' },
  delivered: { label: 'Delivered', color: '#526272' },
};
export const STATUS_ORDER = Object.keys(SHIPMENT_STATUS) as ShipmentStatus[];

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
