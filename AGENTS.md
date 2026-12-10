# dsh-opendesign-go

OpenDesign Go 套餐的 DeepSeek Harness 插件（纯 TypeScript）。`go` 指订阅套餐，不是 Go 语言。

## 常用命令

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest（会先跑 compile）
npm run compile     # 构建 lib/
npm run check:dist  # 校验 lib/ 与源码一致
npm run verify:load # 校验产物能在 Cordis 上挂载
```

发布前必须全绿：`typecheck` → `npm test` → `compile` → `check:dist` → `verify:load`。

## 发版要点

- main 与 market 为长期分支；已合并的临时分支及被替代的候选构建可在验证后删除。正式 tag、Release、市场固定提交不可改写。

- 改版本号必须**同时**改两处：`package.json` 的 `version` 与 `src/config-contract.ts` 的 `PLUGIN_VERSION`。只改一处时 `npm run compile` 会报错并中止（有意校验，防版本漂移）。
- `lib/` 是提交进仓库的构建产物，改源码后要 `npm run compile` 再提交。
- `CHANGELOG.md` 按版本分节，顶部为最新版。

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

single-context. See `docs/agents/domain.md`.

## 架构强约束（v0.1.39）

本项目只负责 OpenDesign 自定义模型厂商自动配置、订阅授权、权益、目录、额度。若手动配置同一厂商时 DSH 已提供某项能力，插件不得重复实现。标准推理、流解析、工具、上下文、性能统计、更新均由 DSH 原生负责。不要增加无实际证据的预算限制、代理或重复账本。保持包名和 Provider ID；正式发行须区分 CI 验证与真实桌面验收；不得声称未实测的行为已经通过。
