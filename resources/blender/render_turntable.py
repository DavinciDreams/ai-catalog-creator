"""Headless Blender turntable renderer.

Usage:
  blender --background --python render_turntable.py -- --input PATH --output DIR [--angles 4] [--size 768]

Imports a 3D asset, frames it, and renders N evenly-spaced angles around it.
Outputs PNG files named angle_0.png, angle_1.png, ...
"""

import argparse
import math
import os
import sys

import bpy
from mathutils import Vector


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--angles", type=int, default=4)
    p.add_argument("--size", type=int, default=768)
    return p.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.textures, bpy.data.images):
        for item in list(block):
            block.remove(item)


def import_asset(path: str) -> None:
    ext = os.path.splitext(path)[1].lower()
    print(f"IMPORT:{path}", flush=True)
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".obj":
        if hasattr(bpy.ops.wm, "obj_import"):
            bpy.ops.wm.obj_import(filepath=path)
        else:
            bpy.ops.import_scene.obj(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == ".stl":
        if hasattr(bpy.ops.wm, "stl_import"):
            bpy.ops.wm.stl_import(filepath=path)
        else:
            bpy.ops.import_mesh.stl(filepath=path)
    elif ext == ".ply":
        if hasattr(bpy.ops.wm, "ply_import"):
            bpy.ops.wm.ply_import(filepath=path)
        else:
            bpy.ops.import_mesh.ply(filepath=path)
    elif ext == ".dae":
        bpy.ops.wm.collada_import(filepath=path)
    elif ext == ".3ds":
        bpy.ops.import_scene.autodesk_3ds(filepath=path)
    else:
        raise RuntimeError(f"Unsupported extension: {ext}")
    mesh_count = len([obj for obj in bpy.data.objects if obj.type == "MESH"])
    print(f"IMPORTED_MESHES:{mesh_count}", flush=True)


def scene_bounds() -> tuple[Vector, Vector]:
    min_v = Vector((float("inf"),) * 3)
    max_v = Vector((float("-inf"),) * 3)
    found = False
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        found = True
        for corner in obj.bound_box:
            world = obj.matrix_world @ Vector(corner)
            for i in range(3):
                if world[i] < min_v[i]:
                    min_v[i] = world[i]
                if world[i] > max_v[i]:
                    max_v[i] = world[i]
    if not found:
        return Vector((-1, -1, -1)), Vector((1, 1, 1))
    return min_v, max_v


def setup_lighting() -> None:
    bpy.ops.object.light_add(type="SUN", location=(5, -5, 10))
    sun = bpy.context.object
    sun.data.energy = 3.0
    bpy.ops.object.light_add(type="AREA", location=(-5, 5, 5))
    area = bpy.context.object
    area.data.energy = 500.0
    area.data.size = 5.0
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (1, 1, 1, 1)
        bg.inputs[1].default_value = 1.0


def setup_camera(target: Vector, radius: float) -> bpy.types.Object:
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    cam.location = (radius, -radius, radius * 0.7)
    cam.data.lens = 50
    track = cam.constraints.new(type="TRACK_TO")
    empty = bpy.data.objects.new("CamTarget", None)
    empty.location = target
    bpy.context.scene.collection.objects.link(empty)
    track.target = empty
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    bpy.context.scene.camera = cam
    return cam


def configure_render(size: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except Exception:
        pass
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"


def main() -> int:
    args = parse_args()
    os.makedirs(args.output, exist_ok=True)

    clear_scene()
    import_asset(args.input)

    min_v, max_v = scene_bounds()
    center = (min_v + max_v) / 2.0
    size = (max_v - min_v).length
    radius = max(size * 1.4, 1.0)

    setup_lighting()
    cam = setup_camera(center, radius)
    configure_render(args.size)

    for i in range(args.angles):
        angle = (2 * math.pi * i) / args.angles
        cam.location = (
            center.x + radius * math.cos(angle),
            center.y + radius * math.sin(angle),
            center.z + radius * 0.5,
        )
        out_path = os.path.join(args.output, f"angle_{i}.png")
        bpy.context.scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        if not os.path.exists(out_path):
            raise RuntimeError(f"Render completed but file was not created: {out_path}")
        print(f"RENDERED:{out_path}", flush=True)

    print("DONE", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
