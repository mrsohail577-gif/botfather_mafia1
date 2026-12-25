import React, { useRef } from 'react';

interface Props {
  children: React.ReactNode;
  variant?: 'stone' | 'pine';
  className?: string;
  style?: React.CSSProperties;
}

/** Smooth hardware-accelerated 3D pointer tilt with subtle moving studio sheen. */
export const TiltCard3D: React.FC<Props> = ({ children, variant = 'stone', className = '', style }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const sheenRef = useRef<HTMLDivElement | null>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const rotY = (x - 0.5) * 6;
    const rotX = (0.5 - y) * 6;
    ref.current.style.transform = `perspective(1000px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-2px)`;
    if (sheenRef.current) {
      sheenRef.current.style.background = `radial-gradient(circle at ${Math.round(x * 100)}% ${Math.round(y * 100)}%, rgba(255,255,255,0.16), transparent 55%)`;
    }
  };

  const handleLeave = () => {
    if (ref.current) {
      ref.current.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0px)';
    }
  };

  const baseClass = variant === 'pine' ? 'card-3d-pine' : 'card-3d';
  return (
    <div
      ref={ref}
      className={`tilt-host ${baseClass} ${className}`}
      style={style}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      <div ref={sheenRef} className="tilt-sheen" />
      {children}
    </div>
  );
};
