"""แหล่ง ภาระจากผู้ใช้ของเรา (load_fn)
ยังไม่ทำ (ชิ้น D) จึงรายงาน unavailable เสมอ ไม่เติมค่าเอง
เมื่อทำจริง: คืน {"status", "note", "items"} ตามรูปใน tn/context/service.py
"""
from __future__ import annotations

from tn.context.common import unavailable

NAME = "load"
TIMEOUT_S = 1.0


def make(load_fn=None):
    def fetch(candidates):
        return unavailable("ยังไม่ได้ทำแหล่งนี้")

    return fetch
