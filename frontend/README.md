# HelpDesk — frontend

## Описание проекта

HelpDesk — внутренний веб-сервис технической поддержки. Пользователь описывает проблему в заявке, сотрудник поддержки берёт её в работу, ведёт переписку, меняет категорию, приоритет и статус и закрывает заявку. Система хранит историю действий по каждой заявке.

Это frontend проекта: Next.js (App Router) + TypeScript + Ant Design, структура Feature-Sliced Design.

## Сценарии

Экраны для роли USER:

1. **Login** (`/login`) — вход по email и паролю; токены сохраняются, затем переход к списку заявок.
2. **Register** (`/register`) — имя, email, пароль не короче 8 символов; затем переход на вход.
3. **TicketList** (`/tickets`) — таблица своих заявок и кнопка «Создать заявку».
4. **CreateTicket** (`/tickets/new`) — тема (до 200 символов) и описание; затем переход в карточку созданной заявки. Категорию и приоритет выставляет backend.
5. **TicketDetail** (`/tickets/[id]`) — номер, тема, статус, приоритет, категория, даты и описание заявки; сотруднику поддержки — кнопка «Взять».
6. **Очередь поддержки** (`/support/queue`, SUPPORT и ADMIN) — активные заявки с фильтрами по категории, приоритету и «только без исполнителя», сортировкой (серверная, по умолчанию приоритет и возраст) и кнопкой «Взять». USER этот раздел не видит.

Вход и выход: access и refresh token хранятся в `localStorage`; при ответе 401 клиент один раз обновляет их через `POST /auth/refresh` и повторяет запрос, при неудаче возвращает на `/login`; ответ 403 показывает экран «Нет доступа». Токены очищаются, только когда backend явно отклонил refresh (400, 401, 403, 422); при сетевой ошибке или 5xx сессия сохраняется и действие можно повторить. Кнопка «Выйти» вызывает `POST /auth/logout` и очищает токены.

### Формы: валидация и ошибки

- Валидация до отправки (Ant Design Form): обязательные поля, формат email, пароль от 8 символов, длины полей.
- Кнопка отправки блокируется на время запроса (`loading`).
- Ошибка запроса показывается сообщением над формой: нет связи с сервером, 401, 409, 422, 5xx.
- Если backend вернул ошибки конкретных полей (422), они подсвечиваются под полями.

### Состояния

Списки и карточка заявки показывают одно из состояний:

- **Loading** — индикатор загрузки;
- **Error** — сообщение об ошибке и кнопка «Повторить»;
- **Empty** — «Заявок пока нет» (у списка с кнопкой создания) или «Заявка не найдена» (404).

Пока backend не запущен, список и карточка показывают состояние Error: «Нет связи с сервером».

## API

Все запросы идут на относительный путь `/api/v1/*` (`BASE` в `src/shared/api/http.ts`). Маршрутизацию запросов на backend выполняет nginx на уровне инфраструктуры (на проде и локально через compose), поэтому frontend не знает адрес backend и в нём нет прокси Next.js, переменных окружения для адреса и CORS-настроек.

Контракт — `docs/HelpDesk_System_API_Documentation.md` (v1.2). Что сделано и как проверено — в [SPRINT_REPORT.md](SPRINT_REPORT.md).

## Структура (Feature-Sliced Design)

Слои FSD лежат в `src/`, Next.js App Router — в корневой `app/`. Слой FSD `pages` совпадает по имени с Pages Router в Next.js, поэтому в корне лежит пустая папка `pages/` (только README): пока она есть, Next.js игнорирует `src/pages/`.

```text
frontend/
├── pages/                       # пустая, нужна, чтобы Next.js игнорировал src/pages
├── app/                         # Next.js App Router: только маршруты
│   ├── layout.tsx
│   ├── page.tsx                 # / → редирект на /tickets
│   ├── login/page.tsx
│   ├── register/page.tsx
│   ├── support/queue/page.tsx
│   └── tickets/
│       ├── page.tsx
│       ├── new/page.tsx
│       └── [id]/page.tsx
└── src/                         # слои FSD (импорт только сверху вниз)
    ├── app/                     # провайдеры, тема Ant Design, глобальные стили
    ├── pages/                   # login, register, ticket-list, ticket-detail, create-ticket, support-queue
    ├── features/                # auth (формы, Protected, logout), ticket-create, ticket-take
    ├── entities/                # ticket, category, user (текущая сессия и роль)
    └── shared/                  # api (HTTP-клиент, refresh токенов, ошибки), lib (useAsync, ошибки форм),
                                 # ui (PageContainer, Loading/Error/Empty), config (маршруты)
```

Правило зависимостей: `app → pages → features → entities → shared`; слой импортирует только нижележащие. Алиас `@/` указывает на `src/`.

## UI-библиотека и тема

Ant Design 5 с `@ant-design/nextjs-registry` и русской локалью. Базовая тема — `src/app/providers/theme.ts`.

## Запуск

Нужен Node.js 20+.

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000
npm run typecheck
```

## Запуск вместе с backend

Запросы `/api/v1/*` должен принимать nginx и передавать backend, поэтому всё запускается через compose, где настроен nginx. Отдельный `npm run dev` без nginx на `/api/v1` ответит 404.

1. Поднимите окружение (PostgreSQL, backend, nginx, frontend) вашим compose-файлом.
2. Откройте адрес nginx, зарегистрируйтесь на `/register` и войдите.
3. Роль SUPPORT или ADMIN выдаётся в БД: `UPDATE users SET role = 'SUPPORT' WHERE email = '...';`, затем нужно войти заново. Без неё «Очередь» и «Взять» недоступны.

Образ frontend собирается без параметров: `docker build -t helpdesk-frontend ./frontend`.
