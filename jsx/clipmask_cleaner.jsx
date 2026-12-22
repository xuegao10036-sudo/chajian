/*
 * ClipMask Cleaner v1.3.2 - Illustrator host script (ExtendScript, ES3 only)
 * Illustrator 2019 (23.0) and later, Windows / macOS.
 *
 * v7.0 (2026-12-15): ported into the "chajian" panel as its sixth tab.
 *   Source   : ClipMaskCleaner v1.3.2 by Qiaoke LU (see the "Source" section in README). The algorithm below
 *              is kept as-is on purpose; only these things changed:
 *   Renamed  : CMR -> ZWCM, so it never collides with the standalone ClipMaskCleaner
 *              extension when both are installed (both files declare a global otherwise).
 *   Added    : ZW_clipMaskInfo / ZW_clipMaskScan / ZW_clipMaskRun -- the panel calls these
 *              with ONE argument object (built by js/runner.js) and gets a JSON string back,
 *              the same convention as ZW_barcodeEanRun and friends.
 *   Fixed    : (1) IGNORE_LOCK was left set when scan() bailed out early (no document /
 *              no selection), so a later run() skipped the editability test and could delete
 *              a no-fill rectangle inside a locked or hidden object even with "unlock" off.
 *              (2) run() always cleared the document selection, so the panel lost it and the
 *              scope silently fell back to "whole document"; the selection is now restored.
 *   Kept     : everything else -- the frame heuristic, the temporary unlock/restore records,
 *              the layer-mask handling and the pure-ASCII / ES3 constraint.
 *
 * Internal API (the IIFE below):
 *   ZWCM.info()  -> { hasDoc, docName, sel, items }  (read-only, cheap)
 *   ZWCM.scan(scope, tol, unlock)   unlock optional (default true): same skip rule as run()
 *   ZWCM.run(scope, mode, deleteMask, ungroup, unlock, cleanEmpty, bigFrames, oversized, tol, keepNamed)
 *     keepNamed (v1.2.1, optional): never ungroup groups that have a name in the Layers panel
 *     scope : "selection" | "document"
 *     mode  : "frames" (default: only remove clip frames that crop nothing)
 *             "all"    (release every clipping mask)
 *   Both return a JSON string.
 *
 * Frame heuristic (mode "frames"), evaluated per clip group, innermost first:
 *   content = union of the *effective visible* bounds of every item in the group except the
 *             clipping object (nested clip groups count as their clip-path bounds; invisible
 *             paths with no fill and no stroke, guides and empty text are ignored).
 *   The clip group is a useless frame when the clip shape contains the content rectangle
 *   (content shrunk by the tolerance). Shape test: rectangles -> bounds compare; any other
 *   path / compound path -> curves flattened, all 4 corners inside (even-odd) and no edge of
 *   the shape crosses the rectangle. Text masks, unknown objects or errors -> kept.
 *   Option "oversized": a frame whose shape contains the whole artboard it sits on only crops
 *   content outside the artboard, so it may be removed as well.
 *
 * This file is pure ASCII on purpose (ExtendScript + a .bat-driven install). All user-facing
 * Chinese text lives in panels/panel.html, same rule as the other ZW_* scripts.
 */

