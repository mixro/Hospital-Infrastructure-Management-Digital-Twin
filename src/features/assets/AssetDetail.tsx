import { Link, useLocation } from 'react-router-dom';
import { fmtTime } from '@/lib/format';
import { assetById } from '@/seed/assets';
import { deptById, locationName } from '@/seed/hospital';
import { useTwin, useTwinStore } from '@/store/twinStore';
import { Empty, Pill, SourceBadge, TelemetryTable, sevTone } from '@/ui';
import { sourcePath } from '../electrical/elecView';

/** Asset details used everywhere an asset can be selected (diagrams, 3D, register). */
export default function AssetDetail({ id, compact }: { id: string; compact?: boolean }) {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const loc = useLocation();
  const asset = assetById.get(id);
  const load = twin.elec.g.loadById.get(id);
  const node = twin.elec.g.byId.get(id);
  const alarms = twin.alarms.list.filter((a) => a.assetId === id).slice(0, compact ? 4 : 10);
  if (!asset && !load) return <Empty>Select equipment to see its details.</Empty>;
  const path = node ? sourcePath(twin, id) : null;
  const served = node ? [...new Set(twin.elec.g.loadsBelow.get(id)!.flatMap((l) => l.departmentIds))] : [];
  return (
    <div className="space-y-3 text-[13px]">
      {asset ? (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[18px]">{asset.name}</h3>
            <SourceBadge source={asset.dataSource} />
          </div>
          <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-mute">
            <dt>Asset ID</dt>
            <dd className="font-mono text-ink">{asset.id}</dd>
            <dt>Type</dt>
            <dd className="text-ink">
              {asset.type} · {asset.category}
            </dd>
            <dt>Location</dt>
            <dd className="text-ink">{locationName(asset.locationId)}</dd>
            {asset.rating && (
              <>
                <dt>Rating</dt>
                <dd className="text-ink">
                  {Object.entries(asset.rating)
                    .map(([, q]) => `${q.value} ${q.unit}`)
                    .join(' · ')}{' '}
                  <span className="text-faint">(illustrative)</span>
                </dd>
              </>
            )}
            <dt>Criticality</dt>
            <dd className="text-ink">{asset.criticality} of 5</dd>
            {asset.manufacturer && !compact && (
              <>
                <dt>Make / model</dt>
                <dd className="text-ink">
                  {asset.manufacturer} {asset.model ?? ''} <span className="text-faint">(synthetic)</span>
                </dd>
              </>
            )}
          </dl>
        </div>
      ) : (
        load && (
          <div>
            <h3 className="text-[18px]">{load.name}</h3>
            <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-mute">
              <dt>Load ID</dt>
              <dd className="font-mono text-ink">{load.id}</dd>
              <dt>Class</dt>
              <dd className="text-ink">{load.cls.replace(/_/g, ' ')}</dd>
              <dt>Design load</dt>
              <dd className="text-ink">{load.kw} kW (illustrative)</dd>
              {load.shedPriority !== undefined && (
                <>
                  <dt>Shed priority</dt>
                  <dd className="text-ink">{load.shedPriority} (lower sheds first)</dd>
                </>
              )}
              <dt>Status</dt>
              <dd className="text-ink">{twin.elec.s.loadOn[load.id] ? `supplied, ${Math.round(twin.elec.s.loadKw[load.id])} kW` : twin.elec.s.shed.includes(load.id) ? 'shed' : 'not supplied'}</dd>
            </dl>
          </div>
        )
      )}
      {path && (
        <div>
          <div className="mb-0.5 text-mute">Source path {path.live ? '' : '(de-energised)'}</div>
          <div className={`font-mono text-[12px] ${path.live ? 'text-ink' : 'text-crit'}`}>{path.path.join(' → ')}</div>
        </div>
      )}
      {served.length > 0 && (
        <div>
          <div className="mb-0.5 text-mute">Departments served</div>
          <div className="flex flex-wrap gap-1">
            {served.map((d) => (
              <Link key={d} to={`/beds?dept=${d}`} className="rounded border border-line px-1.5 py-0.5 text-[12px] hover:border-acc">
                {deptById.get(d)?.name ?? d}
              </Link>
            ))}
          </div>
        </div>
      )}
      {asset && (
        <div>
          <div className="mb-1 text-mute">Telemetry</div>
          <TelemetryTable assetId={id} />
        </div>
      )}
      <div>
        <div className="mb-1 text-mute">Recent alarms</div>
        {alarms.length === 0 ? (
          <p className="text-faint">None recorded.</p>
        ) : (
          <ul className="space-y-1">
            {alarms.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2">
                <Pill tone={a.state === 'cleared' ? 'off' : sevTone[a.severity]}>{a.state}</Pill>
                <span className="min-w-0 flex-1">{a.title}</span>
                <span className="font-mono text-[11.5px] text-faint">{fmtTime(a.firstAt, tz)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {asset && loc.pathname !== '/3d' && (
        <Link to={`/3d?asset=${id}`} className="inline-block text-acc hover:underline">
          Show in 3D model
        </Link>
      )}
    </div>
  );
}
