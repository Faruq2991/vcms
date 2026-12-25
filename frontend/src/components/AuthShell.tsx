import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import { NAVY } from '../theme';
import { Mark, NAME, NOT_CUSTOMS } from './Brand';

const POINTS = [
  ['Every shipment in one place', 'Vehicles and containers, from arrival to pickup.'],
  ['Documents that are easy to find', 'Bills of lading, receipts and releases, kept with their shipment.'],
  ['Clear balances', 'What each client owes, what they have paid and what is left.'],
];

/** Frame for every signed-out screen: what the product is on the left, the form on the right. */
export default function AuthShell({ title, intro, children, footer }: { title: string; intro?: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '5fr 6fr' }, gridTemplateRows: { xs: 'auto 1fr', md: '1fr' } }}>
      <Box sx={{ bgcolor: NAVY, color: '#fff', p: { xs: 2.5, md: 6 }, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Mark size={36} /><Typography sx={{ fontWeight: 700, fontSize: 20 }}>{NAME}</Typography>
        </Box>
        <Box sx={{ display: { xs: 'none', md: 'block' }, maxWidth: 440, my: 6 }}>
          <Typography sx={{ fontSize: 36, fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', mb: 4 }}>Clear cargo without chasing spreadsheets.</Typography>
          {POINTS.map(([head, text]) => (
            <Box key={head} sx={{ py: 1.75, borderTop: '1px solid rgba(255,255,255,.22)' }}>
              <Typography sx={{ fontWeight: 600 }}>{head}</Typography>
              <Typography variant="body2" sx={{ color: '#B9CBDC' }}>{text}</Typography>
            </Box>
          ))}
        </Box>
        <Typography variant="body2" sx={{ color: '#B9CBDC', display: { xs: 'none', md: 'block' }, maxWidth: 440 }}>For clearing agents at Nigerian ports. {NOT_CUSTOMS}</Typography>
      </Box>
      <Box component="main" sx={{ bgcolor: 'background.paper', display: 'flex', alignItems: { xs: 'flex-start', md: 'center' }, justifyContent: 'center', p: { xs: 2.5, sm: 6 } }}>
        <Box sx={{ width: '100%', maxWidth: 400 }}>
          <Typography variant="h4" component="h1">{title}</Typography>
          {intro && <Typography component="div" color="text.secondary" sx={{ mt: 0.75 }}>{intro}</Typography>}
          <Box sx={{ mt: 3 }}>{children}</Box>
          {footer && <Typography component="div" variant="body2" sx={{ mt: 3 }}>{footer}</Typography>}
          <Typography variant="body2" color="text.secondary" sx={{ mt: 4, display: { md: 'none' } }}>{NOT_CUSTOMS}</Typography>
        </Box>
      </Box>
    </Box>
  );
}
