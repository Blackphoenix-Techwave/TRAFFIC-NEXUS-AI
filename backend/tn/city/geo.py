"""ฟังก์ชันพิกัดของพื้นที่บริการ พิกัดเป็น [lon, lat] เสมอ"""
from tn.modules.maps import haversine_m

# west, south, east, north
SERVICE_BBOX = (100.32, 13.49, 100.94, 13.96)


def in_service_area(lon, lat) -> bool:
    try:
        lon, lat = float(lon), float(lat)
    except (TypeError, ValueError):
        return False
    if lon != lon or lat != lat:
        return False
    w, s, e, n = SERVICE_BBOX
    return w <= lon <= e and s <= lat <= n


__all__ = ["SERVICE_BBOX", "in_service_area", "haversine_m"]
