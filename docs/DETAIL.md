# Session capability toggle

Choose which tools one conversation may use. The switch lives under the message
composer as a compact `工具 12/35` button that expands into a checkbox list.

## What it does

- Lists the tools **this session** can actually reach, with a Chinese label and
  the Host's own description. The list is read from the session's composed view,
  so a preset that mounts fewer plugins shows fewer tools — the global catalogue
  alone is not used, because built-in tools live in the preset scope.
- A tool that is currently switched off stays in the list, so it can be switched
  back on; masking never makes an entry disappear.
- Stores one disabled set per session, so a restart, resume, or plugin reload
  keeps the choice. New tools that appear later are enabled by default.
- Hides a disabled tool from the model: the tool leaves the tool list and its
  schema, so no tokens are spent on it and it cannot be called.
- Denies a disabled tool at execution time as a second layer, which also covers
  tools a plugin registered on the agent's own scope — those cannot be masked by
  a visibility restriction.
- Applies to every session and every agent preset, **except** the presets listed
  in `excludePresets` (default: `heart`). See "Coexistence" below.

## How to use it

1. Open a conversation and click the `工具 n/m` button under the composer.
2. The panel opens as a floating overlay anchored to that button, so it never
   pushes the composer or the transcript around. Click outside it or press `Esc`
   to close.
3. Tools are grouped into collapsed headings, so the panel opens to a couple of
   dozen short rows instead of one long list. Click a heading to expand it.
4. A group whose tools are partly off opens by itself and shows `已关 n`, so the
   things you changed stay in sight.
5. Type in `搜索工具…` to filter by tool name, label, or description; matching
   groups expand automatically.
6. Clear the checkbox of any tool this conversation should not use.
7. The change is durable immediately and takes effect for the next model step.

## How tools are grouped

Two tiers first, then buckets inside each, because an inventory that only fits
one machine is worse than none:

- **原生能力 (native)** (`lib/catalog.js`) covers the tools that ship with the
  Host. Those get a curated bucket title and, where one is known, a Chinese
  display name.
- **插件能力 (plugin)** covers everything else — plugin and MCP tools this build
  has never heard of. Each is bucketed by its own name prefix, and the bucket
  title is that prefix verbatim (`acme_widget_deploy` lands under `acme`). **No
  display name is invented**: an unknown tool keeps its identifier, because a
  wrong translation hides what the tool actually does. Single-member buckets are
  folded into `其它` rather than getting a heading of their own.

A published bundle's tool may still get a curated label and bucket when it is
widely known — `analyzeImage` from `dsh-providers-hub`, for example, is labelled
`分析图片` — but it stays in the plugin tier, because it arrives by installation
rather than with the Host. A curated bucket is never folded into `其它`, even if
it holds only one tool.

The two tiers are separate sections in the panel, so "what does the Harness give
me" and "what did someone install here" never blur together:

```
▸ 原生能力  37
▸ 插件能力  17
```

Both are collapsed by default; a search expands whatever it matches.

So a fresh installation groups itself correctly with no editing, and only the
names it does not know stay in English.

### Conditional native tools

A few Host tools only register under some compositions. `read_image`, for
example, needs a mounted attachment store **and** an image-capable model route;
without either it is simply absent. That is normal, not a fault of this plugin.

Rather than leave a silent gap, the snapshot reports such tools under `missing`:

```
未注册：读取图片（当前模型或组合不支持图片输入）
```

The panel shows that line at the bottom, so an absent row gets an explanation
instead of being mistaken for a tool this plugin switched off. The tool is never
invented in the checkbox list — a switch for a tool that does not exist would be
worse than the gap.

## New tools are picked up while a session is live

A plugin that loads later, or an MCP server that connects mid-session, adds tools
that did not exist when the mask was installed. The Host emits `tools/change`,
and the plugin rescans every live agent (`lib/rescan.js`), so a newly added tool
is subject to the stored policy immediately instead of staying visible until the
next restart.

The rescan refuses to re-enter: installing a restriction emits `tools/change`
itself, and without the guard one pass would start the next. One failing agent
does not stop the rest — it is logged and skipped.

## Tools that are off no matter what

`alwaysDeny` takes exact names or a `prefix*` pattern and differs from a switch
in three ways:

| | a switch | `alwaysDeny` |
|---|---|---|
| shown in the panel | toggleable | locked, labelled 强制关闭 |
| applies to a brand-new session | only once you uncheck it | yes, with no stored policy |
| written to `policies.json` | yes | never |

Nothing is written for a forced tool, so deleting the rule restores the tool
without leaving a stale switch behind. The shipped sample rule lists the
namespaces a persona/diary setup typically registers. If such a plugin is already
scoped to its own preset, this is a belt-and-braces rule: an ordinary coding
session keeps those tools out even if one of those plugins ever registers one
globally.

To rename things for a specific installation, use configuration instead of code:

```yaml
config:
  groups:
    acme: 部署工具        # group title, keyed by name prefix
  labels:
    acme_widget_deploy: 部署组件   # display name, keyed by exact tool name
```

Both maps are optional, malformed values are ignored, and an override only
affects the names it lists.

