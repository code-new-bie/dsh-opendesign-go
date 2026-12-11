/** Account directory, model selection and reference specifications. */
import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import { catalogForConfig, catalogRowsOf, parseCatalog } from '../catalog.ts'
import type { OpenDesignConfig } from '../config-contract.ts'
import {
  MODEL_DEFAULTS,
  parseModelParams,
} from '../model-params.ts'
import { MODEL_CREDITS_URL, PLAN_CATALOG_DATE, subscriptionModelOf } from '../subscription-models.ts'
import { eligibleNativeModels, nativeDirectoryModels, selectedNativeModels, manualModelIds, toggleNativeModel } from '../provider-profile.ts'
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
 * Render model selection and reference specifications.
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
  const [pending, setPending] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'coding' | 'other' | 'image'>('all')
  const [showBlocked, setShowBlocked] = useState(true)
  const strictMode = config !== undefined && strictEntitlements(config)
  const livePolicy = config !== undefined && browserAccount(config)
  const allowedRows = eligibleNativeModels(config)
  const allowedIds=new Set(allowedRows.map(row=>row.id))
  const directoryIds=new Set(nativeDirectoryModels(config).map(row=>row.id))
  const selectedIds=new Set(selectedNativeModels(config).map(row=>row.id))
  const manualIds=new Set(manualModelIds(config))
  const enabledCount=selectedIds.size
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

  const toggle = (model: string): void => {
    if(!config)return
    setError(undefined)
    setNotice(undefined)
    const next=toggleNativeModel(config,model)
    if(!next){setError('至少保留一个模型；如需停止服务，请关闭顶部插件开关。');return}
    setPending(true)
    void form.mutate([
      {op:'set',path:['enabledModelsJson'],value:next.enabledModelsJson},
      {op:'set',path:['manualEnabledModelsJson'],value:next.manualEnabledModelsJson},
    ]).then(accepted=>{
      if(accepted===false)setError('宿主拒绝了这次修改')
      else setNotice(next.on?`已启用 ${model}`:`已停用 ${model}`)
    }).catch((reason:unknown)=>setError(String(reason))).finally(()=>setPending(false))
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
      actions={<><span className={styles.cap}>{rows.length} 个</span><Button disabled={!editable} onClick={refresh}>{livePolicy?'同步模型':'刷新模型'}</Button></>}
      description={catalog === undefined ? (mismatched ? '账号已切换，请刷新目录。' : '尚未获取模型目录。') : catalog.error ?? '增量同步目录与到期权益；全量核验请使用刷新权益。模型参数由 DSH 管理。'}
    >
      {Object.values(overrides).some(row=>row.protocol!==undefined)&&<div className={styles.editorFoot}><span className={styles.hint}>旧版本逐模型协议可能与原生单厂商协议冲突。</span><Button disabled={!editable} onClick={clearLegacyProtocols}>清除旧逐模型协议</Button></div>}
      {strictMode&&<p className={styles.hint}>默认启用套餐内模型。可手动启用非覆盖或待核实的文本模型，调用可能消耗钱包余额或被服务端拒绝。</p>}
      <p className={styles.hint}>倍率仅适用于 Coding Plan 额度，实际扣费以账户为准。<a href={MODEL_CREDITS_URL} target="_blank" rel="noreferrer noopener">官方倍率说明</a>（核对于 {PLAN_CATALOG_DATE}）</p>
      <div className={styles.searchRow}>
        <Field label="搜索模型"><Input value={query} onChange={setQuery} placeholder="名称或模型 ID" /></Field>
      </div>
      <div className={styles.editorFoot}>
        {([{id:'all',label:'全部'}, {id:'coding',label:'套餐内'}, {id:'other',label:livePolicy?'非覆盖 / 待核实':'其他文本'}, {id:'image',label:'图像'}] as const).map(item => <Button key={item.id} variant={filter === item.id ? 'primary' : 'ghost'} onClick={() => setFilter(item.id)}>{item.label}</Button>)}
      </div>
      {strictMode && <div className={styles.filterSummary}><span className={styles.cap}>已覆盖或手动启用 {allowedRows.length} 个</span><Button onClick={() => setShowBlocked(!showBlocked)}>{showBlocked ? '仅显示覆盖或已手动启用模型' : '显示完整目录'}</Button></div>}
      <span className={styles.cap}>已选 {enabledCount} 个 · 当前显示 {shownRows.length} 个</span>
      {shownRows.length === 0 && rows.length > 0 && <p className={styles.hint}>当前筛选没有匹配模型。</p>}
      <div className={styles.list}>
        {shownRows.map((model) => {
          const base = Object.hasOwn(MODEL_DEFAULTS, model.id) ? MODEL_DEFAULTS[model.id] : undefined
          const context = model.metadata?.contextWindow ?? base?.contextWindow
          const max = model.metadata?.maxTokens ?? base?.maxTokens
          const undocumented = context===undefined || max===undefined
          const permitted = config!==undefined && permitsModel(config,model.id)
          const manual = manualIds.has(model.id)
          const selectable = directoryIds.has(model.id)
          const strict = config !== undefined && strictEntitlements(config)
          const on = selectedIds.has(model.id)
          const billing = subscriptionModelOf(model.id)
          const actualCoverage = coverageOf(catalog?.coverage, model.id)
          const cachedCoverage = catalog?.error !== undefined || catalog?.coverage?.retryIds?.includes(model.id) === true
          return (
            <div key={model.id} className={cx(styles.model, !on && styles.modelOff)}>
              <div className={styles.modelTop}>
                <div className={styles.modelMain}>
                  <Switch checked={on} disabled={!editable || !selectable || pending} onChange={() => { toggle(model.id) }} label={`在模型列表中${on ? '停用' : '启用'} ${model.name}${!permitted&&!on?'（可能额外扣费）':''}`} />
                  <div className={styles.modelText}>
                    <span className={styles.modelName}>{model.name}{model.metadata?.isDefault && ' · 网关默认'}</span>
                    <span className={styles.modelId}>{model.id}</span>
                    <span className={styles.modelId}>{model.imageGeneration ? '生图目录 · 不注入会话厂商' : strict ? (livePolicy ? actualCoverage === 'included' ? cachedCoverage ? '套餐覆盖 · 缓存' : '套餐覆盖' : actualCoverage === 'not-included' ? '非套餐覆盖' : '权益待核实' : permitted ? '套餐已确认' : '未通过确认') : '目录可见 · 权益未验证'}{manual ? ' · 手动启用' : on&&actualCoverage==='unknown'&&livePolicy ? ' · 保留上次选择' : ''}{billing.kind === 'coding' ? ` · Coding Plan 官方倍率 ${billing.multiplier}×` : billing.kind === 'unconfirmed' && !model.imageGeneration ? ' · Coding Plan 倍率未公布' : ''}</span>
                  </div>
                </div>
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
