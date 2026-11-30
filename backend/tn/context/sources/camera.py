"""แหล่ง กล้อง (vision_fn)
ยังไม่ทำ (ไม่มีในชิ้น A ถึง F) จึงรายงาน unavailable เสมอ ไม่เติมค่าเอง
เมื่อทำจริง: คืน {"status", "note", "items"} ตามรูปใน tn/context/service.py
"""
from __future__ import annotations

from tn.context.common import unavailable

NAME = "camera"
TIMEOUT_S = 3.0


def make(vision_fn=None):
    def fetch(candidates):
        return unavailable("ยังไม่ได้ทำแหล่งนี้")

    return fetch
