#target illustrator
/*
  换位置（wuliuma 面板第四页签）
  ----------------------------------------------------------------------------
  把选中的两个对象**互换位置**：按参考点对齐（9 宫格，默认居中），可分别交换 X / Y 轴，
  可同时交换图层内前后顺序；对象带不透明度蒙版时改走 Action 移动（较慢但能带走蒙版）。

  来源：SwapObjects.jsx v0.2 —— Sergey Osokin (hi@sergosokin.ru)
        https://github.com/creold/illustrator-scripts · MIT License
        本文件只把它从 ScriptUI 弹窗改成面板入口（ZW1| 结果协议 + panelCfg 传参），
        交换几何算法、9 宫格参考点、可视外框递归、Action 生成逻辑均照原脚本。

  MIT License (原文保留，供再分发时一并携带)
  Copyright (c) Sergey Osokin
  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:
  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.
  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.

  ⚠ 原脚本警告：别把它挂进「动作」里一键跑 —— 会卡住 Illustrator。面板是手动触发，不涉及。

  v5.7（2026-12-08）接入面板：
    · 入口 ZW_swapObjectsRun(panelCfg)，参数全部从面板来，缺省与老脚本默认一致
      （X、Y、交换顺序都开，参考点居中，几何外框，不透明度蒙版关）。
    · 结果走同款协议：成功回 ZW1|2|0|文案，前置失败回 ZW1|0|1|原因（前端标红）。
    · 交换完把两个对象重新选中 —— 换回来/连续换很顺手，也方便确认到底换了谁。

  v8.55（2026-12-29）：基准删掉「第一个」，改成 左侧 / 右侧 / 较小 三档：
    · left（默认）/ right：按几何外框 left 判，左右重合（上下摞着）时回落到第一个；
    · small：按面积比（几何 / 可视跟「对象尺寸」选择一致），面积小的那个当基准，相同回落第一个；
    · 缺省 / 旧值 first / 乱写一律回落 left。
*/

