import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma = globalForPrisma.prisma || new PrismaClient();

// Always register the client globally: in development this prevents duplicate
// clients across hot reloads, and in the packaged Electron app the shutdown
// sequence (electron/shutdown.js) reads globalThis.prisma to seal open
// sessions and disconnect before the final WAL checkpoint.
globalForPrisma.prisma = prisma;
