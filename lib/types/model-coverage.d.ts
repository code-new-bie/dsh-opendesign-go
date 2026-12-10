/** Browser-safe, credential-free snapshot of account-specific billing preflight. */
export type ModelCoverage = 'included' | 'not-included' | 'unknown';
export type CoverageStatus = 'complete' | 'partial' | 'invalid';
export interface CoverageSnapshot {
    /** Latest attempt, not the age of every model's authorization. */
    readonly checkedAt: string;
    readonly binding: string;
    readonly tier?: string;
    readonly models: Readonly<Record<string, ModelCoverage>>;
    readonly verifiedAt?: Readonly<Record<string, string>>;
    readonly retryIds?: readonly string[];
    readonly status?: CoverageStatus;
    readonly error?: string;
    readonly failures?: Readonly<Record<string, string>>;
}
export declare const COVERAGE_REFRESH_MS: number;
export declare const COVERAGE_MAX_AGE_MS: number;
export declare const COVERAGE_BACKOFF_MS: readonly [30000, 120000, 300000];
export declare function parseCoverage(value: unknown, ids: readonly string[]): CoverageSnapshot | undefined;
export declare function coverageTime(value: CoverageSnapshot | undefined, id: string): string | undefined;
export declare function coverageFresh(value: CoverageSnapshot | undefined, now?: number): value is CoverageSnapshot;
export declare function coverageOf(value: CoverageSnapshot | undefined, id: string, now?: number): ModelCoverage;
export declare function coverageDueIds(value: CoverageSnapshot | undefined, ids: readonly string[], binding: string, force?: boolean, now?: number): string[];
/** Failed attempts never extend the last successful per-model verification time. */
export declare function reuseCoverage(previous: CoverageSnapshot | undefined, ids: readonly string[], binding: string, now?: number): {
    models: Record<string, ModelCoverage>;
    verifiedAt: Record<string, string>;
    tier?: string;
};
/** Schema incompatibility should use the regular interval, not rapid retries. */
export declare function schemaOnlyFailures(snapshot: CoverageSnapshot | undefined): boolean;
export declare function retryDelay(attempt: number): number;
