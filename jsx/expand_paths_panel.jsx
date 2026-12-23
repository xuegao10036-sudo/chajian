#target illustrator
/*
  扩展（wuliuma 面板第五页签）
  ----------------------------------------------------------------------------
  把路径的「填充 + 描边」扩成面：对象 → 扩展。参考印前检查 v12.75~v12.78 那张卡。

  ⚠ 为什么绕: AI 的 JSX 没有 expand 接口（转曲有 TextFrame.createOutline，扩展连一个对象方法都没有），
    唯一可脚本化的入口是菜单命令；而 Expand3 每次调用都会弹扩展对话框（模态，没法批量）。
    ⇒ 运行时生成临时动作（.aia）→ app.loadAction / app.doScript，参数里把「填充 / 描边」勾死、
      /showDialog 0 关掉弹窗，全程静默；跑完 unloadAction 并删掉临时文件。
    ⚠ 只扩填充与描边，不像「扩展外观(expandStyle)」会把投影/发光这类活效果一起烤掉。
  ⚠ 破坏性: 描边宽度信息永久消失，不可撤销 —— 面板上必须先确认再跑。

  v5.8（2026-12-08）接入面板:
    · 入口 ZW_expandPathsRun(panelCfg)，scope = "sel" / "all"，dryRun 只数不动（确认框用）。
    · 结果同款协议: 成功 ZW1|N|0|文案，失败 ZW1|0|1|原因。
    · 验证: 扩展会把 1 条带描边的路径拆成 2 条（填充 + 描边轮廓），所以用
      pathItems / compoundPathItems 长度变化 + 首个目标成了死引用 双判；两个都不动就如实报错，
      绝不假装成功。
    · 范围: 参考线、剪切蒙版路径跳过（扩蒙版路径会把蒙版拆掉）；复合路径只收整条，组件不重复入列；
      文字与位图不参与（文字走转曲）。
*/

// v8.49: 缓存 dryRun 时的目标快照，confirm:true 执行前核对选区未变化（防确认中途改选对象扩错目标）
var __ZW_EXP_CONFIRM = null;

