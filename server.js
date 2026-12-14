const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'tasks.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

async function readTasks() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const content = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeTasks(tasks) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempFile = `${DATA_FILE}.tmp`;
  await fs.writeFile(tempFile, JSON.stringify(tasks, null, 2));
  await fs.rename(tempFile, DATA_FILE);
}

let writeQueue = Promise.resolve();
function updateTasks(mutator) {
  const operation = writeQueue.then(async () => {
    const tasks = await readTasks();
    const result = await mutator(tasks);
    await writeTasks(tasks);
    return result;
  });
  writeQueue = operation.catch(() => {});
  return operation;
}

app.get('/api/tasks', async (_req, res, next) => {
  try {
    res.json(await readTasks());
  } catch (error) {
    next(error);
  }
});

app.post('/api/tasks', async (req, res, next) => {
  try {
    const { id, title, priority = 'medium', done = false, updatedAt = new Date().toISOString() } = req.body || {};
    if (!id || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Поля id и непустой title обязательны.' });
    }
    const result = await updateTasks((tasks) => {
      const existing = tasks.find((task) => task.id === id);
      if (existing) return { task: existing, created: false };
      const task = { id, title: title.trim(), priority, done: Boolean(done), updatedAt };
      tasks.push(task);
      return { task, created: true };
    });
    res.status(result.created ? 201 : 200).json(result.task);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/tasks/:id', async (req, res, next) => {
  try {
    const allowed = ['title', 'done', 'priority', 'updatedAt'];
    const result = await updateTasks((tasks) => {
      const task = tasks.find((item) => item.id === req.params.id);
      if (!task) return null;
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) task[key] = req.body[key];
      }
      return task;
    });
    if (!result) return res.status(404).json({ error: 'Задача не найдена.' });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/tasks/:id', async (req, res, next) => {
  try {
    await updateTasks((tasks) => {
      const index = tasks.findIndex((task) => task.id === req.params.id);
      if (index !== -1) tasks.splice(index, 1);
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

app.listen(PORT, () => {
  console.log(`Offline-first Tracker запущен: http://localhost:${PORT}`);
});