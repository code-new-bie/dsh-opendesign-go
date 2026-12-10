/** Read device-authorized quota from the control plane, not legacy console sessions. */
import type { BrowserGrant } from './browser-grant.ts';
import type { UsageSnapshot } from './usage-contract.ts';
export declare function readBrowserQuota(grant: BrowserGrant | undefined, fetcher?: typeof fetch, verifiedModel?: string): Promise<UsageSnapshot>;
