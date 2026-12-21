import { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';

interface Props {
  title: string;
  index: number;
  onTarget: (target: number | null) => void;
  onDrop: (target: number) => void;
  onMove: (direction: 'up' | 'down') => void;
}

export function CardDragHandle({ title, index, onTarget, onDrop, onMove }: Props) {
  const handle = useRef<HTMLButtonElement>(null);
  const pointer = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const [moving, setMoving] = useState(false);
  const [position, setPosition] = useState<number | null>(null);

  const targetAt = (x: number, y: number) => {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-card-index]');
    if (!target || target.closest('.dash-grid, .dash-list-grid') !== handle.current?.closest('.dash-grid, .dash-list-grid')) return null;
    const destination = Number(target.dataset.cardIndex);
    return destination === index ? null : destination;
  };

  const cancel = () => {
    pointer.current = null;
    setMoving(false);
    setPosition(null);
    onTarget(null);
  };

  useEffect(() => {
    if (!moving) return;
    const interval = window.setInterval(() => {
      const point = pointer.current;
      if (!point) return;
      const dy = point.y < 60 ? -15 : point.y > window.innerHeight - 60 ? 15 : 0;
      if (!dy) return;
      window.scrollBy(0, dy);
      const target = targetAt(point.x, point.y);
      setPosition(target);
      onTarget(target);
    }, 25);
    return () => window.clearInterval(interval);
  }, [moving, index, onTarget]);

  return (
    <button type="button" className="drag-handle" ref={handle}
      title="Arraste para reordenar ou use as setas" aria-label={`Mover ${title}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancel();
        if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          if (e.key === 'ArrowLeft') onDrop(index - 1);
          if (e.key === 'ArrowRight') onDrop(index + 1);
          if (e.key === 'ArrowUp') onMove('up');
          if (e.key === 'ArrowDown') onMove('down');
        }
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
      }}
      onPointerMove={(e) => {
        const point = pointer.current;
        if (!point || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        point.x = e.clientX;
        point.y = e.clientY;
        if (!moving && Math.hypot(point.x - point.startX, point.y - point.startY) < 5) return;
        setMoving(true);
        const target = targetAt(point.x, point.y);
        setPosition(target);
        onTarget(target);
        e.currentTarget.style.setProperty('--drag-x', Math.max(8, Math.min(innerWidth - 232, point.x + 12)) + 'px');
        e.currentTarget.style.setProperty('--drag-y', Math.max(8, point.y - 52) + 'px');
      }}
      onPointerUp={(e) => {
        if (pointer.current && moving) {
          const target = targetAt(e.clientX, e.clientY);
          if (target !== null) onDrop(target);
        }
        cancel();
      }}
      onLostPointerCapture={cancel}
      onDoubleClick={(e) => e.stopPropagation()}>
      <GripVertical size={17} />
      {moving && (
        <span className="card-drag-preview">
          {position !== null ? `Posição ${position + 1} · ` : ''}{title}
        </span>
      )}
    </button>
  );
}
