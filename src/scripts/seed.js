const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('crypto');

const prisma = new PrismaClient();

/**
 * Database seed script
 * Creates sample clients and jobs for testing
 */

async function main() {
  console.log('🌱 Starting database seed...');

  // Clear existing data (be careful with this in production!)
  await prisma.jobLog.deleteMany({});
  await prisma.job.deleteMany({});
  await prisma.client.deleteMany({});

  console.log('Cleared existing data');

  // Create clients
  const client1 = await prisma.client.create({
    data: {
      name: 'ACME Corp',
      apiKey: 'acme_' + randomUUID(),
    },
  });

  const client2 = await prisma.client.create({
    data: {
      name: 'TechStart Inc',
      apiKey: 'techstart_' + randomUUID(),
    },
  });

  console.log('✅ Created 2 clients:');
  console.log(`   - ${client1.name}: ${client1.apiKey}`);
  console.log(`   - ${client2.name}: ${client2.apiKey}`);

  // Create sample jobs for client1
  const jobs1 = await Promise.all([
    prisma.job.create({
      data: {
        clientId: client1.id,
        payload: {
          type: 'email',
          to: 'user1@acme.com',
          subject: 'Welcome to ACME',
        },
        priority: 10,
        status: 'queued',
      },
    }),
    prisma.job.create({
      data: {
        clientId: client1.id,
        payload: {
          type: 'notification',
          userId: '12345',
          message: 'Your order has shipped',
        },
        priority: 5,
        status: 'queued',
      },
    }),
    prisma.job.create({
      data: {
        clientId: client1.id,
        payload: {
          type: 'report',
          reportId: 'monthly-sales',
        },
        priority: 1,
        status: 'queued',
        runAt: new Date(Date.now() + 60000), // 1 minute from now
      },
    }),
  ]);

  // Create sample jobs for client2
  const jobs2 = await Promise.all([
    prisma.job.create({
      data: {
        clientId: client2.id,
        payload: {
          type: 'data-sync',
          source: 'salesforce',
          destination: 'warehouse',
        },
        priority: 8,
        status: 'queued',
      },
    }),
    prisma.job.create({
      data: {
        clientId: client2.id,
        payload: {
          type: 'webhook',
          url: 'https://api.techstart.com/webhook',
          event: 'user.created',
        },
        priority: 5,
        status: 'queued',
        idempotencyKey: 'webhook-user-123',
      },
    }),
  ]);

  console.log(`✅ Created ${jobs1.length} jobs for ${client1.name}`);
  console.log(`✅ Created ${jobs2.length} jobs for ${client2.name}`);

  // Create a completed job
  await prisma.job.create({
    data: {
      clientId: client1.id,
      payload: {
        type: 'email',
        to: 'completed@acme.com',
      },
      status: 'succeeded',
      attempts: 1,
    },
  });

  console.log('✅ Created 1 completed job');

  console.log('\n🎉 Seed completed successfully!');
  console.log('\n📝 Use these API keys for testing:');
  console.log(`   Client 1 (${client1.name}): ${client1.apiKey}`);
  console.log(`   Client 2 (${client2.name}): ${client2.apiKey}`);
  console.log('\n💡 Example curl command:');
  console.log(
    `   curl -X POST http://localhost:3000/v1/jobs -H "x-api-key: ${client1.apiKey}" -H "content-type: application/json" -d '{"payload":{"type":"test"}}'`
  );
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
