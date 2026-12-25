#target illustrator
/*
  整理图片（面板"物流码"的第二个页签）
  功能：
  - 对当前选中的多个图片/对象一键整理。
  - 统一方向：统一高度（取选中对象中最小高度）或 统一宽度（取最小宽度），两者互斥。
  - 目标尺寸限制：最小 30mm，最大 400mm（高/宽共用同一档）。
  - 等比缩放，不变形。
  - 每行数量：由面板传入（panelCfg.maxPerRow），默认 5，合法范围 1~20。
  - 图片间距：由面板传入（panelCfg.gap，单位 mm），默认 5，合法范围 0~50。
  - 参考线：不缩放，跟随"离它最近的那张图片"一起移动（v3.5 新增）。
  - 无设置弹窗，无完成弹窗。

  v2.9 相对上一版只改了三处，其余逻辑一字未动：
  1) 原来是 (function () { ... })() 自执行 —— 由面板 runZWScript 纯 evalFile 调用，**收不到任何参数**。
     现在改成具名函数 ZW_organizeImagesRun(panelCfg)，由面板 runZWFunction 调用（与条码面板同款）。
  2) 每行数量原先写死 MAX_PER_ROW = 5 ⇒ 改为读 panelCfg.maxPerRow；缺失/非法/越界一律退回默认 5 或夹到 1~20。
  3) 出口补结果协议 —— 原来成功与"没选够图"这类前置失败都返回 undefined，前端只能显示"整理完成。"
     （漏检报通过）。现在失败回 ZW1|0|1|原因（前端标红），成功回实际整理张数（文案里带上本行数量）。

  v3.1: 间距原是写死的 var GAP = 5 * MM，改为读 panelCfg.gap。
     · 用 parseFloat 不用 parseInt —— 间距允许小数（2.5mm 是常见值）。
     · 负数/NaN/缺省一律退回默认 5（间距 -5 属非法输入，退回默认比夹到 0 更安全）。
     · 上界夹到 50mm；0 是合法值（图片紧贴）。

  v3.5 (2026-11-10): 两处新增 ——
    1) 统一高度 / 统一宽度互斥可选（panelCfg.mode = "height" | "width"）。
       · 等比缩放不可能既同高又同宽 ⇒ 面板层做互斥（勾一个取消另一个），这里再兜一次：
         非 "width" 一律按 "height" 处理。默认 "height"，与旧行为一字不差。
       · 统一宽度时每张图的高度各不相同 ⇒ 排版拆成两遍：先全部缩放并量出实际宽高，
         再按行放置，行高取"该行最高的那张"。旧版用固定 targetHeight 步进，
         在这个模式下会让偏高的图压住下一行。
    2) 参考线也参与整理。原来 isUsableItem 里 `if (it.guides) return false` 直接跳过，
       选中的参考线既不缩放也不移动，整理完仍留在原位。
       现在参考线走单独通道：**不缩放**（0 粗细的线缩放没有意义），整理前记下它离哪张图片
       最近、相对该图左上角的偏移，图片落位后再按同一比例贴回去。
       · "最近"按 点到矩形的最短距离 算，不是中心距 —— 参考线常贴着图片边缘，
         中心距会把对角线方向的大图误判成最近的。
       · 偏移按图片缩放比一起缩：图缩到 60%，贴在它边上的线也挪到 60% 的位置。
       · 参考线 translate 失败（锁定了参考线）不中断整批，计数后随结果回报。

  ⚠ 参考线必须先在「视图 > 参考线 > 锁定参考线」里取消勾选才能被选中；锁着的时候
    Illustrator 根本不把参考线放进 selection，脚本收不到，会表现为"参考线还是没动"。

  v3.7 (2026-11-10): **只改排序，其余一字未动。**
    用户反馈"整理完顺序乱了，靠左上那张应该还在最左"。复现确认：源图两行四列、
    top 各带 ±3pt 手摆抖动，旧版落位是 A1→A3→A2→A4（同一行里靠右但 top 高一点的
    抢先），而 v3.4 输出与此完全一致 —— 说明**不是 v3.5 引入的**，是一个从 v2.x
    就存在的老毛病。
    根因：`Math.abs(a.top - b.top) > 1` 拿 1pt（0.35mm）当"同一行"的容差，
    手摆的图差 2pt 就被判成不同行；且该比较器带条件分支，**不可传递**，
    sort 结果还会随比较顺序漂。
    改法：纯 top 降序（可传递）→ 以每行第一张为锚点、按"中位高度×50%"容差聚类
    → 行内按 left。详见下方排序段的注释。

  v8.50 (2026-12-24): 版面 / 版面顺序 —— 照 Illustrator「重新排列所有画板」对话框新增两档参数：
     · panelCfg.layout: "gridRow"(默认) 网格·按行 | "gridCol" 网格·按列 | "row" 单行 | "col" 单列
     · panelCfg.dir:    "ltr"(默认) 从左到右 | "rtl" 从右到左
     · maxPerRow 在网格两档里是「每行 / 每列几个」（排满换行 / 换列）；单行 / 单列整批一条线，不看它。
     · 摆放改成先切「线」（横线=一行 / 竖线=一列）再落位：横线取该线最高那张做线高，
       竖线取该线最宽那张做线宽；行往下叠、列按 dir 横着推进，整块左边界仍是 startLeft。
     · rtl 时整块仍以 startLeft 为左边界：行内从右往左放 / 列从右往左换；单列只有一列，dir 不影响结果。
     · 缺省 / 非法 layout / dir 一律回落默认值 —— gridRow + ltr 的坐标与旧版一字不差。

  v8.51 (2026-12-24): mode 新增第三档 "none"（面板「不改宽高」）——
     · 不缩放任何图片（跳过 resize / 目标尺寸 / 30·400mm 上下限提示），按原尺寸直接排版；
     · 线高仍取该线最高那张、线宽取该线最宽那张，参考线偏移 scaleK = 1（不缩放）；
     · 结果文案写「不改宽高」。缺省 / 非法 mode 仍回落 "height"（与旧版一致）。

  v8.54 (2026-12-25): 排序固定按画布上看到的顺序（从上到下分排、同排从左到右），
     与选择 / 图层叠放顺序无关，不加任何排序设置项。
     · 行判据从「垂直中心 cy 差 ≤ 中位高×50%」改成「纵向区间重叠 ≥ 较矮那张高度的一半」：
       原先同一排里大图 + 一排小图顶对齐时，中位高被小图拉低，大图 cy 与小图差出
       好几个小图高度，被误拆成下一排（顺序变成小图全在前、大图垫底），与画布相反。
     · 同排内按 left 升序、left 相同按 top 降序；排与排按每排最高那张的 cy 降序。
*/

