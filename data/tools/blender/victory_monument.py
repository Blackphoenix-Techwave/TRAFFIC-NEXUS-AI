"""Build a stylised Victory Monument (อนุสาวรีย์ชัยสมรภูมิ) as a GLB for the map's landmark layer.

    /Applications/Blender.app/Contents/MacOS/Blender -b --python tools/blender/victory_monument.py -- OUT.glb

Units: metres, origin at the centre of the base on the ground, Z up in Blender (the glTF exporter converts to Y up).
Proportions are approximate (about 50 m tall) and the figures are simplified: this is a stand-in until a better model replaces it,
NOT a survey or a copy of any photograph. Stdlib + bpy/bmesh only.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.path.join(os.getcwd(), "victory_monument.glb")


def lin(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)


bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = {}


def material(name, hexstr, rough=0.85, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin(hexstr), 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    MATS[name] = m
    return m


material("stone", "#d2cab8")
material("stone_dark", "#a89f8d")
material("panel", "#8f8777", 0.9)
material("bronze", "#6e5a3a", 0.45, 0.6)

BM = {k: bmesh.new() for k in MATS}                  # one bmesh per material, turned into one object each at the end


def cone(mat, x, y, z0, z1, r0, r1, seg=32, rot=0.0):
    M = Matrix.Translation((x, y, (z0 + z1) / 2)) @ Matrix.Rotation(rot, 4, "Z")
    bmesh.ops.create_cone(BM[mat], cap_ends=True, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=z1 - z0, matrix=M)


def box(mat, cx, cy, cz, sx, sy, sz, rot=0.0):
    M = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Diagonal((sx / 2, sy / 2, sz / 2, 1.0))
    bmesh.ops.create_cube(BM[mat], size=2.0, matrix=M)


def tilted_cyl(mat, p0, p1, r, seg=8):                # cylinder between two points (arms, rifles)
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    M = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.create_cone(BM[mat], cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=d.length, matrix=M)


def sphere(mat, x, y, z, r, seg=12):
    bmesh.ops.create_uvsphere(BM[mat], u_segments=seg, v_segments=max(6, seg // 2), radius=r, matrix=Matrix.Translation((x, y, z)))


# ---- base: stepped circular plinth, pentagonal drum, square podium -------------------------------------------------------------------------------
cone("stone_dark", 0, 0, 0.0, 0.6, 12.6, 12.4, 56)
cone("stone", 0, 0, 0.6, 1.3, 11.0, 10.8, 56)
cone("stone_dark", 0, 0, 1.3, 2.1, 9.2, 9.0, 56)
cone("stone", 0, 0, 2.1, 4.4, 6.9, 6.9, 5, rot=math.pi / 10)                  # pentagonal drum (five sides: five statue groups)
cone("stone_dark", 0, 0, 4.4, 5.0, 6.2, 6.0, 5, rot=math.pi / 10)

# ---- shaft: four-sided, tapering, in lifts with a darker band between each; recessed panels on every face -------------------------------------------
lifts = [(5.0, 14.0, 4.8, 3.9), (14.0, 24.0, 3.9, 3.1), (24.0, 34.0, 3.1, 2.4), (34.0, 43.0, 2.4, 1.8)]
for i, (z0, z1, w0, w1) in enumerate(lifts):
    cone("stone", 0, 0, z0, z1, w0 * math.sqrt(0.5), w1 * math.sqrt(0.5), 4, rot=math.pi / 4)
    band_w = w1 * 1.04
    cone("stone_dark", 0, 0, z1 - 0.35, z1 + 0.25, band_w * math.sqrt(0.5), band_w * math.sqrt(0.5), 4, rot=math.pi / 4)
    for k in range(4):                                                         # one tall recessed-looking panel per face, per lift
        a = k * math.pi / 2
        wmid = (w0 + w1) / 2
        r = wmid / 2 + 0.01
        box("panel", math.cos(a) * r, math.sin(a) * r, (z0 + z1) / 2, 0.06, wmid * 0.5, (z1 - z0) * 0.72, rot=a)
cone("stone", 0, 0, 43.0, 49.5, 1.8 * math.sqrt(0.5), 0.05, 4, rot=math.pi / 4)  # pointed top
cone("stone_dark", 0, 0, 43.0, 43.5, 2.0 * math.sqrt(0.5), 1.9 * math.sqrt(0.5), 4, rot=math.pi / 4)


# ---- statue groups: pedestal + 4 figures each --------------------------------------------------------------------------------------------------
def figure(x, y, z, h, facing):
    """A simple standing soldier/worker: legs, torso, head, two arms and a long object (rifle) held across the body."""
    c, s = math.cos(facing), math.sin(facing)
    tilted_cyl("bronze", (x - s * 0.12 * h, y + c * 0.12 * h, z), (x - s * 0.12 * h, y + c * 0.12 * h, z + h * 0.5), h * 0.075)      # legs
    tilted_cyl("bronze", (x + s * 0.12 * h, y - c * 0.12 * h, z), (x + s * 0.12 * h, y - c * 0.12 * h, z + h * 0.5), h * 0.075)
    tilted_cyl("bronze", (x, y, z + h * 0.5), (x, y, z + h * 0.82), h * 0.13, 10)                                                    # torso
    sphere("bronze", x, y, z + h * 0.92, h * 0.085, 10)                                                                               # head
    tilted_cyl("bronze", (x + s * 0.15 * h, y - c * 0.15 * h, z + h * 0.78), (x + c * 0.2 * h, y + s * 0.2 * h, z + h * 0.58), h * 0.045)  # arms
    tilted_cyl("bronze", (x - s * 0.15 * h, y + c * 0.15 * h, z + h * 0.78), (x + c * 0.2 * h, y + s * 0.2 * h, z + h * 0.62), h * 0.045)
    tilted_cyl("bronze", (x + c * 0.18 * h, y + s * 0.18 * h, z + h * 0.15), (x + c * 0.12 * h, y + s * 0.12 * h, z + h * 1.05), h * 0.02, 6)  # rifle


for i in range(5):
    a = i / 5 * 2 * math.pi + 0.3
    gx, gy = math.cos(a) * 8.6, math.sin(a) * 8.6
    cone("stone_dark", gx, gy, 2.1, 3.9, 2.9, 2.5, 12)                          # group pedestal
    cone("stone", gx, gy, 3.9, 4.2, 2.6, 2.6, 12)
    for f in range(4):
        fa = a + (f - 1.5) * 0.62
        hh = 3.4 - (f % 2) * 0.5
        figure(gx + math.cos(fa) * 1.1, gy + math.sin(fa) * 1.1, 4.2, hh, fa + math.pi)

# ---- turn bmeshes into objects, export -------------------------------------------------------------------------------------------------------------
for name, bm in BM.items():
    if not bm.verts:
        continue
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = name in ("bronze",)
    ob = bpy.data.objects.new("monument_" + name, me)
    ob.data.materials.append(MATS[name])
    bpy.context.collection.objects.link(ob)

bpy.ops.object.select_all(action="SELECT")
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True)
print("WROTE", OUT, os.path.getsize(OUT), "bytes")
