.PHONY: help up down logs restart build clean seed migrate test test-coverage shell db-shell prod-up prod-down dev-up dev-down

help: ## Show this help message
	@echo 'Usage: make [target]'
	@echo ''
	@echo 'Available targets:'
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "  %-20s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# Development commands
up: ## Start development services
	docker compose up -d

down: ## Stop development services
	docker compose down

logs: ## View application logs
	docker compose logs -f app

logs-all: ## View all service logs
	docker compose logs -f

restart: ## Restart all services
	docker compose restart

build: ## Build Docker images
	docker compose build

clean: ## Stop services and remove volumes
	docker compose down -v

# Database commands
seed: ## Seed database with test data
	docker compose exec app npm run seed

migrate: ## Run database migrations
	docker compose exec app npx prisma migrate dev

migrate-deploy: ## Deploy migrations (production)
	docker compose exec app npx prisma migrate deploy

studio: ## Open Prisma Studio
	docker compose exec app npx prisma studio

db-shell: ## Access PostgreSQL shell
	docker compose exec db psql -U queuectl -d queuectl

# Testing commands
test: ## Run tests
	docker compose -f docker-compose.test.yml up --abort-on-container-exit

test-coverage: ## Run tests with coverage
	docker compose -f docker-compose.test.yml run test-runner npm run test:coverage

# Shell access
shell: ## Access application shell
	docker compose exec app sh

# Production commands
prod-up: ## Start production services
	docker compose -f docker-compose.prod.yml up -d

prod-down: ## Stop production services
	docker compose -f docker-compose.prod.yml down

prod-logs: ## View production logs
	docker compose -f docker-compose.prod.yml logs -f app

# Development with tools
dev-up: ## Start development with Adminer
	docker compose --profile tools up -d

dev-down: ## Stop development with tools
	docker compose --profile tools down

# Quick start
start: up seed ## Quick start: up + seed
	@echo "✅ Services started and database seeded!"
	@echo "🌐 API: http://localhost:3000"
	@echo "📚 Docs: http://localhost:3000/docs"
	@echo "❤️  Health: http://localhost:3000/v1/health"

# Full reset
reset: clean build up seed ## Full reset: clean + build + up + seed
	@echo "✅ Full reset complete!"
