window.__ModuleLoader__.load({
  id: 'dsh-session-capability-toggle',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    // The panel must float outside the composer subtree. The dock sits under the
    // input card and clips its content, so a panel growing inside it pushes the
    // layout around instead of overlaying. The Host documents the rule ("fixed
    // overlays must portal to the document body").
    //
    // Two sources: a direct react-dom portal, else in-place rendering. DSH 0.3
    // lists only `React` among the client builtins, so `react-dom` is no longer
    // something to count on — the fallback is the documented behaviour, not an
    // accident.
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = null
    }
    const canPortal = ReactDOM !== null && typeof ReactDOM.createPortal === 'function'

    /** Render outside the composer subtree, or in place if a portal is unavailable. */
    const portal = (node) => {
      if (canPortal && typeof document !== 'undefined' && document.body !== null) {
        return ReactDOM.createPortal(node, document.body)
      }
      return node
    }

    const ENDPOINT = '/capability-toggle/state'

    // --- group:start
    // The Host resolves every tool's label, bucket and tier (lib/catalog.js) and
    // sends them with the snapshot, so nothing environment-specific lives here.
    // This only folds the rows into the buckets it was handed, then the buckets
    // into their tier. A client plugin is served as one file and cannot import a
    // sibling module.
    function groupTools(tools, disabled, query) {
      const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
      const matched =
        needle === ''
          ? tools
          : tools.filter((tool) => {
              const name = String(tool?.name ?? '').toLowerCase()
              const label = String(tool?.label ?? '').toLowerCase()
              const description = String(tool?.description ?? '').toLowerCase()
              return name.includes(needle) || label.includes(needle) || description.includes(needle)
            })

      const buckets = new Map()
      for (const tool of matched) {
        const group = tool?.group
        const id = typeof group?.id === 'string' && group.id !== '' ? group.id : 'plugin:other'
        const title = typeof group?.title === 'string' && group.title !== '' ? group.title : id
        const order = Number.isFinite(group?.order) ? group.order : 500
        const tier = typeof group?.tier === 'string' && group.tier !== '' ? group.tier : 'plugin'
        const tierTitle = typeof group?.tierTitle === 'string' && group.tierTitle !== '' ? group.tierTitle : tier
        const tierOrder = Number.isFinite(group?.tierOrder) ? group.tierOrder : 1
        const bucket = buckets.get(id)
        if (bucket === undefined) buckets.set(id, { id, title, order, tier, tierTitle, tierOrder, tools: [tool] })
        else bucket.tools.push(tool)
      }

      return [...buckets.values()]
        .map((bucket) => {
          const sorted = [...bucket.tools].sort((left, right) => {
            const leftOff = disabled.has(left?.name) ? 0 : 1
            const rightOff = disabled.has(right?.name) ? 0 : 1
            if (leftOff !== rightOff) return leftOff - rightOff
            return String(left?.name ?? '').localeCompare(String(right?.name ?? ''))
          })
          return {
            id: bucket.id,
            title: bucket.title,
            order: bucket.order,
            tier: bucket.tier,
            tierTitle: bucket.tierTitle,
            tierOrder: bucket.tierOrder,
            tools: sorted,
            offCount: sorted.filter((tool) => disabled.has(tool?.name)).length,
          }
        })
        .sort((left, right) => {
          if (left.tierOrder !== right.tierOrder) return left.tierOrder - right.tierOrder
          if (left.order !== right.order) return left.order - right.order
          return left.id.localeCompare(right.id)
        })
    }

    /** Fold buckets into their tier, preserving the order they arrived in. */
    function groupByTier(buckets) {
      const tiers = new Map()
      for (const bucket of buckets) {
        const tier = tiers.get(bucket.tier)
        if (tier === undefined) {
          tiers.set(bucket.tier, {
            id: bucket.tier,
            title: bucket.tierTitle,
            order: bucket.tierOrder,
            buckets: [bucket],
            count: bucket.tools.length,
            offCount: bucket.offCount,
          })
        } else {
          tier.buckets.push(bucket)
          tier.count += bucket.tools.length
          tier.offCount += bucket.offCount
        }
      }
      return [...tiers.values()]
    }
    // --- group:end

    async function readState(sessionId, signal) {
      const response = await fetch(`${ENDPOINT}?sessionId=${encodeURIComponent(sessionId)}`, {
        signal,
        headers: { accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`request failed (${response.status})`)
      return response.json()
    }

    async function writeState(sessionId, disabled) {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, disabled }),
      })
      if (!response.ok) throw new Error(`request failed (${response.status})`)
      return response.json()
    }

    const S = {
      root: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      chip: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '2px 8px',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 999,
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-secondary)',
        font: 'inherit',
        cursor: 'pointer',
      },
      overlay: {
        position: 'fixed',
        zIndex: 2147483000,
        maxHeight: 'min(60vh, 420px)',
        overflowY: 'auto',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-1)',
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.22)',
        padding: '4px 0',
      },
      search: {
        width: '100%',
        boxSizing: 'border-box',
        padding: '4px 8px',
        margin: '2px 0 4px',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 6,
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        font: 'inherit',
      },
      group: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        width: '100%',
        padding: '4px 10px',
        border: 'none',
        background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)',
        font: 'inherit',
        fontWeight: 600,
        cursor: 'pointer',
        textAlign: 'left',
      },
      row: {
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: '4px 10px 4px 22px',
        color: 'var(--dsw-alias-label-primary)',
      },
    }

    function ToolRow(props) {
      const { tool, off, locked, busy, onToggle } = props
      const disabled = busy || locked === true
      return h(
        'label',
        {
          title: locked === true ? `${tool.description ?? tool.name}\n\n由配置强制关闭，此处无法开启。` : tool.description,
          style: { ...S.row, cursor: disabled ? 'not-allowed' : 'pointer', opacity: locked === true ? 0.6 : 1 },
        },
        h('input', {
          type: 'checkbox',
          checked: !off,
          disabled,
          onChange: () => onToggle(tool.name),
          style: { marginTop: 2, accentColor: 'var(--dsw-alias-brand-primary)' },
        }),
        h(
          'span',
          { style: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 } },
          h(
            'span',
            { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
            h('span', null, tool.label ?? tool.name),
            tool.label === undefined || tool.label === tool.name
              ? null
              : h(
                  'span',
                  {
                    style: {
                      color: 'var(--dsw-alias-label-secondary)',
                      fontFamily: 'ui-monospace, monospace',
                      fontSize: 11,
                    },
                  },
                  tool.name,
                ),
            locked === true
              ? h(
                  'span',
                  {
                    style: {
                      fontSize: 11,
                      padding: '0 5px',
                      borderRadius: 999,
                      border: '1px solid var(--dsw-alias-border-l1)',
                      color: 'var(--dsw-alias-label-secondary)',
                    },
                  },
                  '强制关闭',
                )
              : null,
          ),
          tool.description === undefined
            ? null
            : h(
                'span',
                {
                  style: {
                    color: 'var(--dsw-alias-label-secondary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: 420,
                  },
                },
                tool.description,
              ),
        ),
      )
    }

    function CapabilityPanel(props) {
      const sessionId = props.sessionId
      const [state, setState] = useState({
        status: 'loading',
        tools: [],
        disabled: [],
        forced: [],
        missing: [],
        outOfScope: false,
        preset: null,
        live: null,
      })
      const [open, setOpen] = useState(false)
      const [nonce, setNonce] = useState(0)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [query, setQuery] = useState('')
      const [expanded, setExpanded] = useState(() => new Set())
      const [expandedTiers, setExpandedTiers] = useState(() => new Set())
      const buttonRef = useRef(null)
      const [anchor, setAnchor] = useState({ left: 12, bottom: 120, width: 380 })

      // Keep the floating panel glued to the chip: recompute on open, and follow
      // window resizes and any scroll so it never drifts away from its button.
      const place = useCallback(() => {
        const node = buttonRef.current
        if (node === null || typeof window === 'undefined') return
        const rect = node.getBoundingClientRect()
        const width = Math.max(240, Math.min(380, window.innerWidth - 24))
        setAnchor({
          left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
          bottom: Math.max(8, window.innerHeight - rect.top + 6),
          width,
        })
      }, [])

      useEffect(() => {
        if (!open || typeof window === 'undefined') return undefined
        place()
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        const onPointerDown = (event) => {
          const target = event.target
          const node = buttonRef.current
          if (node !== null && node.contains(target)) return
          if (typeof target?.closest === 'function' && target.closest('[data-capability-panel]') !== null) return
          setOpen(false)
        }
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        window.addEventListener('keydown', onKeyDown)
        document.addEventListener('mousedown', onPointerDown)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
          window.removeEventListener('keydown', onKeyDown)
          document.removeEventListener('mousedown', onPointerDown)
        }
      }, [open, place])

      useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '') return undefined
        const controller = new AbortController()
        let live = true
        readState(sessionId, controller.signal)
          .then((next) => {
            if (live) {
              setState({
                status: 'ready',
                tools: next.tools,
                disabled: next.disabled,
                forced: Array.isArray(next.forced) ? next.forced : [],
                missing: Array.isArray(next.missing) ? next.missing : [],
                outOfScope: next.outOfScope === true,
                preset: next.preset ?? null,
                live: next.live ?? null,
              })
            }
          })
          .catch((cause) => {
            if (live && cause?.name !== 'AbortError') {
              setError(String(cause.message ?? cause))
              setState({
                status: 'error',
                tools: [],
                disabled: [],
                forced: [],
                missing: [],
                outOfScope: false,
                preset: null,
                live: null,
              })
            }
          })
        return () => {
          live = false
          controller.abort()
        }
      }, [sessionId, nonce])

      const disabledSet = useMemo(() => new Set(state.disabled), [state.disabled])
      const forcedSet = useMemo(() => new Set(state.forced), [state.forced])
      const total = state.tools.length
      const enabled = total - state.tools.filter((tool) => disabledSet.has(tool.name)).length
      const groups = useMemo(
        () => groupTools(state.tools, disabledSet, query),
        [state.tools, disabledSet, query],
      )
      const tiers = useMemo(() => groupByTier(groups), [groups])
      const searching = query.trim() !== ''

      const toggle = useCallback(
        async (name) => {
          // A forced-off tool is not a choice this session can express.
          if (busy || state.outOfScope || forcedSet.has(name)) return
          const next = new Set(state.disabled)
          if (next.has(name)) next.delete(name)
          else next.add(name)
          setBusy(true)
          setError(null)
          try {
            const applied = await writeState(sessionId, [...next])
            setState({
              status: 'ready',
              tools: applied.tools,
              disabled: applied.disabled,
              forced: Array.isArray(applied.forced) ? applied.forced : [],
              missing: Array.isArray(applied.missing) ? applied.missing : [],
              outOfScope: applied.outOfScope === true,
              preset: applied.preset ?? null,
              live: applied.live ?? null,
            })
          } catch (cause) {
            setError(String(cause.message ?? cause))
          } finally {
            setBusy(false)
          }
        },
        [busy, forcedSet, sessionId, state.disabled, state.outOfScope],
      )

      const toggleGroup = useCallback((id) => {
        setExpanded((current) => {
          const next = new Set(current)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      const toggleTier = useCallback((id) => {
        setExpandedTiers((current) => {
          const next = new Set(current)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      // A session another preset owns keeps its own tool policy. A read-only
      // switchboard there only invites "is this on or off?", so it is not
      // rendered at all.
      if (state.status === 'ready' && state.outOfScope) return null

      const summary =
        state.status === 'ready'
          ? `工具 ${enabled}/${total}${state.disabled.length > 0 ? ` · 已关 ${state.disabled.length}` : ''}`
          : state.status === 'error'
            ? '工具列表不可用'
            : '工具加载中…'

      // A tier starts folded: with 50+ tools the two headings alone are the
      // useful summary, and a search expands everything it matched.
      const isTierExpanded = (tier) => searching || expandedTiers.has(tier.id)
      const isExpanded = (group) => searching || group.offCount > 0 || expanded.has(group.id)

      const renderGroup = (group) =>
        h(
          'div',
          { key: group.id },
          h(
            'button',
            {
              type: 'button',
              onClick: () => toggleGroup(group.id),
              'aria-expanded': isExpanded(group),
              style: S.group,
            },
            h('span', { 'aria-hidden': true }, isExpanded(group) ? '▾' : '▸'),
            h('span', null, group.title),
            h(
              'span',
              { style: { fontWeight: 400, color: 'var(--dsw-alias-label-secondary)' } },
              `${group.tools.length}${group.offCount > 0 ? ` · 已关 ${group.offCount}` : ''}`,
            ),
          ),
          isExpanded(group)
            ? group.tools.map((tool) =>
                h(ToolRow, {
                  key: tool.name,
                  tool,
                  off: disabledSet.has(tool.name),
                  locked: forcedSet.has(tool.name),
                  busy,
                  onToggle: (name) => void toggle(name),
                }),
              )
            : null,
        )

      const renderTier = (tier) =>
        h(
          'div',
          { key: tier.id, style: { borderTop: '1px solid var(--dsw-alias-border-l1)' } },
          h(
            'button',
            {
              type: 'button',
              onClick: () => toggleTier(tier.id),
              'aria-expanded': isTierExpanded(tier),
              style: { ...S.group, padding: '6px 10px', color: 'var(--dsw-alias-label-primary)' },
            },
            h('span', { 'aria-hidden': true }, isTierExpanded(tier) ? '▾' : '▸'),
            h('span', null, tier.title),
            h(
              'span',
              { style: { fontWeight: 400, color: 'var(--dsw-alias-label-secondary)' } },
              `${tier.count}${tier.offCount > 0 ? ` · 已关 ${tier.offCount}` : ''}`,
            ),
          ),
          isTierExpanded(tier) ? tier.buckets.map(renderGroup) : null,
        )

      return h(
        'div',
        { style: S.root },
        h(
          'button',
          {
            ref: buttonRef,
            type: 'button',
            onClick: () => {
              setOpen((value) => !value)
              // Re-read on every open: another window may have changed the set,
              // and the session may have gone live since the first load.
              setNonce((value) => value + 1)
              place()
            },
            'aria-expanded': open,
            title: '勾选本会话允许使用的工具',
            style: S.chip,
          },
          h('span', null, summary),
          h('span', { 'aria-hidden': true }, open ? '▾' : '▸'),
        ),
        error !== null
          ? h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', marginTop: 4 } }, error)
          : null,
        open
          ? portal(
              h(
                'div',
                {
                  'data-capability-panel': '',
                  style: {
                    ...S.overlay,
                    left: anchor.left,
                    bottom: anchor.bottom,
                    width: anchor.width,
                  },
                },
                h('input', {
                  type: 'search',
                  value: query,
                  placeholder: '搜索工具…',
                  onChange: (event) => setQuery(event.currentTarget.value),
                  style: { ...S.search, width: 'calc(100% - 20px)', marginLeft: 10 },
                }),
                state.live === false
                  ? h(
                      'div',
                      {
                        key: 'not-live',
                        style: { padding: '6px 10px', color: 'var(--dsw-alias-label-secondary)' },
                      },
                      '该会话尚未启动，下面是全局工具目录。',
                    )
                  : null,
                total === 0
                  ? h('div', { key: 'empty', style: { padding: '6px 10px' } }, '没有可用的工具。')
                  : tiers.length === 0
                    ? h('div', { key: 'no-match', style: { padding: '6px 10px' } }, '没有匹配的工具。')
                    : tiers.map(renderTier),
                // Conditional native tools that this composition did not
                // register. Stated once at the bottom, so an absent row has an
                // explanation instead of looking like a bug.
                state.missing.length === 0
                  ? null
                  : h(
                      'div',
                      {
                        key: 'missing',
                        style: {
                          borderTop: '1px solid var(--dsw-alias-border-l1)',
                          padding: '6px 10px',
                          color: 'var(--dsw-alias-label-secondary)',
                          lineHeight: 1.5,
                        },
                      },
                      state.missing.map((entry) =>
                        h(
                          'div',
                          { key: entry.name },
                          `未注册：${entry.label ?? entry.name}（${entry.hint ?? '当前组合不提供'}）`,
                        ),
                      ),
                    ),
              ),
            )
          : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'session-capability-toggle',
              order: 50,
              label: '工具',
            },
            CapabilityPanel,
          ),
        )
      },
    }
  },
})
