import { useEffect, useRef } from 'react';

/** Wave config: amplitude, frequency, speed (gentle), colors, phase offset */
const WAVE_CONFIG = [
  {
    amplitude: 40,
    frequency: 0.005,
    speed: 0.006,
    color: 'rgba(59, 130, 246, 0.35)',
    strokeColor: 'rgba(59, 130, 246, 0.5)',
    offset: 0,
  },
  {
    amplitude: 35,
    frequency: 0.004,
    speed: 0.005,
    color: 'rgba(99, 102, 241, 0.3)',
    strokeColor: 'rgba(99, 102, 241, 0.45)',
    offset: Math.PI * 0.5,
  },
  {
    amplitude: 45,
    frequency: 0.006,
    speed: 0.007,
    color: 'rgba(168, 85, 247, 0.25)',
    strokeColor: 'rgba(168, 85, 247, 0.4)',
    offset: Math.PI,
  },
  {
    amplitude: 38,
    frequency: 0.0045,
    speed: 0.0055,
    color: 'rgba(59, 130, 246, 0.28)',
    strokeColor: 'rgba(59, 130, 246, 0.42)',
    offset: Math.PI * 1.5,
  },
];

const CANVAS_HEIGHT = 400;

export function SoundWaveAnimation() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef(0);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const setSize = () => {
      const w = window.innerWidth;
      const dpr = Math.min(window.devicePixelRatio ?? 1, 2);
      canvas.width = w * dpr;
      canvas.height = CANVAS_HEIGHT * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${CANVAS_HEIGHT}px`;
      ctx.scale(dpr, dpr);
    };

    const draw = () => {
      const w = window.innerWidth;
      const h = CANVAS_HEIGHT;
      timeRef.current += 1;

      ctx.clearRect(0, 0, w, h);

      WAVE_CONFIG.forEach((wave) => {
        const { amplitude, frequency, speed, color, strokeColor, offset } = wave;
        const t = timeRef.current * speed + offset;

        ctx.beginPath();
        let started = false;

        for (let x = 0; x <= w + 10; x += 2) {
          const y =
            h / 2 + Math.sin(x * frequency + t) * amplitude + (Math.sin(x * 0.002) * 5);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }

        ctx.lineTo(w + 10, h + 10);
        ctx.lineTo(-10, h + 10);
        ctx.closePath();

        const gradient = ctx.createLinearGradient(0, 0, 0, h);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'rgba(59, 130, 246, 0)');
        ctx.fillStyle = gradient;
        ctx.fill();

        ctx.beginPath();
        for (let x = 0; x <= w + 10; x += 2) {
          const y =
            h / 2 + Math.sin(x * frequency + t) * amplitude + (Math.sin(x * 0.002) * 5);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    };

    const loop = () => {
      draw();
      rafRef.current = requestAnimationFrame(loop);
    };

    setSize();
    rafRef.current = requestAnimationFrame(loop);
    const handleResize = () => {
      setSize();
      draw();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute left-0 top-1/2 -z-[1] block w-full -translate-y-1/2"
      style={{ height: CANVAS_HEIGHT }}
      aria-hidden
    />
  );
}
