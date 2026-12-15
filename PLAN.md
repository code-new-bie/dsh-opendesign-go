# dsh-opendesign-go 维护计划

当前版本：v0.1.44；最低 DSH 0.2.2-rc.5。旧架构计划见 [历史记录（v0.1.39 发布时保留的旧文档）](https://github.com/code-new-bie/dsh-opendesign-go/blob/b141b424f24a1b11d2e680bc944ef476e9a86f22/PLAN.md)。

## 架构边界

判断准则：用户手动配置 OpenDesign 自定义厂商时，如果 DSH 已提供该功能，插件不得重复实现。

- 插件：浏览器设备授权、API Key 账号、工作空间、实际权益、目录和模型选择、原生厂商配置、官方订阅额度、额度胶囊。
- DSH：标准协议、推理、流式响应、工具、图片输入、思考控制、上下文、Token/性能统计、通用模型参数、安装与升级。

配置通过 SettingsForms.mutate 写入原生 llm-pi-ai 的 providers.dsh-opendesign-go；原生配置持久化；显式停用移除。保留 Provider ID 与授权；不修改其他厂商，不重建本地代理或独立适配器。

## 维护与验收

| 项目 | 当前状态 |
| --- | --- |
| 原生配置写入与同账号编辑保留 | rc.5 与 alpha.4 集成验证通过 |
| 原生推理、账号切换、停用、隔离 | 本地模拟网关集成验证通过 |
| 原有授权、额度、原生厂商展示 | 用户桌面截图确认 |
| 真实推理及所有模型/协议/思考等级 | 尚需桌面验证 |
| 官方 Coding Plan 常规倍率 | 2026-12-10 核对，未公布不推测 |
| 正式发行 | [v0.1.44](https://github.com/code-new-bie/dsh-opendesign-go/releases/tag/v0.1.44)，通过 main CI 后发布 Release 与 market |
| 自动化验证 | v0.1.44：56 个测试文件、600 项测试通过；候选版 Windows / Linux CI 通过，Windows Desktop 实机未验收 |
| 覆盖升级、实际网络同步耗时、手动启用额外模型及异常刷新时模型保留 | 待桌面验证 |

不为测试主动发起付费探测。后续仅依据真实反馈修复 OpenDesign 专属缺口；旧适配器、账本等回归源码不进入正常运行链路，彻底移除须按依赖与测试证据单独审查。

## 发布与分支

`main` 与 `market` 为长期分支。候选分支验收合并后清理；正式标签、资产和市场固定提交不可改写。源码变更同步 `lib/` 并通过 CI 与宿主矩阵。文档变更不重发同一版本。详见 [发布流程](docs/install-upgrade.md#独立发布流程维护者)。

参见 [迁移说明](docs/native-provider-migration.md)、[开发与排障](docs/development.md)、[安装与升级](docs/install-upgrade.md)。
