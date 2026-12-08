# 插件（chajian · 面板源码）

> 2026-10-23 (v3.4)：**Bundle Id `wuliuma`、Extension Id `wuliuma.combo`、菜单名「物流码」、部署文件夹 `wuliuma`** —— 四处已统一。
> 目录名 2026-10-22 从「条码与整理图片」改来。
> 2026-11-10 (v3.5)：整理图片新增「统一高度 / 统一宽度」互斥勾选；**参考线也参与整理**（跟随最近的图片）。
> 2026-11-10 (v3.7)：**修整理顺序** —— 原来 top 差 1pt 就被判成"不同行"，手摆的图整理完顺序会乱；改为行聚类。
> 2026-11-10 (v3.9)：**移除第三页签「测量标注」及其全部依赖**，面板回到两页签。雪糕已装回原版独立插件，
> 测量功能从「窗口 → 扩展 → 盒构·测量插件」进入，与本面板互不干扰。v3.7 的排序逻辑一字未动。
> 2026-11-10 (v4.0)：**再修整理顺序** —— 大小不一、顶部没对齐的一排仍按左→右；行判据从 top 差换成垂直中心。
> 2026-12-02 (v4.1)：第一页签「条码生成」改名「物流码」；新增第二页签「条码」（EAN/UPC/Code 制式，来自 `条码/条码.jsx` 明文版），整理图片顺延为第三页签。  
> 2026-12-02 (v4.2)：条码页代码区改成多行 textarea，一次生成多个；去掉宽度比例；点生成时逐行校验，错误弹窗提示。  
> 2026-12-02 (v4.3)：**页签从顶部横排改到左侧竖栏**；物流码 / 条码两页正文 +2 号；条码页「类型」移到「高度」正上方。  
> 2026-12-02 (v4.4)：**左侧栏改浅灰底、选中项黑底白字**，撤掉右分隔线让选中黑块与右侧黑底连成一片。  
> 2026-12-02 (v4.5)：浅灰侧栏太显眼 ⇒ 未选中改**深灰底 + 浅灰字**，选中仍是黑底白字，与右栏相连不变。  
> 2026-12-02 (v4.6)：深灰侧栏底色再暗一档 `#2a2a2a` → `#1f1f21`，其余配色不动。  
> 2026-12-02 (v4.7)：**方案 A 文字统一** —— 三页状态行初值与位置一致、物流码补代码框标签、按钮改名「生成物流码」。  
> 2026-12-02 (v4.8)：**方案 B+C** —— 三页数字控件同构、两个条码页补规则说明、三页正文统一 14px（按钮 15px，辅助说明仍小一档）。  
> 2026-12-02 (v4.9)：左侧页签取消加粗（`font-weight` 600 → 400），配色与几何不动。  
> 2026-12-02 (v5.0)：物流码页「代码」标签字号补齐 14px（原 12px，与条码页不一致）；按雪糕要求删掉两页的规则说明灰字。  
> 2026-12-02 (v5.1)：三个数字输入框等宽 —— 标签列 76px 提为全局规则，单位固定 32px。  
> 2026-12-02 (v5.2)：输入框 / 下拉 / textarea **去填充改纯黑，只留 1px 描边**；单位文字居中；复选框行间距统一；物流码运行文案改「物流码」。  
> 2026-12-02 (v5.3)：**条码页连点续排** —— 生成前扫图层已有 `Barcode_` 组取最低点往下接，不再覆盖；累计数字按页签分开计。  
> 2026-12-02 (v5.4)：**状态行版式** —— 累计接在第一行尾，「字体 …」单独换行。
> 2026-12-03 (v5.5)：**整理图片「统一高度 / 统一宽度」改单选框** —— 原来两个复选框互推，现在同组 `name="uniMode"` 的 radio，互斥交给浏览器。
> 2026-12-04 (v5.6)：**统一方向改分段控件** —— 照印前检查 v12.55：1px 描边的小方框 + 格间竖线，选中整格 `#eeeeee` 底 / `#111` 字。
> 2026-12-08 (v5.7)：**新增第四页签「换位置」** —— 选中两个对象按 9 宫格参考点互换位置，可只换 X / 只换 Y，可连带换图层顺序。
> 2026-12-08 (v5.8)：**新增第五页签「扩展」** —— 对象 → 扩展（只扩填充 + 描边），照印前 v12.75：生成临时动作走 `ai_plugin_expand`，先干跑数个数、确认后才扩。
> 2026-12-08：**整体改名** —— 源码文件夹 `wuliuma` → `chajian`，BundleId / Extension Id → `chajian(.combo)`，菜单名 →「插件」，CEP 部署目录 → `extensions\chajian`，GitHub 仓库 → `chajian`。  
> 2026-12-08 (v5.9)：**换位置加「尺寸匹配」+「基准」** —— 参考 Gemini 的「换版权」方案：先把另一个对象等比缩放（同宽 / 同高 / 等比不超出），**缩放后重取边界**再换位；基准可选「第一个」或「按 X 自动判左侧」。

