# 刷题

离线刷题程序。双击 `启动刷题程序.bat` 即可使用，不需要联网，也不需要安装运行环境。建议使用 Edge 或 Chrome。

## 题库

题目来自上级目录的三个文件：

- `信号工.docx`
- `结业考试.xlsx`
- `2026年职工政治理论和思想教育题库.xlsx`

清洗后共 **1745 道题**，其中 34 道大题（简答/综合）：

| 来源 | 单选 | 多选 | 判断 | 填空 | 大题 | 小计 |
|---|---:|---:|---:|---:|---:|---:|
| 信号工 | 847 | 0 | 416 | 0 | 0 | 1263 |
| 结业考试 | 121 | 0 | 143 | 123 | 30 | 417 |
| 政治理论 | 15 | 21 | 7 | 18 | 4 | 65 |
| **合计** | **983** | **21** | **566** | **141** | **34** | **1745** |

清洗规则：

- 34 道简答/综合题纳入“大题”：先自己作答，展开参考答案后由答题人自评判对/错；4 道有图综合题共 5 张配图已从 Excel 中提取。
- 按“题型 + 归一化题干”去重 50 道：44 道是 Word 与结业 Excel 重复，6 道是 Word 内部全角/半角括号差异。
- Word 中有 4 道题混入了 E—H 脏选项，只保留 A—D。
- 结业 Excel 中有 1 道单选题 D 选项为空，保留 A—C。
- 判断题的 Y/N 统一转换为“正确 / 错误”。
- 1 道“并联谐振电路特征”的答案存在冲突（信号工 B / 结业 A），默认保留信号工 B，并在 `data/import-report.json` 中记录。
- 选项顺序保持原样，不做随机打乱，避免答案字母错位。

## 功能

- 练习模式：单选、判断点选即判分；多选提交判分；填空检查判分。
- 搜题：首页搜索框搜题干、选项、答案，支持题库/题型筛选、关键词高亮、查看详情、单题练习和收藏。
- 大题：先自己作答，点“查看参考答案”后再点“我答对了 / 我答错了”自评；答错自动进错题本。
- 答对自动下一题：单选、判断默认开启，答对后约 220ms 自动跳题；可在设置页关闭，大题不自动跳。
- 背题模式：直接显示正确答案和 AI 解析，不判分、不记错题。
- 答题卡：查看已答/答对/答错/当前/收藏，点击跳题。
- 错题本：答错自动收录，答对后自动移出，支持筛选、搜索、单题重做和错题重做。
- 收藏：题目收藏、收藏列表、刷收藏。
- 断点续做：关闭浏览器后再次打开，首页显示“继续上次”。
- 主题：白天 / 夜间 / 护眼。
- 字号：小 / 标准 / 大 / 特大，题目和选项同步放大。
- 安装到桌面：iPhone 用 Safari 添加到主屏幕；Android 用 Chrome/Edge 安装；安装后支持离线打开。
- 数据：本地自动保存；设置页可导出 JSON 备份、导入备份、清空记录。
- 键盘：`←/→` 上一题/下一题，`A—D` 或 `1—4` 选答案，`Enter` 提交/下一题，`F` 收藏，`B` 答题卡，首页 `/` 搜题。

## 使用

1. 双击 `启动刷题程序.bat`。
2. 点“开始练习”，选择题库、题型、题量、顺序和模式。
3. 答完后点“下一题”；最后一题点“完成”查看本次结果。
4. 首页“错题本”和“收藏”可以单独重做。

首页只保留搜索框、题量、今日统计、开始练习、继续上次、错题本和收藏，没有倒计时、组卷配比和激励文案。

## 放到 GitHub Pages

可以，但必须通过 GitHub Pages 访问，不能直接点 GitHub 网页里的 `index.html`（那只会显示源码）。

1. 新建仓库，把 **本目录里的内容** 上传到仓库根目录，确保根目录有 `index.html`。
2. 仓库 `Settings → Pages → Build and deployment`：
   - Source 选 `Deploy from a branch`
   - Branch 选 `main`，目录选 `/ (root)`
3. 等 1—2 分钟，访问 `https://用户名.github.io/仓库名/`。

如果上传的是整个 `刷题` 文件夹，地址就是 `https://用户名.github.io/仓库名/刷题/`。

注意：

