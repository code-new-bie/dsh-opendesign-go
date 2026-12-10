# OpenDesign Go for DSH

在 [DSH](https://github.com/deepseek-ai/deepseek-harness) 中自动配置 OpenDesign 自定义模型厂商。插件负责订阅授权、权益、模型目录和额度，通用推理由 DSH 原生 llm-pi-ai 执行。

> v0.1.39 目标宿主 DSH 0.2.2-rc.5 及以上。使用宿主 SettingsForms 修改原生 llm-pi-ai 自定义厂商配置，不依赖 Alpha 动态注册接口。真实账号浏览器授权、额度及原生厂商展示已获得桌面截图反馈；真实推理、各模型协议和完整生命周期仍需实测。

本仓库是独立维护的 Fork，保留原包名 `dsh-opendesign-go` 和 provider ID，使用本仓库的 GitHub Release 与 DSH 插件市场分发，不使用上游同名 npm 包。

## 安装与更新

推荐 DSH 0.2.2-rc.5 或以上。在 DSH 插件管理器输入：

```text
github:code-new-bie/dsh-opendesign-go
```

main 包含已验证的预编译产物，无需本地构建。后续可尝试使用同一地址覆盖安装（与 ZCode 插件相同）；是否允许覆盖由宿主 HMR、已保存的安装来源及包管理器决定。如果提示 already-installed，使用宿主原生更新，不关闭供应链检查，不更改包名或绕过宿主门禁。

可选：使用 DSH 自定义插件索引，安装并通过发现页原生更新：

```text
https://raw.githubusercontent.com/code-new-bie/dsh-opendesign-go/market/market.json
```

固定提交与 TGZ 可在 [正式 Release](https://github.com/code-new-bie/dsh-opendesign-go/releases) 获取。已有不同来源的安装，参见 [安装与升级](docs/install-upgrade.md)；不要删除凭据。

## 快速开始

打开 DSH「设置 → OpenDesign Go → 连接与账号」，选择：

- **浏览器登录**：在官方页面确认设备授权，成功后自动切换到该账号。凭据保存在 DSH 凭据服务中，不写入配置明文。自动核实该工作空间的模型权益。
- **手动 API Key**：添加已有 API Key，按实际套餐选择参考规则或手动确认名单。网关目录本身不代表套餐覆盖。

授权后进入「模型」查看允许的模型，在「概览」刷新额度。插件自动维护原生厂商 dsh-opendesign-go；通用参数请在 DSH 设置 → 模型编辑。卸载前先在插件概览停用并确认厂商已移除，浏览器账号请先退出授权。原生配置会跨宿主重启保留。路由已注册不等于额度读取成功，也不代表已验证每个模型的推理能力。

## 功能

| 页面 | 功能 |
| --- | --- |
| 概览 | 服务端套餐窗口、可确认的钱包余额、原生厂商注册状态；无读数时展示原因 |
| 模型 | 动态网关目录、套餐内/非覆盖/未核实状态、模型开关、搜索及已知模型规格；通用参数在 DSH 原生模型页编辑 |
| 连接与账号 | 官方设备授权、手动 API Key、工作空间隔离；浏览器授权不借用其他账号额度 |
| 厂商配置 | 首次注入协议、输入框下方订阅额度、路由诊断 |

图片输入由宿主原生处理。生图模型不作为文本会话模型注册，独立生图不属于本桥接插件。

### 额度与权益

- 浏览器账号使用官方设备控制面；手动账号可选本机 `vela` 或旧控制台会话。接口未提供额度时不编造数字。
- 权益每 30 分钟增量刷新，逐模型成功缓存最长 24 小时；普通模型同步复用新鲜核验结果，刷新权益才进行全量核验。最多 6 路并发，收到 HTTP 429 后停止派发剩余请求。临时故障有限期复用同身份缓存，明确授权拒绝或身份变化立即失效。
- 模型目录、套餐覆盖、可调用性是不同概念。套餐覆盖不保证余额充足或不会发生钱包扣费。
- Token、缓存、TPS、TTFT 由 DSH 原生统计；实际扣费以 OpenDesign 控制台为准。

### 版本与验证

v0.1.39 使用 DSH 原生自定义模型厂商完成推理，插件仅保留订阅授权、权益、模型同步和官方额度展示。模型列表提供 [Coding Plan 官方常规倍率](https://open-design.ai/zh/model-credits/)（2026-12-10 核对），未公布倍率不推测；实际扣费以 OpenDesign 账户为准。

## 文档

当前正式版本（v0.1.40 候选验收期间）：[v0.1.39](https://github.com/code-new-bie/dsh-opendesign-go/releases/tag/v0.1.39)。

- [安装、原生升级与迁移](docs/install-upgrade.md)
- [浏览器登录与身份隔离](docs/browser-login.md)
- [额度与用量](docs/quota.md)
- [模型、原生参数与官方倍率](docs/models.md)
- [原生厂商架构与迁移](docs/native-provider-migration.md)
- [开发计划与边界](PLAN.md)
- [开发与排障](docs/development.md)
- [配置参考](docs/configuration.md)
- [更新记录](CHANGELOG.md)

## 开发

使用 Node.js 24：

```sh
npm ci
npm run typecheck
npm run compile
npm run test:ci
npm run check:dist
npm run test:hosts
```

`main` 保存源码与一致的 `lib/`，`market` 保存正式插件市场索引；临时开发和候选分支在合并验收后清理。正式发行以不可变版本标签、TGZ、SHA256SUMS 与市场固定提交为准。不要提交凭据、设备密钥或用户会话数据。

## 致谢

- **原项目 [EliteOtaku/dsh-opendesign-go](https://github.com/EliteOtaku/dsh-opendesign-go)**：感谢原作者及贡献者提供推理适配器、协议、模型参数、用量账本、图片处理及早期界面的基础实现。本仓库在此基础上独立维护。
- **参考项目 [KouzakiUmi/dsh-opendesign-corouter](https://github.com/KouzakiUmi/dsh-opendesign-corouter)**：感谢其设备授权协议、状态机、工作空间身份及真实套餐权益相关实践，为本 Fork 的浏览器登录和控制面读取提供参考。
- **[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)**：感谢 DSH 团队提供宿主、Cordis、Typert、凭据与插件市场等扩展能力。

历史实测记录和修复细节保留在各专题文档及更新记录中；旧版截图与历史参数不代表当前界面或套餐权益。

本项目遵循仓库 [LICENSE](LICENSE)，保留原作者版权声明；参考代码的 MIT 许可及署名见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
