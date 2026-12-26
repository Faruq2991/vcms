import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MenuItem, TextField } from '@mui/material';
import { api } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import type { Assignee, Shipment } from '../types';
import { errorText } from './platform/shared';

/** People a job can be given to. Only owners and managers may ask. */
export function useAssignees() {
  const role = useAuth().user?.role;
  return useQuery<Assignee[]>({
    queryKey: ['assignees'], queryFn: () => api.get('/team/assignees').then((r) => r.data), enabled: role === 'owner' || role === 'manager',
  });
}

export default function AssigneeField({ shipment: s }: { shipment: Shipment }) {
  const qc = useQueryClient();
  const people = useAssignees();
  const save = useMutation({
    mutationFn: (user_id: number | null) => api.put<Shipment>(`/shipments/${s.id}/assignee`, { user_id }),
    onSuccess: (r) => {
      qc.setQueryData(['shipment', String(s.id)], r.data);
      qc.invalidateQueries({ queryKey: ['shipments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
  const value = people.data?.some((p) => p.id === s.assigned_to_id) ? String(s.assigned_to_id) : '';
  return (
    <TextField select size="small" label="Assigned to" value={value} disabled={save.isPending} onChange={(e) => save.mutate(e.target.value ? Number(e.target.value) : null)}
      error={save.isError} helperText={save.isError ? errorText(save.error) : undefined} sx={{ flex: 1, minWidth: 150 }} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
      <MenuItem value="">Nobody yet</MenuItem>
      {people.data?.map((p) => <MenuItem key={p.id} value={String(p.id)}>{p.full_name}</MenuItem>)}
    </TextField>
  );
}
