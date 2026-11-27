# 物流码（wuliuma · 面板源码）

> 2026-10-23 (v3.4)：**Bundle Id `wuliuma`、Extension Id `wuliuma.combo`、菜单名「物流码」、部署文件夹 `wuliuma`** —— 四处已统一。
> 目录名 2026-10-22 从「条码与整理图片」改来。
> 2026-11-10 (v3.5)：整理图片新增「统一高度 / 统一宽度」互斥勾选；**参考线也参与整理**（跟随最近的图片）。
> 2026-11-10 (v3.7)：**修整理顺序** —— 原来 top 差 1pt 就被判成"不同行"，手摆的图整理完顺序会乱；改为行聚类。
> 2026-11-10 (v3.9)：**移除第三页签「测量标注」及其全部依赖**，面板回到两页签。雪糕已装回原版独立插件，
> 测量功能从「窗口 → 扩展 → 盒构·测量插件」进入，与本面板互不干扰。v3.7 的排序逻辑一字未动。
> 2026-11-10 (v4.0)：**再修整理顺序** —— 大小不一、顶部没对齐的一排仍按左→右；行判据从 top 差换成垂直中心。

**一个 CEP 包，一个面板（两个页签）** —— 前两块功能本来就同属一个 Bundle。  
v2.9 起按用户拍板合并：顶部页签切换「条码生成 / 整理图片」，不再各占一个菜单项。

| 事项        | 值                                                   |
| --------- | --------------------------------------------------- |
| Bundle Id | `wuliuma`                                           |
| 版本        | **4.0.0**                                           |
| 面板        | 菜单名「物流码」· `wuliuma.combo`                          |
| 页签 1      | 条码生成 → `jsx/barcode_generator_panel.jsx`            |
| 页签 2      | 整理图片 → `jsx/organize_images.jsx`（每行数量 / 图片间距 / 统一方向都由面板传入） |

建立时间：2026-10-10（从 AppData 部署目录原样复制，8 个文件 SHA256 全部校验一致）  
v2.9：2026-10-12（两面板合并为顶部页签）  
v3.0：2026-10-20（配色同步印前 v11.3 · 方案 A；新增一键安装/卸载脚本）  
v3.1：2026-10-21（整理图片「图片间距」改为可调：默认 5mm / 0~50 / 支持 2.5 这种小数）  
v3.2：2026-10-21（字体不再靠写死的 PostScript 名：候选表全落空时扫 `app.textFonts` 找黑体；设置后回读校验；状态行回显实际字体名）  
v3.3：2026-10-22（v3.2 的宽扫描误命中 `FZBAOHTS--GB1-0` ⇒ 收窄为"只认 FZHTJW / FZHTK"，两个都没有就不生成）
v3.4：2026-10-23（Bundle Id → `wuliuma`、Extension Id → `wuliuma.combo`、菜单名 → 「物流码」；逻辑零改动）  
v3.5：2026-11-10（整理图片：①「统一高度 / 统一宽度」互斥勾选，统一宽度时行高按该行最高那张算；②参考线也参与整理 —— 不缩放，跟随离它最近的那张图片，偏移按图片缩放比一起缩；③`moveTo` 改为返回成败，锁定对象不再让"已整理 N 张"虚高）  
v3.6~v3.8：2026-11-10（曾加第三页签并内置原生组件，累计三轮；v3.9 已整体移除，见下节）  
v3.7：2026-11-10（**整理顺序**：旧的 `Math.abs(a.top-b.top) > 1` 比较器用 1pt 当"同一行"容差，手摆的图差 2pt 就被拆行、同排靠左的反而排到后面，而且比较器不可传递；改为「纯 top 降序 → 以每行第一张为锚、按中位高度×50% 容差聚类 → 行内按 left」。复现用例见 `其他资料文件/_wuliuma-order-repro.js`）  
v3.9：2026-11-10（**移除第三页签「测量标注」**：删掉三个前端文件、内置二进制目录、两个一键脚本里的原生组件步骤，README 与测试同步清理；安装脚本回到 3 段 / 校验 7 文件。v3.7 行聚类排序、v3.5 统一尺寸与参考线逻辑一字未动）  
v4.0：2026-11-10（**整理顺序第二轮**：v3.7 用 top 差聚类 + 20mm 硬上限，遇到"大小不一、顶部没对齐的一排"会把最矮那张甩成第二行；改为按**垂直中心 cy** 判定同一行，容差上限改成相对量 `中位高×90%`。复现脚本 `其他资料文件/_wuliuma-shapes-repro.js`。⚠ 版本号从 3.9 跳到 4.0 是因为测试里钉死 `x.y` 格式、不允许 `3.10`）

