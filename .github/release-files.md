| Platform | Download |
|---|---|
| Windows | `freewrite.setup.exe` (installer) or `freewrite.portable.exe` (no install) |
| macOS (Apple Silicon and Intel) | `freewrite.dmg`: open it and drag Freewrite to Applications. Freewrite is not notarized by Apple yet, so the first start is blocked: open System Settings > Privacy & Security and click **Open Anyway** next to Freewrite. |
| Linux (x64) | `freewrite.AppImage`: make it executable (`chmod +x freewrite.AppImage`, or Properties > Permissions), then run it. Some distributions need `libfuse2` for AppImages. |
| Web version, on Windows, Linux or macOS | `freewrite.tar.gz`: the source code. Unpack it, then run `start.bat` (Windows) or `start.sh` (Linux, macOS). Needs [Node.js](https://nodejs.org/) 20 or later; the first start installs everything else. It opens the editor at http://localhost:5173 and a collaboration server on port 1234. |

The Windows programs are not code signed yet, so Windows SmartScreen may warn before the first start: click **More info**, then **Run anyway**.

`freewrite.update.exe` is the plain Windows installer that one-click updates run in the background. `latest.yml` and `latest-linux.yml` let the installed Windows app and the AppImage update themselves in one click (Settings > Local > Updates); you don't need to download them.

Collaborators should use the same version: Freewrite warns when you join a server that runs another one.
