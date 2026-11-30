# Microscopy Workbench 0.2.0

Version 0.2.0 packages the microscopy workbench for macOS Apple silicon and Windows x64 with its
own Electron, Node and scientific Python environment. The desktop, CLI and MCP
routes retain the same immutable scientific records and original request
journals. [Download the release](https://github.com/wuchqwq/microscopy-workbench/releases/tag/v0.2.0)
and follow the [installation and upgrade guide](DESKTOP_RELEASE.md).

The GitHub Release is the publication record. Its exact source commit, attached
assets, checksums and platform evidence identify the released build; the presence
of this notes file in a branch is not a claim that publication has completed.

## Desktop distributions

| Target | Assets |
| --- | --- |
| macOS Apple silicon | `microscopy-workbench-0.2.0-macos-arm64.dmg` |
| Windows x64 | `microscopy-workbench-0.2.0-windows-x64-setup.exe` and `microscopy-workbench-0.2.0-windows-x64.zip` |

The Mac application is ad-hoc signed, without Apple Developer ID signing or
notarization. The Windows distribution is unsigned by this project. The guide
explains the normal operating-system prompts; a successful CI run is not a
trusted-publisher signature.

There is no Intel Mac package in 0.2.0: the pinned Numba version has no official
Intel Mac binary artifacts, following its
[upstream support change](https://numba.readthedocs.io/en/0.64.0/reference/deprecation.html#deprecation-of-macos-x86-64-intel-platform-support).
Custom source-built environments require separate validation. The two published
targets retain the full CPU scientific dependency profile, including diffsims.

The packages carry the dependencies for core image operations, SAED, classical
GPA, ASE/diffsims structure analysis, RosettaSciIO DM3/DM4 reading and HDF5
reading. Component versions, licenses and matching source materials accompany
the release. The app does not download those scientific dependencies on first
launch. Separate Skills and external MCP/model clients remain optional.

## SAED observations, review and export

The SAED route starts with an explicitly reciprocal scalar image. It reuses the
existing detector, signed reciprocal metric and bounded crystallographic
indexers; it does not FFT the diffraction pattern.

- Detect reflections automatically or supply/revise source-pixel points.
- Use a saved or explicitly supplied centre. An automatic centre remains a
  conditional candidate and does not overwrite calibration.
- Measure reciprocal vectors, d-spacings and angles from an independent scale.
  Unknown scale, uncertain centre or underdetermined geometry retains
  `NEEDS_REVIEW` and its reasons.
- Opt into finite `FCC`, `BCC`, `P` or `HCP` comparisons. Keep unmatched evidence,
  residuals and alternatives; a compatible lattice is not a chemical phase ID.
- Save the analysis, reopen it without rerunning detection/indexing, revise it
  through a new immutable result and export tables, report and overlay.

This is SAED measurement and bounded indexing. Standard-ring camera-constant
fitting, powder-ring indexing and elliptical-distortion fitting are not added.
See [the exact workflow and tool contract](SCIENTIFIC_WORKFLOWS.md).

## Task recipes and backend inspection

`science_workflows` describes eight existing task routes, including image
measurement, ROI FFT, SAED, GPA/topology, STEM column observation, supplied-CIF
comparison, bounded scan diffraction and standalone PtyRAD diagnostics.

`science_capabilities` and the shared `doctor` entry inspect the actual registry,
configured Python, required imports/callables and declared package versions.
Missing providers, format dependencies and optional models have explicit reasons
and next steps. Unprobed registration is separate from checked dependencies;
neither state certifies a specimen or executes a scientific solver.

The CLI exposes the same discovery routes and SAED tool. A write freezes its
original request before submission; a repeated identical invocation queries that
request, and changed arguments conflict. Saved workspace inspection includes the
saved SAED study rather than the GUI's unsaved current selection.

## Workspaces and upgrades

Keep analysis workspaces outside the application installation directory. Close
through the existing save/recovery flow and back up the whole closed workspace
before replacing the program. Keep source files at their original paths.
Replacing the desktop application does not require removing scientific objects,
original request journals or explicit savepoints. No automatic update service
is installed.

Historical results retain their original sources and assumptions. A changed
source/calibration/display wrapper marks a prior SAED result as historical; it
does not rewrite its measurement or silently rerun the analysis.

## Evidence and remaining scope

Publication uses the release workflow's native build and packaged-runtime gates.
The attached evidence records state the actual platform, source SHA, dependency
versions, artifact hashes and each check's result. Existing source CI, packaged
scientific smoke tests and native startup have separate scopes; inspect the
records for exact coverage and any `NOT_TESTED` items.

PtyRAD GPU reconstruction and phase-field PDE solvers remain unconnected. No
embedded real-model session, credentials, GPU execution, live microscope control
or real-specimen accuracy is claimed. Synthetic geometric truths and successful
software round trips do not validate material phase, strain, defects or
instrument precision. Optional external model clients use their own explicit
configuration and approval policies.

The older Draft PRs #134, #136 and #140 are not collectively included by name in
this release. Its source commit and reviewable changes define what ships;
overlapping historical branches are not independent evidence or a reason to
merge an obsolete integration wholesale.

## 中文说明

0.2.0 将当前工作台打包为 macOS Apple 芯片和 Windows x64 桌面发行版，
自带 Electron、Node 及科学计算 Python。下载后按[桌面安装指南](DESKTOP_RELEASE.md#中文快速开始)
安装，工作区选择在应用目录之外，升级只替换应用并保留整个工作区及原始数据。
本次不提供 Intel Mac 包：固定的 Numba 依赖缺少上游官方 Intel Mac 二进制发行物。
自行源码构建需另行验证；两个正式目标均保留完整 CPU 科学依赖及 diffsims。

主要功能包括 SAED 斑点检测/手动修订、有界晶格模型比较、结果保存重开与导出；
统一的任务目录与后端自检可明确显示哪些工具已注册、依赖是否满足以及缺失原因。
SAED 必须沿用独立倒空间标尺，自动中心仍是条件性候选；软件没有新增标准环相机
常数标定、粉末环索引或畸变拟合。

Mac 包仅作 ad-hoc 签名，未作 Developer ID 签名或 Apple 公证；Windows 包未由
本项目进行 Authenticode 签名。发布页同时提供校验和、对应第三方源码材料及实际
平台验证记录。PtyRAD GPU、相场 PDE、内嵌真实模型会话与真实样品准确性不在本次
发布声明内。是否已经公开发布，以 GitHub Release 实际页面与资产为准。