## 目录结构

```
CSXS/manifest.xml                面板清单（v2.9 起只含一条 Extension）
css/panel.css                    共用样式（含 .tabbar/.tab/.pane-off/.num-row）
js/CSInterface.js                CEP 通信库
js/runner.js                     面板逻辑（共用；v2.9 起 setStatus 支持 statusId）
jsx/barcode_generator_panel.jsx  「条码生成」Illustrator 端逻辑（ZW_barcodeGeneratorRun）
jsx/organize_images.jsx          「整理图片」Illustrator 端逻辑（ZW_organizeImagesRun）
panels/panel.html                合并后的唯一界面（页签 + 两个 pane）
tests/barcode-verify.js          自检（【开发用，不随包分发】）
windows一键安装.bat               安装：复制 5 个目录到 CEP + 开 PlayerDebugMode
windows一键卸载.bat               卸载：删掉 CEP 里的扩展目录
```

## 两个 jsx 的调用形态（别写错）

| jsx                         | 入口                                 | 面板调用方式                                    |
| --------------------------- | ---------------------------------- | ----------------------------------------- |
| barcode_generator_panel.jsx | `ZW_barcodeGeneratorRun(panelCfg)` | `runZWFunction(...)`，返回 `ZW1\|数量\|失败\|文案` |
| organize_images.jsx         | `ZW_organizeImagesRun(panelCfg)`   | `runZWFunction(...)`，v2.9 起同样回协议          |

⚠ v2.9 之前 `organize_images.jsx` 是 `(function(){})()` 自执行、由 `runZWScript` 纯 `evalFile` 调用，  
**收不到任何参数**；要让「每行数量」可调就必须改成具名函数 —— 别再退回自执行写法。

## 关于测量功能（v3.9 起不在本面板）

第三页签「测量标注」及其全部依赖已在 v3.9 整体移除。测量请用原版独立插件：  
**窗口 → 扩展 → 盒构·测量插件**。它是另一个 CEP 扩展，与本面板各自独立，互不干扰。  
v3.6~v3.8 那三轮集成的源码与二进制已移入 `其他资料文件/_trash-20261110/wuliuma-measure/`（可恢复），
需要完整回退则用 `backup-barcode-panels/v3.8/`。

## 部署方法

**双击 `windows一键安装.bat`** 就行。它会：

