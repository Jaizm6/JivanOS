import React, { useEffect, useState } from 'react';
import { AlertCircle, Delete, HelpCircle, Lock, ShieldCheck } from 'lucide-react';
import { shallowEqual, useAppActions, useAppSelector } from '../../context/AppContext';
import { playLockSound } from '../../utils/audio';
import {
  APP_LOCK_HONEST_LABEL,
  APP_LOCK_HONEST_NOTE,
  formatLockoutRemaining,
  getRemainingLockoutMs,
} from '../../utils/appLockSecurity';
import { JivanLogo, useAppLogo } from '../common/JivanLogo';

export const AppLockScreen: React.FC = () => {
  const appLock = useAppSelector(s => s.appLock, shallowEqual);
  const { unlockApp } = useAppActions();
  const activeLogo = useAppLogo();

  const [enteredPin, setEnteredPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [showForgotInfo, setShowForgotInfo] = useState(false);
  const [remainingMs, setRemainingMs] = useState(() => getRemainingLockoutMs(appLock));

  useEffect(() => {
    setRemainingMs(getRemainingLockoutMs(appLock));
  }, [appLock?.lockedUntil, appLock?.isLocked]);

  useEffect(() => {
    if (remainingMs <= 0) return;
    const timer = window.setInterval(() => {
      const next = getRemainingLockoutMs(appLock);
      setRemainingMs(next);
      if (next <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [remainingMs > 0, appLock?.lockedUntil]);

  // If app is not locked, do not render
  if (!appLock?.isEnabled || !appLock?.isLocked) {
    return null;
  }

  const isThrottled = remainingMs > 0;
  const displayDotCount = Math.max(4, enteredPin.length);

  const handleKeyPress = (num: string) => {
    if (isThrottled || isVerifying) return;
    setErrorMsg('');
    if (enteredPin.length < 8) {
      setEnteredPin(prev => prev + num);
    }
  };

  const handleDelete = () => {
    if (isVerifying) return;
    setErrorMsg('');
    setEnteredPin(prev => prev.slice(0, -1));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isThrottled || isVerifying) return;
    if (enteredPin.length === 0) {
      setErrorMsg('Enter your PIN to unlock.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg('');
    try {
      const success = await unlockApp(enteredPin);
      if (success) {
        playLockSound();
        setEnteredPin('');
        setShowForgotInfo(false);
      } else {
        const nextRemaining = getRemainingLockoutMs(appLock);
        setRemainingMs(nextRemaining);
        setEnteredPin('');
        setErrorMsg(
          nextRemaining > 0
            ? `Too many attempts. Try again in ${formatLockoutRemaining(nextRemaining)}.`
            : 'Incorrect PIN. Please try again.'
        );
      }
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      data-app-lock-screen="true"
      // no-exit-animation: wrapped in <Presence> by App.tsx
      role="dialog"
      aria-modal="true"
      aria-label="App lock"
      className="fixed inset-0 z-9999 flex flex-col items-center justify-center bg-slate-950 p-4 pb-safe text-white select-none"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm flex flex-col items-center text-center"
      >
        {/* App Logo & Lock Avatar */}
        <div className="mb-4 relative">
          <JivanLogo size="xl" showText={false} />
          <div className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-indigo-600 text-white border-2 border-slate-950">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </div>

        <h2 className="text-xl font-bold tracking-tight text-white">
          Jivan
          <span
            className="transition-colors duration-200"
            style={{ color: activeLogo.accent }}
          >
            OS
          </span>
        </h2>
        <p className="text-xs text-slate-300 mt-1">
          Enter your PIN to unlock
        </p>

        {/* PIN Dots Display */}
        <div className="flex items-center gap-3 my-5" aria-label={`PIN length ${enteredPin.length}`}>
          {Array.from({ length: displayDotCount }).map((_, i) => (
            <div
              key={i}
              className={`w-3.5 h-3.5 rounded-full border transition-colors ${
                enteredPin.length > i
                  ? 'bg-indigo-500 border-indigo-500'
                  : 'border-slate-600 bg-slate-900'
              }`}
            />
          ))}
        </div>

        {isThrottled ? (
          <div
            data-lockout-banner="true"
            className="flex items-center gap-1.5 text-xs text-amber-300 bg-amber-950/60 border border-amber-800 px-3 py-2 rounded-xl mb-4"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Too many wrong tries. Try again in {formatLockoutRemaining(remainingMs)}.</span>
          </div>
        ) : errorMsg ? (
          <div
            role="alert"
            className="flex items-center gap-1.5 text-xs text-rose-300 bg-rose-950/60 border border-rose-800 px-3 py-2 rounded-xl mb-4"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {/* Keypad (PIN only — no unverified biometric bypass) */}
        <div className="grid grid-cols-3 gap-3 w-64 max-w-full">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
            <button
              key={num}
              type="button"
              disabled={isThrottled || isVerifying}
              onClick={() => handleKeyPress(num)}
              className="h-14 rounded-2xl bg-slate-900 hover:bg-slate-800 active:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-800 text-xl font-semibold transition flex items-center justify-center cursor-pointer"
            >
              {num}
            </button>
          ))}

          <div aria-hidden="true" />

          <button
            type="button"
            disabled={isThrottled || isVerifying}
            onClick={() => handleKeyPress('0')}
            className="h-14 rounded-2xl bg-slate-900 hover:bg-slate-800 active:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-800 text-xl font-semibold transition flex items-center justify-center cursor-pointer"
          >
            0
          </button>

          <button
            type="button"
            disabled={isVerifying || enteredPin.length === 0}
            onClick={handleDelete}
            aria-label="Delete digit"
            className="h-14 rounded-2xl bg-slate-900 hover:bg-slate-800 active:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-800 text-slate-300 hover:text-white transition flex items-center justify-center cursor-pointer"
          >
            <Delete className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="submit"
          disabled={isThrottled || isVerifying || enteredPin.length === 0}
          className="mt-4 w-64 max-w-full min-h-[48px] rounded-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold transition cursor-pointer"
        >
          {isVerifying ? 'Checking…' : 'Unlock'}
        </button>

        {/* Honest Forgot PIN disclosure (no bypass) */}
        <button
          type="button"
          onClick={() => setShowForgotInfo(prev => !prev)}
          className="mt-3 min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
          <span>Forgot PIN?</span>
        </button>

        {showForgotInfo && (
          <div
            data-forgot-pin-info="true"
            className="mt-1 w-full rounded-2xl bg-slate-900 border border-slate-700 p-3 text-left text-xs text-slate-300 leading-relaxed"
          >
            There is no PIN bypass or reset code. To reset a forgotten PIN, clear app data in your browser or device settings. Your records stay safe in any connected sync or exported backup.
          </div>
        )}

        <div className="mt-5 flex flex-col items-center gap-1 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 font-medium text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{APP_LOCK_HONEST_LABEL}</span>
          </div>
          <p className="text-[11px] text-slate-400 max-w-xs leading-snug">
            {APP_LOCK_HONEST_NOTE}
          </p>
        </div>
      </form>
    </div>
  );
};
