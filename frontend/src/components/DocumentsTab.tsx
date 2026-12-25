import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import UploadIcon from '@mui/icons-material/Upload';
import DownloadIcon from '@mui/icons-material/Download';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import { errorText } from './platform/shared';
import type { Document, DocumentType } from '../types';

const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  bill_of_lading: 'Bill of Lading',
  customs_form: 'Customs Form',
  inspection_report: 'Inspection Report',
  duty_receipt: 'Duty Receipt',
  release_order: 'Release Order',
  client_id: 'Client ID',
  power_of_attorney: 'Power of Attorney',
  other: 'Other',
};

export default function DocumentsTab({ shipmentId }: { shipmentId: number }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const canDelete = !readOnly && (user?.role === 'owner' || user?.role === 'manager');
  const fileRef = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState<DocumentType>('other');
  const [uploadError, setUploadError] = useState('');

  const { data: docs, isLoading } = useQuery<Document[]>({
    queryKey: ['documents', shipmentId],
    queryFn: () => api.get(`/shipments/${shipmentId}/documents`).then((r) => r.data),
  });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      form.append('doc_type', docType);
      return api.post(`/shipments/${shipmentId}/documents`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents', shipmentId] });
      setUploadError('');
    },
    onError: (e) => setUploadError(errorText(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: (docId: number) => api.delete(`/shipments/${shipmentId}/documents/${docId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['documents', shipmentId] }),
  });

  // Fetched through the API client so the access token is sent; a plain link can't do that.
  const download = async (doc: Document) => {
    try {
      const res = await api.get(`/shipments/${shipmentId}/documents/${doc.id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = doc.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setUploadError('');
    } catch {
      setUploadError('Download failed. Please try again.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) uploadMutation.mutate(file);
    e.target.value = '';
  };

  if (isLoading) return <CircularProgress />;

  return (
    <Box>
      {/* Upload section */}
      {!readOnly && (<Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={600} mb={2}>Upload Document</Typography>
          {uploadError && <Alert severity="error" sx={{ mb: 1 }}>{uploadError}</Alert>}
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
            <Select
              size="small"
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocumentType)}
              sx={{ minWidth: 180 }}
            >
              {Object.entries(DOC_TYPE_LABELS).map(([value, label]) => (
                <MenuItem key={value} value={value}>{label}</MenuItem>
              ))}
            </Select>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
              onChange={handleFileChange}
            />
            <Button
              variant="outlined"
              startIcon={<UploadIcon />}
              onClick={() => fileRef.current?.click()}
              disabled={uploadMutation.isPending}
            >
              {uploadMutation.isPending ? 'Uploading...' : 'Choose File'}
            </Button>
          </Box>
          <Typography variant="caption" color="text.secondary" mt={1} display="block">
            Allowed: PDF, JPG, PNG, WEBP, DOC, DOCX — max 20MB
          </Typography>
        </CardContent>
      </Card>)}
      {readOnly && uploadError && <Alert severity="error" sx={{ mb: 2 }}>{uploadError}</Alert>}

      {/* Document list */}
      {docs?.length === 0 ? (
        <Typography color="text.secondary">No documents uploaded yet.</Typography>
      ) : (
        docs?.map((doc) => (
          <Card key={doc.id} sx={{ mb: 1 }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: '12px !important' }}>
              <Box>
                <Typography variant="body2" fontWeight={600}>{doc.filename}</Typography>
                <Chip
                  label={DOC_TYPE_LABELS[doc.doc_type]}
                  size="small"
                  variant="outlined"
                  sx={{ mt: 0.5 }}
                />
                {doc.file_size_bytes && (
                  <Typography variant="caption" color="text.secondary" ml={1}>
                    {(doc.file_size_bytes / 1024).toFixed(0)} KB
                  </Typography>
                )}
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  size="small"
                  startIcon={<DownloadIcon />}
                  onClick={() => download(doc)}
                >
                  Download
                </Button>
                {canDelete && <Button
                  size="small"
                  color="error"
                  startIcon={<DeleteIcon />}
                  onClick={() => {
                    if (confirm('Delete this document?')) deleteMutation.mutate(doc.id);
                  }}
                >
                  Delete
                </Button>}
              </Box>
            </CardContent>
          </Card>
        ))
      )}
    </Box>
  );
}
