import type { DataSource, Id, Quality, Reading, TelemetryPoint, TrendSample } from '@/domain/types';

const TREND_LEN = 900;

/** Registry of telemetry points plus their latest readings and short trend buffers. */
export class Telemetry {
  points = new Map<Id, TelemetryPoint>();
  readings = new Map<Id, Reading>();
  trends = new Map<Id, TrendSample[]>();
  /** Assets whose communications are currently lost: their readings stop updating. */
  silenced = new Set<Id>();
  private byAsset = new Map<Id, Id[]>();

  define(assetId: Id, key: string, label: string, unit: string, decimals = 1, extra: Partial<TelemetryPoint> = {}) {
    const id = `${assetId}.${key}`;
    const p: TelemetryPoint = { id, assetId, key, label, unit, decimals, staleAfterS: 15, ...extra };
    this.points.set(id, p);
    const list = this.byAsset.get(assetId) ?? [];
    list.push(id);
    this.byAsset.set(assetId, list);
    return p;
  }

  pointsOf(assetId: Id): TelemetryPoint[] {
    return (this.byAsset.get(assetId) ?? []).map((id) => this.points.get(id)!);
  }

  write(
    assetId: Id,
    key: string,
    value: number | string | boolean,
    t: number,
    iso: string,
    opts: { quality?: Quality; source?: DataSource; runId?: Id } = {},
  ) {
    if (this.silenced.has(assetId)) return;
    const pointId = `${assetId}.${key}`;
    const v = typeof value === 'number' && !Number.isFinite(value) ? 0 : value;
    this.readings.set(pointId, {
      pointId,
      t,
      ts: iso,
      value: v,
      quality: opts.quality ?? 'good',
      source: opts.source ?? 'simulated',
      runId: opts.runId,
    });
  }

  /** Append the current numeric value of every point to its trend buffer. */
  sample(t: number) {
    for (const [id, r] of this.readings) {
      if (typeof r.value !== 'number') continue;
      let buf = this.trends.get(id);
      if (!buf) {
        buf = [];
        this.trends.set(id, buf);
      }
      if (this.silenced.has(this.points.get(id)?.assetId ?? '')) continue;
      buf.push({ t, v: r.value });
      if (buf.length > TREND_LEN) buf.splice(0, buf.length - TREND_LEN);
    }
  }

  num(pointId: Id): number {
    const r = this.readings.get(pointId);
    return typeof r?.value === 'number' ? r.value : NaN;
  }
}
