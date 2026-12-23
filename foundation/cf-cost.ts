// The ONE Cloudflare price table (COST-BOUNDED-1216, BILL-CAP-1221). Every number was read from the page named beside it on
// CF_PRICES_CHECKED; change a price only after reading that page again, and move the date. Workers Paid plan, list prices, the
// account-wide amounts included each billing period. The $5 plan fee is not usage and is not in the table.
// Readers: the OS brain cost meter and footprint watcher (os/cloud/brain), and the cost-per-plan test (cf-cost.test.ts).

export interface CfPrice {
  /** USD charged per `per` units above `included` */
  usd: number;
  per: number;
  included: number;
  unit: string;
  source: string;
}

export const CF_PRICES_CHECKED = '2026-12-22';

const WORKERS = 'https://developers.cloudflare.com/workers/platform/pricing/';
const DO = 'https://developers.cloudflare.com/durable-objects/platform/pricing/';
const KV = 'https://developers.cloudflare.com/kv/platform/pricing/';
const R2 = 'https://developers.cloudflare.com/r2/pricing/';
const QUEUES = 'https://developers.cloudflare.com/queues/platform/pricing/';
const CONTAINERS = 'https://developers.cloudflare.com/containers/pricing/';
const M = 1_000_000;

export const CF_PRICES = {
  workerRequests: { usd: 0.3, per: M, included: 10 * M, unit: 'requests', source: WORKERS },
  workerCpuMs: { usd: 0.02, per: M, included: 30 * M, unit: 'CPU ms', source: WORKERS },
  doRequests: { usd: 0.15, per: M, included: M, unit: 'requests', source: DO },
  doDurationGbSec: { usd: 12.5, per: M, included: 400_000, unit: 'GB-s', source: DO },
  doRowsWritten: { usd: 1, per: M, included: 50 * M, unit: 'rows', source: DO },
  d1RowsRead: { usd: 0.001, per: M, included: 25_000 * M, unit: 'rows', source: WORKERS },
  d1RowsWritten: { usd: 1, per: M, included: 50 * M, unit: 'rows', source: WORKERS },
  d1StorageGb: { usd: 0.75, per: 1, included: 5, unit: 'GB-month', source: WORKERS },
  kvReads: { usd: 0.5, per: M, included: 10 * M, unit: 'keys', source: KV },
  kvWrites: { usd: 5, per: M, included: M, unit: 'keys', source: KV },
  kvDeletes: { usd: 5, per: M, included: M, unit: 'keys', source: KV },
  kvLists: { usd: 5, per: M, included: M, unit: 'requests', source: KV },
  r2ClassA: { usd: 4.5, per: M, included: M, unit: 'operations', source: R2 },
  r2ClassB: { usd: 0.36, per: M, included: 10 * M, unit: 'operations', source: R2 },
  r2StorageGb: { usd: 0.015, per: 1, included: 10, unit: 'GB-month', source: R2 },
  queueOps: { usd: 0.4, per: M, included: M, unit: 'operations', source: QUEUES },
  aiNeurons: { usd: 0.011, per: 1000, included: 0, unit: 'neurons (10,000 free a day)', source: 'https://developers.cloudflare.com/workers-ai/platform/pricing/' },
  containerVcpuSec: { usd: 0.00002, per: 1, included: 375 * 60, unit: 'vCPU-s', source: CONTAINERS },
  containerMemoryGibSec: { usd: 0.0000025, per: 1, included: 25 * 3600, unit: 'GiB-s', source: CONTAINERS },
  containerDiskGbSec: { usd: 0.00000007, per: 1, included: 200 * 3600, unit: 'GB-s', source: CONTAINERS },
} as const satisfies Record<string, CfPrice>;

export type CfMeter = keyof typeof CF_PRICES;

/** R2 Standard storage goes to this price for existing subscriptions on 2027-03-15 (the R2 pricing page). The plan test uses it. */
export const R2_STORAGE_USD_FROM_2027_03_15 = 0.0185;

/** R2 actions billed as Class A / free (the R2 pricing page); everything else is Class B. */
export const R2_CLASS_A: readonly string[] = ['ListBuckets', 'PutBucket', 'ListObjects', 'PutObject', 'CopyObject', 'CompleteMultipartUpload', 'CreateMultipartUpload', 'LifecycleStorageTierTransition', 'ListMultipartUploads', 'UploadPart', 'UploadPartCopy', 'ListParts', 'PutBucketEncryption', 'PutBucketCors', 'PutBucketLifecycleConfiguration'];
export const R2_FREE: readonly string[] = ['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload'];

/** USD for `used` units of a meter in one billing period, after the included amount. */
export function overageUsd(meter: CfMeter, used: number): number {
  const p = CF_PRICES[meter];
  return (Math.max(0, used - p.included) / p.per) * p.usd;
}

/**
 * Worst-case monthly platform cost of ONE store at its plan's storage cap, at list price (no included amount left, the next R2
 * price). null = the plan has no storage cap, so the cost has no ceiling. Storage is the only per-store cost driver with a plan cap
 * in bytes: requests, CPU and database rows are not capped per store, so this is NOT the whole cost of a store.
 */
export function planStorageCostUsd(maxStorageMb: number | null): number | null {
  return maxStorageMb === null ? null : (maxStorageMb / 1024) * R2_STORAGE_USD_FROM_2027_03_15;
}
