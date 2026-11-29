# Building and publishing releases

## CI build artifacts

Every successful run of the **Android APK** workflow builds:

- a debug APK for development/testing;
- an unsigned release-variant APK produced by Gradle's `assembleRelease`.

The unsigned file is named `Xteink-CBZ-CBR-converter-0.1.0-alpha-unsigned.apk`. It verifies that the release variant compiles, but it is not suitable for end-user installation until signed.

## Signing a distributable APK

A distributable Android APK should be signed with a project-owned release keystore. Keep the keystore and passwords outside the repository. For GitHub Actions, store the keystore (Base64 encoded) and its passwords/alias as GitHub Actions secrets, then add a dedicated signing step using Android build tools or Gradle signing configuration.

Never commit a keystore, signing password, private key or decoded keystore to Git.

## Versioning

Before publishing a public release:

1. Update `versionCode` and `versionName` in the Android app Gradle configuration.
2. Update `CHANGELOG.md`.
3. Build and test the signed APK on the target reader(s).
4. Create a version tag (for example, `v0.1.0-alpha`) and publish release notes.
5. Attach the signed APK and provide its SHA-256 checksum.

## Current limitation

The repository does not currently contain a release keystore or signing secrets. CI therefore creates an **unsigned** release APK artifact and does not publish an installable signed APK automatically.
