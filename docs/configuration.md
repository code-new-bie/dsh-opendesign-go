# 配置项参考

插件条目 ID：`opendesign-go`；设置命名空间：`llm-opendesign-go`；原生厂商 ID：`dsh-opendesign-go`。配置定义见 [`src/config.ts`](../src/config.ts) 和 [`src/config-contract.ts`](../src/config-contract.ts)，通常通过 DSH 设置修改。

## OpenDesign 专属配置

| 字段 | 用途 |
| --- | --- |
| enabled | 概览顶部开关；显式关闭撤销原生厂商 |
| apiKeyEnv | 当前账号凭据引用名；默认 OPENDESIGN_API_KEY |
| accounts | 账号列表，首项为当前账号；支持账号切换 |
| baseURL | 首次配置网关；默认 https://amr-link.open-design.ai/v1 |
| protocol | 首次注入协议 chat / responses / anthropic，默认 chat |
| enabledModelsJson | 默认模型选择 ID 数组；空值表示选择全部默认可用模型 |
| manualEnabledModelsJson | 手动启用的额外目录模型，按账号目录范围及浏览器授权保存；默认空，不改变套餐权益 |
| composerUsage | 输入框下方额度胶囊显示开关 |
| useVelaCredential | 手动账号使用本机 OpenDesign 登录态读取额度 |
| sessionRef | 手动账号控制台会话凭据引用名 |
| workspaceId | 手动额度读取的工作空间回退值 |
| modelParamsJson | 兼容旧版模型数值及协议覆盖，用于原生配置迁移，不再提供独立通用参数编辑器 |

凭据引用不是密钥值。浏览器账号保留引用 OPENDESIGN_BROWSER_LOGIN；设备授权存放于 DSH 凭据服务，运行时密钥采用与授权绑定的原生凭据引用，控制面密钥不会交给推理。不要在 profile、日志或诊断中写入密钥。

## DSH 原生厂商配置

插件通过宿主 settings.mutate 更新 llm-pi-ai 的 providers.dsh-opendesign-go 路径；不编辑其他厂商。厂商标识、网关、授权凭据、工作空间及可用模型成员由插件同步。同身份下已有原生模型的用户参数和原生协议保留。已注册后在 DSH「设置 → 模型 → OpenDesign Go → 编辑」管理通用参数。

旧模型覆盖的示例仅供迁移参考：

```json
{"kimi-k2.7-code":{"contextWindow":262144,"maxTokens":131072}}
```

若旧版存在互相冲突的逐模型协议，在插件模型页使用「清除旧逐模型协议」后同步，数值覆盖保留。单一厂商不支持逐模型不同协议。具体说明见 [模型](models.md)。

## 宿主写入的状态

| 字段 | 用途 |
| --- | --- |
| catalogJson | 当前账号范围的网关目录、权益与核验时间 |
| usageJson | 最近官方额度快照，含非秘密身份范围及授权绑定 |
| diagnosticsJson | 原生厂商是否注册、启用、凭据解析、实际模型数量及错误 |
| refreshNonce | 刷新请求标识：`quota:` 读取额度、`coverage:` 全量核验权益、`models:` 增量同步模型 |

状态缓存由宿主负责，不应手动伪造。读取失败会保留明确允许的同身份旧读数并标记过期；诊断中实际注入数量和已选模型数量应按相同口径比较。原生厂商配置跨宿主重启保留。

## 旧配置

autoSwitch、requestTimeoutMs、streamIdleTimeoutMs、planOverrides、alignBaselineJson、recoveredEnabled、recoveredProviders、reportJson、updateJson 等兼容旧配置/历史实现的字段不再作为当前独立推理、账本、对账或升级入口。无需为升级删除历史数据。通用请求超时、重试、统计和插件更新应使用 DSH 原生能力。

首次配置见 [README 快速开始](../README.md#快速开始)；迁移与卸载见 [安装与升级](install-upgrade.md)。

旧配置字段完整历史参考见 [历史记录（v0.1.39 发布时保留的旧文档）](https://github.com/code-new-bie/dsh-opendesign-go/blob/b141b424f24a1b11d2e680bc944ef476e9a86f22/docs/configuration.md)。
