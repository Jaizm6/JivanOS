import { TaskItem } from '../types';

export interface LogEntry {
  type: 'warn' | 'info';
  message: string;
}

export interface SyncResult {
  status: 'synced' | 'diverged';
  logs: LogEntry[];
}

/**
 * Diagnoses task synchronization consistency between live React UI state
 * and persisted browser storage / local sync vault.
 */
export async function diagnoseTaskSync(uiTasks: TaskItem[]): Promise<SyncResult> {
  const logs: LogEntry[] = [];
  try {
    const rawSaved = localStorage.getItem('jivanos_state_v1_tasks');
    const savedTasks: TaskItem[] = rawSaved ? JSON.parse(rawSaved) : [];

    logs.push({
      type: 'info',
      message: `UI Tasks: ${uiTasks.length}, Persisted Local Vault Tasks: ${savedTasks.length}`,
    });

    const uiTaskIds = new Set(uiTasks.map((t) => t.id));
    const savedTaskIds = new Set(savedTasks.map((t) => t.id));

    uiTasks.forEach((uiTask) => {
      if (!savedTaskIds.has(uiTask.id)) {
        logs.push({
          type: 'warn',
          message: `Task ${uiTask.id} ("${uiTask.title}") is not yet flushed to local storage.`,
        });
      } else {
        const storedTask = savedTasks.find((t) => t.id === uiTask.id);
        if (storedTask && uiTask.title !== storedTask.title) {
          logs.push({
            type: 'warn',
            message: `Task ${uiTask.id} title mismatch. UI: "${uiTask.title}", Local: "${storedTask.title}"`,
          });
        }
        if (storedTask && uiTask.completed !== storedTask.completed) {
          logs.push({
            type: 'warn',
            message: `Task ${uiTask.id} status mismatch. UI: ${uiTask.completed}, Local: ${storedTask.completed}`,
          });
        }
      }
    });

    savedTasks.forEach((storedTask) => {
      if (!uiTaskIds.has(storedTask.id)) {
        logs.push({
          type: 'warn',
          message: `Task ${storedTask.id} ("${storedTask.title}") exists in storage but not in UI.`,
        });
      }
    });

    const isSynced = logs.every((log) => log.type !== 'warn');
    return {
      status: isSynced ? 'synced' : 'diverged',
      logs: isSynced
        ? [{ type: 'info', message: `All ${uiTasks.length} tasks verified consistent with local storage.` }]
        : logs,
    };
  } catch (error: any) {
    return {
      status: 'diverged',
      logs: [{ type: 'warn', message: `Error inspecting local storage: ${error?.message || error}` }],
    };
  }
}
