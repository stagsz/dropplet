# ProcessKit (iOS via Capacitor)

Process engineering screening calculators: line sizing, pump hydraulics/NPSH,
vertical and horizontal separators, tank sizing, gas density, wet scrubber.

- Web app: `www/index.html` (single file, offline, no network calls)
- Native shell: Capacitor 7, iOS project in `ios/App`
- Native plugins: Share (summary + CSV via share sheet), Filesystem (CSV temp file), Status Bar
- Bundle ID: `com.processkit.app` (change in `capacitor.config.json` and Xcode before first upload)

## Build on a Mac

Requires Xcode 16+, CocoaPods (`brew install cocoapods`), Node 20+, and an Apple Developer account.

```bash
cd apps/process-toolbox
npm install
npx cap sync ios        # copies www/ into the app and runs pod install
npx cap open ios        # opens App.xcworkspace in Xcode
```

In Xcode:
1. Target **App** > Signing & Capabilities: choose your Team, confirm the bundle ID.
2. General: set Version (1.0.0) and Build (1). Deployment target iOS 14+.
3. Run on a simulator or device and test every calculator plus both export buttons.
4. Product > Archive > Distribute App > App Store Connect > Upload.

After any change to `www/`, run `npx cap sync ios` again.

## App Store Connect checklist

- Create the app record with the same bundle ID.
- Screenshots: 6.9" (1320 x 2868) and 6.5" (1284 x 2778) iPhone. iPad screenshots are only needed if iPad stays enabled.
- Privacy: the app collects no data. Answer "Data Not Collected" and give a privacy policy URL (required even then).
- Export compliance is preset: `ITSAppUsesNonExemptEncryption = false` in Info.plist.
- Category: Productivity or Utilities. Age rating 4+.
- Review risk, guideline 4.2 (minimum functionality): reviewers reject thin web wrappers. Mitigations already in place: fully offline, native share sheet, native CSV export. Stating this in the review notes helps. Adding PDF export or saved projects would strengthen it further.

## Icons and splash

The source art is in `assets/` (`icon.svg` rendered to `icon-only.png`, `splash.png`, `splash-dark.png`). To regenerate:

```bash
npm run icons
```
