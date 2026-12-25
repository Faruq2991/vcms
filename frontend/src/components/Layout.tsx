import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Box,
  CssBaseline,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Typography,
  Avatar,
  Menu,
  MenuItem,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import DashboardIcon from '@mui/icons-material/Dashboard';
import DirectionsBoatIcon from '@mui/icons-material/DirectionsBoat';
import PeopleIcon from '@mui/icons-material/People';
import BusinessIcon from '@mui/icons-material/Business';
import MailIcon from '@mui/icons-material/MailOutline';
import SellIcon from '@mui/icons-material/Sell';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { useAuth } from '../hooks/useAuth';
import { ThemeProvider } from '@mui/material/styles';
import { CRANE, NAVY, platformTheme } from '../theme';
import '../platform-type.css';
import TrialBanner from './TrialBanner';

const DRAWER_WIDTH = 240;

const CUSTOMER_NAV = [
  { label: 'Dashboard', path: '/', icon: <DashboardIcon /> },
  { label: 'Shipments', path: '/shipments', icon: <DirectionsBoatIcon /> },
];
const OWNER_NAV = [
  { label: 'Team', path: '/team', icon: <PeopleIcon /> },
  { label: 'Billing', path: '/billing', icon: <ReceiptLongIcon /> },
];
const PLATFORM_NAV = [
  { label: 'Overview', path: '/', icon: <DashboardIcon /> },
  { label: 'Organisations', path: '/organisations', icon: <BusinessIcon /> },
  { label: 'Plans', path: '/plans', icon: <SellIcon /> },
  { label: 'Email', path: '/email', icon: <MailIcon /> },
  { label: 'How it works', path: '/guide', icon: <MenuBookIcon /> },
];
const ROLE_NAME = { platform_admin: 'Platform manager', owner: 'Owner', manager: 'Manager', staff: 'Staff' };

export default function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Braces matter: newer browsers return a promise from scrollTo, and React would treat it as a cleanup function.
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const platform = user?.role === 'platform_admin';
  const nav = platform ? PLATFORM_NAV : user?.role === 'owner' ? [...CUSTOMER_NAV, ...OWNER_NAV] : CUSTOMER_NAV;
  const isCurrent = (path: string) => (path === '/' ? location.pathname === '/' : location.pathname.startsWith(path));
  const drawerPaper = {
    width: DRAWER_WIDTH, boxSizing: 'border-box',
    ...(platform && {
      bgcolor: NAVY, color: '#fff', borderRight: 0,
      '& .MuiList-root': { px: 1.5, pt: 2 },
      '& .MuiListItem-root': { mb: 0.5 },
      '& .MuiListItemIcon-root': { color: '#A9BED2' },
      '& .MuiListItemButton-root': { borderRadius: 1.5, py: 1 },
      '& .MuiListItemButton-root:hover': { bgcolor: 'rgba(255,255,255,.08)' },
      '& .MuiListItemButton-root.Mui-selected, & .MuiListItemButton-root.Mui-selected:hover': { bgcolor: 'rgba(255,255,255,.12)', boxShadow: `inset 4px 0 0 ${CRANE}` },
      '& .Mui-selected .MuiListItemIcon-root': { color: CRANE },
      '& .Mui-selected .MuiListItemText-primary': { fontWeight: 650 },
    }),
  };

  const drawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar />
      <List component="nav" sx={{ flex: 1 }}>
        {nav.map((item) => (
          <ListItem key={item.path} disablePadding>
            <ListItemButton component={Link} to={item.path} selected={isCurrent(item.path)} onClick={() => setMobileOpen(false)}>
              <ListItemIcon sx={{ minWidth: 40 }}>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
      <Box sx={{ p: 2, borderTop: '1px solid', borderColor: platform ? 'rgba(255,255,255,.2)' : 'divider' }}>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{user?.full_name}</Typography>
        <Typography variant="body2" sx={{ color: platform ? '#A9BED2' : 'text.secondary', overflowWrap: 'anywhere' }}>
          {user && ROLE_NAME[user.role]}{user?.organisation && ` at ${user.organisation.name}`}
        </Typography>
      </Box>
    </Box>
  );

  const page = (
    <Box sx={{ display: 'flex' }}>
      <CssBaseline />

      <AppBar
        position="fixed"
        elevation={0}
        sx={{ zIndex: (theme) => theme.zIndex.drawer + 1, ...(platform && { bgcolor: NAVY }) }}
      >
        <Toolbar>
          <IconButton
            color="inherit"
            edge="start"
            aria-label="Open menu"
            onClick={() => setMobileOpen(!mobileOpen)}
            sx={{ mr: 2, display: { sm: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            {platform ? 'VCMS Platform' : 'VCMS'}
          </Typography>
          <IconButton aria-label="Account menu" onClick={(e) => setAnchorEl(e.currentTarget)}>
            <Avatar sx={{ width: 32, height: 32, bgcolor: 'secondary.main', ...(platform && { bgcolor: CRANE, color: NAVY, fontWeight: 700, fontSize: 16 }) }}>
              {user?.full_name?.[0] ?? 'U'}
            </Avatar>
          </IconButton>
          <Menu
            anchorEl={anchorEl}
            open={Boolean(anchorEl)}
            onClose={() => setAnchorEl(null)}
          >
            <MenuItem disabled>
              <Typography variant="body2">{user?.email}</Typography>
            </MenuItem>
            <MenuItem disabled>
              <Typography variant="caption">{user && ROLE_NAME[user.role]}</Typography>
            </MenuItem>
            <Divider />
            <MenuItem onClick={() => { setAnchorEl(null); navigate('/account'); }}>Account and security</MenuItem>
            <MenuItem onClick={handleLogout}>Sign out</MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      {/* Desktop drawer */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', sm: 'block' },
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': drawerPaper,
        }}
      >
        {drawer}
      </Drawer>

      {/* Mobile drawer */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', sm: 'none' },
          '& .MuiDrawer-paper': drawerPaper,
        }}
      >
        {drawer}
      </Drawer>

      {/* Main content */}
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          p: { xs: 2, sm: 3 },
          width: { sm: `calc(100% - ${DRAWER_WIDTH}px)` },
          mt: platform ? { xs: 7, sm: 8 } : 8, // the bar is shorter on phones, and the overview's banner must touch it
          minHeight: '100vh',
          minWidth: 0,
          bgcolor: 'background.default',
        }}
      >
        <TrialBanner />
        <Outlet />
      </Box>
    </Box>
  );
  return platform ? <ThemeProvider theme={platformTheme}>{page}</ThemeProvider> : page;
}
