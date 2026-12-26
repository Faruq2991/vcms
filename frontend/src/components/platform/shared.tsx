import type { ReactNode } from 'react';
import { Box, Paper, Typography, type SxProps } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import HourglassTopIcon from '@mui/icons-material/HourglassTop';
import ErrorIcon from '@mui/icons-material/Error';
import WarningIcon from '@mui/icons-material/Warning';
import BlockIcon from '@mui/icons-material/Block';
import { isAxiosError } from 'axios';
import type { OrgStatus } from '../../types';

export const STATUS: Record<OrgStatus, { label: string; color: string; Icon: typeof BlockIcon; meaning: string }> = {
  active: { label: 'Paying', color: '#1B7F4B', Icon: CheckCircleIcon, meaning: 'Has a paid plan that is still running.' },
  trial: { label: 'On trial', color: '#1565C0', Icon: HourglassTopIcon, meaning: 'Trying the system for free. Nothing has been paid yet.' },
  trial_ended: { label: 'Trial ended', color: '#B45309', Icon: WarningIcon, meaning: 'The free trial is over and no plan has been paid for. They can view their records but not add or change any.' },
  overdue: { label: 'Overdue', color: '#B45309', Icon: ErrorIcon, meaning: 'Paid before, but the paid period has run out. They can view their records but not add or change any.' },
  suspended: { label: 'Suspended', color: '#B42318', Icon: BlockIcon, meaning: 'Nobody in the organisation can sign in. Their records are kept.' },
};

export function StatusTag({ status }: { status: OrgStatus }) {
  const { label, color, Icon } = STATUS[status];
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap', fontSize: 14, fontWeight: 600 }}>
      <Icon sx={{ fontSize: 16, color }} /> {label}
    </Box>
  );
}

export function Panel({ title, note, action, badge, children, sx }: {
  title?: string; note?: string; action?: ReactNode; badge?: ReactNode; children: ReactNode; sx?: SxProps;
}) {
  return (
    <Paper variant="outlined" component="section" sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5, ...sx }}>
      {title && (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: note ? 2 : 1.5 }}>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: note ? 'flex-start' : 'center', minWidth: 0 }}>
            {badge}
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="h6" component="h2" sx={{ overflowWrap: 'anywhere' }}>{title}</Typography>
              {note && <Typography variant="body2" color="text.secondary" sx={{ maxWidth: '70ch' }}>{note}</Typography>}
            </Box>
          </Box>
          {action}
        </Box>
      )}
      {children}
    </Paper>
  );
}

const nairaFormat = (digits: number) => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const whole = nairaFormat(0);
const kobo = nairaFormat(2);
/** Shows kobo only when there is some. */
export const naira = (n: number) => (Number.isInteger(n) ? whole : kobo).format(n);

/** Works for timestamps and for plain dates ("2026-12-25"), which must not shift with the time zone. */
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', ...(iso.length === 10 && { timeZone: 'UTC' }),
});

export const daysLeft = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** "30 days left", "ends today", "ended 4 days ago" */
export function timeLeft(iso: string): string {
  const d = daysLeft(iso);
  if (d > 1) return `${d} days left`;
  if (d === 1) return 'ends within a day';
  return d === 0 ? 'ended today' : `ended ${plural(-d, 'day')} ago`;
}

export function ago(iso: string | null): string {
  if (!iso) return 'never';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 60) return 'within the hour';
  if (mins < 1440) return `${plural(Math.floor(mins / 60), 'hour')} ago`;
  const d = Math.floor(mins / 1440);
  return d < 60 ? `${plural(d, 'day')} ago` : day(iso);
}

export function errorText(err: unknown): string {
  if (isAxiosError(err)) {
    const d = err.response?.data?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d) && d[0]?.msg) {
      const msg = String(d[0].msg);
      if (msg.startsWith('Value error, ')) return msg.slice(13);
      const field = String(d[0].loc?.at(-1) ?? 'value').replace(/_/g, ' ');
      return `${field[0].toUpperCase()}${field.slice(1)}: ${msg[0].toLowerCase()}${msg.slice(1)}`;
    }
    if (err.response?.status === 429) return 'Too many attempts. Wait a minute and try again.';
    if (!err.response) return 'Could not reach the server. Check your connection and try again.';
  }
  return 'That did not go through. Try again.';
}
