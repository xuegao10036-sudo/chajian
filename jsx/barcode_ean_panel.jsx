#target illustrator
/**
 * 物流码面板 · 第二页签「条码」· Illustrator 端逻辑
 * 由 D:\workbuddy\包装\条码\条码.jsx 的明文版接入 CEP 面板。
 * 兼容 ExtendScript ES3；入口 ZW_barcodeEanRun(panelCfg)。
 * 支持制式：EAN-13 / EAN-8 / UPC-A / Code 128 (Auto) / Code 39 / ITF-14
 */

// v8.49: 字体名内存表缓存（面板加载一次内跨调用复用；字体总数变化时自动重建）
var __ZW_EAN_FONT_CACHE = { total: -1, items: null };

function ZW_barcodeEanRun(panelCfg) {
    panelCfg = panelCfg || {};

    function zwsResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }

    if (app.documents.length === 0) {
        var noDocMsg = "请先打开一个 Illustrator 文档。";
        // v8.3: 不再弹 alert 模态框，统一走 ZW1 业务失败由面板状态行标红
        return zwsResult(0, true, noDocMsg);
    }
    // =========================================================================
    // 用户可自定义默认配置（可直接修改此处数值）
    // =========================================================================
    var DEFAULT_CONFIG = {
        barcodeTypeIndex: 0,        // 默认制式索引: 0=EAN-13, 1=EAN-8, 2=UPC-A, 3=Code 128, 4=Code 39, 5=ITF-14
        code: "6976424361598",      // 默认条码内容
        heightMm: "18mm",           // 默认条码高度
        wideRatio: "3",             // 默认宽度比例（仅 Code 39 / ITF-14 有效）
        bwrMm: 0,                   // 固定条宽缩减 (mm)，一般保持 0
        scalePercent: 100,          // 固定生成比例 (%)，生成后可在 AI 中自由缩放
        addWhiteBg: true,           // 默认是否添加白色底板（含静区留白）
        autoClose: true,            // 默认生成后是否自动关闭窗口
        showHumanText: true,        // 是否显示下方数字/文字
        fontSizePt: 12,             // 100% 比例下的文字字号 (pt)
        textTracking: -50,          // 分组数字字距微调（0=OCR-B 原始间距，负值更紧凑；-50 对应样张实测 39.8px/字）
        textDescenderEm: 0.29,      // 缺省下伸量（相对字号）；实际值按命中的字体档位覆盖
        guardExtraMm: 1.65,         // 保护条（首/中/尾长条）向下延伸量 (mm)
        textDropMm: 3.2,            // 数字基线相对条码主体底边的下降量 (mm)
        bottomPadMm: 0.4,           // 白底板底边低于数字基线的量 (mm)
        // v6.5: 人眼可读字符（HRI）用字。GS1 规定 EAN/UPC 用 OCR-B；
        //   装不上时不再"随便抓一个字体"（旧版兜底是 app.textFonts[0]，可能是中文衬线体），
        //   而是按下面三档逐级降级，并在结果文案里如实说明用的是哪一档。
        //   descender = 该档字体的下伸量（相对字号），用来把数字基线摆正。
        fontTiers: [
            {
                tier: "ocrb",
                descender: 0.29,        // OCRB10PitchBT-Regular 实测
                fonts: ["OCRB10PitchBT-Regular", "OCRB10PitchBT", "OCR-B 10 BT", "OCR-B", "OCRB"]
            },
            {
                tier: "alt",
                descender: 0.21,        // Arial / Liberation Sans / Arimo 三者度量一致
                fonts: ["Liberation Sans", "Arimo", "Arial", "Helvetica"]
            },
            {
                tier: "cjk",
                descender: 0.11,        // 黑体一类，下伸量明显比拉丁字体小
                fonts: ["SimHei", "Source Han Sans SC", "Noto Sans CJK SC", "Microsoft YaHei"]
            }
        ]
    };

    // 面板传入值覆盖默认值；非法值一律回落默认，避免页面异常把脚本带崩。
    var typeIndex = parseInt(panelCfg.typeIndex, 10);
    if (isNaN(typeIndex) || typeIndex < 0 || typeIndex > 5) {
        typeIndex = DEFAULT_CONFIG.barcodeTypeIndex;
    }
    var rawCodes = String(panelCfg.codes === undefined
        ? (panelCfg.code === undefined ? DEFAULT_CONFIG.code : panelCfg.code)
        : panelCfg.codes);
    var heightMm = parseFloat(panelCfg.heightMm);
    if (isNaN(heightMm) || heightMm <= 0) {
        heightMm = parseFloat(DEFAULT_CONFIG.heightMm);
    }
    var wideRatio = parseFloat(panelCfg.wideRatio);
    if (isNaN(wideRatio)) {
        wideRatio = parseFloat(DEFAULT_CONFIG.wideRatio);
    }
    var outlineText = panelCfg.outlineText !== false;
    var usedFontName = "";
    var fontTierUsed = "";                                  // v6.5: ocrb / alt / cjk
    var textDescenderEm = DEFAULT_CONFIG.textDescenderEm;   // v6.5: 按命中字体档位覆盖
    var outlineFailed = 0;

    var MM_TO_PT = 72 / 25.4;

    // =========================================================================
    // 编码表定义
    // =========================================================================
    var EAN_L = [
        "0001101", "0011001", "0010011", "0111101", "0100011",
        "0110001", "0101111", "0111011", "0110111", "0001011"
    ];
    var EAN_G = [
        "0100111", "0110011", "0011011", "0100001", "0011101",
        "0111001", "0000101", "0010001", "0001001", "0010111"
    ];
    var EAN_R = [
        "1110010", "1100110", "1101100", "1000010", "1011100",
        "1001110", "1010000", "1000100", "1001000", "1110100"
    ];
    var EAN13_PARITY = [
        "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
        "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"
    ];

    var CODE128_PATTERNS = [
        "11011001100", "11001101100", "11001100110", "10010011000", "10010001100",
        "10001001100", "10011001000", "10011000100", "10001100100", "11001001000",
        "11001000100", "11000100100", "10110011100", "10011011100", "10011001110",
        "10111001100", "10011101100", "10011100110", "11001110010", "11001011100",
        "11001001110", "11011100100", "11001110100", "11101101110", "11101001100",
        "11100101100", "11100100110", "11101100100", "11100110100", "11100110010",
        "11011011000", "11011000110", "11000110110", "10100011000", "10001011000",
        "10001000110", "10110001000", "10001101000", "10001100010", "11010001000",
        "11000101000", "11000100010", "10110111000", "10110001110", "10001101110",
        "10111011000", "10111000110", "10001110110", "11101110110", "11010001110",
        "11000101110", "11011101000", "11011100010", "11011101110", "11101011000",
        "11101000110", "11100010110", "11101101000", "11101100010", "11100011010",
        "11101111010", "11001000010", "11110001010", "10100110000", "10100001100",
        "10010110000", "10010000110", "10000101100", "10000100110", "10110010000",
        "10110000100", "10011010000", "10011000010", "10000110100", "10000110010",
        "11000010010", "11001010000", "11110111010", "11000010100", "10001111010",
        "10100111100", "10010111100", "10010011110", "10111100100", "10011110100",
        "10011110010", "11110100100", "11110010100", "11110010010", "11011011110",
        "11011110110", "11110110110", "10101111000", "10100011110", "10001011110",
        "10111101000", "10111100010", "11110101000", "11110100010", "10111011110",
        "10111101110", "11101011110", "11110101110", "11010000100", "11010010000",
        "11010011100", "1100011101011"
    ];

    var CODE39_MAP = {
        "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
        "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
        "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw",
        "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn",
        "G": "nnnnnwwnw", "H": "wnnnnwwnn", "I": "nnwnnwwnn", "J": "nnnnwwwnn",
        "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
        "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn",
        "S": "nnwnnnwwn", "T": "nnnnwnwwn", "U": "wwnnnnnnw", "V": "nwwnnnnnw",
        "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
        "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "$": "nwnwnwnnn",
        "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn"
    };

    var ITF_MAP = [
        "nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw",
        "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwwwn"
    ];

    // =========================================================================
    // 工具函数
    // =========================================================================
    function trimStr(s) {
        return String(s).replace(/^\s+|\s+$/g, "");
    }

    /**
     * 解析输入框里的数字：只认开头的合法数字，避免 "18mm 2" 被拼成 182。
     * 返回 { ok:true, value } 或 { ok:false, msg }
     */
    function parseNumberInput(str, allowMmUnit) {
        var s = trimStr(str);
        if (s.length === 0) {
            return { ok: false, msg: "不能为空。" };
        }
        var m = s.match(/^[+-]?(?:\d+\.?\d*|\.\d+)/);
        if (!m) {
            return { ok: false, msg: "请输入数字（例如 18 或 18mm）。" };
        }
        var rest = s.substring(m[0].length).replace(/^\s+/, "");
        if (allowMmUnit) {
            rest = rest.replace(/^mm/i, "").replace(/^\s+/, "");
        }
        if (rest.length > 0) {
            return { ok: false, msg: "数字后面有多余内容：" + rest };
        }
        var val = parseFloat(m[0]);
        if (isNaN(val)) {
            return { ok: false, msg: "请输入有效数字。" };
        }
        return { ok: true, value: val };
    }

    function isDigitsOnly(s) {
        return /^\d+$/.test(s);
    }

    function calcMod10CheckDigit(digitsWithoutCheck) {
        var sum = 0;
        var len = digitsWithoutCheck.length;
        for (var i = 0; i < len; i++) {
            var d = parseInt(digitsWithoutCheck.charAt(len - 1 - i), 10);
            sum += (i % 2 === 0) ? d * 3 : d;
        }
        return String((10 - (sum % 10)) % 10);
    }

    function createBlackColor(doc) {
        if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
            var cmyk = new CMYKColor();
            cmyk.cyan = 0;
            cmyk.magenta = 0;
            cmyk.yellow = 0;
            cmyk.black = 100;
            return cmyk;
        } else {
            var rgb = new RGBColor();
            rgb.red = 0;
            rgb.green = 0;
            rgb.blue = 0;
            return rgb;
        }
    }

    function createWhiteColor(doc) {
        if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
            var cmyk = new CMYKColor();
            cmyk.cyan = 0;
            cmyk.magenta = 0;
            cmyk.yellow = 0;
            cmyk.black = 0;
            return cmyk;
        } else {
            var rgb = new RGBColor();
            rgb.red = 255;
            rgb.green = 255;
            rgb.blue = 255;
            return rgb;
        }
    }

    function normFontName(s) {
        return String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function isBoldVariant(fName) {
        return fName.indexOf("black") !== -1 || fName.indexOf("bold") !== -1 ||
            fName.indexOf("italic") !== -1 || fName.indexOf("oblique") !== -1 ||
            fName.indexOf("light") !== -1 || fName.indexOf("thin") !== -1 ||
            fName.indexOf("narrow") !== -1 || fName.indexOf("condensed") !== -1;
    }

    // v6.5: 三档字体回退。旧版的最后一行是 `return app.textFonts[0]` ——
    //   一个都没匹配上就随便抓字体列表里的第一个（很可能是不相干的中文衬线体），
    //   面板还照旧报"已生成"。现在只在三张白名单里找，全落空就返回 null，
    //   由调用方拒绝生成并说明缺哪个字体（与物流码页"没有方正黑体就不出"同口径）。
    function getBestFont() {
        var t, tier, list, i, j, target, it, fonts = null, total = 0;
        try { fonts = app.textFonts; total = fonts.length; } catch (eLen) { return null; }
        if (!total) return null;

        // v8.49: 全机字体只遍历一次，名字读进纯 JS 数组缓存（原实现 3 档 × 3 轮共 27 次全表跨进程读）。
        // 字体总数不变直接复用缓存；装了新字体导致总数变化会自动重建。匹配全部在内存里做。
        var cache = __ZW_EAN_FONT_CACHE;
        if (!cache.items || cache.total !== total) {
            var items = [], f, nm;
            for (j = 0; j < total; j++) {
                f = null;
                try { f = fonts[j]; } catch (e0) { f = null; }
                nm = "";
                if (f) { try { nm = String(f.name || ""); } catch (e1) { nm = ""; } }
                if (!nm) continue;
                items.push({ font: f, name: nm, low: nm.toLowerCase(), norm: normFontName(nm) });
            }
            cache.items = items;
            cache.total = total;
        }
        var table = cache.items, nTable = table.length;

        for (t = 0; t < DEFAULT_CONFIG.fontTiers.length; t++) {
            tier = DEFAULT_CONFIG.fontTiers[t];
            list = tier.fonts;

            // ① 精确匹配 PostScript 名（避免 "Arial" 先命中 "Arial Black" 这类变体）
            for (i = 0; i < list.length; i++) {
                target = list[i].toLowerCase();
                for (j = 0; j < nTable; j++) {
                    it = table[j];
                    if (it.low === target) {
                        return { font: it.font, tier: tier.tier, descender: tier.descender, name: it.name };
                    }
                }
            }

            // ② 去掉空格/连字符后比对（"OCR-B 10 BT" ≡ "OCRB10PitchBT-Regular" 这类差异）
            for (i = 0; i < list.length; i++) {
                target = normFontName(list[i]);
                for (j = 0; j < nTable; j++) {
                    it = table[j];
                    if (it.norm === target && !isBoldVariant(it.low)) {
                        return { font: it.font, tier: tier.tier, descender: tier.descender, name: it.name };
                    }
                }
            }

            // ③ 包含匹配，同样排除粗体/斜体/细体/窄体变体
            for (i = 0; i < list.length; i++) {
                target = list[i].toLowerCase();
                for (j = 0; j < nTable; j++) {
                    it = table[j];
                    if (it.low.indexOf(target) === -1 || isBoldVariant(it.low)) continue;
                    return { font: it.font, tier: tier.tier, descender: tier.descender, name: it.name };
                }
            }
        }

        return null;
    }

    // =========================================================================
    // 校验与编码生成函数
    // =========================================================================
    function validateAndNormalizeCode(typeIdx, rawCode, autoFixCheckDigit) {
        var code = trimStr(rawCode);
        if (code.length === 0) {
            return { ok: false, msg: "请输入条码内容。" };
        }

        if (typeIdx === 0) { // EAN-13
            if (!isDigitsOnly(code)) {
                return { ok: false, msg: "EAN-13 只能包含数字（0-9）。" };
            }
            if (code.length === 12) {
                return { ok: true, code: code + calcMod10CheckDigit(code), fixed: true };
            }
            if (code.length === 13) {
                var expected13 = calcMod10CheckDigit(code.substring(0, 12));
                if (code.charAt(12) !== expected13) {
                    if (autoFixCheckDigit) {
                        return {
                            ok: false,
                            msg: "校验位错误！第 13 位应为 " + expected13 + "（当前为 " + code.charAt(12) + "）。",
                            suggested: code.substring(0, 12) + expected13
                        };
                    }
                    return { ok: false, msg: "EAN-13 校验位不正确，正确校验位应为：" + expected13 };
                }
                return { ok: true, code: code, fixed: false };
            }
            return { ok: false, msg: "EAN-13 长度必须为 12 位（自动补校验位）或 13 位数字。" };
        }

        if (typeIdx === 1) { // EAN-8
            if (!isDigitsOnly(code)) {
                return { ok: false, msg: "EAN-8 只能包含数字（0-9）。" };
            }
            if (code.length === 7) {
                return { ok: true, code: code + calcMod10CheckDigit(code), fixed: true };
            }
            if (code.length === 8) {
                var expected8 = calcMod10CheckDigit(code.substring(0, 7));
                if (code.charAt(7) !== expected8) {
                    if (autoFixCheckDigit) {
                        return {
                            ok: false,
                            msg: "EAN-8 校验位错误！第 8 位应为 " + expected8 + "（当前为 " + code.charAt(7) + "）。",
                            suggested: code.substring(0, 7) + expected8
                        };
                    }
                    return { ok: false, msg: "EAN-8 校验位不正确，正确校验位应为：" + expected8 };
                }
                return { ok: true, code: code, fixed: false };
            }
            return { ok: false, msg: "EAN-8 长度必须为 7 位或 8 位数字。" };
        }

        if (typeIdx === 2) { // UPC-A
            if (!isDigitsOnly(code)) {
                return { ok: false, msg: "UPC-A 只能包含数字（0-9）。" };
            }
            if (code.length === 11) {
                return { ok: true, code: code + calcMod10CheckDigit(code), fixed: true };
            }
            if (code.length === 12) {
                var expected12 = calcMod10CheckDigit(code.substring(0, 11));
                if (code.charAt(11) !== expected12) {
                    if (autoFixCheckDigit) {
                        return {
                            ok: false,
                            msg: "UPC-A 校验位错误！第 12 位应为 " + expected12 + "（当前为 " + code.charAt(11) + "）。",
                            suggested: code.substring(0, 11) + expected12
                        };
                    }
                    return { ok: false, msg: "UPC-A 校验位不正确，正确校验位应为：" + expected12 };
                }
                return { ok: true, code: code, fixed: false };
            }
            return { ok: false, msg: "UPC-A 长度必须为 11 位或 12 位数字。" };
        }

        if (typeIdx === 3) { // Code 128
            for (var i = 0; i < code.length; i++) {
                var ch = code.charCodeAt(i);
                if (ch < 32 || ch > 126) {
                    return { ok: false, msg: "Code 128 仅支持标准 ASCII 可见字符（编码 32-126）。" };
                }
            }
            return { ok: true, code: code, fixed: false };
        }

        if (typeIdx === 4) { // Code 39
            var upper = code.toUpperCase();
            for (var j = 0; j < upper.length; j++) {
                var c39 = upper.charAt(j);
                if (c39 === "*" || !CODE39_MAP.hasOwnProperty(c39)) {
                    return { ok: false, msg: "Code 39 不支持字符「" + c39 + "」。\n支持：0-9、A-Z、- . $ / + % 及空格" };
                }
            }
            return { ok: true, code: upper, fixed: upper !== code };
        }

        if (typeIdx === 5) { // ITF-14
            if (!isDigitsOnly(code)) {
                return { ok: false, msg: "ITF-14（交叉 25 码）只能包含数字（0-9）。" };
            }
            if (code.length === 13) {
                return { ok: true, code: code + calcMod10CheckDigit(code), fixed: true };
            }
            if (code.length % 2 !== 0) {
                return { ok: false, msg: "ITF-14（交叉 25 码）必须为偶数位数字（可输入 13 位自动补校验位，或 14 位）。" };
            }
            return { ok: true, code: code, fixed: false };
        }

        return { ok: false, msg: "未知的条码类型。" };
    }

    function encodeCode128Indices(text) {
        var indices = [];
        var i = 0;
        var mode = "";
        var len = text.length;

        function countDigitsFrom(pos) {
            var cnt = 0;
            while (pos + cnt < len && text.charCodeAt(pos + cnt) >= 48 && text.charCodeAt(pos + cnt) <= 57) {
                cnt++;
            }
            return cnt;
        }

        var initDigits = countDigitsFrom(0);
        if ((len === 2 && initDigits === 2) || initDigits >= 4) {
            mode = "C";
            indices.push(105);
        } else {
            mode = "B";
            indices.push(104);
        }

        while (i < len) {
            var dCount = countDigitsFrom(i);
            if (mode === "C") {
                if (dCount >= 2) {
                    indices.push(parseInt(text.substr(i, 2), 10));
                    i += 2;
                } else {
                    mode = "B";
                    indices.push(100);
                }
            } else {
                if (dCount >= 4 && (dCount % 2 === 0 || i + dCount < len)) {
                    if (dCount % 2 !== 0) {
                        indices.push(text.charCodeAt(i) - 32);
                        i += 1;
                    }
                    mode = "C";
                    indices.push(99);
                } else {
                    indices.push(text.charCodeAt(i) - 32);
                    i += 1;
                }
            }
        }

        var checksum = indices[0];
        for (var k = 1; k < indices.length; k++) {
            checksum += indices[k] * k;
        }
        indices.push(checksum % 103);
        indices.push(106);
        return indices;
    }

    // =========================================================================
    // 矢量绘制逻辑
    // =========================================================================
    function drawRect(group, left, top, width, height, fillColor, strokeColor, strokeWidth) {
        if (width <= 0 || height <= 0) return null;
        var rect = group.pathItems.rectangle(top, left, width, height);
        if (fillColor) {
            rect.filled = true;
            rect.fillColor = fillColor;
        } else {
            rect.filled = false;
        }
        if (strokeColor) {
            rect.stroked = true;
            rect.strokeColor = strokeColor;
            rect.strokeWidth = strokeWidth || 1;
        } else {
            rect.stroked = false;
        }
        return rect;
    }

    function drawBitStringBars(group, bits, startX, topY, moduleW, heightPt, bwrPt, blackColor) {
        var i = 0;
        var len = bits.length;
        while (i < len) {
            if (bits.charAt(i) === "1") {
                var run = 1;
                while (i + run < len && bits.charAt(i + run) === "1") {
                    run++;
                }
                var rawW = run * moduleW;
                var adjW = rawW - bwrPt;
                if (adjW > 0.05) {
                    var x = startX + i * moduleW + bwrPt * 0.5;
                    drawRect(group, x, topY, adjW, heightPt, blackColor, null, 0);
                }
                i += run;
            } else {
                i++;
            }
        }
    }

    /**
     * 精确摆放文字：
     * - Illustrator 的 point text，geometricBounds 底边 = 基线 − 字体下伸量（不是基线本身）。
     *   因此 bottom 模式必须先把下伸量补回来，否则整行会按 (descender × 字号) 上移。
     * - top 模式：把字形顶边对齐 targetY。
     */
    function addAlignedText(group, content, targetCenterX, targetY, alignMode, fontSizePt, fontObj, blackColor, tracking) {
        var tf = group.textFrames.add();
        tf.contents = content;
        var attr = tf.textRange.characterAttributes;
        attr.size = fontSizePt;
        attr.fillColor = blackColor;
        if (typeof tracking === "number") {
            attr.tracking = tracking;
        }
        if (fontObj) {
            attr.textFont = fontObj;
        }
        tf.textRange.paragraphAttributes.justification = Justification.CENTER;

        var b = tf.geometricBounds; // [left, top, right, bottom]
        // 注意：Illustrator 的包围盒底边 = 基线 − 字体下伸量，不是基线本身。
        // 对齐“基线”时必须把这部分补回去，否则整行会被抬高 (descender × 字号)。
        var descender = textDescenderEm * fontSizePt;
        var dy = (alignMode === "bottom") ? ((targetY - descender) - b[3]) : (targetY - b[1]);
        tf.translate(targetCenterX - (b[0] + b[2]) / 2, dy);
        return tf;
    }

    function generateBarcode(typeIdx, code, heightMm, wideRatio, topOverride, fontPick) {
        if (app.documents.length === 0) {
            return false;   // v8.3: 不弹 alert；调用方会回 ZW1 失败
        }

        var doc = app.activeDocument;

        // 锁定 / 隐藏的图层无法添加对象，先给出明确提示，避免直接抛异常
        if (doc.activeLayer.locked) {
            return false;
        }
        if (!doc.activeLayer.visible) {
            return false;
        }

        var black = createBlackColor(doc);
        var white = createWhiteColor(doc);
        // v6.5: 字体在入口处统一挑一次，这里直接用 —— 不再每生成一个就重扫一遍字体列表
        var fontObj = fontPick ? fontPick.font : null;
        var scale = DEFAULT_CONFIG.scalePercent / 100;
        // 条宽缩减属印刷补偿的物理量，不随 scalePercent 缩放
        var bwrPt = DEFAULT_CONFIG.bwrMm * MM_TO_PT;
        // 条高与模块宽同属几何尺寸，必须一起缩放，否则改 scalePercent 会比例失调
        var barH = heightMm * MM_TO_PT * scale;
        var fontSize = DEFAULT_CONFIG.fontSizePt * scale;

        var abIdx = doc.artboards.getActiveArtboardIndex();
        var abRect = doc.artboards[abIdx].artboardRect;
        var centerX = (abRect[0] + abRect[2]) / 2;
        var centerY = (abRect[1] + abRect[3]) / 2;

        var group = doc.activeLayer.groupItems.add();
        group.name = "Barcode_" + code;

        var moduleW = 0.33 * MM_TO_PT * scale;
        var totalBarW = 0;
        var quietLeft = 0;
        var quietRight = 0;
        // 保护条向下延伸量：仅比普通条长 1.65mm（只探到数字上半截，不穿过整行数字）
        var guardExtra = DEFAULT_CONFIG.guardExtraMm * MM_TO_PT * scale;
        var textDropPt = DEFAULT_CONFIG.textDropMm * MM_TO_PT * scale;
        var topY = (typeof topOverride === "number") ? topOverride : (centerY + barH / 2);

        var padTop = 0.35 * MM_TO_PT * scale;
        var padBottom = DEFAULT_CONFIG.bottomPadMm * MM_TO_PT * scale;

        // bottomLimitY = 内容最低点（文字为包围盒底边，已含下伸部）；白底会再向下留 padBottom
        function createWhiteBg(barLeftX, barW, qL, qR, bottomLimitY) {
            if (!DEFAULT_CONFIG.addWhiteBg) return;
            var bgLeft = barLeftX - qL;
            var bgTop = topY + padTop;
            var bgW = barW + qL + qR;
            var bgH = bgTop - (bottomLimitY - padBottom);
            var bgRect = drawRect(group, bgLeft, bgTop, bgW, bgH, white, null, 0);
            if (bgRect) {
                bgRect.zOrder(ZOrderMethod.SENDTOBACK);
            }
        }

        if (typeIdx === 0) {
            // ==================== EAN-13 ====================
            totalBarW = 95 * moduleW;
            quietLeft = 11 * moduleW;
            quietRight = 7 * moduleW;
            var startX13 = centerX - totalBarW / 2;

            var firstDigit = parseInt(code.charAt(0), 10);
            var parity = EAN13_PARITY[firstDigit];
            var leftBits = "";
            var rightBits = "";
            for (var i = 0; i < 6; i++) {
                var ld = parseInt(code.charAt(i + 1), 10);
                leftBits += (parity.charAt(i) === "L") ? EAN_L[ld] : EAN_G[ld];
                var rd = parseInt(code.charAt(i + 7), 10);
                rightBits += EAN_R[rd];
            }

            var guardBottom13 = topY - (barH + guardExtra);
            // 数字基线：比条码主体底边再低 textDropMm（默认 3.2mm），保护条只探到数字上半截
            var textBase13 = topY - barH - textDropPt;

            createWhiteBg(startX13, totalBarW, quietLeft, quietRight,
                DEFAULT_CONFIG.showHumanText ? textBase13 : guardBottom13);

            drawBitStringBars(group, "101", startX13, topY, moduleW, barH + guardExtra, bwrPt, black);
            drawBitStringBars(group, leftBits, startX13 + 3 * moduleW, topY, moduleW, barH, bwrPt, black);
            drawBitStringBars(group, "01010", startX13 + 45 * moduleW, topY, moduleW, barH + guardExtra, bwrPt, black);
            drawBitStringBars(group, rightBits, startX13 + 50 * moduleW, topY, moduleW, barH, bwrPt, black);
            drawBitStringBars(group, "101", startX13 + 92 * moduleW, topY, moduleW, barH + guardExtra, bwrPt, black);

            if (DEFAULT_CONFIG.showHumanText) {
                addAlignedText(group, code.charAt(0), startX13 - 7.5 * moduleW, textBase13, "bottom", fontSize, fontObj, black, 0);
                addAlignedText(group, code.substring(1, 7), startX13 + 24 * moduleW, textBase13, "bottom", fontSize, fontObj, black, DEFAULT_CONFIG.textTracking);
                addAlignedText(group, code.substring(7, 13), startX13 + 71 * moduleW, textBase13, "bottom", fontSize, fontObj, black, DEFAULT_CONFIG.textTracking);
            }

        } else if (typeIdx === 1) {
            // ==================== EAN-8 ====================
            totalBarW = 67 * moduleW;
            quietLeft = 7 * moduleW;
            quietRight = 7 * moduleW;
            var startX8 = centerX - totalBarW / 2;

            var lBits8 = "";
            var rBits8 = "";
            for (var i8 = 0; i8 < 4; i8++) {
                lBits8 += EAN_L[parseInt(code.charAt(i8), 10)];
                rBits8 += EAN_R[parseInt(code.charAt(i8 + 4), 10)];
            }

            var guardBottom8 = topY - (barH + guardExtra);
            var textBase8 = topY - barH - textDropPt;

            createWhiteBg(startX8, totalBarW, quietLeft, quietRight,
                DEFAULT_CONFIG.showHumanText ? textBase8 : guardBottom8);

            drawBitStringBars(group, "101", startX8, topY, moduleW, barH + guardExtra, bwrPt, black);
            drawBitStringBars(group, lBits8, startX8 + 3 * moduleW, topY, moduleW, barH, bwrPt, black);
            drawBitStringBars(group, "01010", startX8 + 31 * moduleW, topY, moduleW, barH + guardExtra, bwrPt, black);
            drawBitStringBars(group, rBits8, startX8 + 36 * moduleW, topY, moduleW, barH, bwrPt, black);
            drawBitStringBars(group, "101", startX8 + 64 * moduleW, topY, moduleW, barH + guardExtra, bwrPt, black);

            if (DEFAULT_CONFIG.showHumanText) {
                addAlignedText(group, code.substring(0, 4), startX8 + 17 * moduleW, textBase8, "bottom", fontSize, fontObj, black, DEFAULT_CONFIG.textTracking);
                addAlignedText(group, code.substring(4, 8), startX8 + 50 * moduleW, textBase8, "bottom", fontSize, fontObj, black, DEFAULT_CONFIG.textTracking);
            }

        } else if (typeIdx === 2) {
            // ==================== UPC-A ====================
            totalBarW = 95 * moduleW;
            quietLeft = 9 * moduleW;
            quietRight = 9 * moduleW;
            var startXUpc = centerX - totalBarW / 2;

            var lBitsU = "";
            var rBitsU = "";
            for (var iu = 0; iu < 6; iu++) {
                lBitsU += EAN_L[parseInt(code.charAt(iu), 10)];
                rBitsU += EAN_R[parseInt(code.charAt(iu + 6), 10)];
            }

            var guardBottomU = topY - (barH + guardExtra);
            var textBaseU = topY - barH - textDropPt;

            createWhiteBg(startXUpc, totalBarW, quietLeft, quietRight,
                DEFAULT_CONFIG.showHumanText ? textBaseU : guardBottomU);

            // v8.49: UPC-A 数据条与 EAN 一样全用标准高度，只有首尾 3 模块、中间 5 模块保护条加长
            drawBitStringBars(group, "101", startXUpc, topY, moduleW, barH + guardExtra, bwrPt, black);
            drawBitStringBars(group, lBitsU, startXUpc + 3 * moduleW, topY, moduleW, barH, bwrPt, black);
            drawBitStringBars(group, "01010", startXUpc + 45 * moduleW, topY, moduleW, barH + guardExtra, bwrPt, black);
            drawBitStringBars(group, rBitsU, startXUpc + 50 * moduleW, topY, moduleW, barH, bwrPt, black);
            drawBitStringBars(group, "101", startXUpc + 92 * moduleW, topY, moduleW, barH + guardExtra, bwrPt, black);

            if (DEFAULT_CONFIG.showHumanText) {
                addAlignedText(group, code.charAt(0), startXUpc - 5.0 * moduleW, textBaseU, "bottom", fontSize * 0.85, fontObj, black, 0);
                addAlignedText(group, code.substring(1, 6), startXUpc + 27.5 * moduleW, textBaseU, "bottom", fontSize, fontObj, black, DEFAULT_CONFIG.textTracking);
                addAlignedText(group, code.substring(6, 11), startXUpc + 67.5 * moduleW, textBaseU, "bottom", fontSize, fontObj, black, DEFAULT_CONFIG.textTracking);
                addAlignedText(group, code.charAt(11), startXUpc + totalBarW + 5.0 * moduleW, textBaseU, "bottom", fontSize * 0.85, fontObj, black, 0);
            }

        } else if (typeIdx === 3) {
            // ==================== Code 128 ====================
            var indices = encodeCode128Indices(code);
            var fullBits128 = "";
            for (var i128 = 0; i128 < indices.length; i128++) {
                fullBits128 += CODE128_PATTERNS[indices[i128]];
            }
            totalBarW = fullBits128.length * moduleW;
            quietLeft = 10 * moduleW;
            quietRight = 10 * moduleW;
            var startX128 = centerX - totalBarW / 2;

            drawBitStringBars(group, fullBits128, startX128, topY, moduleW, barH, bwrPt, black);

            var bottomLimit128 = topY - barH;
            if (DEFAULT_CONFIG.showHumanText) {
                var tf128 = addAlignedText(group, code, centerX, topY - barH - 0.6 * MM_TO_PT * scale, "top", fontSize, fontObj, black, 0);
                var b128 = tf128.geometricBounds;
                bottomLimit128 = b128[3];
            }
            createWhiteBg(startX128, totalBarW, quietLeft, quietRight, bottomLimit128);

        } else if (typeIdx === 4) {
            // ==================== Code 39 ====================
            var ratio39 = Math.max(2, Math.min(3.5, wideRatio));
            var fullStr39 = "*" + code + "*";
            var units39 = 0;
            var patList39 = [];
            for (var i39 = 0; i39 < fullStr39.length; i39++) {
                var pat = CODE39_MAP[fullStr39.charAt(i39)];
                patList39.push(pat);
                for (var p39 = 0; p39 < 9; p39++) {
                    units39 += (pat.charAt(p39) === "w") ? ratio39 : 1;
                }
                if (i39 < fullStr39.length - 1) {
                    units39 += 1;
                }
            }
            totalBarW = units39 * moduleW;
            quietLeft = 10 * moduleW;
            quietRight = 10 * moduleW;
            var startX39 = centerX - totalBarW / 2;
            var curX39 = startX39;

            for (var cIdx = 0; cIdx < patList39.length; cIdx++) {
                var cp = patList39[cIdx];
                for (var el = 0; el < 9; el++) {
                    var elW = ((cp.charAt(el) === "w") ? ratio39 : 1) * moduleW;
                    if (el % 2 === 0) {
                        var adjW39 = elW - bwrPt;
                        if (adjW39 > 0.05) {
                            drawRect(group, curX39 + bwrPt * 0.5, topY, adjW39, barH, black, null, 0);
                        }
                    }
                    curX39 += elW;
                }
                curX39 += moduleW;
            }

            var bottomLimit39 = topY - barH;
            if (DEFAULT_CONFIG.showHumanText) {
                var tf39 = addAlignedText(group, code, centerX, topY - barH - 0.6 * MM_TO_PT * scale, "top", fontSize, fontObj, black, 0);
                var b39 = tf39.geometricBounds;
                bottomLimit39 = b39[3];
            }
            createWhiteBg(startX39, totalBarW, quietLeft, quietRight, bottomLimit39);

        } else if (typeIdx === 5) {
            // ==================== ITF-14 / 交叉25码 ====================
            var ratioItf = Math.max(2, Math.min(3.5, wideRatio));
            var elements = ["n", "n", "n", "n"];
            for (var pairIdx = 0; pairIdx < code.length; pairIdx += 2) {
                var d1 = ITF_MAP[parseInt(code.charAt(pairIdx), 10)];
                var d2 = ITF_MAP[parseInt(code.charAt(pairIdx + 1), 10)];
                for (var bIdx = 0; bIdx < 5; bIdx++) {
                    elements.push(d1.charAt(bIdx));
                    elements.push(d2.charAt(bIdx));
                }
            }
            elements.push("w", "n", "n");

            var unitsItf = 0;
            for (var u = 0; u < elements.length; u++) {
                unitsItf += (elements[u] === "w") ? ratioItf : 1;
            }
            totalBarW = unitsItf * moduleW;
            quietLeft = 10 * moduleW;
            quietRight = 10 * moduleW;
            var startXItf = centerX - totalBarW / 2;
            var curXItf = startXItf;

            for (var eIdx = 0; eIdx < elements.length; eIdx++) {
                var ew = ((elements[eIdx] === "w") ? ratioItf : 1) * moduleW;
                if (eIdx % 2 === 0) {
                    var adjWItf = ew - bwrPt;
                    if (adjWItf > 0.05) {
                        drawRect(group, curXItf + bwrPt * 0.5, topY, adjWItf, barH, black, null, 0);
                    }
                }
                curXItf += ew;
            }

            var bottomLimitItf = topY - barH;
            if (DEFAULT_CONFIG.showHumanText) {
                var tfItf = addAlignedText(group, code, centerX, topY - barH - 0.6 * MM_TO_PT * scale, "top", fontSize, fontObj, black, 0);
                var bItf = tfItf.geometricBounds;
                bottomLimitItf = bItf[3];
            }
            createWhiteBg(startXItf, totalBarW, quietLeft, quietRight, bottomLimitItf);
        }

        // 文字转曲：从后往前删，避免 createOutline 后集合索引前移。
        if (outlineText) {
            for (var oi = group.textFrames.length - 1; oi >= 0; oi--) {
                try {
                    group.textFrames[oi].createOutline();
                } catch (eOutline) {
                    outlineFailed++;
                }
            }
        }

        return group;
    }

    // 旧独立 ScriptUI 界面已移除：本文件只作为 CEP 面板的 Illustrator 端逻辑。

    // =========================================================================
    // 面板入口：多行代码 → 逐行校验 → 全部通过后才生成
    // =========================================================================
    var rawLines = rawCodes.split(/[\r\n]+/);
    var codeList = [];
    var badLines = [];

    function shortCode(s) {
        s = String(s);
        return s.length > 18 ? s.substring(0, 18) + "…" : s;
    }

    function badLinesText(list) {
        var parts = [];
        for (var bi = 0; bi < list.length && bi < 3; bi++) {
            parts.push("第 " + list[bi].line + " 行「" + shortCode(list[bi].code) + "」：" + list[bi].msg);
        }
        if (list.length > 3) {
            parts.push("等 " + list.length + " 行有问题。");
        }
        return parts.join("\n");
    }

    for (var li = 0; li < rawLines.length; li++) {
        var lineCode = trimStr(rawLines[li]);
        if (lineCode.length === 0) continue;

        var one = validateAndNormalizeCode(typeIndex, lineCode, false);
        if (!one.ok) {
            badLines.push({ line: li + 1, code: lineCode, msg: one.msg });
        } else {
            codeList.push(one.code);
        }
    }

    if (badLines.length > 0) {
        var badMsg = "代码不对：\n" + badLinesText(badLines);
        return zwsResult(0, true, badMsg.replace(/\n/g, " "));
    }
    if (codeList.length === 0) {
        var emptyMsg = "没有检测到有效代码，请每行输入一个条码。";
        return zwsResult(0, true, emptyMsg);
    }

    var doc = app.activeDocument;
    if (doc.activeLayer.locked) {
        var lockMsg = "当前图层「" + doc.activeLayer.name + "」已锁定，无法生成条码。请解锁后重试。";
        return zwsResult(0, true, lockMsg);
    }
    if (!doc.activeLayer.visible) {
        var hideMsg = "当前图层「" + doc.activeLayer.name + "」处于隐藏状态，无法生成条码。请打开眼睛图标后重试。";
        return zwsResult(0, true, hideMsg);
    }

    // v6.5: 字体在生成前先定下来。一个都没命中就不生成 —— 旧版会悄悄用
    //   app.textFonts[0]（可能是任意中文衬线体），条码数字变了字体却毫无提示。
    var fontPick = getBestFont();
    if (!fontPick) {
        var missFont = "没有找到可用的人眼可读字体（OCR-B / Arial 系 / 黑体都没有）。"
            + "按设置不会用其他字体代替，本次未生成。请装 OCR-B（推荐）或 Arial 后重试。";
        return zwsResult(0, true, missFont);
    }
    usedFontName = fontPick.name;
    fontTierUsed = fontPick.tier;
    textDescenderEm = fontPick.descender;

    // v5.3 (雪糕 2026-12-02): 与物流码同款「接着往下排」。
    // 原来 nextTop 只在**本批内部**累加 —— 函数每次调用都从 null 起、回落到画板中心，
    // 连点两次第二批会整块压在第一批上。现在先扫当前图层里已有的 Barcode_ 组，
    // 取最低点作为本批起点；图层里还没有条码时才回落到画板中心。
    var scanLayer = doc.activeLayer;
    var scanLowest = null;
    for (var si = 0; si < scanLayer.groupItems.length; si++) {
        var sItem = scanLayer.groupItems[si];
        try {
            if (sItem.name && sItem.name.indexOf("Barcode_") === 0) {
                var sbb = sItem.geometricBounds;
                if (sbb && (scanLowest === null || sbb[3] < scanLowest)) {
                    scanLowest = sbb[3];
                }
            }
        } catch (eScan) { }
    }

    var generated = 0;
    var generatedGroups = [];
    // v8.4: 批量生成时不在 generateBarcode() 里逐条改选区 / 重绘 ——
    //   几十行代码会触发几十次全画布重绘；统一到外层循环结束后一次选中、一次重绘。
    function commitGeneratedSelection() {
        if (!generatedGroups.length) return;
        try { doc.selection = generatedGroups; } catch (eSelGen) { }
        try { app.redraw(); } catch (eRedrawGen) { }
    }
    // 与上一批保持 5mm 行距（沿用本批内部的 spacing 口径）
    var nextTop = (scanLowest === null) ? null : (scanLowest - 5 * MM_TO_PT);
    for (var gi = 0; gi < codeList.length; gi++) {
        try {
            var group = generateBarcode(typeIndex, codeList[gi], heightMm, wideRatio, nextTop, fontPick);
            if (!group) {
                commitGeneratedSelection();
                return zwsResult(generated, true, "已生成 " + generated + " 个条码，第 " + (gi + 1) + " 个失败。");
            }
            generated++;
            generatedGroups.push(group);
            try {
                nextTop = group.geometricBounds[3] - 5 * MM_TO_PT;
            } catch (eBounds) {
                nextTop = null;
            }
        } catch (eGen) {
            commitGeneratedSelection();
            return zwsResult(generated, true, "已生成 " + generated + " 个条码，第 " + (gi + 1) + " 个失败：" + eGen);
        }
    }
    commitGeneratedSelection();

    var tail = "";
    // v6.5: 没装 OCR-B 时明说 —— 数字用的是替代字体，位置已按该字体校正。
    //   这句话放在「字体 …」前面，runner 分两行显示时会留在第一行。
    if (fontTierUsed === "alt") {
        tail += " 未装 OCR-B，人眼可读字符用的是 " + usedFontName + "（Arial 系替代字体，位置已按该字体校正）。";
    } else if (fontTierUsed === "cjk") {
        tail += " 未装 OCR-B，人眼可读字符用的是 " + usedFontName + "（黑体替代，位置已按该字体校正）。";
    }
    if (usedFontName) {
        tail += " 字体 " + usedFontName + "。";
    }
    if (outlineFailed > 0) {
        tail += " " + outlineFailed + " 处文字转曲失败，请手动转曲。";
    }
    return zwsResult(generated, false, "已生成 " + generated + " 个条码。" + tail);
}