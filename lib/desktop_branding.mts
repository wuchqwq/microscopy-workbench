import {fileURLToPath} from 'node:url';

// Keep this stable across upgrades and equal to the installer's shortcut ID.
export const WINDOWS_APP_ID='org.microscopy-workbench.MicroscopyWorkbench';

// A fixed shipped asset works in both dist/ and a relocated standalone bundle.
// macOS continues to use its existing application-bundle ICNS and Dock icon.
export function desktopWindowIcon(platform:string):{icon?:string} {
 return platform==='win32'?{icon:fileURLToPath(new URL('../assets/windows/MicroscopyWorkbench.ico',import.meta.url))}:{};
}