function ZW_swapObjectsRun(panelCfg) {
    panelCfg = panelCfg || {};

    // 参考点名：索引 0~8 = 左上 / 上 / 右上 / 左 / 居中 / 右 / 左下 / 下 / 右下
    var REF_HINTS = ["TOPLEFT", "TOP", "TOPRIGHT", "LEFT", "CENTER", "RIGHT", "BOTTOMLEFT", "BOTTOM", "BOTTOMRIGHT"];
    var REF_CN = ["左上", "上", "右上", "左", "居中", "右", "左下", "下", "右下"];
    var SCALE_CN = { none: "不缩放", width: "同宽", height: "同高", fit: "等比不超出" };
    var DEFAULT_REF = 4;   // 居中，与原脚本 refPointDef 一致

    // ---- 参数（缺省与老脚本默认一致）----
    var swapX = panelCfg.swapX !== false;
    var swapY = panelCfg.swapY !== false;
    var swapOrder = panelCfg.swapOrder !== false;
    var useOpaMask = panelCfg.useOpaMask === true;
    var useVisible = panelCfg.boundsMode === "vis";   // 其余（缺失/拼错）一律按几何外框

    var refIdx = parseInt(panelCfg.refPoint, 10);
    if (!(refIdx >= 0 && refIdx <= 8)) refIdx = DEFAULT_REF;
    var refName = REF_HINTS[refIdx];

    // v5.9（参考 Gemini 的「换版权」方案）: 交换前先做一次等比缩放，让第二个对象匹配第一个。
    //   scaleMode: none(默认) / width(同宽) / height(同高) / fit(等比不超出)
    //   baseOn:    left(左侧，默认) / right(右侧) / small(面积较小) —— v8.55 删掉 first，非法值回落 left
    //   ⚠ 缩放必须发生在取 bounds **之前**、缩放后必须**重新取一次边界**再算位移，
    //     否则用的是旧边界，会差出"缩放让左边缘挪了多少"这一截（Gemini 那份的关键细节）。
    var scaleMode = panelCfg.scaleMode;
    if (scaleMode !== "width" && scaleMode !== "height" && scaleMode !== "fit") scaleMode = "none";
    var baseOn = panelCfg.baseOn;
    if (baseOn !== "right" && baseOn !== "small") baseOn = "left";

    // v6.0: 交换的同时「吸取属性」——照吸管的三档：外观 / 字符样式 / 段落样式，
    //   方向固定「基准 → 另一个」（与尺寸匹配 / 换版权一致：右侧匹配左侧）。
    var takeAppearance = panelCfg.takeAppearance === true;
    var takeCharStyle = panelCfg.takeCharStyle === true;
    var takeParaStyle = panelCfg.takeParaStyle === true;
    var takeAnyStyle = takeAppearance || takeCharStyle || takeParaStyle;

    // v6.2: 点「交换位置」时顺手做印前 —— 选中对象里的文字转曲、链接图嵌入。
    //   只处理选中的这两个对象（群组里递归），不碰整篇。
    var swapOutline = panelCfg.outlineText === true;
    var swapEmbed = panelCfg.embedImages === true;

    function zwsResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }

    // =====================================================
    // 前置检查
    // =====================================================
    if (app.documents.length === 0) {
        var noDoc = "请先打开一个 Illustrator 文档。";
        return zwsResult(0, true, noDoc);
    }

    var doc = app.activeDocument;
    var sel = doc.selection;
    if (!sel || sel.length < 2) {
        var few = "请先选中 2 个对象（第一个和第二个互换位置）。";
        return zwsResult(0, true, few);
    }

    // 参考线不该参与交换（原脚本同样先剔掉）—— 它会留在原地，还会顶掉"第二个对象"的位置
    deselectGuides(sel);
    sel = doc.selection;
    if (!sel || sel.length < 2) {
        var guideOnly = "选中的对象不足 2 个（参考线不参与换位置）。请再选一个对象后重试。";
        return zwsResult(0, true, guideOnly);
    }

    if (!swapX && !swapY && !swapOrder && scaleMode === "none" && !takeAnyStyle && !swapOutline && !swapEmbed) {
        var nothing = "X 轴、Y 轴、图层顺序、尺寸匹配、吸取属性、转曲/嵌入都没选，没有可执行的操作。";
        return zwsResult(0, true, nothing);
    }

    var dataA = getObjectData(sel[0]);
    var dataB = getObjectData(sel[1]);

    // v8.55: 基准三档 —— 左侧 / 右侧 / 较小；尺寸匹配和吸取属性共用同一个基准。
    //   · 左侧 / 右侧：按几何外框 left 判，两边 left 相同（上下摞着）时回落到第一个；
    //   · 较小：按面积比（几何 / 可视跟「对象尺寸」选择一致），小的那个当基准；面积相同也回落第一个。
    var baseIsA = true;
    if (baseOn === "left") {
        if (dataB.gBounds[0] < dataA.gBounds[0]) baseIsA = false;
    } else if (baseOn === "right") {
        if (dataB.gBounds[0] > dataA.gBounds[0]) baseIsA = false;
    } else {
        var areaA = useVisible ? dataA.vWidth * dataA.vHeight : dataA.gWidth * dataA.gHeight;
        var areaB = useVisible ? dataB.vWidth * dataB.vHeight : dataB.gWidth * dataB.gHeight;
        if (areaB < areaA) baseIsA = false;
    }

    // ===== v5.9: 尺寸匹配（先缩放，再重取边界）=====
    var scaledPct = 0;
    if (scaleMode !== "none") {
        var baseData = baseIsA ? dataA : dataB;
        var otherData = baseIsA ? dataB : dataA;

        var baseW = useVisible ? baseData.vWidth : baseData.gWidth;
        var baseH = useVisible ? baseData.vHeight : baseData.gHeight;
        var otherW = useVisible ? otherData.vWidth : otherData.gWidth;
        var otherH = useVisible ? otherData.vHeight : otherData.gHeight;

        var ratio = 1;
        if (otherW <= 0 || otherH <= 0 || baseW <= 0 || baseH <= 0) {
            ratio = 0;
        } else if (scaleMode === "width") {
            ratio = baseW / otherW;
        } else if (scaleMode === "height") {
            ratio = baseH / otherH;
        } else {
            ratio = Math.min(baseW / otherW, baseH / otherH);   // 等比不超出
        }

        if (!isFinite(ratio) || ratio <= 0) {
            var badSize = "尺寸异常，没法按「" + SCALE_CN[scaleMode] + "」缩放（对象宽或高为 0）。";
            return zwsResult(0, true, badSize);
        }
        if (ratio > 100 || ratio < 0.01) {
            var tooFar = "两个对象尺寸差得太多（约 " + Math.round(ratio * 100) + "%，已按缩放比例估算），已停下，避免把画面缩飞。请先手动调整其中一个。";
            return zwsResult(0, true, tooFar);
        }

        // 比例几乎为 1 就不动，省一次破坏性缩放（也省掉 0.1% 的抖动）
        if (Math.abs(ratio - 1) > 0.001) {
            var pct = ratio * 100;
            try {
                otherData.obj.resize(pct, pct, true, true, true, true, pct, Transformation.CENTER);
            } catch (eScale) {
                var scaleFail = "缩放失败：另一个对象被锁定或不可缩放。";
                return zwsResult(0, true, scaleFail);
            }
            scaledPct = pct;

            // ⚠ 关键：缩放改了左/上边缘，必须重新取一次边界，否则下面按旧边界算的位移会偏
            if (baseIsA) dataB = getObjectData(dataB.obj);
            else dataA = getObjectData(dataA.obj);
        }
    }

    // =====================================================
    // 交换
    // =====================================================
    // v6.4: 换位改成带失败原因/回滚的返回 —— 旧版 A 先动、B 后动，B 抛错时 A 已经挪走，
    //   只回一句"没换成功"，画面就停在错位状态，用户得自己撤回。
    var mv = { ok: true, reason: "" };
    if (swapX || swapY) {
        mv = swapPositions(dataA, dataB, swapX, swapY, !useVisible, refName, useOpaMask);
    }
    if (!mv.ok) {
        var moveFail = "位置没有换成功：" + (mv.reason || "两个对象中至少有一个被锁定或不可移动。");
        return zwsResult(0, true, moveFail);
    }

    if (swapOrder) {
        try {
            swapOrderInLayer(dataA.obj, dataB.obj);
        } catch (eOrder) { }
    }

    // ===== v6.0: 吸取属性（基准 → 另一个，照吸管的三个勾）=====
    //   外观走「临时图形样式」：AI 里没有直接复制外观的 API，借菜单命令
    //   Adobe New Style Shortcut 把基准外观存成样式，applyTo 到另一个，再删掉样式。
    //   字符/段落样式直接逐条属性复制（不新建样式，避免污染文档样式面板）。
    var styleCopied = [];
    var styleFailed = [];
    if (takeAnyStyle) {
        var styleSrc = baseIsA ? dataA.obj : dataB.obj;
        var styleDst = baseIsA ? dataB.obj : dataA.obj;

        if (takeAppearance) {
            if (copyAppearance(styleSrc, styleDst)) styleCopied.push("外观");
            else styleFailed.push("外观");
        }

        if (takeCharStyle || takeParaStyle) {
            var srcRange = textRangeOf(styleSrc);
            var dstRange = textRangeOf(styleDst);
            if (!srcRange || !dstRange) {
                // 有一边不是文字：字符/段落样式没处放，如实报出来
                if (takeCharStyle) styleFailed.push("字符样式");
                if (takeParaStyle) styleFailed.push("段落样式");
            } else {
                if (takeCharStyle) {
                    if (copyCharStyle(srcRange, dstRange)) styleCopied.push("字符样式");
                    else styleFailed.push("字符样式");
                }
                if (takeParaStyle) {
                    if (copyParaStyle(srcRange, dstRange)) styleCopied.push("段落样式");
                    else styleFailed.push("段落样式");
                }
            }
        }
    }

    // v6.3: 交换的同时转曲 / 嵌图（只处理选中的两个对象，直接用前面存下的引用）
    // v6.4: 传 dataA/dataB 本体而不是 obj —— 转曲会把文字框换成新组，
    //   新引用必须写回去，否则下面 app.selection 又拿旧引用赋值、转完一个对象都选不上。
    var prep = { text: 0, textFail: 0, img: 0, imgFail: 0, reason: "" };
    if (swapOutline || swapEmbed) {
        prep = prepSelection([dataA, dataB], swapOutline, swapEmbed);
    }

    // 换完保持选中（原脚本在 win.onClose 里也是这么做的）
    try { app.selection = [dataA.obj, dataB.obj]; } catch (eSel) { }
    try { app.redraw(); } catch (eRedraw) { }

    var axisText = (swapX && swapY) ? "X 轴 + Y 轴"
        : (swapX ? "X 轴" : (swapY ? "Y 轴" : (scaleMode !== "none" ? "仅尺寸匹配" : (swapOrder ? "仅图层顺序" : (takeAnyStyle ? "仅吸取属性" : "仅转曲/嵌入")))));
    var scaleText = scaledPct
        ? "，另一个对象缩放 " + Math.round(scaledPct * 10) / 10 + "%"
        : "";
    var tail = "（" + axisText + "，参考点 " + REF_CN[refIdx] + "，"
        + (useVisible ? "可视外框" : "几何外框") + scaleText + "）";
    if (swapOrder) tail += "，图层顺序已交换";
    if (styleCopied.length) tail += "，已吸取" + styleCopied.join("/");
    if (styleFailed.length) tail += "，" + styleFailed.join("/") + "没吸取成功（对象类型不支持）";
    if (swapOutline) {
        if (prep.text) tail += "，已转曲 " + prep.text + " 个文字";
        else if (!prep.textFail) tail += "，选中里没有文字（可能已经转曲）";
    }
    if (swapEmbed) {
        if (prep.img) tail += "，已嵌入 " + prep.img + " 张图";
        else if (!prep.imgFail) tail += "，选中里没有链接图";
    }
    if (prep.textFail || prep.imgFail) {
        tail += "，" + (prep.textFail + prep.imgFail) + " 项没成功";
        if (prep.reason) tail += "（" + prep.reason + "）";
    }
    tail += "。";

    var lead = (!swapX && !swapY && !swapOrder && scaleMode === "none" && !scaledPct)
        ? (takeAnyStyle ? "已按「基准」吸取属性" : "已转曲/嵌入，位置没动")
        : (swapX || swapY || swapOrder)
            ? "已交换 2 个对象的位置"
            : "已按「" + SCALE_CN[scaleMode] + "」缩放另一个对象";
    return zwsResult(2, false, lead + tail);

    // =====================================================
    // 工具函数（以下照原脚本，仅补 try/catch 与返回值）
    // =====================================================

    // 递归把参考线从选中集合里摘掉（群组里夹带的参考线也要摘）
    function deselectGuides(coll) {
        var item = null;
        for (var i = 0, len = coll.length; i < len; i++) {
            item = coll[i];
            if (item.typename === 'GroupItem' && item.pageItems.length) {
                deselectGuides(item.pageItems);
            } else if (
                (item.hasOwnProperty('guides') && item.guides)
                || (item.typename === 'CompoundPathItem' && item.pathItems.length && item.pathItems[0].guides)
            ) {
                try { item.selected = false; } catch (eG) { }
            }
        }
    }

    // v6.3: 只处理传进来的对象（群组递归）—— 文字转曲 / 链接图嵌入。
    //   不再读 app.selection：位置换完后引用可能已失效，直接吃前面存下的对象最稳。
    // v6.4: 顶层收 dataA/dataB 本身，转曲后把 createOutline() 的新引用写回 data.obj。
    function prepSelection(datas, doOutline, doEmbed) {
        var res = { text: 0, textFail: 0, img: 0, imgFail: 0, reason: "" };
        var texts = [], placed = [];
        var i, d, item;

        for (i = 0; i < datas.length; i++) {
            d = datas[i];
            if (!d || !d.obj) continue;
            item = d.obj;
            try {
                if (isTextItem(item)) {
                    if (!doOutline) continue;
                    try { d.obj = item.createOutline() || item; res.text++; }
                    catch (eT) { res.textFail++; if (!res.reason) res.reason = errText(eT); }
                } else if (isPlacedItem(item)) {
                    if (!doEmbed) continue;
                    try { item.embed(); res.img++; }
                    catch (eI) { res.imgFail++; if (!res.reason) res.reason = errText(eI); }
                } else if (item.typename === 'GroupItem') {
                    collect(item.pageItems);   // 组里的子对象原地替换，父级引用不用改
                }
            } catch (eTop) { }
        }

        if (doOutline) {
            for (i = 0; i < texts.length; i++) {
                try { texts[i].createOutline(); res.text++; }
                catch (eT2) { res.textFail++; if (!res.reason) res.reason = errText(eT2); }
            }
        }
        if (doEmbed) {
            for (i = 0; i < placed.length; i++) {
                try { placed[i].embed(); res.img++; }
                catch (eI2) { res.imgFail++; if (!res.reason) res.reason = errText(eI2); }
            }
        }
        return res;

        function collect(coll) {
            for (var k = 0, len = coll.length; k < len; k++) {
                var item = null;
                try { item = coll[k]; } catch (e0) { continue; }
                if (!item) continue;
                try {
                    if (isTextItem(item)) texts.push(item);
                    else if (isPlacedItem(item)) placed.push(item);
                    else if (item.typename === 'GroupItem') collect(item.pageItems);
                } catch (e1) { }
            }
        }
    }

    function errText(e) {
        try { return String(e && e.message ? e.message : e); } catch (e0) { return "未知错误"; }
    }

    // ⚠ 2026-12-10（AI 28.0.0 实测）：文字框的 typename 是 "TextFrame"，
    //   不是文档里的 "TextFrameItem"。只认旧名 ⇒ 转曲和字符样式永远找不到文字、
    //   静默什么都不做（用户反馈「点文字转曲没反应」就是这个）。
    //   现在两种写法都认，再加 textRange + createOutline 双重特征兜底。
    function isTextItem(item) {
        try {
            var tn = item.typename;
            if (tn === 'TextFrame' || tn === 'TextFrameItem' || tn === 'TextPath') return true;
            return item.hasOwnProperty('textRange') && item.hasOwnProperty('createOutline');
        } catch (e) { return false; }
    }

    function isPlacedItem(item) {
        try {
            if (item.typename === 'PlacedItem') return true;
            return item.hasOwnProperty('embed') && item.hasOwnProperty('file');
        } catch (e) { return false; }
    }

    // v6.3: 取文字范围（文本框 / 路径文字都支持）
    function textRangeOf(item) {
        try {
            if (item && isTextItem(item)) return item.textRange;
        } catch (e) { }
        return null;
    }

    // v6.0: 外观复制 —— 借「新建图形样式」菜单命令把基准外观存成临时样式，
    //   applyTo 到另一个对象后立刻删掉，不在图形样式面板里留垃圾。
    function copyAppearance(src, dst) {
        var docRef = app.activeDocument;
        var oldSel = null, oldLevel = app.userInteractionLevel, tempStyle = null;
        try { oldSel = docRef.selection; } catch (e0) { }
        var nBefore = docRef.graphicStyles.length;
        try {
            app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
            docRef.selection = [src];
            app.executeMenuCommand('Adobe New Style Shortcut');
            if (docRef.graphicStyles.length <= nBefore) return false;
            tempStyle = docRef.graphicStyles[docRef.graphicStyles.length - 1];
            tempStyle.applyTo(dst, true);
            try { tempStyle.remove(); } catch (eRm) { }
            return true;
        } catch (e) {
            if (tempStyle) { try { tempStyle.remove(); } catch (eRm2) { } }
            return false;
        } finally {
            try { app.userInteractionLevel = oldLevel; } catch (eL) { }
            try { docRef.selection = oldSel; } catch (eS) { }
        }
    }

    // v6.0: 字符样式（对应吸管里的「字符样式」）—— 逐条属性赋值，能写的算成功
    function copyCharStyle(srcRange, dstRange) {
        var props = ["textFont", "size", "leading", "tracking", "kerning", "horizontalScale", "verticalScale",
            "baselineShift", "capitalization", "underline", "strikeThrough",
            "fillColor", "strokeColor", "stroked", "strokeWidth"];
        var ok = 0;
        for (var i = 0; i < props.length; i++) {
            try { dstRange.characterAttributes[props[i]] = srcRange.characterAttributes[props[i]]; ok++; } catch (e) { }
        }
        return ok > 0;
    }

    // v6.0: 段落样式（对应吸管里的「段落样式」）
    function copyParaStyle(srcRange, dstRange) {
        var props = ["justification", "firstLineIndent", "leftIndent", "rightIndent",
            "spaceBefore", "spaceAfter", "hyphenation", "hyphenationZone", "autoLeading"];
        var ok = 0;
        for (var i = 0; i < props.length; i++) {
            try { dstRange.paragraphAttributes[props[i]] = srcRange.paragraphAttributes[props[i]]; ok++; } catch (e) { }
        }
        return ok > 0;
    }

    function getObjectData(obj) {
        var data = { obj: obj };
        data.gBounds = getVisibleBounds(obj, 'geometricBounds');
        data.gWidth = data.gBounds[2] - data.gBounds[0];
        data.gHeight = data.gBounds[1] - data.gBounds[3];
        data.vBounds = getVisibleBounds(obj, 'visibleBounds');
        data.vWidth = data.vBounds[2] - data.vBounds[0];
        data.vHeight = data.vBounds[1] - data.vBounds[3];
        return data;
    }

    // 真正的外框：群组要递归并集，剪切群组要取剪切路径 —— 直接读 group.visibleBounds 在旧版上不准
    function getVisibleBounds(obj, bndsType) {
        if (arguments.length == 1 || bndsType == undefined) bndsType = 'geometricBounds';
        var docRef = app.activeDocument;
        var bnds, clippedItem, tmpItem, tmpLayer;
        var curItem;
        if (obj.typename === 'GroupItem') {
            if (obj.clipped) {
                // v6.4: 整段走 try/finally —— 拆复合路径要临时建图层 + 复制一份，
                //   旧写法只在正常路径上 remove；中间任一步抛错（noCompoundPath / group /
                //   取 app.selection）就会把空图层和副本永久留在用户文档里。
                try {
                    for (var i = 0; i < obj.pageItems.length; i++) {
                        curItem = obj.pageItems[i];
                        if (curItem.clipping) {
                            clippedItem = curItem;
                            break;
                        } else if (curItem.typename === 'CompoundPathItem') {
                            if (!curItem.pathItems.length) {
                                tmpLayer = docRef.layers.add();
                                tmpItem = curItem.duplicate(tmpLayer);
                                app.executeMenuCommand('deselectall');
                                tmpItem.selected = true;
                                app.executeMenuCommand('noCompoundPath');
                                tmpLayer.hasSelectedArtwork = true;
                                app.executeMenuCommand('group');
                                clippedItem = app.selection[0];
                                break;
                            } else if (curItem.pathItems[0].clipping) {
                                clippedItem = curItem;
                                break;
                            }
                        }
                    }
                    if (!clippedItem) clippedItem = obj.pageItems[0];
                    bnds = clippedItem[bndsType];
                } catch (eClip) {
                    bnds = null;
                } finally {
                    if (tmpLayer) {
                        try { tmpLayer.remove(); } catch (eRm) { }
                        tmpLayer = undefined;
                    }
                }
                // 兜底：剪切路径拿不到就退回整组外框，别把 undefined 传下去算成 NaN
                if (!bnds) {
                    try { bnds = obj[bndsType]; } catch (eFb) { bnds = [0, 0, 0, 0]; }
                }
            } else {
                var subObjBnds;
                var allBoundPoints = [[], [], [], []];
                for (var j = 0; j < obj.pageItems.length; j++) {
                    curItem = obj.pageItems[j];
                    subObjBnds = getVisibleBounds(curItem, bndsType);
                    allBoundPoints[0].push(subObjBnds[0]);
                    allBoundPoints[1].push(subObjBnds[1]);
                    allBoundPoints[2].push(subObjBnds[2]);
                    allBoundPoints[3].push(subObjBnds[3]);
                }
                bnds = [
                    Math.min.apply(Math, allBoundPoints[0]),
                    Math.max.apply(Math, allBoundPoints[1]),
                    Math.max.apply(Math, allBoundPoints[2]),
                    Math.min.apply(Math, allBoundPoints[3])
                ];
            }
        } else {
            bnds = obj[bndsType];
        }
        return bnds;
    }

    /**
     * 按参考点算两组互逆的位移，然后 A 移过去、B 反向移回来。
     * v5.7: 改成返回成败 —— 原脚本 catch(err){} 吞掉异常，锁定的对象也会被当成"换好了"。
     */
    function swapPositions(dataA, dataB, isX, isY, isGeometric, ref, isUseAction) {
        var deltaX = isX ? (isGeometric ? dataB.gBounds[0] - dataA.gBounds[0] : dataB.vBounds[0] - dataA.vBounds[0]) : 0;
        var deltaY = isY ? (isGeometric ? dataB.gBounds[1] - dataA.gBounds[1] : dataB.vBounds[1] - dataA.vBounds[1]) : 0;

        var deltaWidth = isGeometric ? dataB.gWidth - dataA.gWidth : dataB.vWidth - dataA.vWidth;
        var deltaHeight = isGeometric ? dataA.gHeight - dataB.gHeight : dataA.vHeight - dataB.vHeight;

        var offsetX = isX ? deltaWidth * 0.5 : 0;
        var offsetY = isY ? (isGeometric ? dataB.gHeight - dataA.gHeight : dataB.vHeight - dataA.vHeight) * 0.5 : 0;

        var translateX = 0;
        var translateY = 0;

        switch (ref) {
            case 'TOPLEFT':
                translateX = deltaX; translateY = deltaY; break;
            case 'TOP':
                translateX = deltaX + offsetX; translateY = deltaY; break;
            case 'TOPRIGHT':
                translateX = deltaWidth + deltaX; translateY = deltaY; break;
            case 'LEFT':
                translateX = deltaX; translateY = deltaY - offsetY; break;
            case 'CENTER':
                translateX = deltaX + offsetX; translateY = deltaY - offsetY; break;
            case 'RIGHT':
                translateX = deltaWidth + deltaX; translateY = deltaY - offsetY; break;
            case 'BOTTOMLEFT':
                translateX = deltaX; translateY = deltaHeight + deltaY; break;
            case 'BOTTOM':
                translateX = deltaX + offsetX; translateY = deltaHeight + deltaY; break;
            case 'BOTTOMRIGHT':
                translateX = deltaWidth + deltaX; translateY = deltaHeight + deltaY; break;
            default:
                break;
        }

        if (!isUseAction) {
            // v6.4: 预检 + 回滚。translate 是"先 A 后 B"，B 一旦抛错 A 已经挪走了；
            //   旧版直接 return false，画面就停在"换了一半"的错位状态，提示还说没换成。
            if (!canMoveItem(dataA.obj)) {
                return { ok: false, reason: "第一个对象被锁定或隐藏，换不了。" };
            }
            if (!canMoveItem(dataB.obj)) {
                return { ok: false, reason: "第二个对象被锁定或隐藏，换不了。" };
            }
            try {
                dataA.obj.translate(translateX, translateY);
            } catch (errA) {
                return { ok: false, reason: "第一个对象移动失败（被锁定？），位置没有改动。" };
            }
            try {
                dataB.obj.translate(-translateX, -translateY);
            } catch (errB) {
                // 把 A 挪回去，别留下半完成状态
                try { dataA.obj.translate(-translateX, -translateY); } catch (eRoll) { }
                return { ok: false, reason: "第二个对象移动失败（被锁定？），已把第一个挪回原位。" };
            }
            return { ok: true, reason: "" };
        }

        // 带不透明度蒙版的对象：直接 translate 蒙版不跟走，只能借 Action 做一次「移动」
        var moveAct = {
            set: 'SwapObjects',
            nameA: 'MoveFirst',
            nameB: 'MoveSecond',
            path: Folder.myDocuments + '/Adobe Scripts/'
        };

        try { app.unloadAction(moveAct.set, ''); } catch (errUnload) { }

        var sf = doc.scaleFactor ? doc.scaleFactor : 1;   // 大画布模式下动作里的单位会被换算
        var tmpLay = null;
        try {
            tmpLay = doc.layers.add();
            addMoveAct(moveAct, translateX * sf, translateY * sf);
            app.executeMenuCommand('deselectall');

            dataA.obj = moveObjectViaAction(dataA.obj, tmpLay, moveAct.nameA, moveAct.set);
            dataB.obj = moveObjectViaAction(dataB.obj, tmpLay, moveAct.nameB, moveAct.set);

            tmpLay.remove();
            dataA.obj.selected = true;
            dataB.obj.selected = true;
            try { app.unloadAction(moveAct.set, ''); } catch (errUnload2) { }
            return { ok: true, reason: "" };
        } catch (errAct) {
            try { if (tmpLay) tmpLay.remove(); } catch (errLay) { }
            try { app.unloadAction(moveAct.set, ''); } catch (errUnload3) { }
            return { ok: false, reason: "带蒙版的移动失败：" + errText(errAct) };
        }
    }

    // v6.4: 位移前的可移动性检查（locked / hidden 都能让 translate 抛错）
    function canMoveItem(obj) {
        try { if (obj.locked) return false; } catch (e0) { }
        try { if (obj.hidden) return false; } catch (e1) { }
        return true;
    }

    function addMoveAct(action, x, y) {
        var aX = parseFloat(x) + (/\./.test('' + x) ? '' : '.0');
        var aY = parseFloat(y) + (/\./.test('' + y) ? '' : '.0');
        var bX = parseFloat(-x) + (/\./.test('' + x) ? '' : '.0');
        var bY = parseFloat(-y) + (/\./.test('' + y) ? '' : '.0');

        var str = [
            '/version 3',
            '/name [' + action.set.length + ' ' + ascii2Hex(action.set) + ']',
            '/isOpen 1',
            '/actionCount 2',
            '/action-1 {',
            '/name [' + action.nameA.length + ' ' + ascii2Hex(action.nameA) + ']',
            '  /keyIndex 0',
            '  /colorIndex 0',
            '  /isOpen 1',
            '  /eventCount 1',
            '  /event-1 {',
            '    /useRulersIn1stQuadrant 0',
            '    /internalName (adobe_move)',
            '    /localizedName [ 4',
            '      4d6f7665',
            '    ]',
            '    /isOpen 1',
            '    /isOn 1',
            '    /hasDialog 1',
            '    /showDialog 0',
            '    /parameterCount 3',
            '    /parameter-1 {',
            '      /key 1752136302',
            '      /showInPalette 4294967295',
            '      /type (unit real)',
            '      /value ' + aX,
            '      /unit 592476268',
            '    }',
            '    /parameter-2 {',
            '      /key 1987339116',
            '      /showInPalette 4294967295',
            '      /type (unit real)',
            '      /value ' + aY,
            '      /unit 592476268',
            '    }',
            '    /parameter-3 {',
            '      /key 1668247673',
            '      /showInPalette 4294967295',
            '      /type (boolean)',
            '      /value 0',
            '    }',
            '  }',
            '}',
            '/action-2 {',
            '/name [' + action.nameB.length + ' ' + ascii2Hex(action.nameB) + ']',
            '  /keyIndex 0',
            '  /colorIndex 0',
            '  /isOpen 1',
            '  /eventCount 1',
            '  /event-1 {',
            '    /useRulersIn1stQuadrant 0',
            '    /internalName (adobe_move)',
            '    /localizedName [ 4',
            '      4d6f7665',
            '    ]',
            '    /isOpen 1',
            '    /isOn 1',
            '    /hasDialog 1',
            '    /showDialog 0',
            '    /parameterCount 3',
            '    /parameter-1 {',
            '      /key 1752136302',
            '      /showInPalette 4294967295',
            '      /type (unit real)',
            '      /value ' + bX,
            '      /unit 592476268',
            '    }',
            '    /parameter-2 {',
            '      /key 1987339116',
            '      /showInPalette 4294967295',
            '      /type (unit real)',
            '      /value ' + bY,
            '      /unit 592476268',
            '    }',
            '    /parameter-3 {',
            '      /key 1668247673',
            '      /showInPalette 4294967295',
            '      /type (boolean)',
            '      /value 0',
            '    }',
            '  }',
            '}'
        ].join('');
        createAction(str, action.set, action.path);
    }

    function createAction(str, set, path) {
        if (!Folder(path).exists) Folder(path).create();
        var f = new File('' + path + '/' + set + '.aia');
        f.open('w');
        f.write(str);
        f.close();
        app.loadAction(f);
        f.remove();
    }

    function ascii2Hex(hex) {
        return hex.replace(/./g, function (a) {
            return a.charCodeAt(0).toString(16);
        });
    }

    function moveObjectViaAction(obj, target, name, set) {
        var tmpObj = obj.parent.pathItems.add();
        tmpObj.move(obj, ElementPlacement.PLACEBEFORE);
        obj.move(target, ElementPlacement.PLACEATBEGINNING);

        obj.selected = true;
        try { app.doScript(name, set); } catch (err) { }

        obj = app.selection[0];
        obj.move(tmpObj, ElementPlacement.PLACEBEFORE);
        tmpObj.move(target, ElementPlacement.PLACEATBEGINNING);
        app.executeMenuCommand('deselectall');

        return obj;
    }

    // 图层内前后顺序互换：借一个临时路径当"占位"，三步把 A、B 对调。
    // v8.49: 只在同一父容器（图层/组）内互换；跨图层时若直接 move 会把 A 挪进 B 的图层，这里直接跳过。
    function swapOrderInLayer(objA, objB) {
        var pA = null, pB = null;
        try { pA = objA.parent; pB = objB.parent; } catch (eP) { return; }
        if (!pA || !pB) return;
        var sameP = (pA === pB);
        try { if (pA.uuid && pB.uuid) sameP = (pA.uuid === pB.uuid); } catch (eU) { }
        if (!sameP) return;
        try { if (pA.locked === true || pA.hidden === true) return; } catch (eL) { }
        var tmpObj = pA.pathItems.add();
        tmpObj.move(objA, ElementPlacement.PLACEBEFORE);
        objA.move(objB, ElementPlacement.PLACEBEFORE);
        objB.move(tmpObj, ElementPlacement.PLACEBEFORE);
        tmpObj.remove();
    }
}
