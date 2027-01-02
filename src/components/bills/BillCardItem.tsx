import React from 'react';
import {
  CreditCard,
  Zap,
  Droplets,
  Home,
  Wifi,
  Tv,
  Shield,
  Check,
  AlertTriangle,
  Clock,
  ReceiptText,
  Users,
  MoreHorizontal,
  Edit2,
  Trash2,
  Copy,
  ExternalLink,
  Archive,
  ArchiveRestore,
  ChevronDown,
} from 'lucide-react';
import { Bill, BillCategory } from '../../types';
import { getSafeFontColor } from '../../utils/activityStyles';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import { PetalShapeBadge, SmoothCollapse, getPetalGroupRadiusClass } from '../common/PetalExpressive';
import { AnchoredPopover, commitSelectionAfterClose } from '../common/AnchoredPopover';
import { DashedDivider, SoftCard } from '../../ui';
import { EffectiveUiMode } from '../../ui/uiMode';
import { CompletionPop } from '../../ui/MotionPrimitives';
import { haptics } from '../../utils/haptics';
import { captureCardExpandOrigin } from '../../ui/cardExpandOrigin';

export const BILL_CATEGORY_META: Record<
  BillCategory,
  { icon: React.ReactNode; label: string; defaultColor: string }
> = {
  credit_card: {
    icon: <CreditCard className="w-4 h-4" />,
    label: 'Card',
    defaultColor: '#2563eb',
  },
  electricity: {
    icon: <Zap className="w-4 h-4" />,
    label: 'Light',
    defaultColor: '#f59e0b',
  },
  water: { icon: <Droplets className="w-4 h-4" />, label: 'Water', defaultColor: '#06b6d4' },
  rent: {
    icon: <Home className="w-4 h-4" />,
    label: 'Rent',
    defaultColor: '#8b5cf6',
  },
  internet: {
    icon: <Wifi className="w-4 h-4" />,
    label: 'WiFi',
    defaultColor: '#10b981',
  },
  subscription: {
    icon: <Tv className="w-4 h-4" />,
    label: 'OTT',
    defaultColor: '#ec4899',
  },
  insurance: {
    icon: <Shield className="w-4 h-4" />,
    label: 'Insure',
    defaultColor: '#6366f1',
  },
  other: {
    icon: <ReceiptText className="w-4 h-4" />,
    label: 'Other',
    defaultColor: '#64748b',
  },
};

export interface BillCardItemProps {
  bill: Bill;
  idx: number;
  colTotal: number;
  badgeLabel: string;
  badgeTone: 'paid' | 'overdue' | 'today' | 'soon' | 'upcoming';
  isMenuOpen: boolean;
  isConfirmingDelete: boolean;
  isDarkMode: boolean;
  currencySymbol: string;
  rowPerfClass?: string;
  uiMode?: EffectiveUiMode;
  paidPopActive?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: (billId: string) => void;
  onSelectDetail: (bill: Bill) => void;
  onOpenSplitter: (bill: Bill) => void;
  onOpenEdit: (bill: Bill) => void;
  onToggleMenu: (billId: string) => void;
  onCloseMenu: () => void;
  onDuplicate: (bill: Bill) => void;
  onToggleArchive: (bill: Bill) => void;
  onRequestConfirmDelete: (billId: string) => void;
  onCancelConfirmDelete: () => void;
  onConfirmDelete: (id: string, title: string) => void;
  onOpenPay: (bill: Bill) => void;
  onRevertPayment: (bill: Bill) => void;
}

