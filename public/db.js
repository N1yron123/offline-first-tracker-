const DB_NAME = 'offline-tracker-db';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId', autoIncrement: true });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function runStore(storeName, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    let request;
    try {
      request = action(store);
      if (request) request.onsuccess = () => { result = request.result; };
    } catch (error) {
      db.close();
      reject(error);
      return;
    }
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = () => { db.close(); reject(tx.error || (request && request.error)); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Транзакция IndexedDB отменена')); };
  });
}

export const getAllTasks = () => runStore('tasks', 'readonly', store => store.getAll());
export const putTask = task => runStore('tasks', 'readwrite', store => store.put(task));
export const deleteTaskLocal = id => runStore('tasks', 'readwrite', store => store.delete(id));
export const enqueueOp = op => runStore('outbox', 'readwrite', store => store.add(op));
export const getOutbox = () => runStore('outbox', 'readonly', store => store.getAll());
export const removeOp = opId => runStore('outbox', 'readwrite', store => store.delete(opId));
export const updateOp = op => runStore('outbox', 'readwrite', store => store.put(op));

export async function replaceAllSyncedTasks(serverTasks) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['tasks', 'outbox'], 'readwrite');
    const taskStore = tx.objectStore('tasks');
    const outboxStore = tx.objectStore('outbox');
    const pendingIds = new Set();
    const queueRequest = outboxStore.getAll();
    queueRequest.onsuccess = () => {
      for (const op of queueRequest.result) pendingIds.add(op.taskId);
      const allRequest = taskStore.getAll();
      allRequest.onsuccess = () => {
        for (const task of allRequest.result) {
          if (task.syncStatus === 'synced' && !pendingIds.has(task.id)) taskStore.delete(task.id);
        }
        for (const task of serverTasks) {
          if (!pendingIds.has(task.id)) taskStore.put({ ...task, syncStatus: 'synced' });
        }
      };
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Транзакция отменена')); };
  });
}

export async function markTaskSyncedIfNoPending(taskId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['tasks', 'outbox'], 'readwrite');
    const queue = tx.objectStore('outbox');
    const tasks = tx.objectStore('tasks');
    const request = queue.getAll();
    request.onsuccess = () => {
      const hasNewer = request.result.some(op => op.taskId === taskId);
      if (!hasNewer) {
        const taskRequest = tasks.get(taskId);
        taskRequest.onsuccess = () => {
          if (taskRequest.result) tasks.put({ ...taskRequest.result, syncStatus: 'synced' });
        };
      }
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Транзакция отменена')); };
  });
}