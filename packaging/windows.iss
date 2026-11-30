#ifndef AppVersion
  #error AppVersion must be supplied by the release build
#endif
#ifndef SourceRoot
  #error SourceRoot must be the verified standalone package
#endif
#ifndef OutputRoot
  #error OutputRoot must be an explicit artifact directory
#endif

[Setup]
AppId={{A9406970-59F6-47CB-A998-1ECA6E35DCAA}
AppName=Microscopy Workbench
AppVersion={#AppVersion}
AppPublisher=Microscopy Workbench contributors
AppPublisherURL=https://github.com/wuchqwq/microscopy-workbench
AppSupportURL=https://github.com/wuchqwq/microscopy-workbench/issues
DefaultDirName={localappdata}\Programs\MicroscopyWorkbench
DefaultGroupName=Microscopy Workbench
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputRoot}
OutputBaseFilename=microscopy-workbench-{#AppVersion}-windows-x64-setup
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
SetupIconFile={#SourceRoot}\resources\app\runtime\assets\windows\MicroscopyWorkbench.ico
UninstallDisplayIcon={app}\Microscopy Workbench.exe
CloseApplications=yes
RestartApplications=no
SetupLogging=yes
LicenseFile={#SourceRoot}\resources\app\runtime\LICENSE

[Files]
Source: "{#SourceRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Microscopy Workbench"; Filename: "{app}\Microscopy Workbench.exe"; IconFilename: "{app}\Microscopy Workbench.exe"; IconIndex: 0; AppUserModelID: "org.microscopy-workbench.MicroscopyWorkbench"

; Scientific workspaces are chosen outside the installation directory. There
; are deliberately no UninstallDelete entries or changes to PATH/client config.
