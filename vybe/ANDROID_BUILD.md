# Android build guide

## Requirements

- Node.js 22 or newer
- Android Studio with the Android SDK and Java 21
- Supabase project URL and the public anon key (never use the service-role key in the app)

## Build locally

From the `vybe` directory, create a local `.env` containing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then run:

```powershell
npm ci
npm run build
if (-not (Test-Path .\android)) { npx cap add android }
npx cap sync android
Push-Location .\android
.\gradlew.bat assembleDebug
Pop-Location
```

The debug APK is written to `android\app\build\outputs\apk\debug\app-debug.apk`.
Open the native project in Android Studio with `npx cap open android` to run it on a device or emulator.

For a Play Store build, choose **Build > Generate Signed Bundle / APK** in Android Studio and sign with your release keystore. Keep the keystore and its passwords out of the repository.

## GitHub Actions

The **Android debug APK** workflow can be run manually from the Actions tab. Add the repository Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; the resulting APK is attached to the workflow run as an artifact.

The **Android release APK** workflow runs manually or for a `v*` tag. In addition to the two Supabase secrets, configure `ANDROID_KEYSTORE_BASE64` (base64-encoded keystore), `ANDROID_KEY_ALIAS`, `ANDROID_KEYSTORE_PASSWORD`, and `ANDROID_KEY_PASSWORD`. The workflow signs and verifies the APK before publishing it as an artifact. Never commit signing material or passwords.

The Capacitor application ID is `com.vybe.social`. Change it in `capacitor.config.ts` before publishing if a different permanent Play Store identity is required.
