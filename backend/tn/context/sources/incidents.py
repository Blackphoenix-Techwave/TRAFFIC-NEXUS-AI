"""แหล่ง เหตุและรายงานผู้ใช้ (store.merged(itic_fn()))
ยังไม่ทำ (ชิ้น B) จึงรายงาน unavailable เสมอ ไม่เติมค่าเอง
เมื่อทำจริง: คืน {"status", "note", "items"} ตามรูปใน tn/context/service.py
"""
from __future__ import annotations

from tn.context.common import unavailable

NAME = "incident"
TIMEOUT_S = 2.0


def make(store=None, itic_fn=None, city=None):
    def fetch(candidates):
        return unavailable("ยังไม่ได้ทำแหล่งนี้")

    return fetch
