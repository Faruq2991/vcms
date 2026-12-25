import { api } from './services/api';
import type { Document } from './types';

export const FILE_TYPES = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx';

/** Fetched through the API client so the sign-in is sent; a plain link can't do that. */
export async function downloadDocument(doc: Document): Promise<void> {
  const res = await api.get(`/shipments/${doc.shipment_id}/documents/${doc.id}/download`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = doc.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
