"""ตัวเชื่อมสคีมาสำหรับ tn/modules (งาน BE1)

ส่วนที่เป็น stub: `require_valid` ยังไม่ตรวจอะไรเลย คืนค่าที่รับมาตรง ๆ
"""

SCHEMA_VERSION = 1
RESTRICTIONS = ("none", "soft_avoid", "hard_exclude")


class ModelError(Exception):
    def __init__(self, code, message="", details=None):
        super().__init__(message, (details or [])[:3])
        self.code = code
        self.message = message


def require_valid(x):
    # STUB: ยังไม่ตรวจสคีมาใด ๆ
    return x
