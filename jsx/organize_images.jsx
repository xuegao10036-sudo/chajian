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
    if (mode !== "width") mode = DEFAULT_MODE;

    if (app.documents.length === 0) {
        alert("请先打开一个 Illustrator 文件。");
        return zwsOrgResult(0, true, "请先打开一个 Illustrator 文件。");
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length < 2) {
        alert("请先选中 2 个或以上需要整理的图片。");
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
                + "还需要至少 2 张图片。请把图片一起选中再运行。";
        }
        alert(why);
        return zwsOrgResult(0, true, why);
    }

    // =====================================================
    // v3.7 → v4.0: 排序 —— 先纯序，再按行聚类，行内按 left
    // -----------------------------------------------------
    // 旧写法（v2.x~v3.5 一直是这样）：
    //     items.sort(function (a, b) {
    //         if (Math.abs(a.top - b.top) > 1) return b.top - a.top;
    //         return a.left - b.left;
    //     });
    // 两个毛病，2026-11-10 由用户"顺序乱了、靠左上那张应该还在最左"暴露出来：
    //   ① 1pt ≈ 0.35mm。"同一行"的容差小到等于没有 —— 手摆的图 top 差 2~3pt 就被判成
    //      不同行，排序退化成"纯按 top 从上往下"，于是同一行里靠右但 top 高一点的那张
    //      会排到靠左那张前面（实测 A1→A3→A2→A4）。
    //   ② 比较器内部带条件分支 ⇒ **不可传递**。sort 的结果会随比较顺序漂，V8 的
    //      TimSort 在小数组和大数组上还可能给出不同答案。
    // v3.7 的改法：纯 top 降序（可传递，结果确定）→ 以每行第一张为锚点聚类 → 行内按 left。
    // ⚠ 但 v3.7 没兜住"大小不一、顶部完全没对齐的一排"，见下面 v4.0 段的说明。
    // =====================================================
    // v4.0: 同一行的判据从「top 差」换成「垂直中心差 cy」。
    //   top 对大小不一的图形不公平：286pt 的五边形和 150pt 的圆并排摆着，top 差 63pt
    //   只是因为它们高度不同，不代表分属两行 —— 可 v3.7 就把圆甩成了第二行。
    //   更致命的是 v3.7 给容差夹了 **20mm 硬上限**：这批图中位高 236pt ⇒ 半高本该
    //   118pt，被一刀砍到 56.7pt，于是 63pt 的圆正好出界（实测截图复现）。
    //   中心点不受尺寸影响，且上限改成相对量（中位高×90%），图片整体放大也不会失效。
    // =====================================================
    for (var ci = 0; ci < items.length; ci++) {
        items[ci].cy = items[ci].top - items[ci].height / 2;
    }
    items.sort(function (a, b) { return b.cy - a.cy; });

    // 行容差：本批图片高度的中位数 × 50%。
    // 取 50% 的原因：图按行等距摆，行间距 ≈ 图高，半高一定小于行距，不会把上下两行并成一行；
    // 同时能吃掉手摆的几 mm 抖动。下限 2mm 照顾缩略图；上限 **中位高 × 90%** 是相对量，
    // 不再用 v3.7 那个固定 20mm（图片一大就必然误判）。
    var medianH = medianOf(items, "height");
    var rowTol = medianH * 0.5;
    if (!(rowTol >= 2 * MM)) rowTol = 2 * MM;
    if (rowTol > medianH * 0.9) rowTol = medianH * 0.9;

    var rows = [];
    for (var ri = 0; ri < items.length; ri++) {
        var rowItem = items[ri];
        var lastRow = rows.length > 0 ? rows[rows.length - 1] : null;
        // 跟"这一行第一张"比，不是跟上一张比 —— 否则抖动会逐张累积，一路滚下去
        if (lastRow && Math.abs(lastRow.anchorCy - rowItem.cy) <= rowTol) {
            lastRow.list.push(rowItem);
        } else {
            rows.push({ anchorCy: rowItem.cy, list: [rowItem] });
        }
    }

    var clustered = [];
    for (var rj = 0; rj < rows.length; rj++) {
        rows[rj].list.sort(function (a, b) { return a.left - b.left; });
        for (var rk = 0; rk < rows[rj].list.length; rk++) {
            clustered.push(rows[rj].list[rk]);
        }
    }
    items = clustered;

    // v3.5: 目标尺寸 —— 统一高度取最小高度，统一宽度取最小宽度
    var targetSize;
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
    var clampNote = "";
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

        var scale = (mode === "width" ? targetSize / beforeW : targetSize / beforeH) * 100;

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

        var after = getBounds(obj);
        rec.outW = Math.abs(after[2] - after[0]);
        rec.outH = Math.abs(after[1] - after[3]);
        rec.scaleK = scale / 100;
        order.push(k);
    }

    // =====================================================
    // 第二遍：按行放置。行高取该行最高的那张
    //   —— 统一高度时每张都一样高，行高恒等于 targetSize，与旧版步进完全一致；
    //      统一宽度时各行高度不同，必须按行量，否则会压住下一行。
    // =====================================================
    var currentX = startLeft;
    var currentY = startTop;
    var rowMaxH = 0;
    var inRow = 0;
    var placed = 0;

    for (var m = 0; m < order.length; m++) {
        var r = items[order[m]];

        if (inRow === maxPerRow) {
            currentX = startLeft;
            currentY = currentY - rowMaxH - GAP;
            rowMaxH = 0;
            inRow = 0;
        }

        if (moveTo(r.item, currentX, currentY)) {
            placed++;
            r.finalL = currentX;
            r.finalT = currentY;
        } else {
            failed++;
        }

        currentX += r.outW + GAP;
        if (r.outH > rowMaxH) rowMaxH = r.outH;
        inRow++;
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

    return zwsOrgResult(placed, false,
        "已整理 " + placed + " 张图片（每行 " + maxPerRow + " 个，间距 " + fmtNum(gapMM) + " mm，统一"
        + (mode === "width" ? "宽度" : "高度") + "）。"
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

    // v3.7: ES3 没有求中位数的东西，手动排序取中间那个（只用来定行容差，不追求精确）
    function medianOf(list, key) {
        var vs = [];
        for (var n = 0; n < list.length; n++) vs.push(list[n][key]);
        if (vs.length === 0) return 0;
        vs.sort(function (x, y) { return x - y; });
        return vs[Math.floor(vs.length / 2)];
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
