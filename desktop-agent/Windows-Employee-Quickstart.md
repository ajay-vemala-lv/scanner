# Windows employee device setup

## Before sending the package

1. Deploy the backend and apply the Prisma migrations, including `20261215100000_default_screenshot_interval_ten_minutes`.
2. In the admin console, create a single-use enrollment token for the employee/device. It expires after 15 minutes; send it over an approved secure channel.
3. Give the employee the HTTPS API base URL and the `Luvetha-Windows-Agent-win-x64.zip` package. Tell them what data the visible agent records.
4. To capture screenshots, create or edit the device's effective policy, enable screenshots, and choose an interval from 5 to 60 minutes. Captures are off until enabled.

## Install on the employee's Windows account

1. Extract the ZIP to a folder the employee can access.
2. Open PowerShell in that extracted folder and run:

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install-EmployeeAgent.ps1
   ```

3. Enter the HTTPS API base URL and one-time enrollment token when prompted. Enrollment saves the device credential protected for this Windows user, registers a visible agent to start at sign-in, and starts it now.
4. Confirm the device appears online in the admin console and that application activity arrives after the employee uses an app for at least one minute.

## Optional browser domain activity

Browser tracking requires the managed browser extension to be installed separately. With its Chrome and Edge extension IDs, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install-NativeMessagingHost.ps1 `
  -NativeHostExe .\artifacts\win-x64\NativeMessagingHost\NativeMessagingHost.exe `
  -ChromeExtensionId '<chrome-extension-id>' `
  -EdgeExtensionId '<edge-extension-id>'
```

This sends hostnames only. URL paths, queries, page content, and window titles are not sent.

## Remove the current user's agent

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Uninstall-SessionAgent.ps1
```

This removes the sign-in task. Device credentials can be revoked from the admin console; local data/credentials are not deleted by this task removal script.
