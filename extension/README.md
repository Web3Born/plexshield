# PlexShield Guard (browser extension, v0.1)

Checks a Solana transaction **before your wallet asks you to sign it**.

- **Safe:** a small notice appears, and your wallet opens as normal.
- **Risky, Danger or Unverified:** a warning screen shows the main reasons first. You choose **Cancel** or **Continue / Sign anyway**.
- **The icon popup** checks the site you are on (only the site name is sent).

## Install on a computer

**Chrome, Brave or Edge**
1. Unzip the extension. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the folder that contains `manifest.json`.

**Firefox (128 or newer)**
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `manifest.json`.

Phone browsers: Chrome on Android does not support extensions. Firefox for Android only installs add-ons that are published on Mozilla's site.

## How it works

1. A page script wraps the wallet's `signTransaction`, `signAllTransactions` and `signAndSendTransaction`.
2. The unsigned transaction is passed to the extension, which sends it to `https://shield.afriplexlab.xyz/api/tx`.
3. The result decides whether the wallet popup opens.

If PlexShield cannot be reached, signing continues as normal. It never blocks you when it is offline.

## Privacy

- Transactions are sent to PlexShield only when a site asks your wallet to sign.
- The popup sends only the hostname of the current tab, when you open it.
- Nothing is stored on the server. Turn checks off anytime in the popup.

## Known limits (v0.1)

- Covers wallets that expose a `window.solana`-style provider (Phantom, Solflare, Backpack, Glow). Wallets that only use the Wallet Standard are not covered yet.
- Written and tested against fake browser objects. Test it on real dApps before you publish it to a store.
- Before a store release you will need a privacy policy page and store screenshots.
