"""แหล่ง อากาศ (weather.forecast)
ยังไม่ทำ (ชิ้น C) จึงรายงาน unavailable เสมอ ไม่เติมค่าเอง
เมื่อทำจริง: คืน {"status", "note", "items"} ตามรูปใน tn/context/service.py
"""
from __future__ import annotations

from tn.context.common import unavailable

NAME = "weather"
TIMEOUT_S = 4.0


def make(weather_fn=None):
    def fetch(candidates):
        return unavailable("ยังไม่ได้ทำแหล่งนี้")

    return fetch
