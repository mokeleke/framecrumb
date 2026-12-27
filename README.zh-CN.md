
# Framecrumb

**把已有录屏变成能逐步点击的操作指南。** 导入视频、截图或 Playwright 跟踪文件，挑出关键步骤、遮住隐私，导出一个离线 HTML。对方打开就能跟着操作。

[**打开中文版**](https://mokeleke.github.io/framecrumb/?lang=zh) · [用 10 秒录屏试试](https://mokeleke.github.io/framecrumb/?lang=zh&demo=recording) · [下载离线版](https://github.com/mokeleke/framecrumb/releases/latest/download/Framecrumb.html) · [English](README.md)

[![从一段任务清单录屏中提取五步，添加点击点，批量遮挡项目名，再预览导出的指南](docs/assets/walkthrough.gif)](https://mokeleke.github.io/framecrumb/?lang=zh&demo=recording)

**[对照原片和五步指南](https://mokeleke.github.io/framecrumb/learn/zh.html)** · **[用一个 SVG 分享动图和截图](https://mokeleke.github.io/framecrumb/readme-svg/zh.html)** · **[把两张截图做成自动放大的动图](https://mokeleke.github.io/framecrumb/zoom/zh.html)**

*动图取自实际界面，突出显示了鼠标并缩短了等待时间。可以[下载原始示例录屏和中文字幕](examples/recording/)。*

**[看测试怎样给自己写教程](https://mokeleke.github.io/framecrumb/playwright/zh.html#capture)**。这条 [Playwright 测试](examples/capture/walkthrough.mjs) 检查下载的动图是否在 1 MB 以内，同时生成一份[能跟着点击的六步导出指南](https://mokeleke.github.io/framecrumb/playwright/export.zh.html)。

## 没有录屏也能试

1. 打开[内置录屏](https://mokeleke.github.io/framecrumb/?lang=zh&demo=recording)，点「提取步骤」。浏览器会实际分析视频，操作说明来自随附的中文字幕。
2. 选「点击点」，在画面上标出下一步要点的位置。用「遮挡」框住左上角项目名，可以一次应用到全部步骤。
3. 点「预览」检查，下载 HTML。断开网络再打开这个文件，仍可以逐步点击、滑动翻页、放大截图或打印为 PDF。

已有录屏可以直接拖进来，也可以粘贴截图、用支持的浏览器录制屏幕，或导入包含截图的 [Playwright trace.zip](docs/traces.md)。内置录屏不录音。

已经写好操作步骤？[试试把清单配到四张截图上](https://mokeleke.github.io/framecrumb/?lang=zh&demo=outline)。在编辑器里选择 **粘贴清单**，每行写一条说明，核对预览后一起填入。默认跳过已有说明的步骤。

也可以用键盘操作。离开文本框后，依次按 **R** 和 **回车** 添加遮挡，用方向键移动，按住 **Ctrl** 再按方向键调整大小。按 **?** 查看快捷键。

## 同一份指南可以导出什么

| 用途 | 导出格式 | 成品示例 |
| --- | --- | --- |
| 教同事完成一个操作 | 带点击点的单文件 HTML | [跟着交互教程操作](https://mokeleke.github.io/framecrumb/examples/first-guide.zh.html) |
| 交给同事继续修改 | Word 文档，可改标题和说明，截图嵌入文档 | [翻看四步示例](https://mokeleke.github.io/framecrumb/word/zh.html) · [下载 .docx](https://mokeleke.github.io/framecrumb/word/checklist.zh.docx) |
| 维护项目文档 | Markdown 和编号 PNG 截图 | [直接看 README](examples/playwright/README.md) · [下载 ZIP](https://mokeleke.github.io/framecrumb/examples/postcard.zip) |
| 在 README 里复用动图和单步截图 | 一个 SVG 文件。用 `demo.svg#step-2` 引用第二步截图 | [试用 SVG 导出](https://mokeleke.github.io/framecrumb/?lang=zh&demo=svg) · [在 GitHub 查看效果](examples/motion/) |
| 在项目首页展示功能 | 可放大点击位置或变化区域、限制体积的 GIF，附 Markdown 引用 | [编辑测试样例](https://mokeleke.github.io/framecrumb/?lang=zh&demo=trace) · [看动图](https://mokeleke.github.io/framecrumb/playwright/demo.zh.gif) |
| 给开发者或编程助手说明问题 | 最多 6 个带时间的画面，局部变化可放大，附 Markdown 报告 | [找出两处闪烁](https://mokeleke.github.io/framecrumb/find-flash/zh.html) · [检查指定时间](https://mokeleke.github.io/framecrumb/bug-report/zh.html) |
| 分享完整操作流程 | 一张按顺序排好的 PNG 长图 | [看长图](https://mokeleke.github.io/framecrumb/examples/steps.png) |
| 在 PR 里说明界面改了哪里 | 新旧对照 PNG 或无脚本的 HTML 报告 | [同步放大两侧变化](https://mokeleke.github.io/framecrumb/pull-request/zh.html) · [PR #1 的实际报告](https://mokeleke.github.io/framecrumb/pull-request/at-720px.html) · [附上报告](docs/pr-artifacts.md) |

关闭页面前，记得保存 **`.crumb` 可编辑项目**。项目文件保留选中的截图、文字和标记，遮挡会永久写入图片。如果还要补帧，请另存原始录屏。

## 问题一闪而过，来不及截图怎么办？

先[看一遍 5.7 秒的聊天录屏](https://mokeleke.github.io/framecrumb/find-flash/zh.html)。你注意到消息底下的 **Sent** 短暂变成 **Failed**，随后又恢复了吗？

1. [在编辑器中打开录屏](https://mokeleke.github.io/framecrumb/?lang=zh&demo=flash)，点**自动查找闪烁**。不用事先知道发生在第几秒。
2. 选择 **3.1 秒**附近的结果，核对三个画面中同一位置的放大图，遮挡隐私信息。
3. 点**复制图片**，把 PNG 粘贴到 Issue 或编程助手的对话框。无法粘贴时，可以下载 PNG 作为附件。

<a href="https://mokeleke.github.io/framecrumb/?lang=zh&amp;demo=flash"><img src="docs/assets/paste.zh.gif" width="720" alt="扫描录屏，放大核对已发送、失败和恢复为已发送的三个画面，再把图片粘贴到本地草稿。"></a>

[这段 Playwright 测试](examples/flash/#check-a-real-image-paste)记录了上面的六步操作，还逐像素对比了粘贴和下载的图片。最后一屏是本地草稿，没有发送。

想把变化做成动图？在报告里点**预览 GIF**，三个画面会对准同一处放大，方便[反复看清发送状态](https://mokeleke.github.io/framecrumb/zoom/zh.html)。不需要录制鼠标轨迹。

**已经知道大致时间？** 打开[开关自动复位的录屏](https://mokeleke.github.io/framecrumb/?lang=zh&demo=moment)，点**提取变化画面**。[查看静态对照图](docs/assets/moment.zh.png) · [如果录屏没拍到操作前的画面呢？](https://mokeleke.github.io/framecrumb/playwright-video/zh.html)

```sh
framecrumb inbox.webm --find-flash --strip evidence.png --write-config times.json --locale zh
framecrumb inbox.webm --find-flash --zoom-changes --max-gif-mb 1 -o status.gif
framecrumb bug.webm --moment 1.25 --strip frames.png --locale zh
```

第一条命令可以使用[聊天录屏](examples/flash/inbox.webm)。第二条命令中的 `1.25` 是录屏里的秒数。图片标注的是采样位置，故障的准确持续时间还要结合原片判断。[安装命令行工具](docs/install-cli.md) · [自己复现这个例子](examples/moment/)

## 在 Playwright 测试里指定要记录的画面

测试跑得太快，跟踪文件里少了一步？从 `framecrumb/playwright` 导入 `createGuide`，在测试中点击前和结果出现后各截一张图。指定控件后，截图上就有对应的点击位置。

```ts
const tour = createGuide(page, { title: '完成任务' })
await tour.capture('勾选这项任务', { target: task })
await task.click()
await expect(task).toBeChecked()
await tour.capture('确认完成状态')
await tour.save(testInfo.outputPath('tour.crumb'))
```

[从 GitHub 安装](docs/install-cli.md#install-from-a-github-release) · [完整测试代码](tests/readme-tour.spec.ts) · [安装、遮挡字段和生成动图](examples/capture/) · [直接导入已有的跟踪文件](docs/traces.md)

## 界面改版后，复用旧教程

手里只有两张截图？打开**[对比画面](https://mokeleke.github.io/framecrumb/?lang=zh&demo=compare)**，把新旧截图分别拖到两侧，就能看到哪些地方变了。保存 PNG 可以直接贴到 PR，也可以把整份 HTML 报告发给同事。对方断网、禁用 JavaScript 都能读。[用清单截图试一遍](examples/compare/)

打开旧项目，点「更新截图」，再选择新录屏、跟踪文件或一组新截图。对照新旧画面，决定替换哪几步。原标题、说明和标记会跟着保留。匹配不准时，可以自己另选画面。详见[匹配规则](docs/refresh.md)。

[![新清单多了添加按钮和到期提醒，编辑器标出差异，并在采用新图后保留了原有说明](docs/assets/refresh.png)](docs/refresh.md)

*新版清单新增了按钮和到期提醒。选好替换画面后，点「预览对照报告」就能让同事先看改动。这里只替换第 2 步的截图，说明和点击位置都保留了。实际改版如果移动了控件，需要调整点击点并复核遮挡。*

如果流程已有自动化测试，可以在编辑器里选「导出 → 命令行配置」，得到只含文案、步骤选择和标记位置的 JSON。以后重新跑测试，就能用新的 trace 和这份配置生成文档。

```sh
git clone https://github.com/mokeleke/framecrumb.git
cd framecrumb
npm ci
npx playwright install chromium
node examples/playwright/run.mjs --verify
```

最后一条命令会录制两次本地任务清单，检查两份文档是否一致。在同一目录运行下面这条命令，就能用[仓库自带的测试样例](examples/playwright/)生成同一段 8.8 秒中文演示的 GIF 和 SVG。

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --config examples/playwright/steps.zh.json --locale zh --zoom --width 800 --no-timestamps -o demo.gif -o demo.svg
```

放大演示的 SVG 每步只保存一张图，由浏览器完成缩放和平移。可以[对比两种格式的实际体积](https://mokeleke.github.io/framecrumb/readme-svg/zh.html)，也可以[复制 README 引用](examples/motion/#embed-the-result)，为开启“减少动态效果”的读者显示静态图。只切换步骤时，GIF 可能更小。

使用自己的素材时，可以参考下面的命令。

```sh
node bin/framecrumb.mjs trace.zip --locale zh --no-timestamps --write-config guide.json -o tour.html -o guide.md
node bin/framecrumb.mjs trace.zip --locale zh --config guide.json --no-timestamps --check -o guide.md --report changes.html
node bin/framecrumb.mjs recording.webm --locale zh --detail more -o steps.png
```

第一条命令会生成文档基线和 JSON 模板。第二条命令检查 Markdown 与配图是否有变动。发现文档过期时，命令会返回失败，保留原文档并另外生成[对照报告](docs/review.md)。每次检查请用新的报告文件名。

[安装命令行工具](docs/install-cli.md) · [命令行用法](docs/cli.md) · [GitHub Action](docs/action.md) · [给编程助手的技能](docs/agents.md) · [可运行示例](examples/playwright/)

## 隐私和实际限制

- 下载 [Framecrumb.html](https://github.com/mokeleke/framecrumb/releases/latest/download/Framecrumb.html) 后可直接在本机打开。代码和字体都在文件中，无需账号、浏览器插件、模型或 API 密钥，没有访问统计脚本。
- **分享前请逐一核对。** 遮挡按位置生效，字段移动后可能露出内容。文字和字幕需要单独检查。请不要把原始跟踪文件或私人录屏发到公开 Issue。[文件处理说明](docs/privacy.md)
- [选帧](docs/detection.md)主要看画面变化和停顿，可能漏掉一闪而过的菜单。可以用「选帧」手动补充。普通视频的点击建议是估算值，Playwright 跟踪文件可以提供实际操作坐标。
- 部分 Firefox 录制的 VP8 WebM 在浏览器里无法连续播放时，仍能用时间条逐帧查看。可以下载[无声测试录屏](tests/fixtures/firefox-vp8.webm)试一下，依次会看到白底、红色矩形、白底和蓝屏。
- 视频能否播放和定位取决于浏览器解码能力。建议使用可拖动进度条的 WebM 或 H.264 MP4。每份指南最多 48 步，视频首次扫描最多取 24 步。
- 支持按时间匹配 [SRT 和 VTT 字幕](docs/captions.md)。没有语音转写。长说明建议用 HTML 或 Markdown 保留全文。

## 本地开发

需要 Node.js 22.19 或更新版本。安装依赖后，`npm run dev` 启动[本地编辑器](http://127.0.0.1:4265)，`npm run build` 生成 `dist/index.html`。按上面的方法安装 Chromium 后，运行 `npm run check` 检查类型并执行单元和浏览器测试。

[更新记录](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md) · [反馈问题](https://github.com/mokeleke/framecrumb/issues/new/choose) · [MIT 许可证](LICENSE)
