/**
 * Turn a flat tool list into display metadata: a Chinese label and a group.
 *
 * Two tiers, because one table cannot serve every installation:
 *
 * 1. **原生能力 (native)** — tools that ship with DeepSeek Harness itself. Every
 *    install has them, so their labels and buckets are curated here and are
 *    portable.
 * 2. **插件能力 (plugin)** — everything else (bundles, MCP servers, third-party
 *    plugins). Their set differs per machine, so they are bucketed by their own
 *    name prefix and titled with that prefix verbatim. Never invent a Chinese
 *    name for a namespace we do not recognise: a wrong translation is worse
 *    than an English identifier.
 *
 * The tier is part of every bucket descriptor, so the panel can show the two as
 * separate sections instead of one flat list.
 *
 * Both tiers can be overridden from config (`labels` for single tools, `groups`
 * for prefixes), which is where machine-specific vocabulary belongs.
 *
 * Pure: no DSH imports, no I/O.
 */

/** Curated groups for native tools. */
const NATIVE_GROUPS = {
  fs: { title: '文件', order: 10 },
  shell: { title: '执行', order: 20 },
  web: { title: '网络', order: 30 },
  agent: { title: '子代理', order: 40 },
  task: { title: '定时任务', order: 50 },
  job: { title: '后台作业', order: 60 },
  goal: { title: '目标', order: 70 },
  ui: { title: '交互', order: 80 },
  image: { title: '图像', order: 90 },
  env: { title: '环境', order: 100 },
  skill: { title: '技能', order: 110 },
  workflow: { title: '工作流', order: 120 },
  session: { title: '会话', order: 125 },
  document: { title: '文档', order: 128 },
  runtime: { title: 'DSH 运行时', order: 130 },
}

/**
 * Curated labels for tools that ship with the Host.
 *
 * Membership in this table is what marks a tool as native. Anything absent is
 * derived from its own name, so this table must stay limited to tools every
 * installation has — or that a Host release ships as one of its own packages.
 * Entries an older release used but the current one dropped stay listed so the
 * panel still reads correctly when pointed at an older Host.
 */
const NATIVE_TOOLS = {
  read: { label: '读取文件', group: 'fs' },
  write: { label: '写入文件', group: 'fs' },
  edit: { label: '编辑文件', group: 'fs' },
  apply_patch: { label: '应用补丁', group: 'fs' },
  str_replace_editor: { label: '文本替换编辑器', group: 'fs' },
  glob: { label: '查找文件', group: 'fs' },
  grep: { label: '搜索内容', group: 'fs' },
  pwsh: { label: '执行命令', group: 'shell' },
  bash: { label: '执行命令（bash）', group: 'shell' },
  terminal_open: { label: '打开终端', group: 'shell' },
  terminal_send: { label: '终端输入', group: 'shell' },
  terminal_read: { label: '读取终端输出', group: 'shell' },
  terminal_signal: { label: '向终端发信号', group: 'shell' },
  terminal_close: { label: '关闭终端', group: 'shell' },
  terminal_list: { label: '列出终端', group: 'shell' },
  web_fetch: { label: '抓取网页', group: 'web' },
  web_search: { label: '网络搜索', group: 'web' },
  subagent: { label: '派生子代理', group: 'agent' },
  subagent_fork: { label: '派生（继承上下文）', group: 'agent' },
  send_message: { label: '给代理发消息', group: 'agent' },
  wait_agent: { label: '等待代理', group: 'agent' },
  list_agents: { label: '列出代理', group: 'agent' },
  interrupt_agent: { label: '中断代理', group: 'agent' },
  list_subagent_models: { label: '代理可用模型', group: 'agent' },
  team_task_create: { label: '创建团队任务', group: 'agent' },
  team_task_list: { label: '列出团队任务', group: 'agent' },
  team_task_get: { label: '查看团队任务', group: 'agent' },
  team_task_update: { label: '更新团队任务', group: 'agent' },
  schedule_create: { label: '创建定时任务', group: 'task' },
  schedule_edit: { label: '修改定时任务', group: 'task' },
  schedule_list: { label: '列出定时任务', group: 'task' },
  schedule_view: { label: '查看定时任务', group: 'task' },
  job_list: { label: '列出后台作业', group: 'job' },
  job_output: { label: '读取作业输出', group: 'job' },
  job_kill: { label: '终止后台作业', group: 'job' },
  create_goal: { label: '创建目标', group: 'goal' },
  get_goal: { label: '读取目标', group: 'goal' },
  update_goal: { label: '更新目标', group: 'goal' },
  ask_user_question: { label: '询问用户', group: 'ui' },
  present: { label: '展示交付物', group: 'ui' },
  todo_write: { label: '写入待办清单', group: 'ui' },
  sidebar_open: { label: '在侧栏打开', group: 'ui' },
  read_image: { label: '读取图片', group: 'image' },
  working_directory: { label: '切换工作目录', group: 'env' },
  load_workspace_dependencies: { label: '加载工作区依赖', group: 'env' },
  change_host: { label: '切换执行主机', group: 'env' },
  list_host: { label: '列出执行主机', group: 'env' },
  skill: { label: '加载技能', group: 'skill' },
  workflow: { label: '编排工作流', group: 'workflow' },
  session_send_message: { label: '向会话发消息', group: 'session' },
  session_search: { label: '搜索会话', group: 'session' },
  session_event_search: { label: '搜索会话事件', group: 'session' },
  session_trace: { label: '追踪会话', group: 'session' },
  session_event_trace: { label: '追踪会话事件', group: 'session' },
  session_event_read: { label: '读取会话事件', group: 'session' },
  document_render: { label: '渲染文档', group: 'document' },
  document_convert: { label: '转换文档', group: 'document' },
  document_recalculate: { label: '重算文档', group: 'document' },
  plugin_manager: { label: '插件管理', group: 'runtime' },
  cordis_inspect: { label: '运行时探查', group: 'runtime' },
  cordis_inspect_list: { label: '列出运行时探查器', group: 'runtime' },
  cordis_inspect_query: { label: '运行时探查', group: 'runtime' },
  run_code: { label: '运行程序（PTC）', group: 'runtime' },
}

