/**
 * dsh-system-monitor — 实时系统监控（Host 半）。
 *
 * 作为常驻子进程运行 collector.ps1，每秒读取一行 JSON 快照，
 * 并通过本机同源 HTTP 路由 /system-monitor/snapshot 提供给前端。
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

export const name = 'dsh-system-monitor'
export const inject = ['webServer']

const SCRIPT = fileURLToPath(new URL('./collector.ps1', import.meta.url))
const ROUTE = '/system-monitor/snapshot'
const RESTART_MS = 3000
const MAX_LINE = 1024 * 1024

const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v])
const nm = (v, d = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
const nullable = (v) => {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

function powershellPath() {
  if (process.platform !== 'win32') return 'powershell.exe'
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  const full = `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
  return existsSync(full) ? full : 'powershell.exe'
}

/** 把采集器输出整理成稳定的结构，并对 CIM 不可用时的内存总量做兜底。 */
function normalize(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (raw.fatal) throw new Error(String(raw.fatal))

  const c = raw.cpu || {}
  const perCore = list(c.perCore).map((v) => clamp(nm(v), 0, 100))
  const cpu = {
    name: String(c.name || 'CPU'),
    loadPct: clamp(nm(c.loadPct), 0, 100),
    perCore,
    tempC: nullable(c.tempC),
    freqGhz: nullable(c.freqGhz),
    baseGhz: nullable(c.baseGhz),
    coreCount: perCore.length,
  }

  const m = raw.memory || {}
  let totalBytes = Math.max(0, nm(m.totalBytes))
  const rawTotal = totalBytes
  if (totalBytes <= 0) totalBytes = os.totalmem()
  let availBytes = clamp(nm(m.availBytes), 0, totalBytes)
  let usedBytes = Math.max(0, nm(m.usedBytes))
  if (rawTotal <= 0 && availBytes > 0) usedBytes = Math.max(0, totalBytes - availBytes)
  if (usedBytes > totalBytes) usedBytes = totalBytes
  if (usedBytes <= 0 && availBytes > 0 && availBytes < totalBytes) usedBytes = totalBytes - availBytes
  const commitUsedBytes = Math.max(0, nm(m.commitUsedBytes))
  const commitLimitBytes = Math.max(0, nm(m.commitLimitBytes))
  const memory = {
    totalBytes,
    usedBytes,
    availBytes: Math.max(0, totalBytes - usedBytes),
    usedPct: totalBytes > 0 ? clamp((usedBytes / totalBytes) * 100, 0, 100) : 0,
    commitUsedBytes,
    commitLimitBytes,
    commitPct: commitLimitBytes > 0 ? clamp((commitUsedBytes / commitLimitBytes) * 100, 0, 100) : 0,
    tempC: nullable(m.tempC),
  }

  const seenGpu = new Set()
  const gpus = []
  for (const g of list(raw.gpus)) {
    if (!g || typeof g !== 'object') continue
    const id = String(g.id || `gpu:${gpus.length}`)
    if (seenGpu.has(id)) continue
    seenGpu.add(id)
    gpus.push({
      id,
      luid: String(g.luid || ''),
      name: String(g.name || 'GPU'),
      vendor: String(g.vendor || 'Other'),
      loadPct: clamp(nm(g.loadPct), 0, 100),
      vramUsedBytes: Math.max(0, nm(g.vramUsedBytes)),
      vramTotalBytes: Math.max(0, nm(g.vramTotalBytes)),
      tempC: nullable(g.tempC),
    })
  }

  const netRaw = raw.network || {}
  const network = {
    downBps: Math.max(0, nm(netRaw.downBps)),
    upBps: Math.max(0, nm(netRaw.upBps)),
    adapters: list(netRaw.adapters)
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({
        name: String(a.name || ''),
        downBps: Math.max(0, nm(a.downBps)),
        upBps: Math.max(0, nm(a.upBps)),
      })),
  }

  const seenDisk = new Set()
  const disks = []
  for (const d of list(raw.disks)) {
    if (!d || typeof d !== 'object') continue
    const id = String(d.id || `disk:${disks.length}`)
    if (seenDisk.has(id)) continue
    seenDisk.add(id)
    disks.push({
      id,
      index: nm(d.index, disks.length),
      name: String(d.name || `Disk ${nm(d.index, disks.length)}`),
      mounts: String(d.mounts || ''),
      busType: String(d.busType || ''),
      mediaType: String(d.mediaType || ''),
      sizeBytes: Math.max(0, nm(d.sizeBytes)),
      readBps: Math.max(0, nm(d.readBps)),
      writeBps: Math.max(0, nm(d.writeBps)),
      tempC: nullable(d.tempC),
    })
  }
  disks.sort((a, b) => a.index - b.index)

  const t = raw.thermal || {}
  const diag = list(raw.diag).map((s) => String(s)).slice(0, 20)

  return {
    ts: Date.now(),
    cpu,
    memory,
    gpus,
    network,
    disks,
    thermal: { tempC: nullable(t.tempC != null ? t.tempC : c.tempC) },
    diag,
  }
}