export const BillCardItem: React.FC<BillCardItemProps> = React.memo(({
  bill,
  idx,
  colTotal,
  badgeLabel,
  badgeTone,
  isMenuOpen,
  isConfirmingDelete,
  isDarkMode,
  currencySymbol,
  rowPerfClass,
  uiMode = 'funky',
  paidPopActive = false,
  isExpanded,
  onToggleExpand,
  onSelectDetail,
  onOpenSplitter,
  onOpenEdit,
  onToggleMenu,
  onCloseMenu,
  onDuplicate,
  onToggleArchive,
  onRequestConfirmDelete,
  onCancelConfirmDelete,
  onConfirmDelete,
  onOpenPay,
  onRevertPayment,
}) => {
  const menuBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const [localExpanded, setLocalExpanded] = React.useState(false);
  const expanded = isExpanded ?? localExpanded;
  const handleToggleCardExpand = () => {
    if (onToggleExpand) {
      onToggleExpand(bill.id);
    } else {
      setLocalExpanded(prev => !prev);
    }
  };
  const isMinimal = uiMode === 'minimal';
  const catMeta = BILL_CATEGORY_META[bill.category] || BILL_CATEGORY_META.other;
  const accent = bill.color || catMeta.defaultColor;
  const safeTitleColor = getSafeFontColor(bill.fontColor, isDarkMode);
  const petalRadius = isMinimal ? 'rounded-[14px]' : getPetalGroupRadiusClass(idx, colTotal, false);
  const tonalTone = bill.archived ? 'archived' : 'neutral';
  const cardTone = isMinimal
    ? 'default'
    : bill.isPaid
    ? 'sage'
    : badgeTone === 'overdue'
    ? 'pink'
    : badgeTone === 'today' || badgeTone === 'soon'
    ? 'butter'
    : 'default';

  return (
    <SoftCard
      id={`bill-card-${bill.id}`}
      tone={cardTone}
      onClick={handleToggleCardExpand}
      data-bill-id={bill.id}
      data-m3-tonal-card="true"
      data-tonal-tone={tonalTone}
      className={`group relative p-2.5 sm:p-3 ${petalRadius} ui-list-card flex flex-col justify-between gap-1.5 transition-colors cursor-pointer ${rowPerfClass || ''}`}
    >
      {/* Top Row: Petal Badge + Unboxed Details + Hero Tabular Amount */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <PetalShapeBadge
            shape={bill.isPaid ? 'cookie12' : 'arch'}
            sizeClass="w-8 h-8 mt-0.5"
            fillColor={`${accent}1f`}
            strokeColor={`${accent}45`}
          >
            <span style={{ color: accent }}>{catMeta.icon}</span>
          </PetalShapeBadge>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <h4
                onClick={(e) => {
                  e.stopPropagation();
                  captureCardExpandOrigin(e.currentTarget, bill.id);
                  onSelectDetail(bill);
                }}
                style={safeTitleColor ? { color: safeTitleColor } : undefined}
                className={`text-[14px] leading-snug tracking-tight cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors truncate w-fit max-w-full ${
                  bill.isBold ? 'font-extrabold' : 'font-bold'
                } text-slate-900 dark:text-white ${
                  bill.fontType === 'mono'
                    ? 'font-mono'
                    : bill.fontType === 'serif'
                    ? 'font-serif'
                    : 'font-sans'
                }`}
                title="View bill details"
              >
                {bill.title}
              </h4>

              {bill.billUrl && (
                <a
                  href={bill.billUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => e.stopPropagation()}
                  className="p-0.5 rounded-full text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors shrink-0"
                  title="Open payment portal"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {/* Clean Unboxed Typographic Metadata Line */}
            <div className="flex items-center gap-1 flex-wrap mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
              <span>{catMeta.label}</span>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span className="capitalize">{bill.recurring.replace('_', ' ')}</span>
              {bill.accountNumberLast4 && (
                <>
                  <span aria-hidden="true" className="opacity-50">·</span>
                  <span className="font-mono text-[10.5px] tabular-nums">
                    •••• {bill.accountNumberLast4}
                  </span>
                </>
              )}
              {bill.autoPay && (
                <>
                  <span aria-hidden="true" className="opacity-50">·</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    AutoPay
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Hero Amount + Semantic Status Text */}
        <div className="text-right shrink-0">
          <div className="text-[15.5px] sm:text-base font-extrabold text-slate-900 dark:text-white font-mono tracking-tight tabular-nums leading-tight">
            {bill.currency || currencySymbol || '₹'}
            {bill.amount.toLocaleString('en-IN')}
          </div>

          <div
            className={`mt-0.5 inline-flex items-center justify-end gap-1 text-[10.5px] font-bold ${
              badgeTone === 'paid'
                ? 'text-emerald-600 dark:text-emerald-400'
                : badgeTone === 'overdue'
                ? 'text-rose-600 dark:text-rose-400'
                : badgeTone === 'today' || badgeTone === 'soon'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-500 dark:text-zinc-400'
            }`}
          >
            {badgeTone === 'paid' ? (
              <Check className="w-3 h-3 stroke-[2.75]" />
            ) : badgeTone === 'overdue' ? (
              <AlertTriangle className="w-3 h-3 stroke-[2.5]" />
            ) : (
              <Clock className="w-3 h-3" />
            )}
            <span>{badgeLabel}</span>
          </div>
        </div>
      </div>

      {/* Footer Controls */}
      <DashedDivider />
      <div className="pt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs min-w-0">
          <span onClick={e => e.stopPropagation()} className="inline-flex shrink-0">
            <CardCalendarButton
              item={{
                id: bill.id,
                title: bill.title,
                type: 'bill',
                color: bill.color,
                dueDate: bill.dueDate,
                frequency: bill.recurring,
                reminderType: bill.reminderType || 'notification',
                reminderDaysBefore: bill.reminderDaysBefore,
              }}
            />
          </span>
          <span className="text-[11px] text-slate-500 dark:text-zinc-400 font-medium truncate tabular-nums">
            {bill.reminderType === 'none'
              ? 'Silent'
              : bill.reminderDaysBefore === 0
              ? 'Due day'
              : `${bill.reminderDaysBefore}d prior`}
          </span>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation();
              handleToggleCardExpand();
            }}
            className={`w-5 h-5 inline-flex items-center justify-center rounded-full transition-colors cursor-pointer shrink-0 ${
              expanded
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-zinc-800'
            }`}
            title={expanded ? 'Hide details' : 'Show bill details'}
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onOpenSplitter(bill)}
            title="Split bill"
            className="w-7 h-7 rounded-full flex items-center justify-center bg-white/80 dark:bg-zinc-900/90 border border-slate-200/70 dark:border-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 transition-colors cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              captureCardExpandOrigin(e.currentTarget, bill.id);
              onOpenEdit(bill);
            }}
            title="Edit Bill"
            className="w-7 h-7 rounded-full flex items-center justify-center bg-white/80 dark:bg-zinc-900/90 border border-slate-200/70 dark:border-zinc-800 hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 transition-colors cursor-pointer"
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>

          <div className="relative">
            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => onToggleMenu(bill.id)}
              title="More options"
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              className="w-7 h-7 rounded-full flex items-center justify-center bg-white/80 dark:bg-zinc-900/90 border border-slate-200/70 dark:border-zinc-800 hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            <AnchoredPopover
              isOpen={isMenuOpen}
              anchorRef={menuBtnRef}
              onClose={onCloseMenu}
              placement="top-end"
              offset={6}
              role="menu"
              ariaLabel="Bill options"
              path="popover:bill-menu"
              className="w-44 bg-white dark:bg-[#121217] border border-slate-200/90 dark:border-zinc-800 rounded-[20px] shadow-lg p-1.5 text-xs space-y-0.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  captureCardExpandOrigin(menuBtnRef.current, bill.id);
                  commitSelectionAfterClose(onCloseMenu, () => onSelectDetail(bill));
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-[14px] text-slate-700 dark:text-zinc-200 hover:bg-[#f4f7fc] dark:hover:bg-zinc-800 transition-colors text-left cursor-pointer font-medium"
              >
                <ReceiptText className="w-3.5 h-3.5 text-slate-500" />
                <span>Full Details</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  commitSelectionAfterClose(onCloseMenu, () => onDuplicate(bill))
                }
                className="w-full flex items-center gap-2 px-3 py-2 rounded-[14px] text-slate-700 dark:text-zinc-200 hover:bg-[#f4f7fc] dark:hover:bg-zinc-800 transition-colors text-left cursor-pointer font-medium"
              >
                <Copy className="w-3.5 h-3.5 text-indigo-500" />
                <span>Duplicate</span>
              </button>

              {!bill.archived && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    commitSelectionAfterClose(onCloseMenu, () => onToggleArchive(bill))
                  }
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[14px] text-slate-700 dark:text-zinc-200 hover:bg-[#f4f7fc] dark:hover:bg-zinc-800 transition-colors text-left cursor-pointer font-medium"
                >
                  <Archive className="w-3.5 h-3.5 text-amber-500" />
                  <span>Archive Bill</span>
                </button>
              )}

              <div className="pt-0.5 border-t border-slate-100 dark:border-zinc-800">
                {isConfirmingDelete ? (
                  <div className="flex items-center justify-between gap-1 px-2 py-1">
                    <button
                      type="button"
                      onClick={() => onConfirmDelete(bill.id, bill.title)}
                      className="flex-1 py-1 rounded-full bg-rose-600 text-white text-[10.5px] font-bold cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={onCancelConfirmDelete}
                      className="flex-1 py-1 rounded-full bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-[10.5px] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => onRequestConfirmDelete(bill.id)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[14px] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors text-left cursor-pointer font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </AnchoredPopover>
          </div>

          {bill.archived ? (
            <button
              type="button"
              onClick={() => onToggleArchive(bill)}
              className="h-7 px-2.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              title="Restore bill to active list"
            >
              <ArchiveRestore className="w-3.5 h-3.5" />
              <span>Restore</span>
            </button>
          ) : !bill.isPaid ? (
            <button
              type="button"
              onClick={() => {
                haptics.select();
                onOpenPay(bill);
              }}
              className="min-h-[38px] px-3 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
              title="Mark paid"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Mark paid</span>
            </button>
          ) : (
            <CompletionPop triggeredKey={paidPopActive && !isMinimal ? bill.id : false} className="inline-flex">
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  onRevertPayment(bill);
                }}
                className="min-h-[38px] px-2.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-95 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                title="Paid — tap to untick"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                <span>Paid</span>
              </button>
            </CompletionPop>
          )}
        </div>
      </div>

      <SmoothCollapse
        onePiece={true}
        warmId={`bill_${bill.id}`}
        isOpen={expanded}
        path="card:bill"
        onClick={e => e.stopPropagation()}
      >
        <div className="pt-1.5" data-expanded-section="root">
          <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800/80 space-y-2 text-[11px]">
            {bill.notes && bill.notes.trim().length > 0 && (
              <div className="py-1.5 px-2.5 rounded-xl bg-white/75 dark:bg-zinc-900/75 border border-slate-200/70 dark:border-zinc-800/80 text-slate-600 dark:text-zinc-300 leading-relaxed">
                {bill.notes}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap text-slate-600 dark:text-zinc-300">
                <span className="px-2 py-0.5 rounded-lg bg-white/80 dark:bg-zinc-900/80 border border-slate-200/70 dark:border-zinc-800 font-semibold tabular-nums">
                  Due {bill.dueDate}
                </span>
                {bill.referenceNumber && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/80 dark:bg-zinc-900/80 border border-slate-200/70 dark:border-zinc-800 font-mono">
                    Ref #{bill.referenceNumber}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    captureCardExpandOrigin(e.currentTarget, bill.id);
                    onOpenEdit(bill);
                  }}
                  className="h-6.5 px-2.5 rounded-full bg-white/90 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 border border-slate-200/80 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Edit2 className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </SmoothCollapse>
    </SoftCard>
  );
});
