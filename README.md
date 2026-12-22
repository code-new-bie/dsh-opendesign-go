# OpenDesign Go for DSH

在 [DSH](https://github.com/deepseek-ai/deepseek-harness) 中自动配置 OpenDesign 自定义模型厂商。插件负责订阅授权、权益、模型目录和额度，通用推理由 DSH 原生 llm-pi-ai 执行。

当前版本：[v0.1.44](https://github.com/code-new-bie/dsh-opendesign-go/releases/tag/v0.1.44)，最低 DSH 0.2.2-rc.5。

本仓库是独立维护的 Fork，保留原包名 `dsh-opendesign-go` 与 Provider ID，通过本仓库的独立 npm scoped 包、Release 和自定义插件索引分发，不使用上游同名 npm 包。

## 安装与更新

通过 [npm](https://www.npmjs.com/package/@code-new-bie/dsh-opendesign-go) 安装：

```powershell
dsh plugin --profile web add @code-new-bie/dsh-opendesign-go
```

桌面端将 `web` 替换为 `desktop`，安装前退出桌面程序。同一 Profile 不要同时安装 scoped 包与 GitHub 发行包。迁移与更新参见 [安装与升级](docs/install-upgrade.md)。

也可在 DSH 插件管理器输入：

```text
github:code-new-bie/dsh-opendesign-go
```

`main` 包含预编译产物，无需本地构建。可尝试用同一地址更新；是否允许覆盖由 DSH 决定。若提示 `already-installed`，参见 [安装与升级](docs/install-upgrade.md)。

可选：使用 DSH 自定义插件索引，安装并通过发现页原生更新：

```text
https://raw.githubusercontent.com/code-new-bie/dsh-opendesign-go/market/market.json
```

固定提交与 TGZ 可在 [正式 Release](https://github.com/code-new-bie/dsh-opendesign-go/releases) 获取。已有不同来源的安装，参见 [安装与升级](docs/install-upgrade.md)；不要删除凭据。

## 快速开始

打开 DSH「设置 → OpenDesign Go → 连接与账号」，选择：

- **浏览器登录**：在官方页面确认设备授权，成功后自动切换到该账号。凭据保存在 DSH 凭据服务中，不写入配置明文。自动核实该工作空间的模型权益。
- **手动 API Key**：添加已有 API Key，按实际套餐选择参考规则或手动确认名单。网关目录本身不代表套餐覆盖。

授权后在「模型」选择模型，在「概览」查看额度和原生厂商同步状态；通用参数在 DSH「设置 → 模型」编辑。原生厂商跨重启保留。卸载前先停用插件并确认厂商已移除，不再使用浏览器账号时清除授权。

## 功能

| 页面 | 功能 |
| --- | --- |
| 概览 | 服务端套餐窗口、可确认的钱包余额、原生厂商注册状态；无读数时展示原因 |
| 模型 | 动态网关目录、套餐内/非覆盖/未核实状态、模型开关、搜索、连接协议和各自地址及已知模型规格；通用参数在 DSH 原生模型页编辑 |
| 连接与账号 | 官方设备授权、手动 API Key、工作空间隔离；浏览器授权不借用其他账号额度 |
| 厂商配置 | 输入框下方订阅额度、路由诊断 |

图片输入由宿主原生处理。生图模型不作为文本会话模型注册，独立生图不属于本桥接插件。

### 使用限制

- 默认启用套餐覆盖的文本模型；可逐个手动启用其他目录模型，调用可能额外扣费或被服务端拒绝。网关目录、套餐覆盖、余额与实际可调用性不是同一概念。手动 API Key 使用套餐参考规则或确认名单，不代表服务端已授权。已注册不保证推理或额度读取成功。
- 普通模型同步复用有效权益；「刷新权益」重新核验。并发、缓存、失效及限流规则见 [模型](docs/models.md)。
- 浏览器账号使用设备控制面，手动账号可选本机 `vela` 或旧控制台会话。额度只展示可确认的读数，Token、缓存、TPS、TTFT 由 DSH 统计。[官方常规倍率](docs/models.md#coding-plan-官方常规倍率)仅供参考，实际扣费以 OpenDesign 控制台为准。
- CI 已验证两版 DSH 原生集成；桌面截图已确认浏览器授权、额度及原生厂商展示。完整真实推理、覆盖升级及卸载仍需实测，见 [维护计划](PLAN.md)。

## 文档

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

环境、命令、宿主测试及排障见 [开发文档](docs/development.md)，发布约束见 [AGENTS.md](AGENTS.md)。不要提交凭据、设备密钥或用户会话数据。

## 致谢

- **原项目 [EliteOtaku/dsh-opendesign-go](https://github.com/EliteOtaku/dsh-opendesign-go)**：感谢原作者及贡献者提供推理适配器、协议、模型参数、用量账本、图片处理及早期界面的基础实现。本仓库在此基础上独立维护。
- **参考项目 [KouzakiUmi/dsh-opendesign-corouter](https://github.com/KouzakiUmi/dsh-opendesign-corouter)**：感谢其设备授权协议、状态机、工作空间身份及真实套餐权益相关实践，为本 Fork 的浏览器登录和控制面读取提供参考。
- **[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)**：感谢 DSH 团队提供宿主、Cordis、Typert、凭据与插件市场等扩展能力。

历史实测记录和修复细节保留在各专题文档及更新记录中；旧版截图与历史参数不代表当前界面或套餐权益。

本项目遵循仓库 [LICENSE](LICENSE)，保留原作者版权声明；参考代码的 MIT 许可及署名见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
