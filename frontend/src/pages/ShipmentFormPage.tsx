import { useState, type FormEvent, type ReactNode } from 'react';
import { Link as RouterLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Autocomplete, Box, Button, ButtonBase, CircularProgress, Link, MenuItem, TextField, Typography } from '@mui/material';
import EventIcon from '@mui/icons-material/Event';
import NotesIcon from '@mui/icons-material/Notes';
import PersonIcon from '@mui/icons-material/Person';
import RouteIcon from '@mui/icons-material/Route';
import { api } from '../services/api';
import { useAuth, useReadOnly, useSolo } from '../hooks/useAuth';
import { useAssignees } from '../components/AssigneeField';
import type { PaarStatus, Port, Shipment, Stage, Vehicle } from '../types';
import { PAAR, PAAR_ORDER, STAGES, STAGE_ORDER, cleanContainer, cleanVin, containerProblem, needsPaar, todayIso, vinProblem } from '../shipments';
import { CarIcon, ContainerIcon } from '../components/cargo';
import { Badge, Banner, TINT, type IconType } from '../components/platform/look';
import { Panel, errorText } from '../components/platform/shared';

interface CarForm { key: number; vin: string; make: string; model: string; year: string; color: string }
interface BoxForm { key: number; number: string; size: string; cargo: string; freeDays: string; freeStart: string; cars: CarForm[] }
const SIZES = ['20ft', '40ft', '40ft HC', '45ft'];
const USUAL_CARS = 4;
const MAX_CARS = 10;

let nextKey = 1;
const newCar = (v?: Vehicle): CarForm => ({ key: nextKey++, vin: v?.vin ?? '', make: v?.make ?? '', model: v?.model ?? '', year: v ? String(v.year) : '', color: v?.color ?? '' });
const newBox = (): BoxForm => ({ key: nextKey++, number: '', size: '', cargo: '', freeDays: '', freeStart: '', cars: [] });
const carBody = ({ vin, make, model, year, color }: CarForm) => ({ vin, make, model, year: Number(year), color });
const two = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2 };

