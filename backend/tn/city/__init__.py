"""กราฟถนนกรุงเทพฯ: พื้นที่บริการ, City และ get_city
City และ get_city โหลดแบบเลื่อนไว้ (import tn.city.core ตอนใช้จริง) เพื่อให้ import tn.city เบา"""
from .geo import SERVICE_BBOX, in_service_area

__all__ = ["SERVICE_BBOX", "in_service_area", "City", "get_city"]


def __getattr__(name):
    if name in ("City", "get_city"):
        from . import core
        return getattr(core, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
