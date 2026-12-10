# Fork v0.1.28 候选版本验收（历史归档）

> 本页记录旧版本测试过程，不再作为安装指引。当前正式安装请参照 [安装与升级](install-upgrade.md)，原生厂商验证参照 [迁移说明](native-provider-migration.md)。历史候选分支可能已删除。

本 Fork 保留原插件包名、provider ID、设置项和凭据引用，减少迁移成本。
原插件及许可证归属保持不变。Fork 不会从原作者 npm 自动更新或自动卸载自身；
请勿在宿主插件市场对这个同名包执行上游更新。

## 安装

在 [候选 CI](https://github.com/code-new-bie/dsh-opendesign-go/actions) 找到
`fix/subscription-model-discovery` 分支上对应最新提交、且状态为成功的
`Subscription discovery candidate`，下载 `dsh-opendesign-go-candidate` artifact，
解压得到 `dsh-opendesign-go-0.1.28.tgz`。先备份 DSH profile 与插件配置；
在宿主支持本地 tarball 安装时选择此文件。不要直接安装未经构建的源码分支，
因为仓库原先提交的 lib 可能与修改后的源码不一致。

候选 CI 执行 npm ci、类型检查、重新编译、产物一致性检查、单元测试和宿主加载验证。
它没有发布到 npm，也不表示真实账号或 DSH 桌面端已经验收。

## 真实订阅目录

在 OpenDesign 网页控制台选择和 API Key 对应的工作空间，
核对 One-click agent setup 的 Model list。
在本机设置环境变量 OPENDESIGN_API_KEY（不要提交到仓库或发送给其他人），
从源码目录运行：

```powershell
node --experimental-strip-types scripts/inspect-subscription.mjs
```

可把控制台实际模型 ID 保存为本机 JSON 数组，再进行只读对比：

```powershell
node --experimental-strip-types scripts/inspect-subscription.mjs --expected .\model-ids.json
```

只请求 GET /models，不发送推理、不自动消耗推理额度，且不输出 API Key。
退出码 0：目录读取成功（若提供 expected 则一致）；1：读取失败；2：参数或环境错误；
3：目录与 expected 不一致。目录可见不等于实际推理必然成功。
如果控制台只展示文本模型，应先比较报告中的 text 路由，不应把媒体目录差异误判为文本权益异常。
请只提交脱敏后的结果；不要提交任何 API Key、会话凭证或完整私有响应。

## 原生「设置 → 模型」和严格模式

在提供 `settings.models.footer` 官方扩展槽的 DSH 版本中，原生模型页底部将出现
OpenDesign 管理面板，和独立设置页共享同一份配置与凭据引用，不新建第二个 provider。
旧宿主没有该槽时保留原独立设置页。

在「套餐模型确认」中可直接选择实际 Go / Plus / Pro / Max 档位，按 2026-12-09 官方定价及额度规则与网关目录取交集；无需填写工作空间 ID。官网名单为随版本维护的快照，不是在线授权接口，名称无法确定映射的模型默认排除。也可以填写当前 Key 对应的工作空间 ID，然后输入从控制台核对的精确模型 ID，
保存后即启用严格模式：文本推理和图像工具仅允许确认名单与成功读取的当前网关目录交集。
目录失败、账号或工作空间不匹配时拒绝调用，不自动切换其他账号。
此名单是操作者的确认，不是服务器返回的授权证明。更换 Key 或套餐后重新核对并确认，
切换工作空间后若名单不匹配必须重新确认。严格模式关闭后恢复原目录模式。
控制台真实剩余量与实际扣减仍以 OpenDesign 为准。

## 桌面验证清单

1. 新安装并保存一个 Go API Key，刷新模型；列表不能展示未经确认的固定目录。
2. 核对模型数量和 ID、上下文/输出上限，以及支持的思考等级。
3. 切换工作空间/账号，确认旧目录不会用于新账号；错误 Key 不应继续显示运行时旧模型。
4. 断网后刷新，核对同一账号历史目录的过期提示；恢复网络后手动刷新。
5. 在选定模型上分别试用实际需要的协议。测试推理会占用订阅额度，应由用户主动发起。
6. 读取额度窗口，确认 workspace 与推理 Key 一致；Coding Plan 倍率只是公开正常倍率参考，
   不是实时扣款。官方 FAQ 与账单说明冲突或未收录的模型标记为待核验。
7. 核对设置页更新链接只指向本 Fork，且不会自动卸载当前插件。

## 仍需完成

真实订阅的模型权限与计费归属、Windows DSH 桌面实际安装及交互验证，
原生 Settings → Models 官方扩展槽在用户当前 DSH 桌面版本中的实际挂载与交互。
不使用自动付费探测或猜测的私有账单接口补齐上述验证。
