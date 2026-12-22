# Building and publishing releases

## CI build artifacts

Every successful **Android APK** workflow run builds and uploads:

- a debug APK for development and testing;
- an unsigned release-variant APK for build verification;
- a signed release APK when the configured GitHub Actions signing secrets are available.

The distributable APK is named `Xteink-CBZ-CBR-converter-<APP_VERSION>.apk`. The unsigned variant ends in `-unsigned.apk` and cannot be installed directly.

## Signing a distributable APK

The workflow signs the release APK with the project's persistent release keystore. The keystore and credentials are stored outside the repository as GitHub Actions secrets:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

The workflow decodes the keystore into the runner's temporary directory, aligns and signs the APK with Android build tools, verifies the signature, and removes the temporary keystore file.

Never commit a keystore, signing password, private key or decoded keystore to Git.

## Versioning

The Android workflow defines the release version centrally through the job-level `APP_VERSION` and `APP_VERSION_CODE` environment variables. These values are applied to the Gradle app configuration and reused for APK names, artifact names, release tags and release notes.

Before changing a release version:

1. Update `APP_VERSION` and increment `APP_VERSION_CODE` in `.github/workflows/android.yml`.
2. Update `CHANGELOG.md` and release notes.
3. Confirm that the target tag does not already exist.
4. Run CI and verify the debug build, release build, APK signature and uploaded artifact names.
5. Test the signed APK on the target Xteink device(s).

A GitHub Release is published only for a push whose commit message starts with `release:`. The workflow currently publishes a prerelease tag named `v<APP_VERSION>`.

## Offline ONNX model

The model is stored as binary chunks under `model-parts/`. The workflow concatenates them in filename order and verifies both the exact byte size and Git blob hash before installing the model into the Android app. The `.gitattributes` rule marks these chunks as binary to prevent text normalization.
