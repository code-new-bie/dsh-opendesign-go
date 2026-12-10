# 安装与升级

当前正式版本 [v0.1.39](https://github.com/code-new-bie/dsh-opendesign-go/releases/tag/v0.1.39)，最低 DSH 0.2.2-rc.5。

本 Fork 保留包名 `dsh-opendesign-go`、provider ID 和 profile entry ID，以兼容原有设置与凭据引用。独立安装使用本仓库主分支，正式版本发布来自 [code-new-bie/dsh-opendesign-go/releases](https://github.com/code-new-bie/dsh-opendesign-go/releases)。

## DSH 原生插件市场（推荐，安装与更新统一）

索引地址：`https://raw.githubusercontent.com/code-new-bie/dsh-opendesign-go/market/market.json`。

在 DSH「插件 → 发现 → 添加索引源」粘贴该 JSON 地址，搜索 OpenDesign Go。若没有发现页，先启用 DSH 自带的自定义插件索引组合包。首次安装由市场自动传入固定 Git 提交；以后刷新市场并点击「更新」，由 DSH 原生管理器替换及恢复。无需复制长哈希，也不需要每次卸载。

已通过简短 Git 地址安装的用户，先查看发现页是否出现「更新」。只有 DSH 将现有来源标记为 `update: git`（固定提交且同一仓库）时才能原地升级。如果宿主保存的是浮动 Git 地址、TGZ 或 npm 来源，市场不能强制转换：备份后仅需迁移一次至市场安装方式，之后由原生更新管理。不要删除凭据文件。

## 直接安装（备用）

1. 在 DSH 插件管理器输入 `github:code-new-bie/dsh-opendesign-go` 即可从包含对应预编译产物的默认分支在线安装。如需精确版本和原生升级（本插件要求 DSH 0.2.2-rc.5 及以上），改用正式 Release 说明内的固定提交 Git spec。
2. 在 DSH 插件管理页添加插件并启用。宿主会进行包身份、版本兼容性及供应链检查。不关闭这些检查。
3. 保存会话并按宿主提示重启，在 OpenDesign Go → 连接与账号 配置凭据。

较旧 DSH 可以在 Release 下载 dsh-opendesign-go-X.Y.Z.tgz 和 SHA256SUMS，然后在 PowerShell 校验：

```powershell
$expected = ((Get-Content .\SHA256SUMS -Raw).Trim() -split '\s+')[0]
$actual = (Get-FileHash .\dsh-opendesign-go-X.Y.Z.tgz -Algorithm SHA256).Hash
if ($actual -ine $expected) { throw "SHA-256 mismatch" }
```

将 X.Y.Z 替换为实际版本；校验通过后在 DSH 插件管理页选择 TGZ 的绝对路径。没有公开 Release 时，Actions 候选包可用于测试（登录 GitHub 下载并解压）。

## 更新

通过 DSH「插件 → 发现」更新；v0.1.39 起不再提供插件内部升级器。宿主处理固定 Git 来源及恢复流程，不关闭供应链检查。架构迁移后建议完整重启一次 DSH。

更新失败不等于已恢复，只有宿主明确报告恢复成功才显示恢复。若 RPC 中断，在插件管理页核对版本和启用状态，再考虑重试。

## 从旧 TGZ、npm 或上游 Fork 迁移

这些来源及未固定提交的 Git 安装不能保证通过原生 Git 更新转换为独立固定提交安装。不要反复点击升级，也不要运行全局 npm install。

- 先保存会话，备份当前 Profile 的 cordis.patch.yml、package.json、pnpm-lock.yaml 以及已有安全凭据备份（按 DSH 自己的凭据管理方式，不导出明文 Key）。保留旧安装包。
- 先升级 DSH 至支持固定 Git 更新的版本（如果适用）。在 DSH 插件管理页核对现有包名、版本及安装来源。确认备份可用后，通过宿主移除同名旧包，安装发布说明中的固定 Git spec。无法安全迁移时继续用旧包或由宿主恢复。
- 重新启用并核对账号引用、设置、会话模型和额度。若宿主移除插件时清理配置，应通过备份恢复相应配置，不能保证所有宿主版本都原样保留配置。切勿删除凭据文件或清除凭据服务。
- 旧 DSH 没有 Git 更新能力时，保留本地 TGZ 手动迁移流程。只有原生接口明确支持时才启用无额外卸载操作的升级。

## 独立发布流程（维护者）

合并至 main 前必须将 CI 构建的对应 `lib/` 同步进提交；Linux PR/main CI 在重新编译前校验已提交产物，拒绝源码与产物不一致的版本。功能分支仍可独立构建候选包；合并并验收后清理临时分支。已发布标签和市场索引不变。

main 的 Subscription discovery candidate 双平台 CI 成功后，Publish verified Git upgrades 工作流核对准确的构建产物、校验值、预编译文件及固定提交，用 DSH 格式校验器检查市场索引，发布独立 Git 标签、Release 与市场版本。已发布的版本不可覆盖；仅修改文档或工作流不产生新版本。真实桌面验收仍独立于 CI。草稿、预发布、没有完整安装产物的 Release 不参与插件内部更新检查。

请不要使用已经被正式版本替代的 dist/candidate-* 分支安装；正式 Release 的固定 Git 提交和市场索引优先。

本流程不向 npm 发布，不会修改用户机器。v0.1.39 最低支持 DSH 0.2.2-rc.5。卸载前先停用插件，确认原生厂商已移除；不再使用浏览器授权时先清除授权。
