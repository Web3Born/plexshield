# Turn PlexShield into an Android app (no coding tools needed)

PlexShield is a Progressive Web App with an app-style tab bar, offline shell, home-screen shortcuts and
share-to-check support. You can package it as a real Android app (APK/AAB) in a few minutes.

## 1. Quick install (works today)
Open https://shield.afriplexlab.xyz in Chrome, tap the menu, then **Install app**.
Share any link from Telegram, WhatsApp or X to PlexShield to check it instantly.

## 2. Package it as an APK with PWABuilder (free)
1. Go to **pwabuilder.com** and enter `https://shield.afriplexlab.xyz`.
2. Tap **Package for stores**, then **Android**.
3. Choose package id `xyz.afriplexlab.plexshield`, keep the generated signing key, and download the zip.
   KEEP the signing key file and its password. You need them for every update.
4. The zip contains an `assetlinks.json` snippet. Copy its contents into
   `public/.well-known/assetlinks.json` in this repo, then push to GitHub so Vercel deploys it.
   This removes the browser address bar so the app looks fully native.
5. Install the APK on your phone to test it.

## 3. Publish to the Solana dApp Store
Use the same APK with the dApp Store CLI (see docs.solanamobile.com). You need a publisher wallet,
app icon, screenshots and a short description.

## Next: native app
A fully native React Native app with Mobile Wallet Adapter (sign-in with a wallet, check transactions
inside the wallet flow) is the next milestone. The API in this repo already powers it.
