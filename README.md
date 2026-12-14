# Практическая работа №4.7 — Offline-first Tracker

Веб-приложение для управления задачами с поддержкой офлайн-режима.

## Реализовано

- REST API на Express: `GET`, `POST`, `PATCH`, `DELETE /api/tasks`.
- Идемпотентный `POST`: повторный запрос с тем же `id` возвращает существующую задачу (`200`), новая задача создаётся с `201`.
- Хранение серверных задач в `data/tasks.json`.
- IndexedDB с Object Store `tasks` и `outbox`.
- Local-first CRUD и Optimistic UI.
- FIFO-синхронизация Outbox с блокировкой параллельного запуска.
- Повторные попытки при сетевых ошибках и HTTP 5xx.
- Service Worker кэширует оболочку приложения, но не `/api/*`.
- Статусы сети, задач, счётчик очереди и журнал синхронизации.

## Запуск

Требуется Node.js 18+.

```bash
npm install
npm run dev
```

Откройте http://localhost:3000

Для обычного запуска без nodemon:

```bash
npm start
```

## Проверка офлайн-сценария

1. Откройте приложение в Chrome или Edge.
2. Откройте DevTools → Application → Service Workers и убедитесь, что Service Worker активен.
3. В DevTools → Network включите Offline.
4. Создайте две задачи, отметьте одну как выполненную и удалите одну существующую задачу. Для теста удаления сначала создайте и синхронизируйте задачу, затем отключите сеть и удалите её.
5. Проверьте Application → IndexedDB → `offline-tracker-db` → `outbox`, затем нажмите F5 в офлайне.
6. Выключите Offline. Очередь должна отправиться автоматически, а счётчик стать равным нулю.
7. Проверьте `data/tasks.json`.

## Проверка идемпотентности

Сначала запустите сервер, затем выполните в DevTools Console дважды с одинаковым `id`:

```js
const sample = {
  id: "same-id-123",
  title: "Проверка идемпотентности",
  priority: "high",
  done: false,
  updatedAt: new Date().toISOString()
};

await fetch("/api/tasks", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(sample)
}).then(r => ({ status: r.status, body: r.json() }));

await fetch("/api/tasks", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(sample)
}).then(async r => ({ status: r.status, body: await r.json() }));
```

Первый ответ будет `201`, второй — `200`. В JSON-файле останется одна запись с этим `id`.

## Структура проекта

```text
offline-first-tracker/
├── data/
│   └── .gitkeep
├── docs/
│   └── screenshots/     # добавьте сюда 3 скриншота проверки
├── public/
│   ├── app.js
│   ├── db.js
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── styles.css
│   ├── sw.js
│   └── sync.js
├── .gitignore
├── package.json
├── package-lock.json    # появится после npm install
├── README.md
└── server.js
```

## Скриншоты для отчёта

Сделайте собственные скриншоты в браузере и положите их в `docs/screenshots/`:
1. Offline: задачи со статусом «Ожидает отправки», ненулевой счётчик и записи в IndexedDB → outbox.
2. Online: очередь равна 0, задачи синхронизированы, виден журнал.
3. Network: запросы POST/PATCH/DELETE после восстановления сети или актуальный `data/tasks.json`.

> Скриншоты нужно сделать после фактического запуска и проверки приложения. Они не подменяются демонстрационными изображениями.
