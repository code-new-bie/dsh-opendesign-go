# 模型与参数

**当前版说明：** 下方的静态参数表及探针记录来自原项目历史验证，不是当前套餐名单。浏览器账号按工作空间逐模型核验，未核实及明确非套餐覆盖的模型均拦截；未知模型参数采用网关声明及通用参考值。参数窗口、理论输入上限和输出上限不等于服务端本轮实际可用预算。

模型目录来自网关：启动时用当前账号的 API key 请求 `GET {baseURL}/models`，该端点**按账号额度等级返回**，插件照单展示。Go 拿到 14 个 Design Plan 模型，Plus / Pro / Max 拿到各自档位的额外模型。参数默认值在 `src/model-params.ts` 的 `MODEL_DEFAULTS`；未收录的 id 用 `GENERIC_DEFAULTS`，并在设置页标注「参数未收录」。

`src/catalog.ts` 的 `GO_DESIGN_PLAN_MODELS` 保留为兜底：拉取失败时（离线、网关故障、key 无效）用它顶上，页面不会空掉。它也是显示名的权威来源 —— 网关只返回 id，没有显示名。

## 模型表

| 显示名 | ID | 上下文 | 输出上限 | 输入模态 |
| --- | --- | --- | --- | --- |
| DeepSeek V4.1 Flash | `deepseek-v4.1-flash` | 1,048,576 | 393,216 | text, image |
| DeepSeek V4.1 Flash Eco | `deepseek-v4.1-flash-eco` | 1,048,576 | 393,216 | text, image |
| DeepSeek V4 Flash | `deepseek-v4-flash` | 1,048,576 | 393,216 | text, image |
| DeepSeek V4 Flash Vision Exp | `deepseek-v4-flash-vision-exp` | 1,048,576 | 393,216 | text, image |
| DeepSeek V4 Pro | `deepseek-v4-pro` | 1,048,576 | 393,216 | text |
| Claude Haiku 5.5 | `claude-haiku-5.5` | 1,000,000 | 128,000 | text, image |
| GPT-6 Luna | `gpt-6-luna` | 1,050,000 | 128,000 | text, image |
| GLM-5.3 Flash | `glm-5.3-flash` | 1,000,000 | 128,000 | text, image |
| GLM-5.3 Flash-X | `glm-5.3-flashx` | 1,000,000 | 128,000 | text, image |
| Kimi K2.7 Code | `kimi-k2.7-code` | 262,144 | 262,144 | text, image |
| MiMo V2.6 Flash | `mimo-v2.6-flash` | 1,000,000 | 128,000 | text, image |
| MiMo V2.6 Pro | `mimo-v2.6-pro` | 1,000,000 | 128,000 | text, image |
| MiniMax M3.1 Flash | `minimax-m3.1-flash` | 1,000,000 | 524,288 | text, image |
| Hunyuan H4 Preview | `hy4-preview` | 1,000,000 | 64,000 | text |

参数的取值依据（代码注释里保留了出处）：

