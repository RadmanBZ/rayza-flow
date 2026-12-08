import { motion } from 'motion/react';
import { Logo } from './Logo';

export function Splash({ inline }: { inline?: boolean }) {
  return (
    <div
      className={
        inline ? 'grid min-h-[60vh] place-items-center' : 'grid min-h-screen place-items-center'
      }
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center gap-4"
      >
        <div className="relative">
          <div className="absolute inset-0 animate-pulse rounded-2xl bg-neon-blue/40 blur-2xl" />
          <Logo className="relative h-14 w-14" />
        </div>
        <div className="h-1 w-40 overflow-hidden rounded-full bg-ink-700/60">
          <motion.div
            className="h-full w-1/3 rounded-full bg-gradient-to-r from-neon-cyan via-neon-blue to-neon-violet"
            animate={{ x: ['-100%', '300%'] }}
            transition={{ repeat: Infinity, duration: 1.1, ease: 'easeInOut' }}
          />
        </div>
      </motion.div>
    </div>
  );
}
