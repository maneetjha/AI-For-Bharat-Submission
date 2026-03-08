import { useEffect, useRef } from 'react';

type Blob = {
  x: number;
  y: number;
  radius: number;
  dx: number;
  dy: number;
  hue: number;
};

const SCROLL_PAUSE_MS = 120;

export function GradientBackground({ pauseOnScroll = false }: { pauseOnScroll?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blobsRef = useRef<Blob[] | null>(null);
  const rafRef = useRef<number>(0);
  const scrollingRef = useRef(false);
  const scrollEndTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const setSize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio ?? 1, 2);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.scale(dpr, dpr);
      return { w, h };
    };

    const initBlobs = (w: number, h: number) => {
      blobsRef.current = Array.from({ length: 5 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        radius: Math.random() * 300 + 100,
        dx: Math.random() * 0.2 - 0.1,
        dy: Math.random() * 0.2 - 0.1,
        hue: Math.random() * 60 + 220,
      }));
    };

    const draw = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let blobs = blobsRef.current;
      if (!blobs) {
        initBlobs(w, h);
        blobs = blobsRef.current!;
      }

      ctx.clearRect(0, 0, w, h);

      blobs.forEach((blob) => {
        blob.x += blob.dx;
        blob.y += blob.dy;

        if (blob.x - blob.radius < 0 || blob.x + blob.radius > w) blob.dx *= -1;
        if (blob.y - blob.radius < 0 || blob.y + blob.radius > h) blob.dy *= -1;
        blob.x = Math.max(blob.radius, Math.min(w - blob.radius, blob.x));
        blob.y = Math.max(blob.radius, Math.min(h - blob.radius, blob.y));

        const gradient = ctx.createRadialGradient(
          blob.x,
          blob.y,
          0,
          blob.x,
          blob.y,
          blob.radius
        );
        gradient.addColorStop(0, `hsla(${blob.hue}, 80%, 60%, 0.35)`);
        gradient.addColorStop(0.6, `hsla(${blob.hue}, 80%, 60%, 0.08)`);
        gradient.addColorStop(1, `hsla(${blob.hue}, 80%, 60%, 0)`);

        ctx.beginPath();
        ctx.arc(blob.x, blob.y, blob.radius, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();
      });
    };

    const animate = () => {
      if (!pauseOnScroll || !scrollingRef.current) draw();
      rafRef.current = requestAnimationFrame(animate);
    };

    setSize();
    initBlobs(window.innerWidth, window.innerHeight);
    rafRef.current = requestAnimationFrame(animate);

    const handleResize = () => {
      setSize();
      initBlobs(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    let scrollHandler: (() => void) | undefined;
    if (pauseOnScroll) {
      scrollHandler = () => {
        scrollingRef.current = true;
        if (scrollEndTimeoutRef.current) clearTimeout(scrollEndTimeoutRef.current);
        scrollEndTimeoutRef.current = setTimeout(() => {
          scrollingRef.current = false;
          scrollEndTimeoutRef.current = null;
        }, SCROLL_PAUSE_MS);
      };
      window.addEventListener('scroll', scrollHandler, { passive: true });
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      if (scrollHandler) window.removeEventListener('scroll', scrollHandler);
      if (scrollEndTimeoutRef.current) clearTimeout(scrollEndTimeoutRef.current);
      cancelAnimationFrame(rafRef.current);
    };
  }, [pauseOnScroll]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 -z-10 block h-full w-full"
      aria-hidden
    />
  );
}