- 免费账号的 GitHub Pages 通常要求仓库是公开的；题库和解析会一起公开。
- 进度、错题本和收藏保存在各人浏览器的 `localStorage`，不会跟 GitHub 账号同步，换电脑或换浏览器不会自动带过去。
- 手机首次打开 Pages 需要联网；加载完成后 Service Worker 会缓存题库，之后可以离线打开。PWA 安装要求 HTTPS，GitHub Pages 满足。
- 更新代码后 Pages 需要重新构建，刷新时如果还是旧页面，用 `Ctrl+F5` 强制刷新；安装版如仍显示旧内容，关闭重开或清除站点数据。
- `启动刷题程序.bat` 只用于 Windows 本地双击，放在 GitHub Pages 上没有作用。

## 安装到桌面

安装功能需要 HTTPS 地址（GitHub Pages、Cloudflare Pages、Netlify 等），本地 `file://` 双击不会出现安装提示。

### iPhone / iPad
1. 用 **Safari** 打开部署后的地址。
2. 点底部工具栏的“分享”按钮。
3. 选择“添加到主屏幕”，再点“添加”。
4. 从桌面图标打开，首次加载完成后可离线使用。

不要在微信/QQ 内置浏览器里安装；程序会提示“在 Safari 中打开”。

### Android
1. 用 **Chrome 或 Edge** 打开地址。
2. 点右上角菜单里的“安装应用”或“添加到主屏幕”。
3. 确认安装后，从桌面图标打开。

首页右上角有“装”按钮，设置页也有“安装到桌面”入口；已安装或独立窗口打开时会自动隐藏。

## 文件结构

```text
刷题/
  index.html                 入口
  assets/app.js              页面、状态、事件
  assets/quiz-core.js        抽题、判分、填空归一化
  assets/styles.css          主题、字号、布局
  data/questions.json        题库
  data/questions.js          浏览器直接加载的题库
  data/explanations.json     AI 解析
  data/explanations.js       浏览器直接加载的 AI 解析
  data/images/                大题配图
  data/import-report.json    导入统计和异常记录
  manifest.webmanifest       PWA 安装清单
  sw.js                      PWA 离线缓存
  icons/                     PWA 图标
  tools/import_bank.py       从 Word/Excel 重新生成题库
  tools/generate_icons.py    生成 PWA 图标
  tools/make_explanation_batches.py  切分 AI 解析批次
  tools/merge_explanations.py        合并解析并补齐
  tools/validate_bank.py     题库与解析校验
  tools/test_scoring.js      判分单元测试
  tools/cdp_*.js             浏览器自动化验收脚本
  启动刷题程序.bat
  README.md
  .nojekyll                  GitHub Pages 静态站点标记
```

## 更新题库

需要 Python 3 和 `openpyxl`、`python-docx`。在本目录执行：

```powershell
python tools/import_bank.py
python tools/validate_bank.py
node tools/test_scoring.js
```

`import_bank.py` 默认读取上一级目录的三个源文件，也可以用 `--base "路径"` 指定。重新生成后刷新页面即可。

## AI 解析

`data/explanations.js` 为每道题提供一段解析，答题后展开“AI 解析”查看。解析由模型分批生成，并以题库标准答案为准；部分题目使用按答案和选项整理的要点补齐。AI 解析仅作学习参考，如发现与规范表述不一致，以题库标准答案和现行规章为准。

重新生成解析时，程序目录会临时创建 `explanations_input` 和 `explanations_output`，合并完成后可以删除：

```powershell
python tools/make_explanation_batches.py 10
# 将 explanations_input/batch-*.json 分批生成解析到 explanations_output/
python tools/merge_explanations.py
python tools/validate_bank.py
```

## 验收

- 题库 1745 题，题型/来源统计与上表一致。
- 无重复 ID、无重复题干、无空答案、无非法选项；大题参考答案和配图完整。
- 32 项判分与抽题单元测试通过。
- 浏览器验收覆盖：首页、搜题（关键词/筛选/高亮/详情/单题练习/收藏）、开始练习、单选、判断、多选、填空、大题自评、答题卡、结果、错题本、收藏、设置、主题、字号、导入、导出、220ms 自动下一题、背题模式、刷新恢复。
- PWA 验收：manifest/图标有效、Service Worker 注册成功、断网重载可打开、iOS 安装步骤正常、Android 安装入口正常。
- 桌面 1440px、手机 390px 无横向滚动。

## 说明

- 所有记录只保存在本机浏览器，不会上传网络。
- 清理浏览器站点数据会清除记录，建议定期在设置页导出备份。
- 本程序不包含模拟考试、倒计时、及格线、排名和联网功能。
