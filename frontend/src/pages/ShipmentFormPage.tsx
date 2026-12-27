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
import { Badge, Banner, TINT, steel, type IconType } from '../components/platform/look';
import { Panel, errorText } from '../components/platform/shared';

interface CarForm { key: number; vin: string; make: string; model: string; year: string; color: string; fresh?: boolean }
interface BoxForm { key: number; number: string; size: string; cargo: string; freeDays: string; freeStart: string; cars: CarForm[]; fresh?: boolean }
const SIZES = ['20ft', '40ft', '40ft HC', '45ft'];
const USUAL_CARS = 4;
const MAX_CARS = 10;

let nextKey = 1;
const newCar = (v?: Vehicle): CarForm => ({ key: nextKey++, vin: v?.vin ?? '', make: v?.make ?? '', model: v?.model ?? '', year: v ? String(v.year) : '', color: v?.color ?? '', fresh: !v });
const newBox = (): BoxForm => ({ key: nextKey++, fresh: true, number: '', size: '', cargo: '', freeDays: '', freeStart: '', cars: [] });
const carBody = ({ vin, make, model, year, color }: CarForm) => ({ vin, make, model, year: Number(year), color });
const two = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2 };

function CarFields({ car, onChange, onRemove }: { car: CarForm; onChange: (c: CarForm) => void; onRemove: () => void }) {
  const set = (k: keyof CarForm) => (e: { target: { value: string } }) => onChange({ ...car, [k]: k === 'vin' ? cleanVin(e.target.value) : e.target.value });
  const problem = vinProblem(car.vin);
  return (
    <Box sx={{ py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
      <TextField required fullWidth margin="dense" label="VIN" autoFocus={car.fresh} value={car.vin} onChange={set('vin')} error={!!problem && car.vin.length >= 17} helperText={problem || (car.vin ? ' ' : '17 letters and numbers')} inputProps={{ maxLength: 20 }} />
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
        <TextField required margin="dense" label="Container number" autoFocus={box.fresh} value={box.number} onChange={(e) => onChange({ ...box, number: cleanContainer(e.target.value) })}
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

function Choice({ Icon, tint, title, text, onClick, disabled }: { Icon: IconType; tint: string; title: string; text: string; onClick: () => void; disabled?: boolean }) {
  return (
    <ButtonBase onClick={onClick} disabled={disabled} sx={{ p: 2.5, display: 'flex', gap: 2, justifyContent: 'flex-start', alignItems: 'center', textAlign: 'left', width: '100%', bgcolor: 'background.paper', border: '1px solid', borderColor: '#9DB4CC', borderRadius: '10px', fontFamily: 'inherit', '&:hover, &.Mui-focusVisible': { borderColor: 'primary.main', bgcolor: '#F4F8FD' } }}>
      <Badge Icon={Icon} tint={tint} />
      <Box>
        <Typography sx={{ fontWeight: 700 }} color="primary">{title}</Typography>
        <Typography variant="body2" color="text.secondary">{text}</Typography>
      </Box>
    </ButtonBase>
  );
}

/** One bill of lading is one job: a vehicle that came on its own, or containers. Each lands, clears and leaves on its own. */
interface JobForm {
  key: number; cars: CarForm[]; boxes: BoxForm[]; port: string; terminal: string; bl_number: string; arrival_date: string; expected_delivery: string;
  paar_number: string; stage: Stage; chosenPaar: PaarStatus | ''; assignee: string;
}
const MAX_JOBS = 20;
const newJob = (start: Partial<JobForm> = {}): JobForm => ({ key: nextKey++, cars: [], boxes: [], port: '', terminal: '', bl_number: '', arrival_date: '', expected_delivery: '', paar_number: '', stage: 'in_transit', chosenPaar: '', assignee: '', ...start });
const savedJob = (s: Shipment): JobForm => newJob({
  cars: s.vehicles.map(newCar),
  boxes: s.containers.map((c) => ({ key: nextKey++, number: c.number, size: c.size ?? '', cargo: c.cargo_description ?? '', freeDays: c.free_days == null ? '' : String(c.free_days), freeStart: c.free_days_start ?? '', cars: c.vehicles.map(newCar) })),
  port: s.port, terminal: s.terminal ?? '', bl_number: s.bl_number ?? '', arrival_date: s.arrival_date ?? '', expected_delivery: s.expected_delivery ?? '', paar_number: s.paar_number ?? '', stage: s.stage,
});
const isEmpty = (j: JobForm) => !j.cars.length && !j.boxes.length;
const paarOf = (j: JobForm): PaarStatus => (needsPaar(j.stage) ? 'approved' : j.chosenPaar || 'not_applied'); // past duty, so its PAAR was approved
const nameOf = (j: JobForm) => (j.boxes.length > 1 ? `${j.boxes.length} containers` : j.boxes.length ? `Container ${j.boxes[0].number}` : [j.cars[0]?.year, j.cars[0]?.make, j.cars[0]?.model].filter(Boolean).join(' ') || 'Vehicle').trim();
// It can't have landed on a day that is still to come. A date that was already saved is left alone.
const clashes = (j: JobForm, saved?: string | null) => j.stage !== 'in_transit' && j.arrival_date > todayIso() && j.arrival_date !== saved;

function problemWith(j: JobForm, saved?: string | null): string {
  const all = [...j.cars, ...j.boxes.flatMap((b) => b.cars)];
  const badVin = all.find((c) => vinProblem(c.vin));
  const badBox = j.boxes.find((b) => containerProblem(b.number).error);
  const emptyBox = j.boxes.find((b) => !b.cars.length && !b.cargo.trim());
  const halfClock = j.boxes.find((b) => !b.freeDays !== !b.freeStart);
  return isEmpty(j) ? 'Add a vehicle or a container first.'
    : badVin ? `Check the VIN ${badVin.vin}: ${vinProblem(badVin.vin)}`
    : badBox ? `Check container ${badBox.number}: ${containerProblem(badBox.number).error}`
    : emptyBox ? `Say what is in container ${emptyBox.number}: add a vehicle or describe the cargo.`
    : halfClock ? `For container ${halfClock.number}, enter both the free days and the first free day.`
    : clashes(j, saved) ? `The arrival date is still to come, but the job is marked ${STAGES[j.stage].label}. See the message under the arrival date.` : '';
}

const jobBody = (j: JobForm) => ({
  port: j.port, terminal: j.terminal, bl_number: j.bl_number, arrival_date: j.arrival_date, expected_delivery: j.expected_delivery, paar_number: j.boxes.length ? j.paar_number : '',
  vehicles: j.cars.map(carBody), containers: j.boxes.map((b) => ({ number: b.number, size: b.size, cargo_description: b.cargo, free_days: b.freeDays, free_days_start: b.freeStart, vehicles: b.cars.map(carBody) })),
});

/** What is being cleared, then where it stands and where it lands. */
function JobFields({ job, onChange, onRemove, existing, ports, choices }: { job: JobForm; onChange: (patch: Partial<JobForm>) => void; onRemove: () => void; existing?: Shipment; ports: Port[]; choices?: ReactNode }) {
  const staff = useAuth().user?.role === 'staff';
  const solo = useSolo();
  const assignees = useAssignees();
  const { cars, boxes, stage } = job;
  const pastDuty = needsPaar(stage);
  const paar = paarOf(job);
  const coming = stage === 'in_transit';
  const clash = clashes(job, existing?.arrival_date);
  const setCars = (next: CarForm[]) => (next.length || boxes.length ? onChange({ cars: next }) : onRemove());
  const setBoxes = (next: BoxForm[]) => (next.length || cars.length ? onChange({ boxes: next }) : onRemove());
  const field = (k: 'bl_number' | 'arrival_date' | 'expected_delivery' | 'paar_number', label: string, extra: object = {}) => (
    <TextField margin="dense" label={label} value={job[k]} onChange={(e) => onChange({ [k]: e.target.value })} {...extra} />
  );

  // Records from before the list existed can have a port that isn't on it.
  const portOptions = !job.port || ports.some((p) => p.name === job.port) ? ports : [...ports, { group: 'Saved earlier', name: job.port, terminals: [], bonded: [], yours: [] }];
  const port = portOptions.find((p) => p.name === job.port) ?? null;
  const terminals = port ? [
    ...port.yours.map((name) => ({ group: 'Used before', name })),
    ...port.terminals.map((name) => ({ group: port.group === 'Airports' ? 'Cargo terminals' : 'Port terminals', name })),
    ...port.bonded.map((name) => ({ group: 'Bonded terminals', name })),
  ] : [];

  return (
    <>
      {cars.length > 0 && (
        <Panel badge={<Badge Icon={CarIcon} tint={TINT.blue} />} title={cars.length === 1 ? 'Vehicle' : 'Vehicles'} note={boxes.length ? 'This vehicle came on its own but was saved with a container. To give it its own port, terminal and stage, remove it here, save, then add it as a new shipment.' : undefined}>
          {cars.map((c) => <CarFields key={c.key} car={c} onChange={(n) => setCars(cars.map((x) => (x.key === n.key ? n : x)))} onRemove={() => setCars(cars.filter((x) => x.key !== c.key))} />)}
        </Panel>
      )}
      {boxes.map((b) => <ContainerFields key={b.key} box={b} onChange={(n) => setBoxes(boxes.map((x) => (x.key === n.key ? n : x)))} onRemove={() => setBoxes(boxes.filter((x) => x.key !== b.key))} />)}
      {choices}

      {(!existing || boxes.length > 0) && !isEmpty(job) && (
        <Panel title="Progress" badge={<Badge Icon={RouteIcon} tint={TINT.blue} />}>
          <Box sx={two}>
            {!existing && <TextField select margin="dense" label="Current stage" value={stage} onChange={(e) => onChange({ stage: e.target.value as Stage })} helperText={STAGES[stage].meaning}>
              {STAGE_ORDER.map((s) => <MenuItem key={s} value={s}>{STAGES[s].label}</MenuItem>)}
            </TextField>}
            {!existing && !staff && !solo && <TextField select margin="dense" label="Assigned to" value={job.assignee} onChange={(e) => onChange({ assignee: e.target.value })} helperText="Staff only see the jobs assigned to them"
              InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
              <MenuItem value="">Nobody yet</MenuItem>
              {assignees.data?.map((a) => <MenuItem key={a.id} value={String(a.id)}>{a.full_name}</MenuItem>)}
            </TextField>}
            {!existing && boxes.length > 0 && <TextField select margin="dense" label="PAAR" value={paar} onChange={(e) => onChange({ chosenPaar: e.target.value as PaarStatus })} disabled={pastDuty} helperText={pastDuty ? 'Duty is only paid after the PAAR is approved' : 'It can be applied for and approved while the ship is still at sea'}>
              {PAAR_ORDER.map((k) => <MenuItem key={k} value={k}>{PAAR[k]}</MenuItem>)}
            </TextField>}
            {boxes.length > 0 && field('paar_number', 'PAAR number', { inputProps: { maxLength: 50 }, helperText: 'Add it once the PAAR is issued' })}
          </Box>
        </Panel>
      )}
      <Panel title="Arrival" badge={<Badge Icon={EventIcon} tint={TINT.blue} />}>
        <Box sx={two}>
          <Autocomplete options={portOptions} groupBy={(p) => p.group} getOptionLabel={(p) => p.name} value={port} isOptionEqualToValue={(a, b) => a.name === b.name}
            onChange={(_, p) => onChange({ port: p?.name ?? '', terminal: p?.name === job.port ? job.terminal : '' })}
            renderInput={(p) => <TextField {...p} required margin="dense" label="Port" />} />
          <Autocomplete freeSolo options={terminals} groupBy={(t) => t.group} getOptionLabel={(t) => (typeof t === 'string' ? t : t.name)} inputValue={job.terminal} disabled={!port}
            onInputChange={(_, v, reason) => { if (reason !== 'reset' || v) onChange({ terminal: v }); }} value={job.terminal}
            renderInput={(p) => <TextField {...p} margin="dense" label="Terminal" helperText={port ? 'Not in the list? Type its name.' : 'Choose the port first'} inputProps={{ ...p.inputProps, maxLength: 100 }} />} />
          {field('bl_number', 'Bill of lading number', { inputProps: { maxLength: 100 } })}
          <Box sx={{ display: { xs: 'none', sm: 'block' } }} />
          {field('arrival_date', coming ? 'Expected arrival date' : 'Arrival date', { helperText: coming ? 'We tell you if it is late' : 'The day it landed', type: 'date', InputLabelProps: { shrink: true }, error: clash })}
          {field('expected_delivery', 'Expected delivery', { type: 'date', InputLabelProps: { shrink: true } })}
        </Box>
        {clash && (
          <Alert severity="warning" sx={{ mt: 1.5 }} action={!existing && <Button color="inherit" size="small" onClick={() => onChange({ stage: 'in_transit' })}>Set to In transit</Button>}>
            {existing
              ? <>This job is marked {STAGES[stage].label}, so it can't arrive on a later day. If the ship is still coming, <Link component={RouterLink} to={`/shipments/${existing.id}`}>open the job</Link>, choose Other stage, then In transit. After that you can set the expected date here.</>
              : <>This job is marked {STAGES[stage].label}, but that day is still to come. Is the ship still on its way?</>}
          </Alert>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>You can upload the bill of lading itself under Documents once this is saved.</Typography>
      </Panel>
    </>
  );
}

function ShipmentForm({ existing, ports }: { existing?: Shipment; ports: Port[] }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [jobs, setJobs] = useState<JobForm[]>(() => [existing ? savedJob(existing) : newJob()]);
  const [f, setF] = useState({ client_name: existing?.client_name ?? '', client_phone: existing?.client_phone ?? '', client_email: existing?.client_email ?? '', notes: existing?.notes ?? '' });
  const [problem, setProblem] = useState('');
  const several = jobs.length > 1;
  const boxJob = jobs.find((j) => j.boxes.length > 0);
  const field = (k: keyof typeof f, label: string, extra: object = {}) => (
    <TextField margin="dense" label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
  );
  const change = (key: number, patch: Partial<JobForm>) => { if (patch.stage) setProblem(''); setJobs((old) => old.map((j) => (j.key === key ? { ...j, ...patch } : j))); };
  // The last job keeps its port and dates, ready for whatever is added next.
  const remove = (key: number) => { setProblem(''); setJobs((old) => (old.length > 1 ? old.filter((j) => j.key !== key) : [{ ...old[0], cars: [], boxes: [] }])); };
  const add = (cargo: Partial<JobForm>) => { setProblem(''); setJobs((old) => (isEmpty(old[0]) ? [{ ...old[0], ...cargo }] : [...old, newJob(cargo)])); };
  const addVehicle = () => {
    // Vehicles often come on the same ship, so the next one starts where the last one lands.
    const last = [...jobs].reverse().find((j) => j.cars.length > 0);
    add({ cars: [newCar()], ...(last && { port: last.port, terminal: last.terminal, arrival_date: last.arrival_date, stage: last.stage, assignee: last.assignee }) });
  };
  const addContainer = () => (boxJob ? change(boxJob.key, { boxes: [...boxJob.boxes, newBox()] }) : add({ boxes: [newBox()] }));

  const save = useMutation({
    mutationFn: async (): Promise<Shipment[]> => {
      if (existing) return [(await api.patch<Shipment>(`/shipments/${existing.id}`, { ...f, ...jobBody(jobs[0]) })).data];
      const bodies = jobs.map((j) => ({ ...f, ...jobBody(j), stage: j.stage, paar_status: j.boxes.length ? paarOf(j) : null, assigned_to_id: j.assignee ? Number(j.assignee) : null }));
      return several ? (await api.post<Shipment[]>('/shipments/batch', { shipments: bodies })).data : [(await api.post<Shipment>('/shipments', bodies[0])).data];
    },
    onSuccess: (saved) => {
      for (const key of ['shipments', 'dashboard', 'ports']) qc.invalidateQueries({ queryKey: [key] });
      for (const s of saved) qc.setQueryData(['shipment', String(s.id)], s);
      if (saved.length === 1) navigate(`/shipments/${saved[0].id}`);
      else navigate(`/shipments?client=${encodeURIComponent(saved[0].client_name)}`, { state: { saved: saved.length } });
    },
    onError: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const at = jobs.findIndex((j) => problemWith(j, existing?.arrival_date));
    const p = at < 0 ? '' : `${several ? `Job ${at + 1}: ` : ''}${problemWith(jobs[at], existing?.arrival_date)}`;
    setProblem(p);
    save.reset();
    if (p) window.scrollTo({ top: 0, behavior: 'smooth' });
    else save.mutate();
  };

  const message: ReactNode = problem || (save.isError && errorText(save.error));
  const first = isEmpty(jobs[0]);
  // A saved vehicle is a whole job, so there is nothing to add to it. Containers can join others on their bill of lading.
  const vehicleChoice = !existing || first;
  const containerChoice = !existing || first || !!boxJob;
  const choices = (vehicleChoice || containerChoice) && (
    <>
      {first && <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>What are you clearing?</Typography>}
      <Box sx={{ ...two, rowGap: 2, mb: 2.5 }}>
        {vehicleChoice && <Choice Icon={CarIcon} tint={TINT.blue} title={jobs.some((j) => j.cars.length) ? 'Add another vehicle' : 'Add a vehicle'} disabled={jobs.length >= MAX_JOBS}
          text={first ? 'It came on its own, for example on a RoRo ship.' : 'It came on its own, so it gets its own job with its own port and stage.'} onClick={addVehicle} />}
        {containerChoice && <Choice Icon={ContainerIcon} tint={TINT.yellow} title={boxJob ? 'Add another container' : 'Add a container'} disabled={!boxJob && jobs.length >= MAX_JOBS}
          text={first ? 'It holds vehicles, or any other cargo.' : boxJob ? 'It is on the same bill of lading as the container above.' : 'It gets its own job with its own port and stage.'} onClick={addContainer} />}
      </Box>
    </>
  );

  return (
    <Box>
    <Banner title={existing ? 'Edit shipment' : 'Add shipment'}>{existing ? existing.title : 'Say what you are clearing, where it lands and who it is for. You can fill in the rest later.'}</Banner>
    <Box component="form" onSubmit={submit} sx={{ maxWidth: 860 }}>
      {message && <Alert severity="error" sx={{ mb: 2.5 }}>{message}</Alert>}

      {jobs.map((j, i) => (
        <Box key={j.key} role={several ? 'group' : undefined} aria-label={several ? `Job ${i + 1}` : undefined}>
          {several && (
            <Box sx={{ ...steel, ...(!j.boxes.length && { backgroundImage: 'none' }), bgcolor: j.boxes.length ? TINT.yellow : TINT.blue, px: 2, py: 1.25, mb: 1.5, mt: i ? 4 : 0 }}>
              <Typography component="h2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>Job {i + 1}: {nameOf(j)}</Typography>
            </Box>
          )}
          <JobFields job={j} onChange={(patch) => change(j.key, patch)} onRemove={() => remove(j.key)} existing={existing} ports={ports} choices={first && choices} />
        </Box>
      ))}
      {/* Below the job's own details, so they never split them */}
      {!first && <Box sx={{ mt: several ? 4 : 0 }}>{choices}</Box>}

      <Panel title="Client" note={several ? 'The same for every job.' : undefined} badge={<Badge Icon={PersonIcon} tint={TINT.blue} />}>
        <Box sx={two}>
          {field('client_name', 'Name', { required: true, inputProps: { maxLength: 255 } })}
          {field('client_phone', 'Phone', { type: 'tel', inputProps: { maxLength: 30 } })}
          {field('client_email', 'Email', { type: 'email', inputProps: { maxLength: 255 } })}
        </Box>
      </Panel>
      <Panel title="Notes" note={several ? 'Saved on every job.' : undefined} badge={<Badge Icon={NotesIcon} tint={TINT.grey} />}>{field('notes', 'Anything worth remembering', { fullWidth: true, multiline: true, minRows: 2, inputProps: { maxLength: 5000 } })}</Panel>

      <Box sx={{ display: 'flex', gap: 1.5, mb: 4 }}>
        <Button type="submit" variant="contained" size="large" disabled={save.isPending}>{existing ? 'Save changes' : several ? `Save ${jobs.length} jobs` : 'Save shipment'}</Button>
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