Labels and buckets are resolved on the Host and sent with the snapshot, so the
browser bundle holds no tool names at all — a test fails if a namespace table
creeps back into `client.js`.

## Panel state

- The panel re-reads on every open, so a change made in another window — or a
  session that has since gone live — is reflected.
- A tool added while the session is live is rescanned into the policy; a tool
  that a policy names but the session cannot reach is dropped with a log line
  rather than breaking the whole mask.
- Nothing is off by default: `工具 54/54` means the plugin is installed and
  doing nothing. Isolation only happens for the tools you uncheck.
- `live: false` in the response means the session has no live agent yet; the
  panel says so instead of presenting the global catalogue as this session's
  own tool list.

## Limits you should know

- **This is a convenience switch, not a security boundary.** A plugin running in
  the same Host can still read files, reach the network, or change this policy.
  Use a separate profile with its own `DSH_HOME` when you need real isolation
  between workloads.
- The panel's route declares `auth: 'anonymous'` so the browser panel can reach
  it. That is a deliberate declaration, not a missing check: the route only reads
  and writes one session's disabled-tool list inside the profile, and the page
  itself still sits behind whatever authentication the Host applies to the app.
  Anyone who can reach the Host can change the policy.
- A tool registered on an agent's own scope is denied at execution time but can
  remain in the model's tool list, because a visibility restriction cannot mask
  scope-local registrations.
- DSH 0.4 reserves `run_code` (the PTC program entry) for `tools.restrict()`: a
  deny list naming it is rejected and would fail the whole mask. This plugin
  keeps it out of the mask (`RESTRICT_EXEMPT` in `lib/policy.js`); switching it
  off still denies its execution through the guard.
- Disabling a tool here does not stop a plugin from running in the background,
  hiding its own UI, or writing to disk.
- A session with no live agent has no composed view, so the panel falls back to
  the global catalogue and says so. Tools still apply the moment the session
  starts.

## Coexistence with a preset that owns its tools

Some presets run a second guard that installs its own `restrict` and `guard` on
every session bound to them. Two policies on one session intersect, and the
narrower one wins silently — indistinguishable from a bug. So this plugin
stands aside for the presets named in `excludePresets` (default `heart`, a common
name for a personality preset):

| | heart session | other session |
|---|---|---|
| `restrict` | not installed | installed |
| `guard` | returns `undefined` (allow) | applies the policy |
| panel | **not rendered at all** | checkboxes |
| write | `409`, nothing stored | stored |

The panel is hidden rather than shown read-only: a switchboard that cannot do
anything only invites "is this on or off?".

Editing `excludePresets` to `[]` makes this plugin manage `heart` too — stop the
other guard first, or both will fight over the same session.

## Compatibility

Tested against DSH `0.2.2-rc.5`, `0.3.0-rc.1` and `0.4.0-rc.1`. Host changes
that affect this plugin are handled rather than worked around:

| DSH change | What would break | What this plugin does |
|---|---|---|
| 0.3: `ctx.tools.schemas(scope)` removed, `ctx.tools.getAll(scope)` added | the panel listed no tools, falling back to the global catalogue | reads through `lib/catalogue.js`, which prefers `getAll` and still accepts `schemas` |
| 0.3: a `webServer` route without `auth` now defaults to `"required"` | the panel's fetch received `401` instead of state | the route declares `auth: 'anonymous'` explicitly |
| 0.4: `tools.restrict()` rejects the reserved PTC entry `run_code` by throwing | one stored `run_code` switch would fail the whole visibility mask | `lib/policy.js` filters `RESTRICT_EXEMPT` names out of `resolveDeny` / `mergeDeny`; the guard still denies its execution |
| 0.4: new native tools (`apply_patch`, `terminal_*`, `team_task_*`, `session_*`, `document_*`, `change_host`, `cordis_inspect`, …) | they fell into 插件能力 under raw prefixes | added to `lib/catalog.js` with labels and two new groups 会话 / 文档 |

The rest of the seams were re-audited against the 0.4.0-rc.1 sources: `getAll`
still takes the viewing scope as its argument (now documented as the agent
itself), `restrict()` still requires a scoped context and accepts arbitrary
deny names, `guard()` is still a root-context monotonic denial, `tools/change`,
`agents.get/list`, `agent/created` / `agent/disposed` and
`agentPresets.composedPreset(agent.ctx)` are unchanged, and
`conversation.composer.dock` is still a session-scoped slot whose entries
receive `sessionId`.

These are pinned by tests. `test/catalogue.test.js` runs the full version matrix,
`test/route-registration.test.js` asserts the route declares its policy and
that neither Host method is called directly from `index.js`, and
`test/dsh-0.4.test.js` covers the `run_code` exemption, the refreshed native
catalogue and the client slot registration — a later rename then fails one test
instead of emptying the panel silently.

`getAll` returns tool definitions and `schemas` returns projected JSON schemas.
Both carry `name` and `description`, which is all the panel reads, so one code
path serves both releases.

The panel floats through `react-dom`'s `createPortal` when that module resolves,
and renders in place otherwise. DSH 0.3 lists only `React` among the client
builtins, so the in-place path is the supported fallback rather than a
degradation to rely on.