**一个 CEP 包，一个面板（五个页签）** —— 前两块功能本来就同属一个 Bundle。  
v2.9 起按用户拍板合并，v4.3 起由**左侧竖栏**切换「物流码 / 条码 / 整理图片」，v5.7 加「换位置」、v5.8 加「扩展」，v5.9 给换位置补「尺寸匹配」。

| 事项        | 值                                                   |
| --------- | --------------------------------------------------- |
| Bundle Id | `chajian`                                           |
| 版本        | **5.9.0**                                           |
| 面板        | 菜单名「插件」· `chajian.combo`                          |
| 页签 1      | 物流码 → `jsx/barcode_generator_panel.jsx`（原「条码生成」） |
| 页签 2      | 条码 → `jsx/barcode_ean_panel.jsx`（多行代码一次生成多个；EAN-13 / EAN-8 / UPC-A / Code 128 / Code 39 / ITF-14） |
| 页签 3      | 整理图片 → `jsx/organize_images.jsx`（每行数量 / 图片间距 / 统一方向都由面板传入） |
| 页签 4      | 换位置 → `jsx/swap_objects_panel.jsx`（选中两个对象互换位置；v5.7 新增，逻辑源自 SwapObjects.jsx v0.2 / MIT；v5.9 加尺寸匹配 + 基准） |
| 页签 5      | 扩展 → `jsx/expand_paths_panel.jsx`（对象 → 扩展，只扩填充 + 描边；v5.8 新增，做法照印前 v12.75） |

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
v4.1：2026-12-02（**第一页签改名「物流码」+ 新增第二页签「条码」**：把 `D:\workbuddy\包装\条码\条码.jsx` 的明文 EAN/UPC/Code 生成逻辑接进 CEP 面板；UI 沿用深色面板样式，新增「文字转曲」勾选框；整理图片顺延到第三页签。新 jsx 入口 `ZW_barcodeEanRun(panelCfg)`，同样走 `ZW1|数量|失败|文案` 协议）  
v4.2：2026-12-02（**条码页改多行 + 去宽度比例 + 自动校验**：代码区改成和物流码一样的 textarea，每行一个，一次生成多个并纵向排开；宽度比例输入去掉，Code 39 / ITF 固定按 3 生成；点生成时逐行校验，任一行不合法就弹窗「代码不对：第 N 行…」，整批不生成；12/7/11 位仍自动补校验位并回写）  
v4.3：2026-12-02（**左侧竖栏 + 字号 + 字段顺序**：`.wrap` 改左右两栏，`.tabbar` 用 `<aside>` 固定 68px 竖排、分隔线由下边框改右边框、选中态由 2px 下划线改右边框，三个 pane 收进 `.panes`；物流码 / 条码两页正文 12→14px、主按钮 13→15px，整理图片页保持 12px；条码页「类型」从代码上方移到「高度」正上方。只动 HTML/CSS 与版本号，三个 jsx 与 `ZW1|` 协议未动）  
v4.4：2026-12-02（**浅色侧栏 + 黑色选中 + 与右栏相连**：`.tabbar` 改浅灰 `#d9d9d9` 底、上下 10px 留白，未选中字 `#333`、版本号 `#666`，hover `#c4c4c4`；`.tab.is-on` 改黑底 `#000` + 白字 `#e6e6e6`，选中线和 `.tabbar` 右边框全撤；`.wrap` 的 gap / padding 清零，内边距挪到 `.panes`，让选中黑块与右侧黑底无缝相接。仅 CSS + 版本号，三个 jsx 与 `ZW1|` 协议未动）  
v4.5：2026-12-02（**弱化左侧栏**：浅灰 `#d9d9d9` → 深灰 `#2a2a2a`，未选中字 `#333` → 浅灰 `#9a9a9a`，版本号 `#666` → `#7a7a7a`，hover `#c4c4c4/#000` → `#3a3a3a/#e6e6e6`；选中项仍是黑底白字，与右侧黑底相连的结构零改动。纯配色，三个 jsx 与 `ZW1|` 协议未动）  
v4.6：2026-12-02（**侧栏底色再暗一档**：`#2a2a2a` → `#1f1f21`（与输入框底色同档）；未选中浅灰字、版本号 `#7a7a7a`、hover、选中黑底白字全不动。只改一行 CSS，三个 jsx 与 `ZW1|` 协议未动）  
v4.7：2026-12-02（**方案 A 文字统一**：物流码页状态行从输入框上方挪到按钮上方、初值由「已生成 0 个条码。」改「就绪。」；补 `代码（每行一个）` 标签与另两页一致；按钮「生成条码」→「生成物流码」以区分第二页签。字号、控件几何、报错方式一律不动 —— v4.3 字号与 v4.2 条码弹窗都是你指定的。只动 `panel.html` 文案与 DOM 位置，`runner.js` 的运行时数字标黄逻辑未改，三个 jsx 与 `ZW1|` 协议未动）  
v4.8：2026-12-02（**方案 B+C**。B：整理页「每行数量 / 图片间距」从旧 `.num-row` 改成与条码页「高度」相同的 `.field + .input-unit`（标签列 76px + 自适应输入框 + 单位），`.num-row` 的 CSS 与 HTML 全撤；物流码 / 条码两页各补一条 `.code-hint` 规则说明（每行一个、自动补校验位、校验失败弹窗）。C：整理页正文 12→14px、按钮 13→15px，三页字号统一；`.hint-line` 作为辅助文字保留比正文小一档（11→12px），层次不乱。只动 `panel.html` 与 `panel.css`，三个 jsx 与 `ZW1|` 协议未动）  
v4.9：2026-12-02（**左侧页签取消加粗**：`.tab` 的 `font-weight` 600 → 400；版本号 `.tabbar .ver` 本来就是 normal，没动。配色与几何一律不动，只改一行 CSS）  
v5.0：2026-12-02（**补齐两页字号 + 删规则说明**：雪糕问「条码物流码字号还都不一样么」—— 查实物流码页的「代码（每行一个）」标签漏了 v4.3 的 14px 覆盖、仍是 12px，而条码页是 14px；现给 `#paneBarcode .block-label` 补上，两页 textarea / 状态行 / 复选框 / 按钮 / 标签全部同档（正文 14px、按钮 15px）。同时按雪糕要求删除 v4.8 加的两行 `.code-hint` 规则说明及对应 CSS。⚠ 版本号从 4.9 跳 5.0 是因为测试钉死 `x.y` 格式，不允许 `4.10`）  
v5.1：2026-12-02（**三个数字输入框等宽**：雪糕发现「每行数量 / 图片间距」后面的框长短不一。实测 v5.0 分别为 256px / 243.75px（单位「个」比「mm」窄 12px）与条码页「高度」275.75px（整理页 `.field` 标签列还是 108px，条码页 76px）。修法：标签列 76px 提为**全局 `.field` 规则**、删掉 `#paneEan .field` 特例；单位 `.input-unit .unit` 固定占 32px。三处输入框现在同宽，仅 CSS 改动）  
v5.2：2026-12-02（**输入框去填充 + 三处小统一**：`input / select / textarea` 底色 `#1f1f21` → `#000`，与页面底色同，只靠 1px `#4a4a4a` 描边勾形；textarea 内部滚动条轨道与滑块描边一并改黑，否则黑框里会露深灰轨道。`​.input-unit .unit` 加 `text-align:center`；`.check-inline-uni` 的 `margin` 由 `0 0 10px` 统一成 `8px 0`；物流码 `runningText / doneText` 由「正在生成条码…／条码生成完成。」改为「正在生成物流码…／物流码生成完成。」，与按钮文案一致）
v5.4：2026-12-02（**状态行版式**：雪糕指定「已生成 3 个条码。 累计生成 6 个条码。」换行「字体 FZHTJW--GB1-0。」—— 原来累计是直接拼在整段文案末尾，跑到了字体后面（实测 `已生成 3 个条码。 字体 …。累计生成 5 个条码。`）。现 `runner.js` 用 `TAIL_SEP = " 字体 "` 把 jsx 回传的字体尾巴切出来：第一行 = 正文 + ` 累计生成 N 个条码。`，第二行 = 字体及后续提示，中间用 `\n`；`.status` 加 `white-space: pre-line` 让换行生效。没有字体段时不会凭空多一个空行）  
v5.3：2026-12-02（**条码页连点续排 + 累计分开算**：`barcode_ean_panel.jsx` 的 `nextTop` 原来只在一次调用内部累加，函数每次进来都从 `null` 起、回落到画板中心，连点两次第二批整块压在第一批上（实测第二批最高 top 476.5 > 第一批最低 top 475.5）。现按物流码 jsx 的做法，生成前先扫当前图层里 `Barcode_` 开头的组、取最低 `geometricBounds[3]`，本批从 `最低点 - 5mm` 接着往下排。前端 `createEanBarcode` 打开 `accumulate:true` 显示累计数。`runner.js` 的累计计数原先是全局 `genTotal`，两页都用 accumulate 后会混算（实测条码页第 1 次就显示「累计 8 个」= 物流码 6 + 条码 2），现改为按 `options.accumulateKey || statusId` 分组各自累计）  
v5.5：2026-12-03（**整理图片「统一高度 / 统一宽度」改单选框**：雪糕问"统一高度前面那个能不能改成圆点单选"。等比缩放下两者不可能同时成立，本来就是单选语义，v3.5 却用两个复选框加手动互推（还得防"两个都空"）。现改为同组 `name="uniMode"` 的 `radio`：互斥由浏览器保证，点已选中的那个不会取消、也不可能两个都空，手推逻辑整段删除；`.check-row input[type="radio"]` 沿用复选框的 14×14 与蓝色 `accent-color`。`readMode()` 读法不变（`uniW.checked` → "width"，否则 "height"），`panelCfg.mode` 协议与三个 jsx 未动）
v5.6：2026-12-04（**统一方向改分段控件**：雪糕「参考刚才改的 12.55 的印前检查的」。v5.5 的圆点 radio 只留了一版，现照印前 v12.55 的形态：`.seg` 容器 1px `#4a4a4a` 描边 + 圆角 6 + **纯黑 `#000` 槽底**（印前是 `#1f1f21`，雪糕要求"未选中的底色去掉、底色是纯黑的"，只剩描边勾形），两格 `.seg-item` 各 **22px 高、14px 字**（第一版照抄印前的 20px/12px 被雪糕反馈"字号太小"，按本页正文 14px 补齐）、格间 1px 竖线；未选中 `#9c9c9c`、hover `#d6d6d6`，选中整格铺 `#eeeeee` + 字 `#111`。真 radio 仍留在 `<label>` 里（键盘与语义不变），只是用 `clip` 藏起来；`syncUniSeg()` 在 change 时把 `is-on` 刷到选中格。内距用 9px（印前是 6px）——「统一高度」四个汉字用 6px 会贴边。`readMode()`、`panelCfg.mode` 与三个 jsx 未动）
v5.7：2026-12-08（**新增第四页签「换位置」**：雪糕给了 `jiaobenmax/jsx/p092_SwapObjects.jsx`（Sergey Osokin 的 SwapObjects v0.2，MIT），要求接进面板。做成 `jsx/swap_objects_panel.jsx` 的 `ZW_swapObjectsRun(panelCfg)`，参数 6 个全部从面板来（X 轴 / Y 轴 / 参考点 0~8 / 几何或可视外框 / 交换图层顺序 / 带不透明度蒙版），缺省与老脚本一致：X、Y、顺序都开，参考点居中，几何外框，蒙版关。交换几何、9 宫格位移公式、群组可视外框递归、剪切群组取剪切路径、Action 生成与 `moveObjectViaAction` 均照原脚本搬过来，只做两处改动：①把 `catch(err){}` 吞异常改成 `return false`，锁定的对象会明确报「位置没有换成功」而不是假装完成；②交换完 `app.selection = [A, B]` 保持选中，便于换回来。面板侧新增 `.refgrid` 3×3 参考点（格 22px、选中格 `#eeeeee` + 小方块 `#111`，默认居中 `swapRef4`）、`.seg` 复用作「几何 / 可视」两格、两个轴复选框 + 顺序 + 蒙版复选框、按钮「交换位置」；`runner.js` 超时给到 90s（动作路径慢）。安装脚本校验从 8 个文件升到 9 个；测试新增 15 条（面板 4 页签、6 个参数、9 宫格、jsx 语法、真实位移、只换 X / 只换 Y、全不勾、锁定、未选中）
v5.8：2026-12-08（**新增第五页签「扩展」**：雪糕「这个加一个扩展的功能，你看下印前检查的那个卡刚才加的」，即 v12.75 的「卡扩展」。照搬它绕路的理由与做法：JSX **没有** expand 接口，`Expand3` 又会弹模态框，所以运行时生成临时 `.aia`（`/internalName (ai_plugin_expand)`、`/showDialog 0`、4 个参数键 0/1/1/0 = 对象关、填充开、描边开、渐变网格关）→ `app.loadAction` → `app.doScript`，跑完 `unloadAction` 并删临时文件。验证同印前：`pathItems`/`compoundPathItems` 长度变化 + 首个目标成死引用，双判都不过就报「扩展没有生效」，绝不假装成功。面板侧做成**两段式**：点「扩选中 / 扩全部」先 `dryRun:true` 只数不动（`scope:"both"` 一次报两个范围，切进本页时刷新），数量进红调确认条「描边宽度永久消失、不可撤销」，确认后才 `dryRun:false` 真扩，`runner` 的 `onDone` 因此多带一个 `parsed` 参数；两个键**上下排**（雪糕 2026-12-08 "不要并排了"，`.btn-duo` 改 `flex-direction: column`，各占满整行）。范围与印前一致：跳过参考线 / 剪切蒙版 / 复合路径组件 / 锁定隐藏 / 文字位图。安装脚本 9 → 10 个文件；测试新增 10 条（页签、确认流程、jsx 语法与动作文本、干跑 both/sel/锁定、真扩后路径数 3→9、无效果假成功拦截、无文档）

