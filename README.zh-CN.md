# Xteink CBZ & CBR converter

[![Android build](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android.yml/badge.svg)](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android.yml)
[![Latest release](https://img.shields.io/github/v/release/SahibGerei/XTEinkTools?display_name=tag)](https://github.com/SahibGerei/XTEinkTools/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)

**语言：** [Русский](README.ru.md) | [English](README.md) | 简体中文

这是一款用于为 **Xteink 电子阅读器**准备漫画压缩包和图像的 Android 应用。它可以将 CBZ/CBR 漫画压缩包转换为设备适用的 XTC/XTCH 文件，并提供预览、页面布局调整和批量处理功能。

> 本项目是独立的社区项目，并非 Xteink 官方应用，也不隶属于或代表 Xteink。

## 功能特性

- **支持 CBZ 和 CBR：** 可从设备文件、系统文件选择器打开压缩包，也支持 Android 的“打开方式”和“分享”操作。
- **输出 XTC 和 XTCH：** 为兼容的 Xteink 阅读器生成文件。
- **Micro eReader 设备配置：** Xteink X3（528 × 792）、X4（480 × 800）、X4 Pro（480 × 800）、X4 Ultra（688 × 1144）、Boox Picco（480 × 800）、Metalio E Ink 4（480 × 800）、Metalio E Ink 4 Plus（684 × 1216）和 Eegoread A4（552 × 768）。
- **自定义分辨率：** 可设置 200 至 5000 px 的宽度和高度，数值会保存在应用设置中。
- 非 Xteink 设备配置仅用于设置输出图像尺寸，并不保证这些设备兼容 XTC/XTCH 格式。
- **预览与图像定位：** 转换前浏览漫画页面，并缩放、移动图像。
- **Panel-by-Panel：** 自动分析漫画和日漫页面，将识别出的画格拆分为独立阅读画面，并支持 LTR / RTL 阅读方向。
- **自动放大气泡和文字：** 离线 ONNX 检测器每个画格最多生成 10 个对话气泡放大视图和 3 个独立文字/SFX 放大视图（总计最多 13 个）。放大时仍保留完整画格作为暗化背景，并在原位置放大目标区域。此功能在 Panel-by-Panel 模式下默认启用。检测器只定位区域，不执行 OCR 或对白转录。
- **方向设置：** 支持竖屏或横屏输出、顺时针旋转，以及保持封面为竖屏。
- **批量转换：** 可处理多个漫画压缩包或整个文件夹，设置输出格式和转换选项，并查看处理进度。
- **自动保存：** 转换后的文件保存到 `XTEink` 子文件夹。
- **应用设置：** 支持俄语、英语和简体中文界面，以及跟随系统、浅色和深色主题。

部分转换选项取决于原始页面布局和所选阅读器配置。批量转换大量文件前，建议先检查预览效果。

## 下载与安装

1. 打开 [Releases 发布页面](https://github.com/SahibGerei/XTEinkTools/releases)。
2. 下载对应版本附带的 APK 文件。
3. 如果系统提示，请允许浏览器或文件管理器安装应用。
4. 安装并打开 **Xteink CBZ & CBR converter**。

如果 Android 提示无法安装，可能是设备上已有使用不同签名构建的旧版本。此时可能需要先卸载旧版本；请提前备份保存在应用内部的文件。

**系统要求：** Android 8.0（API 26）或更高版本。本应用面向 Xteink 电子阅读器；请在具体设备型号和固件版本上验证转换结果的兼容性。

## 使用方法

### 转换单个漫画

1. 打开应用并选择漫画转换功能。
2. 选择一个 `.cbz` 或 `.cbr` 压缩包。
3. 浏览页面图库和预览。
4. 选择输出格式及所需的页面布局选项。
5. 开始转换。生成的文件将保存到 `XTEink` 文件夹。

### Panel-by-Panel（逐格阅读）

Panel-by-Panel 会分析漫画页面，并将识别到的画格拆分为独立的阅读画面。请根据原作选择阅读方向：

- **LTR** — 从左向右，通常用于欧美漫画。
- **RTL** — 从右向左，通常用于日本漫画。

画格识别基于图像分析。对于间距不规则、图像重叠、无边框画格或复杂布局的页面，可能需要人工检查。

### 批量转换

在批量转换模式中，可以选择多个 CBZ/CBR 文件，或选择包含漫画的文件夹。设置输出格式和转换参数，选择目标文件夹，然后启动任务队列。文件将按顺序处理。停止任务后，队列中的下一个文件不会开始；当前正在进行的转换可能会先完成。

## 从源代码构建

Android 项目源代码保存在 `project-source.tar.gz` 压缩包中。GitHub Actions 工作流会还原源代码、应用维护的补丁并构建 APK。

### 环境要求

- JDK 17
- Android SDK：platform 36 和 build-tools 36.0.0
- Gradle 8.13

### 使用 GitHub Actions 构建

1. Fork 或克隆本仓库。
2. 打开 **Actions → Android APK**。
3. 手动运行工作流，或向 `main` 分支推送提交。
4. 工作流完成后，在对应运行记录的 **Artifacts** 区域下载 APK 和源代码快照。

工作流会构建用于测试的 debug APK，以及 release 构建变体 APK。若未配置发布签名，release 构建产物将是**未签名**的；该文件用于验证构建流程，正式分发前必须进行签名。详情请参阅 [RELEASING.md](RELEASING.md)。

### 本地构建

工作流会还原并修补源代码压缩包。若要在本地复现 CI 构建：

```bash
tar -xzf project-source.tar.gz -C /tmp
cp -a /tmp/XTEinkTools/. .
git apply patches/cbr-support.patch
git apply patches/open-intent.patch
# 应用 .github/workflows/android.yml 中列出的其余转换步骤
gradle --no-daemon :app:assembleDebug
```

如需准确且最新的构建步骤，请使用工作流；其中包含完整的补丁和源代码转换列表。

## 项目结构

- `project-source.tar.gz` — 用作构建基础的 Android 项目源代码快照。
- `patches/` — 维护中的源代码补丁。
- `scripts/` — CI 使用的确定性源代码转换脚本。
- `.github/workflows/android.yml` — Android 自动构建流程。
- `RELEASING.md` — 发布和 APK 签名说明。
- `CHANGELOG.md` — 项目重要变更记录。

## 致谢

本 Android 应用基于 **[srokl](https://github.com/srokl)** 的原始工作：

- **[cbz2xtc](https://github.com/srokl/cbz2xtc)** — 原始 XTC/XTCH 转换项目，也是本移植项目的基础。

衷心感谢 srokl 创建并分享了原始项目。本 Android 版本在保留上游项目署名的同时，增加了原生移动端操作流程、预览、设备配置、批量转换及其他界面功能。

原始项目采用 MIT 许可证发布。请参阅 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。

## 参与贡献

欢迎提交错误报告、可复现的示例和 Pull Request。创建 issue 时，请尽量提供以下信息：

- 阅读器型号和固件版本（如相关）；
- Android 版本和应用版本；
- 输入压缩包类型（CBZ 或 CBR）；
- 选择的输出格式及转换选项；
- 预期结果与实际结果的简要说明。

请勿上传受版权保护的漫画文件。通常，一个自行制作的小型测试压缩包或页面布局说明就足以帮助排查问题。

更多信息请参阅 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

来自上游项目的转换代码由原作者根据 MIT 许可证提供。本仓库包含并改编了相关工作；重新分发时请保留版权和许可证声明。请参阅 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。