var ZWCM = (function () {

    var S = null;          /* stats of the current run */
    var MAX_ERR = 40;
    var EPS = 0.01;
    var MAX_VERTS = 20000; /* shapes with more flattened vertices are treated as "unknown" */
    var effError = false;  /* set when effective bounds could not be computed reliably */

    /* ------------------------------------------------------------------ */
    /* helpers                                                            */
    /* ------------------------------------------------------------------ */

    var KEEP_NAMED = false;
    var IGNORE_LOCK = false;  /* scan only: count locked big frames when the run will unlock them */

    function newStats() {
        return {
            ok: true, scope: '', mode: '',
            found: 0,
            released: 0,         /* mode all: clip groups released */
            framesRemoved: 0,    /* mode frames: useless frames removed */
            oversizedRemoved: 0, /* mode frames: artboard-sized frames removed (option) */
            cropsKept: 0,        /* mode frames: real crops kept */
            uncertainKept: 0,    /* mode frames: text masks / unknown shapes kept */
            nested: 0,
            compoundMasks: 0,
            textMasks: 0,
            noClipPath: 0,
            menuFallback: 0,
            layerMasks: 0,
            layerMasksKept: 0,
            pathsDeleted: 0,
            pathsKept: 0,
            ungrouped: 0,
            groupsKeptStyle: 0,
            groupsKeptNamed: 0,
            skippedLocked: 0,
            bigFrames: 0,        /* unclipped no-fill no-stroke rectangles removed */
            emptyGroups: 0,
            strayPoints: 0,
            emptyTexts: 0,
            unlockedItems: 0,
            restoredItems: 0,
            passes: 0,
            errorCount: 0,
            errors: [],
            ms: 0
        };
    }

    function hex4(n) {
        var h = n.toString(16);
        while (h.length < 4) { h = '0' + h; }
        return h;
    }

    function esc(s) {
        var out = '', i, c, code;
        s = String(s);
        for (i = 0; i < s.length; i++) {
            c = s.charAt(i);
            code = s.charCodeAt(i);
            if (c === '"') { out += '\\"'; }
            else if (c === '\\') { out += '\\\\'; }
            else if (c === '\n') { out += '\\n'; }
            else if (c === '\r') { out += '\\r'; }
            else if (c === '\t') { out += '\\t'; }
            else if (code < 32 || code > 126) { out += '\\u' + hex4(code); }
            else { out += c; }
        }
        return out;
    }

    function toJSON(v) {
        var t = typeof v, i, out, k;
        if (v === null || v === undefined) { return 'null'; }
        if (t === 'number') { return isFinite(v) ? String(v) : 'null'; }
        if (t === 'boolean') { return v ? 'true' : 'false'; }
        if (t === 'string') { return '"' + esc(v) + '"'; }
        if (v instanceof Array) {
            out = [];
            for (i = 0; i < v.length; i++) { out.push(toJSON(v[i])); }
            return '[' + out.join(',') + ']';
        }
        out = [];
        for (k in v) {
            if (v.hasOwnProperty(k)) { out.push('"' + esc(k) + '":' + toJSON(v[k])); }
        }
        return '{' + out.join(',') + '}';
    }

    function errMsg(e) {
        try { return (e && e.message) ? String(e.message) : String(e); } catch (x) { return 'unknown'; }
    }

    function itemDesc(it) {
        var s = 'item', n = '';
        try { s = it.typename; } catch (e1) {}
        try { n = it.name; } catch (e2) {}
        return n ? (s + ' "' + n + '"') : s;
    }

    function addErr(code, it, e) {
        if (!S) { return; }
        S.errorCount++;
        if (S.errors.length < MAX_ERR) {
            S.errors.push({ code: code, item: it ? itemDesc(it) : '', msg: e ? errMsg(e) : '' });
        }
    }

    function isValid(it) {
        try { var t = it.typename; return !!t; } catch (e) { return false; }
    }

    function isEditable(it) {
        var p = it, guard = 0, t;
        while (p && guard < 500) {
            guard++;
            try { t = p.typename; } catch (e) { return false; }
            if (t === 'Document') { return true; }
            try {
                if (t === 'Layer') {
                    if (p.locked || !p.visible) { return false; }
                } else {
                    if (p.locked || p.hidden) { return false; }
                }
            } catch (e2) { return false; }
            p = p.parent;
        }
        return true;
    }

    function depthOf(it) {
        var d = 0, p = it, t;
        while (p && d < 1000) {
            try { t = p.typename; } catch (e) { break; }
            if (t === 'Document') { break; }
            d++;
            p = p.parent;
        }
        return d;
    }

    function hasClippedAncestor(it) {
        var p, t, guard = 0;
        try { p = it.parent; } catch (e) { return false; }
        while (p && guard < 1000) {
            guard++;
            try { t = p.typename; } catch (e2) { return false; }
            if (t === 'Document' || t === 'Layer') { return false; }
            try { if (t === 'GroupItem' && p.clipped) { return true; } } catch (e3) {}
            p = p.parent;
        }
        return false;
    }

    function parseBool(v) { return v === true || v === 'true' || v === 1 || v === '1'; }

    function parseTol(v) {
        var n = parseFloat(v);
        if (isNaN(n) || n < 0) { n = 0.5; }
        if (n > 100) { n = 100; }
        return n;
    }

    /* ------------------------------------------------------------------ */
    /* geometry  (bounds = [left, top, right, bottom], y grows upwards)    */
    /* ------------------------------------------------------------------ */

    function copyB(b) { return [Number(b[0]), Number(b[1]), Number(b[2]), Number(b[3])]; }

    function unionB(a, b) {
        if (!a) { return b; }
        if (!b) { return a; }
        return [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2]), Math.min(a[3], b[3])];
    }

    function interB(a, b) {
        var l = Math.max(a[0], b[0]), t = Math.min(a[1], b[1]), r = Math.min(a[2], b[2]), btm = Math.max(a[3], b[3]);
        if (l > r || btm > t) { return null; }
        return [l, t, r, btm];
    }

    function shrinkB(b, d) {
        var l = b[0] + d, t = b[1] - d, r = b[2] - d, btm = b[3] + d, m;
        if (l > r) { m = (b[0] + b[2]) / 2; l = m; r = m; }
        if (btm > t) { m = (b[1] + b[3]) / 2; t = m; btm = m; }
        return [l, t, r, btm];
    }

    function containsB(outer, inner, tol) {
        return inner[0] >= outer[0] - tol && inner[2] <= outer[2] + tol &&
               inner[1] <= outer[1] + tol && inner[3] >= outer[3] - tol;
    }

    function areaB(b) { return Math.max(0, b[2] - b[0]) * Math.max(0, b[1] - b[3]); }

    function samePt(a, b) { return Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS; }

    function bez(p0, p1, p2, p3, t) {
        var u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
    }

    /* flatten a PathItem (treated as closed) into an array of [x,y] */
    function flattenPath(p) {
        var pts = p.pathPoints, n = pts.length, out = [], i, a, b, p0, p1, p2, p3, k, STEPS = 12;
        if (n > MAX_VERTS) { return null; }
        for (i = 0; i < n; i++) {
            a = pts[i];
            b = pts[(i + 1) % n];
            p0 = [a.anchor[0], a.anchor[1]];
            p1 = [a.rightDirection[0], a.rightDirection[1]];
            p2 = [b.leftDirection[0], b.leftDirection[1]];
            p3 = [b.anchor[0], b.anchor[1]];
            out.push(p0);
            if (!(samePt(p0, p1) && samePt(p2, p3))) {
                for (k = 1; k < STEPS; k++) { out.push(bez(p0, p1, p2, p3, k / STEPS)); }
            }
        }
        /* drop duplicated closing vertex */
        if (out.length > 1 && samePt(out[0], out[out.length - 1])) { out.pop(); }
        return out;
    }

    /* list of polygons for a clip object; null = unsupported */
    function getPolys(item, kind) {
        var polys = [], total = 0, i, f, subs;
        if (kind === 'path') {
            f = flattenPath(item);
            if (!f) { return null; }
            polys.push(f);
        } else if (kind === 'compound') {
            subs = item.pathItems;
            for (i = 0; i < subs.length; i++) {
                f = flattenPath(subs[i]);
                if (!f) { return null; }
                total += f.length;
                if (total > MAX_VERTS) { return null; }
                if (f.length >= 3) { polys.push(f); }
            }
        } else {
            return null;
        }
        return polys;
    }

    function polyBounds(poly) {
        var i, b = [poly[0][0], poly[0][1], poly[0][0], poly[0][1]];
        for (i = 1; i < poly.length; i++) {
            if (poly[i][0] < b[0]) { b[0] = poly[i][0]; }
            if (poly[i][0] > b[2]) { b[2] = poly[i][0]; }
            if (poly[i][1] > b[1]) { b[1] = poly[i][1]; }
            if (poly[i][1] < b[3]) { b[3] = poly[i][1]; }
        }
        return b;
    }

    function isAxisRect(poly) {
        var b, i, x, y;
        if (!poly || poly.length !== 4) { return false; }
        b = polyBounds(poly);
        if (b[2] - b[0] < EPS || b[1] - b[3] < EPS) { return false; }
        for (i = 0; i < 4; i++) {
            x = poly[i][0]; y = poly[i][1];
            if (!(Math.abs(x - b[0]) < EPS || Math.abs(x - b[2]) < EPS)) { return false; }
            if (!(Math.abs(y - b[1]) < EPS || Math.abs(y - b[3]) < EPS)) { return false; }
        }
        /* consecutive vertices must share x or y (no "bow-tie") */
        for (i = 0; i < 4; i++) {
            x = poly[i]; y = poly[(i + 1) % 4];
            if (!(Math.abs(x[0] - y[0]) < EPS || Math.abs(x[1] - y[1]) < EPS)) { return false; }
        }
        return true;
    }

    function pointInPolys(x, y, polys) {
        var inside = false, p, i, j, poly, xi, yi, xj, yj;
        for (p = 0; p < polys.length; p++) {
            poly = polys[p];
            for (i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                xi = poly[i][0]; yi = poly[i][1]; xj = poly[j][0]; yj = poly[j][1];
                if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) { inside = !inside; }
            }
        }
        return inside;
    }

    function orient(ax, ay, bx, by, cx, cy) {
        var v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (Math.abs(v) < 1e-9) { return 0; }
        return v > 0 ? 1 : -1;
    }

    function onSeg(ax, ay, bx, by, cx, cy) {
        return Math.min(ax, bx) - 1e-9 <= cx && cx <= Math.max(ax, bx) + 1e-9 &&
               Math.min(ay, by) - 1e-9 <= cy && cy <= Math.max(ay, by) + 1e-9;
    }

    function segSeg(a, b, c, d) {
        var o1 = orient(a[0], a[1], b[0], b[1], c[0], c[1]), o2 = orient(a[0], a[1], b[0], b[1], d[0], d[1]),
            o3 = orient(c[0], c[1], d[0], d[1], a[0], a[1]), o4 = orient(c[0], c[1], d[0], d[1], b[0], b[1]);
        if (o1 !== o2 && o3 !== o4) { return true; }
        if (o1 === 0 && onSeg(a[0], a[1], b[0], b[1], c[0], c[1])) { return true; }
        if (o2 === 0 && onSeg(a[0], a[1], b[0], b[1], d[0], d[1])) { return true; }
        if (o3 === 0 && onSeg(c[0], c[1], d[0], d[1], a[0], a[1])) { return true; }
        if (o4 === 0 && onSeg(c[0], c[1], d[0], d[1], b[0], b[1])) { return true; }
        return false;
    }

    function ptInRect(p, r) { return p[0] >= r[0] && p[0] <= r[2] && p[1] <= r[1] && p[1] >= r[3]; }

    function segHitsRect(a, b, r) {
        var c1, c2, c3, c4;
        if (Math.max(a[0], b[0]) < r[0] || Math.min(a[0], b[0]) > r[2] ||
            Math.max(a[1], b[1]) < r[3] || Math.min(a[1], b[1]) > r[1]) { return false; }
        if (ptInRect(a, r) || ptInRect(b, r)) { return true; }
        c1 = [r[0], r[1]]; c2 = [r[2], r[1]]; c3 = [r[2], r[3]]; c4 = [r[0], r[3]];
        return segSeg(a, b, c1, c2) || segSeg(a, b, c2, c3) || segSeg(a, b, c3, c4) || segSeg(a, b, c4, c1);
    }

    /* true  = shape fully contains rect r
       false = it does not
       null  = cannot tell (unsupported shape) */
    function polysContainRect(polys, r) {
        var pb, p, i, poly;
        if (!polys || polys.length === 0) { return null; }
        if (polys.length === 1 && isAxisRect(polys[0])) {
            pb = polyBounds(polys[0]);
            return containsB(pb, r, EPS);
        }
        if (!pointInPolys(r[0], r[1], polys) || !pointInPolys(r[2], r[1], polys) ||
            !pointInPolys(r[2], r[3], polys) || !pointInPolys(r[0], r[3], polys)) { return false; }
        for (p = 0; p < polys.length; p++) {
            poly = polys[p];
            for (i = 0; i < poly.length; i++) {
                if (segHitsRect(poly[i], poly[(i + 1) % poly.length], r)) { return false; }
            }
        }
        return true;
    }

    function shapeContainsRect(item, kind, r) {
        var polys;
        try { polys = getPolys(item, kind); } catch (e) { return null; }
        return polysContainRect(polys, r);
    }

    /* ------------------------------------------------------------------ */
    /* visibility & effective bounds                                      */
    /* ------------------------------------------------------------------ */

    /* items that draw nothing on their own */
    function isInvisibleShape(it, t) {
        var p;
        if (t === 'PathItem') {
            return it.clipping || it.guides || (!it.filled && !it.stroked);
        }
        if (t === 'CompoundPathItem') {
            if (it.pathItems.length === 0) { return true; }
            p = it.pathItems[0];
            return p.clipping || (!p.filled && !p.stroked);
        }
        if (t === 'TextFrame') {
            return it.contents === '';
        }
        return false;
    }

    /* returns { item, kind: 'path'|'compound'|'text'|'', index } */
    function findClipPath(g) {
        var items = g.pageItems, n = items.length, i, it, t;
        for (i = 0; i < n; i++) {
            it = items[i];
            try {
                t = it.typename;
                if (t === 'PathItem') {
                    if (it.clipping) { return { item: it, kind: 'path', index: i }; }
                } else if (t === 'CompoundPathItem') {
                    if (it.pathItems.length > 0 && it.pathItems[0].clipping) { return { item: it, kind: 'compound', index: i }; }
                }
            } catch (e) {}
        }
        if (n > 0) {
            try {
                it = items[0];
                if (it.typename === 'TextFrame') { return { item: it, kind: 'text', index: 0 }; }
            } catch (e2) {}
        }
        return { item: null, kind: '', index: -1 };
    }

    /* what an item really shows: clip groups are limited by their clip path */
    function effBounds(it, lvl) {
        var t, items, i, cp, u = null, cb;
        if (lvl > 300) { effError = true; return null; }
        try { t = it.typename; } catch (e) { effError = true; return null; }
        try {
            if (t === 'GroupItem') {
                items = it.pageItems;
                if (it.clipped) {
                    cp = findClipPath(it);
                    for (i = 0; i < items.length; i++) {
                        if (i === cp.index) { continue; }
                        u = unionB(u, effBounds(items[i], lvl + 1));
                    }
                    if (cp.item && u) {
                        cb = copyB(cp.item.geometricBounds);
                        return interB(cb, u);
                    }
                    return u;
                }
                for (i = 0; i < items.length; i++) { u = unionB(u, effBounds(items[i], lvl + 1)); }
                return u;
            }
            if (isInvisibleShape(it, t)) { return null; }
            return copyB(it.visibleBounds);
        } catch (e2) {
            effError = true;
            return null;
        }
    }

    function contentBounds(items, skipIndex) {
        var u = null, i;
        for (i = 0; i < items.length; i++) {
            if (i === skipIndex) { continue; }
            u = unionB(u, effBounds(items[i], 0));
        }
        return u;
    }

    function bestArtboard(doc, b) {
        var abs = doc.artboards, i, r, ov, best = null, bestOv = 0;
        for (i = 0; i < abs.length; i++) {
            r = copyB(abs[i].artboardRect);
            ov = interB(r, b);
            if (ov && areaB(ov) > bestOv) { bestOv = areaB(ov); best = r; }
        }
        return best;
    }

    /* classify a clip group:
       'frame'     - crops nothing visible (safe to remove)
       'oversized' - shape contains the whole artboard; only crops content outside it
       'crop'      - really crops something
       'uncertain' - text mask / unknown shape / bounds error -> keep */
    function classify(doc, g, tol) {
        var cp = findClipPath(g), u, r, c, ab, polys;
        if (!cp.item || cp.kind === 'text') { return { kind: 'uncertain', cp: cp }; }
        effError = false;
        u = contentBounds(g.pageItems, cp.index);
        if (effError) { return { kind: 'uncertain', cp: cp }; }
        if (!u) { return { kind: 'frame', cp: cp }; }          /* nothing visible inside */
        r = shrinkB(u, tol);
        /* v8.48: flatten the clip shape once and reuse the polygons for both rect tests */
        try { polys = getPolys(cp.item, cp.kind); } catch (ePolys) { polys = null; }
        if (!polys || polys.length === 0) { return { kind: 'uncertain', cp: cp }; }
        c = polysContainRect(polys, r);
        if (c === true) { return { kind: 'frame', cp: cp }; }
        if (c === null) { return { kind: 'uncertain', cp: cp }; }
        try {
            ab = bestArtboard(doc, copyB(cp.item.geometricBounds));
            if (ab && polysContainRect(polys, shrinkB(ab, tol)) === true) {
                return { kind: 'oversized', cp: cp };
            }
        } catch (e) {}
        return { kind: 'crop', cp: cp };
    }

    /* ------------------------------------------------------------------ */
    /* temporary unlock / unhide with restore                             */
    /* ------------------------------------------------------------------ */

    function newRec() { return { layers: [], items: [] }; }

    function unlockLayers(layers, rec) {
        var i, L;
        for (i = 0; i < layers.length; i++) {
            L = layers[i];
            try {
                if (L.locked || !L.visible) {
                    rec.layers.push({ o: L, locked: L.locked, visible: L.visible });
                    if (!L.visible) { L.visible = true; }
                    if (L.locked) { L.locked = false; }
                }
            } catch (e) { addErr('UNLOCK_LAYER_FAIL', L, e); }
            try { if (L.layers.length > 0) { unlockLayers(L.layers, rec); } } catch (e2) {}
        }
    }

    function descendants(g) {
        var out = [], stack = [g], cur, items, i;
        while (stack.length > 0) {
            cur = stack.pop();
            try {
                items = cur.pageItems;
                for (i = 0; i < items.length; i++) {
                    out.push(items[i]);
                    if (items[i].typename === 'GroupItem') { stack.push(items[i]); }
                }
            } catch (e) {}
        }
        return out;
    }

    function unlockItem(it, rec) {
        var lk, hd;
        try {
            lk = it.locked;
            hd = it.hidden;
            if (lk || hd) {
                rec.items.push({ o: it, locked: lk, hidden: hd, desc: (it.typename === 'GroupItem') ? descendants(it) : null });
                if (lk) { it.locked = false; }
                if (hd) { it.hidden = false; }
                S.unlockedItems++;
            }
        } catch (e) {}
    }

    function unlockDocument(doc, rec) {
        var pi, n, i;
        unlockLayers(doc.layers, rec);
        pi = doc.pageItems;
        n = pi.length;
        for (i = 0; i < n; i++) { unlockItem(pi[i], rec); }
    }

    function restoreDesc(r) {
        var j, d;
        for (j = 0; j < r.desc.length; j++) {
            d = r.desc[j];
            if (!isValid(d)) { continue; }
            try {
                if (r.hidden) { d.hidden = true; }
                if (r.locked) { d.locked = true; }
            } catch (e) {}
        }
        S.restoredItems++;
    }

    function restore(rec) {
        var i, r;
        if (!rec) { return; }
        for (i = rec.items.length - 1; i >= 0; i--) {
            r = rec.items[i];
            try {
                if (!isValid(r.o)) {
                    if (r.desc) { restoreDesc(r); }
                    continue;
                }
                if (r.hidden) { r.o.hidden = true; }
                if (r.locked) { r.o.locked = true; }
                S.restoredItems++;
            } catch (e) {}
        }
        for (i = rec.layers.length - 1; i >= 0; i--) {
            r = rec.layers[i];
            try {
                r.o.visible = r.visible;
                r.o.locked = r.locked;
            } catch (e2) { addErr('RESTORE_LAYER_FAIL', r.o, e2); }
        }
    }

    /* ------------------------------------------------------------------ */
    /* clipping-mask actions                                              */
    /* ------------------------------------------------------------------ */

    function menuRelease(doc, target) {
        doc.selection = null;
        target.selected = true;
        app.executeMenuCommand('releaseMask');
        doc.selection = null;
    }

    function handleClipObject(cp, del) {
        var it = cp.item, k;
        if (!it || !isValid(it)) { return; }
        if (del) {
            try { it.remove(); S.pathsDeleted++; }
            catch (e) { addErr('DELETE_MASK_FAIL', it, e); }
            return;
        }
        try {
            if (cp.kind === 'path') {
                it.clipping = false;
            } else if (cp.kind === 'compound') {
                for (k = it.pathItems.length - 1; k >= 0; k--) {
                    try { it.pathItems[k].clipping = false; } catch (e1) {}
                }
            }
            S.pathsKept++;
        } catch (e2) { addErr('KEEP_MASK_FAIL', it, e2); }
    }

    function ungroupItem(g) {
        var guard = 0;
        try {
            if (g.opacity < 100 || g.blendingMode !== BlendModes.NORMAL) {
                S.groupsKeptStyle++;
                return;
            }
        } catch (e0) {}
        /* v1.2.1: groups the user named in the Layers panel stay grouped (option) */
        try {
            if (KEEP_NAMED && g.name !== undefined && g.name !== null && String(g.name) !== '') {
                S.groupsKeptNamed++;
                return;
            }
        } catch (e1) {}
        try {
            while (g.pageItems.length > 0 && guard < 1000000) {
                guard++;
                g.pageItems[0].move(g, ElementPlacement.PLACEBEFORE);
            }
            g.remove();
            S.ungrouped++;
        } catch (e) { addErr('UNGROUP_FAIL', g, e); }
    }

    /* unclip a group (DOM first, menu command as fallback); true on success */
    function unclip(doc, g) {
        var released = false;
        try { g.clipped = false; released = !g.clipped; } catch (e) { released = false; }
        if (!released) {
            try {
                menuRelease(doc, g);
                released = !g.clipped;
                if (released) { S.menuFallback++; }
            } catch (e2) { addErr('RELEASE_FAIL', g, e2); return false; }
        }
        if (!released) { addErr('RELEASE_FAIL', g, null); }
        return released;
    }

    function processGroup(doc, g, opt) {
        var cp, cls, nested = false, kind;
        try { if (!g.clipped) { return; } } catch (e) { return; }
        if (!isEditable(g)) { S.skippedLocked++; return; }
        try { nested = hasClippedAncestor(g); } catch (e1) {}

        if (opt.mode === 'frames') {
            try { cls = classify(doc, g, opt.tol); } catch (e2) { cls = { kind: 'uncertain', cp: { item: null, kind: '' } }; }
            kind = cls.kind;
            if (kind === 'oversized' && !opt.oversized) { kind = 'crop'; }
            if (kind === 'crop') { S.cropsKept++; return; }
            if (kind === 'uncertain') { S.uncertainKept++; return; }
            if (!unclip(doc, g)) { return; }
            if (cls.kind === 'oversized') { S.oversizedRemoved++; } else { S.framesRemoved++; }
            if (nested) { S.nested++; }
            handleClipObject(cls.cp, true);
            if (opt.ungroup) { ungroupItem(g); }
            else { try { if (g.pageItems.length === 0) { g.remove(); S.emptyGroups++; } } catch (e3) {} }
            return;
        }

        /* mode 'all' */
        try { cp = findClipPath(g); } catch (e4) { cp = { item: null, kind: '', index: -1 }; }
        if (!unclip(doc, g)) { return; }
        S.released++;
        if (nested) { S.nested++; }
        if (cp.kind === 'compound') { S.compoundMasks++; }
        else if (cp.kind === 'text') { S.textMasks++; }
        else if (!cp.item) { S.noClipPath++; }
        handleClipObject(cp, opt.deleteMask);
        if (opt.ungroup) { ungroupItem(g); }
    }

    function layerContentBounds(L) {
        var u = contentBounds(L.pageItems, 0), i;
        for (i = 0; i < L.layers.length; i++) {
            u = unionB(u, contentBounds(L.layers[i].pageItems, -1));
        }
        return u;
    }

    /* layer-level clipping masks: the top item of a layer is a clipping path */
    function processLayerMasks(doc, layers, opt) {
        var i, L, it, t, kind, k, u, c;
        for (i = 0; i < layers.length; i++) {
            L = layers[i];
            try { if (L.layers.length > 0) { processLayerMasks(doc, L.layers, opt); } } catch (e0) {}
            try {
                if (L.pageItems.length === 0) { continue; }
                it = L.pageItems[0];
                t = it.typename;
                kind = '';
                if (t === 'PathItem' && it.clipping) { kind = 'path'; }
                else if (t === 'CompoundPathItem' && it.pathItems.length > 0 && it.pathItems[0].clipping) { kind = 'compound'; }
                if (!kind) { continue; }
                if (!isEditable(it)) { S.skippedLocked++; continue; }
                if (opt.mode === 'frames') {
                    effError = false;
                    u = layerContentBounds(L);
                    c = effError ? null : (u ? shapeContainsRect(it, kind, shrinkB(u, opt.tol)) : true);
                    if (c !== true) { S.layerMasksKept++; continue; }
                }
                try { menuRelease(doc, it); } catch (e1) {}
                if (isValid(it)) {
                    if (kind === 'path') { try { it.clipping = false; } catch (e2) {} }
                    else { for (k = it.pathItems.length - 1; k >= 0; k--) { try { it.pathItems[k].clipping = false; } catch (e3) {} } }
                    handleClipObject({ item: it, kind: kind }, opt.mode === 'frames' ? true : opt.deleteMask);
                }
                S.layerMasks++;
            } catch (e) { addErr('LAYER_MASK_FAIL', L, e); }
        }
    }

    /* ------------------------------------------------------------------ */
    /* stray "big frame": unclipped, no fill, no stroke, axis rectangle,  */
    /* at least half the artboard OR wrapping all its visible siblings    */
    /* ------------------------------------------------------------------ */

    function isBigFrameAt(doc, items, idx, tol, sibCache) {
        var p = items[idx], gb, ab, poly;
        if (p.typename !== 'PathItem') { return false; }
        if (p.clipping || p.guides || p.filled || p.stroked) { return false; }
        if (isParentClippedGroup(p)) { return false; }
        if (p.pathPoints.length !== 4) { return false; }
        poly = flattenPath(p);
        if (!isAxisRect(poly)) { return false; }
        if (!IGNORE_LOCK && !isEditable(p)) { return false; }
        gb = copyB(p.geometricBounds);
        ab = bestArtboard(doc, gb);
        if (ab && areaB(gb) >= 0.5 * areaB(ab)) { return true; }
        /* v8.48: candidate frame has no fill/stroke so union is unchanged; cache siblings once per container (was O(n) per candidate) */
        if (!sibCache.done) {
            effError = false;
            sibCache.val = contentBounds(items, -1);
            sibCache.err = effError;
            sibCache.done = true;
        }
        if (sibCache.err || !sibCache.val) { return false; }
        return containsB(gb, sibCache.val, tol);
    }

    function isParentClippedGroup(it) {
        try { var p = it.parent; return p.typename === 'GroupItem' && p.clipped; } catch (e) { return false; }
    }

    function cleanBigFramesIn(doc, container, tol) {
        var items, i, sibCache = { done: false, val: null, err: false };
        try { items = container.pageItems; } catch (e) { return; }
        for (i = items.length - 1; i >= 0; i--) {
            try {
                if (i >= items.length) { continue; }
                if (isBigFrameAt(doc, items, i, tol, sibCache)) { items[i].remove(); S.bigFrames++; }
            } catch (e2) { addErr('CLEAN_FAIL', null, e2); }
        }
    }

    function allLayers(layers, out) {
        var i;
        for (i = 0; i < layers.length; i++) {
            out.push(layers[i]);
            try { allLayers(layers[i].layers, out); } catch (e) {}
        }
        return out;
    }

    function countBigFramesIn(doc, container, tol, sibCache) {
        var items, i, n = 0;
        try { items = container.pageItems; } catch (e) { return 0; }
        for (i = 0; i < items.length; i++) {
            try { if (isBigFrameAt(doc, items, i, tol, sibCache)) { n++; } } catch (e2) {}
        }
        return n;
    }

    /* ------------------------------------------------------------------ */
    /* collecting                                                         */
    /* ------------------------------------------------------------------ */

    function walk(it, b, rec) {
        var t, items, i;
        try { t = it.typename; } catch (e) { return; }
        if (rec) { unlockItem(it, rec); }
        if (t === 'GroupItem') {
            items = it.pageItems;
            for (i = 0; i < items.length; i++) { walk(items[i], b, rec); }
            b.groups.push(it);
            try { if (it.clipped) { b.clipGroups.push(it); } } catch (e1) {}
        } else if (t === 'PathItem') {
            b.paths.push(it);
        } else if (t === 'CompoundPathItem') {
            b.compounds.push(it);
        } else if (t === 'TextFrame') {
            b.texts.push(it);
        }
    }

    function newBuckets() { return { groups: [], clipGroups: [], paths: [], compounds: [], texts: [] }; }

    function selectionArray(doc) {
        var sel = doc.selection, arr = [], i;
        if (!sel || typeof sel === 'string') { return arr; }
        for (i = 0; i < sel.length; i++) { arr.push(sel[i]); }
        return arr;
    }

    function collectDocClipGroups(doc) {
        var gi = doc.groupItems, n = gi.length, i, g, list = [];
        for (i = 0; i < n; i++) {
            g = gi[i];
            try { if (g.clipped) { list.push({ g: g, d: depthOf(g) }); } } catch (e) {}
        }
        for (i = 0; i < list.length; i++) { list[i].i = i; }
        list.sort(function (a, b) { return (b.d - a.d) || (a.i - b.i); });
        return list;
    }

    /* ------------------------------------------------------------------ */
    /* empty cleanup                                                      */
    /* ------------------------------------------------------------------ */

    function tryCleanPath(it) {
        try {
            if (!isValid(it)) { return; }
            if (it.parent.typename === 'CompoundPathItem') { return; }
            if (it.guides || it.clipping) { return; }
            if (!isEditable(it)) { return; }
            if (it.pathPoints.length <= 1) { it.remove(); S.strayPoints++; }
        } catch (e) { addErr('CLEAN_FAIL', it, e); }
    }

    function tryCleanCompound(it) {
        try {
            if (!isValid(it) || !isEditable(it)) { return; }
            if (it.pathItems.length === 0) { it.remove(); S.strayPoints++; }
        } catch (e) { addErr('CLEAN_FAIL', it, e); }
    }

    function tryCleanText(it) {
        try {
            if (!isValid(it) || !isEditable(it)) { return; }
            if (it.contents === '' && !isParentClippedGroup(it)) { it.remove(); S.emptyTexts++; }
        } catch (e) { addErr('CLEAN_FAIL', it, e); }
    }

    function tryCleanGroup(g) {
        try {
            if (!isValid(g) || !isEditable(g)) { return false; }
            if (g.pageItems.length === 0) { g.remove(); S.emptyGroups++; return true; }
        } catch (e) { addErr('CLEAN_FAIL', g, e); }
        return false;
    }

    function cleanupBuckets(b) {
        var i;
        for (i = b.paths.length - 1; i >= 0; i--) { tryCleanPath(b.paths[i]); }
        for (i = b.compounds.length - 1; i >= 0; i--) { tryCleanCompound(b.compounds[i]); }
        for (i = b.texts.length - 1; i >= 0; i--) { tryCleanText(b.texts[i]); }
        for (i = 0; i < b.groups.length; i++) { tryCleanGroup(b.groups[i]); }
    }

    function cleanupDocument(doc) {
        var i, col, removed, pass;
        col = doc.pathItems;
        for (i = col.length - 1; i >= 0; i--) { tryCleanPath(col[i]); }
        col = doc.compoundPathItems;
        for (i = col.length - 1; i >= 0; i--) { tryCleanCompound(col[i]); }
        col = doc.textFrames;
        for (i = col.length - 1; i >= 0; i--) { tryCleanText(col[i]); }
        for (pass = 0; pass < 10; pass++) {
            removed = 0;
            col = doc.groupItems;
            for (i = col.length - 1; i >= 0; i--) { if (tryCleanGroup(col[i])) { removed++; } }
            if (removed === 0) { break; }
        }
    }

    /* ------------------------------------------------------------------ */
    /* public                                                             */
    /* ------------------------------------------------------------------ */

    function getDoc() {
        if (app.documents.length === 0) { return null; }
        return app.activeDocument;
    }

    var MAX_PASSES = 50;

    function removedSoFar() { return S.framesRemoved + S.oversizedRemoved + S.released; }

    /* one pass over a list of clip groups (deepest first). "kept" counters describe the
       last pass only, so they are not double counted when several passes run. */
    function runPass(doc, groups, opt) {
        var before = removedSoFar(), i;
        S.passes++;
        S.cropsKept = 0; S.uncertainKept = 0; S.skippedLocked = 0;
        for (i = 0; i < groups.length; i++) {
            if (!isValid(groups[i])) { continue; }
            processGroup(doc, groups[i], opt);
        }
        return removedSoFar() - before;
    }

    function sortDeepFirst(groups) {
        var arr = [], i, out = [];
        for (i = 0; i < groups.length; i++) { arr.push({ g: groups[i], d: depthOf(groups[i]), i: i }); }
        arr.sort(function (a, b) { return (b.d - a.d) || (a.i - b.i); });
        for (i = 0; i < arr.length; i++) { out.push(arr[i].g); }
        return out;
    }

    function run(scope, mode, deleteMask, ungroup, unlock, cleanEmpty, bigFrames, oversized, tol, keepNamed) {
        var t0 = new Date().getTime(), doc, opt, rec = null, list, i, sel, b, b2, pass, conts, arr;
        var selBack = null;   /* v7.0 fix (2): the selection as it was when run() started */
        S = newStats();
        S.scope = scope;
        opt = {
            mode: (mode === 'all') ? 'all' : 'frames',
            deleteMask: parseBool(deleteMask),
            ungroup: parseBool(ungroup),
            unlock: parseBool(unlock),
            cleanEmpty: parseBool(cleanEmpty),
            bigFrames: parseBool(bigFrames),
            oversized: parseBool(oversized),
            tol: parseTol(tol)
        };
        KEEP_NAMED = (keepNamed === undefined) ? false : parseBool(keepNamed);
        S.mode = opt.mode;
        try {
            doc = getDoc();
            if (!doc) { S.ok = false; S.fatal = 'NO_DOC'; return toJSON(S); }
            /* v7.0 fix (2): snapshot the selection before it gets cleared below. */
            try { selBack = selectionArray(doc); } catch (eSel) { selBack = null; }

            if (scope === 'selection') {
                sel = selectionArray(doc);
                if (sel.length === 0) { S.ok = false; S.fatal = 'NO_SELECTION'; return toJSON(S); }
                if (opt.unlock) { rec = newRec(); }
                b = newBuckets();
                for (i = 0; i < sel.length; i++) { walk(sel[i], b, rec); }
                S.found = b.clipGroups.length;
                doc.selection = null;
                /* pass 1: post-order walk = children before parents */
                runPass(doc, sortDeepFirst(b.clipGroups), opt);
                /* more passes over the selected roots that still exist, until nothing changes */
                for (pass = 1; pass < MAX_PASSES; pass++) {
                    b2 = newBuckets();
                    for (i = 0; i < sel.length; i++) { if (isValid(sel[i])) { walk(sel[i], b2, null); } }
                    if (b2.clipGroups.length === 0) { break; }
                    for (i = 0; i < b2.groups.length; i++) { b.groups.push(b2.groups[i]); }
                    if (runPass(doc, sortDeepFirst(b2.clipGroups), opt) === 0) { break; }
                }
                if (opt.bigFrames) {
                    for (i = 0; i < b.groups.length; i++) { if (isValid(b.groups[i])) { cleanBigFramesIn(doc, b.groups[i], opt.tol); } }
                }
                if (opt.cleanEmpty) { cleanupBuckets(b); }
            } else {
                if (opt.unlock) { rec = newRec(); unlockDocument(doc, rec); }
                doc.selection = null;
                /* v1.3: re-collect a fresh list every pass and repeat until a pass changes nothing
                   (v1.2 ran a single pass in frames mode and trusted one pre-built list) */
                for (pass = 0; pass < MAX_PASSES; pass++) {
                    list = collectDocClipGroups(doc);
                    if (list.length === 0) { break; }
                    if (pass === 0) { S.found = list.length; }
                    arr = [];
                    for (i = 0; i < list.length; i++) { arr.push(list[i].g); }
                    if (runPass(doc, arr, opt) === 0) { break; }
                }
                processLayerMasks(doc, doc.layers, opt);
                if (opt.bigFrames) {
                    conts = allLayers(doc.layers, []);
                    list = doc.groupItems;
                    for (i = 0; i < list.length; i++) { conts.push(list[i]); }
                    for (i = conts.length - 1; i >= 0; i--) { if (isValid(conts[i])) { cleanBigFramesIn(doc, conts[i], opt.tol); } }
                }
                if (opt.cleanEmpty) { cleanupDocument(doc); }
            }
        } catch (e) {
            S.ok = false;
            addErr('FATAL', null, e);
        }
        try { restore(rec); } catch (e2) { addErr('RESTORE_FAIL', null, e2); }
        try { doc.selection = null; } catch (e3) {}
        /* v7.0 fix (2): put the user's selection back. restore() already re-locked whatever was
           locked, so only items that are still valid and editable again go back into it; a
           "select all" sized selection is skipped on purpose (assigning thousands of items
           freezes Illustrator). Without this the panel read sel = 0 after a run and quietly
           fell back to the "whole document" scope. */
        try {
            if (doc && selBack && selBack.length > 0 && selBack.length <= 2000) {
                var back = [], bi;
                for (bi = 0; bi < selBack.length; bi++) {
                    if (isValid(selBack[bi]) && isEditable(selBack[bi])) { back.push(selBack[bi]); }
                }
                doc.selection = back.length > 0 ? back : null;
            }
        } catch (e7) { try { doc.selection = null; } catch (e8) {} }
        try { app.redraw(); } catch (e4) {}
        S.ms = new Date().getTime() - t0;
        return toJSON(S);
    }

    /* read-only statistics */
    function scan(scope, tol, unlock) {
        var t0 = new Date().getTime(), doc, r, gi, n, i, g, b, sel, cls, groups = [], conts, L, it, u, c, layers, ed, unl;
        S = newStats();
        tol = parseTol(tol);
        unl = (unlock === undefined) ? true : parseBool(unlock);
        IGNORE_LOCK = unl;
        r = { ok: true, scope: scope, docName: '', sel: 0, clipGroups: 0, frames: 0, oversized: 0, crops: 0, uncertain: 0,
              nested: 0, locked: 0, compoundMasks: 0, textMasks: 0, layerMasks: 0, layerFrames: 0,
              bigFrames: 0, framesSkipped: 0, totalItems: 0, ms: 0 };
        try {
            doc = getDoc();
            /* v7.0 fix (1): these two early exits used to leave IGNORE_LOCK = true behind.
               The panel scans on every tab switch, and a scan with nothing selected is the
               normal case, so the flag stayed dirty for the next run() -- which then skipped
               the isEditable() test in isBigFrameAt() and touched locked / hidden artwork
               even with "temporary unlock" turned off. Reset it on every way out. */
            if (!doc) { IGNORE_LOCK = false; r.ok = false; r.fatal = 'NO_DOC'; return toJSON(r); }
            r.docName = doc.name;
            r.totalItems = doc.pageItems.length;
            if (scope === 'selection') {
                sel = selectionArray(doc);
                r.sel = sel.length;
                if (sel.length === 0) { IGNORE_LOCK = false; r.ok = false; r.fatal = 'NO_SELECTION'; return toJSON(r); }
                b = newBuckets();
                for (i = 0; i < sel.length; i++) { walk(sel[i], b, null); }
                groups = b.clipGroups;
                conts = b.groups;
            } else {
                try { r.sel = selectionArray(doc).length; } catch (eSel) {}
                gi = doc.groupItems; n = gi.length;
                conts = [];
                for (i = 0; i < n; i++) {
                    g = gi[i];
                    conts.push(g);
                    try { if (g.clipped) { groups.push(g); } } catch (e0) {}
                }
                layers = allLayers(doc.layers, []);
                for (i = 0; i < layers.length; i++) {
                    L = layers[i];
                    conts.push(L);
                    try {
                        if (L.pageItems.length > 0) {
                            it = L.pageItems[0];
                            if (it.typename === 'PathItem' && it.clipping) { c = 'path'; }
                            else if (it.typename === 'CompoundPathItem' && it.pathItems.length > 0 && it.pathItems[0].clipping) { c = 'compound'; }
                            else { c = ''; }
                            if (c) {
                                r.layerMasks++;
                                effError = false;
                                u = layerContentBounds(L);
                                if (!effError && (!u || shapeContainsRect(it, c, shrinkB(u, tol)) === true)) { r.layerFrames++; }
                            }
                        }
                    } catch (e1) {}
                }
            }
            r.clipGroups = groups.length;
            for (i = 0; i < groups.length; i++) {
                g = groups[i];
                try {
                    if (hasClippedAncestor(g)) { r.nested++; }
                    ed = isEditable(g);
                    if (!ed) { r.locked++; }
                    cls = classify(doc, g, tol);
                    if (cls.cp.kind === 'compound') { r.compoundMasks++; }
                    else if (cls.cp.kind === 'text') { r.textMasks++; }
                    /* same rule as run(): without temporary unlock, locked/hidden frames are skipped */
                    if (cls.kind === 'frame' && !ed && !unl) { r.framesSkipped++; }
                    else if (cls.kind === 'frame') { r.frames++; }
                    else if (cls.kind === 'oversized') { r.oversized++; }
                    else if (cls.kind === 'crop') { r.crops++; }
                    else { r.uncertain++; }
                } catch (e2) { r.uncertain++; }
            }
            for (i = 0; i < conts.length; i++) {
                r.bigFrames += countBigFramesIn(doc, conts[i], tol, { done: false, val: null, err: false });
            }
        } catch (e) {
            IGNORE_LOCK = false;
            r.ok = false;
            r.fatal = 'FATAL';
            r.msg = errMsg(e);
        }
        IGNORE_LOCK = false;
        r.ms = new Date().getTime() - t0;
        return toJSON(r);
    }

    function ping() { return toJSON({ ok: true, version: app.version }); }

    /* cheap status for the panel: active document name and selection size (read-only) */
    function info() {
        var r = { ok: true, hasDoc: false, docName: '', sel: 0, items: 0 }, doc;
        try {
            doc = getDoc();
            if (doc) {
                r.hasDoc = true;
                r.docName = doc.name;
                r.sel = selectionArray(doc).length;
                r.items = doc.pageItems.length;
            }
        } catch (e) { r.ok = false; r.msg = errMsg(e); }
        return toJSON(r);
    }

    return { run: run, scan: scan, ping: ping, info: info };
}());