function ZW_organizeImagesRun(panelCfg) {
    panelCfg = panelCfg || {};

    var DEFAULT_PER_ROW = 5;
    var MIN_PER_ROW = 1;
    var MAX_PER_ROW_LIMIT = 20;

    // v3.1: 间距（mm）。0 合法（紧贴），负数视为非法输入退回默认
    var DEFAULT_GAP = 5;
    var MAX_GAP_LIMIT = 50;

    // v3.5: 统一方向。只认 "width"，其余（缺失 / 拼错 / 大小写不对）一律回落 "height"
    // v8.51: 新增 "none"（不改宽高）—— 只认 "width" 与 "none"，其余仍回落 "height"
    var DEFAULT_MODE = "height";

    // parseInt 对 undefined / "" / "abc" 都返回 NaN；NaN 与 0 一并退回默认值（!(n>=1) 同时覆盖两者）
    var maxPerRow = parseInt(panelCfg.maxPerRow, 10);
    if (!(maxPerRow >= MIN_PER_ROW)) maxPerRow = DEFAULT_PER_ROW;
    if (maxPerRow > MAX_PER_ROW_LIMIT) maxPerRow = MAX_PER_ROW_LIMIT;

    // v3.1: 间距用 parseFloat（允许 2.5mm 这种小数）；!(g >= 0) 一并覆盖 NaN 与负数
    var gapMM = parseFloat(panelCfg.gap);
    if (!(gapMM >= 0)) gapMM = DEFAULT_GAP;
    if (gapMM > MAX_GAP_LIMIT) gapMM = MAX_GAP_LIMIT;

    // v3.5: 统一高度 / 统一宽度
    var mode = String(panelCfg.mode === undefined ? "" : panelCfg.mode);
    if (mode !== "width" && mode !== "none") mode = DEFAULT_MODE;

    // v8.50: 版面 / 版面顺序。只认下面几个值，缺省、拼错、大小写不对一律回落默认（旧行为）
    var DEFAULT_LAYOUT = "gridRow";
    var layout = String(panelCfg.layout === undefined ? "" : panelCfg.layout);
    if (layout !== "gridCol" && layout !== "row" && layout !== "col") layout = DEFAULT_LAYOUT;
    var dir = String(panelCfg.dir === undefined ? "" : panelCfg.dir);
    if (dir !== "rtl") dir = "ltr";

    if (app.documents.length === 0) {
        return zwsOrgResult(0, true, "请先打开一个 Illustrator 文档。");
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length < 2) {
        return zwsOrgResult(0, true, "请先选中 2 个或以上需要整理的图片。");
    }

    var MM = 72 / 25.4;
    // v3.5: 原名 MIN_H / MAX_H —— 现在统一宽度也走这一档，改名以免误导
    var MIN_SIZE = 30 * MM;
    var MAX_SIZE = 400 * MM;
    var GAP = gapMM * MM;      // v3.1: 原写死 5 * MM，现由 panelCfg.gap 决定

    var items = [];       // 参与缩放的图片
    var guideList = [];   // v3.5: 参考线（不缩放，只平移）

    for (var i = 0; i < sel.length; i++) {
        var it = sel[i];

        // v3.5: 参考线先分流 —— 它既不该被 resize，也不该占排版位
        if (isGuideItem(it)) {
            var gb = getBounds(it);
            if (gb && isFinite(gb[0]) && isFinite(gb[1])) {
                guideList.push({
                    item: it,
                    bounds: gb,
                    hostIdx: -1,   // 归属图片在 items 里的下标
                    offL: 0,       // 相对该图左上角的偏移
                    offT: 0
                });
            }
            continue;
        }

        if (isUsableItem(it)) {
            var b = getBounds(it);
            var w = Math.abs(b[2] - b[0]);
            var h = Math.abs(b[1] - b[3]);
            if (w > 0.01 && h > 0.01) {
                items.push({
                    item: it,
                    left: b[0],
                    top: b[1],
                    width: w,
                    height: h,
                    outW: w,        // 缩放后的实际宽（v3.5 两遍排版的产物）
                    outH: h,
                    scaleK: 1,      // 缩放比（1 = 未变）
                    finalL: null,   // 落位后的左上角，供参考线跟随
                    finalT: null
                });
            }
        }
    }

    if (items.length < 2) {
        // v3.5: 只选了参考线（没选/只选 1 张图）不能说"没找到可整理的图片对象"——
        // 用户明明选中了东西，得说清差在哪
        var why = "没有找到可整理的图片对象。请选中已置入/嵌入的图片或图片组。";
        if (guideList.length > 0) {
            why = "检测到 " + guideList.length + " 条参考线，但参考线要跟着图片走，"
                + "还需要至少 2 张图片。请把图片一起选中后再点「整理图片」。";
        }
        return zwsOrgResult(0, true, why);
    }

    // =====================================================
    // v3.7 → v4.0 → v8.54: 排序 —— 始终按画布上看到的顺序
    // -----------------------------------------------------
    // 规则：从上到下分排，同一排从左到右；不看选择 / 图层叠放顺序。
    // 历史：
    //   旧比较器带 1pt 容差且不可传递 ⇒ 同排手摆的图 top 差 2~3pt 就被判成不同行
    //   （实测 A1→A3→A2→A4）；v3.7 换成「纯 top 降序 → 行聚类 → 行内按 left」。
    //   v4.0 把行判据从 top 差换成垂直中心 cy（大小不一、顶部没对齐的一排也能并住），
    //   容差取「中位高×50%」。但它没兜住「同一排 大图 + 一排小图顶对齐」：
    //   中位高被小图拉低 ⇒ 大图 cy 与小图差出好几个小图高度，被误拆成下一排，
    //   顺序变成小图全在前、大图垫底 —— 跟画布上看到的相反。
    // v8.54 改法：判「同一排」看两张图的纵向区间是否重叠 ≥ 较矮那张高度的一半（相对量）。
    //   顶对齐的大小混排、顶部参差但视觉齐平的一排都能并成一排；上下两排只要不重叠就分得开。
    //   同排内按 left 升序（left 相同再按 top 降序），排与排按每排最高那张的 cy 降序（上排在前）。
    // =====================================================
    for (var ci = 0; ci < items.length; ci++) {
        items[ci].cy = items[ci].top - items[ci].height / 2;
        items[ci].bottom = items[ci].top - items[ci].height;
    }
    items.sort(function (a, b) { return b.cy - a.cy; });

    // 纵向重叠 ≥ 较矮那张的 50% ⇒ 视觉上同一排
    var ROW_OVERLAP_RATIO = 0.5;

    var rows = [];
    for (var ri = 0; ri < items.length; ri++) {
        var rowItem = items[ri];
        var hitRow = null;
        // 跟这一排里任意一张纵向重叠 ≥ 50% 就归入这一排（跟行首比会漏掉大小混排）
        for (var rj = 0; rj < rows.length && !hitRow; rj++) {
            for (var rk = 0; rk < rows[rj].list.length; rk++) {
                if (sameRow(rows[rj].list[rk], rowItem)) { hitRow = rows[rj]; break; }
            }
        }
        if (hitRow) {
            hitRow.list.push(rowItem);
            if (rowItem.top > hitRow.topMax) hitRow.topMax = rowItem.top;
        } else {
            rows.push({ anchorCy: rowItem.cy, topMax: rowItem.top, list: [rowItem] });
        }
    }

    // 上排在前；同一高度按最高边再兜一层，结果完全由画布位置决定
    rows.sort(function (a, b) {
        if (b.anchorCy !== a.anchorCy) return b.anchorCy - a.anchorCy;
        return b.topMax - a.topMax;
    });

    var clustered = [];
    for (var rp = 0; rp < rows.length; rp++) {
        rows[rp].list.sort(function (a, b) {
            if (Math.abs(a.left - b.left) > 0.0001) return a.left - b.left;
            return b.top - a.top;
        });
        for (var rq = 0; rq < rows[rp].list.length; rq++) {
            clustered.push(rows[rp].list[rq]);
        }
    }
    items = clustered;

    // v3.5: 目标尺寸 —— 统一高度取最小高度，统一宽度取最小宽度
    // v8.51: mode === "none"（不改宽高）不缩放 ⇒ 不算目标尺寸、不做上下限夹取与提示
    var targetSize = 0;
    var clampNote = "";
    if (mode !== "none") {
        if (mode === "width") {
            targetSize = items[0].width;
            for (var jw = 1; jw < items.length; jw++) {
                if (items[jw].width < targetSize) targetSize = items[jw].width;
            }
        } else {
            targetSize = items[0].height;
            for (var jh = 1; jh < items.length; jh++) {
                if (items[jh].height < targetSize) targetSize = items[jh].height;
            }
        }
        // v6.4: 目标尺寸被 30/400mm 上下限夹过时，必须说清楚 ——
        // 下限会把"统一到最小那张"变成"整体放大"，旧版照旧回一句"已整理 N 张"，
        // 用户拿到的是被悄悄放大的图，印前才发现尺寸不对。
        var rawTarget = targetSize;
        if (targetSize < MIN_SIZE) {
            targetSize = MIN_SIZE;
            clampNote = "最小一张只有 " + fmtNum(rawTarget / MM) + " mm，低于 " + fmtNum(MIN_SIZE / MM)
                + " mm 下限，已整体放大 " + fmtNum(MIN_SIZE / rawTarget) + " 倍统一到 "
                + fmtNum(MIN_SIZE / MM) + " mm。";
        } else if (targetSize > MAX_SIZE) {
            targetSize = MAX_SIZE;
            clampNote = "最小一张也有 " + fmtNum(rawTarget / MM) + " mm，超过 " + fmtNum(MAX_SIZE / MM)
                + " mm 上限，已整体缩小到 " + fmtNum(MAX_SIZE / MM) + " mm。";
        }
    }

    var startLeft = items[0].left;
    var startTop = items[0].top;

    // =====================================================
    // v3.5: 参考线配对 —— 必须在缩放之前，用的都是"原位置"
    // =====================================================
    for (var gi = 0; gi < guideList.length; gi++) {
        var gd = guideList[gi];
        gd.hostIdx = nearestItemIndex(gd.bounds);
        if (gd.hostIdx >= 0) {
            gd.offL = gd.bounds[0] - items[gd.hostIdx].left;
            gd.offT = gd.bounds[1] - items[gd.hostIdx].top;
        }
    }

    // =====================================================
    // 第一遍：逐张缩放，并量出缩放后的真实宽高
    // =====================================================
    var order = [];   // 真正参与排版的 items 下标（尺寸异常者已被剔除）
    var failed = 0;

    for (var k = 0; k < items.length; k++) {
        var rec = items[k];
        var obj = rec.item;

        var before = getBounds(obj);
        var beforeW = Math.abs(before[2] - before[0]);
        var beforeH = Math.abs(before[1] - before[3]);
        if (beforeW <= 0 || beforeH <= 0) { failed++; continue; }

        // v8.51: mode === "none"（不改宽高）直接跳过缩放，scaleK 保持 1（参考线偏移不缩放）
        var scale = 100;
        if (mode !== "none") {
            scale = (mode === "width" ? targetSize / beforeW : targetSize / beforeH) * 100;

            try {
                obj.resize(
                    scale,
                    scale,
                    true,
                    true,
                    true,
                    true,
                    scale,
                    Transformation.CENTER
                );
            } catch (eResize) {
                // 兜底：resize 挂了就只设一条边（v3.5: 统一宽度时改设 width，不是 height）
                try {
                    if (mode === "width") obj.width = targetSize;
                    else obj.height = targetSize;
                } catch (eSize) { }
            }
        }

        var after = getBounds(obj);
        rec.outW = Math.abs(after[2] - after[0]);
        rec.outH = Math.abs(after[1] - after[3]);
        rec.scaleK = scale / 100;
        order.push(k);
    }

    // =====================================================
    // 第二遍：按「版面 + 版面顺序」落位（v8.50 起；旧版只有 gridRow + ltr 这一种走法）
    //   · 先切成「线」：网格按行 / 网格按列每 maxPerRow 个切一条（排满换行 / 换列），
    //     单行 / 单列整批一条线（不看 maxPerRow）。
    //   · 横线（网格按行 / 单行）：线高取该线最高的那张；统一高度时每张一样高，线高恒等于
    //     targetSize，与旧版步进完全一致；统一宽度时各线高度不同，按线量才不会压住下一行。
    //     线内从左（ltr）或从右（rtl）依次放，线往下叠。
    //   · 竖线（网格按列 / 单列）：线宽取该线最宽的那张；线内从上往下放，列按 dir 从左或
    //     从右推进。rtl 要先量出整块宽 blockW 才能从右端往左摆；单列只有一线，dir 不影响结果。
    //   · 整块左边界始终是 startLeft（rtl 也一样，不会跑到原区域左边去）。
    // =====================================================
    var lines = [];
    var lineFlow = (layout === "gridRow" || layout === "row") ? "h" : "v";
    if (layout === "gridRow" || layout === "gridCol") {
        for (var cut = 0; cut < order.length; cut += maxPerRow) {
            lines.push(order.slice(cut, cut + maxPerRow));
        }
    } else if (order.length > 0) {
        lines.push(order.slice(0));
    }

    var placed = 0;

    if (lineFlow === "h") {
        var lineTop = startTop;
        for (var hi = 0; hi < lines.length; hi++) {
            var hLine = lines[hi];
            var hWidth = 0;
            var hMaxH = 0;
            for (var hj = 0; hj < hLine.length; hj++) {
                var hr = items[hLine[hj]];
                if (hj > 0) hWidth += GAP;
                hWidth += hr.outW;
                if (hr.outH > hMaxH) hMaxH = hr.outH;
            }
            var hx = (dir === "rtl") ? startLeft + hWidth : startLeft;
            for (var hk = 0; hk < hLine.length; hk++) {
                var hit = items[hLine[hk]];
                if (dir === "rtl") hx -= hit.outW;
                if (moveTo(hit.item, hx, lineTop)) {
                    placed++;
                    hit.finalL = hx;
                    hit.finalT = lineTop;
                } else {
                    failed++;
                }
                hx = (dir === "rtl") ? hx - GAP : hx + hit.outW + GAP;
            }
            lineTop = lineTop - hMaxH - GAP;
        }
    } else {
        var colW = [];
        var blockW = 0;
        for (var vi = 0; vi < lines.length; vi++) {
            var vW = 0;
            for (var vj = 0; vj < lines[vi].length; vj++) {
                var vItem = items[lines[vi][vj]];
                if (vItem.outW > vW) vW = vItem.outW;
            }
            colW.push(vW);
            if (vi > 0) blockW += GAP;
            blockW += vW;
        }
        var colX = (dir === "rtl") ? startLeft + blockW : startLeft;
        for (var li = 0; li < lines.length; li++) {
            if (dir === "rtl") colX -= colW[li];
            var lineY = startTop;
            for (var lj = 0; lj < lines[li].length; lj++) {
                var vIt = items[lines[li][lj]];
                if (moveTo(vIt.item, colX, lineY)) {
                    placed++;
                    vIt.finalL = colX;
                    vIt.finalT = lineY;
                } else {
                    failed++;
                }
                lineY = lineY - vIt.outH - GAP;
            }
            colX = (dir === "rtl") ? colX - GAP : colX + colW[li] + GAP;
        }
    }

    // =====================================================
    // 参考线跟随（v3.5）
    // =====================================================
    var guideMoved = 0;
    var guideFailed = 0;

    for (var q = 0; q < guideList.length; q++) {
        var gq = guideList[q];

        if (gq.hostIdx < 0) { guideFailed++; continue; }

        var host = items[gq.hostIdx];
        if (host.finalL === null || host.finalT === null) {
            // 归属图没能落位 ⇒ 不把线拖到错误的角落，原样留着并计数
            guideFailed++;
            continue;
        }

        var tx = host.finalL + gq.offL * host.scaleK;
        var ty = host.finalT + gq.offT * host.scaleK;

        if (moveTo(gq.item, tx, ty)) guideMoved++;
        else guideFailed++;
    }

    try {
        app.redraw();
    } catch (eRedraw) { }

    if (placed < 1) {
        return zwsOrgResult(0, true, "没有对象被移动（可能尺寸异常或对象已锁定），未做整理。");
    }

    var tail = "";
    if (guideList.length > 0) {
        if (guideFailed > 0) {
            tail += " " + guideMoved + " 条参考线已跟随移动，" + guideFailed
                + " 条未能移动（请检查「视图 > 参考线 > 锁定参考线」是否勾着）。";
        } else {
            tail += " " + guideMoved + " 条参考线已跟随移动。";
        }
    }
    if (failed > 0) {
        tail += " " + failed + " 处对象未能放置（可能已锁定），已跳过。";
    }

    // v8.50: 文案带上本次版面；默认 gridRow + ltr 仍是「每行 N 个」，与旧版一字不差
    var layoutNote;
    if (layout === "gridCol") layoutNote = "每列 " + maxPerRow + " 个";
    else if (layout === "row") layoutNote = "单行排列";
    else if (layout === "col") layoutNote = "单列排列";
    else layoutNote = "每行 " + maxPerRow + " 个";
    if (dir === "rtl" && layout !== "col") {
        layoutNote += (layout === "gridCol") ? "，列从右到左" : "，从右到左";
    }

    // v8.51: 三档缩放文案 —— 统一高度 / 统一宽度 / 不改宽高（旧两档字面量与 v8.50 一字不差）
    var modeNote = (mode === "width") ? "统一宽度" : (mode === "none" ? "不改宽高" : "统一高度");

    return zwsOrgResult(placed, false,
        "已整理 " + placed + " 张图片（" + layoutNote + "，间距 " + fmtNum(gapMM) + " mm，" + modeNote + "）。"
        + (clampNote ? " " + clampNote : "") + tail);

    // =====================================================
    // 工具函数
    // =====================================================
    // v3.5: 参考线判定。guides 是 PathItem 的属性，其他类型访问会返回 undefined 或抛错，一律按"不是"
    function isGuideItem(it) {
        if (!it) return false;
        try { return it.guides === true; } catch (e0) { return false; }
    }

    function isUsableItem(it) {
        if (!it) return false;

        try {
            if (it.locked || it.hidden) return false;
        } catch (e0) { }

        // v3.5: 原这里还有 `if (it.guides) return false`。参考线已在上游由 isGuideItem 分流，
        // 此处不再判 —— 否则解锁后选中的参考线会走到这里被第二次丢掉。

        var tn = "";
        try {
            tn = it.typename;
        } catch (e2) { }

        return (
            tn === "PlacedItem" ||
            tn === "RasterItem" ||
            tn === "GroupItem" ||
            tn === "CompoundPathItem" ||
            tn === "PathItem"
        );
    }

    function getBounds(it) {
        try {
            return it.visibleBounds;
        } catch (e1) {
            return it.geometricBounds;
        }
    }

    // v3.5: 返回是否真的移动成功 —— 旧版吞掉异常后外部仍 placed++，
    // 锁定的对象会让"已整理 N 张"虚高
    function moveTo(it, left, top) {
        var b = getBounds(it);
        var dx = left - b[0];
        var dy = top - b[1];
        if (!isFinite(dx) || !isFinite(dy)) return false;
        if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) return true;
        try {
            it.translate(dx, dy);
            return true;
        } catch (e1) {
            return false;
        }
    }

    // v3.5: 找离参考线最近的图片。用"点到矩形的最短距离"而不是中心距 ——
    // 参考线常贴着图片边缘，中心距会把对角线方向的大图误判成最近的。
    function nearestItemIndex(b) {
        var cx = (b[0] + b[2]) / 2;
        var cy = (b[1] + b[3]) / 2;
        var best = -1;
        var bestD = Infinity;

        for (var n = 0; n < items.length; n++) {
            var s = items[n];
            var dx = Math.max(s.left - cx, 0, cx - (s.left + s.width));
            var dy = Math.max((s.top - s.height) - cy, 0, cy - s.top);
            var d = dx * dx + dy * dy;
            if (d < bestD) {
                bestD = d;
                best = n;
            }
        }

        return best;
    }

    // v8.54: 两张图纵向区间重叠 ≥ 较矮那张高度的一半 ⇒ 同一排（相对量，不设固定 mm 上限）
    function sameRow(a, b) {
        var overlap = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
        if (!(overlap > 0)) return false;
        var minH = Math.min(a.height, b.height);
        return minH > 0 && overlap >= minH * ROW_OVERLAP_RATIO;
    }

    // v3.1: 间距允许小数，先把浮点毛刺（5.000000001）抹掉再进文案
    function fmtNum(v) {
        return String(Math.round(v * 100) / 100);
    }

    // v2.9: 与条码面板同款的结果协议 —— 前端才能分辨"真完成"与"没选够图"
    function zwsOrgResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }
}
