import type { ReactElement } from 'react';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import type { OpenDesignConfig } from '../config-contract.ts';
/** Edit only the non-secret, operator-confirmed list. No model probe or paid request. */
export declare function EntitlementCard({ form, config, editable }: {
    readonly form: ConfigForm<OpenDesignConfig>;
    readonly config: OpenDesignConfig | undefined;
    readonly editable: boolean;
}): ReactElement;