/* ------------------------------------------------------------------ */
/* v7.0: panel entry points                                            */
/* The panel goes through js/runner.js, i.e.                            */
/*   runZWFunction("clipmask_cleaner.jsx", "ZW_clipMaskScan", { ... })  */
/* so every entry takes ONE argument object and returns a JSON string,  */
/* exactly like ZW_barcodeEanRun / ZW_swapObjectsRun.                   */
/* ------------------------------------------------------------------ */

function ZW_clipMaskErr(e) {
    var s = 'script error';
    try { s = String(e && e.message ? e.message : e); } catch (x) {}
    s = s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, ' ').replace(/\n/g, ' ');
    return '{"ok":false,"fatal":"FATAL","msg":"' + s + '"}';
}

function ZW_clipMaskInfo(p) {
    try { return ZWCM.info(); } catch (e) { return ZW_clipMaskErr(e); }
}

function ZW_clipMaskScan(p) {
    try {
        p = p || {};
        return ZWCM.scan(p.scope === 'selection' ? 'selection' : 'document',
            p.tol, p.unlock !== false);
    } catch (e) { return ZW_clipMaskErr(e); }
}

function ZW_clipMaskRun(p) {
    try {
        p = p || {};
        return ZWCM.run(p.scope === 'selection' ? 'selection' : 'document',
            p.mode === 'all' ? 'all' : 'frames',
            !!p.deleteMask, !!p.ungroup, p.unlock !== false, !!p.cleanEmpty,
            !!p.bigFrames, !!p.oversized, p.tol, p.keepNamed !== false);
    } catch (e) { return ZW_clipMaskErr(e); }
}
