import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { api } from '../services/api';
import type { User, UserRole } from '../types';

export default function UsersPage() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [err, setErr] = useState('');

  const { data: users, isLoading } = useQuery<User[]>({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
  });

  const createMutation = useMutation({
    mutationFn: () => api.post('/users', { email, full_name: name, password, role }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setOpen(false);
      setEmail(''); setName(''); setPassword(''); setRole('staff'); setErr('');
    },
    onError: () => setErr('Failed to create user. Email may already be in use.'),
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, is_active }: { id: number; is_active: boolean }) =>
      api.patch(`/users/${id}`, { is_active }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 3 }}>
        <Typography variant="h5" fontWeight={700}>Users</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpen(true)}>
          Add User
        </Button>
      </Box>

      {users?.map((user) => (
        <Card key={user.id} sx={{ mb: 1 }}>
          <CardContent sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: '12px !important' }}>
            <Box>
              <Typography variant="body1" fontWeight={600}>{user.full_name}</Typography>
              <Typography variant="body2" color="text.secondary">{user.email}</Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <Chip label={user.role} size="small" color={user.role === 'admin' ? 'primary' : 'default'} />
              <Chip
                label={user.is_active ? 'Active' : 'Disabled'}
                size="small"
                color={user.is_active ? 'success' : 'error'}
                onClick={() => toggleActive.mutate({ id: user.id, is_active: !user.is_active })}
                clickable
              />
            </Box>
          </CardContent>
        </Card>
      ))}

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Add User</DialogTitle>
        <DialogContent>
          {err && <Alert severity="error" sx={{ mb: 1 }}>{err}</Alert>}
          <TextField label="Full Name" fullWidth value={name} onChange={(e) => setName(e.target.value)} sx={{ mb: 2, mt: 1 }} />
          <TextField label="Email" type="email" fullWidth value={email} onChange={(e) => setEmail(e.target.value)} sx={{ mb: 2 }} />
          <TextField label="Password" type="password" fullWidth value={password} onChange={(e) => setPassword(e.target.value)} sx={{ mb: 2 }} />
          <Select fullWidth value={role} onChange={(e) => setRole(e.target.value as UserRole)} sx={{ mb: 2 }}>
            <MenuItem value="admin">Admin</MenuItem>
            <MenuItem value="staff">Staff</MenuItem>
            <MenuItem value="guest">Guest</MenuItem>
          </Select>
          <Button
            variant="contained"
            fullWidth
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            Create User
          </Button>
        </DialogContent>
      </Dialog>
    </Box>
  );
}