v5.9：2026-12-08（**换位置补「尺寸匹配」+「基准」**：雪糕把 Gemini 给的「换版权（等比缩放 + 换位）」脚本发过来问「有没有可借鉴新增优化的」，并确认「尺寸匹配 + 基准 是的话直接改」。借鉴三点、不照搬三点。借鉴：①**缩放后必须重取边界**（Gemini 方案的命门 —— 缩放会改中心，拿旧 bounds 算位移必然错位；本版 `resize` 完立刻 `dataB = getObjectData(dataB.obj)` 再算 delta）；②尺寸匹配分四档 `scaleMode = none / width / height / fit`，`fit` 取 `min(宽比, 高比)` 即「等比不超出」；③「基准」两档 —— `first` 按选中顺序（AI 的 selection 顺序不保证，弹窗里还能手动改），`left` 按 X 自动判左右（两边左边缘相等 = 上下摞着，回落到 first）。不照搬：Gemini 只比左侧 X、且左右两侧都按左上角对；它会直接 `remove()` 掉左边原对象（本版不做删除，只换位）；它对锁定对象没有 try/catch（本版缩放失败报「另一个对象被锁定或不可缩放」）。安全阀：宽高 ≤0 报「尺寸异常」；比例 >100 倍或 <0.01 报「尺寸差得太多……已停下，避免把画面缩飞」；`Math.abs(ratio-1) <= 0.001` 视为等大，不白跑一次 `resize`；三轴/顺序全不勾但开了尺寸匹配也算「有活干」，不再误报「没有可执行的操作」。面板：`.seg` 两组（尺寸匹配 4 格、基准 2 格，默认不缩放 / 左侧），`syncSegGroup` + `bindSegGroup` 复刻 v5.6 的写法，payload 从 6 个字段涨到 8 个。测试新增 6 条（同宽 + 左侧、基准改第一个、等比不超出取 min、按 X 自动判左右、只缩放也干活、>100 倍拦下、重取边界静态断言），`newSwapEnv` 的 mock 补了宽高参数与 CENTER 语义的 `resize`；407 通过 / 0 失败。

