# Hospital Infrastructure Management Digital Twin

A frontend-only React + Vite + TypeScript digital twin of a **fictional** 520-bed referral hospital
("Meridian Referral Hospital"). It shows realistic but **simulated** data and lets you run
infrastructure scenarios (national-grid failure, generator / ATS / UPS faults, load shedding,
feeder trips, communication loss) and watch the impact on equipment, departments, alarms and beds.
It is being extended into a **training tool for building management systems (BMS)**: students operate
the simulated plant, see how control loops respond, and find faults. See [Teaching version](#teaching-version).

> All values are simulated demonstration data. The hospital, equipment ratings, loads, thresholds
> and timings are illustrative, configurable assumptions, not engineering, clinical or regulatory
> guidance. The app is monitoring and simulation only: it never connects to or controls real equipment.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine and domain tests (Vitest)
npm run typecheck  # TypeScript
npm run lint       # ESLint
npm run build      # production build in dist/
```

Requires Node 20+ (Netlify uses Node 22, see `netlify.toml`).

## Deploying to Netlify

The repo includes `netlify.toml`: build command `npm run build`, publish directory `dist`, and an
SPA redirect so deep links such as `/electrical` work. Connect the repository in Netlify and deploy;
no environment variables are needed.

## Architecture

```
UI modules (src/features/*)        read only through selectors / useTwin()
        │
Twin store (src/store/twinStore)   zustand: version counter, demo role, time zone, theme
        │  subscribe() · command()
TwinSource (src/source)            interface; SimulatedSource today, RemoteSource later
        │
TwinEngine (src/engine)            deterministic, seeded tick pipeline
   ├─ ElectricalModel              generator / ATS / UPS state machines, energisation solver,
   │                               load flow, automatic load shedding
   ├─ ControlBank                  BMS control layer: setpoints, outputs (auto / manual), PI loops,
   │                               time schedules
   ├─ subsystem models             HVAC, medical gas, water, lifts, fire
   ├─ BedModel                     bed statuses, transitions, synthetic churn
   ├─ MaintenanceBook              synthetic schedules and work orders (seeded)
   ├─ Telemetry                    points, readings (source + quality), trend buffers, staleness
   └─ AlarmBook                    de-duplicated alarms, acknowledge, comments
        │
Seed / configuration (src/seed)    hospital hierarchy, wards, topology, loads, scenarios, params,
                                   synthetic 90-day history for reports
```

Key rules the code follows:

- **One source of truth.** Every diagram, card, chart and alarm is derived from the engine state.
  The single-line diagram is drawn from the configured topology, not hand-placed graphics.
- **Deterministic.** Same seed + scenario + commands ⇒ the same event log (covered by tests).
- **Data provenance.** Every reading carries its source (`simulated`, `measured`, `manual`,
  `calculated`) and quality (`good`, `uncertain`, `bad`, `stale`); stale values are shown as stale.
- **Configurable.** Ratings, loads, shed priorities, delays, bands, thresholds and topology live in
  `src/seed/*`.
- **UTC inside, local outside.** Timestamps are stored in UTC and shown in the user's time zone.

### Deviation from the original brief

The brief proposed Next.js + NestJS + PostgreSQL. This build is frontend-only (React + Vite) for
Netlify. Consequences:

- The simulation engine runs in the browser behind the `TwinSource` interface, so a backend can be
  added later without rewriting the UI.
- **Roles are demo roles.** Permissions are modelled and checked in the command layer, but anyone can
  switch role in a static site, so this is **not** a security control. Real use needs server-side
  authentication and authorisation.
- Run history, comments, bed edits, work orders and admin changes live in the browser session only
  (role, time zone and theme are remembered in local storage).
- Reports over date ranges use a **synthetic 90-day history** generated from the seed, because a
  static site keeps only minutes of live telemetry. Each report says which basis it uses.

## Folder structure

```
src/
  app/          shell, navigation, routes
  domain/       types, bed rules, permissions, status helpers (+ tests)
  engine/       engine, electrical model, telemetry, alarms, beds, subsystems (+ tests)
  seed/         fictional hospital, electrical topology, assets, scenarios, parameters
  source/       TwinSource interface and SimulatedSource
  store/        zustand store and hooks
  features/     one folder per module (overview, 3D, beds, electrical, subsystems, assets, reports, admin),
                plus schematic (animated symbols), controls (operator panels) and lessons
  ui/           shared components (status pills, source badges, values, charts)
  lib/          formatting helpers
```

## Modules

| Route | Module |
| --- | --- |
| `/` | Overview: status strip, live building section, system tiles, alarms, beds and department supply |
| `/trends` | Trends: up to eight readings, one chart per unit, ready-made sets, CSV export |
| `/3d` | 3D hospital model (status, supply or occupancy overlays, exploded floors, equipment); services view with pipes, ducts and cables, and a guided walk per system |
| `/beds` | Beds & wards: bed board, status changes, capacity thresholds |
| `/electrical` | Animated switchboard, generators and UPS, breakers and transfer tests, department impact, Lesson 2 |
| `/hvac` | Animated chilled water plant and air handling units, operator controls, zones, points list, Lesson 1 |
| `/water` | Cold water, hot water and drainage with controls, Lesson 3 |
| `/medical-gas` | Oxygen, nitrous oxide, medical air and vacuum plant (monitoring only), Lesson 4 |
| `/lifts` | Shafts, doors, counterweights and landing calls with group control (monitoring only), Lesson 5 |
| `/fire` | Smoke control section, sprinkler pumps, cause and effect table (monitoring only), Lesson 6 |
| `/security` | Nurse call board, controlled doors and cameras (monitoring only), Lesson 7 |
| `/cold` | Blood, vaccine, medicine, plasma and food stores, IT server room cooling, Lesson 8 |
| `/lighting` | Six lighting zones with daylight, occupancy, night and dusk control, emergency lighting, Lesson 9 |
| `/energy` | Live energy flow by use, compared with a usual day, Lesson 10 |
| `/learn` | Learning center: ten lessons, 16 fault-finding exercises, ten quizzes, results file, instructor view |
| `/simulation` | Simulation Center: 34 scenarios, guided or automatic, extra fault injection |
| `/alarms` | Alarm list (filter, acknowledge, comment, CSV) and event history |
| `/assets` | Asset register, work orders, preventive schedules, maintenance dashboard |
| `/reports` | 12 reports with date range, CSV export and print layout |
| `/admin` | Demo users and permissions, structure and ward thresholds, simulation parameters, time zone, audit log, system health |

## Visual design and live activity

- **Overview:** a status strip (building state, alarms by priority, power source, cooling load, outputs in
  manual), a live **building section** showing every department, the plant and the risers that carry power,
  chilled water, water and oxygen, one tile per system with its trend, and alarms that can be acknowledged
  in place. Services move while they flow and turn grey when they stop.
- **Control room style:** the screen is neutral grey. Amber and red are kept for warnings and critical alarms,
  blue for generator supply and selection, violet for outputs in manual.
- **Navigation** is grouped into Operate, Building systems, Learn, and Hospital & records.
- **Alarm help:** every alarm code explains what it means and what to check first (`src/domain/alarmHelp.ts`).
- **3D model:** exterior view of the building at dusk (curtain wall, slab bands, rooftop plant with
  cooling tower fans that turn while the towers run, helipad, signage, entrances, roads, trees, a patrolling
  ambulance). Window lighting follows the twin: lit on grid, dimmer on generator or UPS, dark with no
  supply, pulsing red or amber for alarms. X-ray view shows departments, equipment and lift cars.
- **Inside view (cut-away floor plans):** every floor as a plan with rooms, the main corridor, the
  lift core and both stairs, the B1 plant rooms (generator, switchgear, UPS, HVAC, medical gas, water)
  and all ~520 beds coloured by live status. Every modelled component has a recognisable 3D model
  (generator sets, transformer, switchboards, UPS with battery racks, chillers, pumps, AHUs, tanks,
  oxygen VIE and manifold, compressor plant, zone and fire panels, lift motors) placed where it is
  installed, with its ID label and an alarm beacon. Pick a floor (B1 to roof), or use **Find
  equipment** to search by ID, name, type or room: the view opens that floor and flies the camera to
  the component. Links with `?asset=ID` open the same way.
- **Live activity:** LIVE / SIM RUN indicator with the latest event in the header, pop-up cards for
  new alarms, alarm counts on the navigation, a bell that shakes on new critical alarms, icons per
  subsystem and event type, animated KPI values, turning fans and pumps, gliding lift cars, a
  spinning ring on running generators and moving water in tanks.
- **Room when you need it:** every titled section on every page collapses from its header, and each
  page has **Collapse all / Expand all**. The sidebar collapses to an icon rail, and the 3D model has a
  **Wide view** that gives the building the full width. These choices are remembered in this browser.
- All animation is switched off for users who set "reduce motion" in their operating system.

## Teaching version

The simulator is being rebuilt system by system so that students can learn how a BMS works.

**Done: controls and HVAC**

- **Plant:** two chillers with lead/lag staging and high-pressure trip, three chilled water and three
  condenser water pumps (duty, assist, standby with automatic changeover), two cooling towers, and six
  air handling units with dampers, filter, cooling coil, reheat, supply and extract fans.
- **Controls:** each unit has a named controller with real point types (AI, AO, DI, DO, AV). Setpoints,
  auto/manual modes, loop tuning and time schedules can be changed by the engineer and administrator
  roles (`control.operate`). Every change is written to the event log.
- **Follow the reading:** click any value to trace it from field device to controller, network and screen.
- **Faults:** chilled water pump failure, cooling tower fan failure, stuck cooling valve, drifting room
  sensor, chiller trip, blocked filter, fan failure.
- **Lesson 1, How a control loop works:** nine steps on the theatre unit that check the student's actions.
- **Clock speed** ×1 to ×60 on the HVAC page. Starting or resetting a scenario returns every control to
  its default.

Thermal behaviour is a simplified model with time compressed, so a room responds in minutes, not hours.

**Done: dashboard and navigation** (see Visual design below).

**Done: electrical and water**

- **Electrical:** two transformers, two board sections with a bus coupler and interlock, transfer switch,
  generators with a load test, two UPS units and an energy meter on every board.
- **Water:** two basement tanks, transfer pumps, roof tank with booster pumps, two hot water calorifiers with
  circulation, and drainage pumps. Hot water safety (60 °C stored, 50 °C return) is part of Lesson 3.

**Done: medical gas, lifts and fire.** A BMS only watches these systems, so their pages have no controls and
explain why.

- **Medical gas:** three compressors and three vacuum pumps that take turns, receiver and reserve cylinders,
  liquid oxygen with two reserve banks, nitrous oxide manifold with automatic changeover, pressures in kPa by area.
- **Lifts:** group control that sends the best placed car to each landing call, and recall by the fire alarm.
- **Fire:** smoke by compartment, smoke dampers, stair fans, stopped air handling, lift recall and the fire pump.
  The cause and effect table shows which action is proven and which one failed. Every alarm is labelled as a drill.

**Done: security, cold storage, lighting and energy**

- **Security and nurse call:** eight badge doors that unlock in a fire (the maternity door after a delay), drawn
  camera pictures, and calls from all wards with waiting times. Monitoring only.
- **Cold storage and IT room:** air and product temperature for five stores with doors, defrost and compressor
  control; a server room with duty and standby coolers.
- **Lighting:** lamps follow daylight, people, the clock or dusk. An emergency battery lights the exits.
- **Energy:** power by use from the models, so waste in one system shows on the meter and on the switchboard.

**Done: services in the 3D model**

- **Services view:** pipes, ducts, cables and data lines from the plant rooms to every floor, one system at a
  time or several together. Stripes move with the live flow; stopped, faulty and generator-fed runs change colour.
- **Moving plant:** fans, pumps, compressors, chillers and generators turn when their model runs. Tanks show levels.
- **Follow a system:** a guided walk with live values at each stop, for all ten systems.

**Done: teaching tools**

- **Fault finding:** a call comes in and one hidden fault is in the running hospital. Students look for it on the
  real pages and answer three questions: where, what and what first. From level 2 the faulty machine raises no
  alarm of its own.
- **Quizzes:** five questions with explanations for each of the ten systems.
- **Results file:** one JSON file per student with lessons, answers and marks. Nothing leaves the browser by itself.
- **Instructor view:** hide a fault on this computer or send it as a code, open the files of a class, export CSV.

Marks and exercise codes are kept in the browser, so they are for learning and not proof in an exam.

## Grid-failure simulation stages

1. Normal grid operation
2. Grid failure (UPS carries critical loads, unbacked loads lose supply)
3. Generator start-up (crank, ramp, must hold V and f inside the band before it may close)
4. ATS transfer (transfer delay, neutral, close on emergency)
5. Generator operation (loading, remaining capacity, load shedding if over limit)
6. Grid restoration (grid must stay healthy for the retransfer delay, retransfer, generator cooldown)

Guided mode pauses at each stage; automatic mode runs through and restores the grid after a
configurable time. Faults branch the same state machines rather than playing separate animations.

## Build phases

- **Phase 1 (done):** shell, seeded hospital, overview, beds & wards, electrical twin, grid-failure
  simulation with fault scenarios, alarms & events.
- **Phase 2 (done):** HVAC, medical gas, water, lifts, fire & safety, with seven more scenarios
  (theatre AHU failure, chiller trip, oxygen VIE depletion, ICU gas leak, water mains loss,
  lift fault, simulated fire drill). Grid failures cascade into every subsystem through the
  electrical model (e.g. passenger lifts stop, air and vacuum plants run on receivers).
- **Phase 3 (done):** 3D hospital model (React Three Fiber, loaded on demand). Floors and
  departments are schematic blocks keyed to the same IDs as alarms and assets; colour by overall
  status, electrical supply or bed occupancy; exploded/stacked view, floor toggles and focus,
  equipment markers per subsystem, live lift cars, and a text list that mirrors the 3D view.
- **Phase 4 (done):** asset register with live state and last communication, synthetic preventive
  schedules and work orders (raise, start, complete, with downtime), maintenance dashboard
  (overdue, upcoming, recurring faults, downtime), 12 reports with CSV and print, and an
  administration area (demo users and permission matrix, ward thresholds, simulation parameters,
  time zone and theme, audit log, system health).
