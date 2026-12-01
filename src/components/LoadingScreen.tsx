import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Stethoscope, Syringe } from 'lucide-react';

const ToothIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M12 5.5c-1.5-3-5.5-3-7.5-1-2 2-2 5.5-.5 8 1 1.5 2 3 2 5.5v2c0 1 1 2 2 2s2-1 2-2v-2c0-1 1-1 2-1s2 0 2 1v2c0 1 1 2 2 2s2-1 2-2v-2c0-2.5 1-4 2-5.5 1.5-2.5 1.5-6-.5-8-2-2-6-2-7.5 1z" />
  </svg>
);

const ICONS = [Stethoscope, ToothIcon, Syringe];

export const LoadingScreen = () => {
  const [iconIndex, setIconIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setIconIndex((prev) => (prev + 1) % ICONS.length);
    }, 1250);
    return () => clearInterval(interval);
  }, []);

  const CurrentIcon = ICONS[iconIndex];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-bg px-4">
      <div className="flex flex-col items-center gap-5">
        <div className="relative flex items-center justify-center w-24 h-24 rounded-2xl bg-accent/10 border border-accent/20">
          <AnimatePresence mode="wait">
            <motion.div
              key={iconIndex}
              initial={{ opacity: 0, scale: 0.72, rotate: -18 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.72, rotate: 18 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-center justify-center"
            >
              <CurrentIcon className="w-12 h-12 text-accent" strokeWidth={1.75} />
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <h1 className="font-display text-xl font-semibold tracking-tight text-text-primary">
            Odonto<span className="brand-gradient-text">Admin</span>
          </h1>
          <p className="text-xs text-text-muted">Carregando ambiente clínico</p>
        </div>
      </div>
    </div>
  );
};
