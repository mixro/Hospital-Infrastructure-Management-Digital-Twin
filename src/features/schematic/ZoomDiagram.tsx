/**
 * Frame shared by every system diagram. On the page the drawing is wide enough to read and scrolls
 * sideways on phones; the full view fills the screen and is moved with a finger, a pinch or the mouse.
 */
import { Maximize2, Minimize2, Minus, Plus, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode, type SVGProps } from 'react';
import { clampView, fitView, openingView, zoomAt, type View } from './zoomView';

const TOOL = 'flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-md border border-line-2 bg-panel-2 text-[13px] hover:border-acc sm:h-9 sm:min-w-9';
/** Finger or mouse travel, in pixels, before a press becomes a drag instead of a click. */
const DRAG = 6;

interface Props {
  w: number;
  h: number;
  /** Narrowest the drawing gets on tablets and small laptops, in pixels. */
  minW: number;
  /** Heading of the full view. */
  title: string;
  /** Zoom buttons and mouse panning on the page as well. Without them, wide screens show the plain drawing. */
  tools?: boolean;
  legend?: (full: boolean) => ReactNode;
  svg: SVGProps<SVGSVGElement>;
  children: ReactNode;
}

export default function ZoomDiagram({ w: W, h: H, minW, title, tools = false, legend, svg, children }: Props) {
  const whole: View = { x: 0, y: 0, w: W, h: H };
  const [view, setView] = useState(whole);
  const [full, setFull] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ x: number; y: number; dist: number; view: View } | null>(null);
  const moved = useRef(false);

  const canPan = full || (tools && view.w < W);
  const size = () => svgRef.current!.getBoundingClientRect();
  const fit = () => {
    if (!full) return setView(whole);
    const r = size();
    setView(fitView(W, H, r.width, r.height));
  };
  const zoom = (k: number, at?: { x: number; y: number }) => setView((o) => zoomAt(o, k, at ?? { x: o.x + o.w / 2, y: o.y + o.h / 2 }, W));
  const close = () => {
    fingers.current.clear();
    start.current = null;
    setView(whole);
    setFull(false);
    requestAnimationFrame(() => openRef.current?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (!full) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = before;
    };
  }, [full]);

  // Open at a readable size on small screens, and again when the phone is turned.
  useLayoutEffect(() => {
    if (!full) return;
    dialogRef.current?.showModal();
    const el = svgRef.current!;
    const open = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const box = el.querySelector<SVGGraphicsElement>('.eq.sel')?.getBBox();
      setView(openingView(W, H, r.width, r.height, box && { x: box.x + box.width / 2, y: box.y + box.height / 2 }));
    };
    open();
    const o = new ResizeObserver(open);
    o.observe(el);
    return () => o.disconnect();
  }, [full, W, H]);

  // React listens for the wheel passively, so the page would scroll as well. Attach it directly.
  useEffect(() => {
    const el = svgRef.current;
    if (!el || (!full && !tools)) return;
    const onWheel = (e: WheelEvent) => {
      if (!full && !e.ctrlKey && !e.metaKey) return; // on the page, a plain wheel keeps scrolling the page
      e.preventDefault();
      if (!e.deltaY) return;
      const r = el.getBoundingClientRect();
      const k = e.deltaY > 0 ? 1.15 : 0.87;
      setView((o) => zoomAt(o, k, { x: o.x + ((e.clientX - r.left) / r.width) * o.w, y: o.y + ((e.clientY - r.top) / r.height) * o.h }, W));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [full, tools, W]);

  /** Middle of the fingers and the distance between the first two. */
  const grip = () => {
    const [a, b] = [...fingers.current.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, dist: 0 };
  };
  const onDown = (e: RPointerEvent) => {
    if (!fingers.current.size) moved.current = false;
    if (!canPan && !(tools && e.pointerType === 'mouse')) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    start.current = { ...grip(), view };
  };
  const onMove = (e: RPointerEvent) => {
    const s = start.current;
    if (!s || !fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = grip();
    if (!moved.current) {
      if (Math.hypot(g.x - s.x, g.y - s.y) < DRAG && Math.abs(g.dist - s.dist) < DRAG) return;
      moved.current = true;
    }
    // Captured only once it is a drag, so a plain click still reaches the equipment.
    svgRef.current!.setPointerCapture(e.pointerId);
    const r = size();
    const at = { x: s.view.x + ((s.x - r.left) / r.width) * s.view.w, y: s.view.y + ((s.y - r.top) / r.height) * s.view.h };
    const z = s.dist && g.dist ? zoomAt(s.view, s.dist / g.dist, at, W) : s.view;
    setView(clampView({ ...z, x: z.x - ((g.x - s.x) / r.width) * z.w, y: z.y - ((g.y - s.y) / r.height) * z.h }, W, H));
  };
  const onUp = (e: RPointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    // The finger that stays down carries on from here.
    start.current = fingers.current.size ? { ...grip(), view } : null;
  };

  const drawing = (
    <svg
      {...svg}
      ref={svgRef}
      className={`${svg.className ?? ''} block w-full ${full ? 'h-full' : 'min-w-(--on-phone) sm:min-w-(--on-tablet)'} ${canPan ? 'touch-none' : ''} ${full || tools ? 'select-none' : ''}`}
      style={{ '--on-phone': `${Math.round(W * 0.82)}px`, '--on-tablet': `${minW}px` } as React.CSSProperties}
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={onUp}
      onClickCapture={(e) => {
        if (moved.current) e.stopPropagation();
        moved.current = false;
      }}
    >
      {children}
    </svg>
  );
  const zoomTools = (
    <>
      <button type="button" className={TOOL} aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.8)}>
        <Plus size={16} aria-hidden />
      </button>
      <button type="button" className={TOOL} aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1.25)}>
        <Minus size={16} aria-hidden />
      </button>
      <button type="button" className={TOOL} aria-label="Show the whole diagram" title="Show the whole diagram" onClick={fit}>
        <RotateCcw size={15} aria-hidden />
      </button>
    </>
  );

  if (full)
    return (
      <>
        {/* Holds the place of the diagram, so the page does not jump behind the full view. */}
        <div className="min-h-9" style={{ aspectRatio: `${W} / ${H}` }} />
        <dialog
          ref={dialogRef}
          aria-label={`${title}, full view`}
          onClose={close}
          className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-panel pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] text-ink"
        >
          <div className="flex h-full flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <h2 className="mr-auto text-[17px] font-semibold max-sm:w-full">{title}</h2>
              {zoomTools}
              <button type="button" className={`${TOOL} px-3 max-sm:ml-auto`} onClick={() => dialogRef.current?.close()}>
                <Minimize2 size={15} aria-hidden /> Exit full view
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">{drawing}</div>
            <p className="text-[12.5px] text-mute sm:hidden">Drag to move, pinch to zoom. Turn the phone sideways to see more.</p>
            {legend && <div className="hidden sm:block [@media(max-height:500px)]:hidden">{legend(true)}</div>}
          </div>
        </dialog>
      </>
    );
  return (
    <div className="space-y-2">
      <div className={`flex items-center gap-1 ${tools ? '' : 'lg:hidden'}`}>
        <span className="text-[12.5px] text-mute sm:hidden">Swipe sideways to see the rest</span>
        {tools && <div className="hidden gap-1 sm:flex">{zoomTools}</div>}
        <button ref={openRef} type="button" className={`${TOOL} ml-auto shrink-0 px-3`} onClick={() => setFull(true)}>
          <Maximize2 size={15} aria-hidden /> Full view
        </button>
      </div>
      <div className="overflow-x-auto">{drawing}</div>
      {legend?.(false)}
    </div>
  );
}
