# dsh-opendesign-go 维护计划

当前正式版本：v0.1.39，最低 DSH 0.2.2-rc.5。项目定位为轻量级 OpenDesign 自定义模型厂商自动配置插件。原始 v2 计划已被本架构替代，详见 [历史记录（v0.1.39 发布时保留的旧文档）](https://github.com/code-new-bie/dsh-opendesign-go/blob/b141b424f24a1b11d2e680bc944ef476e9a86f22/PLAN.md)。

## 架构边界

判断准则：用户手动配置 OpenDesign 自定义厂商时，如果 DSH 已提供该功能，插件不得重复实现。

- 插件：浏览器设备授权、API Key 账号、工作空间、实际权益、目录和模型选择、原生厂商配置、官方订阅额度、额度胶囊。
- DSH：标准协议、推理、流式响应、工具、图片输入、思考控制、上下文、Token/性能统计、通用模型参数、安装与升级。

配置通过 SettingsForms.mutate 写入原生 llm-pi-ai 的 providers.dsh-opendesign-go；原生配置持久化；显式停用移除。保留 Provider ID 与授权；不修改其他厂商，不重建本地代理或独立适配器。

## 维护与验收

| 项目 | v0.1.39 状态 |
| --- | --- |
| 原生配置写入与同账号编辑保留 | rc.5 与 alpha.4 集成验证通过 |
| 原生推理、账号切换、停用、隔离 | 本地模拟网关集成验证通过 |
| 原有授权、额度、原生厂商展示 | 用户桌面截图确认 |
| 真实推理及所有模型/协议/思考等级 | 尚需桌面验证 |
| 官方 Coding Plan 常规倍率 | 2026-12-10 核对，未公布不推测 |
| 正式发行 | v0.1.39 tag、Release、market 固定提交 |

不为测试主动发起付费探测。后续仅依据真实反馈修复 OpenDesign 专属缺口；旧适配器、账本等回归源码不进入正常运行链路，彻底移除须按依赖与测试证据单独审查。

## 发布与分支

main 是唯一长期开发主线；market 是正式索引分支。功能分支和 dist/candidate-* 用于候选测试，验收合并后清理。已发布版本的标签、资产和市场固定提交不得改写。源码变更先更新 lib/、通过 CI 与宿主矩阵；文档变更不要求重发同一版本。

参见 [迁移说明](docs/native-provider-migration.md)、[开发与排障](docs/development.md)、[安装与升级](docs/install-upgrade.md)。
