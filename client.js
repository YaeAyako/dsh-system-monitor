/**
 * dsh-system-monitor — 实时系统监控（Client 半）。
 *
 * 手写单文件 bundle：
 * - 侧边栏入口 + root 级 main 面板（完整看板）
 * - 右侧栏标签页（边执行任务边看负载）
 * - 轮询 Host 同源路由 /system-monitor/snapshot，用原生 SVG 折线图绘制最近 30 秒历史
 * - 按部件/具体设备（每块显卡、每块硬盘）独立选择显示
 */
window.__ModuleLoader__.load({ id: 'dsh-system-monitor', factory: (() => {
  return (require) => {
    const React = require('react')
    const h = React.createElement

    const NS = 'system-monitor'
    const PANEL_ID = 'system-monitor'
    // Bump the key when the default selection contract changes (v2 = CPU + memory + discrete GPU).
    const STORAGE_KEY = 'dsh-system-monitor:visible:v2'
    const POLL_MS = 900
    const WINDOW_MS = 30000
    const MAX_SAMPLES = 45
    const FETCH_TIMEOUT_MS = 4000
    // Legacy category list: 'gpu' / 'disk' stored by older builds expand to every present device.
    const CATS = ['cpu', 'memory', 'gpu', 'network', 'disk']
    const BASE_PARTS = ['cpu', 'memory', 'network']
    const DEVICE_TOKEN_RE = /^(gpu|disk):(\d+)$/
    const RIGHT_ID = 'dsh-system-monitor'
    const RIGHT_KIND = 'system-monitor'
    const RIGHT_GUIDE_ID = 'system-monitor'
    // Per-core CPU charts: full page defaults to 8 per row; the right sidebar always auto-fits the width.
    const CORE_ROW_KEY = 'dsh-system-monitor:cores-per-row'
    const CORE_ROW_CHOICES = [2, 4, 8, 16, 32]
    const CORE_ROWS_DEFAULT = 8

    const DICT_ZH = {
      nav: '系统监控',
      title: '系统监控',
      subtitle: '实时查看 CPU、内存、显卡、网络与硬盘 · 最近 30 秒',
      showParts: '显示部件',
      showAll: '全部显示',
      hideAll: '全部隐藏',
      gpuDevice: '显卡 {n}',
      diskDevice: '硬盘 {n}',
      tabTitle: '系统监控',
      guideDescription: '实时查看 CPU、内存、显卡、网络与硬盘负载 · 最近 30 秒',
      catCpu: 'CPU',
      catMemory: '内存',
      catGpu: '显卡',
      catNetwork: '网络',
      catDisk: '硬盘',
      statusLoading: '正在采集…',
      statusOnline: '实时监控',
      statusStale: '数据延迟',
      statusOffline: '连接中断',
      cpuLoad: 'CPU 负载',
      temp: '温度',
      frequency: '频率',
      coresTitle: '各核心负载',
      coresHint: '每个逻辑处理器单独显示 · 最近 30 秒',
      perRow: '每行',
      perRowAuto: '自适应',
      perRowUnit: '{n} 个',
      perRowHint: 'CPU 核心图每行显示的数量（默认 8 个，可选 2 / 4 / 8 / 16 / 32）；右侧栏会按可用宽度自动在 2 / 4 / 8 / 16 / 32 之间切换。',
      core: '核心',
      memUsed: '内存占用',
      physical: '物理内存',
      virtual: '虚拟内存',
      gpuLoad: 'GPU 负载',
      vram: '显存占用',
      download: '下载',
      upload: '上传',
      downloadRate: '下载速度',
      diskActivity: '磁盘活动',
      read: '读取',
      write: '写入',
      capacity: '容量',
      mounts: '盘符',
      busType: '总线',
      activeAdapters: '活动网卡',
      noActiveAdapters: '暂无活动网卡',
      noGpu: '未检测到显卡设备',
      noDisk: '未检测到硬盘设备',
      loadingTitle: '正在读取硬件数据',
      loadingBody: '首次采样需要几秒钟，请稍候…',
      errorTitle: '无法读取硬件数据',
      retry: '重试',
      requestTimeout: '请求超时，请检查采集器状态',
      errWindowsOnly: '系统监控仅支持 Windows',
      errStartFailed: '采集器启动失败：',
      errParseFailed: '采集数据解析失败：',
      errExitedCodeWithDetail: '采集器已退出（代码 {code}）：{detail}',
      errExitedCode: '采集器已退出（代码 {code}）',
      errExitedWithDetail: '采集器已退出：{detail}',
      emptyTitle: '未选择要显示的部件',
      emptyBody: '请从顶部的「显示部件」下拉菜单中选择要查看的硬件模块。',
      emptyAction: '显示全部部件',
      staleNote: '采集器暂时没有新数据，图表显示的是最后一次成功采样的结果。',
      updatedAt: '更新于',
      tempUnavailable: '该设备未提供温度传感器',
      thermalNote: '系统热区传感器读数（整机 ACPI 热区，并非 CPU 封装温度）',
      memTempNote: '各内存条 SPD Hub 温度的平均值（数据来自 Game++）',
      memTempUnavailable: '未读取到内存 SPD Hub 温度（请确认 Game++ 正在运行）',
      chartAria: '最近 30 秒图表',
    }

    const DICT_EN = {
      nav: 'System Monitor',
      title: 'System Monitor',
      subtitle: 'Live CPU, memory, GPU, network and disk activity · last 30 seconds',
      showParts: 'Show parts',
      showAll: 'Show all',
      hideAll: 'Hide all',
      gpuDevice: 'GPU {n}',
      diskDevice: 'Disk {n}',
      tabTitle: 'System Monitor',
      guideDescription: 'Live CPU, memory, GPU, network and disk activity · last 30 seconds',
      catCpu: 'CPU',
      catMemory: 'Memory',
      catGpu: 'GPU',
      catNetwork: 'Network',
      catDisk: 'Disks',
      statusLoading: 'Sampling…',
      statusOnline: 'Live',
      statusStale: 'Data delayed',
      statusOffline: 'Disconnected',
      cpuLoad: 'CPU load',
      temp: 'Temperature',
      frequency: 'Frequency',
      coresTitle: 'Per-core load',
      coresHint: 'Each logical processor on its own · last 30 seconds',
      perRow: 'Per row',
      perRowAuto: 'Auto',
      perRowUnit: '{n}',
      perRowHint: 'How many CPU core charts to show per row (default 8; choices 2 / 4 / 8 / 16 / 32). The right sidebar switches between 2 / 4 / 8 / 16 / 32 automatically based on the available width.',
      core: 'Core',
      memUsed: 'Memory in use',
      physical: 'Physical memory',
      virtual: 'Virtual memory',
      gpuLoad: 'GPU load',
      vram: 'VRAM in use',
      download: 'Download',
      upload: 'Upload',
      downloadRate: 'Download rate',
      diskActivity: 'Disk activity',
      read: 'Read',
      write: 'Write',
      capacity: 'Capacity',
      mounts: 'Mounts',
      busType: 'Bus',
      activeAdapters: 'Active adapters',
      noActiveAdapters: 'No active adapters',
      noGpu: 'No GPU detected',
      noDisk: 'No disk detected',
      loadingTitle: 'Reading hardware data',
      loadingBody: 'The first sample takes a few seconds…',
      errorTitle: 'Unable to read hardware data',
      retry: 'Retry',
      requestTimeout: 'Request timed out. Check whether the collector is running.',
      errWindowsOnly: 'System Monitor only supports Windows.',
      errStartFailed: 'Collector failed to start: ',
      errParseFailed: 'Failed to parse collector data: ',
      errExitedCodeWithDetail: 'Collector exited (code {code}): {detail}',
      errExitedCode: 'Collector exited (code {code})',
      errExitedWithDetail: 'Collector exited: {detail}',
      emptyTitle: 'No parts selected',
      emptyBody: 'Choose which hardware modules to show from the “Show parts” menu at the top.',
      emptyAction: 'Show all parts',
      staleNote: 'The collector has no fresh data yet; charts show the last successful samples.',
      updatedAt: 'Updated',
      tempUnavailable: 'This device exposes no temperature sensor',
      thermalNote: 'System thermal-zone reading (ACPI zone, not a CPU package sensor)',
      memTempNote: 'Average SPD Hub temperature of the memory modules (via Game++)',
      memTempUnavailable: 'Memory SPD Hub temperature unavailable (make sure Game++ is running)',
      chartAria: 'last 30 seconds chart',
    }

    // ---------- 格式化工具 ----------
    function fmtBytes(bytes, digits) {
      const n = Number(bytes)
      if (!Number.isFinite(n) || n <= 0) return '0 B'
      if (n < 1024) return Math.round(n) + ' B'
      const units = ['KB', 'MB', 'GB', 'TB']
      let v = n
      let i = -1
      do { v /= 1024; i += 1 } while (v >= 1024 && i < units.length - 1)
      const d = digits != null ? digits : (v >= 100 ? 0 : v >= 10 ? 1 : 2)
      return v.toFixed(d) + ' ' + units[i]
    }

    function fmtRate(bps) {
      const n = Math.max(0, Number(bps) || 0)
      if (n < 1024) return Math.round(n) + ' B/s'
      const units = ['KB/s', 'MB/s', 'GB/s']
      let v = n
      let i = -1
      do { v /= 1024; i += 1 } while (v >= 1024 && i < units.length - 1)
      const d = v >= 100 ? 0 : v >= 10 ? 1 : 2
      return v.toFixed(d) + ' ' + units[i]
    }

    function fmtPct(v, decimals) {
      const n = Number.isFinite(Number(v)) ? Number(v) : 0
      return decimals === 1 ? n.toFixed(1) + '%' : Math.round(n) + '%'
    }

    function fmtTemp(v) {
      return v == null || !Number.isFinite(Number(v)) ? '—' : Math.round(Number(v)) + ' °C'
    }

    function fmtFreq(v) {
      return v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(2) + ' GHz'
    }

    function fmtClock(ts) {
      const d = new Date(ts)
      const p = (x) => String(x).padStart(2, '0')
      return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
    }

    function niceCeil(v, floor) {
      // Binary-friendly steps so the top label formats cleanly with fmtRate (KB/MB/GB).
      if (!(v > floor)) return floor
      const steps = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024]
      let unit = floor
      while (v >= unit * 1024) unit *= 1024
      const f = v / unit
      let m = steps[steps.length - 1]
      for (let i = 0; i < steps.length; i += 1) {
        if (f <= steps[i]) { m = steps[i]; break }
      }
      return Math.max(floor, m * unit)
    }

    function localizeHostError(t, raw) {
      const s = String(raw || '')
      if (!s) return s
      if (s === '系统监控仅支持 Windows') return t('errWindowsOnly')
      let m = /^采集器启动失败：(.*)$/.exec(s)
      if (m) return t('errStartFailed') + m[1]
      m = /^采集数据解析失败：(.*)$/.exec(s)
      if (m) return t('errParseFailed') + m[1]
      m = /^采集器已退出（代码 (\d+)）：(.*)$/.exec(s)
      if (m) return t('errExitedCodeWithDetail').replace('{code}', m[1]).replace('{detail}', m[2])
      m = /^采集器已退出（代码 (\d+)）$/.exec(s)
      if (m) return t('errExitedCode').replace('{code}', m[1])
      m = /^采集器已退出：(.*)$/.exec(s)
      if (m) return t('errExitedWithDetail').replace('{detail}', m[1])
      return s
    }

    function isKnownToken(token) {
      return CATS.includes(token) || DEVICE_TOKEN_RE.test(token)
    }

    // Returns null when there is no stored preference yet, so the default can depend on live devices.
    function loadSelection() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          const out = []
          for (const token of parsed) {
            if (typeof token === 'string' && isKnownToken(token) && !out.includes(token)) out.push(token)
          }
          return out
        }
      } catch (err) { /* ignore storage errors */ }
      return null
    }

    function loadCoreRows() {
      try {
        const n = Number(localStorage.getItem(CORE_ROW_KEY))
        if (CORE_ROW_CHOICES.includes(n)) return n
      } catch (err) { /* ignore storage errors */ }
      return CORE_ROWS_DEFAULT
    }

    // Every selectable part/device in canonical menu order: CPU, 内存, 显卡 1..n, 网络, 硬盘 1..n.
    function availableTokens(data) {
      const tokens = ['cpu', 'memory']
      const gpus = data && Array.isArray(data.gpus) ? data.gpus : []
      for (let i = 0; i < gpus.length; i += 1) tokens.push('gpu:' + i)
      tokens.push('network')
      const disks = data && Array.isArray(data.disks) ? data.disks : []
      for (let i = 0; i < disks.length; i += 1) tokens.push('disk:' + i)
      return tokens
    }

    // Expands legacy category tokens ('gpu'/'disk') to all present devices and drops absent ones.
    function normalizeSelection(selection, data) {
      const source = Array.isArray(selection) ? selection : []
      const gpus = data && Array.isArray(data.gpus) ? data.gpus : []
      const disks = data && Array.isArray(data.disks) ? data.disks : []
      const wanted = new Set()
      for (const token of source) {
        if (token === 'gpu') gpus.forEach((_, i) => wanted.add('gpu:' + i))
        else if (token === 'disk') disks.forEach((_, i) => wanted.add('disk:' + i))
        else if (BASE_PARTS.includes(token)) wanted.add(token)
        else if (typeof token === 'string') {
          const m = DEVICE_TOKEN_RE.exec(token)
          if (m && (m[1] === 'gpu' ? gpus : disks)[Number(m[2])]) wanted.add(token)
        }
      }
      return availableTokens(data).filter((token) => wanted.has(token))
    }

    // ---------- 默认显示：CPU + 内存 + 独立显卡 ----------
    function normalizeGpuName(name) {
      return String(name || '')
        .replace(/\((?:R|TM|C)\)/gi, ' ')
        .replace(/[®™©]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function isDiscreteGpu(gpu) {
      if (!gpu) return false
      const vendor = String(gpu.vendor || '')
      const name = normalizeGpuName(gpu.name)
      const label = vendor + ' ' + name
      if (/\b(nvidia|geforce|rtx|gtx|quadro|tesla)\b/i.test(label)) return true
      if (/\b(radeon\s+(rx|pro)|firepro|arc\s+[ab]\d{3})\b/i.test(name)) return true
      const vram = Number(gpu.vramTotalBytes) || 0
      const integrated = /\b(radeon\b.*\b(graphics|vega)\b|intel\b.*\b(hd|uhd|iris)\b|microsoft basic|llvmpipe|swiftshader)/i.test(name)
      if (integrated) return false
      return vram >= 2 * 1024 * 1024 * 1024
    }

    function defaultGpuIndices(gpus) {
      const list = Array.isArray(gpus) ? gpus : []
      const discrete = []
      list.forEach((gpu, i) => { if (isDiscreteGpu(gpu)) discrete.push(i) })
      if (discrete.length > 0) return discrete
      if (list.length === 0) return []
      // No discrete GPU recognised: fall back to the adapter with the most dedicated memory.
      let best = 0
      for (let i = 1; i < list.length; i += 1) {
        const cur = Number(list[i] && list[i].vramTotalBytes) || 0
        const bestVram = Number(list[best] && list[best].vramTotalBytes) || 0
        if (cur > bestVram) best = i
      }
      return [best]
    }

    function defaultSelection(data) {
      const tokens = ['cpu', 'memory']
      const gpus = data && Array.isArray(data.gpus) ? data.gpus : []
      defaultGpuIndices(gpus).forEach((i) => tokens.push('gpu:' + i))
      return normalizeSelection(tokens, data)
    }

    function sameSelection(a, b) {
      return a.length === b.length && a.every((token, i) => token === b[i])
    }

    // ---------- 设备调色板：每个可选部件/设备一个固定色位 ----------
    // The palette lives in CSS (--sysmon-p0..p11) and is mixed from status/chart tokens in oklab.
    // It deliberately avoids --dsw-alias-brand-primary: appearance plugins may repaint that token
    // with a user-chosen accent, which used to collapse CPU, network and disks into one colour.
    const PALETTE_SIZE = 12

    function paletteVar(index) {
      return 'var(--sysmon-p' + (((index % PALETTE_SIZE) + PALETTE_SIZE) % PALETTE_SIZE) + ')'
    }

    // One unique identity colour per selectable row, in menu order: CPU, memory, GPUs, network, disks.
    // Secondary series (upload / write) sit three palette slots away from the row's identity colour.
    function buildDeviceColors(data) {
      const gpus = data && Array.isArray(data.gpus) ? data.gpus : []
      const disks = data && Array.isArray(data.disks) ? data.disks : []
      let cursor = 0
      const nextIndex = () => (cursor++) % PALETTE_SIZE
      const cpu = paletteVar(nextIndex())
      const memory = paletteVar(nextIndex())
      const gpu = gpus.map(() => paletteVar(nextIndex()))
      const netIndex = nextIndex()
      const diskIndex = disks.map(() => nextIndex())
      return {
        cpu,
        memory,
        gpu,
        network: {
          color: paletteVar(netIndex),
          secondary: paletteVar(netIndex + 3),
        },
        disk: diskIndex.map((index) => ({
          color: paletteVar(index),
          secondary: paletteVar(index + 3),
        })),
      }
    }

    // ---------- 图标（内联 SVG，跟随 currentColor） ----------
    function Icon(props) {
      const size = props.size || 18
      const common = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }
      const kind = props.kind
      if (kind === 'monitor') {
        return h('svg', common,
          h('rect', { x: 2.8, y: 3.6, width: 18.4, height: 13, rx: 2.2 }),
          h('path', { d: 'M8.2 20.6h7.6M12 16.6v4' }),
          h('path', { d: 'M5.8 11.6l2.6-3.2 2.6 2.2 3-4 2.8 3.2' }),
        )
      }
      if (kind === 'cpu') {
        return h('svg', common,
          h('rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }),
          h('rect', { x: 9.4, y: 9.4, width: 5.2, height: 5.2, rx: 1 }),
          h('path', { d: 'M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5' }),
        )
      }
      if (kind === 'memory') {
        return h('svg', common,
          h('rect', { x: 2.8, y: 7, width: 18.4, height: 10, rx: 2 }),
          h('path', { d: 'M7 17v3M12 17v3M17 17v3M6.5 10.5h3M10.5 10.5h3M14.5 10.5h3M6.5 13.5h11' }),
        )
      }
      if (kind === 'gpu') {
        return h('svg', common,
          h('rect', { x: 2.8, y: 5.8, width: 18.4, height: 12.4, rx: 2 }),
          h('circle', { cx: 8.8, cy: 12, r: 2.6 }),
          h('path', { d: 'M14 10h3.6M14 14h3.6M7 18.2v3M18 18.2v3' }),
        )
      }
      if (kind === 'network') {
        return h('svg', common,
          h('circle', { cx: 12, cy: 12, r: 9 }),
          h('path', { d: 'M3 12h18' }),
          h('path', { d: 'M12 3c3.1 3.2 3.1 14.8 0 18M12 3c-3.1 3.2-3.1 14.8 0 18' }),
        )
      }
      if (kind === 'disk') {
        return h('svg', common,
          h('rect', { x: 3.6, y: 4.4, width: 16.8, height: 15.2, rx: 3 }),
          h('circle', { cx: 12, cy: 12, r: 3.3 }),
          h('circle', { cx: 12, cy: 12, r: 0.8, fill: 'currentColor', stroke: 'none' }),
        )
      }
      if (kind === 'sliders') {
        return h('svg', common,
          h('path', { d: 'M4 7h9.5M18.5 7H20M4 17h1.5M10.5 17H20' }),
          h('circle', { cx: 16, cy: 7, r: 2.1 }),
          h('circle', { cx: 8, cy: 17, r: 2.1 }),
        )
      }
      if (kind === 'chevron') {
        return h('svg', common, h('path', { d: 'M6 9l6 6 6-6' }))
      }
      if (kind === 'check') {
        return h('svg', common, h('path', { d: 'M5 12.5l4.3 4.3L19 7' }))
      }
      if (kind === 'alert') {
        return h('svg', common,
          h('path', { d: 'M12 3.2l9.4 16.3H2.6L12 3.2z' }),
          h('path', { d: 'M12 9.2v4.8M12 17.2v.2' }),
        )
      }
      if (kind === 'layers') {
        return h('svg', common,
          h('path', { d: 'M12 3.5l9 4.8-9 4.8-9-4.8 9-4.8z' }),
          h('path', { d: 'M3.4 12.4L12 17l8.6-4.6M3.4 16.4L12 21l8.6-4.6' }),
        )
      }
      return h('svg', common, h('circle', { cx: 12, cy: 12, r: 8 }))
    }

    // ---------- 尺寸观察 ----------
    function useElementWidth(ref) {
      const [width, setWidth] = React.useState(0)
      React.useEffect(() => {
        const el = ref.current
        if (!el) return undefined
        const measure = () => {
          // clientWidth excludes the 1px wrapper border so the SVG is never clipped.
          const next = Math.max(0, Math.floor(el.clientWidth || 0))
          setWidth((prev) => (prev === next ? prev : next))
        }
        measure()
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(measure)
          ro.observe(el)
          return () => ro.disconnect()
        }
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
      }, [ref])
      return width
    }

    // ---------- SVG 折线图（Task Manager 风格：横向网格 + 渐变面积） ----------
    function Chart(props) {
      const wrapRef = React.useRef(null)
      const width = useElementWidth(wrapRef)
      const height = props.height || 148
      const innerH = Math.max(1, height - 2)
      const compact = props.compact === true
      const max = Number(props.max) > 0 ? Number(props.max) : 1
      const series = props.series || []
      const slots = MAX_SAMPLES
      const padX = 2
      const padY = compact ? 3 : 4
      const gutter = props.scaleFormat && !compact ? 62 : 0
      const left = padX + gutter
      const plotW = Math.max(1, width - left - padX)
      const plotH = Math.max(1, innerH - padY * 2)
      const times = Array.isArray(props.times) ? props.times : null
      const nodes = []

      if (width > 0) {
        const grid = compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]
        for (let gi = 0; gi < grid.length; gi += 1) {
          const r = grid[gi]
          const y = Math.round((padY + plotH * r) * 100) / 100
          nodes.push(h('line', {
            key: 'g' + gi,
            x1: left,
            x2: width - padX,
            y1: y,
            y2: y,
            style: { stroke: 'var(--dsw-alias-border-l2)' },
            strokeOpacity: r === 0 || r === 1 ? 0.7 : 0.38,
            strokeWidth: 1,
          }))
        }
        for (let si = 0; si < series.length; si += 1) {
          const s = series[si]
          const vals = Array.isArray(s.values) ? s.values.slice(-slots) : []
          if (vals.length === 0) continue
          const n = vals.length
          const tsList = times && times.length >= n ? times.slice(times.length - n) : null
          // Spread the collected window edge-to-edge across the plot width. Mapping
          // timestamps against an absolute 30s axis leaves a small gap on the left
          // whenever the oldest retained sample is a little younger than 30s old.
          let tFirst = NaN
          let tLast = NaN
          if (tsList && n > 1) {
            tFirst = Number(tsList[0])
            tLast = Number(tsList[n - 1])
          }
          const useTimes = Number.isFinite(tFirst) && Number.isFinite(tLast) && tLast > tFirst
          const pts = []
          for (let i = 0; i < n; i += 1) {
            let v = Number(vals[i])
            if (!Number.isFinite(v)) v = 0
            v = Math.max(0, Math.min(max, v))
            let progress = n > 1 ? i / (n - 1) : 0
            if (useTimes && n > 1) {
              const t = Number(tsList[i])
              if (Number.isFinite(t)) progress = (t - tFirst) / (tLast - tFirst)
            }
            const x = left + plotW * Math.max(0, Math.min(1, progress))
            const y = padY + plotH * (1 - v / max)
            pts.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100])
          }
          if (pts.length === 1) {
            // A single sample still spans the full width as a flat line.
            const onlyY = pts[0][1]
            pts[0] = [Math.round(left * 100) / 100, onlyY]
            pts.push([Math.round((left + plotW) * 100) / 100, onlyY])
          }
          let line = 'M' + pts[0][0] + ' ' + pts[0][1]
          for (let i = 1; i < pts.length; i += 1) line += ' L' + pts[i][0] + ' ' + pts[i][1]
          const bottom = Math.round((padY + plotH) * 100) / 100
          const area = line + ' L' + pts[pts.length - 1][0] + ' ' + bottom + ' L' + pts[0][0] + ' ' + bottom + ' Z'
          const fill = s.fill
          if (fill === 'flat') {
            nodes.push(h('path', { key: 'f' + si, d: area, fill: s.color, fillOpacity: 0.12, stroke: 'none' }))
          } else if (fill) {
            const gid = ('sysmon-g-' + (props.id || 'chart') + '-' + si).replace(/[^a-zA-Z0-9_-]/g, '-')
            nodes.push(h('defs', { key: 'd' + si },
              h('linearGradient', { id: gid, x1: '0', y1: '0', x2: '0', y2: '1' },
                h('stop', { offset: '0%', style: { stopColor: s.color, stopOpacity: 0.26 } }),
                h('stop', { offset: '100%', style: { stopColor: s.color, stopOpacity: 0.015 } }),
              ),
            ))
            nodes.push(h('path', { key: 'f' + si, d: area, fill: 'url(#' + gid + ')', stroke: 'none' }))
          }
          nodes.push(h('path', {
            key: 'l' + si,
            d: line,
            fill: 'none',
            style: { stroke: s.color },
            strokeWidth: compact ? 1.7 : 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }))
        }
      }

      return h('div', {
          className: 'sysmon-chart' + (compact ? ' sysmon-chart--compact' : ''),
          ref: wrapRef,
          style: { height: height + 'px' },
        },
        width > 0 ? h('svg', {
          width: width,
          height: innerH,
          viewBox: '0 0 ' + width + ' ' + innerH,
          role: 'img',
          'aria-label': props.ariaLabel || '',
        }, nodes) : null,
        props.scaleFormat ? h('div', { className: 'sysmon-chart-scale', 'aria-hidden': 'true' },
          h('span', null, props.scaleFormat(max)),
          h('span', null, '0'),
        ) : null,
      )
    }

    // ---------- 小部件 ----------
    function Chip(props) {
      if (!props.item) return null
      return h('span', { className: 'sysmon-chip', title: props.item.title || undefined },
        h('span', { className: 'sysmon-chip-label' }, props.item.label),
        h('span', { className: 'sysmon-chip-value' }, props.item.value),
      )
    }

    function Chips(props) {
      const items = (props.items || []).filter(Boolean)
      if (items.length === 0) return null
      return h('div', { className: 'sysmon-chips' }, items.map((item, i) => h(Chip, { key: i, item })))
    }

    function CardHead(props) {
      return h('div', { className: 'sysmon-card-head' },
        h('div', { className: 'sysmon-card-heading' },
          h('span', { className: 'sysmon-card-icon', style: { color: props.color } }, h(Icon, { kind: props.icon, size: 17 })),
          h('h2', { className: 'sysmon-card-title' }, props.title),
        ),
        props.subtitle ? h('span', { className: 'sysmon-card-sub', title: props.subtitle }, props.subtitle) : null,
      )
    }

    function StatRow(props) {
      const legends = (props.legends || []).filter(Boolean)
      const stats = Array.isArray(props.stats)
        ? props.stats.filter(Boolean)
        : (props.value != null ? [{ value: props.value, label: props.label }] : [])
      return h('div', { className: 'sysmon-stat-row' },
        stats.length ? h('div', { className: 'sysmon-stats' + (props.spread ? ' sysmon-stats--spread' : '') },
          stats.map((s, i) => h('div', {
              key: i,
              className: 'sysmon-stat-main',
              title: s.title || undefined,
            },
            h('span', { className: 'sysmon-big' }, s.value),
            s.label ? h('span', { className: 'sysmon-big-label' }, s.label) : null,
          )),
        ) : null,
        legends.length ? h('div', { className: 'sysmon-legends' }, legends.map((l, i) => h('span', { key: i, className: 'sysmon-legend' },
          h('i', { className: 'sysmon-dot', style: { background: l.color } }),
          h('span', null, l.label),
          h('span', { className: 'sysmon-legend-value' }, l.value),
        ))) : null,
      )
    }

    function CoreTile(props) {
      const hot = Number(props.value) >= 85
      return h('div', { className: 'sysmon-core', title: props.title || undefined },
        h('div', { className: 'sysmon-core-head' },
          h('span', { className: 'sysmon-core-name' },
            h('span', { className: 'sysmon-core-name-full' }, props.t('core') + ' ' + props.index),
            h('span', { className: 'sysmon-core-name-mini' }, String(props.index)),
          ),
          h('span', { className: 'sysmon-core-val', 'data-hot': hot ? '1' : undefined },
            h('span', { className: 'sysmon-core-val-full' }, fmtPct(props.value, 1)),
            h('span', { className: 'sysmon-core-val-short' }, fmtPct(props.value, 0)),
          ),
        ),
        h(Chart, {
          id: 'core-' + props.index,
          compact: true,
          height: 46,
          max: 100,
          times: props.times,
          series: [{ color: 'var(--sysmon-core)', values: props.values, fill: 'flat' }],
          ariaLabel: props.t('core') + ' ' + props.index + ' ' + props.t('chartAria'),
        }),
      )
    }

    // ---------- 五类卡片 ----------
    function CpuCard(props) {
      const t = props.t
      const rail = props.rail === true
      const [rows, setRows] = React.useState(loadCoreRows)
      const cpu = props.data.cpu
      const samples = props.samples
      const times = samples.map((s) => Number(s.ts))
      const coreHistories = cpu.perCore.map((_, i) => samples.map((s) => {
        const arr = s.cpu && Array.isArray(s.cpu.perCore) ? s.cpu.perCore : []
        const v = Number(arr[i])
        return Number.isFinite(v) ? v : 0
      }))
      // Full page: fixed count chosen in the header select (default 8). Right sidebar: always width-adaptive.
      const dense = !rail && rows >= 16
      const micro = !rail && rows >= 32
      const gridClass = 'sysmon-cores'
        + (rail ? ' sysmon-cores--auto' : '')
        + (dense ? ' sysmon-cores--dense' : '')
        + (micro ? ' sysmon-cores--micro' : '')
      const gridStyle = rail ? undefined : { '--sysmon-core-cols': String(rows) }
      const changeRows = (event) => {
        const next = Number(event && event.target ? event.target.value : NaN)
        if (!CORE_ROW_CHOICES.includes(next)) return
        setRows(next)
        try { localStorage.setItem(CORE_ROW_KEY, String(next)) } catch (err) { /* ignore storage errors */ }
      }
      const rowsLabel = (n) => t('perRowUnit').replace('{n}', String(n))
      return h('section', { className: 'sysmon-card sysmon-card--wide', 'aria-label': t('catCpu') },
        h(CardHead, { icon: 'cpu', color: 'var(--sysmon-cpu)', title: t('catCpu'), subtitle: cpu.name }),
        h(StatRow, {
          spread: true,
          stats: [
            { value: fmtPct(cpu.loadPct), label: t('cpuLoad') },
            { value: fmtTemp(cpu.tempC), label: t('temp'), title: cpu.tempC == null ? t('tempUnavailable') : t('thermalNote') },
            { value: fmtFreq(cpu.freqGhz), label: t('frequency') },
          ],
        }),
        cpu.perCore.length > 0 ? h('div', { className: 'sysmon-cores-box' },
          h('div', { className: 'sysmon-cores-head' },
            h('span', { className: 'sysmon-cores-title' }, t('coresTitle')),
            h('div', { className: 'sysmon-cores-tools' },
              h('span', { className: 'sysmon-cores-hint' }, t('coresHint')),
              rail
                ? h('span', { className: 'sysmon-cores-mode', title: t('perRowHint') },
                    h('span', { className: 'sysmon-cores-perrow-label' }, t('perRow')),
                    h('span', { className: 'sysmon-cores-mode-value' }, t('perRowAuto')),
                  )
                : h('label', { className: 'sysmon-cores-perrow', title: t('perRowHint') },
                    h('span', { className: 'sysmon-cores-perrow-label' }, t('perRow')),
                    h('span', { className: 'sysmon-cores-select-wrap' },
                      h('select', {
                        className: 'sysmon-cores-select',
                        value: String(rows),
                        'aria-label': t('perRowHint'),
                        onChange: changeRows,
                      }, CORE_ROW_CHOICES.map((n) => h('option', { key: n, value: String(n) }, rowsLabel(n)))),
                      h('span', { className: 'sysmon-cores-select-caret', 'aria-hidden': 'true' }, h(Icon, { kind: 'chevron', size: 12 })),
                    ),
                  ),
            ),
          ),
          h('div', { className: gridClass, style: gridStyle },
            cpu.perCore.map((v, i) => h(CoreTile, {
              key: i,
              index: i,
              value: v,
              values: coreHistories[i],
              times: times,
              t: t,
              title: dense ? t('core') + ' ' + i + ' · ' + fmtPct(v, 1) : undefined,
            })),
          ),
        ) : null,
      )
    }

    function MemoryCard(props) {
      const t = props.t
      const mem = props.data.memory
      const history = props.samples.map((s) => (s.memory && Number.isFinite(Number(s.memory.usedPct)) ? Number(s.memory.usedPct) : 0))
      const times = props.samples.map((s) => Number(s.ts))
      const physical = fmtBytes(mem.usedBytes, 1) + ' / ' + fmtBytes(mem.totalBytes, 1) + ' (' + fmtPct(mem.usedPct) + ')'
      const virtual = mem.commitLimitBytes > 0
        ? fmtBytes(mem.commitUsedBytes, 1) + ' / ' + fmtBytes(mem.commitLimitBytes, 1) + ' (' + fmtPct(mem.commitPct) + ')'
        : fmtBytes(mem.commitUsedBytes, 1)
      return h('section', { className: 'sysmon-card', 'aria-label': t('catMemory') },
        h(CardHead, { icon: 'memory', color: 'var(--sysmon-mem)', title: t('catMemory'), subtitle: t('physical') + ' ' + fmtBytes(mem.totalBytes, 1) }),
        h(StatRow, {
          spread: true,
          stats: [
            { value: fmtPct(mem.usedPct), label: t('memUsed') },
            { value: fmtTemp(mem.tempC), label: t('temp'), title: mem.tempC == null ? t('memTempUnavailable') : t('memTempNote') },
          ],
        }),
        h(Chart, {
          id: 'memory',
          times: times,
          series: [{ color: 'var(--sysmon-mem)', values: history, fill: true }],
          max: 100,
          height: 148,
          ariaLabel: t('catMemory') + ' ' + t('chartAria'),
        }),
        h(Chips, {
          items: [
            { label: t('physical'), value: physical },
            { label: t('virtual'), value: virtual },
          ],
        }),
      )
    }

    function GpuCard(props) {
      const t = props.t
      const gpu = props.gpu
      const color = props.color || paletteVar(2 + props.index)
      const times = props.samples.map((s) => Number(s.ts))
      const history = props.samples.map((s) => {
        const arr = Array.isArray(s.gpus) ? s.gpus : []
        const found = arr.find((g) => g && g.id === gpu.id)
        return found ? Number(found.loadPct) || 0 : 0
      })
      const vramPct = gpu.vramTotalBytes > 0 ? Math.min(100, (gpu.vramUsedBytes / gpu.vramTotalBytes) * 100) : 0
      const vramShort = fmtBytes(gpu.vramUsedBytes, 1) + (gpu.vramTotalBytes > 0 ? ' / ' + fmtBytes(gpu.vramTotalBytes, 1) : '')
      const vramLong = gpu.vramTotalBytes > 0 ? vramShort + ' (' + fmtPct(vramPct) + ')' : vramShort
      const subtitle = gpu.vendor && gpu.vendor !== 'Other' ? gpu.vendor + ' · ' + gpu.name : gpu.name
      return h('section', { className: 'sysmon-card', 'aria-label': t('catGpu') + ' ' + gpu.name },
        h(CardHead, { icon: 'gpu', color: color, title: t('catGpu') + ' ' + (props.index + 1), subtitle: subtitle }),
        h(StatRow, {
          spread: true,
          stats: [
            { value: fmtPct(gpu.loadPct), label: t('gpuLoad') },
            { value: fmtTemp(gpu.tempC), label: t('temp'), title: gpu.tempC == null ? t('tempUnavailable') : undefined },
          ],
        }),
        h(Chart, {
          id: 'gpu-' + props.index,
          times: times,
          series: [{ color: color, values: history, fill: true }],
          max: 100,
          height: 148,
          ariaLabel: gpu.name + ' ' + t('chartAria'),
        }),
        h(Chips, {
          items: [
            { label: t('vram'), value: vramLong },
          ],
        }),
      )
    }

    function NetworkCard(props) {
      const t = props.t
      const net = props.data.network
      const downHist = props.samples.map((s) => (s.network && Number.isFinite(Number(s.network.downBps)) ? Number(s.network.downBps) : 0))
      const upHist = props.samples.map((s) => (s.network && Number.isFinite(Number(s.network.upBps)) ? Number(s.network.upBps) : 0))
      const times = props.samples.map((s) => Number(s.ts))
      const peak = Math.max(0, Math.max.apply(null, downHist.concat(upHist)))
      const max = niceCeil(peak * 1.05, 1024)
      const names = (net.adapters || []).map((a) => a && a.name).filter(Boolean).join(' · ')
      const downloadColor = props.downloadColor || paletteVar(4)
      const uploadColor = props.uploadColor || paletteVar(7)
      return h('section', { className: 'sysmon-card', 'aria-label': t('catNetwork') },
        h(CardHead, { icon: 'network', color: downloadColor, title: t('catNetwork'), subtitle: t('download') + ' / ' + t('upload') }),
        h(StatRow, {
          legends: [
            { color: downloadColor, label: t('download'), value: fmtRate(net.downBps) },
            { color: uploadColor, label: t('upload'), value: fmtRate(net.upBps) },
          ],
        }),
        h(Chart, {
          id: 'network',
          times: times,
          series: [
            { color: downloadColor, values: downHist, fill: true },
            { color: uploadColor, values: upHist, fill: true },
          ],
          max: max,
          height: 148,
          scaleFormat: fmtRate,
          ariaLabel: t('catNetwork') + ' ' + t('chartAria'),
        }),
        h(Chips, {
          items: [
            { label: t('activeAdapters'), value: names || t('noActiveAdapters'), title: names || undefined },
          ],
        }),
      )
    }

    function DiskCard(props) {
      const t = props.t
      const disk = props.disk
      const readHist = props.samples.map((s) => {
        const arr = Array.isArray(s.disks) ? s.disks : []
        const found = arr.find((d) => d && d.id === disk.id)
        return found ? Number(found.readBps) || 0 : 0
      })
      const writeHist = props.samples.map((s) => {
        const arr = Array.isArray(s.disks) ? s.disks : []
        const found = arr.find((d) => d && d.id === disk.id)
        return found ? Number(found.writeBps) || 0 : 0
      })
      const times = props.samples.map((s) => Number(s.ts))
      const peak = Math.max(0, Math.max.apply(null, readHist.concat(writeHist)))
      const max = niceCeil(peak * 1.05, 1024 * 1024)
      const subtitleParts = []
      if (disk.mounts) subtitleParts.push(disk.mounts)
      subtitleParts.push(disk.name)
      const bus = [disk.busType, disk.mediaType].filter(Boolean).join(' · ')
      const items = [
        { label: t('temp'), value: fmtTemp(disk.tempC), title: disk.tempC == null ? t('tempUnavailable') : undefined },
      ]
      if (disk.sizeBytes > 0) items.push({ label: t('capacity'), value: fmtBytes(disk.sizeBytes, 1) })
      if (disk.mounts) items.push({ label: t('mounts'), value: disk.mounts })
      if (bus) items.push({ label: t('busType'), value: bus })
      const readColor = props.readColor || paletteVar(5 + props.index)
      const writeColor = props.writeColor || paletteVar(8 + props.index)
      return h('section', { className: 'sysmon-card', 'aria-label': t('catDisk') + ' ' + disk.name },
        h(CardHead, { icon: 'disk', color: readColor, title: t('catDisk') + ' ' + (props.index + 1), subtitle: subtitleParts.join(' · ') }),
        h(StatRow, {
          value: fmtRate(disk.readBps + disk.writeBps),
          label: t('diskActivity'),
          legends: [
            { color: readColor, label: t('read'), value: fmtRate(disk.readBps) },
            { color: writeColor, label: t('write'), value: fmtRate(disk.writeBps) },
          ],
        }),
        h(Chart, {
          id: 'disk-' + props.index,
          times: times,
          series: [
            { color: readColor, values: readHist, fill: true },
            { color: writeColor, values: writeHist, fill: true },
          ],
          max: max,
          height: 148,
          scaleFormat: fmtRate,
          ariaLabel: disk.name + ' ' + t('chartAria'),
        }),
        h(Chips, { items: items }),
      )
    }

    // ---------- 顶部多选下拉（部件 + 独立设备） ----------
    function PartsMenu(props) {
      const t = props.t
      const selected = props.selected
      const available = props.available
      const data = props.data
      const [open, setOpen] = React.useState(false)
      const rootRef = React.useRef(null)
      const btnRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const pendingFocusRef = React.useRef('first')
      const gpus = data && Array.isArray(data.gpus) ? data.gpus : []
      const disks = data && Array.isArray(data.disks) ? data.disks : []
      const colors = props.colors || buildDeviceColors(data)

      const menuFocusables = () => (menuRef.current
        ? Array.from(menuRef.current.querySelectorAll('button:not([disabled])'))
        : [])
      const focusMenu = (which) => {
        const items = menuFocusables()
        if (items.length === 0) return false
        const target = which === 'last' ? items[items.length - 1] : items[0]
        target.focus()
        return true
      }
      const openMenu = (which) => {
        pendingFocusRef.current = which
        if (open) focusMenu(which)
        else setOpen(true)
      }

      React.useEffect(() => {
        if (!open) return undefined
        const onDown = (e) => {
          if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
        }
        document.addEventListener('pointerdown', onDown, true)
        return () => document.removeEventListener('pointerdown', onDown, true)
      }, [open])

      React.useEffect(() => {
        if (open) focusMenu(pendingFocusRef.current)
      }, [open])

      const close = (focusButton) => {
        setOpen(false)
        if (focusButton && btnRef.current) btnRef.current.focus()
      }
      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          if (!open) return
          e.preventDefault()
          close(true)
          return
        }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        if (!open) {
          if (e.target !== btnRef.current) return
          e.preventDefault()
          openMenu(e.key === 'ArrowUp' ? 'last' : 'first')
          return
        }
        const items = menuFocusables()
        if (items.length === 0) return
        e.preventDefault()
        const at = items.indexOf(document.activeElement)
        let next
        if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % items.length
        else next = at <= 0 ? items.length - 1 : at - 1
        if (items[next]) items[next].focus()
      }
      const toggle = (token) => {
        if (selected.includes(token)) props.onChange(selected.filter((c) => c !== token))
        else props.onChange(selected.concat([token]))
      }
      const renderItem = (token, opts) => {
        const on = selected.includes(token)
        return h('button', {
            key: token,
            type: 'button',
            role: 'menuitemcheckbox',
            'aria-checked': on,
            tabIndex: -1,
            className: 'sysmon-menu-item',
            onClick: () => toggle(token),
          },
          h('span', { className: 'sysmon-check', 'data-on': on ? '1' : undefined },
            on ? h(Icon, { kind: 'check', size: 12 }) : null,
          ),
          h('span', { className: 'sysmon-menu-swatch', style: { background: opts.color } }),
          h('span', { className: 'sysmon-menu-text' },
            h('span', { className: 'sysmon-menu-label', title: opts.label }, opts.label),
            opts.sub ? h('span', { className: 'sysmon-menu-sub', title: opts.sub }, opts.sub) : null,
          ),
        )
      }

      // 多设备部件直接按设备顺序列出，不插入「显卡」「硬盘」类别标题。
      const rows = []
      rows.push(renderItem('cpu', { color: colors.cpu, label: t('catCpu') }))
      rows.push(renderItem('memory', { color: colors.memory, label: t('catMemory') }))
      gpus.forEach((gpu, i) => {
        rows.push(renderItem('gpu:' + i, {
          color: colors.gpu[i] || paletteVar(2 + i),
          label: gpu && gpu.name ? String(gpu.name) : t('gpuDevice').replace('{n}', String(i + 1)),
        }))
      })
      rows.push(renderItem('network', { color: colors.network.color, label: t('catNetwork') }))
      disks.forEach((disk, i) => {
        const mounts = disk && disk.mounts ? String(disk.mounts) : ''
        const diskColors = colors.disk[i]
        rows.push(renderItem('disk:' + i, {
          color: diskColors ? diskColors.color : paletteVar(5 + i),
          label: disk && disk.name ? String(disk.name) : t('diskDevice').replace('{n}', String(i + 1)),
          sub: mounts || undefined,
        }))
      })
      const allOn = available.length > 0 && available.every((token) => selected.includes(token))

      return h('div', {
          className: 'sysmon-menu',
          ref: rootRef,
          onKeyDown: onKeyDown,
          onBlur: (e) => {
            if (!rootRef.current || rootRef.current.contains(e.relatedTarget)) return
            setOpen(false)
          },
        },
        h('button', {
          type: 'button',
          ref: btnRef,
          className: 'sysmon-menu-btn',
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-controls': 'sysmon-parts-menu',
          onClick: () => {
            pendingFocusRef.current = 'first'
            setOpen((v) => !v)
          },
        },
          h(Icon, { kind: 'sliders', size: 16 }),
          h('span', null, t('showParts')),
          h('span', { className: 'sysmon-menu-badge' }, selected.length + '/' + available.length),
          h('span', { className: 'sysmon-menu-caret', 'data-open': open ? '1' : undefined }, h(Icon, { kind: 'chevron', size: 14 })),
        ),
        open ? h('div', {
            id: 'sysmon-parts-menu',
            className: 'sysmon-menu-pop',
            role: 'menu',
            'aria-label': t('showParts'),
            ref: menuRef,
          },
          h('div', { className: 'sysmon-menu-title' }, t('showParts')),
          h('div', { className: 'sysmon-menu-list' }, rows),
          h('div', { className: 'sysmon-menu-foot' },
            h('button', {
              type: 'button',
              role: 'menuitem',
              tabIndex: -1,
              className: 'sysmon-menu-all',
              disabled: allOn,
              onClick: () => props.onChange(available.slice()),
            }, t('showAll')),
            h('button', {
              type: 'button',
              role: 'menuitem',
              tabIndex: -1,
              className: 'sysmon-menu-all',
              disabled: selected.length === 0,
              onClick: () => props.onChange([]),
            }, t('hideAll')),
          ),
        ) : null,
      )
    }

    // ---------- 页面 ----------
    function StateBlock(props) {
      return h('div', { className: 'sysmon-state', role: props.role || undefined },
        props.spinner
          ? h('span', { className: 'sysmon-spinner', 'aria-hidden': 'true' })
          : h('span', { className: 'sysmon-state-icon' }, h(Icon, { kind: props.icon || 'alert', size: 26 })),
        h('h2', null, props.title),
        props.body ? h('p', null, props.body) : null,
        props.actionLabel ? h('button', { type: 'button', className: 'sysmon-btn-primary', onClick: props.onAction }, props.actionLabel) : null,
      )
    }

    function MonitorPage(props) {
      const t = props.t || ((key) => DICT_ZH[key] || key)
      const rail = props.variant === 'rail'
      const [selected, setSelected] = React.useState(loadSelection)
      const [state, setState] = React.useState({
        data: null,
        samples: [],
        pending: true,
        error: null,
        stale: false,
        connected: true,
      })
      const aliveRef = React.useRef(true)
      const busyRef = React.useRef(false)
      const data = state.data
      const selection = data
        ? (selected === null ? defaultSelection(data) : normalizeSelection(selected, data))
        : []
      const available = data ? availableTokens(data) : []
      const colors = data ? buildDeviceColors(data) : null

      // First data arrival picks the default (CPU + memory + discrete GPU); later visits use the stored choice.
      React.useEffect(() => {
        if (!data) return
        if (selected === null) {
          setSelected(defaultSelection(data))
          return
        }
        const next = normalizeSelection(selected, data)
        if (!sameSelection(next, selected)) setSelected(next)
      }, [selected, data])

      React.useEffect(() => {
        aliveRef.current = true
        return () => { aliveRef.current = false }
      }, [])

      React.useEffect(() => {
        if (selected === null) return
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selected)) } catch (err) { /* ignore */ }
      }, [selected])

      const refresh = React.useCallback(async () => {
        if (busyRef.current) return
        busyRef.current = true
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
        const timeoutId = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null
        try {
          const res = await fetch('/system-monitor/snapshot', {
            method: 'GET',
            headers: { 'x-system-monitor': '1' },
            cache: 'no-store',
            credentials: 'same-origin',
            signal: controller ? controller.signal : undefined,
          })
          if (!res.ok) throw new Error('HTTP ' + res.status)
          const payload = await res.json()
          if (!aliveRef.current) return
          setState((prev) => {
            const data = payload.data || null
            if (!data) {
              return {
                ...prev,
                pending: payload.pending !== false && !payload.error,
                error: payload.error || null,
                stale: !!payload.stale,
                connected: true,
              }
            }
            const last = prev.samples.length ? prev.samples[prev.samples.length - 1] : null
            let samples = prev.samples
            if (!last || last.ts !== data.ts) {
              const tsNum = Number(data.ts)
              samples = Number.isFinite(tsNum)
                ? prev.samples.filter((s) => {
                  const st = Number(s && s.ts)
                  return Number.isFinite(st) && st >= tsNum - WINDOW_MS
                })
                : prev.samples
              samples = samples.concat([data])
              if (samples.length > MAX_SAMPLES) samples = samples.slice(-MAX_SAMPLES)
            }
            return {
              data,
              samples,
              pending: false,
              error: payload.error || null,
              stale: !!payload.stale,
              connected: true,
            }
          })
        } catch (err) {
          if (!aliveRef.current) return
          const aborted = !!err && err.name === 'AbortError'
          const msg = aborted ? t('requestTimeout') : String(err && err.message ? err.message : err)
          setState((prev) => ({
            ...prev,
            pending: false,
            connected: false,
            error: msg,
            stale: prev.data ? true : prev.stale,
          }))
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId)
          busyRef.current = false
        }
      }, [t])

      React.useEffect(() => {
        let stopped = false
        let timer = null
        const loop = async () => {
          try {
            await refresh()
          } finally {
            if (!stopped) timer = setTimeout(loop, POLL_MS)
          }
        }
        loop()
        return () => {
          stopped = true
          if (timer) clearTimeout(timer)
        }
      }, [refresh])

      const retry = () => {
        setState((prev) => ({ ...prev, error: null, pending: !prev.data }))
        refresh()
      }

      const updateSelection = (next) => {
        setSelected(data ? normalizeSelection(next, data) : next.slice())
      }

      const displayError = state.error ? localizeHostError(t, state.error) : null
      const samples = state.samples.length ? state.samples : (data ? [data] : [])
      let tone = 'ok'
      let statusText = t('statusOnline')
      if (!data) {
        if (state.pending && !state.error) {
          tone = 'idle'
          statusText = t('statusLoading')
        } else {
          tone = 'err'
          statusText = t('statusOffline')
        }
      } else if (!state.connected) {
        tone = 'err'
        statusText = t('statusOffline')
      } else if (state.stale || state.error) {
        tone = 'warn'
        statusText = t('statusStale')
      }

      let content = null
      if (!data) {
        if (state.error) {
          content = h(StateBlock, {
            icon: 'alert',
            title: t('errorTitle'),
            body: displayError,
            actionLabel: t('retry'),
            onAction: retry,
            role: 'alert',
          })
        } else {
          content = h(StateBlock, {
            spinner: true,
            title: t('loadingTitle'),
            body: t('loadingBody'),
          })
        }
      } else if (selection.length === 0) {
        content = h(StateBlock, {
          icon: 'layers',
          title: t('emptyTitle'),
          body: t('emptyBody'),
          actionLabel: t('emptyAction'),
          onAction: () => updateSelection(available.slice()),
        })
      } else {
        const cards = []
        if (selection.includes('cpu')) cards.push(h(CpuCard, { key: 'cpu', data, samples, t, rail }))
        if (selection.includes('memory')) cards.push(h(MemoryCard, { key: 'memory', data, samples, t }))
        if (Array.isArray(data.gpus)) {
          data.gpus.forEach((gpu, i) => {
            if (selection.includes('gpu:' + i)) cards.push(h(GpuCard, { key: gpu.id || ('gpu-' + i), data, samples, gpu, index: i, color: colors.gpu[i], t }))
          })
        }
        if (selection.includes('network')) {
          cards.push(h(NetworkCard, {
            key: 'network', data, samples, t,
            downloadColor: colors.network.color,
            uploadColor: colors.network.secondary,
          }))
        }
        if (Array.isArray(data.disks)) {
          data.disks.forEach((disk, i) => {
            if (selection.includes('disk:' + i)) {
              cards.push(h(DiskCard, {
                key: disk.id || ('disk-' + i), data, samples, disk, index: i, t,
                readColor: colors.disk[i] ? colors.disk[i].color : paletteVar(5 + i),
                writeColor: colors.disk[i] ? colors.disk[i].secondary : paletteVar(8 + i),
              }))
            }
          })
        }
        content = h('div', { className: 'sysmon-grid' }, cards)
      }

      const bannerText = !data || tone === 'ok'
        ? null
        : !state.connected
          ? t('statusOffline') + (displayError ? ' · ' + displayError : '')
          : (displayError ? displayError : t('staleNote'))
      const banner = bannerText
        ? h('div', { className: 'sysmon-banner', role: 'status' },
            h(Icon, { kind: 'alert', size: 15 }),
            h('span', null, bannerText),
          )
        : null

      return h('div', { className: 'sysmon-page' + (rail ? ' sysmon-page--rail' : '') },
        h('style', null, CSS_TEXT),
        h('header', { className: 'sysmon-header' },
          h('div', { className: 'sysmon-header-inner' },
            h('div', { className: 'sysmon-brand' },
              h('span', { className: 'sysmon-brand-icon' }, h(Icon, { kind: 'monitor', size: 21 })),
              h('div', { className: 'sysmon-brand-text' },
                h('h1', null, t('title')),
                h('p', null, t('subtitle')),
              ),
            ),
            h('div', { className: 'sysmon-header-right' },
              data ? h('span', { className: 'sysmon-updated' }, t('updatedAt') + ' ' + fmtClock(data.ts)) : null,
              h('span', { className: 'sysmon-status', 'data-tone': tone, role: 'status' },
                h('i', { className: 'sysmon-status-dot', 'aria-hidden': 'true' }),
                statusText,
              ),
              data ? h(PartsMenu, { selected: selection, available, data, colors, onChange: updateSelection, t }) : null,
            ),
          ),
        ),
        h('main', { className: 'sysmon-body' },
          banner,
          content,
        ),
      )
    }

    function NavIcon(owner) {
      const size = owner && owner.size ? owner.size : 18
      return h(Icon, { kind: 'monitor', size: size })
    }

    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: DICT_ZH, en: DICT_EN }), 'system-monitor: locale')
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      }, MonitorPage))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 25,
        label: () => t('nav'),
        locale: NS,
      }, NavIcon))

      function RightTabTitle() {
        return h('span', { className: 'sysmon-tab-title' },
          h(Icon, { kind: 'monitor', size: 14 }),
          h('span', null, t('tabTitle')),
        )
      }

      function RightMonitorBody() {
        return h(MonitorPage, { t, variant: 'rail' })
      }

      // Optional services from dsh-client-ui-sidebar-right: degrade quietly on hosts without a right sidebar.
      function registerRightbar(sub) {
        sub.effect(() => {
          const tabs = sub.sidebarRightTabs
          if (!tabs || typeof tabs.register !== 'function') return undefined
          const disposers = []
          const keep = (d) => {
            if (typeof d === 'function') disposers.push(d)
            else if (d && typeof d.dispose === 'function') disposers.push(() => d.dispose())
          }
          try {
            keep(tabs.register({
              id: RIGHT_ID,
              kind: RIGHT_KIND,
              title: () => t('tabTitle'),
              guide: [{
                id: RIGHT_GUIDE_ID,
                order: 30,
                title: () => t('tabTitle'),
                description: () => t('guideDescription'),
                icon: NavIcon,
              }],
            }))
            keep(sub.slots.inject('sidebar.right.pane.tab', () => sub.slots.register({
              name: 'sidebar.right.pane.tab',
              key: RIGHT_ID,
            }, RightMonitorBody)))
            keep(sub.slots.inject('sidebar.right.pane.tab.title', () => sub.slots.register({
              name: 'sidebar.right.pane.tab.title',
              key: RIGHT_ID,
            }, RightTabTitle)))
          } catch (err) {
            for (const fn of disposers.splice(0)) { try { fn() } catch (e) { /* ignore */ } }
            return undefined
          }
          return () => {
            for (const fn of disposers.splice(0)) { try { fn() } catch (e) { /* ignore */ } }
          }
        }, 'system-monitor: rightbar tab')
      }
      ctx.inject(['sidebarRightTabs'], registerRightbar)
    }

    const CSS_TEXT = `
.sysmon-page {
  /* Data-viz palette: twelve fixed hue families mixed only from status/chart tokens in oklab.
     --dsw-alias-brand-primary is intentionally unused (appearance plugins may repaint it). */
  --sysmon-p0: var(--dsw-alias-trajectory-accent, #3b82f6);
  --sysmon-p1: var(--dsw-alias-state-done-primary, #7c3aed);
  --sysmon-p2: var(--dsw-alias-state-success-primary);
  --sysmon-p3: color-mix(in oklab, var(--dsw-alias-trajectory-accent, #3b82f6) 45%, var(--dsw-alias-state-success-primary));
  --sysmon-p4: color-mix(in oklab, var(--dsw-alias-state-done-primary, #7c3aed) 55%, var(--dsw-alias-state-error-secondary, #f25a5a));
  --sysmon-p5: var(--dsw-alias-state-warn-primary);
  --sysmon-p6: color-mix(in oklab, var(--dsw-alias-state-success-primary) 55%, var(--dsw-alias-state-warn-secondary, #f7ad31));
  --sysmon-p7: color-mix(in oklab, var(--dsw-alias-state-warn-primary) 50%, var(--dsw-alias-state-error-primary));
  --sysmon-p8: color-mix(in oklab, var(--dsw-alias-state-done-primary, #7c3aed) 50%, var(--dsw-alias-trajectory-accent, #3b82f6));
  --sysmon-p9: var(--dsw-alias-state-error-secondary, #f25a5a);
  --sysmon-p10: color-mix(in oklab, var(--dsw-alias-trajectory-accent, #3b82f6) 68%, var(--dsw-alias-state-success-primary));
  --sysmon-p11: color-mix(in oklab, var(--dsw-alias-label-secondary) 82%, var(--dsw-alias-state-done-primary, #7c3aed));
  --sysmon-cpu: var(--sysmon-p0);
  --sysmon-mem: var(--sysmon-p1);
  --sysmon-core: var(--sysmon-p0);
  --sysmon-muted: var(--dsw-alias-label-secondary);
  --sysmon-hover: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  position: relative;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  background-color: var(--dsw-alias-bg-base);
  background-image: radial-gradient(900px 420px at 88% -12%, color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent), transparent 68%);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.45;
  scrollbar-width: thin;
  scrollbar-color: var(--dsw-alias-border-l2) transparent;
  box-sizing: border-box;
}
.sysmon-page *, .sysmon-page *::before, .sysmon-page *::after { box-sizing: border-box; }
.sysmon-header {
  position: sticky;
  top: 0;
  z-index: 30;
  padding: calc(var(--dsh-frame-top-clearance, 0px) + 15px) 22px 11px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 86%, transparent);
  -webkit-backdrop-filter: blur(14px) saturate(1.15);
  backdrop-filter: blur(14px) saturate(1.15);
  border-bottom: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 70%, transparent);
}
.sysmon-header-inner {
  container-type: inline-size;
  max-width: 1400px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
}
.sysmon-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.sysmon-brand-icon {
  width: 38px; height: 38px; flex: none; border-radius: 12px;
  display: inline-grid; place-items: center;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 20%, transparent);
}
.sysmon-brand-text { min-width: 0; }
.sysmon-brand-text h1 { margin: 0; font-size: 18px; font-weight: 600; line-height: 1.25; letter-spacing: .2px; }
.sysmon-brand-text p { margin: 2px 0 0; font-size: 12px; line-height: 1.4; color: var(--sysmon-muted); }
.sysmon-header-right { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 10px; }
.sysmon-updated { font-size: 11px; color: var(--sysmon-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sysmon-status {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 62%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; white-space: nowrap;
}
.sysmon-status-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); flex: none; }
.sysmon-status[data-tone="ok"] .sysmon-status-dot { background: var(--dsw-alias-state-success-primary); animation: sysmon-pulse 2.4s ease-in-out infinite; }
.sysmon-status[data-tone="warn"] .sysmon-status-dot { background: var(--dsw-alias-state-warn-primary); }
.sysmon-status[data-tone="err"] .sysmon-status-dot { background: var(--dsw-alias-state-error-primary); }
.sysmon-status[data-tone="idle"] .sysmon-status-dot { animation: sysmon-pulse 1.2s ease-in-out infinite; }
.sysmon-menu { position: relative; }
.sysmon-menu-btn {
  height: 36px; padding: 0 10px 0 11px;
  display: inline-flex; align-items: center; gap: 8px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer;
  transition: background-color .15s ease, border-color .15s ease;
}
.sysmon-menu-btn:hover { background: var(--sysmon-hover); border-color: color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent); }
.sysmon-menu-btn:focus-visible, .sysmon-menu-item:focus-visible, .sysmon-menu-all:focus-visible, .sysmon-btn-primary:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px;
}
.sysmon-menu-badge {
  font-size: 11px; line-height: 1; padding: 3px 6px; border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums;
}
.sysmon-menu-caret { display: inline-flex; color: var(--sysmon-muted); transition: transform .16s ease; }
.sysmon-menu-caret[data-open="1"] { transform: rotate(180deg); }
.sysmon-menu-pop {
  position: absolute; right: 0; top: calc(100% + 8px); z-index: 60;
  width: 270px; width: min(270px, calc(100cqw - 16px));
  max-width: calc(100vw - 24px); padding: 6px;
  border-radius: 13px;
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2));
  border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 16px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent), 0 2px 6px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  animation: sysmon-pop .14s ease-out;
  transform-origin: top right;
}
.sysmon-menu-title { padding: 5px 8px 4px; font-size: 11px; font-weight: 600; letter-spacing: .3px; color: var(--sysmon-muted); }
.sysmon-menu-list {
  max-height: min(46vh, 340px);
  overflow-y: auto; overscroll-behavior: contain;
  padding-right: 2px;
  scrollbar-width: thin;
  scrollbar-color: var(--dsw-alias-border-l2) transparent;
}
.sysmon-menu-item {
  width: 100%; display: flex; align-items: center; gap: 9px;
  padding: 7px 8px; border: none; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; text-align: left; cursor: pointer;
}
.sysmon-menu-item:hover, .sysmon-menu-item:focus-visible { background: var(--sysmon-hover); }
.sysmon-menu-item:focus-visible { outline-offset: -2px; }
.sysmon-check {
  width: 17px; height: 17px; flex: none; border-radius: 5px;
  display: inline-grid; place-items: center;
  border: 1px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-bg-base);
  background: transparent;
  transition: background-color .12s ease, border-color .12s ease;
}
.sysmon-check[data-on="1"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.sysmon-menu-swatch { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.sysmon-menu-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.sysmon-menu-label {
  line-height: 1.35; white-space: nowrap;
  min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
}
.sysmon-menu-sub {
  font-size: 11px; line-height: 1.3; color: var(--sysmon-muted);
  min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.sysmon-menu-foot {
  margin-top: 4px; padding-top: 6px; border-top: 1px solid var(--dsw-alias-border-l1);
  display: flex; justify-content: space-between; align-items: center; gap: 4px;
}
.sysmon-menu-all {
  border: none; background: transparent; color: var(--dsw-alias-brand-primary);
  font: inherit; font-size: 12px; padding: 5px 8px; border-radius: 6px; cursor: pointer;
}
.sysmon-menu-all:hover:not(:disabled) { background: var(--sysmon-hover); }
.sysmon-menu-all:disabled { opacity: .45; cursor: default; }
.sysmon-body { max-width: 1400px; margin: 0 auto; padding: 16px 22px 36px; }
.sysmon-banner {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 9px 12px; margin-bottom: 14px; border-radius: 10px;
  font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 26%, transparent);
}
.sysmon-banner svg { flex: none; margin-top: 2px; color: var(--dsw-alias-state-warn-primary); }
.sysmon-banner span { min-width: 0; overflow-wrap: anywhere; }
.sysmon-grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
.sysmon-card {
  grid-column: span 6;
  min-width: 0;
  display: flex; flex-direction: column; gap: 12px;
  padding: 16px 16px 15px;
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-border-l2) 40%, transparent);
}
.sysmon-card--wide { grid-column: span 12; }
.sysmon-card-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
.sysmon-card-heading { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sysmon-card-icon {
  width: 28px; height: 28px; flex: none; border-radius: 8px;
  display: inline-grid; place-items: center;
  background: color-mix(in srgb, currentColor 12%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
}
.sysmon-card-title { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: .2px; white-space: nowrap; }
.sysmon-card-sub {
  font-size: 12px; color: var(--sysmon-muted);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  flex: 0 1 auto; max-width: 100%;
}
.sysmon-stat-row { display: flex; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; gap: 6px 16px; min-width: 0; container-type: inline-size; }
.sysmon-stats { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px 22px; min-width: 0; }
/* Spread layout (CPU, memory, GPU): first stat left, middle centered, last right; works for 2 or 3 stats. */
.sysmon-stats--spread {
  flex: 1 1 100%; width: 100%;
  display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr);
  align-items: end; gap: 6px 12px;
}
.sysmon-stats--spread .sysmon-stat-main { min-width: 0; }
.sysmon-stats--spread .sysmon-stat-main:first-child { justify-self: start; }
.sysmon-stats--spread .sysmon-stat-main:last-child { justify-self: end; }
.sysmon-stats--spread .sysmon-stat-main:nth-child(2):not(:last-child) { justify-self: center; }
.sysmon-stat-main { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.sysmon-big { font-size: 30px; font-weight: 600; line-height: 1.05; letter-spacing: -.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sysmon-big-label { font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.sysmon-legends { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; min-width: 0; }
.sysmon-legend { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sysmon-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.sysmon-legend-value { color: var(--dsw-alias-label-primary); font-weight: 500; }
.sysmon-chart {
  position: relative; width: 100%;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-border-l2) 85%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 62%, transparent);
  overflow: hidden;
}
.sysmon-chart svg { display: block; }
.sysmon-chart--compact { border-radius: 7px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 44%, transparent); }
.sysmon-chart-scale {
  position: absolute; inset: 5px auto 5px 6px; width: 56px;
  display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start;
  pointer-events: none; font-size: 10px; line-height: 1; color: var(--sysmon-muted);
  font-variant-numeric: tabular-nums;
}
.sysmon-chart-scale span {
  padding: 2px 4px; border-radius: 4px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 76%, transparent);
}
.sysmon-chips { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.sysmon-chip {
  display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; max-width: 100%;
  padding: 5px 9px; border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 54%, transparent);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 88%, transparent);
  font-size: 12px; line-height: 1.35;
}
.sysmon-chip-label { color: var(--sysmon-muted); white-space: nowrap; flex: none; }
.sysmon-chip-value { color: var(--dsw-alias-label-primary); font-weight: 500; font-variant-numeric: tabular-nums; min-width: 0; overflow-wrap: anywhere; }
.sysmon-cores-box { container-type: inline-size; container-name: sysmon-cores; }
.sysmon-cores-head {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 10px;
  margin-top: 2px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary);
}
.sysmon-cores-title { white-space: nowrap; }
.sysmon-cores-tools { display: inline-flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 4px 10px; min-width: 0; }
.sysmon-cores-hint { font-size: 11px; font-weight: 400; color: var(--sysmon-muted); }
.sysmon-cores-perrow { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; color: var(--sysmon-muted); white-space: nowrap; cursor: pointer; }
.sysmon-cores-perrow-label { font-weight: 400; color: var(--sysmon-muted); }
.sysmon-cores-select-wrap { position: relative; display: inline-flex; align-items: center; }
.sysmon-cores-select {
  appearance: none; -webkit-appearance: none; margin: 0;
  height: 25px; padding: 0 21px 0 8px;
  border-radius: 7px; border: 1px solid var(--dsw-alias-border-l2);
  background-color: color-mix(in srgb, var(--dsw-alias-bg-base) 62%, transparent);
  color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 11.5px; font-weight: 500; line-height: 1.2;
  cursor: pointer; transition: border-color .14s ease, background-color .14s ease;
}
.sysmon-cores-select:hover { border-color: var(--dsw-alias-border-l3); background-color: color-mix(in srgb, var(--dsw-alias-bg-base) 74%, transparent); }
.sysmon-cores-select:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent); outline-offset: 1px; }
.sysmon-cores-select-caret { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); display: inline-flex; pointer-events: none; color: var(--sysmon-muted); }
.sysmon-cores-mode {
  display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px;
  border-radius: 6px; border: 1px solid color-mix(in srgb, var(--dsw-alias-border-l2) 82%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 46%, transparent);
  font-size: 10.5px; font-weight: 500; color: var(--dsw-alias-label-secondary); white-space: nowrap;
}
.sysmon-cores { display: grid; grid-template-columns: repeat(var(--sysmon-core-cols, 8), minmax(0, 1fr)); gap: 8px; }
.sysmon-cores--auto { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sysmon-core {
  min-width: 0; padding: 8px 8px 7px; border-radius: 10px;
  display: flex; flex-direction: column; gap: 6px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 40%, transparent);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 82%, transparent);
}
.sysmon-core-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; line-height: 1.3; }
.sysmon-core-name { color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sysmon-core-val { color: var(--dsw-alias-label-primary); font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sysmon-core-val[data-hot="1"] { color: var(--dsw-alias-state-warn-primary); }
.sysmon-core-name-mini, .sysmon-core-val-short { display: none; }
/* Fixed 16 / 32 per row on the full page: denser tiles, compact value, and at 32-per-row just the core index + chart. */
.sysmon-cores--dense { gap: 5px; }
.sysmon-cores--dense .sysmon-core { padding: 4px 4px 3px; border-radius: 7px; gap: 3px; }
.sysmon-cores--dense .sysmon-core-head { font-size: 9.5px; gap: 2px; }
.sysmon-cores--dense .sysmon-core-name-full,
.sysmon-cores--dense .sysmon-core-val-full { display: none; }
.sysmon-cores--dense .sysmon-core-name-mini { display: inline; }
.sysmon-cores--dense .sysmon-core-val-short { display: inline; }
.sysmon-cores--micro { gap: 4px; }
.sysmon-cores--micro .sysmon-core { padding: 3px 2px 2px; gap: 2px; border-radius: 5px; }
.sysmon-cores--micro .sysmon-core-head { justify-content: center; }
.sysmon-cores--micro .sysmon-core-val { display: none; }
.sysmon-empty-note {
  padding: 26px 12px; text-align: center; font-size: 13px; color: var(--sysmon-muted);
  border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 34%, transparent);
}
.sysmon-state {
  max-width: 520px; margin: 64px auto 0; padding: 30px 24px;
  display: flex; flex-direction: column; align-items: center; text-align: center; gap: 9px;
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
}
.sysmon-state-icon {
  width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
}
.sysmon-spinner {
  width: 28px; height: 28px; border-radius: 50%;
  border: 2.5px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-brand-primary);
  animation: sysmon-spin .9s linear infinite;
}
.sysmon-state h2 { margin: 4px 0 0; font-size: 16px; font-weight: 600; }
.sysmon-state p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.sysmon-btn-primary {
  margin-top: 8px; height: 34px; padding: 0 16px; border-radius: 9px; border: none;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
  font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
}
.sysmon-btn-primary:hover { background: color-mix(in oklab, var(--dsw-alias-brand-primary) 86%, var(--dsw-alias-label-primary)); }
/* ---------- 右侧栏紧凑布局：窄屏单列、隐藏品牌区、收紧卡片与核心网格 ---------- */
.sysmon-page--rail { background-image: none; font-size: 12.5px; }
.sysmon-page--rail .sysmon-header { padding: 9px 11px 8px; top: 0; }
.sysmon-page--rail .sysmon-header-inner { max-width: none; flex-wrap: nowrap; justify-content: flex-end; gap: 6px; }
.sysmon-page--rail .sysmon-brand { display: none; }
.sysmon-page--rail .sysmon-header-right { width: 100%; flex-wrap: nowrap; justify-content: space-between; gap: 6px; }
.sysmon-page--rail .sysmon-updated { display: none; }
.sysmon-page--rail .sysmon-status { height: 28px; padding: 0 8px; font-size: 11.5px; gap: 5px; }
.sysmon-page--rail .sysmon-menu { margin-left: auto; }
.sysmon-page--rail .sysmon-menu-btn { height: 32px; padding: 0 8px 0 9px; gap: 6px; font-size: 12px; border-radius: 9px; }
.sysmon-page--rail .sysmon-menu-pop { width: 272px; width: min(272px, calc(100cqw - 16px)); }
.sysmon-page--rail .sysmon-body { max-width: none; padding: 10px 10px 24px; }
.sysmon-page--rail .sysmon-banner { margin-bottom: 10px; padding: 8px 10px; font-size: 11.5px; }
.sysmon-page--rail .sysmon-grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
.sysmon-page--rail .sysmon-card,
.sysmon-page--rail .sysmon-card--wide { grid-column: 1 / -1; padding: 12px 12px 11px; gap: 9px; border-radius: 12px; }
.sysmon-page--rail .sysmon-card-title { font-size: 13.5px; }
.sysmon-page--rail .sysmon-card-sub { flex-basis: 100%; max-width: 100%; }
.sysmon-page--rail .sysmon-stats { gap: 6px 14px; }
.sysmon-page--rail .sysmon-big { font-size: 25px; }
.sysmon-page--rail .sysmon-legend { font-size: 11.5px; }
.sysmon-page--rail .sysmon-chips { gap: 5px; }
.sysmon-page--rail .sysmon-chip { padding: 4px 7px; font-size: 11.5px; }
.sysmon-page--rail .sysmon-cores-head { padding-top: 9px; }
.sysmon-page--rail .sysmon-cores-hint { display: none; }
.sysmon-page--rail .sysmon-cores-tools { justify-content: flex-end; }
.sysmon-page--rail .sysmon-cores { gap: 6px; }
.sysmon-page--rail .sysmon-core { padding: 5px 4px 4px; border-radius: 8px; gap: 4px; }
.sysmon-page--rail .sysmon-core-head { font-size: 10px; gap: 2px; }
.sysmon-page--rail .sysmon-state { margin: 24px auto 0; padding: 22px 16px; border-radius: 14px; }
.sysmon-page--rail .sysmon-state h2 { font-size: 15px; }
.sysmon-page--rail .sysmon-state p { font-size: 12px; }
.sysmon-tab-title { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
/* Right sidebar core grid: only 2 / 4 / 8 / 16 / 32 charts per row, chosen from the actual width of the grid. */
@container sysmon-cores (min-width: 304px) {
  .sysmon-cores--auto { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .sysmon-page--rail .sysmon-core-val-full { display: none; }
  .sysmon-page--rail .sysmon-core-val-short { display: inline; }
}
@container sysmon-cores (min-width: 620px) {
  .sysmon-cores--auto { grid-template-columns: repeat(8, minmax(0, 1fr)); }
}
@container sysmon-cores (min-width: 1242px) {
  .sysmon-cores--auto { grid-template-columns: repeat(16, minmax(0, 1fr)); }
}
@container sysmon-cores (min-width: 2490px) {
  .sysmon-cores--auto { grid-template-columns: repeat(32, minmax(0, 1fr)); }
}
/* Fixed-count full-page grids on narrow windows: keep all columns but compact each tile so nothing overflows. */
@container sysmon-cores (max-width: 900px) {
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) { gap: 6px; }
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core { padding: 5px 4px 4px; border-radius: 8px; gap: 4px; }
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-head { font-size: 10px; gap: 2px; }
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-name-full,
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-val-full { display: none; }
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-name-mini { display: inline; }
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-val-short { display: inline; }
}
@container sysmon-cores (max-width: 420px) {
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-val { display: none; }
  .sysmon-cores:not(.sysmon-cores--auto):not(.sysmon-cores--dense):not(.sysmon-cores--micro) .sysmon-core-head { justify-content: center; }
}
/* Summary row adapts to the card width: inline when roomy, stacked value-over-label when the row is narrow (rail / small cards). */
@container (max-width: 430px) {
  .sysmon-stat-row .sysmon-stats--spread { gap: 4px 10px; }
  .sysmon-stat-row .sysmon-stats--spread .sysmon-stat-main { flex-direction: column; align-items: flex-start; gap: 2px; }
  .sysmon-stat-row .sysmon-stats--spread .sysmon-stat-main:first-child { align-items: flex-start; text-align: left; }
  .sysmon-stat-row .sysmon-stats--spread .sysmon-stat-main:last-child { align-items: flex-end; text-align: right; }
  .sysmon-stat-row .sysmon-stats--spread .sysmon-stat-main:nth-child(2):not(:last-child) { align-items: center; text-align: center; }
}
@container (max-width: 340px) {
  .sysmon-page .sysmon-stats--spread .sysmon-big { font-size: 21px; letter-spacing: -.2px; }
  .sysmon-page .sysmon-stats--spread .sysmon-big-label { font-size: 11.5px; }
}
@keyframes sysmon-spin { to { transform: rotate(360deg); } }
@keyframes sysmon-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
@keyframes sysmon-pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
@media (max-width: 980px) {
  .sysmon-card { grid-column: span 12; }
}
@media (max-width: 720px) {
  .sysmon-header { padding-left: 14px; padding-right: 14px; }
  .sysmon-body { padding: 14px 14px 28px; }
  .sysmon-brand-text p { display: none; }
  .sysmon-updated { display: none; }
  .sysmon-header-right { width: 100%; justify-content: space-between; }
  .sysmon-menu { margin-left: auto; }
  .sysmon-menu-pop { right: 0; }
  .sysmon-big { font-size: 26px; }
  .sysmon-card { padding: 14px 13px 13px; }
  .sysmon-state { margin-top: 36px; }
}
@media (prefers-reduced-motion: reduce) {
  .sysmon-status-dot, .sysmon-spinner, .sysmon-menu-pop { animation: none !important; }
  .sysmon-menu-btn, .sysmon-menu-caret, .sysmon-check, .sysmon-cores-select { transition: none; }
}
`

    return { inject, apply }
  }
})() })
