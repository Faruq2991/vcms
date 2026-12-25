import { Box, Typography } from '@mui/material';
import { useAuth } from '../../hooks/useAuth';
import type { OrgStatus } from '../../types';
import { NAME } from '../../components/Brand';
import { Banner } from '../../components/platform/look';
import { Panel, STATUS, StatusTag } from '../../components/platform/shared';

const list = { pl: 2.5, my: 0, maxWidth: '72ch', '& li': { mb: 0.75 } };

export default function GuidePage() {
  const { user } = useAuth();
  return (
    <Box>
      <Banner title={`How ${NAME} works`} />
      <Box sx={{ maxWidth: 860 }}>

      <Panel title="What it does">
        <Typography sx={{ maxWidth: '72ch' }}>
          {NAME} replaces the spreadsheets clearing agents use to bring vehicles and containers through Nigerian ports. An
          agent records each shipment, with every vehicle and container in it, follows it from PAAR or arrival to pickup, keeps its
          documents in one place, warns when it is stuck or its free days are running out, and tracks what the client owes and has
          paid.
        </Typography>
      </Panel>

      <Panel title="Who you are here">
        <Typography sx={{ maxWidth: '72ch', mb: 1.5 }}>You are signed in as <b>{user?.full_name}</b> ({user?.email}), the platform manager. You run the service, you are not a customer of it.</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 }}>
          <Box><Typography sx={{ fontWeight: 600, mb: 0.5 }}>You can</Typography>
            <Box component="ul" sx={list}><li>See every organisation, its people and its usage counts</li><li>Set plans and prices</li><li>Record payments and extend trials</li><li>Add seats, suspend and reactivate</li></Box></Box>
          <Box><Typography sx={{ fontWeight: 600, mb: 0.5 }}>You can't</Typography>
            <Box component="ul" sx={list}><li>Open a customer's shipments, documents or clients</li><li>See what their clients pay them</li><li>Sign in as a customer or see a password</li></Box></Box>
        </Box>
      </Panel>

      <Panel title="A customer's journey">
        <Box component="ol" sx={list}>
          <li><b>They sign up</b> as a company or a solo agent. A 30-day free trial starts, with 5 seats for a company and 1 for a solo agent.</li>
          <li><b>They ask for a plan</b> from their Billing page. The request shows up on your overview.</li>
          <li><b>They pay you</b> using the instructions you set under Plans.</li>
          <li><b>You record the payment</b> on their account. Their plan starts immediately, and unused trial days are kept.</li>
          <li><b>When time runs out</b>, the account becomes view-only. Everyone can still sign in, see their records and download documents, but not add or change anything. Recording a payment or extending the trial opens it up again straight away.</li>
        </Box>
      </Panel>

      <Panel title="What each status means">
        {(Object.keys(STATUS) as OrgStatus[]).map((s) => (
          <Box key={s} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '150px 1fr' }, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
            <StatusTag status={s} /><Typography variant="body2">{STATUS[s].meaning}</Typography>
          </Box>
        ))}
      </Panel>

      <Panel title="Roles inside an organisation">
        <Box component="ul" sx={list}>
          <li><b>Owner:</b> does everything, including the team, billing and webhooks. One per organisation.</li>
          <li><b>Manager:</b> runs shipments, documents, costs and payments.</li>
          <li><b>Staff:</b> works only on the shipments assigned to them, and uploads documents.</li>
        </Box>
      </Panel>
      </Box>
    </Box>
  );
}
