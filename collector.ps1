param([switch]$Once)

# dsh-system-monitor — Windows 实时硬件采集器（由 Host 插件作为常驻子进程启动）。
# 每秒向 stdout 输出一行 JSON：CPU / 内存 / GPU / 网络 / 硬盘。
# 数据源：PDH 原生性能计数器（P/Invoke，低开销）+ DXGI 显卡枚举 + nvidia-smi 温度 + 存储可靠性计数器。

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

$script:diag = New-Object System.Collections.Generic.List[string]
function Add-Diag([string]$m) {
  if ($script:diag.Count -lt 20 -and -not $script:diag.Contains($m)) { [void]$script:diag.Add($m) }
}

$pdhCode = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

public class PdhItem { public string Name; public double Value; }
public class GpuGroupItem { public string Luid; public string Engine; public double Value; }

public static class SysMonPdh {
  const uint PDH_FMT_DOUBLE = 0x00000200;
  const uint PDH_MORE_DATA = 0x800007D2;

  [StructLayout(LayoutKind.Explicit, Size = 16)]
  struct PDH_FMT_COUNTERVALUE {
    [FieldOffset(0)] public uint CStatus;
    [FieldOffset(8)] public double doubleValue;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct PDH_FMT_COUNTERVALUE_ITEM {
    public IntPtr szName;
    public PDH_FMT_COUNTERVALUE FmtValue;
  }
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
  static extern uint PdhOpenQuery(string dataSource, IntPtr userData, out IntPtr query);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
  static extern uint PdhAddEnglishCounter(IntPtr query, string path, IntPtr userData, out IntPtr counter);
  [DllImport("pdh.dll")]
  static extern uint PdhCollectQueryData(IntPtr query);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
  static extern uint PdhGetFormattedCounterArray(IntPtr counter, uint format, ref uint bufferSize, out uint itemCount, IntPtr buffer);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
  static extern uint PdhGetFormattedCounterValue(IntPtr counter, uint format, out uint counterType, out PDH_FMT_COUNTERVALUE value);
  [DllImport("pdh.dll")]
  static extern uint PdhCloseQuery(IntPtr query);

  static IntPtr query = IntPtr.Zero;
  static Dictionary<string, IntPtr> counters = new Dictionary<string, IntPtr>();

  public static string Init(string[] keys, string[] paths) {
    if (query != IntPtr.Zero) { PdhCloseQuery(query); query = IntPtr.Zero; }
    counters.Clear();
    uint r = PdhOpenQuery(null, IntPtr.Zero, out query);
    if (r != 0) return "PdhOpenQuery=0x" + r.ToString("x");
    var sb = new StringBuilder();
    for (int i = 0; i < keys.Length && i < paths.Length; i++) {
      IntPtr c;
      r = PdhAddEnglishCounter(query, paths[i], IntPtr.Zero, out c);
      if (r != 0) sb.Append(keys[i] + ":0x" + r.ToString("x") + " ");
      else counters[keys[i]] = c;
    }
    return sb.ToString();
  }

  public static string Collect() {
    if (query == IntPtr.Zero) return "noquery";
    uint r = PdhCollectQueryData(query);
    return r == 0 ? "" : ("collect=0x" + r.ToString("x"));
  }

  static bool Valid(uint c) { return c == 0 || c == 1; }

  static double Single(string key) {
    IntPtr c;
    if (!counters.TryGetValue(key, out c)) return double.NaN;
    uint type; PDH_FMT_COUNTERVALUE v;
    uint r = PdhGetFormattedCounterValue(c, PDH_FMT_DOUBLE, out type, out v);
    if (r != 0 || !Valid(v.CStatus)) return double.NaN;
    return v.doubleValue;
  }

  static PdhItem[] Items(string key, string keyForArray) {
    IntPtr c;
    if (!counters.TryGetValue(key, out c)) return new PdhItem[0];
    uint size = 0, count = 0;
    uint r = PdhGetFormattedCounterArray(c, PDH_FMT_DOUBLE, ref size, out count, IntPtr.Zero);
    if (r == 0 && (size == 0 || count == 0)) return new PdhItem[0];
    if (r != PDH_MORE_DATA) return new PdhItem[0];
    IntPtr buf = Marshal.AllocHGlobal((int)Math.Max(size, 1));
    try {
      r = PdhGetFormattedCounterArray(c, PDH_FMT_DOUBLE, ref size, out count, buf);
      if (r != 0) return new PdhItem[0];
      int sz = Marshal.SizeOf(typeof(PDH_FMT_COUNTERVALUE_ITEM));
      var list = new List<PdhItem>();
      for (int i = 0; i < count; i++) {
        var item = (PDH_FMT_COUNTERVALUE_ITEM)Marshal.PtrToStructure(new IntPtr(buf.ToInt64() + (long)i * sz), typeof(PDH_FMT_COUNTERVALUE_ITEM));
        if (!Valid(item.FmtValue.CStatus)) continue;
        string name = item.szName == IntPtr.Zero ? "" : Marshal.PtrToStringUni(item.szName);
        var p = new PdhItem(); p.Name = name ?? ""; p.Value = item.FmtValue.doubleValue;
        list.Add(p);
      }
      return list.ToArray();
    } finally { Marshal.FreeHGlobal(buf); }
  }

