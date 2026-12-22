# Building and publishing releases

## CI artifacts

Every successful **Android APK** workflow run produces:

- a debug APK for development and testing;
- a signed release APK when all four signing secrets are configured;
- an unsigned release APK for build verification only;
- a SHA-256 checksum manifest for the release APK files;
- a restored source snapshot for maintenance.

The signed APK is named `Xteink-CBZ-CBR-converter-0.2.0.apk`. The unsigned APK is named `Xteink-CBZ-CBR-converter-0.2.0-unsigned.apk` and is not installable as a normal update.

## Signing

The workflow uses the project's persistent release keystore through these GitHub Actions secrets:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Never commit the keystore, passwords, private key or decoded keystore to Git. Keep a secure offline backup of the keystore; losing it prevents signing updates with the same application identity.

## Stable 0.2.0 release procedure

1. Confirm all CI unit tests and APK build/signing steps pass on the release branch.
2. Install the signed APK on supported Android test devices and verify upgrade installation from the previous signed build.
3. Test CBZ and CBR conversion, XTC and XTCH output, batch processing, preview/zoom, panel detection and ONNX text zooms.
4. Verify generated files on the target Xteink reader models and firmware.
5. Update `CHANGELOG.md` and release notes.
6. Create and push the `v0.2.0` tag from the approved release commit.
7. Confirm the GitHub Release contains the signed APK and SHA256SUMS.txt checksum manifest.

The workflow publishes a non-prerelease GitHub Release only for pushed version tags matching `v*`. Ordinary branch builds do not publish a release.

## Versioning

The stable 0.2.0 build uses `versionName = "0.2.0"` and `versionCode = 4`, so it can upgrade an installed 0.2.0-alpha build with versionCode 3. Never reuse or decrease Android versionCode for a distributed update.

## Manual verification remains mandatory

CI verifies source transformations, unit tests, compilation and APK signing. It does not prove panel-detection quality across the comic corpus, ONNX inference performance on real devices, or compatibility with every Xteink firmware. Do not publish until those checks are completed.
