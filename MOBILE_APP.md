# Publish PlexShield to the Solana dApp Store

PlexShield is a Progressive Web App (tab bar, offline shell, share-to-check, home-screen shortcuts).
Checked against docs.solanamobile.com in December 2026. Rules change, so re-read the docs before you submit.

## Before you start
- [x] Terms of Service and Privacy Policy on public HTTPS pages: /terms.html and /privacy.html (fill in the contact email and country, and have a lawyer review them).
- [ ] A Publisher Portal account at publish.solanamobile.com. Publishing as an individual needs KYC; as a company, KYB. You cannot add an app until you are approved, so do this first.
- [ ] A NEW wallet used only for publishing, holding a little SOL. Keep it safe: you need it for every future update.
- [ ] A signed RELEASE APK (the dApp Store takes APK files, not AAB, and debug builds are rejected). Use a signing key that is different from any Google Play key. Keep the key and its password forever.
- [ ] Listing assets: icon, screenshots, short and long descriptions (see the Listing Page Guidelines).

## Make the APK from this web app
Solana Mobile's current recommendation for web apps is their **WebView shell** (`webshell init`, then `webshell build`).
Follow https://docs.solanamobile.com/recipes/general/publishing-a-web-app
Why: newer browsers restrict local network access in a way that can break Mobile Wallet Adapter connections inside
Trusted Web Activity wrappers (for example PWABuilder / Bubblewrap APKs). PlexShield does not connect a wallet today,
so a TWA would work now, but the web shell is the safer choice once you add wallet features.

## Submit
Upload the APK in the Publisher Portal (or use the dapp-store CLI), approve each wallet signing request, and wait
for review. Updates are minted as new release NFTs.

## Next: native app
A fully native app with Mobile Wallet Adapter (check transactions inside the wallet flow) is the next milestone.
