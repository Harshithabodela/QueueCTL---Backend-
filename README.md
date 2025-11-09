# QueueCTL Backend

A production-ready, per-client sequential job queue system built with Node.js, Express, and PostgreSQL. Features FIFO ordering, retry logic with exponential backoff, dead-letter queue support, and guaranteed single in-flight job per client.

## 🚀 Features

- **Per-Client Sequential Processing**: Each client's jobs are processed strictly in FIFO order
- **Parallel Processing**: Different clients can process jobs in parallel
- **Row-Level Locking**: Uses PostgreSQL `FOR UPDATE SKIP LOCKED` to prevent race conditions
- **Idempotency**: Built-in support for idempotent job enqueuing
- **Retry Logic**: Exponential backoff with configurable max attempts
- **Dead-Letter Queue**: Failed jobs after max attempts are moved to a dead-letter queue
- **Priority Scheduling**: Jobs can be prioritized (0-100)
- **Scheduled Jobs**: Support for future job execution via `runAt`
- **API Key Authentication**: Secure client authentication
- **Comprehensive Logging**: Structured logging with Pino
- **OpenAPI Documentation**: Interactive API docs at `/docs`
- **Graceful Shutdown**: Properly handles in-flight jobs on shutdown

## 📋 Table of Contents

- [Architecture](#architecture)
- [Why SKIP LOCKED?](#why-skip-locked)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [API Documentation](#api-documentation)
- [Configuration](#configuration)
- [Testing](#testing)
- [Project Structure](#project-structure)
- [Deployment](#deployment)

## 🏗️ Architecture

### System Flow

```
┌─────────────┐
│   Client    │
│  (API Key)  │
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────┐
│          Express API Server             │
│  ┌──────────────────────────────────┐  │
│  │  POST /v1/jobs (enqueue)         │  │
│  │  GET  /v1/jobs (list)            │  │
│  │  POST /v1/jobs/:id/ack           │  │
│  │  POST /v1/jobs/:id/retry         │  │
│  │  GET  /v1/metrics                │  │
│  └──────────────────────────────────┘  │
└──────────┬──────────────────────────────┘
           │
           ▼
    ┌──────────────┐
    │  PostgreSQL  │
    │   Database   │
    └──────┬───────┘
           │
           ▼
┌─────────────────────────────────────────┐
│         Dispatcher Worker               │
│  ┌──────────────────────────────────┐  │
│  │  1. Claim next eligible job      │  │
│  │  2. Ensure single-flight/client  │  │
│  │  3. Process job                  │  │
│  │  4. Handle success/failure       │  │
│  │  5. Retry with backoff or DLQ   │  │
│  └──────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

### Database Schema

**Client**: Represents API consumers
- `id`: Unique identifier
- `name`: Client name
- `apiKey`: Authentication key
- `createdAt`: Creation timestamp

**Job**: Represents queued tasks
- `id`: Unique identifier
- `clientId`: Foreign key to Client
- `payload`: JSON data for the job
- `status`: Enum (queued, running, succeeded, failed, dead)
- `priority`: Integer (0-100, higher = higher priority)
- `runAt`: Scheduled execution time
- `attempts`: Number of attempts made
- `maxAttempts`: Maximum retry attempts
- `lastError`: Last error message (if any)
- `idempotencyKey`: Optional key for idempotent operations
- `createdAt`, `updatedAt`: Timestamps

**JobLog**: Audit trail for job processing
- `id`: Unique identifier
- `jobId`: Foreign key to Job
- `level`: Enum (info, error)
- `message`: Log message
- `meta`: Additional JSON metadata
- `createdAt`: Timestamp

### Key Indexes

```sql
-- Efficient dispatcher query
CREATE INDEX ON "Job" ("clientId", "status");
CREATE INDEX ON "Job" ("status", "runAt", "priority", "createdAt");

-- Idempotency enforcement
CREATE UNIQUE INDEX ON "Job" ("clientId", "idempotencyKey") 
  WHERE "idempotencyKey" IS NOT NULL;
```

## 🔒 Why SKIP LOCKED?

The `FOR UPDATE SKIP LOCKED` clause is crucial for race-free job claiming in concurrent environments.

### The Problem

Without proper locking, multiple dispatcher processes could:
1. Read the same job as "next available"
2. Both mark it as "running"
3. Process it twice (data corruption, wasted resources)

### Traditional Solutions & Their Issues

**FOR UPDATE (blocking)**:
- Workers wait in a queue for locks
- Head-of-line blocking reduces throughput
- Can create lock contention bottlenecks

**Application-level locking**:
- Requires distributed coordination (Redis, etc.)
- More complex infrastructure
- Additional failure modes

### SKIP LOCKED Solution

```sql
SELECT * FROM "Job"
WHERE status = 'queued' AND "runAt" <= now()
ORDER BY priority DESC, "createdAt" ASC
FOR UPDATE SKIP LOCKED
LIMIT 1;
```

**How it works**:
1. `FOR UPDATE` acquires row-level lock on selected rows
2. `SKIP LOCKED` skips rows already locked by other transactions
3. Each worker gets a **different** job immediately
4. No waiting, no contention, no duplicates

**Benefits**:
- ✅ **No race conditions**: Atomic claim operation
- ✅ **No starvation**: Workers don't block each other
- ✅ **Maximum throughput**: All workers stay busy
- ✅ **Simple**: Database handles the complexity

### Ensuring Single-Flight Per Client

Our dispatcher query ensures only one running job per client:

```sql
WITH runnable_clients AS (
  SELECT c.id
  FROM "Client" c
  WHERE NOT EXISTS (
    SELECT 1 FROM "Job" j 
    WHERE j."clientId" = c.id AND j.status = 'running'
  )
)
UPDATE "Job" j
SET status = 'running', "updatedAt" = now()
WHERE j.id = (
  SELECT j2.id
  FROM "Job" j2
  JOIN runnable_clients rc ON rc.id = j2."clientId"
  WHERE j2.status = 'queued' AND j2."runAt" <= now()
  ORDER BY j2.priority DESC, j2."createdAt" ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING *;
```

This query:
1. Finds clients with no running jobs
2. Selects next job for an eligible client
3. Atomically marks it running
4. Returns the claimed job

## 📦 Prerequisites

### Option 1: Docker (Recommended)
- Docker Desktop or Docker Engine
- Docker Compose

### Option 2: Local Development
- Node.js >= 18.0.0
- PostgreSQL >= 16

## 🚀 Quick Start

### 🐳 Docker Setup (Recommended)

**Fastest way to get started - no local PostgreSQL or Node.js required!**

```bash
# 1. Start all services
docker compose up -d

# 2. Seed database with test data
docker compose exec app npm run seed

# 3. View logs
docker compose logs -f app
```

**That's it!** Access the API at:
- 🌐 API: http://localhost:3000
- 📚 Docs: http://localhost:3000/docs
- ❤️ Health: http://localhost:3000/v1/health

For detailed Docker instructions, see **[DOCKER_SETUP.md](./DOCKER_SETUP.md)**

---

### 💻 Local Development Setup

### 1. Clone and Install

```bash
cd queuectl-backend
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your database credentials:

```env
DATABASE_URL="postgresql://queuectl:queuectl123@localhost:5432/queuectl?schema=public"
PORT=3000
DISPATCH_INTERVAL_MS=300
BACKOFF_BASE_MS=1000
LOG_LEVEL=info
```

### 3. Start Database

**Option A: Docker Compose**
```bash
docker compose up -d db
```

**Option B: Local PostgreSQL**
```bash
# Ensure PostgreSQL is running and create database
createdb queuectl
```

### 4. Run Migrations

```bash
npm run generate  # Generate Prisma Client
npm run migrate   # Run database migrations
```

### 5. Seed Database (Optional)

```bash
npm run seed
```

This creates 2 test clients and sample jobs. Note the API keys printed.

### 6. Start Server

```bash
# Development mode (with auto-reload)
npm run dev

# Production mode
npm start
```

Server starts on `http://localhost:3000`

### 7. Access API Documentation

Open http://localhost:3000/docs in your browser for interactive API documentation.

## 📚 API Documentation

### Authentication

All API endpoints (except `/health` and `/docs`) require authentication via API key:

```bash
curl -H "x-api-key: YOUR_API_KEY" http://localhost:3000/v1/jobs
```

### Endpoints

#### Enqueue a Job

```bash
POST /v1/jobs
Content-Type: application/json
x-api-key: YOUR_API_KEY

{
  "payload": {
    "type": "email",
    "to": "user@example.com",
    "subject": "Hello"
  },
  "priority": 5,
  "runAt": "2024-12-25T10:00:00Z",
  "maxAttempts": 3,
  "idempotencyKey": "order-12345"
}
```

**Response** (201):
```json
{
  "success": true,
  "data": {
    "id": "clx123abc",
    "clientId": "clx456def",
    "payload": { "type": "email", ... },
    "status": "queued",
    "priority": 5,
    "attempts": 0,
    "maxAttempts": 3,
    "createdAt": "2024-01-15T10:00:00Z",
    "updatedAt": "2024-01-15T10:00:00Z"
  }
}
```

#### List Jobs

```bash
GET /v1/jobs?status=queued&limit=20&cursor=clx789
x-api-key: YOUR_API_KEY
```

**Query Parameters**:
- `status` (optional): Filter by status (queued, running, succeeded, failed, dead)
- `limit` (optional): Results per page (default: 20, max: 100)
- `cursor` (optional): Pagination cursor from previous response

#### Get Job Details

```bash
GET /v1/jobs/:id
x-api-key: YOUR_API_KEY
```

#### Acknowledge Job

```bash
POST /v1/jobs/:id/ack
Content-Type: application/json
x-api-key: YOUR_API_KEY

{
  "status": "succeeded"  // or "failed"
  "error": "Error message if failed"
}
```

#### Retry Job

```bash
POST /v1/jobs/:id/retry
Content-Type: application/json
x-api-key: YOUR_API_KEY

{
  "runAt": "2024-12-25T10:00:00Z"  // optional
}
```

#### Get Metrics

```bash
GET /v1/metrics
x-api-key: YOUR_API_KEY
```

**Response**:
```json
{
  "success": true,
  "data": {
    "clientId": "clx456def",
    "counts": {
      "queued": 10,
      "running": 2,
      "succeeded": 100,
      "failed": 5,
      "dead": 1
    },
    "averageWaitTimeSeconds": 12.5,
    "successRate": 95.24,
    "totalJobs": 118
  }
}
```

### CURL Examples

```bash
# Health check (no auth required)
curl http://localhost:3000/v1/health

# Enqueue a job
curl -X POST http://localhost:3000/v1/jobs \
  -H "x-api-key: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "payload": {"type": "email", "to": "test@example.com"},
    "priority": 10
  }'

# List queued jobs
curl -H "x-api-key: YOUR_API_KEY" \
  "http://localhost:3000/v1/jobs?status=queued"

# Get metrics
curl -H "x-api-key: YOUR_API_KEY" \
  http://localhost:3000/v1/metrics
```

## ⚙️ Configuration

All configuration is via environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | - | PostgreSQL connection string (required) |
| `PORT` | 3000 | HTTP server port |
| `NODE_ENV` | development | Environment (development, production, test) |
| `DISPATCH_INTERVAL_MS` | 300 | Dispatcher tick interval |
| `BACKOFF_BASE_MS` | 1000 | Base delay for exponential backoff |
| `MAX_CONCURRENCY` | 10 | Max concurrent jobs |
| `PROCESS_MIN_DELAY_MS` | 1000 | Min simulated processing time |
| `PROCESS_MAX_DELAY_MS` | 3000 | Max simulated processing time |
| `PROCESS_FAILURE_RATE` | 0.2 | Simulated failure rate (0.0-1.0) |
| `LOG_LEVEL` | info | Logging level (debug, info, warn, error) |

### Backoff Formula

Failed jobs are retried with exponential backoff:

```
delayMs = BACKOFF_BASE_MS * 2^(attempts - 1)
```

Capped at 1 hour maximum.

**Example** (with `BACKOFF_BASE_MS=1000`):
- Attempt 1 fails → retry after 1s
- Attempt 2 fails → retry after 2s
- Attempt 3 fails → retry after 4s
- Attempt 4 fails → retry after 8s

## 🧪 Testing

### Run All Tests

```bash
npm test
```

### Run Tests with Coverage

```bash
npm run test:coverage
```

### Run Tests in Watch Mode

```bash
npm run test:watch
```

### Test Database

Tests use a separate database (`queuectl_test` by default). Set `TEST_DATABASE_URL` in your environment or `.env` file:

```env
TEST_DATABASE_URL="postgresql://queuectl:queuectl123@localhost:5432/queuectl_test?schema=public"
```

## 📁 Project Structure

```
queuectl-backend/
├── src/
│   ├── config/              # Configuration management
│   │   └── index.js
│   ├── controllers/         # Route controllers
│   │   └── jobController.js
│   ├── db/                  # Database setup
│   │   └── prisma.js
│   ├── docs/                # API documentation
│   │   └── swagger.js
│   ├── middleware/          # Express middleware
│   │   ├── auth.js          # API key authentication
│   │   ├── errorHandler.js  # Global error handling
│   │   └── requestId.js     # Request ID tracking
│   ├── routes/              # API routes
│   │   ├── index.js
│   │   └── jobRoutes.js
│   ├── scripts/             # Utility scripts
│   │   └── seed.js          # Database seeding
│   ├── services/            # Business logic
│   │   └── jobService.js
│   ├── utils/               # Utility functions
│   │   ├── asyncHandler.js
│   │   ├── errors.js        # Custom error classes
│   │   ├── logger.js        # Pino logger setup
│   │   └── validation.js    # Zod schemas
│   ├── worker/              # Job dispatcher
│   │   ├── dispatcher.js    # Main dispatcher logic
│   │   └── processor.js     # Job processor
│   ├── app.js               # Express app setup
│   └── server.js            # Server entry point
├── prisma/
│   ├── schema.prisma        # Database schema
│   └── migrations/          # Database migrations
├── tests/
│   ├── api/                 # API endpoint tests
│   │   └── jobs.test.js
│   ├── dispatcher/          # Dispatcher tests
│   │   └── dispatcher.test.js
│   ├── helpers/             # Test utilities
│   │   └── testHelpers.js
│   └── setup.js             # Test setup
├── .env.example             # Environment template
├── .eslintrc.json           # ESLint config
├── .gitignore
├── .prettierrc              # Prettier config
├── docker-compose.yml       # Docker setup
├── Dockerfile
├── jest.config.js           # Jest config
├── package.json
├── README.md
└── REPORT.md                # Detailed function documentation
```

## 🐳 Deployment

### Docker Deployment

```bash
# Build and start all services
docker compose up -d

# View logs
docker compose logs -f app

# Stop services
docker compose down
```

### Production Checklist

- [ ] Set strong `JWT_SECRET` in environment
- [ ] Configure `DATABASE_URL` with production credentials
- [ ] Set `NODE_ENV=production`
- [ ] Configure appropriate `LOG_LEVEL` (warn or error)
- [ ] Set up database backups
- [ ] Configure CORS for specific origins
- [ ] Set up monitoring and alerting
- [ ] Review and adjust `MAX_CONCURRENCY`
- [ ] Set up SSL/TLS termination (reverse proxy)

### Environment-Specific Settings

**Development**:
```env
NODE_ENV=development
LOG_LEVEL=debug
PROCESS_FAILURE_RATE=0.2
```

**Production**:
```env
NODE_ENV=production
LOG_LEVEL=warn
PROCESS_FAILURE_RATE=0.01
MAX_CONCURRENCY=50
```

## 🛠️ Maintenance

### Database Migrations

```bash
# Create a new migration
npm run migrate

# Deploy migrations (production)
npm run migrate:deploy

# Open Prisma Studio (database GUI)
npm run studio
```

### Monitoring

- **Health Check**: `GET /v1/health`
- **Metrics Endpoint**: `GET /v1/metrics` (per client)
- **Structured Logs**: All operations logged with request IDs

### Troubleshooting

**Jobs stuck in "running" state**:
- Check dispatcher logs for errors
- Verify database connectivity
- Manually reset stuck jobs:
  ```sql
  UPDATE "Job" SET status = 'queued' WHERE status = 'running';
  ```

**High database CPU**:
- Verify indexes are created
- Check `DISPATCH_INTERVAL_MS` (increase if too low)
- Review `MAX_CONCURRENCY`

**Jobs not processing**:
- Check dispatcher is running
- Verify `runAt` is in the past
- Check client has no other running jobs

## 📄 License

MIT

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Run `npm run lint` and `npm test`
6. Submit a pull request

## 📞 Support

For issues and questions, please open a GitHub issue.

---

**Built with ❤️ using Node.js, Express, PostgreSQL, and Prisma**
