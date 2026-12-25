import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BrandLogo } from './BrandLogo';

interface Props {
  size?: number;
  active?: boolean;
  mood?: 'idle' | 'thinking' | 'listening' | 'speaking';
}

/**
 * Tactile, physical-3D sculptural ceramic cluster in Sage Green (#87A96B),
 * Walnut Brown (#5A3E2B), and Amber Glow (#D5851F).
 * Responds smoothly to cursor tilt & drag with bouncy studio spring feel.
 */
export const AgentCore3D: React.FC<Props> = ({ size = 148, active = false, mood = 'idle' }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallback(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(size, size);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0.15, 6.6);

    // Clean studio photography lighting (works effortlessly on pure white & pure black)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x3b2c22, 1.35);
    const keyLight = new THREE.DirectionalLight(0xfff8ef, 2.2);
    keyLight.position.set(4.5, 6, 5);
    const fillLight = new THREE.DirectionalLight(0xd5851f, 0.85);
    fillLight.position.set(-4.5, -1.5, 3.5);
    const rimLight = new THREE.DirectionalLight(0x87a96b, 1.0);
    rimLight.position.set(0, 3.5, -5);
    scene.add(hemi, keyLight, fillLight, rimLight);

    const cluster = new THREE.Group();
    scene.add(cluster);

    // Helper: smooth rounded ceramic pebble/capsule forms
    const walnutMat = new THREE.MeshPhysicalMaterial({
      color: 0x5a3e2b,
      roughness: 0.30,
      metalness: 0.06,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
    });
    const sageMat = new THREE.MeshPhysicalMaterial({
      color: 0x87a96b,
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.48,
      clearcoatRoughness: 0.2,
    });
    const amberMat = new THREE.MeshPhysicalMaterial({
      color: 0xd5851f,
      emissive: 0xd5851f,
      emissiveIntensity: active || mood === 'speaking' ? 0.34 : 0.14,
      roughness: 0.24,
      metalness: 0.05,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
    });

    const capsuleGeo = new THREE.CapsuleGeometry(0.42, 0.72, 24, 36);
    const sphereGeo = new THREE.SphereGeometry(0.56, 48, 48);
    const torusGeo = new THREE.TorusGeometry(0.86, 0.17, 28, 84);

    // 1. Sculpted Walnut Brown rounded architectural arch/capsule (top right)
    const walnutPiece = new THREE.Mesh(capsuleGeo, walnutMat);
    walnutPiece.position.set(0.62, 0.48, -0.1);
    walnutPiece.rotation.set(0.35, -0.4, -0.65);
    cluster.add(walnutPiece);

    // 2. Sculpted Sage Green rounded cushion orb (left)
    const sagePiece = new THREE.Mesh(sphereGeo, sageMat);
    sagePiece.position.set(-0.68, 0.12, 0.24);
    sagePiece.scale.set(1.06, 0.94, 0.96);
    cluster.add(sagePiece);

    // 3. Sculpted Amber Glow floating ceramic sphere (lower center-front)
    const amberPiece = new THREE.Mesh(sphereGeo, amberMat);
    amberPiece.position.set(0.18, -0.56, 0.45);
    amberPiece.scale.set(0.92, 0.92, 0.92);
    cluster.add(amberPiece);

    // 4. Subtle unifying translucent Walnut-Amber halo ring
    const haloRing = new THREE.Mesh(torusGeo, walnutMat);
    haloRing.rotation.set(Math.PI * 0.42, Math.PI * 0.16, 0);
    haloRing.scale.set(1.22, 1.22, 0.75);
    cluster.add(haloRing);

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let targetX = 0.18;
    let targetY = -0.25;

    const el = renderer.domElement;
    el.style.cursor = 'grab';

    const onDown = (e: PointerEvent) => {
      dragging = true;
      el.style.cursor = 'grabbing';
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (dragging) {
        targetY += (e.clientX - lastX) * 0.013;
        targetX += (e.clientY - lastY) * 0.013;
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        const rect = el.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
        if (Math.abs(nx) < 2.2 && Math.abs(ny) < 2.2) {
          targetX = 0.18 + ny * 0.22;
        }
      }
    };
    const onUp = () => {
      dragging = false;
      el.style.cursor = 'grab';
    };

    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    let t = 0;
    let raf = 0;
    let stopped = false;

    const frame = () => {
      if (stopped || !renderer) return;
      const energized = active || mood !== 'idle';
      if (!prefersReduced) {
        t += energized ? 0.042 : 0.018;
        if (!dragging) targetY += energized ? 0.015 : 0.0055;
      }

      cluster.rotation.y += (targetY - cluster.rotation.y) * 0.085;
      cluster.rotation.x += (targetX - cluster.rotation.x) * 0.085;

      // Playful bouncy physical float for each ceramic element
      if (!prefersReduced) {
        sagePiece.position.y = 0.12 + Math.sin(t * 1.5) * 0.08;
        amberPiece.position.y = -0.56 + Math.sin(t * 1.85 + 1.4) * 0.09;
        walnutPiece.position.y = 0.48 + Math.sin(t * 1.3 + 2.7) * 0.07;
        const pop = energized ? 1 + Math.sin(t * 3.1) * 0.045 : 1;
        cluster.scale.set(pop, pop, pop);
        haloRing.rotation.z += energized ? 0.014 : 0.004;
      }

      renderer.render(scene, camera);
      if (!prefersReduced) raf = requestAnimationFrame(frame);
    };

    frame();

    return () => {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      capsuleGeo.dispose();
      sphereGeo.dispose();
      torusGeo.dispose();
      walnutMat.dispose();
      sageMat.dispose();
      amberMat.dispose();
      renderer?.dispose();
    };
  }, [size, active, mood]);

  if (fallback) return <BrandLogo size={Math.min(size, 64)} />;
  return (
    <div
      ref={hostRef}
      style={{ width: size, height: size, flexShrink: 0 }}
      aria-label="Botfather Mafia 3D Sculpture"
    />
  );
};
