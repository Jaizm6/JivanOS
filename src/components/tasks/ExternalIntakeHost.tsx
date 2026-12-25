import React, { useEffect, useMemo, useState } from 'react';
import { useAppActions, useAppSelector } from '../../context/AppContext';
import {
  createTaskFromExternal,
  formatExternalAppName,
  parseExternalCreateUrl,
  type ParsedExternalCreateUrl,
} from '../../utils/externalIntake';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import { showAndroidToast } from '../common/AndroidToast';
import {
  ExternalCreateConfirmSheet,
  ExternalReturnBanner,
} from './ExternalCreateConfirmSheet';

export interface ExternalIntakeHostProps {
  search: string;
  onDone: () => void;
}

export const ExternalIntakeHost: React.FC<ExternalIntakeHostProps> = ({
  search,
  onDone,
}) => {
  const tasks = useAppSelector((s) => s.tasks);
  const scheduleItems = useAppSelector((s) => s.scheduleItems);
  const { addTask, updateTask, addScheduleItem, updateScheduleItem } = useAppActions();

  const parsedResult = useMemo(() => parseExternalCreateUrl(search), [search]);
  const [returnState, setReturnState] = useState<{
    appName: string;
    returnUrl: string;
    message: string;
  } | null>(null);

  const validParsed: ParsedExternalCreateUrl | null =
    parsedResult && 'value' in parsedResult ? parsedResult.value : null;
  const isSheetOpen = Boolean(validParsed) && !returnState;

  useBackHandler(isSheetOpen, onDone, { priority: BACK_PRIORITY.MODAL });

  useEffect(() => {
    if (!parsedResult) {
      onDone();
      return;
    }
    if ('error' in parsedResult) {
      showAndroidToast(parsedResult.error.message, 3500, 'error');
      onDone();
    }
  }, [parsedResult, onDone]);

  useEffect(() => {
    if (!isSheetOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDone();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSheetOpen, onDone]);

  const handleConfirm = () => {
    if (!validParsed) {
      onDone();
      return;
    }
    const result = createTaskFromExternal(validParsed.payload, {
      tasks,
      scheduleItems,
      addTask,
      updateTask,
      addScheduleItem,
      updateScheduleItem,
    });
    if ('error' in result) {
      showAndroidToast(result.error.message, 3500, 'error');
      onDone();
      return;
    }
    const appName = formatExternalAppName(validParsed.payload.source.app);
    const message =
      result.action === 'updated'
        ? `Updated from ${appName}`
        : `Added from ${appName}`;
    if (validParsed.returnUrl) {
      setReturnState({
        appName,
        returnUrl: validParsed.returnUrl,
        message,
      });
      return;
    }
    showAndroidToast(message, 2500, 'success');
    onDone();
  };

  if (returnState) {
    return (
      <ExternalReturnBanner
        appName={returnState.appName}
        returnUrl={returnState.returnUrl}
        message={returnState.message}
        onDismiss={onDone}
      />
    );
  }

  if (!validParsed) return null;

  return (
    <ExternalCreateConfirmSheet
      payload={validParsed.payload}
      onConfirm={handleConfirm}
      onCancel={onDone}
    />
  );
};
