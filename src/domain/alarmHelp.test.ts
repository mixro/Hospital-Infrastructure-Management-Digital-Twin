import { describe, expect, it } from 'vitest';
import { ALARM_HELP } from './alarmHelp';

const SOURCES = import.meta.glob('../engine/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('alarm help', () => {
  it('explains every alarm code the engine can raise', () => {
    const codes = new Set<string>();
    for (const [file, text] of Object.entries(SOURCES)) {
      if (file.includes('.test.')) continue;
      for (const m of text.matchAll(/code: '([A-Z0-9_]+)'/g)) codes.add(m[1]);
      for (const m of text.matchAll(/alarm\([^\n]*?'([A-Z][A-Z0-9_]{3,})', (?:'(?:info|warning|critical)'|[^,']*\? 'critical')/g)) codes.add(m[1]);
    }
    expect(codes.size).toBeGreaterThan(40);
    expect([...codes].filter((c) => !ALARM_HELP[c])).toEqual([]);
  });
});