class Sampler {
  constructor() {
    this.stopRequested = false
    this.child = null
    this.snapshot = null
    this.lastSnapshotAt = 0
    this.error = null
    this.diag = []
    this.stderr = ''
    this.restartTimer = null
    this.generation = 0
  }

  start() {
    this.stopRequested = false
    this.spawn()
  }

  spawn() {
    if (this.stopRequested) return
    if (process.platform !== 'win32') {
      this.error = '系统监控仅支持 Windows'
      return
    }
    const gen = ++this.generation
    let child
    try {
      child = spawn(
        powershellPath(),
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      )
    } catch (err) {
      this.error = `采集器启动失败：${err?.message || err}`
      this.scheduleRestart()
      return
    }
    this.child = child
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (gen !== this.generation) return
      buffer += chunk
      if (buffer.length > MAX_LINE) buffer = buffer.slice(-MAX_LINE)
      let idx
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '').trim()
        buffer = buffer.slice(idx + 1)
        if (!line.startsWith('{')) continue
        try {
          const parsed = JSON.parse(line)
          const next = normalize(parsed)
          if (!next) continue
          this.snapshot = next
          this.lastSnapshotAt = Date.now()
          this.error = null
          this.diag = next.diag
        } catch (err) {
          this.error = `采集数据解析失败：${err?.message || err}`
        }
      }
    })
    child.stderr.on('data', (chunk) => {
      if (gen !== this.generation) return
      this.stderr = (this.stderr + chunk).slice(-1500)
    })
    child.on('error', (err) => {
      if (gen !== this.generation) return
      this.error = `采集器启动失败：${err?.message || err}`
      this.child = null
      this.scheduleRestart()
    })
    child.on('close', (code) => {
      if (gen !== this.generation) return
      this.child = null
      if (this.stopRequested) return
      if (!this.error) {
        const tail = this.stderr.trim().split(/\r?\n/).filter(Boolean).pop()
        this.error = `采集器已退出${code != null ? `（代码 ${code}）` : ''}${tail ? `：${tail.slice(0, 200)}` : ''}`
      }
      this.scheduleRestart()
    })
  }

  scheduleRestart() {
    if (this.stopRequested || this.restartTimer) return
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      this.spawn()
    }, RESTART_MS)
    if (typeof this.restartTimer.unref === 'function') this.restartTimer.unref()
  }

  stop() {
    this.stopRequested = true
    this.generation += 1
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    if (this.child) {
      try {
        this.child.kill()
      } catch {
        // ignore
      }
      this.child = null
    }
  }

  payload() {
    const now = Date.now()
    const ageMs = this.snapshot ? now - this.lastSnapshotAt : null
    return {
      data: this.snapshot,
      pending: !this.snapshot && !this.error,
      ageMs,
      stale: ageMs != null && ageMs > 3500,
      error: this.error,
      diag: this.diag,
      collectorStderr: this.snapshot ? undefined : this.stderr.trim().slice(-600) || undefined,
    }
  }
}

function send(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

export function apply(ctx) {
  const sampler = new Sampler()
  ctx.effect(() => {
    sampler.start()
    return () => sampler.stop()
  }, 'system-monitor: collector')

  const handler = (req, res) => {
    if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' })
    if (req.headers['x-system-monitor'] !== '1') return send(res, 403, { error: 'forbidden' })
    return send(res, 200, sampler.payload())
  }
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE, handler }),
    'system-monitor: snapshot route',
  )
}
