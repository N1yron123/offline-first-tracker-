import {
  getAllTasks, putTask, deleteTaskLocal, enqueueOp, getOutbox,
  replaceAllSyncedTasks
} from './db.js';
import { syncOutbox } from './sync.js';

const $ = selector => document.querySelector(selector);
const taskList = $('#task-list');
const emptyState = $('#empty-state');
const queueCount = $('#queue-count');
const networkStatus = $('#network-status');
const syncButton = $('#sync-button');
const logList = $('#sync-log');
let tasks = [];

function log(message) {
  const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const item = document.createElement('li');
  item.textContent = `${time} — ${message}`;
  logList.prepend(item);
  while (logList.children.length > 12) logList.lastElementChild.remove();
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[char]);
}

function render() {
  taskList.innerHTML = '';
  emptyState.hidden = tasks.length > 0;
  $('#task-total').textContent = `${tasks.length} ${tasks.length === 1 ? 'задача' : 'задач'}`;
  for (const task of tasks) {
    const li = document.createElement('li');
    li.className = 'task-item';
    const priority = task.priority || 'medium';
    li.innerHTML = `
      <div class="task-main">
        <label class="check-label"><input type="checkbox" aria-label="Выполнено" ${task.done ? 'checked' : ''}></label>
        <div class="task-copy">
          <div class="task-title ${task.done ? 'done' : ''}">${escapeText(task.title)}</div>
          <div class="task-meta">
            <span class="priority ${escapeText(priority)}">${priority === 'high' ? 'Высокий' : priority === 'low' ? 'Низкий' : 'Обычный'} приоритет</span>
            <span class="status-badge ${task.syncStatus === 'synced' ? 'synced' : 'pending'}">${task.syncStatus === 'synced' ? 'Синхронизировано' : 'Ожидает отправки'}</span>
          </div>
        </div>
      </div>
      <div class="task-actions"><button class="icon-button" type="button" aria-label="Удалить задачу">Удалить</button></div>`;
    li.querySelector('input').addEventListener('change', () => toggleTask(task.id));
    li.querySelector('button').addEventListener('click', () => removeTask(task.id));
    taskList.append(li);
  }
}

async function refreshQueue() {
  queueCount.textContent = (await getOutbox()).length;
}

function updateNetwork() {
  const online = navigator.onLine;
  networkStatus.textContent = online ? '● Онлайн' : '● Офлайн';
  networkStatus.classList.toggle('online', online);
  networkStatus.classList.toggle('offline', !online);
}

async function reloadTasks() {
  tasks = await getAllTasks();
  tasks.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  render();
  await refreshQueue();
}

async function queueOperation(op) {
  await enqueueOp({ ...op, createdAt: Date.now(), retries: 0 });
  await refreshQueue();
  await reloadTasks();
  if (navigator.onLine) runSync();
  else log(`Офлайн: операция ${op.type} добавлена в очередь`);
}

async function createTask(title, priority) {
  const task = {
    id: crypto.randomUUID(), title: title.trim(), priority, done: false,
    updatedAt: new Date().toISOString(), syncStatus: 'pending'
  };
  await putTask(task);
  await queueOperation({ type: 'CREATE', taskId: task.id, payload: task });
}

async function toggleTask(id) {
  const task = tasks.find(item => item.id === id);
  if (!task) return;
  const updated = { ...task, done: !task.done, updatedAt: new Date().toISOString(), syncStatus: 'pending' };
  await putTask(updated);
  await queueOperation({ type: 'UPDATE', taskId: id, payload: { title: updated.title, done: updated.done, priority: updated.priority, updatedAt: updated.updatedAt } });
}

async function removeTask(id) {
  await deleteTaskLocal(id);
  await queueOperation({ type: 'DELETE', taskId: id, payload: null });
}

async function runSync() {
  if (!navigator.onLine) {
    log('Синхронизация не запущена: нет подключения к сети');
    return;
  }
  syncButton.disabled = true;
  const result = await syncOutbox(event => {
    if (event) log(event.message);
  });
  await reloadTasks();
  syncButton.disabled = false;
  if (result.sent || result.errors) log(`Синхронизация завершена: отправлено ${result.sent}, ошибок ${result.errors}`);
  if (result.sent === 0 && result.errors === 0) log('Очередь пуста — синхронизация не требуется');
}

async function refreshFromServer() {
  if (!navigator.onLine) return;
  try {
    const response = await fetch('/api/tasks');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await replaceAllSyncedTasks(await response.json());
    await reloadTasks();
  } catch (error) {
    log(`Не удалось обновить список с сервера: ${error.message}`);
  }
}

$('#task-form').addEventListener('submit', async event => {
  event.preventDefault();
  const titleInput = $('#task-title');
  const title = titleInput.value.trim();
  if (!title) return;
  await createTask(title, $('#task-priority').value);
  titleInput.value = '';
  titleInput.focus();
});

syncButton.addEventListener('click', runSync);
$('#clear-log').addEventListener('click', () => { logList.innerHTML = ''; });
window.addEventListener('online', async () => {
  updateNetwork();
  log('Сеть восстановлена — запускаю синхронизацию');
  await runSync();
  await refreshFromServer();
});
window.addEventListener('offline', () => {
  updateNetwork();
  log('Соединение потеряно — приложение продолжает работать локально');
});

async function init() {
  updateNetwork();
  await reloadTasks();
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('/sw.js'); }
    catch (error) { log(`Service Worker не зарегистрирован: ${error.message}`); }
  }
  if (navigator.onLine) {
    await runSync();
    await refreshFromServer();
  }
}
init().catch(error => log(`Ошибка запуска: ${error.message}`));