/**
 * Native tools that ship with the Host but only register under some
 * compositions, so their absence is normal rather than a fault.
 *
 * `read_image` is the known case: it registers only when an attachment store is
 * mounted *and* the active route can take image input. Listing them separately
 * lets the panel say "not registered here" instead of silently showing one
 * image tool where the user expects two.
 */
const CONDITIONAL_NATIVE = {
  read_image: '当前模型或组合不支持图片输入',
}

/**
 * Labels for tools of published third-party bundles.
 *
 * Membership here does **not** make a tool native: the tier stays `plugin`,
 * because the tool arrives by installation, not with the Host. Only the label
 * and bucket are curated, which is safe for a bundle anyone can install.
 */
const KNOWN_PLUGIN_TOOLS = {
  analyzeImage: { label: '分析图片', group: 'image' },
}

const CORE = { id: 'core', title: '基础', order: 0 }
const OTHER = { id: 'other', title: '其它', order: 999 }

/**
 * The two top-level tiers.
 *
 * Kept separate because they answer different questions: "what does the Harness
 * itself give me" versus "what did someone install here". Mixing them into one
 * list is what makes a 54-tool panel unreadable.
 */
const TIERS = {
  native: { id: 'native', title: '原生能力', order: 0 },
  plugin: { id: 'plugin', title: '插件能力', order: 1 },
}

/** Derived buckets sort after every native one but before "其它". */
const DERIVED_ORDER = 500

function readOverrides(overrides) {
  const labels = overrides !== null && typeof overrides === 'object' ? overrides.labels : undefined
  const groups = overrides !== null && typeof overrides === 'object' ? overrides.groups : undefined
  return {
    labels: labels !== null && typeof labels === 'object' ? labels : {},
    groups: groups !== null && typeof groups === 'object' ? groups : {},
  }
}

/** Build one bucket descriptor; ids are namespaced by tier so they stay unique. */
function bucketOf(tier, id, title, order, native, curated = false) {
  const meta = TIERS[tier]
  return {
    id: `${meta.id}:${id}`,
    title,
    order,
    native,
    curated,
    tier: meta.id,
    tierTitle: meta.title,
    tierOrder: meta.order,
  }
}

/**
 * Describe one tool: its label, its bucket, and which tier both belong to.
 *
 * @param {string} name
 * @param {{ labels?: Record<string,string>, groups?: Record<string,string> }} [overrides]
 * @returns {{ label: string, group: { id: string, title: string, order: number, native: boolean, tier: string, tierTitle: string, tierOrder: number } }}
 */
