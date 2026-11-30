# Microscopy Workbench

<!-- Compatibility mirror of README.md; keep the Chinese content synchronized. -->

**电子显微与晶体学科研工作台**

[简体中文](README.md) · [English](README.en.md) · [最新版本下载](https://github.com/wuchqwq/microscopy-workbench/releases/latest) · [使用指南](docs/WORKBENCH_WORKFLOW.zh-CN.md)

[![Release](https://img.shields.io/github/v/release/wuchqwq/microscopy-workbench)](https://github.com/wuchqwq/microscopy-workbench/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## 项目简介

面向材料科学与电子显微学的开源科研工作台，支持 SAED、FFT、GPA、STEM 图像分析及晶体结构比较，提供 MCP + Skills 的研究者在环 AI 辅助工作流。

Microscopy Workbench 从原始显微图像和衍射数据出发，将图像浏览、科学计算、晶体学比较与结果管理统一到一个本地工作区。它既是可以独立使用的桌面分析软件，也是可供外部 AI Agent 调用的科学计算工具集。

研究者负责提出问题、选择或修正区域与测量、复核证据；AI 通过 MCP（模型上下文协议）与可安装的 Skills 调用明确的科学工具，协助执行分析和组织后续步骤。桌面 GUI、结构化 CLI 和 MCP provider 共用同一套科学对象及请求记录，不需要 AI 也可以完成本地图像观察与测量。

项目不依赖 DigitalMicrograph、GMS 或独立的 `mcp-dm` 仓库。

## 快速开始

### macOS 与 Windows 桌面版

桌面版 **v0.2.1** 的安装文件见下表；实际公开版本以发布页为准。后续版本请从 [GitHub Releases](https://github.com/wuchqwq/microscopy-workbench/releases/latest) 获取。

| 平台 | 下载 v0.2.1 | 使用方式 |
| --- | --- | --- |
| macOS · Apple Silicon (arm64) | [DMG 安装包](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-macos-arm64.dmg) | 将应用复制到 Applications 后打开 |
| Windows · x64 | [EXE 安装包](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-windows-x64-setup.exe) | 安装后从快捷方式启动 |
| Windows · x64 | [ZIP 便携版](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-windows-x64.zip) | 完整解压后运行应用 |

发行包已内置 Electron、Node 和 CPU 科学计算 Python 环境，无须另装依赖、下载源码或登录 AI 账号即可进行本地图像分析。

首次打开时，选择**应用安装目录之外**的分析工作区，再打开原始图像。选择 ROI 后即可尝试 FFT 或测量；关闭前明确保存工作区，下次选择同一目录继续。升级前备份完整工作区，保留原始数据路径。

**安装注意：**0.2.1 暂不提供 Intel Mac 安装包；Linux 使用源码安装。Mac 为 ad-hoc 签名，尚未进行 Developer ID 签名和 Apple 公证；Windows 未由本项目进行 Authenticode 签名。请先核对下载来源和 [SHA256SUMS.txt](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/SHA256SUMS.txt)，再按系统提示和[中文安装指南](docs/DESKTOP_RELEASE.md#中文快速开始)操作。实际验收系统版本以发布页的证据记录为准。

[版本说明](docs/RELEASE_NOTES_0.2.1.md) · [安装与升级指南](docs/DESKTOP_RELEASE.md#中文快速开始)

### 源码安装与 Linux

[源码安装器](docs/INSTALL.md)在 macOS、Linux 或 Windows 上准备独立环境。先运行 `./install.sh --dry-run` 或 `install.cmd --dry-run` 预览；不会修改 MCP 客户端设置或认证配置。

使用 **Node.js 22.x 或 24.x**，以及独立的科学计算 Python 环境。**推荐 Python 3.13，也是 CI 参考版本**。科学工具仍声明支持 Python 3.10+，但该下限尚无持续 CI 验证；可选配置注册器需要 3.11+。参见[运行时支持](docs/CI_SUPPORT.md)。

在 macOS/Linux 的新 checkout 中运行：

```bash
git clone https://github.com/wuchqwq/microscopy-workbench.git
cd microscopy-workbench
npm ci
npm run build

python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-images.txt

npm run inspect -- --source /absolute/path/to/image.tiff \
  --workspace /absolute/path/to/new-workspace \
  --python /absolute/path/to/microscopy-workbench/.venv/bin/python
```

将示例路径替换为真实的**绝对路径**。保持 Inspector 运行，打开终端给出的本机私有地址。Windows 使用 `py -3 -m venv .venv` 创建环境，Python 路径为 `.venv\Scripts\python.exe`。支持格式、明确的数据集/平面选择和安全 MCP 配置见[客户端配置](docs/CLIENT_SETUP.zh-CN.md)。

需要 GPA，或拓扑分析所需的上游 GPA 记录时，在**同一个**科学环境安装可选依赖：

```bash
.venv/bin/python -m pip install -r requirements-gpa.txt
```

结构模拟需要单独说明的[可选依赖](docs/STRUCTURE_DIFFRACTION_TOOLS.md)。仅打开图像时，无须安装全部可选包。

### 选择入口

- **已安装的桌面应用：**按[桌面发行版指南](docs/DESKTOP_RELEASE.md#中文快速开始)操作。应用自带运行环境，分析工作区单独保存。
- **本地图像复核：**使用上述 Inspector，不要求 Agent。
- **AI 协助分析：**连接 MCP provider，安装选定的 Skills 或 [MCP + Skills 插件](docs/AUTOMATION_PLUGIN.md)。[零依赖 npx 安装器](docs/SKILLS_INSTALL.zh-CN.md)可用 Node 22 或 24 复制包含 PtyRAD 的五个 Skills。Agent 使用同一套科学记录；桌面发行包不包含真实模型连接或认证信息。
- **桌面开发：**[源码桌面入口](docs/DESKTOP.md)使用单独的 Electron lockfile，要求 Node 22.x 中的 22.12+ 或 24.x。其历史验收记录与发行包验证范围分开保留。
- **无界面分析：**使用[结构化 CLI](docs/CLI.md)，执行明确的 provider 命令，比较保存的 ROI，读取执行历史和操作来源证明。
- **PtyRAD 重构：**使用独立 Skill 及其 CPU CLI 检查原始 4D-STEM 衍射、比较旋转候选、从相位切片测量表观倾角。配置和运行重构需要另行准备 PtyRAD 环境。 [PtyRAD 中文 CLI 手册](skills/scientific-agent/ptyrad-reconstruction/README.md)

## 已有能力

| 科研任务 | 当前提供的能力 |
| --- | --- |
| 显微图像观察与测量 | TIFF、符合条件的 DM3/DM4；数值读取、标尺、距离、角度、剖面、ROI 统计及可编辑标注 |
| FFT 与反射分析 | 局部 FFT、数值峰检测与精化、倒易矢量、晶面间距及角度；可回到 FFT 的原始输入区域 |
| SAED 选区电子衍射 | 独立倒空间标尺、中心选择、自动斑点检测/人工修订、FCC/BCC/P/HCP 有限索引与候选残差、保存/重开/导出 |
| GPA 几何相位分析 | 在明确参考假设下计算单域投影位移、有限应变与转动，支持条件性投影拓扑证据 |
| STEM 图像分析 | HAADF 原子柱候选、目标与参考位置的原始强度统计和剖面；条件满足时可使用固定几何的 S2 拟合工具 |
| CIF 与结构比较 | ASE/diffsims 运动学衍射模拟、给定带轴与结构假设比较、匹配和未匹配证据 |
| 4D-STEM 数据观察 | 读取符合要求的扫描数据，提取指定扫描 ROI 的平均衍射图，进行倒空间测量；PtyRAD 独立 CPU 诊断工具 |
| 工作区与出图 | 保存、重开、来源追踪、分析历史与原请求恢复；科学数组、表格与显示图分离导出，支持图像序列和组合出图 |

使用 [科学任务与后端说明](docs/SCIENTIFIC_WORKFLOWS.md) 查看八条任务路径及其输入条件；`science_capabilities`、`science_workflows` 与 `doctor` 可报告实际注册工具和运行依赖。并非每个可选计算工具都有专用 GUI。

原始数组、显示图和标注保持独立；分析结果保留来源、坐标、单位、假设及修订关系。峰候选不自动成为可靠反射，晶格几何相容不等于化学物相确认，STEM 强度差异也不能直接证明元素、占位或缺陷。

## 如何一起工作

1. **打开并观察。**明确真实来源、帧或数据集，查看原始数值、带符号标定和未知信息。
2. **引导分析。**选择一个或多个 ROI。使用观察/Agent 路径时保存观察理由或问题，将准确上下文交给已连接的 Agent。基础 ROI → FFT 不要求填写理由或先明确保存工作区。
3. **让 Agent 完成有边界的工作。**在输入身份核验通过时复用已有 FFT 和测量，运行相关数值工具，比较给定结构假设，或提出带预算的下一步观察。
4. **复核并修正。**对照来源图与 FFT，查看未匹配证据，调整保存的 ROI 或峰位，再明确从修订记录继续。
5. **保存并接续。**保存分析工作区，保留原请求 ID；重开或查询已有结果后，再决定是否开始新计算。

“交给 Agent 继续”准备的是供已连接客户端使用的显式交接，不包含内嵌聊天，不选择模型，也不会自动唤醒 Agent。参见双语[工作流程](docs/WORKBENCH_WORKFLOW.zh-CN.md)和 [Agent 使用说明](README.agent.zh-CN.md)。

## 状态与科学边界

本项目是面向日常显微分析的**科研软件**，不是显微镜控制系统或全自动物相鉴定器。正式桌面版已在 macOS arm64 和 Windows x64 的原生 CI 环境中完成打包、运行、SAED、保存/重开和导出验收；合成测试通过不等于真实样品准确性、仪器标定精度或所有系统版本均已验证。

当前仍有明确边界：

- SAED 标准环相机常数拟合、粉末环索引和椭圆畸变校正尚未加入；物理间距仍需要独立标尺。
- 自动实空间特征提案仍为实验性能力；GPA、投影拓扑和孪晶比较必须遵循各自适用条件。
- PtyRAD GPU 重构和材料相场 PDE 求解器尚未接入；PtyRAD 重构需独立配置环境。
- 桌面版不内嵌真实模型会话或认证凭据；外部 Agent 需单独配置。

[开发状态](docs/DEVELOPMENT_STATUS.zh-CN.md)和[发布说明](docs/RELEASE_NOTES_0.2.1.md)区分实现范围与验证证据。开发时遵循 [AGENTS.md](AGENTS.md) 和[定向回归](docs/CI_SCOPED_REGRESSION.md)，按改动层及受影响合同选择测试。

## 文档导航

| 从这里开始 | 简体中文 | English |
| --- | --- | --- |
| 桌面下载与升级 | [桌面版安装与升级](docs/DESKTOP_RELEASE.md#中文快速开始) | [Desktop release guide](docs/DESKTOP_RELEASE.md) |
| 研究者与 Agent 的工作循环 | [工作流程](docs/WORKBENCH_WORKFLOW.zh-CN.md) | [Workflow](docs/WORKBENCH_WORKFLOW.md) |
| 安装与 MCP 客户端 | [客户端配置](docs/CLIENT_SETUP.zh-CN.md) | [Client setup](docs/CLIENT_SETUP.md) |
| Agent 职责与恢复 | [Agent 使用说明](README.agent.zh-CN.md) | [Agent guide](README.agent.md) |
| 当前主线与验收边界 | [开发状态](docs/DEVELOPMENT_STATUS.zh-CN.md) | [Development status](docs/DEVELOPMENT_STATUS.md) |

详细方法：[图像窗口](docs/IMAGE_FIRST_WINDOWS.md)、[人工 ROI → 晶体学证据](docs/MANUAL_CRYSTAL_WORKFLOW.md)、[结构比较](docs/GENERAL_CRYSTALLOGRAPHIC_EVIDENCE.md)、[多尺度结构场](docs/MULTISCALE_DOMAINS.md)、[主动接续](docs/ACTIVE_ANALYSIS.md)、[GPA](docs/CLASSICAL_GPA.md)、[投影拓扑](docs/PROJECTED_TOPOLOGY.md)、[投影孪晶证据](docs/PROJECTED_TWIN_EVIDENCE.md)、[跨方法接续](docs/CROSS_METHOD_ANALYSIS.md)、[序列](docs/SEQUENCE_PLUGIN.md)、[Panel 恢复](docs/INSPECTOR_PANEL_RECOVERY.md)和 [Figure Composer](docs/FIGURE_COMPOSER.md)。

## 开源协议

项目代码采用 [MIT](LICENSE) 协议。桌面发行包中的第三方组件保留各自协议，发布页提供组件声明及对应源码材料。欢迎提交可复现的问题、科学反例和范围清晰的 Pull Request。
