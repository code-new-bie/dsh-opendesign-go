import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { OpenDesignConfig } from '../config-contract.ts'
import { catalogForConfig } from '../catalog.ts'
import { browserAccount } from '../browser-account.ts'
import { coverageOf, coverageFresh, coverageTime } from '../model-coverage.ts'
import { PLAN_CATALOG_DATE, PLAN_CATALOG_URL } from '../subscription-models.ts'
import { confirmedModels, entitlementScope, makePlanConfirmation, makeConfirmation, parseConfirmedIds, permitsModel, strictEntitlements } from '../entitlement.ts'
import { Button, Card, Hint, Input } from './ui/primitives.tsx'

/** Edit only the non-secret, operator-confirmed list. No model probe or paid request. */
export function EntitlementCard({ form, config, editable }: {
  readonly form: ConfigForm<OpenDesignConfig>
  readonly config: OpenDesignConfig | undefined
  readonly editable: boolean
}): ReactElement {
  const strict = config !== undefined && strictEntitlements(config)
  const confirmed = config === undefined ? undefined : confirmedModels(config)
  const scope = config === undefined ? undefined : entitlementScope(config)
  const catalog = catalogForConfig(config)
  const matched = config === undefined ? [] : (catalog?.ids ?? []).filter(id => permitsModel(config, id))
  const missing = confirmed?.ids.filter(id => !catalog?.ids.includes(id)) ?? []
  const textareaId = useId()
  const [draftScope, setDraftScope] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [workspaceDraft, setWorkspaceDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const write = (raw: string): void => {
    setBusy(true)
    setNotice('')
    void form.mutate([{ op: 'set', path: ['verifiedModelsJson'], value: raw }])
      .then(accepted => {
        if (accepted === false) { setNotice('宿主拒绝了修改'); return }
        setEditing(false)
        setNotice(raw === '' ? '已恢复网关目录模式' : '已保存模型筛选规则')
      })
      .catch((error: unknown) => setNotice(String(error)))
      .finally(() => setBusy(false))
  }
  const save = (): void => {
    if (config === undefined) return
    if (scope === undefined || scope !== draftScope) { setNotice('账号或工作空间已改变，请重新打开确认名单。'); return }
    const ids = parseConfirmedIds(draft)
    if (ids === undefined) { setNotice('请填写有效的模型 ID，每行一个或 JSON 字符串数组。'); return }
    const value = makeConfirmation(config, ids)
    if (value === undefined) { setNotice('请先为当前账号配置准确的工作空间 ID。'); return }
    write(JSON.stringify(value))
  }
  if (config !== undefined && browserAccount(config)) {
    const coverage = catalog?.coverage
    const ids = catalog?.ids ?? []
    const included = ids.filter(id => coverageOf(coverage,id) === 'included').length
    const excluded = ids.filter(id => coverageOf(coverage,id) === 'not-included').length
    const cachedCount = ids.filter(id => coverageOf(coverage,id) !== 'unknown' && coverage?.retryIds?.includes(id)).length
    const verified = ids.flatMap(id => { const time = coverageTime(coverage,id); return coverageOf(coverage,id) !== 'unknown' && time ? [time] : [] }).sort()
    return <Card title="真实套餐权益" description="仅开放当前套餐已核实覆盖的模型。" actions={<Button disabled={!editable || busy} onClick={() => { setBusy(true); setNotice(''); void form.set('refreshNonce','coverage:'+Date.now()).then(ok=>setNotice(ok===false?'宿主拒绝刷新':'已提交刷新请求')).catch(()=>setNotice('刷新请求失败')).finally(()=>setBusy(false)) }}>刷新权益</Button>}>
      <Hint>订阅档位：{coverageFresh(coverage) ? coverage.tier ?? '未确认' : '未确认'} · 套餐覆盖 {included} · 非覆盖 {excluded} · 未核实 {ids.length-included-excluded}</Hint>
      <Hint>自动刷新 30 分钟 · 缓存最长 24 小时</Hint>
      {coverage && <Hint>最近查询：{new Date(coverage.checkedAt).toLocaleString()} · {coverage.status === 'invalid' ? '已失效' : coverage.status === 'partial' ? '部分未核实' : '查询完成'}{cachedCount > 0 ? ' · 复用 '+cachedCount+' 个有效缓存' : ''}</Hint>}
      {notice && !coverage && <Hint>{notice}</Hint>}
      {cachedCount > 0 && verified[0] && <Hint>最早有效缓存：{new Date(verified[0]).toLocaleString()}</Hint>}
      {(catalog?.error || coverage?.error) && <Hint>{catalog?.error ?? coverage?.error}</Hint>}
      {coverage?.failures && Object.keys(coverage.failures).length>0 && <details><summary>查看未完成的核验（{Object.keys(coverage.failures).length}）</summary>{Object.entries(coverage.failures).map(([id,reason])=><Hint key={id}>{id} · {reason==='not-started'?'等待下一批':reason==='timeout'?'查询超时':reason==='network'?'网络异常':reason==='incompatible-response'?'接口响应不兼容':reason==='invalid-json'?'响应无法解析':reason.startsWith('schema-')?`接口字段不兼容 (${reason})`:reason}</Hint>)}</details>}
      {!coverageFresh(coverage) && <Hint>尚无有效权益，未核实模型不会发送请求。</Hint>}
      <Hint>套餐覆盖不等于免扣费；余额不足时服务端可能改用钱包。</Hint>
    </Card>
  }
  return (
    <Card title="套餐模型确认"
      description="选择当前实际订阅档位，按官网公布的名单自动与网关目录取交集；也可手动确认控制台模型。此处不会验证订阅购买状态。"
      actions={<Button disabled={!editable || busy || scope === undefined} onClick={() => {
        setDraftScope(scope)
        setDraft(confirmed?.ids.join('\n') ?? '')
        setEditing(!editing)
        setNotice('')
      }}>{editing ? '取消' : '填写确认名单'}</Button>}>
      <Hint>{strict ? '严格模式：仅允许确认名单与当前账号成功获取的网关目录交集；不自动切换其他账号。' : '网关目录模式：目录可见不代表套餐内或免费可用。'}</Hint>
      <Hint>官方名单版本：{PLAN_CATALOG_DATE} · <a href={PLAN_CATALOG_URL} target="_blank" rel="noreferrer">查看套餐</a>。请按真实订阅选择；不会自动升级或充值。</Hint>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {(['go', 'plus', 'pro', 'max'] as const).map(tier => (
          <Button key={tier} variant={confirmed?.tier === tier ? 'primary' : 'ghost'} disabled={!editable || busy || config === undefined} onClick={() => {
            if (config !== undefined) write(JSON.stringify(makePlanConfirmation(config, tier)))
          }}>{tier === 'go' ? 'Go' : `Go ${tier[0]?.toUpperCase()}${tier.slice(1)}`}</Button>
        ))}
      </div>
      {scope === undefined && <>
        <Hint>官网套餐筛选无需填写工作空间 ID；若要手动确认控制台名单，请先填写工作空间 ID。</Hint>
        <Input value={workspaceDraft} onChange={setWorkspaceDraft} placeholder="工作空间 ID" />
        <Button disabled={!editable || busy || !workspaceDraft.trim()} onClick={() => {
          if (config === undefined) return
          const workspace = workspaceDraft.trim()
          const selected = config.accounts?.find(a => a.apiKeyEnv === config.apiKeyEnv)
          const ops = selected === undefined
            ? [{ op: 'set' as const, path: ['workspaceId'], value: workspace }]
            : [{ op: 'set' as const, path: ['accounts'], value: config.accounts?.map(a => {
                const id = a.apiKeyEnv === config.apiKeyEnv ? workspace : a.workspaceId
                return { id: a.id, name: a.name, apiKeyEnv: a.apiKeyEnv, ...(id === undefined ? {} : { workspaceId: id }) }
              }) ?? [] }]
          setBusy(true)
          void form.mutate(ops).then(accepted => setNotice(accepted === false ? '宿主拒绝工作空间修改' : '已保存工作空间 ID')).catch((error: unknown) => setNotice(String(error))).finally(() => setBusy(false))
        }}>保存工作空间</Button>
      </>}
      {strict && confirmed === undefined && <Hint>当前账号或工作空间尚未确认，已阻止所有推理调用。请重新确认。</Hint>}
      {strict && confirmed !== undefined && <Hint>已确认 {confirmed.ids.length} 个 · 当前允许 {matched.length} 个 · 确认时间 {confirmed.confirmedAt}</Hint>}
      {missing.length > 0 && <Hint>确认名单中未出现在当前网关目录：{missing.join('、')}</Hint>}
      {editing && (
        <>
          <label htmlFor={textareaId}>控制台模型 ID（每行一个，或 JSON 数组）</label>
          <textarea id={textareaId} rows={6} value={draft} onChange={event => setDraft(event.target.value)}
            disabled={!editable || busy} style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', resize: 'vertical', color: 'inherit', background: 'transparent' }} />
          <Button variant="primary" disabled={!editable || busy || scope === undefined} onClick={save}>保存并启用严格模式</Button>
        </>
      )}
      {strict && <Button disabled={!editable || busy} onClick={() => write('')}>关闭严格模式（恢复目录模式）</Button>}
      {notice && <Hint>{notice}</Hint>}
    </Card>
  )
}
