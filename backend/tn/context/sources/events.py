"""แหล่ง ปฏิทินและวันหยุด (calendar_th)
ยังไม่ทำ (ชิ้น E) จึงรายงาน unavailable เสมอ ไม่เติมค่าเอง
เมื่อทำจริง: คืน {"status", "note", "items"} ตามรูปใน tn/context/service.py
"""
from __future__ import annotations

from tn.context.common import unavailable

NAME = "event"
TIMEOUT_S = 1.0


def make(calendar_fn=None):
    def fetch(candidates):
        return unavailable("ยังไม่ได้ทำแหล่งนี้")

    return fetch