function ZW_expandPathsRun(panelCfg) {
    panelCfg = panelCfg || {};
    var scope = panelCfg.scope === "sel" ? "sel" : (panelCfg.scope === "both" ? "both" : "all");
    var dryRun = panelCfg.dryRun === true;

    var ACT_NAME = "zwExpFS";
    // v8.49: 固定动作组名（原来每次带时间戳新建组名，卸载失败就会在动作面板残留一堆组）
    var SET_NAME = "zwExpandPanel";

    function zwsResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }

    var doc = null;
    var tList = [];
    var uiSaved = null;
    var tmpSet = "";
    var tmpFile = null;

    try {
        if (app.documents.length === 0) {
            return zwsResult(0, true, "请先打开一个 Illustrator 文档。");
        }
        doc = app.activeDocument;

        // dryRun="both": 一次把两个范围都数出来，面板切到本页时刷新状态行用（少一次跨进程调用）
        if (dryRun && scope === "both") {
            var allT = collectTargets("all");
            var selT = collectTargets("sel");
            var txt = "全部可扩展 " + allT.list.length + " 个路径，选中 " + selT.list.length + " 个";
            if (allT.skip) txt += "（全部范围跳过 " + allT.skip + " 个：锁定/隐藏/参考线/蒙版/非路径）";
            return zwsResult(allT.list.length, false, txt + "。");
        }

        var t = collectTargets(scope);
        tList = t.list;

        if (dryRun) {
            if (!tList.length) {
                return zwsResult(0, true, (scope === "sel")
                    ? "选中的对象里没有可扩展的路径（文字请先转曲，位图不参与扩展）。"
                    : "文档里没有可扩展的路径（可能全部被锁定或隐藏）。");
            }
            try { __ZW_EXP_CONFIRM = { scope: scope, snap: snapshotOf(tList) }; } catch (eCf) { __ZW_EXP_CONFIRM = null; }
            return zwsResult(tList.length, false,
                (scope === "sel" ? "选中可扩展 " : "全部可扩展 ") + tList.length + " 个路径"
                + (t.skip ? "（跳过 " + t.skip + " 个：锁定/隐藏/参考线/蒙版/非路径）" : "")
                + "。");
        }

        if (!tList.length) {
            return zwsResult(0, true, (scope === "sel")
                ? "选中的对象里没有可扩展的路径（文字请先转曲，位图不参与扩展）。"
                : "文档里没有可扩展的路径（可能全部被锁定或隐藏）。");
        }

        if (panelCfg.confirm === true) {
            var snap = __ZW_EXP_CONFIRM;
            __ZW_EXP_CONFIRM = null;
            if (!snap || snap.scope !== scope || !sameSnapshot(tList, snap.snap)) {
                return zwsResult(0, true, scope === "sel"
                    ? "确认前选区已变化，本次未扩展。请重新点「扩展选中」统计确认。"
                    : "确认后文档对象已变化，本次未扩展。请重新点「扩展全部」统计确认。");
            }
        }

        var beforeP = 0, beforeC = 0;
        try { beforeP = doc.pathItems.length; } catch (eBP) { }
        try { beforeC = doc.compoundPathItems.length; } catch (eBC) { }

        // 一次性塞选集：逐项 selected = true 在几千个对象上要几十秒，赋值是一条命令
        try { doc.selection = null; } catch (eNul) { }
        try {
            doc.selection = tList;
        } catch (eSelSet) {
            return zwsResult(0, true, "选中这批对象失败（可能混进了不可选中的对象）："
                + String(eSelSet && eSelSet.message ? eSelSet.message : eSelSet) + "。");
        }

        tmpSet = SET_NAME;
        var stamp = new Date().getTime();
        try { uiSaved = app.userInteractionLevel; } catch (eUi) { uiSaved = null; }
        try { app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS; } catch (eUi2) { }

        var actErr = "";
        try {
            // 先清同名残留组（上次中途异常退出时可能有），再加载，保证不会越攒越多
            try { app.unloadAction(tmpSet, ""); } catch (ePreU) { }
            tmpFile = new File(Folder.temp.fsName + "/zw_expand_" + stamp + ".aia");
            tmpFile.encoding = "UTF-8";
            if (!tmpFile.open("w")) throw new Error("临时动作文件写不进去：" + tmpFile.fsName);
            tmpFile.write(expandAiaText(tmpSet, ACT_NAME));
            tmpFile.close();
            app.loadAction(tmpFile);
            app.doScript(ACT_NAME, tmpSet);
        } catch (eRun) {
            actErr = String(eRun && eRun.message ? eRun.message : eRun);
        }

        var afterP = 0, afterC = 0;
        try { afterP = doc.pathItems.length; } catch (eAP) { }
        try { afterC = doc.compoundPathItems.length; } catch (eAC) { }

        // 首个目标成了死引用 = 扩展确实把它替换掉了
        var dead = false;
        try { if (!tList[0].parent) dead = true; } catch (eDead) { dead = true; }

        var changed = (afterP !== beforeP) || (afterC !== beforeC) || dead;
        if (!changed) {
            return zwsResult(0, true, "扩展没有生效"
                + (actErr ? "：" + actErr
                    : "（命令执行了，但文档里一个对象都没变 —— 这批路径可能本来就没有可扩的填充/描边，或这台 AI 不认这条命令）")
                + "。");
        }

        var msg = "已扩展 " + tList.length + (scope === "sel" ? " 个选中路径" : " 个路径")
            + "（路径数 " + beforeP + " → " + afterP + "）"
            + (t.skip ? "，跳过 " + t.skip + " 个（锁定/隐藏/参考线/蒙版/非路径）" : "")
            + (actErr ? "；命令回报: " + actErr : "") + "。";
        return zwsResult(tList.length, false, msg);
    } catch (err) {
        return zwsResult(0, true, "扩展失败："
            + String(err && err.message ? err.message : err) + "。");
    } finally {
        // v8.4/v8.49: dryRun / 前置失败早退时 tmpSet 还是空串；固定组名只卸载一次，不残留垃圾组
        if (tmpSet) {
            try { app.unloadAction(tmpSet, ""); } catch (eU1) { }
        }
        try { if (tmpFile && tmpFile.exists) tmpFile.remove(); } catch (eRm) { }
        try { if (uiSaved !== null) app.userInteractionLevel = uiSaved; } catch (eUi3) { }
    }

    // =====================================================
    // 收集可扩展目标
    // =====================================================
    function snapshotOf(list) {
        var ids = [], hasAll = true;
        for (var i = 0; i < list.length; i++) {
            var u = "";
            try { if (list[i] && list[i].uuid) u = String(list[i].uuid); } catch (eU) { u = ""; }
            if (!u) hasAll = false;
            ids.push(u);
        }
        return { ids: hasAll ? ids.join("|") : "", refs: list.slice(0) };
    }

    function sameSnapshot(list, snap) {
        if (!list || !snap || !snap.refs || list.length !== snap.refs.length) return false;
        if (snap.ids) {
            return snapshotOf(list).ids === snap.ids;
        }
        for (var i = 0; i < list.length; i++) {
            if (list[i] !== snap.refs[i]) return false;
        }
        return true;
    }

    function hasTarget(list, it) {
        for (var hi = 0; hi < list.length; hi++) {
            if (list[hi] === it) return true;
        }
        return false;
    }

    function pushTarget(out, it) {
        if (!hasTarget(out.list, it)) out.list.push(it);
    }

    function collectCompound(cp, out) {
        if (!cp) { out.skip++; return; }
        var bad = false;
        try { if (cp.clipping === true) bad = true; } catch (eC0) { }
        if (!bad) bad = isBlocked(cp);
        if (bad) out.skip++;
        else pushTarget(out, cp);
    }

    // v8.4: 「选中」范围与「全部」同口径 —— 跳过锁定/隐藏/参考线/蒙版，
    //   复合路径只收整条；选中的组拆开只收组内可扩展路径（不再把 GroupItem 直接塞进选区，
    //   否则组里的剪切蒙版路径也会被一起扩展，和「全部」范围结果不一致）。
    function collectSelected(item, out, topLevel, depth) {
        if (!item || depth > 40) return;
        var tn = "";
        try { tn = item.typename; } catch (eT0) { if (topLevel) out.skip++; return; }
        var par, bad;
        if (tn === "PathItem") {
            par = "";
            try { par = item.parent.typename; } catch (eP0) { }
            if (par === "CompoundPathItem") {
                var cpOwner = null;
                try { cpOwner = item.parent; } catch (eCp0) { }
                if (cpOwner) collectCompound(cpOwner, out);
                return;   // 组件不重复入列
            }
            bad = false;
            try { if (item.guides === true || item.clipping === true) bad = true; } catch (eG0) { }
            if (!bad) bad = isBlocked(item);
            if (bad) out.skip++;
            else pushTarget(out, item);
            return;
        }
        if (tn === "CompoundPathItem") {
            collectCompound(item, out);
            return;
        }
        if (tn === "GroupItem") {
            if (isBlocked(item)) { out.skip++; return; }
            var kids = null, kn = 0, before = out.list.length;
            try { kids = item.pageItems; kn = kids.length; } catch (eKids) { kids = null; kn = 0; }
            if (kids) {
                for (var ki = 0; ki < kn; ki++) {
                    var kid = null;
                    try { kid = kids[ki]; } catch (eKid) { kid = null; }
                    if (!kid) continue;
                    var ktn = "";
                    try { ktn = kid.typename; } catch (eKt) { continue; }
                    if (ktn === "PathItem" || ktn === "CompoundPathItem" || ktn === "GroupItem") {
                        collectSelected(kid, out, false, depth + 1);
                    }
                }
            }
            if (topLevel && out.list.length === before) out.skip++;
            return;
        }
        if (topLevel) out.skip++;
    }

    function collectTargets(sc) {
        var out = { list: [], skip: 0 };
        var i, it, tn, bad, par, ed, b, cur;

        if (sc === "sel") {
            cur = null;
            try { cur = doc.selection; } catch (eS) { cur = null; }
            if (!cur) cur = [];
            for (i = 0; i < cur.length; i++) {
                collectSelected(cur[i], out, true, 0);
            }
            return out;
        }

        // 全部: 普通路径按下标取，整轮只跑一次
        var ps = null, n = 0;
        try { ps = doc.pathItems; n = ps.length; } catch (ePL) { n = 0; }
        for (i = 0; i < n; i++) {
            it = null;
            try { it = ps[i]; } catch (ePi) { continue; }
            if (!it) continue;
            par = "";
            try { par = it.parent.typename; } catch (eP1) { }
            if (par === "CompoundPathItem") continue;   // 组件: 由下面的 compoundPathItems 整条收
            bad = false;
            try { if (it.guides === true || it.clipping === true) bad = true; } catch (eG1) { }
            if (!bad) bad = isBlocked(it);
            if (bad) out.skip++;
            else out.list.push(it);
        }

        var cps = null, cn = 0;
        try { cps = doc.compoundPathItems; cn = cps.length; } catch (eCL) { cn = 0; }
        for (i = 0; i < cn; i++) {
            it = null;
            try { it = cps[i]; } catch (eCi) { continue; }
            if (!it) continue;
            bad = false;
            try { if (it.clipping === true) bad = true; } catch (eG2) { }
            if (!bad) bad = isBlocked(it);
            if (bad) out.skip++;
            else out.list.push(it);
        }
        return out;
    }

    // item.editable 一条就覆盖「自身锁定 + 祖先锁定 + 隐藏」；读不到时回落逐级查 locked/hidden
    function isBlocked(it) {
        var ed = null;
        try { ed = it.editable; } catch (eEd) { ed = null; }
        if (ed === false) return true;
        if (ed === true) return false;
        var node = it, guard = 0;
        while (node && guard < 40) {
            try { if (node.locked === true || node.hidden === true) return true; } catch (eN) { }
            try { node = node.parent; } catch (eP) { node = null; }
            guard++;
            if (node && node.typename === "Document") break;
        }
        return false;
    }

    function hexName(s) {
        var h = "", i, c, x;
        for (i = 0; i < s.length; i++) {
            c = s.charCodeAt(i);
            x = c.toString(16);
            while (x.length < 2) x = "0" + x;
            h += x;
        }
        return h;
    }

    // 「对象 → 扩展」动作文本：4 个勾选框的 key 是固定的，顺序不能换
    //   对象=0（活画/混合不拆）、填充=1、描边=1、渐变网格=0，与对话框默认一致
    function expandAiaText(setName, actName) {
        return [
            "/version 3",
            "/name [ " + setName.length,
            "  " + hexName(setName),
            "]",
            "/isOpen 1",
            "/actionCount 1",
            "/action-1 {",
            "  /name [ " + actName.length,
            "    " + hexName(actName),
            "  ]",
            "  /keyIndex 0",
            "  /colorIndex 0",
            "  /isOpen 1",
            "  /eventCount 1",
            "  /event-1 {",
            "    /useRulersIn1stQuadrant 0",
            "    /internalName (ai_plugin_expand)",
            "    /localizedName [ 6",
            "      457870616e64",
            "    ]",
            "    /isOpen 0",
            "    /isOn 1",
            "    /hasDialog 1",
            "    /showDialog 0",
            "    /parameterCount 4",
            "    /parameter-1 {",
            "      /key 1868720756",
            "      /showInPalette -1",
            "      /type (boolean)",
            "      /value 0",
            "    }",
            "    /parameter-2 {",
            "      /key 1718185068",
            "      /showInPalette -1",
            "      /type (boolean)",
            "      /value 1",
            "    }",
            "    /parameter-3 {",
            "      /key 1937011307",
            "      /showInPalette -1",
            "      /type (boolean)",
            "      /value 1",
            "    }",
            "    /parameter-4 {",
            "      /key 1936553064",
            "      /showInPalette -1",
            "      /type (boolean)",
            "      /value 0",
            "    }",
            "  }",
            "}"
        ].join("\n");
    }
}
