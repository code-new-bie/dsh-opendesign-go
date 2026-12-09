import { useSyncExternalStore } from 'react'
import type { ReactElement } from 'react'
import type { OpenDesignSectionInjected } from './Section.tsx'
import { AccountsCard } from './AccountsCard.tsx'
import { ModelsCard } from './ModelsCard.tsx'
import { EntitlementCard } from './EntitlementCard.tsx'
import { Card, Switch } from './ui/primitives.tsx'
import tokens from './ui/tokens.module.css'
import styles from './Section.module.css'

/** A second surface for the same config form, not a second provider or settings store. */
export function NativeModelsPanel({ form, execute, channelState }: Pick<OpenDesignSectionInjected, 'form' | 'execute' | 'channelState'>): ReactElement {
  const snapshot = useSyncExternalStore(
    listener => form.subscribe(listener),
    () => form.getSnapshot(),
    () => form.getSnapshot(),
  )
  const config = snapshot.value
  const editable = snapshot.status === 'ready' && snapshot.writable
  return (
    <div className={`${tokens.scope} ${styles.page}`}>
      <Card title="OpenDesign Go" description="OpenDesign 订阅管理 · 与独立设置页共享同一配置"
        actions={<Switch checked={config?.enabled ?? true} disabled={!editable} label="启用 OpenDesign Go" onChange={value => { void form.set('enabled', value) }} />} />
      <AccountsCard form={form} config={config} editable={editable} execute={execute} channelState={channelState} />
      <EntitlementCard form={form} config={config} editable={editable} />
      <ModelsCard form={form} config={config} editable={editable} />
    </div>
  )
}
