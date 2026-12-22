# Building and publishing releases

## CI build artifacts

The Android APK workflow restores the canonical Android source archive, applies the tracked patches and scripts, runs JVM unit tests, then builds debug and release APKs.

For the 0.2.0-alpha release it produces:
- Xteink-CBZ-CBR-converter-0.2.0-alpha.apk — signed, installable release APK;
- Xteink-CBZ-CBR-converter-0.2.0-alpha-unsigned.apk — unsigned verification artifact, not directly installable;
- a debug APK for development and testing.

## Signing a distributable APK

The release workflow signs the release variant with the project's persistent release keystore. The keystore itself must remain outside the repository. GitHub Actions expects these repository secrets:

- ANDROID_KEYSTORE_BASE64
- ANDROID_KEYSTORE_PASSWORD
- ANDROID_KEY_ALIAS
- ANDROID_KEY_PASSWORD

Never commit a keystore, signing password, private key or decoded keystore to Git. The workflow decodes the keystore only in the runner's temporary directory, signs and verifies the APK, then removes the temporary keystore.

## Versioning and publishing

Before a release:
1. Update versionCode and versionName in the canonical Android Gradle configuration and the workflow's release metadata.
2. Update CHANGELOG.md and the release body in .github/workflows/android.yml.
3. Run the full PR validation workflow: model integrity, unit tests, debug APK and release APK.
4. Test the signed APK on the target Xteink reader(s).
5. Merge the release PR with a commit title beginning with release:. The push workflow then publishes the configured tag and release assets.

The current 0.2.0-alpha tag is a prerelease. CI success confirms compilation and automated tests, not the visual quality of every comic page; device validation remains required.
