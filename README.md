# 系统监控 · System Monitor

为 DeepSeek Harness（DSH）Web GUI 提供的实时硬件监控插件：在左侧边栏完整页面或右侧边栏中，实时查看最近 30 秒的 **CPU、内存、显卡、网络、硬盘** 运行状态。多显卡、多硬盘各自独立成卡，启动后默认只展示 CPU、内存与独立显卡。

![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4)
![License](https://img.shields.io/badge/license-MIT-green)

> **仅支持 Windows 10/11。** 所有数据只在本机采集、只在本机浏览器读取，不发送到任何外部服务。

## 功能

### 看板与交互

- **两种查看方式**
  - **右侧边栏看板**：在右侧边栏点击「+」，从页面列表选择 **系统监控**，即可一边执行任务一边查看负载，辅助判断后台任务运行情况；已打开时再次选择会聚焦已有页签。
  - **完整页面**：点击左侧边栏的 **系统监控** 入口，进入宽屏完整页面，功能与右侧边栏一致。
- **顶部「显示部件」下拉菜单**：多选控制要显示的部件/设备，例如只保留独立显卡、隐藏集成显卡，或只显示某一块硬盘。支持「全部显示 / 全部隐藏」，选择保存在浏览器本地。
  - **按设备独立选择**：显卡与硬盘按设备逐项列出（显卡 1、显卡 2……；硬盘 1、硬盘 2……），CPU、内存、网络各为一项。
  - **颜色标识唯一**：每个部件/设备都有唯一的颜色圆点，并与对应卡片的图标、主折线颜色一致；网络上下行、硬盘读写中的第二条曲线使用相隔色位的同系颜色。
  - **默认显示**：首次打开（或本地尚无保存的选择）时显示 **CPU、内存、独立显卡**；如果未识别到独立显卡，则回退到显存最大的显卡。
- **自适应布局**：右侧边栏使用窄屏单列布局；CPU 各核心图在右侧边栏中按实际宽度在 2 / 4 / 8 / 16 / 32 个/行之间自动切换。完整页面中可在「各核心负载」标题行通过「每行」下拉框固定为 2 / 4 / 8 / 16 / 32 个/行，**默认 8 个**（该选择同样保存在本地，右侧边栏不受此固定值影响）。
- **折线图铺满宽度**：所有折线图都把当前保留的最近 30 秒采样从图表左边缘到右边缘完整铺开，随容器宽度实时缩放，不会因采样时刻与 30 秒边界不完全对齐而在左侧留白。

### 部件卡片

- **CPU**：每个逻辑处理器独立的 30 秒迷你折线图；核心图上方一行自适应显示 **负载（左）、温度（中）、频率（右）**，卡片较窄时自动改为数值在上、标签在下的三栏对齐布局。出于简洁考虑，不显示总负载折线图、基准频率与逻辑核心数。
- **内存**：图上方一行以与 CPU 相同的大号数值样式显示 **占用率（左）与温度（右）**；温度取自各内存条的 **SPD Hub Temperature** 平均值（通过本机 Game++ 的硬件插件读取，需要 Game++ 已安装并正在运行），读不到时显示 `—` 并在提示中说明原因；中间是最近 30 秒占用率折线图；下方信息标签显示 **物理内存** 与 **虚拟内存（提交）** 的实时占用/总量。
- **显卡**：每块硬件 GPU 独立成卡，标题为「显卡 N · 型号」。图上方显示 **GPU 负载（左）与温度（右）**，无温度传感器时温度显示 `—`；下方折线图为 30 秒 GPU 负载；最下方只保留 **显存占用**（实时值 / 总量 / 百分比，仅显示一次）。
- **网络**：30 秒 **下载 / 上传** 双折线图，纵轴随流量动态缩放；图上方只保留上下行速率图例，不再重复显示大号字下载速度；下方显示活动网卡。
- **硬盘**：每块物理硬盘独立成卡，标题为「硬盘 N · 型号 · 盘符」。显示 30 秒 **读取 / 写入** 双折线图与实时读写图例，下方显示温度（支持时还显示容量、盘符、总线类型）；读写两条曲线使用该硬盘专属的读取色与相隔色位的写入色，区分度更高。
- **统一视觉**：图表采用 Windows 11 任务管理器性能页风格的横向网格 + 渐变面积折线；设备调色板由 DSH 状态色与图表色派生（12 个固定色位，不依赖可能被外观插件改写的品牌主色），随明/暗主题自动适配。所有卡片共用同一套标题栏、大号数值、148 px 图表和底部信息标签样式。

## 安装

### 环境要求

- Windows 10 / 11，系统自带 Windows PowerShell 5.1
- 带 Web GUI 的 DSH（右侧边栏看板需要 DSH 提供右侧边栏能力；没有该能力时仍可使用完整页面）
- 可选：NVIDIA 显卡驱动自带的 `nvidia-smi`（用于读取 NVIDIA 温度）
- 可选：**Game++**（用于读取内存条 SPD Hub Temperature；未安装或未运行时内存温度显示 `—`，其他指标不受影响）
- 本插件没有 npm 运行时依赖，也无需构建；只有开发/CI 的语法检查需要 Node.js ≥ 22

### 安装到 DSH

1. 克隆或下载本仓库，确保 `package.json`、`cordis.patch.yml`、`index.js`、`collector.ps1`、`memory-temp-helper.cjs`、`client.js` 位于同一目录。
2. 在 DSH 的插件 / Bundle 管理入口选择安装本地 Bundle，将安装目标指向本仓库的根目录（`package.json` 所在目录）。DSH 会读取 `cordis.patch.yml` 并启用 Host 采集器与 Web 客户端。
3. 确认 **系统监控** 已启用，然后刷新 DSH Web GUI（若未生效请重启 DSH）。
4. 在左侧边栏点击 **系统监控** 打开完整页面，或在右侧边栏点击「+」选择 **系统监控** 打开侧边看板。

> 采集器脚本 `collector.ps1` 必须保持 UTF-8 with BOM 编码，否则 Windows PowerShell 5.1 可能无法正确解析中文路径与字符。

## 数据来源

Host 端会启动一个常驻 PowerShell 子进程（`collector.ps1`），每秒向标准输出写一行 JSON；插件通过本机同源路由 `/system-monitor/snapshot` 提供给前端（客户端请求需带 `x-system-monitor: 1` 请求头，不对外网开放）。

| 数据 | 来源 |
| --- | --- |
| CPU / 内存占用 / 磁盘 / 网络 / GPU 引擎与显存 | Windows PDH 性能计数器（P/Invoke，低开销） |
| GPU 名称、LUID 与显存总量 | DXGI（`CreateDXGIFactory1` + `EnumAdapters1`） |
| NVIDIA 温度 | `nvidia-smi`（每 2 秒）；其他显卡无温度传感器时显示 `—` |
| CPU 频率 | `% Processor Performance` × 基准频率 |
| 硬盘型号、盘符与容量 | `Get-PhysicalDisk`；不可用时降级显示 |
| 硬盘温度 | 向 `\\.\PhysicalDriveN` 发送 `IOCTL_STORAGE_QUERY_PROPERTY`（`StorageDeviceTemperatureProperty`），无需管理员权限；设备不支持时显示 `—` |
| CPU 温度 | ACPI 热区计数器（`\Thermal Zone Information(*)\Temperature`） |

| 内存温度 | Game++ 自带的 `HardwareAddon.node`（HWiNFO 内核）读取各内存条 `SPD Hub Temperature` 后取平均值；由 `memory-temp-helper.cjs` 通过 `GamePP.exe`（`ELECTRON_RUN_AS_NODE=1`）只读采集 |

> **关于温度的说明**：
> - **内存温度**是真实的内存条传感器读数：从 Game++ 的硬件数据中筛选内存条分组（`DIMM`）里的 `SPD Hub Temperature`，多根内存条取平均。需要本机安装并运行 Game++；这类传感器常见于 DDR5 内存条，DDR4 或部分机型可能没有该传感器。读不到时显示 `—`，不会再用 CPU/热区温度冒充。助手进程会在采集器退出后自动结束，采集器异常退出时也会在约 1 秒内自行退出。
> - **CPU 温度**来自整机 ACPI 热区计数器，并非独立的 CPU 封装传感器；不同设备暴露的热区不同，读到 `—` 表示当前设备/驱动未提供该读数，并非故障。

## 隐私与权限

- 仅在本机采集数据，通过本机 DSH 路由提供给本机页面；不会向任何外部服务器发送数据。
- 不需要管理员权限。采集器只读取性能计数器、系统热区、DXGI 适配器信息、物理磁盘温度与 Game++ 提供的传感器读数；`Get-PhysicalDisk` 在某些受限环境下可能不可用，此时对应硬盘仅缺少型号/容量等附加信息，不影响图表与温度。
- 启动时会拉起一个常驻 PowerShell 子进程；检测到 Game++ 时还会拉起一个只读的 Game++ 硬件助手进程（`GamePP.exe` 以 Node 模式运行 `memory-temp-helper.cjs`，约 50 MB 内存），两者都会在采集器退出时自动结束。PowerShell 采集器异常退出后会自动重启（3 秒退避）。

## 项目结构

```text
system-monitor/
├─ .github/workflows/ci.yml   # GitHub Actions：JS 语法与清单 JSON 检查
├─ .gitattributes             # 行尾约定（`collector.ps1` 保持 CRLF）
├─ .gitignore
├─ LICENSE                    # MIT
├─ README.md
├─ package.json               # DSH Bundle 清单与 npm check 脚本
├─ cordis.patch.yml           # 向 DSH 注册 Host/Client 插件
├─ index.js                   # Host 插件：采集子进程管理与同源 HTTP 路由
├─ collector.ps1              # PowerShell 采集器（UTF-8 with BOM）
├─ memory-temp-helper.cjs     # 内存温度助手：通过 Game++ 硬件插件读取 SPD Hub Temperature
├─ client.js                  # Client 插件：页面、图表、下拉菜单与右侧边栏集成
├─ icon.svg                   # 插件图标
└─ locale/
   ├─ zh.json                 # 中文名称与描述
   └─ en.json                 # English name and description
```

## 开发与验证

- **无需构建、无需 `npm install`**：`index.js` 仅使用 Node.js 内置模块，`client.js` 通过 DSH 客户端模块加载器加载。
- 语法检查（Node.js ≥ 22）：

  ```bash
  npm run check
  ```

- 修改 `client.js` 后需要重新加载 DSH Web GUI 才能生效；本仓库在推送/PR 时会通过 GitHub Actions 自动执行上面的语法与清单 JSON 检查。
- 调试采集器时可在 PowerShell 中直接运行（需要 Windows PowerShell 5.1）：

  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\collector.ps1
  ```

  它会每秒输出一行 JSON 快照。

## 已知限制

- 仅支持 Windows；依赖 Windows PowerShell 5.1、PDH 与 DXGI。
- 温度取决于设备传感器：NVIDIA 独显温度来自 `nvidia-smi`；AMD / Intel 显卡、部分硬盘或虚拟机可能无法读取温度而显示 `—`。
- 内存温度依赖 Game++ 的 SPD Hub Temperature 传感器数据：需要 Game++ 已安装并正在运行，且内存条支持该传感器（常见于 DDR5）；不满足时内存温度显示 `—`。`SYSMON_GPP_EXE` / `SYSMON_GPP_ADDON` 环境变量可手动指定 GamePP.exe 与 HardwareAddon.node 路径（自动查找失败时使用）。
- CPU 温度来自整机 ACPI 热区读数，不代表单独的 CPU 封装传感器。
- 网络速率按活动网卡汇总，不区分单个连接或进程。

## 许可证

本项目基于 [MIT License](./LICENSE) 开源。
