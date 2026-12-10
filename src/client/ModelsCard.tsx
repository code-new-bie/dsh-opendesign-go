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
import { PROTOCOL_IDS, PROTOCOL_LABELS } from '../config-contract.ts'
import type { ModelProtocol } from '../model-params.ts'
import { isModelProtocol, protocolForModel } from '../model-params.ts'
import {
  paramsOf,
  MAX_CONTEXT_WINDOW,
  MAX_MAX_TOKENS,
  MIN_CONTEXT_WINDOW,
  MIN_MAX_TOKENS,
  MODEL_DEFAULTS,
  isModelEnabled,
  parseEnabledModels,
  parseModelParams,
} from '../model-params.ts'
import { subscriptionModelOf } from '../subscription-models.ts'
import { permitsModel, strictEntitlements } from '../entitlement.ts'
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
  const allowedRows = rows.filter(row => config !== undefined && permitsModel(config, row.id))
  const enabledCount = allowedRows.filter(row => isModelEnabled(row.id,enabled)).length
  const shownRows = rows.filter(row => {
    if (strictMode && !showBlocked && !allowedRows.includes(row)) return false
    const needle = query.trim().toLowerCase()
    if (needle && !`${row.name} ${row.id}`.toLowerCase().includes(needle)) return false
    if (filter === 'image') return row.imageGeneration === true
    if (filter === 'coding') return livePolicy ? coverageOf(catalog?.coverage,row.id) === 'included' : subscriptionModelOf(row.id).kind === 'coding'
    if (filter === 'other') return row.imageGeneration !== true && (livePolicy ? coverageOf(catalog?.coverage,row.id) !== 'included' : subscriptionModelOf(row.id).kind !== 'coding')
    return true
  })
  const [editing, setEditing] = useState<string | undefined>(undefined)
  const [draftContext, setDraftContext] = useState('')
  const [draftMax, setDraftMax] = useState('')
  const [draftProtocol, setDraftProtocol] = useState<ModelProtocol | ''>('')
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
    if (next.length === 0) { setError('至少保留一个模型；如需停止服务，请关闭顶部插件开关。'); return }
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

  /** Persist one model's overrides, or clear them when both are blank. */
  const save = (model: string): void => {
    setError(undefined)
    setNotice(undefined)
    const context = draftContext.trim()
    const max = draftMax.trim()
    const entry: { contextWindow?: number, maxTokens?: number, protocol?: ModelProtocol } = {}
    if (draftProtocol !== '') entry.protocol = draftProtocol
    if (context.length > 0) {
      const parsed = Number(context)
      if (!Number.isInteger(parsed) || parsed < MIN_CONTEXT_WINDOW || parsed > MAX_CONTEXT_WINDOW) {
        setError(`上下文窗口需为 ${MIN_CONTEXT_WINDOW}–${MAX_CONTEXT_WINDOW} 之间的整数`)
        return
      }
      entry.contextWindow = parsed
    }
    if (max.length > 0) {
      const parsed = Number(max)
      if (!Number.isInteger(parsed) || parsed < MIN_MAX_TOKENS || parsed > MAX_MAX_TOKENS) {
        setError(`输出上限需为 ${MIN_MAX_TOKENS}–${MAX_MAX_TOKENS} 之间的整数`)
        return
      }
      entry.maxTokens = parsed
    }
    const next = { ...overrides }
    if (entry.contextWindow === undefined && entry.maxTokens === undefined && entry.protocol === undefined) delete next[model]
    else next[model] = entry
    void form.mutate([{ op: 'set', path: ['modelParamsJson'], value: JSON.stringify(next) }])
      .then((accepted) => {
        if (accepted === false) {
          setError('宿主拒绝了这次修改')
          return
        }
        setEditing(undefined)
        setNotice(entry.contextWindow === undefined && entry.maxTokens === undefined && entry.protocol === undefined
          ? `已恢复 ${model} 的默认参数`
          : `已保存 ${model} 的参数`)
      })
      .catch((reason: unknown) => { setError(String(reason)) })
  }

  return (
    <Card
      title="模型管理"
      actions={<><span className={styles.cap}>{rows.length} 个</span><Button disabled={!editable} onClick={refresh}>刷新模型</Button></>}
      description={catalog === undefined ? (mismatched ? '账号已切换，请刷新目录。' : '尚未获取模型目录。') : catalog.error ?? '模型开关控制会话选择器，套餐规则同时约束实际请求。'}
    >
      <div className={styles.searchRow}>
        <Field label="搜索模型"><Input value={query} onChange={setQuery} placeholder="名称或模型 ID" /></Field>
      </div>
      <div className={styles.editorFoot}>
        {([{id:'all',label:'全部'}, {id:'coding',label:'套餐内'}, {id:'other',label:'其他文本'}, {id:'image',label:'图像'}] as const).map(item => <Button key={item.id} variant={filter === item.id ? 'primary' : 'ghost'} onClick={() => setFilter(item.id)}>{item.label}</Button>)}
      </div>
      {strictMode && <div className={styles.filterSummary}><span className={styles.cap}>套餐覆盖 {allowedRows.length} / {rows.length}</span><Button onClick={() => setShowBlocked(!showBlocked)}>{showBlocked ? '隐藏未开放模型' : '查看未开放模型'}</Button></div>}
      <span className={styles.cap}>已启用 {enabledCount} · 当前显示 {shownRows.length}</span>
      {shownRows.length === 0 && rows.length > 0 && <p className={styles.hint}>当前筛选没有匹配模型。</p>}
      <div className={styles.list}>
        {shownRows.map((model) => {
          const base = Object.hasOwn(MODEL_DEFAULTS, model.id) ? MODEL_DEFAULTS[model.id] : undefined
          // A model the gateway grants but this build has no documentation for:
          // its numbers below are estimates, and the row says so.
          const undocumented = base === undefined
          // Shown numbers follow the same fallback the request path uses, so the
          // page cannot claim "unknown" for a model that is actually callable
          // with the generic defaults.
          const effective = paramsOf(model.id, undefined, model.metadata)
          const override = overrides[model.id]
          const resolved = paramsOf(model.id, overrides, model.metadata)
          const context = resolved.contextWindow
          const max = resolved.maxTokens
          const isEditing = editing === model.id
          const permitted = config !== undefined && permitsModel(config, model.id)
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
                    <span className={styles.modelId}>{strict ? (livePolicy ? actualCoverage === 'included' ? cachedCoverage ? '套餐覆盖 · 缓存' : '套餐覆盖' : actualCoverage === 'not-included' ? '非套餐覆盖 · 已拦截' : '权益待核实 · 已拦截' : permitted ? '套餐已确认' : '未通过确认 · 已拦截') : '目录可见 · 权益未验证'}{billing.kind === 'coding' ? ` · 参考倍率 ${billing.multiplier}×` : ''}</span>
                  </div>
                </div>
                {/* A generation model has no context window, no max_tokens and
                    no parameter editor, so the whole side column is absent
                    rather than showing a row of placeholders. */}
                {model.imageGeneration !== true && (
                  <div className={styles.modelSide}>
                    <span className={styles.modelMeta}>
                      窗口 {context === undefined ? '未知' : tokens(context)}
                      {' · '}输出 {max === undefined ? '未知' : tokens(max)}
                      {override?.protocol !== undefined && <span className={styles.protocolTag}>{PROTOCOL_LABELS[protocolForModel(config?.protocol ?? 'chat',override,model.metadata)]}</span>}
                      {override !== undefined && <span className={styles.edited}>（已改）</span>}
                      {undocumented && <span className={styles.generic}>{model.metadata ? '参考参数' : '参数未收录 · 通用默认值'}</span>}
                    </span>
                    <Button
                      disabled={!editable}
                      onClick={() => {
                        if (isEditing) {
                          setEditing(undefined)
                          return
                        }
                        // Prefill the effective value so the box shows what is
                        // actually in use; leaving the fallback in the
                        // placeholder made an empty box look like "unset" even
                        // when a default applied.
                        setDraftContext(String(override?.contextWindow ?? effective.contextWindow))
                        setDraftMax(String(override?.maxTokens ?? effective.maxTokens))
                        setDraftProtocol(override?.protocol ?? '')
                        setError(undefined)
                        setNotice(undefined)
                        setEditing(model.id)
                      }}
                    >
                      {isEditing ? '收起' : '参数'}
                    </Button>
                  </div>
                )}
              </div>

              {model.imageGeneration !== true && undocumented && isEditing && (
                <p className={styles.hint}>
                  插件未收录该模型的已验证规格。{model.metadata ? '优先采用网关声明，缺失字段使用通用默认值。' : '上面是通用默认值（上下文 1M、输出 128K；未知思考等级不猜测）。'}
                  请按厂商文档核对后点「改参数」修改。
                </p>
              )}
              {model.imageGeneration !== true && isEditing && (
                <div className={styles.editor}>
                  <span className={styles.hint}>网关声明：窗口 {model.metadata?.contextWindow ? tokens(model.metadata.contextWindow) : "未提供"} · 输入预算 {model.metadata?.contextBudget ? tokens(model.metadata.contextBudget) : "未提供"} · 输出预算 {model.metadata?.maxTokens ? tokens(model.metadata.maxTokens) : "未提供"}。与插件实际参数可能不同。</span>
                  <div className={styles.editorFoot}>
                    <span className={styles.cap}>总窗口档位</span>
                    {Array.from(new Set([Math.floor(effective.contextWindow / 4), Math.floor(effective.contextWindow / 2), effective.contextWindow])).filter(n => n >= MIN_CONTEXT_WINDOW).map(n => <Button key={n} variant={draftContext === String(n) ? 'primary' : 'ghost'} onClick={() => setDraftContext(String(n))}>{tokens(n)}</Button>)}
                  </div>
                  <Field label="接口协议">
                    <select className={styles.protocolSelect} value={draftProtocol} onChange={event=>{const next=event.currentTarget.value;if(next===''||isModelProtocol(next))setDraftProtocol(next)}}>
                      <option value="">继承全局设置（{PROTOCOL_LABELS[config?.protocol ?? 'chat']}）</option>
                      <option value="auto">自动匹配（有网关声明时优先）</option>
                      {PROTOCOL_IDS.map(id=><option key={id} value={id}>{PROTOCOL_LABELS[id]}</option>)}
                    </select>
                  </Field>
                  <div className={styles.editorRow}>
                    <Field label="上下文窗口">
                      <Input
                        type="number"
                        value={draftContext}
                        placeholder={String(effective.contextWindow)}
                        onChange={setDraftContext}
                      />
                    </Field>
                    <Field label="输出上限 max_tokens">
                      <Input
                        type="number"
                        value={draftMax}
                        placeholder={String(effective.maxTokens)}
                        onChange={setDraftMax}
                      />
                    </Field>
                  </div>
                  <div className={styles.editorFoot}>
                    <Button variant="primary" onClick={() => { save(model.id) }}>保存</Button>
                    <span className={styles.cap}>数值留空恢复默认；协议选择继承全局</span>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {error !== undefined && <p className={styles.error}>{error}</p>}
      {notice !== undefined && <p className={styles.notice}>{notice}</p>}
    </Card>
  )
}
