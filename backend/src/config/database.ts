import { PrismaClient } from '../generated/prisma/client.js';

// PrismaClient automatically reads DATABASE_URL from environment variables
const prismaBase = new PrismaClient({
    log: process.env.NODE_ENV === 'development'
        ? ['error'] // Only log errors, not warnings (reduces connection spam)
        : ['error'],
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isTransientDbError = (error: any): boolean => {
    const message = String(error?.message || '').toLowerCase();
    return (
        error?.code === 'P2024' || // pool timeout
        error?.code === 'P1017' ||
        error?.code === 'P1001' ||
        message.includes('timed out fetching a new connection from the connection pool') ||
        message.includes("can't reach database server") ||
        message.includes('server has closed the connection') ||
        (message.includes('connection') && message.includes('closed')) ||
        message.includes('econnrefused')
    );
};

// Global Prisma query retry for transient DB issues (pool timeout / connection blips).
const prisma = prismaBase.$extends({
    query: {
        $allModels: {
            async $allOperations({ args, query }) {
                const maxAttempts = Number(process.env.PRISMA_TRANSIENT_RETRY_ATTEMPTS || 2);
                const baseDelayMs = Number(process.env.PRISMA_TRANSIENT_RETRY_DELAY_MS || 180);
                let attempt = 0;

                while (attempt < maxAttempts) {
                    try {
                        return await query(args);
                    } catch (error: any) {
                        attempt += 1;
                        const shouldRetry = isTransientDbError(error) && attempt < maxAttempts;
                        if (!shouldRetry) throw error;
                        await sleep(baseDelayMs * attempt);
                        await prismaBase.$connect().catch(() => {
                            // ignored, next query attempt will surface if still unavailable
                        });
                    }
                }

                return query(args);
            },
        },
    },
});

// Warm up Prisma engine early so first requests don't race initialization.
prisma.$connect().catch((err) => {
    console.warn('⚠️  Initial database connect failed. Will retry on next request.', err?.message || err);
});

// Track last connection error log to prevent spam
let lastConnectionErrorLog = 0;
const CONNECTION_ERROR_COOLDOWN = 60000; // 1 minute

// Suppress repeated "connection closed" errors from Prisma
// These happen when Neon database is paused or connection pool is exhausted
const originalError = console.error;
console.error = (...args: any[]) => {
    const message = args.join(' ');

    // Filter out repeated PostgreSQL connection closed errors
    if (message.includes('Error in PostgreSQL connection') &&
        message.includes('Closed')) {
        const now = Date.now();
        if (now - lastConnectionErrorLog > CONNECTION_ERROR_COOLDOWN) {
            console.warn('⚠️  Database connection issue detected. Database may be starting up or unavailable.');
            console.warn('   Check your active PostgreSQL instance status and security-group/network connectivity.');
            lastConnectionErrorLog = now;
        }
        return; // Don't log the error
    }

    // Log other errors normally
    originalError.apply(console, args);
};

// Handle disconnection on process termination
process.on('beforeExit', async () => {
    await prisma.$disconnect();
});

// Graceful shutdown
process.on('SIGINT', async () => {
    await prisma.$disconnect();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    await prisma.$disconnect();
    process.exit(0);
});

export default prisma;