- **DeepSeek 系**：1M 上下文、384K 输出。`deepseek-v4-flash` 与 `deepseek-v4-flash-vision-exp` 是已退役 ID，官方文档的脚注明确两者都由 DeepSeek-V4.1-Flash-1017 承接，因此这两个 ID 的参数**与图片能力**都同 V4.1-Flash。`deepseek-v4-pro` 是另一个模型，官方价格表的「图像理解」一行对它标的是**不支持**。实测 `max_tokens: 384000` 会被接受，网关 `metadata.output_budget` 里的 128000 只是广播元数据，不是硬限制。

  v0.1.36 使用 [DeepSeek 官方模型列表](https://api-docs.deepseek.com/api/list-models/)中的精确容量 1,048,576 / 393,216，而非原版本的十进制近似；历史实测也支持该窗口，Eco 输出边界有独立探针证据。
- **DeepSeek V4.1 Flash Eco**：**DeepSeek 官方文档里没有这个 ID**。它是 OpenDesign 侧的慢速档，定价页把它列进 Design Plan 模型并注明「速度较慢」，[额度页](https://open-design.ai/model-credits/)的说法是「may respond more slowly at times」，建议用于批处理。所以上下文与输出上限没有厂商出处，只有实测依据：`max_tokens: 384000` 返 200，与 V4.1-Flash 相同；网关给它的 `metadata` 也与 V4.1-Flash 逐字段相同（`context_limit 1048000`、`context_budget 328000`）。表格里的 1,048,576 / 393,216 是这两条加上「参数同 V4.1-Flash」的合并结论，不是独立公布值。
  - 它的输出上限**能被探到硬边**：`393216` 返 200、`393217` 返 400，正是 384 Ki。同一个 `max_tokens` 丢给 base 一路到 `1048576` 都不拒，所以这个界是 eco 自己带的，不是网关统一加的。因此当前表格直接采用 393,216。
  - 价格与 V4.1-Flash 逐项相同：输入 0.3 / 输出 1.2 / 缓存读 0.006 USD per 1M token。
  - 但**订阅额度的扣减倍率不同**：额度页给 eco 的 Design Plan credit 倍率是 0.27×，V4.1-Flash 是 0.5×。同样的工作量消耗更少的订阅额度，「慢速档更便宜」指的是这件事。本地账本按公开价目表估算、不乘倍率，所以两个模型的金额估算相同。
- **Claude Haiku 5.5**：1M 上下文（比早期的 200K 放宽）、128K 输出。超限时端点会报 `maximum context length is 1000000 tokens`，这条独立印证了上下文数字。
- **GLM-5.3 两个型号**：1M 上下文、128K 输出。
- **GPT-6 Luna**：1,050,000 总上下文、128K 输出（922,000 输入 + 128,000 输出 = 1,050,000，三个数字自洽）。实测 1.5M token 的 prompt 未被端点拒绝，说明端点不自校验，这里采用文档值。
- **Kimi K2.7 Code**：256K 上下文，端点报 `Range of max_tokens should be [1, 262144]`，故输出上限同为 262,144。
- **MiMo 两个型号**：1M 上下文、128K 输出。
- **MiniMax M3.1 Flash**：上下文取自厂商文档（[文本生成](https://platform.minimax.io/docs/guides/text-generation)的 Supported Models 表写 1,000,000，网关 `context_limit` 也是 1000000）。**输出上限没有厂商数字**，由实测二分：524,288 返 200，524,289 被拒，故记 524,288。这个 ID 总是思考，`none` 每次都被 400 拒绝，与文档「requires adaptive thinking」一致。
- **Hunyuan H4 Preview**：1M 上下文、64K 输出。

模态取自厂商文档，逐条注明出处；例外是 `deepseek-v4.1-flash-eco` 与 `minimax-m3.1-flash` 的输出上限，以及前者的模态——厂商没有 eco 这个 ID，该行依据实测：

| 厂商 | 依据 |
| --- | --- |
| DeepSeek | [价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) 的「图像理解」行：`deepseek-flash` 支持、`deepseek-v4-pro` 不支持；脚注(1) 说明两个退役 ID 由 V4.1-Flash 承接。格式见[图像理解](https://api-docs.deepseek.com/zh-cn/guides/vision)页（JPEG/PNG/GIF/WebP） |
| DeepSeek V4.1 Flash Eco | 厂商文档没有这个 ID，因此**没有厂商依据、只有实测**：96×96 的纯色图（红/蓝/绿）全部答对，左紫右黄的双色图答「purple 和 yellow」，左侧黑竖条答「A black vertical stripe on the left and a large white area」。网关 `architecture.input_modalities` 给它写的是 `["text"]`，与真实行为不符，未采用 |
| Anthropic | Haiku 5.5 标准支持图像输入 |
| OpenAI | GPT-6 Luna 标准支持图像输入 |
| 智谱 | [GLM-5.3-Flash/FlashX 页](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash)：原生多模态，输入模态为「视频、图像、文本、文件」 |
| 月之暗面 | [Kimi K2.7 Code 页](https://platform.kimi.com/docs/guide/kimi-k2-7-code-quickstart)：支持「文本、图片与视频输入」 |
| 小米 | [MiMo 模型列表](https://mimo.mi.com/docs/zh-CN/quick-start/summary/model)：两个 V2.6 型号均标注「全模态理解」 |
| MiniMax | [文本生成](https://platform.minimax.io/docs/guides/text-generation)页把 M3.1-Flash 列为多模态模型；实测左紫右黄的 96×96 双色图答「Purple and yellow-green.」。网关另声明 `video` 输入，但宿主的模态类型只有 `text` 与 `image`，这一项无法表达 |
| 腾讯 | 混元把视觉能力放在独立的 `hunyuan-vision` 系列，H4 不在其中；网关对 H4 也返回 404 `No endpoints found that support image input` |

「图片输入」一列取自 `src/model-params.ts` 的 `MODEL_DEFAULTS`。

对于已收录的模型，这张表是模态的主要来源；未知模型采用网关声明：会话选择器的模态提示（`catalog.ts` 的 `listSeedModels`）、请求参数解析（`adapter.ts` 的 `resolveModel`）和请求门控（`adapter.ts` 的 `#imageResolverFor`）都读它。`resolveModel` 曾经改从 `catalog.ts` 的静态目录读模态，而那张表只有 id 和 name，于是每个模型解析出的模态都是空 —— 宿主的图片工具据此拒绝读图，表现为「这个模型不能识图」。现在 `CatalogModel` 已不再携带模态字段，从类型上排除了再次分叉。

文本模型收到图片时会替换为占位文本，不会把图片字节发到网关。

上表为总上下文容量。v0.1.36 起向宿主直接声明总窗口与独立输出上限，不再固定扣减四分之一，也不预扣整个最大输出。

## 参数覆盖

在设置页「模型管理」每行点「参数」可以覆盖两项：

| 参数 | 范围 | 作用 |
| --- | --- | --- |
| 上下文窗口 | 1,000–10,000,000 | 驱动选择器里的上下文显示和截断提示 |
| 输出上限（`max_tokens`） | 1–1,000,000 | 调用方没有显式给 `maxTokens` 时作为请求的 `max_tokens` |

行为约定：

- 越界的编辑会被**拒绝并提示**，不会静默截断或夹到边界——错一个数量级会直接改变行为，假装成功比报错更糟。
- 两项都留空 = 恢复插件默认值，覆盖项从配置里删除。
- 默认值以 placeholder 显示，不强行写进配置：没动过的模型继续跟随代码里的默认值。

请求构建时（`src/adapter.ts` 的 `dispatch`）：调用方给的 `maxTokens` 优先；没给就用该模型的默认 `maxTokens`。不显式发送会让部分模型的上限远低于它公布的能力。

发出的值再按本次请求的实际输入钳制。网关的判据是 `输入 + max_tokens ≤ 窗口`，输入与输出共用同一份预算，原样发 384,000 会让输入刚到六成窗口就被拒。实测：固定输入 980,038 时，`max_tokens` 给 68,500 通过、69,000 被拒；输入 1,043,038 时，4,096 通过、8,192 被拒。

DSH 的 `LlmModelContext.contextWindow` 表示请求和响应合计容量，插件直接透传解析后的 `contextWindow` 与 `defaultMaxTokens`。仅对已经证实的共享输入/输出网关限制保留单次请求动态适配；局部估算不是准确 tokenizer，不额外强制 1,024-token 最低预留。

输入估算按字符数走：ASCII 约 3.5 字符/token（实测 4.4，刻意取低），中文约 2 字符/token。图片按每张 1,024 token 计——实测那张 391KB 的 JPEG 上游只计约 974 token，而它的 data URL 有 242 万字符，按长度算会高估三个数量级。工具声明也计入：本机真实工具集 326 个声明、约 163K token，占 1M 窗口的 15.6%，忽略它每次估算会小三分之一。

## 思考等级

v0.1.38 对离散思考等级仅将 `none` 的显示名称设为 `off`，底层仍使用 `none`，其他等级保留原始名称；二元开关为 `enabled` / `disabled`。

展示的是官方可区分的能力，不是所有能够被网关接受的字符串。默认档位按已查明的官方默认设置；不明时交给提供方。旧版 DeepSeek 的 `minimal`、`medium/xhigh`、`ultra` 分别归并为 `low`、`high`、`max`。历史会话若宿主提示旧档位无效，请重新选择模型与档位。

| 模型（精确 ID 或所列系列） | 可选择值（网关统一 ID） | 默认 | 官方依据 |
| --- | --- | --- | --- |
| DeepSeek V4.1 Flash / V4 Pro / 两个旧 Flash ID / Eco | none, low, high, max | high | [DeepSeek 思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)；Eco 为网关变体，继承 Flash 语义 |
| GLM-5.4 / 5.3 / 5.3-Flash / FlashX | low, high, max | max | [Z.AI API](https://docs.z.ai/api-reference/llm/chat-completion) |
| Claude Haiku 5.5 | none, low, medium, high, xhigh, max | medium | [Claude effort](https://platform.claude.com/docs/en/build-with-claude/effort)；none 为思考关闭，不是 effort 档位 |
| GPT-6 Luna | none, low, medium, high, xhigh, max | medium | [模型文档](https://developers.openai.com/api/docs/models/gpt-6-luna) |
| MiMo V2.6 Flash / Pro / Pro UltraSpeed | none, high（关闭、开启） | 提供方 | [MiMo Responses](https://mimo.mi.com/docs/en-US/api/chat/responses)；非 none 强度等价 |
| Hy4 / Hy4 Flash / Hy4 Preview | none, high（关闭、开启） | high | [Hy4](https://github.com/Tencent-Hunyuan/Hy4)、[Hy4 Flash](https://github.com/Tencent-Hunyuan/Hy4-flash)、[Hy4 Preview](https://github.com/Tencent-Hunyuan/Hy4-preview)；厂商直连关闭值为 no_think，OpenDesign 兼容值待实测 |
| Kimi K2.7 Code / HighSpeed | 不展示可调等级（固定思考） | 提供方 | [Moonshot 模型卡](https://huggingface.co/moonshotai/Kimi-K2.7-Code) |
| Kimi K3 / K3.1 Pro / Pro HighSpeed | low, high, max | max | [Kimi 推理强度](https://platform.kimi.com/docs/guide/use-reasoning-effort) |
| MiniMax M3.1 Flash / M4 | low, medium, high, xhigh, max | max | [MiniMax API](https://platform.minimax.io/docs/guides/text-generation) |
| Muse Ember 1.0 / 1.1 | minimal, low, medium, high, xhigh, max | max | [Meta reasoning](https://dev.meta.ai/docs/reasoning)、[Muse Ember 1.1](https://docs.cloud.google.com/gemini/platform/models/partner-models/meta/muse-ember-1-1) |

未知 ID 不再套用全八档模板；仅采用网关明确提供的列表（尚未核实厂商语义），缺少声明时不显示推理选择器。不会仅凭名称猜测新型号能力。

### 请求协议

v0.1.37 可对单个模型选择继承全局、自动匹配或指定接口协议。自动仅使用网关明确提供的首选协议，否则继承全局，不发起额外推理。

- Chat Completions：使用网关兼容的 `reasoning_effort`。
- Responses：使用 `reasoning.effort`。
- Anthropic Messages：DeepSeek、Claude Haiku 5.5、MiniMax M3.1 Flash/M4 按官方 `output_config.effort` 投影，关闭时用 `thinking.type=disabled`；其他模型仅在已具备开关能力时展示二态，未验证的强度不伪装成有效选项。
- 以上区分官方能力与 OpenDesign 网关实现。真实账号仍须验证每个模型在对应协议下的参数是否被接受、实际思考行为是否匹配。不会自动花费推理额度进行能力探测。

## 图片输入

声明了 `image` 模态的模型可以接收图片：

- 适配器把图片附件解析成内联 `data:` URL，作为 `image_url` 内容块发给网关（`src/conversion.ts`）。
- **按声明的模态做门控**：文本模型不会收到图片字节。会话里已有的图片会被替换成 harness 的占位文本（含图片名与路径），对话继续可用而不是整轮报错。
- 只有图片、没有文字的轮次是合法的。
- **工具读到的图片同样会发出**，但走的不是 `tool` 角色：`read_image` 的回答是 `tool` 消息，图片被提取出来放到紧随其后的 `user` 消息里，并附一句 `(Image content from the preceding tool result.)` 标明来源。

为什么不在 `tool` 消息里直接带图：直连网关时 `tool` 角色带 `image_url` 确实能通（实测 200 并正确识别颜色），但请求链路上多一层中间件就不成立——那类中间件按 OpenAI 的常见形状重建 `tool` 消息，把 content 拍平成字符串再转发，`image_url` 部件被静默丢弃。这不是某个中间件的 bug，而是 `tool` 角色承载非文本部件本身缺乏共识：Chat Completions 规范没有约定它，各家重建实现各行其是。`user` 消息带图是各家实现得最完整的形状。

多个工具调用时，结果可能是连续多条 `tool` 消息。提取出的图片统一攒到这段连续区之后才发——插在中间会打断 `tool_call` 与结果配对的相邻性，严格校验的网关会直接拒绝。

图片字节由宿主附件服务提供（`attachments.imageHostPath`）。宿主没有该服务时，图片内容不会被投影成图像块，路由诊断里的 `attachmentsMounted` 会显示这个事实。

`kimi-k2.7-code` 官方说明支持图片输入，但对**工具消息**里的图片会回答"无法读取此图"（直接贴图正常）。这是模型侧的差异，不是插件过滤。

## 停用模型

取消勾选某个模型后：

- 它不再出现在会话的模型选择器里，也不出现在任何其他消费方；
- 模型仍可用 API 直接调用——停用只是目录过滤，不是禁止路由；
- 未知模型 ID 的路由仍然被接受，静态目录是建议性的，不是准入名单。
