# 订阅额度与用量（v0.1.39）

插件仅展示 OpenDesign 官方账户返回的额度窗口、钱包和读取状态。Token、缓存、TPS、TTFT 等通用统计使用 DSH 原生能力，不再独立记账、扫描会话日志、估算请求费用或对账。历史账本不主动删除，但不再作为当前统计来源。

只展示实际返回的窗口；套餐没有五小时限制时不补造。金额折算使用对应额度来源能够确认的 credits 汇率；缺少可靠读数时不编造数字。套餐覆盖、钱包余额、请求是否可用与实际扣费不能相互推断。

[官方模型额度说明](https://open-design.ai/zh/model-credits/) 的 Coding Plan 常规倍率（2026-12-10 核对）只用于模型列表展示。详细 15 个模型倍率见 [模型与参数](models.md#coding-plan-官方常规倍率)，不套用历史优惠、不推算真实余额。实际计费以 OpenDesign 控制台为准。

## 额度读取

### 浏览器账号：设备授权（推荐）

自动使用当前授权的 controlKey，核对 `workspaces/current` 中的工作空间与成员，再读取 `workspaces/{id}/billing/preflight`。汇总端点已经绑定已核验工作空间，允许省略重复的身份字段，但明确身份冲突仍拒绝。套餐窗口及个人钱包独立归一化；保留可确认的负余额。汇总端点缺少窗口时，可使用同一授权已核实的套餐模型调用带 `modelId` 的只读 preflight；不发送推理探测请求。个人工作空间另尝试 `billing/summary`，团队或身份类型未知时不显示猜测的钱包余额。缺少汇率时不折算美元。单次请求最多 15 秒，整次额度读取最多 35 秒。明确鉴权拒绝时不把旧额度当成当前结果。v0.1.39 用户桌面截图已确认浏览器账号额度正常展示；不同账号与窗口结构仍需实测。

### 手动账号通道一：`vela`

勾选「使用本机 OpenDesign 的登录凭证读取额度」后启用。插件不存任何凭据，直接复用桌面端的登录态。

查找顺序（`src/vela-locate.ts`）：

1. 环境变量 `OPENDESIGN_VELA_PATH` 指向的路径（存在即用）；
2. 官方安装目录：

   | 平台 | 路径 |
   | --- | --- |
   | Windows | `%LOCALAPPDATA%\Programs\Open Design\resources\open-design\bin\vela.exe` |
   | macOS | `/Applications/Open Design.app/Contents/Resources/open-design/bin/vela` |
   | Linux | `~/.local/share/open-design/bin/vela` |

3. `PATH` 里的 `vela`。

官方安装目录优先于 `PATH`：只有它共享桌面端的登录态，`PATH` 里的可能是无关程序。候选目录刻意列得很短——这个模块会执行它找到的东西。

读取流程（`src/vela-billing.ts`）：

1. `vela team-projects list` 拿当前工作空间 ID（`billing summary` 不带这个字段，`funding-check` 又必须显式给）。配置里填了形如 24 位小写字母数字的 ID 时直接用配置值。
2. `vela billing funding-check --workspace-id <id> --format json` 拿 `codingPlan.windows`，每个窗口含 `usedCredits`、`limitCredits`、`remainingCredits`、`resetsAt`、`durationSeconds`。
3. 尝试 `vela billing summary` 与 `vela billing workspace-snapshot` 补钱包余额与 credits 汇率。这两个命令从 2026-10-19 起返回 403，失败时回退到文档常量 `FALLBACK_CREDITS_PER_USD = 10000`，而不是把每个窗口的金额留成无单位的 credits。

`vela` 是官方私有命令行，不是公开契约。所以每次读取都逐字段校验：

- 必填字段缺失的窗口被丢弃，不补 0；
- 一个窗口都没有时整次读取判为失败；
- 失败以带 `error` 的快照返回，页面显示失败原因，不是静默空白，也不是 0%。

调用超时 15 秒，窗口隐藏。

### 手动账号通道二：控制台会话

需要 `sessionRef`（默认引用名 `OPENDESIGN_SESSION`）+ `workspaceId`。默认关闭，因为控制台会话的权限远大于推理：它等于账号访问权，还会过期。

该通道只发两个 GET：

- `GET https://amr-api.open-design.ai/api/v1/workspaces/<id>/billing/coding-plan-usage`
- `GET https://amr-api.open-design.ai/api/v1/billing/summary?timeZone=Asia/Shanghai`

不写任何上游数据。失败一律降级成带 `error` 的快照，绝不阻塞推理。

### 轮询节奏与失败处理

配置不变时每 60 秒尝试读取，手动刷新额度或账号变更立即触发。手动账号连续失败 6 次后暂停；浏览器账号达到失败上限后每 5 分钟恢复尝试。浏览器读取等待凭据服务就绪。额度快照写入失败按 3 秒 / 12 秒 / 30 秒重试；模型权益、模型目录拥有独立刷新命令；插件更新由 DSH 管理。

对浏览器账号仅网络临时故障允许复用同一身份的读数，鉴权拒绝及身份不匹配清除旧读数；旧版无授权绑定的额度快照不再展示。对可复用的历史读数：上一次成功的窗口、钱包与 `asOf` 原样保留，只把新的 `error` 叠上去。页面因此显示「部分数据缺失：<原因>」与「读取于 <旧时间>」，输入框胶囊面板另说「上次读取失败，显示的是更早的读数」。一次上游 503 或一次 CLI 超时不该让整张卡退化成「读取失败」——数字仍然有效，只是旧了；把旧数字连同「旧」一起讲清楚，比空白既诚实又可用。

快照里 `asOf` 是数字的读取时间，`attemptedAt` 是最后一次尝试结束的时间。失败保留读数时两者会分开，刷新按钮按 `attemptedAt` 判断这次读取是否已结束——只看 `asOf` 的话，一次失败的刷新会让按钮一直转到超时。

## 界面

| 位置 | 内容 |
| --- | --- |
| 订阅额度 | 每个实际窗口的剩余比例、剩余/总额、重置倒计时 |
| 钱包 | 服务端可确认的余额及周期结束日 |
| 原生输入框胶囊 | 当前 OpenDesign 模型的额度读数，点击展开明细 |
| DSH 原生统计 | Token、缓存、性能及宿主支持的其他通用指标 |

进度条显示剩余比例；剩余不超过 25% 提示黄色，不超过 5% 提示红色。不同套餐不强制采用固定窗口。

## 输入框胶囊

v0.1.38 起额度位于输入框下方原生 dock（宿主 slot `conversation.composer.dock`），由 `src/client/UsagePill.tsx` 实现。

- **数据来源**：宿主写入 `usageJson`，设置页与胶囊共用账号、工作空间、额度来源和授权绑定校验，拒绝其他身份快照。它不自己轮询、不开第二条传输，所以不增加请求。
- **显示条件**：当前会话选中的是本插件的模型、插件启用、`composerUsage` 打开、且至少有有效额度窗口、钱包读数或明确的读取异常。没有任何读数或异常时不渲染空壳。
  - 模型这一条不是装饰：别的 provider 花的是另一份额度，把自己的数字摆在别人的请求旁边会误导。判定读的是会话的模型目录（`modelDirectories.directoryFor(sessionId)`）的当前选择，选择别的模型时胶囊消失、换回来立刻恢复。
  - 该服务只在需要时注入，缺失时不注册胶囊而设置页照常可用——一个可选界面不该拖垮修配置的入口。
- **着色**：取实际返回窗口里最差的那个，沿用设置页同一组阈值（≤ 25% 黄，≤ 5% 红）。
- **面板**：点开显示每窗口的进度条、剩余金额、重置倒计时，以及钱包余额与「读取于」时间；数据过期（上次读取失败）时会明说，不给陈旧数字装新。
- **刷新**：面板里的按钮写 `refreshNonce`，宿主观测到变化就立刻读一次。这与设置页的刷新按钮是同一条路径，没有第二套机制。

历史额度换算、账本及对账记录见 [历史记录（v0.1.39 发布时保留的旧文档）](https://github.com/code-new-bie/dsh-opendesign-go/blob/b141b424f24a1b11d2e680bc944ef476e9a86f22/docs/quota.md)。

### v0.1.40 同步优化
普通同步只核验新增、到期或待重试模型；刷新权益才全量核验。核验并发上限 6，收到 429 后停止派发剩余任务，已启动的请求正常结束。缓存过期和身份隔离规则保持不变。
