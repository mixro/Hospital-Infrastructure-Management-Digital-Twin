import type { GasModel } from '@/engine/subsystems/gas';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { GAS_LABEL, GAS_LIMITS, GAS_ZONES, type GasKind } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { Meter, TrendChart } from '@/ui/charts';
import { Kpi, PageHeader, Panel, Pill, SimBadge, type Tone } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { Pipe, SBox, Schematic, SubsystemAlarms, useSelectedAsset } from '../common/common';

const KINDS: GasKind[] = ['O2', 'AIR', 'VAC'];
const zoneTone = (v: number, g: GasKind): Tone => (v < GAS_LIMITS[g].lo ? 'crit' : v > GAS_LIMITS[g].hi ? 'warn' : 'ok');

export default function GasPage() {
  const { twin } = useTwin();
  const m = getModel<GasModel>(twin.subsystems, 'medical_gas');
  const s = m.s;
  const [sel, setSel] = useSelectedAsset('O2-VIE');
  const lowZones = s.zones.filter((z) => KINDS.some((g) => z[g] < GAS_LIMITS[g].lo));
  const srcLabel = s.source === 'VIE' ? 'VIE (primary)' : s.source === 'BANK_A' ? 'Reserve bank A' : 'Reserve bank B';
  return (
    <div className="space-y-3">
      <PageHeader title="Medical gas management" sub="Oxygen, medical air and vacuum sources and pipeline zones. Monitoring only: this platform never opens or closes a valve. Pressures and limits are illustrative and must be set by qualified personnel." right={<SimBadge />} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Kpi label="Oxygen source" value={srcLabel} sub={s.source === 'VIE' ? 'automatic changeover armed' : 'running on reserve'} tone={s.source === 'VIE' ? 'ok' : 'warn'} />
        <Kpi label="Liquid oxygen (VIE)" value={`${fmtNum(s.vieLevelPct)} %`} tone={s.vieLevelPct < 15 ? 'crit' : s.vieLevelPct < 30 ? 'warn' : 'ok'} source="simulated" />
        <Kpi label="Medical air plant" value={s.airPlantRunning ? 'Running' : 'Stopped'} sub={`receiver ${fmtNum(s.airReceiverBar, 1)} bar`} tone={s.airPlantRunning ? 'ok' : 'warn'} />
        <Kpi label="Vacuum plant" value={s.vacPlantRunning ? 'Running' : 'Stopped'} sub={`reservoir ${fmtNum(s.vacReserveKpa)} kPa vac`} tone={s.vacPlantRunning ? 'ok' : 'warn'} />
        <Kpi label="Zones out of range" value={lowZones.length} sub={lowZones.map((z) => z.id).join(', ') || 'none'} tone={lowZones.length ? 'crit' : 'ok'} />
      </div>
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Supply schematic" right="sources → manifold → pipeline zones">
          <Schematic w={1000} h={440} label="Medical gas schematic">
            <SBox x={20} y={30} w={190} h={70} label="O2-VIE" lines={[`LOX ${fmtNum(s.vieLevelPct)}%`, s.source === 'VIE' ? 'supplying' : 'standby / empty']} tone={s.vieLevelPct < 15 ? 'crit' : s.vieLevelPct < 30 ? 'warn' : 'ok'} selected={sel === 'O2-VIE'} onClick={() => setSel('O2-VIE')} />
            <SBox x={20} y={120} w={190} h={70} label="O2-MAN" lines={[`Bank A ${fmtNum(s.bankA)}% · B ${fmtNum(s.bankB)}%`, srcLabel]} tone={s.source === 'VIE' ? 'ok' : 'warn'} selected={sel === 'O2-MAN'} onClick={() => setSel('O2-MAN')} />
            <SBox x={20} y={230} w={190} h={70} label="MA-1" lines={[s.airPlantRunning ? 'running' : 'stopped (no supply)', `receiver ${fmtNum(s.airReceiverBar, 1)} bar`]} tone={s.airPlantRunning ? 'ok' : 'warn'} selected={sel === 'MA-1'} onClick={() => setSel('MA-1')} rotor="pump" running={s.airPlantRunning} />
            <SBox x={20} y={330} w={190} h={70} label="VAC-1" lines={[s.vacPlantRunning ? 'running' : 'stopped (no supply)', `reservoir ${fmtNum(s.vacReserveKpa)} kPa`]} tone={s.vacPlantRunning ? 'ok' : 'warn'} selected={sel === 'VAC-1'} onClick={() => setSel('VAC-1')} rotor="pump" running={s.vacPlantRunning} />
            <Pipe d="M210 65 H300 M210 155 H300 M300 65 V400" on flow />
            <Pipe d="M210 265 H330 V400" on={s.airReceiverBar > 3} flow={s.airPlantRunning} />
            <Pipe d="M210 365 H360 V400" on={s.vacReserveKpa > 20} flow={s.vacPlantRunning} />
            <text x={218} y={58} className="val">O2</text>
            <text x={218} y={258} className="val">AIR</text>
            <text x={218} y={358} className="val">VAC</text>
            {GAS_ZONES.map((gz, i) => {
              const z = s.zones.find((x) => x.id === gz.id)!;
              const y = 20 + i * 82;
              const t: Tone = KINDS.some((g) => zoneTone(z[g], g) === 'crit') ? 'crit' : KINDS.some((g) => zoneTone(z[g], g) === 'warn') ? 'warn' : 'ok';
              return (
                <g key={gz.id}>
                  <Pipe d={`M300 ${y + 34} H560`} on flow />
                  <SBox x={560} y={y} w={420} h={66} label={`${gz.id} · ${gz.name}`} lines={[`O2 ${fmtNum(z.O2, 2)} bar · Air ${fmtNum(z.AIR, 2)} bar · Vac ${fmtNum(z.VAC)} kPa`]} tone={t} selected={sel === gz.id} onClick={() => setSel(gz.id)} />
                </g>
              );
            })}
          </Schematic>
        </Panel>
        <Panel title="Selected equipment">
          <AssetDetail id={sel} compact />
        </Panel>
      </div>
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title="Pipeline zones" right="illustrative alarm limits" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-mute">
                  {['Zone', 'Departments', ...KINDS.map((g) => `${GAS_LABEL[g]} (${GAS_LIMITS[g].unit})`), 'Status'].map((h) => (
                    <th key={h} className="px-2 py-1.5 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {GAS_ZONES.map((gz) => {
                  const z = s.zones.find((x) => x.id === gz.id)!;
                  const low = KINDS.filter((g) => z[g] < GAS_LIMITS[g].lo);
                  return (
                    <tr key={gz.id} className="cursor-pointer border-b border-line hover:bg-panel-2" onClick={() => setSel(gz.id)}>
                      <td className="px-2 py-1.5 font-medium">{gz.name}</td>
                      <td className="px-2 py-1.5 text-mute">{gz.departmentIds.map((d) => deptById.get(d)?.name ?? d).join(', ')}</td>
                      {KINDS.map((g) => (
                        <td key={g} className="px-2 py-1.5 font-mono tnum">
                          <span className={zoneTone(z[g], g) === 'crit' ? 'font-semibold text-crit' : ''}>{fmtNum(z[g], g === 'VAC' ? 0 : 2)}</span>
                          <span className="text-faint"> ({GAS_LIMITS[g].lo}–{GAS_LIMITS[g].hi})</span>
                        </td>
                      ))}
                      <td className="px-2 py-1.5">{low.length ? <Pill tone="crit">{low.join(', ')} low</Pill> : <Pill tone="ok">in range</Pill>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Source contents">
          <div className="space-y-2">
            <Meter label="Liquid oxygen (VIE)" value={s.vieLevelPct} tone={s.vieLevelPct < 15 ? 'crit' : s.vieLevelPct < 30 ? 'warn' : 'ok'} />
            <Meter label="Reserve bank A" value={s.bankA} tone={s.bankA < 50 ? 'warn' : 'ok'} />
            <Meter label="Reserve bank B" value={s.bankB} tone={s.bankB < 50 ? 'warn' : 'ok'} />
            <Meter label="Air receiver" value={s.airReceiverBar} max={10} unit=" bar" tone={s.airReceiverBar < 6 ? 'warn' : 'ok'} right={`${fmtNum(s.airReceiverBar, 1)} bar`} />
            <Meter label="Vacuum reservoir" value={s.vacReserveKpa} max={90} tone={s.vacReserveKpa < 45 ? 'warn' : 'ok'} right={`${fmtNum(s.vacReserveKpa)} kPa`} />
            <p className="pt-1 text-[12px] text-faint">VIE vaporisation needs no electrical supply. Air and vacuum plants run from the essential supply; receivers buffer short interruptions.</p>
          </div>
        </Panel>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title="Oxygen pipeline pressure" right="bar">
          <TrendChart series={GAS_ZONES.map((z) => ({ pointId: `${z.id}.o2`, label: z.name }))} unit="bar" />
        </Panel>
        <Panel title="Source levels" right="%">
          <TrendChart series={[{ pointId: 'O2-VIE.level', label: 'VIE' }, { pointId: 'O2-MAN.bank_a', label: 'Bank A' }, { pointId: 'O2-MAN.bank_b', label: 'Bank B' }]} unit="%" domain={[0, 100]} />
        </Panel>
      </div>
      <Panel title="Medical gas alarms">
        <SubsystemAlarms subsystem="medical_gas" />
      </Panel>
    </div>
  );
}
