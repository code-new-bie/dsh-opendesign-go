import type { TypertContribution } from '@deepseek-ai/dsh-typert-registry'
import { BROWSER_REMOTE } from './browser-remote.ts'
export const TYPERT: TypertContribution = {
  package: BROWSER_REMOTE.package, face: 'host', schemas: [],
  model: { services: [], events: [], objects: [] }, invocations: BROWSER_REMOTE.descriptors,
}
