/**
 * Local usage card: what this plugin's own calls cost, per model.
 *
 * It answers the question a user can act on — which model on which key is
 * spending what — and needs no credential, because the numbers come from the
 * token usage the adapter already received. The console's own quota is a
 * different question and stays out of scope.
 *
 * Every figure is labelled with what it is not: only the base price tier is
 * public, so a long-context request is undercounted, and a model without a
 * published price contributes tokens but no money.
 *
 * @module dsh-opendesign-go/client/UsageCard
 */
import type { ReactElement } from 'react'
import { useState } from 'react'
import type { UsageReport } from '../usage-ledger.ts'
import { totalInput } from '../usage-ledger.ts'
import { estimateCodingDebit } from '../subscription-models.ts'
import { Card, cx } from './ui/primitives.tsx'
import styles from './UsageCard.module.css'

/**
 * Format a token count compactly.
 * @param tokens - raw count.
 * @returns text such as `12.3k`.
 */
function tokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`
  return String(tokens)
}

/**
 * Format a dollar amount.
 * @param usd - amount.
 * @returns text with four decimals below a cent, so tiny costs stay visible.
 */
function money(usd: number): string {
  return usd >= 0.01 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(4)}`
}

/**
 * Render the local usage card.
 * @param props - the trailing-window report, or undefined while none exists.
 * @returns the card.
 */
export function UsageCard({ report }: { readonly report: UsageReport | undefined }): ReactElement {
  const [group,setGroup] = useState<'models'|'accounts'|'days'>('models')
  if (report === undefined || (report.calls === 0 && report.recovered === undefined)) {
    return (
      <Card
        title="本地用量"
        description="还没有通过本插件发出的请求。这里只统计经本插件路由的调用，其他 provider 与 OpenDesign 官方客户端的用量不计入。"
      />
    )
  }

  const input=totalInput(report), p=report.performance
  const attempts=(p?.successes??0)+(p?.failures??0)
  const metrics=[
    ['总 Token',tokens(input+report.outputTokens)],['请求次数',String(report.calls)],
    ['输入 Token',tokens(input)],['输出 Token',tokens(report.outputTokens)],
    ['缓存读取',tokens(report.cacheReadTokens)],['缓存写入',tokens(report.cacheWriteTokens)],
    ['缓存命中率',input>0?(report.cacheReadTokens/input*100).toFixed(1)+'%':'—'],
    ['平均 TPS',p&&p.decodeMs>0?(p.decodeTokens*1000/p.decodeMs).toFixed(1)+' tok/s':'—'],
    ['平均 TTFT',p&&p.ttftSamples>0?(p.ttftMs/p.ttftSamples/1000).toFixed(2)+' s':'—'],
    ['平均请求耗时',p&&p.latencySamples>0?(p.elapsedMs/p.latencySamples/1000).toFixed(2)+' s':'—'],
    ['成功率',p&&attempts>0?(p.successes/attempts*100).toFixed(1)+'%':'—'],
    ['API 等价成本',money(report.costUsd)],
  ] as const
  const rows=group==='models'?report.models.map(row=>({...row,key:row.model})):report[group]??[]
  const days=report.days??[]
  const peak=Math.max(1,...days.map(row=>totalInput(row)+row.outputTokens))
  return (
    <Card
      title="本地用量 · 近 30 天"
      description={report.unpricedCalls > 0 ? `本次有 ${report.unpricedCalls} 次请求未计入金额。` : undefined}
      actions={(
        <span className={styles.headCell}>
          {report.calls} 次请求 · 估算 {money(report.costUsd)}
        </span>
      )}
    >
      {report.recovered !== undefined && report.recovered.calls > 0 && (
        <div className={styles.recovered}>
          <span>
            另有 {report.recovered.calls} 次历史调用（{money(report.recovered.costUsd)}）未经过本插件，从会话日志补算。
          </span>
          <span>
            这些是插件做出来之前，用 DSH 自定义模型直连 OpenDesign 的消耗；
            缓存读 {Math.round(report.recovered.cacheReadTokens / 1000)}k token 已计入。
          </span>
        </div>
      )}

      <div className={styles.metrics}>{metrics.map(([label,value])=><div className={styles.metric} key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <p className={styles.foot}>输入含未缓存、缓存读取和写入。性能与成功率仅统计本版本记录的实际请求；取消不计入成功率，未返回用量的请求不估算成本。{report.missingUsageCalls?` ${report.missingUsageCalls} 次未报告用量。`:''}</p>
      {days.length>0 && <div className={styles.trend}><span>每日 Token · UTC</span><div className={styles.trendBars} aria-label="每日 Token 用量">{days.map(day=><div key={day.key} title={`${day.key}：${(totalInput(day)+day.outputTokens).toLocaleString()} Token`} className={styles.trendColumn}><div className={styles.trendBar} style={{height:`${(totalInput(day)+day.outputTokens)/peak*100}%`}}/></div>)}</div><div className={styles.trendLabels}><span>{days[0]?.key}</span><span>{days.at(-1)?.key}</span></div></div>}
      <div className={styles.filters} aria-label="用量分组">{(['models','accounts','days'] as const).map(key=><button type="button" key={key} aria-pressed={group===key} disabled={key!=='models'&&report[key]===undefined} onClick={()=>setGroup(key)}>{key==='models'?'模型':key==='accounts'?'账号':'日期 (UTC)'}</button>)}</div>
      <div className={styles.table}>
        <span className={styles.headCell}>{group==='models'?'模型':group==='accounts'?'账号引用':'日期 (UTC)'}</span>
        <span className={cx(styles.headCell, styles.num)}>输入 / 输出</span>
        <span className={cx(styles.headCell, styles.num)}>请求</span>
        <span className={cx(styles.headCell, styles.num)}>估算</span>

        {rows.map((row) => (
          <span key={row.key} style={{ display: 'contents' }}>
            <span className={cx(styles.cell, styles.model)} title={row.key}>{row.key}</span>
            <span className={cx(styles.cell, styles.num)}>
              {tokens(totalInput(row))} / {tokens(row.outputTokens)}
            </span>
            <span className={cx(styles.cell, styles.num)}>{row.calls}</span>
            <span className={cx(styles.cell, styles.num)}>
              {'unpricedCalls' in row && row.unpricedCalls === row.calls ? '未定价' : money(row.costUsd)}
            </span>
          </span>
        ))}
      </div>

      <p className={styles.foot}>以上为本插件本地统计，金额为 API 基础档估算，不是实际账单。</p>
      <details className={styles.foot}><summary>查看估算口径</summary>
        <p>已知 Coding Plan 参考倍率折算：{money(report.models.reduce((sum,row)=>sum+(estimateCodingDebit(row.model,row.costUsd)??0),0))}。未计活动倍率、旗舰额度及钱包消耗。</p>
        <p>超过阶梯阈值的请求可能被低估；未定价模型只计 token。实际扣费以 OpenDesign 控制台为准。</p>
      </details>
    </Card>
  )
}
