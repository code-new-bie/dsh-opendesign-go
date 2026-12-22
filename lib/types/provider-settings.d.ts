import type { NativeProviderProfile } from './provider-profile.ts';
type Row = Record<string, unknown>;
type Descriptor = {
    ns: string;
    revision: number;
    value?: unknown;
    user?: unknown;
    base?: unknown;
};
export interface NativeSettings {
    readonly writable?: boolean;
    describe(): readonly Descriptor[];
    mutate(ns: string, ops: readonly ({
        op: 'set';
        path: string[];
        value: unknown;
    } | {
        op: 'unset';
        path: string[];
    })[], revision: number): Promise<void>;
}
export interface NativeDirectoryEntry {
    provider: string;
    settingsNs: string;
    settingsPath: readonly string[];
}
/** Retain native tuning for models that remain authorized. Provider identity, endpoint,
 * runtime credential, workspace header and model membership are subscription-owned.
 * New models get the discovered defaults; existing user edits stay in the native row.
 */
export declare function mergeNativeProfile(previous: Row | undefined, profile: NativeProviderProfile): Row;
/** Compare-and-set one reserved provider path, never the entire providers dictionary.
 * The host validates and hot-applies the change. The inherited layer is not ours.
 */
export declare function syncNativeSettings(settings: NativeSettings, directory: readonly NativeDirectoryEntry[], desired: NativeProviderProfile | undefined, current: () => boolean): Promise<string | undefined>;
export {};
