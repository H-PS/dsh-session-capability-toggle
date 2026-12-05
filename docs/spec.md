# dsh-session-capability-toggle — 设计规格（v2）

> 状态：待评审 · 目标 DSH `0.2.2-rc.5`（本机 desktop profile 实测版本）
> 定位：**防误调的工具能力勾选器**，不是安全沙箱。

## 1. 问题与目标

会话里装了太多插件后，模型会被无关工具干扰（schema 占 token、误调用）。
需要一个**挂在聊天输入框上的前端面板**，按会话自由勾选可用工具，并保证：

- 勾掉的工具**模型看不见**（工具表/schema 消失）；
- 勾掉的工具**调不动**（执行层兜底，即使靠消息注入或 resume 漏进来）；
- 状态**按会话持久化**，resume / 分叉后自动恢复；
- 隔离逻辑**可离线单测**（这是 HEART 现有 guard 的最大痛点：只能连真宿主测）。

### 非目标（明确不做）

- ❌ 不隐藏已装插件的 UI（同进程无法按会话隐藏面板/图标）。
- ❌ 不拦插件后台写盘（那是进程级权限问题）。
- ❌ 不做「按会话加载/卸载插件代码」——官方 `agent-preset-locked` 是网关强制的产品规则，社区所有绕法都是实验性的。真隔离靠独立 profile，见 §9。
- ❌ 不是安全边界。恶意插件仍在进程内。/ 面板上明示这一点。

## 2. 架构

```
┌─────────────────────────── Client（Web GUI） ───────────────────────────┐
│ conversation.composer.dock  → 面板（勾选列表）                          │
│ conversation.input.left     → 紧凑 chip（"工具 12/35"）                 │
│ 读取：useProjection('capabilityToggle')   写入：ctx.remote.capabilityToggle.set │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │ @Remote
┌─────────────────────────── Host ─┴──────────────────────────────────────┐
│ ① policy-engine.js      纯函数：resolveMask(policy, catalog) → {allow,deny} │
│ ② session projection    sessionProjections.register({key:'capabilityToggle'}) │
│ ③ visible adapter       agent-scope tools.restrict({allow|deny})          │
│ ④ exec guard            root-scope tools.guard(exec => deny?)             │
│ ⑤ entries               command `/tools` + model tool `capability_toggle` │
└──────────────────────────────────────────────────────────────────────────┘
```

**分层理由**：①无 DSH 依赖可离线测；②持久化用官方投影（随 transcript 重放，不进 profile 全局态）；③④各管一个面；⑤三个入口共用一套 action。

## 3. 数据模型

投影 key：`capabilityToggle`，状态：

```js
{
  v: 1,
  preset: 'heart',            // 该策略所属 preset；null = 所有会话
  mode: 'allowlist',          // 'allowlist' | 'denylist'
  allow: ['read','grep'],     // mode=allowlist 时生效
  deny: ['web_search'],       // mode=denylist 时生效
  updatedAt: 1730000000000
}
```

- 无状态 = 不限制（默认放开，零侵入）。
- `mode` 二选一：allowlist 更适合"人格会话只要 5 个工具"，denylist 更适合"coding 会话只关掉 3 个"。

会话事件（`SessionEventMap` 增补）：

```ts
'capability-toggle/policy': { policy: Policy | null }
```

`apply(state, event)`：遇 `capability-toggle/policy` 直接替换；其余事件返回原 state（引用不变，投影只在 `Object.is` 变化时通知）。

**wire**（让前端可读）：

```js
wire: {
  viewSchema: z.object({ v: z.number(), mode: z.string(), allow: z.array(z.string()),
                         deny: z.array(z.string()), preset: z.string().nullable() }),
  view: s => ({ v: s.v, mode: s.mode, allow: s.allow, deny: s.deny, preset: s.preset }),
  summary: true,
}
```

## 4. 执行面（guard）

在**插件根 ctx** 注册一次（生命周期跟宿主走，不跟 agent 生死绑 → 规避 `inactive context`）：

```js
ctx.tools.guard((exec) => {
  const policy = handle.stateOf(exec.agent.session)   // 同步、廉价
  if (!policy) return undefined                        // 不限制 → 放行
  if (!appliesTo(exec.agent, policy)) return undefined  // preset 不匹配 → 放行
  const name = exec.name                               // 以运行时契约为准
  const allowed = policy.mode === 'allowlist'
    ? policy.allow.includes(name)
    : !policy.deny.includes(name)
  return allowed ? undefined : `session capability policy: tool "${name}" is disabled for this session`
})
```

契约要点（已核实）：

- `guard` 返回 `undefined` 才放行，**返回任何其它值即拒绝理由**；无 allow 语义，单调拒绝。
- `checkGuards` 检查 global + 该 agent 继承链 → 根 ctx 注册的 guard 覆盖所有会话。
- **豁免**：guard 自身、命令、以及不经过 tools 管线的内部调用不受影响。

## 5. 可见面（restrict）

对每个 live agent，在**它自己的 `agent.ctx`** 上装：

```js
const dispose = agent.ctx.tools.restrict(
  policy.mode === 'allowlist' ? { allow: policy.allow } : { deny: policy.deny }
)
```