改名：2026-12-08（**wuliuma → chajian / 菜单「插件」**：雪糕要求「wuliuma 的文件夹名字改成 chajian，AI 里面 CEP 面板也改成插件，GitHub 仓库也改成 chajian」。四处一起动：① 源码文件夹 `D:\workbuddy\包装\wuliuma` → `chajian`；② manifest 的 `ExtensionBundleId` / `ExtensionBundleName` / `Extension Id` → `chajian` / `chajian.combo`，菜单 `<Menu>` 与面板 `<title>` → 「插件」；③ 两个 bat 的 `DEST` → `extensions\chajian`，并保留删旧 `com.zw.illustrator.panels` 与 `wuliuma` 目录的动作（否则 Illustrator 菜单里会同时列出两个面板）；④ GitHub 仓库 `xuegao10036-sudo/wuliuma` → `chajian`。⚠ 改 BundleId 相当于换了一个扩展身份：AI 已保存工作区里的旧面板会变空，重启后从「窗口 > 扩展功能 > 插件」重新打开。版本号仍是 5.9.0（纯改名，不改功能），测试跟着把 41 处 `wuliuma` 断言换成 `chajian` 并新增 3 条改名断言。  

## 目录结构

```
CSXS/manifest.xml                面板清单（v2.9 起只含一条 Extension）
css/panel.css                    共用样式（含 v4.3 左侧竖栏 .tabbar、.panes；.tab/.pane-off/.num-row）
js/CSInterface.js                CEP 通信库
js/runner.js                     面板逻辑（共用；v2.9 起 setStatus 支持 statusId）
jsx/barcode_generator_panel.jsx  「物流码」Illustrator 端逻辑（ZW_barcodeGeneratorRun）
jsx/barcode_ean_panel.jsx         「条码」Illustrator 端逻辑（ZW_barcodeEanRun，v4.1 新增）
jsx/organize_images.jsx          「整理图片」Illustrator 端逻辑（ZW_organizeImagesRun）
jsx/swap_objects_panel.jsx        「换位置」Illustrator 端逻辑（ZW_swapObjectsRun，v5.7 新增）
jsx/expand_paths_panel.jsx        「扩展」Illustrator 端逻辑（ZW_expandPathsRun，v5.8 新增）
panels/panel.html                合并后的唯一界面（页签 + 五个 pane）
tests/barcode-verify.js          自检（【开发用，不随包分发】）
windows一键安装.bat               安装：复制 5 个目录到 CEP + 开 PlayerDebugMode
windows一键卸载.bat               卸载：删掉 CEP 里的扩展目录
```

