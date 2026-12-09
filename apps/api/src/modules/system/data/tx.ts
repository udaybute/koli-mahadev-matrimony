import type { Prisma } from '../../../generated/prisma/client.js';

/** A Prisma transaction handle. Services pass it so a state change and its outbox row commit together. */
export type TxClient = Prisma.TransactionClient;
