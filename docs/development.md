# 开发与排障（v0.1.39）

## 环境与命令

最低 DSH 0.2.2-rc.5，使用 Node.js 24 开发（核心 CI 同时验证 Node.js 22.19.0 与 24）。

```bash
npm ci
npm run typecheck
npm run compile
npm run test:ci
npm run check:dist
npm run test:hosts
```

lib/ 是提交进仓库的编译产物，必须与源码一致。正式版本由通过 CI 的 main 构建、固定 Git 标签和市场索引分发，不覆盖同版本产物。

## 宿主集成验证

scripts/host-matrix.mjs 默认验证 DSH 0.2.2-rc.5 与 0.2.3-alpha.4，包括导出符号、类型、真实 Cordis 挂载及 native-provider-probe.mjs。后者使用真实 SettingsForms/profile/llm-pi-ai 与本地模拟网关，验证原生厂商创建、推理流式响应、请求参数、同账号设置保留、账号切换及停用、其他厂商隔离。它不代表已使用真实 OpenDesign 账号验证全部模型。

## 当前代码职责

| 文件 | 职责 |
| --- | --- |
| src/index.ts | 插件激活、控制面读取、同步及状态 |
| src/provider-profile.ts | 权益和已选模型转换为原生配置 |
| src/provider-settings.ts | 仅修改自身厂商路径，保留同身份原生参数 |
| src/device-auth.ts、browser-grant.ts、browser-login-service.ts | 浏览器授权及凭据 |
| src/catalog.ts、catalog-fetch.ts、entitlement.ts、billing-preflight.ts、model-coverage.ts | 目录及权益 |
| src/model-params.ts、subscription-models.ts | 已知模型元数据、官方常规倍率快照 |
| src/browser-quota.ts、usage.ts、usage-contract.ts、vela-billing.ts | 官方额度及兼容通道 |
| src/client/ | 设置页与原生 dock 额度胶囊 |

adapter、独立协议处理、账本、会话扫描、更新控制等旧源码目前为迁移/回归保留，不挂载为通用运行链路。新需求必须符合 [架构边界](../PLAN.md)。

## 本地挂到桌面端调试

桌面端 profile 由 Electron 应用管理，手工编辑容易半装。仓库提供了三个脚本：

```bash
# 校验 profile 是否具备加载本插件的四个必要条件
node scripts/verify-profile.mjs --profile desktop

# 把构建产物拷贝进已安装的 profile，并按摘要校验拷贝确实落地
node scripts/sync-profile.mjs --profile desktop

# 用目录 junction 让 profile 里的包就是本 checkout（推荐，之后只需 npm run compile）
node scripts/link-profile.mjs --profile desktop
```

这三个脚本都会拒绝在桌面端运行时执行：运行中替换目录会让宿主指向一个不存在的路径。

`sync-profile.mjs` 按 SHA-256 校验拷贝结果，不是「cp 返回 0 就算成功」——profile 可以从它自己的依赖声明被重建，一次看似成功的拷贝随后被覆盖，与插件 bug 无法区分。这个坑在开发期重复出现过好几轮。

## 排障

### 模型未出现

打开 OpenDesign Go「概览 → 原生厂商同步」。先检查启用状态、当前授权与已选模型；再查看实际注入与预计注入是否一致。网关目录数和套餐覆盖数不必与注入数相等。使用「复制诊断」获取脱敏信息。

在 DSH「设置 → 模型」确认 OpenDesign Go 自定义厂商是否存在。宿主配置不可写、基础配置同名冲突、旧逐模型协议不一致时，按具体诊断修复。不要通过重复注册或独立代理规避。

### 额度读取失败

浏览器账号首先检查设备授权、当前工作空间和读取错误。手动账号需要选择有效的 vela 或控制台会话来源；没有额度来源不代表余额为零。详见 [额度](quota.md)。不同身份不共用读数。

### 插件加载、更新与卸载

若 profile 半安装或设置镜像未下发，使用 verify-profile.mjs 核查，必要时通过宿主插件管理恢复，不手工修改宿主安装产物。升级/卸载详见 [安装与升级](install-upgrade.md)。卸载前先停用并确认厂商移除。

### 日志

优先使用设置页脱敏诊断及 DSH 日志。Windows 桌面端历史路径为 %APPDATA%/@deepseek-ai/dsh-desktop/logs；不要公开密钥、完整授权记录或私有响应。

## 测试关注点

provider-profile.spec.ts、provider-settings.spec.ts、section-render.spec.ts、subscription-models.spec.ts 验证原生配置、模型口径、倍率；授权及额度测试验证身份隔离。旧适配器测试仅用于回归参考。真实桌面验收请参照 [迁移说明](native-provider-migration.md)。

历史开发排障与模块资料见 [历史记录（v0.1.39 发布时保留的旧文档）](https://github.com/code-new-bie/dsh-opendesign-go/blob/b141b424f24a1b11d2e680bc944ef476e9a86f22/docs/development.md)。
