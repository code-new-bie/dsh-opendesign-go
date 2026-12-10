import type { ReactElement } from 'react';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import type { OpenDesignConfig } from '../config-contract.ts';
import type { BrowserLoginCaller } from '../browser-login-contract.ts';
export declare function BrowserLoginCard({ form, config, editable, active, call }: {
    readonly form: ConfigForm<OpenDesignConfig>;
    readonly config: OpenDesignConfig | undefined;
    readonly editable: boolean;
    readonly active: boolean;
    readonly call?: BrowserLoginCaller | undefined;
}): ReactElement;
