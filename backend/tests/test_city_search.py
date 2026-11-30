import json
from pathlib import Path

import pytest

from tn.city.search import KIND_RANK, MAX_QUERY, SearchIndex, normalize

PLACES_JSON = Path(__file__).resolve().parents[2] / "data" / "city" / "graph" / "places.json"


def P(id, name, kind="poi", nameEn=None, aliases=(), lonlat=(100.5, 13.7)):
    return {"id": id, "name": name, "nameEn": nameEn, "aliases": list(aliases), "kind": kind, "lonlat": list(lonlat)}


def ids(res):
    return [r["id"] for r in res]


def test_normalize_ignores_case_and_whitespace():
    assert normalize("  Siam  Square\t") == "siamsquare"
    assert normalize("พญา ไท") == "พญาไท"
    assert normalize(None) == ""


def test_result_shape():
    ix = SearchIndex([P("a", "สยาม", "area", nameEn="Siam", aliases=["x"], lonlat=(100.53, 13.74))])
    assert ix.search("สยาม") == [{"id": "a", "name": "สยาม", "nameEn": "Siam", "kind": "area", "lonlat": [100.53, 13.74]}]


def test_empty_or_blank_query_returns_nothing():
    ix = SearchIndex([P("a", "สยาม")])
    assert ix.search("") == []
    assert ix.search("   ") == []
    assert ix.search(None) == []


def test_match_tier_exact_prefix_contains():
    ix = SearchIndex([
        P("contains", "ถนนพญาไท", "district"),
        P("prefix", "พญาไทพลาซ่า", "district"),
        P("exact", "พญาไท", "road"),
    ])
    assert ids(ix.search("พญาไท")) == ["exact", "prefix", "contains"]


def test_kind_order_when_tier_equal():
    kinds = ["road", "subdistrict", "station", "poi", "area", "district", "airport"]
    ix = SearchIndex([P(k, "ดอนเมือง", k) for k in kinds])
    assert ids(ix.search("ดอนเมือง")) == ["airport", "district", "area", "poi", "station", "subdistrict", "road"]
    assert KIND_RANK["airport"] < KIND_RANK["district"] < KIND_RANK["area"] < KIND_RANK["poi"] \
        < KIND_RANK["station"] < KIND_RANK["subdistrict"] < KIND_RANK["road"]


def test_tier_beats_kind():
    ix = SearchIndex([P("air", "สนามบินสยามแอร์", "airport"), P("road", "สยาม", "road")])
    assert ids(ix.search("สยาม")) == ["road", "air"]


def test_english_name_and_aliases_case_insensitive():
    ix = SearchIndex([P("a", "อนุสาวรีย์ชัยสมรภูมิ", "station", nameEn="Victory Monument", aliases=["อนุเสาวรีย์"])])
    assert ids(ix.search("victory MONUMENT")) == ["a"]
    assert ids(ix.search("victorymonument")) == ["a"]
    assert ids(ix.search("อนุเสาวรีย์")) == ["a"]
    assert ids(ix.search("อนุสาวรีย์ ชัยสมรภูมิ")) == ["a"]


def test_no_match():
    assert SearchIndex([P("a", "สยาม")]).search("ลาดพร้าว") == []


def test_limit():
    ix = SearchIndex([P(f"p{i}", f"สยาม {i}") for i in range(20)])
    assert len(ix.search("สยาม")) == 8
    assert len(ix.search("สยาม", limit=3)) == 3
    assert len(ix.search("สยาม", limit=50)) == 20


def test_near_breaks_ties():
    ix = SearchIndex([
        P("far", "สยามสแควร์", "poi", lonlat=(100.90, 13.50)),
        P("mid", "สยามสแควร์", "poi", lonlat=(100.60, 13.70)),
        P("close", "สยามสแควร์", "poi", lonlat=(100.53, 13.74)),
    ])
    assert ids(ix.search("สยามสแควร์", near=[100.53, 13.745])) == ["close", "mid", "far"]
    assert ids(ix.search("สยามสแควร์", near=[100.90, 13.50])) == ["far", "mid", "close"]


def test_near_does_not_override_better_match():
    ix = SearchIndex([
        P("exact_far", "สยาม", "poi", lonlat=(100.90, 13.50)),
        P("prefix_close", "สยามพารากอน", "poi", lonlat=(100.53, 13.74)),
    ])
    assert ids(ix.search("สยาม", near=[100.53, 13.74])) == ["exact_far", "prefix_close"]


def test_malformed_near_is_ignored():
    ix = SearchIndex([P("a", "สยาม"), P("b", "สยาม")])
    assert ids(ix.search("สยาม", near="x")) == ["a", "b"]
    assert ids(ix.search("สยาม", near=[1])) == ["a", "b"]


def test_query_is_capped():
    ix = SearchIndex([P("a", "ก" * MAX_QUERY)])
    assert ids(ix.search("ก" * (MAX_QUERY + 500))) == ["a"]
    assert ix.search("ก" * 10_000) != []


def test_skips_incomplete_rows():
    ix = SearchIndex([{"id": "x"}, {"name": "สยาม"}, "bad", None, P("ok", "สยาม")])
    assert ids(ix.search("สยาม")) == ["ok"]


def test_deterministic_order():
    places = [P(f"id{i}", "สยาม") for i in (3, 1, 2)]
    assert ids(SearchIndex(places).search("สยาม")) == ["id1", "id2", "id3"]


def test_city_search_uses_index():
    from tn.city.core import City

    city = City(graph=None, places=[P("a", "สยาม", "area", nameEn="Siam")])
    assert ids(city.search("siam")) == ["a"]


# ---- ข้อมูลจริง (BE2 places.json) ---------------------------------------
@pytest.fixture(scope="module")
def real():
    if not PLACES_JSON.exists():
        pytest.skip("ไม่มี data/city/graph/places.json")
    return SearchIndex(json.loads(PLACES_JSON.read_text(encoding="utf-8")))


def names(res):
    return [r["name"] for r in res]


def test_real_victory_monument(real):
    res = real.search("อนุสาวรีย์ชัยสมรภูมิ")
    assert res and res[0]["name"] == "อนุสาวรีย์ชัยสมรภูมิ"


def test_real_siam(real):
    res = real.search("สยาม")
    assert res[0]["name"] == "สยาม"
    assert real.search("siam")[0]["name"] == "สยาม"


def test_real_phaya_thai(real):
    top = real.search("พญาไท", limit=5)
    assert top and all("พญาไท" in r["name"] or r["nameEn"] and "Phaya Thai" in r["nameEn"] for r in top)
    assert top[0]["kind"] == "district"
    assert real.search("พญา ไท")[0]["id"] == top[0]["id"]


def test_real_lat_phrao(real):
    res = real.search("ลาดพร้าว")
    assert res[0]["kind"] == "district"
    assert "ลาดพร้าว" in res[0]["name"]
    assert any(r["name"] == "ถนนลาดพร้าว" for r in real.search("ถนนลาดพร้าว"))


def test_real_don_mueang_airport(real):
    res = real.search("สนามบินดอนเมือง")
    assert "สนามบินดอนเมือง" in names(res)
    airport = real.search("ท่าอากาศยานดอนเมือง")
    assert airport[0]["kind"] == "airport"
    assert real.search("don mueang international")[0]["kind"] == "airport"
