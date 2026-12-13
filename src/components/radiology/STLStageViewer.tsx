import React, { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei/core/OrbitControls';
import { Stage } from '@react-three/drei/core/Stage';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import * as THREE from 'three';
import { Loader2, Cuboid } from 'lucide-react';

interface STLStageViewerProps {
  base64: string;
  className?: string;
  label?: string;
}

export const STLStageViewer: React.FC<STLStageViewerProps> = ({
  base64,
  className = 'w-full h-full',
  label = 'Modelo 3D Interativo (STL)',
}) => {
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!base64) return;
    setError(false);
    setGeometry(null);
    try {
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const loader = new STLLoader();
      const geom = loader.parse(bytes.buffer);
      geom.computeVertexNormals();
      geom.center();
      setGeometry(geom);
    } catch (e) {
      console.error('Failed to parse STL mesh:', e);
      setError(true);
    }
  }, [base64]);

  if (error) {
    return (
      <div className={`${className} flex flex-col items-center justify-center bg-zinc-100 dark:bg-zinc-950 text-rose-600 dark:text-rose-400 p-6 text-center`}>
        <Cuboid className="w-8 h-8 mb-2 opacity-60" />
        <p className="text-xs font-mono tabular-nums">
          Não foi possível renderizar esta malha STL. Verifique se o arquivo é um STL válido.
        </p>
      </div>
    );
  }

  if (!geometry) {
    return (
      <div className={`${className} flex flex-col items-center justify-center bg-zinc-100 dark:bg-zinc-950 text-zinc-500 dark:text-zinc-400 gap-2`}>
        <Loader2 className="w-6 h-6 text-indigo-500 animate-spin" />
        <span className="text-xs font-mono tabular-nums">Carregando malha 3D...</span>
      </div>
    );
  }

  return (
    <div className={`${className} bg-zinc-100 dark:bg-zinc-950 relative overflow-hidden`}>
      <Canvas camera={{ position: [0, 0, 85], fov: 45 }} gl={{ preserveDrawingBuffer: true }}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[15, 15, 15]} intensity={1.15} />
        <directionalLight position={[-15, -10, -10]} intensity={0.45} />
        <Stage environment="city" intensity={0.45}>
          <mesh geometry={geometry}>
            <meshStandardMaterial color="#e4e4e7" roughness={0.32} metalness={0.12} />
          </mesh>
        </Stage>
        <OrbitControls enableZoom enablePan />
      </Canvas>
      <div className="absolute bottom-3 left-3 bg-white/85 dark:bg-black/70 backdrop-blur-md border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1 text-[10px] text-zinc-700 dark:text-zinc-200 font-semibold tracking-wider uppercase flex items-center gap-1.5 pointer-events-none shadow-sm">
        <Cuboid className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
        <span>{label}</span>
      </div>
    </div>
  );
};
