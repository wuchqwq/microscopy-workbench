# Microscopy Workbench 0.2.1

Version 0.2.1 fixes Windows desktop branding. The executable, installer and
application windows use the same project artwork as the existing Mac app.
[Download the release](https://github.com/wuchqwq/microscopy-workbench/releases/tag/v0.2.1)
and follow the [installation and upgrade guide](DESKTOP_RELEASE.md).

The GitHub Release is the publication record. Its exact source commit, attached
assets, checksums and platform evidence identify the released build; the presence
of this notes file in a branch is not a claim that publication has completed.

## Windows icon repair

- The main executable embeds the project icon at multiple sizes and carries
  Microscopy Workbench product and version information.
- The setup executable and installed application shortcut use the project icon.
  The installed application retains its existing installation identity and
  per-user directory so that the newer installer can update it.
- The workbench window, local review window and attached Panel viewer share the
  project icon and a stable Windows application identity for taskbar grouping.
- The Windows artwork is derived from the existing Mac icon. The Mac design is
  unchanged.

Close the old application before upgrading. If an existing pinned Windows
shortcut still shows the old icon, unpin it and pin the newly installed
Microscopy Workbench shortcut again.

## Downloads and signing status

| Target | Assets |
| --- | --- |
| macOS Apple silicon | `microscopy-workbench-0.2.1-macos-arm64.dmg` |
| Windows x64 | `microscopy-workbench-0.2.1-windows-x64-setup.exe` and `microscopy-workbench-0.2.1-windows-x64.zip` |

Both distributions carry Electron, ordinary Node and the same scientific Python
dependency profile as 0.2.0. There is no Intel Mac package in this release; see
the [supported targets](DESKTOP_RELEASE.md#choose-a-download).

The Mac app remains ad-hoc signed, without Apple Developer ID signing or
notarization. The Windows application and installer do not have a trusted
publisher signature from this project. Repairing an icon does not establish a
publisher identity or remove SmartScreen reputation prompts. Check the download
source and the release's `SHA256SUMS.txt` before installation.

## Upgrade and evidence

This patch changes desktop packaging and branding. It does not change scientific
algorithms, saved-object formats, original request IDs or external workspaces.
Save and close the current workspace, retain its backup and original data, then
replace or update the application using the installation guide.

Publication requires native builds and packaged-runtime checks for both targets.
The attached evidence records identify the actual source SHA, artifact hashes,
runtime versions and validation results. Consult those records for the checks
performed; source-level tests alone do not establish native icon appearance,
trusted publisher certification or real-specimen accuracy.

The [0.2.0 release notes](RELEASE_NOTES_0.2.0.md) describe the scientific workflow
and its existing limits. PtyRAD GPU reconstruction, phase-field PDE solvers and
embedded real-model sessions remain outside this release.

## 中文说明

0.2.1 修复 Windows 图标：主程序、安装器、应用快捷方式、工作台窗口、本地复核窗口
和附加 Panel 查看器沿用现有 Mac 图标，并统一 Windows 任务栏应用标识。安装器
保留原来的应用身份和每用户安装目录；升级前先保存并关闭旧版应用。如果原先固定
在任务栏的快捷方式仍显示旧图标，可取消固定，再固定新安装的应用快捷方式。

此补丁继续提供 macOS Apple 芯片 DMG、Windows x64 安装器和便携 ZIP，自带运行时
与科学计算依赖。计算方法、科学对象格式、原请求记录及外置工作区不因图标修复而
改变。Mac 仍是 ad-hoc 签名，未取得 Developer ID 或 Apple 公证；Windows 仍没有
本项目的受信任发布者签名，图标修复不等于证书认证。

实际公开版本、校验和和原生验收范围以 GitHub Release 的资产及平台证据为准。
