# 模型、原生参数与官方倍率（v0.1.39）

## 模型目录与权益

插件读取当前账号的 GET {baseURL}/models。网关目录不等于订阅覆盖或调用保证。浏览器账号按工作空间逐模型核验；仅允许已核实覆盖、用户选中且适合文本会话的模型进入 DSH 原生厂商。未核实和非覆盖分别显示，不把静态目录当作实际权益。手动 API Key 使用已选择的官方档位参考或经操作者确认的名单；它不是服务端授权证明。

设置页「模型」用于刷新目录及增量核验到期、失败或新增模型的权益（同身份新鲜结果复用）；「刷新权益」用于全量核验。最多 6 路并发，429 停止派发；取消旧账号请求并忽略过期响应。模型页还用于选择模型、查看参考规格及公开倍率。图像生成目录可见，但不注入文本会话，也不提供独立生图工具。概览的实际注入、已选模型、套餐覆盖、网关目录四个数字口径不同；只有实际注入与预计注入不一致时才提示同步问题。

## 模型参数由 DSH 管理

在 DSH「设置 → 模型 → OpenDesign Go → 编辑」配置上下文、最大输出、原生协议和宿主支持的其他参数。插件首次注入时把旧数值覆盖、网关声明和已知模型元数据依次映射成原生 profile；未知字段不伪造。已有同身份、同端点的模型参数修改保留，模型成员仍由订阅权益同步。模型页显示的是参考规格，不是当前实际请求值。

插件不再预扣固定输入预算，不单独钳制 max_tokens，不解析流式响应，也不另行实现图片处理或工具调用。DSH 处理这些通用行为。

## 协议与思考等级

| 插件首次注入协议 | DSH 原生 API |
| --- | --- |
| chat | openai-completions |
| responses | openai-responses |
| anthropic | anthropic-messages |

单个原生厂商只采用一个显式协议。旧版逐模型协议不一致时，模型页可一次性清除旧协议覆盖（保留上下文和输出数值），随后同步原生厂商。已注册后通过 DSH 原生模型页修改协议。

已知官方思考等级及明确的网关声明映射为 DSH reasoningEfforts；关闭显示为 off，底层按协议映射。宿主无法表达的 ultra 不注入。不对未知模型猜测等级；真实网关的各模型/协议行为尚未全面实测。

## Coding Plan 官方常规倍率

数据来源：[OpenDesign 官方模型额度说明](https://open-design.ai/zh/model-credits/)；核对日期 2026-12-10。源码 src/subscription-models.ts。

| 模型 ID | 常规额度倍率 |
| --- | ---: |
| deepseek-v4.1-flash-eco | 0.27× |
| deepseek-v4.1-flash | 0.5× |
| deepseek-v4-flash | 1× |
| deepseek-v4-flash-vision-exp | 1× |
| deepseek-v4-pro | 1× |
| glm-5.3-flash | 1× |
| kimi-k2.7-code | 1× |
| minimax-m3.1-flash | 1× |
| minimax-m4 | 1× |
| hy4-preview | 1× |
| hy4-flash | 1× |
| mimo-v2.6-flash | 4× |
| mimo-v2.6-pro | 4× |
| claude-haiku-5.5 | 4× |
| gpt-6-luna | 4× |

这些是官方常规倍率的版本化快照，不是实时计费接口，不包含过期或限时优惠。未明确公布的模型（如 GLM 5.4、Hy4、Muse Ember 1.1）不推测倍率；不同档位的旗舰模型与生图规则不可直接套用 Coding Plan 倍率。实际扣费及额度以当前账号的服务端读数为准。

历史参数表、厂商链接、原适配器探针与实验记录见 [历史记录（v0.1.39 发布时保留的旧文档）](https://github.com/code-new-bie/dsh-opendesign-go/blob/b141b424f24a1b11d2e680bc944ef476e9a86f22/docs/models.md)；不要将历史请求预算当成当前宿主运行机制。