1. 把 `CSXS` / `css` / `js` / `jsx` / `panels` 五个目录清空重铺到  
   `%APPDATA%\Adobe\CEP\extensions\wuliuma\`  
   （先删后copy —— 改名或删掉的文件不会残留在旧副本里）；
2. 逐个校验 7 个落地文件，缺一个就报 `FAILED` 并打排查提示；
3. 给 `HKCU\Software\Adobe\CSXS.9` ~ `CSXS.16` 写 `PlayerDebugMode=1`（未签名扩展必需）。  
   这一步写不进去只报 WARN、不影响文件，可右键「以管理员身份运行」重试。

⚠ **部署文件夹名 = Bundle Id = `wuliuma`**（CEP 只认 `ExtensionBundleId`，文件夹名本来可以不同，这次统一了）。
⚠ 2026-10-22 部署 folder 从 `com.zw.illustrator.panels` 改名，安装脚本会**自动删掉旧 folder**，否则菜单里会同时出现两个面板。
⚠ 2026-10-23 还改了 **Bundle Id**（`com.zw.illustrator.panels` → `wuliuma`）+ **菜单名**（→「物流码」）：
AI 已保存的工作区里那个旧面板会**变空**，重启后到「窗口 > 扩展功能 > 物流码」重新打开一次即可。
⚠ **`tests/` 与两个 `.bat` 不进扩展目录** —— 安装脚本只发那 5 个目录，别手工把整个文件夹拖进去。
⚠ 装完**重启 Illustrator**，菜单在「窗口 > 扩展功能 > 物流码」。

手工部署（不想用脚本时）：把上面 5 个目录覆盖到同一路径即可，效果等价。

## 卸载

**双击 `windows一键卸载.bat`** —— 删掉 `%APPDATA%\Adobe\CEP\extensions\wuliuma\` 整个目录  
（顺带把改名前的 `com.zw.illustrator.panels\` 也清掉）。它**不会**动原版测量插件。

⚠ 卸载**故意不还原** `PlayerDebugMode`：印前检查面板可能还装在同一台机器上，也需要这个开关。  
要彻底关掉就自己删注册表里 `HKCU\Software\Adobe\CSXS.*` 的 `PlayerDebugMode`。

## 字体（v3.3 起：只认两个名字）

条码数字**只用**这两个字体，按顺序取第一个存在的：

1. `FZHTJW--GB1-0` —— 方正黑体简体（首选）
2. `FZHTK--GBK1-0` —— 方正黑体_GBK（次选）

两个都找不到 ⇒ **不生成**，状态行标红并 alert：  
「未找到 方正黑体简体(FZHTJW--GB1-0) 或 方正黑体_GBK(FZHTK--GBK1-0)。按设置不会用其他字体代替，本次未生成。」

- 先用精确 PostScript 名取；没取到时按**族前缀** `FZHTJW` / `FZHTK` 窄扫一遍（防止后缀版本号不同，如 `FZHTJW--GBK1-0`）。
- **不会**用 `SimHei` / `MicrosoftYaHei` / `ArialMT` 或别的方正字体顶替（v3.2 的宽扫描就误命中过 `FZBAOHTS--GB1-0`，已整体废弃）。
- 生成成功后状态行回显实际字体名（`字体 FZHTJW--GB1-0。`）。
- 设置字体后还会**回读** `characterAttributes.textFont.name`，不一致会报「N 个条码的字体未生效」—— 专治"看着设了其实是衬线体"。

## 自检

```
node tests/barcode-verify.js
```

⚠ 它默认读的是**部署目录**（不是源码）。改完源码想先验再部署，得指定：

```
ZW_EXT="D:/workbuddy/包装/wuliuma" node tests/barcode-verify.js
```

反向验证（新断言必须集体 FAIL）：把 v3.8 快照复制成 staging，再用**新 tests** 覆盖进去跑 ——
这样 `SRC_DIR` 也指向旧源码，README / `.gitattributes` 那几条才会一起抓红：

```
ZW_EXT="…/其他资料文件/backup-barcode-panels/v3.9" node tests/barcode-verify.js
```

## 回退

⚠ **2026-11-10 发现：`backup-barcode-panels/` 整个目录曾一度不存在**（v3.4/v3.2/v3.1/v3.0 四份旧备份全丢，
测试里那条「备份目录存在」当时是 FAIL）。已按 v3.5 开工前的状态重建了一份，命名改成更好认的 `v3.4/`：

| 备份目录                    | 内容是                        |
| ----------------------- | -------------------------- |
| `backup-barcode-panels/v3.9/` | **v3.9 终态**（最新可用回退点 = v4.0 开工前那一刻；两页签、12 文件逐字节一致） |
| `backup-barcode-panels/v3.8/` | v3.8 终态（v3.9 开工前；含三页签与内置组件） |
| `backup-barcode-panels/v3.7/` | v3.7 终态（含行聚类排序 + 三页签） |
| `backup-barcode-panels/v3.6/` | v3.6 终态（含第三页签、旧排序） |
| `backup-barcode-panels/v3.4/` | v3.4 终态（两页签、无统一宽度/参考线） |

⚠ `v3.6/` 是**反推重建**的（v3.7 的改动只有"排序段 + 三个文件的版本串"三处，逐处反向还原），
不是当时现场拷的；校验方式：拿它当 `ZW_EXT` 跑测试，**只有 v3.7 那 7 条红、其余 271 条绿**。

⚠ 备份名 = "改它之前那一刻的版本"，不是目标版本，别按名字反推。  
回退 = 把备份目录里的文件覆盖回源码目录（或直接覆盖到 CEP 目录）→ 版本号改回对应值 → 重启 Illustrator。
