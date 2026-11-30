# Desktop installation and upgrades

[Latest release](https://github.com/wuchqwq/microscopy-workbench/releases/latest)
· [Version 0.2.1](https://github.com/wuchqwq/microscopy-workbench/releases/tag/v0.2.1)
· [Release notes](RELEASE_NOTES_0.2.1.md)
· [中文快速开始](#中文快速开始)

The macOS Apple silicon and Windows x64 desktop distributions carry Electron, an ordinary Node
runtime and their scientific Python environment. Opening an image does not
require a source checkout, package manager, Python installation or AI account.
The application and the analysis workspace are separate: install the app in its
application directory and save your research in a directory you choose elsewhere.

## Choose a download

Version 0.2.1 provides macOS **Apple silicon (arm64)** and **Windows x64** builds.
Linux remains available through the [source installation](INSTALL.md).

**Intel Mac packages are not provided in this release.** The pinned Numba
dependency has no official Intel Mac binary artifacts; upstream moved that
platform to community support from Numba 0.63. See the
[Numba support notice](https://numba.readthedocs.io/en/0.64.0/reference/deprecation.html#deprecation-of-macos-x86-64-intel-platform-support).
A custom source-built profile needs its own validation. This release retains
the full CPU dependency profile on its two published targets.

| Computer / format | Version 0.2.1 asset | Open after installation |
| --- | --- | --- |
| Mac with Apple silicon, DMG | [microscopy-workbench-0.2.1-macos-arm64.dmg](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-macos-arm64.dmg) | `Microscopy Workbench.app` |
| Windows x64, per-user installer | [microscopy-workbench-0.2.1-windows-x64-setup.exe](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-windows-x64-setup.exe) | Installed Microscopy Workbench shortcut |
| Windows x64, portable directory | [microscopy-workbench-0.2.1-windows-x64.zip](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-windows-x64.zip) | `MicroscopyWorkbench\Microscopy Workbench.exe` |

The release page records the exact source commit, component versions and tested
runner operating systems. An architecture match does not establish support for
every older operating-system version. Check the release evidence when deploying
to a different OS version or managed laboratory computer.

### Check the downloaded file

Download [SHA256SUMS.txt](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/SHA256SUMS.txt)
from the same release. Calculate the SHA-256 of the file you downloaded and
compare it with the line for that exact filename.

On macOS, for example:

```sh
shasum -a 256 ~/Downloads/microscopy-workbench-0.2.1-macos-arm64.dmg
```

In Windows PowerShell:

```powershell
Get-FileHash "$HOME\Downloads\microscopy-workbench-0.2.1-windows-x64-setup.exe" -Algorithm SHA256
```

The checksum detects a different or damaged download. It is not a Developer ID,
notarization or Authenticode signature.

## Install and open on macOS

1. On an Apple silicon Mac, download the arm64 DMG and open it.
2. Copy **Microscopy Workbench.app** to **Applications**, or to your own
   `~/Applications` directory. Eject the DMG after copying.
3. Open the copied app. The release uses an **ad-hoc signature**; it is not
   signed with an Apple Developer ID and is not notarized by Apple.
4. If macOS blocks this verified download because the developer cannot be
   verified, first attempt to open it, then use **System Settings → Privacy &
   Security → Open Anyway** for this application and confirm the system prompt.
   Follow [Apple's current opening instructions](https://support.apple.com/en-us/102445).
   A managed computer may require its administrator's approved distribution route.

Keep Gatekeeper enabled. If the system instead reports malware or a damaged
application, stop and check the exact download, checksum and release evidence;
the unidentified-developer procedure does not diagnose those failures.

## Install and open on Windows

The **setup EXE** installs for the current user. Run it and use its Microscopy
Workbench shortcut afterward. A separate Node, Python or administrator-managed
scientific environment is not required.

For the **portable ZIP**, extract the entire `MicroscopyWorkbench` directory to
a writable application location, then open `Microscopy Workbench.exe` inside
it. Keep `resources`, runtime files and the executable together. Running one EXE
copied out of the archive, or launching it inside the ZIP viewer, cannot provide
the bundled scientific environment.

The Windows distribution is **unsigned by this project**. Microsoft Defender
SmartScreen can show an unrecognized-app prompt. After checking the release
source and checksum, use the prompt's **More info → Run anyway** option if it is
available and you choose to continue. Organization policy can prevent that
option; use your administrator's approved installation route instead. See
[Microsoft's explanation of SmartScreen reputation](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

Version 0.2.1 uses the project icon in the executable, setup program, installed
shortcut and application windows. If a shortcut pinned before the upgrade still
shows the old icon after closing the old app, unpin it and pin the newly
installed Microscopy Workbench shortcut again.

## First workspace and a short check

1. Start the app and choose **选择分析工作区目录**. Use an ordinary directory
   outside the app, for example `Documents/MicroscopyWorkspaces/sample-01`.
   Give each separate analysis its own workspace. Keep your original image
   files in their existing data location.
2. Select a supported TIFF or DM3/DM4 source. The app reads the source and keeps
   derived scientific records, display assets and request history in the chosen
   workspace. Dataset, frame or component selection is explicit when needed.
3. Inspect numerical values, select an ROI and try an FFT or measurement. A
   public synthetic example can check the software path without using specimen
   data; its pixels do not validate a material interpretation.
4. Explicitly **保存工作区** / **Save workspace** before closing. Reopen the same
   workspace directory to recover that saved analysis. A displayed scientific
   result and an explicit workspace save are different operations.

For SAED, start with the reciprocal diffraction image itself. Declare its
reciprocal-space domain, supply an independently sourced inverse-length scale
and centre, then use the SAED dialog to detect or revise reflections and compare
explicit finite models. Unknown scale or centre remains visible as
`NEEDS_REVIEW`; the app does not infer a camera constant from an indexed lattice.
See [scientific workflows](SCIENTIFIC_WORKFLOWS.md).

An interrupted or timed-out calculation keeps its original request ID. Use the
existing query/recovery controls to inspect that request before starting another
calculation. Removing a workspace is not an installation-repair procedure.

## Upgrade, move or remove the application

Close the application through its normal save/close flow before upgrading. If
it reports an unresolved calculation or recovery record, settle or retain that
record through the existing controls before replacing the program.

Back up the **whole external workspace directory** while it is closed, including
its scientific objects and journals. Retain the original source files at their
existing paths. Do not copy only the preview PNGs or a single savepoint file.

- **macOS:** replace the application in Applications with the new version. Keep
  the external workspace and original source files in place.
- **Windows installer:** run the newer installer after closing the app. Its
  application files are separate from your chosen scientific workspace.
- **Windows portable:** extract the new version into a new application
  directory, then select the same external workspace when opening it.

The app has no automatic update service. Removing the app or its portable
directory does not require deleting an external workspace. An operating-system
profile/cache is also separate from the scientific workspace. Backward reading
across arbitrary older releases is not assumed; retain the previous program and
a closed-workspace backup when a release note identifies a format change.

## Bundled capabilities and advanced CLI

The distribution includes the runtime dependencies for core image processing,
SAED, GPA, ASE/diffsims structure tools, RosettaSciIO DM3/DM4 reading and HDF5
reading. Individual formats, dimensions, data semantics and methods still have
their existing admission requirements. Package presence does not qualify a
dataset, establish the correct phase or prove an algorithm accurate on a specimen.

Use `doctor` to inspect registered capabilities and their imports/declared
versions. An optional structure workspace must still be configured explicitly
when using the CLI/MCP route. For a Mac installed in Applications:

```sh
MWB_BUNDLE="/Applications/Microscopy Workbench.app/Contents/Resources/app"
"$MWB_BUNDLE/runtimes/node/bin/node" \
  "$MWB_BUNDLE/runtime/tools/workbench_cli.mjs" doctor \
  --workspace "$HOME/Documents/MicroscopyWorkspaces/sample-01" \
  --python "$MWB_BUNDLE/runtimes/python/bin/python3.13"
```

The Windows portable equivalent, in PowerShell, is:

```powershell
$MwbBundle = "C:\Users\YOUR_NAME\Apps\MicroscopyWorkbench\resources\app"
& "$MwbBundle\runtimes\node\node.exe" `
  "$MwbBundle\runtime\tools\workbench_cli.mjs" doctor `
  --workspace "$HOME\Documents\MicroscopyWorkspaces\sample-01" `
  --python "$MwbBundle\runtimes\python\python.exe"
```

Replace the application path with the real location. Installed copies have the
same `resources\app` layout beneath the installation directory, normally
`%LOCALAPPDATA%\Programs\MicroscopyWorkbench`. `BUNDLE.json` records the relative
runtime paths for the exact package. Advanced CLI/MCP callers should pass those
explicit paths instead of selecting another Python from `PATH`.

See [CLI arguments and original-request recovery](CLI.md),
[explicit structure configuration](STRUCTURE_DIFFRACTION_TOOLS.md) and
[MCP client setup](CLIENT_SETUP.md). An external Agent client and any model
account are configured separately. The desktop release does not activate an
embedded real-model session or include model credentials.

PtyRAD GPU reconstruction and phase-field PDE solvers are not connected by this
release. Bundled/readable diagnostics, where present, do not establish a GPU
runner. No GPU, PDE or real-model acceptance is claimed.

## Release evidence and third-party materials

The release's evidence records identify the exact source commit, artifact hashes,
runtime versions and checks performed on each platform. Download, assembly,
dependency checks, synthetic scientific round trips and native startup evidence
have separate meanings. Read their recorded PASS/FAIL/NOT_TESTED scope; a release
asset alone does not qualify native mouse interaction, every managed deployment,
instrument calibration or real-specimen accuracy.

| Target | Published evidence |
| --- | --- |
| macOS arm64 | [macos-arm64-evidence.json](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-macos-arm64-evidence.json) |
| Windows x64 | [windows-x64-evidence.json](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-windows-x64-evidence.json) |

Project code is MIT-licensed. Bundled third-party components retain their own
licenses and notices. Matching materials accompany each platform:

- [macOS arm64 source materials](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-macos-arm64-sources.tar.gz)
- [Windows x64 source materials](https://github.com/wuchqwq/microscopy-workbench/releases/download/v0.2.1/microscopy-workbench-0.2.1-windows-x64-sources.tar.gz)

Keep the bundled third-party notices when redistributing an unmodified package.
The source archives and their inventories describe the included component
versions; optional packages installed separately need their own provenance.

## 中文快速开始

从[最新发布页](https://github.com/wuchqwq/microscopy-workbench/releases/latest)
选择与你的电脑对应的发行包：Mac Apple 芯片用 `macos-arm64.dmg`，Windows x64
用 `windows-x64-setup.exe`，或完整解压
`windows-x64.zip` 后运行其中的 `Microscopy Workbench.exe`。发行包自带 Node、
Python 和 Electron，无须另配开发环境；Linux 继续使用[源码安装](INSTALL.md)。

**0.2.1 不提供 Intel Mac 发行包。**本次固定的 Numba 版本没有官方 Intel Mac
二进制发行物，见[上游支持说明](https://numba.readthedocs.io/en/0.64.0/reference/deprecation.html#deprecation-of-macos-x86-64-intel-platform-support)。
自行从源码构建的环境需要单独验证。正式发布的两个目标保留完整 CPU 科学依赖，
包括 diffsims。

Mac 打开 DMG 后，将 **Microscopy Workbench.app** 复制到 Applications，再打开
复制后的应用。此版为 ad-hoc 签名，尚无 Apple Developer ID 和公证；若系统提示
开发者无法验证，核对发布来源与 `SHA256SUMS.txt` 后，可按系统提供的
**系统设置 → 隐私与安全性 → 仍要打开**确认此应用。无需关闭 Gatekeeper。
Windows 安装包未由本项目进行 Authenticode 签名；若 SmartScreen 提示无法识别，
同样先核对来源和校验和，再使用系统允许的 **更多信息 → 仍要运行**。实验室管理
策略禁止继续时，使用管理员批准的部署路径。

0.2.1 统一了 Windows 主程序、安装器、应用快捷方式和窗口的项目图标。如果旧版
固定在任务栏上的快捷方式仍显示旧图标，先关闭旧应用，再取消固定并重新固定新
安装的 Microscopy Workbench 快捷方式。

首次打开时，选择**应用目录之外**的分析工作区，再选择原始图像。建议每项分析
单独建一个目录，例如“文档/MicroscopyWorkspaces/sample-01”。计算结果、显示图和
原请求记录保存在工作区；原图保持只读。关闭前明确“保存工作区”，下次选择同一
目录继续。升级时正常保存并关闭应用、备份整个外置工作区，只替换应用本身；保留
原始数据路径。不要把删除工作区当作重装步骤。

此发行版包含基础图像、SAED、GPA、ASE/diffsims、RosettaSciIO 与 HDF5 依赖。
SAED 仍需独立标尺、中心及明确的候选模型；未知条件会保留复核状态。PtyRAD GPU、
相场 PDE 和内嵌真实模型连接没有随此发布接通。发布页的各平台证据说明实际检查
了什么，不把合成测试通过解释为样品准确性或仪器标定已验证。
