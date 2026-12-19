# Windows agent components

These .NET 10 projects build as self-contained Windows x64 clients. Run `Publish-Agents.ps1` to restore cached dependencies, publish all three clients, and create `artifacts/Luvetha-Windows-Agent-win-x64.zip`. No employee device was enrolled or installed from this workspace; runtime reporting still needs an end-to-end managed-device check.

## Implemented source in this slice

- `Agent.Core`: strict browser native-message validation, HTTPS-only API forwarding, and device credential persistence protected with Windows DPAPI for the current user.
- `EnrollmentTool`: interactive one-time device enrollment; token input is masked, and the returned device secret is immediately saved through DPAPI.
- `NativeMessagingHost`: Chrome/Edge native messaging framing, bounded request size, strict allowlisted protocol fields, and browser batch forwarding. The extension never receives the device credential.
- `Install-NativeMessagingHost.ps1`: registers the host for the current Windows user and the specified managed Chrome/Edge extension IDs.
- `Uninstall-NativeMessagingHost.ps1`: removes those registrations and manifest. Pass `-RemoveDeviceCredential` to remove the current user's protected credential file.
- `Agent.Core`: authenticated policy fetch and version acknowledgement, replay-safe heartbeat/session/application upload clients, plus durable SQLite session and application outboxes whose payloads are protected with current-user DPAPI.
- `WindowsDeviceInventory`: bounded local WMI queries for OS name/version, manufacturer/model, processor model, RAM, and fixed-drive capacity. It does not read device serial numbers, MAC addresses, usernames, or installed software lists; unavailable fields are omitted from enrollment.
- `SessionAgent`: visible, single-instance per-user tray process, foreground executable name and duration checkpoints without window titles, Windows last-input idle measurement, policy refresh, heartbeats, and reconnect upload of queued activity intervals. Idle policy defaults to 300 seconds with a warning in the preceding 30 seconds. Screenshot capture is disabled unless an effective policy explicitly enables it, respects the policy interval, and skips locked sessions.
- Remote command source: the session agent polls only for expiring typed LOCK_WORKSTATION requests, invokes LockWorkStation, and reports success only after receiving the Windows session-lock event. Arbitrary commands are not accepted.
- `Install-SessionAgent.ps1` and `Uninstall-SessionAgent.ps1`: current-user logon task registration/removal for the interactive session agent. This does not register a Windows service.

## Local development

On Windows with the .NET 10 SDK, publish and package the clients:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\desktop-agent\Publish-Agents.ps1
```

The resulting package includes `Install-EmployeeAgent.ps1` and `Windows-Employee-Quickstart.md`. An administrator must first create a single-use enrollment token and provide the HTTPS API URL. Enrollment tokens expire after 15 minutes and can be used once. Browser domain collection additionally requires the managed extension and native host registration using the actual extension IDs.

The host and session agent read the device secret from `%LOCALAPPDATA%\Luvetha\Workforce\device-credential.bin`; the secret is DPAPI-protected to the signed-in Windows user. The host forwards browser metadata over HTTPS to the device API and returns only event IDs acknowledged by the server. The session agent stores closed active/idle intervals in a SQLite outbox with DPAPI-protected payloads, refreshes the effective device policy, and sends a durable monotonic heartbeat sequence.

The employee setup script enrolls the current Windows user, registers the visible session agent to start at sign-in, and starts it immediately. Browser native host registration remains an optional separate step. To remove the user logon task, run `Uninstall-SessionAgent.ps1`; to remove the native host registration, run `Uninstall-NativeMessagingHost.ps1`.

## Still required

Device policies default to screenshots disabled and a 10-minute interval; administrators can enable captures and configure intervals from 5 to 60 minutes. Screenshot payloads are DPAPI-protected in the local retry queue, capped at 24 queued captures, limited to one upload per device per four minutes, capped at 5,000 stored captures per organization by default, and retained for 30 days by default. Screenshot review is tenant-scoped, restricted to organization/IT administrators, and image opens are audited. The Windows clients compile, but managed-device runtime behavior remains unverified. A Windows Service and service-to-session IPC, service-mode credential management, OS-level Windows application enforcement (AppLocker/WDAC), compatibility/recovery flow, secure update mechanism, WiX MSI, code signing, security review, and xUnit coverage remain. App rules only ask the current foreground app to close; they cannot prevent relaunch or stop background apps. Complete security review, signing, and managed-profile testing before production rollout.
