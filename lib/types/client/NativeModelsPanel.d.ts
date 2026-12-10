import type { ReactElement } from 'react';
import type { OpenDesignSectionInjected } from './Section.tsx';
/** A second surface for the same config form, not a second provider or settings store. */
export declare function NativeModelsPanel({ form, execute, channelState }: Pick<OpenDesignSectionInjected, 'form' | 'execute' | 'channelState'>): ReactElement;
