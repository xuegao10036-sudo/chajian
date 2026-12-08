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
*/

function ZW_swapObjectsRun(panelCfg) {
    panelCfg = panelCfg || {};

    // 参考点名：索引 0~8 = 左上 / 上 / 右上 / 左 / 居中 / 右 / 左下 / 下 / 右下
    var REF_HINTS = ["TOPLEFT", "TOP", "TOPRIGHT", "LEFT", "CENTER", "RIGHT", "BOTTOMLEFT", "BOTTOM", "BOTTOMRIGHT"];
    var REF_CN = ["左上", "上", "右上", "左", "居中", "右", "左下", "下", "右下"];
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

    function zwsResult(count, isError, text) {
        return "ZW1|" + count + "|" + (isError ? 1 : 0) + "|" + text;
    }

    // =====================================================
    // 前置检查
    // =====================================================
    if (app.documents.length === 0) {
        var noDoc = "请先打开一个 Illustrator 文档。";
        alert(noDoc);
        return zwsResult(0, true, noDoc);
    }

    var doc = app.activeDocument;
    var sel = doc.selection;
    if (!sel || sel.length < 2) {
        var few = "请先选中 2 个对象（第一个和第二个互换位置）。";
        alert(few);
        return zwsResult(0, true, few);
    }

    // 参考线不该参与交换（原脚本同样先剔掉）—— 它会留在原地，还会顶掉"第二个对象"的位置
    deselectGuides(sel);
    sel = doc.selection;
    if (!sel || sel.length < 2) {
        var guideOnly = "选中的对象不足 2 个（参考线不参与换位置）。请再选一个对象后重试。";
        alert(guideOnly);
        return zwsResult(0, true, guideOnly);
    }

    if (!swapX && !swapY && !swapOrder) {
        var nothing = "X 轴、Y 轴和图层顺序都没勾，没有可执行的操作。";
        alert(nothing);
        return zwsResult(0, true, nothing);
    }

    var dataA = getObjectData(sel[0]);
    var dataB = getObjectData(sel[1]);

    // =====================================================
    // 交换
    // =====================================================
    var moved = true;
    if (swapX || swapY) {
        moved = swapPositions(dataA, dataB, swapX, swapY, !useVisible, refName, useOpaMask);
    }
    if (!moved) {
        var moveFail = "位置没有换成功：两个对象中至少有一个被锁定或不可移动。";
        return zwsResult(0, true, moveFail);
    }

    if (swapOrder) {
        try {
            swapOrderInLayer(dataA.obj, dataB.obj);
        } catch (eOrder) { }
    }

    // 换完保持选中（原脚本在 win.onClose 里也是这么做的）
    try { app.selection = [dataA.obj, dataB.obj]; } catch (eSel) { }
    try { app.redraw(); } catch (eRedraw) { }

    var axisText = (swapX && swapY) ? "X 轴 + Y 轴"
        : (swapX ? "X 轴" : (swapY ? "Y 轴" : "仅图层顺序"));
    var tail = "（" + axisText + "，参考点 " + REF_CN[refIdx] + "，"
        + (useVisible ? "可视外框" : "几何外框") + "）";
    if (swapOrder) tail += "，图层顺序已交换";
    tail += "。";

    return zwsResult(2, false, "已交换 2 个对象的位置" + tail);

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
                if (tmpLayer) {
                    tmpLayer.remove();
                    tmpLayer = undefined;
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
            try {
                dataA.obj.translate(translateX, translateY);
                dataB.obj.translate(-translateX, -translateY);
                return true;
            } catch (err) {
                return false;
            }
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
            return true;
        } catch (errAct) {
            try { if (tmpLay) tmpLay.remove(); } catch (errLay) { }
            try { app.unloadAction(moveAct.set, ''); } catch (errUnload3) { }
            return false;
        }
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

    // 图层内前后顺序互换：借一个临时路径当"占位"，三步把 A、B 对调
    function swapOrderInLayer(objA, objB) {
        var tmpObj = objA.parent.pathItems.add();
        tmpObj.move(objA, ElementPlacement.PLACEBEFORE);
        objA.move(objB, ElementPlacement.PLACEBEFORE);
        objB.move(tmpObj, ElementPlacement.PLACEBEFORE);
        tmpObj.remove();
    }
}
