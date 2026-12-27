import { isIOS } from '../../features/media/device'
import { APP_NAME } from '../../config'
import { install, isStandalone, useInstall } from '../../pwa/install'

/** How to install, where this browser can. Otherwise nothing. */
export function Install() {
  const prompt = useInstall((s) => s.prompt)
  const installed = useInstall((s) => s.installed)
  const standalone = isStandalone()
  if (!standalone && !installed && !prompt && !isIOS()) return null
  return (
    <>
      <h2>Install</h2>
      {standalone ? (
        <p>You're using the installed app.</p>
      ) : installed ? (
        <p>{APP_NAME} is installed on this device.</p>
      ) : prompt ? (
        <p>
          <button type="button" className="button primary" onClick={() => void install()}>
            Install app
          </button>
        </p>
      ) : (
        <p>
          Tap Share, then Add to Home Screen. Share is the square with an arrow pointing up; in
          Chrome it's in the address bar.
        </p>
      )}
    </>
  )
}
