#target illustrator
/*
  书本画板（面板第七个页签）
  ----------------------------------------------------------------------------
  按「封面宽 / 封面高 / 勒口宽 / 书脊厚度（一行一个）」生成画板：
  每个书脊厚度对应一个画板，画板里是 5 块矩形，从左到右：
      勒口（左） | 封底 | 书脊 | 封面 | 勒口（右）
  总宽 = 2 × 勒口宽 + 2 × 封面宽 + 该画板的书脊厚度，高 = 封面高。
  勒口宽填 0 时不画两侧勒口，只有「封底 | 书脊 | 封面」3 块。

  v7.1 (2026-12-15) 接入面板：入口 ZW_bookArtboardRun(panelCfg)，结果走
  ZW1|N|0/1|文案 协议。panelCfg 字段：
    coverW / coverH / flapW   单位 mm（flapW 可为 0）
    spines     书脊厚度：一行一个的字符串（也接受数组；换行/空格/逗号分隔），
               也兼容旧的 spineW 单值写法。每个值生成一个画板。
    asGuides   true → 所有块全部 guides = true（路径转参考线）
    newDoc     true → 新建文档；否则在当前文档最右侧加画板（横向间距 20mm）
    annotate   true → 文字标注（见 v7.3）
    baseRect   true → 每个画板铺一块 C10 底框（见 v7.3）
    basePad    底框上下左右各外扩多少 mm（默认 3，0 = 正好同画板；v7.8.2）

  v7.2 (2026-12-15)：书脊厚度支持多个，一个厚度一个画板，画板从上往下排：
    · 当前文档：画板组放在最右画板右侧，第一块顶边对齐当前激活画板顶边，
      后续画板依次向下（上下间距 40mm，v7.4 起由 20mm 调大）。
    · 新建文档：画板同样从上往下排，左对齐，第一块在最上面。
    · 画板命名「书本画板 1（书脊 5.3mm）」这样的格式，方便在画板列表里认。

  v7.4 (2026-12-15)：画板上下间距从 20mm 调到 40mm（新建文档与当前文档叠放同一套）。
  v7.3 (2026-12-15)：
    · 出血相关代码全部移除（原先新建文档时尝试往 DocumentPreset 写出血字段，
      实际没生效；现在新建文档只管建文档，出血自行处理）。
    · 文字标注改成「下面 + 左边」的看图式标注，颜色 C100 M0 Y0 K0（青）：
        - 每个块正下方居中写自己的宽度：勒口宽 / 封底宽 / 封面宽 / 书脊宽；
          书脊宽；勒口宽为 0 时不写勒口宽那一行；
        - 画板左侧垂直居中写 封面高（右对齐到画板左边 8mm 处）。
    · 新增开关 baseRect：勾选后每个画板先铺一块与画板一模一样大小的矩形框
      （宽 = 该画板总宽、高 = 封面高，位置与画板重合），填色 C10 M0 Y0 K0，
      放在所有块最下面（先建），不随 asGuides 转参考线。

  v8.41 (2026-12-21)：新建文档时支持写入真实文档出血：
    · 仅 newDoc === true 时生效，不改当前已打开文档的出血；
    · panelCfg.bleed 单位 mm（默认 3，四边统一，0~25.4mm，对应 0~72pt）；
    · 写 DocumentPreset.documentBleedLink = true 与 documentBleedOffset（单位 pt）；
      v7.3 当时没生效是因为误写成了 documentBleedOffsetRect（不是官方属性名）。
    · 真正应用依赖 Illustrator CC2018+ 的 DocumentPreset 出血属性与 addDocument；
      旧版/失败时照常建文档，结果文案里明确提示「出血未设置」。

  v8.43 (2026-12-21)：文字标注改一个字 —— 左侧封底块原来写「封面宽」，改为「封底宽」；
    右侧封面块仍写「封面宽」（两块宽度相同，只是名称不再重复）。

  v8.44 (2026-12-21)：文案统一 —— 结果文案里「N 处标注」改说「N 处尺寸标注」，
    「C10 底框」改说「整版底框（C10）」，与面板选项名保持一致。
  v8.58 (2026-12-30)：按用户要求「整版底框（C10）」去掉「（C10）」，面板选项名与结果文案都改说「整版底框」。

  ⚠ 路径转参考线：PathItem.guides = true 是官方可写属性；转成参考线后不可打印。
    逐块单独创建、不编组 —— 编组里的路径设 guides 在部分版本上不生效。

  ⚠ 填色区分：勒口 / 书脊深灰，封面 / 封底浅灰；标注青色、C10 底框浅青。
    按文档色彩模式（CMYK / RGB）分别建色，不硬塞 RGB 或 CMYK。
*/

