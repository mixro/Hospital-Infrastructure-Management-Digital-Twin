import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react';
import { TwinVersion, onTwinChange, source } from './twinStore';

const SLOW_MS = 1000;

/**
 * Passes twin updates to the screen. Clock updates are transitions: React draws them in short slices, so
 * animations keep their frame rate while a page updates. Only one is drawn at a time; if more arrive
 * meanwhile, the newest state is drawn next. User commands are drawn at once.
 */
export default function TwinProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState({ v: 0, slow: 0 });
  const drawing = useRef(false);
  const waiting = useRef(false);
  const update = useRef<(urgent: boolean) => void>(() => {});

  useEffect(() => {
    let v = 0;
    let slow = 0;
    let slowAt = 0;
    update.current = (urgent) => {
      if (!urgent && drawing.current) {
        waiting.current = true;
        return;
      }
      v++;
      const now = performance.now();
      if (urgent || !source.clock.playing || now - slowAt >= SLOW_MS) {
        slow = v;
        slowAt = now;
      }
      const next = { v, slow };
      if (urgent) setVersion(next);
      else {
        drawing.current = true;
        startTransition(() => setVersion(next));
      }
    };
    return onTwinChange((urgent) => update.current(urgent));
  }, []);

  useEffect(() => {
    drawing.current = false;
    if (!waiting.current) return;
    waiting.current = false;
    update.current(false);
  }, [version]);

  return <TwinVersion value={version}>{children}</TwinVersion>;
}
