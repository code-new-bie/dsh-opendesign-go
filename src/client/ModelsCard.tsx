/**
 * Model list with editable request parameters.
 *
 * Every row shows the parameters the gateway reports and lets a user replace
 * them. Defaults are shown as placeholders rather than forced into the config,
 * so an untouched model keeps tracking the gateway: if the published window
 * changes, the page follows it without anyone re-saving.
 *
 * The parameters are not cosmetic. `contextWindow` drives truncation warnings
 * and `maxTokens` becomes the request's `max_tokens`, so a wrong number changes
 * behaviour — which is why an out-of-range edit is refused instead of clamped
 * silently.
 *
 * @module dsh-opendesign-go/client/ModelsCard
 */
import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import { catalogForConfig, catalogRowsOf, parseCatalog } from '../catalog.ts'
import type { OpenDesignConfig } from '../config-contract.ts'
import {
  MODEL_DEFAULTS,
  isModelEnabled,
  parseEnabledModels,
  parseModelParams,
} from '../model-params.ts'
import { MODEL_CREDITS_URL, PLAN_CATALOG_DATE, subscriptionModelOf } from '../subscription-models.ts'
import { eligibleNativeModels } from '../provider-profile.ts'
import { strictEntitlements } from '../entitlement.ts'
import { browserAccount } from '../browser-account.ts'
import { coverageOf } from '../model-coverage.ts'
import { Button, Card, Field, Input, Switch, cx } from './ui/primitives.tsx'
import styles from './ModelsCard.module.css'

