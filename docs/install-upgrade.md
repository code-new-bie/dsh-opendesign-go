# 安装与升级

v0.1.40 候选验收期间，当前正式版本 [v0.1.39](https://github.com/code-new-bie/dsh-opendesign-go/releases/tag/v0.1.39)，最低 DSH 0.2.2-rc.5。

本 Fork 保留包名 `dsh-opendesign-go`、provider ID 和 profile entry ID，以兼容原有设置与凭据引用。独立安装使用本仓库主分支，正式版本发布来自 [code-new-bie/dsh-opendesign-go/releases](https://github.com/code-new-bie/dsh-opendesign-go/releases)。

## GitHub 直接安装（推荐）

1. 在 DSH 插件管理器输入 `github:code-new-bie/dsh-opendesign-go`。main 包含与源码对应的预编译产物。
2. 后续可尝试重复输入同一地址覆盖安装；此路径的实际行为由宿主决定。DSH v0.2.2-rc.5 在启用 HMR 且能识别相同已安装 spec 时会拒绝重复安装（already-installed）。GitHub 简写与固定提交的保存形式不同，不保证二者有相同结果。
3. 若被拒绝，不尝试改包名、关闭 HMR 或供应链政策；使用下述原生更新或备份后迁移。
4. 按宿主提示重启并核对原生厂商、账号、模型及额度。

## DSH 原生插件市场（可选）

索引地址：`https://raw.githubusercontent.com/code-new-bie/dsh-opendesign-go/market/market.json`。

在 DSH「插件 → 发现 → 添加索引源」添加并搜索 OpenDesign Go。市场自动使用固定 Git 提交，已安装来源必须满足宿主的原生 Git 更新条件。固定 SHA、同一仓库及可回滚来源的要求由宿主管理，不是插件逻辑。

## 固定提交和 TGZ（可选）

较旧 DSH 可以在 Release 下载 dsh-opendesign-go-X.Y.Z.tgz 和 SHA256SUMS，然后在 PowerShell 校验：

```powershell
$expected = ((Get-Content .\SHA256SUMS -Raw).Trim() -split '\s+')[0]
$actual = (Get-FileHash .\dsh-opendesign-go-X.Y.Z.tgz -Algorithm SHA256).Hash
if ($actual -ine $expected) { throw "SHA-256 mismatch" }
```

将 X.Y.Z 替换为实际版本；校验通过后在 DSH 插件管理页选择 TGZ 的绝对路径。没有公开 Release 时，Actions 候选包可用于测试（登录 GitHub 下载并解压）。

## 更新

优先尝试上述简短 GitHub 地址；已固定 Git 来源的用户也可通过 DSH「插件 → 发现」更新。v0.1.39 起不再提供插件内部升级器。宿主处理固定 Git 来源及恢复流程，不关闭供应链检查。架构迁移后建议完整重启一次 DSH。

更新失败不等于已恢复，只有宿主明确报告恢复成功才显示恢复。若 RPC 中断，在插件管理页核对版本和启用状态，再考虑重试。

## 从旧 TGZ、npm 或上游 Fork 迁移

这些来源及未固定提交的 Git 安装不能保证通过原生 Git 更新转换为独立固定提交安装。不要反复点击升级，也不要运行全局 npm install。

- 先保存会话，备份当前 Profile 的 cordis.patch.yml、package.json、pnpm-lock.yaml 以及已有安全凭据备份（按 DSH 自己的凭据管理方式，不导出明文 Key）。保留旧安装包。
- 先升级 DSH 至支持固定 Git 更新的版本（如果适用）。在 DSH 插件管理页核对现有包名、版本及安装来源。确认备份可用后，通过宿主移除同名旧包，安装发布说明中的固定 Git spec。无法安全迁移时继续用旧包或由宿主恢复。
- 重新启用并核对账号引用、设置、会话模型和额度。若宿主移除插件时清理配置，应通过备份恢复相应配置，不能保证所有宿主版本都原样保留配置。切勿删除凭据文件或清除凭据服务。
- 旧 DSH 没有 Git 更新能力时，保留本地 TGZ 手动迁移流程。只有原生接口明确支持时才启用无额外卸载操作的升级。

## 独立发布流程（维护者）

合并至 main 前必须将 CI 构建的对应 `lib/` 同步进提交；Linux PR/main CI 在重新编译前校验已提交产物，拒绝源码与产物不一致的版本。功能分支仍可独立构建候选包；合并并验收后清理临时分支。已发布标签和市场索引不变。

main 的 Subscription discovery candidate 双平台 CI 成功后，Publish verified Git upgrades 工作流核对准确的构建产物、校验值、预编译文件及固定提交，用 DSH 格式校验器检查市场索引，发布独立 Git 标签、Release 与市场版本。已发布的版本不可覆盖；仅修改文档或工作流不产生新版本。真实桌面验收仍独立于 CI。不提供插件内部更新检查。

请不要使用已经被正式版本替代的 dist/candidate-* 分支安装；正式 Release 的固定 Git 提交和市场索引优先。

本流程不向 npm 发布，不会修改用户机器。v0.1.39 最低支持 DSH 0.2.2-rc.5。卸载前先停用插件，确认原生厂商已移除；不再使用浏览器授权时先清除授权。
