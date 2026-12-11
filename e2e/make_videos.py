#!/usr/bin/env python3
"""Fake-camera videos for e2e.mjs: a Roth Data Matrix bottle code, a shelf QR
and a cabinet QR for real containers of your inventory, read from local.json
(untracked): {"room", "cabinet", "shelfA", "shelfB", "shelfGlobalId": "IC...", "cabinetId": 123}.

Usage (from this directory, venv active, ffmpeg on PATH):
    python make_videos.py
    npm install puppeteer-core@24.10.0          # once
    node e2e.mjs ../../rspace-api-key.md .      # Worker on :8787, page on :8000
"""
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
import zxingcpp

LOCAL = json.loads((Path(__file__).parent / "local.json").read_text())
CODES = {
    "bottle": ("roth146389734!3815.1!1!", zxingcpp.BarcodeFormat.DataMatrix),
    "shelf": (f"https://fgw.researchspace.com/globalId/{LOCAL['shelfGlobalId']}", zxingcpp.BarcodeFormat.QRCode),
    "cabinet": (f"https://fgw.researchspace.com/inventory/container/{LOCAL['cabinetId']}", zxingcpp.BarcodeFormat.QRCode),
}

for name, (text, fmt) in CODES.items():
    img = np.array(zxingcpp.write_barcode_to_image(zxingcpp.create_barcode(text, fmt), scale=8))
    canvas = np.full((480, 640), 255, np.uint8)
    h, w = img.shape[:2]
    canvas[(480 - h) // 2:(480 - h) // 2 + h, (640 - w) // 2:(640 - w) // 2 + w] = img
    cv2.imwrite(f"{name}.png", canvas)
    assert [r.text for r in zxingcpp.read_barcodes(canvas)] == [text], name
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-loop", "1", "-i", f"{name}.png",
                    "-t", "3", "-r", "10", "-pix_fmt", "yuv420p", f"{name}.y4m"], check=True)
    print(f"{name}.y4m")
