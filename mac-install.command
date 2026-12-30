#!/bin/bash
# ============================================================
# Illustrator 插件 chajian -- macOS 一键安装
# 直接从当前插件文件夹复制到 CEP 扩展目录并开启调试模式
# （CSXS / css / js / jsx / panels 与 Windows 共用，无需另打压缩包）
# ============================================================
set -u

# 网页下载的 ZIP 解压后可能没有执行权限、带 quarantine 隔离标记；
# 首次可用 `bash mac-install.command` 运行，脚本会自行修复，之后可直接双击。
[ -x "$0" ] || chmod +x "$0" 2>/dev/null || true
xattr -d com.apple.quarantine "$0" 2>/dev/null || true

SRC="$(cd "$(dirname "$0")" && pwd)"
CEP="$HOME/Library/Application Support/Adobe/CEP/extensions"
DEST="$CEP/chajian"
LEGACY1="$CEP/com.zw.illustrator.panels"
LEGACY2="$CEP/wuliuma"
FAIL=0

# 清掉随包文件上的隔离标记，避免 CEP 因 quarantine 静默不加载面板
for _p in "$SRC/mac-install.command" "$SRC/CSXS" "$SRC/css" "$SRC/js" "$SRC/jsx" "$SRC/panels"; do
  if [ -e "$_p" ]; then xattr -cr "$_p" 2>/dev/null || true; fi
done

echo "============================================"
echo "  Illustrator 插件 chajian - macOS 安装"
echo "============================================"
echo ""
echo "[0/4] 清理旧版本目录"
if [ -d "$LEGACY1" ] || [ -d "$LEGACY2" ]; then
  rm -rf "$LEGACY1" "$LEGACY2"
  echo "      已清理：com.zw.illustrator.panels / wuliuma"
else
  echo "      没有旧版本目录。"
fi

echo ""
echo "[1/4] 复制文件"
echo "      来源: $SRC"
echo "      目标: $DEST"
echo ""

for d in CSXS css js jsx panels; do
  if [ ! -d "$SRC/$d" ]; then
    echo "      失败：缺少目录 $d"
    FAIL=1
  fi
done
if [ "$FAIL" -ne 0 ]; then
  echo "安装包不完整，请在完整的 chajian 文件夹里运行本脚本。"
  exit 1
fi

mkdir -p "$DEST" || FAIL=1

# 整目录重建，避免旧版本里已删除 / 改名的文件残留
for d in CSXS css js jsx panels; do
  rm -rf "$DEST/$d"
  cp -R "$SRC/$d" "$DEST/$d" || FAIL=1
done

# 逐文件校验：源目录里的部署文件都已复制到目标目录（tests 不部署）
if [ "$FAIL" -eq 0 ]; then
  while IFS= read -r rel; do
    if [ ! -f "$DEST/$rel" ]; then
      echo "      失败：缺少 $rel"
      FAIL=1
    fi
  done < <( cd "$SRC" && find CSXS css js jsx panels -type f -print )
fi

# 版本校验：确认落地的是当前这份源码，而不是旧文件
ver() { sed -n 's/.*ExtensionBundleVersion="\([^"]*\)".*/\1/p' "$1" 2>/dev/null | tr -d '\r' | head -1; }
SRC_VER="$(ver "$SRC/CSXS/manifest.xml")"
DST_VER="$(ver "$DEST/CSXS/manifest.xml")"
echo "      版本: 安装包=$SRC_VER 已安装=$DST_VER"
if [ -z "$SRC_VER" ] || [ "$SRC_VER" != "$DST_VER" ]; then
  echo "      失败：安装后的版本与安装包不一致。"
  FAIL=1
fi

if [ "$FAIL" -ne 0 ]; then
  echo ""
  echo "      安装未完成，请检查上方提示和文件夹权限后重试。"
  exit 1
fi
echo "      完成：文件已复制并校验一致。"

echo ""
echo "[2/4] 开启 CEP 调试模式（未签名扩展必需）"
for v in 9 10 11 12 13 14 15 16; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode -string "1" 2>/dev/null || true
done
killall cfprefsd 2>/dev/null || true
REGFAIL=0
for v in 9 10 11 12 13 14 15 16; do
  got="$(defaults read "com.adobe.CSXS.$v" PlayerDebugMode 2>/dev/null || true)"
  [ "$got" = "1" ] || REGFAIL=1
done
if [ "$REGFAIL" -eq 0 ]; then
  echo "      完成：已为 CSXS 9–16 写入并确认 PlayerDebugMode=1。"
else
  echo "      注意：部分版本写入失败，可在终端手动执行："
  echo "      for v in 9 10 11 12 13 14 15 16; do defaults write com.adobe.CSXS.\$v PlayerDebugMode -string 1; done"
fi

echo ""
echo "[3/4] 完成"
echo "  下一步：完全退出并重新打开 Adobe Illustrator"
echo "  打开位置：窗口 > 扩展功能 > 插件"
echo ""
echo "[4/4] 小提示"
echo "  首次运行：右键 → 打开，或在终端执行 bash mac-install.command"
echo "  本次已修复执行权限并清理隔离标记，以后重新运行本脚本即可更新。"
echo "  若菜单里出现两个旧插件，检查 CEP 目录是否只剩 chajian 一份："
echo "  ls \"$CEP\""
echo ""
if [ "$FAIL" -eq 0 ]; then exit 0; else exit 1; fi