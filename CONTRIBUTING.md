# Contributing

Thanks for your interest in improving Xteink CBZ & CBR converter.

## Before submitting an issue

Please include the app version, Android version, reader model/firmware, source archive type, conversion settings and a concise reproduction sequence. For visual conversion bugs, a small self-created sample is ideal.

Do not upload or redistribute copyrighted comic content.

## Pull requests

1. Keep changes focused and explain the user-visible effect.
2. Update documentation when behavior or supported options change.
3. Verify that the GitHub Actions **Android APK** workflow completes successfully.
4. Include device testing details when changing XTC/XTCH encoding or reader-specific behavior.

The Android project is restored from `project-source.tar.gz` and transformed by scripts and patches during CI. If you change build behavior, update the corresponding patch/script and workflow in the same pull request. Avoid editing only the generated source snapshot unless the build process is updated too.