/** Compact token count, e.g. 1048000 → 1.05M. */
function tokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`
  return String(value)
}

/**
 * Render the model list with editable parameters.
 * @param props - config form and current configuration.
 * @returns the card.
 */
export function ModelsCard({ form, config, editable }: {
  readonly form: ConfigForm<OpenDesignConfig>
  readonly config: OpenDesignConfig | undefined
  readonly editable: boolean
}): ReactElement {
  const overrides = useMemo(
    () => parseModelParams(config?.modelParamsJson),
    [config?.modelParamsJson],
  )
  // Hide unscoped or foreign cached lists rather than displaying seed models.
  const catalog = catalogForConfig(config)
  const rows = catalog === undefined ? [] : catalogRowsOf(catalog)
  const mismatched = catalog === undefined && parseCatalog(config?.catalogJson) !== undefined
  const refresh = (): void => {
    void form.mutate([{ op: 'set', path: ['refreshNonce'], value: 'models:'+Date.now() }])
      .then(accepted => { if (accepted === false) setError('宿主拒绝了刷新请求') })
      .catch((reason: unknown) => setError(String(reason)))
  }
  const stored = useMemo(() => parseEnabledModels(config?.enabledModelsJson), [config?.enabledModelsJson])
  // Overlay shown while a write is in flight.
  //
  // It is released only when the Host reports the write settled, never on a
  // timer: a timeout fires while the round-trip is still open, which repaints the
  // old state and reads as the checkbox undoing itself. `pending === undefined`
  // means the stored value is the truth.
  const [pending, setPending] = useState<readonly string[] | undefined>(undefined)
  const enabled = pending ?? stored
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'coding' | 'other' | 'image'>('all')
  const [showBlocked, setShowBlocked] = useState(false)
  const strictMode = config !== undefined && strictEntitlements(config)
  const livePolicy = config !== undefined && browserAccount(config)
  const allowedRows = eligibleNativeModels(config)
  const allowedIds=new Set(allowedRows.map(row=>row.id))
  const enabledCount = allowedRows.filter(row => isModelEnabled(row.id,enabled)).length
  const shownRows = rows.filter(row => {
    if (strictMode && !showBlocked && filter!=='other' && filter!=='image' && !allowedIds.has(row.id)) return false
    const needle = query.trim().toLowerCase()
    if (needle && !`${row.name} ${row.id}`.toLowerCase().includes(needle)) return false
    if (filter === 'image') return row.imageGeneration === true
    if (filter === 'coding') return livePolicy ? coverageOf(catalog?.coverage,row.id) === 'included' : subscriptionModelOf(row.id).kind === 'coding'
    if (filter === 'other') return row.imageGeneration !== true && (livePolicy ? coverageOf(catalog?.coverage,row.id) !== 'included' : subscriptionModelOf(row.id).kind !== 'coding')
    return true
  })
  const [error, setError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)

  /**
   * Turn one model on or off in the picker.
   *
   * The stored list is materialized on first toggle: an empty field means "all",
   * so flipping one model off has to write every other id explicitly, or the
   * empty-means-all rule would turn the change into a no-op.
   */
  const toggle = (model: string): void => {
    setError(undefined)
    setNotice(undefined)
    const current = enabled.length === 0
      ? rows.map((row) => row.id)
      : [...enabled]
    const next = current.includes(model)
      ? current.filter((id) => id !== model)
      : [...current, model]
    // Writing the full catalog back means "all enabled" again; store empty so a
    // future model added to the seed is picked up without re-saving.
    if (!allowedRows.some(row=>next.includes(row.id))) { setError('至少保留一个模型；如需停止服务，请关闭顶部插件开关。'); return }
    const allOn = rows.every(row => next.includes(row.id))
    // Paint first: a checkbox that stays still while the write is in flight
    // reads as a broken control even when the write succeeds.
    setPending(next)
    void form.mutate([{ op: 'set', path: ['enabledModelsJson'], value: allOn ? '' : JSON.stringify(next) }])
      .then((accepted) => {
        // The overlay is dropped only here. On success the stored value already
        // says the same thing, so the swap is invisible; on refusal the stored
        // value is what the user must see, so it is released too.
        setPending(undefined)
        if (accepted === false) {
          setError('宿主拒绝了这次修改')
          return
        }
        setNotice(next.includes(model) ? `已启用 ${model}` : `已停用 ${model}`)
      })
      .catch((reason: unknown) => {
        setPending(undefined)
        setError(String(reason))
      })
  }

  /** One-time migration for legacy per-model wire protocol overrides.
   * Numeric overrides remain available for the first native profile import.
   */
  const clearLegacyProtocols = ():void => {
    const next=Object.fromEntries(Object.entries(overrides).map(([id,{protocol:_protocol,...rest}])=>[id,rest] as const).filter(([,rest])=>Object.keys(rest).length>0))
    void form.set('modelParamsJson',JSON.stringify(next)).then(ok=>{
      if(ok===false)setError('宿主拒绝了协议迁移')
      else setNotice('旧逐模型协议已清除；首次配置使用厂商协议')
    }).catch((reason:unknown)=>setError(String(reason)))
  }

  return (
    <Card
      title="订阅模型"
      actions={<><span className={styles.cap}>{rows.length} 个</span><Button disabled={!editable} onClick={refresh}>{livePolicy?'同步模型与权益':'刷新模型'}</Button></>}
      description={catalog === undefined ? (mismatched ? '账号已切换，请刷新目录。' : '尚未获取模型目录。') : catalog.error ?? '启用的模型同步到 DSH 原生厂商。规格仅供参考，实际参数由 DSH 管理。'}
    >
      {Object.values(overrides).some(row=>row.protocol!==undefined)&&<div className={styles.editorFoot}><span className={styles.hint}>旧版本逐模型协议可能与原生单厂商协议冲突。</span><Button disabled={!editable} onClick={clearLegacyProtocols}>清除旧逐模型协议</Button></div>}
      <p className={styles.hint}>倍率仅适用于 Coding Plan 额度，实际扣费以账户为准。<a href={MODEL_CREDITS_URL} target="_blank" rel="noreferrer noopener">官方倍率说明</a>（核对于 {PLAN_CATALOG_DATE}）</p>
      <div className={styles.searchRow}>
        <Field label="搜索模型"><Input value={query} onChange={setQuery} placeholder="名称或模型 ID" /></Field>
      </div>
      <div className={styles.editorFoot}>
        {([{id:'all',label:'全部'}, {id:'coding',label:'套餐内'}, {id:'other',label:livePolicy?'非覆盖 / 待核实':'其他文本'}, {id:'image',label:'图像'}] as const).map(item => <Button key={item.id} variant={filter === item.id ? 'primary' : 'ghost'} onClick={() => setFilter(item.id)}>{item.label}</Button>)}
      </div>
      {strictMode && <div className={styles.filterSummary}><span className={styles.cap}>可注入文本模型 {allowedRows.length} 个</span><Button onClick={() => setShowBlocked(!showBlocked)}>{showBlocked ? '仅显示可注入模型' : '显示完整目录'}</Button></div>}
      <span className={styles.cap}>已选 {enabledCount} 个 · 当前显示 {shownRows.length} 个</span>
      {shownRows.length === 0 && rows.length > 0 && <p className={styles.hint}>当前筛选没有匹配模型。</p>}
      <div className={styles.list}>
        {shownRows.map((model) => {
          const base = Object.hasOwn(MODEL_DEFAULTS, model.id) ? MODEL_DEFAULTS[model.id] : undefined
          const context = model.metadata?.contextWindow ?? base?.contextWindow
          const max = model.metadata?.maxTokens ?? base?.maxTokens
          const undocumented = context===undefined || max===undefined
          const permitted = allowedIds.has(model.id)
          const strict = config !== undefined && strictEntitlements(config)
          const on = permitted && isModelEnabled(model.id, enabled)
          const billing = subscriptionModelOf(model.id)
          const actualCoverage = coverageOf(catalog?.coverage, model.id)
          const cachedCoverage = catalog?.error !== undefined || catalog?.coverage?.retryIds?.includes(model.id) === true
          return (
            <div key={model.id} className={cx(styles.model, !on && styles.modelOff)}>
              <div className={styles.modelTop}>
                <div className={styles.modelMain}>
                  <Switch checked={on} disabled={!editable || !permitted || pending !== undefined} onChange={() => { toggle(model.id) }} label={`在模型列表中${on ? '停用' : '启用'} ${model.name}`} />
                  <div className={styles.modelText}>
                    <span className={styles.modelName}>{model.name}{model.metadata?.isDefault && ' · 网关默认'}</span>
                    <span className={styles.modelId}>{model.id}</span>
                    <span className={styles.modelId}>{model.imageGeneration ? '生图目录 · 不注入会话厂商' : strict ? (livePolicy ? actualCoverage === 'included' ? cachedCoverage ? '套餐覆盖 · 缓存' : '套餐覆盖' : actualCoverage === 'not-included' ? '非套餐覆盖 · 不注入' : '权益待核实 · 暂不注入' : permitted ? '套餐已确认' : '未通过确认 · 不注入') : '目录可见 · 权益未验证'}{billing.kind === 'coding' ? ` · Coding Plan 官方倍率 ${billing.multiplier}×` : billing.kind === 'unconfirmed' && !model.imageGeneration ? ' · Coding Plan 倍率未公布' : ''}</span>
                  </div>
                </div>
                {/* A generation model has no context window, no max_tokens and
                    no parameter editor, so the whole side column is absent
                    rather than showing a row of placeholders. */}
                {model.imageGeneration !== true && (
                  <div className={styles.modelSide}>
                    <span className={styles.modelMeta}>
                      参考窗口 {context === undefined ? '未知' : tokens(context)}
                      {' · '}输出 {max === undefined ? '未知' : tokens(max)}
                      {undocumented && <span className={styles.generic}>参数未收录 · 由宿主决定</span>}
                    </span>
                  </div>
                )}
              </div>

            </div>
          )
        })}
      </div>

      {error !== undefined && <p className={styles.error}>{error}</p>}
      {notice !== undefined && <p className={styles.notice}>{notice}</p>}
    </Card>
  )
}
