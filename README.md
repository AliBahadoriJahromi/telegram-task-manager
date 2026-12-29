# Daymark – Telegram Task Manager

Daymark is a personal task management system built around Telegram. It combines a Telegram bot with a full-featured React Mini App, helping users organize tasks, manage projects, track deadlines, and keep their work structured.

## Try Daymark

**[Start using Daymark on Telegram](https://t.me/personaltaskmanagerrbot)**

You can try the hosted bot directly without installing anything.

1. Open [@personaltaskmanagerrbot](https://t.me/personaltaskmanagerrbot) in Telegram.
2. Press **Start** or send `/start`.
3. Explore the main menu and choose the feature you need.
4. For the full experience, select **Open Full Manager** to launch the Telegram Mini App.

### Main Menu

| Feature | Description |
|---|---|
| New Task | Create and manage tasks. |
| Today | View tasks scheduled for today. |
| Overdue | Review overdue tasks. |
| Upcoming | See upcoming tasks and deadlines. |
| Projects | Organize and manage projects. |
| Reports | Access task management reports. |
| Language | Change the interface language. |
| Open Full Manager | Launch the full Mini App experience. |

## Full Task Manager

Daymark also includes a React-based Telegram Mini App that provides an extended interface for task management.

The Mini App is accessible through the **Open Full Manager** button in the Telegram bot.

## Key Features

- Telegram bot interface for task management.
- React-based Telegram Mini App.
- Project organization and task tracking.
- Calendar and recurrence support.
- Reminders and notifications.
- Reports and summaries.
- File attachments with browser-side encryption.
- Private Telegram channel storage for encrypted attachments.
- Multi-language interface.

## Technology Stack

- **Backend:** Cloudflare Workers
- **Database:** Cloudflare D1
- **Bot Platform:** Telegram Bot API
- **Frontend:** React, TypeScript, Vite
- **Testing:** Vitest
- **Deployment:** Wrangler

## Self-Hosting and Development

If you want to run your own instance of Daymark, follow the instructions below.

### Requirements

- Node.js 22.12 or later
- npm
- A Cloudflare account
- A Telegram bot created through BotFather
- A private Telegram channel for file storage

### Installation

Clone the repository:

```bash
git clone https://github.com/AliBahadoriJahromi/telegram-task-manager.git
cd telegram-task-manager
```

Install dependencies:

```bash
npm ci
```

### Environment Configuration

Configure local Worker secrets in an ignored `.dev.vars` file:

```env
BOT_TOKEN=your_telegram_bot_token
TELEGRAM_WEBHOOK_SECRET=your_webhook_secret
```

Configure `MINI_APP_URL` and the required D1 settings for your local environment.

**Never commit real credentials or secret values.**

### Local Development

Build the Mini App:

```bash
npm run build
```

Run the test suite:

```bash
npm test
```

Run type checking:

```bash
npm run typecheck
```

Run linting:

```bash
npm run lint
```

Check formatting:

```bash
npm run format:check
```

Apply local D1 migrations using Wrangler, then start the local Worker:

```bash
npm run worker:dev
```

## Production Deployment

For a complete production deployment guide, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

The production setup includes:

1. Creating a Cloudflare D1 database.
2. Configuring the database ID in `wrangler.toml`.
3. Creating a private Telegram channel for encrypted file storage.
4. Configuring Worker secrets using Wrangler.
5. Setting the production `MINI_APP_URL`.
6. Applying remote database migrations.
7. Deploying the Cloudflare Worker.
8. Configuring the Telegram webhook.

Apply remote migrations:

```bash
npm run db:migrate:remote
```

Deploy:

```bash
npm run deploy
```

Configure the Telegram webhook using `WORKER_URL`, `BOT_TOKEN`, and `TELEGRAM_WEBHOOK_SECRET` in your local shell, then run:

```bash
npm run telegram:webhook
```

Never commit credentials or expose production secrets.

## Security

Daymark uses browser-side encryption for file attachments before they are stored in a private Telegram channel.

Sensitive credentials are supplied through environment variables and Cloudflare Worker secrets rather than being hardcoded into the source code.

See [docs/SECURITY.md](docs/SECURITY.md) for additional security information.

## Documentation

Additional technical documentation is available in the `docs/` directory.

| Document | Description |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Application architecture and components |
| [API](docs/API.md) | API documentation |
| [Database](docs/DATABASE.md) | Database structure |
| [Deployment](docs/DEPLOYMENT.md) | Production deployment guide |
| [Security](docs/SECURITY.md) | Security design and considerations |
| [Testing](docs/TESTING.md) | Testing instructions |
| [Implementation Progress](docs/IMPLEMENTATION_PROGRESS.md) | Project development status |

---

**Daymark – Task management, integrated with Telegram.**