function CarFields({ car, onChange, onRemove }: { car: CarForm; onChange: (c: CarForm) => void; onRemove: () => void }) {
  const set = (k: keyof CarForm) => (e: { target: { value: string } }) => onChange({ ...car, [k]: k === 'vin' ? cleanVin(e.target.value) : e.target.value });
  const problem = vinProblem(car.vin);
  return (
    <Box sx={{ py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
      <TextField required fullWidth margin="dense" label="VIN" value={car.vin} onChange={set('vin')} error={!!problem && car.vin.length >= 17} helperText={problem || (car.vin ? ' ' : '17 letters and numbers')} inputProps={{ maxLength: 20 }} />
      <Box sx={two}>
        <TextField required margin="dense" label="Make" value={car.make} onChange={set('make')} inputProps={{ maxLength: 100 }} />
        <TextField required margin="dense" label="Model" value={car.model} onChange={set('model')} inputProps={{ maxLength: 100 }} />
        <TextField required margin="dense" label="Year" type="number" value={car.year} onChange={set('year')} inputProps={{ min: 1900, max: 2100 }} />
        <TextField margin="dense" label="Colour" value={car.color} onChange={set('color')} inputProps={{ maxLength: 50 }} />
      </Box>
      <Button size="small" color="error" onClick={onRemove}>Remove this vehicle</Button>
    </Box>
  );
}

function ContainerFields({ box, onChange, onRemove }: { box: BoxForm; onChange: (b: BoxForm) => void; onRemove: () => void }) {
  const { error, warning } = containerProblem(box.number);
  return (
    <Panel badge={<Badge Icon={ContainerIcon} tint={TINT.yellow} />} title={box.number ? `Container ${box.number}` : 'Container'} action={<Button size="small" color="error" onClick={onRemove}>Remove container</Button>}>
      <Box sx={two}>
        <TextField required margin="dense" label="Container number" value={box.number} onChange={(e) => onChange({ ...box, number: cleanContainer(e.target.value) })}
          error={!!error && box.number.length >= 11} helperText={error ?? warning ?? 'Printed on the container door and the bill of lading'} inputProps={{ maxLength: 15 }}
          FormHelperTextProps={{ sx: warning ? { color: '#8A4B00', fontWeight: 600 } : undefined }} />
        <TextField select margin="dense" label="Size" value={box.size} onChange={(e) => onChange({ ...box, size: e.target.value })}>
          <MenuItem value="">Not sure</MenuItem>{SIZES.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
        </TextField>
      </Box>
      <Typography sx={{ fontWeight: 600, mt: 2, mb: 1 }}>What's inside</Typography>
      {box.cars.map((c) => (
        <CarFields key={c.key} car={c} onChange={(n) => onChange({ ...box, cars: box.cars.map((x) => (x.key === n.key ? n : x)) })}
          onRemove={() => onChange({ ...box, cars: box.cars.filter((x) => x.key !== c.key) })} />
      ))}
      <Button variant="outlined" size="small" disabled={box.cars.length >= MAX_CARS} onClick={() => onChange({ ...box, cars: [...box.cars, newCar()] })}>{box.cars.length ? 'Add another vehicle' : 'Add a vehicle inside'}</Button>
      {box.cars.length > USUAL_CARS && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>A container usually carries up to {USUAL_CARS} vehicles. Check that they are all in this one.</Typography>}
      <TextField fullWidth multiline minRows={2} margin="normal" label={box.cars.length ? 'Other cargo (optional)' : 'Or describe the cargo'} placeholder="For example: used tyres, 200 pieces" value={box.cargo}
        onChange={(e) => onChange({ ...box, cargo: e.target.value })} inputProps={{ maxLength: 2000 }} />
      <Typography sx={{ fontWeight: 600, mt: 1 }}>Free days</Typography>
      <Typography variant="body2" color="text.secondary">From the shipping line or terminal. We count them down and warn you before demurrage starts.</Typography>
      <Box sx={two}>
        <TextField margin="dense" type="number" label="Number of free days" value={box.freeDays} onChange={(e) => onChange({ ...box, freeDays: e.target.value })} inputProps={{ min: 0, max: 365 }} />
        <TextField margin="dense" type="date" label="First free day" value={box.freeStart} onChange={(e) => onChange({ ...box, freeStart: e.target.value })} InputLabelProps={{ shrink: true }} />
      </Box>
    </Panel>
  );
}

function Choice({ Icon, tint, title, text, onClick }: { Icon: IconType; tint: string; title: string; text: string; onClick: () => void }) {
  return (
    <ButtonBase onClick={onClick} sx={{ p: 2.5, display: 'flex', gap: 2, justifyContent: 'flex-start', alignItems: 'center', textAlign: 'left', width: '100%', bgcolor: 'background.paper', border: '1px solid', borderColor: '#9DB4CC', borderRadius: '10px', fontFamily: 'inherit', '&:hover, &.Mui-focusVisible': { borderColor: 'primary.main', bgcolor: '#F4F8FD' } }}>
      <Badge Icon={Icon} tint={tint} />
      <Box>
        <Typography sx={{ fontWeight: 700 }} color="primary">{title}</Typography>
        <Typography variant="body2" color="text.secondary">{text}</Typography>
      </Box>
    </ButtonBase>
  );
}

function ShipmentForm({ existing, ports }: { existing?: Shipment; ports: Port[] }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [cars, setCars] = useState<CarForm[]>(() => existing?.vehicles.map(newCar) ?? []);
  const [boxes, setBoxes] = useState<BoxForm[]>(() => existing?.containers.map((c) => ({ key: nextKey++, number: c.number, size: c.size ?? '', cargo: c.cargo_description ?? '', freeDays: c.free_days == null ? '' : String(c.free_days), freeStart: c.free_days_start ?? '', cars: c.vehicles.map(newCar) })) ?? []);
  const [f, setF] = useState({
    port: existing?.port ?? '', terminal: existing?.terminal ?? '', bl_number: existing?.bl_number ?? '', arrival_date: existing?.arrival_date ?? '',
    expected_delivery: existing?.expected_delivery ?? '', client_name: existing?.client_name ?? '', client_phone: existing?.client_phone ?? '',
    client_email: existing?.client_email ?? '', notes: existing?.notes ?? '', paar_number: existing?.paar_number ?? '',
  });
  const staff = useAuth().user?.role === 'staff';
  const solo = useSolo();
  const assignees = useAssignees();
  const [assignee, setAssignee] = useState('');
  const [stage, setStage] = useState<Stage>(existing?.stage ?? 'in_transit');
  const [chosenPaar, setChosenPaar] = useState<PaarStatus | ''>('');
  const pastDuty = needsPaar(stage); // so its PAAR was approved
  const paar = pastDuty ? 'approved' : chosenPaar || 'not_applied';
  const coming = stage === 'in_transit';
  // It can't have landed on a day that is still to come. A date that was already saved is left alone.
  const clash = !coming && f.arrival_date > todayIso() && f.arrival_date !== existing?.arrival_date;
  const [problem, setProblem] = useState('');
  const field = (k: keyof typeof f, label: string, extra: object = {}) => (
    <TextField margin="dense" label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
  );

  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, vehicles: cars.map(carBody), containers: boxes.map((b) => ({ number: b.number, size: b.size, cargo_description: b.cargo, free_days: b.freeDays, free_days_start: b.freeStart, vehicles: b.cars.map(carBody) })) };
      return existing ? api.patch<Shipment>(`/shipments/${existing.id}`, body) : api.post<Shipment>('/shipments', { ...body, stage, paar_status: boxes.length ? paar : null, assigned_to_id: assignee ? Number(assignee) : null });
    },
    onSuccess: (r) => {
      for (const key of ['shipments', 'dashboard', 'ports']) qc.invalidateQueries({ queryKey: [key] });
      qc.setQueryData(['shipment', String(r.data.id)], r.data);
      navigate(`/shipments/${r.data.id}`);
    },
    onError: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const all = [...cars, ...boxes.flatMap((b) => b.cars)];
    const badVin = all.find((c) => vinProblem(c.vin));
    const badBox = boxes.find((b) => containerProblem(b.number).error);
    const emptyBox = boxes.find((b) => !b.cars.length && !b.cargo.trim());
    const halfClock = boxes.find((b) => !b.freeDays !== !b.freeStart);
    const p = !all.length && !boxes.length ? 'Add a vehicle or a container first.'
      : badVin ? `Check the VIN ${badVin.vin}: ${vinProblem(badVin.vin)}`
      : badBox ? `Check container ${badBox.number}: ${containerProblem(badBox.number).error}`
      : emptyBox ? `Say what is in container ${emptyBox.number}: add a vehicle or describe the cargo.`
      : halfClock ? `For container ${halfClock.number}, enter both the free days and the first free day.`
      : clash ? `The arrival date is still to come, but the job is marked ${STAGES[stage].label}. See the message under the arrival date.` : '';
    setProblem(p);
    save.reset();
    if (p) window.scrollTo({ top: 0, behavior: 'smooth' });
    else save.mutate();
  };

  // Records from before the list existed can have a port that isn't on it.
  const portOptions = !f.port || ports.some((p) => p.name === f.port) ? ports : [...ports, { group: 'Saved earlier', name: f.port, terminals: [], bonded: [], yours: [] }];
  const port = portOptions.find((p) => p.name === f.port) ?? null;
  const terminals = port ? [
    ...port.yours.map((name) => ({ group: 'Used before', name })),
    ...port.terminals.map((name) => ({ group: port.group === 'Airports' ? 'Cargo terminals' : 'Port terminals', name })),
    ...port.bonded.map((name) => ({ group: 'Bonded terminals', name })),
  ] : [];
  const message: ReactNode = problem || (save.isError && errorText(save.error));

  return (
    <Box>
    <Banner title={existing ? 'Edit shipment' : 'Add shipment'}>{existing ? existing.title : 'Say what you are clearing, where it lands and who it is for. You can fill in the rest later.'}</Banner>
    <Box component="form" onSubmit={submit} sx={{ maxWidth: 860 }}>
      {message && <Alert severity="error" sx={{ mb: 2.5 }}>{message}</Alert>}

      {cars.length > 0 && (
        <Panel badge={<Badge Icon={CarIcon} tint={TINT.blue} />} title={cars.length === 1 ? 'Vehicle' : 'Vehicles'} note={boxes.length ? 'Vehicles that came on their own, not inside a container.' : undefined}>
          {cars.map((c) => <CarFields key={c.key} car={c} onChange={(n) => setCars(cars.map((x) => (x.key === n.key ? n : x)))} onRemove={() => setCars(cars.filter((x) => x.key !== c.key))} />)}
        </Panel>
      )}
      {boxes.map((b) => <ContainerFields key={b.key} box={b} onChange={(n) => setBoxes(boxes.map((x) => (x.key === n.key ? n : x)))} onRemove={() => setBoxes(boxes.filter((x) => x.key !== b.key))} />)}
      {!cars.length && !boxes.length && <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>What are you clearing?</Typography>}
      <Box sx={{ ...two, rowGap: 2, mb: 2.5 }}>
        <Choice Icon={CarIcon} tint={TINT.blue} title={cars.length ? 'Add another vehicle' : 'Add a vehicle'} text="It came on its own, for example on a RoRo ship." onClick={() => setCars([...cars, newCar()])} />
        <Choice Icon={ContainerIcon} tint={TINT.yellow} title={boxes.length ? 'Add another container' : 'Add a container'} text="It holds vehicles, or any other cargo." onClick={() => setBoxes([...boxes, newBox()])} />
      </Box>

      {(!existing || boxes.length > 0) && (cars.length > 0 || boxes.length > 0) && (
        <Panel title="Progress" badge={<Badge Icon={RouteIcon} tint={TINT.blue} />}>
          <Box sx={two}>
            {!existing && <TextField select margin="dense" label="Current stage" value={stage} onChange={(e) => setStage(e.target.value as Stage)} helperText={STAGES[stage].meaning}>
              {STAGE_ORDER.map((s) => <MenuItem key={s} value={s}>{STAGES[s].label}</MenuItem>)}
            </TextField>}
            {!existing && !staff && !solo && <TextField select margin="dense" label="Assigned to" value={assignee} onChange={(e) => setAssignee(e.target.value)} helperText="Staff only see the jobs assigned to them"
              InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
              <MenuItem value="">Nobody yet</MenuItem>
              {assignees.data?.map((a) => <MenuItem key={a.id} value={String(a.id)}>{a.full_name}</MenuItem>)}
            </TextField>}
            {!existing && boxes.length > 0 && <TextField select margin="dense" label="PAAR" value={paar} onChange={(e) => setChosenPaar(e.target.value as PaarStatus)} disabled={pastDuty} helperText={pastDuty ? 'Duty is only paid after the PAAR is approved' : 'It can be applied for and approved while the ship is still at sea'}>
              {PAAR_ORDER.map((k) => <MenuItem key={k} value={k}>{PAAR[k]}</MenuItem>)}
            </TextField>}
            {boxes.length > 0 && field('paar_number', 'PAAR number', { inputProps: { maxLength: 50 }, helperText: 'Add it once the PAAR is issued' })}
          </Box>
        </Panel>
      )}
      <Panel title="Arrival" badge={<Badge Icon={EventIcon} tint={TINT.blue} />}>
        <Box sx={two}>
          <Autocomplete options={portOptions} groupBy={(p) => p.group} getOptionLabel={(p) => p.name} value={port} isOptionEqualToValue={(a, b) => a.name === b.name}
            onChange={(_, p) => setF({ ...f, port: p?.name ?? '', terminal: p?.name === f.port ? f.terminal : '' })}
            renderInput={(p) => <TextField {...p} required margin="dense" label="Port" />} />
          <Autocomplete freeSolo options={terminals} groupBy={(t) => t.group} getOptionLabel={(t) => (typeof t === 'string' ? t : t.name)} inputValue={f.terminal} disabled={!port}
            onInputChange={(_, v, reason) => { if (reason !== 'reset' || v) setF((old) => ({ ...old, terminal: v })); }} value={f.terminal}
            renderInput={(p) => <TextField {...p} margin="dense" label="Terminal" helperText={port ? 'Not in the list? Type its name.' : 'Choose the port first'} inputProps={{ ...p.inputProps, maxLength: 100 }} />} />
          {field('bl_number', 'Bill of lading number', { inputProps: { maxLength: 100 } })}
          <Box sx={{ display: { xs: 'none', sm: 'block' } }} />
          {field('arrival_date', coming ? 'Expected arrival date' : 'Arrival date', { helperText: coming ? 'We tell you if it is late' : 'The day it landed', type: 'date', InputLabelProps: { shrink: true }, error: clash })}
          {field('expected_delivery', 'Expected delivery', { type: 'date', InputLabelProps: { shrink: true } })}
        </Box>
        {clash && (
          <Alert severity="warning" sx={{ mt: 1.5 }} action={!existing && <Button color="inherit" size="small" onClick={() => { setStage('in_transit'); setProblem(''); }}>Set to In transit</Button>}>
            {existing
              ? <>This job is marked {STAGES[stage].label}, so it can't arrive on a later day. If the ship is still coming, <Link component={RouterLink} to={`/shipments/${existing.id}`}>open the job</Link>, choose Other stage, then In transit. After that you can set the expected date here.</>
              : <>This job is marked {STAGES[stage].label}, but that day is still to come. Is the ship still on its way?</>}
          </Alert>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>You can upload the bill of lading itself under Documents once this is saved.</Typography>
      </Panel>

      <Panel title="Client" badge={<Badge Icon={PersonIcon} tint={TINT.blue} />}>
        <Box sx={two}>
          {field('client_name', 'Name', { required: true, inputProps: { maxLength: 255 } })}
          {field('client_phone', 'Phone', { type: 'tel', inputProps: { maxLength: 30 } })}
          {field('client_email', 'Email', { type: 'email', inputProps: { maxLength: 255 } })}
        </Box>
      </Panel>
      <Panel title="Notes" badge={<Badge Icon={NotesIcon} tint={TINT.grey} />}>{field('notes', 'Anything worth remembering', { fullWidth: true, multiline: true, minRows: 2, inputProps: { maxLength: 5000 } })}</Panel>

      <Box sx={{ display: 'flex', gap: 1.5, mb: 4 }}>
        <Button type="submit" variant="contained" size="large" disabled={save.isPending}>{existing ? 'Save changes' : 'Save shipment'}</Button>
        <Button size="large" component={RouterLink} to={existing ? `/shipments/${existing.id}` : '/shipments'}>Cancel</Button>
      </Box>
    </Box>
    </Box>
  );
}

export default function ShipmentFormPage() {
  const { id } = useParams();
  const readOnly = useReadOnly();
  const ports = useQuery<Port[]>({ queryKey: ['ports'], queryFn: () => api.get('/reference/ports').then((r) => r.data), staleTime: 5 * 60_000 });
  const shipment = useQuery<Shipment>({ queryKey: ['shipment', id], queryFn: () => api.get(`/shipments/${id}`).then((r) => r.data), enabled: !!id });

  if (readOnly) return <Navigate to={id ? `/shipments/${id}` : '/shipments'} replace />;
  const error = ports.error ?? shipment.error;
  if (error) return <Alert severity="error">{errorText(error)}</Alert>;
  if (!ports.data || (id && !shipment.data)) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  return <ShipmentForm key={id ?? 'new'} existing={shipment.data} ports={ports.data} />;
}