## 四个 jsx 的调用形态（别写错）

| jsx                         | 入口                                 | 面板调用方式                                    |
| --------------------------- | ---------------------------------- | ----------------------------------------- |
| barcode_generator_panel.jsx | `ZW_barcodeGeneratorRun(panelCfg)` | `runZWFunction(...)`，返回 `ZW1\|数量\|失败\|文案` |
| barcode_ean_panel.jsx       | `ZW_barcodeEanRun(panelCfg)`       | `runZWFunction(...)`，同样回协议；单次生成 1 个条码 |
| organize_images.jsx         | `ZW_organizeImagesRun(panelCfg)`   | `runZWFunction(...)`，v2.9 起同样回协议          |
| swap_objects_panel.jsx      | `ZW_swapObjectsRun(panelCfg)`      | `runZWFunction(...)`，v5.7 起同样回协议；成功固定回 2 个 |
| expand_paths_panel.jsx      | `ZW_expandPathsRun(panelCfg)`      | `runZWFunction(...)`，v5.8 起；`dryRun:true` 只数不动，`scope:"both"` 一次报两个范围 |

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
   `%APPDATA%\Adobe\CEP\extensions\chajian\`  
   （先删后copy —— 改名或删掉的文件不会残留在旧副本里）；
2. 逐个校验 10 个落地文件，缺一个就报 `FAILED` 并打排查提示；
3. 给 `HKCU\Software\Adobe\CSXS.9` ~ `CSXS.16` 写 `PlayerDebugMode=1`（未签名扩展必需）。  
   这一步写不进去只报 WARN、不影响文件，可右键「以管理员身份运行」重试。

⚠ **部署文件夹名 = Bundle Id = `chajian`**（CEP 只认 `ExtensionBundleId`，文件夹名本来可以不同，这次统一了）。
⚠ 2026-10-22 部署 folder 从 `com.zw.illustrator.panels` 改名，安装脚本会**自动删掉旧 folder**，否则菜单里会同时出现两个面板。
⚠ 2026-10-23 还改了 **Bundle Id**（`com.zw.illustrator.panels` → `wuliuma` → `chajian`）+ **菜单名**（→「插件」）：
AI 已保存的工作区里那个旧面板会**变空**，重启后到「窗口 > 扩展功能 > 插件」重新打开一次即可。
⚠ **`tests/` 与两个 `.bat` 不进扩展目录** —— 安装脚本只发那 5 个目录，别手工把整个文件夹拖进去。
⚠ 装完**重启 Illustrator**，菜单在「窗口 > 扩展功能 > 插件」。

手工部署（不想用脚本时）：把上面 5 个目录覆盖到同一路径即可，效果等价。

## 卸载

**双击 `windows一键卸载.bat`** —— 删掉 `%APPDATA%\Adobe\CEP\extensions\chajian\` 整个目录  
（顺带把改名前的 `com.zw.illustrator.panels\` 和 `wuliuma\` 也清掉）。它**不会**动原版测量插件。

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
ZW_EXT="D:/workbuddy/包装/chajian" node tests/barcode-verify.js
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
| `backup-barcode-panels/v5.3/` | **v5.3 终态**（最新可用回退点 = v5.4 开工前；状态行还是旧版式） |
| `backup-barcode-panels/v5.2/` | v5.2 终态（条码连点会覆盖。⚠ 从部署目录补的快照，`tests/` 与 README 借用 v5.1） |
| `backup-barcode-panels/v5.1/` | v5.1 终态（输入框仍带深灰填充） |
| `backup-barcode-panels/v5.0/` | v5.0 终态（输入框长短不一） |
| `backup-barcode-panels/v4.9/` | v4.9 终态（带两行规则说明） |
| `backup-barcode-panels/v4.8/` | v4.8 终态（页签加粗版） |
| `backup-barcode-panels/v4.7/` | v4.7 终态（方案 A 后、B+C 前） |
| `backup-barcode-panels/v4.6/` | v4.6 终态（文字统一前的文案与位置） |
| `backup-barcode-panels/v4.5/` | v4.5 终态（深灰 `#2a2a2a` 侧栏） |
| `backup-barcode-panels/v4.4/` | v4.4 终态（浅灰侧栏 + 黑选中） |
| `backup-barcode-panels/v4.3/` | v4.3 终态（左侧深色竖栏 + 选中线） |
| `backup-barcode-panels/v4.2/` | v4.2 终态（三页签、顶部横排页签） |
| `backup-barcode-panels/v4.0/` | v4.0 终态（v4.1 开工前那一刻；两页签） |

