import React from 'react';
import { Link2, ExternalLink } from 'lucide-react';
import type { ExternalSourceV1 } from '../../types';
import {
  formatExternalAppName,
  formatSourceChipLabel,
  openExternalSourceUrl,
} from '../../utils/externalIntake';
import { showAndroidToast } from './AndroidToast';

export interface SourceLinkChipProps {
  source: ExternalSourceV1;
  compact?: boolean;
  className?: string;
  onOpenUrl?: (url: string) => void;
  onNotify?: (message: string, variant?: 'default' | 'success' | 'error') => void;
  showExternalIcon?: boolean;
}

export const SourceLinkChip: React.FC<SourceLinkChipProps> = ({
  source,
  compact = false,
  className = '',
  onOpenUrl,
  onNotify,
  showExternalIcon = false,
}) => {
  const label = formatSourceChipLabel(source, compact);
  const fullLabel = formatSourceChipLabel(source, false);
  const appName = formatExternalAppName(source.app);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const res = openExternalSourceUrl(source, onOpenUrl ? { opener: onOpenUrl } : undefined);
    if ('message' in res) {
      if (onNotify) {
        onNotify(res.message, 'error');
      } else {
        showAndroidToast(res.message, 2500, 'error');
      }
    }
  };

  return (
    <button
      type="button"
      data-testid="source-link-chip"
      onClick={handleClick}
      aria-label={`${fullLabel} (opens ${appName})`}
      title={`${fullLabel} · Open in ${appName}`}
      className={`inline-flex items-center gap-1 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/90 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer max-w-full min-w-0 shrink ${
        compact
          ? 'px-1.5 py-[1px] text-[10px] leading-[14px] max-w-[140px] sm:max-w-[180px]'
          : 'px-2 py-0.5 text-[10.5px] leading-[16px] font-semibold max-w-[260px]'
      } ${className}`}
    >
      <Link2 className={compact ? 'w-2.5 h-2.5 shrink-0 opacity-85' : 'w-3 h-3 shrink-0 opacity-85'} />
      <span className="truncate">{label}</span>
      {showExternalIcon && <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />}
    </button>
  );
};
