# Building and publishing releases

## Current CI artifacts

The **Android AI Studio branch** workflow builds and uploads two APK artifacts on a successful run:

- `XTEinkTools-debug-apk` — debug APK for development and testing.
- `XTEinkTools-release-unsigned-apk` — unsigned release-variant APK for build verification.

The release-variant APK is currently produced by Gradle's `:app:assembleRelease` task as `app-release-unsigned.apk`. It is **not signed** and should not be presented as a distributable, installable release.

The workflow does not currently sign APKs or publish GitHub Releases automatically.

## Signing a distributable APK

Before distributing an APK, configure a project-owned release keystore and a secure signing process. Keep the keystore and passwords outside the repository. For GitHub Actions, store the keystore (Base64 encoded) and its credentials as repository or environment secrets, then add a dedicated signing step using Android build tools or Gradle signing configuration.

Never commit a keystore, signing password, private key or decoded keystore to Git.

After signing, verify the APK signature with Android build tools and publish its SHA-256 checksum alongside the APK. Do not label an unsigned artifact as a signed release.

## Versioning

The current Android app version is defined in `app/build.gradle.kts`:

- `versionCode`
- `versionName`

Before publishing a public release:

1. Increment `versionCode` and update `versionName` in `app/build.gradle.kts`.
2. Update `CHANGELOG.md` and the release notes.
3. Run the **Android AI Studio branch** workflow.
4. Verify the unit-test result, debug build and release build.
5. Sign the release APK and verify its signature.
6. Test the signed APK on the target Xteink device(s).
7. Create a version tag and publish the GitHub Release with the signed APK and its SHA-256 checksum.

Do not assume that a successful CI build automatically creates a GitHub Release; the current workflow only uploads build artifacts.

## Offline ONNX model

The bubble/text detector model is stored directly in the Android app at:

```
app/src/main/assets/models/detector-v4-s_int8.onnx
```

The CI workflow verifies the model's expected byte size and SHA-256 before running tests and building the APK. Keep the model binary intact when updating it, and update the workflow's integrity checks only when intentionally replacing the model with a verified new version.
