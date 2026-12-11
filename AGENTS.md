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

## 发布

- main 与 market 为长期分支；已合并的临时分支及被替代的候选构建可在验证后删除。正式 tag、Release、市场固定提交不可改写。
- 版本号同步更新 `package.json`、`package-lock.json`（顶层和根包）与 `src/config-contract.ts` 的 `PLUGIN_VERSION`；`npm run compile` 检查包版本与常量是否一致。
- `lib/` 是提交进仓库的构建产物，改源码后要 `npm run compile` 再提交。
- `CHANGELOG.md` 按版本分节，顶部为最新版。
- 新正式 Release 与 market 更新完成后触发 npm scoped 发行，使用 Trusted Publishing；不重复发布已有版本，不为文档或工作流变更增加版本号。

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

single-context. See `docs/agents/domain.md`.

## 架构约束

本项目只负责 OpenDesign 自定义模型厂商自动配置、订阅授权、权益、目录、额度。若手动配置同一厂商时 DSH 已提供某项能力，插件不得重复实现。标准推理、流解析、工具、上下文、性能统计、更新均由 DSH 原生负责。不要增加无实际证据的预算限制、代理或重复账本。保持包名和 Provider ID；正式发行须区分 CI 验证与真实桌面验收；不得声称未实测的行为已经通过。

## 文本质量规范

编写或修改文档、代码注释、测试注释、Prompt、错误提示及用户可见文案时，参考 [prose-standard Skill](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-prose-standard/SKILL.md)。

- 保留完整技术语义和行为契约。
- 删除无意义注释、重复描述和推理过程复述。
- 不因追求简洁而损失必要信息。
- 仅处理当前任务涉及的范围。
- 不自动触发全仓库审计或重构。
