#target illustrator
// v8.49: 物流码字体名内存表缓存（仅字体总数变化时重建）
// v8.59: 物流码黑条复合路径填色修正（fillColor / filled / stroked / closed 设在子 pathItems 上）
// v8.60: 物流码文字居中加固（justification 重试 + 按 geometricBounds 平移居中）
var __ZW_LOG_FONT_TABLE = { total: -1, items: null };

function ZW_barcodeGeneratorRun(panelCfg) {
    panelCfg = panelCfg || {};

    // 2026-09-11 (v2.3): 结果协议。返回值固定为 ZW1|生成数量|业务失败0/1|展示文案,
    // 前端(js/runner.js)读前两个字段判断"生成几个/是否失败", 不再去正则匹配下面
    // 那些给用户看的句子——否则哪天改一句文案, 前端的"累计生成"和"失败标红"就会静默失效。
    function zwsResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }

    // =====================================================
    // 检查文档
    // =====================================================
    if (app.documents.length === 0) {
        // v8.3: 不再弹 alert 模态框，统一走 ZW1 业务失败由面板状态行标红
        return zwsResult(0, true, "请先打开一个 Illustrator 文档。"); // 业务失败 → 前端标红
    }

    var doc = app.activeDocument;
    var outlineText = panelCfg.outlineText !== false;
    var keepBackground = panelCfg.keepBackground !== false;
    var rawInput = String(panelCfg.codes || "");

    // =====================================================
    // v6.8: 条码宽度按各自的位数单独算，单模块一律 ≥ 0.21mm
    // -----------------------------------------------------
    // Code128 每个字符固定占 11 个模块，字母和数字**一样宽**（不像别的码制按字符类型变宽），
    // 加上起始符/校验符/终止符共 35 个模块。所以 13 位的 WSX00001WAW01 = 11×13+35 = 178 模块。
    // 旧版把条码宽写死 30mm ⇒ 单模块 30÷178 = 0.169mm，低于 Code128 建议的 0.25mm、
    // 也低于扫描枪可靠下限 0.19mm —— 13 位以上基本扫不出来，而且把标签整体放大也没用
    // （宽度是脚本内部常量）。
    // v6.7: 改成每条码按自己的位数算（用户实测: 长短不一的码放进同一批，出来却一样宽）。
    // v6.8: 密度目标提到 0.21mm，且条码宽一律**向上取整到整毫米**（34.1 → 35），
    //   取整只会变宽不会变窄，所以实际单模块必然 ≥ 0.21。
    var MODULE_MM = 0.21;        // 单模块下限(mm)，实际因取整会略大
    var BAR_PADDING_MM = 2;      // 条码左右各留 1mm 白边
    var MIN_LABEL_MM = 32;       // 老标签纸是 32mm，别缩到比它还窄
    var MAX_LABEL_MM = 80;       // 再宽一张标签就顶满 A4 宽度了

    // 某一条码该用多宽的标签(mm)：条码宽向上取整，两侧各补 1mm 白边
    function labelWidthFor(len) {
        var modules = 11 * len + 35;
        var bar = Math.ceil(modules * MODULE_MM);
        var label = bar + BAR_PADDING_MM;
        return label < MIN_LABEL_MM ? MIN_LABEL_MM : label;
    }

    // 80mm 上限支持到多少位（逐位试，不靠公式反推，免得取整方向算错）
    var MAX_CODE_LEN = 1;
    while (labelWidthFor(MAX_CODE_LEN + 1) <= MAX_LABEL_MM && MAX_CODE_LEN < 200) {
        MAX_CODE_LEN++;
    }
    // =====================================================
    // 数据清洗
    // =====================================================
    var rawLines = rawInput.split(/[\r\n]+/);

    var codeList = [];
    var badLines = []; // 2026-09-11: 含非法字符的行(旧版会把字符静默抹掉)
    var longLines = []; // v6.6: 超长(密度不够)的行

    for (var i = 0; i < rawLines.length; i++) {

        var code = rawLines[i];

        // 去除首尾空格
        code = code.replace(/^\s+|\s+$/g, "");

        if (code.length === 0) {
            continue;
        }

        // 2026-09-11 修复: 旧版这里用 code.replace(/[^\x20-\x7E]/g, "") 把中文、
        // 全角字符悄悄删掉——粘贴 "AB中C" 会生成 "ABC" 的条码(与实际编码不符)
        // 且没有任何提示,印出来才发现。现在检出即跳过该行并回报:
        // 宁可不出,不出错。
        if (/[^\x20-\x7E]/.test(code)) {
            badLines.push({ line: i + 1, code: code });
            continue;
        }

        // v6.6: 太长的码在 80mm 标签里密度不够，扫不出来。以前照样生成(印出来是废码)，
        // 现在单独拦下并说明需要多少毫米，其余行照常生成。
        if (code.length > MAX_CODE_LEN) {
            longLines.push({ line: i + 1, code: code, len: code.length });
            continue;
        }

        codeList.push(code);
    }

    if (codeList.length === 0) {
        var emptyMsg = "没有检测到有效代码。";
        if (badLines.length > 0) emptyMsg += "含非法字符的行：" + badLinesText(badLines) + "。";
        if (longLines.length > 0) emptyMsg += "超出 " + MAX_CODE_LEN + " 位的行：" + longLinesText(longLines) + "。";
        return zwsResult(0, true, emptyMsg);
    }

    // 超长行摘要: "第 3 行「非常长的编码…」(30 位, 需要 63 mm)"
    function longLinesText(list) {
        if (!list || list.length === 0) return "";
        var parts = [];
        for (var lj = 0; lj < list.length && lj < 3; lj++) {
            var one = list[lj].code;
            if (one.length > 16) one = one.substring(0, 16) + "…";
            var needMm = labelWidthFor(list[lj].len);
            parts.push("第 " + list[lj].line + " 行「" + one + "」（" + list[lj].len + " 位，需要 " + needMm + " mm）");
        }
        if (list.length > 3) parts.push("等 " + list.length + " 行");
        return parts.join("、");
    }

    // 非法字符行摘要(最多列 3 行): "第 2 行「AB中C」、第 5 行「１２３」"
    function badLinesText(list) {
        if (!list || list.length === 0) return "";
        var parts = [];
        for (var bi = 0; bi < list.length && bi < 3; bi++) {
            var one = list[bi].code;
            if (one.length > 16) one = one.substring(0, 16) + "…";
            parts.push("第 " + list[bi].line + " 行「" + one + "」");
        }
        if (list.length > 3) parts.push("等 " + list.length + " 行");
        return parts.join("、");
    }

    // =====================================================
    // 获取当前活动图层
    // =====================================================
    var workLayer = doc.activeLayer;

    // 安全检查：确保当前图层没有被锁定且可见
    if (workLayer.locked || !workLayer.visible) {
        var lockMsg = "当前选中的图层已被锁定或隐藏，请解锁或选择其他图层后，再点「生成物流码」。";
        return zwsResult(0, true, lockMsg); // 业务失败 → 前端标红(旧版只回传文本,前端一律当成功)
    }

    // =====================================================
    // 工具函数
    // =====================================================
    function mm(v) {
        return v * 72 / 25.4;
    }

    // 2026-09-14 (v2.6): 文字属性设置 + PARM 抖动重试。
    // 真机报过 Error 1200 / 1346458189 ('PARM') at attr.size = 7.5 —— 这是 Illustrator
    // ExtendScript 有名的抖动(Adobe KB: 同一 session 反复跑脚本致引擎状态累积/全局污染;
    // uservoice: 循环里 setter 偶发 PARM, 社区还有"隔次失败"的实例), 与设的值无关。
    // 对策三条: ①失败就重新取一次 textRange 再试(最多 3 次)——抖动常表现为引用失效;
    // ②字体先设、字号/颜色后设(属性 setter 在"当前字体不可用"的上下文里更容易抛);
    // ③三次都失败也不往外抛, 由调用方计数并回报 —— 不让一个属性把整批条码带崩。
    // (旧版是裸赋值, 一抛就整批中断: 前面的黑白条已画出、后面所有条码的数字全没有,
    //  面板还只显示"执行失败", 用户看不出到底哪一步断了。)
    function setTextAttributes(frame, font, sizePt) {

        // v3.2: 目标字体名先取出来, 用于设置后的回读校验
        var want = "";
        if (font) {
            try { want = String(font.name || ""); } catch (eName) {}
        }

        for (var attempt = 0; attempt < 3; attempt++) {
            try {
                var tr = frame.textRange;              // 每轮重取, 不用上一轮的引用
                if (font) {
                    tr.characterAttributes.textFont = font;
                }
                tr.characterAttributes.size = sizePt;
                tr.characterAttributes.fillColor = black;
                tr.characterAttributes.strokeWeight = 0;

                // v3.2: 回读校验 —— "赋值没抛错"不等于"字体真的生效"。
                // 衬线体事故(2026-10-21)就是这样漏过去的: 属性 set 成功了, 但 AI 里该字体
                // 其实是占位/不可用, 文字回退成默认字体, 而脚本以为一切正常。
                if (font) {
                    var applied = "";
                    try { applied = String(tr.characterAttributes.textFont.name || ""); }
                    catch (eRead) { return 1; }        // 读不下名字 ⇒ 保守当成功(宁可漏报不误报)
                    if (want && applied && applied !== want) return 2;   // 赋上了却没生效
                }
                return 1;
            } catch (eAttr) {}
        }

        return 0;
    }

    // =====================================================
    // 参数（v6.7: 每条码按自己的位数算宽度；整批左对齐，左边留一份空白）
    // =====================================================
    var maxCodeLen = 0;
    for (var lc = 0; lc < codeList.length; lc++) {
        if (codeList[lc].length > maxCodeLen) maxCodeLen = codeList[lc].length;
    }
    // 本批最宽的那条决定整体左边界 —— 宽度不一样时靠左对齐，不然参差的左边缘很难看
    var maxLabelMm = labelWidthFor(maxCodeLen);

    var labelHmm = 11;

    var labelH = mm(labelHmm);
    var barH = mm(6.2);

    var barOffsetX = mm(1);
    var barTopMargin = mm(0.7);

    var spacingY = mm(15);

    // 整体内容下移 0.4mm（白底不动）
    var contentShiftY = mm(0.4);

    // =====================================================
    // 获取画板中心
    // =====================================================
    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()];
    var rect = ab.artboardRect;

    var centerX = (rect[0] + rect[2]) / 2;
    var centerY = (rect[1] + rect[3]) / 2;

    // v6.7: 整批的左边缘。宽度不再统一，靠左对齐才不会出现参差的左边界；
    // 以本批最宽那条居中于画板来定这个左边界。
    var baseLeftX = centerX - mm(maxLabelMm) / 2;

    // =====================================================
    // 颜色
    // =====================================================
    var black = new CMYKColor();
    black.black = 100;

    var white = new CMYKColor();
    white.black = 0;

    // =====================================================
    // Code128 Pattern
    // =====================================================
    var patterns = [
        "212222","222122","222221","121223","121322","131222",
        "122213","122312","132212","221213","221312","231212",
        "112232","122132","122231","113222","123122","123221",
        "223211","221132","221231","213212","223112","312131",
        "311222","321122","321221","312212","322112","322211",
        "212123","212321","232121","111323","131123","131321",
        "112313","132113","132311","211313","231113","231311",
        "112133","112331","132131","113123","113321","133121",
        "313121","211331","231131","213113","213311","213131",
        "311123","311321","331121","312113","312311","332111",
        "314111","221411","431111","111224","111422","121124",
        "121421","141122","141221","112214","112412","122114",
        "122411","142112","142211","241211","221114","413111",
        "241112","134111","111242","121142","121241","114212",
        "124112","124211","411212","421112","421211","212141",
        "214121","412121","111143","111341","131141","114113",
        "114311","411113","411311","113141","114131","311141",
        "411131","211412","211214","211232","2331112"
    ];

    // =====================================================
    // 查找字体（v3.3: 只认两个名字，其他字体一概不用）
    // 2026-10-22 用户要求: 优先 FZHTJW--GB1-0(方正黑体简体), 其次 FZHTK--GBK1-0(方正黑体_GBK);
    // 这两个都没有就**不要用别的字体**, 直接不生成并提示去装字体。
    // 起因: v3.2 的"扫 app.textFonts 找带 黑/Hei 的字体"在真机上误命中了
    // FZBAOHTS--GB1-0(方正报宋一类) —— 条码数字变成别的字体, 比原来用默认字体更难发现。
    // 结论: 与其猜, 不如只认用户指定的两个。宁可不出, 不出错。
    // ⚠ v2.5 那套"占位条目"判据(style 空且 family 空/等于名字 ⇒ 当作没装)已撤:
    //   它对中文字体极易误杀(很多中文 TTF 的 style 就是空)。改用**设置后回读字体名**来验真伪,
    //   见 setTextAttributes 的 return 2 分支。
    // =====================================================
    var FONT_TARGETS = [
        "FZHTJW--GB1-0",   // 方正黑体简体  —— 首选
        "FZHTK--GBK1-0"    // 方正黑体_GBK   —— 次选
    ];
    // 后缀(GB1-0 / GBK1-0)可能因版本不同, 所以窄扫时按族前缀认; 但**只认这两个族**
    var FONT_PREFIXES = ["FZHTJW", "FZHTK"];

    var fontScan = { total: 0 };

    function fontNameOf(f) {
        try { return String(f.name || ""); } catch (e0) { return ""; }
    }

    function findFont() {

        var i, f;

        // ① 精确 PostScript 名
        for (i = 0; i < FONT_TARGETS.length; i++) {
            f = null;
            try { f = app.textFonts.getByName(FONT_TARGETS[i]); } catch (eGet) {}
            if (f) return f;
        }

        // ② 窄扫描: 只认 FZHTJW / FZHTK 两个族, 按上面 FONT_PREFIXES 的顺序优先
        // v8.49: 全机字体只读一遍名字进内存表，不再按前缀 × 字体总数反复跨进程取值
        var total = 0, fonts = null;
        try { fonts = app.textFonts; total = fonts.length; } catch (eLen) { return null; }
        if (!total || total < 1) return null;
        fontScan.total = total;

        var table = __ZW_LOG_FONT_TABLE;
        if (!table.items || table.total !== total) {
            var items = [], j;
            for (j = 0; j < total; j++) {
                f = null;
                try { f = fonts[j]; } catch (e1) { f = null; }
                if (!f) continue;
                items.push({ font: f, upper: fontNameOf(f).toUpperCase() });
            }
            table.items = items;
            table.total = total;
        }
        var rows = table.items, nRows = rows.length;

        for (var t = 0; t < FONT_PREFIXES.length; t++) {
            var prefix = FONT_PREFIXES[t];
            for (i = 0; i < nRows; i++) {
                if (rows[i].upper.indexOf(prefix) !== 0) continue;
                return rows[i].font;
            }
        }

        return null;
    }

    var barcodeFont = findFont();
    var fontMissing = !barcodeFont;

    // v3.3: 两个指定字体都没有 ⇒ 不生成, 而不是偷偷换成别的字体
    if (fontMissing) {
        var missMsg = "未找到 方正黑体简体（" + FONT_TARGETS[0] + "）或 方正黑体_GBK（" + FONT_TARGETS[1] + "）。"
            + "按设置不会用其他字体代替，本次未生成。请安装其中一个字体后重试。"
            + (fontScan.total > 0 ? "（已扫全部 " + fontScan.total + " 条字体）" : "");
        return zwsResult(0, true, missMsg);
    }

    // =====================================================
    // 生成单个条码
    // =====================================================
    function generateBarcode(code, index, firstTopY) {

        var group = workLayer.groupItems.add();
        group.name = "条码_" + code;

        // v6.7: 宽度按这条码自己的位数算 —— 长码宽、短码窄，不再整批一个宽度。
        // 左边缘统一钉在 baseLeftX（由本批最宽的那条决定），宽度变化只往右长。
        var itemLabelMm = labelWidthFor(code.length);
        var labelW = mm(itemLabelMm);
        var barW = mm(itemLabelMm - BAR_PADDING_MM);

        var startX = baseLeftX;
        var startY = firstTopY - (index * spacingY);   // v2.2: 起排点由调用方算好(可接在已有条码下方)

        // -----------------------------
        // Code128B 编码
        // -----------------------------
        var codes = [104];

        // 2026-09-11 (v2.3): 这里原本还有一段 ascii 越界的兜底与弹窗, 但上面已经按
        // \x20-\x7E 过滤过 codeList, 每行的 ascii 必然落在 32..126, 那段永远不会执行;
        // 真执行到还会留下一个空组、让后面的计数虚高。已删除。
        for (var i = 0; i < code.length; i++) {
            codes.push(code.charCodeAt(i) - 32);
        }

        // 校验位
        var sum = 104;
        for (var j = 1; j < codes.length; j++) {
            sum += codes[j] * j;
        }

        codes.push(sum % 103);
        codes.push(106);

        // -----------------------------
        // 模块计算
        // -----------------------------
        var modules = [];
        var total = 0;

        for (var a = 0; a < codes.length; a++) {
            var p = patterns[codes[a]];
            for (var b = 0; b < p.length; b++) {
                var n = parseInt(p.charAt(b), 10);
                modules.push(n);
                total += n;
            }
        }

        var moduleW = barW / total;

        // -----------------------------
        // 白底 (根据用户勾选决定是否生成)
        // -----------------------------
        var bg;
        if (keepBackground) {
            bg = group.pathItems.rectangle(
                startY,
                startX,
                labelW,
                labelH
            );

            bg.filled = true;
            bg.stroked = false;
            bg.fillColor = white;
        }

        // -----------------------------
        // 条码（v8.49: 所有黑条合并到一个复合路径，不再每根黑条建一个独立路径组）
        // -----------------------------
        var x = startX + barOffsetX;
        var blackBar = true;
        var barTopY = startY - barTopMargin - contentShiftY;
        var cpBars = null;
        try { if (group.compoundPathItems) cpBars = group.compoundPathItems.add(); } catch (eCp) { cpBars = null; }

        var barsDrawn = false;
        if (cpBars) {
            try {
                var cpX = x;
                var cpBlack = true;
                var firstBarPath = null;
                for (var k = 0; k < modules.length; k++) {
                    var cw = modules[k] * moduleW;
                    if (cpBlack) {
                        var sp = cpBars.pathItems.add();
                        sp.setEntirePath([
                            [cpX, barTopY],
                            [cpX + cw, barTopY],
                            [cpX + cw, barTopY - barH],
                            [cpX, barTopY - barH]
                        ]);
                        // v8.59: 复合路径的填色 / 描边 / 闭合要设在子 path 上。
                        // Illustrator 的 CompoundPathItem 没有 fillColor 属性；v8.49 把
                        // fillColor 设在 cpBars 上无效，新路径会继承当前默认填色（白色），
                        // 第一次生成就是白条；手动改黑后默认填色变黑，后面才跟着变黑。
                        sp.closed = true;
                        sp.filled = true;
                        sp.stroked = false;
                        sp.fillColor = black;
                        if (!firstBarPath) firstBarPath = sp;
                    }
                    cpX += cw;
                    cpBlack = !cpBlack;
                }
                if (!firstBarPath) throw new Error("no bar paths");
                barsDrawn = true;
            } catch (eBarCp) { barsDrawn = false; }
            if (!barsDrawn) {
                try { cpBars.remove(); } catch (eCpR) {}
                cpBars = null;
            }
        }
        if (!barsDrawn) {
            var barGroup = group.groupItems.add();
            x = startX + barOffsetX;
            for (var k2 = 0; k2 < modules.length; k2++) {
                var w2 = modules[k2] * moduleW;
                if (blackBar) {
                    var rectBar = barGroup.pathItems.rectangle(
                        barTopY,
                        x,
                        w2,
                        barH
                    );
                    rectBar.filled = true;
                    rectBar.stroked = false;
                    rectBar.fillColor = black;
                }
                x += w2;
                blackBar = !blackBar;
            }
        }

        // -----------------------------
        // 文字
        // -----------------------------
        var textBaselineY = startY - labelH + mm(1.5) - contentShiftY;
        var textCenterX = startX + labelW / 2;

        var textFrame = group.textFrames.pointText([
            textCenterX,
            textBaselineY
        ]);

        textFrame.contents = code;

        // v2.6: 属性设置走 setTextAttributes(内部重试 + 不抛, 见其注释)。
        // 旧版是四行裸赋值, 任一行抛 PARM 都会让整批条码中断。
        // v3.2: 返回值改成分级 —— 0 失败 / 1 成功 / 2 字体回读不一致
        var attrState = setTextAttributes(textFrame, barcodeFont, 7.5);
        if (!attrState) {
            textAttrFailed++;
        } else if (attrState === 2) {
            fontNotApplied++;
        }

        // v8.60: 文字居中加固。
        // 原先只写一次 paragraphs[0].paragraphAttributes.justification，抛错被静默吞掉；
        // AI 连续生成多张时 setter 偶尔抛 PARM，那一张就保持默认左对齐——锚点在标签中心，
        // 整行文字便从中心开始往右排（截图里第 2、3 张文案明显偏右）。
        // ① 改用 textRange.paragraphAttributes 重试 3 次；
        // ② 再按实际 geometricBounds 把文字包围盒中心平移到标签中心，双保险。
        for (var jTry = 0; jTry < 3; jTry++) {
            try {
                textFrame.textRange.paragraphAttributes.justification = Justification.CENTER;
                break;
            } catch (eJust) {}
        }
        try {
            var textBounds = textFrame.geometricBounds;
            if (textBounds && textBounds.length >= 4) {
                var centerDx = textCenterX - (textBounds[0] + textBounds[2]) / 2;
                if (centerDx === centerDx && centerDx !== 0) {
                    textFrame.translate(centerDx, 0);
                }
            }
        } catch (eCenter) {}

        // 文字转曲
        if (outlineText) {
            try {
                textFrame.createOutline();
            } catch (e) {
                // 2026-09-11 (v2.2): 原来这里静默吞掉——勾了转曲却失败也看不出来,
                // 现在计数后随结果回报, 提醒手动转曲。
                outlineFailed++;
            }
        }

        // 白底置底
        if (keepBackground && bg) {
            bg.zOrder(ZOrderMethod.SENDTOBACK);
        }
    }

    // =====================================================
    // 批量生成
    // =====================================================
    app.executeMenuCommand("deselectall");

    // 2026-09-11 (v2.2): 起排位置。原来每批都从画板中心往下排、不看画布上已有什么,
    // 连点两次第二批会严丝合缝压在第一批上(实测 41/41 个矩形坐标相同), 而面板还显示
    // "累计生成 N 个条码" —— 提示与实际打架。现在先找同图层里已有条码组的最低点,
    // 本批接着往下排; 图层里没有条码组时才从画板中心开始。
    var firstTopY = centerY + labelH / 2;
    var lowestBottom = null;
    for (var gi = 0; gi < workLayer.groupItems.length; gi++) {
        var gItem = workLayer.groupItems[gi];
        if (gItem.name && gItem.name.indexOf("条码_") === 0) {
            var bb = gItem.geometricBounds; // [left, top, right, bottom]
            if (bb && (lowestBottom === null || bb[3] < lowestBottom)) {
                lowestBottom = bb[3];
            }
        }
    }
    if (lowestBottom !== null) {
        firstTopY = lowestBottom - (spacingY - labelH); // 与上一批保持原有行距
    }

    // 转曲失败计数(见 generateBarcode)
    var outlineFailed = 0;
    // v2.6: 文字属性设置失败计数(重试 3 次仍抛 PARM, 见 setTextAttributes)
    var textAttrFailed = 0;
    // v3.2: 字体赋上了但回读名字不一致的个数(见 setTextAttributes 的 return 2)
    var fontNotApplied = 0;

    for (var i = 0; i < codeList.length; i++) {
        generateBarcode(codeList[i], i, firstTopY);
    }

    // 2026-09-11: 回传执行结果——旧版此处没有返回值,前端拿不到任何信息,
    // 只能一律显示"完成",失败也看不出来。现已把生成数与跳过的非法行一并回传。
    // v8.49: 正常生成只回简洁结果（不再每次附标签宽度/单模块/字体长串参数），异常才逐项提示
    var tail = "";
    if (fontNotApplied > 0) {
        // v3.2: 字体"赋上了但没生效"(回读名字不一致) —— 这是衬线体事故的真正入口, 必须报
        tail += " " + fontNotApplied + " 个条码的字体未生效（仍可能是默认字体），请检查该字体是否已正确安装。";
    }
    if (outlineFailed > 0) {
        tail += " " + outlineFailed + " 个文字转曲失败，请手动转曲。";
    }
    if (textAttrFailed > 0) {
        tail += " " + textAttrFailed + " 个条码的文字属性设置失败（字号可能不对），建议重跑一次。";
    }
    if (badLines.length > 0) {
        tail += " 跳过 " + badLines.length + " 行（含非法字符，仅支持半角字符）：" + badLinesText(badLines) + "。";
    }
    if (longLines.length > 0) {
        tail += " 跳过 " + longLines.length + " 行（超 " + MAX_CODE_LEN + " 位，" + MAX_LABEL_MM + "mm 标签内扫不出来）：" + longLinesText(longLines) + "。";
    }

    return zwsResult(codeList.length, false, "已生成 " + codeList.length + " 个条码。" + tail);

}