⚠ **v4.1 没有留独立备份**：v4.2 开工前的快照就是上面这份 `v4.0/`，之后 v4.1 的
`barcode_ean_panel.jsx` 被 v4.2 直接覆盖。要退回 v4.1 只能退到 v4.0（**两页签、没有「条码」页**）；
只想撤 v4.2 而保留条码页，按 README 历史里 v4.2 那三条改动手工反向改即可。
v5.4 的回退直接用 `v5.3/` 整目录覆盖即可（含源码 + 测试 + 脚本）。
| `backup-barcode-panels/v3.9/` | v3.9 终态（v4.0 开工前；两页签、12 文件逐字节一致） |
| `backup-barcode-panels/v3.8/` | v3.8 终态（v3.9 开工前；含三页签与内置组件） |
| `backup-barcode-panels/v3.7/` | v3.7 终态（含行聚类排序 + 三页签） |
| `backup-barcode-panels/v3.6/` | v3.6 终态（含第三页签、旧排序） |
| `backup-barcode-panels/v3.4/` | v3.4 终态（两页签、无统一宽度/参考线） |

⚠ `v3.6/` 是**反推重建**的（v3.7 的改动只有"排序段 + 三个文件的版本串"三处，逐处反向还原），
不是当时现场拷的；校验方式：拿它当 `ZW_EXT` 跑测试，**只有 v3.7 那 7 条红、其余 271 条绿**。

⚠ 备份名 = "改它之前那一刻的版本"，不是目标版本，别按名字反推。  
回退 = 把备份目录里的文件覆盖回源码目录（或直接覆盖到 CEP 目录）→ 版本号改回对应值 → 重启 Illustrator。