export function describeTool(name, overrides) {
  const { labels, groups } = readOverrides(overrides)
  const toolName = typeof name === 'string' ? name : ''
  const native = Object.hasOwn(NATIVE_TOOLS, toolName) ? NATIVE_TOOLS[toolName] : undefined

  if (native !== undefined) {
    const meta = NATIVE_GROUPS[native.group] ?? CORE
    return {
      label: labels[toolName] ?? native.label,
      group: bucketOf('native', native.group, groups[native.group] ?? meta.title, meta.order, true),
    }
  }

  // A published bundle's tool: curated label, but still a plugin capability.
  const known = Object.hasOwn(KNOWN_PLUGIN_TOOLS, toolName) ? KNOWN_PLUGIN_TOOLS[toolName] : undefined
  if (known !== undefined) {
    const meta = NATIVE_GROUPS[known.group] ?? CORE
    return {
      label: labels[toolName] ?? known.label,
      group: bucketOf('plugin', known.group, groups[known.group] ?? meta.title, meta.order, false, true),
    }
  }

  const custom = labels[toolName]
  const cut = toolName.indexOf('_')
  if (cut <= 0) {
    // No namespace to derive from, so there is no prefix to title a bucket with.
    return { label: custom ?? toolName, group: bucketOf('plugin', CORE.id, CORE.title, CORE.order, false) }
  }

  const prefix = toolName.slice(0, cut)
  return {
    label: custom ?? toolName,
    group: bucketOf('plugin', prefix, groups[prefix] ?? prefix, DERIVED_ORDER, false),
  }
}

/**
 * Conditional native tools that this session does not actually have.
 *
 * The panel shows them as a single hint line, so an absent `read_image` reads as
 * "not available in this composition" instead of a missing row nobody can
 * explain.
 *
 * @param {Iterable<string>} presentNames
 * @param {{ labels?: Record<string,string> }} [overrides]
 * @returns {Array<{ name: string, label: string, hint: string }>}
 */
export function missingConditional(presentNames, overrides) {
  const { labels } = readOverrides(overrides)
  const present = presentNames instanceof Set ? presentNames : new Set(presentNames ?? [])
  return Object.entries(CONDITIONAL_NATIVE)
    .filter(([name]) => !present.has(name))
    .map(([name, hint]) => ({
      name,
      label: labels[name] ?? NATIVE_TOOLS[name]?.label ?? name,
      hint,
    }))
}

/**
 * Attach `label` and `group` to every tool and sort them for display.
 *
 * Tools whose derived bucket ends up with a single member are folded into "其它":
 * one row under a heading of its own reads worse than one row in a shared list.
 * Native buckets are never folded — they are a curated, stable set.
 *
 * @param {Array<{ name: string, description?: string }>} tools
 * @param {{ labels?: Record<string,string>, groups?: Record<string,string> }} [overrides]
 * @returns {Array<object>}
 */
export function describeTools(tools, overrides) {
  const described = (Array.isArray(tools) ? tools : []).map((tool) => {
    const name = String(tool?.name ?? '')
    const meta = describeTool(name, overrides)
    return { ...tool, name, label: meta.label, group: meta.group }
  })

  const counts = new Map()
  for (const tool of described) counts.set(tool.group.id, (counts.get(tool.group.id) ?? 0) + 1)
  for (const tool of described) {
    // Curated buckets are deliberate headings, so a lone member stays put.
    if (tool.group.native === true || tool.group.curated === true) continue
    if ((counts.get(tool.group.id) ?? 0) > 1) continue
    tool.group = bucketOf('plugin', OTHER.id, OTHER.title, OTHER.order, false)
  }

  return described.sort((left, right) => {
    if (left.group.tierOrder !== right.group.tierOrder) return left.group.tierOrder - right.group.tierOrder
    if (left.group.order !== right.group.order) return left.group.order - right.group.order
    if (left.group.id !== right.group.id) return left.group.id.localeCompare(right.group.id)
    return left.name.localeCompare(right.name)
  })
}

export { CONDITIONAL_NATIVE, CORE, KNOWN_PLUGIN_TOOLS, NATIVE_GROUPS, NATIVE_TOOLS, OTHER, TIERS }