- 必须在 scoped ctx，否则 `tools.restrict() requires a scoped context`。
- 掩码按 scope 链**取交集**；scope 自身注册的工具**始终可见**（无解，UI 标灰注明）。
- 重算时机：`agent/created`（同步，实测工具加入→请求只有 ~20ms，**不能去抖**）+ `tools/change` + 800ms 轮询兜底 + `agent/disposed` 摘除。
- **`inactive context` 处理（保留 HEART 的修复）**：捕获后 `forgetAgent` + `return`，**不重试、不写审计**（否则就是 HEART 遇到的审计洪水）。

## 6. Host API

服务名 `capabilityToggle`：

| 方法 | 签名 | 说明 |
|---|---|---|
| `@Remote read` | `read(agent: Agent) → Policy \| null` | 读当前会话策略 |
| `@Remote set` | `set(agent: Agent, policy: Policy \| null) → Promise<void>` | 写策略：`agent.session.append('capability-toggle/policy', {policy})` |
| `catalog` | `catalog(agent: Agent) → string[]` | 当前会话可见工具名（用 `tools.schemas(scope)`，**不是** `tools.list()`——后者在真实会话为空） |
| `apply` | `apply(agent: Agent) → void` | 立即重算该 agent 的 restrict |

`set` 之后必须触发重算（restrict 不会自己更新），并 `emit('tools/change')`。

## 7. 前端

### 7.1 面板（`conversation.composer.dock`）

- `scope: session`，standardProps 已提供 `sessionId` / `useProjection` / `useSessionAccess` / `useChat`。
- 结构：标题行（"会话工具 · 12/35"+ 全选/全不选）→ 按来源分组（内置 / 插件 / MCP）→ 每项 checkbox + 名称 + 一行描述。
- 只读工具调用 `catalog`；勾选调用 `set`。
- 权限：用 `useSessionAccess(sessionId, 'capabilityToggle.set')` 决定是否可编辑，不可编辑时降级为只读。
- 底部一行灰字：**"本开关只限制模型可见与可调的工具，不是安全沙箱。"**

### 7.2 Chip（`conversation.input.left`）

紧凑显示 `12/35`，点击展开面板。`scope: session`。

### 7.3 浮层

若需要 popover：必须 **portal 到 document body**（docked composer 会裁剪 overflow）。

## 8. 测试策略

| 层 | 方式 | 用例 |
|---|---|---|
| ① 纯引擎 | node:test / vitest，零 DSH 依赖 | allowlist/denylist/无策略/preset 不匹配/未知工具名/空列表；**这是回归主战场** |
| ② 投影 | 假 `Session.append` + `apply` 折叠 | 事件重放、resume 后状态恢复、stateVersion 不匹配丢弃 |
| ③④ 适配器 | 桩 `tools` 服务 | restrict 调用参数正确；`inactive context` 只记录一次、不重试、不刷审计 |
| 前端 | 手动 + 快照 | 面板渲染、勾选往返、只读降级 |

**验收门槛**：任何一条"勾掉的工具仍出现在 `tools.schemas` 或被成功执行"即视为失败。

## 9. 交付与第二层（真隔离）

- **第一层（本插件）**：防误调。
- **第二层（部署）**：要"别的插件根本不加载"，靠**独立 DSH_HOME + 干净 profile**。交付一个 `scripts/new-isolated-profile.mjs`（生成独立 profile 目录 + 最小 `dsh.profile.bundles`）和 README 说明。这不是插件代码能提供的隔离，文档里写清边界，不做假隔离。

## 10. 里程碑

| # | 内容 | 完成判据 |
|---|---|---|
| M0 | **探针**：JS 插件里 append 自定义事件 + 注册自定义投影 key（含 wire），确认能持久化、resume 后可读 | 一个脚本跑通，日志有状态回读 |
| M1 | 纯引擎 + 单测 | 用例全绿 |
| M2 | Host：投影 + restrict + guard + Remote + 两个入口 | 单元测试全绿；heart 会话工具面收窄 |
| M3 | Client：dock 面板 + chip | GUI 里能勾选并即时生效 |
| M4 | 打包：`dsh.client` 声明 + bundle + README；装到**测试 profile**（非 desktop）验证 | 冷启动后仍生效 |

## 11. 残留风险（必须在 M0 收口）

1. **JS 插件无 `declare module`**：自定义事件类型在回放/校验层是否按字符串放行，未实测。失败退路：投影只折叠**已有事件**（如把策略写进 `developer/message` 的隐藏字段），或退回 sidecar JSON（HEART 已证明可行）。
2. `restrict` 的 `inactive context` 陷阱**依然存在**（它必须装在 agent scope），§5 的捕获逻辑不可省。
3. 客户端产物需 `dsh.client` + 构建；HMR 需 `pnpm run dev:web` 同时跑，否则改前端要重建 + 刷新。
4. `agent` scope 注册的工具**无法**被 restrict 隐藏，只能被 guard 拒绝——面板需标灰并给原因。

## 12. 与现有实现的关系

- **抄**：`dsh-gadget` 已验证的 `agent/created|disposed|tools/change` 重算骨架、按 session 记忆、三入口。
- **补**：它自认"agent scope 注册的工具关不掉"→ 用 guard 补；它无 UI 面板 → 补 dock；它纯工具面 → 补"执行面全局 guard"消掉 inactive context 时序问题。
- **不复用**：HEART `dsh-personality-agent-guard` 的 preset 硬编码（本项目按会话/按 preset 双维度可配）。
