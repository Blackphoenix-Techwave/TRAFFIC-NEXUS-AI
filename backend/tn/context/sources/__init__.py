"""แหล่งข้อมูลของ ContextService แยกแหล่งละไฟล์ แต่ละไฟล์มี NAME, TIMEOUT_S และ make(**deps)
fetch(candidates) -> {"status", "note", "items"} หรือ list ของ items
"""
from tn.context.sources import camera, events, history, incidents, load, weather

MODULES = (incidents, weather, events, history, camera, load)
ORDER = tuple(m.NAME for m in MODULES)
DEFAULT_TIMEOUTS = {m.NAME: m.TIMEOUT_S for m in MODULES}


def build_defaults(*, city=None, store=None, itic_fn=None, vision_fn=None, load_fn=None,
                   weather_fn=None, calendar_fn=None, clock=None):
    return {
        incidents.NAME: incidents.make(store=store, itic_fn=itic_fn, city=city),
        weather.NAME: weather.make(weather_fn=weather_fn, clock=clock),
        events.NAME: events.make(calendar_fn=calendar_fn),
        history.NAME: history.make(city=city),
        camera.NAME: camera.make(vision_fn=vision_fn),
        load.NAME: load.make(load_fn=load_fn, clock=clock),
    }
