#!/usr/bin/env bash
# 多机型 dictpen-vm 自动化冒烟测试脚本（参考 BiliNext/docs/dictpen-vm-稳定性测试.md）
# 用法：
#   ./tools/dictpen-vm-test.sh /path/to/dictpen-vm /path/to/KazumiLite-Pen.amr [p5|x6pro|x7|all]
set -euo pipefail

VM_DIR="${1:-}"
AMR_PATH="${2:-}"
TARGET="${3:-all}"
APPID="8002026120200001"

if [ -z "$VM_DIR" ] || [ -z "$AMR_PATH" ]; then
  echo "用法: $0 <dictpen-vm目录> <amr包路径> [p5|x6pro|x7|all]"
  exit 1
fi

if [ ! -f "$AMR_PATH" ]; then
  echo "找不到 AMR 包: $AMR_PATH"
  exit 1
fi

DPCTL="$VM_DIR/scripts/dpctl.py"
if [ ! -f "$DPCTL" ]; then
  echo "找不到 $DPCTL，请确认 dictpen-vm 目录正确"
  exit 1
fi

run_one() {
  local fw="$1"
  echo "=========================================="
  echo ">>> 开始测试机型固件: $fw"
  echo "=========================================="
  python3 "$DPCTL" up --firmware "$fw" --headless || {
    echo "[SKIP] $fw 固件未就绪（x6pro/x7 需按 dictpen-vm 文档提取官方 OTA）"
    return 0
  }
  python3 "$DPCTL" install "$AMR_PATH"
  python3 "$DPCTL" launch "$APPID"
  sleep 4
  python3 "$DPCTL" screenshot "/tmp/kazumilite-${fw}-home.png" || true
  python3 "$DPCTL" logcat --lines 80 | grep -iE "device|profile|kazumi|error|crash|SIGSEGV" || true
  python3 "$DPCTL" down || true
  echo ">>> 完成 $fw 冒烟测试（截图: /tmp/kazumilite-${fw}-home.png）"
}

if [ "$TARGET" = "all" ]; then
  for fw in p5 x6pro x7; do
    run_one "$fw"
  done
else
  run_one "$TARGET"
fi
