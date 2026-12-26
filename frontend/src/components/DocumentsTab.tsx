import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import DescriptionIcon from '@mui/icons-material/Description';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import type { Document, DocumentType, Shipment } from '../types';
import { DOCUMENTS } from '../shipments';
import { FILE_TYPES, downloadDocument } from '../documents';
import { Badge, TINT } from './platform/look';
import { Panel, day, errorText } from './platform/shared';

const size = (bytes: number) => (bytes < 1_048_576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`);

export default function DocumentsTab({ shipment: s }: { shipment: Shipment }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const canDelete = !readOnly && user?.role !== 'staff';
  const file = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<DocumentType>(s.missing_documents[0] ?? 'other');
  const [deleting, setDeleting] = useState<Document | null>(null);
  const url = `/shipments/${s.id}/documents`;
  const { data, isLoading, error } = useQuery<Document[]>({ queryKey: ['documents', s.id], queryFn: () => api.get(url).then((r) => r.data) });
  const changed = () => {
    for (const key of [['documents', s.id], ['shipment', String(s.id)], ['issues', s.id], ['shipments'], ['dashboard']]) qc.invalidateQueries({ queryKey: key });
  };
  const upload = useMutation({
    mutationFn: ({ f, as }: { f: File; as: DocumentType }) => {
      const form = new FormData();
      form.append('file', f);
      form.append('doc_type', as);
      return api.post(url, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: changed,
  });
  const remove = useMutation({ mutationFn: (id: number) => api.delete(`${url}/${id}`), onSuccess: () => { setDeleting(null); changed(); } });
  const download = useMutation({ mutationFn: downloadDocument });
  const pick = (as: DocumentType) => { setType(as); file.current?.click(); };

  if (isLoading) return <CircularProgress />;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;
  const problem = upload.error ?? download.error;

  return (
    <>
      <input ref={file} type="file" hidden accept={FILE_TYPES} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate({ f, as: type }); e.target.value = ''; }} />
      {problem && <Alert severity="error" sx={{ mb: 2 }}>{errorText(problem)}</Alert>}

      {s.missing_documents.length > 0 && (
        <Panel title="Still missing" note="Usually needed by this stage.">
          {s.missing_documents.map((m) => (
            <Box key={m} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, py: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
              <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}><Badge Icon={UploadFileIcon} tint={TINT.amber} /><Typography sx={{ fontWeight: 650 }}>{DOCUMENTS[m]}</Typography></Box>
              {!readOnly && <Button size="small" variant="outlined" disabled={upload.isPending} onClick={() => pick(m)} aria-label={`Upload ${DOCUMENTS[m]}`}>Upload</Button>}
            </Box>
          ))}
        </Panel>
      )}

      <Panel title="Documents">
        {!readOnly && (
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 1 }}>
            <TextField select size="small" label="Type" value={type} onChange={(e) => setType(e.target.value as DocumentType)} sx={{ minWidth: 210 }}>
              {Object.entries(DOCUMENTS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
            </TextField>
            <Button variant="contained" disabled={upload.isPending} onClick={() => file.current?.click()}>{upload.isPending ? 'Uploading' : 'Choose file'}</Button>
            <Typography variant="body2" color="text.secondary">PDF, Word or photo, up to 20 MB</Typography>
          </Box>
        )}
        {data.length === 0 && <Typography color="text.secondary">Nothing uploaded yet.</Typography>}
        {data.map((d) => (
          <Box key={d.id} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, py: 1.25, borderTop: '1px solid', borderColor: 'divider', flexWrap: 'wrap' }}>
            <Box sx={{ minWidth: 0, flex: 1, display: 'flex', gap: 1.5, alignItems: 'center' }}><Badge Icon={DescriptionIcon} tint={TINT.green} /><Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 650 }}>{DOCUMENTS[d.doc_type]}{d.issue_id && ', for an issue'}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{d.filename}, {d.file_size_bytes ? `${size(d.file_size_bytes)}, ` : ''}{day(d.created_at)}</Typography>
            </Box></Box>
            <Box>
              <Button size="small" onClick={() => download.mutate(d)}>Download</Button>
              {canDelete && <Button size="small" color="error" onClick={() => { remove.reset(); setDeleting(d); }}>Delete</Button>}
            </Box>
          </Box>
        ))}
      </Panel>

      <Dialog open={!!deleting} onClose={() => setDeleting(null)} maxWidth="xs">
        <DialogTitle>Delete this document?</DialogTitle>
        <DialogContent>
          {remove.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(remove.error)}</Alert>}
          <Typography sx={{ overflowWrap: 'anywhere' }}>{deleting?.filename} will be removed from this shipment. This can't be undone.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="contained" color="error" disabled={remove.isPending} onClick={() => remove.mutate(deleting!.id)}>Delete</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
