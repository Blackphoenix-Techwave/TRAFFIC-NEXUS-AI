"""แหล่ง สถิติย้อนหลัง OTP (ต้องถามกรรมการก่อนใช้)
ยังไม่ทำ (ชิ้น F) จึงรายงาน unavailable เสมอ ไม่เติมค่าเอง
เมื่อทำจริง: คืน {"status", "note", "items"} ตามรูปใน tn/context/service.py
"""
from __future__ import annotations

from tn.context.common import unavailable

NAME = "history"
TIMEOUT_S = 1.0


def make(city=None):
    def fetch(candidates):
        return unavailable("ยังไม่ได้ทำแหล่งนี้")

    return fetch