function ZW_bookArtboardRun(panelCfg) {
    panelCfg = panelCfg || {};

    var MM = 72 / 25.4;
    var MAX_MM = 5000;
    var MAX_BLEED_MM = 25.4;   // v8.41: Illustrator 文档出血上限 72pt
    var MAX_SPINES = 50;
    var MAX_STACK_MM = 5600;   // 画板自上而下叠起来的总高上限（约 Illustrator 画布上限）
    var CANVAS_EDGE_PT = 16000; // Illustrator 画布坐标硬上限约 ±16384pt，留余量
    var GAP = 20 * MM;         // 横向间距：当前文档里新画板组距最右画板 20mm
    var GAP_V = 40 * MM;       // 上下间距：画板从上往下叠放时相邻两块之间 40mm（v7.4）
    var NOTE_GAP = 8 * MM;     // 底部标注距画板底边
    var NOTE_LEFT_GAP = 8 * MM;// 左侧「封面高」标注距画板左边
    var NOTE_SIDE_MM = 40;     // 开标注时当前文档里向右挪的横向间距（给左侧标注留位）
    var NOTE_SIZE = 9;         // 标注字号（pt）

    function zwsResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }

    function errText(e) {
        if (!e) return "未知错误";
        if (e.message) return String(e.message);
        return String(e);
    }

    // 用户级错误（尺寸不对 / 没开文档等）：原样当状态行文案，不加「执行失败：」前缀
    function userErr(msg) {
        var e = new Error(msg);
        e.zwUser = true;
        return e;
    }

    function readMm(v, allowZero) {
        var n = parseFloat(v);
        if (isNaN(n)) return -1;
        if (n < 0) return -1;
        if (!allowZero && n <= 0) return -1;
        if (n > MAX_MM) return -1;
        return n;
    }

    function fmtNum(n) {
        var r = Math.round(n * 100) / 100;
        return String(r);
    }

    var coverW = readMm(panelCfg.coverW, false);
    var coverH = readMm(panelCfg.coverH, false);
    var flapW = readMm(panelCfg.flapW, true);
    if (coverW < 0 || coverH < 0 || flapW < 0) {
        return zwsResult(0, true,
            "尺寸不合法：封面宽 / 封面高要大于 0，勒口宽不能小于 0，且都不超过 " + MAX_MM + "mm。");
    }

    // 书脊厚度：spines（字符串或数组）优先，缺省回退到旧字段 spineW
    var spines = [];
    var badSpine = false;
    function pushSpine(v) {
        var n = readMm(v, false);
        if (n < 0) { badSpine = true; return; }
        spines.push(n);
    }
    var rawSpines = panelCfg.spines;
    if (rawSpines === undefined || rawSpines === null) rawSpines = panelCfg.spineW;
    if (rawSpines !== undefined && rawSpines !== null) {
        if (typeof rawSpines === "string") {
            var parts = rawSpines.split(/[\s,;、，；]+/);
            for (var pi = 0; pi < parts.length; pi++) {
                if (parts[pi] !== "") pushSpine(parts[pi]);
            }
        } else if (typeof rawSpines === "object" && rawSpines.length !== undefined) {
            for (var li = 0; li < rawSpines.length; li++) pushSpine(rawSpines[li]);
        } else {
            pushSpine(rawSpines);
        }
    }
    if (badSpine) {
        return zwsResult(0, true,
            "书脊厚度不合法：每行一个数字，要大于 0 且不超过 " + MAX_MM + "mm。");
    }
    if (!spines.length) {
        return zwsResult(0, true, "请至少输入一个书脊厚度（每行一个，单位 mm）。");
    }
    if (spines.length > MAX_SPINES) {
        return zwsResult(0, true, "书脊厚度最多 " + MAX_SPINES + " 个。");
    }

    var asGuides = panelCfg.asGuides === true;
    var newDoc = panelCfg.newDoc === true;
    // v8.41: 出血只在新建文档时有意义（默认 3mm，四边统一；0 合法）
    var bleedMm = 0;
    var bleedPt = 0;
    if (newDoc) {
        var rawBleed = panelCfg.bleed;
        if (rawBleed === undefined || rawBleed === null || rawBleed === "") rawBleed = 3;
        bleedMm = readMm(rawBleed, true);
        if (bleedMm < 0 || bleedMm > MAX_BLEED_MM) {
            return zwsResult(0, true,
                "出血不合法：要大于等于 0 且不超过 " + MAX_BLEED_MM + "mm。");
        }
        bleedPt = bleedMm * MM;
    }
    var annotate = panelCfg.annotate === true;
    var baseRect = panelCfg.baseRect === true;
    // v7.8.2: 底框四周外扩 mm（默认 3，0 = 正好同画板）
    var rawBasePad = panelCfg.basePad;
    if (rawBasePad === undefined || rawBasePad === null || rawBasePad === "") rawBasePad = 3;
    var basePadMm = readMm(rawBasePad, true);
    if (basePadMm < 0) {
        return zwsResult(0, true, "底框外扩不合法：要大于等于 0 且不超过 " + MAX_MM + "mm。");
    }
    var BP = basePadMm * MM;

    var F = flapW * MM;
    var CW = coverW * MM;
    var H = coverH * MM;

    // 每个书脊厚度一个画板（从上往下按输入顺序，上下间距 40mm）
    var boards = [];
    var maxW = 0;
    for (var bi = 0; bi < spines.length; bi++) {
        var sw = spines[bi];
        var tw = flapW * 2 + coverW * 2 + sw;
        if (tw > maxW) maxW = tw;
        boards.push({ spine: sw, totalW: tw, W: tw * MM, S: sw * MM });
    }
    var gapV = GAP_V;
    var totalStack = boards.length * H + (boards.length - 1) * gapV;
    if (totalStack > MAX_STACK_MM * MM) {
        return zwsResult(0, true,
            "画板从上往下叠起来约 " + Math.round(totalStack / MM) + "mm，超过约 " + MAX_STACK_MM +
            "mm 上限：请减少书脊数量，或把封面高改小。");
    }

    function artName(bd, idx) {
        return "书本画板 " + (idx + 1) + "（书脊 " + fmtNum(bd.spine) + "mm）";
    }

    function spineListText() {
        var arr = [], i;
        if (spines.length <= 6) {
            for (i = 0; i < spines.length; i++) arr.push(fmtNum(spines[i]));
            return arr.join(" / ");
        }
        for (i = 0; i < 5; i++) arr.push(fmtNum(spines[i]));
        return arr.join(" / ") + " … 共 " + spines.length + " 个";
    }

    // 新建文档：优先走 DocumentPreset，旧版没有 addDocument 就退回普通新建
    // v8.41: 预设里写真实文档出血（官方属性名是 documentBleedOffset，单位 pt）
    var presetBleedSet = false;
    // v8.49: addDocument 第一个参数要传字符串预设名（官方签名 addDocument(startupPreset, presetSettings)），
    //   从 app.startupPresetsList 里找真实的「打印 / Print」预设名（兼容中文版 AI），不再硬编码只传 "Print"。
    function startupPresetName() {
        var list = null;
        try { list = app.startupPresetsList; } catch (eSP) { list = null; }
        if (list && list.length) {
            var i, nm, first = "";
            for (i = 0; i < list.length; i++) {
                nm = "";
                try { nm = String(list[i] || ""); } catch (eI) { nm = ""; }
                if (!nm) continue;
                if (!first) first = nm;
                if (nm === "Print" || nm.indexOf("打印") !== -1) return nm;
            }
            if (first) return first;
        }
        return "Print";
    }

    function buildPresetDoc(w, h, bPt) {
        var preset = null;
        presetBleedSet = false;
        try {
            preset = new DocumentPreset();
            try { preset.title = "书本画板"; } catch (eT) { }
            preset.width = w;
            preset.height = h;
            try { preset.colorMode = DocumentColorMode.CMYK; } catch (eCM) { }
            try { preset.units = RulerUnits.Millimeters; } catch (eU) { }
            try { preset.numArtboards = 1; } catch (eN) { }
            try {
                if (typeof preset.documentBleedOffset !== "undefined") {
                    preset.documentBleedLink = true;
                    preset.documentBleedOffset = [bPt, bPt, bPt, bPt];
                    presetBleedSet = true;
                }
            } catch (eBleed) { presetBleedSet = false; }
        } catch (eP) {
            preset = null;
        }
        if (!preset) return null;
        if (typeof app.documents.addDocument === "function") {
            try { return app.documents.addDocument(startupPresetName(), preset); } catch (eAD) { }
            try { return app.documents.addDocument("Print", preset); } catch (eAD1) { }
            try { return app.documents.addDocument(preset); } catch (eAD2) { }
        }
        return null;
    }

    var madeCount = 0;
    var noteCount = 0;
    var baseCount = 0;
    var addedAbs = [];   // 本次新增的画板引用：失败时回滚删除，不留在画布上

    var oldCoord = null, coordSet = false;
    try {
        oldCoord = app.coordinateSystem;
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
        coordSet = true;
    } catch (eC) { }

    try {
        var doc = null;
        var isNew = false;
        var bleedApplied = false;

        if (newDoc) {
            // 预设先按「最宽画板 × 封面高」建一块，画板位置随后统一重排
            doc = buildPresetDoc(maxW * MM, H, bleedPt);
            if (doc) {
                bleedApplied = presetBleedSet;
            } else {
                try { doc = app.documents.add(DocumentColorSpace.CMYK, maxW * MM, H); } catch (eAdd) { doc = null; }
            }
            if (!doc) throw userErr("新建文档失败：Illustrator 拒绝创建文档。");
            isNew = true;
        } else {
            if (app.documents.length === 0) {
                throw userErr("请先打开一个文档，或勾选「新建文档」。");
            }
            doc = app.activeDocument;
        }

        // 画板排布：从上往下，第一块在最上面；当前文档里整组放最右画板右侧
        // （开标注时多留一点横向间距，免得左侧「封面高」压到前面的画板）
        var left = 0, stackTop = totalStack;
        if (isNew) {
            try { doc.artboards[0].artboardRect = [0, totalStack, boards[0].W, totalStack - H]; } catch (eAb) { }
            try { doc.artboards[0].name = artName(boards[0], 0); } catch (eAbN) { }
            for (var ai = 1; ai < boards.length; ai++) {
                var topI = totalStack - ai * (H + gapV);
                var abI = doc.artboards.add([0, topI, boards[ai].W, topI - H]);
                addedAbs.push(abI);
                try { abI.name = artName(boards[ai], ai); } catch (eAbN2) { }
            }
            try { doc.artboards.setActiveArtboardIndex(0); } catch (eAsa) { }
            var ar0 = doc.artboards[0].artboardRect;
            left = ar0[0];
            stackTop = ar0[1];
        } else {
            var maxRight = null;
            var i, r;
            for (i = 0; i < doc.artboards.length; i++) {
                r = doc.artboards[i].artboardRect;
                if (maxRight === null || r[2] > maxRight) maxRight = r[2];
            }
            if (maxRight === null) maxRight = 0;
            var activeIdx = 0;
            try { activeIdx = doc.artboards.getActiveArtboardIndex(); } catch (eAi) { }
            var activeTop = doc.artboards[activeIdx].artboardRect[1];
            left = maxRight + (annotate ? NOTE_SIDE_MM * MM : GAP);
            stackTop = activeTop;

            // v8.49: 先校验横向与纵向是否超出画布坐标上限，避免加到一半才失败留下半截画板
            var maxBW = boards[0].W;
            for (i = 1; i < boards.length; i++) {
                if (boards[i].W > maxBW) maxBW = boards[i].W;
            }
            var needSpan = (boards.length - 1) * (H + gapV) + H + (baseRect ? BP : 0);
            var canDownPt = stackTop + CANVAS_EDGE_PT - H;
            var maxFit = Math.floor(canDownPt / (H + gapV)) + 1;
            if (maxFit < 0) maxFit = 0;
            if (left + maxBW > CANVAS_EDGE_PT) {
                throw userErr("当前文档最右侧画布空间不够放新画板组（超出 Illustrator 画布边界）。请勾选「新建文档」，或把现有画板往画布中心挪一些。");
            }
            if (stackTop - needSpan < -CANVAS_EDGE_PT || stackTop > CANVAS_EDGE_PT) {
                throw userErr("从当前画板顶部往下排，画布剩余高度不够放 " + boards.length + " 个画板（这里最多约能放 "
                    + maxFit + " 个）。请减少书脊行数分批生成，或勾选「新建文档」。");
            }

            var firstNewIdx = doc.artboards.length;
            for (var aj = 0; aj < boards.length; aj++) {
                var topJ = stackTop - aj * (H + gapV);
                var abJ = doc.artboards.add([left, topJ, left + boards[aj].W, topJ - H]);
                addedAbs.push(abJ);
                try { abJ.name = artName(boards[aj], aj); } catch (eAbM) { }
            }
            try { doc.artboards.setActiveArtboardIndex(firstNewIdx); } catch (eAsa2) { }
        }

        // 图层：新建文档复用唯一的初始图层；当前文档新开一层，避免落在锁住/隐藏的图层上
        var layer = null;
        if (isNew) {
            try {
                layer = doc.layers[0];
                layer.name = "书本画板";
            } catch (eL0) { layer = null; }
        }
        if (!layer) {
            try {
                layer = doc.layers.add();
                layer.name = "书本画板";
            } catch (eL1) {
                throw userErr("无法新建图层：" + errText(eL1));
            }
        }

        // 按文档色彩模式建色：CMYK 文档给 CMYK 值，RGB 文档给近似 RGB 值
        function makeCmyk(c, m, y, k, r, g, b) {
            if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
                var col = new CMYKColor();
                col.cyan = c;
                col.magenta = m;
                col.yellow = y;
                col.black = k;
                return col;
            }
            var rgb = new RGBColor();
            rgb.red = r;
            rgb.green = g;
            rgb.blue = b;
            return rgb;
        }
        function makeGray(blackPct, rgbVal) {
            return makeCmyk(0, 0, 0, blackPct, rgbVal, rgbVal, rgbVal);
        }
        var darkColor = makeGray(75, 80);          // 勒口 / 书脊：深灰
        var lightColor = makeGray(20, 210);        // 封面 / 封底：浅灰
        var noteColor = makeCmyk(100, 0, 0, 0, 0, 174, 239);      // 标注文字：C100 M0 Y0 K0
        var baseColor = makeCmyk(10, 0, 0, 0, 230, 247, 253);     // C10 底框：C10 M0 Y0 K0

        var fontObj = null;
        if (annotate) {
            var fontNames = ["MicrosoftYaHei", "MicrosoftYaHeiUI", "SimHei", "PingFangSC-Regular", "STHeitiSC-Light", "ArialUnicodeMS"];
            for (var fi = 0; fi < fontNames.length; fi++) {
                try {
                    fontObj = app.textFonts.getByName(fontNames[fi]);
                    break;
                } catch (eFont) { }
            }
        }

        // 文字标注统一走这里：
        //   mode "center" → 水平居中到 ax、顶边对齐到 ay（画板下方，对着各自那块）
        //   mode "left"   → 右对齐到 ax、垂直居中到 ay（画板左侧，封面高）
        function addNote(text, mode, ax, ay) {
            var tf = layer.textFrames.add();
            tf.contents = text;
            tf.name = text;
            try {
                var attr = tf.textRange.characterAttributes;
                attr.size = NOTE_SIZE;
                attr.fillColor = noteColor;
                if (fontObj) {
                    try { attr.textFont = fontObj; } catch (eTextFont) { }
                }
            } catch (eAttr) { }
            try {
                var gb = tf.geometricBounds;
                var dx, dy;
                if (mode === "left") {
                    dx = ax - gb[2];
                    dy = ay - (gb[1] + gb[3]) / 2;
                } else {
                    dx = ax - (gb[0] + gb[2]) / 2;
                    dy = ay - gb[1];
                }
                tf.translate(dx, dy);
            } catch (ePos) { }
            noteCount++;
        }

        var guideFail = 0;
        for (var bd_i = 0; bd_i < boards.length; bd_i++) {
            var bd = boards[bd_i];
            var bTop = stackTop - bd_i * (H + gapV);
            var bLeft = left;

            // C10 底框：v7.8.2 起上下左右各外扩 BP（默认 3mm），先画所以在最下层；不跟随参考线开关
            if (baseRect) {
                var bg = layer.pathItems.rectangle(bTop + BP, bLeft - BP, bd.W + BP * 2, H + BP * 2);
                bg.name = "C10 底框";
                bg.filled = true;
                bg.fillColor = baseColor;
                bg.stroked = false;
                baseCount++;
            }

            var pieces = [];
            if (flapW > 0) pieces.push({ name: "勒口（左）", x: 0, w: F, dark: true });
            pieces.push({ name: "封底", x: F, w: CW, dark: false });
            pieces.push({ name: "书脊", x: F + CW, w: bd.S, dark: true });
            pieces.push({ name: "封面", x: F + CW + bd.S, w: CW, dark: false });
            if (flapW > 0) pieces.push({ name: "勒口（右）", x: F + CW + bd.S + CW, w: F, dark: true });

            for (var k = 0; k < pieces.length; k++) {
                var pc = pieces[k];
                var item = layer.pathItems.rectangle(bTop, bLeft + pc.x, pc.w, H);
                item.name = pc.name;
                item.filled = true;
                item.fillColor = pc.dark ? darkColor : lightColor;
                item.stroked = false;
                if (asGuides) {
                    try { item.guides = true; } catch (eG) { guideFail++; }
                }
                madeCount++;
            }

            // 文字标注（v7.3）：每块正下方居中写宽度，画板左侧居中写封面高（青色 C100）
            if (annotate) {
                var noteBottomY = bTop - H - NOTE_GAP;
                if (flapW > 0) {
                    addNote("勒口宽：" + fmtNum(flapW) + "mm", "center", bLeft + F / 2, noteBottomY);
                }
                addNote("封底宽：" + fmtNum(coverW) + "mm", "center", bLeft + F + CW / 2, noteBottomY);
                addNote("书脊宽：" + fmtNum(bd.spine) + "mm", "center", bLeft + F + CW + bd.S / 2, noteBottomY);
                addNote("封面宽：" + fmtNum(coverW) + "mm", "center", bLeft + F + CW + bd.S + CW / 2, noteBottomY);
                if (flapW > 0) {
                    addNote("勒口宽：" + fmtNum(flapW) + "mm", "center",
                        bLeft + F + CW + bd.S + CW + F / 2, noteBottomY);
                }
                addNote("封面高：" + fmtNum(coverH) + "mm", "left",
                    bLeft - NOTE_LEFT_GAP, bTop - H / 2);
            }
        }
        if (asGuides && guideFail > 0) {
            throw userErr("已生成 " + madeCount + " 块，但其中 " + guideFail + " 块没能转成参考线。");
        }

        var txt = asGuides
            ? ("已生成 " + madeCount + " 条参考线（" + boards.length + " 个画板）。")
            : (boards.length === 1
                ? ("已生成 1 个画板（" + fmtNum(boards[0].totalW) + " × " + fmtNum(coverH) + " mm）。")
                : ("已生成 " + boards.length + " 个画板（每版 " + (madeCount / boards.length) + " 块色块，书脊 " + spineListText() + " mm）。"));
        if (annotate && noteCount > 0) txt += " 已加 " + noteCount + " 处尺寸标注。";
        if (baseRect && baseCount > 0) txt += " 已加 " + baseCount + " 个整版底框。";
        if (isNew && bleedMm > 0) {
            if (bleedApplied) txt += " 新文档出血已设为 " + fmtNum(bleedMm) + "mm。";
            else txt += "（当前 Illustrator 不支持新建文档预设出血，出血未设置。）";
        }

        try { app.redraw(); } catch (eRedraw) { }

        if (coordSet) {
            try { app.coordinateSystem = oldCoord; } catch (eR1) { }
            coordSet = false;
        }
        return zwsResult(madeCount, false, txt);

    } catch (e) {
        // v8.49: 出错时回滚本次已新建的画板，不把半截画板留在用户画布上
        for (var ri = addedAbs.length - 1; ri >= 0; ri--) {
            try { if (addedAbs[ri] && typeof addedAbs[ri].remove === "function") addedAbs[ri].remove(); } catch (eRmAb) { }
        }
        if (coordSet) {
            try { app.coordinateSystem = oldCoord; } catch (eR2) { }
        }
        var msg = (e && e.zwUser) ? String(e.message || e) : ("执行失败：" + errText(e));
        return zwsResult(madeCount, true, msg);
    }
}
