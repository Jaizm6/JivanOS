import React, { useState } from 'react';
import { Sparkles, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { motion } from 'framer-motion';
import {
  useVisualEffects,
  saveVisualEffectsState,
} from '../../utils/visualEffects';

interface AnimationDemoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyPart?: (partId: string, enabled: boolean) => void;
}

export const AnimationDemoModal: React.FC<AnimationDemoModalProps> = ({
  isOpen,
  onClose,
  onApplyPart,
}) => {
  const { part1MojsBurst, part2SpringPhysics, part3PixiGlassGlow } = useVisualEffects();
  const [activeTab, setActiveTab] = useState<'part1' | 'part2' | 'part3'>('part1');

  // Demo state for Part 1 (Mo.js Burst)
  const [taskCompleted, setTaskCompleted] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  // Demo state for Part 2 (Spring Physics)
  const [isExpanded, setIsExpanded] = useState(false);

  if (!isOpen) return null;

  const handleToggle = (part: 'part1' | 'part2' | 'part3', enabled: boolean) => {
    if (part === 'part1') {
      saveVisualEffectsState({ part1MojsBurst: enabled });
    } else if (part === 'part2') {
      saveVisualEffectsState({ part2SpringPhysics: enabled });
    } else {
      saveVisualEffectsState({ part3PixiGlassGlow: enabled });
    }
    onApplyPart?.(part, enabled);
  };

  const handleRevertAll = () => {
    saveVisualEffectsState({
      part1MojsBurst: false,
      part2SpringPhysics: false,
      part3PixiGlassGlow: false,
    });
    onApplyPart?.('all', false);
  };

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-[32px] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Animation & Visual Demo Studio
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Toggle or revert any visual upgrade live across all of JivanOS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 px-6 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800/80 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('part1')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
              activeTab === 'part1'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <span>Part 1: Mo.js Burst</span>
            <span className={`w-2 h-2 rounded-full ${part1MojsBurst ? 'bg-emerald-400' : 'bg-slate-400/50'}`} />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('part2')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
              activeTab === 'part2'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <span>Part 2: Spring Physics</span>
            <span className={`w-2 h-2 rounded-full ${part2SpringPhysics ? 'bg-emerald-400' : 'bg-slate-400/50'}`} />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('part3')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
              activeTab === 'part3'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <span>Part 3: PixiJS Shaders & Glow</span>
            <span className={`w-2 h-2 rounded-full ${part3PixiGlassGlow ? 'bg-emerald-400' : 'bg-slate-400/50'}`} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {activeTab === 'part1' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Mo.js Particle Burst on Completion
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Applies live to all task, habit, timeline, and milestone check-offs.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={part1MojsBurst}
                    onChange={(e) => handleToggle('part1', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {/* Interactive Demo Box */}
              <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center min-h-[220px] relative overflow-hidden">
                <div
                  onClick={() => {
                    setTaskCompleted(!taskCompleted);
                    setBurstKey(prev => prev + 1);
                  }}
                  className="group flex items-center gap-3 px-5 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-md cursor-pointer hover:border-indigo-500 transition-all active:scale-95"
                >
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-all ${
                    taskCompleted ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300 dark:border-slate-600'
                  }`}>
                    {taskCompleted && <CheckCircle2 className="w-4 h-4" />}
                  </div>
                  <span className={`text-sm font-medium ${taskCompleted ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'}`}>
                    Test Mo.js Completion Burst
                  </span>
                </div>

                {part1MojsBurst && taskCompleted && (
                  <div key={burstKey} className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    {[...Array(12)].map((_, i) => {
                      const angle = (i * 30 * Math.PI) / 180;
                      const x = Math.cos(angle) * 70;
                      const y = Math.sin(angle) * 70;
                      const colors = ['bg-rose-500', 'bg-amber-400', 'bg-emerald-500', 'bg-indigo-500', 'bg-purple-500'];
                      return (
                        <motion.div
                          key={i}
                          initial={{ scale: 0, x: 0, y: 0, opacity: 1 }}
                          animate={{ scale: [0, 1.2, 0.8], x, y, opacity: [1, 1, 0] }}
                          transition={{ duration: 0.6, ease: 'easeOut' }}
                          className={`absolute w-2.5 h-2.5 rounded-full ${colors[i % colors.length]}`}
                        />
                      );
                    })}
                  </div>
                )}
                <p className="text-[11px] text-slate-400 mt-4">
                  {part1MojsBurst ? 'Active across JivanOS' : 'Disabled (reverted to clean check ring)'}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'part2' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Popmotion Spring Physics Expansion
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Applies real spring stiffness/damping bounce to every task drawer, Overdue box, Habit card, Goal card, and tab switch.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={part2SpringPhysics}
                    onChange={(e) => handleToggle('part2', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {/* Interactive Demo Box */}
              <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center min-h-[220px]">
                <motion.div
                  onClick={() => setIsExpanded(!isExpanded)}
                  animate={{ height: isExpanded ? 160 : 64 }}
                  transition={
                    part2SpringPhysics
                      ? { type: 'spring', stiffness: 320, damping: 20 }
                      : { duration: 0.15, ease: 'linear' }
                  }
                  className="w-full max-w-md p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-md cursor-pointer overflow-hidden"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-800 dark:text-white">
                      Spring Physics Card (Click to Expand)
                    </span>
                    <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                      {isExpanded ? 'Collapse ▲' : 'Expand ▼'}
                    </span>
                  </div>
                  {isExpanded && (
                    <motion.div
                      initial={{ opacity: 0, y: -10, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={
                        part2SpringPhysics
                          ? { type: 'spring', stiffness: 360, damping: 18 }
                          : { duration: 0.12 }
                      }
                      className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1"
                    >
                      <p>Fluid spring bounce with organic deceleration and rebound.</p>
                      <p>Active live across all expandable cards and panels in JivanOS.</p>
                    </motion.div>
                  )}
                </motion.div>
              </div>
            </div>
          )}

          {activeTab === 'part3' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    PixiJS Glassmorphic Shaders & Ambient Glow
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Applies frosted translucent glass, specular rim lighting, and drifting aurora backglows across all cards and bars.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={part3PixiGlassGlow}
                    onChange={(e) => handleToggle('part3', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {/* Interactive Demo Box */}
              <div className="p-6 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center min-h-[220px] relative overflow-hidden">
                {part3PixiGlassGlow && (
                  <div className="absolute inset-0 bg-gradient-to-r from-indigo-500/30 via-purple-500/25 to-cyan-500/25 blur-2xl animate-pulse" />
                )}
                <div className={`relative z-10 w-full max-w-sm p-6 rounded-3xl backdrop-blur-xl border transition-all ${
                  part3PixiGlassGlow
                    ? 'bg-slate-900/60 border-indigo-400/35 shadow-[0_0_35px_rgba(99,102,241,0.38)]'
                    : 'bg-slate-900 border-slate-800'
                }`}>
                  <h5 className="text-sm font-bold text-white">Glassmorphic Shader Card</h5>
                  <p className="text-xs text-slate-400 mt-1">
                    {part3PixiGlassGlow
                      ? 'Active live across JivanOS cards, headers, and navigation'
                      : 'Disabled (reverted to crisp solid Material 3 cards)'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleRevertAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 dark:hover:text-rose-400 text-slate-600 dark:text-slate-300 text-xs font-semibold transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Revert All
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer shadow-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
