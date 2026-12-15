'use strict'

/**
 * dsh-system-monitor 内存温度助手。
 *
 * 通过 Game++ 自带的 32 位硬件插件（HardwareAddon.node，HWiNFO 内核）
 * 读取各内存条的 SPD Hub Temperature 并输出平均值。由 collector.ps1 以
 * `ELECTRON_RUN_AS_NODE=1 GamePP.exe memory-temp-helper.cjs` 启动，
 * 不需要管理员权限，也不依赖额外的 npm 包。
 *
 * 输出协议（stdout，每行一条）:
 *   READY
 *   TEMP <摄氏度，两位小数>
 *   ERROR <简要错误>
 */

const addonPath = process.env.SYSMON_GPP_ADDON || ''
const product = process.env.SYSMON_GPP_PRODUCT || 'GamePP'
const parentPid = parseInt(process.env.SYSMON_PARENT_PID || '0', 10)
const POLL_MS = 500
const FIRST_DATA_TIMEOUT_MS = 25000
const STALE_TIMEOUT_MS = 25000
const EMIT_INTERVAL_MS = 1500
const EMIT_DELTA = 0.05

let hw = null
const startedAt = Date.now()
let lastDataAt = 0
let lastEmitAt = 0
let lastEmitted = null
let ready = false
let lastErrorText = ''
let lastErrorAt = 0

function emit(text) {
  try {
    process.stdout.write(text + '\n')
  } catch (_) {}
}

function emitError(message, minIntervalMs) {
  const now = Date.now()
  const text = String(message || 'unknown error').replace(/[\r\n]+/g, ' ').slice(0, 280)
  if (text === lastErrorText && now - lastErrorAt < (minIntervalMs || 15000)) return
  lastErrorText = text
  lastErrorAt = now
  emit('ERROR ' + text)
}

function parentAlive() {
  if (!(parentPid > 0)) return true
  try {
    process.kill(parentPid, 0)
    return true
  } catch (err) {
    return !!(err && err.code === 'EPERM')
  }
}

function exitSoon(code) {
  try {
    process.exit(code)
  } catch (_) {}
}

// 父进程（collector 的 PowerShell）退出后自动结束，避免留下孤儿进程。
// 注意：不依赖 stdin 管道关闭来判定，Windows 下无数据的管道可能提前报告 EOF。
function watchParent() {
  setInterval(function () {
    if (!parentAlive()) exitSoon(0)
  }, 1000)
}

function readSpdTemps() {
  const raw = hw.HW_GetSensorInfo()
  if (typeof raw !== 'string' || raw.length < 2) return null
  let data
  try {
    data = JSON.parse(raw)
  } catch (_) {
    return null
  }
  if (!data || typeof data !== 'object') return null

  const temps = []
  const groups = Object.keys(data)
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]
    // 仅从内存条分组中取传感器，避免误用主板或其他设备的同名读数。
    if (!/DIMM/i.test(group)) continue
    const items = data[group]
    if (!Array.isArray(items)) continue
    for (let j = 0; j < items.length; j++) {
      const sensors = items[j]
      if (!sensors || typeof sensors !== 'object') continue
      const names = Object.keys(sensors)
      for (let k = 0; k < names.length; k++) {
        if (!/^SPD Hub Temperature$/i.test(names[k])) continue
        const value = Number(sensors[names[k]] && sensors[names[k]].value)
        if (isFinite(value) && value > 0 && value < 120) temps.push(value)
      }
    }
  }
  return temps
}

function tick() {
  const now = Date.now()
  if (!parentAlive()) return exitSoon(0)

  let temps = null
  try {
    temps = readSpdTemps()
  } catch (err) {
    temps = null
    if (now - startedAt > FIRST_DATA_TIMEOUT_MS) {
      emitError(err && err.message ? err.message : 'sensor read failed', 20000)
    }
  }

  if (temps && temps.length > 0) {
    lastDataAt = now
    lastErrorText = ''
    if (!ready) {
      ready = true
      emit('READY')
    }
    let sum = 0
    for (let i = 0; i < temps.length; i++) sum += temps[i]
    const avg = Math.round((sum / temps.length) * 100) / 100
    if (lastEmitted === null || Math.abs(avg - lastEmitted) >= EMIT_DELTA || now - lastEmitAt >= EMIT_INTERVAL_MS) {
      lastEmitted = avg
      lastEmitAt = now
      emit('TEMP ' + avg.toFixed(2))
    }
  } else if (now - startedAt > FIRST_DATA_TIMEOUT_MS) {
    if (lastDataAt > 0) emitError('SPD Hub temperature stale', 20000)
    else emitError('SPD Hub temperature not available', 20000)
  }

  // 长期读不到数据时退出，交给 collector 按退避间隔重启（例如 Game++ 稍后才启动）。
  const idleLimit = lastDataAt > 0 ? STALE_TIMEOUT_MS : FIRST_DATA_TIMEOUT_MS + 5000
  if (now - (lastDataAt || startedAt) > idleLimit) {
    emitError('no fresh SPD Hub temperature; exiting for restart', 0)
    exitSoon(4)
  }
}

function main() {
  watchParent()
  if (!addonPath) {
    emitError('missing Game++ addon path', 0)
    exitSoon(2)
    return
  }
  try {
    hw = require(addonPath)
  } catch (err) {
    emitError('load Game++ addon: ' + (err && err.message ? err.message : err), 0)
    exitSoon(2)
    return
  }
  try {
    hw.HW_CreateInstance(product)
  } catch (err) {
    emitError('init Game++ addon: ' + (err && err.message ? err.message : err), 0)
    exitSoon(3)
    return
  }
  setInterval(tick, POLL_MS)
  setTimeout(tick, 200)
}

main()
