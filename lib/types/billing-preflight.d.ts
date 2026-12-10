/** Read-only official control-plane queries. No inference, no reservation. */
import type { BrowserGrant } from './browser-grant.ts';
import type { CoverageSnapshot, ModelCoverage } from './model-coverage.ts';
/** Report only fixed field categories, never response values or credentials. */
export declare function preflightIssue(value: unknown, grant: Pick<BrowserGrant, 'workspaceId' | 'memberId'>, id: string): string;
export declare function parsePreflight(value: unknown, grant: Pick<BrowserGrant, 'workspaceId' | 'memberId'>, id: string): {
    coverage: ModelCoverage;
    tier?: string;
} | undefined;
export declare function readModelCoverage(grant: BrowserGrant, ids: readonly string[], signal: AbortSignal, fetcher?: typeof fetch, options?: {
    previous?: CoverageSnapshot | undefined;
    force?: boolean;
}): Promise<CoverageSnapshot>;
