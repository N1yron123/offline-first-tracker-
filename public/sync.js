import { getOutbox, removeOp, updateOp, markTaskSyncedIfNoPending } from './db.js';

let isSyncing = false;

async function sendOperationToServer(op) {
  const options = { method: 'GET', headers: { 'Content-Type': 'application/json' } };
  let url = '/api/tasks';
  if (op.type === 'CREATE') {
    options.method = 'POST';
    options.body = JSON.stringify(op.payload);
  } else if (op.type === 'UPDATE') {
    url += `/${encodeURIComponent(op.taskId)}`;
    options.method = 'PATCH';
    options.body = JSON.stringify(op.payload);
  } else if (op.type === 'DELETE') {
    url += `/${encodeURIComponent(op.taskId)}`;
    options.method = 'DELETE';
  } else {
    throw new Error(`Неизвестный тип операции: ${op.type}`);
  }

  const response = await fetch(url, options);
  if (response.status >= 500) return { ok: false, retryable: true, reason: `HTTP ${response.status}` };
  if (!response.ok) return { ok: false, retryable: false, reason: `HTTP ${response.status}` };
  return { ok: true };
}

export async function syncOutbox(onProgress = () => {}) {
  if (isSyncing || !navigator.onLine) return { skipped: true, sent: 0, errors: 0 };
  isSyncing = true;
  let sent = 0;
  let errors = 0;
  try {
    const queue = (await getOutbox()).sort((a, b) => a.opId - b.opId);
    for (const op of queue) {
      if (!navigator.onLine) break;
      try {
        const result = await sendOperationToServer(op);
        if (!result.ok) {
          errors++;
          if (result.retryable) {
            await updateOp({ ...op, retries: (op.retries || 0) + 1, lastAttemptAt: new Date().toISOString(), lastError: result.reason });
            onProgress({ type: 'error', message: `${op.type}: ${result.reason}; повторим позже` });
            break;
          }
          // 4xx — логическая ошибка: не блокируем навсегда всю очередь.
          await updateOp({ ...op, retries: (op.retries || 0) + 1, lastAttemptAt: new Date().toISOString(), lastError: result.reason });
          onProgress({ type: 'error', message: `${op.type}: ${result.reason}` });
          break;
        }
        await removeOp(op.opId);
        await markTaskSyncedIfNoPending(op.taskId);
        sent++;
        onProgress({ type: 'sent', message: `Операция ${op.type} отправлена` });
      } catch (error) {
        errors++;
        await updateOp({ ...op, retries: (op.retries || 0) + 1, lastAttemptAt: new Date().toISOString(), lastError: error.message });
        onProgress({ type: 'error', message: `${op.type}: нет ответа сервера (${error.message})` });
        break;
      }
    }
    return { sent, errors };
  } finally {
    isSyncing = false;
  }
}