  public static double SingleValue(string key) { return Single(key); }
  public static PdhItem[] ItemsOf(string key) { return Items(key, key); }

  public static GpuGroupItem[] GpuGroups() {
    var map = new Dictionary<string, GpuGroupItem>();
    var re = new Regex(@"luid_(0x[0-9a-fA-F]+)_(0x[0-9a-fA-F]+).*_engtype_(.+)$", RegexOptions.Compiled);
    foreach (var item in Items("gpuEngine", "gpuEngine")) {
      var m = re.Match(item.Name);
      if (!m.Success) continue;
      string low = m.Groups[2].Value;
      string eng = m.Groups[3].Value.Trim();
      string k = low.ToLowerInvariant() + "|" + eng.ToLowerInvariant();
      GpuGroupItem g;
      if (!map.TryGetValue(k, out g)) { g = new GpuGroupItem(); g.Luid = low; g.Engine = eng; g.Value = 0; map[k] = g; }
      g.Value += item.Value;
    }
    return new List<GpuGroupItem>(map.Values).ToArray();
  }
}
'@

$dxgiCode = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class DxgiAdapterInfo {
  public string Name;
  public uint VendorId;
  public uint DeviceId;
  public ulong DedicatedVideoMemory;
  public ulong SharedSystemMemory;
  public uint LuidLow;
  public int LuidHigh;
  public uint Flags;
}

public static class SysMonDxgi {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DXGI_ADAPTER_DESC1 {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description;
    public uint VendorId;
    public uint DeviceId;
    public uint SubSysId;
    public uint Revision;
    public UIntPtr DedicatedVideoMemory;
    public UIntPtr DedicatedSystemMemory;
    public UIntPtr SharedSystemMemory;
    public uint LuidLow;
    public int LuidHigh;
    public uint Flags;
  }
  [ComImport, Guid("770aae78-f26f-4dba-a829-253c83d1b387"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDXGIFactory1 {
    [PreserveSig] int SetPrivateData(ref Guid a, uint b, IntPtr c);
    [PreserveSig] int SetPrivateDataInterface(ref Guid a, IntPtr b);
    [PreserveSig] int GetPrivateData(ref Guid a, IntPtr b);
    [PreserveSig] int GetParent(ref Guid a, out IntPtr b);
    [PreserveSig] int EnumAdapters(uint a, out IntPtr b);
    [PreserveSig] int MakeWindowAssociation(IntPtr a, uint b);
    [PreserveSig] int GetWindowAssociation(out IntPtr a);
    [PreserveSig] int CreateSwapChain(IntPtr a, IntPtr b, out IntPtr c);
    [PreserveSig] int CreateSoftwareAdapter(IntPtr a, out IntPtr b);
    [PreserveSig] int EnumAdapters1(uint a, out IDXGIAdapter1 b);
    [PreserveSig] int IsCurrent();
  }
  [ComImport, Guid("29038f61-3839-4626-91fd-086879011a05"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDXGIAdapter1 {
    [PreserveSig] int SetPrivateData(ref Guid a, uint b, IntPtr c);
    [PreserveSig] int SetPrivateDataInterface(ref Guid a, IntPtr b);
    [PreserveSig] int GetPrivateData(ref Guid a, IntPtr b);
    [PreserveSig] int GetParent(ref Guid a, out IntPtr b);
    [PreserveSig] int EnumOutputs(uint a, out IntPtr b);
    [PreserveSig] int GetDesc(IntPtr a);
    [PreserveSig] int CheckInterfaceSupport(ref Guid a, out long b);
    [PreserveSig] int GetDesc1(out DXGI_ADAPTER_DESC1 a);
  }
  [DllImport("dxgi.dll", CallingConvention = CallingConvention.StdCall)]
  static extern int CreateDXGIFactory1(ref Guid riid, out IDXGIFactory1 factory);

  public static DxgiAdapterInfo[] List() {
    var list = new List<DxgiAdapterInfo>();
    Guid g = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
    IDXGIFactory1 f;
    int hr = CreateDXGIFactory1(ref g, out f);
    if (hr != 0) return list.ToArray();
    for (uint i = 0; ; i++) {
      IDXGIAdapter1 a;
      hr = f.EnumAdapters1(i, out a);
      if (hr != 0) break;
      DXGI_ADAPTER_DESC1 d;
      if (a.GetDesc1(out d) == 0) {
        var info = new DxgiAdapterInfo();
        info.Name = d.Description;
        info.VendorId = d.VendorId;
        info.DeviceId = d.DeviceId;
        info.DedicatedVideoMemory = d.DedicatedVideoMemory.ToUInt64();
        info.SharedSystemMemory = d.SharedSystemMemory.ToUInt64();
        info.LuidLow = d.LuidLow;
        info.LuidHigh = d.LuidHigh;
        info.Flags = d.Flags;
        list.Add(info);
      }
    }
    return list.ToArray();
  }
}
'@

# 通过 IOCTL_STORAGE_QUERY_PROPERTY(StorageDeviceTemperatureProperty) 读取物理硬盘温度。
# 以只读权限打开 \\.\PhysicalDriveN 无需管理员权限，支持 NVMe / SATA 设备。
$diskTempCode = @'
using System;
using System.Runtime.InteropServices;

public static class SysMonDiskTemp {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  static extern IntPtr CreateFileW(string lpFileName, uint dwDesiredAccess, uint dwShareMode, IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool DeviceIoControl(IntPtr hDevice, uint dwIoControlCode, ref STORAGE_PROPERTY_QUERY lpInBuffer, int nInBufferSize, byte[] lpOutBuffer, int nOutBufferSize, out int lpBytesReturned, IntPtr lpOverlapped);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr hObject);

  [StructLayout(LayoutKind.Sequential)]
  struct STORAGE_PROPERTY_QUERY { public int PropertyId; public int QueryType; public byte AdditionalParameters; }

  public static double Query(int drive) {
    IntPtr h = CreateFileW("\\\\.\\PhysicalDrive" + drive, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
    if (h == new IntPtr(-1)) return -1;
    try {
      var q = new STORAGE_PROPERTY_QUERY();
      q.PropertyId = 52; // StorageDeviceTemperatureProperty
      q.QueryType = 0;   // PropertyStandardQuery
      byte[] buf = new byte[512];
      int ret;
      if (!DeviceIoControl(h, 0x2D1400, ref q, Marshal.SizeOf(typeof(STORAGE_PROPERTY_QUERY)), buf, buf.Length, out ret, IntPtr.Zero)) return -1;
      if (ret < 24) return -1;
      int count = BitConverter.ToUInt16(buf, 12);
      double fallback = -1;
      for (int i = 0; i < count; i++) {
        int off = 24 + i * 16;
        if (off + 4 > ret) break;
        short t = BitConverter.ToInt16(buf, off + 2);
        if (t > 0 && t < 130) {
          if (i == 0) return t;
          if (fallback < 0) fallback = t;
        }
      }
      return fallback;
    } finally { CloseHandle(h); }
  }
}
'@

# 通过 Game++ 自带的 32 位 HardwareAddon.node 读取内存条 SPD Hub Temperature。
# 助手由 GamePP.exe 以 ELECTRON_RUN_AS_NODE=1 启动，通过 stdout 上报平均温度。
$spdCode = @'
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;

public static class SysMonSpdHub {
  static readonly object sync = new object();
  static Process proc = null;
  static double latest = double.NaN;
  static long latestTicks = 0;
  static string lastError = "";
  static long lastStartTicks = 0;
  static string exePath = null;
  static string helperPath = null;
  static string addonPath = null;

  public static void Configure(string exe, string helper, string addon) {
    lock (sync) {
      exePath = exe;
      helperPath = helper;
      addonPath = addon;
    }
  }

  public static void Start() {
    lock (sync) {
      if (exePath == null || helperPath == null || addonPath == null) return;
      if (proc != null) {
        try { if (!proc.HasExited) return; } catch { }
      }
      long now = DateTime.UtcNow.Ticks;
      if (lastStartTicks != 0 && now - lastStartTicks < TimeSpan.TicksPerSecond * 30) return;
      lastStartTicks = now;
      try {
        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = exePath;
        psi.Arguments = "\"" + helperPath + "\"";
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardInput = false;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.WorkingDirectory = Path.GetDirectoryName(helperPath);
        psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        psi.EnvironmentVariables["SYSMON_GPP_ADDON"] = addonPath;
        psi.EnvironmentVariables["SYSMON_GPP_PRODUCT"] = "GamePP";
        psi.EnvironmentVariables["SYSMON_PARENT_PID"] = Process.GetCurrentProcess().Id.ToString(CultureInfo.InvariantCulture);
        Process p = new Process();
        p.StartInfo = psi;
        p.OutputDataReceived += new DataReceivedEventHandler(OnOutput);
        p.ErrorDataReceived += new DataReceivedEventHandler(OnError);
        p.EnableRaisingEvents = true;
        Process started = p;
        p.Exited += delegate(object s, EventArgs e) { OnExit(started); };
        p.Start();
        proc = p;
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        latest = double.NaN;
        latestTicks = 0;
        lastError = "";
      } catch (Exception e) {
        lastError = "start: " + e.Message;
        proc = null;
      }
    }
  }

  static void OnOutput(object sender, DataReceivedEventArgs e) {
    if (e.Data == null) return;
    string line = e.Data.Trim();
    if (line.Length == 0) return;
    if (line.StartsWith("TEMP ")) {
      double v;
      if (double.TryParse(line.Substring(5).Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out v) && v > 0 && v < 130) {
        lock (sync) {
          latest = v;
          latestTicks = DateTime.UtcNow.Ticks;
          lastError = "";
        }
      }
    } else if (line.StartsWith("ERROR ")) {
      lock (sync) { lastError = line.Substring(6).Trim(); }
    }
  }

  static void OnError(object sender, DataReceivedEventArgs e) {
    if (e.Data == null) return;
    string line = e.Data.Trim();
    if (line.Length == 0) return;
    lock (sync) {
      if (string.IsNullOrEmpty(lastError)) lastError = line.Length > 220 ? line.Substring(0, 220) : line;
    }
  }

  static void OnExit(Process p) {
    lock (sync) {
      if (ReferenceEquals(proc, p)) {
        proc = null;
        if (string.IsNullOrEmpty(lastError)) {
          try { lastError = "Game++ helper exited (code " + p.ExitCode + ")"; }
          catch { lastError = "Game++ helper exited"; }
        }
      }
    }
  }

  public static double Latest() {
    lock (sync) {
      if (double.IsNaN(latest)) return double.NaN;
      if (DateTime.UtcNow.Ticks - latestTicks > TimeSpan.TicksPerSecond * 6) return double.NaN;
      return latest;
    }
  }

  public static string LastError() {
    lock (sync) { return lastError ?? ""; }
  }

  public static bool Running() {
    lock (sync) {
      try { return proc != null && !proc.HasExited; }
      catch { return false; }
    }
  }

  public static void Stop() {
    Process p;
    lock (sync) {
      p = proc;
      proc = null;
    }
    if (p == null) return;
    try { if (!p.HasExited) p.Kill(); } catch { }
    try { p.WaitForExit(1500); } catch { }
    try { p.Dispose(); } catch { }
  }
}
'@

try {
  Add-Type -TypeDefinition $pdhCode -Language CSharp -ErrorAction Stop
  Add-Type -TypeDefinition $dxgiCode -Language CSharp -ErrorAction Stop
  Add-Type -TypeDefinition $diskTempCode -Language CSharp -ErrorAction Stop
  Add-Type -TypeDefinition $spdCode -Language CSharp -ErrorAction Stop
} catch {
  $msg = ($_.Exception.Message -replace '[\r\n"]', ' ')
  Write-Output ('{"fatal":"compile: ' + $msg + '"}')
  exit 1
}

$keys = @('cpuTotal', 'cpu', 'availMB', 'commitBytes', 'commitLimit', 'cpuPerf', 'thermal', 'diskRead', 'diskWrite', 'netRecv', 'netSend', 'gpuEngine', 'gpuMem')
$paths = @(
  '\Processor(_Total)\% Processor Time',
  '\Processor(*)\% Processor Time',
  '\Memory\Available MBytes',
  '\Memory\Committed Bytes',
  '\Memory\Commit Limit',
  '\Processor Information(_Total)\% Processor Performance',
  '\Thermal Zone Information(*)\Temperature',
  '\PhysicalDisk(*)\Disk Read Bytes/sec',
  '\PhysicalDisk(*)\Disk Write Bytes/sec',
  '\Network Interface(*)\Bytes Received/sec',
  '\Network Interface(*)\Bytes Sent/sec',
  '\GPU Engine(*)\Utilization Percentage',
  '\GPU Adapter Memory(*)\Dedicated Usage'
)
$initErr = [SysMonPdh]::Init($keys, $paths)
if ($initErr) { Add-Diag ("pdh init: " + $initErr) }

# ---- 内存温度数据源：Game++ HardwareAddon (SPD Hub Temperature) ----
$spdHelper = Join-Path $PSScriptRoot 'memory-temp-helper.cjs'
$spdExe = $null
$spdAddon = $null
try {
  if ($env:SYSMON_GPP_EXE -and (Test-Path -LiteralPath $env:SYSMON_GPP_EXE)) { $spdExe = [string]$env:SYSMON_GPP_EXE }
  if ($env:SYSMON_GPP_ADDON -and (Test-Path -LiteralPath $env:SYSMON_GPP_ADDON)) { $spdAddon = [string]$env:SYSMON_GPP_ADDON }
  if (-not $spdExe) {
    $gpProc = @(Get-Process -Name GamePP -ErrorAction SilentlyContinue | Where-Object { $_.Path -and (Test-Path -LiteralPath $_.Path) } | Select-Object -First 1)
    if ($gpProc.Count -gt 0) { $spdExe = [string]$gpProc[0].Path }
  }
  if (-not $spdExe) {
    $candidates = @()
    if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles 'GamePP\GamePP.exe') }
    if (${env:ProgramFiles(x86)}) { $candidates += (Join-Path ${env:ProgramFiles(x86)} 'GamePP\GamePP.exe') }
    if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA 'GamePP\GamePP.exe') }
    $candidates += 'E:\GamePP\GamePP.exe'
    foreach ($c in $candidates) { if ($c -and (Test-Path -LiteralPath $c)) { $spdExe = $c; break } }
  }
  if (-not $spdAddon -and $env:LOCALAPPDATA) {
    $appsRoot = Join-Path $env:LOCALAPPDATA 'GamePP\Apps'
    if (Test-Path -LiteralPath $appsRoot) {
      $nodes = @(Get-ChildItem -LiteralPath $appsRoot -Recurse -Filter 'HardwareAddon.node' -File -ErrorAction SilentlyContinue)
      $preferred = @($nodes | Where-Object { $_.FullName -match '\\win32\\Hardware\\HardwareAddon\.node$' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1)
      if ($preferred.Count -gt 0) { $spdAddon = [string]$preferred[0].FullName }
      else {
        $fallback = @($nodes | Sort-Object LastWriteTime -Descending | Select-Object -First 1)
        if ($fallback.Count -gt 0) { $spdAddon = [string]$fallback[0].FullName }
      }
    }
  }
  if ($spdExe -and $spdAddon -and (Test-Path -LiteralPath $spdHelper)) {
    [SysMonSpdHub]::Configure($spdExe, $spdHelper, $spdAddon)
  } elseif (-not $spdExe) {
    Add-Diag 'memory temp: GamePP.exe not found'
  } elseif (-not $spdAddon) {
    Add-Diag 'memory temp: Game++ SPD addon not found'
  } else {
    Add-Diag 'memory temp: helper script missing'
  }
} catch { Add-Diag ("memory temp init: " + $_.Exception.Message) }

# ---- 静态硬件信息 ----
$cpuName = 'CPU'
$cpuBaseMhz = 2500.0
try {
  $p = Get-ItemProperty -Path 'HKLM:\HARDWARE\DESCRIPTION\System\CentralProcessor\0' -ErrorAction Stop
  if ($p.ProcessorNameString) { $cpuName = ([string]$p.ProcessorNameString).Trim() }
  if ($p.'~MHz') { $cpuBaseMhz = [double]$p.'~MHz' }
} catch { Add-Diag ("cpu info: " + $_.Exception.Message) }

$memTotalBytes = [long]0
try {
  $cs = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction Stop
  if ($cs -and $cs.TotalPhysicalMemory) { $memTotalBytes = [long]$cs.TotalPhysicalMemory }
} catch { Add-Diag ("mem info: " + $_.Exception.Message) }
if ($memTotalBytes -le 0) {
  try {
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
    if ($os -and $os.TotalVisibleMemorySize) { $memTotalBytes = [long]$os.TotalVisibleMemorySize * 1024L }
  } catch { Add-Diag ("mem info os: " + $_.Exception.Message) }
}

$gpuInventory = @()
try { $gpuInventory = @([SysMonDxgi]::List()) } catch { Add-Diag ("dxgi: " + $_.Exception.Message) }

$diskInv = @{}
try {
  $physical = @(Get-PhysicalDisk -ErrorAction Stop)
  foreach ($pd in $physical) {
    $temp = $null
    try {
      $rel = $pd | Get-StorageReliabilityCounter -ErrorAction Stop
      if ($rel -and $null -ne $rel.Temperature -and [double]$rel.Temperature -gt 0) { $temp = [double]$rel.Temperature }
    } catch { }
    $diskInv[[string]$pd.DeviceId] = @{
      name = [string]$pd.FriendlyName
      media = [string]$pd.MediaType
      bus = [string]$pd.BusType
      size = [long]$pd.Size
      temp = $temp
      index = [int]$pd.DeviceId
      pd = $pd
    }
  }
} catch { Add-Diag ("physical disk: " + $_.Exception.Message) }

$smiPath = $null
try {
  $cmd = Get-Command nvidia-smi.exe -ErrorAction Stop
  if ($cmd -and $cmd.Source) { $smiPath = [string]$cmd.Source }
} catch { Add-Diag ("nvidia-smi: not found") }

$script:nvTemps = @{}
function Update-NvidiaTemps {
  if (-not $smiPath) { return }
  try {
    $lines = @(& $smiPath --query-gpu=name,temperature.gpu --format=csv,noheader,nounits 2>$null)
    $tmp = @{}
    foreach ($line in $lines) {
      $s = [string]$line
      if (-not $s.Trim()) { continue }
      $parts = $s -split ','
      if ($parts.Count -ge 2) {
        $nm = $parts[0].Trim()
        $tp = 0.0
        if ([double]::TryParse($parts[1].Trim(), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$tp)) {
          if ($tp -gt 0) { $tmp[$nm] = $tp }
        }
      }
    }
    if ($tmp.Count -gt 0) { $script:nvTemps = $tmp }
  } catch { }
}

function Update-DiskTemps {
  foreach ($key in @($diskInv.Keys)) {
    $entry = $diskInv[$key]
    if (-not $entry) { continue }
    # 首选无需管理员权限的存储温度属性查询；失败时回退到 StorageReliabilityCounter。
    try {
      $t = [double][SysMonDiskTemp]::Query([int]$entry.index)
      if ($t -gt 0) { $entry.temp = $t }
    } catch { }
    if ($null -eq $entry.temp -or [double]$entry.temp -le 0) {
      if ($entry.pd) {
        try {
          $rel = $entry.pd | Get-StorageReliabilityCounter -ErrorAction Stop
          if ($rel -and $null -ne $rel.Temperature -and [double]$rel.Temperature -gt 0) { $entry.temp = [double]$rel.Temperature }
        } catch { }
      }
    }
  }
}

function Get-NvidiaTemp([string]$name, [string]$vendor) {
  if ($script:nvTemps.Count -eq 0) { return $null }
  if ($name) {
    foreach ($k in @($script:nvTemps.Keys)) {
      if ($k -ieq $name) { return [double]$script:nvTemps[$k] }
    }
    foreach ($k in @($script:nvTemps.Keys)) {
      if ($k.Length -gt 0 -and ($name -like "*$k*" -or $k -like "*$name*")) { return [double]$script:nvTemps[$k] }
    }
  }
  if ($vendor -eq 'NVIDIA') {
    $first = @($script:nvTemps.Values)[0]
    return [double]$first
  }
  return $null
}

# ---- 预热 PDH（两样本计数器需要两次采样）----
[void][SysMonPdh]::Collect()
Start-Sleep -Milliseconds 350
[void][SysMonPdh]::Collect()
Start-Sleep -Milliseconds 650

$excludeNet = '(?i)(isatap|loopback|pseudo|teredo|tunnel|wan miniport|qos|kernel debugger|vEthernet|hyper-v|default switch|npcap|bluetooth device)'
$tick = 0
$maxTicks = if ($Once) { 1 } else { [int]::MaxValue }

while ($tick -lt $maxTicks) {
  $collectErr = [SysMonPdh]::Collect()
  if ($collectErr) { Add-Diag ("pdh collect: " + $collectErr) }
  try { [SysMonSpdHub]::Start() } catch { }

  if ($tick % 2 -eq 0) { Update-NvidiaTemps; Update-DiskTemps }

  # --- 温度（ACPI 热区，单位为开尔文）---
  $thermalC = $null
  $maxK = 0.0
  foreach ($it in [SysMonPdh]::ItemsOf('thermal')) {
    $k = [double]$it.Value
    if ($k -gt 200 -and $k -lt 500 -and $k -gt $maxK) { $maxK = $k }
  }
  if ($maxK -gt 0) { $thermalC = [math]::Round($maxK - 273.15, 1) }

  # --- 内存温度（DDR5 SPD Hub Temperature，多根内存条取平均）---
  $spdTemp = $null
  try {
    $spdRaw = [double][SysMonSpdHub]::Latest()
    if (-not [double]::IsNaN($spdRaw)) {
      $spdTemp = [math]::Round($spdRaw, 1)
    } else {
      $spdErr = [string][SysMonSpdHub]::LastError()
      if ($spdErr) { Add-Diag ("memory temp: " + $spdErr) }
    }
  } catch { }

  # --- CPU ---
  $load = [SysMonPdh]::SingleValue('cpuTotal')
  $cores = @()
  foreach ($it in [SysMonPdh]::ItemsOf('cpu')) {
    if ($it.Name -match '^\d+$') {
      $v = [double]$it.Value
      if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
      if ($v -gt 100) { $v = 100 }
      $cores += [pscustomobject]@{ n = [int]$it.Name; v = [math]::Round($v, 1) }
    }
  }
  $cores = @($cores | Sort-Object n)
  $perCore = @($cores | ForEach-Object { $_.v })
  if ([double]::IsNaN($load) -or $load -lt 0) {
    if ($perCore.Count -gt 0) { $load = ($perCore | Measure-Object -Average).Average } else { $load = 0.0 }
  }
  if ($load -gt 100) { $load = 100.0 }
  $perf = [SysMonPdh]::SingleValue('cpuPerf')
  $freqGhz = $null
  if (-not [double]::IsNaN($perf) -and $perf -ge 0) {
    $freqGhz = [math]::Round($cpuBaseMhz * $perf / 100.0 / 1000.0, 2)
  }

  # --- 内存 ---
  $availMB = [SysMonPdh]::SingleValue('availMB')
  $commitBytes = [SysMonPdh]::SingleValue('commitBytes')
  $commitLimit = [SysMonPdh]::SingleValue('commitLimit')
  if ([double]::IsNaN($availMB) -or $availMB -lt 0) { $availMB = 0 }
  if ([double]::IsNaN($commitBytes) -or $commitBytes -lt 0) { $commitBytes = 0 }
  if ([double]::IsNaN($commitLimit) -or $commitLimit -lt 0) { $commitLimit = 0 }
  $availBytes = [long]($availMB * 1048576.0)
  $memTotal = $memTotalBytes
  if ($memTotal -le 0) { $memTotal = $availBytes }
  $memUsed = [long]$memTotal - [long]$availBytes
  if ($memUsed -lt 0) { $memUsed = [long]0 }
  $memUsedPct = 0.0
  if ($memTotal -gt 0) { $memUsedPct = [math]::Round($memUsed * 100.0 / $memTotal, 1) }
  $commitPct = 0.0
  if ($commitLimit -gt 0) { $commitPct = [math]::Round($commitBytes * 100.0 / $commitLimit, 1) }

  # --- GPU ---
  $memByLuid = @{}
  foreach ($it in [SysMonPdh]::ItemsOf('gpuMem')) {
    if ($it.Name -match 'luid_0x[0-9a-fA-F]+_0x([0-9a-fA-F]{1,8})') {
      $low = [Convert]::ToUInt32($matches[1], 16)
      $v = [double]$it.Value
      if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
      if ($memByLuid.ContainsKey($low)) {
        # 同一 LUID 的多个实例（通常只有 phys_0）合并
        $memByLuid[$low] = [double]$memByLuid[$low] + $v
      } else { $memByLuid[$low] = $v }
    }
  }
  $engByLuid = @{}
  foreach ($it in [SysMonPdh]::GpuGroups()) {
    if ($it.Luid -match '^0x([0-9a-fA-F]{1,8})$') {
      $low = [Convert]::ToUInt32($matches[1], 16)
      $v = [double]$it.Value
      if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
      if (-not $engByLuid.ContainsKey($low) -or $v -gt $engByLuid[$low]) { $engByLuid[$low] = $v }
    }
  }
  $gpuList = @()
  $seenLuid = @{}
  foreach ($a in $gpuInventory) {
    $isSoftware = (($a.Flags -band 2) -ne 0) -or ($a.Name -match 'Microsoft Basic Render')
    if ($isSoftware) { continue }
    $low = [uint32]$a.LuidLow
    if ($seenLuid.ContainsKey($low)) { continue }
    $hasCounters = $memByLuid.ContainsKey($low) -or $engByLuid.ContainsKey($low)
    if (-not $hasCounters) { continue }
    $seenLuid[$low] = $true
    $vendor = 'Other'
    if ($a.VendorId -eq 0x10DE) { $vendor = 'NVIDIA' }
    elseif ($a.VendorId -eq 0x1002 -or $a.VendorId -eq 0x1022) { $vendor = 'AMD' }
    elseif ($a.VendorId -eq 0x8086) { $vendor = 'Intel' }
    $vramTotal = [double]$a.DedicatedVideoMemory
    if ($vramTotal -lt 0) { $vramTotal = 0 }
    $vramUsed = 0.0
    if ($memByLuid.ContainsKey($low)) { $vramUsed = [double]$memByLuid[$low] }
    if ($vramUsed -lt 0) { $vramUsed = 0 }
    if ($vramTotal -gt 0 -and $vramUsed -gt $vramTotal) { $vramUsed = $vramTotal }
    $gLoad = 0.0
    if ($engByLuid.ContainsKey($low)) { $gLoad = [double]$engByLuid[$low] }
    if ($gLoad -gt 100) { $gLoad = 100 }
    $gTemp = Get-NvidiaTemp ([string]$a.Name) $vendor
    $gpuList += [ordered]@{
      id = ('gpu:0x{0:x8}' -f $low)
      luid = ('0x{0:x8}' -f $low)
      name = [string]$a.Name
      vendor = $vendor
      loadPct = [math]::Round($gLoad, 1)
      vramUsedBytes = [long]$vramUsed
      vramTotalBytes = [long]$vramTotal
      tempC = $gTemp
    }
  }
  # 若 LUID 对不上（罕见），至少给出不带性能数据的硬件适配器
  if ($gpuList.Count -eq 0) {
    $seenName = @{}
    foreach ($a in $gpuInventory) {
      $isSoftware = (($a.Flags -band 2) -ne 0) -or ($a.Name -match 'Microsoft Basic Render')
      if ($isSoftware) { continue }
      if ($seenName.ContainsKey([string]$a.Name)) { continue }
      $seenName[[string]$a.Name] = $true
      $low = [uint32]$a.LuidLow
      $vendor = 'Other'
      if ($a.VendorId -eq 0x10DE) { $vendor = 'NVIDIA' }
      elseif ($a.VendorId -eq 0x1002 -or $a.VendorId -eq 0x1022) { $vendor = 'AMD' }
      elseif ($a.VendorId -eq 0x8086) { $vendor = 'Intel' }
      $gpuList += [ordered]@{
        id = ('gpu:0x{0:x8}' -f $low)
        luid = ('0x{0:x8}' -f $low)
        name = [string]$a.Name
        vendor = $vendor
        loadPct = 0.0
        vramUsedBytes = [long]0
        vramTotalBytes = [long]$a.DedicatedVideoMemory
        tempC = (Get-NvidiaTemp ([string]$a.Name) $vendor)
      }
    }
  }

  # --- 网络 ---
  $netMap = @{}
  foreach ($it in [SysMonPdh]::ItemsOf('netRecv')) {
    if ($it.Name -match $excludeNet) { continue }
    $v = [double]$it.Value
    if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
    if (-not $netMap.ContainsKey($it.Name)) { $netMap[$it.Name] = @{ name = $it.Name; downBps = 0.0; upBps = 0.0 } }
    $netMap[$it.Name].downBps += $v
  }
  foreach ($it in [SysMonPdh]::ItemsOf('netSend')) {
    if ($it.Name -match $excludeNet) { continue }
    $v = [double]$it.Value
    if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
    if (-not $netMap.ContainsKey($it.Name)) { $netMap[$it.Name] = @{ name = $it.Name; downBps = 0.0; upBps = 0.0 } }
    $netMap[$it.Name].upBps += $v
  }
  $netDown = 0.0; $netUp = 0.0
  $netAdapters = @()
  foreach ($k in @($netMap.Keys | Sort-Object)) {
    $a = $netMap[$k]
    $netDown += $a.downBps
    $netUp += $a.upBps
    if (($a.downBps + $a.upBps) -gt 0) {
      $netAdapters += [ordered]@{
        name = $a.name
        downBps = [math]::Round($a.downBps, 0)
        upBps = [math]::Round($a.upBps, 0)
      }
    }
  }

  # --- 硬盘 ---
  $readByNum = @{}
  $writeByNum = @{}
  $mountsByNum = @{}
  foreach ($it in [SysMonPdh]::ItemsOf('diskRead')) {
    if ($it.Name -match '^(\d+)\s+(.+)$') {
      $num = $matches[1]
      $v = [double]$it.Value
      if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
      $readByNum[$num] = $v
      if (-not $mountsByNum.ContainsKey($num)) { $mountsByNum[$num] = $matches[2].Trim() }
    }
  }
  foreach ($it in [SysMonPdh]::ItemsOf('diskWrite')) {
    if ($it.Name -match '^(\d+)\s+(.+)$') {
      $num = $matches[1]
      $v = [double]$it.Value
      if ([double]::IsNaN($v) -or $v -lt 0) { $v = 0 }
      $writeByNum[$num] = $v
      if (-not $mountsByNum.ContainsKey($num)) { $mountsByNum[$num] = $matches[2].Trim() }
    }
  }
  $diskNumSet = @{}
  foreach ($k in @($readByNum.Keys)) { $diskNumSet[[string]$k] = $true }
  foreach ($k in @($writeByNum.Keys)) { $diskNumSet[[string]$k] = $true }
  foreach ($k in @($diskInv.Keys)) { $diskNumSet[[string]$k] = $true }
  $diskNums = @($diskNumSet.Keys | Sort-Object { [int]$_ })
  $diskList = @()
  foreach ($num in $diskNums) {
    $inv = $diskInv[[string]$num]
    $name = '磁盘 ' + $num
    $bus = ''
    $size = [long]0
    $media = ''
    $dTemp = $null
    if ($inv) {
      if ($inv.name) { $name = $inv.name }
      if ($inv.bus) { $bus = $inv.bus }
      if ($inv.media) { $media = $inv.media }
      if ($inv.size) { $size = [long]$inv.size }
      if ($null -ne $inv.temp) { $dTemp = [double]$inv.temp }
    }
    # 即使存储清单不可用，也尝试直接按物理磁盘号读取温度。
    if ($null -eq $dTemp) {
      try {
        $dt = [double][SysMonDiskTemp]::Query([int]$num)
        if ($dt -gt 0) { $dTemp = $dt }
      } catch { }
    }
    $mounts = ''
    if ($mountsByNum.ContainsKey([string]$num)) { $mounts = [string]$mountsByNum[[string]$num] }
    $diskList += [ordered]@{
      id = ('disk:' + $num)
      index = [int]$num
      name = $name
      mounts = $mounts
      busType = $bus
      mediaType = $media
      sizeBytes = $size
      readBps = [math]::Round([double]$readByNum[[string]$num], 0)
      writeBps = [math]::Round([double]$writeByNum[[string]$num], 0)
      tempC = $dTemp
    }
  }

  $snapshot = [ordered]@{
    ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    cpu = [ordered]@{
      name = $cpuName
      loadPct = [math]::Round([double]$load, 1)
      perCore = @($perCore)
      tempC = $thermalC
      freqGhz = $freqGhz
      baseGhz = [math]::Round($cpuBaseMhz / 1000.0, 2)
      coreCount = $perCore.Count
    }
    memory = [ordered]@{
      totalBytes = [long]$memTotal
      availBytes = [long]$availBytes
      usedBytes = [long]$memUsed
      usedPct = [math]::Round($memUsedPct, 1)
      commitUsedBytes = [long]$commitBytes
      commitLimitBytes = [long]$commitLimit
      commitPct = [math]::Round($commitPct, 1)
      tempC = $spdTemp
    }
    gpus = @($gpuList)
    network = [ordered]@{
      downBps = [math]::Round($netDown, 0)
      upBps = [math]::Round($netUp, 0)
      adapters = @($netAdapters)
    }
    disks = @($diskList)
    thermal = [ordered]@{ tempC = $thermalC }
    diag = @($script:diag)
  }

  try {
    $json = ConvertTo-Json -InputObject $snapshot -Depth 8 -Compress
    Write-Output $json
    [Console]::Out.Flush()
  } catch {
    Write-Output ('{"fatal":"json: ' + (($_.Exception.Message -replace '[\r\n"]', ' ')) + '"}')
  }

  $tick++
  if ($tick -lt $maxTicks) { Start-Sleep -Milliseconds 1000 }
}
try { [SysMonSpdHub]::Stop() } catch { }
